const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadMedia, sourceLabel } = require('../src/media.cjs')

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==',
  'base64'
)

test('local images load relative to the project folder and reject other files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-media-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'picture.png'), PNG)
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'text')
  const loaded = await loadMedia('picture.png', dir)
  assert.equal(loaded.mime, 'image/png')
  assert.equal(loaded.source, 'picture.png')
  assert.ok(Buffer.from(loaded.bytes).equals(PNG))
  await assert.rejects(() => loadMedia('missing.png', dir), /не найден/i)
  await assert.rejects(() => loadMedia('notes.txt', dir), /PNG, JPEG/i)
  await assert.rejects(() => loadMedia('javascript:alert(1)', dir), /протокол/i)
  await assert.rejects(() => loadMedia('http://example.org/a.png', dir), /HTTPS/i)
})

test('https images are fetched only when they are real images', async (t) => {
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  global.fetch = async (url) => {
    if (String(url).endsWith('bad.png')) return new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
    return new Response(PNG, { headers: { 'Content-Type': 'image/png' } })
  }
  const loaded = await loadMedia('https://cdn.example.org/pics/photo.png', '/tmp')
  assert.equal(loaded.mime, 'image/png')
  assert.equal(loaded.source, 'cdn.example.org')
  await assert.rejects(() => loadMedia('https://cdn.example.org/bad.png', '/tmp'), /не изображение/i)
  assert.equal(sourceLabel('https://www.example.org/a/b.png?x=1'), 'example.org')
  assert.equal(sourceLabel('/home/user/scheme.png'), 'scheme.png')
})
