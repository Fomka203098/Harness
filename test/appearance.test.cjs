const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  DEFAULTS,
  normalizeAppearance,
  readAppearance,
  saveAppearance,
  readCustomPrompt,
  saveCustomPrompt,
} = require('../src/appearance.cjs')
const { withFormatGuide } = require('../src/format-guide.cjs')
const { Providers } = require('../src/providers.cjs')

function fakeLibrary(initial = {}) {
  const settings = new Map(Object.entries(initial))
  return {
    setting: (key) => settings.get(key) ?? null,
    setSetting: (key, value) => {
      if (value == null) settings.delete(key)
      else settings.set(key, String(value))
    },
  }
}

test('appearance values are validated and clamped', () => {
  assert.deepEqual(normalizeAppearance(null), DEFAULTS)
  assert.deepEqual(normalizeAppearance({ theme: 'unknown', accent: 'red', fontSize: 99, width: 10, density: 'x' }), {
    ...DEFAULTS,
    fontSize: 18,
    width: 640,
  })
  assert.deepEqual(
    normalizeAppearance({ theme: 'light', accent: '#AABBCC', fontSize: 16, width: 960, density: 'compact' }),
    { theme: 'light', accent: '#aabbcc', fontSize: 16, width: 960, density: 'compact' }
  )
})

test('appearance and custom prompt persist in settings', () => {
  const library = fakeLibrary()
  assert.deepEqual(readAppearance(library), DEFAULTS)
  const saved = saveAppearance(library, { theme: 'midnight', fontSize: 17 })
  assert.equal(saved.theme, 'midnight')
  assert.equal(saved.fontSize, 17)
  assert.equal(saved.accent, DEFAULTS.accent)
  assert.equal(readAppearance(library).theme, 'midnight')
  assert.equal(readCustomPrompt(library), '')
  assert.equal(saveCustomPrompt(library, '  Пиши кратко\r\nи по делу  '), 'Пиши кратко\nи по делу')
  assert.equal(readCustomPrompt(library), 'Пиши кратко\nи по делу')
  saveCustomPrompt(library, '   ')
  assert.equal(readCustomPrompt(library), '')
})

test('custom prompt is appended to the formatting guide', () => {
  const text = withFormatGuide('Base', 'Используй таблицы')
  assert.ok(text.includes('Base\n'))
  assert.ok(text.includes('Используй таблицы'))
  assert.equal(withFormatGuide('Base', '   '), 'Base\n' + require('../src/format-guide.cjs').formatGuide)
})

test('API chat requests receive the custom prompt in the system message', async (t) => {
  const library = fakeLibrary({ customPrompt: 'Отвечай кратко и по-русски.' })
  const api = new Providers(library, {})
  api.models.openai = ['gpt-fixture']
  api.keys.set('openai', 'test-key')
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  let seen
  global.fetch = async (_, options) => {
    seen = JSON.parse(options.body)
    return new Response(
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Готово' }, finish_reason: 'stop' }] }) + '\n\n' + 'data: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } }
    )
  }
  const answer = await api.answer(
    'openai:gpt-fixture',
    [{ role: 'user', content: 'Привет' }],
    undefined,
    false,
    'chat',
    { emit() {} }
  )
  assert.equal(answer, 'Готово')
  assert.equal(seen.messages[0].role, 'system')
  assert.ok(seen.messages[0].content.includes('Отвечай кратко и по-русски.'))
  assert.ok(seen.messages[0].content.includes('User formatting preferences'))
})
