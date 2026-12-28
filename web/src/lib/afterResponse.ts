import { after } from 'next/server'

/**
 * Runs `work` once the visitor has their answer, so how long it took tells
 * nothing: "forgot password" answered later for an address with an account —
 * an email went out — than for one without (audit, 29.12.2026). Outside a
 * request (the integration tests) there is no answer to wait for: at once.
 */
export async function afterResponse(what: string, work: () => Promise<unknown>): Promise<void> {
  const logged = () => work().catch((error) => console.error(`${what} failed:`, error))
  try {
    after(logged)
  } catch {
    await logged()
  }
}
