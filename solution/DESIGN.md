# DESIGN.md — 参考解设计（#09834 社区健身房 · 需求变更）

范围：`solution/reference` 相对 `task/initial` 的全部改动（见 `reference-solution.patch`，3 个文件）：
`shared/contract.js`、`main/store.js`、`main/domain.js`。其余文件（main.js / preload.js / main/ipc/register.js /
renderer/* / tests/* / scripts/smoke.js）与 initial 逐字节一致 —— 三轮需求变更全部落在「契约 + 存储迁移 + 业务服务」层，
既有 IPC 壳层与 22 项既有行为零改动。

## 1. 契约（shared/contract.js）：16 → 29 通道

- 既有 16 通道常量不动；新增 13 个：
  `coaches:leave`；`cards:freeze/transfer/renew/refund/consume`；`bookings:reschedule/substitute`；
  `pricing:list/update`；`reports:statement/statementCsv`；`audit:list`。`ALL_CHANNELS = Object.values(CHANNELS)`。
- `ERROR_CODES` 增加：`CARD_NOT_TIME_BASED / NO_SESSIONS / CONFLICT / SUBSTITUTE_LEVEL_MISMATCH / COACH_ON_LEAVE`
  （`register.js` 对带 `code` 且登记在 `ERROR_CODES` 的业务异常原样返回，并透传 `details`）。
- 常量：
  - `CARD_TYPE_DEFS`：5 卡种权益矩阵（monthly 30 天 0%；quarterly 90 天 5%；annual 365 天 10%；
    pass10 10 节 0 赠 0%；pass30 30 节 赠 2 节 5%）与 `CARD_TYPES`；
  - `PRICING_DEFAULTS = { monthly:29900, quarterly:79900, annual:259900, pass10:69900, pass30:169900 }`；
  - `BUFFER_MINUTES = 15`、`FREE_CANCEL_HOURS = 12`；
  - `TRANSFER_FEE_PCT = 10`、`REFUND_PENALTY_PCT = 10`、`REFUND_PENALTY_CAP_PCT = 20`。

## 2. 数据迁移（main/store.js）：schemaVersion 1 → 3

`gym-data.json` 最终结构：

```
{ schemaVersion: 3,
  seq: { member, coach, card, pt, booking, visit, ledger, audit },
  pricing: { monthly, quarterly, annual, pass10, pass30 },
  members, coaches(leaveDates), cards(+type/totalDays/totalSessions/bonusSessions/usedSessions/
    benefits/totalPaidCents/frozenDays/renewals/transfers), ptPackages, bookings(+substitutions/reschedules),
  visits, ledger: [], audit: [], migratedFrom: 1 }
```

`load()`：读 `gym-data.json` → 若 `schemaVersion < 3` 调 `migrate(d)` 并立即回写（幂等：已是 3 不迁移）：
- 旧卡：`type` 缺省 `monthly`；时间卡 `totalDays = daysBetween(startDate, endDate) || 卡种天数`；
  次卡 `totalDays = 0`、`endDate` 缺省 `null`；`benefits = {privateDiscountPct}`（按卡种）；
  `totalPaidCents = priceCents`；`frozenDays = 0`；`renewals = []`；`transfers = []`；`usedSessions = 0`。
  **旧 `priceCents` 与 `endDate` 绝不改写**（价格快照）。
- 教练补 `leaveDates: []`；预约补 `substitutions: []`；补 `pricing`（默认值合并）、`ledger:[]`、`audit:[]`、`seq`；
  `migratedFrom = 1`。`load()` 用 `delete + Object.assign` 原地更新 `state`，保证 `store.state` 引用不失效。
- 首次启动由 `createServices` 检测 `migratedFrom && !migratedFromAudited` → 写一条 `audit('data.migrate', null, null, {from,to:3})` 并落盘。

## 3. 业务服务（main/domain.js）

- `roundHalfUp(num, den) = Math.floor((2*num + den) / (2*den))`（整数半进位，避免浮点误差）；
  日期统一 UTC：`addDays / daysBetween / minutesOf / todayOf`；`hoursToStart(booking, now)` 用
  `Date.parse(date + 'T' + start + ':00Z')` 与 `now`（缺省 `Date.now()`）。
- 审计 `audit(action, entity, entityId, detail)`：`seq.audit += 1` → `{id, ts, actor:'local', action, entity, entityId, detail}` 入 `state.audit`；
  流水 `ledger(date, kind, refId, memberId, desc, amountCents)`：`seq.ledger += 1` 入 `state.ledger`。
- R1 卡种与计费：
  - `cards:create`：按 `CARD_TYPE_DEFS[type]` 建卡并快照 `state.pricing[type]`；同会员同类型 active → `CARD_ALREADY_ACTIVE`。
  - `cards:freeze`：时间卡 `endDate += days`、`frozenDays += days`；次卡 `CARD_NOT_TIME_BASED`；`days` 1..30。
  - `cards:transfer`：`feeCents = roundHalfUp(priceCents * 10, 100)`；写 `transfers` 与 `card_transfer_fee` 流水（原持有人）。
  - `cards:renew`：`charge = state.pricing[type]`（新价）；时间卡在原 `endDate` 上顺延；次卡 `totalSessions/bonusSessions` 累加；
    `totalPaidCents += charge`；写 `renewals` 与 `card_renewal` 流水。
  - `cards:consume`：次卡 `remaining = totalSessions + bonusSessions - usedSessions`；0 → `NO_SESSIONS`；写 `usedSessions` 与 0 元流水。
  - `pricing:list / pricing:update`：只改 `state.pricing`，不动已购卡。
- R2 排课与改约：
  - `checkConflicts({memberId, coachId, room, date, start, end, excludeId})`：遍历 `booked` 预约（同日、非自身）：
    教练/场地按 `BUFFER_MINUTES=15` 缓冲（`ns < be + 15 && bs < ne + 15`）；会员按直接重叠；
    汇总去重 `reasons`（COACH_BUSY / ROOM_BUSY / MEMBER_BUSY）与 `conflicts` 明细，返回 `{reasons, conflicts}`；
    有冲突 → `fail('CONFLICT', msg, {reasons, conflicts})`（`details` 随信封透传）。
  - `hasCoachConflict(coachId, date, start, end, excludeId)`：替班时校验新教练缓冲冲突。
  - `deductPtSession(memberId, whenDate)`：取该会员 `remainingSessions > 0` 且 id 最小的课包扣 1 次
    （`remainingSessions--`、`usedSessions++`），写 `pt_consume` 流水与 `pt.consume` 审计；无课包 → `NO_SESSIONS`。
  - `bookings:cancel`：`hoursToStart(b, p.now) < 12` → `deductPtSession`（失败则整个取消回滚——预约保持 booked）→ `charged=true`；
    返回 `{booking, charged}`，`booking.chargedSession`。
  - `bookings:reschedule`：先校验日期/时间、教练请假（`COACH_ON_LEAVE`）、目标时段冲突（排除自身，`CONFLICT` 不改期），
    再按原预约的 12h 规则扣次（无课包 → `NO_SESSIONS` 不改期），更新日期时间并 push `reschedules`。
  - `coaches:leave`：`leaveDates` 去重追加。`bookings:substitute`：同等级校验（`SUBSTITUTE_LEVEL_MISMATCH`）、
    新教练请假（`COACH_ON_LEAVE`）、缓冲冲突（`CONFLICT`）、记 `substitutions` 并换 `coachId`。
  - 并发不超卖：`dispatch` 为同步执行（无 await），`Promise.all` 多个 `bookings:create` 在主进程依次执行，后到者必见先到者。
- R3 退卡与对账：
  - `cards:refund`：时间卡 `base = roundHalfUp(remainingDays * totalPaidCents, totalDays)`；
    次卡 `base = roundHalfUp((totalSessions - usedSessions) * totalPaidCents, totalSessions)`（赠送次数不进分母）；
    `penalty = roundHalfUp(base * 10, 100)` 且 `<= roundHalfUp(base * 20, 100)`；`refund = base - penalty`；
    卡置 `refunded`，写 `card_refund` 负金额流水。
  - `statementData`：按 `memberId` 过滤 `ledger`，`date ∈ [from, to]`，按 `date` 再 `seq` 排序，`totalCents = Σ amountCents`；
    `reports:statementCsv`：`date,kind,refId,desc,amountCents` 表头 + 逐笔行 + `TOTAL,,,,<totalCents>` + 末尾 `\n`。
  - `audit:list`：`limit` 缺省 50、最大 200，`items = audit.slice(-limit)`（id 升序），`total = audit.length`。
- 既有 16 通道保持 initial 行为（含 `cards:create` 缺省 `type:'monthly'` 的向后兼容），仅追加审计/流水副作用。

## 4. verifier 设计（为什么这样判）

- **黑盒**：`verifier/harness/lib.cjs` 自建 Mock electron + jsdom 启动被测 main/preload/renderer；
  `checks.cjs` 只通过 `window.gymDesk.invoke` 信封、DOM、`gym-data.json` 观察，不 import 被测内部模块。
- **独立期望**：68 项 = B01–B12（R1 卡种/价目/快照/冻结/转卡/续费/次卡/迁移）、B13–B26（R2 冲突/缓冲/明细/12h/请假/替班/并发）、
  B27–B36（R3 退卡公式/违约金上限/对账单/CSV 字节金标准/审计/分页）+ C01–C06 一致性与边界
  + R00（goldens 逐字节）+ R01–R22（目标 workspace 实跑 `npm test` 解析 TAP）+ S01（真实 Electron 冒烟）
  + S02（jsdom 零 console 错误 + 5 视图）+ S03（100 次 `bookings:create` < 8000ms）。
- **区分度**：`verifier/check_discrimination.py` 复制 reference 后覆写变体文件再跑 68 项：
  S1–S8 每个偷懒/错误变体必须 FAIL 且命中各自 must_fail；ALT（浮点半进位 / Date 计时 / 区间扫描冲突 / 线性扫描扣次，第二套正确实现）必须 68/68 PASS。
