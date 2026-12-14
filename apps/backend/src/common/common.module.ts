import { Global, Module } from '@nestjs/common';
import { CryptoService } from './crypto.service';
import { AuditService } from './audit.service';
import { StorageService } from './storage.service';

@Global()
@Module({
  providers: [CryptoService, AuditService, StorageService],
  exports: [CryptoService, AuditService, StorageService],
})
export class CommonModule {}
