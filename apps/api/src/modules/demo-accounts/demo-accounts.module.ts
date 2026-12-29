import { Module } from '@nestjs/common';
import { TenantsModule } from '../tenants/tenants.module';
import { DemoPortalController } from './demo-portal.controller';

@Module({
  imports: [TenantsModule],
  controllers: [DemoPortalController],
})
export class DemoAccountsModule {}
