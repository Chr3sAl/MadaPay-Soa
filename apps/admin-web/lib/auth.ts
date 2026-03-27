import { createHmac, timingSafeEqual } from 'node:crypto';

const SESSION_TTL_SECONDS = 60 * 60 * 8;

export type SessionPayload = {
  username: string;
  exp: number;
};

function getSessionSecret(): string {
  return process.env.AUTH_SESSION_SECRET || 'dev-only-session-secret-change-me';
}

function toBase64Url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function fromBase64Url(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function sign(payload: string): string {
  return createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
}

export function createSessionToken(username: string): string {
  const data: SessionPayload = {
    username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const payload = toBase64Url(JSON.stringify(data));
  const signature = sign(payload);
  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;

  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;

  const expected = sign(payload);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (actualBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(actualBuffer, expectedBuffer)) return null;

  try {
    const decoded = JSON.parse(fromBase64Url(payload)) as SessionPayload;
    if (!decoded.exp || decoded.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (!decoded.username) return null;
    return decoded;
  } catch {
    return null;
  }
}

export type AdminCredential = {
  username: string;
  email: string;
  password: string;
};

export function getAdminCredentials(): AdminCredential[] {
  const credentials: AdminCredential[] = [];
  const seen = new Set<string>();

  const addCredential = (username: string, email: string, password: string) => {
    const normalizedUsername = username.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPassword = password;

    if (!normalizedUsername || !normalizedPassword) {
      return;
    }

    const key = `${normalizedUsername}|${normalizedEmail}|${normalizedPassword}`;
    if (seen.has(key)) {
      return;
    }

    seen.add(key);
    credentials.push({
      username: normalizedUsername,
      email: normalizedEmail,
      password: normalizedPassword,
    });
  };

  addCredential(
    process.env.ADMIN_WEB_USERNAME || 'admin',
    process.env.ADMIN_WEB_EMAIL || process.env.ADMIN_OWNER_EMAIL || process.env.BOOTSTRAP_OWNER_EMAIL || '',
    process.env.ADMIN_WEB_PASSWORD ||
      process.env.ADMIN_OWNER_PASSWORD ||
      process.env.BOOTSTRAP_OWNER_PASSWORD ||
      'admin123',
  );

  addCredential(
    process.env.ADMIN_OWNER_EMAIL || process.env.BOOTSTRAP_OWNER_EMAIL || '',
    process.env.ADMIN_OWNER_EMAIL || process.env.BOOTSTRAP_OWNER_EMAIL || '',
    process.env.ADMIN_OWNER_PASSWORD || process.env.BOOTSTRAP_OWNER_PASSWORD || '',
  );

  addCredential(
    process.env.BOOTSTRAP_OWNER_EMAIL || '',
    process.env.BOOTSTRAP_OWNER_EMAIL || '',
    process.env.BOOTSTRAP_OWNER_PASSWORD || '',
  );

  return credentials;
}

export function getSessionMaxAgeSeconds(): number {
  return SESSION_TTL_SECONDS;
}
