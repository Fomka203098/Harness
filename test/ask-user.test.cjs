const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawn } = require('node:child_process')
const readline = require('node:readline')
const {
  ASK_TOOL,
  askGuide,
  isAskTool,
  readQuestion,
  askSchema,
  openAiAskTool,
} = require('../src/ask-user.cjs')
const { startAskBridge } = require('../src/ask-bridge.cjs')
const { activity } = require('../src/activity.cjs')
const { Providers } = require('../src/providers.cjs')

test('ask_user schema, validation and activity are shared by engines', () => {
  assert.equal(ASK_TOOL, 'ask_user')
  assert.ok(askGuide.includes('ask_user'))
  assert.ok(isAskTool('ask_user'))
  assert.ok(isAskTool('harness_ask_user'))
  assert.equal(isAskTool('search_chats'), false)
  assert.equal(readQuestion({ question: '  Какой вариант?  ' }), 'Какой вариант?')
  for (const bad of [null, {}, { question: '' }, { question: 'x', extra: 'y' }, { question: 'a\0b' }])
    assert.throws(() => readQuestion(bad))
  assert.equal(askSchema().inputSchema.required[0], 'question')
  assert.equal(openAiAskTool().function.name, 'ask_user')
  assert.deepEqual(activity('ask_user', { question: 'Продолжить?' }), {
    label: 'Вопрос пользователю',
    target: 'Продолжить?',
    detail: 'Продолжить?',
  })
  assert.equal(activity('harness_ask_user', '{"question":"Да?"}').target, 'Да?')
})

test('MCP stdio server bridges ask_user to the Harness callback', async (t) => {
  const signal = new AbortController().signal
  let asked
  const bridge = await startAskBridge(async (question) => {
    asked = question
    return 'Второй вариант'
  }, signal)
  t.after(() => bridge.close())
  const child = spawn(process.execPath, [path.join(__dirname, '../src/ask-mcp.cjs')], {
    env: { ...process.env, HARNESS_ASK_URL: bridge.url, HARNESS_ASK_TOKEN: bridge.token },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  t.after(() => child.kill())
  const lines = readline.createInterface({ input: child.stdout })
  const replies = []
  let wake
  lines.on('line', (line) => {
    replies.push(JSON.parse(line))
    wake?.()
  })
  const send = (message) => child.stdin.write(JSON.stringify(message) + '\n')
  const next = async (id) => {
    const end = Date.now() + 5000
    while (Date.now() < end) {
      const found = replies.find((reply) => reply.id === id)
      if (found) return found
      await new Promise((resolve) => {
        wake = resolve
        setTimeout(resolve, 50)
      })
    }
    throw Error('MCP reply timeout: ' + id)
  }
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
  const init = await next(1)
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.ok(init.result.capabilities.tools)
  send({ jsonrpc: '2.0', method: 'notifications/initialized' })
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  const list = await next(2)
  assert.equal(list.result.tools[0].name, 'ask_user')
  assert.deepEqual(list.result.tools[0].inputSchema.required, ['question'])
  send({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'ask_user', arguments: { question: 'Какой вариант?' } },
  })
  const call = await next(3)
  assert.equal(asked, 'Какой вариант?')
  assert.equal(call.result.isError, false)
  assert.match(call.result.content[0].text, /Второй вариант/)
  send({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'ask_user', arguments: { question: '' } },
  })
  const invalid = await next(4)
  assert.equal(invalid.result.isError, true)
})

test('API providers expose ask_user and continue the same response after the answer', async (t) => {
  const api = new Providers({}, {})
  api.models.openai = ['gpt-fixture']
  api.keys.set('openai', 'test-key')
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  let requests = 0,
    firstBody,
    toolMessage
  global.fetch = async (_, options) => {
    const body = JSON.parse(options.body)
    requests++
    if (requests === 1) firstBody = body
    else toolMessage = body.messages.find((message) => message.role === 'tool')
    const frame = (delta, finish_reason) =>
      'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n'
    if (requests === 1)
      return new Response(
        frame(
          {
            tool_calls: [
              {
                index: 0,
                id: 'call1',
                type: 'function',
                function: {
                  name: 'ask_user',
                  arguments: JSON.stringify({ question: 'Продолжить?' }),
                },
              },
            ],
          },
          'tool_calls'
        ) + 'data: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
    return new Response(frame({ content: 'Продолжаю' }, 'stop') + 'data: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  }
  const questions = []
  const events = []
  const answer = await api.answer(
    'openai:gpt-fixture',
    [{ role: 'user', content: 'Задача' }],
    undefined,
    false,
    'chat',
    {
      emit: (event) => events.push(event),
      ask: async (question) => {
        questions.push(question)
        return 'Да'
      },
    }
  )
  assert.equal(answer, 'Продолжаю')
  assert.equal(requests, 2)
  assert.equal(firstBody.tools[0].function.name, 'ask_user')
  assert.ok(firstBody.messages[0].content.includes('ask_user'))
  assert.deepEqual(questions, ['Продолжить?'])
  assert.equal(toolMessage.content, 'Ответ пользователя:\nДа')
  assert.ok(events.some((event) => event.type === 'tool_result' && /Ответ/.test(event.text)))
})
