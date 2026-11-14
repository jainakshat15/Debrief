'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { defineAction, noInput } from '@/lib/actions';
import { getAuth } from '@/lib/auth';

/** Sign out from the admin shell (Better Auth clears the session cookie via the nextCookies plugin). */
export const adminSignOutAction = defineAction({
  name: '_admin.signOut',
  auth: 'user',
  input: noInput,
  handler: async () => {
    await getAuth().api.signOut({ headers: await headers() });
    redirect('/');
  },
});
