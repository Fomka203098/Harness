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
const png = fs.readFileSync('src/icon.png')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let receivedImage
Codex.prototype.run = async function (options) {
  receivedImage = options.images?.[0]
  assert.ok(receivedImage && fs.existsSync(receivedImage))
  const notify = options.notify
  notify({ type: 'step_start', step: 1 })
  notify({ type: 'reasoning_delta', text: 'Нужно посмотреть снимок интерфейса, чтобы понять расположение кнопок.' })
  await sleep(550)
  notify({ type: 'tool_call_start', index: 7, name: 'read' })
  notify({
    type: 'tool_running',
    index: 7,
    activity: { label: 'Просмотр', target: '/project/outputs/Queue.png', detail: '/project' },
  })
  await sleep(450)
  notify({
    type: 'tool_result',
    index: 7,
    activity: { label: 'Просмотр', target: '/project/outputs/Queue.png' },
    text: 'Изображений: 1 · Queue.png',
    images: [{ name: 'Queue.png', mime: 'image/png', bytes: png }],
    duration: 450,
  })
  await sleep(450)
  notify({ type: 'content_delta', text: 'На снимке видно окно очереди.' })
  await sleep(250)
  return 'На снимке видно окно очереди.'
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
    const wait = async (code, timeout = 7000) => {
      const end = Date.now() + timeout
      while (Date.now() < end) {
        if (await js(code)) return
        await sleep(25)
      }
      throw Error('wait failed: ' + code)
    }
    const shot = async (name) => {
      await sleep(80)
      fs.writeFileSync('outputs/' + name + '.png', (await win.webContents.capturePage()).toPNG())
    }
    try {
      await wait('!!state && state.account.loggedIn')
      await js(`(()=>{
        const data=new DataTransfer()
        data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(png.toString('base64'))}),x=>x.charCodeAt(0))],'photo.png',{type:'image/png'}))
        promptBox.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true}))
      })()`)
      await wait("!!document.querySelector('#attachments img')")
      assert.equal(await js("document.querySelector('#attachments button').className"), 'attachment-remove')
      assert.equal(await js("!!document.querySelector('.attachment-preview')"), true)
      await js("document.querySelector('.attachment-preview').click()")
      await wait('!document.querySelector("#viewer").hidden')
      assert.match(await js("document.querySelector('#viewerImage').src"), /^blob:/)
      assert.equal(await js("document.querySelector('#viewerCaption').textContent"), 'photo.png')
      await shot('Image-viewer')
      await js("document.querySelector('.viewer-bar button').click()")
      await wait('document.querySelector("#viewer").hidden')

      await js("promptBox.value='Посмотри скриншот';promptBox.dispatchEvent(new Event('input'));document.querySelector('#send').click()")
      await wait("state.running.includes(current) && !!document.querySelector('.msg.user .msg-images img')")
      await wait("document.querySelector('.msg.user .msg-images img').complete && document.querySelector('.msg.user .msg-images img').naturalWidth>0")
      assert.match(receivedImage, /photo\.png$/)
      await js("document.querySelector('.msg.user .msg-image').click()")
      await wait('!document.querySelector("#viewer").hidden')
      await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
      await wait('document.querySelector("#viewer").hidden')

      await wait("document.querySelector('.status.working .status-detail')?.textContent.includes('Нужно посмотреть')")
      await wait("document.querySelector('.reasoning summary')?.textContent.includes('Нужно посмотреть')")
      await wait("document.querySelector('.status.working .status-text')?.textContent.includes('Просмотр')")
      await wait("document.querySelector('.status.working .status-detail')?.textContent.includes('Queue.png')")
      await wait("!!document.querySelector('.tool-card .tool-images img')")
      await wait("document.querySelector('.tool-card .tool-images img').complete && document.querySelector('.tool-card .tool-images img').naturalWidth>0")
      assert.equal(await js("document.querySelector('.tool-card summary').dataset.label"), 'Просмотр')
      assert.equal(await js("document.querySelector('.tool-card summary').dataset.target"), '/project/outputs/Queue.png')
      assert.match(await js("document.querySelector('.reasoning summary').textContent"), /^Размышления: Нужно посмотреть/)
      assert.match(await js("document.querySelector('.step-label').textContent"), /Просмотр:/)
      await js("document.querySelector('.tool-image').click()")
      await wait('!document.querySelector("#viewer").hidden')
      assert.equal(await js("document.querySelector('#viewerCaption').textContent"), 'Queue.png')
      await shot('Image-tool-viewer')
      await js("document.querySelector('.viewer-bar button').click()")
      await wait('document.querySelector("#viewer").hidden')

      await wait("!state.running.length && [...document.querySelectorAll('.msg.assistant')].some(e=>e.textContent.includes('На снимке видно окно очереди.'))")
      assert.equal(fs.existsSync(receivedImage), false, 'temporary Codex image file is cleaned up')

      await js(`(async()=>{
        for (const url of imageUrls.values()) URL.revokeObjectURL(url)
        imageUrls.clear()
        await renderMessages(true)
      })()`)
      await wait("!!document.querySelector('.msg.user .msg-images img') && !!document.querySelector('.tool-card .tool-images img')")
      await wait("[...document.querySelectorAll('.msg.user .msg-images img, .tool-card .tool-images img')].every(i=>i.src.startsWith('blob:') && i.complete && i.naturalWidth>0)")
      assert.match(await js("document.querySelector('.msg.user .msg-images img').src"), /^blob:/)
      await js("document.querySelector('.tool-image').click()")
      await wait('!document.querySelector("#viewer").hidden')
      await js("document.querySelector('.viewer-bar button').click()")
      await shot('Images')
      console.log('Images UI passed')
      app.exit(0)
    } catch (e) {
      console.error(e)
      try {
        console.error(await js("JSON.stringify({current,running:state?.running,viewer:document.querySelector('#viewer')?.hidden,messages:document.querySelector('#messages')?.innerText,html:document.querySelector('#messages')?.innerHTML.slice(0,1500)})"))
        await shot('Images-failure')
      } catch {}
      app.exit(1)
    }
  })
})
