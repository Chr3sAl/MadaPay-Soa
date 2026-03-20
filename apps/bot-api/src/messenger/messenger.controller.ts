import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../admin/admin-auth.guard';
import { MessengerService } from './messenger.service';

type ResolveAgentWorkflowBody = {
  transactionId: string;
  transferIdVerified: boolean;
  amountVerified: boolean;
  payoutSent: boolean;
  result: 'SUCCESS' | 'FAILED';
  failureReason?: string;
};

function isResolveResult(value: unknown): value is 'SUCCESS' | 'FAILED' {
  return value === 'SUCCESS' || value === 'FAILED';
}

function isResolveAgentWorkflowBody(
  value: unknown,
): value is ResolveAgentWorkflowBody {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<ResolveAgentWorkflowBody>;

  const hasValidFailureReason =
    body.failureReason === undefined || typeof body.failureReason === 'string';

  return (
    typeof body.transactionId === 'string' &&
    body.transactionId.trim().length > 0 &&
    typeof body.transferIdVerified === 'boolean' &&
    typeof body.amountVerified === 'boolean' &&
    typeof body.payoutSent === 'boolean' &&
    isResolveResult(body.result) &&
    hasValidFailureReason
  );
}

@Controller('webhook')
export class MessengerController {
  constructor(private readonly messengerService: MessengerService) {}

  @Get()
  verifyWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    return this.messengerService.verifyWebhook(mode, token, challenge);
  }

  @Post()
  async handleWebhook(@Body() body: any) {
    return this.messengerService.handleWebhook(body);
  }

  @UseGuards(AdminAuthGuard)
  @Post('agent/resolve')
  async resolveAgentWorkflow(@Body() body: unknown) {
    if (!isResolveAgentWorkflowBody(body)) {
      throw new BadRequestException(
        'Invalid body. Required: transactionId(string), transferIdVerified(boolean), amountVerified(boolean), payoutSent(boolean), result(SUCCESS|FAILED), failureReason?(string).',
      );
    }

    return this.messengerService.resolveAgentWorkflow(body);
  }
}