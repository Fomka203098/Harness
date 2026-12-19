const http = require('node:http')
const { randomBytes, timingSafeEqual } = require('node:crypto')
const { readQuestion } = require('./ask-user.cjs')

// Loopback bridge between an OpenCode MCP child process and the active Harness task.
async function startAskBridge(ask, signal) {
  const token = randomBytes(24).toString('base64url')
  const expected = Buffer.from(token)
  const limit = 64 * 1024
  const server = http.createServer(async (req, res) => {
    const reply = (status, body) => {
      if (res.writableEnded || res.destroyed) return
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    try {
      const supplied = Buffer.from(String(req.headers['x-harness-token'] || ''))
      if (
        req.method !== 'POST' ||
        req.url !== '/ask' ||
        supplied.length !== expected.length ||
        !timingSafeEqual(supplied, expected)
      )
        return reply(403, { error: 'forbidden' })
      let size = 0,
        body = ''
      for await (const chunk of req) {
        size += chunk.length
        if (size > limit) return reply(413, { error: 'too large' })
        body += chunk
      }
      let question
      try {
        const data = JSON.parse(body)
        question = readQuestion({ question: data?.question })
      } catch {
        return reply(400, { error: 'bad question' })
      }
      if (signal?.aborted) return reply(503, { error: 'cancelled' })
      const answer = await ask(question)
      reply(200, { answer: String(answer ?? '') })
    } catch (e) {
      reply(409, { error: String(e?.message || e).slice(0, 500) })
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const port = server.address().port
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    signal?.removeEventListener('abort', close)
    server.close()
    server.closeAllConnections?.()
  }
  signal?.addEventListener('abort', close, { once: true })
  return {
    url: 'http://127.0.0.1:' + port + '/ask',
    token,
    close,
    get closed() {
      return closed
    },
  }
}
module.exports = { startAskBridge }
