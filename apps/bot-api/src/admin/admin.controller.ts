import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type Request } from 'express';
import { type AdminPrincipal } from '../auth/admin-roles';
import { MessengerService } from '../messenger/messenger.service';
import { AdminAuthGuard } from './admin-auth.guard';
import type { AdminSessionClaims } from './admin-session';
import { isUpdateBotReplyDto } from './dto/update-bot-reply.dto';
import { AdminService } from './admin.service';
import { OwnerSessionGuard } from './owner-session.guard';

type RequestWithAdminSession = Request & {
  adminSession?: AdminSessionClaims | null;
};

type ResolveResult = 'SUCCESS' | 'FAILED';
type ResolveTransactionDto = {
  transferIdVerified: boolean;
  amountVerified: boolean;
  payoutSent: boolean;
  result: ResolveResult;
  failureReason?: string;
};

type UpdateExchangeRateDto = {
  rate: number;
};

type CreateAdminUserDto = {
  email: string;
  name: string;
  password?: string;
  passwordHash?: string;
  role: string;
};

type UpdateAdminRoleDto = {
  role: string;
};

type AdminRequest = Request & {
  adminPrincipal?: AdminPrincipal;
};

function isResolveResult(value: unknown): value is ResolveResult {
  return value === 'SUCCESS' || value === 'FAILED';
}

function isResolveTransactionDto(
  value: unknown,
): value is ResolveTransactionDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<ResolveTransactionDto>;
  const hasValidFailureReason =
    body.failureReason === undefined || typeof body.failureReason === 'string';

  return (
    typeof body.transferIdVerified === 'boolean' &&
    typeof body.amountVerified === 'boolean' &&
    typeof body.payoutSent === 'boolean' &&
    isResolveResult(body.result) &&
    hasValidFailureReason
  );
}

function isUpdateExchangeRateDto(
  value: unknown,
): value is UpdateExchangeRateDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<UpdateExchangeRateDto>;
  return (
    typeof body.rate === 'number' && Number.isFinite(body.rate) && body.rate > 0
  );
}

function isCreateAdminUserDto(value: unknown): value is CreateAdminUserDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<CreateAdminUserDto>;

  return (
    typeof body.email === 'string' &&
    typeof body.name === 'string' &&
    (typeof body.password === 'string' ||
      typeof body.passwordHash === 'string') &&
    typeof body.role === 'string'
  );
}

function isUpdateAdminRoleDto(value: unknown): value is UpdateAdminRoleDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<UpdateAdminRoleDto>;

  return typeof body.role === 'string';
}

@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly messengerService: MessengerService,
  ) {}

  @Post('auth/login')
  async login(@Req() req: AdminRequest) {
    const principal = this.requirePrincipal(req);

    await this.adminService.writeAuditLog({
      actor: principal.email,
      action: 'LOGIN',
      transactionId: 'admin-auth',
      payload: { role: principal.role },
      result: { ok: true },
    });

    return {
      ok: true,
      user: principal,
    };
  }

  @Post('auth/logout')
  async logout(@Req() req: AdminRequest) {
    const principal = this.requirePrincipal(req);

    await this.adminService.writeAuditLog({
      actor: principal.email,
      action: 'LOGOUT',
      transactionId: 'admin-auth',
      payload: { role: principal.role },
      result: { ok: true },
    });

    return { ok: true };
  }

  @Get('transactions')
  async listTransactions(
    @Req() req: AdminRequest,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'VIEW_TRANSACTIONS');

    return this.adminService.listTransactions({
      status,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Get('transactions/:id')
  async getTransactionById(@Req() req: AdminRequest, @Param('id') id: string) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'VIEW_TRANSACTIONS');

    return this.adminService.getTransactionById(id);
  }

  @Post('transactions/:id/resolve')
  async resolveTransaction(
    @Req() req: AdminRequest,
    @Param('id') transactionId: string,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'RESOLVE_TRANSACTIONS');

    if (!isResolveTransactionDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: transferIdVerified(boolean), amountVerified(boolean), payoutSent(boolean), result(SUCCESS|FAILED), failureReason?(string).',
      );
    }

    const result = await this.messengerService.resolveAgentWorkflow({
      transactionId,
      transferIdVerified: body.transferIdVerified,
      amountVerified: body.amountVerified,
      payoutSent: body.payoutSent,
      result: body.result,
      failureReason: body.failureReason,
    });

    await this.adminService.writeAuditLog({
      actor: adminUser || principal.email,
      action: body.result === 'SUCCESS' ? 'RESOLVE_SUCCESS' : 'RESOLVE_FAILED',
      transactionId,
      payload: { ...body, role: principal.role },
      result: result as Record<string, unknown>,
    });

    return result;
  }

  @UseGuards(OwnerSessionGuard)
  @Post('users')
  async createAdminUser(
    @Body() body: CreateAdminUserDto,
    @Headers('x-admin-user') adminUser: string | undefined,
    @Req() req: RequestWithAdminSession,
  ) {
    if (!isCreateAdminUserDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: email(string), name(string), password(string) or passwordHash(string), role(OWNER|ADMIN|REVIEWER).',
      );
    }

    const claims = req.adminSession;
    if (!claims || claims.role !== 'OWNER') {
      await this.adminService.writeAuditLog({
        actor: adminUser || claims?.email || claims?.sub || 'unknown-admin',
        action: 'CREATE_USER_DENIED',
        transactionId: 'admin-user',
        payload: {
          email: body.email,
          role: body.role,
        },
        result: {
          reason: 'owner role required',
        },
      });
      throw new ForbiddenException('Owner role is required');
    }

    const actor = adminUser || claims.email || claims.sub;

    try {
      this.adminService.assertCanCreateUser(claims.sub);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === HttpStatus.TOO_MANY_REQUESTS) {
        await this.adminService.writeAuditLog({
          actor,
          action: 'CREATE_USER_RATE_LIMITED',
          transactionId: 'admin-user',
          payload: {
            email: body.email,
            role: body.role,
          },
          result: {
            error: error.message,
          },
        });
      }
      throw error;
    }

    try {
      const created = await this.adminService.createAdminUserAccount(body);

      await this.adminService.writeAuditLog({
        actor,
        action: 'CREATE_USER',
        transactionId: created.id,
        payload: {
          email: body.email,
          role: body.role,
        },
        result: {
          id: created.id,
          email: created.email,
          role: created.role,
        },
      });

      return created;
    } catch (error) {
      await this.adminService.writeAuditLog({
        actor,
        action: 'CREATE_USER_FAILED',
        transactionId: 'admin-user',
        payload: {
          email: body.email,
          role: body.role,
        },
        result: {
          error: error instanceof Error ? error.message : 'unknown error',
        },
      });
      throw error;
    }
  }

  @Get('audit-logs')
  async getAuditLogs(@Req() req: AdminRequest, @Query('limit') limit?: string) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'VIEW_AUDIT_LOGS');

    return this.adminService.readAuditLogs(limit ? Number(limit) : 50);
  }

  @Get('exchange-rate')
  async getActiveExchangeRate(@Req() req: AdminRequest) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'VIEW_SETTINGS');

    return this.adminService.getActiveExchangeRate();
  }

  @Post('exchange-rate')
  async updateActiveExchangeRate(
    @Req() req: AdminRequest,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'MANAGE_EXCHANGE_RATE');

    if (!isUpdateExchangeRateDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: rate(number > 0).',
      );
    }

    const updated = await this.adminService.updateActiveExchangeRate(body.rate);

    await this.adminService.writeAuditLog({
      actor: adminUser || principal.email,
      action: 'UPDATE_EXCHANGE_RATE',
      transactionId: 'exchange-rate',
      payload: {
        rate: body.rate,
        role: principal.role,
      },
      result: {
        id: updated.id,
        rate: updated.rate,
      },
    });

    return updated;
  }

  @Get('bot-replies/:key')
  async getBotReplyTemplates(
    @Req() req: AdminRequest,
    @Param('key') key: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'VIEW_SETTINGS');

    return this.adminService.getBotReplyTemplates(key);
  }

  @Post('bot-replies/:key')
  async updateBotReplyTemplates(
    @Req() req: AdminRequest,
    @Param('key') key: string,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'MANAGE_BOT_REPLIES');

    if (!isUpdateBotReplyDto(body)) {
      throw new BadRequestException(
        'Invalid body. Provide one or more non-empty strings for EN, FR, MG.',
      );
    }

    const updated = await this.adminService.updateBotReplyTemplates(key, body);

    await this.adminService.writeAuditLog({
      actor: adminUser || principal.email,
      action: 'UPDATE_BOT_REPLY',
      transactionId: `bot-reply:${key}`,
      payload: { ...(body as Record<string, unknown>), role: principal.role },
      result: updated as Record<string, unknown>,
    });

    return updated;
  }

  @Get('users')
  async listAdminUsers(@Req() req: AdminRequest) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'MANAGE_USERS');

    return this.adminService.listAdminUsers();
  }

  @Post('users')
  async createAdminUserAccount(
    @Req() req: AdminRequest,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'MANAGE_USERS');

    if (!isCreateAdminUserDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: email(string), name(string), password(string) or passwordHash(string), role(OWNER|ADMIN|REVIEWER).',
      );
    }

    const created = await this.adminService.createAdminUserAccount(body);

    await this.adminService.writeAuditLog({
      actor: adminUser || principal.email,
      action: 'CREATE_ADMIN_USER',
      transactionId: `admin-user:${created.id}`,
      payload: { email: created.email, role: created.role },
      result: created as Record<string, unknown>,
    });

    return created;
  }

  @Patch('users/:id/role')
  async updateAdminRole(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    const principal = this.requirePrincipal(req);
    this.adminService.requireCapability(principal, 'MANAGE_USERS');

    if (!isUpdateAdminRoleDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: role(OWNER|ADMIN|REVIEWER).',
      );
    }

    const updated = await this.adminService.updateAdminRole(id, body.role);

    await this.adminService.writeAuditLog({
      actor: adminUser || principal.email,
      action: 'UPDATE_ADMIN_ROLE',
      transactionId: `admin-user:${updated.id}`,
      payload: { role: updated.role },
      result: updated as Record<string, unknown>,
    });

    return updated;
  }

  private requirePrincipal(req: AdminRequest): AdminPrincipal {
    if (!req.adminPrincipal) {
      throw new BadRequestException('Admin identity not resolved');
    }

    return req.adminPrincipal;
  }
}
