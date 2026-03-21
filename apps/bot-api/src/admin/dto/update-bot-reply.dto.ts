export type UpdateBotReplyDto = Partial<Record<'EN' | 'FR' | 'MG', string>>;

export function isUpdateBotReplyDto(body: unknown): body is UpdateBotReplyDto {
  if (!body || typeof body !== 'object') return false;

  const entries = Object.entries(body as Record<string, unknown>);
  if (entries.length === 0) return false;

  return entries.every(([key, value]) => {
    if (!['EN', 'FR', 'MG'].includes(key)) return false;
    return typeof value === 'string' && value.trim().length > 0;
  });
}
