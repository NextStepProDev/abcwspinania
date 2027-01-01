import assert from 'node:assert/strict'

import sharp from 'sharp'

import { BASE_URL, cleanup, http, makeAdmin, payload, removeWhere, tag, test } from './harness'

/**
 * The home page is kept for five minutes, so a hero photo deleted in the panel
 * stayed on it as an address that answers 500. Through the running server: the
 * page cache lives there, and only a request can refresh it.
 */
test('hero photos: the home page follows an upload, a new order and a deletion at once', async () => {
  const admin = await makeAdmin()
  cleanup(() => removeWhere('hero-tall-photos', { filename: { contains: tag } }))

  const home = async () => (await http('/')).text()
  const upload = async (name: string) => {
    const image = await sharp({
      create: { width: 40, height: 80, channels: 3, background: '#345' },
    })
      .jpeg()
      .toBuffer()
    const form = new FormData()
    form.set(
      'file',
      new Blob([new Uint8Array(image)], { type: 'image/jpeg' }),
      `${tag}-${name}.jpg`,
    )
    // Not `http()`: it would set a JSON content type on the form.
    const response = await fetch(`${BASE_URL}/api/hero-tall-photos`, {
      method: 'POST',
      headers: { Authorization: `JWT ${admin.token}` },
      body: form,
    })
    assert.equal(response.status, 201, await response.clone().text())
    return ((await response.json()) as { doc: { id: number; _order: string } }).doc
  }

  await home()
  const first = await upload('first')
  const second = await upload('second')
  let page = await home()
  assert.ok(page.includes(`${tag}-first`), 'the uploaded photo is not on the page')
  assert.ok(page.indexOf(`${tag}-first`) < page.indexOf(`${tag}-second`), 'wrong order')

  const reorder = await http('/api/reorder', {
    method: 'POST',
    token: admin.token,
    body: JSON.stringify({
      collectionSlug: 'hero-tall-photos',
      docsToMove: [second.id],
      newKeyWillBe: 'less',
      orderableFieldName: '_order',
      target: { id: first.id, key: first._order },
    }),
  })
  assert.equal(reorder.status, 200, await reorder.text())
  page = await home()
  assert.ok(page.indexOf(`${tag}-second`) < page.indexOf(`${tag}-first`), 'the old order stayed')

  const removed = await http(`/api/hero-tall-photos/${second.id}`, {
    method: 'DELETE',
    token: admin.token,
  })
  assert.equal(removed.status, 200, await removed.text())
  page = await home()
  assert.ok(!page.includes(`${tag}-second`), 'the deleted photo is still on the page')
  assert.ok(page.includes(`${tag}-first`), 'the other photo vanished')
})

test('hero photos: a change outside a request is saved even though nothing can refresh', async () => {
  const image = await sharp({ create: { width: 40, height: 80, channels: 3, background: '#543' } })
    .jpeg()
    .toBuffer()
  const photo = await payload.create({
    collection: 'hero-tall-photos',
    data: {},
    file: { data: image, mimetype: 'image/jpeg', name: `${tag}-script.jpg`, size: image.length },
    overrideAccess: true,
  })
  await payload.delete({ collection: 'hero-tall-photos', id: photo.id, overrideAccess: true })
  const left = await payload.count({
    collection: 'hero-tall-photos',
    where: { id: { equals: photo.id } },
    overrideAccess: true,
  })
  assert.equal(left.totalDocs, 0)
})
