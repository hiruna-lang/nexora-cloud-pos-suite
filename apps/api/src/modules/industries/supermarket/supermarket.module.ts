import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { SupermarketController } from './supermarket.controller';
import { SupermarketService } from './supermarket.service';

@Module({
  imports: [InventoryModule],
  controllers: [SupermarketController],
  providers: [SupermarketService],
  exports: [SupermarketService],
})
export class SupermarketModule {}
