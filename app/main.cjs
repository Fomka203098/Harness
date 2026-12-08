const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const chatgpt = require('./chatgpt.cjs');
const local = require('./local-tools.cjs');
let currentRun = null;
const fullAccess = new Set();

app.setName('Harness');

const legacyProfile = path.join(app.getPath('appData'), 'Контур');
const newProfile = path.join(app.getPath('appData'), 'Harness');
// Reuse the original profile so the renamed app can open existing projects and chats.
if (app.getPath('userData') === newProfile && !existsSync(newProfile) && existsSync(legacyProfile)) {
  app.setPath('userData', legacyProfile);
}

const appFile = path.join(__dirname, 'index.html');
const appUrl = pathToFileURL(appFile).href;

function handle(channel, action, errorText) {
  ipcMain.handle(channel, async (event, input) => {
    if (event.senderFrame?.url !== appUrl || event.senderFrame !== event.sender.mainFrame) {
      return { ok: false, error: 'Действие доступно в основном окне Harness.' };
    }
    try {
      return { ok: true, value: await action(input, event.sender) };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof chatgpt.ChatGPTError
          ? error.message
          : errorText,
      };
    }
  });
}

function handleChatGPT(channel, action) {
  handle('chatgpt:' + channel, action, 'Не удалось связаться с ChatGPT. Проверь подключение и повтори попытку.');
}

function handleLocal(channel, action) {
  handle('local:' + channel, action, 'Действие недоступно или не было разрешено.');
}

function verifyProject(project) {
  if (typeof project !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(project)) {
    throw new chatgpt.ChatGPTError('Не удалось определить проект.');
  }
}

function chatScope(sender, project, chat) {
  verifyProject(project);
  if (typeof chat !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(chat)) {
    throw new chatgpt.ChatGPTError('Не удалось определить чат.');
  }
  return sender.id + ':' + project + ':' + chat;
}

handleLocal('chat-access', ({ project, chat }, sender) => fullAccess.has(chatScope(sender, project, chat)));
handleLocal('set-chat-access', async ({ project, chat, enabled }, sender) => {
  const scope = chatScope(sender, project, chat);
  if (enabled === false) {
    if (fullAccess.delete(scope) && currentRun?.scope === scope) cancelRun();
    return false;
  }
  if (enabled !== true || !local.workspaceAvailable()) return false;
  if (fullAccess.has(scope)) return true;
  if (currentRun?.scope === scope) {
    throw new chatgpt.ChatGPTError('Заверши или останови текущую задачу, чтобы включить доступ.');
  }
  const answer = await dialog.showMessageBox(BrowserWindow.fromWebContents(sender), {
    type: 'warning',
    title: 'Полный локальный доступ для чата',
    message: 'Разрешить этому чату выполнять локальные действия без отдельных подтверждений?',
    detail: 'Агент сможет читать и изменять файлы в папке проекта, на рабочем столе, в «Документах» и «Загрузках». Вывод команд может передаваться ChatGPT. Команды выполняются без сети и прав администратора. Доступ к экрану и вводу управляется отдельно. Разрешение действует до закрытия окна Harness или отзыва.',
    buttons: ['Разрешить для этого чата', 'Отмена'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (answer.response === 0 && !sender.isDestroyed()) fullAccess.add(scope);
  return fullAccess.has(scope);
});

function cancelRun() {
  currentRun?.controller.abort();
}

async function localStatus(project) {
  verifyProject(project);
  return {
    path: local.workspace(project),
    workspaceAvailable: local.workspaceAvailable(),
    desktopAvailable: local.desktopAvailable(),
    desktopActive: await local.desktopStatus(),
  };
}

handleLocal('status', localStatus);
handleLocal('browse', ({ project, action, path: file }) => {
  verifyProject(project);
  return local.browse(project, action, file);
});
handleLocal('choose-workspace', async (project, sender) => {
  verifyProject(project);
  if (!local.workspaceAvailable()) return localStatus(project);
  await local.chooseWorkspace(BrowserWindow.fromWebContents(sender), project);
  return localStatus(project);
});
handleLocal('revoke-workspace', (project) => {
  verifyProject(project);
  if (currentRun?.project === project) cancelRun();
  local.revokeWorkspace(project);
  return localStatus(project);
});
handleLocal('enable-desktop', async (project) => {
  verifyProject(project);
  await local.startDesktop();
  return localStatus(project);
});
handleLocal('disable-desktop', (project) => {
  verifyProject(project);
  cancelRun();
  local.closeDesktop();
  return localStatus(project);
});
handleLocal('stop', cancelRun);

handleChatGPT('status', chatgpt.status);
handleChatGPT('sign-in', (newAccount) => chatgpt.signIn(newAccount === true));
handleChatGPT('sign-out', chatgpt.signOut);
handleChatGPT('models', chatgpt.models);
handleChatGPT('manage-usage', chatgpt.manageUsage);
handleChatGPT('reply', async (input, sender) => {
  const { model, messages, instructions, project, chat } = input ?? {};
  const valid = typeof model === 'string' && /^[a-zA-Z0-9._:-]{1,120}$/.test(model)
    && Array.isArray(messages) && messages.length >= 1 && messages.length <= 60
    && messages.every((entry) => entry && ['user', 'assistant'].includes(entry.role)
      && typeof entry.content === 'string' && entry.content.length <= 100_000)
    && messages.at(-1).role === 'user' && typeof instructions === 'string' && instructions.length <= 4000;
  if (!valid) throw new chatgpt.ChatGPTError('Не удалось подготовить сообщение для ChatGPT.');
  const scope = chatScope(sender, project, chat);
  if (currentRun) throw new chatgpt.ChatGPTError('Дождись завершения текущей задачи или останови её.');
  const controller = new AbortController();
  const run = { controller, project, scope };
  currentRun = run;
  const window = BrowserWindow.fromWebContents(sender);
  const autoApprove = () => fullAccess.has(scope);
  try {
    return await chatgpt.reply({
      model, messages, instructions, signal: controller.signal, automaticAccess: autoApprove(),
      tools: local.approvedTools(project),
      runTool: local.toolRunner({ window, project, signal: controller.signal, autoApprove }),
      report: (name) => {
        if (!sender.isDestroyed()) sender.send('local:activity', name);
      },
    });
  } finally {
    if (currentRun === run) currentRun = null;
  }
});

function openWindow() {
  const window = new BrowserWindow({
    title: 'Harness',
    icon: path.join(__dirname, 'icon.png'),
    width: 1440,
    height: 980,
    minWidth: 760,
    minHeight: 620,
    backgroundColor: '#161616',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('closed', () => {
    cancelRun();
    fullAccess.clear();
    local.closeDesktop();
  });
  window.once('ready-to-show', () => window.show());
  window.loadFile(appFile);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    openWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
