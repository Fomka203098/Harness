const test = require('node:test')
const assert = require('node:assert/strict')
const { Codex } = require('../src/codex.cjs')
const { enabled } = require('../src/freefall.cjs')
test('Freefall stays out of read-only and review sessions', () => {
  assert.equal(enabled({ full: false }), false)
  assert.equal(enabled({ full: true, review: true }), false)
})
test('Freefall refuses cancelled, invalid and read-only requests', async () => {
  const c = new Codex(process.cwd())
  const active = { full: true, signal: new AbortController().signal }
  for (const [a, action] of [
    [{ ...active, full: false }, 'open'],
    [active, 'exec'],
    [{ ...active, signal: AbortSignal.abort() }, 'open'],
  ]) {
    const reply = await c.handleRequest(a, 'item/tool/call', {
      tool: 'freefall',
      arguments: { action, app: 'FixtureApp', button: '' },
    })
    assert.equal(reply.success, false)
  }
})
