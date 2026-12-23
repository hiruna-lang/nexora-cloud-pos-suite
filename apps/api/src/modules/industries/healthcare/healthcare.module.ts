import { Module } from '@nestjs/common';
import { InventoryModule } from '../../inventory/inventory.module';
import { HealthcareController } from './healthcare.controller';
import { HealthcareService } from './healthcare.service';

@Module({
  imports: [InventoryModule],
  controllers: [HealthcareController],
  providers: [HealthcareService],
  exports: [HealthcareService],
})
export class HealthcareModule {}
