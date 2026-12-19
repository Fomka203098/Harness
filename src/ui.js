const $ = (q) => document.querySelector(q)
const call = window.harness.call
const dialog = $('dialog'),
  menu = $('#menu'),
  panel = $('#panel'),
  promptBox = $('#prompt'),
  viewer = $('#viewer'),
  viewerImage = $('#viewerImage'),
  viewerCaption = $('#viewerCaption')
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
const iconCache = new Map()
const icon = (name) => {
  let svg = iconCache.get(name)
  if (svg) return svg
  const key = String(name)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
  const data = lucide.icons?.[key]
  if (!data) {
    console.warn('Неизвестная иконка:', name)
    svg = ''
  } else {
    const node = lucide.createElement(data)
    node.setAttribute('class', 'lucide lucide-' + name)
    svg = node.outerHTML
  }
  iconCache.set(name, svg)
  return svg
}
lucide.createIcons()
const icons = () => {}
const label = (s, h = '') => '<span>' + esc(s) + (h ? '<small>' + esc(h) + '</small>' : '') + '</span>'
const button = (act, i, s, id = '', hint = '') =>
  '<button data-act="' +
  act +
  '" data-id="' +
  esc(id) +
  '">' +
  (i ? icon(i) : '') +
  label(s, hint) +
  '</button>'
const badge = (name) => '<span class="badge">' + esc(name[0]?.toUpperCase() || 'H') + '</span>'
const glyphs = [
  '10001 10001 10001 11111 10001 10001 10001',
  '00000 00000 11111 00001 11111 10001 11111',
  '00000 00000 11111 10001 10000 10000 10000',
  '00000 00000 11111 10001 10001 10001 10001',
  '00000 00000 11111 10001 11111 10000 11111',
  '00000 00000 11111 10000 11111 00001 11111',
]
let pixels = ''
for (const [x, g] of [...glyphs, glyphs[5]].entries())
  g.split(' ').forEach((row, y) =>
    [...row].forEach((p, i) => {
      if (p === '1') pixels += '<rect x="' + (x * 6 + i) + '" y="' + y + '" width="1.02" height="1.02"/>'
    })
  )
$('#mark').innerHTML = '<svg viewBox="0 0 41 7" shape-rendering="crispEdges">' + pixels + '</svg>'
const names = {
  ocapi: 'OpenCode API',
  openai: 'OpenAI API',
  openrouter: 'OpenRouter',
  opencode: 'OpenCode Desktop',
  codex: 'ChatGPT',
}
function providerLabel(provider, model) {
  if (provider === 'ocapi')
    return model.startsWith('go/') ? 'OpenCode Go · API' : 'OpenCode Console · оплата с баланса'
  if (provider === 'opencode' && model.startsWith('opencode-go/')) return 'OpenCode Go · Desktop'
  return names[provider]
}
function displayModel(provider, model) {
  if (provider === 'ocapi' || (provider === 'opencode' && model.startsWith('opencode-go/')))
    return model.slice(model.indexOf('/') + 1)
  return model
}
let sending = false
let state,
  current = null,
  project = null,
  expanded = new Set(),
  drafts = new Map(),
  actionTarget,
  currentRows = [],
  currentStats = null,
  detailsRevision = 0,
  panelOpen = sessionStorage.getItem('harness.panel') === '1',
  timeout
const liveRuns = new Map()
const imageUrls = new Map()
let imagesChat = null
let clockTimer
const imageKey = (message, seq, slot) => message + '-' + seq + '-' + slot
function storeImage(key, mime, bytes) {
  if (!bytes) return imageUrls.get(key) || ''
  if (!imageUrls.has(key)) {
    const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    imageUrls.set(key, URL.createObjectURL(new Blob([copy], { type: mime || 'image/png' })))
  }
  return imageUrls.get(key)
}
function clearImages() {
  for (const url of imageUrls.values()) URL.revokeObjectURL(url)
  imageUrls.clear()
}
function baseName(value) {
  return String(value || '').split(/[\\/]/).pop() || String(value || '')
}
function openViewer(src, caption = '') {
  if (!src) return
  viewerImage.src = src
  viewerImage.alt = caption
  viewerCaption.textContent = caption || 'Изображение'
  viewerCaption.title = caption || ''
  viewer.hidden = false
}
function closeViewer() {
  viewer.hidden = true
  viewerImage.removeAttribute('src')
  viewerCaption.textContent = ''
}
function clipText(value, max = 110) {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? '…' + text.slice(-(max - 1)).trimStart() : text
}
function thoughtGist(value, max = 92) {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return ''
  const sentence = text.match(/^(.{1,140}?[.!?])(?:\s|$)/)?.[1] || text
  return sentence.length > max ? sentence.slice(0, max - 1).trimEnd() + '…' : sentence
}
function briefTarget(value) {
  const text = String(value || '')
    .split('\n')[0]
    .trim()
  if (!text) return ''
  if (/[\\/]/.test(text) && text.length > 34) {
    const parts = text.split(/[\\/]/).filter(Boolean)
    return '…/' + parts.slice(-2).join('/')
  }
  return text.length > 44 ? text.slice(0, 43) + '…' : text
}
const toolActions = {
  Чтение: 'Чтение файла',
  Просмотр: 'Просмотр изображения',
  Запуск: 'Запуск команды',
  Поиск: 'Поиск',
  Обзор: 'Обзор файлов',
  Правка: 'Правка файла',
  Запись: 'Запись файла',
  'Веб-поиск': 'Поиск в интернете',
  Страница: 'Открытие страницы',
  'Поиск по чатам': 'Поиск по чатам',
  'Вопрос пользователю': 'Ждёт вашего ответа…',
}
const friendlyTools = {
  read: 'Чтение',
  read_file: 'Чтение',
  view_image: 'Просмотр',
  imageView: 'Просмотр',
  bash: 'Команда',
  shell: 'Команда',
  run_shell: 'Команда',
  commandExecution: 'Команда',
  edit: 'Правка',
  write: 'Запись',
  multiedit: 'Правка',
  fileChange: 'Правка',
  apply_patch: 'Правка',
  glob: 'Поиск',
  grep: 'Поиск',
  list: 'Обзор',
  webSearch: 'Поиск в интернете',
  websearch: 'Поиск в интернете',
  webfetch: 'Страница',
  search_chats: 'Поиск по чатам',
  ask_user: 'Вопрос',
  harness_ask_user: 'Вопрос',
  harness_ask: 'Вопрос',
}
const isAskTool = (name) => typeof name === 'string' && /(?:^|[_.:/-])ask_user$/.test(name)
const friendlyTool = (name) =>
  friendlyTools[name] || (isAskTool(name) ? 'Вопрос' : name || 'Инструмент')
const preparingLabels = {
  read: 'Готовит чтение файла…',
  read_file: 'Готовит чтение файла…',
  view_image: 'Готовит просмотр изображения…',
  imageView: 'Готовит просмотр изображения…',
  Просмотр: 'Готовит просмотр изображения…',
  bash: 'Готовит команду…',
  shell: 'Готовит команду…',
  run_shell: 'Готовит команду…',
  commandExecution: 'Готовит команду…',
  Команда: 'Готовит команду…',
  edit: 'Готовит изменение файла…',
  write: 'Готовит запись файла…',
  multiedit: 'Готовит изменение файла…',
  fileChange: 'Готовит изменение файла…',
  apply_patch: 'Готовит изменение файла…',
  'Изменение файлов': 'Готовит изменение файла…',
  glob: 'Готовит поиск по файлам…',
  grep: 'Готовит поиск по файлам…',
  list: 'Готовит обзор файлов…',
  webSearch: 'Готовит запрос в интернет…',
  websearch: 'Готовит запрос в интернет…',
  webfetch: 'Готовит запрос в интернет…',
  search_chats: 'Готовит поиск по чатам…',
  ask_user: 'Готовит вопрос…',
  harness_ask_user: 'Готовит вопрос…',
}
const preparingLabel = (name) =>
  preparingLabels[name] || (isAskTool(name) ? 'Готовит вопрос…' : 'Формирует вызов инструмента…')
const numberFormat = new Intl.NumberFormat('ru')
const rateFormat = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 })
const dateFormat = new Intl.DateTimeFormat('ru', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const fmtNumber = (n) => (n == null ? '—' : numberFormat.format(n))
const fmtRate = (n) => (n == null ? '—' : rateFormat.format(n) + ' ток/с')
const fmtDate = (ms) => (ms ? dateFormat.format(ms) : '—')
const fmtDuration = (ms) => {
  if (!ms) return '—'
  if (ms < 1000) return Math.round(ms) + ' мс'
  if (ms < 60000) return rateFormat.format(ms / 1000) + ' с'
  const seconds = Math.round(ms / 1000)
  return Math.floor(seconds / 60) + ' мин ' + (seconds % 60) + ' с'
}
const fmtCompact = (n) => {
  if (n == null) return '0'
  if (n < 1000) return String(n)
  if (n < 1000000) return rateFormat.format(n / 1000) + ' тыс.'
  return rateFormat.format(n / 1000000) + ' млн'
}
function fmtClock(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
function paintClock(el) {
  el.textContent = fmtClock(Date.now() - Number(el.dataset.since))
}
function syncClocks() {
  const clocks = [...document.querySelectorAll('[data-since]')]
  clocks.forEach(paintClock)
  if (clocks.length && !clockTimer)
    clockTimer = setInterval(() => {
      const currentClocks = [...document.querySelectorAll('[data-since]')]
      if (!currentClocks.length) {
        clearInterval(clockTimer)
        clockTimer = null
        return
      }
      currentClocks.forEach(paintClock)
    }, 1000)
}
function nextRunState(previous, event) {
  const a = event.activity
  const target = a?.target || previous.detail || ''
  switch (event.type) {
    case 'started':
    case 'step_start':
      return { label: 'Думает…', detail: '' }
    case 'reasoning_delta':
      return { label: 'Думает…', detail: clipText(event.thought || event.text, 96) }
    case 'content_delta':
      return { label: 'Печатает…', detail: '' }
    case 'tool_call_start':
      return { label: preparingLabel(event.name), detail: '' }
    case 'tool_call_delta':
      return previous.label?.startsWith('Готовит') || previous.label?.startsWith('Формирует')
        ? previous
        : { label: preparingLabel(event.name), detail: previous.detail || '' }
    case 'tool_running':
      return {
        label: a?.label ? toolActions[a.label] || 'Выполняет: ' + a.label : 'Выполняет инструмент…',
        detail: target,
      }
    case 'tool_result':
      return { label: event.images?.length ? 'Изучает изображение…' : 'Проверяет результат…', detail: target }
    case 'tool_error':
      return { label: 'Исправляет ошибку…', detail: target }
    case 'approval':
      return { label: 'Ждёт подтверждения…', detail: '' }
    case 'approval_end':
      return { label: 'Продолжает…', detail: '' }
    case 'question':
      return { label: 'Ждёт вашего ответа…', detail: clipText(event.question, 96) }
    case 'user_steer':
      return { label: 'Продолжает…', detail: '' }
    case 'notice':
      return { label: event.text || previous.label || 'Работает…', detail: '' }
    case 'done':
      return { label: '', detail: '' }
    case 'stopped':
      return { label: 'Остановлено', detail: '' }
    case 'error':
      return { label: 'Ошибка', detail: '' }
  }
  return null
}
function beginLive(id, message, at) {
  let live = liveRuns.get(id)
  if (!live) {
    const started = state?.runningSince?.[id] || at || Date.now()
    live = { message, seq: 0, started, updated: started, label: 'Думает…', detail: '', thought: '' }
    liveRuns.set(id, live)
  }
  if (message) live.message = message
  return live
}
function syncLive() {
  if (!state) return false
  const running = new Set(state.running || [])
  let changed = false
  for (const id of [...liveRuns.keys()])
    if (!running.has(id)) {
      liveRuns.delete(id)
      changed = true
    }
  for (const id of running) {
    const since = state.runningSince?.[id]
    if (!liveRuns.has(id)) {
      const live = beginLive(id)
      if (since) live.started = since
      changed = true
    } else if (since && liveRuns.get(id).started !== since) {
      liveRuns.get(id).started = since
      changed = true
    }
  }
  return changed
}
function trackLive(id, message, events) {
  const live = beginLive(id, message)
  let changed = false
  for (const event of events || []) {
    if (event.seq != null) {
      if (event.seq <= live.seq) continue
      live.seq = event.seq
    }
    if (event.at) {
      if (!live.started) live.started = event.at
      live.updated = event.at
    }
    if (event.type === 'reasoning_delta') live.thought = ((live.thought || '') + (event.text || '')).slice(-600)
    else if (['started', 'step_start', 'content_delta', 'tool_call_start'].includes(event.type))
      live.thought = ''
    const next = nextRunState(
      live,
      event.type === 'reasoning_delta' ? { ...event, thought: live.thought } : event
    )
    if (!next) continue
    if (next.label !== live.label || next.detail !== live.detail) {
      live.label = next.label
      live.detail = next.detail
      changed = true
    }
  }
  return changed
}
function liveSummary(live) {
  return [live?.label || 'Работает…', live?.detail].filter(Boolean).join(' · ')
}
const chat = () => state.chats.find((c) => c.id === current)
const group = () => state.projects.find((p) => p.id === project)
const draftKey = () => current || project || 'home'
const route = () => chat()?.route || state?.lastModel || 'codex:'
const isLocal = () => route().startsWith('codex:')
function modelName(value) {
  const pos = value.indexOf(':'),
    source = value.slice(0, pos),
    name = value.slice(pos + 1)
  if (source === 'codex') return state.account.models.find((m) => m.id === name)?.name || name || 'ChatGPT'
  return providerLabel(source, name) + ' · ' + displayModel(source, name)
}
function accentInk(hex) {
  const value = String(hex || '').replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(value)) return '#fff'
  const r = parseInt(value.slice(0, 2), 16),
    g = parseInt(value.slice(2, 4), 16),
    b = parseInt(value.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#141414' : '#fff'
}
const appearanceDefaults = {
  theme: 'dark',
  accent: '#6ea8fe',
  fontSize: 14,
  width: 800,
  density: 'normal',
}
function applyAppearance() {
  const a = { ...appearanceDefaults, ...(state?.appearance || {}) }
  const root = document.documentElement
  const accent = /^#[0-9a-f]{6}$/i.test(a.accent || '') ? a.accent : appearanceDefaults.accent
  root.style.setProperty('--accent', accent)
  root.style.setProperty('--accent-ink', accentInk(accent))
  root.style.setProperty('--msg-size', (Number(a.fontSize) || 14) + 'px')
  root.style.setProperty('--feed-width', (Number(a.width) || 800) + 'px')
  document.body.dataset.theme = a.theme || 'dark'
  document.body.dataset.density = a.density || 'normal'
}
function paintSpeed() {
  const box = $('#speed')
  if (!box) return
  const active = state?.running?.includes(current)
  const speed = currentStats?.lastSpeed
  const fresh = currentStats?.latestRun?.speed
  let text, symbol = 'gauge'
  if (active && fresh == null) {
    text = 'Генерация…'
    symbol = 'loader-circle'
  } else if (speed != null) text = fmtRate(speed)
  else text = 'Скорость: —'
  box.classList.toggle('busy', active && fresh == null)
  box.innerHTML = icon(symbol) + '<span>' + esc(text) + '</span>'
  box.title =
    'Скорость генерации: ' +
    (speed != null ? fmtRate(speed) : 'нет данных') +
    '. Средняя по чату: ' +
    (currentStats?.averageSpeed != null ? fmtRate(currentStats.averageSpeed) : '—')
  icons()
}
function paintContextButton() {
  const el = $('#context')
  if (!el) return
  const context = currentStats?.context
  const percent = currentStats?.usagePercent
  const shown = percent == null ? 0 : Math.max(0, Math.min(100, percent))
  const circumference = 40.84
  el.innerHTML =
    '<span class="ring"><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="6.5"></circle><circle class="on" cx="9" cy="9" r="6.5" stroke-dasharray="' +
    ((circumference * shown) / 100).toFixed(1) +
    ' ' +
    circumference +
    '"></circle></svg></span><span class="ctxCount">' +
    esc(fmtCompact(context)) +
    '</span>'
  el.classList.toggle('active', panelOpen)
  el.title =
    context == null
      ? 'Контекст сессии'
      : 'Контекст сессии: ' +
        numberFormat.format(context) +
        ' токенов' +
        (percent != null ? ' · ' + percent + '% лимита' : '')
}
function ctxStat(name, value, hint = '', wide = false) {
  return (
    '<div class="stat' +
    (wide ? ' wide' : '') +
    '"' +
    (hint ? ' title="' + esc(hint) + '"' : '') +
    '><span>' +
    esc(name) +
    '</span><strong>' +
    esc(value) +
    '</strong></div>'
  )
}
function paintPanel() {
  if (!panel || panel.hidden) return
  const c = chat(),
    s = currentStats
  const routeValue = c?.route || 'codex:'
  const pos = routeValue.indexOf(':')
  const source = routeValue.slice(0, pos)
  const modelId = routeValue.slice(pos + 1)
  const provider = providerLabel(source, modelId) || '—'
  const model = displayModel(source, modelId) || 'Codex'
  const grid = s
    ? [
        ctxStat('Сессия', c?.title || 'Новый чат'),
        ctxStat('Сообщения', fmtNumber(s.messages)),
        ctxStat('Провайдер', provider),
        ctxStat('Модель', model),
        ctxStat(
          'Лимит контекста',
          s.limit ? fmtNumber(s.limit) : '—',
          'Известный лимит контекста выбранной модели'
        ),
        ctxStat('Всего токенов', fmtNumber(s.total)),
        ctxStat(
          'Использование',
          s.usagePercent != null ? s.usagePercent + '%' : '—',
          s.context != null ? 'Оценка по последнему шагу: ' + fmtNumber(s.context) + ' токенов' : ''
        ),
        ctxStat('Входные токены', fmtNumber(s.input), 'Включает токены кэша'),
        ctxStat('Выходные токены', fmtNumber(s.output), 'Включает токены рассуждения'),
        ctxStat('Токены рассуждения', fmtNumber(s.reasoning)),
        ctxStat(
          'Токены кеша (чтение/запись)',
          fmtNumber(s.cacheRead) + ' / ' + fmtNumber(s.cacheWrite)
        ),
        ctxStat('Сообщения пользователя', fmtNumber(s.userMessages)),
        ctxStat('Сообщения ассистента', fmtNumber(s.assistantMessages)),
        ctxStat('Сессия создана', fmtDate(s.created || c?.created)),
        ctxStat('Последняя активность', fmtDate(s.updated || c?.updated)),
        ctxStat('Скорость ответа', fmtRate(s.lastSpeed), 'Последний ответ с измеримым временем потока'),
        ctxStat('Средняя скорость', fmtRate(s.averageSpeed), 'Средняя скорость по шагам с измеримым временем'),
        ctxStat('Время генерации', fmtDuration(s.generationMs)),
        ctxStat('Вызовы инструментов', fmtNumber(s.toolCalls)),
        ctxStat('Ошибки', fmtNumber(s.errorMessages)),
        ...(s.folder ? [ctxStat('Папка проекта', s.folder, s.folder, true)] : []),
      ].join('')
    : '<div class="quiet">Загрузка сведений о сессии…</div>'
  const rows = currentRows || []
  const items = rows.length
    ? rows
        .map((m) => {
          const id = 'msg_' + String(m.id).padStart(4, '0')
          return (
            '<details class="ctxMessage"><summary><span class="ctxMsgName"><span class="ctxRole ' +
            esc(m.role) +
            '">' +
            esc(m.role) +
            '</span><span class="ctxSep">•</span><span class="ctxId">' +
            esc(id) +
            '</span></span><time>' +
            esc(fmtDate(m.created)) +
            '</time>' +
            icon('chevrons-up-down') +
            '</summary><pre>' +
            esc(m.text) +
            '</pre></details>'
          )
        })
        .join('')
    : '<div class="quiet">Сообщений пока нет</div>'
  $('#panelBody').innerHTML =
    '<div class="ctxGrid">' +
    grid +
    '</div><div class="ctxMessagesHead"><span>Исходные сообщения</span><button data-act="export" title="Сохранить сессию в JSON">' +
    icon('download') +
    'Экспортировать сессию</button></div><div class="ctxMessages">' +
    items +
    '</div>'
  icons()
}
async function refreshDetails() {
  const revision = ++detailsRevision
  const id = current
  if (!id) {
    currentStats = null
    paintSpeed()
    paintContextButton()
    paintPanel()
    return
  }
  let stats
  try {
    stats = await call('stats', { id })
  } catch (e) {
    console.error('Не удалось получить статистику сессии:', e?.message || e)
    return
  }
  if (revision !== detailsRevision || current !== id) return
  currentStats = stats
  paintSpeed()
  paintContextButton()
  paintPanel()
}
function notice(text) {
  clearTimeout(timeout)
  const el = dialog.open ? $('#notice') : $('#toast')
  el.textContent = text
  el.hidden = false
  timeout = setTimeout(() => {
    el.hidden = true
  }, 5500)
}
function popup(heading, body) {
  dialog.classList.remove('apDialog')
  $('#body').className = ''
  $('#heading').textContent = heading
  $('#body').innerHTML = body + '<div class="notice" id="notice" hidden></div>'
  if (!dialog.open) dialog.showModal()
  icons()
  $('#body input:not([type=password]):not([type=color]):not([type=range])')?.focus()
}
function popover(el, html) {
  const box = el.getBoundingClientRect()
  menu.innerHTML = html
  menu.hidden = false
  icons()
  const x = Math.min(innerWidth - menu.offsetWidth - 12, box.left)
  const y =
    box.bottom + menu.offsetHeight + 12 < innerHeight ? box.bottom + 4 : box.top - menu.offsetHeight - 5
  menu.style.left = Math.max(10, x) + 'px'
  menu.style.top = Math.max(10, y) + 'px'
}
function navrow(act, id, content, active = false, more = '', extra = '') {
  return (
    '<div class="navrow ' +
    (active ? 'active' : '') +
    (extra ? ' ' + extra : '') +
    '"><button data-act="' +
    act +
    '" data-id="' +
    id +
    '">' +
    content +
    '</button>' +
    (more
      ? '<button title="Ещё" class="more" data-act="' +
        more +
        '" data-id="' +
        id +
        '">' +
        icon('ellipsis') +
        '</button>'
      : '') +
    '</div>'
  )
}
function chatRow(c) {
  const running = state.running.includes(c.id)
  if (!running) return navrow('select', c.id, label(c.title), current === c.id, 'chatMenu')
  const live = liveRuns.get(c.id) || beginLive(c.id)
  const summary = liveSummary(live)
  return navrow(
    'select',
    c.id,
    '<span class="run-spinner">' +
      icon('loader-circle') +
      '</span><span class="chat-copy"><span class="chat-title">' +
      esc(c.title) +
      '</span><small class="chat-live" title="' +
      esc(summary) +
      '"><span class="chat-live-text">' +
      esc(summary) +
      '</span><span class="chat-live-time" data-since="' +
      (live.started || Date.now()) +
      '"></span></small></span>',
    current === c.id,
    'chatMenu',
    'running'
  )
}
function renderNav() {
  $('#projects').innerHTML =
    state.projects
      .map((p) => {
        const open = expanded.has(p.id)
        return (
          navrow(
            'toggle',
            p.id,
            icon(open ? 'folder-open' : 'folder-closed') + label(p.title),
            !current && project === p.id,
            'projectMenu'
          ) +
          (open
            ? '<div class="sub">' +
              navrow('newProjectChat', p.id, icon('plus') + 'Новый чат') +
              state.chats
                .filter((c) => c.project === p.id)
                .map(chatRow)
                .join('') +
              '</div>'
            : '')
        )
      })
      .join('') || navrow('project', '', icon('folder-plus') + 'Создать проект')
  $('#recent').innerHTML =
    state.chats
      .filter((c) => !c.project || !expanded.has(c.project))
      .slice(0, 40)
      .map(chatRow)
      .join('') || '<div class="quiet">Здесь появятся ваши чаты</div>'
  $('#account').innerHTML =
    '<div class="avatar">' +
    icon('user-round') +
    '</div>' +
    label(
      'Подключения',
      state.account.loggedIn
        ? 'ChatGPT' + (state.account.plan ? ' · ' + state.account.plan.toUpperCase() : '')
        : 'Войти в ChatGPT'
    ) +
    icon('settings-2')
  icons()
  syncClocks()
}
function renderBar() {
  const p = group(),
    c = chat(),
    local = isLocal(),
    agent = state.providers.agents.includes(route()),
    desktop = agent && route().startsWith('opencode:'),
    reader = desktop && state.readers?.includes(current),
    memory = local || (agent && !desktop),
    full = state.full.includes(current)
  $('#crumb').innerHTML =
    (p ? badge(p.title) + label(p.title) + '<span class="slash">/</span>' : '') +
    '<strong>' +
    esc(c?.title || 'Новый чат') +
    '</strong>'
  $('#model').innerHTML = label(modelName(route())) + icon('chevron-down')
  $('#model').title = modelName(route())
  $('#rights').hidden = !local && !agent
  $('#rights').className = full ? 'full' : ''
  $('#rights').innerHTML =
    icon(full ? 'shield-alert' : 'shield-check') +
    label(
      full ? 'Полный доступ' : reader ? 'Чтение проекта' : desktop ? 'Только текст' : 'С подтверждением'
    ) +
    icon('chevron-down')
  $('#helper').innerHTML = icon('bot') + label(c?.helper ? modelName(c.helper) : 'Агенты')
  $('#helper').title = c?.helper ? modelName(c.helper) : 'Выбрать дополнительного агента'
  $('#location').innerHTML =
    badge(p?.title || 'Harness') + label(p?.title || 'Без проекта') + icon('chevron-down')
  $('#location').title = p?.folder || state.workspace
  $('#memory').innerHTML = memory
    ? icon('brain') + label(c?.memory === 0 ? 'Память отключена' : p ? 'Память проекта' : 'Память чатов')
    : desktop && (full || reader)
      ? icon('terminal') + 'Агент OpenCode'
      : icon('message-square-text') + 'Только текст'
  $('#memory').disabled = !memory
  paintSend()
  renderOutbox()
  paintSpeed()
  paintContextButton()
  icons()
}
function renderOutbox() {
  const box = $('#outbox')
  if (!box) return
  const list = current ? state?.queues?.[current] || [] : []
  const paused = !!current && (state?.queuePaused || []).includes(current)
  const active = !!current && state.running.includes(current)
  box.hidden = !list.length
  box.replaceChildren()
  if (!list.length) return
  const head = element(box, 'div', 'outbox-head')
  const title = element(head, 'div', 'outbox-title')
  title.innerHTML = svgIcon('list', 14) + '<span>Очередь · ' + list.length + '</span>'
  const note = element(head, 'span', 'outbox-note')
  note.textContent = paused ? 'Приостановлена' : active ? 'Отправятся после ответа' : 'Отправляется…'
  if (paused) {
    const resume = element(head, 'button', 'outbox-resume')
    resume.type = 'button'
    resume.dataset.act = 'queueResume'
    resume.title = 'Запустить очередь'
    resume.innerHTML = svgIcon('play', 13) + '<span>Запустить</span>'
    head.append(resume)
  }
  const rows = element(box, 'div', 'outbox-list')
  list.forEach((item, index) => {
    const row = element(rows, 'div', 'outbox-item')
    row.dataset.item = item.id
    const num = element(row, 'span', 'outbox-num')
    num.textContent = String(index + 1)
    const copy = element(row, 'div', 'outbox-copy')
    const text = element(copy, 'span', 'outbox-text')
    text.textContent = item.text.replace(/\s+/g, ' ').trim()
    text.title = item.text
    if (item.attachments?.length) {
      const files = element(copy, 'span', 'outbox-files')
      files.innerHTML =
        svgIcon('paperclip', 11) +
        '<span>' +
        esc(item.attachments.map((file) => file.name).join(', ')) +
        '</span>'
    }
    const remove = element(row, 'button', 'outbox-remove')
    remove.type = 'button'
    remove.dataset.act = 'unqueue'
    remove.dataset.id = item.id
    remove.title = 'Убрать из очереди'
    remove.setAttribute('aria-label', 'Убрать из очереди')
    remove.textContent = '×'
  })
  icons()
}

const fileDrafts = new Map()
const filesHere = () => fileDrafts.get(draftKey()) || []
const quoteDrafts = new Map()
const quoteHere = () => quoteDrafts.get(draftKey()) || null
const MAX_QUOTE = 2000
const quoteLabel = (source) =>
  source === 'user' ? 'Фрагмент из вашего сообщения' : 'Фрагмент из ответа ИИ'
function cleanQuote(value) {
  const text = String(value || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
  return text.length > MAX_QUOTE ? text.slice(0, MAX_QUOTE - 1).trimEnd() + '…' : text
}
function composeQuote(quote, question) {
  const head = '> ' + quoteLabel(quote.source) + ':'
  const body = quote.text
    .split('\n')
    .map((line) => '> ' + line)
    .join('\n')
  return head + '\n' + body + '\n\n' + (question || 'Объясни этот фрагмент.')
}
function parseQuote(text) {
  const lines = String(text ?? '').split('\n')
  if (!lines[0]?.startsWith('> ') || !/^>\s*Фрагмент из [^:]+:$/.test(lines[0])) return null
  let end = 0
  while (end < lines.length && lines[end].startsWith('> ')) end++
  return {
    label: lines[0].slice(2, -1),
    text: lines
      .slice(1, end)
      .map((line) => line.slice(2))
      .join('\n'),
    question: lines.slice(end).join('\n').trim(),
  }
}
const hasInput = () => promptBox.value.trim() || filesHere().length || !!quoteHere()
const tray = $('#attachments')
const quoteBar = $('#quote')
function showQuote() {
  const quote = quoteHere()
  quoteBar.hidden = !quote
  quoteBar.replaceChildren()
  if (!quote) return paintSend()
  const card = element(quoteBar, 'div', 'quote-card')
  const iconBox = element(card, 'span', 'quote-mark')
  iconBox.innerHTML = svgIcon('quote', 15)
  const copy = element(card, 'div', 'quote-copy')
  element(copy, 'span', 'quote-label').textContent = quoteLabel(quote.source)
  const body = element(copy, 'span', 'quote-text')
  body.textContent = quote.text
  body.title = quote.text
  const remove = element(card, 'button', 'quote-remove')
  remove.type = 'button'
  remove.title = 'Убрать фрагмент'
  remove.setAttribute('aria-label', 'Убрать фрагмент')
  remove.textContent = '×'
  remove.onclick = () => {
    quoteDrafts.delete(draftKey())
    showQuote()
    promptBox.focus()
  }
  paintSend()
}
function showFiles() {
  for (const img of tray.querySelectorAll('img')) URL.revokeObjectURL(img.src)
  tray.replaceChildren()
  for (const file of filesHere()) {
    const chip = document.createElement('div')
    chip.className = 'attachment-chip'
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'attachment-remove'
    remove.title = 'Убрать ' + file.name
    remove.setAttribute('aria-label', 'Убрать ' + file.name)
    remove.textContent = '×'
    remove.onclick = () => {
      fileDrafts.set(
        draftKey(),
        filesHere().filter((f) => f !== file)
      )
      showFiles()
      promptBox.focus()
    }
    chip.append(remove)
    if (/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      const view = document.createElement('button')
      view.type = 'button'
      view.className = 'attachment-preview'
      view.title = 'Открыть ' + file.name
      const img = document.createElement('img')
      img.src = URL.createObjectURL(file)
      img.alt = ''
      const name = document.createElement('span')
      name.textContent = file.name
      view.append(img, name)
      view.onclick = () => openViewer(img.src, file.name)
      chip.append(view)
    } else {
      const name = document.createElement('span')
      name.className = 'attachment-name'
      name.textContent = file.name
      chip.append(name)
    }
    tray.append(chip)
  }
  paintSend()
}
function attach(list) {
  const files = [...filesHere(), ...list]
  if (files.length > 10 || files.reduce((n, f) => n + f.size, 0) > 20 * 1024 * 1024)
    return notice('Можно добавить до 10 файлов общим размером до 20 МБ.')
  fileDrafts.set(draftKey(), files)
  showFiles()
  promptBox.focus()
}
$('#picker').onchange = (e) => {
  attach(e.target.files)
  e.target.value = ''
}
document.addEventListener('paste', (e) => {
  if (dialog.open || !e.clipboardData?.files.length) return
  e.preventDefault()
  attach(e.clipboardData.files)
})
document.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = dialog.open ? 'none' : 'copy'
  if (!dialog.open) $('#composer').classList.add('dragging')
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('#composer').classList.remove('dragging')
})
document.addEventListener('drop', (e) => {
  $('#composer').classList.remove('dragging')
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if (dialog.open) return
  if ([...e.dataTransfer.items].some((i) => i.webkitGetAsEntry?.()?.isDirectory))
    return notice('Выберите файлы внутри папки.')
  attach(e.dataTransfer.files)
})
function paintSend() {
  const active = state.running.includes(current),
    input = hasInput(),
    stop = active && !input,
    waiting = !!state.questions?.[current]
  promptBox.placeholder = active
    ? waiting
      ? 'Ответьте на вопрос модели…'
      : 'Уточните задачу…'
    : quoteHere()
      ? 'Спросите о фрагменте…'
      : 'Сообщение агенту…'
  const send = $('#send')
  send.disabled = !stop && !input
  const name = stop ? 'square' : 'arrow-up'
  send.title = stop ? 'Остановить' : waiting ? 'Ответить' : active ? 'Передать модели сейчас' : 'Отправить'
  if (send.dataset.icon !== name) {
    send.dataset.icon = name
    send.innerHTML = icon(name)
    icons()
  }
  const queue = $('#queueSend')
  if (queue) {
    const show = active && input && !waiting
    queue.hidden = !show
    queue.disabled = !show
  }
}
function adjust() {
  promptBox.style.height = 'auto'
  promptBox.style.height = Math.min(160, promptBox.scrollHeight) + 'px'
  paintSend()
}
function scroll() {
  $('#feed').scrollTop = $('#feed').scrollHeight
  updateToBottom()
}
function svgIcon(name, size = 16) {
  if (typeof lucide === 'undefined') return ''
  const key = String(name)
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  const node = lucide.icons?.[key] || lucide[key]
  if (!Array.isArray(node)) return ''
  const attr = (obj) =>
    Object.entries(obj || {})
      .map(([k, v]) => k + '="' + esc(v) + '"')
      .join(' ')
  const draw = ([tag, attrs, children]) =>
    '<' +
    tag +
    (attrs && Object.keys(attrs).length ? ' ' + attr(attrs) : '') +
    '>' +
    (Array.isArray(children) ? children.map(draw).join('') : '') +
    '</' +
    tag +
    '>'
  const [tag, base, children] = node
  return draw([tag, { ...(base || {}), width: size, height: size, class: 'lucide lucide-' + name }, children])
}
const selectAsk = $('#selectAsk')
let pendingSelection = null
function hideSelectionAsk() {
  if (!selectAsk) return
  selectAsk.hidden = true
  pendingSelection = null
}
function selectionInfo() {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  const nodeAt = (container) =>
    container.nodeType === 1 ? container : container.parentElement
  const startEl = nodeAt(range.startContainer)
  const endEl = nodeAt(range.endContainer)
  const msg = nodeAt(range.commonAncestorContainer)?.closest('.msg')
  if (!msg || !$('#messages').contains(msg)) return null
  if (startEl?.closest('.msg') !== msg || endEl?.closest('.msg') !== msg) return null
  if (msg.classList.contains('user')) {
    if (!startEl?.closest('.msg-text') || !endEl?.closest('.msg-text')) return null
  } else if (msg.classList.contains('assistant')) {
    const blocked = '.run, .status, small, button, .code-head, .run-steer'
    if (startEl?.closest(blocked) || endEl?.closest(blocked)) return null
  } else return null
  const text = cleanQuote(sel.toString())
  if (text.replace(/\s+/g, '').length < 2) return null
  const rect = range.getBoundingClientRect()
  if (!rect || (!rect.width && !rect.height)) return null
  return {
    text,
    source: msg.classList.contains('user') ? 'user' : 'assistant',
    rect,
  }
}
function showSelectionAsk() {
  if (dialog.open || !viewer.hidden || !selectAsk) return hideSelectionAsk()
  const info = selectionInfo()
  if (!info) return hideSelectionAsk()
  pendingSelection = info
  icons()
  selectAsk.hidden = false
  const box = selectAsk.getBoundingClientRect()
  const gap = 8,
    margin = 8
  let left = info.rect.left + info.rect.width / 2 - box.width / 2
  left = Math.max(margin, Math.min(window.innerWidth - box.width - margin, left))
  let top = info.rect.top - box.height - gap
  if (top < margin) top = Math.min(window.innerHeight - box.height - margin, info.rect.bottom + gap)
  selectAsk.style.left = Math.round(left) + 'px'
  selectAsk.style.top = Math.round(top) + 'px'
}
function askAboutSelection(action, info) {
  const quote = { text: info.text, source: info.source }
  hideSelectionAsk()
  window.getSelection()?.removeAllRanges()
  quoteDrafts.set(draftKey(), quote)
  showQuote()
  if (action === 'ask') {
    adjust()
    promptBox.focus()
    return
  }
  const questions = {
    explain: 'Объясни этот фрагмент простыми словами.',
    translate: 'Переведи этот фрагмент на русский язык, а если он уже на русском — на английский.',
  }
  promptBox.value = questions[action] || ''
  adjust()
  act('send').catch((e) => notice(e.message))
}
selectAsk?.addEventListener('mousedown', (e) => e.preventDefault())
selectAsk?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-quote]')
  if (!btn || !pendingSelection) return
  askAboutSelection(btn.dataset.quote, pendingSelection)
})
document.addEventListener('mouseup', (e) => {
  if (selectAsk?.contains(e.target)) return
  requestAnimationFrame(showSelectionAsk)
})
document.addEventListener('keyup', (e) => {
  if (selectAsk?.contains(e.target)) return
  if (e.key === 'Shift' || e.key.startsWith('Arrow') || (e.ctrlKey && e.key.toLowerCase() === 'a'))
    requestAnimationFrame(showSelectionAsk)
})
$('#feed').addEventListener('scroll', () => {
  hideSelectionAsk()
  updateToBottom()
})
$('#toBottom')?.addEventListener('click', () => {
  scroll()
  promptBox.focus()
})
promptBox.addEventListener('focus', hideSelectionAsk)
const calloutKinds = {
  note: { icon: 'info', title: 'Заметка' },
  info: { icon: 'info', title: 'Заметка' },
  tip: { icon: 'lightbulb', title: 'Совет' },
  warning: { icon: 'triangle-alert', title: 'Внимание' },
  warn: { icon: 'triangle-alert', title: 'Внимание' },
  danger: { icon: 'circle-alert', title: 'Осторожно' },
  error: { icon: 'circle-alert', title: 'Осторожно' },
  success: { icon: 'circle-check', title: 'Готово' },
  summary: { icon: 'sparkles', title: 'Итог' },
}
const calloutAliases = { info: 'note', warn: 'warning', error: 'danger' }
const statsColors = new Set(['green', 'blue', 'orange', 'red', 'yellow', 'purple', 'gray'])
const statsIcons = {
  green: 'circle-check',
  blue: 'list-checks',
  orange: 'list-checks',
  red: 'circle-alert',
  yellow: 'triangle-alert',
  purple: 'sparkles',
  gray: 'list',
}
const badgeExtension = {
  name: 'badge',
  level: 'inline',
  start(src) {
    const index = src.indexOf(':')
    return index < 0 ? undefined : index
  },
  tokenizer(src) {
    const m = /^:(green|red|yellow|orange|blue|purple|gray|grey)\[([^\]\n]+)\]/.exec(src)
    if (!m) return
    return {
      type: 'badge',
      raw: m[0],
      color: m[1] === 'grey' ? 'gray' : m[1],
      text: m[2],
    }
  },
  renderer(token) {
    return '<span class="md-badge md-badge-' + token.color + '">' + esc(token.text) + '</span>'
  },
}
const kbdExtension = {
  name: 'kbd',
  level: 'inline',
  start(src) {
    const index = src.indexOf(':kbd[')
    return index < 0 ? undefined : index
  },
  tokenizer(src) {
    const m = /^:kbd\[([^\]\n]+)\]/.exec(src)
    if (!m) return
    return { type: 'kbd', raw: m[0], text: m[1] }
  },
  renderer(token) {
    return '<kbd class="md-kbd">' + esc(token.text) + '</kbd>'
  },
}
const detailsExtension = {
  name: 'details',
  level: 'block',
  start(src) {
    const m = /^:::details(?:\s|$)/m.exec(src)
    return m?.index
  },
  tokenizer(src) {
    const m = /^:::details(?:[ \t]+([^\n]+))?[ \t]*\n([\s\S]*?)\n:::[ \t]*(?=\n|$)/.exec(src)
    if (!m) return
    return {
      type: 'details',
      raw: m[0],
      summary: (m[1] || 'Подробнее').trim(),
      tokens: this.lexer.blockTokens(m[2]),
    }
  },
  renderer(token) {
    return (
      '<details class="md-details"><summary>' +
      esc(token.summary) +
      '</summary><div class="md-details-body">' +
      this.parser.parse(token.tokens) +
      '</div></details>'
    )
  },
}
const statsExtension = {
  name: 'stats',
  level: 'block',
  start(src) {
    const m = /^:::stats(?:\s|$)/m.exec(src)
    return m?.index
  },
  tokenizer(src) {
    const m =
      /^:::stats(?:[ \t]+(green|blue|orange|red|yellow|purple|gray))?(?:[ \t]+([^\n]+))?[ \t]*\n([\s\S]*?)\n:::[ \t]*(?=\n|$)/.exec(
        src
      )
    if (!m) return
    const color = m[1] || 'green'
    const rows = []
    let total = false,
      divider = false
    for (const raw of m[3].split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) continue
      if (/^-{3,}$/.test(line)) {
        if (!total && rows.length) {
          total = true
          divider = true
        }
        continue
      }
      const cut = line.indexOf('|')
      if (cut < 1) continue
      const label = line.slice(0, cut).trim()
      const value = line.slice(cut + 1).trim()
      if (!label || !value) continue
      rows.push({
        label,
        value,
        total,
        divider: divider && rows.length > 0 && rows[rows.length - 1]?.divider !== true ? true : false,
        labelTokens: this.lexer.inlineTokens(label),
        valueTokens: this.lexer.inlineTokens(value),
      })
      divider = false
    }
    if (!rows.length) return
    const defaults = { green: 'Готово', blue: 'Сводка', orange: 'Сводка', red: 'Ошибка', yellow: 'Внимание', purple: 'Итог', gray: 'Сводка' }
    return {
      type: 'stats',
      raw: m[0],
      color,
      title: (m[2] || defaults[color] || 'Сводка').trim(),
      rows,
    }
  },
  renderer(token) {
    const body = token.rows
      .map(
        (row) =>
          (row.divider ? '<div class="md-stats-divider"></div>' : '') +
          '<div class="md-stats-row' +
          (row.total ? ' total' : '') +
          '"><span class="md-stats-label">' +
          this.parser.parseInline(row.labelTokens) +
          '</span><span class="md-stats-value">' +
          this.parser.parseInline(row.valueTokens) +
          '</span></div>'
      )
      .join('')
    return (
      '<div class="md-stats md-stats-' +
      token.color +
      '"><div class="md-stats-head"><span class="md-stats-icon" data-icon="' +
      (statsIcons[token.color] || 'circle-check') +
      '"></span><span>' +
      esc(token.title) +
      '</span></div><div class="md-stats-rows">' +
      body +
      '</div></div>'
    )
  },
}
const calloutExtension = {
  name: 'callout',
  level: 'block',
  start(src) {
    const m = /^:::(?:note|info|tip|warning|warn|danger|error|success|summary)\b/m.exec(src)
    return m?.index
  },
  tokenizer(src) {
    const m =
      /^:::(note|info|tip|warning|warn|danger|error|success|summary)(?:[ \t]+([^\n]+))?[ \t]*\n([\s\S]*?)\n:::[ \t]*(?=\n|$)/.exec(
        src
      )
    if (!m) return
    const kind = calloutAliases[m[1]] || m[1]
    return {
      type: 'callout',
      raw: m[0],
      kind,
      title: (m[2] || '').trim(),
      tokens: this.lexer.blockTokens(m[3]),
    }
  },
  renderer(token) {
    const meta = calloutKinds[token.kind] || calloutKinds.note
    const title = token.title || meta.title
    return (
      '<div class="md-callout md-callout-' +
      token.kind +
      '"><div class="md-callout-head"><span class="md-callout-icon" data-icon="' +
      meta.icon +
      '"></span><span>' +
      esc(title) +
      '</span></div><div class="md-callout-body">' +
      this.parser.parse(token.tokens) +
      '</div></div>'
    )
  },
}
function figureSource(src) {
  try {
    const url = new URL(src)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.hostname.replace(/^www\./, '')
  } catch {}
  return baseName(String(src || '').split(/[?#]/)[0]) || 'Изображение'
}
marked.use({
  renderer: {
    code(token) {
      const lang = String(token.lang || '')
        .trim()
        .split(/\s+/)[0]
        .toLowerCase()
        .replace(/[^a-z0-9+#-]/g, '')
      return (
        '<pre' + (lang ? ' data-lang="' + lang + '"' : '') + '><code>' + esc(token.text) + '</code></pre>\n'
      )
    },
    image(token) {
      const src = String(token.href || '').trim()
      const alt = String(token.text || '').trim()
      if (!src) return esc(alt)
      const caption = String(token.title || alt || '').trim()
      const source = figureSource(src)
      return (
        '<figure class="md-figure" data-src="' +
        esc(src) +
        '" data-source="' +
        esc(source) +
        '"><div class="md-figure-frame"><button type="button" class="md-figure-open" title="Открыть изображение"><img class="md-figure-img" alt="' +
        esc(alt) +
        '"></button><span class="md-figure-source">' +
        esc(source) +
        '</span></div>' +
        (caption ? '<figcaption class="md-figure-caption">' + esc(caption) + '</figcaption>' : '') +
        '</figure>'
      )
    },
  },
  extensions: [kbdExtension, statsExtension, detailsExtension, calloutExtension, badgeExtension],
})
const languageNames = {
  bash: 'Bash',
  sh: 'Bash',
  shell: 'Bash',
  zsh: 'Zsh',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  py: 'Python',
  python: 'Python',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  rust: 'Rust',
  rs: 'Rust',
  go: 'Go',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  'c++': 'C++',
  yaml: 'YAML',
  yml: 'YAML',
  md: 'Markdown',
  markdown: 'Markdown',
  text: 'Текст',
  txt: 'Текст',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  dockerfile: 'Dockerfile',
  xml: 'XML',
  diff: 'Diff',
}
const langName = (lang) => !lang ? 'Код' : languageNames[lang] || lang.charAt(0).toUpperCase() + lang.slice(1)
const barColors = new Set(['blue', 'orange', 'green', 'red', 'yellow', 'purple', 'gray', 'teal', 'cyan', 'pink'])
function buildProgress(text) {
  const groups = []
  let current = null
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) {
      current = null
      continue
    }
    if (!line.includes('|')) {
      current = { title: line, items: [] }
      groups.push(current)
      continue
    }
    const parts = line.split('|').map((part) => part.trim())
    if (!current) {
      current = { title: '', items: [] }
      groups.push(current)
    }
    const value = Number(String(parts[1] ?? '').replace(',', '.').replace(/[^\d.+-]/g, ''))
    if (!(value > 0)) continue
    let color = (parts[2] || 'blue').toLowerCase().replace(/[^a-z]/g, '')
    if (color === 'grey') color = 'gray'
    if (!barColors.has(color)) color = 'blue'
    current.items.push({ label: parts[0] || '—', value, color })
  }
  const valid = groups.filter((group) => group.items.length)
  if (!valid.length) return null
  const root = document.createElement('div')
  root.className = 'md-progress'
  for (const group of valid) {
    const box = document.createElement('div')
    box.className = 'md-progress-group'
    if (group.title) {
      const title = document.createElement('div')
      title.className = 'md-progress-title'
      title.textContent = group.title
      box.append(title)
    }
    const bar = document.createElement('div')
    bar.className = 'md-progress-bar'
    for (const item of group.items) {
      const seg = document.createElement('span')
      seg.className = 'md-progress-seg md-fill-' + item.color
      seg.style.flex = item.value + ' 1 0%'
      seg.title = item.label
      const caption = document.createElement('span')
      caption.className = 'md-progress-label'
      caption.textContent = item.label
      seg.append(caption)
      bar.append(seg)
    }
    box.append(bar)
    root.append(box)
  }
  return root
}
function renderMathHtml(tex, display) {
  if (typeof katex === 'undefined') return null
  try {
    return katex.renderToString(String(tex).trim(), {
      displayMode: display,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    })
  } catch {
    return null
  }
}
function protectMath(text) {
  const html = []
  const stash = (tex, display) => {
    const rendered = renderMathHtml(tex, display)
    if (rendered == null) return null
    html.push(rendered)
    return 'HXMATHPH' + (html.length - 1) + 'X'
  }
  const replaceSegment = (segment) => {
    let out = segment
    out = out.replace(/\$\$([\s\S]+?)\$\$/g, (raw, tex) => stash(tex, true) ?? raw)
    out = out.replace(/\\\[([\s\S]+?)\\\]/g, (raw, tex) => stash(tex, true) ?? raw)
    out = out.replace(/\\\(([\s\S]+?)\\\)/g, (raw, tex) => stash(tex, false) ?? raw)
    out = out.replace(
      /(^|[^\\$])\$(?![\s$])((?:[^$\n]|\\\$)*?[^\s$\\]|[^\s$\\])\$(?![\d$])/g,
      (raw, lead, tex) => {
        const token = stash(tex, false)
        return token == null ? raw : lead + token
      }
    )
    return out
  }
  // Do not treat math delimiters inside code fences or inline code as formulas.
  const codeRe = /```[\s\S]*?```|~~~[\s\S]*?~~~|(`+)[^`\n][\s\S]*?\1/g
  let result = ''
  let last = 0
  for (const match of text.matchAll(codeRe)) {
    result += replaceSegment(text.slice(last, match.index))
    result += match[0]
    last = match.index + match[0].length
  }
  result += replaceSegment(text.slice(last))
  return { text: result, html }
}
function markdown(text) {
  const { text: prepared, html: mathHtml } = protectMath(String(text ?? ''))
  let safe = DOMPurify.sanitize(marked.parse(prepared, { breaks: true }), {
    ALLOWED_TAGS: [
      'p',
      'strong',
      'em',
      'blockquote',
      'ul',
      'li',
      'ol',
      'h1',
      'h2',
      'h3',
      'h4',
      'pre',
      'code',
      'del',
      'br',
      'hr',
      'table',
      'thead',
      'tbody',
      'th',
      'td',
      'tr',
      'a',
      'span',
      'div',
      'kbd',
      'figure',
      'figcaption',
      'img',
      'button',
      'details',
      'summary',
    ],
    ALLOWED_ATTR: [
      'href',
      'title',
      'class',
      'type',
      'alt',
      'data-lang',
      'data-icon',
      'data-src',
      'data-source',
    ],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|file):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  })
  if (mathHtml.length)
    safe = safe.replace(/HXMATHPH(\d+)X/g, (match, index) => mathHtml[Number(index)] ?? match)
  const template = document.createElement('template')
  template.innerHTML = safe
  const content = template.content
  content.querySelectorAll('a:not([href]), a[href=""]').forEach((link) => {
    link.replaceWith(...link.childNodes)
  })
  content.querySelectorAll('[data-icon]').forEach((el) => {
    const svg = svgIcon(el.getAttribute('data-icon') || '', 17)
    if (svg) el.innerHTML = svg
    else el.remove()
  })
  content.querySelectorAll('pre').forEach((pre) => {
    const lang = (pre.getAttribute('data-lang') || '').toLowerCase()
    if (lang === 'progress' || lang === 'bars') {
      const progress = buildProgress(pre.textContent || '')
      if (progress) {
        pre.replaceWith(progress)
        return
      }
    }
    const block = document.createElement('div')
    block.className = 'code-block'
    const head = document.createElement('div')
    head.className = 'code-head'
    const langLabel = document.createElement('span')
    langLabel.className = 'code-lang'
    langLabel.innerHTML = svgIcon('code-xml', 15) + '<span>' + esc(langName(lang)) + '</span>'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'code-copy'
    copy.title = 'Скопировать'
    copy.setAttribute('aria-label', 'Скопировать код')
    copy.innerHTML = svgIcon('copy', 15)
    head.append(langLabel, copy)
    pre.replaceWith(block)
    block.append(head, pre)
    pre.removeAttribute('data-lang')
  })
  content.querySelectorAll('table').forEach((table) => {
    const wrap = document.createElement('div')
    wrap.className = 'md-table'
    table.replaceWith(wrap)
    wrap.append(table)
  })
  // A standalone image is wrapped by Markdown in <p>; lift the card to block level.
  content.querySelectorAll('p > .md-figure').forEach((figure) => {
    const paragraph = figure.parentElement
    if (!paragraph) return
    const onlyFigure = [...paragraph.childNodes].every(
      (node) => node === figure || (node.nodeType === 3 && !node.textContent.trim())
    )
    if (onlyFigure) paragraph.replaceWith(figure)
  })
  return template.innerHTML
}
async function loadFigure(fig) {
  const src = fig.dataset.src
  if (!src || fig.dataset.state) return
  fig.dataset.state = 'loading'
  const key = 'media:' + src
  let url = imageUrls.get(key)
  if (!url) {
    try {
      const media = await call('media', { id: current, src })
      if (!media?.bytes) throw Error('Пустое изображение.')
      const bytes = media.bytes instanceof Uint8Array ? media.bytes : new Uint8Array(media.bytes)
      url = URL.createObjectURL(new Blob([bytes], { type: media.mime || 'image/png' }))
      imageUrls.set(key, url)
    } catch (e) {
      fig.dataset.state = 'error'
      fig.classList.add('failed')
      const source = fig.querySelector('.md-figure-source')
      if (source) source.textContent = e?.message || 'Не удалось загрузить изображение'
      return
    }
  }
  const img = fig.querySelector('.md-figure-img')
  if (!img) return
  const follow = atBottom()
  img.src = url
  img.onload = () => {
    fig.dataset.state = 'ready'
    fig.classList.add('loaded')
    if (follow) scroll()
    else updateToBottom()
  }
  img.onerror = () => {
    fig.dataset.state = 'error'
    fig.classList.add('failed')
    img.removeAttribute('src')
  }
}
function hydrateFigures(root) {
  for (const fig of root.querySelectorAll('.md-figure[data-src]')) loadFigure(fig)
}
function legacyCopy(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {}
  area.remove()
  return ok
}
function copyToClipboard(text) {
  return call('copy', { text }).then(
    () => true,
    () => legacyCopy(text)
  )
}
const liveEvents = new Map()
const panels = new Map()
let messagesRevision = 0,
  frame
const atBottom = () => {
  const feed = $('#feed')
  return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80
}
function updateToBottom() {
  const btn = $('#toBottom')
  if (!btn) return
  const hasMessages = ($('#messages')?.childElementCount || 0) > 0
  btn.hidden = !hasMessages || atBottom()
}
function element(parent, tag, className = '') {
  const node = document.createElement(tag)
  node.className = className
  parent.append(node)
  return node
}
function fillUserMessage(row, m) {
  const images = (m.images || []).filter((image) => image.seq === 0)
  if (images.length) {
    const gallery = element(row, 'div', 'msg-images')
    for (const image of images) {
      const url = imageUrls.get(imageKey(m.id, 0, image.slot))
      if (!url) continue
      const btn = element(gallery, 'button', 'msg-image')
      btn.type = 'button'
      btn.title = 'Открыть ' + (image.name || 'изображение')
      const preview = element(btn, 'img')
      preview.src = url
      preview.alt = image.name || 'Вложение'
      btn.onclick = () => openViewer(url, image.name || 'Вложение')
    }
    if (!gallery.childElementCount) gallery.remove()
  }
  const quoted = parseQuote(m.text)
  if (quoted) {
    const card = element(row, 'div', 'msg-quote')
    const head = element(card, 'div', 'msg-quote-head')
    head.innerHTML = svgIcon('quote', 13) + '<span>' + esc(quoted.label) + '</span>'
    element(card, 'blockquote', 'msg-quote-text').textContent = quoted.text
    if (quoted.question) {
      const text = element(row, 'div', 'msg-text')
      text.textContent = quoted.question
    }
    return
  }
  const text = element(row, 'div', 'msg-text')
  text.textContent = m.text
}
function renderRun(row, run, running, hasAnswer, userRows) {
  const root = element(row, 'section', running ? 'run working' : 'run')
  const status = element(root, 'div', 'status')
  let runStarted = run.events?.find((e) => e.at)?.at || Date.now()
  let liveState = { label: 'Думает…', detail: '' }
  function paintRunStatus(text, detail = '', active = true) {
    if (!active) {
      root.classList.remove('working')
      status.className = 'status'
      delete status.dataset.label
      delete status.dataset.detail
      delete status.dataset.active
      status.title = ''
      status.textContent = text
      return
    }
    const label = text || 'Думает…'
    const extra = detail || ''
    if (
      status.dataset.active === '1' &&
      status.dataset.label === label &&
      status.dataset.detail === extra
    )
      return
    root.classList.add('working')
    status.className = 'status working'
    status.dataset.active = '1'
    status.dataset.label = label
    status.dataset.detail = extra
    status.replaceChildren()
    const spinner = element(status, 'span', 'status-spinner')
    spinner.innerHTML = icon('loader-circle')
    const copy = element(status, 'span', 'status-copy')
    element(copy, 'span', 'status-text').textContent = label
    if (extra) {
      const target = element(copy, 'span', 'status-detail')
      target.textContent = extra
      target.title = extra
    }
    const time = element(status, 'span', 'status-time')
    time.dataset.since = String(runStarted)
    status.title = [label, extra].filter(Boolean).join(' · ')
    icons()
    syncClocks()
  }
  const cards = new Map()
  let seq = 0,
    step,
    thought,
    answer,
    terminal,
    runLastAt = runStarted
  function finishThought() {
    if (!thought) return
    const body = thought.lastChild?.textContent || ''
    const gist = thoughtGist(body)
    thought.firstChild.textContent = gist ? 'Размышления: ' + gist : 'Размышления'
    thought.firstChild.title = thoughtGist(body, 260)
    thought.open = false
  }
  function paintCardImages(card) {
    if (!card.gallery) return
    card.gallery.replaceChildren()
    const list = (card.images || []).filter((image) => image.url)
    card.gallery.hidden = !list.length
    for (const image of list) {
      const btn = element(card.gallery, 'button', 'tool-image')
      btn.type = 'button'
      btn.title = 'Открыть ' + (image.name || 'изображение')
      const preview = element(btn, 'img')
      preview.src = image.url
      preview.alt = image.name || 'Изображение'
      btn.onclick = (event) => {
        event.preventDefault()
        event.stopPropagation()
        openViewer(image.url, image.name || 'Изображение')
      }
    }
    icons()
  }
  function paintCard(card) {
    const { summary, activity, state, duration } = card
    const label = activity?.label || friendlyTool(card.name)
    const target = activity?.target || ''
    summary.dataset.label = label
    summary.dataset.target = target.replace(/\s+/g, ' ').trim()
    summary.dataset.state = state
    summary.replaceChildren()
    element(summary, 'span', 'action-label').textContent = label
    const subject = element(summary, 'code', 'action-target')
    subject.textContent = target.replace(/\s+/g, ' ')
    subject.title = target
    const time = duration >= 1000 ? (duration / 1000).toFixed(1) + ' с' : duration + ' мс'
    const badge = element(summary, 'span', 'action-state')
    badge.textContent = (state === 'успех' ? '✓' : state) + (duration > 0 ? '  ' + time : '')
    badge.title = state
    badge.setAttribute('aria-label', state)
    if (activity) card.args.textContent = activity.detail || target
  }
  function describeStep() {
    if (!step) return
    const summaries = [...step.querySelectorAll('.tool-card summary')]
    const label = step.firstChild
    const groups = new Map()
    for (const el of summaries) {
      const name = el.dataset.label || 'Инструмент'
      if (!groups.has(name)) groups.set(name, [])
      const target = briefTarget(el.dataset.target)
      if (target && !groups.get(name).includes(target)) groups.get(name).push(target)
    }
    const actions = [...groups]
      .map(([name, targets]) => {
        if (!targets.length) return name
        const shown = targets.slice(0, 2).join(', ')
        const rest = targets.length > 2 ? ' +' + (targets.length - 2) : ''
        return name + ': ' + shown + rest
      })
      .join('; ')
    label.textContent = [label.dataset.title, actions || (thought ? 'Размышления' : answer ? 'Ответ' : '')]
      .filter(Boolean)
      .join(' · ')
    label.title = label.textContent
  }
  function newStep(number) {
    describeStep()
    finishThought()
    step = element(root, 'details', 'run-step')
    step.open = running
    root.append(status)
    const title = element(step, 'summary', 'step-label')
    title.dataset.title = number ? 'Шаг ' + number : 'Ход работы'
    describeStep()
    thought = answer = null
  }
  function stampDuration(at) {
    if (!at || at < runStarted) return
    const text = 'Работа заняла ' + fmtDuration(at - runStarted)
    root.dataset.worked = fmtDuration(at - runStarted)
    for (const summary of root.querySelectorAll('.run-step > .step-label')) {
      if (summary.dataset.worked === '1') continue
      summary.dataset.worked = '1'
      summary.textContent += ' · ' + text
      summary.title = summary.textContent
    }
  }
  function apply(events) {
    for (const e of events) {
      if (e.seq <= seq) continue
      seq = e.seq
      if (e.at) {
        runStarted = Math.min(runStarted, e.at)
        runLastAt = Math.max(runLastAt, e.at)
      }
      if (e.type === 'started' || e.type === 'step_start') {
        if (e.type === 'step_start') newStep(e.step)
        liveState = nextRunState(liveState, e)
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type === 'reasoning_delta') {
        if (!step) newStep()
        if (!thought) {
          thought = element(step, 'details', 'reasoning')
          thought.open = running
          element(thought, 'summary').textContent = 'Размышляет…'
          element(thought, 'pre')
          describeStep()
        }
        thought.lastChild.append(e.text)
        const body = thought.lastChild.textContent
        const gist = thoughtGist(body)
        thought.firstChild.textContent = gist ? 'Размышляет: ' + gist : 'Размышляет…'
        thought.firstChild.title = thoughtGist(body, 260)
        liveState = nextRunState(liveState, { ...e, thought: body })
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type === 'content_delta') {
        if (!step) newStep()
        if (!answer) {
          finishThought()
          answer = element(step, 'div', 'stream-text')
          describeStep()
        }
        answer.append(e.text)
        liveState = nextRunState(liveState, e)
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type === 'tool_call_start') {
        if (!step) newStep()
        finishThought()
        const card = element(step, 'details', 'tool-card')
        const summary = element(card, 'summary')
        const args = element(card, 'pre')
        const result = element(card, 'pre')
        const gallery = element(card, 'div', 'tool-images')
        gallery.hidden = true
        const key = String(e.index)
        cards.set(key, {
          name: e.name || 'Инструмент',
          summary,
          args,
          result,
          gallery,
          started: e.at,
          state: 'формирует вызов',
        })
        paintCard(cards.get(key))
        liveState = nextRunState(liveState, e)
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type.startsWith('tool_')) {
        const card = cards.get(String(e.index))
        if (!card) continue
        if (e.activity) card.activity = e.activity
        if (e.type === 'tool_call_delta') {
          card.name = e.name || card.name
          card.args.textContent = 'Получено символов аргументов: ' + e.received + ' (значения скрыты)'
        } else if (e.type === 'tool_running') {
          card.started = e.at
          card.state = 'выполняется'
        } else {
          card.state = e.type === 'tool_result' ? 'успех' : 'ошибка'
          card.result.textContent = e.text || ''
          card.duration = e.duration ?? e.at - card.started
          if (Array.isArray(e.images) && e.images.length) {
            card.images = e.images.map((image, index) => {
              const slot = Number.isInteger(image.slot) ? image.slot : index
              const key = imageKey(run.message, e.seq, slot)
              const bytes = image.bytes ?? image.data
              const url = bytes
                ? storeImage(key, image.mime, bytes)
                : imageUrls.get(key) || ''
              return { name: image.name || 'Изображение', mime: image.mime, url }
            })
            paintCardImages(card)
          }
        }
        if (e.type !== 'tool_call_delta') {
          liveState = nextRunState(liveState, { ...e, activity: e.activity || card.activity })
          paintRunStatus(liveState.label, liveState.detail, true)
        }
        paintCard(card)
        if (e.type !== 'tool_call_delta') describeStep()
      } else if (e.type === 'user_steer') {
        const data = userRows?.get?.(e.message) || {
          id: e.message,
          text: e.text || '',
          images: [],
        }
        describeStep()
        finishThought()
        step = null
        thought = answer = null
        const bubble = element(root, 'div', 'msg user run-steer')
        fillUserMessage(bubble, data)
        if (status.parentNode === root) root.append(status)
        liveState = nextRunState(liveState, e)
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type === 'question') {
        const box = element(root, 'div', 'run-question')
        const head = element(box, 'div', 'run-question-head')
        head.innerHTML = svgIcon('circle-help', 15) + '<span>Вопрос пользователю</span>'
        element(box, 'div', 'run-question-text').textContent = e.question || ''
        if (status.parentNode === root) root.append(status)
        liveState = nextRunState(liveState, e)
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type === 'approval' || e.type === 'approval_end') {
        liveState = nextRunState(liveState, e)
        paintRunStatus(liveState.label, liveState.detail, true)
      } else if (e.type === 'notice') {
        element(root, 'div', 'run-notice').textContent = e.text
      } else if (['done', 'stopped', 'error'].includes(e.type)) {
        terminal = e.type
        paintRunStatus(
          { done: '', stopped: 'Остановлено', error: 'Ошибка' }[e.type],
          '',
          false
        )
        finishThought()
        for (const card of cards.values()) {
          if (card.duration == null) {
            card.state = 'прервано'
            card.duration = e.at - card.started
            paintCard(card)
          }
        }
        describeStep()
        if (hasAnswer) {
          answer?.remove()
          answer = null
          describeStep()
        }
        stampDuration(e.at || runLastAt)
        if (e.type !== 'done' && running && e.text) element(root, 'div', 'run-notice').textContent = e.text
      }
    }
  }
  apply(run.events)
  if (running && !terminal) paintRunStatus(liveState.label, liveState.detail, true)
  if (!running && !terminal) {
    paintRunStatus('Прервано при закрытии приложения', '', false)
    finishThought()
    for (const card of cards.values()) {
      if (card.duration == null) {
        card.state = 'прервано'
        paintCard(card)
      }
    }
    stampDuration(runLastAt)
  }
  return apply
}
async function renderMessages(resetScroll = false) {
  hideSelectionAsk()
  const revision = ++messagesRevision
  const id = current
  const [rows, stored] = await Promise.all([
    id ? call('messages', { id }) : [],
    id ? call('images', { id }).catch(() => []) : [],
  ])
  if (current !== id || revision !== messagesRevision) return
  if (imagesChat !== id) {
    clearImages()
    imagesChat = id
  }
  for (const image of stored || []) storeImage(image.key, image.mime, image.bytes)
  currentRows = rows
  refreshDetails().catch(() => {})
  const follow = resetScroll || atBottom()
  const top = $('#feed').scrollTop
  const list = $('#messages')
  panels.clear()
  list.replaceChildren()
  $('main').classList.toggle('empty', !rows.length)
  const latestRun = rows.findLastIndex((m) => m.run)
  const embedded = new Set()
  const userRows = new Map()
  for (const m of rows) {
    if (m.role === 'user') userRows.set(m.id, m)
    if (m.run) for (const e of m.run.events) if (e.type === 'user_steer' && e.message) embedded.add(e.message)
  }
  let liveChanged = false
  rows.forEach((m, index) => {
    if (m.role === 'user' && embedded.has(m.id)) return
    const row = element(list, 'div', 'msg ' + m.role)
    if (m.role === 'assistant') {
      row.innerHTML = markdown(m.text) + '<small>' + esc(m.model) + '</small>'
      hydrateFigures(row)
    } else if (m.role === 'user') fillUserMessage(row, m)
    else row.textContent = m.text
    if (m.run) {
      const active = state.running.includes(id) && index === latestRun
      if (active && trackLive(id, m.run.message, m.run.events)) liveChanged = true
      const after = rows.slice(index + 1).find((row) => row.run || row.role !== 'user')
      const hasAnswer = after?.role === 'assistant'
      const apply = renderRun(list, m.run, active, hasAnswer, userRows)
      panels.set(m.run.message, apply)
      apply(liveEvents.get(m.run.message) || [])
      liveEvents.delete(m.run.message)
    }
  })
  if (liveChanged && current === id) renderNav()
  if (follow) scroll()
  else $('#feed').scrollTop = top
  updateToBottom()
}
async function sync() {
  state = await call('state')
  applyAppearance()
  if (current && !chat()) current = null
  if (project && !group()) project = null
  renderNav()
  renderBar()
  refreshDetails().catch(() => {})
}
async function select(id, projectId = null) {
  drafts.set(draftKey(), promptBox.value)
  current = id
  project = chat()?.project || projectId
  if (project) expanded.add(project)
  currentStats = null
  currentRows = []
  detailsRevision++
  panels.clear()
  liveEvents.clear()
  promptBox.value = drafts.get(draftKey()) || ''
  showFiles()
  showQuote()
  hideSelectionAsk()
  renderNav()
  renderBar()
  if (panelOpen) paintPanel()
  adjust()
  if (id) sessionStorage.setItem('harness.chat', id)
  else sessionStorage.removeItem('harness.chat')
  $('#messages').replaceChildren()
  $('main').classList.toggle('empty', !id)
  closeViewer()
  updateToBottom()
  const loading = renderMessages(true)
  promptBox.focus()
  await loading
}
async function ensureChat() {
  if (!current) {
    const draft = promptBox.value
    const key = draftKey()
    drafts.delete(key)
    current = await call('chat', { project })
    if (fileDrafts.has(key)) {
      fileDrafts.set(current, fileDrafts.get(key))
      fileDrafts.delete(key)
    }
    if (quoteDrafts.has(key)) {
      quoteDrafts.set(current, quoteDrafts.get(key))
      quoteDrafts.delete(key)
    }
    showQuote()
    sessionStorage.setItem('harness.chat', current)
    await sync()
    promptBox.value = draft
  }
  return current
}
function settings() {
  const a = state.account,
    p = state.providers,
    g = state.github || {}
  const go = p.accounts.includes('opencode-go')
  const accounts = p.accounts.map((x) =>
    x === 'opencode-go' ? 'OpenCode Go' : x === 'openai' ? 'OpenAI' : x
  )
  const row = (i, name, hint, act, text) =>
    '<div class="line">' +
    icon(i) +
    ' ' +
    label(name, hint) +
    '<div class="push">' +
    button(act, '', text) +
    '</div></div>'
  const githubSection = g.connected
    ? row(
        'github',
        'GitHub',
        '@' +
          g.login +
          (g.name ? ' · ' + g.name : '') +
          (g.scopes?.length ? ' · ' + g.scopes.join(', ') : ''),
        'githubRefresh',
        'Проверить'
      ) +
      '<div class="line">' +
      button('githubOpen', 'external-link', 'Токены GitHub') +
      '<div class="push">' +
      button('githubDisconnect', 'trash-2', 'Отключить') +
      '</div></div>' +
      (g.warning ? '<p>' + esc(g.warning) + '</p>' : '') +
      (g.secure
        ? '<p>Токен GitHub хранится в зашифрованном виде и не показывается в чатах.</p>'
        : '<p>Системное хранилище недоступно: подключение GitHub действует до выхода из Harness.</p>')
    : '<div class="line">' +
      icon('github') +
      ' ' +
      label('GitHub', g.warning || 'Не подключён') +
      '<div class="push">' +
      button('githubOpen', 'external-link', 'Открыть GitHub') +
      '</div></div>' +
      '<div class="line"><input id="github" type="password" autocomplete="off" placeholder="Личный токен · ghp_… или github_pat_…" aria-label="Токен GitHub"><button class="primary" data-act="githubConnect" data-id="github">Подключить</button></div>' +
      '<div class="notice" id="status-github" hidden></div>' +
      '<p>Создайте личный токен с доступом к нужным репозиториям. Токен хранится только в Harness и не передаётся в чаты.</p>'
  popup(
    'Подключения',
    '<button type="button" class="apLink" data-act="appearance">' +
      icon('palette') +
      label('Настройка Harness', 'Тема, шрифт, ширина ленты и инструкция для ИИ') +
      icon('chevron-right') +
      '</button><hr>' +
      row(
        'circle-user-round',
        'ChatGPT',
        a.loggedIn ? 'Вход через Codex · ' + (a.plan || 'Подключено') : a.error || 'Подписка ChatGPT',
        a.loggedIn ? 'refresh' : 'login',
        a.loggedIn ? 'Обновить' : 'Войти'
      ) +
      '<hr>' +
      githubSection +
      '<hr>' +
      row(
        'blocks',
        'OpenCode Desktop',
        p.warnings.opencode ||
          (accounts.length ? 'Подключено · ' + accounts.join(', ') : 'Нет сохранённых подключений'),
        'refresh',
        'Обновить'
      ) +
      '<div class="line">' +
      (p.models.opencode.length
        ? button('ocModels', 'boxes', go ? 'Выбрать модель Go' : 'Выбрать модель')
        : '') +
      (p.installed
        ? button('openCode', 'plus', accounts.length ? 'Добавить вход' : 'Войти через терминал')
        : '') +
      '</div>' +
      '<p>' +
      (go
        ? 'Вход Go уже доступен. Вводить тот же ключ ниже не нужно.'
        : 'Для прямого подключения вставьте ключ OpenCode Console ниже.') +
      '</p><hr>' +
      ['ocapi', 'openai', 'openrouter']
        .map(
          (id) =>
            '<div class="line">' +
            label(
              names[id],
              p.connected.includes(id) && !p.warnings[id] ? 'Подключено · моделей ' + p.models[id].length : ''
            ) +
            (id === 'ocapi' && p.models[id].length ? button('apiModels', 'boxes', 'Модели') : '') +
            (p.connected.includes(id) ? button('forget', 'trash-2', 'Отключить', id) : '') +
            '</div>' +
            '<div class="line"><input id="' +
            id +
            '" type="password" autocomplete="off" placeholder="' +
            (p.connected.includes(id)
              ? 'Новый ключ'
              : id === 'ocapi'
                ? 'Ключ Go или Console · oc_sk_…'
                : 'API-ключ') +
            '" aria-label="' +
            names[id] +
            '"><button class="primary" data-act="key" data-id="' +
            id +
            '">Сохранить</button></div><div class="notice" id="status-' +
            id +
            '" hidden></div>' +
            (p.warnings[id] ? '<p>' + esc(p.warnings[id]) + '</p>' : '')
        )
        .join('') +
      '<p>' +
      (p.secure
        ? 'Ключи API и токен GitHub шифруются системным хранилищем.'
        : 'Системное хранилище недоступно. Ключи и токен GitHub действуют до выхода из Harness.') +
      ' Расходы зависят от выбранного сервиса.</p>'
  )
}
let appearanceSave = Promise.resolve()
const themeChoices = [
  ['dark', 'Тёмная'],
  ['graphite', 'Графит'],
  ['midnight', 'Полночь'],
  ['warm', 'Тёплая'],
  ['light', 'Светлая'],
]
const accentPresets = [
  '#6ea8fe',
  '#a78bfa',
  '#4ade80',
  '#fb923c',
  '#f472b6',
  '#2dd4bf',
  '#facc15',
  '#e6e5e3',
]
function persistAppearance(payload) {
  appearanceSave = appearanceSave
    .then(() => call('appearance', payload))
    .then((info) => {
      if (!info) return
      state.appearance = info.appearance
      state.appearanceDefaults = info.appearanceDefaults
      state.customPrompt = info.customPrompt
    })
    .catch((e) => notice(e.message))
  return appearanceSave
}
function setAppearance(values) {
  state.appearance = { ...appearanceDefaults, ...(state.appearance || {}), ...values }
  applyAppearance()
  return persistAppearance({ values })
}
function appearanceDialog() {
  const a = { ...appearanceDefaults, ...(state.appearance || {}) }
  const promptLength = String(state.customPrompt || '').length
  const themeCards = themeChoices
    .map(
      ([id, text]) =>
        '<button type="button" class="themeChoice' +
        (a.theme === id ? ' active' : '') +
        '" data-act="pickTheme" data-id="' +
        id +
        '" title="' +
        esc(text) +
        '"><span class="themeSwatch" data-theme-dot="' +
        id +
        '" aria-hidden="true"></span><span class="themeName">' +
        esc(text) +
        '</span></button>'
    )
    .join('')
  const accentDots = accentPresets
    .map(
      (color) =>
        '<button type="button" class="accentDot' +
        (String(a.accent).toLowerCase() === color ? ' active' : '') +
        '" data-act="pickAccent" data-id="' +
        color +
        '" style="--dot:' +
        color +
        '" title="' +
        color +
        '" aria-label="Акцент ' +
        color +
        '"></button>'
    )
    .join('')
  const densities = [
    ['normal', 'Обычная'],
    ['compact', 'Компактная'],
  ]
    .map(
      ([id, text]) =>
        '<button type="button" class="segChoice' +
        (a.density === id ? ' active' : '') +
        '" data-act="pickDensity" data-id="' +
        id +
        '">' +
        text +
        '</button>'
    )
    .join('')
  popup(
    'Настройка Harness',
    '<p class="apIntro">Меняйте оформление под себя — изменения применяются сразу и сохраняются автоматически.</p>' +
      '<div class="apGrid">' +
      '<div class="apCol">' +
      '<div class="apSection"><div class="apLabel">Тема <span class="apHint">Цветовая схема всего интерфейса</span></div><div class="themeChoices">' +
      themeCards +
      '</div></div>' +
      '<div class="apSection"><div class="apLabel">Акцентный цвет <span class="apHint">Кнопки, выделение и активные элементы</span></div><div class="accentChoices">' +
      accentDots +
      '<label class="apCustomColor" title="Выбрать свой цвет"><input type="color" id="apAccent" value="' +
      esc(a.accent) +
      '" aria-label="Свой акцентный цвет"><span>Свой</span></label></div></div>' +
      '<div class="apSection"><div class="apRow"><label for="apFont">Размер текста ответов</label><output id="apFontOut">' +
      a.fontSize +
      ' px</output></div><input type="range" id="apFont" min="12" max="18" step="1" value="' +
      a.fontSize +
      '"></div>' +
      '<div class="apSection"><div class="apRow"><label for="apWidth">Ширина ленты</label><output id="apWidthOut">' +
      a.width +
      ' px</output></div><input type="range" id="apWidth" min="640" max="1100" step="20" value="' +
      a.width +
      '"></div>' +
      '<div class="apSection"><div class="apLabel">Плотность <span class="apHint">Расстояние между сообщениями</span></div><div class="segChoices">' +
      densities +
      '</div></div>' +
      '</div>' +
      '<div class="apCol apColSide">' +
      '<div class="apPreview" aria-hidden="true">' +
      '<div class="apPreviewSide"><span class="apPrevBrand"></span><span class="apPrevLine active"></span><span class="apPrevLine"></span><span class="apPrevLine short"></span></div>' +
      '<div class="apPreviewMain"><div class="apPreviewHead"><strong>Предпросмотр</strong><span>Тема · шрифт · плотность</span></div>' +
      '<div class="apPreviewMsgs"><div class="apPrevMsg user">Ваше сообщение</div><div class="apPrevMsg assistant"><b>Ответ ИИ</b><p>Пример текста ответа и <span class="apPrevLink">акцентная ссылка</span>.</p></div></div>' +
      '<div class="apPrevComposer"><span>Сообщение агенту…</span><b class="apPrevSend">↑</b></div></div>' +
      '</div>' +
      '<div class="apSection apPromptSection"><div class="apRow"><label for="apPrompt">Дополнительная инструкция для ИИ</label><output id="apPromptOut">' +
      promptLength +
      ' / 4000</output></div><textarea id="apPrompt" rows="4" maxlength="4000" placeholder="Например: отвечай кратко и используй таблицы для сравнений…">' +
      esc(state.customPrompt || '') +
      '</textarea><p>Добавляется к системной подсказке ChatGPT/Codex, OpenCode и API-моделей. Пустое поле — стандартные правила оформления.</p></div>' +
      '</div>' +
      '</div>' +
      '<div class="line end apFooter"><button type="button" data-act="appearanceReset">Сбросить оформление</button><button type="button" class="primary" data-act="close">Готово</button></div>'
  )
  dialog.classList.add('apDialog')
  $('#body').classList.add('apBody')
  let promptTimer
  const savePrompt = () => persistAppearance({ customPrompt: $('#apPrompt').value })
  $('#apPrompt').oninput = () => {
    $('#apPromptOut').textContent = $('#apPrompt').value.length + ' / 4000'
    clearTimeout(promptTimer)
    promptTimer = setTimeout(savePrompt, 350)
  }
  $('#apPrompt').onchange = () => {
    $('#apPromptOut').textContent = $('#apPrompt').value.length + ' / 4000'
    clearTimeout(promptTimer)
    savePrompt()
  }
  $('#apFont').oninput = (e) => {
    const value = Number(e.target.value)
    $('#apFontOut').textContent = value + ' px'
    setAppearance({ fontSize: value })
  }
  $('#apWidth').oninput = (e) => {
    const value = Number(e.target.value)
    $('#apWidthOut').textContent = value + ' px'
    setAppearance({ width: value })
  }
  $('#apAccent').oninput = (e) => {
    const value = e.target.value
    setAppearance({ accent: value })
    document
      .querySelectorAll('.accentDot')
      .forEach((dot) => dot.classList.toggle('active', dot.dataset.id === value.toLowerCase()))
  }
}
async function submitMessage(mode = 'send') {
  const active = !!current && state.running.includes(current)
  if (mode === 'queue' && (!active || state.questions?.[current] || !hasInput() || sending)) return
  const text = promptBox.value.trim()
  if (!hasInput() || sending) return
  const files = filesHere()
  const quote = quoteHere()
  sending = true
  let cid
  try {
    cid = await ensureChat()
  } catch (e) {
    sending = false
    throw e
  }
  sending = false
  promptBox.value = ''
  drafts.delete(cid)
  fileDrafts.delete(cid)
  quoteDrafts.delete(cid)
  showFiles()
  showQuote()
  adjust()
  try {
    const attachments = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      }))
    )
    const body = { id: cid, text: quote ? composeQuote(quote, text) : text, attachments }
    if (mode === 'queue') {
      Object.assign(state, await call('queue', body))
      renderBar()
      return
    }
    await call('send', body)
  } catch (e) {
    fileDrafts.set(cid, [...files, ...(fileDrafts.get(cid) || [])])
    if (quote) quoteDrafts.set(cid, quote)
    if (current === cid) {
      showFiles()
      showQuote()
      promptBox.value = [text, promptBox.value].filter(Boolean).join('\n')
      adjust()
    } else {
      drafts.set(cid, text)
      if (quote) quoteDrafts.set(cid, quote)
    }
    if (!state.account.loggedIn && isLocal()) settings()
    throw e
  }
}
function picker(helper, filter = '') {
  let items = []
  if (helper) items.push({ id: '', name: 'Без дополнительного агента', note: 'Отвечает основная модель' })
  if (!helper || !isLocal())
    items.push(
      { id: 'codex:', name: 'ChatGPT', note: 'Модель по умолчанию в Codex' },
      ...state.account.models.map((m) => ({ id: 'codex:' + m.id, name: m.name, note: 'ChatGPT' }))
    )
  for (const [provider, models] of Object.entries(state.providers.models)) {
    for (const model of models)
      items.push({
        id: provider + ':' + model,
        name: displayModel(provider, model),
        note:
          providerLabel(provider, model) +
          (!helper && state.providers.agents.includes(provider + ':' + model) ? ' · Агент' : ''),
      })
  }
  if (!helper) {
    const rank = ({ id }) => (id.startsWith('opencode:') ? 0 : id.startsWith('ocapi:') ? 1 : 2)
    items.sort((a, b) => rank(a) - rank(b))
  } else items = items.filter((m) => m.id !== route())
  popup(
    helper ? 'Агенты' : 'Выбор модели',
    '<input id="filter" placeholder="Поиск по сервису или модели">' +
      '<p>' +
      (helper
        ? isLocal()
          ? 'ChatGPT сможет отправить одно задание после вашего подтверждения.'
          : 'После основного ответа можно отправить вопрос и ответ выбранному агенту для проверки. Перед отправкой Harness запросит разрешение.'
        : 'Выберите основную модель чата. OpenCode Desktop работает с файлами и командами в режиме «Полный доступ». Поддержка инструментов зависит от модели.') +
      '</p>' +
      '<div class="choices"></div><hr>' +
      button('settings', 'plus', 'Подключить сервис')
  )
  const update = () => {
    const q = $('#filter').value.toLowerCase(),
      selected = helper ? chat()?.helper || '' : route()
    $('.choices').innerHTML =
      items
        .filter((m) =>
          (m.name + ' ' + m.note + ' ' + m.id + ' ' + (m.id.startsWith('ocapi:') ? 'OpenCode API' : ''))
            .toLowerCase()
            .includes(q)
        )
        .map((m) =>
          button(helper ? 'setHelper' : 'setModel', m.id === selected ? 'check' : 'box', m.name, m.id, m.note)
        )
        .join('') || '<p>Подходящих моделей нет</p>'
    icons()
  }
  $('#filter').oninput = update
  $('#filter').value = filter
  $('#filter').select()
  update()
}
function projectChoices(act) {
  return (
    button(act, 'inbox', 'Без проекта') +
    state.projects.map((p) => button(act, 'folder', p.title, p.id)).join('') +
    '<hr>' +
    button('project', 'plus', 'Создать проект')
  )
}
function search() {
  popup('Найти чат', '<input id="filter" placeholder="Название чата или проекта"><div class="choices"></div>')
  const update = () => {
    const q = $('#filter').value.toLowerCase()
    $('.choices').innerHTML =
      state.chats
        .map((c) => ({ ...c, group: state.projects.find((p) => p.id === c.project)?.title || 'Без проекта' }))
        .filter((c) => (c.title + ' ' + c.group).toLowerCase().includes(q))
        .slice(0, 150)
        .map((c) => button('select', 'message-square', c.title, c.id, c.group))
        .join('') || '<p>Нет подходящих чатов</p>'
    icons()
  }
  $('#filter').oninput = update
  update()
}
async function act(type, id, el) {
  switch (type) {
    case 'collapse':
      document.body.classList.toggle('collapsed')
      return
    case 'context':
      panelOpen = !panelOpen
      panel.hidden = !panelOpen
      sessionStorage.setItem('harness.panel', panelOpen ? '1' : '0')
      paintContextButton()
      if (panelOpen) {
        paintPanel()
        refreshDetails().catch(() => {})
      }
      return
    case 'export': {
      const saved = await call('export', { id: current })
      if (saved) notice('Сессия экспортирована в JSON.')
      return
    }
    case 'close':
      dialog.close()
      return
    case 'closeViewer':
      closeViewer()
      return
    case 'settings':
      settings()
      return
    case 'appearance':
      appearanceDialog()
      return
    case 'pickTheme':
      setAppearance({ theme: id })
      document
        .querySelectorAll('.themeChoice')
        .forEach((choice) => choice.classList.toggle('active', choice.dataset.id === id))
      return
    case 'pickAccent': {
      setAppearance({ accent: id })
      const input = $('#apAccent')
      if (input) input.value = id
      document
        .querySelectorAll('.accentDot')
        .forEach((dot) => dot.classList.toggle('active', dot.dataset.id === id))
      return
    }
    case 'pickDensity':
      setAppearance({ density: id })
      document
        .querySelectorAll('.segChoice')
        .forEach((choice) => choice.classList.toggle('active', choice.dataset.id === id))
      return
    case 'appearanceReset':
      setAppearance({ ...appearanceDefaults })
      appearanceDialog()
      return
    case 'queue':
      await submitMessage('queue')
      return
    case 'unqueue': {
      if (!current) return
      Object.assign(state, await call('unqueue', { id: current, item: id }))
      renderBar()
      return
    }
    case 'queueResume': {
      if (!current) return
      Object.assign(state, await call('queueResume', { id: current }))
      renderBar()
      return
    }
    case 'ocModels':
      picker(
        false,
        state.providers.accounts.includes('opencode-go') ? 'OpenCode Go · Desktop' : 'OpenCode Desktop'
      )
      return
    case 'apiModels':
      picker(false, 'OpenCode API')
      return
    case 'search':
      search()
      return
    case 'login':
      await call('login')
      notice('Завершите вход в браузере.')
      return
    case 'openCode':
      await call('openCode')
      notice('После входа нажмите «Обновить».')
      return
    case 'key':
    case 'forget':
      el.disabled = true
      const status = $('#status-' + id)
      status.hidden = true
      const previousText = el.textContent
      if (type === 'key') el.textContent = 'Проверяю…'
      try {
        Object.assign(
          state,
          await call('key', { provider: id, key: type === 'key' ? $('#' + id).value : null })
        )
        settings()
        notice(type === 'key' ? 'Ключ проверен и подключён.' : 'Ключ удалён.')
      } catch (e) {
        status.textContent = e.message
        status.hidden = false
        status.scrollIntoView({ block: 'nearest' })
      } finally {
        el.textContent = previousText
        el.disabled = false
      }
      return
    case 'refresh':
      el.disabled = true
      el.textContent = 'Обновляю…'
      Object.assign(state, await call('refresh'))
      settings()
      return
    case 'githubOpen':
      await call('githubOpen')
      return
    case 'githubConnect': {
      el.disabled = true
      const box = $('#status-github')
      const previous = el.textContent
      if (box) box.hidden = true
      el.textContent = 'Проверяю…'
      try {
        state.github = await call('githubConnect', { token: $('#github').value })
        settings()
        notice('GitHub подключён: @' + state.github.login)
      } catch (e) {
        if (box) {
          box.textContent = e.message
          box.hidden = false
          box.scrollIntoView({ block: 'nearest' })
        } else notice(e.message)
      } finally {
        el.textContent = previous
        el.disabled = false
      }
      return
    }
    case 'githubDisconnect':
      el.disabled = true
      try {
        state.github = await call('githubDisconnect')
        settings()
        notice('GitHub отключён.')
      } catch (e) {
        el.disabled = false
        throw e
      }
      return
    case 'githubRefresh':
      el.disabled = true
      el.textContent = 'Проверяю…'
      try {
        state.github = await call('githubRefresh')
        settings()
        notice(
          state.github.warning ||
            (state.github.connected
              ? 'GitHub отвечает: @' + state.github.login
              : 'GitHub не подключён.')
        )
      } catch (e) {
        el.disabled = false
        el.textContent = 'Проверить'
        throw e
      }
      return
    case 'attach':
      return $('#picker').click()
    case 'tools':
      popover(
        el,
        button('attach', 'paperclip', 'Прикрепить файлы') +
          button('project', 'folder-plus', 'Создать проект') +
          button('import', 'import', 'Импорт из ChatGPT') +
          button('appearance', 'palette', 'Настройка Harness') +
          button('settings', 'plug', 'Подключения')
      )
      return
    case 'project':
      popup(
        'Новый проект',
        '<input id="name" maxlength="100" placeholder="Название проекта"><div class="line">' +
          button('pick', 'folder', 'Выбрать папку') +
          '</div><p id="path">По умолчанию Harness создаст отдельную папку проекта.</p><div class="line end"><button data-act="close">Отмена</button><button class="primary" data-act="create">Создать</button></div>'
      )
      return
    case 'pick': {
      const path = await call('pick')
      if (path) {
        $('#path').textContent = path
        $('#path').dataset.path = path
      }
      return
    }
    case 'create': {
      const pid = await call('project', { title: $('#name').value, folder: $('#path').dataset.path })
      dialog.close()
      await sync()
      return select(null, pid)
    }
    case 'toggle':
      if (expanded.has(id)) {
        expanded.delete(id)
        renderNav()
        icons()
        return
      }
      return select(state.chats.find((c) => c.project === id)?.id || null, id)
    case 'new':
      return select(null)
    case 'newHere':
      return select(null, project)
    case 'newProjectChat':
      return select(null, id || null)
    case 'select':
      dialog.close()
      return select(id)
    case 'projectMenu':
    case 'chatMenu':
      actionTarget = { id, project: type === 'projectMenu' }
      popover(
        el,
        button('rename', 'pencil', 'Переименовать') +
          (actionTarget.project
            ? button('open', 'folder-open', 'Открыть папку', id)
            : button('move', 'folder-input', 'Переместить')) +
          '<hr>' +
          button('delete', 'trash-2', 'Удалить')
      )
      menu.lastElementChild.className = 'danger'
      return
    case 'rename': {
      const rows = actionTarget.project ? state.projects : state.chats
      popup(
        'Переименовать',
        '<input id="name" maxlength="100" value="' +
          esc(rows.find((r) => r.id === actionTarget.id).title) +
          '"><div class="line end"><button class="primary" data-act="saveName">Сохранить</button></div>'
      )
      $('#name').select()
      return
    }
    case 'saveName':
      await call('rename', { ...actionTarget, title: $('#name').value })
      dialog.close()
      return sync()
    case 'delete':
      if (await call('delete', actionTarget)) {
        await sync()
        await select(current, project)
      }
      return
    case 'move':
      popup('Переместить чат', '<div class="choices">' + projectChoices('moved') + '</div>')
      return
    case 'moved':
      await call('move', { id: actionTarget.id, project: id })
      dialog.close()
      await sync()
      return select(actionTarget.id)
    case 'chooseProject':
      popover(el, projectChoices('newProjectChat'))
      return
    case 'open':
    case 'folder':
      return call('openFolder', { id: type === 'open' ? id : project })
    case 'import': {
      const result = await call('import', { project })
      if (result) {
        await sync()
        if (result.first) await select(result.first)
        notice('Добавлено чатов · ' + result.count)
      }
      return
    }
    case 'models':
    case 'helper':
      picker(type === 'helper')
      return
    case 'setHelper':
    case 'setModel': {
      const cid = await ensureChat()
      await call('model', { id: cid, helper: type === 'setHelper', route: id })
      dialog.close()
      await sync()
      if (state.running.includes(cid) && type === 'setModel' && chat()?.route === id)
        notice('Новая модель ответит на следующее сообщение')
      promptBox.focus()
      return
    }
    case 'rights':
      popover(
        el,
        (route().startsWith('opencode:')
          ? button('normal', 'shield-check', 'Только текст') +
            button('reader', 'book-open', 'Чтение проекта', '', 'Читать и искать файлы без выполнения команд')
          : button(
              'normal',
              'shield-check',
              'С подтверждением',
              '',
              'Запрашивать разрешение на команды и изменения'
            )) + button('full', 'shield-alert', 'Полный доступ', '', 'Сохранить для этого чата и модели')
      )
      return
    case 'normal':
    case 'reader':
    case 'full':
      const access = await call('access', {
        id: await ensureChat(),
        readOnly: type === 'reader',
        full: type === 'full',
      })
      Object.assign(state, access)
      renderBar()
      return
    case 'memory':
      popover(
        el,
        button(
          'remember',
          'brain',
          group() ? 'Память проекта' : 'Память чатов',
          '',
          group() ? 'Искать по чатам этого проекта' : 'Искать среди чатов без проекта'
        ) + button('isolate', 'lock-keyhole', 'Изолировать чат', '', 'Исключить из поиска по памяти')
      )
      return
    case 'remember':
    case 'isolate':
      await call('memory', { id: await ensureChat(), enabled: type === 'remember' })
      return sync()
    case 'send': {
      if (state.running.includes(current) && !hasInput()) return call('stop', { id: current })
      await submitMessage('send')
      return
    }
  }
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href]')
  if (link) {
    e.preventDefault()
    const href = link.getAttribute('href')
    if (href && !href.trim().startsWith('#'))
      call('openLink', { id: current, href }).catch((err) => notice(err.message))
    return
  }
  const el = e.target.closest('button[data-act]')
  menu.hidden = true
  if (el) act(el.dataset.act, el.dataset.id, el).catch((e) => notice(e.message))
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    menu.hidden = true
    hideSelectionAsk()
    if (!viewer.hidden) {
      closeViewer()
      return
    }
  }
  if (dialog.open) {
    if (e.key === 'Enter' && e.target.id === 'name') $('#body .primary')?.click()
    if (e.key === 'Enter' && e.target.id === 'filter') $('.choices button')?.click()
    if (e.key === 'Enter' && e.target.type === 'password') e.target.nextElementSibling.click()
    return
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === ',' || e.code === 'Comma')) {
    e.preventDefault()
    appearanceDialog()
    return
  }
  if (e.ctrlKey && ['n', 'k'].includes(e.key.toLowerCase())) {
    e.preventDefault()
    act(e.key.toLowerCase() === 'n' ? 'newHere' : 'search').catch((e) => notice(e.message))
  }
  if (e.target === promptBox && e.key === 'Enter' && !e.isComposing) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      if (hasInput() && state?.running?.includes(current) && !state.questions?.[current])
        act('queue').catch((err) => notice(err.message))
      else if (hasInput()) $('#send').click()
      return
    }
    if (!e.shiftKey) {
      e.preventDefault()
      if (hasInput()) $('#send').click()
    }
  }
})
promptBox.oninput = adjust
viewer.addEventListener('click', (e) => {
  if (e.target === viewer || e.target === viewerImage) closeViewer()
})
document.addEventListener('click', (e) => {
  const open = e.target instanceof Element ? e.target.closest('.md-figure-open') : null
  if (!open) return
  const figure = open.closest('.md-figure')
  const img = open.querySelector('img')
  if (!img?.getAttribute('src')) return
  e.preventDefault()
  hideSelectionAsk()
  openViewer(
    img.src,
    figure?.querySelector('.md-figure-caption')?.textContent || figure?.dataset.source || 'Изображение'
  )
})
document.addEventListener('click', async (e) => {
  const button = e.target instanceof Element ? e.target.closest('.code-copy') : null
  if (!button) return
  const code = button.closest('.code-block')?.querySelector('pre')
  if (!code) return
  const ok = await copyToClipboard(code.textContent || '')
  button.classList.toggle('copied', ok)
  button.title = ok ? 'Скопировано' : 'Не удалось скопировать'
  button.innerHTML = svgIcon(ok ? 'check' : 'copy', 15)
  clearTimeout(button._copyTimer)
  button._copyTimer = setTimeout(() => {
    button.classList.remove('copied')
    button.title = 'Скопировать'
    button.innerHTML = svgIcon('copy', 15)
  }, 1600)
})
window.addEventListener('resize', () => {
  menu.hidden = true
  hideSelectionAsk()
})
window.harness.watch(async (data) => {
  if (!state) return
  let navDirty = false
  if (data.info) {
    Object.assign(state, data.info)
    applyAppearance()
    syncLive()
    navDirty = true
    renderBar()
    if (
      dialog.open &&
      $('#openai') &&
      ![...dialog.querySelectorAll('input[type=password]')].some(
        (input) => input.value || input === document.activeElement
      )
    )
      settings()
  }
  if (data.done) {
    if (liveRuns.delete(data.id)) navDirty = true
    liveEvents.delete(data.message)
  }
  if (data.started || data.done) {
    if (data.started) {
      beginLive(data.id, data.message)
      navDirty = true
    }
    if (navDirty) renderNav()
    if (current === data.id) await renderMessages(data.started)
  } else if (data.events) {
    if (trackLive(data.id, data.message, data.events)) navDirty = true
    if (navDirty) renderNav()
    if (current !== data.id) return
    if (!liveEvents.has(data.message)) liveEvents.set(data.message, [])
    liveEvents.get(data.message).push(...data.events)
    if (data.events.some((e) => e.type === 'token_usage')) refreshDetails().catch(() => {})
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = null
        const follow = atBottom()
        for (const [message, events] of liveEvents) {
          const apply = panels.get(message)
          if (apply) {
            apply(events)
            liveEvents.delete(message)
          }
        }
        if (follow) scroll()
      })
  } else if (navDirty) renderNav()
})
panel.hidden = !panelOpen
paintSpeed()
paintContextButton()
sync()
  .then(() => select(state.chats.find((c) => c.id === sessionStorage.getItem('harness.chat'))?.id || null))
  .catch((e) => notice(e.message))
