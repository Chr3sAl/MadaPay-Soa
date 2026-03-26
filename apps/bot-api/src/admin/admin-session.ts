import { createHmac, timingSafeEqual } from 'crypto';

export type AdminRoleClaim = 'OWNER' | 'ADMIN' | 'OPERATOR';

export type AdminSessionClaims = {
  sub: string;
  email?: string;
  role: AdminRoleClaim;
  iat?: number;
  exp?: number;
};

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(value: string): Buffer {
  const padded = value.padEnd(value.length + ((4 - (value.length % 4)) % 4), '=');
  const normalized = padded.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64');
}

function isAdminSessionClaims(value: unknown): value is AdminSessionClaims {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const claims = value as Partial<AdminSessionClaims>;
  const validRole =
    claims.role === 'OWNER' || claims.role === 'ADMIN' || claims.role === 'OPERATOR';

  return typeof claims.sub === 'string' && claims.sub.length > 0 && validRole;
}

export function verifyAdminSessionToken(
  token: string,
  secret: string,
): AdminSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [payloadPart, signaturePart] = parts;
  const expectedSignature = toBase64Url(
    createHmac('sha256', secret).update(payloadPart).digest(),
  );

  const expectedBuffer = Buffer.from(expectedSignature);
  const providedBuffer = Buffer.from(signaturePart);

  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payloadPart).toString('utf8')) as unknown;
    if (!isAdminSessionClaims(parsed)) {
      return null;
    }

    if (typeof parsed.exp === 'number' && Date.now() >= parsed.exp * 1000) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
