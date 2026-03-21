import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';

export class ResolveAgentWorkflowDto {
  @IsString()
  transactionId!: string;

  @IsBoolean()
  transferIdVerified!: boolean;

  @IsBoolean()
  amountVerified!: boolean;

  @IsBoolean()
  payoutSent!: boolean;

  @IsEnum(['SUCCESS', 'FAILED'])
  result!: 'SUCCESS' | 'FAILED';

  @IsOptional()
  @IsString()
  failureReason?: string;
}
