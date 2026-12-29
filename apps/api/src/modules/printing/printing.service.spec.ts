import type { TenantPrismaClient } from '@nexora/db-tenant';
import type { TenantContext } from '@nexora/types';
import { PrintingService } from './printing.service';

describe('printer diagnostics', () => {
  const service = new PrintingService();
  const findFirst = jest.fn().mockResolvedValue(null);
  const create = jest.fn();
  const args = {
    db: {
      printerProfile: { findFirst },
      printJob: { create },
      auditEvent: { create: jest.fn() },
    } as unknown as TenantPrismaClient,
    tenant: { businessName: 'Test', currencyCode: 'LKR', isDemo: true } as TenantContext,
    branchId: 'branch',
    actorUserId: 'actor',
    previewOnly: true,
  };

  it('scopes queue reads and updates to server-authorized branches', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const findUnique = jest.fn().mockResolvedValue(null);
    const db = { printJob: { findMany, findUnique } } as unknown as TenantPrismaClient;
    await service.listJobs(db, ['allowed']);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { branchId: { in: ['allowed'] }, status: undefined },
    }));
    await expect(service.markPrinted(db, [], 'other')).rejects.toThrow();
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'other', branchId: { in: [] } } });
  });

  it('does not enqueue previews', async () => {
    const result = await service.createTestPrint(args);
    expect(result.job).toBeNull();
    expect(result.bridgePayload.jobId).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it('fails closed for a profile outside the active branch', async () => {
    await expect(service.createTestPrint({ ...args, profileId: 'other' })).rejects.toThrow();
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'other', branchId: args.branchId, isActive: true },
    });
    expect(create).not.toHaveBeenCalled();
  });
});
