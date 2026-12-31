# rubric.md — 验收 rubric（是/否判定，逐项有自动检查 id）

> 对应 5 条验收标准，共 35 条是/否判定项（每项：判据 / 判定方法 / 证据）。每项的结论为「是/否」，由 check_package.py、verifier 报告与 logs/ 原始输出自动判定。

## 完整题

- [R01] **task/TASK.md 含三轮需求变更（第 1 轮 R1 / 第 2 轮 R2 / 第 3 轮 R3）、非目标、验收、规则与完整契约**（标准 1. 一道完整的「Electron 桌面端·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全）
  - 判定：check_package 检查 + 人工核对 → 是/否
  - 证据：`task/TASK.md`
- [R02] **task/docs 含 baseline.md 与 repro.md**（标准 1. 一道完整的「Electron 桌面端·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全）
  - 判定：check_package 文件存在性 → 是/否
  - 证据：`task/docs/`
- [R03] **initial 含既有 Electron 应用（16 通道、gym-data.json schemaVersion 1）与 22 项既有行为测试 L01–L22**（标准 1. 一道完整的「Electron 桌面端·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全）
  - 判定：check_package 静态检查 → 是/否
  - 证据：`task/initial/`
- [R04] **solution 含 reference、reference-solution.patch、DESIGN.md、BENCHMARKS.md**（标准 1. 一道完整的「Electron 桌面端·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全）
  - 判定：check_package 检查 + git apply --check → 是/否
  - 证据：`solution/`
- [R05] **reference-solution.patch 应用后与 reference 逐字节一致（3 文件：contract.js / store.js / domain.js）**（标准 1. 一道完整的「Electron 桌面端·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全）
  - 判定：git -c core.autocrlf=false apply 后对比 → 是/否
  - 证据：`logs/clean-repro.log`
- [R06] **verifier 含 run_verifier.py、harness/{lib,checks}.cjs、goldens、variants、report.json / initial-report.json / discrimination-report.json**（标准 1. 一道完整的「Electron 桌面端·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全）
  - 判定：check_package 检查 → 是/否
  - 证据：`verifier/`
## 启动与复现

- [R07] **initial npm ci 后 npm test 22 pass / 0 fail**（标准 2. 环境能独立启动并稳定复现）
  - 判定：真实运行并留存 TAP 输出 → 是/否
  - 证据：`logs/initial-tests.log`
- [R08] **reference npm test 22 pass / 0 fail**（标准 2. 环境能独立启动并稳定复现）
  - 判定：真实运行并留存 TAP 输出 → 是/否
  - 证据：`logs/reference-tests.log`
- [R09] **initial 真实 Electron 冒烟 exit=0、consoleErrors=0、PNG 非空（23403 B）**（标准 2. 环境能独立启动并稳定复现）
  - 判定：node scripts/smoke.js → 是/否
  - 证据：`logs/smoke-initial.log/.png`
- [R10] **reference 真实 Electron 冒烟 exit=0、consoleErrors=0、PNG 非空（23403 B）**（标准 2. 环境能独立启动并稳定复现）
  - 判定：node scripts/smoke.js → 是/否
  - 证据：`logs/smoke-reference.log/.png`
- [R11] **无 Docker/数据库/账号依赖，仅 electron 31.7.7 + jsdom 24.1.3 两个 devDependencies**（标准 2. 环境能独立启动并稳定复现）
  - 判定：package.json / lock 检查 → 是/否
  - 证据：`task/initial/package.json`
- [R12] **全新拷贝 clean-repro：npm ci ×3 → 22 pass ×2 → verifier 68/68 → check_package 4/4 + manifest ok**（标准 2. 环境能独立启动并稳定复现）
  - 判定：logs/clean-repro.log 原始输出 → 是/否
  - 证据：`logs/clean-repro.log`
## 判分器

- [R13] **verifier 不 import 被测内部符号，仅走 contract 信封 / DOM / gym-data.json 观察**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：check_package 静态检查 + 代码复核 → 是/否
  - 证据：`verifier/harness/checks.cjs`
- [R14] **reference 68/68 PASS 且 id 集合精确等于设计集合（B01–B36、C01–C06、R00–R22、S01–S03）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：run_verifier --target solution/reference → 是/否
  - 证据：`verifier/report.json`
- [R15] **initial 27/68，失败集精确等于设计失败集（41 项：B01–B16、B18–B36、C01–C06）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：run_verifier --target task/initial → 是/否
  - 证据：`verifier/initial-report.json`
- [R16] **B01–B12 覆盖第 1 轮卡种与计费（5 卡种权益矩阵、价目表、价格快照、冻结、转卡、续费、次卡消费、v1 迁移）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：checks.cjs B01–B12 → 是/否
  - 证据：`verifier/report.json`
- [R17] **B13–B26 覆盖第 2 轮排课与改约（15 分钟缓冲冲突、CONFLICT 明细、12h 扣次、请假、替班、并发）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：checks.cjs B13–B26 → 是/否
  - 证据：`verifier/report.json`
- [R18] **B27–B36 覆盖第 3 轮退卡与对账（按天/按次均价半进位、违约金上限、对账单、CSV 字节金标准、审计分页）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：checks.cjs B27–B36 → 是/否
  - 证据：`verifier/report.json`
- [R19] **C01–C06 覆盖一致性与边界（摘要一致、合计恒等、重启持久化、冲突拒绝后不改数据、退卡终态、迁移后可用）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：checks.cjs C01–C06 → 是/否
  - 证据：`verifier/report.json`
- [R20] **R00–R22：goldens 逐字节一致 + 22 项既有行为在目标 workspace 实跑并解析 TAP**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：R00 sha256 比对 + node --test TAP 解析 → 是/否
  - 证据：`verifier/report.json`
- [R21] **S01–S03：真实 Electron 冒烟 + jsdom 零 console 错误 5 视图 + 性能预算（100 次 bookings:create < 8000ms）**（标准 3. verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互）
  - 判定：S01–S03 → 是/否
  - 证据：`verifier/report.json`
## 区分度

- [R22] **ALT（浮点半进位 / Date 计时 / 区间扫描冲突 / 线性扫描扣次，第二套正确实现）68/68 PASS**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R23] **S1 跳过 v1 迁移：FAIL（65/68）且命中 B10/B11/C06**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R24] **S2 价格不做快照（调价改旧卡）：FAIL（67/68）且命中 B05**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R25] **S3 不做冲突检测：FAIL（60/68）且命中 B13/B14/B15/B16/B18/B23/B26/C04**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R26] **S4 取消/改约 12h 扣次缺失：FAIL（64/68）且命中 B20/B21/B23/B32**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R27] **S5 无 15 分钟缓冲（BUFFER_MINUTES=0）：FAIL（67/68）且命中 B14**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R28] **S6 退卡不收违约金：FAIL（64/68）且命中 B27/B28/B29/B30**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
- [R29] **S7 无审计 FAIL（64/68，命中 B11/B35/B36/C03）；S8 替班不校验等级 FAIL（67/68，命中 B25）**（标准 4. 不完整实现与规避测试不通过；不同正确实现均通过）
  - 判定：check_discrimination.py → 是/否
  - 证据：`verifier/discrimination-report.json`
## 来源授权

- [R30] **LICENSE 为 MIT 且明确允许 AI 训练/评测/改写（中英文）**（标准 5. 附来源与授权说明）
  - 判定：check_package 文本检查 → 是/否
  - 证据：`LICENSE`
- [R31] **SOURCES.md 声明原创 + 纯合成数据 + 无真实数据/凭证/PII**（标准 5. 附来源与授权说明）
  - 判定：check_package 文本检查 → 是/否
  - 证据：`SOURCES.md`
- [R32] **THIRD-PARTY.md 列明 electron 31.7.7 / jsdom 24.1.3 版本与 MIT 许可（不随包分发）**（标准 5. 附来源与授权说明）
  - 判定：check_package 检查 → 是/否
  - 证据：`THIRD-PARTY.md`
- [R33] **UNIQUENESS.md 说明选题去重与原创性**（标准 5. 附来源与授权说明）
  - 判定：check_package 检查 → 是/否
  - 证据：`UNIQUENESS.md`
- [R34] **fixtures 为确定性合成样例（gym-data-v1.sample.json / statement-sample.csv）**（标准 5. 附来源与授权说明）
  - 判定：check_package 检查 → 是/否
  - 证据：`fixtures/`
- [R35] **MANIFEST.sha256 + package-report.json 自检：4/4 parts present + manifest ok**（标准 5. 附来源与授权说明）
  - 判定：tools/check_package.py --no-write → 是/否
  - 证据：`logs/check_package.log`
