import { getPayload } from 'payload'
import config from '@payload-config'

import { AccountPage, FormDone, TextLink } from '@/components/AccountForm'
import { VERIFY_LINK_HOURS } from '@/collections/Customers'
import { confirmationLinkState, type LinkState } from '@/lib/accountConfirm'
import { accountPageMetadata } from '@/lib/auth'
import { ResendLinkForm } from '../ResendLinkForm'
import { ConfirmAddressForm } from './ConfirmAddressForm'
import { pluralPl } from '@/lib/format'

export function generateMetadata() {
  return accountPageMetadata('Potwierdzenie adresu')
}

type Props = { searchParams: Promise<{ token?: string }> }

/**
 * The link from the confirmation email. Opening it confirms NOTHING — the
 * page asks for the account's password, and the form confirms
 * (`lib/accountConfirm.ts` says why the link alone is not enough).
 */
export default async function ConfirmPage({ searchParams }: Props) {
  const { token } = await searchParams
  let state: LinkState = 'invalid'
  if (typeof token === 'string' && token) {
    try {
      state = await confirmationLinkState(await getPayload({ config }), token)
    } catch (error) {
      // Shown below as a link that does not work, not an error page.
      console.error('Failed to read a confirmation link:', error)
    }
  }

  if (state === 'ready' && token) {
    return (
      <AccountPage
        title="Potwierdź adres"
        intro="Wpisz hasło do swojego konta. Potwierdzimy adres i od razu Cię zalogujemy."
        footer={<p>Ktoś inny założył konto na Twój adres? Nic nie wpisuj i zamknij tę stronę.</p>}
      >
        <ConfirmAddressForm token={token} />
      </AccountPage>
    )
  }

  if (state === 'confirmed') {
    return (
      <AccountPage title="Adres potwierdzony">
        <FormDone title="Gotowe — możesz się zalogować.">
          <TextLink href="/logowanie">Przejdź do logowania</TextLink>
        </FormDone>
      </AccountPage>
    )
  }

  return (
    <AccountPage title="Link nie działa">
      {state === 'expired' && token ? (
        <div className="flex flex-col gap-4">
          <FormDone
            title={`Ten link wygasł — działa ${VERIFY_LINK_HOURS} ${pluralPl(VERIFY_LINK_HOURS, 'godzinę', 'godziny', 'godzin')} od wysłania.`}
          >
            Wyślemy nowy na ten sam adres.
          </FormDone>
          <ResendLinkForm token={token} />
        </div>
      ) : (
        <FormDone title="Ten link jest nieważny albo został już użyty.">
          Jeśli adres był już potwierdzony, po prostu{' '}
          <TextLink href="/logowanie">zaloguj się</TextLink>. Jeśli nie, otwórz najnowszy mail od
          nas albo <TextLink href="/konto/wyslij-link">wyślij sobie nowy link</TextLink>.
        </FormDone>
      )}
    </AccountPage>
  )
}
