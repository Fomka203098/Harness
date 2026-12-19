const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const path = require('node:path')

class DesktopGuard {
  constructor(onStop) {
    this.onStop = onStop
    this.ids = new Set()
  }

  async enter(id, signal) {
    signal.throwIfAborted()
    this.ids.add(id)
    if (!this.child) this.start()
    await this.ready
    signal.throwIfAborted()
    if (!this.ids.has(id)) throw Error('Доступ остановлен.')
  }

  start() {
    const child = (this.child = spawn('/usr/bin/python3', ['-I', path.join(__dirname, 'desktop-guard.py')], {
      env: { ...process.env, GDK_BACKEND: 'x11' },
      stdio: ['pipe', 'pipe', 'ignore'],
    }))
    child.stdin.on('error', () => {})
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(false), 5000)
      const fail = (stopped) => {
        clearTimeout(timer)
        reject(Error('Не удалось показать панель остановки Harness.'))
        if (this.child !== child) return
        const ids = [...this.ids]
        this.ids.clear()
        this.child = null
        child.kill()
        this.onStop(ids, stopped)
      }
      child.once('error', () => fail(false))
      child.once('exit', () => fail(false))
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (this.child !== child) return
        if (line === 'stop') fail(true)
        if (line === 'ready') {
          clearTimeout(timer)
          resolve()
        }
      })
    })
  }

  leave(id) {
    this.ids.delete(id)
    if (!this.ids.size && this.child) {
      this.child.stdin.end()
      this.child = null
    }
  }
}

function stopDesktop(ids, revoke, tasks, library) {
  for (const id of ids) tasks.get(id)?.control.abort()
  if (revoke)
    for (const id of ids) {
      if (library.access(id) === 'full') library.access(id, null)
    }
}
module.exports = { DesktopGuard, stopDesktop }
