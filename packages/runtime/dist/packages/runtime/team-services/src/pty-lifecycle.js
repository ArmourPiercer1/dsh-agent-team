const rows = new WeakMap();
const key = (id) => JSON.stringify([id.teamSessionId, id.memberInstanceId]);
export function observeTerminalPermissions(store, id, rotate) {
    const members = rows.get(store) ?? new Map();
    rows.set(store, members);
    const name = key(id);
    const callbacks = members.get(name) ?? new Set();
    members.set(name, callbacks);
    callbacks.add(rotate);
    return () => {
        callbacks.delete(rotate);
        if (!callbacks.size && members.get(name) === callbacks)
            members.delete(name);
    };
}
export async function rotateMemberTerminals(store, id) {
    await Promise.all(Array.from(rows.get(store)?.get(key(id)) ?? [], rotate => rotate()));
}
//# sourceMappingURL=pty-lifecycle.js.map