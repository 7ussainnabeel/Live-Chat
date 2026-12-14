import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Notification,
  safeStorage,
  Tray,
  nativeImage,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import * as path from 'path';
import * as fs from 'fs';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

function getAppUrl(): string {
  if (process.env.DESKTOP_WEB_URL) {
    return process.env.DESKTOP_WEB_URL;
  }
  const packagedPath = path.resolve(__dirname, '../web-dist/index.html');
  if (fs.existsSync(packagedPath)) {
    return `file://${packagedPath}`;
  }
  return `file://${path.resolve(__dirname, '../../web/dist/index.html')}`;
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'OmniChat AI Desktop',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadURL(getAppUrl());

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  return win;
}

function setupTray() {
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open OmniChat AI', click: () => mainWindow?.show() },
    { label: 'Open New Window', click: () => createWindow() },
    { type: 'separator' },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setToolTip('OmniChat AI');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => mainWindow?.show());
}

app.whenReady().then(() => {
  mainWindow = createWindow();
  setupTray();

  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify().catch(() => undefined);
  }

  ipcMain.handle('desktop:notify', (_evt, { title, body }: { title: string; body: string }) => {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  });

  ipcMain.handle('desktop:setAutoStart', (_evt, enabled: boolean) => {
    app.setLoginItemSettings({ openAtLogin: enabled });
    return { ok: true };
  });

  ipcMain.handle('desktop:encryptString', (_evt, value: string) => {
    if (!safeStorage.isEncryptionAvailable()) return value;
    return safeStorage.encryptString(value).toString('base64');
  });

  ipcMain.handle('desktop:decryptString', (_evt, encoded: string) => {
    if (!safeStorage.isEncryptionAvailable()) return encoded;
    return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
  });

  ipcMain.handle('desktop:openWindow', () => {
    createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('activate', () => {
  if (mainWindow) {
    mainWindow.show();
  } else {
    mainWindow = createWindow();
  }
});
