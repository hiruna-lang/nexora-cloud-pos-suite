import { Module } from '@nestjs/common';
import { AdminDevicesController, DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { PrintingController } from './printing.controller';
import { PrintingService } from './printing.service';

@Module({
  controllers: [PrintingController, DocumentsController, DevicesController, AdminDevicesController],
  providers: [PrintingService, DocumentsService, DevicesService],
  exports: [PrintingService],
})
export class PrintingModule {}
