import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ControlPrismaClient } from '@nexora/db-control';
import { getEnv } from '../config/env';

@Injectable()
export class ControlPrismaService extends ControlPrismaClient implements OnModuleDestroy {
  constructor() {
    const env = getEnv();
    super({
      datasources: env.CONTROL_DATABASE_URL
        ? { db: { url: env.CONTROL_DATABASE_URL } }
        : undefined,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
