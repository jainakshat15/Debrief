'use client';

import NextLink from 'next/link';
import { useSyncExternalStore } from 'react';
import { ArrowDownToLine, Laptop, Plus, Puzzle, type LucideIcon } from 'lucide-react';
import { IconButton } from '@/components/ui';
import { useDesktopApp } from '@/lib/desktop/bridge';
import { useRecorderVersion } from './use-recorder-version';

interface Tool {
  id: string;
  Icon: LucideIcon;
  End: LucideIcon;
  name: string;
  text: string;
  href: string;
}

const APP: Tool = {
  id: 'app',
  Icon: Laptop,
  End: ArrowDownToLine,
  name: 'Desktop app',
  text: 'Transcripts, free AI',
  href: '/download',
};
const RECORDER: Tool = {
  id: 'recorder',
  Icon: Puzzle,
  End: Plus,
  name: 'Chrome recorder',
  text: 'Record online classes',
  href: '/teach/recorder',
};

const never = () => () => {};

/**
 * Bottom of the sidebar: the desktop app and the Chrome recorder, each until the teacher has it. Nothing shows while
 * we are still finding out, so it never appears and goes away again.
 */
export function GetTools({ recorderUsed, collapsed = false }: { recorderUsed: boolean; collapsed?: boolean }) {
  const live = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const app = useDesktopApp();
  const recorder = useRecorderVersion(false);
  const recorderHere = app ? recorderUsed : recorder !== null;
  if (!live || (!app && recorder === undefined)) return null;
  const tools = [...(app ? [] : [APP]), ...(recorderHere ? [] : [RECORDER])];
  if (!tools.length) return null;

  if (collapsed)
    return tools.map(({ id, Icon, name, href }) => (
      <IconButton key={id} asChild size="sm" label={`Get the ${name}`} icon={<Icon />}>
        <NextLink href={href} />
      </IconButton>
    ));

  return (
    <section
      aria-label="Get more from Debrief"
      data-testid="get-tools"
      className="grid gap-0.5 rounded-md border border-line bg-surface-2 p-1.5"
    >
      {tools.map(({ id, Icon, End, name, text, href }) => (
        <NextLink
          key={id}
          href={href}
          className="group flex items-center gap-2.5 rounded-sm p-2 transition-colors hover:bg-surface focus-visible:focus-ring"
        >
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-sm bg-accent-soft text-accent-ink [&_svg]:size-[18px]"
          >
            <Icon strokeWidth={1.8} />
          </span>
          <span className="grid min-w-0 flex-1 leading-tight">
            <span className="truncate text-small font-semibold text-ink">{name}</span>
            <span className="truncate text-caption text-ink-2">{text}</span>
          </span>
          <End aria-hidden className="size-4 shrink-0 text-ink-3 transition-colors group-hover:text-accent-ink" />
        </NextLink>
      ))}
    </section>
  );
}
