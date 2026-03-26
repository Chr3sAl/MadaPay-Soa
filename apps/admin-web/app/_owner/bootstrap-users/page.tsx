import { createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

type OwnerSessionClaims = {
  sub: string;
  email?: string;
  role: 'OWNER' | 'ADMIN' | 'OPERATOR';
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

function verifySessionToken(token: string, secret: string): OwnerSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [payload, signature] = parts;
  const expected = toBase64Url(createHmac('sha256', secret).update(payload).digest());
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(signature);

  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payload).toString('utf8')) as OwnerSessionClaims;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.role !== 'string') {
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

async function getOwnerClaims(): Promise<{ claims: OwnerSessionClaims; token: string } | null> {
  const sessionToken = (await cookies()).get('admin_session')?.value;
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();

  if (!sessionToken || !secret) {
    return null;
  }

  const claims = verifySessionToken(sessionToken, secret);
  if (!claims || claims.role !== 'OWNER') {
    return null;
  }

  return { claims, token: sessionToken };
}

async function createUser(formData: FormData): Promise<void> {
  'use server';

  const ownerSession = await getOwnerClaims();
  if (!ownerSession) {
    throw new Error('Unauthorized owner session.');
  }

  const apiBase = process.env.BOT_API_URL || process.env.NEXT_PUBLIC_BOT_API_URL;
  const apiToken = process.env.ADMIN_API_TOKEN;

  if (!apiBase || !apiToken) {
    throw new Error('Server is missing BOT_API_URL or ADMIN_API_TOKEN.');
  }

  const body = {
    email: String(formData.get('email') || ''),
    name: String(formData.get('name') || ''),
    password: String(formData.get('password') || ''),
    role: String(formData.get('role') || 'OPERATOR'),
  };

  const response = await fetch(`${apiBase}/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiToken}`,
      'x-admin-user': ownerSession.claims.email || ownerSession.claims.sub,
      'x-admin-session': ownerSession.token,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { message?: string | string[] }
      | null;
    const errorMessage =
      typeof payload?.message === 'string'
        ? payload.message
        : Array.isArray(payload?.message)
          ? payload?.message.join(', ')
          : `Failed with status ${response.status}`;

    throw new Error(errorMessage);
  }

}

export default async function OwnerBootstrapUsersPage() {
  const ownerSession = await getOwnerClaims();
  if (!ownerSession) {
    notFound();
  }

  return (
    <main style={{ maxWidth: 620, margin: '32px auto', padding: 24 }}>
      <h1 style={{ fontSize: 28, fontWeight: 700 }}>Owner Bootstrap: Create Admin Users</h1>
      <p style={{ color: '#475569', marginTop: 8 }}>
        Restricted route. Only an OWNER session can open this page and submit this form.
      </p>

      <form action={createUser} style={{ marginTop: 24, display: 'grid', gap: 12 }}>
        <input name="name" placeholder="Full name" required style={{ padding: 10, border: '1px solid #cbd5e1' }} />
        <input name="email" type="email" placeholder="Email" required style={{ padding: 10, border: '1px solid #cbd5e1' }} />
        <input
          name="password"
          type="password"
          placeholder="Temporary password (min 12 chars)"
          minLength={12}
          required
          style={{ padding: 10, border: '1px solid #cbd5e1' }}
        />
        <select name="role" defaultValue="OPERATOR" style={{ padding: 10, border: '1px solid #cbd5e1' }}>
          <option value="OPERATOR">OPERATOR</option>
          <option value="ADMIN">ADMIN</option>
          <option value="OWNER">OWNER</option>
        </select>
        <button
          type="submit"
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            border: 0,
            color: 'white',
            backgroundColor: '#0f172a',
            fontWeight: 600,
          }}
        >
          Create user
        </button>
      </form>
    </main>
  );
}
