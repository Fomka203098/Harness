const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { resolveLink, existingFile } = require('../src/links.cjs')

test('web and mail links open externally', () => {
  assert.deepEqual(resolveLink('https://github.com/walidboulanouar/freefall'), {
    kind: 'external',
    target: 'https://github.com/walidboulanouar/freefall',
  })
  assert.deepEqual(resolveLink('//example.org/a?b=1'), { kind: 'external', target: 'https://example.org/a?b=1' })
  assert.deepEqual(resolveLink('mailto:test@example.org'), { kind: 'external', target: 'mailto:test@example.org' })
  assert.deepEqual(resolveLink('#section'), { kind: 'anchor' })
})

test('unsafe protocols are rejected', () => {
  for (const href of ['javascript:alert(1)', 'data:text/html,test', 'vbscript:msgbox(1)', ''])
    assert.throws(() => resolveLink(href), /ссылк/i)
})

test('local paths resolve against the chat folder', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-links-'))
  const nested = path.join(base, 'README.md')
  const spaced = path.join(base, 'с пробелом.md')
  fs.writeFileSync(nested, 'ok')
  fs.writeFileSync(spaced, 'ok')
  try {
    assert.deepEqual(resolveLink('/tmp/README.md', base), { kind: 'file', target: '/tmp/README.md' })
    assert.deepEqual(resolveLink('README.md', base), { kind: 'file', target: nested })
    assert.deepEqual(resolveLink(pathToFileURL(nested).href, base), { kind: 'file', target: nested })
    assert.equal(resolveLink('~/notes.md', base).target, path.join(os.homedir(), 'notes.md'))
    assert.equal(existingFile(nested), nested)
    assert.equal(existingFile(encodeURI(spaced)), spaced)
    assert.equal(existingFile(nested + ':12'), nested)
    assert.equal(existingFile(path.join(base, 'missing.md')), null)
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
})
