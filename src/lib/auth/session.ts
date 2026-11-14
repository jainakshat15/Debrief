import 'server-only';
import { headers } from 'next/headers';
import { cache } from 'react';
import { getAuth } from './server';

/** The narrow session shape the app uses (decoupled from Better Auth's full types). */
export interface AuthSession {
  sessionId: string;
  expiresAt: Date;
  user: {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    image: string | null;
  };
}

/**
 * The current session from the request cookies, or null. Cached per request.
 * Server Components that call this must sit behind <Suspense> (cacheComponents).
 */
export const getSession = cache(async (): Promise<AuthSession | null> => {
  // Read request headers first: this marks the render dynamic before auth/env are touched, so prerendering
  // during `next build` never needs runtime secrets.
  const requestHeaders = await headers();
  const result = await getAuth().api.getSession({ headers: requestHeaders });
  if (!result) return null;
  return {
    sessionId: result.session.id,
    expiresAt: new Date(result.session.expiresAt),
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      emailVerified: result.user.emailVerified,
      image: result.user.image ?? null,
    },
  };
});
