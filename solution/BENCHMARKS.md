# BENCHMARKS.md — 实测数字（全部来自 logs/ 与 verifier/*.json 的原始输出）

环境：Windows 11；Node v22.23.2 / npm 12.0.2；Electron 31.7.7；jsdom 24.1.3；Python 3.12；无 Docker。

## 1. 既有行为测试（npm test，22 项 L01–L22）

| 目标 | 结果 |
|---|---|
| task/initial | **22 pass / 0 fail**（~2.8s） |
| solution/reference | **22 pass / 0 fail**（~2.9s） |

## 2. 真实 Electron 冒烟（node scripts/smoke.js）

| 目标 | 结果 |
|---|---|
| task/initial | exit=0，~1.2s，PNG 23403 B，consoleErrors=0（`logs/smoke-initial.log/.png`） |
| solution/reference | exit=0，~1.3s，PNG 23403 B，consoleErrors=0（`logs/smoke-reference.log/.png`） |

## 3. 独立判分器（68 项：B01–B36 / C01–C06 / R00–R22 / S01–S03）

| 目标 | 结果 |
|---|---|
| solution/reference | **68/68 PASS**（`verifier/report.json`，`logs/verifier-reference.log`） |
| task/initial | **27/68 PASS，41 FAIL → FAIL**（失败集：B01–B16、B18–B36、C01–C06；`verifier/initial-report.json`） |

## 4. 判别套件（9 变体，`verifier/discrimination-report.json`）

| 变体 | 结果 | 命中的 must_fail |
|---|---|---|
| ALT（浮点半进位 / Date 计时 / 区间扫描冲突 / 线性扫描扣次，第二套正确实现） | **68/68 PASS** | — |
| S1 跳过 v1 迁移 | FAIL（65/68） | B10, B11, C06 |
| S2 价格不做快照（调价改旧卡） | FAIL（67/68） | B05 |
| S3 不做冲突检测 | FAIL（60/68） | B13, B14, B15, B16, B18, B23, B26, C04 |
| S4 取消/改约 12h 扣次缺失 | FAIL（64/68） | B20, B21, B23, B32 |
| S5 无 15 分钟缓冲（BUFFER_MINUTES=0） | FAIL（67/68） | B14 |
| S6 退卡不收违约金 | FAIL（64/68） | B27, B28, B29, B30 |
| S7 无审计日志 | FAIL（64/68） | B11, B35, B36, C03 |
| S8 替班不校验资质等级 | FAIL（67/68） | B25 |

## 5. 性能预算（S03）

- 100 次 `bookings:create`（含冲突检测）+ `bookings:list`：约 **0.13s**（预算 < 8000ms；实测 evidence 见 `verifier/report.json` 的 S03）。
- reference 的冲突检测为 O(n) 扫描内存数组，100 次创建总计毫秒级。

## 6. 干净复现（logs/clean-repro.log）

全新拷贝（不含 node_modules）→ `npm ci` ×3 → `npm test`（22 pass）×2 → `run_verifier` reference 68/68 →
initial 27/68 → `check_package` 4/4 parts present + manifest ok → `clean-repro: OK`。

## 7. 补丁验证

`git -c core.autocrlf=false apply --check solution/reference-solution.patch` → OK；
apply 后与 `solution/reference` 逐字节一致（排除 node_modules；3 个文件：shared/contract.js、main/store.js、main/domain.js）。
