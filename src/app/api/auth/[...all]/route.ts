import { getAuth } from '@/lib/auth/server';

/**
 * Better Auth endpoints (/api/auth/*): sign-in/up, sessions, OAuth callbacks, email verification, password reset.
 * The one route not built with defineRoute — Better Auth owns its request handling, validation and errors.
 * The instance is created lazily so builds don't need runtime secrets.
 */
export async function GET(request: Request): Promise<Response> {
  return getAuth().handler(request);
}

export async function POST(request: Request): Promise<Response> {
  return getAuth().handler(request);
}
