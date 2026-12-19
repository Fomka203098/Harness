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
const runs = []
Codex.prototype.run = async function (options) {
  const result = Promise.withResolvers()
  const record = {
    options,
    input: options.messages.at(-1)?.content || '',
    steers: [],
    finish: (text) => result.resolve(text),
  }
  runs.push(record)
  options.notify({ type: 'step_start', step: 1 })
  options.onSteer(async (note) => {
    record.steers.push(note)
  })
  options.signal.addEventListener(
    'abort',
    () => result.reject(options.signal.reason || Error('Остановлено.')),
    { once: true }
  )
  return result.promise
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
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
    const wait = async (code, timeout = 8000) => {
      const end = Date.now() + timeout
      while (Date.now() < end) {
        if (await js(code)) return
        await sleep(25)
      }
      throw Error('wait failed: ' + code)
    }
    const until = async (fn, timeout = 8000) => {
      const end = Date.now() + timeout
      while (Date.now() < end) {
        if (fn()) return
        await sleep(25)
      }
      throw Error('wait failed: ' + fn)
    }
    const prompt = (text) =>
      js('promptBox.value=' + JSON.stringify(text) + ";promptBox.dispatchEvent(new Event('input'))")
    const outboxTexts = () =>
      js("[...document.querySelectorAll('.outbox-text')].map(e=>e.textContent)")
    const userTexts = () => js("[...document.querySelectorAll('.msg.user')].map(e=>e.textContent.trim())")
    try {
      await wait('!!state && state.account.loggedIn')
      await prompt('Первая')
      await js("document.querySelector('#send').click()")
      await until(() => runs.length === 1)
      await wait("state.running.includes(current) && !!state.queues")
      // Ctrl+Enter puts the message into the queue instead of interrupting the model.
      await prompt('Вторая')
      assert.equal(await js("document.querySelector('#queueSend').hidden"), false)
      await js("promptBox.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}))")
      await wait("document.querySelectorAll('.outbox-item').length === 1 && !document.querySelector('#outbox').hidden")
      assert.equal(runs[0].steers.length, 0)
      assert.equal(runs.length, 1)
      assert.deepEqual(await outboxTexts(), ['Вторая'])
      assert.equal(await js("promptBox.value"), '')
      assert.deepEqual(await userTexts(), ['Первая'])
      // Queue button adds more items.
      await prompt('Третья')
      await js("document.querySelector('#queueSend').click()")
      await wait("document.querySelectorAll('.outbox-item').length === 2")
      await prompt('Четвёртая')
      await js("document.querySelector('#queueSend').click()")
      await wait("document.querySelectorAll('.outbox-item').length === 3")
      assert.deepEqual(await outboxTexts(), ['Вторая', 'Третья', 'Четвёртая'])
      assert.equal(runs[0].steers.length, 0)
      // Remove one item with the cross button.
      await js(
        "(()=>{const row=[...document.querySelectorAll('.outbox-item')].find(r=>r.querySelector('.outbox-text').textContent==='Четвёртая');row.querySelector('.outbox-remove').click()})()"
      )
      await wait("document.querySelectorAll('.outbox-item').length === 2")
      assert.deepEqual(await outboxTexts(), ['Вторая', 'Третья'])
      // Queue a message with an attachment.
      await js(
        "(()=>{const data=new DataTransfer();data.items.add(new File(['sample'],'sample.txt',{type:'text/plain'}));promptBox.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true}))})()"
      )
      await wait('!!document.querySelector("#attachments button")')
      await prompt('С файлом')
      await js("document.querySelector('#queueSend').click()")
      await wait("document.querySelectorAll('.outbox-item').length === 3")
      assert.deepEqual(await outboxTexts(), ['Вторая', 'Третья', 'С файлом'])
      assert.match(await js("document.querySelectorAll('.outbox-files')[0].textContent"), /sample\.txt/)
      await sleep(120)
      fs.writeFileSync('outputs/Queue-list.png', (await win.webContents.capturePage()).toPNG())
      // Finishing a run sends the next queued message automatically.
      runs[0].finish('Ответ 1')
      await until(() => runs.length === 2)
      assert.match(runs[1].input, /Вторая/)
      await wait("document.querySelectorAll('.msg.user').length === 2 && document.querySelectorAll('.outbox-item').length === 2")
      assert.deepEqual(await outboxTexts(), ['Третья', 'С файлом'])
      assert.deepEqual(await userTexts(), ['Первая', 'Вторая'])
      assert.equal(runs.length, 2)
      runs[1].finish('Ответ 2')
      await until(() => runs.length === 3)
      assert.match(runs[2].input, /Третья/)
      await wait("document.querySelectorAll('.msg.user').length === 3 && document.querySelectorAll('.outbox-item').length === 1")
      runs[2].finish('Ответ 3')
      await until(() => runs.length === 4)
      assert.match(runs[3].input, /С файлом/)
      assert.match(runs[3].input, /sample\.txt/)
      await wait("document.querySelectorAll('.msg.user').length === 4 && document.querySelector('#outbox').hidden")
      runs[3].finish('Ответ 4')
      await wait('!state.running.length && document.querySelectorAll(".msg.assistant").length === 4')
      assert.deepEqual(await userTexts(), ['Первая', 'Вторая', 'Третья', 'С файлом\n📎 sample.txt'])
      assert.deepEqual(
        await js("[...document.querySelectorAll('.msg.assistant')].map(e=>e.innerText.trim().split('\\n')[0])"),
        ['Ответ 1', 'Ответ 2', 'Ответ 3', 'Ответ 4']
      )
      // Stopping keeps the queue paused; the queue also survives switching chats.
      await prompt('Старт')
      await js("document.querySelector('#send').click()")
      await until(() => runs.length === 5)
      await prompt('После остановки')
      await js("promptBox.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}))")
      await wait("document.querySelectorAll('.outbox-item').length === 1")
      const cid = await js('current')
      await js("act('new')")
      await wait('!current && document.querySelector("#outbox").hidden')
      await js('select(' + JSON.stringify(cid) + ')')
      await wait("current === " + JSON.stringify(cid) + " && document.querySelectorAll('.outbox-item').length === 1")
      assert.deepEqual(await outboxTexts(), ['После остановки'])
      await js("document.querySelector('#send').click()")
      await until(() => runs[4].options.signal.aborted)
      await wait("!state.running.length && state.queuePaused.includes(current)")
      await wait("!!document.querySelector('.outbox-resume') && document.querySelector('.outbox-note').textContent === 'Приостановлена'")
      await sleep(120)
      assert.equal(runs.length, 5)
      assert.deepEqual(await outboxTexts(), ['После остановки'])
      await js("document.querySelector('.outbox-resume').click()")
      await until(() => runs.length === 6)
      assert.match(runs[5].input, /После остановки/)
      await wait("document.querySelector('#outbox').hidden")
      runs[5].finish('Финал')
      await wait('!state.running.length')
      assert.equal(await js("Object.keys(state.queues || {}).length"), 0)
      console.log('Message queue UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      try {
        console.error(
          await js(
            'JSON.stringify({runs:' +
              JSON.stringify(runs.map((r) => ({ input: r.input.slice(0, 80), steers: r.steers.length }))) +
              ',running:state?.running,queues:state?.queues,paused:state?.queuePaused,outbox:document.querySelector("#outbox")?.innerText,users:[...document.querySelectorAll(".msg.user")].map(e=>e.textContent)})'
          )
        )
      } catch {}
      app.exit(1)
    }
  })
})
