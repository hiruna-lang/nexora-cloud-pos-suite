import { Global, Module } from '@nestjs/common';
import { CryptoService } from './crypto/crypto.service';
import { IdempotencyService } from './idempotency/idempotency.service';
import { ControlPrismaService } from './prisma/control-prisma.service';
import { TenantConnectionManager } from './prisma/tenant-connection-manager.service';

@Global()
@Module({
  providers: [
    CryptoService,
    ControlPrismaService,
    TenantConnectionManager,
    IdempotencyService,
  ],
  exports: [
    CryptoService,
    ControlPrismaService,
    TenantConnectionManager,
    IdempotencyService,
  ],
})
export class CommonModule {}
