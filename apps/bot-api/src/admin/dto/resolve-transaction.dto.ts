import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';

export class ResolveTransactionDto {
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
