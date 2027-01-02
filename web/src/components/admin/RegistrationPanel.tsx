'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

/**
 * A camp booking's registration form, in the sidebar of the booking's page:
 * whether the parent filled it in, a link to its data (PESEL, health — a
 * collection of its own, `CampRegistrations`), and "Wyślij link" — for a
 * booking added in the panel (no email went out), a lost email, or a child
 * the school moved up from the waiting list by hand. "Pobierz umowę" — the
 * contract as sent to the parent, or before that a preview with today's date
 * (`/api/bookings/:id/contract`).
 *
 * The booking id comes from the address, as in `SessionExportLink`. Shown
 * only for a saved booking.
 */
export function RegistrationPanel() {
  const id = /\/collections\/bookings\/(\d+)(?:\/|$)/.exec(usePathname() ?? '')?.[1]
  const [registration, setRegistration] = useState<
    { id: number; updatedAt: string; noPesel?: boolean | null } | null | undefined | 'unknown'
  >(undefined)
  const [message, setMessage] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!id) return
    const query = new URLSearchParams({
      'where[booking][equals]': id,
      limit: '1',
      depth: '0',
    })
    fetch(`/api/camp-registrations?${query.toString()}`, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then((body: { docs?: { id: number; updatedAt: string; noPesel?: boolean | null }[] }) =>
        setRegistration(body.docs?.[0] ?? null),
      )
      // Not "the parent has not filled it in": we do not know.
      .catch(() => setRegistration('unknown'))
  }, [id])

  if (!id) return null

  const send = async () => {
    if (!window.confirm('Wysłać rodzicowi link do formularza rejestracyjnego?')) return
    setSending(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/bookings/${id}/registration-link`, {
        method: 'POST',
        credentials: 'same-origin',
      })
      const body = (await response.json().catch(() => ({}))) as { email?: string; error?: string }
      setMessage(
        response.ok ? `Wysłano na ${body.email}.` : (body.error ?? 'Nie udało się wysłać.'),
      )
    } catch {
      // The request may have got there and only the answer been lost.
      setMessage('Połączenie się urwało — nie wiadomo, czy mail wyszedł. Spróbuj za chwilę.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div style={{ marginBottom: 'var(--base)' }}>
      <p style={{ margin: '0 0 8px', fontWeight: 600 }}>Formularz rejestracyjny</p>
      {registration === undefined ? (
        <p style={{ margin: '0 0 8px', fontSize: 13 }}>Sprawdzam…</p>
      ) : registration === 'unknown' ? (
        <p style={{ margin: '0 0 8px', fontSize: 13 }}>
          Nie udało się sprawdzić, czy formularz jest wypełniony. Odśwież stronę.
        </p>
      ) : registration ? (
        <p style={{ margin: '0 0 8px', fontSize: 13 }}>
          Wypełniony{' '}
          {new Date(registration.updatedAt).toLocaleDateString('pl-PL', {
            timeZone: 'Europe/Warsaw',
          })}{' '}
          —{' '}
          <a href={`/admin/collections/camp-registrations/${registration.id}`}>
            zobacz dane ({registration.noPesel ? 'zdrowie' : 'PESEL, zdrowie'})
          </a>
          {registration.noPesel && (
            <>
              <br />
              Dziecko nie ma numeru PESEL.
            </>
          )}
        </p>
      ) : (
        <p style={{ margin: '0 0 8px', fontSize: 13 }}>Rodzic jeszcze go nie wypełnił.</p>
      )}
      <button
        type="button"
        onClick={send}
        disabled={sending}
        className="btn btn--style-secondary btn--size-small"
        style={{ margin: 0 }}
      >
        {sending ? 'Wysyłam…' : 'Wyślij rodzicowi link do formularza'}
      </button>
      <p style={{ margin: '12px 0 0', fontSize: 13 }}>
        <a href={`/api/bookings/${id}/contract`}>Pobierz umowę (PDF)</a>
      </p>
      {message && (
        <p style={{ marginTop: 8, fontSize: 13, color: 'var(--theme-elevation-500)' }}>{message}</p>
      )}
    </div>
  )
}
