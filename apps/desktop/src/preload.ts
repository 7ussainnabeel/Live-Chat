import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('omnichatDesktop', {
  platform: process.platform,
  notify: (title: string, body: string) => ipcRenderer.invoke('desktop:notify', { title, body }),
  setAutoStart: (enabled: boolean) => ipcRenderer.invoke('desktop:setAutoStart', enabled),
  encryptString: (value: string) => ipcRenderer.invoke('desktop:encryptString', value),
  decryptString: (encoded: string) => ipcRenderer.invoke('desktop:decryptString', encoded),
  openWindow: () => ipcRenderer.invoke('desktop:openWindow'),
});
