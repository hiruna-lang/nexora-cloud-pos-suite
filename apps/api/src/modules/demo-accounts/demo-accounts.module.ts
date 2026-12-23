import { Module } from '@nestjs/common';
import { DemoPortalController } from './demo-portal.controller';

@Module({
  controllers: [DemoPortalController],
})
export class DemoAccountsModule {}
