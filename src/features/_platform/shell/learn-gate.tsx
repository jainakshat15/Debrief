'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { GraduationCap, MailCheck } from 'lucide-react';
import { Button, EmptyState, Link } from '@/components/ui';
import { isLearnCorePath } from '../route-match';

export interface LearnGateProps {
  /** `no-roster`: not in any batch yet. `portal-off`: none of their teachers use the student portal. */
  state: 'ok' | 'no-roster' | 'portal-off';
  teacherNames?: string[];
  children: ReactNode;
}

/** Explains why /learn is empty, except on the pages that always work (settings, join). */
export function LearnGate({ state, teacherNames = [], children }: LearnGateProps) {
  const pathname = usePathname() ?? '';
  if (state === 'ok' || isLearnCorePath(pathname)) return <>{children}</>;
  if (state === 'no-roster') {
    return (
      <EmptyState
        titleAs="h2"
        icon={<GraduationCap />}
        title="You're not in a batch yet"
        description="Ask your teacher for an invite link or a join code, then join here. Your classes, notes and work appear once you're in."
        action={
          <Button asChild variant="primary">
            <Link href="/learn/join" variant="plain">
              Join with a code or link
            </Link>
          </Button>
        }
        secondaryAction={
          <Button asChild variant="ghost">
            <Link href="/teach/onboarding" variant="plain">
              I teach: set up my classes
            </Link>
          </Button>
        }
      />
    );
  }
  const who = teacherNames.length ? teacherNames.join(', ') : 'Your teachers';
  return (
    <EmptyState
      titleAs="h2"
      icon={<MailCheck />}
      title="Your teacher shares by email"
      description={`${who} send${teacherNames.length === 1 ? 's' : ''} class summaries, notes and work to your email instead of the student portal. Check your inbox, or ask your teacher to turn on the student portal.`}
      action={
        <Button asChild variant="secondary">
          <Link href="/learn/settings" variant="plain">
            Account settings
          </Link>
        </Button>
      }
    />
  );
}
