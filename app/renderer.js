const byId = (id) => document.getElementById(id);
const create = (tag, className = '', text = '') => {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
};

const storageKey = 'kontur.workspace.v1';
const initialState = {
  projects: [
    { id: 'personal', name: 'Личное пространство', color: '', instructions: '' },
    { id: 'application', name: 'Разработка приложения', color: 'plum', instructions: '' },
    { id: 'notes', name: 'Идеи и заметки', color: 'clay', instructions: '' },
  ],
  chats: [],
  projectId: 'personal',
  chatId: null,
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved?.projects) && saved.projects.length && Array.isArray(saved.chats)) {
      return saved;
    }
  } catch (error) {
    console.error('Unable to read local workspace', error);
  }
  return structuredClone(initialState);
}

const state = loadState();
const expandedProjects = new Set(Array.isArray(state.expandedProjects) ? state.expandedProjects : [state.projectId]);
const draftSessions = new Map();
const chatPermissions = new Map();
let updatingAccess = false;
const dialog = byId('dialog');
const dialogBody = byId('dialog-body');
const prompt = byId('prompt');
const draftByChat = new Map();
let submitDialog;
let noticeTimer;
let connection = { signedIn: false, sharing: false, registered: false, email: '' };
let catalog = [];
let accountAction = '';
let accountError = '';
let pendingChatId = null;
const chatErrors = new Map();
const openTabs = new Set(state.chatId ? [state.chatId] : []);
const activityByChat = new Map();
let localStatus = {};
let checkingLocal = false;
let projectStatusRequest = 0;
let fileRequest = 0;
const fileLocations = new Map();
const actionLabels = {
  list: 'Список файлов', read: 'Чтение файла', write: 'Запрос на запись файла',
  terminal: 'Запрос на запуск команды', host_terminal: 'Запрос команды на компьютере', screen: 'Запрос снимка экрана',
  click: 'Запрос клика', type_text: 'Запрос ввода текста',
};

const messageText = (message) => typeof message === 'string' ? message : message.content;
const messageRole = (message) => typeof message === 'string' ? 'user' : message.role;

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch (error) {
    console.error('Unable to save workspace', error);
    notify('Хранилище недоступно. Изменения сохранены до закрытия окна.');
  }
}

function notify(message) {
  const notice = byId('notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
}

function activeProject() {
  return state.projects.find((project) => project.id === state.projectId) ?? state.projects[0];
}

function activeChat() {
  return state.chats.find((chat) => chat.id === state.chatId && chat.projectId === activeProject().id);
}

function draftKey() {
  return activeChat()?.id ?? activeProject().id;
}

function chatScope() {
  const project = activeProject().id;
  const chat = activeChat();
  if (chat) return { project, chat: chat.id };
  if (!draftSessions.has(project)) draftSessions.set(project, crypto.randomUUID());
  return { project, chat: draftSessions.get(project) };
}

function scopeKey(scope) {
  return scope.project + ':' + scope.chat;
}

function readChatAccess() {
  const scope = chatScope();
  window.localTools.chatAccess(scope).then((result) => {
    if (!result.ok || updatingAccess) return;
    chatPermissions.set(scopeKey(scope), result.value);
    renderChatAccess();
  }).catch(() => {});
}

function renderChatAccess() {
  const scope = chatScope();
  const enabled = chatPermissions.get(scopeKey(scope)) === true;
  const access = byId('chat-access');
  access.setAttribute('aria-pressed', String(enabled));
  access.disabled = updatingAccess || (!enabled && pendingChatId === scope.chat);
  byId('chat-access-label').textContent = enabled ? 'Полный локальный доступ' : 'С подтверждением';
  byId('chat-access-panel').disabled = access.disabled;
  byId('chat-access-panel').textContent = enabled ? 'Отозвать доступ' : 'Дать полный локальный доступ';
  byId('chat-access-status').textContent = enabled
    ? 'Команды и запись в доступных папках выполняются без отдельных подтверждений.'
    : 'Команды и запись требуют подтверждения.';
}

async function changeChatAccess() {
  const scope = chatScope();
  const key = scopeKey(scope);
  if (updatingAccess) return;
  updatingAccess = true;
  renderChatAccess();
  try {
    const result = await window.localTools.setChatAccess({ ...scope, enabled: !chatPermissions.get(key) });
    if (result.ok) chatPermissions.set(key, result.value);
    else notify(result.error);
  } catch {
    notify('Не удалось изменить доступ к чату.');
  } finally {
    updatingAccess = false;
    renderChatAccess();
  }
}

function rememberExpanded() {
  state.expandedProjects = [...expandedProjects];
}

function toggleProject(project) {
  if (expandedProjects.has(project.id)) {
    expandedProjects.delete(project.id);
  } else {
    expandedProjects.add(project.id);
  }
  rememberExpanded();
  if (expandedProjects.has(project.id) && project.id !== activeProject().id) {
    changeSelection(project.id);
  } else {
    save();
    render();
  }
  byId('project-' + project.id)?.focus();
}

function changeSelection(projectId, chatId = null, focus = false) {
  draftByChat.set(draftKey(), prompt.value);
  state.projectId = projectId;
  state.chatId = chatId;
  expandedProjects.add(projectId);
  rememberExpanded();
  if (chatId) {
    openTabs.add(chatId);
    const index = state.chats.findIndex((chat) => chat.id === chatId);
    if (index > 0) state.chats.unshift(...state.chats.splice(index, 1));
  }
  save();
  render();
  prompt.value = draftByChat.get(draftKey()) ?? '';
  byId('conversation').scrollTop = byId('conversation').scrollHeight;
  if (focus) prompt.focus();
  refreshLocalStatus();
  readChatAccess();
}

function row(title, marker, select, current = false) {
  const button = create('button', 'nav-row');
  marker.setAttribute('aria-hidden', 'true');
  button.append(marker, create('span', 'row-name', title));
  button.title = title;
  button.setAttribute('aria-current', String(current));
  button.addEventListener('click', select);
  return button;
}

function projectMarker(project) {
  return create('span', 'project-dot ' + project.color, Array.from(project.name)[0].toLocaleUpperCase('ru'));
}

function chatRow(chat) {
  return row(chat.title, create('span', 'chat-dot', '◌'), () => {
    if (dialog.open) dialog.close();
    changeSelection(chat.projectId, chat.id);
  }, chat.id === state.chatId);
}

function render() {
  const project = activeProject();
  const chat = activeChat();
  const chats = state.chats.filter((item) => item.projectId === project.id);
  byId('projects').replaceChildren(...state.projects.map((item) => {
    const expanded = expandedProjects.has(item.id);
    const group = create('div', 'project-group');
    const header = row(item.name, projectMarker(item), () => toggleProject(item), item.id === project.id);
    header.id = 'project-' + item.id;
    header.classList.add('project-row');
    header.setAttribute('aria-expanded', String(expanded));
    header.setAttribute('aria-controls', 'chats-' + item.id);
    header.prepend(create('span', 'project-chevron', expanded ? '⌄' : '›'));
    header.firstChild.setAttribute('aria-hidden', 'true');
    const children = create('div', 'project-chats');
    children.id = 'chats-' + item.id;
    children.hidden = !expanded;
    const projectChats = state.chats.filter((entry) => entry.projectId === item.id);
    const newChat = row('Новый чат', create('span', 'chat-dot', '+'), () => changeSelection(item.id, null, true));
    newChat.classList.add('project-new-chat');
    children.append(newChat, ...projectChats.map(chatRow));
    group.append(header, children);
    return group;
  }));
  byId('project-rail').replaceChildren(...state.projects.map((item) => {
    const button = create('button', '', Array.from(item.name)[0].toLocaleUpperCase('ru'));
    button.title = item.name;
    button.setAttribute('aria-label', item.name);
    button.setAttribute('aria-current', String(item.id === project.id));
    button.onclick = () => changeSelection(item.id);
    return button;
  }));
  byId('recent').replaceChildren(...state.chats.slice(0, 25).map((item) => {
    const button = chatRow(item);
    const owner = state.projects.find((entry) => entry.id === item.projectId);
    if (owner) button.title = item.title + ' · ' + owner.name;
    return button;
  }));
  if (!state.chats.length) byId('recent').append(create('p', 'empty-nav', 'Открытые чаты появятся здесь'));

  byId('breadcrumb').replaceChildren(
    projectMarker(project), create('strong', '', project.name),
    create('span', '', '/'), create('span', 'breadcrumb-session', chat?.title ?? 'Новая сессия'),
  );
  byId('project-label').textContent = project.name;
  byId('context-name').textContent = project.name;
  byId('context-count').textContent = 'Чатов: ' + chats.length;
  byId('context-icon').replaceWith(projectMarker(project));
  document.querySelector('.context-project .project-dot').id = 'context-icon';
  byId('context-instructions').textContent = project.instructions || 'Добавь правила, общие для всех чатов проекта.';

  byId('welcome').hidden = Boolean(chat);
  const conversation = byId('conversation');
  conversation.hidden = !chat;
  document.querySelector('.workspace').classList.toggle('in-chat', Boolean(chat));
  if (chat) {
    conversation.replaceChildren(
      ...chat.messages.map((message) => create('div', 'message ' + messageRole(message), messageText(message))),
    );
    if (pendingChatId === chat.id) {
      conversation.append(create('p', 'conversation-status', 'ChatGPT готовит ответ…'));
    } else if (chatErrors.has(chat.id) || chat.messages.length && messageRole(chat.messages.at(-1)) === 'user') {
      const error = create('div', 'conversation-status');
      error.append(create('p', '', chatErrors.get(chat.id) ?? 'Ответ можно запросить из этого чата.'));
      const retry = create('button', 'text-button', connection.sharing ? 'Запросить ответ' : 'Подключить ChatGPT');
      retry.type = 'button';
      retry.disabled = Boolean(pendingChatId);
      retry.addEventListener('click', () => connection.sharing ? requestReply(chat, project) : openSettings());
      error.append(retry);
      conversation.append(error);
    }
  }
  byId('composer').querySelector('.send').hidden = Boolean(pendingChatId);
  const tabs = Array.from(openTabs, (id) => state.chats.find((item) => item.id === id)).filter(Boolean);
  byId('session-tabs').replaceChildren(...tabs.map((item) => {
    const tab = create('div', item.id === chat?.id ? 'session-tab selected' : 'session-tab');
    const label = create('button', 'tab-label', item.title);
    label.title = item.title;
    label.onclick = () => changeSelection(item.projectId, item.id);
    const close = create('button', 'tab-close', '×');
    close.setAttribute('aria-label', 'Закрыть вкладку ' + item.title);
    close.onclick = () => {
      openTabs.delete(item.id);
      if (item.id === state.chatId) changeSelection(project.id);
      else render();
    };
    tab.append(label, close);
    return tab;
  }));
  if (!chat) {
    byId('session-tabs').append(create('span', 'session-tab selected draft-tab', 'Новая сессия'));
  }
  byId('stop-run').hidden = !pendingChatId;
  renderChatAccess();
  renderConnection();
  renderLocalStatus();
}

function setContext(visible) {
  const toggle = byId('toggle-context');
  toggle.setAttribute('aria-expanded', String(visible));
  byId('context').hidden = !visible;
  document.querySelector('.shell').classList.toggle('context-closed', !visible);
}

function openDialog(title, body, onSubmit) {
  byId('dialog-title').textContent = title;
  dialogBody.replaceChildren(body);
  byId('dialog-actions').hidden = !onSubmit;
  submitDialog = onSubmit;
  if (!dialog.open) dialog.showModal();
}

function field(label, input) {
  const wrapper = create('label', 'dialog-field');
  wrapper.append(create('span', '', label), input);
  return wrapper;
}

function addProject() {
  const input = create('input');
  input.required = true;
  input.maxLength = 72;
  openDialog('Новый проект', field('Название проекта', input), () => {
    const name = input.value.trim();
    if (!name) return false;
    const id = crypto.randomUUID();
    state.projects.push({ id, name, color: '', instructions: '' });
    changeSelection(id);
    return true;
  });
  input.focus();
}

function editInstructions() {
  const project = activeProject();
  const input = create('textarea');
  input.maxLength = 4000;
  input.value = project.instructions;
  openDialog('Инструкции проекта', field('Общие правила для чатов', input), () => {
    project.instructions = input.value.trim();
    save();
    render();
    return true;
  });
  input.focus();
}

function search() {
  const input = create('input');
  input.type = 'search';
  const results = create('div', 'search-results');
  const body = create('div');
  body.append(field('Название или текст сообщения', input), results);
  function showResults() {
    const query = input.value.trim().toLocaleLowerCase('ru');
    const matches = state.chats
      .filter((chat) => [chat.title, ...chat.messages.map(messageText)].some((value) => value.toLocaleLowerCase('ru').includes(query)))
      .slice(0, 40);
    results.replaceChildren(...matches.map(chatRow));
    if (!matches.length) results.append(create('p', '', 'Подходящих чатов пока нет.'));
  }
  input.addEventListener('input', showResults);
  showResults();
  openDialog('Поиск по чатам', body);
  input.focus();
}

function renderConnection() {
  const button = byId('connect-chatgpt');
  button.hidden = connection.signedIn;
  button.disabled = Boolean(accountAction);
  byId('account-name').textContent = connection.signedIn ? connection.email || 'ChatGPT' : 'Локальный профиль';
  byId('account-detail').textContent = connection.sharing ? 'Используется подписка ChatGPT' : 'Настройки приложения';
  const selected = catalog.find((model) => model.id === state.modelId);
  byId('model-name').textContent = selected?.name ?? (connection.sharing ? 'Выбрать модель' : 'Подключить ChatGPT');
}

function refreshSettings() {
  render();
  if (dialog.open && byId('dialog-title').textContent === 'Настройки') openSettings();
}

async function listModels() {
  const result = await window.chatgpt.models();
  if (!result.ok) {
    accountError = result.error;
    return;
  }
  catalog = result.value;
  if (!catalog.some((model) => model.id === state.modelId)) {
    state.modelId = catalog[0]?.id;
    save();
  }
  if (!catalog.length) accountError = 'ChatGPT не вернул доступных моделей для этого подключения.';
}

async function runAccountAction(action, label) {
  if (accountAction || pendingChatId) return;
  accountAction = label;
  accountError = '';
  refreshSettings();
  try {
    await action();
  } catch {
    accountError = 'Не удалось завершить действие. Попробуй ещё раз.';
  } finally {
    accountAction = '';
    refreshSettings();
  }
}

async function connectAccount(newAccount = false) {
  await runAccountAction(async () => {
    const result = await window.chatgpt.signIn(newAccount);
    if (!result.ok) {
      accountError = result.error;
      return;
    }
    connection = result.value;
    catalog = [];
    if (connection.sharing) await listModels();
    if (connection.sharing && !accountError) notify('Подписка ChatGPT подключена.');
  }, 'Заверши подключение в браузере…');
}

function openSettings() {
  const list = create('div', 'settings-list');
  const account = create('div', 'settings-item');
  account.append(create('strong', '', 'Подписка ChatGPT'));
  const description = connection.sharing
    ? 'Подключена · ' + (connection.email || 'аккаунт ChatGPT')
    : connection.signedIn
      ? 'Разреши Harness пользоваться твоей подпиской в браузере.'
      : 'Войди через ChatGPT, чтобы использовать лимиты своей подписки.';
  account.append(create('small', '', description));

  if (catalog.length) {
    const select = create('select');
    select.setAttribute('aria-label', 'Модель ChatGPT');
    for (const model of catalog) {
      const option = create('option', '', model.name);
      option.value = model.id;
      select.append(option);
    }
    select.value = state.modelId;
    select.disabled = Boolean(accountAction || pendingChatId);
    select.addEventListener('change', () => {
      state.modelId = select.value;
      save();
      renderConnection();
    });
    account.append(select);
  }

  const controls = create('div', 'settings-controls');
  function button(label, action, style = 'outline-button', availableWhileBusy = false) {
    const control = create('button', style, label);
    control.type = 'button';
    control.disabled = !availableWhileBusy && Boolean(accountAction || pendingChatId);
    control.addEventListener('click', action);
    controls.append(control);
    return control;
  }
  if (!connection.signedIn) {
    const signIn = button('Continue with ChatGPT', () => connectAccount(), 'primary-button');
    signIn.setAttribute('data-oai-siwc-button', '');
    if (connection.registered) button('Другой аккаунт', () => connectAccount(true));
  } else {
    button('Подключить заново', () => connectAccount());
    button('Выйти', () => runAccountAction(async () => {
      const result = await window.chatgpt.signOut();
      if (!result.ok) {
        accountError = result.error;
        return;
      }
      connection = result.value.status;
      catalog = [];
      if (!result.value.revoked) accountError = 'Локальный вход завершён. Отключение на стороне ChatGPT не подтверждено.';
    }, 'Завершаю подключение…'));
    if (connection.sharing && !catalog.length) {
      button('Обновить модели', () => runAccountAction(listModels, 'Загружаю модели…'));
    }
  }
  button('Управлять расходом', async () => {
    const result = await window.chatgpt.manageUsage();
    if (!result.ok) notify(result.error);
  }, 'outline-button', true);
  account.append(controls);
  if (accountAction || accountError) {
    const status = create('p', 'settings-status', accountAction || accountError);
    status.setAttribute('role', 'status');
    account.append(status);
  }

  const imports = create('div', 'settings-item');
  imports.append(create('strong', '', 'Импорт чатов ChatGPT'), create('small', '', 'Импорт из ZIP-экспорта запланирован.'));
  list.append(account, imports);
  openDialog('Настройки', list);
}

async function requestReply(chat, project) {
  if (pendingChatId) return;
  if (!connection.sharing || !state.modelId || !catalog.some((model) => model.id === state.modelId)) {
    chatErrors.set(chat.id, 'Сообщение сохранено. Выбери подключение и модель ChatGPT для ответа.');
    render();
    openSettings();
    return;
  }

  pendingChatId = chat.id;
  chatErrors.delete(chat.id);
  render();
  byId('conversation').scrollTop = byId('conversation').scrollHeight;
  try {
    const result = await window.chatgpt.reply({
      model: state.modelId,
      project: project.id,
      chat: chat.id,
      messages: chat.messages.slice(-60).map((message) => ({ role: messageRole(message), content: messageText(message) })),
      instructions: project.instructions,
    });
    if (result.ok) {
      chat.messages.push({ role: 'assistant', content: result.value });
      save();
    } else {
      chatErrors.set(chat.id, result.error);
      const refreshed = await window.chatgpt.status();
      if (refreshed.ok) connection = refreshed.value;
    }
  } catch {
    chatErrors.set(chat.id, 'Не удалось получить ответ от ChatGPT. Попробуй ещё раз.');
  } finally {
    pendingChatId = null;
    refreshSettings();
    if (activeChat()?.id === chat.id) byId('conversation').scrollTop = byId('conversation').scrollHeight;
  }
}

async function loadConnection() {
  await runAccountAction(async () => {
    const result = await window.chatgpt.status();
    if (!result.ok) {
      accountError = result.error;
      return;
    }
    connection = result.value;
    if (connection.sharing) await listModels();
  }, 'Проверяю подключение…');
}

function renderLocalStatus() {
  const project = activeProject();
  const status = localStatus.project === project.id ? localStatus : {};
  byId('workspace-project').textContent = project.name + ' / Локально';
  byId('workspace-path').textContent = status.path || '';
  byId('folder-status').textContent = status.path || 'Папка не выбрана.';
  byId('revoke-folder').hidden = !status.path;
  byId('choose-folder').disabled = checkingLocal || status.workspaceAvailable !== true;
  byId('file-tools-status').textContent = status.workspaceAvailable === false
    ? 'Изоляция проекта недоступна на этой системе.'
    : status.path ? 'Файлы проекта доступны. Режим записи и команд задаётся для текущего чата.'
      : 'Команды для рабочего стола, документов и загрузок доступны из чата. Для файлов проекта выбери папку.';

  byId('desktop-status').textContent = localStatus.desktopActive
    ? 'Wayland: доступ включён. Снимки, клики и ввод требуют разрешения.'
    : localStatus.desktopAvailable === false ? 'Поддерживается в сеансе Linux Wayland.' : 'Доступ выключен.';
  const desktop = byId('toggle-desktop');
  desktop.textContent = localStatus.desktopActive ? 'Завершить доступ' : 'Поделиться через Wayland';
  desktop.disabled = checkingLocal || localStatus.desktopAvailable !== true;
  byId('tools-button').classList.toggle('desktop-active', Boolean(localStatus.desktopActive));
  byId('tools-button').querySelector('span').textContent = localStatus.desktopActive ? 'Экран подключён' : 'Разрешения';

  const activity = activityByChat.get(activeChat()?.id) ?? [];
  byId('tool-activity').replaceChildren(...(activity.length ? activity : ['Здесь появятся запросы агента.'])
    .map((label) => create('p', '', label)));
}

async function refreshLocalStatus() {
  const project = activeProject().id;
  const request = ++projectStatusRequest;
  try {
    const result = await window.localTools.status(project);
    if (result.ok && request === projectStatusRequest && project === activeProject().id) {
      localStatus = { ...result.value, project };
      renderLocalStatus();
      if (!byId("browser-panel").hidden) browseFiles();
    }
  } catch {
    // The local service can become unavailable if the app is closing.
  }
}

async function changeLocalStatus(action) {
  if (checkingLocal) return;
  checkingLocal = true;
  renderLocalStatus();
  try {
    const result = await action(activeProject().id);
    if (!result.ok) notify(result.error);
  } catch {
    notify('Не удалось изменить разрешение.');
  } finally {
    checkingLocal = false;
    await refreshLocalStatus();
    renderLocalStatus();
  }
}

async function browseFiles(location = fileLocations.get(activeProject().id) ?? { path: '.', action: 'list' }) {
  const project = activeProject().id;
  const request = ++fileRequest;
  const entries = byId('file-entries');
  byId('file-location').textContent = location.path === '.' ? 'Рабочая папка' : location.path;
  byId('file-up').disabled = location.path === '.';
  if (!localStatus.path || localStatus.project !== project) {
    entries.replaceChildren(create('p', '', 'Сначала выбери рабочую папку во вкладке «Проект».'));
    return;
  }
  fileLocations.set(project, location);
  entries.replaceChildren(create('p', '', 'Загружаю…'));
  try {
    const result = await window.localTools.browse({ project, ...location });
    if (request !== fileRequest || project !== activeProject().id) return;
    if (!result.ok || result.value.startsWith('Action failed:')) {
      entries.replaceChildren(create('p', '', 'Не удалось прочитать файл или папку.'));
      return;
    }
    if (location.action === 'read') {
      entries.replaceChildren(create('pre', 'file-preview', result.value));
      return;
    }
    const items = JSON.parse(result.value);
    const buttons = items.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)).map((item) => {
      const button = create('button', 'nav-row', (item.directory ? '▸ ' : '· ') + item.name);
      button.title = item.name;
      button.onclick = () => {
        const path = location.path === '.' ? item.name : location.path + '/' + item.name;
        browseFiles({ path, action: item.directory ? 'list' : 'read' });
      };
      return button;
    });
    entries.replaceChildren(...(buttons.length ? buttons : [create('p', '', 'Папка пуста.')]));
  } catch {
    if (request === fileRequest) entries.replaceChildren(create('p', '', 'Не удалось открыть рабочую папку.'));
  }
}

byId('file-up').onclick = () => {
  const current = fileLocations.get(activeProject().id)?.path ?? '.';
  browseFiles({ path: current.split('/').slice(0, -1).join('/') || '.', action: 'list' });
};

function openPanel(panel) {
  setContext(true);
  for (const button of document.querySelectorAll('[data-panel]')) {
    const selected = panel === button.dataset.panel;
    button.setAttribute('aria-current', String(selected));
    byId(button.dataset.panel).hidden = !selected;
  }
  if (panel === 'browser-panel') browseFiles();
}

for (const button of document.querySelectorAll('[data-panel]')) {
  button.onclick = () => openPanel(button.dataset.panel);
}
byId('choose-folder').onclick = () => changeLocalStatus(window.localTools.chooseWorkspace);
byId('revoke-folder').onclick = () => changeLocalStatus(window.localTools.revokeWorkspace);
byId('toggle-desktop').onclick = () => changeLocalStatus(localStatus.desktopActive
  ? window.localTools.disableDesktop : window.localTools.enableDesktop);
function setSidebar(visible) {
  document.querySelector('.shell').classList.toggle('sidebar-closed', !visible);
  byId('show-sidebar').hidden = visible;
}

byId('hide-sidebar').onclick = () => { setSidebar(false); byId('show-sidebar').focus(); };
byId('show-sidebar').onclick = () => { setSidebar(true); byId('hide-sidebar').focus(); };
byId('tab-new').onclick = () => changeSelection(activeProject().id, null, true);
byId('command-search').onclick = search;
byId('chat-access').onclick = changeChatAccess;
byId('chat-access-panel').onclick = changeChatAccess;
byId('tools-button').onclick = () => openPanel('tools-panel');
byId('stop-run').onclick = () => window.localTools.stop();
byId('rail-settings').onclick = openSettings;
byId('home-button').onclick = () => changeSelection(activeProject().id, null, true);
window.localTools.onActivity((name) => {
  if (!pendingChatId || !Object.hasOwn(actionLabels, name)) return;
  const activity = activityByChat.get(pendingChatId) ?? [];
  activityByChat.set(pendingChatId, [...activity.slice(-19), actionLabels[name]]);
  renderLocalStatus();
});
window.addEventListener('focus', refreshLocalStatus);

byId('new-chat').addEventListener('click', () => changeSelection(activeProject().id, null, true));
byId('new-project').addEventListener('click', addProject);
byId('find-chat').addEventListener('click', search);
byId('settings').addEventListener('click', openSettings);
byId('composer-model').addEventListener('click', openSettings);
byId('connect-chatgpt').addEventListener('click', () => {
  openSettings();
  connectAccount();
});
byId('close-dialog').addEventListener('click', () => dialog.close());
byId('edit-instructions').addEventListener('click', editInstructions);
byId('toggle-context').addEventListener('click', () => setContext(byId('context').hidden));
byId('close-context').addEventListener('click', () => {
  setContext(false);
  byId('toggle-context').focus();
});
byId('dialog-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (submitDialog?.()) dialog.close();
});
byId('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  const message = prompt.value.trim();
  if (!message || pendingChatId) return;

  const key = draftKey();
  let chat = activeChat();
  if (!chat) {
    const title = message.replace(/\s+/g, ' ');
    const characters = Array.from(title);
    chat = {
      id: chatScope().chat,
      projectId: activeProject().id,
      title: characters.length > 50 ? characters.slice(0, 50).join('') + '…' : title,
      messages: [],
    };
    draftSessions.delete(chat.projectId);
    state.chatId = chat.id;
    openTabs.add(chat.id);
  } else {
    state.chats.splice(state.chats.indexOf(chat), 1);
  }
  chat.messages.push(message);
  state.chats.unshift(chat);
  draftByChat.delete(key);
  prompt.value = '';
  save();
  render();
  byId('conversation').scrollTop = byId('conversation').scrollHeight;
  prompt.focus();
  requestReply(chat, activeProject());
});
prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    byId('composer').requestSubmit();
  }
});
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || dialog.open) return;
  const key = event.key.toLowerCase();
  if (key === 'n') {
    event.preventDefault();
    changeSelection(activeProject().id, null, true);
  }
  if (key === 'k') {
    event.preventDefault();
    search();
  }
});

render();
setContext(!matchMedia('(max-width: 930px)').matches);
loadConnection();
refreshLocalStatus();
readChatAccess();
