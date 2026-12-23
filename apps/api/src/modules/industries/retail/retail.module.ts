import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { RetailController } from './retail.controller';
import { RetailService } from './retail.service';

@Module({
  imports: [InventoryModule],
  controllers: [RetailController],
  providers: [RetailService],
  exports: [RetailService],
})
export class RetailModule {}
