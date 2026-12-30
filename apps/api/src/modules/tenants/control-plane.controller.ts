import { eventSchema, transitionSchema, pageSchema, limitSchema, allocationSchema } from './operations';
import { Body, Controller, Get, Header, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexora/permissions';
import type { AuthenticatedUser } from '@nexora/types';
import {
  approveSupportAccessGrantSchema,
  clientLifecycleTransitionSchema,
  convertTrialToClientSchema,
  createAdminUserSchema,
  createClientSchema,
  createContractSchema,
  createGovernanceRequestSchema,
  createNexoraInvoiceSchema,
  createPrivateTrialSchema,
  createSoftwareReleaseSchema,
  createSubscriptionSchema,
  createSupportTicketSchema,
  extendDemoSchema,
  paginationQuerySchema,
  provisionProductClientSchema,
  publishClientConfigRevisionSchema,
  recordBackupJobSchema,
  recordNexoraPaymentSchema,
  requestSupportAccessGrantSchema,
  updateClientOnboardingSchema,
  updateProductEditionSchema,
  updateSupportTicketSchema,
  upsertServerNodeSchema,
  validateModuleCombinationSchema,
  type ApproveSupportAccessGrantInput,
  type ClientLifecycleTransitionInput,
  type ConvertTrialToClientInput,
  type CreateAdminUserInput,
  type CreateClientInput,
  type CreateContractInput,
  type CreateGovernanceRequestInput,
  type CreateNexoraInvoiceInput,
  type CreatePrivateTrialInput,
  type CreateSoftwareReleaseInput,
  type CreateSubscriptionInput,
  type CreateSupportTicketInput,
  type ExtendDemoInput,
  type ProvisionProductClientInput,
  type PublishClientConfigRevisionInput,
  type RecordBackupJobInput,
  type RecordNexoraPaymentInput,
  type RequestSupportAccessGrantInput,
  type UpdateClientOnboardingInput,
  type UpdateProductEditionInput,
  type UpdateSupportTicketInput,
  type UpsertServerNodeInput,
  type ValidateModuleCombinationInput,
} from '@nexora/validation';
import { z } from 'zod';
import {
  ControlPlaneRoute,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ControlPlaneService } from './control-plane.service';

const queueDeploymentSchema = z
  .object({
    templateName: z.string().trim().min(3).max(80),
    targetVersion: z.string().trim().regex(/^\d+\.\d+\.\d+$/),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();

@ApiTags('Nexora Super Admin Control Plane')
@ControlPlaneRoute()
@Controller('control-plane')
export class ControlPlaneController {
  constructor(private readonly service: ControlPlaneService) {}

  @Get('overview')
  @RequirePermissions(PERMISSIONS.CONTROL_DASHBOARD_READ)
  overview() {
    return this.service.getOverviewMetrics();
  }

  @Get('products')
  @RequirePermissions(PERMISSIONS.CONTROL_DASHBOARD_READ)
  products() {
    return this.service.listProductEditions();
  }

  @Get('clients')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  clients(
    @Query('status') status?: string,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number; search?: string },
  ) {
    return this.service.listClients({
      status,
      search: pagination?.search,
      page: pagination?.page ?? 1,
      pageSize: pagination?.pageSize ?? 25,
    });
  }

  @Get('clients/export.csv')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nexora-clients.csv"')
  exportClients() {
    return this.service.exportClientsCsv();
  }

  @Post('clients')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  createClient(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createClientSchema)) body: CreateClientInput,
  ) {
    return this.service.createClient({ input: body, adminUserId: admin.id });
  }

  @Post('clients/:clientId/deployments')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  queueDeployment(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(queueDeploymentSchema))
    body: z.infer<typeof queueDeploymentSchema>,
  ) {
    return this.service.queueAllowlistedDeployment({
      clientId,
      templateName: body.templateName,
      targetVersion: body.targetVersion,
      idempotencyKey: body.idempotencyKey,
      adminUserId: admin.id,
    });
  }

  @Get('demos')
  @RequirePermissions(PERMISSIONS.CONTROL_DEMO_MANAGE)
  listDemos() {
    return this.service.listDemoAccounts();
  }

  @Post('demos/:demoId/revoke')
  @RequirePermissions(PERMISSIONS.CONTROL_DEMO_MANAGE)
  revokeDemo(@CurrentUser() admin: AuthenticatedUser, @Param('demoId') demoId: string) {
    return this.service.revokeDemoAccount(demoId, admin.id);
  }

  @Post('support/access-grants')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_ACCESS_REQUEST)
  createSupportGrant(
    @CurrentUser() engineer: AuthenticatedUser,
    @Body(new ZodValidationPipe(requestSupportAccessGrantSchema))
    body: RequestSupportAccessGrantInput,
  ) {
    return this.service.createSupportAccessGrant({ input: body, engineerId: engineer.id });
  }

  @Patch('products/:editionId')
  @RequirePermissions(PERMISSIONS.CONTROL_PRODUCTS_MANAGE)
  updateProduct(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('editionId') editionId: string,
    @Body(new ZodValidationPipe(updateProductEditionSchema)) body: UpdateProductEditionInput,
  ) {
    return this.service.updateProductEdition({ editionId, input: body, adminUserId: admin.id });
  }

  @Get('products/:editionCode/blueprint')
  @RequirePermissions(PERMISSIONS.CONTROL_DASHBOARD_READ)
  productBlueprint(@Param('editionCode') editionCode: string) {
    return this.service.getProductBlueprint(editionCode);
  }

  @Post('products/:editionCode/launch-base-pos')
  @RequirePermissions(PERMISSIONS.CONTROL_DASHBOARD_READ)
  launchBasePos(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('editionCode') editionCode: string,
  ) {
    return this.service.createBasePosLaunchUrl({
      editionCode,
      adminUserId: admin.id,
      adminEmail: admin.email,
    });
  }

  @Post('products/:editionCode/provision-client')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  provisionClientFromProduct(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('editionCode') editionCode: string,
    @Body(new ZodValidationPipe(provisionProductClientSchema)) body: ProvisionProductClientInput,
  ) {
    return this.service.provisionClientFromProduct({
      editionCode,
      input: body,
      adminUserId: admin.id,
    });
  }

  @Patch('clients/:clientId')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  updateClient(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(updateClientOnboardingSchema)) body: UpdateClientOnboardingInput,
  ) {
    return this.service.updateClientOnboarding({ clientId, input: body, adminUserId: admin.id });
  }

  @Get('leads')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  leads(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('assignedToId') assignedToId?: string,
  ) {
    return this.service.listLeads({ search, status, assignedToId });
  }

  @Patch('leads/:leadId')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  updateLead(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('leadId') leadId: string,
    @Body(
      new ZodValidationPipe(
        z.object({ status: z.enum(['NEW', 'CONTACTED', 'TRIAL_PROVISIONED', 'CONVERTED', 'CLOSED']) }).strict(),
      ),
    )
    body: { status: string },
  ) {
    return this.service.updateLeadStatus(leadId, body.status, admin.id);
  }

  @Get('subscriptions')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  subscriptions() {
    return this.service.listSubscriptions();
  }

  @Post('subscriptions')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  createSubscription(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSubscriptionSchema)) body: CreateSubscriptionInput,
  ) {
    return this.service.createSubscription({ input: body, adminUserId: admin.id });
  }

  @Get('contracts')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  contracts() {
    return this.service.listContracts();
  }

  @Post('contracts')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  createContract(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createContractSchema)) body: CreateContractInput,
  ) {
    return this.service.createContract({ input: body, adminUserId: admin.id });
  }

  @Get('invoices')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  invoices() {
    return this.service.listNexoraInvoices();
  }

  @Post('invoices')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  createInvoice(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createNexoraInvoiceSchema)) body: CreateNexoraInvoiceInput,
  ) {
    return this.service.createNexoraInvoice({ input: body, adminUserId: admin.id });
  }

  @Post('invoices/:invoiceId/payments')
  @RequirePermissions(PERMISSIONS.CONTROL_SUBSCRIPTIONS_MANAGE)
  recordInvoicePayment(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('invoiceId') invoiceId: string,
    @Body(new ZodValidationPipe(recordNexoraPaymentSchema)) body: RecordNexoraPaymentInput,
  ) {
    return this.service.recordNexoraPayment({ invoiceId, input: body, adminUserId: admin.id });
  }

  @Get('operations')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  operations(@Query(new ZodValidationPipe(pageSchema)) query:z.infer<typeof pageSchema>) {
    return this.service.listEvents(query);
  }

  @Get('operations/:id/history')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  history(@Param('id') id:string) {return this.service.eventHistory(id);}

  @Post('operations')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  createEvent(@CurrentUser() admin:AuthenticatedUser,@Body(new ZodValidationPipe(eventSchema)) body:z.infer<typeof eventSchema>) {
    return this.service.openEvent(body,admin.id);
  }

  @Patch('operations/:id')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  moveEvent(@CurrentUser() admin:AuthenticatedUser,@Param('id') id:string,@Body(new ZodValidationPipe(transitionSchema)) body:z.infer<typeof transitionSchema>) {
    return this.service.moveEvent(id,body,admin.id);
  }

  @Patch('servers/:id/limit')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  limit(@CurrentUser() admin:AuthenticatedUser,@Param('id') id:string,@Body(new ZodValidationPipe(limitSchema)) body:z.infer<typeof limitSchema>) {
    return this.service.setDeploymentLimit(id,body,admin.id);
  }

  @Patch('deployments/:id/allocation')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  allocate(@CurrentUser() admin:AuthenticatedUser,@Param('id') id:string,@Body(new ZodValidationPipe(allocationSchema)) body:z.infer<typeof allocationSchema>) {
    return this.service.allocateDeployment(id,body,admin.id);
  }

  @Get('servers')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  servers() {
    return this.service.listServers();
  }

  @Post('servers')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  upsertServer(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertServerNodeSchema)) body: UpsertServerNodeInput,
  ) {
    return this.service.upsertServerNode({ input: body, adminUserId: admin.id });
  }

  @Get('backups')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  backups() {
    return this.service.listBackups();
  }

  @Post('backups')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  recordBackup(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(recordBackupJobSchema)) body: RecordBackupJobInput,
  ) {
    return this.service.recordBackupJob({ input: body, adminUserId: admin.id });
  }

  @Post('backups/:backupId/verify-restore')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  verifyBackupRestore(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('backupId') backupId: string,
  ) {
    return this.service.markBackupRestoreVerified(backupId, admin.id);
  }

  @Get('releases')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  releases() {
    return this.service.listSoftwareReleases();
  }

  @Post('releases')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  createRelease(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSoftwareReleaseSchema)) body: CreateSoftwareReleaseInput,
  ) {
    return this.service.createSoftwareRelease({ input: body, adminUserId: admin.id });
  }

  @Post('releases/:releaseId/approve')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  approveRelease(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('releaseId') releaseId: string,
  ) {
    return this.service.approveSoftwareRelease(releaseId, admin.id);
  }

  @Get('deployments')
  @RequirePermissions(PERMISSIONS.CONTROL_DEPLOYMENTS_MANAGE)
  deployments() {
    return this.service.listDeployments();
  }

  @Get('support/tickets')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_MANAGE)
  tickets() {
    return this.service.listSupportTickets();
  }

  @Post('support/tickets')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_MANAGE)
  createTicket(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSupportTicketSchema)) body: CreateSupportTicketInput,
  ) {
    return this.service.createSupportTicket({ input: body, adminUserId: admin.id });
  }

  @Patch('support/tickets/:ticketId')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_MANAGE)
  updateTicket(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @Body(new ZodValidationPipe(updateSupportTicketSchema)) body: UpdateSupportTicketInput,
  ) {
    return this.service.updateSupportTicket({ ticketId, input: body, adminUserId: admin.id });
  }

  @Get('support/access-grants')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_MANAGE)
  listAccessGrants() {
    return this.service.listSupportAccessGrants();
  }

  @Post('support/access-grants/:grantId/approve')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_MANAGE)
  approveAccessGrant(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('grantId') grantId: string,
    @Body(new ZodValidationPipe(approveSupportAccessGrantSchema)) body: ApproveSupportAccessGrantInput,
  ) {
    return this.service.approveSupportAccessGrant({ grantId, input: body, adminUserId: admin.id });
  }

  @Post('support/access-grants/:grantId/revoke')
  @RequirePermissions(PERMISSIONS.CONTROL_SUPPORT_MANAGE)
  revokeAccessGrant(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('grantId') grantId: string,
  ) {
    return this.service.revokeSupportAccessGrant(grantId, admin.id);
  }

  @Get('admins')
  @RequirePermissions(PERMISSIONS.CONTROL_AUDIT_READ)
  admins() {
    return this.service.listAdminUsers();
  }

  @Post('admins')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  createAdmin(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createAdminUserSchema)) body: CreateAdminUserInput,
  ) {
    return this.service.createAdminUser({ input: body, actorAdminId: admin.id });
  }

  @Patch('admins/:adminId/status')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  setAdminStatus(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('adminId') targetAdminId: string,
    @Body(new ZodValidationPipe(z.object({ isActive: z.boolean() }).strict()))
    body: { isActive: boolean },
  ) {
    return this.service.setAdminUserActiveStatus({
      targetAdminId,
      isActive: body.isActive,
      actorAdminId: admin.id,
    });
  }

  @Post('admins/mfa/enroll')
  enrollAdminMfa(@CurrentUser() admin: AuthenticatedUser) {
    return this.service.enrollAdminMfa(admin.id);
  }

  @Post('admins/mfa/confirm')
  confirmAdminMfa(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(z.object({ code: z.string().regex(/^\d{6}$/) }).strict()))
    body: { code: string },
  ) {
    return this.service.confirmAdminMfa(admin.id, admin.sessionId, body.code);
  }

  @Get('audit-logs')
  @RequirePermissions(PERMISSIONS.CONTROL_AUDIT_READ)
  auditLogs(
    @Query('entityType') entityType?: string,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    pagination?: { page: number; pageSize: number; search?: string },
  ) {
    return this.service.listAuditLogs(
      pagination?.page ?? 1,
      pagination?.pageSize ?? 50,
      pagination?.search,
      entityType,
    );
  }

  @Post('clients/:clientId/lifecycle')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  transitionLifecycle(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(clientLifecycleTransitionSchema)) body: ClientLifecycleTransitionInput,
  ) {
    return this.service.transitionClientLifecycle({ clientId, input: body, adminUserId: admin.id });
  }

  @Get('module-registry')
  @RequirePermissions(PERMISSIONS.CONTROL_DASHBOARD_READ)
  moduleRegistry() {
    return this.service.getModuleRegistry();
  }

  @Post('module-registry/validate')
  @RequirePermissions(PERMISSIONS.CONTROL_PRODUCTS_MANAGE)
  validateModules(
    @Body(new ZodValidationPipe(validateModuleCombinationSchema))
    body: ValidateModuleCombinationInput,
  ) {
    return this.service.validateModules(body);
  }

  @Get('clients/:clientId/config')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  getClientConfig(@Param('clientId') clientId: string) {
    return this.service.getClientConfiguration(clientId);
  }

  @Post('clients/:clientId/config/preview')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  previewClientConfig(
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(publishClientConfigRevisionSchema))
    body: PublishClientConfigRevisionInput,
  ) {
    return this.service.previewClientConfiguration(clientId, body);
  }

  @Post('clients/:clientId/config/revisions')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  publishClientConfig(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('clientId') clientId: string,
    @Body(new ZodValidationPipe(publishClientConfigRevisionSchema))
    body: PublishClientConfigRevisionInput,
  ) {
    return this.service.publishClientConfigRevision({
      clientId,
      input: body,
      adminUserId: admin.id,
    });
  }

  @Post('clients/:clientId/config/rollback/:revision')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  rollbackClientConfig(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('clientId') clientId: string,
    @Param('revision') revision: string,
  ) {
    return this.service.rollbackClientConfigRevision({
      clientId,
      targetRevision: Number(revision),
      adminUserId: admin.id,
    });
  }

  @Get('readiness-gate')
  @RequirePermissions(PERMISSIONS.CONTROL_DASHBOARD_READ)
  readinessGate() {
    return this.service.getReadinessGateSummary();
  }

  @Get('admin-sessions')
  @RequirePermissions(PERMISSIONS.CONTROL_AUDIT_READ)
  adminSessions() {
    return this.service.listAdminSessions();
  }

  @Post('admin-sessions/:sessionId/revoke')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  revokeAdminSession(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ) {
    return this.service.revokeAdminSession(sessionId, admin.id);
  }

  @Get('governance-requests')
  @RequirePermissions(PERMISSIONS.CONTROL_AUDIT_READ)
  governanceRequests() {
    return this.service.listGovernanceRequests();
  }

  @Post('governance-requests')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  createGovernanceRequest(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createGovernanceRequestSchema)) body: CreateGovernanceRequestInput,
  ) {
    return this.service.createGovernanceRequest({ input: body, adminUserId: admin.id });
  }

  @Patch('governance-requests/:requestId/decision')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  decideGovernanceRequest(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Body(new ZodValidationPipe(z.object({ decision: z.enum(['APPROVED', 'REJECTED']) }).strict()))
    body: { decision: 'APPROVED' | 'REJECTED' },
  ) {
    return this.service.approveGovernanceRequest({
      requestId,
      decision: body.decision,
      adminUserId: admin.id,
    });
  }

  @Post('demos')
  @RequirePermissions(PERMISSIONS.CONTROL_DEMO_MANAGE)
  createPrivateTrial(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPrivateTrialSchema)) body: CreatePrivateTrialInput,
  ) {
    return this.service.createPrivateTrial({ input: body, adminUserId: admin.id });
  }

  @Post('demos/:demoId/extend')
  @RequirePermissions(PERMISSIONS.CONTROL_DEMO_MANAGE)
  extendDemo(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('demoId') demoId: string,
    @Body(new ZodValidationPipe(extendDemoSchema)) body: ExtendDemoInput,
  ) {
    return this.service.extendDemoAccount({ demoId, input: body, adminUserId: admin.id });
  }

  @Post('demos/expire-overdue')
  @RequirePermissions(PERMISSIONS.CONTROL_DEMO_MANAGE)
  expireOverdue(@CurrentUser() admin: AuthenticatedUser) {
    return this.service.expireOverdueDemoAccounts(admin.id);
  }

  @Post('demos/:demoId/convert')
  @RequirePermissions(PERMISSIONS.CONTROL_CLIENTS_MANAGE)
  convertTrial(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('demoId') demoId: string,
    @Body(new ZodValidationPipe(convertTrialToClientSchema)) body: ConvertTrialToClientInput,
  ) {
    return this.service.convertTrialToPaidClient({ demoId, input: body, adminUserId: admin.id });
  }
}
