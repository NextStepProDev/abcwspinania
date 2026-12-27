/**
 * "Does the database answer?", with an end to the waiting — for `/healthz`.
 *
 * Callers that come while a question is still open share it. Anyone can ask,
 * and a database that hangs must not collect one waiting connection per visit:
 * the pool has ten, and the site needs them the moment the database is back.
 */
export function createHealthCheck(ask: () => Promise<unknown>, timeoutMs: number) {
  let open: Promise<boolean> | null = null

  return async function healthy(): Promise<boolean> {
    open ??= Promise.resolve()
      .then(ask)
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        open = null
      })
    let timer: NodeJS.Timeout | undefined
    const tooLong = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })
    try {
      return await Promise.race([open, tooLong])
    } finally {
      clearTimeout(timer)
    }
  }
}
