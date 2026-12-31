# #09834 社区健身房「会员卡与私教课」— Electron 桌面端 · 需求变更（专家）

## 0. 一句话

在既有 **Electron 31 + Node 22** 桌面应用「社区健身房 · 会员卡与私教课」（v1：会员 / 教练 / 月卡 / 私教课包 / 约课 / 入场）
上，按三轮客户需求变更持续演进并保留全部既有功能：
（第 1 轮）**卡种与计费**：5 卡种权益矩阵 + 可调价目表 + 价格快照 + 停卡 / 转卡 / 续费 / 次卡消费 + v1 旧数据迁移；
（第 2 轮）**私教排课与改约**：15 分钟缓冲的教练/场地冲突检测 + 会员冲突 + CONFLICT 明细 + 取消/改约 12h 扣次规则 + 教练请假 + 替班；
（第 3 轮）**退卡与对账**：时间卡/次卡按均价重算退卡（10% 违约金，上限 20%）+ 会员对账单（JSON + CSV 字节金标准）+ 审计日志。
既有 **22 项行为测试**（L01–L22）保持全绿（逐字节冻结，不得修改）。

## 1. 现状（initial workspace）

```
main.js                      主进程装配：createStore → createServices → registerIpc；安全窗口（preload /
                             contextIsolation:true / nodeIntegration:false）；GYMDESK_SMOKE / GYMDESK_DATA_DIR 环境变量
preload.js                   contextBridge.exposeInMainWorld('gymDesk', { invoke, listChannels })
shared/contract.js           v1 通道表（16 个）、ERROR_CODES、业务常量
main/store.js                主进程存储：单个 userData/gym-data.json（schemaVersion 1），tmp+rename 原子写
main/domain.js               v1 业务服务（16 通道）：月卡固定 299/30 天；私教课包 10/20 节；约课无冲突检测；无审计
main/ipc/register.js         按 contract.ALL_CHANNELS 注册 ipcMain.handle，统一信封
renderer/index.html          标题 #app-title「社区健身房 · 会员卡与私教课」；5 个 data-view tab：dashboard / members / cards / pt / bookings
renderer/app.js              单文件渲染：按 tab invoke → 整块重绘 #view-root
renderer/styles.css
tests/legacy/behaviors.test.js   22 项既有行为测试（L01–L22，冻结）
tests/harness/boot.cjs       无头 jsdom 启动器（冻结）
scripts/smoke.js             真实 Electron 冒烟（npm run smoke）
```

数据模型（`gym-data.json`，`schemaVersion: 1`）：

```
{ "schemaVersion": 1,
  "seq": { member, coach, card, pt, booking, visit },
  "members":   [ { id:"MEM-0001", name, phone, joinDate:"YYYY-MM-DD", note, createdAt } ],
  "coaches":   [ { id:"COA-0001", name, level:1|2|3, createdAt } ],
  "cards":     [ { id:"CRD-0001", memberId, type:"monthly", startDate, endDate,
                   priceCents:29900, status:"active|cancelled", createdAt } ],
  "ptPackages":[ { id:"PTK-0001", memberId, sessions:10|20, totalSessions, usedSessions,
                   remainingSessions, priceCents, createdAt } ],
  "bookings":  [ { id:"BKG-0001", memberId, coachId, room, date, start:"HH:MM", end:"HH:MM",
                   status:"booked|cancelled", substitutions:[], createdAt } ],
  "visits":    [ { id:"VIS-0001", memberId, at, createdAt } ] }
```

既有 16 个通道（**名称与语义冻结**，信封 `{ok:true,data}` | `{ok:false,error:{code,message,details?}}`）：

| 通道 | 入参 | 出参 |
|---|---|---|
| `dashboard:summary` | `{}` | `{members, coaches, cards:{active,cancelled,total}, ptPackages, bookings:{booked,done,cancelled,total}, visits}` |
| `members:list` | `{query?}` | `{items, total}`（id 升序；query 匹配 name/phone） |
| `members:create` | `{name, phone, joinDate, note?}` | `{member}` |
| `members:update` | `{id, name?, phone?, note?}` | `{member}` |
| `coaches:list` | `{}` | `{items, total}`（id 升序） |
| `coaches:create` | `{name, level}`（1\|2\|3） | `{coach}` |
| `cards:list` | `{memberId?, status?}` | `{items, total}`（id 升序） |
| `cards:create` | `{memberId, type?, startDate}` | `{card}`；v1 仅 `monthly` |
| `cards:cancel` | `{id}` | `{card}`；仅 active，否则 `INVALID_STATUS` |
| `pt:list` | `{memberId?}` | `{items, total}` |
| `pt:create` | `{memberId, sessions:10\|20, date?}` | `{package}`；10 节 200000 / 20 节 380000 |
| `bookings:list` | `{memberId?, date?, status?}` | `{items, total}` |
| `bookings:create` | `{memberId, coachId, room, date, start, end}` | `{booking}`（status=booked） |
| `bookings:cancel` | `{id, now?, reason?}` | `{booking}`；仅 booked，否则 `INVALID_STATUS` |
| `visits:list` | `{memberId?}` | `{items, total}` |
| `visits:create` | `{memberId, at}` | `{visit}` |

既有常量：`PT_PRICES = {10:200000, 20:380000}`；`COACH_LEVELS = [1,2,3]`；`MONTHLY_PRICE_CENTS = 29900`；`MONTHLY_DAYS = 30`。
既有错误码：`VALIDATION / NOT_FOUND / MEMBER_NOT_FOUND / COACH_NOT_FOUND / CARD_ALREADY_ACTIVE / INVALID_STATUS / INTERNAL`。

**现状缺口（三轮需求变更要解决的）**：只有月卡一种卡种且价格写死；无调价、无停卡/转卡/续费/次卡消费；
约课不查冲突、取消/改约不扣次、无请假/替班；无退卡、无对账单、无审计；v1 数据不会补齐新字段。

## 2. 第 1 轮需求变更：卡种与计费（R1）

1. **卡种与权益矩阵**（`CARD_TYPE_DEFS`，写入 `shared/contract.js` 并随 `pricing:list` 返回）：

   | type | kind | days | sessions | bonusSessions | privateDiscountPct |
   |---|---|---|---|---|---|
   | `monthly` | time | 30 | 0 | 0 | 0 |
   | `quarterly` | time | 90 | 0 | 0 | 5 |
   | `annual` | time | 365 | 0 | 0 | 10 |
   | `pass10` | count | 0 | 10 | 0 | 0 |
   | `pass30` | count | 0 | 30 | 2 | 5 |

   默认价目表 `PRICING_DEFAULTS = { monthly:29900, quarterly:79900, annual:259900, pass10:69900, pass30:169900 }`，
   持久化到 `state.pricing`（首次启动/迁移时补齐缺失键为默认值）。

2. 新通道：
   - `pricing:list` `{}` → `{ pricing:{monthly,quarterly,annual,pass10,pass30}, cardTypes:{<type>:{kind,days,sessions,bonusSessions,privateDiscountPct}} }`。
   - `pricing:update` `{type, priceCents}` → `{pricing}`；`type` 必须在 5 卡种内、`priceCents` 为正整数，否则 `VALIDATION`。
     调价只改价目表：**已购卡保持原价（价格快照：`priceCents` 与 `totalPaidCents` 不变）**，新购卡/续费按新价。
3. `cards:create` 扩展：`{memberId, type?, startDate}`，`type` 缺省 `monthly`，非法 → `VALIDATION`；
   同一会员同一 `type` 只能有 1 张 `active` 卡（否则 `CARD_ALREADY_ACTIVE`），不同类型可并存。新卡字段：
   - 公共：`priceCents`（当前价目表快照）、`totalPaidCents`（=priceCents）、`usedSessions:0`、`frozenDays:0`、
     `renewals:[]`、`transfers:[]`、`benefits:{privateDiscountPct}`、`status:'active'`。
   - 时间卡（time）：`endDate = startDate + days`、`totalDays = days`、`totalSessions:0`、`bonusSessions:0`。
   - 次卡（count）：`endDate:null`、`totalDays:0`、`totalSessions:sessions`、`bonusSessions:bonusSessions`。
4. `cards:freeze` `{id, days, reason?}` → `{card}`：仅 `active`（否则 `INVALID_STATUS`）；仅时间卡
   （次卡 → `CARD_NOT_TIME_BASED`）；`days` 为 1..30 的整数（否则 `VALIDATION`）；`endDate += days`、`frozenDays += days`。
5. `cards:transfer` `{id, toMemberId, date?, reason?}` → `{card, feeCents}`：仅 `active`；目标会员必须存在
   （`MEMBER_NOT_FOUND`）；不能转给现持有人（`VALIDATION`）；目标已有同类型 `active` 卡 → `CARD_ALREADY_ACTIVE`。
   手续费 `feeCents = roundHalfUp(priceCents × 10 / 100)`（按卡的原价快照 10%，四舍五入到分）；
   `memberId` 改为目标会员；`transfers.push({fromMemberId, toMemberId, feeCents, at, date})`；记一笔 `card_transfer_fee` 流水（原持有人）。
6. `cards:renew` `{id, date?}` → `{card, chargedCents}`：仅 `active`（cancelled/refunded → `INVALID_STATUS`）；
   `chargedCents = 当前价目表[type]`；时间卡 `endDate += days`、`totalDays += days`（在原到期日上顺延）；
   次卡 `totalSessions += sessions`、`bonusSessions += bonusSessions`；`totalPaidCents += chargedCents`；
   `renewals.push({priceCents:chargedCents, date, at, days, sessions})`；记 `card_renewal` 流水。
7. `cards:consume` `{id, date?}` → `{card, remaining}`：仅 `active`；仅次卡（时间卡 → `VALIDATION`）；
   `remaining = totalSessions + bonusSessions - usedSessions`；`remaining <= 0` → `NO_SESSIONS`；`usedSessions += 1`，记 `card_consume` 流水（金额 0）。
8. **v1 旧数据迁移**：最终数据 `schemaVersion` 升为 **3**。启动 `load()` 读到 `schemaVersion:1` 时自动迁移并回写：
   - 旧卡：`type` 缺省 `monthly`；补齐 `totalDays`（时间卡 = `daysBetween(startDate,endDate)` 或卡种天数）、
     `totalSessions/bonusSessions/usedSessions`、`benefits:{privateDiscountPct}`、`totalPaidCents = priceCents`、
     `frozenDays:0`、`renewals:[]`、`transfers:[]`；**原 `priceCents` 与 `endDate` 不变**。
   - 教练补 `leaveDates:[]`；预约补 `substitutions:[]`；补 `pricing`（默认值）、`ledger:[]`、`audit:[]`、`seq.ledger/seq.audit`。
   - 全部旧记录保留；首次迁移记一条审计 `action:'data.migrate'`（detail `{from:1,to:3}`）。
   - 迁移幂等：已是 schemaVersion 3 时不再迁移、不重复记审计。

## 3. 第 2 轮需求变更：私教排课与改约（R2）

1. **冲突检测**（`bookings:create` / `bookings:reschedule` 均生效；仅与 `status:'booked'` 的预约比较，改约排除自身）：
   - 教练冲突 `COACH_BUSY`：同教练同日的时段重叠，含 **15 分钟缓冲**：区间 `[start,end]` 两侧各扩 15 分钟视为冲突
     （即已有 10:00–11:00 时，11:14 开始冲突，11:15 开始允许；`BUFFER_MINUTES = 15`）。
   - 场地冲突 `ROOM_BUSY`：同 `room` 同日，同样按 15 分钟缓冲判定（不同教练也算）。
   - 会员冲突 `MEMBER_BUSY`：同一会员同日时段**直接重叠**（不加缓冲）即冲突。
   - 冲突时返回 `{ok:false, error:{code:'CONFLICT', message, details:{reasons:[...], conflicts:[{bookingId,coachId,room,memberId,date,start,end}]}}}`，
     `reasons` 去重（可同时含多个），`conflicts` 为命中的已有预约明细。冲突被拒不得改动任何数据。
   - 并发：`Promise.all` 同时提交多条冲突预约，必须**恰好 1 条成功、其余 CONFLICT**、落库 1 条（不超卖）。
2. `bookings:cancel` 扩展：`{id, now?, reason?}`：
   - `now` 为 ISO 时间（缺省当前时间）；计算预约开始时刻（`date + 'T' + start + ':00Z'`）距 `now` 的小时数；
   - `< 12` 小时（`FREE_CANCEL_HOURS = 12`）→ 从会员私教课包扣 1 次（`deductPtSession`：取 `memberId` 相同、`remainingSessions > 0`
     且 id 最小的课包，`remainingSessions -= 1`、`usedSessions += 1`，记 `pt_consume` 流水）→ `charged=true`；
   - `>= 12` 小时 → 不扣次 `charged=false`；
   - 扣次时无可用课包 → `NO_SESSIONS`，且**预约保持 booked（未扣未取消）**；
   - 返回 `{booking, charged}`，`booking.chargedSession` 记录是否扣次。
3. `bookings:reschedule` `{id, date, start, end, now?, reason?}` → `{booking, charged}`：
   - 仅 booked；校验日期/时间格式与 `start < end`；教练当日请假 → `COACH_ON_LEAVE`；目标时段冲突 → `CONFLICT`（不改期）；
   - 校验通过后按原预约开始时间与 `now` 的 12 小时规则扣次（同上，`<12h` 扣 1 次，无课包 → `NO_SESSIONS` 且不改期）；
   - 更新 `date/start/end`；`reschedules.push({from:{date,start,end}, to:{date,start,end}, charged, at})`。
4. `coaches:leave` `{coachId, date, reason?}` → `{coach}`：把 `date` 写入 `coach.leaveDates`（去重）；
   该日 `bookings:create` 或 `bookings:reschedule` 约该教练 → `COACH_ON_LEAVE`；日期非法 → `VALIDATION`。
5. `bookings:substitute` `{id, coachId, reason?}` → `{booking}`：仅 booked；`coachId` 为新替班教练：
   - 不能与当前教练相同（`VALIDATION`）；新教练资质等级必须与原教练相同（`to.level !== orig.level` → `SUBSTITUTE_LEVEL_MISMATCH`）；
   - 新教练当日请假 → `COACH_ON_LEAVE`；新教练该时段有冲突（15 分钟缓冲，排除自身）→ `CONFLICT`；
   - 通过后 `substitutions.push({fromCoachId, toCoachId, at})` 并把 `coachId` 换为新教练。

## 4. 第 3 轮需求变更：退卡与对账（R3）

1. `cards:refund` `{id, reason, evalDate?}` → `{card, baseCents, penaltyCents, refundCents}`：
   - 仅 `active`（已取消/已退 → `INVALID_STATUS`）；`reason` 必填（`VALIDATION`）；`evalDate` 缺省今天；
   - 时间卡：`remainingDays = clamp(daysBetween(evalDate, endDate), 0, totalDays)`；
     `baseCents = roundHalfUp(remainingDays × totalPaidCents / totalDays)`；
   - 次卡：`remaining = max(totalSessions - usedSessions, 0)`（**赠送次数不参与均价**）；
     `baseCents = roundHalfUp(remaining × totalPaidCents / totalSessions)`；
   - `penaltyCents = roundHalfUp(baseCents × 10 / 100)`（10%），且不超过上限 `roundHalfUp(baseCents × 20 / 100)`（20%）；
   - `refundCents = baseCents - penaltyCents`（`roundHalfUp(num, den) = floor((2*num + den) / (2*den))`，半进位）；
   - 卡置 `status:'refunded'`，写 `refundCents/refundedAt/refundReason`；记 `card_refund` 流水，金额为 `-refundCents`。
2. **对账单**（流水 `state.ledger`，每笔 `{seq, date, kind, refId, memberId, desc, amountCents}`，`seq` 自增）：
   - 流水产生点：购卡 `card_purchase`（+price，“buy <type>”）、续费 `card_renewal`（+charge，“renew <type>”）、
     转卡手续费 `card_transfer_fee`（+fee，“transfer fee”，记原持有人）、次卡消费 `card_consume`（0，“card session used”）、
     私教课包 `pt_purchase`（+price，“pt package <sessions>”）、晚取消/晚改约扣次 `pt_consume`（0，“pt session deducted”）、
     退卡 `card_refund`（-refundCents，“refund”）。
   - `reports:statement` `{memberId, from, to}` → `{memberId, from, to, items:[{seq,date,kind,refId,desc,amountCents}], totalCents}`：
     取该会员 `from <= date <= to` 的流水，按 `date` 升序、同日按 `seq` 升序；`totalCents = sum(amountCents)`。
     校验：未知会员 `MEMBER_NOT_FOUND`；日期格式非法或 `from > to` → `VALIDATION`。
   - `reports:statementCsv` `{memberId, from, to}` → `{memberId, from, to, rows, totalCents, csv}`：
     CSV 逐字节：表头 `date,kind,refId,desc,amountCents`，每笔一行 `date,kind,refId,desc,amountCents`，
     末行 `TOTAL,,,,<totalCents>`，**末尾带一个换行 `\n`**（`lines.join('\n') + '\n'`）。
3. **审计日志**：`state.audit` 追加式，每条 `{id, ts, actor:'local', action, entity, entityId, detail}`（`id` 自增）；
   所有变更操作写入审计（`member.create/update`、`coach.create/leave`、`card.create/cancel/freeze/transfer/renew/consume/refund`、
   `pt.create/consume`、`booking.create/cancel/reschedule/substitute`、`visit.create`、`pricing.update`、`data.migrate`）；
   `detail` 记录 `before/after` 前后值（freeze 的 `after.frozenDays` 等），cancel 的 `detail.reason` 为传入原因。
   - 新通道 `audit:list` `{limit?}`（默认 50，最大 200）→ `{items:[最近 limit 条，id 升序]，total:全部条数}`。
4. 既有 22 项行为与第 1/2 轮的契约全部保持。

## 5. 非目标

- 不做 UI 视觉重设计（保持 5 个视图与既有 DOM：`#app-title`、`#tabs [data-view]`、`#view-root`）；
- 不引入数据库、网络服务或第三方运行时依赖（devDependencies 仅 electron 31.7.7 + jsdom 24.1.3）；
- 不做多窗口/多用户/云同步；不改既有 16 个通道名、错误码含义与字段语义；不做发票/支付渠道对接。

## 6. 验收标准（验收方按此核对，逐条可判 是/否）

1. **完整题**：`task/`（TASK.md + docs + initial）、`solution/`（reference + patch + DESIGN + BENCHMARKS）、
   `verifier/`（独立判分器 68 项 + 9 个判别变体）齐全；`python tools/check_package.py --no-write` 输出
   `4/4 parts present` 与 `manifest: ok`。
2. **环境独立启动并稳定复现**：`npm ci` 后 `npm test`（22 pass）、`npm run smoke`（真实 Electron，exit=0、
   consoleErrors=0、PNG 非空）在 initial 与 reference 均通过；无 Docker/数据库/账号依赖。
3. **verifier 独立设计复核**：`verifier/` 不 import 被测内部符号（只经契约信封、DOM、userData 文件观察）；
   覆盖 R1 卡种与计费（B01–B12）、R2 排课与改约（B13–B26）、R3 退卡与对账（B27–B36）、一致性与边界（C01–C06）、
   既有回归（R00–R22）、真实冒烟（S01）、jsdom 启动与性能预算（S02–S03）；reference 68/68 PASS、initial 按设计失败（27/68）。
4. **不完整实现 / 规避测试不通过；不同正确实现均通过**：`verifier/discrimination-report.json` 中
   S1–S8 八个偷懒/错误变体全部 FAIL 且命中各自 must_fail；ALT（第二套正确实现）68/68 PASS。
5. **来源与授权**：LICENSE（MIT + 明确允许 AI 训练/评测/改写）、SOURCES.md、THIRD-PARTY.md、
   UNIQUENESS.md 齐全；纯合成数据，无真实数据/凭证/隐私。

## 7. 规则

- 允许：改 `shared/contract.js`、`main/store.js`、`main/domain.js`（可拆分模块）；新增通道与字段（须符合上文契约）；
  改 `renderer/`（保持 5 个视图与既有 DOM 不被破坏）。
- 禁止：修改 `tests/legacy/behaviors.test.js` 与 `tests/harness/boot.cjs`（逐字节冻结）；改既有 16 个通道名/错误码/
  字段语义；引入 electron/jsdom 以外的依赖；迁移时丢弃/改写旧记录的原价与原到期日。

## 8. 环境与复现

- Node 22（实测 v22.23.2）+ npm 12.0.2；devDependencies：`electron@31.7.7`、`jsdom@24.1.3`（package-lock 固定）。
- `npm ci` → `npm test`（22 项既有测试）→ `npm run smoke`（真实 Electron 冒烟）。
- 判分（在题包根）：`python verifier/run_verifier.py --target solution/reference --out verifier/report.json`；
  `python verifier/run_verifier.py --target task/initial --out verifier/initial-report.json`；
  `python verifier/check_discrimination.py`；`python tools/check_package.py --no-write`。
- 本机无 Docker / 数据库依赖；`docs/repro.md` 给出逐步复现命令。

## 9. 交付物

```
task/TASK.md  task/docs/{baseline,repro}.md  task/initial/...
solution/reference/...  solution/reference-solution.patch  solution/DESIGN.md  solution/BENCHMARKS.md
verifier/run_verifier.py  verifier/harness/{lib,checks}.cjs  verifier/goldens/  verifier/variants/  verifier/*.json
tools/{check_package,make_manifest}.py  fixtures/  logs/  rubric.md/json  README.md  LICENSE  SOURCES.md
THIRD-PARTY.md  UNIQUENESS.md  MANIFEST.sha256  package-report.json
```
