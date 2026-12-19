const { app, dialog, clipboard } = require('electron')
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
const rich = [
  '## Шаг 1. Косинус угла',
  '',
  'Пусть $a=13$, $b=12$, $c=15$. Подставляем числа:',
  '',
  '$$\\cos A = \\frac{12^2 + 15^2 - 18^2}{2 \\cdot 12 \\cdot 15} = \\frac{1}{8}$$',
  '',
  '### Таблица разделов',
  '',
  '| Раздел | Размер | Действие |',
  '| --- | ---: | --- |',
  '| `nvme0n1p1` | 100 МБ | :green[Оставить — EFI] |',
  '| `nvme0n1p3` | 388,1 ГБ | :red[Удалить — Windows] |',
  '',
  '```progress',
  'Сейчас',
  'Windows · 389 ГБ | 389 | blue',
  'Ubuntu · 123 ГБ | 123 | orange',
  '',
  'После расширения',
  'Ubuntu · 476,8 ГБ | 476.8 | orange',
  '```',
  '',
  ':::warning Важно',
  'Сначала проверьте загрузчик. Формула $e^{i\\pi}+1=0$.',
  ':::',
  '',
  '```bash',
  'sudo efibootmgr -v',
  'sudo ls /boot/efi/EFI',
  '```',
  '',
  'Ответ: $$\\boxed{10}$$',
].join('\n')
Codex.prototype.run = async function (options) {
  options.notify({ type: 'step_start', step: 1 })
  options.notify({ type: 'content_delta', text: rich })
  await sleep(40)
  return rich
}
require('../src/main.cjs')
setTimeout(() => {
  console.error('timeout')
  app.exit(2)
}, 30000)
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
      await sleep(120)
      fs.writeFileSync('outputs/' + name + '.png', (await win.webContents.capturePage()).toPNG())
    }
    try {
      await wait('!!state && state.account.loggedIn')
      await js(
        "promptBox.value='Урок';promptBox.dispatchEvent(new Event('input'));document.querySelector('#send').click()"
      )
      await wait("!state.running.length && !!document.querySelector('.msg.assistant .katex-display')")
      await wait("document.fonts.check('16px KaTeX_Main')")
      assert.equal(await js("[...document.querySelectorAll('.msg.assistant .katex-error')].length"), 0)
      assert.ok(await js("document.querySelector('.msg.assistant').innerText.includes('Шаг 1. Косинус угла')"))
      assert.equal(await js("document.querySelectorAll('.msg.assistant .katex').length >= 4"), true)
      assert.equal(await js("!!document.querySelector('.msg.assistant .katex-display .fbox, .msg.assistant .katex-display .boxed')"), true)
      assert.equal(await js("document.querySelector('.msg.assistant .md-badge-green').textContent"), 'Оставить — EFI')
      assert.equal(await js("document.querySelector('.msg.assistant .md-badge-red').textContent"), 'Удалить — Windows')
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-table table thead th').length"), 3)
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-progress-group').length"), 2)
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-progress-group:first-child .md-progress-seg').length"), 2)
      assert.equal(await js("getComputedStyle(document.querySelector('.msg.assistant .md-progress-seg')).flexGrow"), '389')
      assert.equal(await js("document.querySelector('.msg.assistant .md-callout-warning .md-callout-head').innerText.trim()"), 'Важно')
      assert.equal(await js("!!document.querySelector('.msg.assistant .md-callout-warning .md-callout-head svg')"), true)
      assert.equal(await js("!!document.querySelector('.msg.assistant .md-callout-warning .katex')"), true)
      assert.equal(await js("document.querySelector('.msg.assistant .code-lang').innerText.trim()"), 'Bash')
      assert.equal(await js("!!document.querySelector('.msg.assistant .code-copy svg')"), true)
      assert.match(await js("document.querySelector('.msg.assistant .code-block pre').textContent"), /sudo efibootmgr -v/)
      assert.equal(await js("document.querySelectorAll('.msg.assistant .code-block').length"), 1)
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-progress').length"), 1)
      assert.equal(
        await js("document.querySelectorAll('.msg.assistant .code-block pre[data-lang], .msg.assistant .md-progress pre').length"),
        0
      )
      // Inline code and currency are not mistaken for math or badges.
      assert.equal(
        await js("markdown('Цена $5 и $10, код `$x$` и `:green[нет]`').includes('katex')"),
        false
      )
      assert.equal(await js("markdown('Цена $5 и $10').includes('md-badge')"), false)
      clipboard.writeText('')
      await js("document.querySelector('.msg.assistant .code-copy').click()")
      await wait("document.querySelector('.msg.assistant .code-copy').classList.contains('copied')")
      let copied = ''
      for (let i = 0; i < 20; i++) {
        copied = String(await clipboard.readText())
        if (copied.includes('sudo efibootmgr -v')) break
        await sleep(50)
      }
      assert.match(copied, /sudo efibootmgr -v/)
      assert.equal(await js("document.querySelector('.msg.assistant .code-copy').title"), 'Скопировано')
      await shot('Formatting')
      win.webContents.reload()
      await sleep(500)
      await wait("!!document.querySelector('.msg.assistant .katex-display') && !!document.querySelector('.msg.assistant .md-progress') && !!document.querySelector('.msg.assistant .code-block .code-copy')")
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-badge').length"), 2)
      await js("document.querySelector('#feed').scrollTop = 0")
      await shot('Formatting-top')
      console.log('Formatting UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      try {
        console.error(await js("JSON.stringify({current,running:state?.running,text:document.querySelector('#messages')?.innerText.slice(0,800)})"))
        await shot('Formatting-failure')
      } catch {}
      app.exit(1)
    }
  })
})
