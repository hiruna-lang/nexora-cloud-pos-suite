import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CommonModule } from './common/common.module';
import { getEnv } from './common/config/env';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { BranchScopeGuard } from './common/guards/branch-scope.guard';
import { PermissionAndEntitlementGuard } from './common/guards/permission-entitlement.guard';
import { SessionAuthGuard } from './common/guards/session-auth.guard';
import { TenantResolutionGuard } from './common/guards/tenant-resolution.guard';
import { AuthModule } from './modules/authentication/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CustomersModule } from './modules/customers/customers.module';
import { DemoAccountsModule } from './modules/demo-accounts/demo-accounts.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { HealthModule } from './modules/health/health.module';
import { AutoPartsModule } from './modules/industries/auto-parts/auto-parts.module';
import { BakeryModule } from './modules/industries/bakery/bakery.module';
import { BookshopModule } from './modules/industries/bookshop/bookshop.module';
import { CafeModule } from './modules/industries/cafe/cafe.module';
import { CosmeticsModule } from './modules/industries/cosmetics/cosmetics.module';
import { FashionModule } from './modules/industries/fashion/fashion.module';
import { HealthcareModule } from './modules/industries/healthcare/healthcare.module';
import { MobileModule } from './modules/industries/mobile/mobile.module';
import { RestaurantModule } from './modules/industries/restaurant/restaurant.module';
import { RetailModule } from './modules/industries/retail/retail.module';
import { SalonModule } from './modules/industries/salon/salon.module';
import { SupermarketModule } from './modules/industries/supermarket/supermarket.module';
import { TradeModule } from './modules/industries/trade/trade.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OfflineSyncModule } from './modules/offline-sync/offline-sync.module';
import { PrintingModule } from './modules/printing/printing.module';
import { ProductsModule } from './modules/products/products.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { ReportsModule } from './modules/reports/reports.module';
import { ReturnsModule } from './modules/returns/returns.module';
import { SalesModule } from './modules/sales/sales.module';
import { ShiftsModule } from './modules/shifts/shifts.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { UsersModule } from './modules/users/users.module';

const env = getEnv();

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: env.THROTTLE_TTL_SECONDS * 1000,
        limit: env.THROTTLE_LIMIT,
      },
    ]),
    CommonModule,
    HealthModule,
    AuthModule,
    BranchesModule,
    ProductsModule,
    InventoryModule,
    PurchasingModule,
    CustomersModule,
    ExpensesModule,
    ShiftsModule,
    SalesModule,
    OfflineSyncModule,
    ReturnsModule,
    ReportsModule,
    PrintingModule,
    UsersModule,
    TenantsModule,
    DemoAccountsModule,
    RestaurantModule,
    RetailModule,
    FashionModule,
    SupermarketModule,
    TradeModule,
    MobileModule,
    AutoPartsModule,
    BookshopModule,
    CosmeticsModule,
    BakeryModule,
    CafeModule,
    SalonModule,
    HealthcareModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: TenantResolutionGuard },
    { provide: APP_GUARD, useClass: SessionAuthGuard },
    { provide: APP_GUARD, useClass: PermissionAndEntitlementGuard },
    { provide: APP_GUARD, useClass: BranchScopeGuard },
  ],
})
export class AppModule {}
