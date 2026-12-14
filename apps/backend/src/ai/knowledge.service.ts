import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { AIProviderType } from '@livechat/shared';
import * as mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { parse as csvParse } from 'csv-parse/sync';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse');

@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
  ) {}

  async listKnowledgeBases(organizationId: string) {
    return this.prisma.aIKnowledgeBase.findMany({
      where: { organizationId },
      include: { _count: { select: { documents: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createKnowledgeBase(organizationId: string, name: string, description?: string) {
    return this.prisma.aIKnowledgeBase.create({
      data: { organizationId, name, description },
    });
  }

  async listDocuments(organizationId: string, knowledgeBaseId: string) {
    return this.prisma.aIDocument.findMany({
      where: { organizationId, knowledgeBaseId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async ingestFileDocument(params: {
    organizationId: string;
    knowledgeBaseId: string;
    title: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    category?: string;
    tags?: string[];
  }) {
    const ext = params.fileName.split('.').pop()?.toLowerCase() || 'txt';
    const sourceType = this.mapExtensionToSourceType(ext);

    const doc = await this.prisma.aIDocument.create({
      data: {
        organizationId: params.organizationId,
        knowledgeBaseId: params.knowledgeBaseId,
        title: params.title || params.fileName,
        sourceType,
        category: params.category,
        tags: params.tags || [],
        status: 'INDEXING',
      },
    });

    try {
      const rawText = await this.extractTextFromBuffer(params.buffer, ext);
      await this.indexTextIntoDocument(params.organizationId, doc.id, rawText);
      return this.prisma.aIDocument.findUnique({ where: { id: doc.id } });
    } catch (err) {
      await this.prisma.aIDocument.update({
        where: { id: doc.id },
        data: { status: 'FAILED', errorMessage: (err as Error).message },
      });
      throw err;
    }
  }

  async ingestUrlDocument(params: {
    organizationId: string;
    knowledgeBaseId: string;
    title: string;
    url: string;
    category?: string;
    tags?: string[];
  }) {
    const doc = await this.prisma.aIDocument.create({
      data: {
        organizationId: params.organizationId,
        knowledgeBaseId: params.knowledgeBaseId,
        title: params.title || params.url,
        sourceType: 'URL',
        sourceUrl: params.url,
        category: params.category,
        tags: params.tags || [],
        status: 'INDEXING',
      },
    });

    try {
      const res = await fetch(params.url);
      if (!res.ok) throw new Error(`Failed to fetch URL (${res.status})`);
      const html = await res.text();
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      await this.indexTextIntoDocument(params.organizationId, doc.id, text);
      return this.prisma.aIDocument.findUnique({ where: { id: doc.id } });
    } catch (err) {
      await this.prisma.aIDocument.update({
        where: { id: doc.id },
        data: { status: 'FAILED', errorMessage: (err as Error).message },
      });
      throw err;
    }
  }

  async ingestTextDocument(params: {
    organizationId: string;
    knowledgeBaseId: string;
    title: string;
    content: string;
    sourceType?: string;
    category?: string;
    tags?: string[];
  }) {
    const doc = await this.prisma.aIDocument.create({
      data: {
        organizationId: params.organizationId,
        knowledgeBaseId: params.knowledgeBaseId,
        title: params.title,
        sourceType: params.sourceType || 'FAQ',
        category: params.category,
        tags: params.tags || [],
        status: 'INDEXING',
      },
    });
    await this.indexTextIntoDocument(params.organizationId, doc.id, params.content);
    return this.prisma.aIDocument.findUnique({ where: { id: doc.id } });
  }

  private mapExtensionToSourceType(ext: string): string {
    if (ext === 'pdf') return 'PDF';
    if (ext === 'doc' || ext === 'docx') return 'DOCX';
    if (ext === 'xls' || ext === 'xlsx') return 'XLSX';
    if (ext === 'csv') return 'CSV';
    if (ext === 'md') return 'MD';
    return 'TXT';
  }

  private async extractTextFromBuffer(buffer: Buffer, ext: string): Promise<string> {
    if (ext === 'pdf') {
      const parsed = await pdfParse(buffer);
      return parsed.text || '';
    }
    if (ext === 'docx' || ext === 'doc') {
      const result = await mammoth.extractRawText({ buffer });
      return result.value || '';
    }
    if (ext === 'xlsx' || ext === 'xls') {
      const wb = XLSX.read(buffer, { type: 'buffer' });
      return wb.SheetNames.map((name) => XLSX.utils.sheet_to_csv(wb.Sheets[name])).join('\n\n');
    }
    if (ext === 'csv') {
      const rows = csvParse(buffer.toString('utf8')) as string[][];
      return rows.map((r) => r.join(' | ')).join('\n');
    }
    if (ext === 'txt' || ext === 'md') {
      return buffer.toString('utf8');
    }
    throw new BadRequestException(`Unsupported document extension: ${ext}`);
  }

  chunkText(text: string, chunkSize = 1600, overlap = 200): string[] {
    const cleaned = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!cleaned) return [];
    const chunks: string[] = [];
    let start = 0;
    while (start < cleaned.length) {
      const end = Math.min(cleaned.length, start + chunkSize);
      chunks.push(cleaned.slice(start, end));
      if (end >= cleaned.length) break;
      start = end - overlap;
    }
    return chunks;
  }

  private async indexTextIntoDocument(organizationId: string, documentId: string, rawText: string) {
    const chunks = this.chunkText(rawText);
    await this.prisma.aIDocumentChunk.deleteMany({ where: { documentId } });

    for (let i = 0; i < chunks.length; i++) {
      const content = chunks[i];
      const chunk = await this.prisma.aIDocumentChunk.create({
        data: {
          documentId,
          chunkIndex: i,
          content,
          tokenCount: Math.ceil(content.length / 4),
          metadata: {},
        },
      });

      const vector = await this.generateEmbedding(organizationId, content);
      if (vector) {
        const vectorLiteral = `[${vector.join(',')}]`;
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO "AIEmbedding" ("id", "chunkId", "dimensions", "embedding", "createdAt") VALUES (gen_random_uuid(), $1::uuid, $2, $3::vector, NOW())`,
          chunk.id,
          vector.length,
          vectorLiteral,
        );
      }
    }

    await this.prisma.aIDocument.update({
      where: { id: documentId },
      data: { status: 'READY', chunkCount: chunks.length, version: { increment: 1 } },
    });
  }

  async generateEmbedding(organizationId: string, text: string): Promise<number[] | null> {
    const provider = await this.prisma.aIProvider.findFirst({
      where: {
        organizationId,
        isEnabled: true,
        providerType: { in: [AIProviderType.OPENAI, AIProviderType.OPENROUTER, AIProviderType.CUSTOM_OPENAI] },
      },
      orderBy: { isDefault: 'desc' },
    });
    if (!provider) return null;

    try {
      const apiKey = this.cryptoService.decrypt(provider.encryptedApiKey);
      const base = (provider.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
      const res = await fetch(`${base}/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: text.slice(0, 8000),
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { data?: Array<{ embedding: number[] }> };
      return data.data?.[0]?.embedding || null;
    } catch (err) {
      this.logger.warn(`Embedding generation failed: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Retrieve top relevant chunks strictly scoped to organizationId and permitted knowledge bases.
   */
  async searchKnowledge(params: {
    organizationId: string;
    query: string;
    knowledgeBaseIds?: string[];
    limit?: number;
  }): Promise<Array<{ chunkId: string; documentId: string; documentTitle: string; content: string; score: number }>> {
    const limit = params.limit || 5;
    const queryVector = await this.generateEmbedding(params.organizationId, params.query);

    if (queryVector) {
      const vectorLiteral = `[${queryVector.join(',')}]`;
      const kbFilter = params.knowledgeBaseIds?.length
        ? `AND d."knowledgeBaseId" = ANY($3::uuid[])`
        : '';
      const sql = `
        SELECT c.id AS "chunkId", d.id AS "documentId", d.title AS "documentTitle", c.content,
               1 - (e.embedding <=> $1::vector) AS score
        FROM "AIEmbedding" e
        JOIN "AIDocumentChunk" c ON c.id = e."chunkId"
        JOIN "AIDocument" d ON d.id = c."documentId"
        WHERE d."organizationId" = $2::uuid
          AND d."isEnabled" = true
          AND d.status = 'READY'
          ${kbFilter}
        ORDER BY e.embedding <=> $1::vector
        LIMIT ${limit}
      `;
      const rows = params.knowledgeBaseIds?.length
        ? await this.prisma.$queryRawUnsafe<Array<{ chunkId: string; documentId: string; documentTitle: string; content: string; score: number }>>(
            sql,
            vectorLiteral,
            params.organizationId,
            params.knowledgeBaseIds,
          )
        : await this.prisma.$queryRawUnsafe<Array<{ chunkId: string; documentId: string; documentTitle: string; content: string; score: number }>>(
            sql,
            vectorLiteral,
            params.organizationId,
          );
      if (rows.length > 0) return rows;
    }

    // Keyword fallback when embeddings are unavailable
    const terms = params.query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2)
      .slice(0, 5);

    const chunks = await this.prisma.aIDocumentChunk.findMany({
      where: {
        document: {
          organizationId: params.organizationId,
          isEnabled: true,
          status: 'READY',
          ...(params.knowledgeBaseIds?.length
            ? { knowledgeBaseId: { in: params.knowledgeBaseIds } }
            : {}),
        },
        ...(terms.length
          ? {
              OR: terms.map((t) => ({ content: { contains: t, mode: 'insensitive' } })),
            }
          : {}),
      },
      include: { document: { select: { id: true, title: true } } },
      take: limit,
    });

    return chunks.map((c) => ({
      chunkId: c.id,
      documentId: c.document.id,
      documentTitle: c.document.title,
      content: c.content,
      score: 0.75,
    }));
  }

  async toggleDocument(organizationId: string, documentId: string, isEnabled: boolean) {
    const doc = await this.prisma.aIDocument.findFirst({
      where: { id: documentId, organizationId },
    });
    if (!doc) throw new NotFoundException('Document not found');
    return this.prisma.aIDocument.update({
      where: { id: documentId },
      data: { isEnabled },
    });
  }

  async deleteDocument(organizationId: string, documentId: string) {
    const doc = await this.prisma.aIDocument.findFirst({
      where: { id: documentId, organizationId },
    });
    if (!doc) throw new NotFoundException('Document not found');
    await this.prisma.aIDocument.delete({ where: { id: documentId } });
    return { ok: true };
  }
}
