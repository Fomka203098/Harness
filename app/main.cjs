const { app, BrowserWindow, Menu } = require('electron');
const path = require('node:path');

app.setName('Контур');

function openWindow() {
  const window = new BrowserWindow({
    title: 'Контур',
    icon: path.join(__dirname, 'icon.png'),
    width: 1440,
    height: 980,
    minWidth: 760,
    minHeight: 620,
    backgroundColor: '#faf9f6',
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.loadFile(path.join(__dirname, 'index.html'));
}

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
