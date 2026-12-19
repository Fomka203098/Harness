const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { summarizeToolResult, loadLocalImage } = require('../src/tool-result.cjs')

test('OpenCode image results expose image bytes and a readable summary', () => {
  const png = fs.readFileSync('src/icon.png')
  const result = summarizeToolResult('read', [
    { type: 'text', text: 'Image read successfully' },
    { type: 'file', uri: 'data:image/png;base64,' + png.toString('base64'), mime: 'image/png', name: '/tmp/shots/Queue.png' },
  ])
  assert.equal(result.text, 'Изображений: 1 · Queue.png')
  assert.equal(result.images.length, 1)
  assert.equal(result.images[0].name, 'Queue.png')
  assert.equal(result.images[0].mime, 'image/png')
  assert.deepEqual(result.images[0].bytes, png)
})

test('tool output summaries are concise and mask obvious secrets', () => {
  const read = summarizeToolResult('read', [
    { type: 'text', text: 'Read file /project/main.cjs, lines 1-9\n1: a\n2: b\n3: c\n4: d' },
  ])
  assert.equal(read.text, 'Прочитано строк: 4')
  const shell = summarizeToolResult('shell', [
    { type: 'text', text: 'Authorization: Bearer super-secret-token\nresult=ok' },
  ])
  assert.match(shell.text, /result=ok/)
  assert.doesNotMatch(shell.text, /super-secret-token/)
  const failed = summarizeToolResult('bash', [{ type: 'text', text: 'command not found' }], true)
  assert.match(failed.text, /^Ошибка: command not found/)
  assert.equal(summarizeToolResult('bash', [], false).text, 'Инструмент завершился без текстового вывода.')
})

test('local images load for Codex imageView results', () => {
  const image = loadLocalImage('src/icon.png')
  assert.equal(image.name, 'icon.png')
  assert.equal(image.mime, 'image/png')
  assert.ok(image.bytes.length > 0)
  assert.equal(loadLocalImage('src/ui.js'), null)
  assert.equal(loadLocalImage('missing.png'), null)
})
