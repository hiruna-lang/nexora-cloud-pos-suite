import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { FashionController } from './fashion.controller';
import { FashionService } from './fashion.service';

@Module({
  imports: [InventoryModule],
  controllers: [FashionController],
  providers: [FashionService],
  exports: [FashionService],
})
export class FashionModule {}
