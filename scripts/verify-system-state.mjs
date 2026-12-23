import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ControlPrismaClient } from '../database/control-plane/dist/index.js';
import { TenantPrismaClient } from '../database/tenant-schema/dist/index.js';

if (existsSync(resolve(process.cwd(), '.env')) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(resolve(process.cwd(), '.env'));
}

async function main() {
  const cp = new ControlPrismaClient({
    datasources: { db: { url: process.env['CONTROL_DATABASE_URL'] } },
  });
  const td = new TenantPrismaClient({
    datasources: { db: { url: process.env['DEFAULT_TENANT_DATABASE_URL'] } },
  });

  try {
    const [editions, admins, clients, demos] = await Promise.all([
      cp.productEdition.count(),
      cp.adminUser.count(),
      cp.client.count(),
      cp.demoAccount.count(),
    ]);
    const [branches, users, products, tables, shifts, sales, orders] = await Promise.all([
      td.branch.count(),
      td.user.count(),
      td.product.count(),
      td.restaurantTable.count(),
      td.registerShift.count(),
      td.sale.count(),
      td.restaurantOrder.count(),
    ]);

    const healthRes = await fetch('http://127.0.0.1:4000/api/v1/health');
    const apiHealth = healthRes.ok ? await healthRes.json() : { status: healthRes.status };

    process.stdout.write(
      `${JSON.stringify(
        {
          postgresqlMode: 'Docker Compose postgres:16-alpine (control :5432, tenant :5433, named Docker volumes)',
          controlPlaneDb: { editions, admins, clients, demos },
          tenantDemoDb: { branches, users, products, tables, shifts, sales, orders },
          apiHealth,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    await cp.$disconnect();
    await td.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
