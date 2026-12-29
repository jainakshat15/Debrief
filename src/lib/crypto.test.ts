import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptSecret, encryptSecret, readState, signState } from './crypto';

afterEach(() => vi.useRealTimers());

describe('stored secrets', () => {
  it('come back only for the same purpose and unchanged', () => {
    const sealed = encryptSecret('token', 'drive');
    expect(sealed).not.toContain('token');
    expect(encryptSecret('token', 'drive')).not.toBe(sealed);
    expect(decryptSecret(sealed, 'drive')).toBe('token');
    expect(decryptSecret(sealed, 'other')).toBeNull();
    const [v, iv, tag, data] = sealed.split('.');
    expect(decryptSecret([v, iv, tag, `A${data?.slice(1) === '' ? 'A' : data?.slice(1)}x`].join('.'), 'drive')).toBeNull();
    expect(decryptSecret('nonsense', 'drive')).toBeNull();
  });
});

describe('signed state', () => {
  it('refuses changes, other purposes and old values', () => {
    vi.useFakeTimers();
    const state = signState({ userId: 'usr_1' }, 'drive', 60);
    expect(readState(state, 'drive')).toMatchObject({ userId: 'usr_1' });
    expect(readState(state, 'other')).toBeNull();
    const forged = Buffer.from(JSON.stringify({ userId: 'usr_2', exp: 9e9 })).toString('base64url');
    expect(readState(`${forged}.${state.split('.')[1]}`, 'drive')).toBeNull();
    vi.advanceTimersByTime(61_000);
    expect(readState(state, 'drive')).toBeNull();
  });
});
