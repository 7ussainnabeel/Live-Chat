import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AiProviderAdapter } from './ai-provider.adapter';
import { KnowledgeService } from './knowledge.service';
import { AiToolsService } from './ai-tools.service';
import { AiOrchestratorService } from './ai-orchestrator.service';

@Module({
  controllers: [AiController],
  providers: [AiProviderAdapter, KnowledgeService, AiToolsService, AiOrchestratorService],
  exports: [AiProviderAdapter, KnowledgeService, AiToolsService, AiOrchestratorService],
})
export class AiModule {}
