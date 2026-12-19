// Minimal stdio MCP server exposing ask_user for OpenCode Desktop sessions.
const readline = require('node:readline')
const { ASK_TOOL, askDescription, askFields, readQuestion } = require('./ask-user.cjs')

const url = process.env.HARNESS_ASK_URL
const token = process.env.HARNESS_ASK_TOKEN
let buffer = ''

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}
function result(id, value) {
  send({ jsonrpc: '2.0', id, result: value })
}
function failure(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } })
}
async function ask(question) {
  if (!url || !token) throw Error('Harness bridge is not configured.')
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-harness-token': token },
    body: JSON.stringify({ question }),
    redirect: 'error',
  })
  if (!response.ok) throw Error('Harness rejected the question.')
  const data = await response.json()
  return String(data.answer ?? '')
}
async function handle(message) {
  const { id, method, params } = message
  if (method === 'initialize') {
    const version = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05'
    return result(id, {
      protocolVersion: version,
      capabilities: { tools: {} },
      serverInfo: { name: 'harness', version: '1.0.0' },
    })
  }
  if (method === 'ping') return result(id, {})
  if (method === 'tools/list')
    return result(id, {
      tools: [{ name: ASK_TOOL, description: askDescription, inputSchema: askFields }],
    })
  if (method === 'tools/call') {
    if (params?.name !== ASK_TOOL)
      return result(id, {
        content: [{ type: 'text', text: 'Unknown tool.' }],
        isError: true,
      })
    let question
    try {
      question = readQuestion(params.arguments)
    } catch {
      return result(id, {
        content: [{ type: 'text', text: 'Некорректный вопрос.' }],
        isError: true,
      })
    }
    try {
      const answer = await ask(question)
      return result(id, {
        content: [{ type: 'text', text: 'Ответ пользователя:\n' + answer }],
        isError: false,
      })
    } catch {
      return result(id, {
        content: [{ type: 'text', text: 'Пользователь не ответил. Заверши задачу или продолжи без уточнения.' }],
        isError: true,
      })
    }
  }
  if (id != null) {
    if (['resources/list', 'prompts/list'].includes(method))
      return result(id, method === 'resources/list' ? { resources: [] } : { prompts: [] })
    failure(id, -32601, 'Method not found')
  }
}
const input = readline.createInterface({ input: process.stdin, terminal: false })
input.on('line', (line) => {
  const text = buffer + line
  buffer = ''
  let message
  try {
    message = JSON.parse(text)
  } catch {
    // Also accept Content-Length framed JSON-RPC used by some MCP clients.
    if (/^content-length:/i.test(line)) return
    if (/^\s*$/.test(line) || /^\{/.test(line)) return
    return
  }
  Promise.resolve(handle(message)).catch((e) => {
    if (message?.id != null) failure(message.id, -32603, String(e?.message || e))
  })
})
input.on('close', () => process.exit(0))
