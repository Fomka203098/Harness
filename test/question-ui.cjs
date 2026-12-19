const { app, dialog } = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
fs.mkdirSync('work', { recursive: true })
const temp = fs.mkdtempSync(path.resolve('work/question-ui-'))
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
let askResolved
Codex.prototype.run = async function (options) {
  const input = options.messages.at(-1)?.content || ''
  const record = { input, steers: [], asked: '', askAvailable: typeof options.ask === 'function' }
  runs.push(record)
  if (input === 'Первая') {
    const result = Promise.withResolvers()
    options.signal.addEventListener(
      'abort',
      () => result.reject(options.signal.reason || Error('Остановлено.')),
      { once: true }
    )
    options.notify({ type: 'step_start', step: 1 })
    options.notify({ type: 'content_delta', text: 'До перебивания.' })
    options.onSteer(async (note) => {
      record.steers.push(note)
      options.notify({ type: 'content_delta', text: 'После перебивания.' })
      result.resolve('Итог после уточнения')
    })
    return result.promise
  }
  if (input === 'Вопрос') {
    options.notify({ type: 'step_start', step: 1 })
    options.notify({ type: 'content_delta', text: 'Нужно уточнить.' })
    const answer = await options.ask('Какой вариант выбрать?')
    record.asked = answer
    askResolved = answer
    options.notify({ type: 'step_start', step: 2 })
    options.notify({ type: 'content_delta', text: 'Ответ: ' + answer })
    return 'Готово: ' + answer
  }
  return 'Готово'
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
require('../src/main.cjs')
setTimeout(() => {
  console.error('timeout')
  app.exit(2)
}, 45000)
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
    const send = async (text) => {
      await prompt(text)
      await js("document.querySelector('#send').click()")
      await sleep(50)
    }
    const order = () =>
      js(`(()=>{
        const steer=document.querySelector('.run-steer');
        const steps=[...document.querySelectorAll('.run-step .stream-text')].map(e=>({
          text:e.textContent,
          after: !!(steer.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)
        }));
        const ans=[...document.querySelectorAll('.msg.assistant')].at(-1);
        return {
          steerText: steer?.textContent||'',
          steps,
          assistant: ans?.textContent||'',
          assistantAfter: !!(steer.compareDocumentPosition(ans) & Node.DOCUMENT_POSITION_FOLLOWING),
          users: document.querySelectorAll('.msg.user').length,
          lastClass: document.querySelector('#messages').lastElementChild?.className||''
        }
      })()`)
    try {
      await wait('!!state && state.account.loggedIn')
      // 1. A message sent while the model works stays above the continuation.
      await send('Первая')
      await until(() => runs.length === 1)
      await wait("document.querySelector('.run-step .stream-text')?.textContent.includes('До перебивания.')")
      await send('Уточнение')
      await until(() => runs[0].steers.length === 1)
      assert.match(runs[0].steers[0], /Уточнение/)
      await wait("!state.running.length")
      await sleep(100)
      let view = await order()
      assert.equal(view.steerText, 'Уточнение')
      assert.equal(view.steps.length, 1)
      assert.equal(view.steps[0].text, 'До перебивания.')
      assert.equal(view.steps[0].after, false)
      assert.match(view.assistant, /^Итог после уточнения/)
      assert.equal(view.assistantAfter, true)
      assert.equal(view.users, 2)
      assert.match(view.lastClass, /assistant/)
      await js('renderMessages(true)')
      await wait("!!document.querySelector('.run-steer')")
      view = await order()
      assert.equal(view.steerText, 'Уточнение')
      assert.equal(view.steps[0].after, false)
      assert.equal(view.assistantAfter, true)
      assert.equal(view.users, 2)

      // 2. The model asks a question mid-task, waits, and continues after the reply.
      await js("document.querySelector('[data-act=newHere]').click()")
      await wait('current===null')
      await sleep(80)
      await send('Вопрос')
      await until(() => runs.length === 2 && runs[1].askAvailable)
      await wait("!!document.querySelector('.run-question')")
      assert.equal(
        await js("document.querySelector('.run-question-text').textContent"),
        'Какой вариант выбрать?'
      )
      assert.ok(await js("!!state.questions[current]"))
      assert.equal(await js('promptBox.placeholder'), 'Ответьте на вопрос модели…')
      assert.ok(await js("document.querySelector('.run .status-text')?.textContent.includes('Ждёт вашего ответа')"))
      await send('Второй')
      await until(() => askResolved === 'Второй')
      await wait('!state.running.length')
      await sleep(100)
      assert.equal(runs.length, 2)
      assert.equal(runs[1].asked, 'Второй')
      const layout = await js(`(()=>{
        const q=document.querySelector('.run-question');
        const steer=document.querySelector('.run-steer');
        const ans=[...document.querySelectorAll('.msg.assistant')].at(-1);
        const follows=(a,b)=>!!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        return {
          question:q?.textContent||'',
          steer:steer?.textContent||'',
          answer:ans?.textContent||'',
          questionBeforeSteer: follows(q,steer),
          steerBeforeAnswer: follows(steer,ans),
          questions: state.questions||{}
        };
      })()`)
      assert.match(layout.question, /Какой вариант выбрать\?/)
      assert.equal(layout.steer, 'Второй')
      assert.match(layout.answer, /^Готово: Второй/)
      assert.equal(layout.questionBeforeSteer, true)
      assert.equal(layout.steerBeforeAnswer, true)
      assert.equal(Object.keys(layout.questions).length, 0)
      await js('renderMessages(true)')
      await wait("!!document.querySelector('.run-question')")
      assert.equal(await js("document.querySelector('.run-steer').textContent"), 'Второй')
      assert.equal(await js("document.querySelectorAll('.msg.user').length"), 2)
      console.log('Steer ordering and interactive question UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      app.exit(1)
    }
  })
})
