import { Algorithm, hash } from '@node-rs/argon2';
import { PRODUCT_REGISTRY } from '@nexora/configuration';
import { DEFAULT_ROLE_PERMISSIONS, getRolesForProductEdition } from '@nexora/permissions';
import { PrismaClient } from '../generated/client';

const prisma = new PrismaClient();

/**
 * Isolated Restaurant POS Demo Sandbox Seed ("Ceylon Spice Kitchen — Demo").
 * Strictly separated from production deployments; sets isDemo = true so all
 * generated receipts carry the mandatory demonstration watermark.
 */
async function main(): Promise<void> {
  const isDemoSeed = process.env['SEED_IS_DEMO'] !== 'false';
  const restaurantEdition = PRODUCT_REGISTRY.restaurant;

  // 1. Tenant Settings
  await prisma.tenantSettings.upsert({
    where: { tenantId: 'demo-restaurant-tenant' },
    create: {
      tenantId: 'demo-restaurant-tenant',
      businessName: 'Ceylon Spice Kitchen (Demo)',
      address: '42 Galle Road, Colombo 03, Sri Lanka',
      phone: '+94112345678',
      email: 'demo-restaurant@nexorapos.lk',
      productEditionCode: 'restaurant',
      enabledModules: restaurantEdition.defaultModules,
      isDemo: isDemoSeed,
      currencyCode: 'LKR',
      timezone: 'Asia/Colombo',
      defaultServiceChargeBps: 1000, // 10%
      allowNegativeStock: false,
      ingredientDeductionPolicy: 'ON_SALE',
    },
    update: {},
  });

  // 2. Branch, Warehouse, Terminal
  const branch = await prisma.branch.upsert({
    where: { code: 'CMB-MAIN' },
    create: {
      code: 'CMB-MAIN',
      name: 'Colombo 03 — Flagship Restaurant',
      address: '42 Galle Road, Colombo 03',
      phone: '+94112345678',
    },
    update: {},
  });

  const warehouse = await prisma.warehouse.upsert({
    where: { code: 'WH-CMB-01' },
    create: {
      branchId: branch.id,
      code: 'WH-CMB-01',
      name: 'Main Kitchen Pantry & Bar Store',
      isDefault: true,
    },
    update: {},
  });

  await prisma.terminal.upsert({
    where: { code: 'POS-01' },
    create: {
      branchId: branch.id,
      code: 'POS-01',
      name: 'Main Counter Register 01',
    },
    update: {},
  });

  // 3. Roles scoped strictly to Restaurant POS edition
  const roleCodes = getRolesForProductEdition('restaurant');
  for (const roleCode of roleCodes) {
    await prisma.role.upsert({
      where: { code: roleCode },
      create: {
        code: roleCode,
        name: roleCode.replace(/_/g, ' '),
        permissions: [...DEFAULT_ROLE_PERMISSIONS[roleCode]],
      },
      update: {
        permissions: [...DEFAULT_ROLE_PERMISSIONS[roleCode]],
      },
    });
  }

  // 4. Demo users (credentials supplied via env or demo-only non-production passphrase)
  const seedPass =
    process.env['SEED_DEMO_PASSWORD'] ??
    (isDemoSeed ? 'DemoRestaurant#2026' : undefined);
  if (!seedPass) {
    throw new Error('SEED_DEMO_PASSWORD must be provided for non-demo seeding');
  }
  const passwordHash = await hash(seedPass, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const cashierPinHash = await hash('1234', {
    algorithm: Algorithm.Argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const demoUsers = [
    { email: 'owner@demo.nexorapos.lk', fullName: 'Dinesh Perera (Manager)', role: 'BRANCH_MANAGER' },
    { email: 'cashier@demo.nexorapos.lk', fullName: 'Nimasha Silva (Cashier)', role: 'CASHIER' },
    { email: 'waiter@demo.nexorapos.lk', fullName: 'Kasun Bandara (Waiter)', role: 'WAITER' },
    { email: 'kitchen@demo.nexorapos.lk', fullName: 'Chef Roshan (Kitchen)', role: 'KITCHEN_STAFF' },
  ];

  const extraOwnerEmail = process.env['SEED_ADDITIONAL_OWNER_EMAIL']?.trim().toLowerCase();
  if (extraOwnerEmail) {
    demoUsers.unshift({
      email: extraOwnerEmail,
      fullName: 'Hiruna Wettasinghe (Business Owner)',
      role: 'BUSINESS_OWNER',
    });
  }

  for (const u of demoUsers) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      create: {
        email: u.email,
        fullName: u.fullName,
        passwordHash,
        cashierPinHash,
      },
      update: {},
    });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: u.role } });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: role.id } },
      create: { userId: user.id, roleId: role.id },
      update: {},
    });
    await prisma.userBranch.upsert({
      where: { userId_branchId: { userId: user.id, branchId: branch.id } },
      create: { userId: user.id, branchId: branch.id },
      update: {},
    });
  }

  // 5. Tax Rules & Units
  const vatRule = await prisma.taxRule.upsert({
    where: { code: 'VAT-18-EXCL' },
    create: {
      code: 'VAT-18-EXCL',
      name: 'Standard VAT (18% Exclusive — Configurable)',
      rateBps: 1800,
      isInclusive: false,
    },
    update: {},
  });

  const uomPortion = await prisma.unitOfMeasure.upsert({
    where: { code: 'PORTION' },
    create: { code: 'PORTION', name: 'Portion / Plate', allowDecimal: false },
    update: {},
  });
  const uomKg = await prisma.unitOfMeasure.upsert({
    where: { code: 'KG' },
    create: { code: 'KG', name: 'Kilogram', allowDecimal: true },
    update: {},
  });

  // 6. Dining Areas & Floor Plan Tables (idempotent check)
  const existingAreas = await prisma.diningArea.count({ where: { branchId: branch.id } });
  if (existingAreas === 0) {
    const mainHall = await prisma.diningArea.create({
      data: { branchId: branch.id, name: 'Main Dining Hall', sortOrder: 1 },
    });
    const garden = await prisma.diningArea.create({
      data: { branchId: branch.id, name: 'Courtyard Terrace', sortOrder: 2 },
    });

    const tables = [
      { areaId: mainHall.id, code: 'T-01', name: 'Table 01', capacity: 4, posX: 0, posY: 0 },
      { areaId: mainHall.id, code: 'T-02', name: 'Table 02', capacity: 4, posX: 1, posY: 0 },
      { areaId: mainHall.id, code: 'T-03', name: 'Table 03', capacity: 6, posX: 2, posY: 0 },
      { areaId: mainHall.id, code: 'T-04', name: 'Table 04', capacity: 2, posX: 0, posY: 1 },
      { areaId: garden.id, code: 'G-01', name: 'Garden 01', capacity: 6, posX: 0, posY: 0 },
      { areaId: garden.id, code: 'G-02', name: 'Garden 02', capacity: 8, posX: 1, posY: 0 },
    ];

    for (const t of tables) {
      await prisma.restaurantTable.upsert({
        where: { branchId_code: { branchId: branch.id, code: t.code } },
        create: {
          branchId: branch.id,
          diningAreaId: t.areaId,
          code: t.code,
          name: t.name,
          capacity: t.capacity,
          posX: t.posX,
          posY: t.posY,
        },
        update: {},
      });
    }
  }

  // 7. Categories, Menu Items (with Sinhala + English), Modifiers & Initial Stock (idempotent check)
  const existingProducts = await prisma.product.count();
  if (existingProducts > 0) {
    return;
  }
  const catMains = await prisma.category.create({ data: { name: 'Sri Lankan Mains', sortOrder: 1 } });
  const catDrinks = await prisma.category.create({ data: { name: 'Beverages & Bar', sortOrder: 2 } });
  const catIngredients = await prisma.category.create({ data: { name: 'Kitchen Ingredients', sortOrder: 3 } });

  const spiceGroup = await prisma.modifierGroup.create({
    data: {
      name: 'Spice Level',
      minSelect: 0,
      maxSelect: 1,
      modifiers: {
        create: [
          { name: 'Mild', priceDeltaMinor: 0n },
          { name: 'Medium Spicy', priceDeltaMinor: 0n },
          { name: 'Extra Spicy (Sri Lankan)', priceDeltaMinor: 0n },
          { name: 'Add Fried Egg', priceDeltaMinor: 18000n },
          { name: 'Extra Cheese', priceDeltaMinor: 35000n },
        ],
      },
    },
  });

  // Ingredient SKU for Recipe demo
  const chickenProd = await prisma.product.create({
    data: {
      name: 'Fresh Chicken Breast (Raw)',
      categoryId: catIngredients.id,
      unitOfMeasureId: uomKg.id,
      itemType: 'STOCK',
      variants: {
        create: {
          sku: 'ING-CHKN-KG',
          name: 'Fresh Chicken Breast (kg)',
          costMinor: 165000n, // LKR 1,650 / kg
          sellingPriceMinor: 0n,
          reorderLevel: '5.0000',
        },
      },
    },
    include: { variants: true },
  });

  const chickenVariant = chickenProd.variants[0]!;
  await prisma.inventoryBalance.upsert({
    where: {
      warehouseId_variantId: { warehouseId: warehouse.id, variantId: chickenVariant.id },
    },
    create: {
      warehouseId: warehouse.id,
      variantId: chickenVariant.id,
      quantityOnHand: '25.0000',
      weightedAvgCostMinor: 165000n,
    },
    update: {},
  });

  const menuItems = [
    {
      name: 'Chicken Kottu Roti / චිකන් කොත්තු',
      sku: 'MNU-KOTTU-CHKN',
      barcode: '8901001000011',
      price: 165000n, // LKR 1,650.00
      cost: 68000n,
      catId: catMains.id,
      station: 'KITCHEN' as const,
      qty: '50.0000',
      attachSpice: true,
    },
    {
      name: 'Lamprais (Special Banana Leaf)',
      sku: 'MNU-LAMPRAIS',
      barcode: '8901001000028',
      price: 245000n, // LKR 2,450.00
      cost: 112000n,
      catId: catMains.id,
      station: 'KITCHEN' as const,
      qty: '30.0000',
      attachSpice: true,
    },
    {
      name: 'Black Pork Curry & Roast Paan',
      sku: 'MNU-PORK-PAAN',
      barcode: '8901001000035',
      price: 195000n,
      cost: 84000n,
      catId: catMains.id,
      station: 'KITCHEN' as const,
      qty: '40.0000',
      attachSpice: true,
    },
    {
      name: 'Fresh Lime Soda / දෙහි සෝඩා',
      sku: 'DRK-LIME-SODA',
      barcode: '8901001000042',
      price: 45000n, // LKR 450.00
      cost: 11000n,
      catId: catDrinks.id,
      station: 'BAR' as const,
      qty: '100.0000',
      attachSpice: false,
    },
    {
      name: 'Ceylon Iced Tea (Passion Fruit)',
      sku: 'DRK-ICED-TEA',
      barcode: '8901001000059',
      price: 55000n,
      cost: 14000n,
      catId: catDrinks.id,
      station: 'BAR' as const,
      qty: '80.0000',
      attachSpice: false,
    },
  ];

  for (const m of menuItems) {
    const product = await prisma.product.create({
      data: {
        name: m.name,
        categoryId: m.catId,
        unitOfMeasureId: uomPortion.id,
        taxRuleId: vatRule.id,
        itemType: 'STOCK',
        kitchenStation: m.station,
        isFavourite: true,
        modifierGroups: m.attachSpice
          ? { create: { modifierGroupId: spiceGroup.id } }
          : undefined,
        variants: {
          create: {
            sku: m.sku,
            name: m.name,
            costMinor: m.cost,
            sellingPriceMinor: m.price,
            reorderLevel: '5.0000',
            barcodes: { create: { barcode: m.barcode } },
          },
        },
      },
      include: { variants: true },
    });

    const variant = product.variants[0]!;
    await prisma.inventoryBalance.create({
      data: {
        warehouseId: warehouse.id,
        variantId: variant.id,
        quantityOnHand: m.qty,
        weightedAvgCostMinor: m.cost,
      },
    });

    if (m.sku === 'MNU-KOTTU-CHKN') {
      await prisma.recipe.create({
        data: {
          variantId: variant.id,
          yieldQty: '1.0000',
          notes: 'Standard 1 portion Chicken Kottu recipe (0.25kg chicken)',
          ingredients: {
            create: {
              ingredientVariantId: chickenVariant.id,
              quantityPerYield: '0.2500',
            },
          },
        },
      });
    }
  }

  // 8. Demo Supplier & Customer
  await prisma.supplier.upsert({
    where: { code: 'SUP-001' },
    create: {
      code: 'SUP-001',
      name: 'Lanka Fresh Produce Distributors',
      contactName: 'Sunil Jayawardena',
      phone: '+94112998877',
      address: 'Peliyagoda Manning Market, Sri Lanka',
    },
    update: {},
  });

  await prisma.customer.upsert({
    where: { code: 'CUST-WALKIN' },
    create: {
      code: 'CUST-WALKIN',
      name: 'Walk-in Guest',
      phone: '+94700000000',
    },
    update: {},
  });
}

main()
  .catch((err) => {
    console.error('Tenant demo seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
