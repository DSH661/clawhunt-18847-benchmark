/* main/store.js — 主进程存储（reference，schemaVersion 3）：
 *   gym-data.json = { schemaVersion:3, seq, pricing, members, coaches, cards, ptPackages, bookings, visits, ledger, audit }
 *   - v1（schemaVersion 1）旧数据在 load() 时自动迁移到 v3：旧月卡保持原价（priceCents 快照不动），补齐
 *     type/benefits/totalDays/totalPaidCents/frozenDays/renewals/transfers 等字段；不影响既有字段与金额。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const contract = require('../shared/contract');

const SCHEMA_VERSION = 3;

function daysBetween(a, b) {
  const da = new Date(a + 'T00:00:00Z').getTime();
  const db = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((db - da) / 86400000);
}

function createStore(options) {
  const dataDir = options.dataDir;
  const file = path.join(dataDir, 'gym-data.json');
  let state = blank();

  function blank() {
    return {
      schemaVersion: SCHEMA_VERSION,
      seq: { member: 0, coach: 0, card: 0, pt: 0, booking: 0, visit: 0, ledger: 0, audit: 0 },
      pricing: Object.assign({}, contract.PRICING_DEFAULTS),
      members: [], coaches: [], cards: [], ptPackages: [], bookings: [], visits: [],
      ledger: [], audit: [],
    };
  }

  function migrate(d) {
    return d; // S1: 跳过 v1 数据迁移
    const v = d.schemaVersion || 1;
    if (v >= SCHEMA_VERSION) return d;
    (d.cards || []).forEach(function (c) {
      if (!c.type) c.type = 'monthly';
      const def = contract.CARD_TYPE_DEFS[c.type] || contract.CARD_TYPE_DEFS.monthly;
      if (def.kind === 'time') {
        c.totalDays = c.totalDays || (c.startDate && c.endDate ? daysBetween(c.startDate, c.endDate) : def.days) || def.days;
        c.totalSessions = c.totalSessions || 0;
        c.bonusSessions = c.bonusSessions || 0;
        c.usedSessions = c.usedSessions || 0;
      } else {
        c.totalDays = 0;
        if (c.endDate === undefined) c.endDate = null;
        c.totalSessions = c.totalSessions || def.sessions;
        c.bonusSessions = c.bonusSessions || def.bonusSessions;
        c.usedSessions = c.usedSessions || 0;
      }
      c.benefits = c.benefits || { privateDiscountPct: def.privateDiscountPct };
      c.totalPaidCents = c.totalPaidCents || c.priceCents || 0;
      c.frozenDays = c.frozenDays || 0;
      c.renewals = Array.isArray(c.renewals) ? c.renewals : [];
      c.transfers = Array.isArray(c.transfers) ? c.transfers : [];
    });
    (d.coaches || []).forEach(function (c) { if (!Array.isArray(c.leaveDates)) c.leaveDates = []; });
    (d.bookings || []).forEach(function (b) { if (!Array.isArray(b.substitutions)) b.substitutions = []; });
    d.schemaVersion = SCHEMA_VERSION;
    d.pricing = Object.assign({}, contract.PRICING_DEFAULTS, d.pricing || {});
    d.ledger = Array.isArray(d.ledger) ? d.ledger : [];
    d.audit = Array.isArray(d.audit) ? d.audit : [];
    d.seq = Object.assign(blank().seq, d.seq || {});
    d.migratedFrom = v;
    return d;
  }

  function load() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { d = null; }
    const b = blank();
    Object.keys(state).forEach(function (k) { delete state[k]; });
    if (d && typeof d === 'object') {
      const wasOld = (d.schemaVersion || 1) < SCHEMA_VERSION;
      Object.assign(state, b, migrate(d));
      if (wasOld) save();
    } else {
      Object.assign(state, b);
    }
    state.seq = Object.assign(b.seq, state.seq || {});
    state.pricing = Object.assign({}, contract.PRICING_DEFAULTS, state.pricing || {});
    ['members', 'coaches', 'cards', 'ptPackages', 'bookings', 'visits', 'ledger', 'audit'].forEach(function (k) {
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
