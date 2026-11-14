'use client';

/**
 * Last-resort boundary when the root layout itself fails. It replaces <html>, so it can't rely on the design
 * system's providers or fonts: plain markup with inline styles that read well in light and dark.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          fontFamily: 'system-ui, sans-serif',
          colorScheme: 'light dark',
          padding: 16,
        }}
      >
        <main style={{ maxWidth: 440, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h1 style={{ fontSize: 24, margin: 0 }}>Debrief couldn’t load</h1>
          <p style={{ margin: 0, opacity: 0.8 }}>
            Something went wrong on our side. Try again in a moment.
            {error.digest ? ` Reference: ${error.digest}` : ''}
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: '10px 16px',
                borderRadius: 8,
                border: '1px solid currentColor',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the router may be broken here */}
            <a href="/" style={{ padding: '10px 16px', color: 'inherit' }}>
              Home page
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
