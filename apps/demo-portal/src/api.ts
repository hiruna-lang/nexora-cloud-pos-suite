import { z } from 'zod';

const productSchema = z.object({
  order: z.number().int().positive(),
  code: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  icon: z.string().min(1),
  shortDescription: z.string(),
  keyFeatures: z.array(z.string()),
  readinessStatus: z.enum(['PLANNED', 'IN_DEVELOPMENT', 'TESTING', 'AVAILABLE']),
  demoAvailable: z.boolean(),
  requiresHealthcareBoundary: z.boolean(),
  supportedVersion: z.string(),
  demoLaunchUrl: z.string().url().nullable(),
});

export const catalogSchema = z.object({
  company: z.string(),
  suiteName: z.string(),
  products: z.array(productSchema).length(15),
});

export const trialInviteSchema = z.object({
  businessName: z.string(),
  subdomain: z.string(),
  productCode: z.string(),
  productName: z.string(),
  status: z.string(),
  expiresAt: z.string().datetime(),
  maxRecords: z.number().int().nonnegative(),
  isHealthcareSampleOnly: z.boolean(),
  workspaceUrl: z.string().url().nullable(),
});

export const trialRequestResponseSchema = z.object({
  requestId: z.string().uuid(),
  status: z.literal('RECEIVED'),
  message: z.string(),
});

export type CatalogProduct = z.infer<typeof productSchema>;
export type TrialInvite = z.infer<typeof trialInviteSchema>;

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';
const POS_WEB_ORIGIN = import.meta.env.VITE_POS_WEB_ORIGIN ?? 'http://localhost:5173';

export class ApiConnectionError extends Error {
  constructor() {
    super('Could not connect to the Nexora service.');
    this.name = 'ApiConnectionError';
  }
}

export function getApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function requestJson(url: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error instanceof TypeError) throw new ApiConnectionError();
    throw error;
  }
  const body: unknown = await response.json();

  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'message' in body &&
      typeof body.message === 'string'
        ? body.message
        : `Request failed (${response.status})`;
    throw new Error(message);
  }

  return body;
}

export function isSafeWorkspaceUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    const configuredOrigin = new URL(POS_WEB_ORIGIN);
    return (
      url.origin === configuredOrigin.origin &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          (url.hostname === 'localhost' || url.hostname === '127.0.0.1')))
    );
  } catch {
    return false;
  }
}
