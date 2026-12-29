import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ALL_PRODUCT_EDITIONS } from '@nexora/configuration';
import {
  requestPrivateTrialSchema,
  type RequestPrivateTrialInput,
} from '@nexora/validation';
import { getEnv } from '../../common/config/env';
import { CryptoService } from '../../common/crypto/crypto.service';
import { Public } from '../../common/decorators/auth.decorators';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';
import { CommercialService } from '../tenants/commercial.service';

@ApiTags('Public Demo Portal')
@Controller('public/demo-portal')
export class DemoPortalController {
  constructor(
    private readonly controlDb: ControlPrismaService,
    private readonly crypto: CryptoService,
    private readonly commercial: CommercialService,
  ) {}

  /** Approved, versioned commercial prices. Empty until an AVAILABLE edition is published. */
  @Public()
  @Get('plans')
  plans() {
    return this.commercial.listPublicPlans();
  }

  /**
   * Returns all 15 Nexora POS products merging live Control-Plane DB readiness & demoPublished
   * gates with static catalog descriptions. Never advertises unfinished products as live demos.
   */
  @Public()
  @Get('catalog')
  async catalog() {
    const env = getEnv();
    const dbEditions = await this.controlDb.productEdition.findMany();
    const dbMap = new Map(dbEditions.map((e) => [e.code, e]));

    return {
      company: 'Nexora Digital Solutions',
      suiteName: 'Nexora Cloud POS Suite',
      products: ALL_PRODUCT_EDITIONS.map((p) => {
        const dbEd = dbMap.get(p.code);
        const readinessStatus = dbEd?.readinessStatus ?? p.readinessStatus;
        const demoAvailable = Boolean(dbEd?.demoPublished && readinessStatus === 'AVAILABLE');
        return {
          order: p.order,
          code: p.code,
          name: dbEd?.name ?? p.name,
          category: dbEd?.category ?? p.category,
          icon: p.icon,
          shortDescription: dbEd?.shortDescription ?? p.shortDescription,
          keyFeatures: p.keyFeatures,
          readinessStatus,
          demoAvailable,
          requiresHealthcareBoundary: p.requiresHealthcareBoundary,
          supportedVersion: dbEd?.supportedVersion ?? '0.1.0',
          demoLaunchUrl: demoAvailable
            ? `${env.POS_WEB_ORIGIN}/?edition=${p.code}&mode=demo`
            : null,
        };
      }),
    };
  }

  /**
   * Validates an isolated private trial invitation token (SHA-256 hashed at rest).
   * Enforces expiry and revocation server-side; prevents accessing production data.
   */
  @Public()
  @Get('trial-invite/:token')
  async validateTrialInvite(@Param('token') rawToken: string) {
    const tokenHash = this.crypto.sha256Hex(rawToken.trim());
    const trial = await this.controlDb.demoAccount.findUnique({
      where: { inviteTokenHash: tokenHash },
      include: { productEdition: { select: { code: true, name: true, requiresHealthcareBoundary: true } } },
    });
    if (!trial) {
      throw new NotFoundException({
        code: 'TRIAL_INVITE_NOT_FOUND',
        message: 'Private trial invitation link is invalid',
      });
    }
    const isExpired = trial.expiresAt.getTime() <= Date.now();
    if (isExpired && trial.status === 'ACTIVE') {
      await this.controlDb.demoAccount.update({
        where: { id: trial.id },
        data: { status: 'EXPIRED' },
      });
    }
    const effectiveStatus = isExpired && trial.status === 'ACTIVE' ? 'EXPIRED' : trial.status;
    const env = getEnv();
    return {
      businessName: trial.businessName,
      subdomain: trial.subdomain,
      productCode: trial.productEdition.code,
      productName: trial.productEdition.name,
      status: effectiveStatus,
      expiresAt: trial.expiresAt.toISOString(),
      maxRecords: trial.maxRecords,
      isHealthcareSampleOnly: trial.productEdition.requiresHealthcareBoundary,
      workspaceUrl:
        effectiveStatus === 'ACTIVE'
          ? `${env.POS_WEB_ORIGIN}/?edition=${trial.productEdition.code}&mode=trial&sub=${encodeURIComponent(trial.subdomain)}`
          : null,
    };
  }

  @Public()
  @Post('trial-requests')
  async requestTrial(
    @Body(new ZodValidationPipe(requestPrivateTrialSchema)) body: RequestPrivateTrialInput,
  ) {
    const lead = await this.controlDb.$transaction(async (tx) => {
      // A repeated submission within 24 hours returns the first request, with its consent record
      const email = body.contactEmail.toLowerCase();
      const lockKey = `lead:${email}:${body.productEditionCode}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const existing = await tx.lead.findFirst({
        where: {
          contactEmail: { equals: email, mode: 'insensitive' },
          productEditionCode: body.productEditionCode,
          status: { in: ['NEW', 'CONTACTED'] },
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      });
      if (existing) return existing;
      return tx.lead.create({
      data: {
        businessName: body.businessName,
        contactName: body.contactName,
        contactEmail: body.contactEmail,
        contactPhone: body.contactPhone,
        productEditionCode: body.productEditionCode,
        source: 'PUBLIC_DEMO_PORTAL_TRIAL',
        marketingOptIn: body.marketingOptIn,
        consentAcceptedAt: new Date(),
        notes: `Requested ${body.durationDays}-day isolated private trial`,
      },
      });
    });

    return {
      requestId: lead.id,
      status: 'RECEIVED',
      message:
        'Your private trial request has been registered. Nexora Digital Solutions will provision an isolated trial workspace and issue your secure invitation link.',
    };
  }
}
