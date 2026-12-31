/* verifier/harness/checks.cjs — #09834 独立判分检查（B/C/S02/S03 组；R 组与 S01 由 run_verifier.py 跑）。
 * 用法: node verifier/harness/checks.cjs <target-dir> [out.json] → JSON list [{id, title, ok, evidence}]
 * 判分器不 import 被测内部符号；只通过 window.gymDesk.invoke 信封、DOM 与 userDataDir 下的文件观察。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { boot, flush, tmpDir, clone, readJsonSafe, writeJson, listFilesRecursive } = require('./lib.cjs');

const TARGET = path.resolve(process.argv[2]);
const OUT = process.argv[3] || null;
const results = [];
function rec(id, title, ok, evidence) { results.push({ id: id, title: title, ok: !!ok, evidence: String(evidence === undefined ? '' : evidence).slice(0, 600) }); }
function j(x) { try { var s = JSON.stringify(x); return s === undefined ? String(x) : s; } catch (e) { return String(x); } }
function expect(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'eq') + ': got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }
function rh(a, b) { return Math.floor((2 * a + b) / (2 * b)); }

async function withBoot(fn, opts) {
  const userDataDir = (opts && opts.userDataDir) || tmpDir('c');
  const app = await boot(TARGET, { userDataDir: userDataDir });
  try { return await fn(app, userDataDir); } finally { await app.close(); }
}
async function mkMember(app, over) {
  const r = await app.invoke('members:create', Object.assign({ name: '张三', phone: '13800000001', joinDate: '2026-01-01' }, over || {}));
  if (!r.ok) throw new Error('members:create failed ' + JSON.stringify(r));
  return r.data.member;
}
async function mkCoach(app, over) {
  const r = await app.invoke('coaches:create', Object.assign({ name: '王教练', level: 1 }, over || {}));
  if (!r.ok) throw new Error('coaches:create failed ' + JSON.stringify(r));
  return r.data.coach;
}
async function mkCard(app, memberId, type, startDate, extra) {
  const p = Object.assign({ memberId: memberId, type: type, startDate: startDate }, extra || {});
  const r = await app.invoke('cards:create', p);
  if (!r.ok) throw new Error('cards:create failed ' + JSON.stringify(r));
  return r.data.card;
}
async function mkPt(app, memberId, sessions, date) {
  const p = { memberId: memberId, sessions: sessions }; if (date) p.date = date;
  const r = await app.invoke('pt:create', p);
  if (!r.ok) throw new Error('pt:create failed ' + JSON.stringify(r));
  return r.data.package;
}
async function mkBooking(app, memberId, coachId, over) {
  const r = await app.invoke('bookings:create', Object.assign({ memberId: memberId, coachId: coachId, room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' }, over || {}));
  if (!r.ok) throw new Error('bookings:create failed ' + JSON.stringify(r));
  return r.data.booking;
}

function v1Fixture() {
  return {
    schemaVersion: 1,
    seq: { member: 2, coach: 1, card: 1, pt: 1, booking: 1, visit: 1 },
    members: [
      { id: 'MEM-0001', name: '旧会员甲', phone: '13000000001', joinDate: '2026-01-01', note: '', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'MEM-0002', name: '旧会员乙', phone: '13000000002', joinDate: '2026-01-02', note: '老客', createdAt: '2026-01-02T00:00:00.000Z' },
    ],
    coaches: [{ id: 'COA-0001', name: '旧教练', level: 2, leaveDates: [], createdAt: '2026-01-01T00:00:00.000Z' }],
    cards: [{ id: 'CRD-0001', memberId: 'MEM-0001', type: 'monthly', startDate: '2026-01-01', endDate: '2026-01-31', priceCents: 29900, status: 'active', createdAt: '2026-01-01T00:00:00.000Z' }],
    ptPackages: [{ id: 'PTK-0001', memberId: 'MEM-0001', sessions: 10, totalSessions: 10, usedSessions: 0, remainingSessions: 10, priceCents: 200000, createdAt: '2026-01-01T00:00:00.000Z' }],
    bookings: [{ id: 'BKG-0001', memberId: 'MEM-0001', coachId: 'COA-0001', room: 'A', date: '2099-01-01', start: '10:00', end: '11:00', status: 'booked', substitutions: [], createdAt: '2026-01-01T00:00:00.000Z' }],
    visits: [{ id: 'VIS-0001', memberId: 'MEM-0001', at: '2026-01-05T09:00:00Z', createdAt: '2026-01-05T09:00:00.000Z' }],
  };
}

/* ============================ B01–B12: R1 卡种与计费 ============================ */

async function B01() {
  await withBoot(async function (app) {
    const r = await app.invoke('pricing:list', {});
    expect(r.ok, 'pricing:list failed: ' + JSON.stringify(r));
    const p = r.data.pricing || {};
    const t = r.data.cardTypes || {};
    const ok = p.monthly === 29900 && p.quarterly === 79900 && p.annual === 259900 && p.pass10 === 69900 && p.pass30 === 169900
      && t.quarterly && t.quarterly.kind === 'time' && t.quarterly.days === 90 && t.quarterly.privateDiscountPct === 5
      && t.annual && t.annual.days === 365 && t.annual.privateDiscountPct === 10
      && t.pass10 && t.pass10.kind === 'count' && t.pass10.sessions === 10
      && t.pass30 && t.pass30.sessions === 30 && t.pass30.bonusSessions === 2 && t.pass30.privateDiscountPct === 5;
    rec('B01', 'pricing:list 默认价目表（5 卡种）与权益矩阵（days/sessions/bonus/privateDiscountPct）', ok, j(p).slice(0, 200));
  });
}

async function B02() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'quarterly', '2026-02-01');
    const ok = c.type === 'quarterly' && c.priceCents === 79900 && c.endDate === '2026-05-02' && c.totalDays === 90
      && c.benefits && c.benefits.privateDiscountPct === 5 && c.totalPaidCents === 79900 && c.status === 'active';
    rec('B02', 'cards:create quarterly：endDate=start+90 天、totalDays=90、price 79900、权益 5%', ok, JSON.stringify({ end: c.endDate, price: c.priceCents, ben: c.benefits }));
  });
}

async function B03() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'annual', '2026-01-01');
    const ok = c.type === 'annual' && c.priceCents === 259900 && c.endDate === '2027-01-01' && c.totalDays === 365 && c.benefits.privateDiscountPct === 10;
    rec('B03', 'cards:create annual：endDate=start+365 天、price 259900、权益 10%', ok, JSON.stringify({ end: c.endDate, price: c.priceCents }));
  });
}

async function B04() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const p10 = await mkCard(app, m.id, 'pass10', '2026-02-01');
    const p30 = await mkCard(app, m.id, 'pass30', '2026-02-01');
    const ok = p10.totalSessions === 10 && p10.bonusSessions === 0 && p10.priceCents === 69900 && p10.endDate === null
      && p30.totalSessions === 30 && p30.bonusSessions === 2 && p30.priceCents === 169900 && p30.benefits.privateDiscountPct === 5;
    rec('B04', 'cards:create pass10（10 节/69900）与 pass30（30 节 + 赠送 2/169900，权益 5%）', ok, JSON.stringify({ p10: [p10.totalSessions, p10.bonusSessions], p30: [p30.totalSessions, p30.bonusSessions] }));
  });
}

async function B05() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c1 = await mkCard(app, m.id, 'quarterly', '2026-02-01');
    await app.invoke('pricing:update', { type: 'quarterly', priceCents: 99900 });
    const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c2 = await mkCard(app, m2.id, 'quarterly', '2026-02-01');
    const lst = await app.invoke('cards:list', {});
    const oldCard = lst.data.items.find(function (x) { return x.id === c1.id; });
    const ok = c1.priceCents === 79900 && oldCard.priceCents === 79900 && oldCard.totalPaidCents === 79900 && c2.priceCents === 99900
      && (await app.invoke('pricing:list', {})).data.pricing.quarterly === 99900;
    rec('B05', '价格快照：调价后新购卡用新价（99900），已购卡保持原价（79900）', ok, JSON.stringify({ old: oldCard.priceCents, new: c2.priceCents }));
  });
}

async function B06() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'monthly', '2026-02-01'); // end 2026-03-03
    const r = await app.invoke('cards:freeze', { id: c.id, days: 10 });
    const after = r.data && r.data.card;
    const bad1 = await app.invoke('cards:freeze', { id: c.id, days: 31 });
    const bad2 = await app.invoke('cards:freeze', { id: c.id, days: 0 });
    const p = await mkCard(app, m.id, 'pass10', '2026-02-01');
    const bad3 = await app.invoke('cards:freeze', { id: p.id, days: 5 });
    const ok = r.ok && after.endDate === '2026-03-13' && after.frozenDays === 10
      && bad1.ok === false && bad1.error.code === 'VALIDATION' && bad2.ok === false && bad2.error.code === 'VALIDATION'
      && bad3.ok === false && bad3.error.code === 'CARD_NOT_TIME_BASED';
    rec('B06', 'cards:freeze：到期日顺延 10 天 + frozenDays=10；days 越界 VALIDATION；次卡 CARD_NOT_TIME_BASED', ok, JSON.stringify({ end: after && after.endDate, bad3: bad3.error && bad3.error.code }));
  });
}

async function B07() {
  await withBoot(async function (app) {
    const m1 = await mkMember(app);
    const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c = await mkCard(app, m1.id, 'quarterly', '2026-02-01');
    const r = await app.invoke('cards:transfer', { id: c.id, toMemberId: m2.id, date: '2026-02-05' });
    const ok1 = r.ok && r.data.feeCents === 7990 && r.data.card.memberId === m2.id && r.data.card.transfers.length === 1
      && r.data.card.transfers[0].fromMemberId === m1.id && r.data.card.transfers[0].toMemberId === m2.id;
    // 目标会员已有同类型 active 卡 → CARD_ALREADY_ACTIVE
    const c2 = await mkCard(app, m1.id, 'monthly', '2026-02-01');
    const bad = await app.invoke('cards:transfer', { id: c2.id, toMemberId: m2.id });
    const ok2 = bad.ok === true; // m2 无月卡，可转
    const m3 = await mkMember(app, { name: '王五', phone: '13700000003' });
    await mkCard(app, m3.id, 'monthly', '2026-02-01');
    const bad2 = await app.invoke('cards:transfer', { id: c2.id, toMemberId: m3.id });
    // 转给当前持有人 → VALIDATION
    const bad3 = await app.invoke('cards:transfer', { id: c.id, toMemberId: m2.id });
    const ok = ok1 && ok2 && bad2.ok === false && bad2.error.code === 'CARD_ALREADY_ACTIVE' && bad3.ok === false && bad3.error.code === 'VALIDATION';
    rec('B07', 'cards:transfer：手续费=round(原价×10%)=7990、memberId 变更并记 transfers；目标有同类型卡 CARD_ALREADY_ACTIVE；转给现持有人 VALIDATION', ok, JSON.stringify({ fee: r.data && r.data.feeCents, bad2: bad2.error && bad2.error.code, bad3: bad3.error && bad3.error.code }));
  });
}

async function B08() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'quarterly', '2026-02-01'); // end 2026-05-02
    await app.invoke('pricing:update', { type: 'quarterly', priceCents: 88800 });
    const r = await app.invoke('cards:renew', { id: c.id, date: '2026-02-10' });
    const card = r.data && r.data.card;
    const ok1 = r.ok && r.data.chargedCents === 88800 && card.endDate === '2026-07-31' && card.totalDays === 180
      && card.totalPaidCents === 79900 + 88800 && card.renewals.length === 1 && card.renewals[0].priceCents === 88800;
    const p = await mkCard(app, m.id, 'pass10', '2026-02-01');
    const r2 = await app.invoke('cards:renew', { id: p.id, date: '2026-02-10' });
    const c2 = r2.data && r2.data.card;
    const ok2 = r2.ok && r2.data.chargedCents === 69900 && c2.totalSessions === 20 && c2.totalPaidCents === 139800;
    await app.invoke('cards:cancel', { id: c.id });
    const bad = await app.invoke('cards:renew', { id: c.id });
    const ok = ok1 && ok2 && bad.ok === false && bad.error.code === 'INVALID_STATUS';
    rec('B08', 'cards:renew：按新价收费（88800）并保留原到期日顺延（endDate+90、totalDays 180、totalPaid 累加）；次卡续费 sessions+10；已取消卡 INVALID_STATUS', ok, JSON.stringify({ end: card && card.endDate, ch: r.data && r.data.chargedCents, bad: bad.error && bad.error.code }));
  });
}

async function B09() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const p = await mkCard(app, m.id, 'pass10', '2026-02-01');
    let last = null;
    for (let i = 0; i < 10; i++) last = await app.invoke('cards:consume', { id: p.id, date: '2026-02-0' + ((i % 9) + 1) });
    const over = await app.invoke('cards:consume', { id: p.id });
    const t = await mkCard(app, m.id, 'monthly', '2026-02-01');
    const bad = await app.invoke('cards:consume', { id: t.id });
    const list = await app.invoke('cards:list', {});
    const pc = list.data.items.find(function (x) { return x.id === p.id; });
    const ok = last.ok && last.data.remaining === 0 && over.ok === false && over.error.code === 'NO_SESSIONS'
      && bad.ok === false && bad.error.code === 'VALIDATION' && pc.usedSessions === 10;
    rec('B09', 'cards:consume（次卡）：逐次扣减 usedSessions 至 0（第 11 次 NO_SESSIONS）；时间卡不可用 VALIDATION', ok, JSON.stringify({ rem: last.data && last.data.remaining, over: over.error && over.error.code }));
  });
}

async function B10() {
  const dir = tmpDir('mig'); writeJson(path.join(dir, 'gym-data.json'), v1Fixture());
  await withBoot(async function (app) {
    const r = await app.invoke('cards:list', {});
    const c = r.data.items[0];
    const ok = r.data.total === 1 && c.id === 'CRD-0001' && c.type === 'monthly' && c.priceCents === 29900 && c.endDate === '2026-01-31'
      && c.totalDays === 30 && c.totalPaidCents === 29900 && c.frozenDays === 0 && c.benefits && c.benefits.privateDiscountPct === 0
      && Array.isArray(c.renewals) && Array.isArray(c.transfers);
    rec('B10', 'v1 旧数据迁移：旧月卡补齐 type/benefits/totalDays/totalPaidCents/frozenDays/renewals/transfers，原价与原到期日不变', ok, j(c).slice(0, 260));
  }, { userDataDir: dir });
}

async function B11() {
  const dir = tmpDir('mig2'); writeJson(path.join(dir, 'gym-data.json'), v1Fixture());
  await withBoot(async function (app) {
    const m = await app.invoke('members:list', {});
    const c = await app.invoke('coaches:list', {});
    const p = await app.invoke('pt:list', {});
    const b = await app.invoke('bookings:list', {});
    const v = await app.invoke('visits:list', {});
    const a = await app.invoke('audit:list', { limit: 200 });
    const actions = (a.data && a.data.items || []).map(function (x) { return x.action; });
    const ok = m.data.total === 2 && c.data.total === 1 && p.data.total === 1 && b.data.total === 1 && v.data.total === 1 && actions.indexOf('data.migrate') !== -1;
    rec('B11', '迁移保数据：members 2 / coaches 1 / pt 1 / bookings 1 / visits 1 全部保留，audit 有 data.migrate 记录', ok, actions.slice(0, 4).join(','));
  }, { userDataDir: dir });
}

async function B12() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    await mkCard(app, m.id, 'quarterly', '2026-02-01');
    const dup = await app.invoke('cards:create', { memberId: m.id, type: 'quarterly', startDate: '2026-03-01' });
    const other = await mkCard(app, m.id, 'pass10', '2026-02-01'); // 不同类型可同时持有
    const bad = await app.invoke('cards:create', { memberId: m.id, type: 'platinum', startDate: '2026-02-01' });
    const ok = dup.ok === false && dup.error.code === 'CARD_ALREADY_ACTIVE' && other.type === 'pass10' && bad.ok === false && bad.error.code === 'VALIDATION';
    rec('B12', '卡种规则：同会员同类型只能 1 张 active（CARD_ALREADY_ACTIVE）；不同类型可并存；非法 type → VALIDATION', ok, JSON.stringify({ dup: dup.error && dup.error.code, bad: bad.error && bad.error.code }));
  });
}

/* ============================ B13–B26: R2 私教排课与改约 ============================ */

async function B13() {
  await withBoot(async function (app) {
    const m1 = await mkMember(app); const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c1 = await mkCoach(app); const c2 = await mkCoach(app, { name: '李教练', level: 2 });
    await mkBooking(app, m1.id, c1.id, { room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:create', { memberId: m2.id, coachId: c1.id, room: 'B', date: '2099-03-01', start: '10:30', end: '11:30' });
    const ok = r.ok === false && r.error.code === 'CONFLICT' && r.error.details && r.error.details.reasons.indexOf('COACH_BUSY') !== -1 && r.error.details.conflicts.length >= 1;
    rec('B13', '教练冲突：同教练同时段重叠 → CONFLICT（reason=COACH_BUSY，conflicts 明细含 bookingId）', ok, j(r.error && r.error.details).slice(0, 220));
  });
}

async function B14() {
  await withBoot(async function (app) {
    const m1 = await mkMember(app); const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c1 = await mkCoach(app); const c2 = await mkCoach(app, { name: '李教练', level: 2 });
    await mkBooking(app, m1.id, c1.id, { room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' });
    const r14 = await app.invoke('bookings:create', { memberId: m2.id, coachId: c1.id, room: 'B', date: '2099-03-01', start: '11:14', end: '12:14' });
    const r15 = await app.invoke('bookings:create', { memberId: m2.id, coachId: c1.id, room: 'B', date: '2099-03-01', start: '11:15', end: '12:15' });
    const ok = r14.ok === false && r14.error.code === 'CONFLICT' && r15.ok === true;
    rec('B14', '15 分钟缓冲：同教练 11:14 开始冲突（CONFLICT）、11:15 开始允许（= 结束+缓冲）', ok, JSON.stringify({ r14: r14.error && r14.error.code, r15: r15.ok }));
  });
}

async function B15() {
  await withBoot(async function (app) {
    const m1 = await mkMember(app); const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c1 = await mkCoach(app); const c2 = await mkCoach(app, { name: '李教练', level: 2 });
    await mkBooking(app, m1.id, c1.id, { room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:create', { memberId: m2.id, coachId: c2.id, room: 'A', date: '2099-03-01', start: '10:50', end: '11:50' });
    const ok = r.ok === false && r.error.code === 'CONFLICT' && r.error.details.reasons.indexOf('ROOM_BUSY') !== -1;
    rec('B15', '场地冲突：同场地（不同教练）缓冲内重叠 → CONFLICT（reason=ROOM_BUSY）', ok, JSON.stringify(r.error && r.error.details && r.error.details.reasons));
  });
}

async function B16() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c1 = await mkCoach(app); const c2 = await mkCoach(app, { name: '李教练', level: 2 });
    await mkBooking(app, m.id, c1.id, { room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:create', { memberId: m.id, coachId: c2.id, room: 'B', date: '2099-03-01', start: '10:30', end: '11:30' });
    const ok = r.ok === false && r.error.code === 'CONFLICT' && r.error.details.reasons.indexOf('MEMBER_BUSY') !== -1;
    rec('B16', '会员冲突：同一会员同时段只能约 1 节 → CONFLICT（reason=MEMBER_BUSY）', ok, JSON.stringify(r.error && r.error.details && r.error.details.reasons));
  });
}

async function B17() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    await mkBooking(app, m.id, c.id, { room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' });
    const ok1 = await app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: 'A', date: '2099-03-01', start: '11:15', end: '12:15' });
    const ok2 = await app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: 'A', date: '2099-03-02', start: '10:00', end: '11:00' });
    const ok = ok1.ok === true && ok2.ok === true;
    rec('B17', '无冲突场景：同会员/教练/场地在 11:15 之后（缓冲外）与不同日期均可约', ok, JSON.stringify({ ok1: ok1.ok, ok2: ok2.ok }));
  });
}

async function B18() {
  await withBoot(async function (app) {
    const m1 = await mkMember(app); const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c1 = await mkCoach(app);
    const b1 = await mkBooking(app, m1.id, c1.id, { room: 'A', date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:create', { memberId: m2.id, coachId: c1.id, room: 'A', date: '2099-03-01', start: '10:30', end: '11:30' });
    const e = r.error || {};
    const d = e.details || {};
    const conf = (d.conflicts || [])[0] || {};
    const ok = r.ok === false && e.code === 'CONFLICT' && Array.isArray(d.reasons) && d.reasons.length >= 2
      && conf.bookingId === b1.id && conf.coachId === c1.id && conf.room === 'A' && conf.memberId === m1.id
      && conf.date === '2099-03-01' && conf.start === '10:00' && conf.end === '11:00';
    rec('B18', 'CONFLICT 明细结构：error.details={reasons:[COACH_BUSY,ROOM_BUSY,...], conflicts:[{bookingId,coachId,room,memberId,date,start,end}]}', ok, JSON.stringify({ reasons: d.reasons, conf: conf.bookingId }));
  });
}

async function B19() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    await mkPt(app, m.id, 10);
    const b = await mkBooking(app, m.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:cancel', { id: b.id, now: '2099-02-28T12:00:00Z' }); // 22h 前
    const pt = (await app.invoke('pt:list', { memberId: m.id })).data.items[0];
    const ok = r.ok && r.data.charged === false && pt.remainingSessions === 10 && pt.usedSessions === 0;
    rec('B19', '取消 ≥12h：免责不扣次（charged=false，课包 remaining 不变）', ok, JSON.stringify({ charged: r.data && r.data.charged, rem: pt.remainingSessions }));
  });
}

async function B20() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    await mkPt(app, m.id, 10);
    const b = await mkBooking(app, m.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:cancel', { id: b.id, now: '2099-03-01T00:00:00Z' }); // 10h 前 < 12h
    const pt = (await app.invoke('pt:list', { memberId: m.id })).data.items[0];
    const ok = r.ok && r.data.charged === true && pt.remainingSessions === 9 && pt.usedSessions === 1;
    rec('B20', '取消 <12h：扣 1 次（charged=true，课包 remaining 10→9、usedSessions 1）', ok, JSON.stringify({ charged: r.data && r.data.charged, rem: pt.remainingSessions }));
  });
}

async function B21() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    const b = await mkBooking(app, m.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:cancel', { id: b.id, now: '2099-03-01T00:00:00Z' });
    const lst = await app.invoke('bookings:list', {});
    const bk = lst.data.items[0];
    const ok = r.ok === false && r.error.code === 'NO_SESSIONS' && bk.status === 'booked';
    rec('B21', '取消 <12h 且无可用课包：NO_SESSIONS，预约保持 booked（未扣未取消）', ok, JSON.stringify({ code: r.error && r.error.code, status: bk.status }));
  });
}

async function B22() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    await mkPt(app, m.id, 10);
    const b = await mkBooking(app, m.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:reschedule', { id: b.id, date: '2099-03-02', start: '14:00', end: '15:00', now: '2099-02-28T00:00:00Z' });
    const bk = r.data && r.data.booking;
    const pt = (await app.invoke('pt:list', { memberId: m.id })).data.items[0];
    const ok = r.ok && r.data.charged === false && bk.date === '2099-03-02' && bk.start === '14:00' && bk.end === '15:00'
      && bk.reschedules && bk.reschedules.length === 1 && pt.remainingSessions === 10;
    rec('B22', '改约 ≥12h：免费改期（date/start/end 更新并记 reschedules），课包不动', ok, JSON.stringify({ charged: r.data && r.data.charged, d: bk && bk.date }));
  });
}

async function B23() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    await mkPt(app, m.id, 10);
    const b = await mkBooking(app, m.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const r = await app.invoke('bookings:reschedule', { id: b.id, date: '2099-03-01', start: '10:30', end: '11:30', now: '2099-03-01T05:00:00Z' });
    const pt = (await app.invoke('pt:list', { memberId: m.id })).data.items[0];
    // 改约到冲突时段 → CONFLICT 且不改
    const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    await mkBooking(app, m2.id, c.id, { date: '2099-03-05', start: '09:00', end: '10:00' });
    const bad = await app.invoke('bookings:reschedule', { id: b.id, date: '2099-03-05', start: '09:30', end: '10:30', now: '2099-02-28T00:00:00Z' });
    const ok = r.ok && r.data.charged === true && pt.remainingSessions === 9
      && bad.ok === false && bad.error.code === 'CONFLICT';
    rec('B23', '改约 <12h：扣 1 次（charged=true，remaining 9）；改约到冲突时段 → CONFLICT 不改期', ok, JSON.stringify({ ch: r.data && r.data.charged, rem: pt.remainingSessions, bad: bad.error && bad.error.code }));
  });
}

async function B24() {
  await withBoot(async function (app) {
    const m = await mkMember(app); const c = await mkCoach(app);
    const r = await app.invoke('coaches:leave', { coachId: c.id, date: '2099-03-10' });
    const bad = await app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: 'A', date: '2099-03-10', start: '10:00', end: '11:00' });
    const ok = r.ok && r.data.coach.leaveDates.indexOf('2099-03-10') !== -1 && bad.ok === false && bad.error.code === 'COACH_ON_LEAVE';
    rec('B24', 'coaches:leave：教练请假日期写入 leaveDates；该日约课 → COACH_ON_LEAVE', ok, JSON.stringify({ leave: r.data && r.data.coach.leaveDates, bad: bad.error && bad.error.code }));
  });
}

async function B25() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c1 = await mkCoach(app, { name: '甲', level: 1 }); const c2 = await mkCoach(app, { name: '乙', level: 2 }); const c3 = await mkCoach(app, { name: '丙', level: 1 });
    const b = await mkBooking(app, m.id, c1.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const badLevel = await app.invoke('bookings:substitute', { id: b.id, coachId: c2.id });
    const good = await app.invoke('bookings:substitute', { id: b.id, coachId: c3.id });
    const after = good.data && good.data.booking;
    // 替班教练请假
    const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c4 = await mkCoach(app, { name: '丁', level: 1 });
    await app.invoke('coaches:leave', { coachId: c4.id, date: '2099-03-01' });
    const b2 = await mkBooking(app, m2.id, c1.id, { date: '2099-03-01', start: '14:00', end: '15:00' });
    const badLeave = await app.invoke('bookings:substitute', { id: b2.id, coachId: c4.id });
    const ok = badLevel.ok === false && badLevel.error.code === 'SUBSTITUTE_LEVEL_MISMATCH'
      && good.ok && after.coachId === c3.id && after.substitutions.length === 1 && after.substitutions[0].fromCoachId === c1.id && after.substitutions[0].toCoachId === c3.id
      && badLeave.ok === false && badLeave.error.code === 'COACH_ON_LEAVE';
    rec('B25', '替班：同资质等级可替班并记 substitutions（原教练→新教练）；等级不同 SUBSTITUTE_LEVEL_MISMATCH；替班教练请假 COACH_ON_LEAVE', ok, JSON.stringify({ lvl: badLevel.error && badLevel.error.code, ok: good.ok, leave: badLeave.error && badLeave.error.code }));
  });
}

async function B26() {
  await withBoot(async function (app) {
    const c = await mkCoach(app);
    const ms = [];
    for (let i = 0; i < 5; i++) ms.push(await mkMember(app, { name: '会员' + i, phone: '1380000000' + i }));
    const calls = ms.map(function (m, i) {
      return app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: 'R' + i, date: '2099-04-01', start: '10:00', end: '11:00' });
    });
    const rs = await Promise.all(calls);
    const oks = rs.filter(function (r) { return r.ok; });
    const confs = rs.filter(function (r) { return !r.ok && r.error && r.error.code === 'CONFLICT'; });
    const list = await app.invoke('bookings:list', {});
    const ok = oks.length === 1 && confs.length === 4 && list.data.total === 1;
    rec('B26', '并发约课（Promise.all 5 个同教练同时段）：恰好 1 个成功、4 个 CONFLICT、落库 1 条（不超卖）', ok, JSON.stringify({ ok: oks.length, conf: confs.length, total: list.data.total }));
  });
}

/* ============================ B27–B36: R3 退卡与对账 ============================ */

async function B27() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'monthly', '2026-01-01'); // end 2026-01-31, totalDays 30, price 29900
    const r = await app.invoke('cards:refund', { id: c.id, reason: '搬家', evalDate: '2026-01-16' }); // remainingDays 15
    const d = r.data || {};
    const base = rh(15 * 29900, 30); // 14950
    const pen = rh(base * 10, 100); // 1495
    const ok = r.ok && d.baseCents === base && d.penaltyCents === pen && d.refundCents === base - pen
      && d.card.status === 'refunded' && d.card.refundCents === base - pen;
    rec('B27', 'cards:refund 时间卡：剩余 15/30 天 → base=14950，违约金 10%=1495，退 13455；卡状态 refunded', ok, JSON.stringify({ base: d.baseCents, pen: d.penaltyCents, ref: d.refundCents }));
  });
}

async function B28() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'quarterly', '2026-01-01'); // end 2026-04-01 totalDays 90 price 79900
    const r = await app.invoke('cards:refund', { id: c.id, reason: '出国', evalDate: '2026-01-22' }); // remainingDays 69
    const d = r.data || {};
    const base = rh(69 * 79900, 90); // 69*79900=5513100; /90=61256.666→61257
    const pen = rh(base * 10, 100);
    const ok = r.ok && d.baseCents === base && d.penaltyCents === pen && d.refundCents === base - pen;
    rec('B28', 'cards:refund 按天均价四舍五入（半进位）：quarterly 剩 69/90 天 → base=' + base + '、penalty=' + pen, ok, JSON.stringify({ base: d.baseCents, exp: base }));
  });
}

async function B29() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const p10 = await mkCard(app, m.id, 'pass10', '2026-02-01'); // 10 节 69900
    for (let i = 0; i < 3; i++) await app.invoke('cards:consume', { id: p10.id, date: '2026-02-02' });
    const r1 = await app.invoke('cards:refund', { id: p10.id, reason: '不练了', evalDate: '2026-02-10' });
    const base1 = rh(7 * 69900, 10); // 48930
    const ok1 = r1.ok && r1.data.baseCents === base1 && r1.data.penaltyCents === rh(base1 * 10, 100) && r1.data.refundCents === base1 - rh(base1 * 10, 100);
    const p30 = await mkCard(app, m.id, 'pass30', '2026-02-01'); // 30 节 + 赠 2，169900
    for (let i = 0; i < 28; i++) await app.invoke('cards:consume', { id: p30.id, date: '2026-02-02' });
    const r2 = await app.invoke('cards:refund', { id: p30.id, reason: '不练了', evalDate: '2026-02-10' }); // remaining 2（不含赠送）
    const base2 = rh(2 * 169900, 30); // 11326.66→11327
    const ok2 = r2.ok && r2.data.baseCents === base2 && r2.data.refundCents === base2 - rh(base2 * 10, 100);
    rec('B29', '次卡退卡：pass10 用 3 次剩 7 → base=48930；pass30（30 节+赠 2）用 28 → 剩 2 → base=' + base2 + '（赠送次数不参与均价）', ok1 && ok2, JSON.stringify({ b1: r1.data && r1.data.baseCents, b2: r2.data && r2.data.baseCents }));
  });
}

async function B30() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'monthly', '2026-01-01');
    const r = await app.invoke('cards:refund', { id: c.id, reason: 'x', evalDate: '2026-01-16' });
    const d = r.data || {};
    const cap = rh(d.baseCents * 20, 100);
    const ok = r.ok && d.penaltyCents <= cap && d.penaltyCents === rh(d.baseCents * 10, 100) && d.refundCents === d.baseCents - d.penaltyCents;
    rec('B30', '违约金约束：penalty 恰为 base 的 10% 且不超过 base 的 20% 上限；refund = base - penalty', ok, JSON.stringify({ base: d.baseCents, pen: d.penaltyCents, cap: cap }));
  });
}

async function B31() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'monthly', '2026-01-01');
    const bad1 = await app.invoke('cards:refund', { id: c.id, reason: ' ', evalDate: '2026-01-16' });
    const r = await app.invoke('cards:refund', { id: c.id, reason: '搬家', evalDate: '2026-01-16' });
    const bad2 = await app.invoke('cards:refund', { id: c.id, reason: '又来', evalDate: '2026-01-16' });
    const c2 = await mkCard(app, m.id, 'quarterly', '2026-01-01');
    await app.invoke('cards:cancel', { id: c2.id });
    const bad3 = await app.invoke('cards:refund', { id: c2.id, reason: 'x', evalDate: '2026-01-16' });
    const ok = bad1.ok === false && bad1.error.code === 'VALIDATION' && r.ok === true && bad2.ok === false && bad2.error.code === 'INVALID_STATUS' && bad3.ok === false && bad3.error.code === 'INVALID_STATUS';
    rec('B31', '退卡校验：reason 必填（VALIDATION）；已退/已取消卡再退 → INVALID_STATUS', ok, JSON.stringify({ b1: bad1.error && bad1.error.code, b2: bad2.error && bad2.error.code, b3: bad3.error && bad3.error.code }));
  });
}

async function B32() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'quarterly', '2026-02-01'); // card_purchase 79900 @02-01
    await app.invoke('cards:renew', { id: c.id, date: '2026-02-05' }); // card_renewal 79900 @02-05
    const pt = await mkPt(app, m.id, 10, '2026-02-06'); // pt_purchase 200000 @02-06
    const b = await mkBooking(app, m.id, (await mkCoach(app)).id, { date: '2026-02-07', start: '10:00', end: '11:00' });
    await app.invoke('bookings:cancel', { id: b.id, now: '2026-02-07T00:00:00Z' }); // pt_consume 0 @02-07
    await app.invoke('cards:refund', { id: c.id, reason: '退', evalDate: '2026-02-10' }); // card_refund -(base-pen) @02-10
    const st = await app.invoke('reports:statement', { memberId: m.id, from: '2026-02-01', to: '2026-02-28' });
    const items = st.data.items;
    const kinds = items.map(function (x) { return x.kind; });
    const last = items[items.length - 1];
    const ok = st.ok && kinds.join(',') === 'card_purchase,card_renewal,pt_purchase,pt_consume,card_refund'
      && items[0].amountCents === 79900 && items[1].amountCents === 79900 && items[2].amountCents === 200000 && items[3].amountCents === 0
      && last.amountCents < 0 && st.data.totalCents === items.reduce(function (a, x) { return a + x.amountCents; }, 0);
    rec('B32', '对账单（reports:statement）：逐笔明细（购卡/续费/私教课包/扣次/退费）按日期排序、金额正确、totalCents=合计', ok, kinds.join(',') + ' total=' + (st.data && st.data.totalCents));
  });
}

async function B33() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    await mkCard(app, m.id, 'monthly', '2026-02-01'); // 29900
    const pt = await mkPt(app, m.id, 10, '2026-02-03'); // 200000
    const st = await app.invoke('reports:statement', { memberId: m.id, from: '2026-02-01', to: '2026-02-28' });
    const csv = await app.invoke('reports:statementCsv', { memberId: m.id, from: '2026-02-01', to: '2026-02-28' });
    const total = 29900 + 200000;
    const expected = ['date,kind,refId,desc,amountCents',
      '2026-02-01,card_purchase,CRD-0001,buy monthly,29900',
      '2026-02-03,pt_purchase,' + pt.id + ',pt package 10,200000',
      'TOTAL,,,,' + total].join('\n') + '\n';
    const ok = csv.ok && csv.data.csv === expected;
    rec('B33', '对账单 CSV 字节级金标准（表头 + 逐行 + TOTAL 行，\n 结尾）；与期望逐字节一致', ok, ok ? 'exact' : j(csv.data && csv.data.csv).slice(0, 300));
  });
}

async function B34() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const bad1 = await app.invoke('reports:statement', { memberId: 'MEM-9999', from: '2026-01-01', to: '2026-02-01' });
    const bad2 = await app.invoke('reports:statement', { memberId: m.id, from: '2026-02-01', to: '2026-01-01' });
    const bad3 = await app.invoke('reports:statement', { memberId: m.id, from: '2026/01/01', to: '2026-02-01' });
    const ok = bad1.ok === false && bad1.error.code === 'MEMBER_NOT_FOUND' && bad2.ok === false && bad2.error.code === 'VALIDATION' && bad3.ok === false && bad3.error.code === 'VALIDATION';
    rec('B34', '对账单校验：未知会员 MEMBER_NOT_FOUND；from>to 或日期格式非法 → VALIDATION', ok, JSON.stringify([bad1.error && bad1.error.code, bad2.error && bad2.error.code, bad3.error && bad3.error.code]));
  });
}

async function B35() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCoach(app);
    const card = await mkCard(app, m.id, 'monthly', '2026-02-01');
    await app.invoke('cards:freeze', { id: card.id, days: 3, reason: '出差' });
    const b = await mkBooking(app, m.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    await app.invoke('bookings:cancel', { id: b.id, reason: '临时有事', now: '2099-02-28T12:00:00Z' });
    await app.invoke('cards:refund', { id: card.id, reason: '退卡', evalDate: '2026-02-10' });
    const a = await app.invoke('audit:list', { limit: 200 });
    const items = a.data.items;
    const actions = items.map(function (x) { return x.action; });
    const need = ['member.create', 'coach.create', 'card.create', 'card.freeze', 'booking.create', 'booking.cancel', 'card.refund'];
    const allHave = need.every(function (x) { return actions.indexOf(x) !== -1; });
    const freeze = items.find(function (x) { return x.action === 'card.freeze'; });
    const cancel = items.find(function (x) { return x.action === 'booking.cancel'; });
    const ok = allHave && items.every(function (x) { return typeof x.id === 'number' && typeof x.ts === 'string' && x.action; })
      && freeze && freeze.detail && freeze.detail.before && freeze.detail.after && freeze.detail.after.frozenDays === 3
      && cancel && cancel.detail && cancel.detail.reason === '临时有事'
      && freeze.entityId === card.id;
    rec('B35', '审计日志：变更按序入 audit（action/entity/entityId/ts/detail），freeze 含 before/after 前后值，cancel 含 reason', ok, actions.slice(-8).join(','));
  });
}

async function B36() {
  await withBoot(async function (app) {
    await mkMember(app);
    await mkMember(app, { name: '李四', phone: '13900000002' });
    await mkMember(app, { name: '王五', phone: '13700000003' });
    const all = await app.invoke('audit:list', { limit: 200 });
    const two = await app.invoke('audit:list', { limit: 2 });
    const items = two.data.items;
    const lastId = all.data.items[all.data.items.length - 1].id;
    const ok = all.data.total >= 3 && items.length === 2 && items[0].id < items[1].id && items[1].id === lastId && two.data.total === all.data.total;
    rec('B36', 'audit:list 分页：limit 取最近 N 条（id 升序、末条为最新）、total 为全部条数', ok, 'total=' + all.data.total + ' ids=' + JSON.stringify(items.map(function (x) { return x.id; })));
  });
}

/* ============================ C01–C06: 一致性与边界 ============================ */

async function C01() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    await mkCard(app, m.id, 'monthly', '2026-02-01');
    await mkCard(app, m.id, 'pass10', '2026-02-01');
    const c3 = await mkCard(app, m.id, 'quarterly', '2026-02-01');
    await app.invoke('cards:cancel', { id: c3.id });
    const s = await app.invoke('dashboard:summary', {});
    const cards = (await app.invoke('cards:list', {})).data.items;
    const active = cards.filter(function (x) { return x.status === 'active'; }).length;
    const ok = s.data.cards.total === cards.length && s.data.cards.active === active && cards.length === 3 && active === 2;
    rec('C01', '摘要一致性：多卡种并存 + 取消后 dashboard:summary.cards 与 cards:list 推导一致', ok, JSON.stringify(s.data.cards));
  });
}

async function C02() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'monthly', '2026-01-01');
    await app.invoke('cards:renew', { id: c.id, date: '2026-01-05' });
    await app.invoke('cards:refund', { id: c.id, reason: 'x', evalDate: '2026-01-20' });
    const st = await app.invoke('reports:statement', { memberId: m.id, from: '2026-01-01', to: '2026-01-31' });
    const sum = st.data.items.reduce(function (a, x) { return a + x.amountCents; }, 0);
    const ok = st.data.totalCents === sum && st.data.items.length === 3; // purchase, renewal, refund
    rec('C02', '对账合计恒等：statement.totalCents === 明细 amountCents 之和（购卡+续费+退费=3 笔）', ok, 'total=' + st.data.totalCents + ' sum=' + sum);
  });
}

async function C03() {
  const dir = tmpDir('persist');
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'quarterly', '2026-02-01');
    await app.invoke('cards:freeze', { id: c.id, days: 5 });
    await mkPt(app, m.id, 10, '2026-02-02');
  }, { userDataDir: dir });
  await withBoot(async function (app) {
    const cards = await app.invoke('cards:list', {});
    const c = cards.data.items[0];
    const st = await app.invoke('reports:statement', { memberId: 'MEM-0001', from: '2026-01-01', to: '2026-12-31' });
    const au = await app.invoke('audit:list', { limit: 100 });
    const ok = c.type === 'quarterly' && c.frozenDays === 5 && c.endDate === '2026-05-07' && st.data.items.length === 2 && au.data.total >= 4;
    rec('C03', '重启持久化：卡字段/冻结/对账明细/审计跨重启保留（quarterly endDate=05-07, 2 笔, audit≥4）', ok, JSON.stringify({ end: c.endDate, items: st.data.items.length }));
  }, { userDataDir: dir });
}

async function C04() {
  await withBoot(async function (app) {
    const m1 = await mkMember(app); const m2 = await mkMember(app, { name: '李四', phone: '13900000002' });
    const c = await mkCoach(app);
    const b1 = await mkBooking(app, m1.id, c.id, { date: '2099-03-01', start: '10:00', end: '11:00' });
    const bad = await app.invoke('bookings:create', { memberId: m2.id, coachId: c.id, room: 'A', date: '2099-03-01', start: '10:30', end: '11:30' });
    const totalBefore = (await app.invoke('bookings:list', {})).data.total;
    await app.invoke('bookings:cancel', { id: b1.id, now: '2099-02-28T00:00:00Z' });
    const good = await app.invoke('bookings:create', { memberId: m2.id, coachId: c.id, room: 'A', date: '2099-03-01', start: '10:30', end: '11:30' });
    const ok = bad.ok === false && totalBefore === 1 && good.ok === true;
    rec('C04', '冲突被拒后状态不变（list 仍 1 条）；取消原预约后同一时段可成功预约', ok, JSON.stringify({ totalBefore: totalBefore, good: good.ok }));
  });
}

async function C05() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    const c = await mkCard(app, m.id, 'pass10', '2026-02-01');
    const r = await app.invoke('cards:refund', { id: c.id, reason: '退', evalDate: '2026-02-05' });
    const a1 = await app.invoke('cards:cancel', { id: c.id });
    const a2 = await app.invoke('cards:renew', { id: c.id });
    const a3 = await app.invoke('cards:consume', { id: c.id });
    const a4 = await app.invoke('cards:freeze', { id: c.id, days: 1 });
    const ok = r.ok && a1.ok === false && a1.error.code === 'INVALID_STATUS' && a2.ok === false && a2.error.code === 'INVALID_STATUS'
      && a3.ok === false && a3.error.code === 'INVALID_STATUS' && a4.ok === false && a4.error.code === 'INVALID_STATUS';
    rec('C05', '退卡后终态：cancel/renew/consume/freeze 一律 INVALID_STATUS（不可再变更）', ok, JSON.stringify([a1.error && a1.error.code, a2.error && a2.error.code, a3.error && a3.error.code, a4.error && a4.error.code]));
  });
}

async function C06() {
  const dir = tmpDir('mig3'); writeJson(path.join(dir, 'gym-data.json'), v1Fixture());
  await withBoot(async function (app) {
    const r1 = await app.invoke('cards:freeze', { id: 'CRD-0001', days: 7 });
    const r2 = await app.invoke('cards:create', { memberId: 'MEM-0002', type: 'quarterly', startDate: '2026-02-01' });
    const r3 = await app.invoke('cards:renew', { id: 'CRD-0001', date: '2026-02-02' });
    const ok = r1.ok && r1.data.card.endDate === '2026-02-07' && r1.data.card.frozenDays === 7
      && r2.ok && r2.data.card.priceCents === 79900 && r3.ok && r3.data.card.totalDays === 60;
    rec('C06', '迁移后新功能可用：旧月卡可 freeze（end 01-31→02-07）、旧会员可开新卡种 quarterly、可 renew（totalDays 60）', ok, JSON.stringify({ e: r1.data && r1.data.card.endDate, r2: r2.ok, r3: r3.ok }));
  }, { userDataDir: dir });
}

/* ============================ S02/S03 ============================ */

async function S02() {
  await withBoot(async function (app) {
    const errs = app.consoleErrors.slice();
    const title = app.document.getElementById('app-title');
    const tabs = app.document.querySelectorAll('#tabs [data-view]');
    let h2 = null;
    try { h2 = app.document.querySelector('#view-root h2'); } catch (e) { h2 = null; }
    const ok = errs.length === 0 && !!title && tabs.length === 5 && !!h2 && h2.textContent.indexOf('总览') !== -1;
    rec('S02', 'jsdom 黑盒启动零 console 错误 + 5 个视图 tab + 默认总览视图可见', ok, 'errors=' + errs.length + (errs.length ? (' first=' + errs[0].slice(0, 160)) : ''));
  });
}

async function S03() {
  await withBoot(async function (app) {
    const m = await mkMember(app);
    for (let i = 0; i < 40; i++) await mkCoach(app, { name: 'C' + i, level: (i % 3) + 1 });
    const t0 = Date.now();
    for (let i = 0; i < 100; i++) {
      const dt = new Date(Date.UTC(2099, 0, 1 + i)).toISOString().slice(0, 10);
      const r = await app.invoke('bookings:create', { memberId: m.id, coachId: 'COA-' + String((i % 40) + 1).padStart(4, '0'), room: 'R' + i, date: dt, start: '10:00', end: '11:00' });
      if (!r.ok) throw new Error('booking failed at ' + i + ': ' + JSON.stringify(r));
    }
    const ms = Date.now() - t0;
    const total = (await app.invoke('bookings:list', {})).data.total;
    const ok = total === 100 && ms < 8000;
    rec('S03', '性能预算：100 次 bookings:create（含冲突检测）+ list 总耗时 < 8000ms', ok, ms + 'ms total=' + total);
  });
}

async function main() {
  const defs = [B01, B02, B03, B04, B05, B06, B07, B08, B09, B10, B11, B12,
    B13, B14, B15, B16, B17, B18, B19, B20, B21, B22, B23, B24, B25, B26,
    B27, B28, B29, B30, B31, B32, B33, B34, B35, B36,
    C01, C02, C03, C04, C05, C06, S02, S03];
  for (const fn of defs) {
    try { await fn(); } catch (e) {
      rec(fn.name, fn.name + ' threw', false, String((e && e.stack) || e).slice(0, 500));
    }
  }
  const out = JSON.stringify(results, null, 1);
  if (OUT) fs.writeFileSync(OUT, out);
  console.log('CHECKS_DONE results=' + results.length);
  process.exit(0);
}

main().catch(function (e) { console.error('FATAL', e); process.exit(2); });
