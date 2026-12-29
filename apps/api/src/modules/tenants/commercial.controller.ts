import { Body, Controller, Get, Header, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  acceptCommercialQuotationSchema,
  addLeadActivitySchema,
  addOfferingPriceSchema,
  cancelSubscriptionSchema,
  changeSubscriptionPlanSchema,
  createCommercialQuotationSchema,
  createNexoraCreditSchema,
  createOfferingSchema,
  renewSubscriptionSchema,
  updateLeadSchema,
  updateOfferingSchema,
  type AcceptCommercialQuotationInput,
  type AddLeadActivityInput,
  type AddOfferingPriceInput,
  type CancelSubscriptionInput,
  type ChangeSubscriptionPlanInput,
  type CreateCommercialQuotationInput,
  type CreateNexoraCreditInput,
  type CreateOfferingInput,
  type RenewSubscriptionInput,
  type UpdateLeadInput,
  type UpdateOfferingInput,
} from '@nexora/validation';
import {
  ControlPlaneRoute,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CommercialService } from './commercial.service';

@ApiTags('Nexora Super Admin Commercial')
@ControlPlaneRoute()
@Controller('control-plane/commercial')
export class CommercialController {
  constructor(private readonly service: CommercialService) {}

  @Get('offerings')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  offerings() {
    return this.service.listOfferings();
  }

  @Post('offerings')
  @RequirePermissions(PERMISSIONS.CONTROL_PRODUCTS_MANAGE)
  createOffering(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createOfferingSchema)) body: CreateOfferingInput,
  ) {
    return this.service.createOffering({ input: body, adminUserId: admin.id });
  }

  @Patch('offerings/:offeringId')
  @RequirePermissions(PERMISSIONS.CONTROL_PRODUCTS_MANAGE)
  updateOffering(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('offeringId') offeringId: string,
    @Body(new ZodValidationPipe(updateOfferingSchema)) body: UpdateOfferingInput,
  ) {
    return this.service.updateOffering({ offeringId, input: body, adminUserId: admin.id });
  }

  @Post('offerings/:offeringId/prices')
  @RequirePermissions(PERMISSIONS.CONTROL_PRODUCTS_MANAGE)
  addPrice(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('offeringId') offeringId: string,
    @Body(new ZodValidationPipe(addOfferingPriceSchema)) body: AddOfferingPriceInput,
  ) {
    return this.service.addPriceVersion({ offeringId, input: body, adminUserId: admin.id });
  }

  @Patch('leads/:leadId')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  updateLead(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('leadId') leadId: string,
    @Body(new ZodValidationPipe(updateLeadSchema)) body: UpdateLeadInput,
  ) {
    return this.service.updateLead({ leadId, input: body, adminUserId: admin.id });
  }

  @Get('leads/:leadId/activities')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  leadActivities(@Param('leadId') leadId: string) {
    return this.service.listLeadActivities(leadId);
  }

  @Post('leads/:leadId/activities')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  addLeadActivity(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('leadId') leadId: string,
    @Body(new ZodValidationPipe(addLeadActivitySchema)) body: AddLeadActivityInput,
  ) {
    return this.service.addLeadActivity({ leadId, input: body, adminUserId: admin.id });
  }

  @Get('quotations')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  quotations() {
    return this.service.listQuotations();
  }

  @Post('quotations')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  createQuotation(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCommercialQuotationSchema))
    body: CreateCommercialQuotationInput,
  ) {
    return this.service.createQuotation({ input: body, adminUserId: admin.id });
  }

  @Get('quotations/:quotationId/export.csv')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nexora-quotation.csv"')
  exportQuotation(@Param('quotationId') quotationId: string) {
    return this.service.exportQuotationCsv(quotationId);
  }

  @Post('quotations/:quotationId/approve')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  approve(@CurrentUser() admin: AuthenticatedUser, @Param('quotationId') quotationId: string) {
    return this.service.decideQuotation({
      quotationId,
      decision: 'APPROVED',
      adminUserId: admin.id,
    });
  }

  @Post('quotations/:quotationId/reject')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  reject(@CurrentUser() admin: AuthenticatedUser, @Param('quotationId') quotationId: string) {
    return this.service.decideQuotation({
      quotationId,
      decision: 'REJECTED',
      adminUserId: admin.id,
    });
  }

  @Post('quotations/:quotationId/accept')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  accept(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('quotationId') quotationId: string,
    @Body(new ZodValidationPipe(acceptCommercialQuotationSchema))
    body: AcceptCommercialQuotationInput,
  ) {
    return this.service.acceptQuotation({ quotationId, input: body, adminUserId: admin.id });
  }

  @Post('subscriptions/lifecycle-sweep')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  sweep(@CurrentUser() admin: AuthenticatedUser) {
    return this.service.runLifecycleSweep(admin.id);
  }

  @Post('subscriptions/:subscriptionId/renew')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  renew(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('subscriptionId') subscriptionId: string,
    @Body(new ZodValidationPipe(renewSubscriptionSchema)) body: RenewSubscriptionInput,
  ) {
    return this.service.renewSubscription({ subscriptionId, input: body, adminUserId: admin.id });
  }

  @Post('subscriptions/:subscriptionId/change-plan')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  changePlan(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('subscriptionId') subscriptionId: string,
    @Body(new ZodValidationPipe(changeSubscriptionPlanSchema)) body: ChangeSubscriptionPlanInput,
  ) {
    return this.service.changePlan({ subscriptionId, input: body, adminUserId: admin.id });
  }

  @Post('subscriptions/:subscriptionId/cancel')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  cancel(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('subscriptionId') subscriptionId: string,
    @Body(new ZodValidationPipe(cancelSubscriptionSchema)) body: CancelSubscriptionInput,
  ) {
    return this.service.cancelSubscription({ subscriptionId, input: body, adminUserId: admin.id });
  }

  @Get('clients/:clientId/entitlements')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  entitlements(@Param('clientId') clientId: string) {
    return this.service.getClientEntitlements(clientId);
  }

  @Post('invoices/:invoiceId/credits')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  credit(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('invoiceId') invoiceId: string,
    @Body(new ZodValidationPipe(createNexoraCreditSchema)) body: CreateNexoraCreditInput,
  ) {
    return this.service.createCredit({ invoiceId, input: body, adminUserId: admin.id });
  }

  @Get('reports')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.service.getReport(from, to);
  }

  @Get('reports/invoices.csv')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nexora-platform-invoices.csv"')
  exportInvoices(@Query('from') from?: string, @Query('to') to?: string) {
    return this.service.exportInvoicesCsv(from, to);
  }
}
