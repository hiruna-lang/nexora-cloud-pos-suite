import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { TradeController } from './trade.controller';
import { TradeService } from './trade.service';

@Module({
  imports: [InventoryModule],
  controllers: [TradeController],
  providers: [TradeService],
  exports: [TradeService],
})
export class TradeModule {}
