/**
 * Minimal Node surface declarations for the tools package.
 *
 * This package has NO dependencies and NO `@types/node`
 * (`packages/tools/package.json` declares none, and adding a dependency here
 * would change the published dependency graph of a shipped package for one
 * call site). The precedent is `packages/runtime/src/plugin/node-min.d.ts`:
 * the package declares the exact Node surfaces it uses structurally, so both
 * the typecheck and the build program accept the source. Nothing outside the
 * declared subset may be used.
 *
 * The ONE surface today is `createHash` from `node:crypto`, used by
 * `shellTaskFingerprint` (the one-shot approval digest: `sha256` over the
 * canonical execution tuple). Only the `update(string, encoding)` →
 * `digest('hex')` chain is declared — the shape the digest helper uses.
 */

declare module 'node:crypto' {
  /** The incremental hash object `createHash` returns (subset in use). */
  interface Hash {
    /**
     * Feed one chunk into the hash.
     * @param data - the chunk (a UTF-8 string at the call site).
     * @param encoding - the input encoding (only `'utf8'` is used).
     * @returns the same hash object, so `update().digest()` chains.
     */
    update(data: string, encoding: 'utf8'): Hash

    /**
     * Finish the hash and render the digest.
     * @param encoding - the output encoding (only `'hex'` is used).
     * @returns the lowercase hex digest.
     */
    digest(encoding: 'hex'): string
  }

  /**
   * Create an incremental hash. Node builtin `crypto.createHash`.
   * @param algorithm - the OpenSSL digest name (only `'sha256'` is used).
   * @returns a fresh hash object.
   */
  export function createHash(algorithm: 'sha256'): Hash
}
