const { app, dialog } = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
fs.mkdirSync('work', { recursive: true })
fs.mkdirSync('outputs', { recursive: true })
const temp = fs.mkdtempSync(path.resolve('work/selection-ui-'))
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
const answer =
  'Первая фраза: «квантовая запутанность» связывает частицы.\n\nВторая фраза: «энтропия Шеннона» измеряет неопределённость.'
const runs = []
Codex.prototype.run = async function (options) {
  runs.push({ input: options.messages.at(-1)?.content || '' })
  options.notify({ type: 'step_start', step: 1 })
  options.notify({ type: 'content_delta', text: answer })
  await sleep(25)
  return answer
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
    const select = (selector, index, needle) =>
      js(`(()=>{
        const roots=[...document.querySelectorAll(${JSON.stringify(selector)})];
        const root=roots[${index}] || roots.at(-1);
        if(!root) return false;
        const walker=document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while((node=walker.nextNode())){
          const i=node.textContent.indexOf(${JSON.stringify(needle)});
          if(i<0) continue;
          const range=document.createRange();
          range.setStart(node,i); range.setEnd(node,i+${needle.length});
          const sel=getSelection(); sel.removeAllRanges(); sel.addRange(range);
          document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
          return true;
        }
        return false;
      })()`)
    const shot = async (name) => {
      const image = await win.webContents.capturePage()
      fs.writeFileSync(path.join('outputs', name), image.toPNG())
    }
    try {
      await wait('!!state && state.account.loggedIn')
      await send('Расскажи')
      await until(() => runs.length === 1)
      await wait('!state.running.length')
      await wait(`[...document.querySelectorAll('.msg.assistant')].length===1 && document.querySelector('.msg.assistant .stream-text,.msg.assistant p')`)
      await sleep(120)
      assert.match(await js("[...document.querySelectorAll('.msg.assistant')][0].textContent"), /квантовая запутанность/)

      // 1. Selecting a phrase inside an AI answer shows the floating toolbar.
      assert.equal(await select('.msg.assistant', 0, 'квантовая запутанность'), true)
      await wait("!document.querySelector('#selectAsk').hidden")
      assert.equal(await js("document.querySelectorAll('#selectAsk button').length"), 3)
      assert.equal(await js('pendingSelection.text'), 'квантовая запутанность')
      assert.equal(await js('pendingSelection.source'), 'assistant')
      const box = await js(`(()=>{
        const r=document.querySelector('#selectAsk').getBoundingClientRect();
        return {left:r.left,top:r.top,right:r.right,bottom:r.bottom};
      })()`)
      assert.ok(box.left >= 0 && box.top >= 0 && box.right <= 1280 && box.bottom <= 900)
      await shot('Selection.png')

      // 2. "Спросить" attaches the quote to the composer and focuses it.
      await js("document.querySelector('#selectAsk [data-quote=ask]').click()")
      await wait("!document.querySelector('#quote').hidden")
      assert.equal(await js("document.querySelector('#selectAsk').hidden"), true)
      assert.equal(await js("document.querySelector('.quote-text').textContent"), 'квантовая запутанность')
      assert.equal(
        await js("document.querySelector('.quote-label').textContent"),
        'Фрагмент из ответа ИИ'
      )
      assert.equal(await js('promptBox.placeholder'), 'Спросите о фрагменте…')
      assert.equal(await js('document.activeElement===promptBox'), true)
      assert.equal(await js("document.querySelector('#send').disabled"), false)
      await shot('Selection-quote.png')

      // 3. The question is sent together with a clearly marked quote, and the
      // user's bubble renders it as a quote instead of raw Markdown.
      await send('Что это значит?')
      await until(() => runs.length === 2)
      await wait('!state.running.length')
      const sent = runs[1].input
      assert.match(sent, /^> Фрагмент из ответа ИИ:\n> квантовая запутанность\n\nЧто это значит\?$/)
      assert.equal(await js("document.querySelector('#quote').hidden"), true)
      const bubble = await js(`(()=>{
        const row=[...document.querySelectorAll('.msg.user')].at(-1);
        return {
          quote: row.querySelector('.msg-quote-text')?.textContent||'',
          label: row.querySelector('.msg-quote-head')?.textContent||'',
          text: row.querySelector('.msg-text')?.textContent||'',
          raw: row.textContent.includes('> ')
        };
      })()`)
      assert.equal(bubble.quote, 'квантовая запутанность')
      assert.match(bubble.label, /Фрагмент из ответа ИИ/)
      assert.equal(bubble.text, 'Что это значит?')
      assert.equal(bubble.raw, false)

      // 4. The quoted message keeps its look after re-rendering the history.
      await js('renderMessages(true)')
      await wait("!!document.querySelector('.msg.user .msg-quote-text')")
      assert.equal(
        await js("[...document.querySelectorAll('.msg.user .msg-quote-text')].at(-1).textContent"),
        'квантовая запутанность'
      )

      // 5. Quick action "Объяснить" sends the phrase with a preset question.
      await sleep(80)
      assert.equal(await select('.msg.assistant', 0, 'энтропия Шеннона'), true)
      await wait("!document.querySelector('#selectAsk').hidden")
      await js("document.querySelector('#selectAsk [data-quote=explain]').click()")
      await until(() => runs.length === 3)
      await wait('!state.running.length')
      assert.match(runs[2].input, /^> Фрагмент из ответа ИИ:\n> энтропия Шеннона\n\nОбъясни этот фрагмент простыми словами\.$/)
      assert.equal(await js("document.querySelector('#quote').hidden"), true)

      // 6. Selecting inside the user's own message quotes it as the user's text.
      await sleep(80)
      assert.equal(await select('.msg.user .msg-text', 1, 'Что это значит?'), true)
      await wait("!document.querySelector('#selectAsk').hidden")
      assert.equal(await js('pendingSelection.source'), 'user')
      await js("document.querySelector('#selectAsk [data-quote=ask]').click()")
      await wait("!document.querySelector('#quote').hidden")
      assert.equal(
        await js("document.querySelector('.quote-label').textContent"),
        'Фрагмент из вашего сообщения'
      )
      // Removing the quote hides the card and disables sending an empty message.
      await js("document.querySelector('.quote-remove').click()")
      assert.equal(await js("document.querySelector('#quote').hidden"), true)
      assert.equal(await js("document.querySelector('#send').disabled"), true)

      // 7. Text outside chat messages does not trigger the toolbar.
      await js(`(()=>{
        const node=document.querySelector('#crumb strong').firstChild;
        const range=document.createRange(); range.selectNodeContents(node);
        const sel=getSelection(); sel.removeAllRanges(); sel.addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
      })()`)
      await sleep(120)
      assert.equal(await js("document.querySelector('#selectAsk').hidden"), true)
      console.log('Selection ask UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      app.exit(1)
    }
  })
})
