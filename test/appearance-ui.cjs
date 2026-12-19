const { app, dialog } = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
fs.mkdirSync('work', { recursive: true })
fs.mkdirSync('outputs', { recursive: true })
const temp = fs.mkdtempSync(path.resolve('work/ui-'))
app.setPath('userData', temp)
app.setPath('documents', temp)
dialog.showErrorBox = (title, error) => {
  console.error(title, error)
  app.exit(1)
}
const { Providers } = require('../src/providers.cjs')
Providers.prototype.unlock = async function () {}
Providers.prototype.refresh = async function () {}
const { Codex } = require('../src/codex.cjs')
Codex.prototype.account = async () => ({ loggedIn: true, models: [] })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const reply = [
  '## Готово',
  '',
  'Тема применилась к сообщению.',
  '',
  ':::stats green Проверка завершена',
  'Пунктов | **3**',
  '---',
  'Всего | **3**',
  ':::',
  '',
  '```bash',
  'echo ok',
  '```',
].join('\n')
Codex.prototype.run = async function (options) {
  options.notify({ type: 'step_start', step: 1 })
  options.notify({ type: 'content_delta', text: reply })
  await sleep(20)
  return reply
}
require('../src/main.cjs')
setTimeout(() => {
  console.error('timeout')
  app.exit(2)
}, 40000)
app.on('browser-window-created', (_, win) => {
  win.webContents.on('console-message', (e) => {
    const level = e.level ?? e.params?.level
    if (level === 'error' || level === 'warning') console.error(e.message)
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code)
    const wait = async (code, timeout = 10000) => {
      const end = Date.now() + timeout
      while (Date.now() < end) {
        if (await js(code)) return
        await sleep(40)
      }
      throw Error('wait failed: ' + code)
    }
    const shot = async (name) => {
      await sleep(150)
      fs.writeFileSync('outputs/' + name + '.png', (await win.webContents.capturePage()).toPNG())
    }
    try {
      await wait(
        '!!state && state.account.loggedIn && !!document.querySelector("#appearanceBtn svg") && !!document.querySelector("#appearanceSide svg")'
      )
      assert.equal(await js("document.querySelector('#appearanceBtn').innerText.trim()"), 'Настройка')
      assert.match(await js("document.querySelector('#appearanceSide').innerText"), /Настройка Harness/)
      await js(
        "promptBox.value='Привет';promptBox.dispatchEvent(new Event('input'));document.querySelector('#send').click()"
      )
      await wait("!state.running.length && !!document.querySelector('.msg.assistant .md-stats')")
      // Defaults.
      assert.equal(await js("document.body.dataset.theme"), 'dark')
      assert.equal(await js("document.documentElement.style.getPropertyValue('--accent')"), '#6ea8fe')
      // Open customization dialog from the visible sidebar entry.
      await js("document.querySelector('#appearanceSide').click()")
      await wait("document.querySelector('dialog').open && document.querySelector('#heading').textContent === 'Настройка Harness'")
      assert.equal(await js("document.querySelectorAll('.themeChoice').length"), 5)
      assert.equal(await js("document.querySelectorAll('.themeSwatch').length"), 5)
      assert.equal(await js("document.querySelectorAll('.accentDot').length"), 8)
      assert.equal(await js("!!document.querySelector('.apPreview')"), true)
      assert.equal(await js("!!document.querySelector('#apPromptOut')"), true)
      // Light theme.
      await js("document.querySelector('.themeChoice[data-id=\"light\"]').click()")
      await wait("document.body.dataset.theme === 'light'")
      assert.equal(await js("getComputedStyle(document.body).backgroundColor"), 'rgb(246, 246, 244)')
      assert.equal(await js("getComputedStyle(document.querySelector('#composer')).backgroundColor"), 'rgb(255, 255, 255)')
      assert.equal(await js("getComputedStyle(document.querySelector('.msg.user')).backgroundColor"), 'rgb(230, 230, 225)')
      assert.equal(await js("document.querySelector('.themeChoice.active').dataset.id"), 'light')
      // Accent preset and font/width sliders.
      await js("document.querySelector('.accentDot[data-id=\"#4ade80\"]').click()")
      await wait("document.documentElement.style.getPropertyValue('--accent') === '#4ade80'")
      await wait("getComputedStyle(document.querySelector('#send')).backgroundColor === 'rgb(74, 222, 128)'")
      assert.equal(await js("document.documentElement.style.getPropertyValue('--accent-ink')"), '#141414')
      await js("(()=>{const r=document.querySelector('#apFont');r.value='17';r.dispatchEvent(new Event('input',{bubbles:true}))})()")
      await wait("document.documentElement.style.getPropertyValue('--msg-size') === '17px'")
      assert.equal(await js("getComputedStyle(document.querySelector('#messages')).fontSize"), '17px')
      assert.equal(await js("document.querySelector('#apFontOut').textContent"), '17 px')
      await js("(()=>{const r=document.querySelector('#apWidth');r.value='900';r.dispatchEvent(new Event('input',{bubbles:true}))})()")
      await wait("document.documentElement.style.getPropertyValue('--feed-width') === '900px'")
      assert.equal(await js("Math.round(document.querySelector('#entry').getBoundingClientRect().width)"), 900)
      // Compact density.
      await js("document.querySelector('.segChoice[data-id=\"compact\"]').click()")
      await wait("document.body.dataset.density === 'compact'")
      assert.equal(await js("getComputedStyle(document.querySelector('.msg')).marginBottom"), '14px')
      // Custom instruction for the AI.
      await js(
        "(()=>{const t=document.querySelector('#apPrompt');t.value='Отвечай кратко и показывай итоги карточкой.';t.dispatchEvent(new Event('change',{bubbles:true}))})()"
      )
      await wait("state.customPrompt === 'Отвечай кратко и показывай итоги карточкой.'")
      assert.equal(await js("document.querySelector('#apPromptOut').textContent"), '43 / 4000')
      await shot('Appearance')
      await js("document.querySelector('[data-act=\"close\"]').click()")
      await wait("!document.querySelector('dialog').open")
      await sleep(250)
      const persisted = await js('call(\'state\')')
      assert.deepEqual(persisted.appearance, {
        theme: 'light',
        accent: '#4ade80',
        fontSize: 17,
        width: 900,
        density: 'compact',
      })
      assert.equal(persisted.customPrompt, 'Отвечай кратко и показывай итоги карточкой.')
      await shot('Appearance-chat')
      // Settings survive a reload.
      win.webContents.reload()
      await sleep(500)
      await wait("document.body.dataset.theme === 'light' && !!document.querySelector('.msg.assistant')")
      assert.equal(await js("document.documentElement.style.getPropertyValue('--accent')"), '#4ade80')
      assert.equal(await js("document.documentElement.style.getPropertyValue('--msg-size')"), '17px')
      assert.equal(await js("document.documentElement.style.getPropertyValue('--feed-width')"), '900px')
      assert.equal(await js("document.body.dataset.density"), 'compact')
      await js("document.querySelector('#appearanceBtn').click()")
      await wait("document.querySelector('dialog').open && !!document.querySelector('#apPrompt')")
      assert.equal(await js("document.querySelector('#apPrompt').value"), 'Отвечай кратко и показывай итоги карточкой.')
      assert.equal(await js("document.querySelector('.themeChoice.active').dataset.id"), 'light')
      // Reset appearance values (custom prompt stays).
      await js("document.querySelector('[data-act=\"appearanceReset\"]').click()")
      await wait("document.body.dataset.theme === 'dark' && document.documentElement.style.getPropertyValue('--msg-size') === '14px'")
      assert.equal(await js("document.documentElement.style.getPropertyValue('--accent')"), '#6ea8fe')
      assert.equal(await js("document.body.dataset.density"), 'normal')
      await wait("!!document.querySelector('#apPrompt')")
      assert.equal(await js("document.querySelector('#apPrompt').value"), 'Отвечай кратко и показывай итоги карточкой.')
      // The customization is also reachable from the Connections dialog and Ctrl+,.
      await js("document.querySelector('dialog [data-act=\"close\"]').click()")
      await wait("!document.querySelector('dialog').open")
      await js("document.querySelector('#account').click()")
      await wait("document.querySelector('dialog').open && document.querySelector('#heading').textContent === 'Подключения'")
      assert.match(await js("document.querySelector('dialog .apLink').innerText"), /Настройка Harness/)
      await js("document.querySelector('dialog .apLink').click()")
      await wait("document.querySelector('#heading').textContent === 'Настройка Harness' && !!document.querySelector('.apPreview')")
      await js("document.querySelector('dialog button[data-act=\"close\"]').click()")
      await wait("!document.querySelector('dialog').open")
      await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, bubbles: true }))")
      await wait("document.querySelector('dialog').open && document.querySelector('#heading').textContent === 'Настройка Harness'")
      console.log('Appearance UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      try {
        console.error(await js("JSON.stringify({current,appearance:state?.appearance,dialog:document.querySelector('dialog')?.open,text:document.querySelector('#messages')?.innerText.slice(0,400)})"))
        await shot('Appearance-failure')
      } catch {}
      app.exit(1)
    }
  })
})
