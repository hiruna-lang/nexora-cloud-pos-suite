import { Module } from '@nestjs/common';
import { CommercialController } from './commercial.controller';
import { CommercialService } from './commercial.service';
import { ControlPlaneController } from './control-plane.controller';
import { ControlPlaneService } from './control-plane.service';

@Module({
  controllers: [ControlPlaneController, CommercialController],
  providers: [ControlPlaneService, CommercialService],
  exports: [ControlPlaneService, CommercialService],
})
export class TenantsModule {}
