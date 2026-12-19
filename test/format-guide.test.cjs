const { test } = require('node:test')
const assert = require('node:assert/strict')
const { formatGuide, withFormatGuide } = require('../src/format-guide.cjs')
const { Providers } = require('../src/providers.cjs')

test('rich formatting guide documents every supported block', () => {
  for (const part of [
    '$$...$$',
    '\\boxed',
    ':green[',
    ':red[',
    ':::warning',
    ':::stats',
    ':::details',
    ':kbd[',
    '![alt](src "caption")',
    '```progress',
    '| value | color',
    'copy button',
  ])
    assert.ok(formatGuide.includes(part), 'missing ' + part)
  assert.equal(withFormatGuide('Base prompt'), 'Base prompt\n' + formatGuide)
  const custom = withFormatGuide('Base prompt', 'Отвечай кратко')
  assert.ok(custom.startsWith('Base prompt\n' + formatGuide))
  assert.ok(custom.includes('User formatting preferences'))
  assert.ok(custom.includes('Отвечай кратко'))
})

test('API chat requests receive the rich formatting guide in the system prompt', async (t) => {
  const api = new Providers({}, {})
  api.models.openai = ['gpt-fixture']
  api.keys.set('openai', 'test-key')
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  let seen
  global.fetch = async (_, options) => {
    seen = JSON.parse(options.body)
    const frame = (delta, finish_reason) =>
      'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n'
    return new Response(frame({ content: 'Готово' }, 'stop') + 'data: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    })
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
  assert.ok(seen.messages[0].content.includes(':green['))
  assert.ok(seen.messages[0].content.includes('```progress'))
  assert.deepEqual(seen.messages.at(-1), { role: 'user', content: 'Привет' })
})
