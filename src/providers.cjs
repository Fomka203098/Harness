const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const execute = require('node:util').promisify(execFile)

const endpoints = {
  ocapi: 'https://opencode.ai',
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
}
const names = {
  ocapi: 'OpenCode API',
  openai: 'OpenAI API',
  openrouter: 'OpenRouter',
  opencode: 'OpenCode Desktop',
  codex: 'ChatGPT',
}

function openCodeCatalog(data) {
  const models = []
  for (const [provider, prefix] of [
    ['opencode-go', 'go'],
    ['opencode', 'console'],
  ]) {
    for (const m of Object.values(data?.[provider]?.models ?? {})) {
      if (!valid(m?.id) || m.type !== 'chat' || !m.modalities?.output?.includes('text')) continue
      // Free models require the OpenCode client. Do not send direct requests to them.
      if (m.id.endsWith('-free') || m.id === 'big-pickle') continue
      models.push(prefix + '/' + m.id)
    }
  }
  if (!models.length)
    throw Error(
      'OpenCode принял ключ, но нет доступных чат-моделей API. Проверьте подписку Go или баланс Console. Бесплатные модели доступны через OpenCode Desktop.'
    )
  return models
}
const valid = (id) => typeof id === 'string' && /^[a-zA-Z0-9._:/@+-]{1,200}$/.test(id)
function binary(name, ...paths) {
  return [
    ...paths,
    ...process.env.PATH.split(':')
      .filter(path.isAbsolute)
      .map((p) => path.join(p, name)),
  ].find((file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}
const oc = binary(
  'opencode',
  '/opt/OpenCode/resources/opencode-cli',
  path.join(os.homedir(), '.opencode/bin/opencode')
)
const config = JSON.stringify({
  permission: { '*': 'deny', skill: 'deny' },
  agent: {
    'harness-text': {
      mode: 'primary',
      permission: { '*': 'deny', skill: 'deny' },
      prompt: 'Answer the user with text only. Never call tools. You have no access to the computer.',
    },
  },
})

async function runOpenCode(args, input, signal) {
  if (!oc) throw Error('OpenCode не установлен.')
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-'))
  try {
    const proc = execute(oc, ['--standalone', ...args], {
      cwd,
      timeout: input ? 180000 : 30000,
      signal,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        OPENCODE_CONFIG_CONTENT: config,
        OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
        OPENCODE_DISABLE_AUTOUPDATE: 'true',
      },
    })
    proc.child.stdin.on('error', () => {})
    proc.child.stdin.end(input)
    return (await proc).stdout
  } catch {
    throw Error('OpenCode не ответил. Проверьте вход, выбранную модель и доступный лимит.')
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}

function openLogin() {
  const terminal = binary('ptyxis', '/usr/bin/ptyxis') || binary('x-terminal-emulator')
  if (!terminal || !oc) throw Error('Откройте OpenCode и выберите /connect.')
  const args = terminal.endsWith('ptyxis') ? ['--new-window', '--'] : ['-e']
  return new Promise((resolve, reject) => {
    const child = spawn(terminal, [...args, oc, '--standalone', 'auth', 'login'], {
      detached: true,
      stdio: 'ignore',
    })
    child.once('error', () => reject(Error('Не удалось открыть вход OpenCode.')))
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function request(provider, key, resource, body, signal, session) {
  if (!Object.hasOwn(endpoints, provider)) throw Error('Неизвестный сервис.')
  const limit = AbortSignal.timeout(body ? 150000 : 25000)
  let response
  try {
    response = await fetch(endpoints[provider] + resource, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        ...(provider === 'ocapi' && { 'User-Agent': 'Harness/' + require('../package.json').version }),
        ...(provider === 'ocapi' && session && { 'x-opencode-session': session }),
      },
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
      body: body && JSON.stringify(body),
    })
  } catch {
    throw Error('Нет ответа от ' + names[provider] + '. Проверьте соединение.')
  }
  if (provider === 'ocapi' && !response.ok) {
    throw Error(
      {
        401: 'OpenCode отклонил ключ. Проверьте его или создайте новый в Console.',
        403: body
          ? 'OpenCode не разрешил запрос. Проверьте права ключа и настройки доступа к модели.'
          : 'Ключу OpenCode нужно разрешение Models → Read.',
        402: 'Проверьте подписку Go или баланс OpenCode Console.',
        429: 'Достигнут лимит OpenCode. Повторите запрос позже или выберите другую модель.',
      }[response.status] || 'Ошибка OpenCode (' + response.status + '). Проверьте выбранную модель.'
    )
  }
  if (!response.ok)
    throw Error(
      {
        401: 'Проверьте API-ключ.',
        403: 'Нет доступа к этой модели.',
        402: 'Проверьте баланс.',
        429: 'Лимит запросов исчерпан.',
      }[response.status] || 'Сервис отклонил запрос (' + response.status + '). Проверьте модель.'
    )
  try {
    return await response.json()
  } catch {
    throw Error('Сервис вернул некорректный ответ.')
  }
}

class Providers {
  constructor(library, storage) {
    this.library = library
    this.storage = storage
    this.keys = new Map()
    this.models = { ocapi: [], opencode: [], openai: [], openrouter: [] }
    this.warnings = {}
    this.accounts = []
    this.secure = false
  }
  async unlock() {
    const { storage, library } = this
    this.secure =
      (await storage.isAsyncEncryptionAvailable().catch(() => false)) &&
      storage.getSelectedStorageBackend?.() !== 'basic_text'
    for (const { id, value } of library.all('SELECT * FROM secrets')) {
      try {
        if (!this.secure) throw Error()
        this.keys.set(id, (await storage.decryptStringAsync(Buffer.from(value))).result)
      } catch {
        this.warnings[id] = 'Не удалось открыть хранилище ключей.'
      }
    }
  }
  info() {
    return {
      models: this.models,
      accounts: this.accounts,
      secure: this.secure,
      installed: !!oc,
      connected: [...this.keys.keys()],
      warnings: this.warnings,
    }
  }
  async discover() {
    try {
      const accounts = JSON.parse(await runOpenCode(['auth', 'list', '--format', 'json']))
      this.accounts = accounts.filter((a) => a.connections?.length && valid(a.id)).map((a) => a.id)
      const list = await runOpenCode(['models'])
      this.models.opencode = list
        .split(/\r?\n/)
        .filter((id) => valid(id) && (this.accounts.includes(id.split('/')[0]) || id.startsWith('opencode/')))
      delete this.warnings.opencode
    } catch {
      this.accounts = []
      this.models.opencode = []
      this.warnings.opencode = oc
        ? 'Не удалось получить модели OpenCode Desktop.'
        : 'OpenCode Desktop не установлен.'
    }
  }
  async catalog(id, key) {
    if (id === 'ocapi') return openCodeCatalog(await request(id, key, '/console/api/v1/models'))
    if (id === 'openrouter') await request(id, key, '/key')
    const result = await request(id, key, '/models')
    const models = result.data
      .filter(
        (m) =>
          valid(m.id) &&
          (id === 'openai'
            ? /^(gpt-|o[134])/i.test(m.id) &&
              !/audio|transcri|tts|realtime|image|search|codex|pro($|-)|deep-research/i.test(m.id)
            : !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'))
      )
      .map((m) => m.id)
      .sort()
    if (!models.length) throw Error('Нет доступных текстовых моделей.')
    return models
  }
  async refresh() {
    await Promise.all([
      this.discover(),
      ...[...this.keys].map(async ([id, key]) => {
        try {
          this.models[id] = await this.catalog(id, key)
          delete this.warnings[id]
        } catch (e) {
          this.models[id] = []
          this.warnings[id] = e.message
        }
      }),
    ])
  }
  async change(id, raw) {
    if (!Object.hasOwn(endpoints, id)) throw Error('Неизвестный сервис.')
    if (raw === null) {
      this.library.run('DELETE FROM secrets WHERE id=?', id)
      this.keys.delete(id)
      this.models[id] = []
    } else {
      const key = raw.trim()
      if (!/^[!-~]{12,1024}$/.test(key)) throw Error('Проверьте ключ.')
      if (id !== 'ocapi' && key.startsWith('oc_sk_')) throw Error('Вставьте этот ключ в поле OpenCode API.')
      if (id === 'ocapi' && !key.startsWith('oc_sk_'))
        throw Error('Нужен ключ OpenCode Console с префиксом oc_sk_.')
      const models = await this.catalog(id, key)
      if (this.secure)
        this.library.run(
          'INSERT OR REPLACE INTO secrets VALUES(?,?)',
          id,
          await this.storage.encryptStringAsync(key)
        )
      else this.library.run('DELETE FROM secrets WHERE id=?', id)
      this.keys.set(id, key)
      this.models[id] = models
    }
    delete this.warnings[id]
  }
  resolve(route) {
    const i = route.indexOf(':'),
      id = route.slice(0, i),
      model = route.slice(i + 1)
    if (!Object.hasOwn(this.models, id) || !this.models[id].includes(model))
      throw Error('Подключите сервис или выберите другую модель.')
    return { id, model, label: names[id] + ' · ' + model }
  }
  async answer(route, messages, signal, brief = false, chatId) {
    const { id, model } = this.resolve(route)
    let text
    if (id === 'opencode') {
      const prompt =
        messages.length === 1
          ? messages[0].content
          : 'Продолжи диалог, ответь на последнее сообщение пользователя. История JSON\n' +
            JSON.stringify(messages)
      const out = await runOpenCode(
        [
          'run',
          '--title',
          'Harness',
          '--archived',
          '--format',
          'json',
          '--agent',
          'harness-text',
          '--model',
          model,
        ],
        prompt,
        signal
      )
      const events = out.split('\n').flatMap((line) => {
        try {
          return [JSON.parse(line)]
        } catch {
          return []
        }
      })
      if (events.some((e) => ['error', 'tool_use'].includes(e.type)))
        throw Error('OpenCode не смог ответить в текстовом режиме.')
      text = events
        .filter((e) => e.type === 'text')
        .map((e) => e.part.text)
        .join('')
    } else if (id === 'ocapi') {
      const go = model.startsWith('go/')
      if (!chatId) throw Error('Выберите чат для OpenCode.')
      const data = await request(
        id,
        this.keys.get(id),
        go ? '/inference/go/openai/v1/chat/completions' : '/inference/openai/v1/chat/completions',
        {
          model: model.slice(model.indexOf('/') + 1),
          messages,
          max_tokens: brief ? 768 : 4096,
          stream: false,
        },
        signal,
        brief ? chatId + '-helper' : chatId
      )
      text = data.choices?.[0]?.message?.content
    } else {
      const data = await request(
        id,
        this.keys.get(id),
        '/chat/completions',
        { model, messages, max_completion_tokens: brief ? 768 : 4096 },
        signal
      )
      text = data.choices?.[0]?.message?.content
    }
    if (typeof text !== 'string' || !text.trim())
      throw Error('Нет текста в ответе. Попробуйте другую модель.')
    return text.trim().slice(0, brief ? 4000 : 100000)
  }
}
module.exports = { Providers, binary, openLogin, names }
