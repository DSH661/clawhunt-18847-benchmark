# ClawHunt #18847 — 社区健身房「会员卡与私教课」· Electron 桌面端 · 需求变更（专家）

一道完整的「Electron 桌面端 · 需求变更」基准题包（一单一件）：任务说明、初始 workspace、参考解、独立 verifier、
判别变体、日志与来源授权齐全，全部原创 + 纯合成数据，MIT（明确允许 AI 训练 / 评测 / 改写）。

## 目录结构

```
task/                     题目：TASK.md（现状 + 三轮需求变更 R1/R2/R3 + 非目标 + 验收 + 规则 + 完整契约）、docs/{baseline,repro}.md
task/initial/             既有 Electron 31 应用「社区健身房 · 会员卡与私教课」v1：16 通道、单文件 gym-data.json
                          （schemaVersion 1）、月卡固定 299/30 天、私教课包 10/20 节、约课无冲突检测；
                          22 项既有行为测试 L01–L22（冻结）、boot harness、真实 Electron 冒烟
solution/reference/       参考解：shared/contract.js（29 通道 + 5 卡种权益矩阵 + 价目表）、main/store.js
                          （schemaVersion 3 + v1 自动迁移）、main/domain.js（卡种计费 / 冲突与 12h 规则 /
                          退卡与对账单 / 审计）
solution/reference-solution.patch   3 个文件的 git patch（在 initial 干净副本上 git apply 后与 reference 逐字节一致）
solution/DESIGN.md        设计说明（契约 / 迁移 / 冲突检测 / 退卡与对账 / verifier 设计）
solution/BENCHMARKS.md    实测数字（全部来自 logs/ 与 verifier/*.json）
verifier/                 独立判分器（68 项）+ 9 个判别变体（ALT + S1–S8）+ goldens + 报告
tools/                    check_package.py（4 部分自检 + manifest 校验）、make_manifest.py
fixtures/                 gym-data-v1.sample.json（v1 旧数据样例）、statement-sample.csv（对账单 CSV 样式）
logs/                     全部原始输出（测试、smoke、verifier、discrimination、clean-repro、check_package）
rubric.md / rubric.json   5 条验收标准的逐项是/否判定表（含方法 + 证据）
LICENSE                    MIT + 中英文 AI 训练 / 评测 / 改写授权声明
SOURCES.md / THIRD-PARTY.md / UNIQUENESS.md   来源、第三方依赖、去重说明
MANIFEST.sha256 / package-report.json          文件清单（sha256）与自检报告
```

## 快速验证（在题包根目录）

```bash
cd task/initial && npm ci && npm test && npm run smoke && cd ../..
cd solution/reference && npm ci && npm test && npm run smoke && cd ../..
cd verifier && npm ci && cd ..
python verifier/run_verifier.py --target solution/reference --out verifier/report.json   # 68/68 PASS
python verifier/run_verifier.py --target task/initial --out verifier/initial-report.json  # 27/68 FAIL
python verifier/check_discrimination.py        # ALT 68/68 PASS；S1–S8 全 FAIL → ALL OK
python tools/check_package.py --no-write       # 4/4 parts present + manifest: ok
```

> Node 22（实测 v22.23.2）+ Electron 31.7.7 + jsdom 24.1.3；无 Docker / 数据库 / 账号依赖。
> 细节见 `task/docs/repro.md`。
