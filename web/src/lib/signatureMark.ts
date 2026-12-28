import { readFile } from 'node:fs/promises'
import path from 'node:path'

import fontkit, { type Font } from '@pdf-lib/fontkit'
import sharp from 'sharp'

import { polishDate } from '@/lib/polishDay'

/**
 * The organiser's stamp and signature as it goes into a contract: small,
 * flattened on white and overprinted with the contract it belongs to.
 *
 * Anyone can sign up for a camp and receive a contract, and an image in a PDF
 * comes out of it whole (`pdfimages`). The scan from the panel went in as it
 * was — 1800 px with a transparent background was measured on a stand-in — a
 * clean signature ready to paste onto any document. The contract's validity
 * does not rest on this picture (a pasted image is not a handwritten
 * signature; the tour-operator law asks for a durable medium, which the
 * emailed PDF is), so making it a poor source for forgeries costs nothing.
 *
 * The note is drawn from the glyph outlines of Inter (`public/fonts/`, read
 * from `process.cwd()`, rule 15), not as SVG text: text would need system
 * fonts, which the Alpine image does not have.
 */

/** In pixels. The contract draws the signature at most 200 pt wide: ~150 dpi. */
export const SIGNATURE_WIDTH = 420
/** In pixels, likewise: the contract gives the signature a box 90 pt high. */
export const SIGNATURE_HEIGHT = 190

const NOTE_SIZE = 12
const ROW_SPACING = 26
const ANGLE = -14
const NOTE_COLOUR = '#c0392b'
const NOTE_OPACITY = 0.55

/** "Umowa nr 123 · 15.12.2026 · A. Kowalska" — the booking, the day of conclusion (Polish), the parent. */
export function signatureMarkText(input: {
  bookingId: number | string
  concludedOn: Date
  parentFirstName: string
  parentLastName: string
}): string {
  const [year, month, day] = polishDate(input.concludedOn).split('-')
  const initial = input.parentFirstName.trim().charAt(0).toUpperCase()
  // One space at most: a surname padded with a hundred spread the note so thin
  // that most of the signature came out clean (audit, 29.12.2026).
  const lastName = input.parentLastName.trim().replace(/\s+/g, ' ')
  const parent = [initial && `${initial}.`, lastName].filter(Boolean).join(' ')
  return [`Umowa nr ${input.bookingId}`, `${day}.${month}.${year}`, parent]
    .filter(Boolean)
    .join(' · ')
}

let font: Promise<Font> | null = null

function noteFont() {
  font ??= readFile(path.join(process.cwd(), 'public/fonts/Inter-Regular.ttf'))
    .then((bytes) => fontkit.create(bytes))
    .catch((error) => {
      font = null
      throw error
    })
  return font
}

/** One line of `text` as SVG paths, baseline at y = 0; returns the markup and its width. */
function textPaths(f: Font, text: string, size: number): { svg: string; width: number } {
  const scale = size / f.unitsPerEm
  const run = f.layout(text)
  let x = 0
  const parts: string[] = []
  run.glyphs.forEach((glyph, i) => {
    const pos = run.positions[i]
    const d = glyph.path.toSVG()
    if (d) {
      const gx = (x + pos.xOffset) * scale
      parts.push(
        `<path transform="translate(${gx.toFixed(2)} 0) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`,
      )
    }
    x += pos.xAdvance
  })
  return { svg: parts.join(''), width: x * scale }
}

/** The note repeated in slanted rows across a `width` × `height` image. */
async function noteOverlay(text: string, width: number, height: number): Promise<string> {
  const f = await noteFont()
  const unit = textPaths(f, `${text}   ·   `, NOTE_SIZE)
  // Rows long and many enough to cover the picture after rotation.
  const span = Math.hypot(width, height)
  const repeats = Math.ceil((span * 2) / unit.width) + 1
  const row = Array.from(
    { length: repeats },
    (_, i) => `<g transform="translate(${(i * unit.width).toFixed(2)} 0)">${unit.svg}</g>`,
  ).join('')
  const rows: string[] = []
  const count = Math.ceil((span * 1.5) / ROW_SPACING)
  for (let i = 0; i < count; i++) {
    const y = -span / 2 + i * ROW_SPACING
    const x = -span + (i % 2) * (unit.width / 3)
    rows.push(`<use xlink:href="#row" x="${x.toFixed(2)}" y="${y.toFixed(2)}"/>`)
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}">` +
    `<defs><g id="row">${row}</g></defs>` +
    `<g fill="${NOTE_COLOUR}" fill-opacity="${NOTE_OPACITY}" transform="rotate(${ANGLE} ${width / 2} ${height / 2})">${rows.join('')}</g>` +
    `</svg>`
  )
}

/**
 * The scan from the panel, made fit for a contract anyone can receive: turned
 * upright (EXIF), within `SIGNATURE_WIDTH` × `SIGNATURE_HEIGHT`, on white — no transparency
 * to lay it over another page — with `note` printed across it, as a JPEG.
 */
export async function markSignature(bytes: Uint8Array, note: string): Promise<Uint8Array> {
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize({
      width: SIGNATURE_WIDTH,
      height: SIGNATURE_HEIGHT,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer({ resolveWithObject: true })
  const overlay = await noteOverlay(note, info.width, info.height)
  const marked = await sharp(data)
    .composite([{ input: Buffer.from(overlay) }])
    .jpeg({ quality: 75 })
    .toBuffer()
  return new Uint8Array(marked)
}
