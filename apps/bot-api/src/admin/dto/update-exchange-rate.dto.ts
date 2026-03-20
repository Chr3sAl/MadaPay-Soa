export type UpdateExchangeRateDto = {
  rate: number;
};

export function isUpdateExchangeRateDto(value: unknown): value is UpdateExchangeRateDto {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const body = value as Partial<UpdateExchangeRateDto>;

  return typeof body.rate === 'number' && Number.isFinite(body.rate) && body.rate > 0;
}