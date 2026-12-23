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

export interface WebsiteImportStatus {
  status: 'IDLE' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  websiteUrl?: string;
  totalDiscovered: number;
  importedCount: number;
  error?: string;
  updatedAt: string;
}

@Injectable()
export class AiToolsService {
  private readonly importJobs = new Map<string, WebsiteImportStatus>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly knowledge: KnowledgeService,
  ) {}

  getImportStatus(organizationId: string): WebsiteImportStatus {
    return (
      this.importJobs.get(organizationId) || {
        status: 'IDLE',
        totalDiscovered: 0,
        importedCount: 0,
        updatedAt: new Date().toISOString(),
      }
    );
  }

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
        const rawPropType = String(params.input.propertyType || '').trim().toUpperCase();
        let propertyType = this.normalizePropertyType(rawPropType);
        const rawPurpose = String(params.input.purpose || '').trim().toUpperCase();
        let purpose = this.normalizePurpose(rawPurpose);
        const query = String(params.input.query || '').trim();
        const maxPrice = params.input.maxPrice ? Number(params.input.maxPrice) : undefined;
        const minPrice = params.input.minPrice ? Number(params.input.minPrice) : undefined;
        const minBedrooms = params.input.minBedrooms ? Number(params.input.minBedrooms) : undefined;

        const stopWords = new Set([
          'in', 'at', 'for', 'the', 'a', 'an', 'of', 'to', 'with', 'and', 'or',
          'need', 'want', 'looking', 'find', 'show', 'me', 'any', 'available',
          'property', 'properties', 'bahrain', 'br', 'bed', 'beds', 'bedroom', 'bedrooms',
          'place', 'places', 'unit', 'units', 'have', 'got', 'do', 'you', 'is', 'there',
        ]);
        const queryTokens = query
          ? query
              .toLowerCase()
              .split(/[\s,]+/)
              .map((t) => t.trim())
              .filter((t) => t.length >= 2 && !stopWords.has(t) && !/^\d+$/.test(t))
          : [];

        const correctedTerms: string[] = [];
        const queryVariants = new Set<string>();
        for (const tok of queryTokens) {
          const inferredType = this.normalizePropertyType(tok);
          if (['APARTMENT', 'VILLA', 'LAND', 'OFFICE', 'COMMERCIAL'].includes(inferredType)) {
            if (!propertyType) propertyType = inferredType;
            queryVariants.add(inferredType.toLowerCase());
            if (inferredType === 'APARTMENT') {
              queryVariants.add('apartment');
              queryVariants.add('flat');
            }
            if (tok !== inferredType.toLowerCase()) {
              correctedTerms.push(`"${tok}" -> ${inferredType}`);
            }
            continue;
          }
          const inferredPurpose = this.normalizePurpose(tok);
          if (inferredPurpose === 'SALE' || inferredPurpose === 'RENT') {
            if (!purpose) purpose = inferredPurpose;
            if (tok !== inferredPurpose.toLowerCase()) {
              correctedTerms.push(`"${tok}" -> ${inferredPurpose}`);
            }
            continue;
          }
          queryVariants.add(tok);
        }

        const cleanLocation = location.replace(/^al[\s-]+/i, '').trim();
        const isBroadCountryOrCity = /^(bahrain|all|any)$/i.test(cleanLocation);

        const where: Record<string, unknown> = {
          organizationId: params.organizationId,
          status: 'AVAILABLE',
        };
        if (cleanLocation && !isBroadCountryOrCity) {
          where.location = { contains: cleanLocation, mode: 'insensitive' };
        }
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
        if (queryVariants.size > 0) {
          where.OR = Array.from(queryVariants).flatMap((q) => [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
            { location: { contains: q, mode: 'insensitive' } },
          ]);
        }

        const [strictListings, totalOrgListings, kbMatches, agent, urlDoc] = await Promise.all([
          this.prisma.propertyListing.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: 10,
          }),
          this.prisma.propertyListing.count({
            where: { organizationId: params.organizationId, status: 'AVAILABLE' },
          }),
          this.knowledge
            .searchKnowledge({
              organizationId: params.organizationId,
              query: [query, location, propertyType, purpose].filter(Boolean).join(' ') || 'property listing',
              limit: 4,
            })
            .catch(() => []),
          this.prisma.aIAgent.findUnique({
            where: { id: params.aiAgentId },
            select: { listingsWebsiteUrl: true },
          }),
          this.prisma.aIDocument.findFirst({
            where: {
              organizationId: params.organizationId,
              sourceType: 'URL',
              isEnabled: true,
              sourceUrl: { not: null },
            },
            orderBy: { createdAt: 'desc' },
            select: { sourceUrl: true },
          }),
        ]);

        let listings = strictListings;
        let searchNote = 'Exact matches found.';
        let didYouMeanLocations: string[] = [];

        // Fallback 1: drop free-text query if strict filters returned nothing
        if (listings.length === 0 && where.OR) {
          const { OR: _ignored, ...withoutQuery } = where;
          listings = await this.prisma.propertyListing.findMany({
            where: withoutQuery,
            orderBy: { createdAt: 'desc' },
            take: 10,
          });
          if (listings.length > 0) {
            searchNote = 'Matched by propertyType/location/purpose/budget (relaxed text query).';
          }
        }

        // Fallback 1b: fuzzy location match from explicit location OR misspelled query tokens (e.g. "jufair" -> "juffair")
        const locationProbeCandidates = [
          ...(cleanLocation && !isBroadCountryOrCity ? [cleanLocation] : []),
          ...Array.from(queryVariants).filter((t) => t.length >= 3),
        ];
        if (listings.length === 0 && locationProbeCandidates.length > 0) {
          for (const probe of locationProbeCandidates) {
            const fuzzyLocs = await this.findBestFuzzyLocations(params.organizationId, probe);
            if (fuzzyLocs.length > 0) {
              didYouMeanLocations = fuzzyLocs.slice(0, 5).map((m) => m.location);
              const targetLocs = fuzzyLocs.slice(0, 2).map((m) => m.location);
              listings = await this.prisma.propertyListing.findMany({
                where: {
                  organizationId: params.organizationId,
                  status: 'AVAILABLE',
                  location: { in: targetLocs },
                  ...(propertyType ? { propertyType } : {}),
                  ...(purpose ? { purpose } : {}),
                },
                orderBy: { createdAt: 'desc' },
                take: 10,
              });
              if (listings.length === 0 && propertyType) {
                listings = await this.prisma.propertyListing.findMany({
                  where: {
                    organizationId: params.organizationId,
                    status: 'AVAILABLE',
                    location: { in: targetLocs },
                    propertyType,
                  },
                  orderBy: { createdAt: 'desc' },
                  take: 10,
                });
              }
              if (listings.length === 0) {
                listings = await this.prisma.propertyListing.findMany({
                  where: {
                    organizationId: params.organizationId,
                    status: 'AVAILABLE',
                    location: { in: targetLocs },
                  },
                  orderBy: { createdAt: 'desc' },
                  take: 10,
                });
              }
              if (listings.length > 0) {
                correctedTerms.push(`"${probe}" -> ${targetLocs.join(', ')}`);
                searchNote = `Fuzzy location match for "${probe}" -> ${targetLocs.join(', ')}.`;
                break;
              }
            }
          }
        }

        // Fallback 2: relax bedrooms/price/purpose while keeping propertyType & location
        if (listings.length === 0 && (propertyType || cleanLocation)) {
          const relaxedWhere: Record<string, unknown> = {
            organizationId: params.organizationId,
            status: 'AVAILABLE',
            ...(propertyType ? { propertyType } : {}),
            ...(cleanLocation && !isBroadCountryOrCity
              ? { location: { contains: cleanLocation, mode: 'insensitive' } }
              : {}),
          };
          listings = await this.prisma.propertyListing.findMany({
            where: relaxedWhere,
            orderBy: { createdAt: 'desc' },
            take: 10,
          });
          if (listings.length > 0) {
            searchNote = 'Closest available listings matching propertyType/location (relaxed price/bedrooms/purpose).';
          }
        }

        // Fallback 3: if location had no exact match, return top available listings of that propertyType
        if (listings.length === 0 && propertyType) {
          listings = await this.prisma.propertyListing.findMany({
            where: {
              organizationId: params.organizationId,
              status: 'AVAILABLE',
              propertyType,
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
          });
          if (listings.length > 0) {
            searchNote = `No exact match in "${location}"; showing available ${propertyType} listings in other areas.`;
          }
        }

        const targetWebsiteUrl =
          String(params.input.websiteUrl || '').trim() ||
          agent?.listingsWebsiteUrl ||
          urlDoc?.sourceUrl ||
          '';

        const websiteLiveListings =
          targetWebsiteUrl && totalOrgListings === 0
            ? await this.fetchPublicListingsFromWebsite(targetWebsiteUrl, {
                query,
                location,
                propertyType,
                purpose,
              })
            : null;

        output = {
          searchNote,
          ...(correctedTerms.length ? { correctedTerms } : {}),
          ...(didYouMeanLocations.length ? { didYouMeanLocations } : {}),
          totalAvailableInDatabase: totalOrgListings,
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
          websiteLiveListings,
          websiteAndKbMatches: kbMatches.map((k) => ({
            source: k.documentTitle,
            excerpt: k.content,
          })),
        };
        break;
      }
      case 'fetch_listing_page': {
        const url = String(params.input.url || '').trim();
        output = await this.fetchListingDetailPage(url);
        break;
      }
      case 'get_location_info': {
        const area = String(params.input.area || params.input.location || '').trim();
        const query = String(params.input.query || area || 'area facilities schools').trim();
        const cleanArea = area.replace(/^al[\s-]+/i, '').trim();
        let [kbResults, areaStats] = await Promise.all([
          this.knowledge
            .searchKnowledge({
              organizationId: params.organizationId,
              query: `${area} ${query}`.trim(),
              limit: 4,
            })
            .catch(() => []),
          this.prisma.propertyListing.findMany({
            where: {
              organizationId: params.organizationId,
              status: 'AVAILABLE',
              ...(cleanArea ? { location: { contains: cleanArea, mode: 'insensitive' } } : {}),
            },
            select: { propertyType: true, purpose: true, price: true, currency: true },
            take: 20,
          }),
        ]);

        let matchedArea = area;
        let didYouMeanAreas: string[] = [];
        if (areaStats.length === 0 && cleanArea) {
          const fuzzyLocs = await this.findBestFuzzyLocations(params.organizationId, cleanArea);
          if (fuzzyLocs.length > 0) {
            didYouMeanAreas = fuzzyLocs.slice(0, 5).map((m) => m.location);
            matchedArea = fuzzyLocs[0].location;
            areaStats = await this.prisma.propertyListing.findMany({
              where: {
                organizationId: params.organizationId,
                status: 'AVAILABLE',
                location: matchedArea,
              },
              select: { propertyType: true, purpose: true, price: true, currency: true },
              take: 20,
            });
          }
        }

        const prices = areaStats.map((p) => p.price);
        output = {
          area: matchedArea || area || 'General',
          ...(didYouMeanAreas.length ? { didYouMeanAreas } : {}),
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

  private isSafePublicUrl(rawUrl: string): URL | null {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host === 'waha' ||
        host === 'backend' ||
        host === 'postgres' ||
        host === 'redis' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async smartSearchForMessage(
    organizationId: string,
    aiAgentId: string,
    messageText: string,
  ): Promise<{
    searchNote: string;
    totalAvailableInDatabase: number;
    correctedTerms?: string[];
    didYouMeanLocations?: string[];
    availableListings: Array<Record<string, unknown>>;
  } | null> {
    try {
      const total = await this.prisma.propertyListing.count({
        where: { organizationId, status: 'AVAILABLE' },
      });
      if (total === 0) return null;

      const brMatch = messageText.match(/\b(\d+)\s*(?:br|bed|beds|bedroom|bedrooms)\b/i);
      const minBedrooms = brMatch ? Number(brMatch[1]) : undefined;

      const res = await this.executeTool({
        organizationId,
        aiAgentId,
        conversationId: 'prefetch',
        toolName: 'search_properties',
        input: {
          query: messageText,
          ...(minBedrooms ? { minBedrooms } : {}),
        },
      });
      if (!res.output) return null;
      return res.output as unknown as {
        searchNote: string;
        totalAvailableInDatabase: number;
        correctedTerms?: string[];
        didYouMeanLocations?: string[];
        availableListings: Array<Record<string, unknown>>;
      };
    } catch {
      return null;
    }
  }

  private normalizeFuzzyText(input: string): string {
    return input
      .toLowerCase()
      .replace(/^al[\s-]+/i, '')
      .replace(/[^a-z0-9\u0600-\u06ff]/g, '')
      .replace(/(.)\1+/g, '$1');
  }

  private levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
    for (let j = 1; j <= b.length; j++) {
      let prev = dp[0];
      dp[0] = j;
      for (let i = 1; i <= a.length; i++) {
        const temp = dp[i];
        dp[i] =
          a[i - 1] === b[j - 1]
            ? prev
            : 1 + Math.min(prev, dp[i], dp[i - 1]);
        prev = temp;
      }
    }
    return dp[a.length];
  }

  private fuzzySimilarity(a: string, b: string): number {
    const na = this.normalizeFuzzyText(a);
    const nb = this.normalizeFuzzyText(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (na.includes(nb) || nb.includes(na)) return 0.9;
    const dist = this.levenshtein(na, nb);
    return 1 - dist / Math.max(na.length, nb.length);
  }

  private normalizePurpose(raw: string): string {
    const up = raw.trim().toUpperCase();
    if (!up) return '';
    if (
      ['BUY', 'SALE', 'FOR SALE', 'PURCHASE', 'OWN', 'للبيع', 'شراء'].includes(up) ||
      this.fuzzySimilarity(up, 'SALE') >= 0.72 ||
      this.fuzzySimilarity(up, 'BUY') >= 0.66
    ) {
      return 'SALE';
    }
    if (
      ['RENT', 'FOR RENT', 'LEASE', 'RENTAL', 'MONTHLY', 'للإيجار', 'ايجار'].includes(up) ||
      this.fuzzySimilarity(up, 'RENT') >= 0.72 ||
      this.fuzzySimilarity(up, 'LEASE') >= 0.75
    ) {
      return 'RENT';
    }
    return up;
  }

  private normalizePropertyType(raw: string): string {
    const up = raw.trim().toUpperCase();
    if (!up) return '';
    if (
      ['FLAT', 'FLATS', 'STUDIO', 'PENTHOUSE', 'DUPLEX', 'APARTMENT', 'APARTMENTS', 'شقة', 'شقق'].includes(up) ||
      this.fuzzySimilarity(up, 'APARTMENT') >= 0.72 ||
      this.fuzzySimilarity(up, 'FLAT') >= 0.72
    ) {
      return 'APARTMENT';
    }
    if (
      ['HOUSE', 'TOWNHOUSE', 'VILLA', 'VILLAS', 'فيلا', 'بيت'].includes(up) ||
      this.fuzzySimilarity(up, 'VILLA') >= 0.72 ||
      this.fuzzySimilarity(up, 'HOUSE') >= 0.75
    ) {
      return 'VILLA';
    }
    if (['PLOT', 'LAND', 'أرض'].includes(up) || this.fuzzySimilarity(up, 'LAND') >= 0.75) {
      return 'LAND';
    }
    if (['OFFICE', 'مكتب'].includes(up) || this.fuzzySimilarity(up, 'OFFICE') >= 0.72) {
      return 'OFFICE';
    }
    if (
      ['SHOP', 'WAREHOUSE', 'COMMERCIAL', 'تجاري'].includes(up) ||
      this.fuzzySimilarity(up, 'COMMERCIAL') >= 0.72
    ) {
      return 'COMMERCIAL';
    }
    return up;
  }

  private async findBestFuzzyLocations(
    organizationId: string,
    inputLocation: string,
  ): Promise<Array<{ location: string; score: number }>> {
    const rows = await this.prisma.propertyListing.findMany({
      where: { organizationId, status: 'AVAILABLE' },
      distinct: ['location'],
      select: { location: true },
      take: 300,
    });
    return rows
      .map((r) => ({ location: r.location, score: this.fuzzySimilarity(inputLocation, r.location) }))
      .filter((r) => r.score >= 0.58)
      .sort((a, b) => b.score - a.score);
  }

  private stripHtml(html: string): string {
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async fetchHtml(url: string): Promise<string | null> {
    const safeUrl = this.isSafePublicUrl(url);
    if (!safeUrl) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; OmniChatAI/1.0; +https://omnichat.local)',
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        },
      });
      if (!res.ok) return null;
      return await res.text();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private extractJsonLd(html: string): unknown[] {
    const items: unknown[] = [];
    const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      try {
        items.push(JSON.parse(m[1].trim()));
      } catch {
        // ignore invalid JSON-LD
      }
    }
    return items.slice(0, 10);
  }

  private extractCandidateLinks(html: string, baseUrl: string, keywords: string[]) {
    const base = new URL(baseUrl);
    const links: Array<{ url: string; label: string; score: number }> = [];
    const seen = new Set<string>();
    const anchorRegex = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;

    while ((m = anchorRegex.exec(html)) !== null) {
      const rawHref = m[1].trim();
      if (!rawHref || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
        continue;
      }
      let resolved: URL;
      try {
        resolved = new URL(rawHref, base);
      } catch {
        continue;
      }
      if (resolved.hostname !== base.hostname) continue;
      const href = resolved.toString();
      if (seen.has(href) || href === base.toString()) continue;
      seen.add(href);

      const label = this.stripHtml(m[2]).slice(0, 160);
      const haystack = `${href} ${label}`.toLowerCase();
      let score = 0;
      if (/property|listing|villa|apartment|flat|rent|sale|buy|house|land|office|unit|estate/i.test(haystack)) {
        score += 2;
      }
      for (const kw of keywords) {
        if (kw && haystack.includes(kw.toLowerCase())) {
          score += 3;
        }
      }
      if (score > 0 && label.length >= 3) {
        links.push({ url: href, label, score });
      }
    }

    return links.sort((a, b) => b.score - a.score).slice(0, 8);
  }

  private async fetchListingDetailPage(url: string): Promise<Record<string, unknown>> {
    const html = await this.fetchHtml(url);
    if (!html) return { url, error: 'Unable to fetch public listing URL' };

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const ogTitle = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1];
    const ogDesc = html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1];
    const jsonLd = this.extractJsonLd(html);
    const textExcerpt = this.stripHtml(html).slice(0, 2500);

    return {
      url,
      title: ogTitle || (titleMatch ? this.stripHtml(titleMatch[1]) : url),
      summary: ogDesc || undefined,
      structuredData: jsonLd.length ? jsonLd : undefined,
      pageText: textExcerpt,
    };
  }

  private async fetchJson(url: string): Promise<unknown | null> {
    const safeUrl = this.isSafePublicUrl(url);
    if (!safeUrl) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; OmniChatAI/1.0)',
          Accept: 'application/json, text/plain, */*',
        },
      });
      if (!res.ok) return null;
      const text = await res.text();
      if (!text || (!text.trim().startsWith('{') && !text.trim().startsWith('['))) return null;
      return JSON.parse(text);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private mapJsonRecordToListing(
    rec: Record<string, unknown>,
    baseOrigin: string,
  ): {
    title: string;
    propertyType: string;
    purpose: string;
    location: string;
    price: number;
    currency: string;
    bedrooms: number | null;
    bathrooms: number | null;
    areaSqm: number | null;
    url: string;
    description: string;
  } | null {
    const title = String(
      rec.title_en ||
        rec.title ||
        rec.name ||
        rec.title_ar ||
        rec.heading ||
        (rec.title as Record<string, unknown>)?.rendered ||
        '',
    ).trim();
    if (!title || title.length < 3) return null;

    const rawUrl = String(rec.url || rec.link || rec.permalink || rec.slug || rec.id || '');
    let url = baseOrigin;
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      url = rawUrl;
    } else if (rawUrl.startsWith('/')) {
      url = `${baseOrigin}${rawUrl}`;
    } else if (rawUrl) {
      url = `${baseOrigin}/properties/${rawUrl}`;
    }

    const price = Number(String(rec.price || rec.amount || rec.rent || '0').replace(/[^0-9.]/g, '')) || 0;
    const currency = String(rec.currency || 'BHD').toUpperCase();
    const bedrooms =
      rec.bedrooms !== undefined && rec.bedrooms !== null
        ? Number(rec.bedrooms)
        : rec.beds !== undefined && rec.beds !== null
        ? Number(rec.beds)
        : null;
    const bathrooms =
      rec.bathrooms !== undefined && rec.bathrooms !== null ? Number(rec.bathrooms) : null;
    const areaSqm =
      rec.area_sqm !== undefined && rec.area_sqm !== null
        ? Number(rec.area_sqm)
        : rec.size_sqm !== undefined && rec.size_sqm !== null
        ? Number(rec.size_sqm)
        : rec.areaSqm !== undefined && rec.areaSqm !== null
        ? Number(rec.areaSqm)
        : null;

    const rawPurpose = String(
      rec.purpose || rec.listing_type || rec.listingType || rec.rent_or_sale || rec.type || rec.category || title,
    ).toUpperCase();
    const purpose =
      rawPurpose.includes('RENT') || rawPurpose.includes('LEASE') || rawPurpose.includes('إيجار')
        ? 'RENT'
        : 'SALE';

    const rawType = String(
      rec.property_type || rec.propertyType || rec.category || rec.type || title,
    ).toUpperCase();
    const propertyType = rawType.includes('VILLA')
      ? 'VILLA'
      : rawType.includes('LAND') || rawType.includes('PLOT')
      ? 'LAND'
      : rawType.includes('OFFICE')
      ? 'OFFICE'
      : rawType.includes('COMMERCIAL')
      ? 'COMMERCIAL'
      : rawType.includes('APARTMENT') || rawType.includes('FLAT')
      ? 'APARTMENT'
      : 'PROPERTY';

    const location = String(
      rec.location || rec.area_name || rec.area || rec.governorate || rec.city || rec.address || 'Bahrain',
    ).trim();
    const description = this.stripHtml(
      String(rec.description_en || rec.description || rec.description_ar || rec.summary || rec.excerpt || ''),
    ).slice(0, 400);

    return {
      title: title.slice(0, 160),
      propertyType,
      purpose,
      location,
      price,
      currency,
      bedrooms: bedrooms !== null && !Number.isNaN(bedrooms) ? bedrooms : null,
      bathrooms: bathrooms !== null && !Number.isNaN(bathrooms) ? bathrooms : null,
      areaSqm: areaSqm !== null && !Number.isNaN(areaSqm) ? areaSqm : null,
      url,
      description,
    };
  }

  private extractListingsFromJsonPayload(payload: unknown, baseOrigin: string) {
    const rawArray: unknown[] = Array.isArray(payload)
      ? payload
      : payload && typeof payload === 'object'
      ? ((
          (payload as Record<string, unknown>).items ||
          (payload as Record<string, unknown>).data ||
          (payload as Record<string, unknown>).properties ||
          (payload as Record<string, unknown>).listings ||
          (payload as Record<string, unknown>).results ||
          []
        ) as unknown[])
      : [];

    if (!Array.isArray(rawArray)) return [];
    return rawArray
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((rec) => this.mapJsonRecordToListing(rec, baseOrigin))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }

  private async discoverJsonApiListings(
    safe: URL,
    baseHtml: string | null,
    searchQuery?: string,
    auth?: { email?: string; password?: string; bearerToken?: string },
  ) {
    // 1. Check if the URL itself returns JSON
    const directJson = await this.fetchJson(safe.toString());
    if (directJson) {
      const mapped = this.extractListingsFromJsonPayload(directJson, safe.origin);
      if (mapped.length > 0) return mapped;
    }

    // 2. Check __NEXT_DATA__ embedded in HTML
    if (baseHtml) {
      const nextMatch = baseHtml.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
      if (nextMatch) {
        try {
          const nextJson = JSON.parse(nextMatch[1]) as Record<string, unknown>;
          const props = ((nextJson.props as Record<string, unknown>)?.pageProps || {}) as Record<string, unknown>;
          const mapped = this.extractListingsFromJsonPayload(props, safe.origin);
          if (mapped.length > 0) return mapped;
        } catch {
          // ignore
        }
      }
    }

    // 3. Probe common public property JSON API endpoints + endpoints discovered in SPA JS bundles
    const qs = searchQuery ? `?search=${encodeURIComponent(searchQuery)}` : '?limit=3000';
    const apiCandidates = new Set<string>([
      `${safe.origin}/api/properties${qs}`,
      `${safe.origin}/api/listings${qs}`,
      `${safe.origin}/api/v1/properties${qs}`,
      `${safe.origin}/api/public/properties${qs}`,
      `${safe.origin}/wp-json/wp/v2/properties?per_page=100`,
      `${safe.origin}/wp-json/wp/v2/estate_property?per_page=100`,
    ]);

    if (baseHtml) {
      const scriptSrcs: string[] = [];
      const assetRegex = /(?:<script\b[^>]*src|<link\b[^>]*rel=["']modulepreload["'][^>]*href)=["']([^"']+)["'][^>]*>/gi;
      const hrefFirstRegex = /<link\b[^>]*href=["']([^"']+\.js)["'][^>]*rel=["']modulepreload["'][^>]*>/gi;
      let sm: RegExpExecArray | null;
      while ((sm = assetRegex.exec(baseHtml)) !== null && scriptSrcs.length < 10) {
        try {
          const resolved = new URL(sm[1], safe);
          if (resolved.hostname === safe.hostname && !scriptSrcs.includes(resolved.toString())) {
            scriptSrcs.push(resolved.toString());
          }
        } catch {
          // ignore
        }
      }
      while ((sm = hrefFirstRegex.exec(baseHtml)) !== null && scriptSrcs.length < 10) {
        try {
          const resolved = new URL(sm[1], safe);
          if (resolved.hostname === safe.hostname && !scriptSrcs.includes(resolved.toString())) {
            scriptSrcs.push(resolved.toString());
          }
        } catch {
          // ignore
        }
      }

      let foundSbUrl: string | null = null;
      let foundSbKey: string | null = null;
      const tableNames = new Set([
        'website_properties',
        'properties',
        'listings',
        'property_listings',
        'real_estate_listings',
      ]);

      for (const sUrl of scriptSrcs) {
        const js = await this.fetchHtml(sUrl);
        if (!js) continue;

        // Any relative or absolute REST API endpoints in the SPA bundle
        const relApiRegex = /["'`](\/(?:api|v1|v2|public)\/[a-zA-Z0-9_\/-]+)["'`]/gi;
        let rm: RegExpExecArray | null;
        while ((rm = relApiRegex.exec(js)) !== null && apiCandidates.size < 40) {
          apiCandidates.add(`${safe.origin}${rm[1]}`);
        }

        const absApiRegex = /(https?:\/\/[a-zA-Z0-9.-]+\/(?:api|v1|v2|public)\/[a-zA-Z0-9_\/-]+)/gi;
        while ((rm = absApiRegex.exec(js)) !== null && apiCandidates.size < 40) {
          apiCandidates.add(rm[1]);
        }

        // Supabase REST API detection in public SPA bundles (script or modulepreload)
        if (!foundSbUrl) {
          const sbUrlMatch = js.match(/https:\/\/[a-z0-9-]+\.supabase\.co/i);
          if (sbUrlMatch) foundSbUrl = sbUrlMatch[0];
        }
        if (!foundSbKey) {
          const sbKeyMatch = js.match(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/);
          if (sbKeyMatch) foundSbKey = sbKeyMatch[0];
        }
        const fromRegex = /\.from\(\s*["'`]([a-zA-Z0-9_]+)["'`]\s*\)/g;
        let fm: RegExpExecArray | null;
        while ((fm = fromRegex.exec(js)) !== null) {
          tableNames.add(fm[1]);
        }
      }

      if (foundSbUrl && foundSbKey) {
        let authToken = auth?.bearerToken || foundSbKey;
        if (auth?.email && auth?.password) {
          const loginRes = await fetch(`${foundSbUrl}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: foundSbKey,
            },
            body: JSON.stringify({ email: auth.email, password: auth.password }),
          });
          if (!loginRes.ok) {
            throw new ForbiddenException(`Website login failed (${loginRes.status}): ${await loginRes.text()}`);
          }
          const loginData = (await loginRes.json()) as { access_token?: string };
          if (loginData.access_token) {
            authToken = loginData.access_token;
          }
        }

        for (const table of tableNames) {
          try {
            const allRows: unknown[] = [];
            const PAGE_SIZE = 1000;
            for (let offset = 0; offset < 5000; offset += PAGE_SIZE) {
              const sbRes = await fetch(
                `${foundSbUrl}/rest/v1/${table}?select=*`,
                {
                  headers: {
                    apikey: foundSbKey,
                    Authorization: `Bearer ${authToken}`,
                    Range: `${offset}-${offset + PAGE_SIZE - 1}`,
                  },
                },
              );
              if (!sbRes.ok) break;
              const pageRows = (await sbRes.json()) as unknown[];
              if (!Array.isArray(pageRows) || pageRows.length === 0) break;
              allRows.push(...pageRows);
              if (pageRows.length < PAGE_SIZE) break;
            }
            if (allRows.length > 0) {
              const mapped = this.extractListingsFromJsonPayload(allRows, safe.origin);
              if (mapped.length > 0) return mapped;
            }
          } catch {
            // ignore
          }
        }
      }
    }

    for (const apiUrl of apiCandidates) {
      const json = await this.fetchJson(apiUrl);
      if (json) {
        const mapped = this.extractListingsFromJsonPayload(json, safe.origin);
        if (mapped.length > 0) return mapped;
      }
    }

    return [];
  }

  private async discoverSitemapUrls(origin: string, maxUrls = 3500): Promise<string[]> {
    const sitemapCandidates = [
      `${origin}/sitemap_index.xml`,
      `${origin}/sitemap.xml`,
      `${origin}/wp-sitemap.xml`,
    ];

    const robotsTxt = await this.fetchHtml(`${origin}/robots.txt`);
    if (robotsTxt) {
      const smMatches = robotsTxt.matchAll(/^Sitemap:\s*(\S+)/gim);
      for (const m of smMatches) {
        sitemapCandidates.unshift(m[1].trim());
      }
    }

    const visitedSitemaps = new Set<string>();
    const discovered = new Set<string>();
    const queue = Array.from(new Set(sitemapCandidates));

    while (queue.length > 0 && discovered.size < maxUrls) {
      const smUrl = queue.shift()!;
      if (visitedSitemaps.has(smUrl)) continue;
      visitedSitemaps.add(smUrl);

      const xml = await this.fetchHtml(smUrl);
      if (!xml || !xml.includes('<loc>')) continue;

      const locs: string[] = [];
      const locRegex = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
      let m: RegExpExecArray | null;
      while ((m = locRegex.exec(xml)) !== null) {
        locs.push(m[1].trim());
      }

      if (xml.includes('<sitemapindex')) {
        // Prioritize property/listing sitemaps first
        const sorted = locs.sort((a, b) => {
          const score = (u: string) => (/property|listing|estate|villa|apartment|rent|sale/i.test(u) ? 0 : 1);
          return score(a) - score(b);
        });
        for (const sub of sorted.slice(0, 40)) {
          if (!visitedSitemaps.has(sub)) queue.push(sub);
        }
      } else {
        for (const u of locs) {
          if (discovered.size >= maxUrls) break;
          if (!u.endsWith('.xml')) discovered.add(u);
        }
      }
    }

    return Array.from(discovered);
  }

  private async discoverPaginatedListingUrls(
    websiteUrl: string,
    maxPages = 150,
    maxUrls = 3500,
  ): Promise<Array<{ url: string; label: string }>> {
    const results = new Map<string, string>();
    const visitedPages = new Set<string>();
    let nextPageUrl: string | null = websiteUrl;
    let pageCount = 0;

    while (nextPageUrl && pageCount < maxPages && results.size < maxUrls) {
      if (visitedPages.has(nextPageUrl)) break;
      visitedPages.add(nextPageUrl);
      pageCount++;

      const html = await this.fetchHtml(nextPageUrl);
      if (!html) break;

      const candidates = this.extractCandidateLinks(html, nextPageUrl, [
        'property',
        'listing',
        'villa',
        'apartment',
        'rent',
        'sale',
        'land',
        'office',
      ]);
      for (const c of candidates) {
        if (!results.has(c.url)) {
          results.set(c.url, c.label);
        }
      }

      // Look for <a rel="next" href="..."> or "Next" pagination link
      const relNext =
        html.match(/<a\b[^>]*rel=["']next["'][^>]*href=["']([^"']+)["']/i)?.[1] ||
        html.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*rel=["']next["']/i)?.[1] ||
        html.match(/<link\b[^>]*rel=["']next["'][^>]*href=["']([^"']+)["']/i)?.[1];

      if (relNext) {
        try {
          nextPageUrl = new URL(relNext, nextPageUrl).toString();
          continue;
        } catch {
          nextPageUrl = null;
        }
      }

      // Fallback: check ?page=N+1 or /page/N+1/
      if (!nextPageUrl) break;
      const current = new URL(nextPageUrl);
      const nextNum = pageCount + 1;
      const pageParam = current.searchParams.get('page');
      if (pageParam || pageCount === 1) {
        current.searchParams.set('page', String(nextNum));
        nextPageUrl = current.toString();
      } else {
        nextPageUrl = null;
      }
    }

    return Array.from(results.entries()).map(([url, label]) => ({ url, label }));
  }

  private async fetchPublicListingsFromWebsite(
    websiteUrl: string,
    filters: { query: string; location: string; propertyType: string; purpose: string },
  ): Promise<Record<string, unknown>> {
    const safe = this.isSafePublicUrl(websiteUrl);
    if (!safe) {
      return { websiteUrl, error: 'Could not reach public listings website URL' };
    }

    const keywords = [filters.location, filters.propertyType, filters.purpose, ...filters.query.split(/\s+/)]
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 2);

    const searchTerm = [filters.location, filters.propertyType, filters.purpose, filters.query]
      .filter(Boolean)
      .join(' ')
      .trim();

    // 1. Try querying the website's search query params + base page + sitemap in parallel
    const searchUrls = searchTerm
      ? [
          `${safe.toString()}${safe.search ? '&' : '?'}s=${encodeURIComponent(searchTerm)}`,
          `${safe.toString()}${safe.search ? '&' : '?'}q=${encodeURIComponent(searchTerm)}`,
        ]
      : [];

    const [baseHtml, searchHtmlResults, sitemapUrls] = await Promise.all([
      this.fetchHtml(safe.toString()),
      Promise.all(searchUrls.map((u) => this.fetchHtml(u))),
      this.discoverSitemapUrls(safe.origin, 3500),
    ]);

    const jsonListings = await this.discoverJsonApiListings(safe, baseHtml, searchTerm);
    const matchingJsonListings = jsonListings
      .filter((item) => {
        if (keywords.length === 0) return true;
        const hay = `${item.title} ${item.location} ${item.propertyType} ${item.purpose} ${item.description}`.toLowerCase();
        return keywords.some((kw) => hay.includes(kw));
      })
      .slice(0, 10);

    const scored = new Map<string, { url: string; label: string; score: number }>();
    const addCandidate = (url: string, label: string, bonus = 0) => {
      const hay = `${url} ${label}`.toLowerCase();
      let score = bonus;
      if (/property|listing|villa|apartment|flat|rent|sale|land|office|unit/i.test(hay)) score += 2;
      for (const kw of keywords) {
        if (hay.includes(kw)) score += 4;
      }
      const prev = scored.get(url);
      if (!prev || score > prev.score) {
        scored.set(url, { url, label, score });
      }
    };

    if (baseHtml) {
      for (const c of this.extractCandidateLinks(baseHtml, safe.toString(), keywords)) {
        addCandidate(c.url, c.label, c.score);
      }
    }
    for (const sHtml of searchHtmlResults) {
      if (sHtml) {
        for (const c of this.extractCandidateLinks(sHtml, safe.toString(), keywords)) {
          addCandidate(c.url, c.label, c.score + 3);
        }
      }
    }
    for (const smUrl of sitemapUrls) {
      const slug = smUrl.split('/').filter(Boolean).pop() || smUrl;
      addCandidate(smUrl, slug.replace(/[-_]/g, ' '), 0);
    }

    const topMatches = Array.from(scored.values())
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);

    const detailedListings = await Promise.all(
      topMatches.slice(0, 5).map(async (link) => {
        const detail = await this.fetchListingDetailPage(link.url);
        return { linkLabel: link.label, ...detail };
      }),
    );

    return {
      websiteUrl,
      totalWebsiteUrlsIndexed: jsonListings.length || sitemapUrls.length || topMatches.length,
      matchingJsonListings,
      matchingLinks: topMatches.map((l) => ({ title: l.label, url: l.url })),
      detailedListings,
      pageExcerpt: baseHtml ? this.stripHtml(baseHtml).slice(0, 1500) : '',
    };
  }

  private parseListingFields(title: string, text: string, url: string) {
    const combined = `${title} ${text}`;
    const priceMatch = combined.match(/(?:BHD|BD|USD|\$|AED|SAR)\s*([0-9][0-9,]*(?:\.[0-9]+)?)|([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:BHD|BD|USD|AED|SAR)/i);
    const rawPrice = (priceMatch?.[1] || priceMatch?.[2] || '0').replace(/,/g, '');
    const price = Number(rawPrice) || 0;

    const currencyMatch = combined.match(/\b(BHD|BD|USD|AED|SAR)\b/i);
    const currency = currencyMatch ? (currencyMatch[1].toUpperCase() === 'BD' ? 'BHD' : currencyMatch[1].toUpperCase()) : 'BHD';

    const brMatch = combined.match(/(\d+)\s*(?:BR|bed|beds|bedroom|bedrooms)\b/i);
    const bedrooms = brMatch ? Number(brMatch[1]) : null;

    const purpose = /\brent|rental|lease|monthly\b/i.test(combined) ? 'RENT' : 'SALE';
    const propertyType = /\bvilla\b/i.test(combined)
      ? 'VILLA'
      : /\bland|plot\b/i.test(combined)
      ? 'LAND'
      : /\boffice\b/i.test(combined)
      ? 'OFFICE'
      : /\bcommercial|shop|warehouse\b/i.test(combined)
      ? 'COMMERCIAL'
      : /\bapartment|flat\b/i.test(combined)
      ? 'APARTMENT'
      : 'PROPERTY';

    const locMatch = combined.match(/\b(?:in|at|location[:\s]+)\s*([A-Z][a-zA-Z\s]{2,25})/);
    const location = locMatch ? locMatch[1].trim() : new URL(url).hostname;

    return { price, currency, bedrooms, purpose, propertyType, location };
  }

  async importListingsFromWebsite(
    organizationId: string,
    websiteUrl: string,
    auth?: { email?: string; password?: string; bearerToken?: string },
  ) {
    const safe = this.isSafePublicUrl(websiteUrl);
    if (!safe) {
      throw new ForbiddenException('Invalid or disallowed public website URL');
    }

    const current = this.importJobs.get(organizationId);
    if (current?.status === 'RUNNING') {
      return { started: false, ...current };
    }

    const initialStatus: WebsiteImportStatus = {
      status: 'RUNNING',
      websiteUrl: safe.toString(),
      totalDiscovered: 0,
      importedCount: 0,
      updatedAt: new Date().toISOString(),
    };
    this.importJobs.set(organizationId, initialStatus);

    // Run full-website crawl & import in background so large sites (2555+ properties) don't timeout
    void this.runBackgroundWebsiteImport(organizationId, safe, auth).catch((err) => {
      this.importJobs.set(organizationId, {
        ...(this.importJobs.get(organizationId) || initialStatus),
        status: 'FAILED',
        error: (err as Error).message,
        updatedAt: new Date().toISOString(),
      });
    });

    return { started: true, ...initialStatus };
  }

  private async runBackgroundWebsiteImport(
    organizationId: string,
    safe: URL,
    auth?: { email?: string; password?: string; bearerToken?: string },
  ) {
    const baseHtml = await this.fetchHtml(safe.toString());
    const jsonListings = await this.discoverJsonApiListings(safe, baseHtml, undefined, auth);

    if (jsonListings.length > 0) {
      this.importJobs.set(organizationId, {
        status: 'RUNNING',
        websiteUrl: safe.toString(),
        totalDiscovered: jsonListings.length,
        importedCount: 0,
        updatedAt: new Date().toISOString(),
      });

      let importedCount = 0;
      for (const item of jsonListings) {
        const existing = await this.prisma.propertyListing.findFirst({
          where: { organizationId, url: item.url, title: item.title },
        });
        if (existing) {
          await this.prisma.propertyListing.update({
            where: { id: existing.id },
            data: { ...item, status: 'AVAILABLE' },
          });
        } else {
          await this.prisma.propertyListing.create({
            data: { organizationId, ...item, status: 'AVAILABLE' },
          });
        }
        importedCount++;
        if (importedCount % 25 === 0) {
          this.importJobs.set(organizationId, {
            status: 'RUNNING',
            websiteUrl: safe.toString(),
            totalDiscovered: jsonListings.length,
            importedCount,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      this.importJobs.set(organizationId, {
        status: 'COMPLETED',
        websiteUrl: safe.toString(),
        totalDiscovered: jsonListings.length,
        importedCount,
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    const sitemapUrls = await this.discoverSitemapUrls(safe.origin, 3500);
    const propertySitemapUrls = sitemapUrls.filter((u) =>
      /property|listing|estate|villa|apartment|flat|rent|sale|land|office|unit/i.test(u),
    );

    let targets: Array<{ url: string; label: string }> =
      propertySitemapUrls.length > 0
        ? propertySitemapUrls.map((u) => ({ url: u, label: u.split('/').filter(Boolean).pop() || u }))
        : sitemapUrls.map((u) => ({ url: u, label: u.split('/').filter(Boolean).pop() || u }));

    if (targets.length < 20) {
      const paginated = await this.discoverPaginatedListingUrls(safe.toString(), 150, 3500);
      const merged = new Map<string, string>();
      for (const t of [...targets, ...paginated]) merged.set(t.url, t.label);
      targets = Array.from(merged.entries()).map(([url, label]) => ({ url, label }));
    }

    if (targets.length === 0) {
      this.importJobs.set(organizationId, {
        status: 'FAILED',
        websiteUrl: safe.toString(),
        totalDiscovered: 0,
        importedCount: 0,
        error:
          'No individual property links, sitemap, or public JSON API found at this URL. If this site is client-rendered, paste its JSON API endpoint URL instead.',
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    this.importJobs.set(organizationId, {
      status: 'RUNNING',
      websiteUrl: safe.toString(),
      totalDiscovered: targets.length,
      importedCount: 0,
      updatedAt: new Date().toISOString(),
    });

    let importedCount = 0;
    const BATCH_SIZE = 8;
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      const batch = targets.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (target) => {
          const detail = await this.fetchListingDetailPage(target.url);
          if (detail.error) return;

          const title = String(detail.title || target.label || target.url).slice(0, 160);
          const pageText = String(detail.pageText || '');
          const summary = detail.summary ? String(detail.summary) : pageText.slice(0, 300);
          const parsed = this.parseListingFields(title, pageText, target.url);

          const existing = await this.prisma.propertyListing.findFirst({
            where: { organizationId, url: target.url },
          });

          if (existing) {
            await this.prisma.propertyListing.update({
              where: { id: existing.id },
              data: {
                title,
                propertyType: parsed.propertyType,
                purpose: parsed.purpose,
                location: parsed.location,
                price: parsed.price,
                currency: parsed.currency,
                bedrooms: parsed.bedrooms,
                description: summary,
                status: 'AVAILABLE',
              },
            });
          } else {
            await this.prisma.propertyListing.create({
              data: {
                organizationId,
                title,
                propertyType: parsed.propertyType,
                purpose: parsed.purpose,
                location: parsed.location,
                price: parsed.price,
                currency: parsed.currency,
                bedrooms: parsed.bedrooms,
                url: target.url,
                description: summary,
                status: 'AVAILABLE',
              },
            });
          }
          importedCount++;
        }),
      );

      this.importJobs.set(organizationId, {
        status: 'RUNNING',
        websiteUrl: safe.toString(),
        totalDiscovered: targets.length,
        importedCount,
        updatedAt: new Date().toISOString(),
      });
    }

    this.importJobs.set(organizationId, {
      status: 'COMPLETED',
      websiteUrl: safe.toString(),
      totalDiscovered: targets.length,
      importedCount,
      updatedAt: new Date().toISOString(),
    });
  }
}
