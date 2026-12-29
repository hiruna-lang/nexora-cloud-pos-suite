import {DevicesController,AdminDevicesController} from './devices.controller';
import {DevicesService} from './devices.service';
import { Module } from '@nestjs/common';
import { PrintingController } from './printing.controller';
import { PrintingService } from './printing.service';

@Module({
  controllers: [PrintingController,DevicesController,AdminDevicesController],
  providers: [PrintingService,DevicesService],
  exports: [PrintingService],
})
export class PrintingModule {}
