#!/usr/bin/env python3
"""Aggregate correspondence group outputs into the committed ledger.

Inputs (working scratch, not shipped): .tmp-audit/corr/groups/<gid>.tsv   uid path start end H/P text200
                     .tmp-audit/corr/out/<gid>.tsv      uid claim center status chain note
                     .tmp-audit/corr/out/<gid>-F*.tsv   fill outputs (same schema)
Outputs (tracked):   docs/correspondence/data/correspondence-p.tsv
                     docs/correspondence/data/correspondence-s.tsv
                     docs/correspondence/COVERAGE.md
"""
import os, re, json, glob, collections

G = '.tmp-audit/corr/groups'
O = '.tmp-audit/corr/out'
OUT = 'docs/correspondence'
STATUSES = ('A', 'B', 'MISSING', 'DEFECT', 'N-A-PROCESS', 'G', 'OPEN', 'OUT-OF-SCOPE', 'RETRACTED')
TRIAGE = '.tmp-audit/corr/triage'
SUSPECT = '.tmp-audit/corr/suspect-verdict.tsv'
VERDICT_STATUS = {
    '应补': 'G',
    '误判-已覆盖': 'A',
    '应改为A': 'A',
    '应改为B-已被取代': 'B',
    '已由设计空白承载': 'OPEN',
    '不应补-实现细节': 'N-A-PROCESS',
    '不应补-alpha范围': 'OUT-OF-SCOPE',
}


def load_overlays():
    """uid -> (status, center, chain, note) from the triage pass and the citation audit."""
    ov = {}
    for tf in sorted(glob.glob(os.path.join(TRIAGE, 'A-G-*.tsv'))):
        for ln in open(tf, encoding='utf-8'):
            if ln.startswith('uid') or not ln.strip():
                continue
            c = ln.rstrip('\n').split('\t')
            if len(c) < 5:
                continue
            uid, verdict, target, patch, why = c[:5]
            st = VERDICT_STATUS.get(verdict)
            if st is None:
                continue
            center = target if re.match(r'^docs/design/[0-9A-Za-z._-]+\.md(:\d+(-\d+)?)?$', target.strip()) else ''
            chain = why if st == 'B' else ''
            note = ('[%s] %s' % (verdict, (patch or why)))[:400]
            if st == 'G':
                note = ('[应补→附录 G] %s' % (patch or why))[:400]
                if not center:
                    m = re.search(r'docs/design/[0-9A-Za-z._-]+\.md', target or '')
                    center = (m.group(0) if m else '') + '（附录 G）'
            ov[uid] = (st, center, chain, note)
    if os.path.exists(SUSPECT):
        for ln in open(SUSPECT, encoding='utf-8'):
            c = ln.rstrip('\n').split('\t')
            if len(c) < 5 or c[0] == 'group':
                continue
            uid, verdict, correct, why = c[1], c[2], c[3], c[4]
            if verdict == 'BAD-编造':
                ov[uid] = ('RETRACTED', '', '', '【撤回】该行主张为机读摘要臆造，原文不含此语义；%s' % why[:200])
            elif verdict in ('FIX-落点', 'FIX-行号'):
                prev = ov.get(uid)
                st = prev[0] if prev else 'A'
                if st in ('A', 'B', 'G'):
                    ov[uid] = (st, correct.strip(), prev[2] if prev else '', (prev[3] if prev else ''))
    return ov

STATUS_MAP = {'REVIEW': '存疑', '': '未核', 'NAP': 'N-A-PROCESS', 'N/A': 'N-A-PROCESS'}


def base(u):
    return re.sub(r'[a-z]$', '', u.strip())


def norm_status(s):
    s = s.strip()
    return STATUS_MAP.get(s, s)


def norm_center(c):
    """Return a canonical `docs/design/NN-….md:a[-b]` list joined by ';'."""
    out = []
    for seg in re.split(r'[;；]', c.strip()):
        seg = seg.strip().strip('`')
        if not seg:
            continue
        m = re.match(r'^(docs/design/[0-9A-Za-z._-]+\.md):(.+)$', seg)
        if not m:
            out.append(seg)
            continue
        path, spec = m.group(1), m.group(2)
        for part in re.split(r'[,，]', spec):
            part = part.strip()
            if re.match(r'^\d+(-\d+)?$', part):
                out.append('%s:%s' % (path, part))
            else:
                out.append(seg)
    return ';'.join(dict.fromkeys(out))


def read_units():
    units = {}
    order = []
    for gf in sorted(glob.glob(os.path.join(G, '*.tsv'))):
        gid = os.path.basename(gf)[:-4]
        for ln in open(gf, encoding='utf-8'):
            p = ln.rstrip('\n').split('\t')
            if len(p) < 6:
                continue
            uid, path, st, en, kind = p[0], p[1], int(p[2]), int(p[3]), p[4]
            units[(gid, base(uid))] = {
                'gid': gid, 'uid': uid, 'path': path, 'start': st, 'end': en,
                'kind': kind, 'claim': '', 'center': '', 'status': '', 'chain': '', 'note': ''}
            order.append((gid, base(uid)))
    return units, order


def read_rows(units):
    by_uid = {}
    for k in units:
        by_uid.setdefault(k[1], k)
    seen = set()
    dups = 0
    for of in sorted(glob.glob(os.path.join(O, '*.tsv'))):
        name = os.path.basename(of)[:-4]
        gid = re.sub(r'-F\d+$', '', name)
        for ln in open(of, encoding='utf-8').read().rstrip('\n').split('\n'):
            if not ln.strip():
                continue
            c = ln.split('\t')
            if c[0].strip() == 'uid':
                continue
            while len(c) < 6:
                c.append('')
            uids, claim, center, status, chain, note = [x.strip() for x in c[:6]]
            if not status and (center in STATUSES or center == '存疑'):
                center, status = '', center
            for u in uids.split(','):
                u = u.strip()
                if not u:
                    continue
                k = (gid, base(u))
                if k in seen:
                    dups += 1
                    continue
                seen.add(k)
                rec = units.get(k)
                if rec is None:
                    k = by_uid.get(base(u))
                    if k is None or k in seen:
                        continue
                    seen.add(k)
                    rec = units[k]
                rec['claim'] = claim
                rec['center'] = norm_center(center)
                rec['status'] = norm_status(status)
                rec['chain'] = chain
                rec['note'] = note
    return dups


def main():
    units, order = read_units()
    dups = read_rows(units)
    ov = load_overlays()
    applied = 0
    for k in order:
        rec = units[k]
        hit = ov.get(rec['uid'])
        if hit:
            rec['status'], rec['center'], rec['chain'], rec['note'] = hit
            applied += 1
    os.makedirs(os.path.join(OUT, 'data'), exist_ok=True)

    by_family = {'p': [], 's': []}
    for k in order:
        rec = units[k]
        fam = 'p' if rec['gid'].startswith('P-') else 's'
        st = rec['status'] or '未核'
        by_family[fam].append((rec, st))

    totals = collections.Counter()
    fam_totals = {}
    files = collections.defaultdict(lambda: collections.Counter())
    for fam, rows in by_family.items():
        fn = os.path.join(OUT, 'data', 'correspondence-%s.tsv' % fam)
        with open(fn, 'w', encoding='utf-8') as fh:
            fh.write('gid\tuid\tpath\tstart\tend\tkind\tstatus\tcenter\tchain\tnote\tclaim\n')
            for rec, st in rows:
                cells = [rec['gid'], rec['uid'], rec['path'], str(rec['start']), str(rec['end']),
                         rec['kind'], st, rec['center'], rec['chain'], rec['note'], rec['claim']]
                fh.write('\t'.join(x.replace('\t', ' ').replace('\n', ' ') for x in cells) + '\n')
                totals[st] += 1
                f = files[rec['path']]
                f[st] += 1
                f['units'] += 1
        fam_totals[fam] = collections.Counter(st for _, st in rows)

    # ---- COVERAGE.md
    lines = []
    a = lines.append
    a('# 原始设计文档 → 中心设计文档 段落级对应性台账')
    a('')
    a('本文件由 `.tmp-audit/corr/aggregate.py` 从逐组核查结果汇总生成，逐段明细见 `data/correspondence-p.tsv`（被设计集引用的原始件）与 `data/correspondence-s.tsv`（未被引用的原始件）。判定契约见 `README.md`；本文件只给覆盖与统计，不重复判据。')
    a('')
    a('## 1 状态口径')
    a('')
    a('| 状态 | 含义 |')
    a('| --- | --- |')
    a('| `A` | 中心文档有落点且含义一致 |')
    a('| `B` | 有落点、含义不一致，且该原始段落已被更晚的文档取代（明细列携带完整取代链） |')
    a('| `MISSING` | 中心文档集没有任何段落承载该语义 |')
    a('| `DEFECT` | 有落点但含义写错（相反／过强／过弱／张冠李戴） |')
    a('| `N-A-PROCESS` | 非产品断言（标题、元数据、目录、状态、测试走查、实现内部细节） |')
    a('| `存疑` | 落点存在但语义是否一致无法判定，留待第二轮复核（不得读作一致） |')
    a('| `G` | 中心集原本无落点，本轮已补入该篇「附录 G 对应性补充」并给了裁决、出处与被取代记录 |')
    a('| `OPEN` | 中心集以【设计空白】／OPEN 显式登记了该主题，尚待 owner 裁决（不得读作一致） |')
    a('| `OUT-OF-SCOPE` | 该原始段落属于未来版本规划或已放弃方向，不在当前设计集承载范围内 |')
    a('| `RETRACTED` | 该行主张经复核为机读摘要臆造，原文不含此语义，已撤回且不计入分母 |')
    a('| `未核` | 尚未完成核查的单元（本轮未覆盖，不得读作"一致"） |')
    a('')
    a('## 2 总量')
    a('')
    a('| 家族 | 单元 | A | B | G | MISSING | DEFECT | 存疑 | OPEN | OUT-OF-SCOPE | RETRACTED | N-A-PROCESS | 未核 | 已核覆盖率 |')
    a('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for fam in ('p', 's'):
        t = fam_totals[fam]
        n = sum(t.values())
        done = n - t['未核']
        a('| %s | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %.1f%% |' % (
            'tier P（设计集引用过）' if fam == 'p' else 'tier S（设计集未引用）',
            n, t['A'], t['B'], t['G'], t['MISSING'], t['DEFECT'], t['存疑'], t['OPEN'],
            t['OUT-OF-SCOPE'], t['RETRACTED'], t['N-A-PROCESS'], t['未核'],
            100.0 * done / n if n else 0.0))
    a('| **合计** | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %.1f%% |' % (
        sum(totals.values()), totals['A'], totals['B'], totals['G'], totals['MISSING'], totals['DEFECT'],
        totals['存疑'], totals['OPEN'], totals['OUT-OF-SCOPE'], totals['RETRACTED'], totals['N-A-PROCESS'], totals['未核'],
        100.0 * (sum(totals.values()) - totals['未核']) / max(1, sum(totals.values()))))
    a('')
    a('## 3 逐文件覆盖')
    a('')
    a('| 原始件 | 单元 | A | B | G | MISSING | DEFECT | 存疑 | OPEN | OUT | RETR | N-A-PROCESS | 未核 |')
    a('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for path in sorted(files, key=lambda p: (-files[p]['MISSING'] - files[p]['DEFECT'] - files[p]['G'], p)):
        f = files[path]
        a('| `%s` | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d | %d |' % (
            path, f['units'], f['A'], f['B'], f['G'], f['MISSING'], f['DEFECT'], f['存疑'],
            f['OPEN'], f['OUT-OF-SCOPE'], f['RETRACTED'], f['N-A-PROCESS'], f['未核']))
    a('')
    a('## 证据边界')
    a('')
    a('- 单元切分来自 `extract_units.py`：标题、段落、列表项各成单元；表格整表算一个单元。切分口径决定单元数，不改变判据。')
    a('- `未核` 是未完成项，不是"一致"；覆盖率为 100% 前，本台账不能当作完整证明。')
    a('- 本台账只记录对应关系与证据，不构成新的设计裁决；任何裁决冲突按 `docs/design/00-authority-and-generations.md` 的单一时间规则处理。')
    open(os.path.join(OUT, 'COVERAGE.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')

    print('units', sum(totals.values()), dict(totals), 'dups', dups, 'overlay', applied)
    print('files', len(files))


if __name__ == '__main__':
    main()
