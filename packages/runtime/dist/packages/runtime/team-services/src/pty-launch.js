import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sandboxPayload } from '../../sandbox-provider/provider.js';
import { compileSandboxPolicy } from '../../team-sandbox/src/profile.js';
const directory = join(dirname(fileURLToPath(import.meta.url)), '../../sandbox-provider/launcher');
/** No shell interpolation. The trusted namespace init receives only the scope
 * for this launch and passes a sealed policy descriptor to the OS adapter. */
export function preparePtyCommand(argv, cwd, policy, backend, deployment, stopSocket) {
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
        '/usr/bin/unshare', '--user', '--map-current-user', '--pid', '--fork', '--kill-child=KILL', '--mount-proc',
        '/usr/bin/python3', '-I', '-B', '-S', join(directory, 'pty-supervisor.py'),
        join(directory, 'landlock-prelauncher.py'), JSON.stringify({ ...payload, cwd, stopSocket }), ...argv,
    ];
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
//# sourceMappingURL=pty-launch.js.map