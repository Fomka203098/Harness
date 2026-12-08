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

function changeSelection(projectId, chatId = null, focus = false) {
  draftByChat.set(draftKey(), prompt.value);
  state.projectId = projectId;
  state.chatId = chatId;
  save();
  render();
  prompt.value = draftByChat.get(draftKey()) ?? '';
  byId('main').scrollTop = 0;
  if (focus) prompt.focus();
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
  byId('projects').replaceChildren(...state.projects.map((item) => (
    row(item.name, projectMarker(item), () => changeSelection(item.id), item.id === project.id)
  )));
  byId('recent').replaceChildren(...chats.map(chatRow));
  if (!chats.length) byId('recent').append(create('p', 'empty-nav', 'Чаты проекта появятся здесь'));

  byId('breadcrumb').replaceChildren(
    create('span', '', 'Проекты'),
    create('span', '', '/'),
    create('strong', '', project.name),
  );
  byId('project-label').textContent = project.name;
  byId('context-name').textContent = project.name;
  byId('context-count').textContent = 'Чатов: ' + chats.length;
  byId('context-icon').replaceWith(projectMarker(project));
  document.querySelector('.context-project .project-dot').id = 'context-icon';
  byId('context-instructions').textContent = project.instructions || 'Добавь правила, общие для всех чатов проекта.';

  byId('welcome').hidden = Boolean(chat);
  byId('suggestions').hidden = Boolean(chat);
  const conversation = byId('conversation');
  conversation.hidden = !chat;
  document.querySelector('.workspace').classList.toggle('in-chat', Boolean(chat));
  if (chat) {
    conversation.replaceChildren(
      create('h1', '', chat.title),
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
  byId('composer').querySelector('.send').disabled = Boolean(pendingChatId);
  renderConnection();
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
  byId('main').scrollTop = byId('main').scrollHeight;
  try {
    const result = await window.chatgpt.reply({
      model: state.modelId,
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
    if (activeChat()?.id === chat.id) byId('main').scrollTop = byId('main').scrollHeight;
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
      id: crypto.randomUUID(),
      projectId: activeProject().id,
      title: characters.length > 50 ? characters.slice(0, 50).join('') + '…' : title,
      messages: [],
    };
    state.chatId = chat.id;
  } else {
    state.chats.splice(state.chats.indexOf(chat), 1);
  }
  chat.messages.push(message);
  state.chats.unshift(chat);
  draftByChat.delete(key);
  prompt.value = '';
  save();
  render();
  byId('main').scrollTop = byId('main').scrollHeight;
  prompt.focus();
  requestReply(chat, activeProject());
});
prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    byId('composer').requestSubmit();
  }
});
for (const button of byId('suggestions').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    prompt.value = button.dataset.prompt;
    prompt.focus();
  });
}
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
