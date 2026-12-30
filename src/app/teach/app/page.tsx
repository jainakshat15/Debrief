import { redirect } from 'next/navigation';

/** The old "Desktop app" page. Its parts are in Settings and on Recordings now; links to it keep working. */
export default function Page(): never {
  redirect('/teach/settings?section=app');
}
