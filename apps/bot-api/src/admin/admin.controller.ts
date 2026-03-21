import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { MessengerService } from '../messenger/messenger.service';
import { AdminAuthGuard } from './admin-auth.guard';
import { isUpdateBotReplyDto } from './dto/update-bot-reply.dto';
import { AdminService } from './admin.service';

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
