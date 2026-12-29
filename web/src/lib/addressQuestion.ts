/**
 * What the panel asks before saving a changed email address (29.12.2026).
 *
 * Everything goes to the new address at once — it cannot wait for a
 * confirmation, because an address is usually changed when the old one does not
 * work. So a typo that happens to be somebody's mailbox gives that person the
 * child's health data (the form opens from the link alone) or the account (a
 * password reset). The only guard is the school reading the address once more.
 *
 * Null: nothing to ask — the same address, or none. Pure, so it is tested.
 */
export function addressChangeQuestion(
  record: 'account' | 'camp' | 'course',
  from: unknown,
  to: unknown,
): string | null {
  const spelled = (email: unknown) => (typeof email === 'string' ? email.trim().toLowerCase() : '')
  const address = spelled(to)
  if (!address || address === spelled(from)) return null

  const consequence = {
    account:
      'Od razu pójdą tam maile do tej osoby, a przy nadchodzącym obozie także link do formularza z danymi dziecka. Kto ma tę skrzynkę, może też ustawić hasło do konta.',
    camp: 'Od razu pójdzie tam link do formularza z danymi dziecka (także o zdrowiu), jeśli obóz jeszcze się nie zaczął. Kolejne maile też pójdą na ten adres.',
    course: 'Maile o tym zapisie pójdą od teraz na ten adres.',
  }[record]
  return `Zmienić adres e-mail na:\n\n${address}\n\n${consequence}\n\nSprawdź, czy nie ma literówki.`
}
