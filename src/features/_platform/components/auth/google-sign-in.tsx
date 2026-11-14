import 'server-only';
import { connection } from 'next/server';
import { getEnv } from '@/lib/env';
import { GoogleButton } from './google-button';

/** The Google button, only when GOOGLE_CLIENT_ID/SECRET are configured. Render inside <Suspense>. */
export async function GoogleSignIn({ callbackURL }: { callbackURL: string }) {
  await connection();
  return getEnv().auth.google ? <GoogleButton callbackURL={callbackURL} /> : null;
}
