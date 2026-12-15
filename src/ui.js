const $ = (q) => document.querySelector(q)
const call = window.harness.call
const dialog = $('dialog'),
  menu = $('#menu'),
  promptBox = $('#prompt')
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
const icon = (name) => '<i data-lucide="' + name + '"></i>'
const icons = () => lucide.createIcons()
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
  progress = {},
  actionTarget,
  timeout
const chat = () => state.chats.find((c) => c.id === current)
const group = () => state.projects.find((p) => p.id === project)
const draftKey = () => current || project || 'home'
const route = () => chat()?.route || 'codex:'
const isLocal = () => route().startsWith('codex:')
function modelName(value) {
  const pos = value.indexOf(':'),
    source = value.slice(0, pos),
    name = value.slice(pos + 1)
  if (source === 'codex') return state.account.models.find((m) => m.id === name)?.name || name || 'ChatGPT'
  return providerLabel(source, name) + ' · ' + displayModel(source, name)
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
  $('#heading').textContent = heading
  $('#body').innerHTML = body + '<div class="notice" id="notice" hidden></div>'
  if (!dialog.open) dialog.showModal()
  icons()
  $('#body input:not([type=password])')?.focus()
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
function navrow(act, id, content, active = false, more = '') {
  return (
    '<div class="navrow ' +
    (active ? 'active' : '') +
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
  return navrow(
    'select',
    c.id,
    (state.busy === c.id ? icon('loader-circle') : '') + label(c.title),
    current === c.id,
    'chatMenu'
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
}
function renderBar() {
  const p = group(),
    c = chat(),
    local = isLocal(),
    full = state.full.includes(current)
  $('#crumb').innerHTML =
    (p ? badge(p.title) + label(p.title) + '<span class="slash">/</span>' : '') +
    '<strong>' +
    esc(c?.title || 'Новый чат') +
    '</strong>'
  $('#model').innerHTML = label(modelName(route())) + icon('chevron-down')
  $('#model').title = modelName(route())
  $('#rights').hidden = !local
  $('#rights').className = full ? 'full' : ''
  $('#rights').innerHTML =
    icon(full ? 'shield-alert' : 'shield-check') +
    label(full ? 'Полный доступ' : 'С подтверждением') +
    icon('chevron-down')
  $('#helper').hidden = !local
  $('#helper').innerHTML =
    icon('bot') + label(c?.helper ? c.helper.split('/').at(-1).split(':').at(-1) : 'Помощник')
  $('#helper').title = c?.helper ? modelName(c.helper) : 'Подключить помощника'
  $('#location').innerHTML =
    badge(p?.title || 'Harness') + label(p?.title || 'Без проекта') + icon('chevron-down')
  $('#location').title = p?.folder || state.workspace
  $('#memory').innerHTML = local
    ? icon('brain') + label(c?.memory === 0 ? 'Память отключена' : p ? 'Память проекта' : 'Память чатов')
    : icon('message-square-text') + 'Только текст'
  $('#memory').disabled = !local
  paintSend()
  icons()
}
function paintSend() {
  const stop = !!state.busy && current === state.busy
  const send = $('#send')
  send.disabled = (!!state.busy && !stop) || (!stop && !promptBox.value.trim())
  const name = stop ? 'square' : 'arrow-up'
  send.title = stop ? 'Остановить' : 'Отправить'
  if (send.dataset.icon !== name) {
    send.dataset.icon = name
    send.innerHTML = icon(name)
    icons()
  }
}
function adjust() {
  promptBox.style.height = 'auto'
  promptBox.style.height = Math.min(160, promptBox.scrollHeight) + 'px'
  paintSend()
}
function scroll() {
  $('#feed').scrollTop = $('#feed').scrollHeight
}
function markdown(text) {
  return DOMPurify.sanitize(marked.parse(text, { breaks: true }), {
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
    ],
    ALLOWED_ATTR: [],
  })
}
async function renderMessages() {
  const id = current,
    rows = id ? await call('messages', { id }) : []
  if (current !== id) return
  $('main').classList.toggle('empty', !rows.length)
  $('#messages').innerHTML =
    rows
      .map(
        (m) =>
          '<div class="msg ' +
          m.role +
          '">' +
          (m.role === 'assistant' ? markdown(m.text) + '<small>' + esc(m.model) + '</small>' : esc(m.text)) +
          '</div>'
      )
      .join('') + '<div class="status"></div><div id="stream"></div>'
  stream()
  scroll()
}
function stream() {
  if (!$('#stream')) return
  const running = state.busy && current === state.busy
  $('.status').textContent = running
    ? (progress.status || 'Думаю…') + (progress.detail ? '\n' + progress.detail : '')
    : ''
  $('#stream').textContent = running ? progress.text || '' : ''
}
async function sync() {
  state = await call('state')
  if (current && !chat()) current = null
  if (project && !group()) project = null
  renderNav()
  renderBar()
}
async function select(id, projectId = null) {
  drafts.set(draftKey(), promptBox.value)
  current = id
  project = chat()?.project || projectId
  if (project) expanded.add(project)
  promptBox.value = drafts.get(draftKey()) || ''
  renderNav()
  renderBar()
  adjust()
  await renderMessages()
  promptBox.focus()
}
async function ensureChat() {
  if (!current) {
    const draft = promptBox.value
    drafts.delete(draftKey())
    current = await call('chat', { project })
    await sync()
    promptBox.value = draft
  }
  return current
}
function settings() {
  const a = state.account,
    p = state.providers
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
  popup(
    'Подключения',
    row(
      'circle-user-round',
      'ChatGPT',
      a.loggedIn ? 'Вход через Codex · ' + (a.plan || 'Подключено') : a.error || 'Подписка ChatGPT',
      a.loggedIn ? 'refresh' : 'login',
      a.loggedIn ? 'Обновить' : 'Войти'
    ) +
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
        ? 'Ключи API шифруются системным хранилищем.'
        : 'Системное хранилище недоступно. Ключи действуют до выхода из Harness.') +
      ' Расходы зависят от выбранного сервиса.</p>'
  )
}
function picker(helper, filter = '') {
  let items = []
  if (helper) items.push({ id: '', name: 'Без помощника', note: 'ChatGPT отвечает самостоятельно' })
  else
    items.push(
      { id: 'codex:', name: 'ChatGPT', note: 'Модель по умолчанию в Codex' },
      ...state.account.models.map((m) => ({ id: 'codex:' + m.id, name: m.name, note: 'ChatGPT' }))
    )
  for (const [provider, models] of Object.entries(state.providers.models)) {
    for (const model of models)
      items.push({
        id: provider + ':' + model,
        name: displayModel(provider, model),
        note: providerLabel(provider, model),
      })
  }
  popup(
    helper ? 'Помощник ChatGPT' : 'Выбор модели',
    '<input id="filter" placeholder="Поиск по сервису или модели">' +
      '<p>' +
      (helper
        ? 'ChatGPT сможет отправить одно задание после вашего подтверждения.'
        : 'Модели через OpenCode и API получают последние сообщения чата. Команды на ПК доступны через ChatGPT.') +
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
    case 'close':
      dialog.close()
      return
    case 'settings':
      settings()
      return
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
    case 'tools':
      popover(
        el,
        button('project', 'folder-plus', 'Создать проект') +
          button('import', 'import', 'Импорт из ChatGPT') +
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
      promptBox.focus()
      return
    }
    case 'rights':
      popover(
        el,
        button('normal', 'shield-check', 'С подтверждением', '', 'Запрашивать разрешение на изменения') +
          button('full', 'shield-alert', 'Полный доступ', '', 'Только этот чат до выхода из Harness')
      )
      return
    case 'normal':
    case 'full':
      const access = await call('access', { id: await ensureChat(), full: type === 'full' })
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
      if (state.busy) return call('stop', { id: current })
      const text = promptBox.value.trim()
      if (!text || sending) return
      sending = true
      const cid = await ensureChat().catch((e) => {
        sending = false
        throw e
      })
      progress = {}
      promptBox.value = ''
      drafts.delete(cid)
      adjust()
      try {
        await call('send', { id: cid, text })
      } catch (e) {
        if (current === cid) {
          promptBox.value = text
          adjust()
        } else drafts.set(cid, text)
        if (!state.account.loggedIn && isLocal()) settings()
        throw e
      } finally {
        sending = false
      }
      return
    }
  }
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('button[data-act]')
  menu.hidden = true
  if (el) act(el.dataset.act, el.dataset.id, el).catch((e) => notice(e.message))
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menu.hidden = true
  if (dialog.open) {
    if (e.key === 'Enter' && e.target.id === 'name') $('#body .primary')?.click()
    if (e.key === 'Enter' && e.target.id === 'filter') $('.choices button')?.click()
    if (e.key === 'Enter' && e.target.type === 'password') e.target.nextElementSibling.click()
    return
  }
  if (e.ctrlKey && ['n', 'k'].includes(e.key.toLowerCase())) {
    e.preventDefault()
    act(e.key.toLowerCase() === 'n' ? 'newHere' : 'search').catch((e) => notice(e.message))
  }
  if (e.target === promptBox && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    if (!state.busy) $('#send').click()
  }
})
promptBox.oninput = adjust
window.addEventListener('resize', () => {
  menu.hidden = true
})
window.harness.watch(async (data) => {
  if (!state) return
  if (data.info) {
    Object.assign(state, data.info)
    renderNav()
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
  if (data.started || data.done) {
    await sync()
    if (current === data.id) await renderMessages()
  } else if (data.id) {
    if (data.delta) progress.text = (progress.text || '') + data.delta
    if (data.status) {
      progress.status = data.status
      progress.detail = data.detail
    }
    const feed = $('#feed'),
      bottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80
    stream()
    if (bottom) scroll()
  }
})
sync()
  .then(() => select(null))
  .catch((e) => notice(e.message))
