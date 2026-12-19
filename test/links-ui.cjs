const { app, dialog, shell } = require('electron')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict')

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-links-ui-'))
app.setPath('userData', path.join(temp, 'user'))
app.setPath('documents', path.join(temp, 'documents'))
const note = path.join(temp, 'README.md')
fs.writeFileSync(note, '# Test\n')
const workspace = path.join(temp, 'documents', 'Harness')
fs.mkdirSync(workspace, { recursive: true })
const relative = path.join(workspace, 'note.md')
fs.writeFileSync(relative, '# Note\n')

dialog.showErrorBox = (title, error) => {
  console.error(title, error)
  app.exit(1)
}
const opened = []
shell.openExternal = async (url) => {
  opened.push({ kind: 'external', target: url })
}
shell.openPath = async (target) => {
  opened.push({ kind: 'path', target })
  return ''
}

require('../src/main.cjs')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
app.on('browser-window-created', (_, win) => {
  win.webContents.on('console-message', (d) => {
    if (d.level === 'error' || d.level === 'warning') console.error(d.message)
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code)
    const waitFor = async (fn) => {
      for (let i = 0; i < 100; i++) {
        if (fn()) return
        await sleep(50)
      }
      throw Error('Timed out waiting for link action')
    }
    try {
      await waitFor(() => true)
      const rendered = await js(`(() => {
        const host = document.createElement('div')
        host.innerHTML = markdown(
          ${JSON.stringify(
            `[README](${note}) [site](https://example.org/page) [relative](note.md) [bad](javascript:alert(1))`
          )}
        )
        document.querySelector('#messages').replaceChildren(host)
        return {
          links: [...host.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href') })),
          html: host.innerHTML,
          color: getComputedStyle(host.querySelector('a')).color,
          cursor: getComputedStyle(host.querySelector('a')).cursor,
        }
      })()`)
      assert.deepEqual(rendered.links, [
        { text: 'README', href: note },
        { text: 'site', href: 'https://example.org/page' },
        { text: 'relative', href: 'note.md' },
      ])
      assert.doesNotMatch(rendered.html, /javascript:/i)
      assert.match(rendered.html, /bad/)
      assert.equal(rendered.cursor, 'pointer')
      assert.notEqual(rendered.color, 'rgb(233, 233, 231)')

      await js("document.querySelectorAll('#messages a')[0].click()")
      await waitFor(() => opened.length === 1)
      assert.deepEqual(opened[0], { kind: 'path', target: note })

      await js("document.querySelectorAll('#messages a')[1].click()")
      await waitFor(() => opened.length === 2)
      assert.deepEqual(opened[1], { kind: 'external', target: 'https://example.org/page' })

      await js("document.querySelectorAll('#messages a')[2].click()")
      await waitFor(() => opened.length === 3)
      assert.deepEqual(opened[2], { kind: 'path', target: relative })

      const rejected = await js(
        "call('openLink', { href: 'javascript:alert(1)' }).then(() => '', (e) => e.message)"
      )
      assert.match(rejected, /протокол/i)
      assert.equal(opened.length, 3)
      const missing = await js(
        "call('openLink', { href: '/definitely/missing/file.md' }).then(() => '', (e) => e.message)"
      )
      assert.match(missing, /не найдены/i)
      assert.equal(opened.length, 3)
      console.log('OK · markdown links render, open locally and externally, unsafe links are rejected')
      win.close()
      app.quit()
    } catch (e) {
      console.error(e)
      app.exit(1)
    }
  })
})
