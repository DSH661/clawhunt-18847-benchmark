/* preload.js — contextBridge 白名单桥：只向 renderer 暴露 window.gymDesk（invoke + listChannels）。 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const contract = require('./shared/contract');

const ERR = contract.ERROR_CODES;

function invoke(channel, payload) {
  if (typeof channel !== 'string' || contract.ALL_CHANNELS.indexOf(channel) === -1) {
    return Promise.resolve({ ok: false, error: { code: ERR.VALIDATION, message: 'unknown channel: ' + String(channel) } });
  }
  let p;
  try { p = payload === undefined ? null : JSON.parse(JSON.stringify(payload)); }
  catch (e) { return Promise.resolve({ ok: false, error: { code: ERR.VALIDATION, message: 'payload is not serializable' } }); }
  return ipcRenderer.invoke(channel, p).catch(function (e) {
    const msg = String((e && e.message) || e || '');
    if (msg.indexOf('No handler registered') !== -1) {
      return { ok: false, error: { code: ERR.VALIDATION, message: 'unknown channel: ' + String(channel) } };
    }
    return { ok: false, error: { code: ERR.INTERNAL, message: 'internal error' } };
  });
}

contextBridge.exposeInMainWorld('gymDesk', {
  invoke: invoke,
  listChannels: function () { return contract.ALL_CHANNELS.slice(); },
});
