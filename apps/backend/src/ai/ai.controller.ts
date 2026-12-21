import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { KnowledgeService } from './knowledge.service';
import { AiOrchestratorService } from './ai-orchestrator.service';
import { AiProviderAdapter } from './ai-provider.adapter';
import { AiToolsService } from './ai-tools.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '@livechat/shared';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('ai')
export class AiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly knowledge: KnowledgeService,
    private readonly orchestrator: AiOrchestratorService,
    private readonly adapter: AiProviderAdapter,
    private readonly aiTools: AiToolsService,
  ) {}

  // ---- Providers ----
  @Get('providers')
  async listProviders(@CurrentUser() user: AuthUser) {
    const providers = await this.prisma.aIProvider.findMany({
      where: { organizationId: user.organizationId },
      include: { models: true },
      orderBy: { createdAt: 'desc' },
    });
    // Never expose encryptedApiKey
    return providers.map(({ encryptedApiKey: _k, ...p }) => ({
      ...p,
      hasApiKey: Boolean(_k),
    }));
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('providers')
  async createProvider(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      name: string;
      providerType: string;
      apiKey: string;
      baseUrl?: string;
      isDefault?: boolean;
      isFallback?: boolean;
      timeoutMs?: number;
      maxRetries?: number;
      monthlyBudgetUsd?: number;
    },
  ) {
    const created = await this.prisma.aIProvider.create({
      data: {
        organizationId: user.organizationId,
        name: body.name,
        providerType: body.providerType,
        encryptedApiKey: this.cryptoService.encrypt(body.apiKey || 'ollama-local'),
        baseUrl: body.baseUrl,
        isDefault: body.isDefault ?? false,
        isFallback: body.isFallback ?? false,
        timeoutMs: body.timeoutMs ?? 30000,
        maxRetries: body.maxRetries ?? 2,
        monthlyBudgetUsd: body.monthlyBudgetUsd,
      },
    });
    const { encryptedApiKey: _k, ...safe } = created;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Delete('providers/:id')
  async deleteProvider(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const provider = await this.prisma.aIProvider.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!provider) throw new NotFoundException('AI Provider not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.aIAgent.deleteMany({
        where: { providerId: id, organizationId: user.organizationId },
      });
      await tx.aIProvider.delete({ where: { id } });
    });

    return { deleted: true, id };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Patch('providers/:id')
  async updateProvider(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      providerType?: string;
      apiKey?: string;
      baseUrl?: string | null;
      isDefault?: boolean;
      modelName?: string;
    },
  ) {
    const provider = await this.prisma.aIProvider.findFirst({
      where: { id, organizationId: user.organizationId },
      include: { models: true },
    });
    if (!provider) throw new NotFoundException('AI Provider not found');

    const updated = await this.prisma.aIProvider.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.providerType !== undefined ? { providerType: body.providerType } : {}),
        ...(body.apiKey ? { encryptedApiKey: this.cryptoService.encrypt(body.apiKey) } : {}),
        ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl || null } : {}),
        ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}),
      },
    });

    if (body.modelName) {
      const existingModel = provider.models[0];
      if (existingModel) {
        await this.prisma.aIModel.update({
          where: { id: existingModel.id },
          data: { modelName: body.modelName, displayName: body.modelName },
        });
      } else {
        await this.prisma.aIModel.create({
          data: {
            organizationId: user.organizationId,
            providerId: id,
            modelName: body.modelName,
            displayName: body.modelName,
            isDefault: true,
          },
        });
      }
    }

    const { encryptedApiKey: _k, ...safe } = updated;
    return safe;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('providers/:id/test')
  async testProvider(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const provider = await this.prisma.aIProvider.findFirst({
      where: { id, organizationId: user.organizationId },
      include: { models: true },
    });
    if (!provider) throw new NotFoundException('AI Provider not found');
    const model = provider.models[0];
    if (!model) {
      return { ok: false, error: 'No model configured for this provider' };
    }

    const apiKey = this.cryptoService.decrypt(provider.encryptedApiKey);
    try {
      const res = await this.adapter.generateCompletion({
        providerType: provider.providerType,
        apiKey,
        baseUrl: provider.baseUrl,
        modelName: model.modelName,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        temperature: 0,
        maxTokens: 16,
        timeoutMs: provider.timeoutMs || 15000,
      });
      return { ok: true, latencyMs: res.latencyMs, reply: res.text };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  // ---- Models ----
  @Get('models')
  listModels(@CurrentUser() user: AuthUser) {
    return this.prisma.aIModel.findMany({
      where: { organizationId: user.organizationId },
      include: { provider: { select: { id: true, name: true, providerType: true } } },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('models')
  createModel(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      providerId: string;
      modelName: string;
      displayName: string;
      contextWindow?: number;
      temperature?: number;
      maxOutputTokens?: number;
      isDefault?: boolean;
      inputCostPer1k?: number;
      outputCostPer1k?: number;
    },
  ) {
    return this.prisma.aIModel.create({
      data: {
        organizationId: user.organizationId,
        providerId: body.providerId,
        modelName: body.modelName,
        displayName: body.displayName,
        contextWindow: body.contextWindow ?? 128000,
        temperature: body.temperature ?? 0.4,
        maxOutputTokens: body.maxOutputTokens ?? 1024,
        isDefault: body.isDefault ?? false,
        inputCostPer1k: body.inputCostPer1k ?? 0,
        outputCostPer1k: body.outputCostPer1k ?? 0,
      },
    });
  }

  // ---- AI Agents ----
  @Get('agents')
  listAgents(@CurrentUser() user: AuthUser) {
    return this.prisma.aIAgent.findMany({
      where: { organizationId: user.organizationId },
      include: {
        provider: { select: { id: true, name: true, providerType: true } },
        model: true,
        knowledgeBases: { include: { knowledgeBase: true } },
        toolPermissions: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('agents')
  async createAgent(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      name: string;
      description?: string;
      providerId: string;
      modelId: string;
      systemInstructions: string;
      personality?: string;
      tone?: string;
      supportedLanguages?: string[];
      assignedChannels?: string[];
      listingsWebsiteUrl?: string;
      departmentId?: string;
      operatingMode?: string;
      knowledgeBaseIds?: string[];
    },
  ) {
    const agent = await this.prisma.aIAgent.create({
      data: {
        organizationId: user.organizationId,
        name: body.name,
        description: body.description,
        providerId: body.providerId,
        modelId: body.modelId,
        systemInstructions: body.systemInstructions,
        personality: body.personality || 'Professional and helpful',
        tone: body.tone || 'Friendly',
        supportedLanguages: body.supportedLanguages || ['en', 'ar'],
        assignedChannels: body.assignedChannels || [],
        listingsWebsiteUrl: body.listingsWebsiteUrl || null,
        departmentId: body.departmentId,
        operatingMode: body.operatingMode || 'FULLY_AUTOMATIC',
      },
    });

    if (body.knowledgeBaseIds?.length) {
      await this.prisma.aIAgentKnowledge.createMany({
        data: body.knowledgeBaseIds.map((kbId) => ({
          aiAgentId: agent.id,
          knowledgeBaseId: kbId,
        })),
      });
    }

    return agent;
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Delete('agents/:id')
  async deleteAgent(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const agent = await this.prisma.aIAgent.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!agent) throw new NotFoundException('AI Agent not found');

    await this.prisma.aIAgent.delete({ where: { id } });
    return { deleted: true, id };
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Patch('agents/:id')
  updateAgent(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.prisma.aIAgent.updateMany({
      where: { id, organizationId: user.organizationId },
      data: body,
    });
  }

  // ---- Knowledge Bases & RAG ----
  @Get('knowledge-bases')
  listKbs(@CurrentUser() user: AuthUser) {
    return this.knowledge.listKnowledgeBases(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('knowledge-bases')
  createKb(
    @CurrentUser() user: AuthUser,
    @Body() body: { name: string; description?: string },
  ) {
    return this.knowledge.createKnowledgeBase(user.organizationId, body.name, body.description);
  }

  @Get('knowledge-bases/:kbId/documents')
  listDocs(@CurrentUser() user: AuthUser, @Param('kbId') kbId: string) {
    return this.knowledge.listDocuments(user.organizationId, kbId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('knowledge-bases/:kbId/documents/upload')
  @UseInterceptors(FileInterceptor('file'))
  uploadDoc(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { title?: string; category?: string },
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    return this.knowledge.ingestFileDocument({
      organizationId: user.organizationId,
      knowledgeBaseId: kbId,
      title: body.title || file.originalname,
      fileName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
      category: body.category,
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('knowledge-bases/:kbId/documents/url')
  ingestUrl(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @Body() body: { title: string; url: string; category?: string },
  ) {
    return this.knowledge.ingestUrlDocument({
      organizationId: user.organizationId,
      knowledgeBaseId: kbId,
      title: body.title,
      url: body.url,
      category: body.category,
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('knowledge-bases/:kbId/documents/text')
  ingestText(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @Body() body: { title: string; content: string; category?: string },
  ) {
    return this.knowledge.ingestTextDocument({
      organizationId: user.organizationId,
      knowledgeBaseId: kbId,
      title: body.title,
      content: body.content,
      category: body.category,
    });
  }

  @Get('knowledge-bases/search')
  searchKb(@CurrentUser() user: AuthUser, @Query('q') q: string) {
    return this.knowledge.searchKnowledge({
      organizationId: user.organizationId,
      query: q || '',
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Patch('documents/:docId/toggle')
  toggleDoc(
    @CurrentUser() user: AuthUser,
    @Param('docId') docId: string,
    @Body() body: { isEnabled: boolean },
  ) {
    return this.knowledge.toggleDocument(user.organizationId, docId, body.isEnabled);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Delete('documents/:docId')
  deleteDoc(@CurrentUser() user: AuthUser, @Param('docId') docId: string) {
    return this.knowledge.deleteDocument(user.organizationId, docId);
  }

  @Post('conversations/:id/escalate')
  escalate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.orchestrator.escalateToHuman(
      user.organizationId,
      id,
      body.reason || 'Manual escalation requested',
    );
  }

  // ---- Property Listings (Live Property Search) ----
  @Get('properties')
  listProperties(@CurrentUser() user: AuthUser) {
    return this.prisma.propertyListing.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('properties')
  createProperty(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      title: string;
      propertyType: string;
      purpose: string;
      location: string;
      price: number;
      currency?: string;
      bedrooms?: number;
      bathrooms?: number;
      areaSqm?: number;
      url?: string;
      description?: string;
      features?: string[];
    },
  ) {
    return this.prisma.propertyListing.create({
      data: {
        organizationId: user.organizationId,
        title: body.title,
        propertyType: body.propertyType.toUpperCase(),
        purpose: body.purpose.toUpperCase(),
        location: body.location,
        price: Number(body.price),
        currency: body.currency || 'BHD',
        bedrooms: body.bedrooms !== undefined ? Number(body.bedrooms) : null,
        bathrooms: body.bathrooms !== undefined ? Number(body.bathrooms) : null,
        areaSqm: body.areaSqm !== undefined ? Number(body.areaSqm) : null,
        url: body.url || null,
        description: body.description || null,
        features: body.features || [],
      },
    });
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('properties/import-url')
  importPropertiesFromUrl(
    @CurrentUser() user: AuthUser,
    @Body() body: { url: string; email?: string; password?: string; bearerToken?: string },
  ) {
    if (!body.url?.trim()) throw new BadRequestException('Public website URL is required');
    return this.aiTools.importListingsFromWebsite(user.organizationId, body.url.trim(), {
      email: body.email?.trim() || undefined,
      password: body.password || undefined,
      bearerToken: body.bearerToken?.trim() || undefined,
    });
  }

  @Get('properties/import-status')
  getPropertiesImportStatus(@CurrentUser() user: AuthUser) {
    return this.aiTools.getImportStatus(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Delete('properties/:id')
  async deleteProperty(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const prop = await this.prisma.propertyListing.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!prop) throw new NotFoundException('Property listing not found');
    await this.prisma.propertyListing.delete({ where: { id } });
    return { deleted: true, id };
  }
}
