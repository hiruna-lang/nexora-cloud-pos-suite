import { hash, Algorithm } from '@node-rs/argon2';
import { ALL_PRODUCT_EDITIONS } from '@nexora/configuration';
import { PrismaClient } from '../generated/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  // 1. Seed all 15 commercial POS products with honest readiness statuses
  for (const product of ALL_PRODUCT_EDITIONS) {
    await prisma.productEdition.upsert({
      where: { code: product.code },
      create: {
        code: product.code,
        displayOrder: product.order,
        name: product.name,
        category: product.category,
        shortDescription: product.shortDescription,
        defaultModules: product.defaultModules,
        readinessStatus: product.readinessStatus,
        demoPublished: product.demoPublished,
        requiresHealthcareBoundary: product.requiresHealthcareBoundary,
      },
      update: {
        displayOrder: product.order,
        name: product.name,
        category: product.category,
        shortDescription: product.shortDescription,
        defaultModules: product.defaultModules,
        readinessStatus: product.readinessStatus,
        demoPublished: product.demoPublished,
        requiresHealthcareBoundary: product.requiresHealthcareBoundary,
      },
    });
  }

  // 2. Seed initial Nexora Super Admin strictly from environment variables (never hardcoded prod secret)
  const adminEmail = process.env['SEED_SUPER_ADMIN_EMAIL'];
  const adminPassword = process.env['SEED_SUPER_ADMIN_PASSWORD'];
  if (adminEmail && adminPassword) {
    if (adminPassword.length < 12) {
      throw new Error('SEED_SUPER_ADMIN_PASSWORD must be at least 12 characters');
    }
    const passwordHash = await hash(adminPassword, {
      algorithm: Algorithm.Argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    await prisma.adminUser.upsert({
      where: { email: adminEmail.toLowerCase() },
      create: {
        email: adminEmail.toLowerCase(),
        fullName: 'Nexora Platform Administrator',
        role: 'NEXORA_SUPER_ADMIN',
        passwordHash,
      },
      update: {},
    });
  }

  // 3. Seed isolated Restaurant POS Instant Sandbox Demo reference
  const restaurantEdition = await prisma.productEdition.findUniqueOrThrow({
    where: { code: 'restaurant' },
  });

  await prisma.demoAccount.upsert({
    where: { subdomain: 'demo-restaurant' },
    create: {
      businessName: 'Ceylon Spice Kitchen (Demo)',
      contactName: 'Nexora Public Demo',
      contactEmail: 'demo@nexorapos.lk',
      contactPhone: '+94112000000',
      productEditionId: restaurantEdition.id,
      subdomain: 'demo-restaurant',
      databaseRef: 'demo_restaurant_sandbox',
      isInstantSandbox: true,
      enabledModules: restaurantEdition.defaultModules,
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      status: 'ACTIVE',
    },
    update: {},
  });
}

main()
  .catch((err) => {
    console.error('Control-plane seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
