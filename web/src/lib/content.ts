import { getPayload } from 'payload'
import config from '@payload-config'

import { createContentSource } from '@/lib/contentSource'
import { startOfPolishDay } from '@/lib/polishDay'

import type {
  Course,
  Camp,
  Session,
  Post,
  Testimonial,
  Instructor,
  Media,
  GalleryPhoto,
  HeroWidePhoto,
  HeroTallPhoto,
  SiteConfig,
  HomePage,
  AboutPage,
  CampsPage,
  EnglishPage,
} from '@/payload-types'

/**
 * The ONLY entry point to content from the site side.
 *
 * Previously (Strapi) this issued a real HTTP request to a separate container.
 * Payload now lives in the SAME process, so we reach the database directly — no
 * network hop, no CORS, no hand-maintained types (`Course` comes from
 * payload-types.ts, generated from the collection config).
 *
 * When the database does not answer: empty content only while the image is
 * being built, on the running site the last good answer or an error — see
 * `contentSource.ts` (rule 2 in CLAUDE.md).
 */
const load = createContentSource(
  // Set by `next build` for itself and its workers; `page-cache.mjs` reads it too.
  () => process.env.NEXT_PHASE === 'phase-production-build',
)

function withPayloadSafe<T>(
  label: string,
  run: (payload: Awaited<ReturnType<typeof getPayload>>) => Promise<T>,
  fallback: T,
): Promise<T> {
  return load(label, async () => run(await getPayload({ config })), fallback)
}

/**
 * An address no entry can have. Postgres refuses a zero byte in a text, which
 * would make `/kontakt?course=%00` an error page.
 */
const impossibleSlug = (slug: string) => slug.includes('\0')

export type { Course, Camp, Session, Post, Testimonial, Instructor, SiteConfig, GalleryPhoto }

/** An image from an `upload` field arrives as an object or as a bare id (at depth: 0). */
export type Image = Media

/**
 * Default values for the `site-config` global.
 *
 * Needed because `withPayloadSafe()` has to be handed a sensible substitute
 * for the image build, which has no database. The empty strings are INTENTIONAL:
 * components check `if (phone)` and render no `tel:` link at all rather than a
 * broken one. That is the same rule that used to live inside `telHref()`.
 */
const EMPTY_SITE_CONFIG: SiteConfig = {
  id: 0,
  phone: null,
  phoneE164: null,
  email: null,
  openingHours: null,
  contactNote: null,
  legalName: 'ABC Wspinania',
  street: null,
  postalCode: null,
  city: null,
  directions: null,
  mapEmbedUrl: null,
  pzaLicence: null,
  stateQualifications: null,
  foundedYear: null,
  shortDescription: null,
  facebook: null,
  youtube: null,
  updatedAt: null,
  createdAt: null,
}

/**
 * Contact details and information about the school.
 *
 * Called from the layout, so it runs on EVERY page. Payload keeps globals in a
 * single row and caches them in-process, so this is not a per-request query —
 * but there is still no sense in calling it twice in one tree; components
 * receive the result through props rather than fetching it themselves.
 */
export function getSiteConfig(): Promise<SiteConfig> {
  return withPayloadSafe(
    'site-config',
    (payload) => payload.findGlobal({ slug: 'site-config', depth: 1 }),
    EMPTY_SITE_CONFIG,
  )
}

/** The number formatted for an `href` attribute. `null` when there is nothing to link. */
export function telHref(config: Pick<SiteConfig, 'phone' | 'phoneE164'>): string | null {
  const number = config.phoneE164 || config.phone
  if (!number) return null
  const cleaned = number.replace(/[^\d+]/g, '')
  return cleaned ? `tel:${cleaned}` : null
}

/** Homepage copy. `null` when the global has not been filled in yet. */
export function getHomePage(): Promise<HomePage | null> {
  return withPayloadSafe(
    'home-page',
    (payload) => payload.findGlobal({ slug: 'home-page', depth: 1 }),
    null,
  )
}

/**
 * Only what the school has PUBLISHED. Courses, camps and posts have drafts,
 * and the Local API used here skips access rules — without this filter the
 * site showed every draft the moment it was saved, so "Save draft" in the
 * panel meant "publish" (found 02.10.2026: all 7 courses, 5 camps and 4 posts
 * were drafts, published by nothing but the missing filter).
 *
 * Safe for edits: saving a draft of a PUBLISHED entry does not touch its
 * main record (`payload/dist/collections/operations/utilities/update.js`),
 * so the site keeps showing the last published version until the next publish.
 */
const PUBLISHED = { _status: { equals: 'published' } } as const

/**
 * The list of courses to display on the site.
 *
 * `limit` is stated explicitly — Payload returns 10 entries by default, so
 * without it the list would truncate with no error and no trace in the logs.
 * The same trap as `pagination[pageSize]` in Strapi, under a different name.
 */
export function getCourses(): Promise<Course[]> {
  return withPayloadSafe(
    'courses',
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'courses',
        where: PUBLISHED,
        limit: 100,
        sort: 'order',
        depth: 1, // pulls in the related `cover` rather than a bare id
      })
      return docs
    },
    [],
  )
}

export function getCourse(slug: string): Promise<Course | null> {
  if (impossibleSlug(slug)) return Promise.resolve(null)
  return withPayloadSafe(
    `course/${slug}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'courses',
        where: { and: [PUBLISHED, { slug: { equals: slug } }] },
        limit: 1,
        depth: 1,
      })
      return docs[0] ?? null
    },
    null,
  )
}

/** An `upload` field value arrives as an object or as a bare id (at depth: 0). */
export function asImage(value: Course['cover']): Image | null {
  return value && typeof value === 'object' ? value : null
}

// --- Camps and trips ---------------------------------------------------------

export function getCamps(): Promise<Camp[]> {
  return withPayloadSafe(
    'camps',
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'camps',
        where: PUBLISHED,
        limit: 100,
        sort: 'order',
        depth: 1,
      })
      return docs
    },
    [],
  )
}

export function getCamp(slug: string): Promise<Camp | null> {
  if (impossibleSlug(slug)) return Promise.resolve(null)
  return withPayloadSafe(
    `camp/${slug}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'camps',
        where: { and: [PUBLISHED, { slug: { equals: slug } }] },
        limit: 1,
        depth: 1,
      })
      return docs[0] ?? null
    },
    null,
  )
}

// --- Sessions ----------------------------------------------------------------

/**
 * Sessions to show on the site.
 *
 * Cancelled and finished ones are filtered out: they stay in the panel (the
 * client needs the history), but there is no reason for anyone to land on them
 * from a search engine.
 *
 * Everything before today is cut off too. The cut-off is the START of the day,
 * not "now" — otherwise a session starting this morning would disappear from
 * the site by the afternoon, while it is still running.
 *
 * The day is the POLISH day, not the server's UTC one: see `startOfPolishDay`
 * for why its first instant is the boundary that works for every way a session
 * date is stored.
 */
function startOfToday(): string {
  return startOfPolishDay(new Date()).toISOString()
}

export function getUpcomingSessions(limit = 100): Promise<Session[]> {
  return withPayloadSafe(
    `sessions/${limit}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'sessions',
        // Never the `bookings` join: it carries participants' personal data,
        // and the Local API here skips access rules.
        joins: false,
        where: {
          and: [
            { status: { in: ['open', 'waitlist'] } },
            { startDate: { greater_than_equal: startOfToday() } },
            // A session of an unpublished course or camp would list a name
            // that leads to a 404.
            {
              or: [
                { 'course._status': { equals: 'published' } },
                { 'camp._status': { equals: 'published' } },
              ],
            },
          ],
        },
        // Explicit limit — Payload returns 10 by default, so without it the
        // schedule would stop halfway through the year with no error and no
        // trace in the logs (rule 3).
        limit,
        sort: 'startDate',
        depth: 1,
      })
      return docs
    },
    [],
  )
}

/** Sessions of one course — for the date picker card on its page. */
export function getSessionsForCourse(courseId: number): Promise<Session[]> {
  return withPayloadSafe(
    `sessions/course/${courseId}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'sessions',
        // Never the `bookings` join: it carries participants' personal data,
        // and the Local API here skips access rules.
        joins: false,
        where: {
          and: [
            { course: { equals: courseId } },
            { status: { in: ['open', 'waitlist'] } },
            { startDate: { greater_than_equal: startOfToday() } },
          ],
        },
        limit: 50,
        sort: 'startDate',
        depth: 0,
      })
      return docs
    },
    [],
  )
}

/** Sessions of one camp. */
export function getSessionsForCamp(campId: number): Promise<Session[]> {
  return withPayloadSafe(
    `sessions/camp/${campId}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'sessions',
        // Never the `bookings` join: it carries participants' personal data,
        // and the Local API here skips access rules.
        joins: false,
        where: {
          and: [
            { camp: { equals: campId } },
            { status: { in: ['open', 'waitlist'] } },
            { startDate: { greater_than_equal: startOfToday() } },
          ],
        },
        limit: 50,
        sort: 'startDate',
        depth: 0,
      })
      return docs
    },
    [],
  )
}

/** A related entry arrives as an object or as a bare id (at depth: 0). */
export function asCourse(value: Session['course']): Course | null {
  return value && typeof value === 'object' ? value : null
}

export function asCamp(value: Session['camp']): Camp | null {
  return value && typeof value === 'object' ? value : null
}

// --- News --------------------------------------------------------------------

/**
 * Posts for the list.
 *
 * `where` filters out texts dated in the future: Payload has drafts, but the
 * publication date also serves to schedule a post for later, and without this
 * filter a scheduled text would be visible immediately.
 */
export function getPosts(limit = 50): Promise<Post[]> {
  return withPayloadSafe(
    `posts/${limit}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'posts',
        where: {
          and: [PUBLISHED, { publishedAt: { less_than_equal: new Date().toISOString() } }],
        },
        limit,
        sort: '-publishedAt',
        depth: 1,
      })
      return docs
    },
    [],
  )
}

export function getPost(slug: string): Promise<Post | null> {
  if (impossibleSlug(slug)) return Promise.resolve(null)
  return withPayloadSafe(
    `post/${slug}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'posts',
        // The date too: a post scheduled for later must not open from its
        // address either, not only stay off the list.
        where: {
          and: [
            PUBLISHED,
            { slug: { equals: slug } },
            { publishedAt: { less_than_equal: new Date().toISOString() } },
          ],
        },
        limit: 1,
        depth: 1,
      })
      return docs[0] ?? null
    },
    null,
  )
}

// --- Testimonials ------------------------------------------------------------

/** Only those marked published — a testimonial is someone else's statement. */
export function getTestimonials(): Promise<Testimonial[]> {
  return withPayloadSafe(
    'testimonials',
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'testimonials',
        where: { published: { equals: true } },
        limit: 100,
        sort: 'order',
        depth: 0,
      })
      return docs
    },
    [],
  )
}

// --- Instructors -------------------------------------------------------------

export function getInstructors(): Promise<Instructor[]> {
  return withPayloadSafe(
    'instructors',
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'instructors',
        limit: 50,
        sort: 'order',
        depth: 1,
      })
      return docs
    },
    [],
  )
}

export function getAboutPage(): Promise<AboutPage | null> {
  return withPayloadSafe(
    'about-page',
    (payload) => payload.findGlobal({ slug: 'about-page', depth: 1 }),
    null,
  )
}

export function getCampsPage(): Promise<CampsPage | null> {
  return withPayloadSafe(
    'camps-page',
    (payload) => payload.findGlobal({ slug: 'camps-page', depth: 0 }),
    null,
  )
}

export function getEnglishPage(): Promise<EnglishPage | null> {
  return withPayloadSafe(
    'english-page',
    (payload) => payload.findGlobal({ slug: 'english-page', depth: 1 }),
    null,
  )
}

// --- Gallery -----------------------------------------------------------------

/**
 * Photos for the gallery page, newest first.
 *
 * Their own collection rather than a flag on Media — see `GalleryPhotos` for
 * why. There is no `where` here because membership IS the collection: every
 * photo uploaded there is in the gallery.
 *
 * Sorted by `createdAt`, not `updatedAt`: "newest" means newly taken and
 * uploaded, and correcting a description years later must not shove an old
 * photo back to the front.
 *
 * `depth: 0` because nothing here points anywhere else — the photos ARE the
 * content of this page.
 */
export function getGalleryImages(limit = 200): Promise<GalleryPhoto[]> {
  return withPayloadSafe(
    `gallery/${limit}`,
    async (payload) => {
      const { docs } = await payload.find({
        collection: 'gallery-photos',
        limit,
        sort: '-createdAt',
        depth: 0,
      })
      return docs
    },
    [],
  )
}

// --- Home page hero ----------------------------------------------------------

/**
 * Photos for the hero slideshow, in the order set by dragging in the panel
 * (`orderable` — the `_order` field). Wide ones for a computer, upright ones
 * for a phone; see `collections/HeroPhotos.ts`. A dozen is already more than
 * anyone waits through, so the limit is a ceiling, not a target.
 */
export function getHeroPhotos(
  slug: 'hero-wide-photos' | 'hero-tall-photos',
): Promise<(HeroWidePhoto | HeroTallPhoto)[]> {
  return withPayloadSafe(
    slug,
    async (payload) => {
      const { docs } = await payload.find({
        collection: slug,
        limit: 12,
        sort: '_order',
        depth: 0,
      })
      return docs
    },
    [],
  )
}
