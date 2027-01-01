import { describe, expect, it } from 'vitest';
import { compareVersions, pendingUpdates } from './versions';

describe('desktop versions', () => {
  it('compares numbers, not letters', () => {
    expect(['1.10.0', '1.2.0', '2.0.0', '1.9.3'].sort(compareVersions)).toEqual(['1.2.0', '1.9.3', '1.10.0', '2.0.0']);
    expect(compareVersions('1.2.0', '1.2.0')).toBe(0);
  });

  it('counts the releases someone skipped', () => {
    const releases = ['1.4.0', '1.3.0', '1.2.0', '1.1.0', '1.0.0'];
    expect(pendingUpdates(releases, '1.0.0', '1.3.0')).toBe(3); // 1.4.0 isn't out yet
    expect(pendingUpdates(releases, '1.2.0', '1.3.0')).toBe(1);
    expect(pendingUpdates(releases, '1.3.0', '1.3.0')).toBe(0);
    expect(pendingUpdates(releases, '1.3.0', null)).toBe(0);
    expect(pendingUpdates(['1.1.0'], '1.1.0', '1.2.0')).toBe(1); // this page is older than the release
  });
});
