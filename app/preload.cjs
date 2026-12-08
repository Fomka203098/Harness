const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chatgpt', {
  status: () => ipcRenderer.invoke('chatgpt:status'),
  signIn: (newAccount) => ipcRenderer.invoke('chatgpt:sign-in', newAccount),
  signOut: () => ipcRenderer.invoke('chatgpt:sign-out'),
  models: () => ipcRenderer.invoke('chatgpt:models'),
  reply: (request) => ipcRenderer.invoke('chatgpt:reply', request),
  manageUsage: () => ipcRenderer.invoke('chatgpt:manage-usage'),
});

contextBridge.exposeInMainWorld('localTools', {
  status: (project) => ipcRenderer.invoke('local:status', project),
  chooseWorkspace: (project) => ipcRenderer.invoke('local:choose-workspace', project),
  revokeWorkspace: (project) => ipcRenderer.invoke('local:revoke-workspace', project),
  enableDesktop: (project) => ipcRenderer.invoke('local:enable-desktop', project),
  disableDesktop: (project) => ipcRenderer.invoke('local:disable-desktop', project),
  stop: () => ipcRenderer.invoke('local:stop'),
  chatAccess: (request) => ipcRenderer.invoke('local:chat-access', request),
  setChatAccess: (request) => ipcRenderer.invoke('local:set-chat-access', request),
  browse: (request) => ipcRenderer.invoke('local:browse', request),
  onActivity: (callback) => {
    ipcRenderer.on('local:activity', (_event, name) => callback(name));
  },
});
