import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createProductSchema,
  createScheduledPriceSchema,
  paginationQuerySchema,
  updateVariantSchema,
  type CreateProductInput,
  type CreateScheduledPriceInput,
  type UpdateVariantInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ProductsService } from './products.service';

@ApiTags('Products & Catalogue')
@Controller('products')
@RequireModules('core.catalogue')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  list(
    @Req() req: TenantScopedRequest,
    @Query('warehouseId') warehouseId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('favouritesOnly') favouritesOnly?: string,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number; search?: string },
  ) {
    return this.productsService.listCatalogue({
      db: req.tenantDb!,
      warehouseId,
      categoryId,
      favouritesOnly: favouritesOnly === 'true',
      search: pagination?.search,
      page: pagination?.page ?? 1,
      pageSize: pagination?.pageSize ?? 25,
    });
  }

  @Get('taxonomy')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  taxonomy(@Req() req: TenantScopedRequest) {
    return this.productsService.listTaxonomy(req.tenantDb!);
  }

  @Get('scheduled-prices')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  scheduledPrices(@Req() req: TenantScopedRequest, @CurrentUser() user: AuthenticatedUser) {
    return this.productsService.listScheduledPrices(req.tenantDb!, user.branchIds);
  }

  @Post('scheduled-prices')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  schedulePrice(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createScheduledPriceSchema)) body: CreateScheduledPriceInput,
  ) {
    return this.productsService.createScheduledPrice({ db: req.tenantDb!, input: body, user });
  }

  @Post('scheduled-prices/:id/cancel')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  cancelScheduledPrice(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.productsService.cancelScheduledPrice({ db: req.tenantDb!, id, user });
  }

  @Patch('variants/:variantId')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  updateVariant(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(updateVariantSchema)) body: UpdateVariantInput,
  ) {
    return this.productsService.updateVariant({
      db: req.tenantDb!,
      variantId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('barcode/:code')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  lookupBarcode(
    @Req() req: TenantScopedRequest,
    @Param('code') code: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.productsService.lookupByBarcode(req.tenantDb!, code, warehouseId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  create(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
  ) {
    return this.productsService.createProduct({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }
}
