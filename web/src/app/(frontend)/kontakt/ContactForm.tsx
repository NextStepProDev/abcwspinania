'use client'

import { useActionState, useEffect, useId, useRef, useState } from 'react'

import { CONSENT_TEXT } from '@/lib/consent'
import { TOPICS } from '@/lib/topics'
import { sendMessage, type ContactFormState } from './actions'
import { ConsentText } from '@/components/ConsentText'
import { RevealOnMount } from '@/components/RevealOnMount'
import { SelectBox } from '@/components/SelectBox'

const INITIAL_STATE: ContactFormState = { status: 'idle' }

const pole =
  'w-full rounded-lg border border-rock-200 bg-white px-3.5 py-2.5 text-rock-900 ' +
  'placeholder:text-rock-400 focus-visible:border-rope focus-visible:outline-2 ' +
  'focus-visible:outline-offset-2 focus-visible:outline-rope'

export function ContactForm({
  topic,
  course,
  courses,
}: {
  topic?: string
  /** The course whose page the visitor came from — preselected. */
  course?: number
  /** The published courses, from the panel — the "Który kurs?" options. */
  courses: { id: number; title: string }[]
}) {
  const [state, action, pending] = useActionState(sendMessage, INITIAL_STATE)
  // The course field shows only for the topic "Kurs". Follows the select as
  // it changes, and the topic sent back after a failed send.
  const initialTopic = state.values?.topic ?? topic ?? ''
  const [chosenTopic, setChosenTopic] = useState(initialTopic)
  const [answered, setAnswered] = useState(state)
  if (answered !== state) {
    setAnswered(state)
    setChosenTopic(initialTopic)
  }
  // ⚠️ Field ids MUST be unique across the whole document, not just the form.
  // This used to read `id="message"` — exactly the name of the content
  // container in the layout (the target of the skip link).
  // Measured: the label "Wiadomość" then bound to NO field at all, because
  // `label[for]` resolves to the first element with that id in the document,
  // and that was a <div>. Clicking the label set no focus and the screen reader
  // had nothing to announce. `useId()` takes the burden of watching for this
  // off us on every new field name.
  const prefix = useId()
  // When the form appeared, for `checkFillTime`. A failed send does not restart
  // the clock: the component stays mounted.
  const shownAt = useRef(0)
  useEffect(() => {
    shownAt.current = performance.now()
  }, [])
  const fieldId = (name: string) => `${prefix}-${name}`

  if (state.status === 'sent') {
    return (
      // role="status" makes the screen reader announce the confirmation —
      // without it a blind visitor never learns anything happened.
      <RevealOnMount role="status" className="rounded-2xl border border-rock-200 bg-white p-8">
        <h2 className="text-xl font-semibold">Dziękujemy, wiadomość dotarła.</h2>
        <p className="mt-2 text-rock-600">
          Odpowiadamy zwykle tego samego dnia. Jeśli sprawa jest pilna, zadzwoń albo wyślij SMS.
        </p>
      </RevealOnMount>
    )
  }

  return (
    <form
      action={action}
      // Runs before React collects the form's data for the action.
      onSubmit={(e) => {
        const field = e.currentTarget.elements.namedItem('filledMs') as HTMLInputElement
        field.value = String(Math.round(performance.now() - shownAt.current))
      }}
      noValidate
      className="flex flex-col gap-5 rounded-2xl border border-rock-200 bg-white p-6 lg:p-8"
    >
      <h2 className="text-[24px] leading-tight">Napisz do nas</h2>

      {state.message && (
        <p
          role="alert"
          className="rounded-lg border border-rope bg-rope-soft px-4 py-3 text-rope-dark"
        >
          {state.message}
        </p>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id={fieldId('name')}
          name="name"
          label="Imię i nazwisko"
          wymagane
          autoComplete="name"
          placeholder="Anna Kowalska"
          defaultValue={state.values?.name}
          blad={state.errors?.name}
        />
        <Field
          id={fieldId('phone')}
          name="phone"
          label="Telefon"
          kind="tel"
          autoComplete="tel"
          placeholder="600 000 000"
          podpowiedz="Nieobowiązkowy — ułatwia szybki kontakt."
          defaultValue={state.values?.phone}
          blad={state.errors?.phone}
        />
      </div>

      <Field
        id={fieldId('email')}
        name="email"
        label="Adres e-mail"
        kind="email"
        wymagane
        autoComplete="email"
        placeholder="anna@example.com"
        defaultValue={state.values?.email}
        blad={state.errors?.email}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId('topic')} className="font-medium">
          Czego dotyczy zapytanie
        </label>
        <SelectBox
          id={fieldId('topic')}
          name="topic"
          // Preselected when the visitor arrived from a course or camp page.
          defaultValue={initialTopic}
          onChange={(e) => setChosenTopic(e.target.value)}
          aria-describedby={state.errors?.topic ? fieldId('temat-blad') : undefined}
          aria-invalid={state.errors?.topic ? true : undefined}
          className={pole}
        >
          <option value="">— wybierz —</option>
          {TOPICS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </SelectBox>
        {state.errors?.topic && (
          <p id={fieldId('temat-blad')} className="text-sm text-rope">
            {state.errors.topic}
          </p>
        )}
      </div>

      {/* `hidden`, not left out: it keeps its choice while the topic changes. */}
      <div className="flex flex-col gap-1.5" hidden={chosenTopic !== 'course'}>
        <label htmlFor={fieldId('course')} className="font-medium">
          Który kurs?
        </label>
        <SelectBox
          id={fieldId('course')}
          name="course"
          defaultValue={state.values?.course ?? (course ? String(course) : '')}
          className={pole}
        >
          <option value="">— jeszcze nie wiem —</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </SelectBox>
      </div>

      <Field
        id={fieldId('preferredDate')}
        name="preferredDate"
        label="Preferowany termin"
        podpowiedz="Nieobowiązkowe — np. „pierwsza połowa czerwca”."
        placeholder="np. pierwsza połowa czerwca"
        defaultValue={state.values?.preferredDate}
        blad={state.errors?.preferredDate}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId('message')} className="font-medium">
          Wiadomość <span aria-hidden="true">*</span>
        </label>
        <textarea
          id={fieldId('message')}
          name="message"
          rows={5}
          required
          placeholder="Napisz, ile masz doświadczenia i czego oczekujesz od kursu."
          defaultValue={state.values?.message}
          aria-describedby={state.errors?.message ? fieldId('tresc-blad') : undefined}
          aria-invalid={state.errors?.message ? true : undefined}
          className={pole}
        />
        {state.errors?.message && (
          <p id={fieldId('tresc-blad')} className="text-sm text-rope">
            {state.errors.message}
          </p>
        )}
      </div>

      {/* A trap for bots. `hidden` instead of `display:none` in CSS — some bots
          read stylesheets and skip fields hidden by style. tabIndex and
          autoComplete keep it out of reach of the keyboard and password managers. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        hidden
      />

      <input type="hidden" name="filledMs" defaultValue="" />

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={fieldId('consent')}
          className="flex items-start gap-3 text-sm leading-6 text-rock-600"
        >
          <input
            id={fieldId('consent')}
            name="consent"
            type="checkbox"
            required
            defaultChecked={state.values?.consent === 'on'}
            aria-describedby={state.errors?.consent ? fieldId('zgoda-blad') : undefined}
            aria-invalid={state.errors?.consent ? true : undefined}
            className="mt-1 size-4 shrink-0"
          />
          {/* The full clause is visible next to the field, not hidden behind a
              link. The same text goes into the database with the submission. */}
          <span>
            <ConsentText text={CONSENT_TEXT} />
          </span>
        </label>
        {state.errors?.consent && (
          <p id={fieldId('zgoda-blad')} className="text-sm text-rope">
            {state.errors.consent}
          </p>
        )}
      </div>

      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-rope px-7 py-3.5 font-semibold text-white transition-colors hover:bg-rope-dark disabled:opacity-60"
        >
          {pending ? 'Wysyłam…' : 'Wyślij zapytanie'}
        </button>
      </div>
    </form>
  )
}

function Field({
  id,
  name,
  label,
  kind = 'text',
  wymagane = false,
  autoComplete,
  podpowiedz,
  placeholder,
  blad,
  defaultValue,
}: {
  /** Unique across the document — see the `useId()` comment above. */
  id: string
  name: string
  label: string
  kind?: string
  wymagane?: boolean
  autoComplete?: string
  podpowiedz?: string
  placeholder?: string
  blad?: string
  /** What the visitor typed before a failed send — see `values` in actions.ts. */
  defaultValue?: string
}) {
  const idBledu = `${id}-blad`
  const idPodpowiedzi = `${id}-podpowiedz`
  const opisy = [blad ? idBledu : null, podpowiedz ? idPodpowiedzi : null].filter(Boolean).join(' ')

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label} {wymagane && <span aria-hidden="true">*</span>}
      </label>
      <input
        id={id}
        name={name}
        type={kind}
        required={wymagane}
        autoComplete={autoComplete}
        placeholder={placeholder}
        defaultValue={defaultValue}
        aria-describedby={opisy || undefined}
        aria-invalid={blad ? true : undefined}
        className={pole}
      />
      {podpowiedz && (
        <p id={idPodpowiedzi} className="text-sm text-rock-600">
          {podpowiedz}
        </p>
      )}
      {blad && (
        <p id={idBledu} className="text-sm text-rope">
          {blad}
        </p>
      )}
    </div>
  )
}
