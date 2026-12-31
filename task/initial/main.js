/* main.js — 主进程装配：存储 → IPC 注册 → 安全窗口（contextIsolation:true, nodeIntegration:false, preload）。 */
'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Menu } = require('electron');
const { createStore } = require('./main/store');
const { createServices } = require('./main/domain');
const { registerIpc } = require('./main/ipc/register');

const APP_ROOT = __dirname;
const IS_SMOKE = process.env.GYMDESK_SMOKE === '1';
const SMOKE_OUT = process.env.GYMDESK_SMOKE_OUT || path.join(APP_ROOT, 'smoke-out');
const SMOKE_WAIT_MS = Number(process.env.GYMDESK_SMOKE_WAIT_MS || 45000);

const smokeConsole = [];

function buildMenu() {
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]));
}

function wire() {
  const dataDir = process.env.GYMDESK_DATA_DIR || app.getPath('userData');
  const store = createStore({ dataDir: dataDir });
  store.load();
  const services = createServices({ store: store });
  registerIpc({ services: services });
  return store;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(APP_ROOT, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });
  win.loadFile(path.join(APP_ROOT, 'renderer', 'index.html'));
  return win;
}

function runSmoke(win) {
  const timeout = setTimeout(() => finishSmoke('timeout', 1), SMOKE_WAIT_MS);
  function finishSmoke(reason, code) {
    clearTimeout(timeout);
    try { fs.mkdirSync(SMOKE_OUT, { recursive: true }); } catch (e) { /* ignore */ }
    const errors = smokeConsole.filter((l) => l.level === 'error').length;
    fs.writeFileSync(path.join(SMOKE_OUT, 'smoke-marker.txt'), `ready reason=${reason} consoleErrors=${errors}\n`);
    fs.writeFileSync(path.join(SMOKE_OUT, 'smoke-console.log'), smokeConsole.map((l) => `${l.level} ${l.text}`).join('\n') + '\n');
    app.exit(code);
  }
  win.webContents.on('console-message', (_e, lvl, message) => {
    smokeConsole.push({ level: lvl >= 3 ? 'error' : 'info', text: String(message) });
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      let png = Buffer.alloc(0);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 300));
        const img = await win.webContents.capturePage();
        png = img.toPNG();
        if (png.length > 1000) break;
      }
      fs.writeFileSync(path.join(SMOKE_OUT, 'smoke-page.png'), png);
      finishSmoke(png.length > 1000 ? 'loaded' : 'empty-capture', png.length > 1000 ? 0 : 1);
    } catch (e) {
      finishSmoke('capture-failed:' + e.message, 1);
    }
  });
}

app.whenReady().then(() => {
  buildMenu();
  wire();
  const win = createWindow();
  if (IS_SMOKE) runSmoke(win);
  app.on('activate', () => {
    if (IS_SMOKE) { /* single smoke window */ } else createWindow();
  });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
