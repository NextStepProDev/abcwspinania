'use client'

/**
 * The last resort: an error in a layout itself, where `(frontend)/error.tsx`
 * cannot help because it renders INSIDE that layout. In practice: the database
 * is down and this process has not read the contact details even once (right
 * after a restart). Without this file the visitor gets Next's bare screen in
 * English.
 *
 * It replaces the whole document, for the site and the panel alike, so it
 * brings its own <html> and only inline styles: importing `globals.css` here
 * would load the site's stylesheet into the panel. The colours are the site's
 * (`rock-50`, `rock-900`, `rock-600` in `globals.css`), copied by value.
 *
 * No phone number: it comes from the panel, i.e. from what has just failed.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="pl">
      <body
        style={{
          margin: 0,
          background: '#fdfcfa',
          color: '#2a2620',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <title>Strona chwilowo nie działa | ABC Wspinania</title>
        <main
          style={{
            boxSizing: 'border-box',
            maxWidth: 640,
            minHeight: '100vh',
            margin: '0 auto',
            padding: '64px 20px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            justifyContent: 'center',
            gap: 16,
          }}
        >
          <p style={{ margin: 0, fontWeight: 600, color: '#6b6152' }}>ABC Wspinania</p>
          <h1 style={{ margin: 0, fontSize: 32, lineHeight: 1.15 }}>Strona chwilowo nie działa</h1>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: '#6b6152' }}>
            To problem po naszej stronie. Spróbuj ponownie za kilka minut.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              marginTop: 8,
              padding: '12px 20px',
              border: 0,
              borderRadius: 6,
              background: '#2a2620',
              color: '#fdfcfa',
              font: 'inherit',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Spróbuj ponownie
          </button>
        </main>
      </body>
    </html>
  )
}
