import { act, lazy, Suspense, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../tooltip';
import { THEME_COOKIE } from './brand-presets';
import { ThemeProvider } from './theme-provider';
import { ThemeSwitch } from './theme-switch';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Switches() {
  return (
    <>
      <ThemeSwitch variant="segmented" showLabels />
      <ThemeSwitch variant="toggle" />
    </>
  );
}

function App({ section }: { section: ReactNode }) {
  return (
    <ThemeProvider>
      <TooltipProvider>
        <ThemeSwitch variant="toggle" />
        {/* Like a streamed settings section: its own Suspense boundary that may hydrate later. */}
        <Suspense fallback={null}>{section}</Suspense>
      </TooltipProvider>
    </ThemeProvider>
  );
}

afterEach(() => {
  document.cookie = `${THEME_COOKIE}=; path=/; max-age=0`;
  document.body.innerHTML = '';
});

async function hydrate(section: ReactNode) {
  // The server knows nothing about the device: it renders the default ("system", light).
  const html = renderToString(<App section={<Switches />} />);
  // The device has a saved dark preference.
  document.cookie = `${THEME_COOKIE}=dark; path=/`;
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.append(container);

  const errors: unknown[] = [];
  const consoleError = vi
    .spyOn(console, 'error')
    .mockImplementation((...args: unknown[]) => errors.push(args));
  await act(async () => {
    hydrateRoot(container, <App section={section} />, { onRecoverableError: (e) => errors.push(e) });
  });
  // Let lazy sections resolve and hydrate.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  consoleError.mockRestore();
  return { container, errors };
}

describe('ThemeSwitch hydration', () => {
  it('hydrates without a mismatch when the saved theme differs from the server default, then shows it', async () => {
    const { container, errors } = await hydrate(<Switches />);
    expect(errors).toEqual([]);
    expect(container.querySelector('[aria-label="Dark"]')?.getAttribute('data-state')).toBe('on');
    expect(container.querySelectorAll('[aria-label="Switch to light theme"]')).toHaveLength(2);
  });

  it('does not break a Suspense boundary that hydrates after the theme provider updated', async () => {
    const Lazy = lazy(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return { default: Switches };
    });
    const { container, errors } = await hydrate(<Lazy />);
    expect(errors).toEqual([]);
    expect(container.querySelector('[aria-label="Dark"]')?.getAttribute('data-state')).toBe('on');
  });
});
