import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  HttpException,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import type { Request } from 'express';
import { MessengerService } from '../messenger/messenger.service';
import { AdminAuthGuard } from './admin-auth.guard';
import type { AdminSessionClaims } from './admin-session';
import { isUpdateBotReplyDto } from './dto/update-bot-reply.dto';
import { AdminService } from './admin.service';
import { OwnerSessionGuard } from './owner-session.guard';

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

type CreateUserDto = {
  email: string;
  name: string;
  password: string;
  role: AdminRole;
};

type RequestWithAdminSession = Request & {
  adminSession?: AdminSessionClaims | null;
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

function isCreateUserDto(value: unknown): value is CreateUserDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<CreateUserDto>;
  const validRole =
    body.role === AdminRole.OWNER ||
    body.role === AdminRole.ADMIN ||
    body.role === AdminRole.OPERATOR;

  return (
    typeof body.email === 'string' &&
    typeof body.name === 'string' &&
    typeof body.password === 'string' &&
    validRole
  );
}

@UseGuards(AdminAuthGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly messengerService: MessengerService,
  ) {}

  @Get('transactions')
  async listTransactions(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.listTransactions({
      status,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Get('transactions/:id')
  async getTransactionById(@Param('id') id: string) {
    return this.adminService.getTransactionById(id);
  }

  @Post('transactions/:id/resolve')
  async resolveTransaction(
    @Param('id') transactionId: string,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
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
      actor: adminUser || 'unknown-admin',
      action: body.result === 'SUCCESS' ? 'RESOLVE_SUCCESS' : 'RESOLVE_FAILED',
      transactionId,
      payload: { ...body },
      result: result as Record<string, unknown>,
    });

    return result;
  }

  @UseGuards(OwnerSessionGuard)
  @Post('users')
  async createAdminUser(
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser: string | undefined,
    @Req() req: RequestWithAdminSession,
  ) {
    if (!isCreateUserDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: email(string), name(string), password(string), role(OWNER|ADMIN|OPERATOR).',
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
      const created = await this.adminService.createAdminUser(body);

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
  async getAuditLogs(@Query('limit') limit?: string) {
    return this.adminService.readAuditLogs(limit ? Number(limit) : 50);
  }

  @Get('exchange-rate')
  async getActiveExchangeRate() {
    return this.adminService.getActiveExchangeRate();
  }

  @Post('exchange-rate')
  async updateActiveExchangeRate(
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    if (!isUpdateExchangeRateDto(body)) {
      throw new BadRequestException(
        'Invalid body. Required: rate(number > 0).',
      );
    }

    const updated = await this.adminService.updateActiveExchangeRate(body.rate);

    await this.adminService.writeAuditLog({
      actor: adminUser || 'unknown-admin',
      action: 'UPDATE_EXCHANGE_RATE',
      transactionId: 'exchange-rate',
      payload: {
        rate: body.rate,
      },
      result: {
        id: updated.id,
        rate: updated.rate,
      },
    });

    return updated;
  }

  @Get('bot-replies/:key')
  async getBotReplyTemplates(@Param('key') key: string) {
    return this.adminService.getBotReplyTemplates(key);
  }

  @Post('bot-replies/:key')
  async updateBotReplyTemplates(
    @Param('key') key: string,
    @Body() body: unknown,
    @Headers('x-admin-user') adminUser?: string,
  ) {
    if (!isUpdateBotReplyDto(body)) {
      throw new BadRequestException(
        'Invalid body. Provide one or more non-empty strings for EN, FR, MG.',
      );
    }

    const updated = await this.adminService.updateBotReplyTemplates(key, body);

    await this.adminService.writeAuditLog({
      actor: adminUser || 'unknown-admin',
      action: 'UPDATE_BOT_REPLY',
      transactionId: `bot-reply:${key}`,
      payload: body as Record<string, unknown>,
      result: updated as Record<string, unknown>,
    });

    return updated;
  }
}
