import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  consignmentActionSchema,
  createSchoolBooklistSchema,
  receiveConsignmentStockSchema,
  upsertBookMetadataSchema,
  type ConsignmentActionInput,
  type CreateSchoolBooklistInput,
  type ReceiveConsignmentStockInput,
  type UpsertBookMetadataInput,
} from '@nexora/validation';
import {
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { BookshopService } from './bookshop.service';

@ApiTags('Product 13 — Bookshop POS (ISBN Validation, Booklists & Segregated Consignment)')
@Controller('bookshop')
@RequireModules('bookshop.isbn')
export class BookshopController {
  constructor(private readonly bookshopService: BookshopService) {}

  @Get('books')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  searchBooks(
    @Req() req: TenantScopedRequest,
    @Query('query') query?: string,
    @Query('publisher') publisher?: string,
    @Query('schoolGrade') schoolGrade?: string,
    @Query('subject') subject?: string,
    @Query('isStationery') isStationery?: string,
  ) {
    return this.bookshopService.searchBooks(req.tenantDb!, {
      query,
      publisher,
      schoolGrade,
      subject,
      isStationery:
        isStationery === 'true' ? true : isStationery === 'false' ? false : undefined,
    });
  }

  @Post('books/metadata')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  upsertMetadata(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertBookMetadataSchema)) body: UpsertBookMetadataInput,
  ) {
    return this.bookshopService.upsertBookMetadata({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('booklists')
  @RequirePermissions(PERMISSIONS.PRODUCT_READ)
  listBooklists(@Req() req: TenantScopedRequest, @Query('schoolGrade') schoolGrade?: string) {
    return this.bookshopService.listSchoolBooklists(req.tenantDb!, schoolGrade);
  }

  @Post('booklists')
  @RequirePermissions(PERMISSIONS.PRODUCT_WRITE)
  createBooklist(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSchoolBooklistSchema)) body: CreateSchoolBooklistInput,
  ) {
    return this.bookshopService.createSchoolBooklist({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('consignments')
  @RequireModules('bookshop.consignment')
  @RequirePermissions(PERMISSIONS.CONSIGNMENT_MANAGE)
  listConsignments(
    @Req() req: TenantScopedRequest,
    @Query('supplierId') supplierId?: string,
    @Query('status') status?: string,
  ) {
    return this.bookshopService.listConsignmentStock(req.tenantDb!, supplierId, status);
  }

  @Post('consignments/receive')
  @RequireModules('bookshop.consignment')
  @RequirePermissions(PERMISSIONS.CONSIGNMENT_MANAGE)
  receiveConsignment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(receiveConsignmentStockSchema)) body: ReceiveConsignmentStockInput,
  ) {
    return this.bookshopService.receiveConsignmentStock({
      db: req.tenantDb!,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('consignments/:consignmentId/sell')
  @RequireModules('bookshop.consignment')
  @RequirePermissions(PERMISSIONS.CONSIGNMENT_MANAGE)
  sellConsignment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('consignmentId') consignmentId: string,
    @Body(new ZodValidationPipe(consignmentActionSchema)) body: ConsignmentActionInput,
  ) {
    return this.bookshopService.recordConsignmentSale({
      db: req.tenantDb!,
      consignmentId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('consignments/:consignmentId/return')
  @RequireModules('bookshop.consignment')
  @RequirePermissions(PERMISSIONS.CONSIGNMENT_MANAGE)
  returnConsignment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('consignmentId') consignmentId: string,
    @Body(new ZodValidationPipe(consignmentActionSchema)) body: ConsignmentActionInput,
  ) {
    return this.bookshopService.returnUnsoldConsignment({
      db: req.tenantDb!,
      consignmentId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Post('consignments/:consignmentId/settle')
  @RequireModules('bookshop.consignment')
  @RequirePermissions(PERMISSIONS.CONSIGNMENT_MANAGE)
  settleConsignment(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('consignmentId') consignmentId: string,
    @Body(new ZodValidationPipe(consignmentActionSchema)) body: ConsignmentActionInput,
  ) {
    return this.bookshopService.settleConsignment({
      db: req.tenantDb!,
      consignmentId,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('reports/summary')
  @RequireModules('bookshop.consignment')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  getSummary(@Req() req: TenantScopedRequest) {
    return this.bookshopService.getConsignmentAndBookReports(req.tenantDb!);
  }
}
