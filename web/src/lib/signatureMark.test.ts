import test from 'node:test'
import assert from 'node:assert/strict'

import sharp from 'sharp'

import {
  markSignature,
  SIGNATURE_HEIGHT,
  SIGNATURE_WIDTH,
  signatureMarkText,
} from '@/lib/signatureMark'

/** A stand-in scan: large, transparent, a dark-blue block where the stamp is. */
async function scan(width: number, height: number): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="${width * 0.1}" y="${height * 0.2}" width="${width * 0.4}" height="${height * 0.5}" fill="#1d3a8a"/>
  </svg>`
  return new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer())
}

/** Pixels where red beats green and blue: the note, thin and so anti-aliased pale; nothing else is red. */
async function reddish(bytes: Uint8Array): Promise<number> {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
  let count = 0
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] - data[i + 1] > 15 && data[i] - data[i + 2] > 15) count++
  }
  return count
}

test('the note names the booking, the Polish day of conclusion and the parent', () => {
  assert.equal(
    signatureMarkText({
      bookingId: 123,
      // 23:30 UTC on 14 December is already 15 December in Poland.
      concludedOn: new Date('2026-12-14T23:30:00Z'),
      parentFirstName: ' łucja ',
      parentLastName: 'Żółć-Ćwiękała ',
    }),
    'Umowa nr 123 · 15.12.2026 · Ł. Żółć-Ćwiękała',
  )
})

test('the scan goes in small, on white and as a JPEG — not the clean original', async () => {
  const marked = await markSignature(await scan(1800, 900), 'Umowa nr 1 · 15.12.2026 · A. Kowalska')
  const meta = await sharp(marked).metadata()
  assert.equal(meta.format, 'jpeg')
  // 2:1 meets the 190 px height first.
  assert.equal(meta.width, 380)
  assert.equal(meta.height, SIGNATURE_HEIGHT)
  assert.equal(meta.hasAlpha, false)
})

test('the note is printed across the picture', async () => {
  const original = await scan(1800, 900)
  const marked = await markSignature(original, 'Umowa nr 1 · 15.12.2026 · A. Kowalska')
  const plain = await sharp(original)
    .resize({ width: SIGNATURE_WIDTH, height: SIGNATURE_HEIGHT, fit: 'inside' })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer()
  assert.equal(await reddish(new Uint8Array(plain)), 0)
  // Glyph outlines, not SVG text: they need no system font (the Alpine image has none).
  assert.ok((await reddish(marked)) > 2000, `${await reddish(marked)} red pixels`)
})

test('a small scan is not blown up', async () => {
  const marked = await markSignature(await scan(300, 150), 'Umowa nr 1')
  assert.equal((await sharp(marked).metadata()).width, 300)
})

test('a tall scan is limited by its height too — a portrait photo stayed whole', async () => {
  const marked = await markSignature(await scan(400, 3000), 'Umowa nr 1')
  const meta = await sharp(marked).metadata()
  assert.ok(meta.height! <= SIGNATURE_HEIGHT, `${meta.width} × ${meta.height}`)
  assert.ok(meta.width! <= SIGNATURE_WIDTH, `${meta.width} × ${meta.height}`)
})

test('a surname padded with spaces does not thin the note out', () => {
  const text = signatureMarkText({
    bookingId: 1,
    concludedOn: new Date('2026-12-14T10:00:00Z'),
    parentFirstName: 'Ola',
    parentLastName: `Nowak${' '.repeat(100)}Kowalska`,
  })
  assert.match(text, /O\. Nowak Kowalska$/)
})
