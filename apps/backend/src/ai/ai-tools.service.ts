import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { KnowledgeService } from './knowledge.service';
import { ConversationPriority } from '@livechat/shared';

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
