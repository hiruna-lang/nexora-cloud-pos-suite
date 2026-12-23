import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  createProductSchema,
  paginationQuerySchema,
  type CreateProductInput,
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
