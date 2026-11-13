'use client';

import { inferAdditionalFields } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

/**
 * Browser auth client. Same origin as the app (baseURL omitted), talks to /api/auth/*.
 *
 *   await authClient.signIn.email({ email, password, callbackURL: '/teach' })
 *   await authClient.signIn.social({ provider: 'google', callbackURL: '/teach' })
 *   await authClient.signUp.email({ name, email, password, timeZone })
 */
export const authClient = createAuthClient({
  plugins: [
    inferAdditionalFields({
      user: {
        platformRole: { type: 'string', required: false, input: false },
        timeZone: { type: 'string', required: false, input: true },
      },
    }),
  ],
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  requestPasswordReset,
  resetPassword,
  sendVerificationEmail,
} = authClient;
