import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';

export const eventSchema = z
  .object({
    requestId: z.string().uuid(),
    kind: z.enum(['INCIDENT', 'MAINTENANCE']),
    title: z.string().trim().min(4).max(120),
    description: z.string().trim().min(10).max(1000),
    serverId: z.string().uuid(),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
    startsAt: z.string().datetime().optional(),
    endsAt: z.string().datetime().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.kind === 'INCIDENT'
        ? !v.startsAt && !v.endsAt
        : Boolean(v.startsAt && v.endsAt && Date.parse(v.startsAt) < Date.parse(v.endsAt)),
    'Invalid maintenance window',
  );

export const nextStates: Record<string, string[]> = {
  OPEN: ['INVESTIGATING'],
  INVESTIGATING: ['MITIGATED'],
  MITIGATED: ['RESOLVED', 'INVESTIGATING'],
  SCHEDULED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED'],
};
export const transitionSchema = z
  .object({
    version: z.number().int().positive(),
    status: z.string().min(2).max(20),
    note: z.string().trim().min(8).max(500),
  })
  .strict();
export const pageSchema = z
  .object({
    query: z.string().trim().max(100).optional(),
    status: z
      .enum([
        'OPEN',
        'INVESTIGATING',
        'MITIGATED',
        'RESOLVED',
        'SCHEDULED',
        'IN_PROGRESS',
        'COMPLETED',
        'CANCELLED',
      ])
      .optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,4}$/)
      .optional(),
  })
  .strict();
export const allocationSchema = z
  .object({
    serverId: z.string().uuid(),
    updatedAt: z.string().datetime(),
    reason: z.string().trim().min(8).max(300),
  })
  .strict();
export const limitSchema = z
  .object({
    limit: z.number().int().min(1).max(10000),
    updatedAt: z.string().datetime(),
  })
  .strict();

export function checkTransition(
  current: string,
  next: string,
  start: Date | null,
  end: Date | null,
) {
  if (!nextStates[current]?.includes(next))
    throw new ConflictException('Invalid status transition');
  if (next === 'IN_PROGRESS' && (!start || !end || Date.now() < +start || Date.now() >= +end))
    throw new BadRequestException('Maintenance must start within the scheduled window');
}

export function checkCapacity(
  server: {
    environment: string;
    deploymentLimit: number | null;
    isHealthy: boolean;
    lastHeartbeatAt: Date | null;
  },
  environment: string,
  used: number,
) {
  const age = Date.now() - (server.lastHeartbeatAt?.getTime() ?? 0);
  if (server.environment !== environment) throw new ConflictException('Environment mismatch');
  if (!server.isHealthy || age < 0 || age > 15 * 60 * 1000)
    throw new ConflictException('Healthy telemetry within 15 minutes required');
  if (!server.deploymentLimit || used >= server.deploymentLimit)
    throw new ConflictException('No configured capacity available');
}
export const templateFor = {
  DEMO: 'demo-sandbox-isolated-v1',
  PRODUCTION: 'commercial-shared-api-isolated-db-v1',
  HEALTHCARE: 'healthcare-dedicated-node-v1',
} as const;
