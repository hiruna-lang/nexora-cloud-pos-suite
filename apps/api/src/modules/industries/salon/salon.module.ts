import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { SalonController } from './salon.controller';
import { SalonService } from './salon.service';

@Module({
  imports: [InventoryModule],
  controllers: [SalonController],
  providers: [SalonService],
  exports: [SalonService],
})
export class SalonModule {}
