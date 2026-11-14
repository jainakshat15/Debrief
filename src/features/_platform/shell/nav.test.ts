import { describe, expect, it } from 'vitest';
import { isNavIconName } from '@/components/shell/nav-icons';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import type { NavAudience } from '@/lib/features/types';
import { allModules, getNav } from '../../registry';
import { toShellNav } from './nav';

const AUDIENCES: readonly NavAudience[] = ['teacher', 'student', 'admin', 'institute'];

describe('manifest nav icons', () => {
  it('every manifest icon is a PascalCase lucide name the shell can render', () => {
    const unknown: string[] = [];
    for (const m of allModules) {
      for (const audience of AUDIENCES) {
        for (const item of m.nav?.[audience] ?? []) {
          if (!isNavIconName(item.icon)) unknown.push(`${item.id}: ${item.icon}`);
          expect(item.icon).toMatch(/^[A-Z][A-Za-z0-9]*$/);
        }
      }
    }
    expect(unknown).toEqual([]);
  });

  it('toShellNav passes icon names through unchanged', () => {
    const all: ReadonlySet<FeatureKey> = new Set(FEATURE_KEYS);
    const items = getNav('teacher', all);
    const shellItems = toShellNav(items).flatMap((g) => g.items);
    expect(shellItems.map((i) => i.icon)).toEqual(items.map((i) => i.icon));
  });
});
