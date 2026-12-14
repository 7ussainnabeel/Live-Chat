import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { StorageService } from './storage.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('files')
export class FilesController {
  constructor(
    private readonly storage: StorageService,
    private readonly prisma: PrismaService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    const saved = await this.storage.saveBuffer({
      organizationId: user.organizationId,
      fileName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    });

    const attachment = await this.prisma.messageAttachment.create({
      data: {
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: saved.sizeBytes,
        storageKey: saved.storageKey,
        url: saved.url,
      },
    });
    return attachment;
  }

  @Get(':storageKey')
  async downloadFile(@Param('storageKey') storageKey: string, @Res() res: Response) {
    const decoded = decodeURIComponent(storageKey);
    const buffer = await this.storage.readBuffer(decoded);
    res.send(buffer);
  }
}
