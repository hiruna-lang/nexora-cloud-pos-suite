import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import {
  DOCUMENT_TYPES,
  updateDocumentTemplateSchema,
  type DocumentTypeCode,
  type UpdateDocumentTemplateInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  CurrentTenant,
  CurrentUser,
  RequireModules,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { DocumentsService } from './documents.service';

const documentTypeSchema = z.enum(DOCUMENT_TYPES);

@ApiTags('Document Templates')
@Controller('documents')
@RequireModules('core.printing')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('templates')
  @RequirePermissions(PERMISSIONS.SETTINGS_READ)
  templates(@Req() req: TenantScopedRequest) {
    return this.documents.listTemplates(req.tenantDb!);
  }

  @Put('templates/:type')
  @RequirePermissions(PERMISSIONS.SETTINGS_UPDATE)
  update(
    @Req() req: TenantScopedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Param('type', new ZodValidationPipe(documentTypeSchema)) documentType: DocumentTypeCode,
    @Body(new ZodValidationPipe(updateDocumentTemplateSchema)) body: UpdateDocumentTemplateInput,
  ) {
    return this.documents.updateTemplate({
      db: req.tenantDb!,
      documentType,
      input: body,
      actorUserId: user.id,
    });
  }

  @Get('picking-lists/:salesOrderId')
  @RequireModules('core.printing', 'hardware.quotations')
  @RequirePermissions(PERMISSIONS.SALES_READ, PERMISSIONS.PRINT_EXECUTE)
  pickingList(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('salesOrderId') salesOrderId: string,
  ) {
    return this.documents.pickingList({ db: req.tenantDb!, tenant, user, salesOrderId });
  }

  @Get(':type/:id')
  @RequirePermissions(PERMISSIONS.SALES_READ, PERMISSIONS.PRINT_EXECUTE)
  render(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('type', new ZodValidationPipe(documentTypeSchema)) documentType: DocumentTypeCode,
    @Param('id') id: string,
  ) {
    return this.documents.render({ db: req.tenantDb!, tenant, user, documentType, id });
  }
}
