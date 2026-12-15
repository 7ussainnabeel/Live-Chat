import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { KnowledgeService } from './knowledge.service';
import { ConversationOwnership, ConversationPriority, NotificationType } from '@livechat/shared';

const SENSITIVE_TOOLS = new Set([
  'process_refund',
  'create_payment',
  'change_account_owner',
  'delete_customer_data',
]);

@Injectable()
export class AiToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly knowledge: KnowledgeService,
  ) {}

  async executeTool(params: {
    organizationId: string;
    aiAgentId: string;
    conversationId: string;
    toolName: string;
    input: Record<string, unknown>;
  }) {
    const perm = await this.prisma.aIToolPermission.findUnique({
      where: {
        aiAgentId_toolName: {
          aiAgentId: params.aiAgentId,
          toolName: params.toolName,
        },
      },
    });

    const isAllowed = perm ? perm.isAllowed : !SENSITIVE_TOOLS.has(params.toolName);
    const requiresApproval = perm?.requiresHumanApprove || SENSITIVE_TOOLS.has(params.toolName);

    if (!isAllowed) {
      await this.prisma.aIToolExecution.create({
        data: {
          organizationId: params.organizationId,
          aiAgentId: params.aiAgentId,
          conversationId: params.conversationId,
          toolName: params.toolName,
          input: params.input as object,
          status: 'BLOCKED',
        },
      });
      throw new ForbiddenException(`AI tool "${params.toolName}" is not permitted for this agent`);
    }

    if (requiresApproval) {
      const execution = await this.prisma.aIToolExecution.create({
        data: {
          organizationId: params.organizationId,
          aiAgentId: params.aiAgentId,
          conversationId: params.conversationId,
          toolName: params.toolName,
          input: params.input as object,
          status: 'PENDING_APPROVAL',
        },
      });
      return { status: 'PENDING_APPROVAL', executionId: execution.id };
    }

    let output: Record<string, unknown> = {};
    switch (params.toolName) {
      case 'search_properties': {
        const location = String(params.input.location || '').trim();
        const propertyType = String(params.input.propertyType || '').trim().toUpperCase();
        const purpose = String(params.input.purpose || '').trim().toUpperCase();
        const query = String(params.input.query || '').trim();
        const maxPrice = params.input.maxPrice ? Number(params.input.maxPrice) : undefined;
        const minPrice = params.input.minPrice ? Number(params.input.minPrice) : undefined;
        const minBedrooms = params.input.minBedrooms ? Number(params.input.minBedrooms) : undefined;

        const where: Record<string, unknown> = {
          organizationId: params.organizationId,
          status: 'AVAILABLE',
        };
        if (location) where.location = { contains: location, mode: 'insensitive' };
        if (propertyType) where.propertyType = propertyType;
        if (purpose) where.purpose = purpose;
        if (minBedrooms !== undefined && !Number.isNaN(minBedrooms)) {
          where.bedrooms = { gte: minBedrooms };
        }
        if ((maxPrice !== undefined && !Number.isNaN(maxPrice)) || (minPrice !== undefined && !Number.isNaN(minPrice))) {
          where.price = {
            ...(minPrice !== undefined && !Number.isNaN(minPrice) ? { gte: minPrice } : {}),
            ...(maxPrice !== undefined && !Number.isNaN(maxPrice) ? { lte: maxPrice } : {}),
          };
        }
        if (query) {
          where.OR = [
            { title: { contains: query, mode: 'insensitive' } },
            { description: { contains: query, mode: 'insensitive' } },
            { location: { contains: query, mode: 'insensitive' } },
          ];
        }

        const [listings, kbMatches] = await Promise.all([
          this.prisma.propertyListing.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: 8,
          }),
          this.knowledge.searchKnowledge({
            organizationId: params.organizationId,
            query: [query, location, propertyType, purpose].filter(Boolean).join(' ') || 'property listing',
            limit: 4,
          }),
        ]);

        output = {
          availableListings: listings.map((l) => ({
            id: l.id,
            title: l.title,
            propertyType: l.propertyType,
            purpose: l.purpose,
            location: l.location,
            price: `${l.price} ${l.currency}`,
            bedrooms: l.bedrooms,
            bathrooms: l.bathrooms,
            areaSqm: l.areaSqm,
            url: l.url,
            features: l.features,
            description: l.description,
          })),
          websiteAndKbMatches: kbMatches.map((k) => ({
            source: k.documentTitle,
            excerpt: k.content,
          })),
        };
        break;
      }
      case 'get_location_info': {
        const area = String(params.input.area || params.input.location || '').trim();
        const query = String(params.input.query || area || 'area facilities schools').trim();
        const [kbResults, areaStats] = await Promise.all([
          this.knowledge.searchKnowledge({
            organizationId: params.organizationId,
            query: `${area} ${query}`.trim(),
            limit: 4,
          }),
          this.prisma.propertyListing.findMany({
            where: {
              organizationId: params.organizationId,
              status: 'AVAILABLE',
              ...(area ? { location: { contains: area, mode: 'insensitive' } } : {}),
            },
            select: { propertyType: true, purpose: true, price: true, currency: true },
            take: 20,
          }),
        ]);

        const prices = areaStats.map((p) => p.price);
        output = {
          area: area || 'General',
          availablePropertiesCount: areaStats.length,
          priceRange: prices.length
            ? { min: Math.min(...prices), max: Math.max(...prices), currency: areaStats[0].currency }
            : null,
          knowledgeAndFacilities: kbResults.map((k) => ({
            source: k.documentTitle,
            content: k.content,
          })),
        };
        break;
      }
      case 'save_conversation_memory': {
        const conv = await this.prisma.conversation.findUnique({ where: { id: params.conversationId } });
        const customFields = ((conv?.customFields || {}) as Record<string, unknown>) || {};
        const prevMemory = ((customFields.aiMemory || {}) as Record<string, unknown>) || {};
        const prevReqs = ((prevMemory.requirements || {}) as Record<string, unknown>) || {};
        const prevRecs = Array.isArray(prevMemory.recommendedPropertyIds)
          ? (prevMemory.recommendedPropertyIds as string[])
          : [];
        const prevTopics = Array.isArray(prevMemory.answeredTopics)
          ? (prevMemory.answeredTopics as string[])
          : [];

        const newReqs = (params.input.requirements || {}) as Record<string, unknown>;
        const newRecs = Array.isArray(params.input.recommendedPropertyIds)
          ? (params.input.recommendedPropertyIds as string[])
          : [];
        const newTopics = Array.isArray(params.input.answeredTopics)
          ? (params.input.answeredTopics as string[])
          : [];

        const nextMemory = {
          requirements: { ...prevReqs, ...newReqs },
          recommendedPropertyIds: Array.from(new Set([...prevRecs, ...newRecs])),
          answeredTopics: Array.from(new Set([...prevTopics, ...newTopics])),
          summary: params.input.summary ? String(params.input.summary) : prevMemory.summary,
          updatedAt: new Date().toISOString(),
        };

        await this.prisma.conversation.update({
          where: { id: params.conversationId },
          data: {
            customFields: { ...customFields, aiMemory: nextMemory } as object,
          },
        });
        output = { saved: true, memory: nextMemory };
        break;
      }
      case 'save_qualified_lead': {
        const conv = await this.prisma.conversation.findUnique({
          where: { id: params.conversationId },
          include: { customer: true },
        });
        if (conv) {
          const existingTags = conv.customer.tags || [];
          const nextTags = Array.from(new Set([...existingTags, 'qualified-lead']));

          await this.prisma.customer.update({
            where: { id: conv.customerId },
            data: {
              ...(params.input.name ? { name: String(params.input.name) } : {}),
              ...(params.input.email ? { email: String(params.input.email) } : {}),
              ...(params.input.phone ? { phone: String(params.input.phone) } : {}),
              tags: nextTags,
            },
          });

          const leadPayload = JSON.stringify({
            purpose: params.input.purpose || null,
            propertyType: params.input.propertyType || null,
            location: params.input.location || null,
            budget: params.input.budget || null,
            bedrooms: params.input.bedrooms || null,
            timeline: params.input.timeline || null,
            notes: params.input.notes || null,
            qualifiedAt: new Date().toISOString(),
          });

          await this.prisma.customerCustomField.upsert({
            where: {
              customerId_fieldKey: {
                customerId: conv.customerId,
                fieldKey: 'leadQualification',
              },
            },
            create: {
              customerId: conv.customerId,
              fieldKey: 'leadQualification',
              fieldValue: leadPayload,
              fieldType: 'JSON',
            },
            update: {
              fieldValue: leadPayload,
              fieldType: 'JSON',
            },
          });

          const admin = await this.prisma.user.findFirst({ where: { organizationId: params.organizationId } });
          if (admin) {
            await this.prisma.internalNote.create({
              data: {
                conversationId: params.conversationId,
                customerId: conv.customerId,
                authorId: admin.id,
                content: `[AI Qualified Lead] ${String(params.input.notes || leadPayload)}`,
              },
            });
          }
        }
        output = { savedLead: true };
        break;
      }
      case 'handover_to_human': {
        const reason = String(params.input.reason || 'AI requested human specialist handover');
        await this.prisma.conversation.update({
          where: { id: params.conversationId },
          data: {
            ownership: ConversationOwnership.PENDING_HANDOVER,
            requiresHumanAttention: true,
            handoverReason: reason,
          },
        });
        await this.prisma.notification.create({
          data: {
            organizationId: params.organizationId,
            type: NotificationType.AI_HANDOVER,
            title: 'Human Handover Requested',
            body: reason,
            data: { conversationId: params.conversationId },
          },
        });
        output = { handedOver: true, reason };
        break;
      }
      case 'search_kb': {
        const results = await this.knowledge.searchKnowledge({
          organizationId: params.organizationId,
          query: String(params.input.query || ''),
          limit: 3,
        });
        output = { results };
        break;
      }
      case 'add_tag': {
        const tagName = String(params.input.tag || '').trim();
        if (tagName) {
          const tag = await this.prisma.tag.upsert({
            where: { organizationId_name: { organizationId: params.organizationId, name: tagName } },
            create: { organizationId: params.organizationId, name: tagName },
            update: {},
          });
          await this.prisma.conversationTag.upsert({
            where: { conversationId_tagId: { conversationId: params.conversationId, tagId: tag.id } },
            create: { conversationId: params.conversationId, tagId: tag.id },
            update: {},
          });
          output = { addedTag: tagName };
        }
        break;
      }
      case 'change_priority': {
        const priority = String(params.input.priority || ConversationPriority.NORMAL);
        await this.prisma.conversation.update({
          where: { id: params.conversationId },
          data: { priority },
        });
        output = { priority };
        break;
      }
      case 'add_internal_note': {
        const conv = await this.prisma.conversation.findUnique({ where: { id: params.conversationId } });
        const admin = await this.prisma.user.findFirst({ where: { organizationId: params.organizationId } });
        if (conv && admin) {
          await this.prisma.internalNote.create({
            data: {
              conversationId: params.conversationId,
              authorId: admin.id,
              content: `[AI Note] ${String(params.input.content || '')}`,
            },
          });
        }
        output = { noted: true };
        break;
      }
      default:
        throw new ForbiddenException(`Unknown AI tool: ${params.toolName}`);
    }

    await this.prisma.aIToolExecution.create({
      data: {
        organizationId: params.organizationId,
        aiAgentId: params.aiAgentId,
        conversationId: params.conversationId,
        toolName: params.toolName,
        input: params.input as object,
        output: output as object,
        status: 'EXECUTED',
      },
    });

    return { status: 'EXECUTED', output };
  }
}
