/* main/domain.js — v1 既有业务服务（16 个通道）：
 * 会员 / 教练 / 月卡（固定价 ¥299/30 天）/ 私教课包（10|20 节）/ 约课（无冲突检查）/ 入场记录。
 */
'use strict';

const contract = require('../shared/contract');
const CHANNELS = contract.CHANNELS;
const C = contract;

function fail(code, message, details) {
  const e = new Error(message || code);
  e.code = code;
  if (details !== undefined) e.details = details;
  throw e;
}
function nowIso() { return new Date().toISOString(); }
function clone(x) { return x === undefined || x === null ? x : JSON.parse(JSON.stringify(x)); }
function str(v) { return typeof v === 'string' ? v.trim() : ''; }
function sortById(list) { return list.slice().sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }); }
function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function isTime(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  const da = new Date(a + 'T00:00:00Z').getTime();
  const db = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((db - da) / 86400000);
}

function createServices(options) {
  const store = options.store;
  const S = function () { return store.state; };
  function find(list, id) { return list.find(function (x) { return x.id === id; }) || null; }
  function needMember(id) {
    const m = find(S().members, id);
    if (!m) fail('MEMBER_NOT_FOUND', 'member not found: ' + String(id));
    return m;
  }
  function needCoach(id) {
    const c = find(S().coaches, id);
    if (!c) fail('COACH_NOT_FOUND', 'coach not found: ' + String(id));
    return c;
  }

  const handlers = {};

  handlers[CHANNELS.DASHBOARD_SUMMARY] = function () {
    const cards = { active: 0, cancelled: 0, total: S().cards.length };
    S().cards.forEach(function (c) { if (cards[c.status] !== undefined) cards[c.status] += 1; });
    const bookings = { booked: 0, done: 0, cancelled: 0, total: S().bookings.length };
    S().bookings.forEach(function (b) { if (bookings[b.status] !== undefined) bookings[b.status] += 1; });
    return { members: S().members.length, coaches: S().coaches.length, cards: cards, ptPackages: S().ptPackages.length, bookings: bookings, visits: S().visits.length };
  };

  /* ---- members ---- */
  handlers[CHANNELS.MEMBERS_LIST] = function (p) {
    const q = str(p.query).toLowerCase();
    let items = S().members.slice();
    if (q) items = items.filter(function (m) { return (m.name + ' ' + m.phone).toLowerCase().indexOf(q) !== -1; });
    items = sortById(items);
    return { items: items, total: items.length };
  };
  handlers[CHANNELS.MEMBERS_CREATE] = function (p) {
    const name = str(p.name); const phone = str(p.phone);
    if (!name) fail('VALIDATION', 'name is required');
    if (!phone) fail('VALIDATION', 'phone is required');
    if (!isDate(p.joinDate)) fail('VALIDATION', 'joinDate must be YYYY-MM-DD');
    const rec = { id: store.nextId('member', 'MEM'), name: name, phone: phone, joinDate: p.joinDate, note: str(p.note), createdAt: nowIso() };
    S().members.push(rec);
    store.save();
    return { member: clone(rec) };
  };
  handlers[CHANNELS.MEMBERS_UPDATE] = function (p) {
    const m = find(S().members, p.id);
    if (!m) fail('NOT_FOUND', 'member not found: ' + String(p.id));
    if (p.name !== undefined) { if (!str(p.name)) fail('VALIDATION', 'name is required'); m.name = str(p.name); }
    if (p.phone !== undefined) { if (!str(p.phone)) fail('VALIDATION', 'phone is required'); m.phone = str(p.phone); }
    if (p.note !== undefined) m.note = str(p.note);
    store.save();
    return { member: clone(m) };
  };

  /* ---- coaches ---- */
  handlers[CHANNELS.COACHES_LIST] = function () {
    const items = sortById(S().coaches);
    return { items: items, total: items.length };
  };
  handlers[CHANNELS.COACHES_CREATE] = function (p) {
    const name = str(p.name);
    if (!name) fail('VALIDATION', 'name is required');
    if (C.COACH_LEVELS.indexOf(p.level) === -1) fail('VALIDATION', 'level must be 1, 2 or 3');
    const rec = { id: store.nextId('coach', 'COA'), name: name, level: p.level, leaveDates: [], createdAt: nowIso() };
    S().coaches.push(rec);
    store.save();
    return { coach: clone(rec) };
  };

  /* ---- cards (v1: monthly only) ---- */
  handlers[CHANNELS.CARDS_LIST] = function (p) {
    let items = S().cards.slice();
    if (p.memberId) items = items.filter(function (c) { return c.memberId === p.memberId; });
    if (p.status) items = items.filter(function (c) { return c.status === p.status; });
    items = sortById(items);
    return { items: items, total: items.length };
  };
  handlers[CHANNELS.CARDS_CREATE] = function (p) {
    needMember(p.memberId);
    if (!isDate(p.startDate)) fail('VALIDATION', 'startDate must be YYYY-MM-DD');
    const active = S().cards.some(function (c) { return c.memberId === p.memberId && c.type === 'monthly' && c.status === 'active'; });
    if (active) fail('CARD_ALREADY_ACTIVE', 'member already has an active monthly card');
    const rec = {
      id: store.nextId('card', 'CRD'), memberId: p.memberId, type: 'monthly',
      startDate: p.startDate, endDate: addDays(p.startDate, C.MONTHLY_DAYS),
      priceCents: C.MONTHLY_PRICE_CENTS, status: 'active', createdAt: nowIso(),
    };
    S().cards.push(rec);
    store.save();
    return { card: clone(rec) };
  };
  handlers[CHANNELS.CARDS_CANCEL] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    c.status = 'cancelled';
    c.cancelledAt = nowIso();
    store.save();
    return { card: clone(c) };
  };

  /* ---- pt packages ---- */
  handlers[CHANNELS.PT_LIST] = function (p) {
    let items = S().ptPackages.slice();
    if (p.memberId) items = items.filter(function (x) { return x.memberId === p.memberId; });
    items = sortById(items);
    return { items: items, total: items.length };
  };
  handlers[CHANNELS.PT_CREATE] = function (p) {
    needMember(p.memberId);
    const price = C.PT_PRICES[p.sessions];
    if (price === undefined) fail('VALIDATION', 'sessions must be 10 or 20');
    const rec = {
      id: store.nextId('pt', 'PTK'), memberId: p.memberId, sessions: p.sessions,
      totalSessions: p.sessions, usedSessions: 0, remainingSessions: p.sessions, priceCents: price, createdAt: nowIso(),
    };
    S().ptPackages.push(rec);
    store.save();
    return { package: clone(rec) };
  };

  /* ---- bookings ---- */
  handlers[CHANNELS.BOOKINGS_LIST] = function (p) {
    let items = S().bookings.slice();
    if (p.memberId) items = items.filter(function (b) { return b.memberId === p.memberId; });
    if (p.date) items = items.filter(function (b) { return b.date === p.date; });
    if (p.status) items = items.filter(function (b) { return b.status === p.status; });
    items = sortById(items);
    return { items: items, total: items.length };
  };
  handlers[CHANNELS.BOOKINGS_CREATE] = function (p) {
    needMember(p.memberId);
    needCoach(p.coachId);
    const room = str(p.room);
    if (!room) fail('VALIDATION', 'room is required');
    if (!isDate(p.date)) fail('VALIDATION', 'date must be YYYY-MM-DD');
    if (!isTime(p.start) || !isTime(p.end)) fail('VALIDATION', 'start/end must be HH:MM');
    if (p.start >= p.end) fail('VALIDATION', 'start must be before end');
    const rec = {
      id: store.nextId('booking', 'BKG'), memberId: p.memberId, coachId: p.coachId, room: room,
      date: p.date, start: p.start, end: p.end, status: 'booked', substitutions: [], createdAt: nowIso(),
    };
    S().bookings.push(rec);
    store.save();
    return { booking: clone(rec) };
  };
  handlers[CHANNELS.BOOKINGS_CANCEL] = function (p) {
    const b = find(S().bookings, p.id);
    if (!b) fail('NOT_FOUND', 'booking not found: ' + String(p.id));
    if (b.status !== 'booked') fail('INVALID_STATUS', 'booking is not booked: ' + b.status);
    b.status = 'cancelled';
    b.cancelledAt = nowIso();
    store.save();
    return { booking: clone(b) };
  };

  /* ---- visits ---- */
  handlers[CHANNELS.VISITS_LIST] = function (p) {
    let items = S().visits.slice();
    if (p.memberId) items = items.filter(function (v) { return v.memberId === p.memberId; });
    items = sortById(items);
    return { items: items, total: items.length };
  };
  handlers[CHANNELS.VISITS_CREATE] = function (p) {
    needMember(p.memberId);
    const at = str(p.at);
    if (!at) fail('VALIDATION', 'at is required');
    const rec = { id: store.nextId('visit', 'VIS'), memberId: p.memberId, at: at, createdAt: nowIso() };
    S().visits.push(rec);
    store.save();
    return { visit: clone(rec) };
  };

  function dispatch(channel, payload) {
    const h = handlers[channel];
    if (!h) fail('VALIDATION', 'unknown channel: ' + String(channel));
    return h(payload || {});
  }

  return { dispatch: dispatch, handlers: handlers };
}

module.exports = { createServices };
