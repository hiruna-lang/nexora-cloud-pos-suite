import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { resolveEffectiveConfig } from '@nexora/configuration';
import type { TenantPrismaClient } from '@nexora/db-tenant';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { toCsv } from '@nexora/utilities';
import type {
  CreateApprovalRequestInput,
  CreateAuditExportInput,
  CreateBranchInput,
  CreateTerminalInput,
  ReviewApprovalRequestInput,
  UpdatePolicyRulesInput,
  UpsertCustomFieldInput,
} from '@nexora/validation';
import { serializeSafeJson } from '../../common/filters/global-exception.filter';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';

const RESERVED_CUSTOM_FIELD_KEYS = new Set([
  'grand_total',
  'grand_total_minor',
  'net_subtotal',
  'tax_minor',
  'unit_price',
  'unit_price_minor',
  'unit_cost',
  'cogs',
  'balance_minor',
  'credit_limit',
  'doctor_diagnosis',
  'clinical_notes',
  'prescription_id',
  'password',
  'password_hash',
  'passcode',
  'pin',
  'secret',
  'token',
]);

/**
 * Hiruna POS-01..06 & POS-09 Service:
 * - Effective hierarchical configuration resolution (Platform -> Edition -> Plan -> Tenant -> Branch -> Terminal)
 * - Entitlement-enforced Branch & Terminal provisioning
 * - Versioned TenantPolicyRule & ApprovalRequest workflow
 * - Validated supplemental CustomFieldDefinition (zero financial/clinical invariant overrides)
 * - Scoped redacted Audit & Config export requests
 */
@Injectable()
export class BranchesService {
  constructor(private readonly controlDb: ControlPrismaService) {}

  private async resolveTenantLimits(tenant: TenantContext) {
    if (tenant.environment !== 'DEMO') {
      const client = await this.controlDb.client.findUnique({
        where: { id: tenant.tenantId },
        select: {
          branchLimit: true,
          terminalLimit: true,
          userLimit: true,
          activeConfigRevision: true,
        },
      });
      if (client) {
        return {
          branchLimit: client.branchLimit,
          terminalLimit: client.terminalLimit,
          userLimit: client.userLimit,
          revision: client.activeConfigRevision,
        };
      }
    }
    return { branchLimit: 5, terminalLimit: 10, userLimit: 50, revision: 1 };
  }

  async getEffectiveConfig(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    branchId?: string;
    terminalId?: string;
  }) {
    const [limits, settings, latestPolicy, customFields, branch] = await Promise.all([
      this.resolveTenantLimits(params.tenant),
      params.db.tenantSettings.findFirst(),
      params.db.tenantPolicyRule.findFirst({ orderBy: { version: 'desc' } }),
      params.db.customFieldDefinition.findMany({ where: { isActive: true } }),
      params.branchId
        ? params.db.branch.findUnique({ where: { id: params.branchId } })
        : params.db.branch.findFirst({ where: { id: { in: params.user.branchIds }, isActive: true } }),
    ]);

    const resolved = resolveEffectiveConfig({
      editionCode: params.tenant.productEditionCode,
      environment: params.tenant.environment,
      revision: limits.revision,
      planLimits: {
        branchLimit: limits.branchLimit,
        terminalLimit: limits.terminalLimit,
        userLimit: limits.userLimit,
      },
      tenantEnabledModules: params.tenant.enabledModules,
      tenantSettings: settings
        ? {
            businessName: settings.businessName,
            defaultLocale: settings.defaultLocale,
            receiptPaperWidth: settings.receiptPaperWidth,
            defaultServiceChargeBps: settings.defaultServiceChargeBps,
            allowNegativeStock: settings.allowNegativeStock,
            loyaltyEarnPerMinor: settings.loyaltyEarnPerMinor,
            offlineCashEnabled: latestPolicy?.offlineCashEnabled ?? true,
          }
        : undefined,
      branchOverride: branch
        ? {
            branchId: branch.id,
            serviceChargeBps: branch.serviceChargeBps,
            receiptHeader: branch.receiptHeader,
            receiptFooter: branch.receiptFooter,
          }
        : undefined,
      terminalOverride: params.terminalId ? { terminalId: params.terminalId } : undefined,
      customFields: customFields.map((f) => ({
        entityType: f.entityType,
        fieldKey: f.fieldKey,
        label: f.label,
        fieldType: f.fieldType,
        isRequired: f.isRequired,
        isVisible: f.isVisible,
      })),
      userPermissions: params.user.permissions,
    });

    return serializeSafeJson({
      ...resolved,
      policyVersion: latestPolicy?.version ?? 1,
    });
  }

  async createBranch(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    input: CreateBranchInput;
  }) {
    const limits = await this.resolveTenantLimits(params.tenant);
    const currentCount = await params.db.branch.count({ where: { isActive: true } });
    if (currentCount >= limits.branchLimit) {
      throw new ForbiddenException({
        code: 'ENTITLEMENT_LIMIT_EXCEEDED',
        message: `Purchased plan allows up to ${limits.branchLimit} active branch(es). Contact Nexora to upgrade.`,
      });
    }

    const dup = await params.db.branch.findUnique({ where: { code: params.input.code } });
    if (dup) {
      throw new ConflictException({
        code: 'BRANCH_CODE_EXISTS',
        message: `Branch code "${params.input.code}" already exists.`,
      });
    }

    const created = await params.db.$transaction(async (tx) => {
      const branch = await tx.branch.create({
        data: {
          code: params.input.code,
          name: params.input.name,
          address: params.input.address,
          phone: params.input.phone,
          operatingHours: params.input.operatingHours,
          warehouses: {
            create: {
              code: `WH-${params.input.code}`,
              name: `${params.input.name} Main Store`,
              isDefault: true,
            },
          },
        },
        include: { warehouses: true, terminals: true },
      });
      await tx.userBranch.create({
        data: { userId: params.user.id, branchId: branch.id },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: params.user.id,
          action: 'BRANCH.CREATED',
          entityType: 'Branch',
          entityId: branch.id,
          metadata: { code: branch.code, limit: limits.branchLimit },
        },
      });
      return branch;
    });

    return serializeSafeJson(created);
  }

  async createTerminal(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    user: AuthenticatedUser;
    branchId: string;
    input: CreateTerminalInput;
  }) {
    const limits = await this.resolveTenantLimits(params.tenant);
    const currentCount = await params.db.terminal.count({ where: { isActive: true } });
    if (currentCount >= limits.terminalLimit) {
      throw new ForbiddenException({
        code: 'ENTITLEMENT_LIMIT_EXCEEDED',
        message: `Purchased plan allows up to ${limits.terminalLimit} active register terminal(s). Contact Nexora to upgrade.`,
      });
    }
    const terminal = await params.db.terminal.create({
      data: {
        branchId: params.branchId,
        code: params.input.code,
        name: params.input.name,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.user.id,
        action: 'TERMINAL.CREATED',
        entityType: 'Terminal',
        entityId: terminal.id,
        metadata: {
          branchId: params.branchId,
          code: terminal.code,
          deviceIdentifier: params.input.deviceIdentifier,
          limit: limits.terminalLimit,
        },
      },
    });
    return serializeSafeJson(terminal);
  }

  async getPolicyRules(db: TenantPrismaClient) {
    const history = await db.tenantPolicyRule.findMany({
      orderBy: { version: 'desc' },
      take: 15,
    });
    const current = history[0] ?? {
      version: 1,
      maxCashierDiscountBps: 1500,
      maxCreditLimitMinor: 5_000_000n,
      returnWindowDays: 14,
      allowNegativeStock: false,
      expenseApprovalThresholdMinor: 2_500_000n,
      purchaseApprovalThresholdMinor: 10_000_000n,
      offlineCashEnabled: true,
      offlineMaxTxAmountMinor: 2_500_000n,
      offlineMaxPendingCount: 50,
    };
    return serializeSafeJson({ current, history });
  }

  async updatePolicyRules(params: {
    db: TenantPrismaClient;
    tenant: TenantContext;
    actorUserId: string;
    input: UpdatePolicyRulesInput;
  }) {
    const isHealthcare =
      params.tenant.productEditionCode === 'pharmacy' ||
      params.tenant.productEditionCode === 'clinic' ||
      params.tenant.environment === 'HEALTHCARE';
    if (isHealthcare && (params.input.allowNegativeStock || params.input.offlineCashEnabled)) {
      throw new BadRequestException({
        code: 'HEALTHCARE_POLICY_PROHIBITED',
        message:
          'Healthcare editions strictly forbid negative regulated-medicine stock and unverified offline queues.',
      });
    }

    const latest = await params.db.tenantPolicyRule.findFirst({ orderBy: { version: 'desc' } });
    const nextVersion = (latest?.version ?? 0) + 1;

    const created = await params.db.$transaction(async (tx) => {
      const rule = await tx.tenantPolicyRule.create({
        data: {
          version: nextVersion,
          maxCashierDiscountBps: params.input.maxCashierDiscountBps,
          maxCreditLimitMinor: BigInt(params.input.maxCreditLimitMinor),
          returnWindowDays: params.input.returnWindowDays,
          allowNegativeStock: params.input.allowNegativeStock,
          expenseApprovalThresholdMinor: BigInt(params.input.expenseApprovalThresholdMinor),
          purchaseApprovalThresholdMinor: BigInt(params.input.purchaseApprovalThresholdMinor),
          offlineCashEnabled: params.input.offlineCashEnabled,
          offlineMaxTxAmountMinor: BigInt(params.input.offlineMaxTxAmountMinor),
          offlineMaxPendingCount: params.input.offlineMaxPendingCount,
          updatedById: params.actorUserId,
        },
      });
      const settings = await tx.tenantSettings.findFirst();
      if (settings) {
        await tx.tenantSettings.update({
          where: { id: settings.id },
          data: {
            managerApprovalDiscountBps: params.input.maxCashierDiscountBps,
            allowNegativeStock: params.input.allowNegativeStock,
          },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorUserId: params.actorUserId,
          action: 'POLICY.RULES_VERSION_PUBLISHED',
          entityType: 'TenantPolicyRule',
          entityId: rule.id,
          metadata: { version: nextVersion, offlineCashEnabled: rule.offlineCashEnabled },
        },
      });
      return rule;
    });

    return serializeSafeJson(created);
  }

  async listApprovalRequests(db: TenantPrismaClient, branchId?: string, status?: string) {
    const items = await db.approvalRequest.findMany({
      where: {
        branchId: branchId || undefined,
        status: status || undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return serializeSafeJson(items);
  }

  async createApprovalRequest(params: {
    db: TenantPrismaClient;
    actorUserId: string;
    input: CreateApprovalRequestInput;
  }) {
    const latest = await params.db.tenantPolicyRule.findFirst({ orderBy: { version: 'desc' } });
    const req = await params.db.approvalRequest.create({
      data: {
        branchId: params.input.branchId,
        requestType: params.input.requestType,
        entityType: params.input.entityType,
        entityId: params.input.entityId,
        summary: params.input.summary,
        amountMinor: BigInt(params.input.amountMinor),
        policyVersion: latest?.version ?? 1,
        status: 'PENDING',
        requestedById: params.actorUserId,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'APPROVAL.REQUEST_CREATED',
        entityType: 'ApprovalRequest',
        entityId: req.id,
        metadata: { requestType: req.requestType, policyVersion: req.policyVersion },
      },
    });
    return serializeSafeJson(req);
  }

  async reviewApprovalRequest(params: {
    db: TenantPrismaClient;
    approvalId: string;
    actorUserId: string;
    input: ReviewApprovalRequestInput;
  }) {
    const current = await params.db.approvalRequest.findUnique({ where: { id: params.approvalId } });
    if (!current) {
      throw new NotFoundException({ code: 'APPROVAL_NOT_FOUND', message: 'Approval request not found' });
    }
    if (current.status !== 'PENDING') {
      throw new ConflictException({
        code: 'APPROVAL_ALREADY_DECIDED',
        message: `Approval request is already ${current.status}.`,
      });
    }
    const updated = await params.db.approvalRequest.update({
      where: { id: current.id },
      data: {
        status: params.input.decision,
        reviewedById: params.actorUserId,
        reviewNotes: params.input.reviewNotes,
        reviewedAt: new Date(),
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: `APPROVAL.REQUEST_${params.input.decision}`,
        entityType: 'ApprovalRequest',
        entityId: current.id,
        metadata: { policyVersion: current.policyVersion, requestType: current.requestType },
      },
    });
    return serializeSafeJson(updated);
  }

  async listCustomFields(db: TenantPrismaClient, entityType?: string) {
    return db.customFieldDefinition.findMany({
      where: { entityType: entityType || undefined },
      orderBy: [{ entityType: 'asc' }, { fieldKey: 'asc' }],
    });
  }

  async upsertCustomField(params: {
    db: TenantPrismaClient;
    actorUserId: string;
    input: UpsertCustomFieldInput;
  }) {
    const key = params.input.fieldKey.toLowerCase();
    if (RESERVED_CUSTOM_FIELD_KEYS.has(key)) {
      throw new BadRequestException({
        code: 'RESERVED_FIELD_KEY_PROHIBITED',
        message: `Field key "${key}" is reserved and cannot override financial, security, or clinical invariants.`,
      });
    }
    if (params.input.fieldType === 'SELECT' && params.input.options.length === 0) {
      throw new BadRequestException({
        code: 'SELECT_OPTIONS_REQUIRED',
        message: 'SELECT custom fields must declare at least one option.',
      });
    }
    const saved = await params.db.customFieldDefinition.upsert({
      where: {
        entityType_fieldKey: { entityType: params.input.entityType, fieldKey: key },
      },
      create: {
        entityType: params.input.entityType,
        fieldKey: key,
        label: params.input.label,
        fieldType: params.input.fieldType,
        options: params.input.options,
        isRequired: params.input.isRequired,
        isVisible: params.input.isVisible,
        isReportable: params.input.isReportable,
        isActive: params.input.isActive,
        createdById: params.actorUserId,
      },
      update: {
        label: params.input.label,
        fieldType: params.input.fieldType,
        options: params.input.options,
        isRequired: params.input.isRequired,
        isVisible: params.input.isVisible,
        isReportable: params.input.isReportable,
        isActive: params.input.isActive,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'CUSTOM_FIELD.UPSERTED',
        entityType: 'CustomFieldDefinition',
        entityId: saved.id,
        metadata: { targetEntity: saved.entityType, fieldKey: saved.fieldKey },
      },
    });
    return saved;
  }

  private redactPayload(value: unknown): unknown {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((v) => this.redactPayload(v));
    const sensitive = /(password|secret|token|passcode|totp|pan|cvv|diagnosis|clinical)/i;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sensitive.test(k) ? '[REDACTED]' : this.redactPayload(v);
    }
    return out;
  }

  async generateScopedAuditExport(params: {
    db: TenantPrismaClient;
    actorUserId: string;
    input: CreateAuditExportInput;
  }) {
    let csv = '';
    let rowCount = 0;

    if (params.input.scope === 'AUDIT_LOGS') {
      const logs = await params.db.auditEvent.findMany({
        include: { actorUser: { select: { email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });
      rowCount = logs.length;
      csv = toCsv(
        ['Timestamp', 'Action', 'Entity Type', 'Entity ID', 'Actor Email', 'Redacted Metadata'],
        logs.map((l) => [
          l.createdAt.toISOString(),
          l.action,
          l.entityType,
          l.entityId ?? '',
          l.actorUser?.email ?? 'System',
          JSON.stringify(this.redactPayload(l.metadata)),
        ]),
      );
    } else if (params.input.scope === 'CONFIG_HISTORY') {
      const rules = await params.db.tenantPolicyRule.findMany({ orderBy: { version: 'desc' }, take: 100 });
      rowCount = rules.length;
      csv = toCsv(
        ['Policy Version', 'Max Discount Bps', 'Return Window Days', 'Negative Stock', 'Offline Cash Enabled', 'Created At'],
        rules.map((r) => [
          r.version,
          r.maxCashierDiscountBps,
          r.returnWindowDays,
          r.allowNegativeStock,
          r.offlineCashEnabled,
          r.createdAt.toISOString(),
        ]),
      );
    } else if (params.input.scope === 'CUSTOMERS_REDACTED') {
      const custs = await params.db.customer.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 });
      rowCount = custs.length;
      csv = toCsv(
        ['Code', 'Name', 'Phone (Masked)', 'Loyalty Points', 'Balance Minor'],
        custs.map((c) => [
          c.code,
          c.name,
          c.phone.length > 4 ? `***${c.phone.slice(-4)}` : '***',
          c.loyaltyPoints,
          Number(c.balanceMinor),
        ]),
      );
    } else {
      const sales = await params.db.sale.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 });
      rowCount = sales.length;
      csv = toCsv(
        ['Sale Number', 'Status', 'Currency', 'Grand Total Minor', 'Completed At'],
        sales.map((s) => [
          s.saleNumber,
          s.status,
          s.currencyCode,
          Number(s.grandTotalMinor),
          s.completedAt?.toISOString() ?? '',
        ]),
      );
    }

    const exportRec = await params.db.tenantDataExportRequest.create({
      data: {
        scope: params.input.scope,
        status: 'COMPLETED',
        rowCount,
        requestedById: params.actorUserId,
      },
    });
    await params.db.auditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        action: 'GOVERNANCE.TENANT_EXPORT_GENERATED',
        entityType: 'TenantDataExportRequest',
        entityId: exportRec.id,
        metadata: { scope: params.input.scope, rowCount },
      },
    });
    return { exportRequest: exportRec, csv };
  }

  async listAuditExports(db: TenantPrismaClient) {
    return db.tenantDataExportRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}
