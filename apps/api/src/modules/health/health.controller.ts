import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { getEnv } from '../../common/config/env';
import { Public } from '../../common/decorators/auth.decorators';
import { TenantConnectionManager } from '../../common/prisma/tenant-connection-manager.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly poolManager: TenantConnectionManager) {}

  @Public()
  @Get()
  liveness() {
    const env = getEnv();
    return {
      status: 'ok',
      service: 'nexora-cloud-pos-api',
      version: env.APP_VERSION,
      environment: env.NODE_ENV,
      activeTenantPools: this.poolManager.getActivePoolCount(),
      timestampUtc: new Date().toISOString(),
    };
  }
}
