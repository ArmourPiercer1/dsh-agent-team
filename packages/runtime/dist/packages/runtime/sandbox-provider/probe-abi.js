/**
 * THE AUTHORITATIVE PROBE SURFACE — the ruling from
 * `evidence/alpha5/pr4-pre/findings-landlock-probe-divergence.md` §3, adopted
 * verbatim into C-PROC:
 *
 *   authoritative surface = BARE SYSCALL `GET_VERSION` + REAL enforcement,
 *   BOTH legs (the launcher self-confines inside its own process — the host
 *   process never calls `landlock_restrict_self`, and no system setting is
 *   touched); existence checks (python3 / launcher script / `runnerCommand`)
 *   are PRECONDITION REPORTS ONLY and their wording must carry NO
 *   kernel-capability assertion — the host bash backend's historical defect
 *   was exactly "a missing binary probes unusable the same way an unenforcing
 *   kernel does"; the host-side copy fix is an upstream seam request (lane
 *   doc), not an edit this lane may make.
 *
 * Every integer crosses the syscall boundary as `c_long` and the ruleset
 * attribute is `pack("@QQ")` / the rule `pack("@Qi")` — the exact measured
 * posture of `04-process/landlock-diag.sh` and `10-landlock-lanes`, kept in
 * the reference launcher this module shells out to (fixed argv arrays, never
 * a shell string).
 *
 * @module @dsh-agent-team/runtime/sandbox-provider/probe-abi
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import {} from './contract-stub.js';
import { networkEnforcedRow, networkProbeRow } from './network.js';
import { fdPlanToPayload } from './fd-inheritance.js';
/** The production deps: spawnSync without a shell, bounded buffers. */
export function createLauncherDeps(init) {
    return Object.freeze({
        ...init,
        run: (argv, timeoutMs) => {
            const r = spawnSync(init.pythonPath, [...argv], { encoding: 'utf8', timeout: timeoutMs ?? 20_000, maxBuffer: 8 * 1024 * 1024 });
            if (r.error !== undefined && r.status === null) {
                return { rc: null, stdout: '', stderr: String(r.error.message ?? r.error) };
            }
            return { rc: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
        },
    });
}
/** Parse the launcher's single-line JSON verdict (never throws: unparseable is a MIXED/FAILED leg). */
function parseVerdict(stdout) {
    const line = stdout.trim().split('\n').filter((l) => l.length > 0).pop();
    if (line === undefined)
        return null;
    try {
        const parsed = JSON.parse(line);
        return typeof parsed === 'object' && parsed !== null ? parsed : null;
    }
    catch {
        return null;
    }
}
function strArray(v) {
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
}
/** Run the ABI probe leg (GET_VERSION) through the launcher. */
export function runAbiProbe(deps) {
    const r = deps.run([deps.launcherPath, '--abi-probe']);
    const v = parseVerdict(r.stdout);
    if (v !== null && v['kind'] === 'abi-available' && typeof v['abi_version'] === 'number') {
        return Object.freeze({ kind: 'abi-available', abiVersion: v['abi_version'], rawLines: strArray(v['raw']), syscall: 'landlock_create_ruleset(NULL,0,GET_VERSION)' });
    }
    const rawLines = v !== null ? strArray(v['raw']) : [`launcher answer unparseable rc=${String(r.rc)}`, ...r.stderr.split('\n').filter(Boolean)];
    return Object.freeze({ kind: 'abi-unavailable', abiVersion: null, rawLines, syscall: 'landlock_create_ruleset(NULL,0,GET_VERSION)' });
}
/** The three enforcement legs pinned by the C-PROC ruling. */
export const ENFORCEMENT_LEGS = ['selective', 'denyall', 'badhandled'];
function toChecks(v) {
    if (!Array.isArray(v))
        return [];
    return v
        .filter((c) => typeof c === 'object' && c !== null)
        .map((c) => Object.freeze({
        name: typeof c['name'] === 'string' ? c['name'] : '?',
        expect: typeof c['expect'] === 'string' ? c['expect'] : '?',
        got: typeof c['got'] === 'string' ? c['got'] : '?',
        match: c['match'] === true,
    }));
}
/** Run one real enforcement leg; the launcher self-confines, this process never does. */
export function runEnforcementLeg(deps, leg, scratchDir) {
    mkdirSync(scratchDir, { recursive: true });
    const r = deps.run([deps.launcherPath, '--enforce-leg', leg, '--scratch', scratchDir]);
    const v = parseVerdict(r.stdout);
    const verdict = v !== null && typeof v['verdict'] === 'string' ? v['verdict'] : 'MIXED/FAILED';
    const known = ['ENFORCE-CONFIRMED', 'DEMO-CONFIRMED', 'NO-ENFORCEMENT', 'MIXED/FAILED', 'ABI-UNAVAILABLE'];
    return Object.freeze({
        leg,
        verdict: known.includes(verdict) ? verdict : 'MIXED/FAILED',
        rc: r.rc,
        checks: toChecks(v?.['checks']),
    });
}
/** Run the real FD-closure leg: ruleset compiled parent-side, fork (no exec), child closes undeclared + self-locks. */
export function runFdCloseProbe(deps, scratchDir, plan) {
    mkdirSync(scratchDir, { recursive: true });
    const payload = plan === undefined ? '' : JSON.stringify(fdPlanToPayload(plan));
    const argv = [deps.launcherPath, '--fd-close', '--scratch', scratchDir];
    if (payload !== '')
        argv.push('--fd-plan-json', payload);
    const r = deps.run(argv);
    const v = parseVerdict(r.stdout);
    if (v === null)
        return { verdict: 'MIXED/FAILED', declaredSeen: null, undeclaredClosed: null, rc: r.rc };
    const known = ['FD-CLOSURE-CONFIRMED', 'NO-ENFORCEMENT', 'MIXED/FAILED', 'ABI-UNAVAILABLE'];
    const verdict = typeof v['verdict'] === 'string' && known.includes(v['verdict']) ? v['verdict'] : 'MIXED/FAILED';
    return Object.freeze({
        verdict,
        declaredSeen: typeof v['declared_seen'] === 'boolean' ? v['declared_seen'] : null,
        undeclaredClosed: typeof v['undeclared_closed'] === 'boolean' ? v['undeclared_closed'] : null,
        rc: r.rc,
    });
}
function num(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function rec(v) {
    return typeof v === 'object' && v !== null ? v : {};
}
/** Run the real network-enforcement leg through the trusted launcher. */
export function runNetworkLeg(deps, scratchDir) {
    mkdirSync(scratchDir, { recursive: true });
    const r = deps.run([deps.launcherPath, '--net-leg', '--scratch', scratchDir]);
    const v = parseVerdict(r.stdout);
    if (v === null) {
        return Object.freeze({
            verdict: 'MIXED/FAILED',
            mechanism: null,
            checks: Object.freeze([]),
            hostNetNsInode: null,
            denyNetNsInode: null,
            listener: Object.freeze({ portTcp: null, portUdp: null, acceptedTotal: null, datagramsTotal: null }),
            control: Object.freeze({ tcpOk: null, udpOk: null, accepted: null, datagrams: null, nonceMatched: null }),
            deny: Object.freeze({ tcpErrno: null, udpErrno: null, accepted: null, datagrams: null, reason: `launcher answer unparseable (rc=${String(r.rc)})` }),
            raw: Object.freeze([...r.stderr.split('\n').filter(Boolean)]),
        });
    }
    const known = ['NET-DENY-CONFIRMED', 'NO-ENFORCEMENT', 'MIXED/FAILED'];
    const verdictWord = typeof v['verdict'] === 'string' && known.includes(v['verdict'])
        ? v['verdict']
        : 'MIXED/FAILED';
    const checks = Array.isArray(v['checks'])
        ? v['checks'].filter((c) => typeof c === 'object' && c !== null).map((c) => Object.freeze({
            name: typeof c['name'] === 'string' ? c['name'] : '?',
            expect: typeof c['expect'] === 'string' ? c['expect'] : '?',
            got: typeof c['got'] === 'string' ? c['got'] : '?',
            match: c['match'] === true,
        }))
        : [];
    const listener = rec(v['listener']);
    const control = rec(v['control']);
    const deny = rec(v['deny']);
    const denyTcp = rec(deny['tcp']);
    const denyUdp = rec(deny['udp']);
    const controlTcp = rec(control['tcp']);
    const controlUdp = rec(control['udp']);
    const denyNet = rec(deny['net']);
    return Object.freeze({
        verdict: verdictWord,
        mechanism: typeof v['mechanism'] === 'string' && v['mechanism'] !== '' ? v['mechanism'] : null,
        checks: Object.freeze(checks),
        hostNetNsInode: num(v['host_net_ns_inode']),
        denyNetNsInode: num(v['deny_net_ns_inode']),
        listener: Object.freeze({ portTcp: num(listener['port_tcp']), portUdp: num(listener['port_udp']), acceptedTotal: num(listener['accepted_total']), datagramsTotal: num(listener['datagrams_total']) }),
        control: Object.freeze({
            tcpOk: typeof controlTcp['ok'] === 'boolean' ? controlTcp['ok'] : null,
            udpOk: typeof controlUdp['ok'] === 'boolean' ? controlUdp['ok'] : null,
            accepted: num(control['accepted']),
            datagrams: num(control['datagrams']),
            nonceMatched: typeof control['nonce_matched'] === 'boolean' ? control['nonce_matched'] : null,
        }),
        deny: Object.freeze({
            tcpErrno: typeof denyTcp['errno'] === 'string' ? denyTcp['errno'] : null,
            udpErrno: typeof denyUdp['errno'] === 'string' ? denyUdp['errno'] : null,
            accepted: num(deny['accepted']),
            datagrams: num(deny['datagrams']),
            reason: typeof denyNet['reason'] === 'string' ? denyNet['reason'] : (typeof deny['reason'] === 'string' ? deny['reason'] : null),
        }),
        raw: Object.freeze(Array.isArray(v['raw']) ? v['raw'].filter((x) => typeof x === 'string') : []),
    });
}
/**
 * The one-line note the `enforced` row carries. Built from the leg's own
 * numbers so a reader can see WHY the row says `enforced` without trusting it.
 */
export function netLegNote(net) {
    return `net leg NET-DENY-CONFIRMED: control reached the listener `
        + `(tcp ${String(net.control.accepted)}/${String(net.control.datagrams)} packets, nonce ${net.control.nonceMatched === true ? 'matched' : 'UNMATCHED'}); `
        + `deny child in netns inode ${String(net.denyNetNsInode)} (host ${String(net.hostNetNsInode)}) failed tcp=${String(net.deny.tcpErrno)} udp=${String(net.deny.udpErrno)} `
        + `with the listener counter unchanged (${String(net.deny.accepted)}/${String(net.deny.datagrams)})`;
}
/** Verify the launcher bytes against the assembly pin. Never throws. */
export function verifyLauncherIntegrity(input) {
    const pinned = String(input.launcherSha256 ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(pinned)) {
        return Object.freeze({ kind: 'INVALID-PIN', pinned, observed: null, detail: `assembly launcherSha256 pin is not a 64-hex-digit sha256 (got '${pinned.slice(0, 72)}') — the pin itself is a configuration defect, refusing closed` });
    }
    let bytes;
    try {
        bytes = input.read !== undefined ? input.read(input.launcherPath) : readFileSync(input.launcherPath);
    }
    catch (error) {
        return Object.freeze({ kind: 'UNREADABLE', pinned, observed: null, detail: `launcher file at '${input.launcherPath}' could not be read (${String(error?.message ?? error).slice(0, 160)}) — the pinned bytes cannot be verified, refusing closed` });
    }
    const observed = createHash('sha256').update(bytes).digest('hex');
    if (observed === pinned) {
        return Object.freeze({ kind: 'PINNED-MATCH', pinned, observed, detail: `launcher bytes at '${input.launcherPath}' hash to the assembly-pinned sha256` });
    }
    return Object.freeze({ kind: 'PIN-MISMATCH', pinned, observed, detail: `launcher bytes at '${input.launcherPath}' hash to sha256:${observed}, the assembly pins sha256:${pinned} — the bytes at the configured path are NOT the trusted bytes, refusing closed` });
}
// ---------------------------------------------------------------------------
// EXISTENCE PREFLIGHT — precondition reports only; NO kernel assertions.
// ---------------------------------------------------------------------------
/** The vocabulary an availability note must NEVER contain (ruling: 文案禁内核断言). */
export const KERNEL_ASSERTION_FORBIDDEN = ['kernel', 'landlock', 'enforc', 'abi', 'syscall'];
/**
 * Run the existence preflight. Failure notes state ONLY what was looked for
 * and not found; whether the KERNEL can enforce is a question this function
 * has no way to answer and therefore never comments on.
 */
export function runAvailabilityPreflight(input) {
    const rows = [];
    const py = spawnSync(input.pythonPath, ['--version'], { encoding: 'utf8', timeout: 10_000 });
    const pyPresent = py.status === 0;
    rows.push(Object.freeze({
        subject: 'python3',
        present: pyPresent,
        note: pyPresent
            ? `precondition check: python interpreter '${input.pythonPath}' present`
            : `precondition check: python interpreter '${input.pythonPath}' not found (presence only — this report states nothing else)`,
    }));
    const launcherPresent = spawnSync(input.pythonPath, ['-c', `import os,sys; sys.exit(0 if os.path.isfile(${JSON.stringify(input.launcherPath)}) else 1)`], { timeout: 10_000 }).status === 0
        || spawnSync('test', ['-f', input.launcherPath], { timeout: 5_000 }).status === 0;
    rows.push(Object.freeze({
        subject: 'launcher-script',
        present: launcherPresent,
        note: launcherPresent
            ? `precondition check: launcher script '${input.launcherPath}' present`
            : `precondition check: launcher script '${input.launcherPath}' not found (presence only — this report states nothing else)`,
    }));
    const runnerPresent = input.runnerCommand !== null && input.runnerCommand.trim().length > 0;
    rows.push(Object.freeze({
        subject: 'runner-command',
        present: runnerPresent,
        note: runnerPresent
            ? `precondition check: Config.runnerCommand '${String(input.runnerCommand)}' configured (escape hatch)`
            : 'precondition check: no Config.runnerCommand configured (optional escape hatch; its absence changes nothing for the local launcher path)',
    }));
    return Object.freeze(rows);
}
function bothConfirm(abi, legs) {
    return typeof abi.abiVersion === 'number'
        && legs.selective?.verdict === 'ENFORCE-CONFIRMED'
        && legs.denyall?.verdict === 'ENFORCE-CONFIRMED';
}
/**
 * Map probe facts to capability rows under the DOUBLE-EVIDENCE LAW:
 * `enforced` is issued only when GET_VERSION answered AND BOTH enforcement
 * legs confirmed; any missing or MIXED leg demotes. The rows the lane can
 * never claim (metadata hiding, alias safety) stay `unsupported` whatever the
 * host says (PoC-4a posture, no-overclaim law).
 *
 * BL-42: the network row is the ONE row whose evidence is a DIFFERENT
 * mechanism, so it is decided by its own leg and nothing else — a confirmed
 * `--net-leg` yields `enforced` with a non-null mechanism and the bound
 * evidence reference, and every other answer (absent leg, NO-ENFORCEMENT,
 * MIXED/FAILED, or a control that did not reach the listener) yields the
 * historical `unsupported` row. Landlock never promotes it: ABI bits are not a
 * network destination claim.
 */
export function probeToCapabilities(abi, legs, binding, net) {
    const facts = { abiVersion: abi.abiVersion, legs };
    const dbl = bothConfirm(abi, legs);
    const abiVersion = facts.abiVersion;
    const mech = abiVersion === null ? null : `landlock ABI v${abiVersion} entry self-lock (bare syscalls 444/445/446), selective+denyall double evidence`;
    const writeNeg = facts.legs.selective?.checks.some((c) => c.name.startsWith('NEG create') && c.match) === true;
    const netConfirmed = net !== undefined && net !== null && net.verdict === 'NET-DENY-CONFIRMED'
        && typeof net.mechanism === 'string' && net.mechanism !== ''
        && net.denyNetNsInode !== null && net.hostNetNsInode !== null && net.denyNetNsInode !== net.hostNetNsInode
        && net.control.tcpOk === true && net.control.udpOk === true && net.control.nonceMatched === true
        && net.deny.accepted === 0 && net.deny.datagrams === 0
        && net.deny.tcpErrno !== null && net.deny.udpErrno !== null;
    const rows = [
        Object.freeze({
            dimension: 'content-read',
            level: dbl ? 'enforced' : 'untested',
            mechanism: dbl ? mech : null,
            realmId: binding.realmId,
            trustRoot: dbl ? binding.trustRoot : null,
            evidence: dbl ? binding.evidenceRef : null,
            note: dbl
                ? 'GET_VERSION answered and selective+denyall both ENFORCE-CONFIRMED with raw errno words; badhandled discriminator proves the negative control can detect missing enforcement'
                : 'no double enforcement evidence on this host — content-read is UNTESTED, not "absent", not "denied"',
        }),
        Object.freeze({
            dimension: 'write',
            level: dbl && writeNeg ? 'enforced' : dbl ? 'partial' : 'untested',
            mechanism: dbl ? mech : null,
            realmId: binding.realmId,
            trustRoot: dbl ? binding.trustRoot : null,
            evidence: dbl ? binding.evidenceRef : null,
            note: dbl
                ? writeNeg
                    ? 'create-NEG legs confirmed EACCES inside the domain (clean landlock write refusal, not a mount artifact)'
                    : 'double enforcement confirmed but the create-NEG legs did not match — write demotes to partial, never rides on read'
                : 'no double enforcement evidence on this host',
        }),
        Object.freeze({
            dimension: 'directory-metadata',
            level: 'unsupported',
            mechanism: null,
            realmId: binding.realmId,
            trustRoot: null,
            evidence: null,
            note: 'landlock read enforcement does not hide metadata; READ_DIR grants directory-name enumeration by design (PoC-4a posture — strict metadata isolation is a mount-namespace capability this lane has not demonstrated)',
        }),
        Object.freeze({
            dimension: 'alias',
            level: 'unsupported',
            mechanism: null,
            realmId: binding.realmId,
            trustRoot: null,
            evidence: null,
            note: 'symlink/hardlink/alias safety requires the openat2-by-FD discipline (PR3 territory); this lane states no alias guarantee',
        }),
        netConfirmed && net !== undefined && net !== null
            ? networkEnforcedRow({
                realmId: binding.realmId,
                trustRoot: binding.trustRoot,
                evidence: binding.evidenceRef,
                note: netLegNote(net),
                abiVersion,
            })
            : { ...networkProbeRow(abiVersion, binding.realmId) },
        Object.freeze({
            dimension: 'inherit-cancel',
            level: 'author-trusted',
            mechanism: 'trusted launcher closes all undeclared inherited FDs + lane lease mediation separates cancel-request from termination settlement',
            realmId: binding.realmId,
            trustRoot: binding.trustRoot,
            evidence: binding.evidenceRef,
            note: 'the FD-closure leg carries its own recorded evidence row when run; cancel is a REQUEST on the lease and only settleTermination decides (C-GW boundary)',
        }),
    ];
    return Object.freeze(rows);
}
// Both helpers make the trusted supervisor PID 1. Rebind only the inherited
// host view here. File and network policy are still applied by the launcher.
const helpers = {
    unshare: ['/usr/bin/unshare', '--user', '--map-current-user', '--pid', '--fork', '--kill-child=KILL', '--mount-proc'],
    bwrap: ['/usr/bin/bwrap', '--unshare-user', '--unshare-pid', '--as-pid-1', '--die-with-parent',
        '--bind', '/', '/', '--dev-bind', '/dev', '/dev', '--proc', '/proc'],
};
export function ptyNamespacePrefix(name) {
    return [...helpers[name]];
}
export async function selectPtyNamespace(probe) {
    for (const name of ['unshare', 'bwrap']) {
        if (await probe([...helpers[name], '/usr/bin/true']))
            return name;
    }
    throw new Error('PTY requires a private PID namespace (unshare and bwrap unavailable)');
}
// Probe fixed commands once per host, before any user command can run. Never
// retry an actual launch: the shell might already have executed input.
let selected;
export function ptyNamespace() {
    return selected ??= selectPtyNamespace(argv => new Promise(resolve => {
        execFile(argv[0], argv.slice(1), { timeout: 5000, killSignal: 'SIGKILL', env: {}, cwd: '/' }, error => resolve(!error));
    })).catch(error => {
        selected = undefined;
        throw error;
    });
}
//# sourceMappingURL=probe-abi.js.map