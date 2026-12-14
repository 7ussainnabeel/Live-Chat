import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as path from 'path';
import { v4 as uuid } from 'uuid';

const ALLOWED_MIME_PREFIXES = [
  'image/',
  'video/',
  'audio/',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument',
  'application/vnd.ms-excel',
  'text/plain',
  'text/csv',
  'text/markdown',
];

@Injectable()
export class StorageService {
  private readonly uploadDir: string;
  private readonly maxBytes = 25 * 1024 * 1024; // 25MB

  constructor(private readonly config: ConfigService) {
    this.uploadDir = this.config.get<string>('UPLOAD_DIR') || path.resolve(process.cwd(), 'uploads');
  }

  validateFile(mimeType: string, sizeBytes: number) {
    if (sizeBytes > this.maxBytes) {
      throw new BadRequestException(`File size exceeds 25MB limit`);
    }
    const allowed = ALLOWED_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix));
    if (!allowed) {
      throw new BadRequestException(`Unsupported file type: ${mimeType}`);
    }
  }

  async saveBuffer(params: {
    organizationId: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ storageKey: string; url: string; sizeBytes: number }> {
    this.validateFile(params.mimeType, params.buffer.length);
    const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `${params.organizationId}/${uuid()}-${safeName}`;
    const fullPath = path.join(this.uploadDir, storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.buffer);

    const baseUrl = this.config.get<string>('PUBLIC_API_URL') || 'http://localhost:3001';
    return {
      storageKey,
      url: `${baseUrl}/api/files/${encodeURIComponent(storageKey)}`,
      sizeBytes: params.buffer.length,
    };
  }

  async readBuffer(storageKey: string): Promise<Buffer> {
    const normalized = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.join(this.uploadDir, normalized);
    return fs.readFile(fullPath);
  }
}
