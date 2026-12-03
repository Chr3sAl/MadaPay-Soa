import { createHmac, timingSafeEqual } from 'node:crypto';

const SESSION_TTL_SECONDS = 60 * 60 * 8;

export type SessionPayload = {
  username: string;
  exp: number;
};

function getSessionSecret(): string {
  const secret = process.env.AUTH_SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error('AUTH_SESSION_SECRET must be set to a random value of at least 32 characters.');
  }
  return secret;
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

  try {
    const expected = sign(payload);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);

    if (actualBuffer.length !== expectedBuffer.length) return null;
    if (!timingSafeEqual(actualBuffer, expectedBuffer)) return null;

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

/**
 * Credentials must be configured in the hosting provider.
 * There are deliberately no built-in usernames or passwords.
 */
export function getAdminCredentials(): AdminCredential[] {
  const email = (
    process.env.ADMIN_WEB_EMAIL ||
    process.env.ADMIN_OWNER_EMAIL ||
    process.env.BOOTSTRAP_OWNER_EMAIL ||
    ''
  ).trim().toLowerCase();
  const password =
    process.env.ADMIN_WEB_PASSWORD ||
    process.env.ADMIN_OWNER_PASSWORD ||
    process.env.BOOTSTRAP_OWNER_PASSWORD ||
    '';
  const username = (process.env.ADMIN_WEB_USERNAME || email).trim();

  if (!email || !password || !username) {
    return [];
  }

  return [{ username, email, password }];
}

export function getSessionMaxAgeSeconds(): number {
  return SESSION_TTL_SECONDS;
}
