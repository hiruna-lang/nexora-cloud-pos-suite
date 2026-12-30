import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  cashierPinUnlockSchema,
  loginSchema,
  type LoginInput,
} from '@nexora/validation';
import type { Response } from 'express';
import { getEnv } from '../../common/config/env';
import {
  ControlPlaneRoute,
  CurrentTenant,
  CurrentUser,
  Public,
} from '../../common/decorators/auth.decorators';
import {
  ADMIN_SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from '../../common/guards/session-auth.guard';
import type { TenantScopedRequest } from '../../common/guards/tenant-resolution.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ControlPrismaService } from '../../common/prisma/control-prisma.service';
import type { AuthenticatedUser, TenantContext } from '@nexora/types';
import { AuthService } from './auth.service';

const adminLaunchSchema = z
  .object({
    launchToken: z.string().trim().min(20).max(128),
  })
  .strict();

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly controlDb: ControlPrismaService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Req() req: TenantScopedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
  ) {
    const result = await this.authService.loginTenantUser({
      db: req.tenantDb!,
      tenant: req.tenant!,
      input: body,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setSessionCookies(res, SESSION_COOKIE_NAME, result.rawSessionToken, result.csrfToken, result.expiresAt);
    return { user: result.user, csrfToken: result.csrfToken };
  }

  @Public()
  @Post('admin-launch')
  @HttpCode(HttpStatus.OK)
  async adminLaunch(
    @Req() req: TenantScopedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(adminLaunchSchema)) body: { launchToken: string },
  ) {
    const result = await this.authService.launchBasePosFromAdminToken({
      db: req.tenantDb!,
      tenant: req.tenant!,
      launchToken: body.launchToken,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setSessionCookies(res, SESSION_COOKIE_NAME, result.rawSessionToken, result.csrfToken, result.expiresAt);
    return { user: result.user, csrfToken: result.csrfToken };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: TenantScopedRequest,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await req.tenantDb!.session.update({
      where: { id: user.sessionId },
      data: { revokedAt: new Date() },
    });
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
    return { loggedOut: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser, @CurrentTenant() tenant: TenantContext) {
    return this.authService.buildSessionBootstrap(user, tenant);
  }

  @Post('cashier-pin-unlock')
  @HttpCode(HttpStatus.OK)
  async cashierPinUnlock(
    @Req() req: TenantScopedRequest,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(cashierPinUnlockSchema))
    body: { terminalId: string; pin: string },
  ) {
    return this.authService.unlockCashierByPin({
      db: req.tenantDb!,
      tenant,
      terminalId: body.terminalId,
      pin: body.pin,
      actorUserId: user.id,
    });
  }

  @ControlPlaneRoute()
  @Public()
  @Post('control-plane/login')
  @HttpCode(HttpStatus.OK)
  async controlPlaneLogin(
    @Req() req: TenantScopedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
  ) {
    const result = await this.authService.loginControlPlaneAdmin({
      input: body,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setSessionCookies(
      res,
      ADMIN_SESSION_COOKIE_NAME,
      result.rawSessionToken,
      result.csrfToken,
      result.expiresAt,
      'strict',
    );
    return { admin: result.admin, csrfToken: result.csrfToken };
  }

  @ControlPlaneRoute()
  @Post('control-plane/logout')
  @HttpCode(HttpStatus.OK)
  async controlPlaneLogout(
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.controlDb.adminSession.update({
      where: { id: user.sessionId },
      data: { revokedAt: new Date() },
    });
    res.clearCookie(ADMIN_SESSION_COOKIE_NAME, { path: '/' });
    res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
    return { loggedOut: true };
  }

  @ControlPlaneRoute()
  @Get('control-plane/me')
  controlPlaneMe(@CurrentUser() user: AuthenticatedUser) {
    return { admin: user };
  }

  private setSessionCookies(
    res: Response,
    sessionCookieName: string,
    sessionToken: string,
    csrfToken: string,
    expiresAt: Date,
    sameSite: 'lax' | 'strict' = 'lax',
  ): void {
    const env = getEnv();
    const secure = env.COOKIE_SECURE || env.NODE_ENV === 'production';
    res.cookie(sessionCookieName, sessionToken, {
      httpOnly: true,
      secure,
      sameSite,
      expires: expiresAt,
      path: '/',
      domain: env.COOKIE_DOMAIN || undefined,
    });
    // CSRF token cookie is readable by same-origin JS to echo in X-CSRF-Token header
    res.cookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      secure,
      sameSite,
      expires: expiresAt,
      path: '/',
      domain: env.COOKIE_DOMAIN || undefined,
    });
  }
}
