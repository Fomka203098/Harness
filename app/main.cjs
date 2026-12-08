const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const chatgpt = require('./chatgpt.cjs');

app.setName('Harness');

const legacyProfile = path.join(app.getPath('appData'), 'Контур');
const newProfile = path.join(app.getPath('appData'), 'Harness');
// Reuse the original profile so the renamed app can open existing projects and chats.
if (app.getPath('userData') === newProfile && !existsSync(newProfile) && existsSync(legacyProfile)) {
  app.setPath('userData', legacyProfile);
}

const appFile = path.join(__dirname, 'index.html');
const appUrl = pathToFileURL(appFile).href;

function handleChatGPT(channel, action) {
  ipcMain.handle('chatgpt:' + channel, async (event, input) => {
    if (event.senderFrame?.url !== appUrl || event.senderFrame !== event.sender.mainFrame) {
      return { ok: false, error: 'Действие доступно в основном окне Harness.' };
    }
    try {
      return { ok: true, value: await action(input) };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof chatgpt.ChatGPTError
          ? error.message
          : 'Не удалось связаться с ChatGPT. Проверь подключение и повтори попытку.',
      };
    }
  });
}

handleChatGPT('status', chatgpt.status);
handleChatGPT('sign-in', (newAccount) => chatgpt.signIn(newAccount === true));
handleChatGPT('sign-out', chatgpt.signOut);
handleChatGPT('models', chatgpt.models);
handleChatGPT('manage-usage', chatgpt.manageUsage);
handleChatGPT('reply', (input) => {
  const { model, messages, instructions } = input ?? {};
  const valid = typeof model === 'string' && /^[a-zA-Z0-9._:-]{1,120}$/.test(model)
    && Array.isArray(messages) && messages.length >= 1 && messages.length <= 60
    && messages.every((entry) => entry && ['user', 'assistant'].includes(entry.role)
      && typeof entry.content === 'string' && entry.content.length <= 100_000)
    && messages.at(-1).role === 'user' && typeof instructions === 'string' && instructions.length <= 4000;
  if (!valid) throw new chatgpt.ChatGPTError('Не удалось подготовить сообщение для ChatGPT.');
  return chatgpt.reply({ model, messages, instructions });
});

function openWindow() {
  const window = new BrowserWindow({
    title: 'Harness',
    icon: path.join(__dirname, 'icon.png'),
    width: 1440,
    height: 980,
    minWidth: 760,
    minHeight: 620,
    backgroundColor: '#faf9f6',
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
