export type ResolveResult = 'SUCCESS' | 'FAILED';

export type ResolveTransactionDto = {
  transferIdVerified: boolean;
  amountVerified: boolean;
  payoutSent: boolean;
  result: ResolveResult;
  failureReason?: string;
};

export function isResolveResult(value: unknown): value is ResolveResult {
  return value === 'SUCCESS' || value === 'FAILED';
}

export function isResolveTransactionDto(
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
