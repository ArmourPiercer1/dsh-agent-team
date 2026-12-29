import type { SQLOutputValue } from 'node:sqlite'
import type { Data } from './records.ts';

export const RECORD_MAX_BYTES = 8 * 1024 * 1024;
const MAX_DEPTH = 64;
const SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function demand(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export function text(value: unknown, max = 255): string {
  demand(typeof value === 'string', 'Invalid text');
  demand(Number.isSafeInteger(max) && max >= 0 && value.length <= max, 'Invalid text');
  demand(value.length > 0 && value.trim() === value && !value.includes('\0') && !SURROGATE.test(value), 'Invalid identifier')
  return value;
}
export function integer(value: unknown, min = 0): number {
  demand(Number.isSafeInteger(min), 'Invalid integer');
  demand(typeof value === 'number', 'Invalid integer');
  demand(Number.isSafeInteger(value) && value >= min && !Object.is(value, -0), 'Invalid integer');
  return value;
}
function quote(value: string): string {
  demand(!SURROGATE.test(value), 'Invalid text encoding');
  const encoded: unknown = JSON.stringify(value);
  demand(typeof encoded === 'string', 'Invalid text');
  return encoded;
}
function data(descriptor: PropertyDescriptor | undefined): unknown {
  if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor) || 'get' in descriptor || 'set' in descriptor) {
    throw new Error('Invalid property');
  }
  return descriptor.value as unknown;
}
function serialize(value: object): string {
  const active = new Set<object>();
  const parts: string[] = [];
  let bytes = 0;
  const put = (part: string): void => {
    bytes += Buffer.byteLength(part, 'utf8');
    demand(bytes <= RECORD_MAX_BYTES, 'Data too large');
    parts.push(part);
  };
  const emit = (item: unknown, depth: number): void => {
    demand(depth <= MAX_DEPTH, 'Data too deep');
    if (item === null) { put('null'); return; }
    if (typeof item === 'string') { put(quote(item)); return; }
    if (typeof item === 'number') {
      demand(Number.isFinite(item) && Math.abs(item) <= Number.MAX_SAFE_INTEGER && !Object.is(item, -0), 'Invalid number');
      put(JSON.stringify(item) as string);
      return;
    }
    if (typeof item === 'boolean') { put(item ? 'true' : 'false'); return; }
    demand(typeof item === 'object', 'Invalid value');
    demand(!active.has(item), 'Cyclic data');
    const array = Array.isArray(item);
    const prototype: unknown = Object.getPrototypeOf(item);
    demand(array ? prototype === Array.prototype : prototype === Object.prototype || prototype === null, 'Unsupported object');
    demand(Object.getOwnPropertySymbols(item).length === 0, 'Symbol property');
    active.add(item);
    if (Array.isArray(item)) {
      const names = Object.getOwnPropertyNames(item);
      const lengthDescriptor = Object.getOwnPropertyDescriptor(item, 'length');
      demand(lengthDescriptor !== undefined && !lengthDescriptor.enumerable && 'value' in lengthDescriptor && !('get' in lengthDescriptor) && !('set' in lengthDescriptor), 'Invalid array');
      const length: unknown = lengthDescriptor.value;
      demand(typeof length === 'number' && Number.isSafeInteger(length) && length >= 0, 'Invalid array');
      demand(names.length === length + 1, 'Invalid array');
      put('[');
      for (let index = 0; index < length; index += 1) {
        if (index > 0) put(',');
        emit(data(Object.getOwnPropertyDescriptor(item, index)), depth + 1);
      }
      put(']');
    } else {
      const names = Object.getOwnPropertyNames(item).sort();
      put('{');
      for (let index = 0; index < names.length; index += 1) {
        const key = names[index];
        demand(key !== undefined, 'Invalid object');
        if (index > 0) put(',');
        put(quote(key) + ':');
        emit(data(Object.getOwnPropertyDescriptor(item, key)), depth + 1);
      }
      put('}');
    }
    active.delete(item);
  };
  emit(value, 0);
  return parts.join('');
}
export function encode(value: unknown): string {
  demand(value !== null && typeof value === 'object', 'Data must be an object');
  try {
    demand(!Array.isArray(value), 'Data must be an object');
    return serialize(value);
  } catch (error) {
    // The size limit is actionable and not derived from the record content, so
    // surface it instead of collapsing every failure into one generic message.
    if (error instanceof Error && error.message === 'Data too large') throw error;
    throw new Error('Invalid record data');
  }
}
function freeze(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  const children: readonly unknown[] = Array.isArray(value) ? value : Object.values(value);
  for (const child of children) freeze(child);
  Object.freeze(value);
}
export function decode(value: unknown): Data {
  demand(typeof value === 'string', 'Invalid JSON text');
  demand(Buffer.byteLength(value, 'utf8') <= RECORD_MAX_BYTES, 'Data too large');
  let parsed: unknown;
  try { parsed = JSON.parse(value) as unknown; } catch { throw new Error('Invalid JSON'); }
  demand(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed), 'Invalid JSON object');
  const canonical = serialize(parsed);
  demand(canonical === value, 'Non-canonical JSON');
  freeze(parsed);
  return parsed as Data;
}
export function same(left: unknown, right: unknown): boolean {
  return encode(left) === encode(right);
}

export function exact(value: unknown, keys: readonly string[], message: string): Readonly<Record<string, unknown>> {
  try {
    demand(typeof value === 'object' && value !== null && !Array.isArray(value), message)
    const object = value as object
    const prototype: unknown = Object.getPrototypeOf(object)
    demand(prototype === Object.prototype || prototype === null, message)
    demand(Reflect.ownKeys(object).length === keys.length, message)
    const fields: Record<string, unknown> = {}
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(object, key)
      demand(descriptor !== undefined && descriptor.enumerable && 'value' in descriptor && !('get' in descriptor) && !('set' in descriptor), message)
      fields[key] = descriptor.value as unknown
    }
    return fields
  } catch {
    throw new Error(message)
  }
}

export function cell(row: Readonly<Record<string, SQLOutputValue>>, key: string): SQLOutputValue {
  const value = row[key]
  demand(Object.hasOwn(row, key) && value !== undefined, 'invalid stored record')
  return value
}
