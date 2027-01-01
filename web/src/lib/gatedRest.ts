import { executeAuthStrategies, getPayload } from 'payload'
import config from '@payload-config'

import { isAdmin } from './access'
import { effectiveMethod, isForeignOrigin, isPhoto, judge } from './apiGate'

type RouteArgs = { params: Promise<{ slug?: string[] }> }
type RestHandler = (request: Request, args: RouteArgs) => Promise<Response>

/**
 * Payload's error shape for the panel's own messages (`errors`), and ours for
 * the panel's added parts (`error`). Read by the school when a login has run
 * out in an open tab, hence Polish and what to do.
 */
function refuse(status: 403 | 404, message: string): Response {
  return Response.json(
    { errors: [{ message }], error: message },
    { status, headers: { 'Cache-Control': 'private, no-store' } },
  )
}

/**
 * A panel account behind this request? Payload's own check, the one it repeats
 * right after. It reads only the headers: no cookie, no database; and never the
 * body — an anonymous 25 MB is refused unread.
 */
async function fromTheSchool(request: Request): Promise<boolean> {
  const payload = await getPayload({ config })
  const { user } = await executeAuthStrategies({ headers: request.headers, payload })
  return isAdmin({ req: { user } })
}

/** The REST API behind the gate — what is let through and why: `apiGate.ts`. */
export function gated(handler: RestHandler): RestHandler {
  return async (request, args) => {
    const segments = (await args.params).slug ?? []
    const verdict = judge(effectiveMethod(request.method, request.headers), segments)
    if (verdict !== 'public') {
      if (isForeignOrigin(request.headers))
        return refuse(403, 'Zapytanie wysłane z innej strony zostało odrzucone.')
      if (!(await fromTheSchool(request)))
        return refuse(403, 'Brak dostępu. Zaloguj się do panelu jeszcze raz.')
      if (verdict === 'unknown') return refuse(404, 'Nie ma takiego adresu.')
    }

    const response = await handler(request, args)
    // Payload sends its JSON without one, and a cache on the way decides by the
    // end of the address (CLAUDE.md, rule 34). nginx does the same for `/api`;
    // here it holds without nginx too. Photos get theirs from nginx.
    if (!isPhoto(segments) && !response.headers.has('Cache-Control'))
      response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
}
