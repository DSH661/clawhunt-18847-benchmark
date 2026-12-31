/* main/ipc/register.js — 按 shared/contract.js 的通道表注册 ipcMain.handle，分派到 services，返回统一信封。 */
'use strict';

const { ipcMain } = require('electron');
const contract = require('../../shared/contract');

function registerIpc(deps) {
  contract.ALL_CHANNELS.forEach(function (channel) {
    ipcMain.handle(channel, async function (_event, payload) {
      try {
        const data = await deps.services.dispatch(channel, payload === undefined || payload === null ? {} : payload);
        return { ok: true, data: data };
      } catch (e) {
        const known = e && e.code && contract.ERROR_CODES[e.code];
        if (known) {
          const err = { code: e.code, message: String(e.message || e.code) };
          if (e.details !== undefined) err.details = e.details;
          return { ok: false, error: err };
        }
        return { ok: false, error: { code: contract.ERROR_CODES.INTERNAL, message: 'internal error' } };
      }
    });
  });
}

module.exports = { registerIpc };
