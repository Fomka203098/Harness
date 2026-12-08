const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chatgpt', {
  status: () => ipcRenderer.invoke('chatgpt:status'),
  signIn: (newAccount) => ipcRenderer.invoke('chatgpt:sign-in', newAccount),
  signOut: () => ipcRenderer.invoke('chatgpt:sign-out'),
  models: () => ipcRenderer.invoke('chatgpt:models'),
  reply: (request) => ipcRenderer.invoke('chatgpt:reply', request),
  manageUsage: () => ipcRenderer.invoke('chatgpt:manage-usage'),
});
