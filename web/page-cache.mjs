import fileSystemCache from 'next/dist/server/lib/incremental-cache/file-system-cache.js'

/**
 * Rendered pages: in memory only (`cacheHandler` in `next.config.ts`).
 *
 * Next's own cache also writes a set of files for EVERY address it renders,
 * ~80 KB each, made-up ones too (`/kursy/abc123` is a stored 404), and never
 * removes any. A script could fill the server's disk, and a full disk stops
 * the database (audit, 26.12.2026).
 *
 * This is Next's cache with the writing switched off. Its memory has a limit
 * of its own (50 MB, the longest unused go first); a page pushed out of it is
 * rendered again. `experimental.isrFlushToDisk: false` would do the same but
 * also stop storing computed photos; those do not pass through here. A disk
 * of limited size in Docker was tried and dropped: when full, it leaves empty
 * page files, which Next may later serve.
 *
 * During `next build` it writes as usual: the build needs the files.
 *
 * ⚠️ On a Next bump: the import is internal. `npm run build` fails when it
 * moves; that nothing is written, check by hand — open a made-up address and
 * see that `.next/server/route-cache` does not appear.
 */
const FileSystemCache = fileSystemCache.default ?? fileSystemCache

export default class PageCache extends FileSystemCache {
  constructor(options) {
    const building = process.env.NEXT_PHASE === 'phase-production-build'
    super({ ...options, flushToDisk: building && options.flushToDisk })
  }
}
