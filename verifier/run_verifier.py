#!/usr/bin/env python3
"""#09834 社区健身房「会员卡与私教课」·Electron 需求变更（专家）— 独立判分器入口（68 项）。

用法（在题包根或任意目录）:
    python verifier/run_verifier.py --target task/initial       --out verifier/initial-report.json
    python verifier/run_verifier.py --target solution/reference --out verifier/report.json
调试用可选参数: --skip-npm-test  --no-smoke

判分组成:
  - B01–B12  R1 卡种与计费（5 卡种/权益矩阵/价格快照/停卡/转卡/续费/次卡消费/v1 迁移）
  - B13–B26  R2 私教排课与改约（教练/场地 15 分钟缓冲冲突、会员冲突、CONFLICT 明细、取消/改约 12h 规则、请假/替班、并发）
  - B27–B36  R3 退卡与对账（按天/按次均价重算、违约金上限、对账单 JSON/CSV 字节金标准、审计）
  - C01–C06  一致性与边界
  - R00      既有测试与 harness 与包内 goldens 逐字节一致
  - R01–R22  在目标 workspace 实跑 `npm test`（22 项既有行为，解析 TAP）
  - S01      真实 Electron 启动冒烟（node scripts/smoke.js）
  - S02–S03  jsdom 黑盒启动（零 console 错误 + 视图）与性能预算（100 次 bookings:create < 8000ms）
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

VERIFIER = Path(__file__).resolve().parent
PKG = VERIFIER.parent
GOLDENS = VERIFIER / 'goldens' / 'tests'
POLICY = 'b5-electron-requirement-change-09834-v1'
NODE = os.environ.get('NODE_BIN', 'node')

R_TITLES = {
    'R01': 'L01 members:create 返回 MEM-0001 + 默认值并落库',
    'R02': 'L02 members:list 按 id 升序 + query 过滤',
    'R03': 'L03 members:update 更新 name/phone/note',
    'R04': 'L04 members:create 校验（name/phone/joinDate）',
    'R05': 'L05 coaches:create 返回 COA-0001 + level 校验',
    'R06': 'L06 coaches:list 按 id 升序',
    'R07': 'L07 cards:create 月卡：29900、endDate=start+30、active',
    'R08': 'L08 cards:create 校验与 CARD_ALREADY_ACTIVE',
    'R09': 'L09 cards:list 过滤 memberId/status',
    'R10': 'L10 cards:cancel 与 INVALID_STATUS',
    'R11': 'L11 pt:create 课包 10/20 与价格',
    'R12': 'L12 pt:create 校验',
    'R13': 'L13 pt:list 过滤 memberId',
    'R14': 'L14 bookings:create 返回 BKG-0001/booked',
    'R15': 'L15 bookings:create 校验',
    'R16': 'L16 bookings:list 过滤 memberId/date/status',
    'R17': 'L17 bookings:cancel 与 INVALID_STATUS',
    'R18': 'L18 visits:create 返回 VIS-0001 + 校验',
    'R19': 'L19 visits:list 过滤 memberId',
    'R20': 'L20 dashboard:summary 汇总计数',
    'R21': 'L21 持久化：重启后数据仍在且编号延续',
    'R22': 'L22 渲染器：标题、5 个视图 tab、默认总览',
}
for _k in list(R_TITLES):
    R_TITLES[_k] = R_TITLES[_k] + '（目标 workspace 实跑 npm test）'

R00_TITLE = '既有测试与 harness 与包内 goldens 逐字节一致（behaviors.test.js / boot.cjs）'
S01_TITLE = '真实 Electron 启动冒烟（node scripts/smoke.js：exit=0、PNG 非空、consoleErrors=0）'
GOLDEN_FILES = [
    ('tests/legacy/behaviors.test.js', 'behaviors.test.js'),
    ('tests/harness/boot.cjs', 'boot.cjs'),
]


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def run(cmd, cwd, timeout=300, env=None):
    e = os.environ.copy()
    if env:
        e.update(env)
    try:
        p = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, timeout=timeout, encoding='utf-8', errors='replace', env=e)
        return p.returncode, (p.stdout or '') + (p.stderr or '')
    except subprocess.TimeoutExpired:
        return 124, 'TIMEOUT'
    except FileNotFoundError as exc:
        return 127, str(exc)


def parse_tap(out: str):
    res = {}
    for line in out.splitlines():
        m = re.match(r'^(ok|not ok)\s+(\d+)\s+-\s+(.*)$', line.strip())
        if m:
            res[int(m.group(2))] = (m.group(1) == 'ok', m.group(3))
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--target', required=True)
    ap.add_argument('--out', default=None)
    ap.add_argument('--skip-npm-test', action='store_true')
    ap.add_argument('--no-smoke', action='store_true')
    args = ap.parse_args()

    target = Path(args.target).resolve()
    checks = []

    def add(cid, title, ok, evidence=''):
        checks.append({'id': cid, 'title': title, 'ok': bool(ok), 'evidence': str(evidence)[:600]})

    tmp_out = Path(tempfile.mkstemp(prefix='v18847-', suffix='.json')[1])
    try:
        rc, out = run([NODE, str(VERIFIER / 'harness' / 'checks.cjs'), str(target), str(tmp_out)], cwd=PKG, timeout=900)
        if tmp_out.exists() and tmp_out.stat().st_size > 0:
            for it in json.loads(tmp_out.read_text(encoding='utf-8')):
                add(it['id'], it['title'], it['ok'], it.get('evidence', ''))
        else:
            add('CHECKS', 'checks.cjs failed to run', False, out[-400:])
    finally:
        try:
            tmp_out.unlink()
        except OSError:
            pass

    bad = []
    for rel, gname in GOLDEN_FILES:
        tp = target / rel
        gp = GOLDENS / gname
        if not tp.exists():
            bad.append(rel + ':missing')
        elif not gp.exists():
            bad.append(gname + ':golden-missing')
        elif sha256_file(tp) != sha256_file(gp):
            bad.append(rel + ':differs')
    add('R00', R00_TITLE, not bad, 'ok' if not bad else ','.join(bad))

    if args.skip_npm_test:
        for i in range(1, 23):
            add('R%02d' % i, R_TITLES['R%02d' % i], False, 'skipped')
    else:
        rc, out = run([NODE, '--test', 'tests/legacy/behaviors.test.js'], cwd=target, timeout=300)
        tap = parse_tap(out)
        for i in range(1, 23):
            ok, title = tap.get(i, (False, ''))
            add('R%02d' % i, R_TITLES['R%02d' % i], ok, title[:200] if title else ('no TAP result (rc=%s)' % rc))
        if rc != 0:
            for c in checks:
                if c['id'].startswith('R') and c['id'] != 'R00' and c['ok']:
                    c['ok'] = False
                    c['evidence'] = (c.get('evidence') or '') + ' | npm test rc=' + str(rc)

    if args.no_smoke:
        add('S01', S01_TITLE, False, 'skipped')
    else:
        smoke_out = Path(tempfile.mkdtemp(prefix='v18847-smoke-'))
        rc, out = run([NODE, 'scripts/smoke.js'], cwd=target, timeout=240, env={'SMOKE_OUT': str(smoke_out)})
        m = None
        for line in out.splitlines():
            mm = re.search(r'smoke: exit=(\d+) secs=([0-9.]+) marker=(\w+) shot=(\w+) png=(\d+) consoleErrors=(\d+)', line)
            if mm:
                m = mm
        if m:
            ex, secs, marker, shot, png, cerr = int(m.group(1)), m.group(2), m.group(3), m.group(4), int(m.group(5)), int(m.group(6))
            ok = (rc == 0 and ex == 0 and marker == 'true' and shot == 'true' and png > 1000 and cerr == 0)
            add('S01', S01_TITLE, ok, 'exit=%s secs=%s png=%s consoleErrors=%s rc=%s' % (ex, secs, png, cerr, rc))
        else:
            add('S01', S01_TITLE, False, 'no smoke line: ' + out[-300:])

    total = len(checks)
    passed = sum(1 for c in checks if c['ok'])
    failed = [c['id'] for c in checks if not c['ok']]
    overall = 'PASS' if passed == total and total == 68 else 'FAIL'
    report = {
        'policy_version': POLICY,
        'target': os.path.relpath(str(target), str(PKG)).replace('\\', '/'),
        'generated_at_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'total': total, 'passed': passed, 'failed': len(failed), 'failed_ids': failed,
        'overall': overall, 'checks': checks,
    }
    if args.out:
        outp = Path(args.out)
        outp.parent.mkdir(parents=True, exist_ok=True)
        outp.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print('== #09834 verifier: %d/%d PASS overall=%s target=%s' % (passed, total, overall, report['target']))
    if failed:
        print('   failed ids:', ','.join(failed))
    return 0 if overall == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
