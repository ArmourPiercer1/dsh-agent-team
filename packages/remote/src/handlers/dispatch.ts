type Fields = Readonly<Record<string, unknown>>
export type RemoteOperation = Readonly<{
  name: string
  fields: readonly string[]
  optional?: readonly string[]
  run(input: Fields, current: () => boolean): Promise<unknown>
}>

function object(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
}

// The caller binds the authenticated principal and scope. A request selects
// a registered operation only. There is no object or method lookup by path.
export function teamDispatcher(operations: readonly RemoteOperation[]) {
  const catalog = new Map<string, RemoteOperation>()
  for (const op of operations) {
    if (!/^[a-z][a-z-]*$/.test(op.name) || catalog.has(op.name)) throw new Error('invalid Team operation')
    catalog.set(op.name, op)
  }
  return async (request: unknown, current: () => boolean): Promise<unknown> => {
    if (!current() || !object(request) || Object.keys(request).length !== 2 ||
        !Object.hasOwn(request, 'action') || typeof request.action !== 'string' ||
        !Object.hasOwn(request, 'data') || !object(request.data)) throw new Error('invalid Team command')
    const op = catalog.get(request.action), data = request.data
    if (op === undefined || op.fields.some(field => !Object.hasOwn(data, field)) ||
        Object.keys(data).some(k => !op.fields.includes(k) && !op.optional?.includes(k))) {
      throw new Error('unsupported Team command')
    }
    return op.run(data, current)
  }
}
