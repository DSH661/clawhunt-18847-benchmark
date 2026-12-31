/* main/store.js — 主进程存储：单个 data/gym-data.json（schemaVersion 1）+ 原子写。
 * v1 既有数据模型：members / coaches / cards（仅月卡）/ ptPackages / bookings / visits。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 1;

function createStore(options) {
  const dataDir = options.dataDir;
  const file = path.join(dataDir, 'gym-data.json');
  let state = blank();

  function blank() {
    return {
      schemaVersion: SCHEMA_VERSION,
      seq: { member: 0, coach: 0, card: 0, pt: 0, booking: 0, visit: 0 },
      members: [], coaches: [], cards: [], ptPackages: [], bookings: [], visits: [],
    };
  }

  function load() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { d = null; }
    const b = blank();
    Object.keys(state).forEach(function (k) { delete state[k]; });
    Object.assign(state, b, (d && typeof d === 'object') ? d : {});
    state.seq = Object.assign(b.seq, (d && d.seq) || {});
    ['members', 'coaches', 'cards', 'ptPackages', 'bookings', 'visits'].forEach(function (k) {
      if (!Array.isArray(state[k])) state[k] = [];
    });
    return state;
  }

  function save() {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
    fs.renameSync(tmp, file);
  }

  function nextId(kind, prefix) {
    state.seq[kind] = (state.seq[kind] || 0) + 1;
    return prefix + '-' + String(state.seq[kind]).padStart(4, '0');
  }

  return {
    dataDir: dataDir, file: file, state: state,
    load: load, save: save, nextId: nextId,
    getState: function () { return state; },
  };
}

module.exports = { createStore, SCHEMA_VERSION };
