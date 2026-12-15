const { app, BrowserWindow, shell, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const { createServer } = require('./server');

let mainWindow;
let serverHandle;
let updateCheckTimer;

function configureAutoUpdates() {
  if (!app.isPackaged || process.platform !== 'win32') return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => console.log('[SONIQ updater] Checking for updates'));
  autoUpdater.on('update-available', info => {
    console.log('[SONIQ updater] Update available:', info.version);
  });
  autoUpdater.on('update-not-available', info => {
    console.log('[SONIQ updater] Already current:', info.version);
  });
  autoUpdater.on('download-progress', progress => {
    console.log('[SONIQ updater] Download:', Math.round(progress.percent) + '%');
  });
  autoUpdater.on('update-downloaded', async info => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Обновление SONIQ готово',
      message: 'Версия ' + info.version + ' загружена.',
      detail: 'Банки пэдов и аудиотека сохранятся. Перезапустить SONIQ сейчас?',
      buttons: ['Перезапустить сейчас', 'Позже'],
      defaultId: 0,
      cancelId: 1
    });
    if (choice.response === 0) autoUpdater.quitAndInstall(false, true);
  });
  autoUpdater.on('error', error => {
    console.error('[SONIQ updater] Update error:', error);
  });

  const check = () => autoUpdater.checkForUpdatesAndNotify().catch(error => {
    console.error('[SONIQ updater] Check failed:', error);
  });
  setTimeout(check, 12000);
  updateCheckTimer = setInterval(check, 4 * 60 * 60 * 1000);
}

async function createWindow() {
  serverHandle = await createServer();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#0d1018',
    title: 'SONIQ',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadURL('http://127.0.0.1:3180');
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  configureAutoUpdates();
  await createWindow();
});
app.on('before-quit', () => {
  if (updateCheckTimer) clearInterval(updateCheckTimer);
});
app.on('window-all-closed', () => {
  if (serverHandle) serverHandle.close();
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
