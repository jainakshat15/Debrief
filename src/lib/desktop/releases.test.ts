import { describe, expect, it } from 'vitest';
import tauri from '../../../desktop/tauri.conf.json';
import { readFileSync } from 'node:fs';
import { CHANGELOG, systemOf } from './releases';

describe('desktop releases', () => {
  it('recognises the visitor’s system', () => {
    const ua = {
      windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36',
      mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
      linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36',
    };
    expect(systemOf(ua.windows)).toBe('windows');
    expect(systemOf(ua.mac)).toBe('mac');
    expect(systemOf(ua.linux)).toBe('linux');
    expect(systemOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/143.0 Mobile Safari/537.36')).toBeNull();
    expect(systemOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBeNull();
    expect(systemOf('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/143.0')).toBeNull();
  });

  it('has a changelog entry for the version that ships', () => {
    const cargo = readFileSync('desktop/Cargo.toml', 'utf8');
    const version = /^version = "([\d.]+)"/m.exec(cargo)?.[1];
    expect(CHANGELOG[0]?.version).toBe(version);
    expect('version' in tauri).toBe(false); // Cargo.toml is the only place with the version
  });
});
