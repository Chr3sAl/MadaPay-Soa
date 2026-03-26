import { NextResponse } from 'next/server';

import { verifySessionToken } from '@/lib/auth';
import { SESSION_COOKIE_NAME } from '@/lib/auth-constants';

const INTERNAL_API_BASE = process.env.BOT_API_URL || process.env.NEXT_PUBLIC_BOT_API_URL || 'http://localhost:3000';

function unauthorized() {
  return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
}

async function handle(request: Request, path: string[]) {
  const token = request.headers.get('cookie')
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.split('=')[1];

  const session = verifySessionToken(token);
  if (!session) return unauthorized();

  const upstreamToken = process.env.ADMIN_API_TOKEN || process.env.NEXT_PUBLIC_ADMIN_API_TOKEN;
  if (!upstreamToken) {
    return NextResponse.json(
      { message: 'Server missing ADMIN_API_TOKEN (or NEXT_PUBLIC_ADMIN_API_TOKEN fallback).' },
      { status: 500 },
    );
  }

  const incomingUrl = new URL(request.url);
  const upstreamUrl = `${INTERNAL_API_BASE}/admin/${path.join('/')}${incomingUrl.search}`;

  const headers = new Headers();
  headers.set('Authorization', `Bearer ${upstreamToken}`);
  headers.set('x-admin-user', session.username);
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);

  const method = request.method;
  const body = method === 'GET' || method === 'HEAD' ? undefined : await request.arrayBuffer();

  const upstream = await fetch(upstreamUrl, {
    method,
    headers,
    body,
    cache: 'no-store',
  });

  return new Response(await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') || 'application/json',
    },
  });
}

type RouteContext = {
  params: Promise<{
    path: string[];
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  return handle(request, (await context.params).path);
}

export async function POST(request: Request, context: RouteContext) {
  return handle(request, (await context.params).path);
}

export async function PUT(request: Request, context: RouteContext) {
  return handle(request, (await context.params).path);
}

export async function PATCH(request: Request, context: RouteContext) {
  return handle(request, (await context.params).path);
}

export async function DELETE(request: Request, context: RouteContext) {
  return handle(request, (await context.params).path);
}
