import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ptyNamespace, ptyNamespacePrefix, sandboxPayload } from '../../sandbox-provider/index.js';
import { compileSandboxPolicy } from '../../team-sandbox/src/profile.js';
const directory = join(dirname(fileURLToPath(import.meta.url)), '../../sandbox-provider/launcher');
export { ptyNamespace };
/** No shell interpolation. The trusted namespace init receives only the scope
 * for this launch and passes a sealed policy descriptor to the OS adapter. */
export function preparePtyCommand(argv, cwd, policy, backend, deployment, stopSocket, helper = 'unshare') {
    const profile = compileSandboxPolicy({
        read: policy.read,
        write: deployment.mode === 'read-only'
            ? { mode: 'restricted', allow: [], deny: [], ask: [] } : policy.write,
        network: policy.network ?? { access: 'deny' },
    }, backend);
    if (!profile.ok)
        throw new Error(profile.code + ': ' + profile.detail);
    const payload = sandboxPayload({
        ...profile.value.sandbox, allowPaths: profile.value.allowPaths,
        ...(profile.value.networkProfile ? { networkProfile: profile.value.networkProfile } : {}),
    });
    const target = policy.approvedTarget;
    if (target) {
        const grant = payload.allow.find(entry => entry.path === target.path);
        if (!grant || !('dev' in grant) || grant.kind !== target.kind || grant.dev !== target.dev || grant.ino !== target.ino
            || !(target.access === 'write' ? grant.bits.write_file : grant.bits.read_file)) {
            throw new Error('approved target changed or absent from sandbox policy');
        }
    }
    return [
        ...ptyNamespacePrefix(helper),
        '/usr/bin/python3', '-I', '-B', '-S', join(directory, 'pty-supervisor.py'),
        join(directory, 'landlock-prelauncher.py'), JSON.stringify({ ...payload, cwd, stopSocket }), ...argv,
    ];
}
/**
 * A deployment may already create the PID namespace. Keep its entire mount
 * profile, asking bwrap to make our supervisor PID 1 instead of inserting a
 * second reaper. The supervisor independently rejects any other PID.
 */
export function reuseHostPidNamespace(wrapped, confined, helper) {
    const separator = wrapped.length - confined.length - 1;
    if (separator <= 0 || wrapped.indexOf('--') !== separator ||
        (wrapped[0] !== 'bwrap' && wrapped[0] !== '/usr/bin/bwrap'))
        return;
    const host = wrapped.slice(0, separator);
    const proc = host.indexOf('--proc');
    if (proc < 0 || host[proc + 1] !== '/proc' || !host.includes('--unshare-pid') ||
        !host.includes('--die-with-parent') || host.includes('--as-pid-1'))
        return;
    const prefix = ptyNamespacePrefix(helper);
    if (!prefix.every((arg, i) => confined[i] === arg) ||
        !confined.every((arg, i) => wrapped[separator + 1 + i] === arg))
        return;
    return [...host, '--as-pid-1', '--', ...confined.slice(prefix.length)];
}
/**
 * Close the namespace before DSH starts its graceful per-process termination.
 * A TERM sent to a foreground child alone can advance a shell command list.
 * This socket is connected by trusted init before launching the shell, never
 * inherited by the payload and also closes if the host exits unexpectedly.
 */
export async function createTerminalStopChannel() {
    const name = 'dsh-pty-' + randomUUID();
    let peer;
    const server = createServer(socket => {
        if (peer) {
            socket.destroy();
            return;
        }
        peer = socket;
        server.close();
        socket.on('error', () => socket.destroy());
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen('\0' + name, () => resolve());
    });
    let stopping;
    return {
        name,
        connected: () => peer !== undefined,
        stop() {
            if (!stopping) {
                const socket = peer;
                if (server.listening)
                    server.close();
                stopping = new Promise(resolve => {
                    if (!socket || socket.destroyed)
                        return resolve();
                    const timer = setTimeout(() => socket.destroy(), 2000);
                    socket.once('close', () => { clearTimeout(timer); resolve(); });
                    socket.end();
                });
            }
            return stopping;
        },
    };
}
/** Observe only the handshake. Return a fixed diagnostic, never terminal text. */
export function observePtyStartup(output) {
    let prefix = '';
    const collect = (chunk) => {
        if (prefix.length < 8192)
            prefix += chunk.slice(0, 8192 - prefix.length).toString();
    };
    output.on('data', collect);
    return () => {
        output.off('data', collect);
        const categories = [
            [/cannot pin sandbox path/, 'pin-path'],
            [/target changed/, 'target-changed'],
            [/unsupported type or hard link/, 'target-type'],
            [/Landlock ABI/, 'abi'],
            [/landlock_add_rule/, 'add-rule'],
            [/landlock_create_ruleset/, 'ruleset'],
            [/landlock_restrict_self/, 'restrict'],
            [/Landlock read grant/, 'read-check'],
            [/network_unenforced/, 'network'],
            [/tcsetpgrp|foreground ownership/, 'foreground'],
            [/control.connect/, 'control'],
            [/memfd_create|F_ADD_SEALS/, 'seal'],
            [/ModuleNotFoundError|ImportError/, 'import'],
            [/os.chdir/, 'cwd'],
            [/os.execve/, 'exec'],
            [/sandbox refused/, 'policy'],
            [/bwrap:.*mount/i, 'bwrap-mount'],
            [/bwrap:.*namespace/i, 'bwrap-namespace'],
            [/bwrap:/, 'bwrap'],
            [/unshare:/, 'unshare'],
            [/Permission denied|Operation not permitted/, 'denied'],
            [/No such file/, 'missing'],
            [/Traceback/, 'supervisor'],
        ];
        const label = categories.find(([pattern]) => pattern.test(prefix))?.[1] ?? 'unknown';
        const errno = /\[Errno (\d{1,3})\]/.exec(prefix)?.[1];
        prefix = '';
        return errno ? label + ':' + errno : label;
    };
}
/** Detach even for an arbitrary AbortSignal.reason. Preserve host cancellation. */
export function finishPtyStartup(launch, error, connected) {
    const stage = launch.diagnostic?.();
    delete launch.diagnostic;
    if (!stage || !(error instanceof Error))
        return;
    const message = Object.getOwnPropertyDescriptor(error, 'message');
    if (message?.writable && message.value === 'PTY shell exited during startup') {
        error.message += ` (helper=${launch.helper}, supervisor=${connected}, stage=${stage}, exit=${launch.exitCode ?? 'unknown'})`;
    }
}
//# sourceMappingURL=pty-launch.js.map