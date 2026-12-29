import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { PrintingController } from './printing.controller';
import { PrintingService } from './printing.service';

@Module({
  controllers: [PrintingController, DocumentsController],
  providers: [PrintingService, DocumentsService],
  exports: [PrintingService],
})
export class PrintingModule {}
