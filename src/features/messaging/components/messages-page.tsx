import 'server-only';
import { Page, SkeletonRegion, Skeleton } from '@/components/ui';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { featureDisabled, isAppError } from '@/lib/errors';
import { requireFeature } from '@/lib/features/engine';
import { isId } from '@/lib/ids';
// eslint-disable-next-line no-restricted-imports -- student_portal's public UI entry (see src/features/student_portal/ui.ts)
import { guardPage } from '@/features/student_portal/ui';
import { newMessageOptions } from '../server/conversations';
import { pollMessenger } from '../server/poll';
import { Messenger } from './messenger';

/** Server body of /teach/messages and /learn/messages (route files stay thin). */
export async function MessagesPage({
  as,
  searchParams,
}: {
  as: 'teacher' | 'student';
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const requested = typeof sp.c === 'string' && isId(sp.c, 'cnv') ? sp.c : null;
  const base = as === 'teacher' ? '/teach/messages' : '/learn/messages';
  return guardPage(as, requested ? `${base}?c=${requested}` : base, async () => {
    const ctx = as === 'teacher' ? await getTeacherContext() : await getStudentContext();
    if (ctx.kind === 'teacher') requireFeature(ctx, 'messaging');
    else if (!ctx.features.has('messaging') || !ctx.portal) throw featureDisabled('messaging');

    let conversationId = requested;
    let initial;
    try {
      initial = await pollMessenger(ctx, { conversationId: conversationId ?? undefined, markRead: false });
    } catch (error) {
      if (!isAppError(error) || !conversationId) throw error;
      // A stale or foreign link: open the messenger without it.
      conversationId = null;
      initial = await pollMessenger(ctx, { markRead: false });
    }
    const options = await newMessageOptions(ctx);
    return (
      <Page width="full">
        <Messenger
          as={as}
          timeZone={ctx.timeZone}
          initial={initial}
          initialConversationId={conversationId}
          options={options}
          emptyHint={
            as === 'teacher'
              ? 'Message a student, a few students, a whole batch or everyone in a class.'
              : 'Message your teacher, or reply in your batch and class chats.'
          }
        />
      </Page>
    );
  });
}

export function MessengerSkeleton() {
  return (
    <Page width="full">
      <SkeletonRegion label="Loading messages">
        <div className="grid h-[calc(100dvh-140px)] min-h-[400px] gap-0 overflow-hidden rounded-md border border-line bg-surface md:grid-cols-[340px_1fr]">
          <div className="grid content-start gap-3 p-4 md:border-r md:border-line">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-9 w-full" />
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-full" />
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
          <div className="hidden bg-bg md:block" />
        </div>
      </SkeletonRegion>
    </Page>
  );
}
