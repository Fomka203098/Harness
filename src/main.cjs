const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, nativeImage } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const { Library } = require('./library.cjs')
const { Providers, openLogin } = require('./providers.cjs')
const { Codex } = require('./codex.cjs')

const page = pathToFileURL(path.join(__dirname, 'index.html')).href
let win, library, providers, codex, task, workspace, refreshing
let account = { loggedIn: false, models: [] }
const grants = new Set()
const send = (data) => {
  if (win && !win.isDestroyed()) win.webContents.send('update', data)
}
const info = () => ({ account, providers: providers.info(), busy: task?.id, full: [...grants], workspace })
const state = () => ({ ...library.list(), ...info() })
async function refreshAccount() {
  try {
    account = await codex.account()
  } catch {
    account = { loggedIn: false, models: [], error: 'Не удалось запустить Codex.' }
  }
  send({ info: info() })
}
async function refresh() {
  if (!refreshing)
    refreshing = Promise.all([refreshAccount(), providers.refresh()]).finally(() => {
      refreshing = null
      send({ info: info() })
    })
  await refreshing
  return info()
}
async function confirm(message, detail) {
  const res = await dialog.showMessageBox(win, {
    type: 'warning',
    message,
    detail,
    buttons: ['Отмена', 'Разрешить'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  })
  return res.response === 1
}
function title(value) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Введите название.')
  return value.trim().slice(0, 100)
}

async function run(id, text) {
  const chat = library.chat(id)
  if (typeof text !== 'string' || !text.trim() || text.length > 30000)
    throw Error('Введите сообщение до 30 000 символов.')
  const local = chat.route.startsWith('codex:')
  const model = chat.route.slice(6)
  if (local && !account.loggedIn) throw Error('Войдите в ChatGPT в настройках подключений.')
  if (local && model && !account.models.some((m) => m.id === model))
    throw Error('Выберите доступную модель ChatGPT.')
  const label = local ? 'ChatGPT · ' + (model || 'Codex') : providers.resolve(chat.route).label
  const cwd = chat.project ? library.project(chat.project).folder : workspace
  if (local && !fs.existsSync(cwd)) throw Error('Папка проекта недоступна.')
  const control = new AbortController(),
    signal = control.signal
  const helper =
    local && chat.helper
      ? {
          ...providers.resolve(chat.helper),
          ask: (q) => providers.answer(chat.helper, [{ role: 'user', content: q }], signal, true, id),
        }
      : null
  library.append(id, 'user', text)
  task = { id, control }
  const notify = (data) => send({ id, ...data })
  notify({ started: true, info: info() })
  try {
    const messages = library.context(id)
    const result = local
      ? await codex.run({
          cwd,
          model,
          messages,
          signal,
          notify,
          confirm,
          helper,
          full: grants.has(id),
          search: chat.memory ? (q) => library.search(id, q) : null,
        })
      : await providers.answer(chat.route, messages, signal, false, id)
    signal.throwIfAborted()
    library.append(id, 'assistant', result, label)
  } catch (e) {
    library.append(id, 'error', signal.aborted ? 'Остановлено.' : e.message.slice(0, 1000))
  } finally {
    task = null
    notify({ done: true, info: info() })
  }
}

async function handle(action, p = {}) {
  const { id } = p
  if (action === 'state') return state()
  if (action === 'messages') return library.messages(id)
  if (action === 'stop') {
    if (task?.id === id) task.control.abort()
    return
  }
  if (action === 'openFolder') {
    const err = await shell.openPath(id ? library.project(id).folder : workspace)
    if (err) throw Error('Не удалось открыть папку.')
    return
  }
  if (task) throw Error('Дождитесь ответа или остановите выполнение.')
  switch (action) {
    case 'refresh':
      return refresh()
    case 'login':
      return shell.openExternal(await codex.login())
    case 'openCode':
      return openLogin()
    case 'key':
      await refreshing
      await providers.change(p.provider, p.key)
      return info()
    case 'pick': {
      const result = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      if (!result.canceled) return result.filePaths[0]
      return
    }
    case 'project': {
      const name = title(p.title)
      const folder = p.folder ? fs.realpathSync(p.folder) : fs.mkdtempSync(path.join(workspace, 'project-'))
      if (!fs.statSync(folder).isDirectory()) throw Error('Выберите папку.')
      return library.createProject(name, folder)
    }
    case 'chat':
      return library.createChat(p.project)
    case 'delete': {
      const row = p.project ? library.project(id) : library.chat(id)
      if (
        await confirm(
          'Удалить «' + row.title + '»?',
          p.project
            ? 'Чаты проекта будут удалены из Harness. Файлы в папке останутся.'
            : 'История этого чата будет удалена из Harness.'
        )
      ) {
        library.run(p.project ? 'DELETE FROM projects WHERE id=?' : 'DELETE FROM chats WHERE id=?', id)
        grants.delete(id)
        return true
      }
      return false
    }
    case 'rename':
      return library.run(
        p.project ? 'UPDATE projects SET title=? WHERE id=?' : 'UPDATE chats SET title=? WHERE id=?',
        title(p.title),
        id
      )
    case 'move': {
      library.run('UPDATE chats SET project=? WHERE id=?', p.project || null, id)
      grants.delete(id)
      return
    }
    case 'access': {
      const chat = library.chat(id)
      if (!p.full) grants.delete(id)
      else if (
        chat.route.startsWith('codex:') &&
        (await confirm(
          'Полный доступ для «' + chat.title + '»?',
          'Codex сможет выполнять команды, менять и удалять файлы за пределами проекта и обращаться к сети без подтверждения. Доступ действует только для этого чата до закрытия Harness.'
        ))
      )
        grants.add(id)
      return info()
    }
    case 'memory':
      return library.run('UPDATE chats SET memory=? WHERE id=?', p.enabled ? 1 : 0, id)
    case 'model': {
      const chat = library.chat(id)
      const route = p.route
      if (p.helper) {
        if (!chat.route.startsWith('codex:')) throw Error('Помощник доступен в чате ChatGPT.')
        if (route) providers.resolve(route)
        library.run('UPDATE chats SET helper=? WHERE id=?', route, id)
      } else {
        const local = route.startsWith('codex:')
        if (!local) {
          const { label } = providers.resolve(route)
          if (
            library.messages(id).length &&
            !(await confirm(
              'Переключить чат на ' + label + '?',
              'Со следующего запроса сервис получит до 20 последних сообщений этого чата. Возможна отдельная оплата.'
            ))
          )
            return
          grants.delete(id)
        } else if (route !== 'codex:' && !account.models.some((m) => m.id === route.slice(6)))
          throw Error('Модель недоступна.')
        library.run('UPDATE chats SET route=?,helper=? WHERE id=?', route, local ? chat.helper : '', id)
      }
      return
    }
    case 'import': {
      const result = await dialog.showOpenDialog(win, {
        title: 'Экспорт ChatGPT',
        filters: [{ name: 'История ChatGPT', extensions: ['zip', 'json'] }],
        properties: ['openFile'],
      })
      if (!result.canceled) {
        try {
          return library.import(result.filePaths[0], p.project)
        } catch {
          throw Error('Не удалось прочитать экспорт. Выберите conversations.json или ZIP с историей ChatGPT.')
        }
      }
      return
    }
    case 'send':
      return run(id, p.text)
    default:
      throw Error('Неизвестное действие.')
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1230,
    height: 805,
    minWidth: 790,
    minHeight: 550,
    show: false,
    backgroundColor: '#171717',
    title: 'Harness',
    icon: nativeImage.createFromPath(path.join(__dirname, 'icon.png')),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.setMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_w, _p, cb) => cb(false))
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => {
    task?.control.abort()
    grants.clear()
  })
  win.loadURL(page)
}
async function boot() {
  await app.whenReady()
  const data = app.getPath('userData')
  workspace = path.join(app.getPath('documents'), 'Harness')
  fs.mkdirSync(workspace, { recursive: true, mode: 0o700 })
  fs.chmodSync(data, 0o700)
  library = new Library(path.join(data, 'library.sqlite'))
  providers = new Providers(library, safeStorage)
  await providers.unlock()
  codex = new Codex(workspace, refreshAccount)
  ipcMain.handle('action', async (event, action, args) => {
    if (event.sender !== win.webContents || event.senderFrame.url !== page) throw Error('Доступ запрещён.')
    try {
      return { ok: true, value: await handle(action, args) }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })
  createWindow()
  refresh().catch(() => {})
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      win.restore()
      win.show()
      win.focus()
    }
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => {
    task?.control.abort()
    codex?.close()
  })
  boot().catch((e) => {
    dialog.showErrorBox('Harness', e.message)
    app.quit()
  })
}
