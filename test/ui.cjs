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
  console.error(error)
  app.exit(1)
}
dialog.showMessageBox = async (_win, options) => ({
  response: options.message.startsWith('Полный доступ для') ? 1 : 0,
})
global.fetch = async (url, params) => {
  if (url === 'https://opencode.ai/console/api/v1/models')
    return Response.json({
      'opencode-go': {
        models: { fixture: { id: 'fixture', type: 'chat', modalities: { output: ['text'] } } },
      },
    })
  if (url === 'https://api.openai.com/v1/models') return Response.json({ data: [{ id: 'gpt-fixture' }] })
  if (url === 'https://api.openai.com/v1/chat/completions') {
    assert.equal(JSON.parse(params.body).messages.at(-1).content, 'Привет')
    return Response.json({ choices: [{ message: { content: '**Проверка** прошла успешно.' } }] })
  }
  throw Error('Unexpected request')
}
require('../src/main.cjs')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
app.on('browser-window-created', (_, win) => {
  win.webContents.on('console-message', (d) => {
    if (d.level === 'error' || d.level === 'warning') console.error(d.message)
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code)
    const wait = async (code) => {
      for (let i = 0; i < 200; i++) {
        if (await js(code)) return
        await sleep(100)
      }
      throw Error(code)
    }
    const click = async (q) => {
      await wait('!!document.querySelector(' + JSON.stringify(q) + ')')
      await js('document.querySelector(' + JSON.stringify(q) + ').click()')
      await sleep(120)
    }
    async function shot(name) {
      await sleep(250)
      fs.writeFileSync('outputs/' + name + '.png', (await win.webContents.capturePage()).toPNG())
    }
    try {
      await wait('state?.account.loggedIn && state.providers.models.opencode.length>0')
      await shot('Harness')
      await click('[data-act=project]')
      await js('document.querySelector("#name").value="Разработка приложения"')
      await click('[data-act=create]')
      await wait('!!project')
      await click('#rights')
      await click('[data-act=full]')
      await wait('state.full.includes(current)')
      await click('#helper')
      await wait('!!document.querySelector("[data-act=setHelper][data-id^=opencode]")')
      await click('[data-act=setHelper][data-id^=opencode]')
      await wait('!!chat().helper')
      await click('#memory')
      await click('[data-act=isolate]')
      await wait('!chat().memory')
      await click('[data-act=newHere]')
      await wait('!current')
      await click('#model')
      await shot('Models')
      await click('[data-act=setModel][data-id^=opencode]')
      await wait('!isLocal()')
      assert.equal(await js('state.full.includes(current)'), false)
      await click('#account')
      await shot('Connections')
      await click('[data-act=ocModels]')
      await wait('!!document.querySelector(\'[data-act=setModel][data-id^="opencode:opencode-go/"]\')')
      await click('dialog [data-act=settings]')
      await js('document.querySelector("#ocapi").value="oc_sk_fixture_for_tests"')
      await click('[data-act=key][data-id=ocapi]')
      await wait("state.providers.connected.includes('ocapi')")
      await click('[data-act=apiModels]')
      await click('[data-id="ocapi:go/fixture"]')
      await wait("chat().route==='ocapi:go/fixture'")
      await click('#account')
      await js('document.querySelector("#openai").value="test-fixture-123456789"')
      await click('[data-act=key][data-id=openai]')
      await wait("state.providers.connected.includes('openai')")
      await click('dialog [data-act=close]')
      await click('#model')
      await click('[data-id="openai:gpt-fixture"]')
      await wait("chat().route==='openai:gpt-fixture'")
      await js(
        "document.querySelector('#prompt').value='Привет';document.querySelector('#prompt').dispatchEvent(new Event('input'))"
      )
      await click('#send')
      await wait("document.querySelector('.msg.assistant strong')?.textContent==='Проверка'")
      await shot('Reply')
      await click('[data-act=toggle]')
      await click('[data-act=toggle]')
      await wait('!!current')
      await shot('Project')
      console.log('OK · ChatGPT, OpenCode, projects, chat permissions, memory and model selection')
      win.close()
    } catch (e) {
      console.error(e)
      await shot('Failure')
      app.exit(1)
    }
  })
})
