import { randomUUID } from 'node:crypto';
import { ControlPrismaClient } from '@nexora/db-control';
import { CryptoService } from '../common/crypto/crypto.service';
import { ControlPlaneService } from '../modules/tenants/control-plane.service';
import type { ControlPrismaService } from '../common/prisma/control-prisma.service';

/**
 * Live Docker Control-Plane PostgreSQL Integration Suite (STEPS 4 & 5).
 * Verifies real DB-backed product release gating, commercial billing/payments,
 * zero-backdoor SupportAccessGrants (including Healthcare write protection),
 * and isolated Private Trial -> Clean Production Client conversion.
 */
const controlDbUrl = process.env['TEST_CONTROL_DATABASE_URL'];
const describeControlLive = controlDbUrl ? describe : describe.skip;

describeControlLive('Live Control-Plane PostgreSQL Suite (Super Admin & Private Trials)', () => {
  const db = controlDbUrl
    ? new ControlPrismaClient({ datasources: { db: { url: controlDbUrl } } })
    : (null as unknown as ControlPrismaClient);
  const crypto = new CryptoService();
  const service = new ControlPlaneService(db as unknown as ControlPrismaService, crypto);

  afterAll(async () => {
    if (controlDbUrl && db) {
      await db.$disconnect();
    }
  });

  it('serializes competing incident updates and rejects overlapping maintenance', async () => {
    const admin = await db.adminUser.findFirstOrThrow({ where: { isActive: true } });
    const server = await db.serverNode.create({data:{
      hostname: randomUUID()+'.example.test', ipAddress:'192.0.2.1', environment:'DEMO', isHealthy:false,
    }});
    const input = {requestId:randomUUID(),kind:'INCIDENT' as const,serverId:server.id,
      title:'Database unavailable',description:'Isolated test incident',severity:'HIGH' as const};
    const event = await service.openEvent(input,admin.id);
    expect((await service.openEvent(input,admin.id)).id).toBe(event.id);
    const move = () => service.moveEvent(event.id,{version:1,status:'INVESTIGATING',note:'Checking logs'},admin.id);
    const race = await Promise.allSettled([move(),move()]);
    expect(race.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(await service.eventHistory(event.id)).toHaveLength(2);
    const window = {...input,requestId:randomUUID(),kind:'MAINTENANCE' as const,
      startsAt:new Date(Date.now()+3600000).toISOString(), endsAt:new Date(Date.now()+7200000).toISOString()};
    await service.openEvent(window,admin.id);
    await expect(service.openEvent({...window,requestId:randomUUID()},admin.id)).rejects.toThrow('overlaps');
  });

  it('records only one restore attestation and rejects failed artifacts', async () => {
    const admin = await db.adminUser.findFirstOrThrow({ where: { isActive: true } });
    const input = {
      scope: 'CONTROL_PLANE' as const,
      storageTarget: 's3://example/isolated-test.age',
      isEncrypted: true as const,
      checksumSha256: 'a'.repeat(64),
      sizeBytes: 123,
    };
    const failed = await service.recordBackupJob({
      adminUserId: admin.id,
      input: { ...input, status: 'FAILED' },
    });
    await expect(service.markBackupRestoreVerified(failed.id, admin.id)).rejects.toThrow();
    const job = await service.recordBackupJob({
      adminUserId: admin.id,
      input: { ...input, status: 'VERIFIED' },
    });
    const results = await Promise.allSettled([
      service.markBackupRestoreVerified(job.id, admin.id),
      service.markBackupRestoreVerified(job.id, admin.id),
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.adminAuditLog.count({
      where: { entityId: job.id, action: 'BACKUP.RESTORE_DRILL_VERIFIED' },
    })).toBe(1);
  });

  it('enforces honest readiness gate, runs full Nexora billing & overpayment guard, enforces Healthcare support grant rules, and converts private trials cleanly without copying demo data', async () => {
    const admin = await db.adminUser.findFirstOrThrow({ where: { isActive: true } });

    // 1. Readiness Gate: Publishing demo on a TESTING product must be REJECTED
    const restaurantEd = await db.productEdition.findUniqueOrThrow({ where: { code: 'restaurant' } });
    await expect(
      service.updateProductEdition({
        editionId: restaurantEd.id,
        adminUserId: admin.id,
        input: { readinessStatus: 'TESTING', demoPublished: true },
      }),
    ).rejects.toThrow();

    // 2. Provision Private Trial with SHA-256 invite token + Convert cleanly to paid production Client
    const ts = Date.now();
    const trialRes = (await service.createPrivateTrial({
      adminUserId: admin.id,
      input: {
        businessName: `Colombo Spice Trial ${ts}`,
        contactName: 'Kasun Silva',
        contactEmail: `kasun-${ts}@example.lk`,
        contactPhone: '0771234567',
        productEditionCode: 'restaurant',
        durationDays: 7,
        maxRecords: 3000,
      },
    })) as unknown as {
      demoAccount: { id: string; subdomain: string; status: string };
      inviteUrl: string;
    };
    expect(trialRes.demoAccount.status).toBe('ACTIVE');
    expect(trialRes.inviteUrl).toContain('?trialToken=');

    const conv = (await service.convertTrialToPaidClient({
      demoId: trialRes.demoAccount.id,
      adminUserId: admin.id,
      input: {
        subdomain: `prod-spice-${ts.toString().slice(-6)}`,
        businessCategory: 'Hospitality',
        address: '42 Galle Road, Colombo 03',
        branchLimit: 2,
        terminalLimit: 4,
        setupFeeMinor: 15000000,
        annualFeeMinor: 6000000,
      },
    })) as unknown as {
      convertedClient: { id: string; databaseRef: string };
      demoTransactionsCopied: boolean;
    };
    expect(conv.demoTransactionsCopied).toBe(false);
    expect(conv.convertedClient.databaseRef).not.toBe(trialRes.demoAccount.subdomain);

    const target = await db.serverNode.create({data:{
      hostname: randomUUID()+'.example.test', ipAddress:'192.0.2.2', environment:'PRODUCTION',
      isHealthy:true,lastHeartbeatAt:new Date(),
    }});
    await service.setDeploymentLimit(target.id,{limit:1,updatedAt:target.updatedAt.toISOString()},admin.id);
    const queueInput={clientId:conv.convertedClient.id,adminUserId:admin.id,
      templateName:'commercial-shared-api-isolated-db-v1',targetVersion:'0.1.0',idempotencyKey:randomUUID()};
    const deployment=await service.queueAllowlistedDeployment(queueInput);
    expect((await service.queueAllowlistedDeployment(queueInput)).id).toBe(deployment.id);
    await expect(service.queueAllowlistedDeployment({...queueInput,targetVersion:'0.1.1'})).rejects.toThrow('already used');
    const assign={serverId:target.id,updatedAt:new Date(deployment.updatedAt).toISOString(),reason:'Isolated test assignment'};
    await service.allocateDeployment(deployment.id,assign,admin.id);
    await expect(service.allocateDeployment(deployment.id,assign,admin.id)).rejects.toThrow('Refresh');
    const next=await service.queueAllowlistedDeployment({...queueInput,idempotencyKey:randomUUID()});
    await expect(service.allocateDeployment(next.id,{...assign,updatedAt:new Date(next.updatedAt).toISOString()},admin.id)).rejects.toThrow('capacity');
    const failure=await db.deployment.update({where:{id:deployment.id},data:{status:'FAILED'}});
    await service.allocateDeployment(deployment.id,{...assign,updatedAt:failure.updatedAt.toISOString()},admin.id);
    expect(await db.deployment.findUnique({where:{id:deployment.id}})).toMatchObject({retryCount:1,status:'QUEUED',healthCheckPassed:false});

    // 3. Nexora Invoice -> Partial Payment -> Overpayment Rejected -> Final Payment -> PAID
    const inv = (await service.createNexoraInvoice({
      adminUserId: admin.id,
      input: {
        clientId: conv.convertedClient.id,
        description: 'Setup & Year-1 Hosting',
        amountMinor: 10000000,
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      },
    })) as unknown as { id: string; status: string };
    expect(inv.status).toBe('ISSUED');

    const p1 = (await service.recordNexoraPayment({
      invoiceId: inv.id,
      adminUserId: admin.id,
      input: { amountMinor: 4000000, method: 'BANK_TRANSFER', referenceNo: 'SAMPATH-01' },
    })) as unknown as { invoice: { status: string; paidMinor: number } };
    expect(p1.invoice.status).toBe('PARTIALLY_PAID');

    await expect(
      service.recordNexoraPayment({
        invoiceId: inv.id,
        adminUserId: admin.id,
        input: { amountMinor: 7000000, method: 'BANK_TRANSFER' },
      }),
    ).rejects.toThrow();

    const p2 = (await service.recordNexoraPayment({
      invoiceId: inv.id,
      adminUserId: admin.id,
      input: { amountMinor: 6000000, method: 'BANK_TRANSFER', referenceNo: 'SAMPATH-02' },
    })) as unknown as { invoice: { status: string } };
    expect(p2.invoice.status).toBe('PAID');

    // 4. Healthcare Client SupportAccessGrant: LIMITED_WRITE must be blocked; READ_ONLY allowed + revocable
    const clinicClient = (await service.createClient({
      adminUserId: admin.id,
      input: {
        businessName: `HealthCare Test Clinic ${ts}`,
        businessCategory: 'Healthcare',
        contactName: 'Dr. Perera',
        contactEmail: `dr-${ts}@example.lk`,
        contactPhone: '0772223344',
        address: 'Colombo 07',
        productEditionCode: 'clinic',
        subdomain: `hc-clinic-${ts.toString().slice(-6)}`,
        branchLimit: 1,
        terminalLimit: 2,
        setupFeeMinor: 0,
        annualFeeMinor: 0,
      },
    })) as unknown as { id: string; environment: string };
    expect(clinicClient.environment).toBe('HEALTHCARE');

    const ticket = (await service.createSupportTicket({
      adminUserId: admin.id,
      input: {
        clientId: clinicClient.id,
        subject: 'Investigate printer queue timeout',
        description: 'Thermal label printer queue shows timeout error on reception PC',
        priority: 'HIGH',
      },
    })) as unknown as { id: string };

    await expect(
      service.createSupportAccessGrant({
        engineerId: admin.id,
        input: {
          clientId: clinicClient.id,
          supportTicketId: ticket.id,
          reason: 'Attempting illegal write grant on healthcare environment',
          accessLevel: 'LIMITED_WRITE',
          durationMinutes: 30,
        },
      }),
    ).rejects.toThrow();

    const grant = (await service.createSupportAccessGrant({
      engineerId: admin.id,
      input: {
        clientId: clinicClient.id,
        supportTicketId: ticket.id,
        reason: 'Inspect non-PHI print bridge diagnostics log',
        accessLevel: 'READ_ONLY',
        durationMinutes: 30,
      },
    })) as unknown as { id: string };

    const approved = (await service.approveSupportAccessGrant({
      grantId: grant.id,
      adminUserId: admin.id,
      input: { clientApprovedBy: 'Dr. Perera (Clinic Director)' },
    })) as unknown as { clientApprovedBy: string };
    expect(approved.clientApprovedBy).toContain('Dr. Perera');

    const revoked = (await service.revokeSupportAccessGrant(grant.id, admin.id)) as unknown as {
      revokedAt: string | null;
    };
    expect(revoked.revokedAt).not.toBeNull();
  });
});
