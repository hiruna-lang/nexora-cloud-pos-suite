import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { BakeryController } from './bakery.controller';
import { BakeryService } from './bakery.service';

@Module({
  imports: [InventoryModule],
  controllers: [BakeryController],
  providers: [BakeryService],
  exports: [BakeryService],
})
export class BakeryModule {}
