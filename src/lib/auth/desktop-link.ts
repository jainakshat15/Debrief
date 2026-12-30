import 'server-only';
import { createHash } from 'node:crypto';
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';

/**
 * Signs the desktop app in through the person's browser (Google refuses to show its sign-in page inside an app).
 *
 * 1. The app makes a secret and opens `/app-sign-in?c=<sha256 of the secret>` in the browser.
 * 2. The person, signed in there, checks the code both screens show and confirms: `POST /desktop/approve`.
 * 3. The app, which alone knows the secret, trades it for its own session: `POST /desktop/claim`. Works once, for 5 minutes.
 */
export const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const identifier = (challenge: string) => `desktop-link:${challenge}`;

export function desktopLink() {
  return {
    id: 'desktop-link',
    endpoints: {
      approveDesktop: createAuthEndpoint(
        '/desktop/approve',
        { method: 'POST', body: z.object({ challenge: z.string().regex(CHALLENGE) }), use: [sessionMiddleware] },
        async (ctx) => {
          await ctx.context.internalAdapter.createVerificationValue({
            identifier: identifier(ctx.body.challenge),
            value: ctx.context.session.user.id,
            expiresAt: new Date(Date.now() + 5 * 60_000),
          });
          return ctx.json({ approved: true });
        },
      ),
      claimDesktop: createAuthEndpoint(
        '/desktop/claim',
        { method: 'POST', body: z.object({ secret: z.string().regex(CHALLENGE) }) },
        async (ctx) => {
          const challenge = createHash('sha256').update(ctx.body.secret).digest('base64url');
          const found = await ctx.context.internalAdapter.consumeVerificationValue(identifier(challenge));
          const user = found && (await ctx.context.internalAdapter.findUserById(found.value));
          if (!user) return ctx.json({ signedIn: false });
          const session = await ctx.context.internalAdapter.createSession(user.id);
          if (!session) return ctx.json({ signedIn: false });
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ signedIn: true });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
