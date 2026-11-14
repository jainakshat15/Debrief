import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '@/proxy';
import { isProtectedPath, matchesPrefix, PATHNAME_HEADER, signInUrlFor } from './request-path';

describe('request path helpers', () => {
  it('knows which sections need a session', () => {
    expect(isProtectedPath('/teach')).toBe(true);
    expect(isProtectedPath('/learn/quizzes/abc')).toBe(true);
    expect(isProtectedPath('/institute/new')).toBe(true);
    expect(isProtectedPath('/teacher-pricing')).toBe(false);
    expect(isProtectedPath('/sign-in')).toBe(false);
    expect(isProtectedPath('/')).toBe(false);
  });

  it('builds sign-in links that come back to the page', () => {
    expect(signInUrlFor('/teach/classes', '?view=week')).toBe('/sign-in?next=%2Fteach%2Fclasses%3Fview%3Dweek');
    expect(matchesPrefix('/teach/onboarding/step', '/teach/onboarding')).toBe(true);
    expect(matchesPrefix('/teach/onboardingx', '/teach/onboarding')).toBe(false);
  });
});

describe('proxy', () => {
  it('redirects signed-out visitors of protected sections to sign-in, keeping the destination', () => {
    const res = proxy(new NextRequest('http://localhost:3000/teach/classes?view=week'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/sign-in?next=%2Fteach%2Fclasses%3Fview%3Dweek');
  });

  it('passes the path to server components in x-pathname, overwriting client-sent values', () => {
    const res = proxy(
      new NextRequest('http://localhost:3000/teach/classes', {
        headers: { cookie: 'debrief.session_token=abc', [PATHNAME_HEADER]: '/forged' },
      }),
    );
    expect(res.status).toBe(200);
    // NextResponse.next({ request: { headers } }) forwards overridden request headers as x-middleware-request-*.
    expect(res.headers.get(`x-middleware-request-${PATHNAME_HEADER}`)).toBe('/teach/classes');
  });

  it('accepts the secure cookie name used in production and leaves public pages alone', () => {
    const secure = proxy(
      new NextRequest('http://localhost:3000/learn', { headers: { cookie: '__Secure-debrief.session_token=abc' } }),
    );
    expect(secure.status).toBe(200);
    expect(proxy(new NextRequest('http://localhost:3000/pricing')).status).toBe(200);
  });
});
