import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { RestaurantKdsGateway } from './restaurant-kds.gateway';
import { RestaurantController } from './restaurant.controller';
import { RestaurantService } from './restaurant.service';

@Module({
  imports: [InventoryModule],
  controllers: [RestaurantController],
  providers: [RestaurantService, RestaurantKdsGateway],
  exports: [RestaurantService, RestaurantKdsGateway],
})
export class RestaurantModule {}
