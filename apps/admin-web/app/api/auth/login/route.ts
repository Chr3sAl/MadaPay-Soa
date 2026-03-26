import { NextResponse } from 'next/server';

import {
  createSessionToken,
  getAdminCredentials,
  getSessionMaxAgeSeconds,
} from '@/lib/auth';
import { SESSION_COOKIE_NAME } from '@/lib/auth-constants';

type LoginBody = {
  identifier?: string;
  password?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as LoginBody;
  const identifier = body.identifier?.trim() || '';
  const password = body.password || '';

  const admin = getAdminCredentials();
  const isIdentifierValid =
    identifier === admin.username || (!!admin.email && identifier.toLowerCase() === admin.email.toLowerCase());

  if (!isIdentifierValid || password !== admin.password) {
    return NextResponse.json({ message: 'Invalid credentials.' }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: createSessionToken(admin.username),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: getSessionMaxAgeSeconds(),
    path: '/',
  });

  return response;
}
