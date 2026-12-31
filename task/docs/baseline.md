# baseline.md — 初始状态（initial）与基线数字

## initial 结构（既有 v1 应用：社区健身房 · 会员卡与私教课）

- `main.js`：主进程装配 `createStore → createServices → registerIpc`；`BrowserWindow` 的 `webPreferences`
  为 `preload: preload.js, nodeIntegration: false, contextIsolation: true, sandbox: false`；
  支持 `GYMDESK_SMOKE / GYMDESK_SMOKE_OUT / GYMDESK_DATA_DIR` 环境变量（真实 Electron 冒烟用）。
- `preload.js`：`contextBridge.exposeInMainWorld('gymDesk', { invoke, listChannels })`，白名单校验。
- `shared/contract.js`：v1 通道表 **16 个**（dashboard / members / coaches / cards / pt / bookings / visits）、
  `ERROR_CODES`、业务常量（月卡 29900 / 30 天；私教课包 10→200000、20→380000；教练等级 1|2|3）。
- `main/store.js`：主进程存储，单个 `userData/gym-data.json`（`schemaVersion: 1`），`tmp + rename` 原子写。
- `main/domain.js`：v1 业务服务（16 通道）：仅月卡（固定价 29900、30 天）；私教课包 10/20 节；
  `bookings:create` 无冲突检测；`bookings:cancel` 无扣次；无请假/替班；无退卡/对账/审计。
- `main/ipc/register.js`：`ALL_CHANNELS.forEach(ch => ipcMain.handle(ch, ...))`，统一信封
  `{ok:true,data}` | `{ok:false,error:{code,message,details?}}`，未知异常收敛 `INTERNAL`。
- `renderer/index.html`：标题 `#app-title`「社区健身房 · 会员卡与私教课」；5 个 `data-view` tab：
  dashboard / members / cards / pt / bookings；CSP meta。
- `renderer/app.js`：单文件渲染（按 tab invoke → 整块重绘 `#view-root`）。
- `tests/legacy/behaviors.test.js`：**22 项既有行为测试（L01–L22，冻结字节）**。
- `tests/harness/boot.cjs`：无头 jsdom 启动器（冻结字节）。
- `scripts/smoke.js`：真实 Electron 冒烟（`npm run smoke`）。

## 现状缺口（三轮需求变更要补的点）

1. **卡种与计费**：只有月卡一种；价格写死不可调；无权益矩阵；无停卡/转卡/续费/次卡消费；
   v1 旧卡没有 `totalDays / totalPaidCents / frozenDays / renewals / transfers / benefits` 等字段。
2. **排课与改约**：`bookings:create` 不查教练/场地/会员冲突；无 15 分钟缓冲；无 `bookings:reschedule`；
   `bookings:cancel` 无 12 小时扣次规则；教练无 `leaveDates`；无 `bookings:substitute`。
3. **退卡与对账**：无 `cards:refund`；无流水 `ledger`；无 `reports:statement` / `reports:statementCsv`；
   无审计 `audit` 与 `audit:list`。
4. **数据版本**：`schemaVersion` 停在 1，无迁移逻辑。

## 基线实测（真实运行，本机 Windows 11；Node v22.23.2 / npm 12.0.2；Electron 31.7.7；jsdom 24.1.3）

| 项目 | 命令 | 结果 |
|---|---|---|
| 既有测试 | `node --test tests/legacy/behaviors.test.js` | **22 pass / 0 fail**（initial，~2.8s） |
| 真实 Electron 冒烟 | `node scripts/smoke.js` | exit=0，~1.2s，PNG 23403 B，consoleErrors=0 |
| 独立判分器（initial） | `python verifier/run_verifier.py --target task/initial --out verifier/initial-report.json` | **27/68 PASS → FAIL**（41 项设计失败，见 `logs/verifier-initial.log`） |
| 独立判分器（reference） | `python verifier/run_verifier.py --target solution/reference --out verifier/report.json` | **68/68 PASS**（见 `logs/verifier-reference.log`） |

## initial 上仍通过（预期）的检查

- 既有行为回归 R00–R22（22 项测试 + goldens 逐字节）、S01（真实 Electron 冒烟）、S02（jsdom 启动零错误）、S03（性能预算）；
- B17（无冲突场景：initial 不查冲突，缓冲外当然可约）；
- 其余 41 项（B01–B16、B18–B36、C01–C06）在 initial 上按设计失败。

## 数据规模（v1 样例 `fixtures/gym-data-v1.sample.json`）

2 位会员、1 位教练、1 张月卡、1 个私教课包（10 节）、1 条预约、1 条入场记录（`schemaVersion: 1`）。
