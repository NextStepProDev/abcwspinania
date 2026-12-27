import { getPayload } from 'payload'
import { sql } from '@payloadcms/db-postgres'
import config from '@payload-config'

import { createHealthCheck } from '@/lib/healthCheck'

/**
 * `/healthz` — 200 when the site and its database answer, 503 when not. Asked
 * by the container's HEALTHCHECK (`web/Dockerfile`) and by the monitor outside
 * the server that tells us the site is down.
 *
 * No page can say this: an ordinary one comes from memory and keeps answering
 * 200 without a database, which is what we want for a visitor. Public, so it
 * says nothing but yes or no.
 */
export const dynamic = 'force-dynamic'

// Below the 5 s the HEALTHCHECK waits, so that the answer is ours.
const TIMEOUT_MS = 3000

const healthy = createHealthCheck(async () => {
  const payload = await getPayload({ config })
  await payload.db.drizzle.execute(sql`select 1`)
}, TIMEOUT_MS)

export async function GET() {
  const ok = await healthy()
  return new Response(ok ? 'ok\n' : 'unavailable\n', {
    status: ok ? 200 : 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
