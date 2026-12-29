import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PRODUCT_REGISTRY } from '@nexora/configuration';
import type { ControlPrisma } from '@nexora/db-control';
import type { ProductEditionCode } from '@nexora/types';
import { toCsv } from '@nexora/utilities';
import type {
  ApproveSupportAccessGrantInput,
  ConvertTrialToClientInput,
  CreateAdminUserInput,
  CreateClientInput,
  CreateContractInput,
  CreateNexoraInvoiceInput,
  CreatePrivateTrialInput,
  CreateSoftwareReleaseInput,
  CreateSubscriptionInput,
  CreateSupportTicketInput,
  ExtendDemoInput,
  RecordBackupJobInput,
  RecordNexoraPaymentInput,
  RequestSupportAccessGrantInput,
  UpdateClientOnboardingInput,
  UpdateProductEditionInput,
  UpdateSupportTicketInput,
  UpsertServerNodeInput,
} from '@nexora/validation';
import { getEnv } from '../../common/config/env';
import { CryptoService } from '../../common/crypto/crypto.service';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';

const ALLOWED_DEPLOYMENT_TEMPLATES = new Set([
  'commercial-shared-api-isolated-db-v1',
  'demo-sandbox-isolated-v1',
  'healthcare-dedicated-node-v1',
]);

@Injectable()
export class ControlPlaneService {
  constructor(
    private readonly db: ControlPrismaService,
    private readonly crypto: CryptoService,
  ) {}

  async getOverviewMetrics() {
    const now = new Date();
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      totalClients,
      activeClients,
      inDevClients,
      availableProducts,
      activeDemos,
      expiringDemos,
      upcomingRenewals,
      outstandingInvoices,
      activeSubscriptions,
      servers,
      recentDeployments,
      failedBackups,
      openTickets,
      recentAudit,
    ] = await Promise.all([
      this.db.client.count(),
      this.db.client.count({ where: { status: 'ACTIVE' } }),
      this.db.client.count({ where: { status: { in: ['DEVELOPMENT', 'TESTING'] } } }),
      this.db.productEdition.count({ where: { readinessStatus: 'AVAILABLE' } }),
      this.db.demoAccount.count({ where: { status: 'ACTIVE', expiresAt: { gt: now } } }),
      this.db.demoAccount.count({
        where: { status: 'ACTIVE', expiresAt: { gt: now, lte: in7Days } },
      }),
      this.db.subscription.count({
        where: { status: { in: ['ACTIVE', 'RENEWAL_DUE'] }, renewalDate: { lte: in30Days } },
      }),
      this.db.nexoraInvoice.aggregate({
        where: { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] } },
        _sum: { amountMinor: true, paidMinor: true, creditedMinor: true },
        _count: { id: true },
      }),
      this.db.subscription.aggregate({
        where: { status: { in: ['ACTIVE', 'RENEWAL_DUE', 'GRACE_PERIOD'] } },
        _sum: { annualHostingMinor: true, annualMaintMinor: true },
      }),
      this.db.serverNode.findMany({ orderBy: { hostname: 'asc' } }),
      this.db.deployment.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { client: { select: { referenceCode: true, businessName: true } } },
      }),
      this.db.backupJob.count({ where: { status: 'FAILED' } }),
      this.db.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.db.adminAuditLog.findMany({
        take: 15,
        orderBy: { createdAt: 'desc' },
        include: { adminUser: { select: { email: true, fullName: true } } },
      }),
    ]);

    const outstandingMinor =
      (outstandingInvoices._sum.amountMinor ?? 0n) -
      (outstandingInvoices._sum.paidMinor ?? 0n) -
      (outstandingInvoices._sum.creditedMinor ?? 0n);
    const arrMinor =
      (activeSubscriptions._sum.annualHostingMinor ?? 0n) +
      (activeSubscriptions._sum.annualMaintMinor ?? 0n);

    return serializeSafeJson({
      clients: { total: totalClients, active: activeClients, inDevelopment: inDevClients },
      products: { available: availableProducts, totalCatalog: 15 },
      demos: { active: activeDemos, expiringWithin7Days: expiringDemos },
      billing: {
        upcomingRenewals30Days: upcomingRenewals,
        outstandingInvoiceCount: outstandingInvoices._count.id,
        outstandingMinor,
        annualRecurringContractValueMinor: arrMinor,
      },
      infrastructure: {
        servers,
        failedBackupJobs: failedBackups,
        recentDeployments,
      },
      support: { openTickets },
      recentAudit,
    });
  }

  async listProductEditions() {
    const items = await this.db.productEdition.findMany({
      orderBy: { displayOrder: 'asc' },
      include: { _count: { select: { clients: true, demoAccounts: true } } },
    });
    return serializeSafeJson(items);
  }

  async listClients(params: {
    search?: string;
    status?: string;
    page: number;
    pageSize: number;
  }) {
    const search = params.search?.trim();
    const where = {
      ...(params.status ? { status: params.status as never } : {}),
      ...(search
        ? {
            OR: [
              { businessName: { contains: search, mode: 'insensitive' as const } },
              { referenceCode: { contains: search, mode: 'insensitive' as const } },
              { subdomain: { contains: search, mode: 'insensitive' as const } },
              { contactEmail: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      this.db.client.count({ where }),
      this.db.client.findMany({
        where,
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        include: {
          productEdition: { select: { code: true, name: true } },
          subscriptions: { take: 1, orderBy: { createdAt: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return serializeSafeJson({
      items: items.map(({ encryptedDbUri: _redacted, ...safe }) => safe),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    });
  }

  async exportClientsCsv(): Promise<string> {
    const clients = await this.db.client.findMany({
      include: { productEdition: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    return toCsv(
      [
        'Reference',
        'Business Name',
        'Product',
        'Subdomain',
        'Environment',
        'Status',
        'Branches',
        'Terminals',
        'Version',
        'Contact Person',
        'Phone',
        'Email',
      ],
      clients.map((c) => [
        c.referenceCode,
        c.businessName,
        c.productEdition.name,
        c.subdomain,
        c.environment,
        c.status,
        c.branchLimit,
        c.terminalLimit,
        c.softwareVersion,
        c.contactName,
        c.contactPhone,
        c.contactEmail,
      ]),
    );
  }

  /**
   * Registers a new commercial client and initiates safe, assisted 13-step onboarding
   * using allowlisted deployment templates (never executes raw shell commands).
   */
  async createClient(params: { input: CreateClientInput; adminUserId: string }) {
    return this.db.$transaction((tx) => this.createClientTx(tx, params));
  }

  private async createClientTx(
    tx: ControlPrisma.TransactionClient,
    params: { input: CreateClientInput; adminUserId: string },
  ) {
    const existingSub = await tx.client.findUnique({
      where: { subdomain: params.input.subdomain },
    });
    if (existingSub) {
      throw new ConflictException({
        code: 'SUBDOMAIN_TAKEN',
        message: `Subdomain "${params.input.subdomain}" is already assigned`,
      });
    }

    const edition = await tx.productEdition.findUnique({
      where: { code: params.input.productEditionCode },
    });
    if (!edition) {
      throw new NotFoundException({ code: 'EDITION_NOT_FOUND', message: 'Product edition not found' });
    }

    const configDef = PRODUCT_REGISTRY[params.input.productEditionCode as ProductEditionCode];
    const environment = configDef.requiresHealthcareBoundary ? 'HEALTHCARE' : 'PRODUCTION';
    const refCode = `NX-${Date.now().toString().slice(-6)}`;
    const databaseRef = `tenant_${params.input.subdomain.replace(/-/g, '_')}`;
    const placeholderDbUri = `postgresql://nexora_${databaseRef}:PROVISION_PENDING@db-internal:5432/${databaseRef}`;
    const encryptedDbUri = this.crypto.encryptAtRest(placeholderDbUri);

    const renewalDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    const created = await tx.client.create({
      data: {
        referenceCode: refCode,
        businessName: params.input.businessName,
        businessCategory: params.input.businessCategory,
        registrationNumber: params.input.registrationNumber,
        contactName: params.input.contactName,
        contactEmail: params.input.contactEmail,
        contactPhone: params.input.contactPhone,
        address: params.input.address,
        productEditionId: edition.id,
        environment,
        subdomain: params.input.subdomain,
        databaseRef,
        encryptedDbUri,
        enabledModules: edition.defaultModules,
        branchLimit: params.input.branchLimit,
        terminalLimit: params.input.terminalLimit,
        status: 'DEVELOPMENT',
        onboardingStep: 6,
        renewalDate,
        subscriptions: {
          create: {
            planName: `${edition.name} Commercial Plan`,
            setupFeeMinor: BigInt(params.input.setupFeeMinor),
            annualHostingMinor: BigInt(params.input.annualFeeMinor),
            startDate: new Date(),
            expiryDate: renewalDate,
            renewalDate,
            status: 'ACTIVE',
          },
        },
      },
    });

    await tx.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'CLIENT.REGISTERED',
        entityType: 'Client',
        entityId: created.id,
        metadata: {
          referenceCode: refCode,
          subdomain: params.input.subdomain,
          edition: edition.code,
          environment,
        },
      },
    });

    const { encryptedDbUri: _redacted, ...safeClient } = created;
    return serializeSafeJson(safeClient);
  }

  async queueAllowlistedDeployment(params: {
    clientId: string;
    templateName: string;
    targetVersion: string;
    idempotencyKey: string;
    adminUserId: string;
  }) {
    if (!ALLOWED_DEPLOYMENT_TEMPLATES.has(params.templateName)) {
      throw new BadRequestException({
        code: 'DEPLOYMENT_TEMPLATE_NOT_ALLOWLISTED',
        message: 'Only approved deployment templates may be queued',
      });
    }
    const existing = await this.db.deployment.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      return serializeSafeJson(existing);
    }

    const deployment = await this.db.deployment.create({
      data: {
        idempotencyKey: params.idempotencyKey,
        clientId: params.clientId,
        templateName: params.templateName,
        targetVersion: params.targetVersion,
        status: 'QUEUED',
        initiatedById: params.adminUserId,
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'DEPLOYMENT.QUEUED',
        entityType: 'Deployment',
        entityId: deployment.id,
        metadata: { templateName: params.templateName, targetVersion: params.targetVersion },
      },
    });
    return serializeSafeJson(deployment);
  }

  /**
   * Issues a time-limited, purpose-documented, audited remote support access grant.
   * Replaces any unsafe master password or unrestricted client impersonation.
   */
  async createSupportAccessGrant(params: {
    input: RequestSupportAccessGrantInput;
    engineerId: string;
  }) {
    const client = await this.db.client.findUnique({ where: { id: params.input.clientId } });
    if (!client) {
      throw new NotFoundException({ code: 'CLIENT_NOT_FOUND', message: 'Client not found' });
    }
    if (client.environment === 'HEALTHCARE' && params.input.accessLevel !== 'READ_ONLY') {
      throw new BadRequestException({
        code: 'HEALTHCARE_WRITE_GRANT_RESTRICTED',
        message:
          'Healthcare environments prohibit elevated write support grants without explicit clinical governance sign-off',
      });
    }

    const expiresAt = new Date(Date.now() + params.input.durationMinutes * 60_000);
    const grant = await this.db.supportAccessGrant.create({
      data: {
        clientId: params.input.clientId,
        supportTicketId: params.input.supportTicketId,
        engineerId: params.engineerId,
        reason: params.input.reason,
        accessLevel: params.input.accessLevel,
        expiresAt,
      },
    });

    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.engineerId,
        action: 'SUPPORT.ACCESS_GRANT_CREATED',
        entityType: 'SupportAccessGrant',
        entityId: grant.id,
        metadata: {
          clientId: params.input.clientId,
          accessLevel: params.input.accessLevel,
          expiresAt: expiresAt.toISOString(),
        },
      },
    });

    return serializeSafeJson(grant);
  }

  async listDemoAccounts() {
    const items = await this.db.demoAccount.findMany({
      include: { productEdition: { select: { code: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async revokeDemoAccount(demoId: string, adminUserId: string) {
    const updated = await this.db.demoAccount.update({
      where: { id: demoId },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'DEMO.REVOKED',
        entityType: 'DemoAccount',
        entityId: demoId,
      },
    });
    return serializeSafeJson(updated);
  }

  // --- STEP 4 & 5: Full Control-Plane Modules ---

  async updateProductEdition(params: {
    editionId: string;
    input: UpdateProductEditionInput;
    adminUserId: string;
  }) {
    const current = await this.db.productEdition.findUnique({ where: { id: params.editionId } });
    if (!current) {
      throw new NotFoundException({ code: 'EDITION_NOT_FOUND', message: 'Product edition not found' });
    }
    const nextReadiness = params.input.readinessStatus ?? current.readinessStatus;
    const nextDemoPub = params.input.demoPublished ?? current.demoPublished;
    if (nextDemoPub && nextReadiness !== 'AVAILABLE') {
      throw new BadRequestException({
        code: 'DEMO_REQUIRES_AVAILABLE_STATUS',
        message:
          'Public demo availability can only be published after the product passes QA and reaches AVAILABLE status',
      });
    }

    const updated = await this.db.productEdition.update({
      where: { id: current.id },
      data: {
        ...(params.input.readinessStatus ? { readinessStatus: params.input.readinessStatus } : {}),
        ...(params.input.demoPublished !== undefined
          ? { demoPublished: params.input.demoPublished }
          : {}),
        ...(params.input.setupFeeMinor !== undefined
          ? { setupFeeMinor: BigInt(params.input.setupFeeMinor) }
          : {}),
        ...(params.input.annualFeeMinor !== undefined
          ? { annualFeeMinor: BigInt(params.input.annualFeeMinor) }
          : {}),
        ...(params.input.supportedVersion ? { supportedVersion: params.input.supportedVersion } : {}),
        ...(params.input.shortDescription ? { shortDescription: params.input.shortDescription } : {}),
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'PRODUCT_EDITION.UPDATED',
        entityType: 'ProductEdition',
        entityId: updated.id,
        metadata: params.input,
      },
    });
    return serializeSafeJson(updated);
  }

  async updateClientOnboarding(params: {
    clientId: string;
    input: UpdateClientOnboardingInput;
    adminUserId: string;
  }) {
    const current = await this.db.client.findUnique({ where: { id: params.clientId } });
    if (!current) {
      throw new NotFoundException({ code: 'CLIENT_NOT_FOUND', message: 'Client not found' });
    }
    const updated = await this.db.client.update({
      where: { id: current.id },
      data: {
        ...params.input,
        ...(params.input.status === 'ACTIVE' && !current.installedAt
          ? { installedAt: new Date() }
          : {}),
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'CLIENT.UPDATED',
        entityType: 'Client',
        entityId: current.id,
        metadata: params.input,
      },
    });
    const { encryptedDbUri: _redacted, ...safe } = updated;
    return serializeSafeJson(safe);
  }

  async listLeads(filter: { search?: string; status?: string; assignedToId?: string } = {}) {
    const contains = { contains: filter.search?.trim(), mode: 'insensitive' as const };
    const items = await this.db.lead.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.assignedToId ? { assignedToId: filter.assignedToId } : {}),
        ...(filter.search?.trim()
          ? {
            OR: [
              { businessName: contains },
              { contactName: contains },
              { contactEmail: contains },
              { contactPhone: contains },
            ],
          }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async updateLeadStatus(leadId: string, status: string, adminUserId: string) {
    const updated = await this.db.lead.update({
      where: { id: leadId },
      data: { status },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'LEAD.STATUS_UPDATED',
        entityType: 'Lead',
        entityId: leadId,
        metadata: { status },
      },
    });
    return serializeSafeJson(updated);
  }

  // --- Subscriptions & Contracts ---

  async listSubscriptions() {
    const items = await this.db.subscription.findMany({
      include: {
        client: { select: { referenceCode: true, businessName: true, status: true } },
        events: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
      orderBy: { renewalDate: 'asc' },
      take: 200,
    });
    return serializeSafeJson(items);
  }

  async createSubscription(params: { input: CreateSubscriptionInput; adminUserId: string }) {
    const sub = await this.db.$transaction(async (tx) => {
      const created = await tx.subscription.create({
        data: {
          clientId: params.input.clientId,
          planName: params.input.planName,
          setupFeeMinor: BigInt(params.input.setupFeeMinor),
          annualHostingMinor: BigInt(params.input.annualHostingMinor),
          annualMaintMinor: BigInt(params.input.annualMaintMinor),
          customisationMinor: BigInt(params.input.customisationMinor),
          hardwareMinor: BigInt(params.input.hardwareMinor),
          startDate: new Date(params.input.startDate),
          expiryDate: new Date(params.input.expiryDate),
          renewalDate: new Date(params.input.renewalDate),
          gracePeriodDays: params.input.gracePeriodDays,
          status: 'ACTIVE',
        },
      });
      await tx.client.update({
        where: { id: params.input.clientId },
        data: { renewalDate: new Date(params.input.renewalDate) },
      });
      await tx.adminAuditLog.create({
        data: {
          adminUserId: params.adminUserId,
          action: 'SUBSCRIPTION.CREATED',
          entityType: 'Subscription',
          entityId: created.id,
          metadata: { clientId: params.input.clientId, planName: params.input.planName },
        },
      });
      return created;
    });
    return serializeSafeJson(sub);
  }

  async listContracts() {
    const items = await this.db.contract.findMany({
      include: { client: { select: { referenceCode: true, businessName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async createContract(params: { input: CreateContractInput; adminUserId: string }) {
    const existing = await this.db.contract.findUnique({
      where: { contractRef: params.input.contractRef },
    });
    if (existing) {
      throw new ConflictException({
        code: 'CONTRACT_REF_EXISTS',
        message: `Contract reference "${params.input.contractRef}" already exists`,
      });
    }
    const created = await this.db.contract.create({
      data: {
        clientId: params.input.clientId,
        contractRef: params.input.contractRef,
        documentUrl: params.input.documentUrl,
        signedAt: params.input.signedAt ? new Date(params.input.signedAt) : null,
        effectiveFrom: new Date(params.input.effectiveFrom),
        effectiveTo: params.input.effectiveTo ? new Date(params.input.effectiveTo) : null,
        termsSummary: params.input.termsSummary,
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'CONTRACT.REGISTERED',
        entityType: 'Contract',
        entityId: created.id,
        metadata: { contractRef: created.contractRef },
      },
    });
    return serializeSafeJson(created);
  }

  // --- Nexora Invoices & Payment Collections ---

  async listNexoraInvoices() {
    const items = await this.db.nexoraInvoice.findMany({
      include: {
        client: { select: { referenceCode: true, businessName: true } },
        payments: { orderBy: { receivedAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return serializeSafeJson(items);
  }

  async createNexoraInvoice(params: { input: CreateNexoraInvoiceInput; adminUserId: string }) {
    const invoiceNumber = `NXINV-${Date.now().toString().slice(-7)}-${Math.floor(Math.random() * 90 + 10)}`;
    const inv = await this.db.nexoraInvoice.create({
      data: {
        invoiceNumber,
        clientId: params.input.clientId,
        description: params.input.description,
        amountMinor: BigInt(params.input.amountMinor),
        dueDate: new Date(params.input.dueDate),
        status: 'ISSUED',
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'NEXORA_INVOICE.ISSUED',
        entityType: 'NexoraInvoice',
        entityId: inv.id,
        metadata: { invoiceNumber, amountMinor: params.input.amountMinor },
      },
    });
    return serializeSafeJson(inv);
  }

  async recordNexoraPayment(params: {
    invoiceId: string;
    input: RecordNexoraPaymentInput;
    adminUserId: string;
  }) {
    const result = await this.db.$transaction(async (tx) => {
      // Serialise payments and credits per invoice so concurrent posts cannot overpay it
      await tx.$queryRaw`SELECT id FROM nexora_invoices WHERE id = ${params.invoiceId} FOR UPDATE`;
      const inv = await tx.nexoraInvoice.findUnique({ where: { id: params.invoiceId } });
      if (!inv) {
        throw new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Nexora invoice not found' });
      }
      if (params.input.idempotencyKey) {
        const existing = await tx.nexoraPayment.findUnique({
          where: { idempotencyKey: params.input.idempotencyKey },
        });
        if (existing) {
          if (
            existing.invoiceId !== inv.id ||
            existing.amountMinor !== BigInt(params.input.amountMinor)
          ) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'This request key was used for a different payment',
            });
          }
          return { payment: existing, invoice: inv };
        }
      }
      if (inv.status === 'VOIDED' || inv.status === 'PAID') {
        throw new BadRequestException({
          code: 'INVOICE_NOT_PAYABLE',
          message: `Invoice is already ${inv.status}`,
        });
      }
      const nextPaid = inv.paidMinor + BigInt(params.input.amountMinor);
      const payableMinor = inv.amountMinor - inv.creditedMinor;
      if (nextPaid > payableMinor) {
        throw new BadRequestException({
          code: 'OVERPAYMENT_REJECTED',
          message: 'Payment exceeds remaining outstanding invoice amount',
        });
      }
      const payment = await tx.nexoraPayment.create({
        data: {
          invoiceId: inv.id,
          amountMinor: BigInt(params.input.amountMinor),
          method: params.input.method,
          referenceNo: params.input.referenceNo,
          recordedById: params.adminUserId,
          idempotencyKey: params.input.idempotencyKey,
        },
      });
      const nextStatus = nextPaid >= payableMinor ? 'PAID' : inv.status === 'OVERDUE' ? 'OVERDUE' : 'PARTIALLY_PAID';
      const updatedInvoice = await tx.nexoraInvoice.update({
        where: { id: inv.id },
        data: { paidMinor: nextPaid, status: nextStatus },
      });
      await tx.adminAuditLog.create({
        data: {
          adminUserId: params.adminUserId,
          action: 'NEXORA_PAYMENT.RECORDED',
          entityType: 'NexoraPayment',
          entityId: payment.id,
          metadata: {
            invoiceNumber: inv.invoiceNumber,
            amountMinor: params.input.amountMinor,
            nextStatus,
          },
        },
      });
      return { payment, invoice: updatedInvoice };
    });
    return serializeSafeJson(result);
  }

  // --- Servers, Backups, Software Releases & Deployments ---

  async listServers() {
    return serializeSafeJson(await this.db.serverNode.findMany({ orderBy: { hostname: 'asc' } }));
  }

  async upsertServerNode(params: { input: UpsertServerNodeInput; adminUserId: string }) {
    const node = await this.db.serverNode.upsert({
      where: { hostname: params.input.hostname },
      create: { ...params.input, lastHeartbeatAt: new Date() },
      update: { ...params.input, lastHeartbeatAt: new Date() },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'SERVER.TELEMETRY_UPDATED',
        entityType: 'ServerNode',
        entityId: node.id,
        metadata: { hostname: node.hostname, isHealthy: node.isHealthy },
      },
    });
    return serializeSafeJson(node);
  }

  async listBackups() {
    const items = await this.db.backupJob.findMany({
      include: { client: { select: { referenceCode: true, businessName: true } } },
      orderBy: { startedAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async recordBackupJob(params: { input: RecordBackupJobInput; adminUserId: string }) {
    const job = await this.db.backupJob.create({
      data: {
        clientId: params.input.clientId,
        scope: params.input.scope,
        storageTarget: params.input.storageTarget,
        isEncrypted: params.input.isEncrypted,
        checksumSha256: params.input.checksumSha256,
        sizeBytes: params.input.sizeBytes !== undefined ? BigInt(params.input.sizeBytes) : null,
        status: params.input.status,
        errorSummary: params.input.errorSummary,
        completedAt: params.input.status === 'RUNNING' ? null : new Date(),
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'BACKUP.RECORDED',
        entityType: 'BackupJob',
        entityId: job.id,
        metadata: { scope: job.scope, status: job.status, isEncrypted: job.isEncrypted },
      },
    });
    return serializeSafeJson(job);
  }

  async markBackupRestoreVerified(backupId: string, adminUserId: string) {
    const job = await this.db.backupJob.update({
      where: { id: backupId },
      data: { restoreVerifiedAt: new Date(), status: 'VERIFIED' },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'BACKUP.RESTORE_DRILL_VERIFIED',
        entityType: 'BackupJob',
        entityId: job.id,
      },
    });
    return serializeSafeJson(job);
  }

  async listSoftwareReleases() {
    const items = await this.db.softwareRelease.findMany({
      include: { productEdition: { select: { code: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async createSoftwareRelease(params: { input: CreateSoftwareReleaseInput; adminUserId: string }) {
    let productEditionId: string | undefined;
    if (params.input.productEditionCode) {
      const ed = await this.db.productEdition.findUnique({
        where: { code: params.input.productEditionCode },
      });
      productEditionId = ed?.id;
    }
    const rel = await this.db.softwareRelease.create({
      data: {
        version: params.input.version,
        productEditionId,
        gitTag: params.input.gitTag,
        releaseNotes: params.input.releaseNotes,
        migrationTag: params.input.migrationTag,
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'RELEASE.CREATED',
        entityType: 'SoftwareRelease',
        entityId: rel.id,
        metadata: { version: rel.version, gitTag: rel.gitTag },
      },
    });
    return serializeSafeJson(rel);
  }

  async approveSoftwareRelease(releaseId: string, adminUserId: string) {
    const rel = await this.db.softwareRelease.update({
      where: { id: releaseId },
      data: { isApproved: true, approvedById: adminUserId, releasedAt: new Date() },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'RELEASE.APPROVED',
        entityType: 'SoftwareRelease',
        entityId: rel.id,
        metadata: { version: rel.version },
      },
    });
    return serializeSafeJson(rel);
  }

  async listDeployments() {
    const items = await this.db.deployment.findMany({
      include: {
        client: { select: { referenceCode: true, businessName: true, subdomain: true } },
        server: { select: { hostname: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  // --- Support Tickets & Zero-Backdoor Support Access Grants ---

  async listSupportTickets() {
    const items = await this.db.supportTicket.findMany({
      include: {
        client: { select: { referenceCode: true, businessName: true, environment: true } },
        accessGrants: {
          orderBy: { createdAt: 'desc' },
          include: { engineer: { select: { email: true, fullName: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async createSupportTicket(params: { input: CreateSupportTicketInput; adminUserId: string }) {
    const ticketNumber = `SUP-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const ticket = await this.db.supportTicket.create({
      data: {
        ticketNumber,
        clientId: params.input.clientId,
        subject: params.input.subject,
        description: params.input.description,
        priority: params.input.priority,
        assignedToId: params.adminUserId,
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'SUPPORT_TICKET.CREATED',
        entityType: 'SupportTicket',
        entityId: ticket.id,
        metadata: { ticketNumber, priority: ticket.priority },
      },
    });
    return serializeSafeJson(ticket);
  }

  async updateSupportTicket(params: {
    ticketId: string;
    input: UpdateSupportTicketInput;
    adminUserId: string;
  }) {
    const updated = await this.db.supportTicket.update({
      where: { id: params.ticketId },
      data: {
        status: params.input.status,
        ...(params.input.status === 'RESOLVED' || params.input.status === 'CLOSED'
          ? { resolvedAt: new Date() }
          : {}),
      },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'SUPPORT_TICKET.UPDATED',
        entityType: 'SupportTicket',
        entityId: updated.id,
        metadata: { status: updated.status },
      },
    });
    return serializeSafeJson(updated);
  }

  async listSupportAccessGrants() {
    const items = await this.db.supportAccessGrant.findMany({
      include: {
        client: { select: { referenceCode: true, businessName: true, environment: true } },
        supportTicket: { select: { ticketNumber: true, subject: true } },
        engineer: { select: { email: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return serializeSafeJson(items);
  }

  async approveSupportAccessGrant(params: {
    grantId: string;
    input: ApproveSupportAccessGrantInput;
    adminUserId: string;
  }) {
    const grant = await this.db.supportAccessGrant.findUnique({ where: { id: params.grantId } });
    if (!grant || grant.revokedAt || grant.expiresAt <= new Date()) {
      throw new BadRequestException({
        code: 'GRANT_NOT_APPROVABLE',
        message: 'Grant is missing, expired, or already revoked',
      });
    }
    const updated = await this.db.supportAccessGrant.update({
      where: { id: grant.id },
      data: { clientApprovedBy: params.input.clientApprovedBy, approvedAt: new Date() },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'SUPPORT.ACCESS_GRANT_APPROVED',
        entityType: 'SupportAccessGrant',
        entityId: grant.id,
        metadata: { clientApprovedBy: params.input.clientApprovedBy },
      },
    });
    return serializeSafeJson(updated);
  }

  async revokeSupportAccessGrant(grantId: string, adminUserId: string) {
    const updated = await this.db.supportAccessGrant.update({
      where: { id: grantId },
      data: { revokedAt: new Date() },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'SUPPORT.ACCESS_GRANT_REVOKED',
        entityType: 'SupportAccessGrant',
        entityId: grantId,
      },
    });
    return serializeSafeJson(updated);
  }

  // --- Nexora Staff Admin Users, TOTP MFA & Audit Logs ---

  async listAdminUsers() {
    const items = await this.db.adminUser.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        mfaEnabled: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    return serializeSafeJson(items);
  }

  async createAdminUser(params: { input: CreateAdminUserInput; actorAdminId: string }) {
    const email = params.input.email.toLowerCase();
    const existing = await this.db.adminUser.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({ code: 'ADMIN_EMAIL_EXISTS', message: 'Admin email already exists' });
    }
    const passwordHash = await this.crypto.hashSecret(params.input.password);
    const created = await this.db.adminUser.create({
      data: {
        email,
        fullName: params.input.fullName,
        role: params.input.role,
        passwordHash,
      },
      select: { id: true, email: true, fullName: true, role: true, isActive: true, mfaEnabled: true },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.actorAdminId,
        action: 'ADMIN_USER.CREATED',
        entityType: 'AdminUser',
        entityId: created.id,
        metadata: { email, role: created.role },
      },
    });
    return serializeSafeJson(created);
  }

  async setAdminUserActiveStatus(params: {
    targetAdminId: string;
    isActive: boolean;
    actorAdminId: string;
  }) {
    if (params.targetAdminId === params.actorAdminId && !params.isActive) {
      throw new BadRequestException({
        code: 'CANNOT_DEACTIVATE_SELF',
        message: 'Cannot deactivate your own active Super Admin session',
      });
    }
    const updated = await this.db.$transaction(async (tx) => {
      const admin = await tx.adminUser.update({
        where: { id: params.targetAdminId },
        data: { isActive: params.isActive },
        select: { id: true, email: true, fullName: true, isActive: true },
      });
      if (!params.isActive) {
        await tx.adminSession.updateMany({
          where: { adminUserId: params.targetAdminId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await tx.adminAuditLog.create({
        data: {
          adminUserId: params.actorAdminId,
          action: params.isActive ? 'ADMIN_USER.ACTIVATED' : 'ADMIN_USER.DEACTIVATED',
          entityType: 'AdminUser',
          entityId: params.targetAdminId,
        },
      });
      return admin;
    });
    return serializeSafeJson(updated);
  }

  async enrollAdminMfa(adminUserId: string) {
    const admin = await this.db.adminUser.findUnique({ where: { id: adminUserId } });
    if (!admin) throw new NotFoundException({ code: 'ADMIN_NOT_FOUND', message: 'Admin user not found' });
    const secret = this.crypto.generateTotpSecret();
    await this.db.adminUser.update({
      where: { id: admin.id },
      data: { totpSecretEnc: this.crypto.encryptAtRest(secret), mfaEnabled: false },
    });
    const issuer = encodeURIComponent('Nexora Control Centre');
    const account = encodeURIComponent(admin.email);
    return {
      secret,
      otpauthUri: `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&digits=6&period=30`,
    };
  }

  async confirmAdminMfa(adminUserId: string, sessionId: string, code: string) {
    const admin = await this.db.adminUser.findUnique({ where: { id: adminUserId } });
    if (!admin?.totpSecretEnc) {
      throw new BadRequestException({ code: 'MFA_NOT_INITIATED', message: 'Start MFA enrolment first' });
    }
    const secret = this.crypto.decryptAtRest(admin.totpSecretEnc);
    if (!this.crypto.verifyTotp(secret, code)) {
      throw new BadRequestException({ code: 'INVALID_MFA_CODE', message: 'Invalid 6-digit code' });
    }
    await this.db.$transaction([
      this.db.adminUser.update({ where: { id: admin.id }, data: { mfaEnabled: true } }),
      this.db.adminSession.update({ where: { id: sessionId }, data: { mfaVerified: true } }),
      this.db.adminAuditLog.create({
        data: {
          adminUserId: admin.id,
          action: 'ADMIN_AUTH.MFA_ENROLLED',
          entityType: 'AdminUser',
          entityId: admin.id,
        },
      }),
    ]);
    return { mfaEnabled: true };
  }

  async listAuditLogs(page: number, pageSize: number) {
    const [total, items] = await Promise.all([
      this.db.adminAuditLog.count(),
      this.db.adminAuditLog.findMany({
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { adminUser: { select: { email: true, fullName: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return serializeSafeJson({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  }

  // --- STEP 5: Isolated Private Trial Lifecycle & Clean Trial-to-Paid Conversion ---

  async createPrivateTrial(params: { input: CreatePrivateTrialInput; adminUserId: string }) {
    const edition = await this.db.productEdition.findUnique({
      where: { code: params.input.productEditionCode },
    });
    if (!edition) {
      throw new NotFoundException({ code: 'EDITION_NOT_FOUND', message: 'Product edition not found' });
    }
    const slug = params.input.businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const subdomain = `trial-${slug || 'sandbox'}-${Date.now().toString().slice(-5)}`;
    const databaseRef = `demo_${subdomain.replace(/-/g, '_')}`;
    const rawInviteToken = this.crypto.generateOpaqueToken(24);
    const inviteTokenHash = this.crypto.sha256Hex(rawInviteToken);
    const expiresAt = new Date(Date.now() + params.input.durationDays * 24 * 60 * 60 * 1000);

    const demo = await this.db.$transaction(async (tx) => {
      const created = await tx.demoAccount.create({
        data: {
          businessName: params.input.businessName,
          contactName: params.input.contactName,
          contactEmail: params.input.contactEmail,
          contactPhone: params.input.contactPhone,
          productEditionId: edition.id,
          subdomain,
          databaseRef,
          isInstantSandbox: false,
          enabledModules: edition.defaultModules,
          inviteTokenHash,
          expiresAt,
          maxRecords: params.input.maxRecords,
          status: 'ACTIVE',
        },
        include: { productEdition: { select: { code: true, name: true } } },
      });
      if (params.input.leadId) {
        await tx.lead.update({
          where: { id: params.input.leadId },
          data: { status: 'TRIAL_PROVISIONED' },
        });
      }
      await tx.adminAuditLog.create({
        data: {
          adminUserId: params.adminUserId,
          action: 'DEMO.PRIVATE_TRIAL_CREATED',
          entityType: 'DemoAccount',
          entityId: created.id,
          metadata: {
            subdomain,
            edition: edition.code,
            durationDays: params.input.durationDays,
            maxRecords: params.input.maxRecords,
          },
        },
      });
      return created;
    });

    const env = getEnv();
    return serializeSafeJson({
      demoAccount: demo,
      inviteUrl: `${env.DEMO_PORTAL_ORIGIN}/?trialToken=${rawInviteToken}`,
      note: 'Save and send this single-use private trial link securely; the token hash is stored one-way.',
    });
  }

  async extendDemoAccount(params: {
    demoId: string;
    input: ExtendDemoInput;
    adminUserId: string;
  }) {
    const current = await this.db.demoAccount.findUnique({ where: { id: params.demoId } });
    if (!current || current.status === 'CONVERTED' || current.status === 'REVOKED') {
      throw new BadRequestException({
        code: 'DEMO_NOT_EXTENDABLE',
        message: 'Only active or expired trial accounts may be extended',
      });
    }
    const baseMs = Math.max(Date.now(), current.expiresAt.getTime());
    const nextExpiresAt = new Date(baseMs + params.input.additionalDays * 24 * 60 * 60 * 1000);
    const updated = await this.db.demoAccount.update({
      where: { id: current.id },
      data: { expiresAt: nextExpiresAt, status: 'ACTIVE' },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId: params.adminUserId,
        action: 'DEMO.EXTENDED',
        entityType: 'DemoAccount',
        entityId: current.id,
        metadata: { additionalDays: params.input.additionalDays, expiresAt: nextExpiresAt.toISOString() },
      },
    });
    return serializeSafeJson(updated);
  }

  async expireOverdueDemoAccounts(adminUserId: string) {
    const now = new Date();
    const res = await this.db.demoAccount.updateMany({
      where: { isInstantSandbox: false, status: 'ACTIVE', expiresAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
    await this.db.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'DEMO.OVERDUE_CLEANUP_EXECUTED',
        entityType: 'DemoAccount',
        metadata: { expiredCount: res.count },
      },
    });
    return { expiredCount: res.count, executedAt: now.toISOString() };
  }

  /**
   * Approved Trial-to-Paid Commercial Client Conversion:
   * Provisions a fresh production Client record and fresh isolated databaseRef —
   * NEVER copies arbitrary demo transactions into production databases.
   */
  async convertTrialToPaidClient(params: {
    demoId: string;
    input: ConvertTrialToClientInput;
    adminUserId: string;
  }) {
    // One transaction: a retry or double click can never create a second client.
    const client = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM demo_accounts WHERE id = ${params.demoId} FOR UPDATE`;
      const demo = await tx.demoAccount.findUnique({
      where: { id: params.demoId },
      include: { productEdition: true },
    });
      if (demo?.status === 'CONVERTED' && demo.convertedClientId) {
        const { encryptedDbUri: _redacted, ...existing } = await tx.client.findUniqueOrThrow({
          where: { id: demo.convertedClientId },
        });
        return serializeSafeJson(existing);
      }
      if (!demo || demo.isInstantSandbox || demo.status !== 'ACTIVE' && demo.status !== 'EXPIRED') {
      throw new BadRequestException({
        code: 'TRIAL_NOT_CONVERTIBLE',
        message: 'Only non-converted private trial accounts can be converted to paid clients',
      });
    }

      const converted = await this.createClientTx(tx, {
      adminUserId: params.adminUserId,
      input: {
        businessName: demo.businessName,
        businessCategory: params.input.businessCategory,
        contactName: demo.contactName,
        contactEmail: demo.contactEmail,
        contactPhone: demo.contactPhone,
        address: params.input.address,
        productEditionCode: demo.productEdition.code as ProductEditionCode,
        subdomain: params.input.subdomain,
        branchLimit: params.input.branchLimit,
        terminalLimit: params.input.terminalLimit,
        setupFeeMinor: params.input.setupFeeMinor,
        annualFeeMinor: params.input.annualFeeMinor,
      },
    });

      await tx.demoAccount.update({
        where: { id: demo.id },
      data: { status: 'CONVERTED', convertedClientId: converted.id },
    });
      await tx.adminAuditLog.create({
        data: {
          adminUserId: params.adminUserId,
          action: 'DEMO.CONVERTED_TO_PRODUCTION_CLIENT',
          entityType: 'DemoAccount',
          entityId: demo.id,
          metadata: {
            clientId: converted.id,
            clientRef: converted.referenceCode,
            cleanProductionDbRef: converted.databaseRef,
            demoTransactionsCopied: false,
          },
        },
      });
      return converted;
    });

    return serializeSafeJson({
      convertedClient: client,
      demoTransactionsCopied: false,
      note: 'Production client created with a clean isolated database reference; demo sandbox transactions are never copied into production.',
    });
  }
}
