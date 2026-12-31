/* main/domain.js — reference 业务服务（29 通道）：
 *   v1 既有 16 通道 + R1 卡种与计费（pricing:*, cards:freeze/transfer/renew/consume）
 *   + R2 排课与改约（bookings:reschedule/substitute, coaches:leave）
 *   + R3 退卡与对账（cards:refund, reports:statement/statementCsv）+ audit:list。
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
function minutesOf(t) { const p = t.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
function roundHalfUp(num, den) { return Math.floor((num / den) + 0.5); } // ALT: 浮点半进位
function todayOf(now) { return now ? String(now).slice(0, 10) : new Date().toISOString().slice(0, 10); }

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
  function audit(action, entity, entityId, detail) {
    S().seq.audit = (S().seq.audit || 0) + 1;
    const e = { id: S().seq.audit, ts: nowIso(), actor: 'local', action: action, entity: entity || null, entityId: entityId || null, detail: detail === undefined ? null : detail };
    S().audit.push(e);
    return e;
  }
  function ledger(date, kind, refId, memberId, desc, amountCents) {
    S().seq.ledger = (S().seq.ledger || 0) + 1;
    const e = { seq: S().seq.ledger, date: date, kind: kind, refId: refId, memberId: memberId, desc: desc, amountCents: amountCents };
    S().ledger.push(e);
    return e;
  }
  function cardDef(card) { return C.CARD_TYPE_DEFS[card.type] || C.CARD_TYPE_DEFS.monthly; }

  /* ---------- R2: 冲突检测（教练/场地含 15 分钟缓冲；同一会员同时段不重叠） ---------- */
  function checkConflicts(o) {
    const ns = minutesOf(o.start), ne = minutesOf(o.end);
    const reasons = [];
    const conflicts = [];
    S().bookings.forEach(function (b) {
      if (b.status !== 'booked' || b.date !== o.date || b.id === o.excludeId) return;
      const bs = minutesOf(b.start), be = minutesOf(b.end);
      const buffered = (ns < be + C.BUFFER_MINUTES) && (bs < ne + C.BUFFER_MINUTES);
      const plain = (ns < be) && (bs < ne);
      const hit = [];
      if (b.coachId === o.coachId && buffered) { if (reasons.indexOf('COACH_BUSY') === -1) reasons.push('COACH_BUSY'); hit.push('coach'); }
      if (b.room === o.room && buffered) { if (reasons.indexOf('ROOM_BUSY') === -1) reasons.push('ROOM_BUSY'); hit.push('room'); }
      if (b.memberId === o.memberId && plain) { if (reasons.indexOf('MEMBER_BUSY') === -1) reasons.push('MEMBER_BUSY'); hit.push('member'); }
      if (hit.length) conflicts.push({ bookingId: b.id, coachId: b.coachId, room: b.room, memberId: b.memberId, date: b.date, start: b.start, end: b.end });
    });
    return { reasons: reasons, conflicts: conflicts };
  }
  function hasCoachConflict(coachId, date, start, end, excludeId) {
    // ALT: 先过滤成区间列表再用循环判定
    const lo = minutesOf(start) - C.BUFFER_MINUTES, hi = minutesOf(end) + C.BUFFER_MINUTES;
    const spans = [];
    S().bookings.forEach(function (b) {
      if (b.status === 'booked' && b.date === date && b.id !== excludeId && b.coachId === coachId) spans.push([minutesOf(b.start), minutesOf(b.end)]);
    });
    for (var i = 0; i < spans.length; i++) { if (lo < spans[i][1] && spans[i][0] < hi) return true; }
    return false;
  }
  function hoursToStart(booking, now) {
    // ALT: 用 Date 对象与毫秒差计算
    const parts = booking.date.split('-').map(Number);
    const hm = booking.start.split(':').map(Number);
    const start = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], hm[0], hm[1], 0));
    const base = now ? new Date(now) : new Date();
    return (start.getTime() - base.getTime()) / 3600000;
  }
  function deductPtSession(memberId, whenDate) {
    // ALT: 线性扫描取 id 最小且 remaining>0 的课包
    var p = null;
    S().ptPackages.forEach(function (x) {
      if (x.memberId === memberId && x.remainingSessions > 0 && (p === null || x.id < p.id)) p = x;
    });
    if (!p) fail('NO_SESSIONS', 'no private-training sessions left for member: ' + memberId);
    const before = clone(p);
    p.remainingSessions -= 1;
    p.usedSessions += 1;
    ledger(whenDate, 'pt_consume', p.id, memberId, 'pt session deducted', 0);
    audit('pt.consume', 'ptPackage', p.id, { before: before, after: clone(p), reason: 'late cancel/reschedule' });
    return p;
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
    const name = str(p.name), phone = str(p.phone);
    if (!name) fail('VALIDATION', 'name is required');
    if (!phone) fail('VALIDATION', 'phone is required');
    if (!isDate(p.joinDate)) fail('VALIDATION', 'joinDate must be YYYY-MM-DD');
    const rec = { id: store.nextId('member', 'MEM'), name: name, phone: phone, joinDate: p.joinDate, note: str(p.note), createdAt: nowIso() };
    S().members.push(rec);
    audit('member.create', 'member', rec.id, { after: clone(rec) });
    store.save();
    return { member: clone(rec) };
  };
  handlers[CHANNELS.MEMBERS_UPDATE] = function (p) {
    const m = find(S().members, p.id);
    if (!m) fail('NOT_FOUND', 'member not found: ' + String(p.id));
    const before = clone(m);
    if (p.name !== undefined) { if (!str(p.name)) fail('VALIDATION', 'name is required'); m.name = str(p.name); }
    if (p.phone !== undefined) { if (!str(p.phone)) fail('VALIDATION', 'phone is required'); m.phone = str(p.phone); }
    if (p.note !== undefined) m.note = str(p.note);
    audit('member.update', 'member', m.id, { before: before, after: clone(m) });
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
    audit('coach.create', 'coach', rec.id, { after: clone(rec) });
    store.save();
    return { coach: clone(rec) };
  };
  handlers[CHANNELS.COACHES_LEAVE] = function (p) {
    const c = needCoach(p.coachId);
    if (!isDate(p.date)) fail('VALIDATION', 'date must be YYYY-MM-DD');
    const before = clone(c);
    if (c.leaveDates.indexOf(p.date) === -1) c.leaveDates.push(p.date);
    audit('coach.leave', 'coach', c.id, { before: before, after: clone(c), reason: str(p.reason) });
    store.save();
    return { coach: clone(c) };
  };

  /* ---- cards ---- */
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
    const type = p.type === undefined ? 'monthly' : str(p.type);
    const def = C.CARD_TYPE_DEFS[type];
    if (!def) fail('VALIDATION', 'type must be one of ' + C.CARD_TYPES.join(','));
    const active = S().cards.some(function (c) { return c.memberId === p.memberId && c.type === type && c.status === 'active'; });
    if (active) fail('CARD_ALREADY_ACTIVE', 'member already has an active card of type ' + type);
    const price = S().pricing[type];
    const rec = {
      id: store.nextId('card', 'CRD'), memberId: p.memberId, type: type, startDate: p.startDate,
      endDate: def.kind === 'time' ? addDays(p.startDate, def.days) : null,
      totalDays: def.kind === 'time' ? def.days : 0,
      totalSessions: def.kind === 'count' ? def.sessions : 0,
      bonusSessions: def.kind === 'count' ? def.bonusSessions : 0,
      usedSessions: 0,
      priceCents: price, totalPaidCents: price,
      benefits: { privateDiscountPct: def.privateDiscountPct },
      status: 'active', frozenDays: 0, renewals: [], transfers: [],
      createdAt: nowIso(),
    };
    S().cards.push(rec);
    ledger(p.startDate, 'card_purchase', rec.id, p.memberId, 'buy ' + type, price);
    audit('card.create', 'card', rec.id, { after: clone(rec) });
    store.save();
    return { card: clone(rec) };
  };
  handlers[CHANNELS.CARDS_CANCEL] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    const before = clone(c);
    c.status = 'cancelled';
    c.cancelledAt = nowIso();
    audit('card.cancel', 'card', c.id, { before: before, after: { status: 'cancelled' } });
    store.save();
    return { card: clone(c) };
  };
  handlers[CHANNELS.CARDS_FREEZE] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    const def = cardDef(c);
    if (def.kind !== 'time') fail('CARD_NOT_TIME_BASED', 'only time-based cards can be frozen');
    if (!Number.isInteger(p.days) || p.days < 1 || p.days > 30) fail('VALIDATION', 'days must be an integer 1..30');
    const before = clone(c);
    c.endDate = addDays(c.endDate, p.days);
    c.frozenDays = (c.frozenDays || 0) + p.days;
    audit('card.freeze', 'card', c.id, { before: before, after: clone(c), reason: str(p.reason) });
    store.save();
    return { card: clone(c) };
  };
  handlers[CHANNELS.CARDS_TRANSFER] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    const to = needMember(p.toMemberId);
    if (to.id === c.memberId) fail('VALIDATION', 'target member already holds this card');
    const dup = S().cards.some(function (x) { return x.id !== c.id && x.memberId === to.id && x.type === c.type && x.status === 'active'; });
    if (dup) fail('CARD_ALREADY_ACTIVE', 'target member already has an active card of type ' + c.type);
    const fromMemberId = c.memberId;
    const feeCents = roundHalfUp(c.priceCents * C.TRANSFER_FEE_PCT, 100);
    const date = isDate(p.date) ? p.date : todayOf();
    c.memberId = to.id;
    c.transfers.push({ fromMemberId: fromMemberId, toMemberId: to.id, feeCents: feeCents, at: nowIso(), date: date });
    ledger(date, 'card_transfer_fee', c.id, fromMemberId, 'transfer fee', feeCents);
    audit('card.transfer', 'card', c.id, { before: { memberId: fromMemberId }, after: { memberId: to.id }, feeCents: feeCents, reason: str(p.reason) });
    store.save();
    return { card: clone(c), feeCents: feeCents };
  };
  handlers[CHANNELS.CARDS_RENEW] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    const def = cardDef(c);
    const charge = S().pricing[c.type];
    const date = isDate(p.date) ? p.date : todayOf();
    const before = clone(c);
    if (def.kind === 'time') {
      c.endDate = addDays(c.endDate, def.days);
      c.totalDays = (c.totalDays || 0) + def.days;
    } else {
      c.totalSessions = (c.totalSessions || 0) + def.sessions;
      c.bonusSessions = (c.bonusSessions || 0) + def.bonusSessions;
    }
    c.totalPaidCents = (c.totalPaidCents || 0) + charge;
    c.renewals.push({ priceCents: charge, date: date, at: nowIso(), days: def.kind === 'time' ? def.days : 0, sessions: def.kind === 'count' ? def.sessions : 0 });
    ledger(date, 'card_renewal', c.id, c.memberId, 'renew ' + c.type, charge);
    audit('card.renew', 'card', c.id, { before: before, after: clone(c), chargedCents: charge });
    store.save();
    return { card: clone(c), chargedCents: charge };
  };
  handlers[CHANNELS.CARDS_CONSUME] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    const def = cardDef(c);
    if (def.kind !== 'count') fail('VALIDATION', 'card is not a count card');
    const remaining = (c.totalSessions + c.bonusSessions) - (c.usedSessions || 0);
    if (remaining <= 0) fail('NO_SESSIONS', 'no sessions left on card: ' + c.id);
    const before = clone(c);
    c.usedSessions = (c.usedSessions || 0) + 1;
    const date = isDate(p.date) ? p.date : todayOf();
    ledger(date, 'card_consume', c.id, c.memberId, 'card session used', 0);
    audit('card.consume', 'card', c.id, { before: before, after: clone(c) });
    store.save();
    return { card: clone(c), remaining: remaining - 1 };
  };
  handlers[CHANNELS.CARDS_REFUND] = function (p) {
    const c = find(S().cards, p.id);
    if (!c) fail('NOT_FOUND', 'card not found: ' + String(p.id));
    if (c.status !== 'active') fail('INVALID_STATUS', 'card is not active: ' + c.status);
    const reason = str(p.reason);
    if (!reason) fail('VALIDATION', 'reason is required');
    const evalDate = isDate(p.evalDate) ? p.evalDate : todayOf();
    const def = cardDef(c);
    let base;
    if (def.kind === 'time') {
      const totalDays = c.totalDays || def.days;
      let remainingDays = daysBetween(evalDate, c.endDate);
      if (remainingDays < 0) remainingDays = 0;
      if (remainingDays > totalDays) remainingDays = totalDays;
      base = roundHalfUp(remainingDays * (c.totalPaidCents || 0), totalDays);
    } else {
      let remaining = (c.totalSessions || 0) - (c.usedSessions || 0);
      if (remaining < 0) remaining = 0;
      const totalS = c.totalSessions || 1;
      base = roundHalfUp(remaining * (c.totalPaidCents || 0), totalS);
    }
    let penalty = roundHalfUp(base * C.REFUND_PENALTY_PCT, 100);
    const cap = roundHalfUp(base * C.REFUND_PENALTY_CAP_PCT, 100);
    if (penalty > cap) penalty = cap;
    const refundCents = base - penalty;
    const before = clone(c);
    c.status = 'refunded';
    c.refundCents = refundCents;
    c.refundedAt = nowIso();
    c.refundReason = reason;
    ledger(evalDate, 'card_refund', c.id, c.memberId, 'refund', -refundCents);
    audit('card.refund', 'card', c.id, { before: before, after: { status: 'refunded', refundCents: refundCents }, reason: reason, baseCents: base, penaltyCents: penalty });
    store.save();
    return { card: clone(c), baseCents: base, penaltyCents: penalty, refundCents: refundCents };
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
    ledger(isDate(p.date) ? p.date : todayOf(), 'pt_purchase', rec.id, p.memberId, 'pt package ' + p.sessions, price);
    audit('pt.create', 'ptPackage', rec.id, { after: clone(rec) });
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
    const coach = needCoach(p.coachId);
    const room = str(p.room);
    if (!room) fail('VALIDATION', 'room is required');
    if (!isDate(p.date)) fail('VALIDATION', 'date must be YYYY-MM-DD');
    if (!isTime(p.start) || !isTime(p.end)) fail('VALIDATION', 'start/end must be HH:MM');
    if (p.start >= p.end) fail('VALIDATION', 'start must be before end');
    if ((coach.leaveDates || []).indexOf(p.date) !== -1) fail('COACH_ON_LEAVE', 'coach is on leave on ' + p.date);
    const cf = checkConflicts({ memberId: p.memberId, coachId: p.coachId, room: room, date: p.date, start: p.start, end: p.end, excludeId: null });
    if (cf.conflicts.length) fail('CONFLICT', 'booking conflicts: ' + cf.reasons.join(','), cf);
    const rec = {
      id: store.nextId('booking', 'BKG'), memberId: p.memberId, coachId: p.coachId, room: room,
      date: p.date, start: p.start, end: p.end, status: 'booked', substitutions: [], reschedules: [], createdAt: nowIso(),
    };
    S().bookings.push(rec);
    audit('booking.create', 'booking', rec.id, { after: clone(rec) });
    store.save();
    return { booking: clone(rec) };
  };
  handlers[CHANNELS.BOOKINGS_CANCEL] = function (p) {
    const b = find(S().bookings, p.id);
    if (!b) fail('NOT_FOUND', 'booking not found: ' + String(p.id));
    if (b.status !== 'booked') fail('INVALID_STATUS', 'booking is not booked: ' + b.status);
    const before = clone(b);
    let charged = false;
    if (hoursToStart(b, p.now) < C.FREE_CANCEL_HOURS) {
      deductPtSession(b.memberId, todayOf(p.now));
      charged = true;
    }
    b.status = 'cancelled';
    b.cancelledAt = nowIso();
    b.chargedSession = charged;
    audit('booking.cancel', 'booking', b.id, { before: before, after: { status: 'cancelled', chargedSession: charged }, reason: str(p.reason) });
    store.save();
    return { booking: clone(b), charged: charged };
  };
  handlers[CHANNELS.BOOKINGS_RESCHEDULE] = function (p) {
    const b = find(S().bookings, p.id);
    if (!b) fail('NOT_FOUND', 'booking not found: ' + String(p.id));
    if (b.status !== 'booked') fail('INVALID_STATUS', 'booking is not booked: ' + b.status);
    if (!isDate(p.date)) fail('VALIDATION', 'date must be YYYY-MM-DD');
    if (!isTime(p.start) || !isTime(p.end)) fail('VALIDATION', 'start/end must be HH:MM');
    if (p.start >= p.end) fail('VALIDATION', 'start must be before end');
    const couch = needCoach(b.coachId);
    if ((couch.leaveDates || []).indexOf(p.date) !== -1) fail('COACH_ON_LEAVE', 'coach is on leave on ' + p.date);
    const cf = checkConflicts({ memberId: b.memberId, coachId: b.coachId, room: b.room, date: p.date, start: p.start, end: p.end, excludeId: b.id });
    if (cf.conflicts.length) fail('CONFLICT', 'reschedule conflicts: ' + cf.reasons.join(','), cf);
    const before = clone(b);
    let charged = false;
    if (hoursToStart(b, p.now) < C.FREE_CANCEL_HOURS) {
      deductPtSession(b.memberId, todayOf(p.now));
      charged = true;
    }
    b.date = p.date; b.start = p.start; b.end = p.end;
    b.reschedules.push({ from: { date: before.date, start: before.start, end: before.end }, to: { date: p.date, start: p.start, end: p.end }, charged: charged, at: nowIso() });
    audit('booking.reschedule', 'booking', b.id, { before: { date: before.date, start: before.start, end: before.end }, after: { date: b.date, start: b.start, end: b.end }, charged: charged, reason: str(p.reason) });
    store.save();
    return { booking: clone(b), charged: charged };
  };
  handlers[CHANNELS.BOOKINGS_SUBSTITUTE] = function (p) {
    const b = find(S().bookings, p.id);
    if (!b) fail('NOT_FOUND', 'booking not found: ' + String(p.id));
    if (b.status !== 'booked') fail('INVALID_STATUS', 'booking is not booked: ' + b.status);
    const to = needCoach(p.coachId);
    const orig = needCoach(b.coachId);
    if (to.id === b.coachId) fail('VALIDATION', 'substitute coach is the same as current coach');
    if (to.level !== orig.level) fail('SUBSTITUTE_LEVEL_MISMATCH', 'substitute coach level must equal original level');
    if ((to.leaveDates || []).indexOf(b.date) !== -1) fail('COACH_ON_LEAVE', 'substitute coach is on leave on ' + b.date);
    if (hasCoachConflict(to.id, b.date, b.start, b.end, b.id)) fail('CONFLICT', 'substitute coach is busy on that slot');
    const beforeCoachId = b.coachId;
    b.substitutions.push({ fromCoachId: beforeCoachId, toCoachId: to.id, at: nowIso() });
    b.coachId = to.id;
    audit('booking.substitute', 'booking', b.id, { before: { coachId: beforeCoachId }, after: { coachId: to.id }, reason: str(p.reason) });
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
    audit('visit.create', 'visit', rec.id, { after: clone(rec) });
    store.save();
    return { visit: clone(rec) };
  };

  /* ---- pricing ---- */
  handlers[CHANNELS.PRICING_LIST] = function () {
    return { pricing: clone(S().pricing), cardTypes: clone(C.CARD_TYPE_DEFS) };
  };
  handlers[CHANNELS.PRICING_UPDATE] = function (p) {
    const type = str(p.type);
    if (C.CARD_TYPES.indexOf(type) === -1) fail('VALIDATION', 'type must be one of ' + C.CARD_TYPES.join(','));
    if (!Number.isInteger(p.priceCents) || p.priceCents <= 0) fail('VALIDATION', 'priceCents must be a positive integer');
    const before = S().pricing[type];
    S().pricing[type] = p.priceCents;
    audit('pricing.update', 'pricing', type, { before: { priceCents: before }, after: { priceCents: p.priceCents } });
    store.save();
    return { pricing: clone(S().pricing) };
  };

  /* ---- reports（对账单） ---- */
  function statementData(p) {
    needMember(p.memberId);
    if (!isDate(p.from) || !isDate(p.to)) fail('VALIDATION', 'from/to must be YYYY-MM-DD');
    if (p.from > p.to) fail('VALIDATION', 'from must not be after to');
    const items = S().ledger.filter(function (e) { return e.memberId === p.memberId && e.date >= p.from && e.date <= p.to; })
      .slice().sort(function (a, b) { if (a.date !== b.date) return a.date < b.date ? -1 : 1; return a.seq - b.seq; })
      .map(function (e) { return { seq: e.seq, date: e.date, kind: e.kind, refId: e.refId, desc: e.desc, amountCents: e.amountCents }; });
    let total = 0;
    items.forEach(function (it) { total += it.amountCents; });
    return { memberId: p.memberId, from: p.from, to: p.to, items: items, totalCents: total };
  }
  handlers[CHANNELS.REPORTS_STATEMENT] = function (p) { return statementData(p); };
  handlers[CHANNELS.REPORTS_STATEMENT_CSV] = function (p) {
    const st = statementData(p);
    const lines = ['date,kind,refId,desc,amountCents'];
    st.items.forEach(function (it) { lines.push([it.date, it.kind, it.refId, it.desc, String(it.amountCents)].join(',')); });
    lines.push('TOTAL,,,,' + st.totalCents);
    return { memberId: st.memberId, from: st.from, to: st.to, rows: st.items.length, totalCents: st.totalCents, csv: lines.join('\n') + '\n' };
  };

  /* ---- audit ---- */
  handlers[CHANNELS.AUDIT_LIST] = function (p) {
    const limit = Math.min((p.limit === undefined ? 50 : p.limit), 200);
    const items = S().audit.slice(-limit);
    return { items: items, total: S().audit.length };
  };

  function dispatch(channel, payload) {
    const h = handlers[channel];
    if (!h) fail('VALIDATION', 'unknown channel: ' + String(channel));
    return h(payload || {});
  }

  /* 旧数据迁移审计（首次 load 迁移到 v3 时记一条） */
  if (S().migratedFrom && !S().migratedFromAudited) {
    audit('data.migrate', null, null, { from: S().migratedFrom, to: 3 });
    S().migratedFromAudited = true;
    store.save();
  }

  return { dispatch: dispatch, handlers: handlers };
}

module.exports = { createServices };
