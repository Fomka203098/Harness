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
      ...chat.messages.map((message) => create('div', 'message', message)),
      create('p', 'conversation-status', 'Сообщения сохранены локально. Подключение ИИ запланировано.'),
    );
  }
  byId('main').scrollTop = 0;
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
      .filter((chat) => [chat.title, ...chat.messages].some((value) => value.toLocaleLowerCase('ru').includes(query)))
      .slice(0, 40);
    results.replaceChildren(...matches.map(chatRow));
    if (!matches.length) results.append(create('p', '', 'Подходящих чатов пока нет.'));
  }
  input.addEventListener('input', showResults);
  showResults();
  openDialog('Поиск по чатам', body);
  input.focus();
}

function openSettings() {
  const list = create('div', 'settings-list');
  for (const [label, description] of [
    ['OpenCode и вход через ChatGPT', 'Подключение запланировано.'],
    ['Импорт чатов ChatGPT', 'Импорт из ZIP-экспорта запланирован.'],
    ['Локальное хранилище', 'Проекты и сообщения сохраняются на этом устройстве.'],
  ]) {
    const item = create('div', 'settings-item');
    item.append(create('strong', '', label), create('small', '', description));
    list.append(item);
  }
  openDialog('Настройки', list);
}

byId('new-chat').addEventListener('click', () => changeSelection(activeProject().id, null, true));
byId('new-project').addEventListener('click', addProject);
byId('find-chat').addEventListener('click', search);
byId('settings').addEventListener('click', openSettings);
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
  if (!message) return;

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
