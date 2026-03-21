export type ResolveAgentWorkflowDto = {
  transactionId: string;
  transferIdVerified: boolean;
  amountVerified: boolean;
  payoutSent: boolean;
  result: 'SUCCESS' | 'FAILED';
  failureReason?: string;
};

export function isResolveAgentWorkflowDto(
  value: unknown,
): value is ResolveAgentWorkflowDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<ResolveAgentWorkflowDto>;
  const hasValidFailureReason =
    body.failureReason === undefined || typeof body.failureReason === 'string';

  return (
    typeof body.transactionId === 'string' &&
    body.transactionId.trim().length > 0 &&
    typeof body.transferIdVerified === 'boolean' &&
    typeof body.amountVerified === 'boolean' &&
    typeof body.payoutSent === 'boolean' &&
    (body.result === 'SUCCESS' || body.result === 'FAILED') &&
    hasValidFailureReason
  );
}
