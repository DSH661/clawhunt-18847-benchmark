/* tests/legacy/behaviors.test.js — 22 项既有行为测试（L01–L22，initial 与 reference 都必须全过；verifier 冻结字节比对）。
 * 只使用 v1 既有对外契约（invoke 信封 + 既有 DOM 视图）。
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { boot, flush } = require('../harness/boot.cjs');

function tmpDir(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'gymdesk-test-' + tag + '-')); }

async function withApp(fn, opts) {
  const app = await boot(opts || {});
  try { await fn(app); } finally { await app.close(); }
}

async function addMember(app, over) {
  const r = await app.invoke('members:create', Object.assign({ name: '张三', phone: '13800000001', joinDate: '2026-01-01' }, over || {}));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.member;
}
async function addCoach(app, over) {
  const r = await app.invoke('coaches:create', Object.assign({ name: '王教练', level: 1 }, over || {}));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.coach;
}
async function addCard(app, memberId, over) {
  const r = await app.invoke('cards:create', Object.assign({ memberId: memberId, startDate: '2026-02-01' }, over || {}));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.card;
}
async function addPt(app, memberId, over) {
  const r = await app.invoke('pt:create', Object.assign({ memberId: memberId, sessions: 10 }, over || {}));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.package;
}
async function addBooking(app, memberId, coachId, over) {
  const r = await app.invoke('bookings:create', Object.assign({ memberId: memberId, coachId: coachId, room: 'A', date: '2099-02-10', start: '10:00', end: '11:00' }, over || {}));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.booking;
}

/* L01 */
test('L01 members:create 返回 MEM-0001 + 默认值并落库', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    assert.equal(m.id, 'MEM-0001');
    assert.equal(m.name, '张三');
    assert.equal(m.phone, '13800000001');
    assert.equal(m.joinDate, '2026-01-01');
    assert.equal(m.note, '');
    assert.equal(typeof m.createdAt, 'string');
    const list = await app.invoke('members:list', {});
    assert.equal(list.data.total, 1);
    assert.equal(list.data.items[0].id, 'MEM-0001');
  });
});

/* L02 */
test('L02 members:list 按 id 升序并支持 query（name/phone）', async () => {
  await withApp(async (app) => {
    await addMember(app, { name: '李四', phone: '13900000002' });
    await addMember(app, { name: '张三', phone: '13800000001' });
    await addMember(app, { name: '王五', phone: '13700000003' });
    const all = await app.invoke('members:list', {});
    assert.deepEqual(all.data.items.map((m) => m.id), ['MEM-0001', 'MEM-0002', 'MEM-0003']);
    const q1 = await app.invoke('members:list', { query: '王五' });
    assert.deepEqual(q1.data.items.map((m) => m.name), ['王五']);
    const q2 = await app.invoke('members:list', { query: '1390000' });
    assert.equal(q2.data.total, 1);
  });
});

/* L03 */
test('L03 members:update 更新 name/phone/note', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const r = await app.invoke('members:update', { id: m.id, name: '张三丰', phone: '13800009999', note: '年卡意向' });
    assert.equal(r.ok, true);
    assert.equal(r.data.member.name, '张三丰');
    assert.equal(r.data.member.phone, '13800009999');
    assert.equal(r.data.member.note, '年卡意向');
    const miss = await app.invoke('members:update', { id: 'MEM-9999', name: 'x' });
    assert.equal(miss.ok, false);
    assert.equal(miss.error.code, 'NOT_FOUND');
  });
});

/* L04 */
test('L04 members:create 校验：name/phone 必填、joinDate 为 YYYY-MM-DD', async () => {
  await withApp(async (app) => {
    const r1 = await app.invoke('members:create', { name: ' ', phone: '1', joinDate: '2026-01-01' });
    assert.equal(r1.ok, false); assert.equal(r1.error.code, 'VALIDATION');
    const r2 = await app.invoke('members:create', { name: 'A', phone: ' ', joinDate: '2026-01-01' });
    assert.equal(r2.ok, false); assert.equal(r2.error.code, 'VALIDATION');
    const r3 = await app.invoke('members:create', { name: 'A', phone: '1', joinDate: '2026/01/01' });
    assert.equal(r3.ok, false); assert.equal(r3.error.code, 'VALIDATION');
  });
});

/* L05 */
test('L05 coaches:create 返回 COA-0001 并校验 level ∈ {1,2,3}', async () => {
  await withApp(async (app) => {
    const c = await addCoach(app);
    assert.equal(c.id, 'COA-0001');
    assert.equal(c.name, '王教练');
    assert.equal(c.level, 1);
    assert.deepEqual(c.leaveDates, []);
    const bad = await app.invoke('coaches:create', { name: 'X', level: 4 });
    assert.equal(bad.ok, false); assert.equal(bad.error.code, 'VALIDATION');
    const bad2 = await app.invoke('coaches:create', { name: '  ', level: 1 });
    assert.equal(bad2.ok, false); assert.equal(bad2.error.code, 'VALIDATION');
  });
});

/* L06 */
test('L06 coaches:list 按 id 升序返回全部教练', async () => {
  await withApp(async (app) => {
    await addCoach(app, { name: '甲', level: 1 });
    await addCoach(app, { name: '乙', level: 2 });
    const list = await app.invoke('coaches:list', {});
    assert.deepEqual(list.data.items.map((c) => c.id), ['COA-0001', 'COA-0002']);
    assert.equal(list.data.total, 2);
  });
});

/* L07 */
test('L07 cards:create（月卡）返回 CRD-0001：价格 29900、endDate=startDate+30 天、status=active', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCard(app, m.id, { startDate: '2026-02-01' });
    assert.equal(c.id, 'CRD-0001');
    assert.equal(c.memberId, m.id);
    assert.equal(c.type, 'monthly');
    assert.equal(c.priceCents, 29900);
    assert.equal(c.startDate, '2026-02-01');
    assert.equal(c.endDate, '2026-03-03');
    assert.equal(c.status, 'active');
  });
});

/* L08 */
test('L08 cards:create 校验：会员存在；同一会员已有有效月卡 → CARD_ALREADY_ACTIVE', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCard(app, m.id);
    const dup = await app.invoke('cards:create', { memberId: m.id, startDate: '2026-03-01' });
    assert.equal(dup.ok, false);
    assert.equal(dup.error.code, 'CARD_ALREADY_ACTIVE');
    const miss = await app.invoke('cards:create', { memberId: 'MEM-9999', startDate: '2026-02-01' });
    assert.equal(miss.ok, false);
    assert.equal(miss.error.code, 'MEMBER_NOT_FOUND');
    const badDate = await app.invoke('cards:create', { memberId: m.id, startDate: '2026/02/01' });
    assert.equal(badDate.ok, false);
    assert.equal(badDate.error.code, 'VALIDATION');
    await app.invoke('cards:cancel', { id: c.id });
    const again = await app.invoke('cards:create', { memberId: m.id, startDate: '2026-03-01' });
    assert.equal(again.ok, true);
  });
});

/* L09 */
test('L09 cards:list 支持 memberId / status 过滤并按 id 升序', async () => {
  await withApp(async (app) => {
    const m1 = await addMember(app);
    const m2 = await addMember(app, { name: '李四', phone: '13900000002' });
    const c1 = await addCard(app, m1.id);
    await addCard(app, m2.id);
    await app.invoke('cards:cancel', { id: c1.id });
    const all = await app.invoke('cards:list', {});
    assert.equal(all.data.total, 2);
    const byM = await app.invoke('cards:list', { memberId: m2.id });
    assert.deepEqual(byM.data.items.map((c) => c.id), ['CRD-0002']);
    const act = await app.invoke('cards:list', { status: 'active' });
    assert.equal(act.data.total, 1);
    const can = await app.invoke('cards:list', { status: 'cancelled' });
    assert.equal(can.data.items[0].id, 'CRD-0001');
  });
});

/* L10 */
test('L10 cards:cancel 取消有效卡；再次取消 → INVALID_STATUS', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCard(app, m.id);
    const r = await app.invoke('cards:cancel', { id: c.id });
    assert.equal(r.ok, true);
    assert.equal(r.data.card.status, 'cancelled');
    assert.equal(typeof r.data.card.cancelledAt, 'string');
    const again = await app.invoke('cards:cancel', { id: c.id });
    assert.equal(again.ok, false);
    assert.equal(again.error.code, 'INVALID_STATUS');
    const miss = await app.invoke('cards:cancel', { id: 'CRD-9999' });
    assert.equal(miss.ok, false);
    assert.equal(miss.error.code, 'NOT_FOUND');
  });
});

/* L11 */
test('L11 pt:create 私教课包：10 节 200000 / 20 节 380000，remaining=total', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const p10 = await addPt(app, m.id, { sessions: 10 });
    assert.equal(p10.id, 'PTK-0001');
    assert.equal(p10.sessions, 10);
    assert.equal(p10.totalSessions, 10);
    assert.equal(p10.usedSessions, 0);
    assert.equal(p10.remainingSessions, 10);
    assert.equal(p10.priceCents, 200000);
    const p20 = await addPt(app, m.id, { sessions: 20 });
    assert.equal(p20.id, 'PTK-0002');
    assert.equal(p20.priceCents, 380000);
    assert.equal(p20.remainingSessions, 20);
  });
});

/* L12 */
test('L12 pt:create 校验：sessions 只能 10|20；会员必须存在', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const bad = await app.invoke('pt:create', { memberId: m.id, sessions: 15 });
    assert.equal(bad.ok, false);
    assert.equal(bad.error.code, 'VALIDATION');
    const miss = await app.invoke('pt:create', { memberId: 'MEM-9999', sessions: 10 });
    assert.equal(miss.ok, false);
    assert.equal(miss.error.code, 'MEMBER_NOT_FOUND');
  });
});

/* L13 */
test('L13 pt:list 支持 memberId 过滤并按 id 升序', async () => {
  await withApp(async (app) => {
    const m1 = await addMember(app);
    const m2 = await addMember(app, { name: '李四', phone: '13900000002' });
    await addPt(app, m1.id);
    await addPt(app, m2.id, { sessions: 20 });
    await addPt(app, m1.id, { sessions: 20 });
    const all = await app.invoke('pt:list', {});
    assert.deepEqual(all.data.items.map((p) => p.id), ['PTK-0001', 'PTK-0002', 'PTK-0003']);
    const byM = await app.invoke('pt:list', { memberId: m1.id });
    assert.deepEqual(byM.data.items.map((p) => p.id), ['PTK-0001', 'PTK-0003']);
    assert.equal(byM.data.total, 2);
  });
});

/* L14 */
test('L14 bookings:create 返回 BKG-0001，status=booked，substitutions=[]', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCoach(app);
    const b = await addBooking(app, m.id, c.id);
    assert.equal(b.id, 'BKG-0001');
    assert.equal(b.memberId, m.id);
    assert.equal(b.coachId, c.id);
    assert.equal(b.room, 'A');
    assert.equal(b.date, '2099-02-10');
    assert.equal(b.start, '10:00');
    assert.equal(b.end, '11:00');
    assert.equal(b.status, 'booked');
    assert.deepEqual(b.substitutions, []);
  });
});

/* L15 */
test('L15 bookings:create 校验：会员/教练存在、date/时间格式、start<end', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCoach(app);
    const r1 = await app.invoke('bookings:create', { memberId: 'MEM-9999', coachId: c.id, room: 'A', date: '2099-02-10', start: '10:00', end: '11:00' });
    assert.equal(r1.ok, false); assert.equal(r1.error.code, 'MEMBER_NOT_FOUND');
    const r2 = await app.invoke('bookings:create', { memberId: m.id, coachId: 'COA-9999', room: 'A', date: '2099-02-10', start: '10:00', end: '11:00' });
    assert.equal(r2.ok, false); assert.equal(r2.error.code, 'COACH_NOT_FOUND');
    const r3 = await app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: 'A', date: '2026/02/10', start: '10:00', end: '11:00' });
    assert.equal(r3.ok, false); assert.equal(r3.error.code, 'VALIDATION');
    const r4 = await app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: 'A', date: '2099-02-10', start: '11:00', end: '10:00' });
    assert.equal(r4.ok, false); assert.equal(r4.error.code, 'VALIDATION');
    const r5 = await app.invoke('bookings:create', { memberId: m.id, coachId: c.id, room: '', date: '2099-02-10', start: '10:00', end: '11:00' });
    assert.equal(r5.ok, false); assert.equal(r5.error.code, 'VALIDATION');
  });
});

/* L16 */
test('L16 bookings:list 支持 memberId/date/status 过滤并按 id 升序', async () => {
  await withApp(async (app) => {
    const m1 = await addMember(app);
    const m2 = await addMember(app, { name: '李四', phone: '13900000002' });
    const c = await addCoach(app);
    await addBooking(app, m1.id, c.id, { date: '2099-02-10' });
    await addBooking(app, m2.id, c.id, { date: '2099-02-11', start: '14:00', end: '15:00' });
    const b3 = await addBooking(app, m1.id, c.id, { date: '2099-02-10', start: '16:00', end: '17:00' });
    await app.invoke('bookings:cancel', { id: b3.id });
    const all = await app.invoke('bookings:list', {});
    assert.deepEqual(all.data.items.map((b) => b.id), ['BKG-0001', 'BKG-0002', 'BKG-0003']);
    const byM = await app.invoke('bookings:list', { memberId: m1.id });
    assert.equal(byM.data.total, 2);
    const byD = await app.invoke('bookings:list', { date: '2099-02-11' });
    assert.deepEqual(byD.data.items.map((b) => b.id), ['BKG-0002']);
    const byS = await app.invoke('bookings:list', { status: 'cancelled' });
    assert.deepEqual(byS.data.items.map((b) => b.id), ['BKG-0003']);
  });
});

/* L17 */
test('L17 bookings:cancel 取消 booked 预约；对已取消预约再取消 → INVALID_STATUS', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCoach(app);
    const b = await addBooking(app, m.id, c.id);
    const r = await app.invoke('bookings:cancel', { id: b.id });
    assert.equal(r.ok, true);
    assert.equal(r.data.booking.status, 'cancelled');
    const again = await app.invoke('bookings:cancel', { id: b.id });
    assert.equal(again.ok, false);
    assert.equal(again.error.code, 'INVALID_STATUS');
    const miss = await app.invoke('bookings:cancel', { id: 'BKG-9999' });
    assert.equal(miss.ok, false);
    assert.equal(miss.error.code, 'NOT_FOUND');
  });
});

/* L18 */
test('L18 visits:create 返回 VIS-0001；会员必须存在且 at 必填', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const r = await app.invoke('visits:create', { memberId: m.id, at: '2026-02-01T09:00:00Z' });
    assert.equal(r.ok, true);
    assert.equal(r.data.visit.id, 'VIS-0001');
    assert.equal(r.data.visit.memberId, m.id);
    assert.equal(r.data.visit.at, '2026-02-01T09:00:00Z');
    const bad = await app.invoke('visits:create', { memberId: m.id, at: ' ' });
    assert.equal(bad.ok, false); assert.equal(bad.error.code, 'VALIDATION');
    const miss = await app.invoke('visits:create', { memberId: 'MEM-9999', at: '2026-02-01T09:00:00Z' });
    assert.equal(miss.ok, false); assert.equal(miss.error.code, 'MEMBER_NOT_FOUND');
  });
});

/* L19 */
test('L19 visits:list 支持 memberId 过滤并按 id 升序', async () => {
  await withApp(async (app) => {
    const m1 = await addMember(app);
    const m2 = await addMember(app, { name: '李四', phone: '13900000002' });
    await app.invoke('visits:create', { memberId: m1.id, at: '2026-02-01T09:00:00Z' });
    await app.invoke('visits:create', { memberId: m2.id, at: '2026-02-01T10:00:00Z' });
    await app.invoke('visits:create', { memberId: m1.id, at: '2026-02-02T09:00:00Z' });
    const all = await app.invoke('visits:list', {});
    assert.deepEqual(all.data.items.map((v) => v.id), ['VIS-0001', 'VIS-0002', 'VIS-0003']);
    const byM = await app.invoke('visits:list', { memberId: m1.id });
    assert.deepEqual(byM.data.items.map((v) => v.id), ['VIS-0001', 'VIS-0003']);
  });
});

/* L20 */
test('L20 dashboard:summary 汇总计数', async () => {
  await withApp(async (app) => {
    const m = await addMember(app);
    const c = await addCoach(app);
    await addCard(app, m.id);
    await addPt(app, m.id);
    const b1 = await addBooking(app, m.id, c.id, { date: '2099-02-10' });
    await addBooking(app, m.id, c.id, { date: '2099-02-11', start: '14:00', end: '15:00' });
    await app.invoke('bookings:cancel', { id: b1.id });
    await app.invoke('visits:create', { memberId: m.id, at: '2026-02-01T09:00:00Z' });
    const s = await app.invoke('dashboard:summary', {});
    assert.equal(s.ok, true);
    assert.equal(s.data.members, 1);
    assert.equal(s.data.coaches, 1);
    assert.equal(s.data.cards.total, 1);
    assert.equal(s.data.cards.active, 1);
    assert.equal(s.data.ptPackages, 1);
    assert.equal(s.data.bookings.total, 2);
    assert.equal(s.data.bookings.booked, 1);
    assert.equal(s.data.bookings.cancelled, 1);
    assert.equal(s.data.visits, 1);
  });
});

/* L21 */
test('L21 持久化：关闭后以同一数据目录再次启动，数据仍在且编号延续', async () => {
  const dir = tmpDir('persist');
  await withApp(async (app) => {
    const m = await addMember(app, { name: '持久化会员' });
    await addCard(app, m.id);
  }, { userDataDir: dir });
  await withApp(async (app) => {
    const list = await app.invoke('members:list', {});
    assert.equal(list.data.total, 1);
    assert.equal(list.data.items[0].name, '持久化会员');
    const cards = await app.invoke('cards:list', {});
    assert.equal(cards.data.total, 1);
    const m2 = await addMember(app, { name: '第二人', phone: '13800000002' });
    assert.equal(m2.id, 'MEM-0002');
  }, { userDataDir: dir });
});

/* L22 */
test('L22 渲染器：标题、5 个视图 tab、默认总览视图可见', async () => {
  await withApp(async (app) => {
    assert.equal(app.document.getElementById('app-title').textContent.trim(), '社区健身房 · 会员卡与私教课');
    const tabs = app.document.querySelectorAll('#tabs [data-view]');
    assert.equal(tabs.length, 5);
    const views = Array.from(tabs).map((b) => b.getAttribute('data-view'));
    assert.deepEqual(views, ['dashboard', 'members', 'cards', 'pt', 'bookings']);
    await flush(30);
    const h2 = app.document.querySelector('#view-root h2');
    assert.ok(h2 && h2.textContent.includes('总览'));
  });
});
