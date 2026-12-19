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
const workspace = path.join(temp, 'Harness')
fs.mkdirSync(workspace, { recursive: true })
fs.copyFileSync(path.resolve('test/fixtures/diagram.png'), path.join(workspace, 'diagram.png'))
const { Providers } = require('../src/providers.cjs')
Providers.prototype.unlock = async function () {}
Providers.prototype.refresh = async function () {}
const { Codex } = require('../src/codex.cjs')
Codex.prototype.account = async () => ({ loggedIn: true, models: [] })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const filler = Array.from({ length: 45 }, (_, i) => '- Пункт ' + (i + 1) + ' для проверки прокрутки ленты.').join('\n')
const material = [
  '## 1. Перезагрузи компьютер',
  '',
  'В меню выбора операционных систем выбери **Advanced options for Ubuntu** и нажми :kbd[Enter].',
  '',
  '![Схема загрузки](diagram.png "Схема загрузки")',
  '',
  ':::stats green Копирование завершено',
  '3D-детали | **191**',
  'Сборки | **49**',
  'Чертежи | **2**',
  '---',
  'Всего | **405** файлов · 992 МБ',
  ':::',
  '',
  ':::details Что дальше',
  'После перезагрузки проверьте раздел и продолжите работу.',
  ':::',
  '',
  '```bash',
  'xdg-open ~/Documents/projects',
  '```',
  '',
  filler,
].join('\n')
Codex.prototype.run = async function (options) {
  options.notify({ type: 'step_start', step: 1 })
  options.notify({ type: 'content_delta', text: material })
  await sleep(30)
  return material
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
      await wait('!!state && state.account.loggedIn')
      await js(
        "promptBox.value='Материал';promptBox.dispatchEvent(new Event('input'));document.querySelector('#send').click()"
      )
      await wait("!state.running.length && !!document.querySelector('.msg.assistant .md-stats')")
      await wait("!!document.querySelector('.msg.assistant .md-figure.loaded img[src^=\"blob:\"]')")
      // Keyboard keys, stats card and details.
      assert.equal(await js("document.querySelector('.msg.assistant .md-kbd').textContent"), 'Enter')
      assert.equal(
        await js("document.querySelector('.msg.assistant .md-stats-head').innerText.trim()"),
        'Копирование завершено'
      )
      assert.equal(await js("!!document.querySelector('.msg.assistant .md-stats-green .md-stats-icon svg')"), true)
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-stats-row').length"), 4)
      assert.equal(await js("!!document.querySelector('.msg.assistant .md-stats-divider')"), true)
      assert.match(
        await js("document.querySelector('.msg.assistant .md-stats-row.total').innerText"),
        /Всего\s+405 файлов · 992 МБ/
      )
      assert.equal(await js("document.querySelector('.msg.assistant .md-details').open"), false)
      assert.equal(await js("document.querySelector('.msg.assistant .md-details summary').textContent"), 'Что дальше')
      assert.equal(
        await js("document.querySelector('.msg.assistant .md-details summary').click(), document.querySelector('.msg.assistant .md-details').open"),
        true
      )
      assert.match(
        await js("document.querySelector('.msg.assistant .md-details-body').innerText"),
        /проверьте раздел/
      )
      // Image card with source label, caption and viewer.
      assert.equal(await js("document.querySelector('.msg.assistant .md-figure').dataset.source"), 'diagram.png')
      assert.equal(
        await js("document.querySelector('.msg.assistant .md-figure-source').textContent"),
        'diagram.png'
      )
      assert.equal(
        await js("document.querySelector('.msg.assistant .md-figure-caption').textContent"),
        'Схема загрузки'
      )
      assert.equal(await js("document.querySelector('.msg.assistant p .md-figure')"), null)
      assert.equal(await js("document.querySelector('.msg.assistant .md-figure-img').naturalWidth"), 880)
      await js("document.querySelector('.msg.assistant .md-figure-open').click()")
      await wait("!document.querySelector('#viewer').hidden")
      assert.match(await js("document.querySelector('#viewerImage').src"), /^blob:/)
      assert.equal(await js("document.querySelector('#viewerCaption').textContent"), 'Схема загрузки')
      await js("document.querySelector('[data-act=\"closeViewer\"]').click()")
      await wait("document.querySelector('#viewer').hidden")
      // Scroll-to-bottom button appears only when the feed is scrolled up.
      await js("scroll()")
      await wait("document.querySelector('#toBottom').hidden")
      assert.equal(await js("document.querySelector('#feed').scrollHeight > document.querySelector('#feed').clientHeight"), true)
      await js("document.querySelector('#feed').scrollTop = 0; document.querySelector('#feed').dispatchEvent(new Event('scroll'))")
      await wait("!document.querySelector('#toBottom').hidden")
      await shot('Material')
      await js("document.querySelector('#toBottom').click()")
      await wait("document.querySelector('#toBottom').hidden")
      // Broken local image shows a readable failure instead of an empty frame.
      await js(
        "(()=>{const host=document.createElement('div');host.id='badFigure';host.innerHTML=markdown('![Нет файла](missing.png)');document.querySelector('#messages').append(host);hydrateFigures(host)})()"
      )
      await wait("!!document.querySelector('#badFigure .md-figure.failed')")
      assert.match(
        await js("document.querySelector('#badFigure .md-figure-source').textContent"),
        /не найден/i
      )
      await js("document.querySelector('#badFigure').remove()")
      // Duration of the run is visible on the collapsed work step.
      assert.match(await js("document.querySelector('.run').dataset.worked"), /мс|с/)
      assert.match(await js("document.querySelector('.run .step-label').textContent"), /Работа заняла/)
      win.webContents.reload()
      await sleep(500)
      await wait("!!document.querySelector('.msg.assistant .md-stats') && !!document.querySelector('.msg.assistant .md-figure.loaded img[src^=\"blob:\"]')")
      assert.equal(await js("document.querySelectorAll('.msg.assistant .md-stats-row').length"), 4)
      assert.equal(await js("!!document.querySelector('.msg.assistant .md-kbd')"), true)
      // Light-theme view of the same material for documentation screenshots.
      await js(
        "call('appearance',{values:{theme:'light'}}).then(info=>{Object.assign(state,{appearance:info.appearance});applyAppearance();document.querySelector('#feed').scrollTop=0;document.querySelector('#feed').dispatchEvent(new Event('scroll'))})"
      )
      await wait("document.body.dataset.theme === 'light'")
      await shot('Material-light')
      console.log('Material UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      try {
        console.error(await js("JSON.stringify({current,running:state?.running,text:document.querySelector('#messages')?.innerText.slice(0,600)})"))
        await shot('Material-failure')
      } catch {}
      app.exit(1)
    }
  })
})
