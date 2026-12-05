# R141 — the confined child's stdin, and the default-path `grep` false negative

**Date**: 2026-12-05 (trial R141, `vnext/a1-cut`)
**Subject**: `grep`/`glob` through the Member realm on the live trial host (`:3182`, `tests/homes/r141-team2`)
**Verdict**: DEFECT FOUND AND FIXED (source + tracked dist mirrors + two suites + live re-measurement)

## What the operator saw

On the live trial, the Officer member ran the pinned `grep` tool **without** a `path`:

```
grep {"pattern":"alpha5-edited"}                 -> No matches found          (FALSE NEGATIVE)
grep {"pattern":"alpha5-edited","path":"<ws>"}   -> Found 1 match  in.txt:1   (correct)
```

`in.txt` (13 B, `alpha5-edited`) was in the session workspace the whole time. The
Leader's own session answered the SAME pattern correctly, so the binary, the
pattern and the file were never in question.

## Root cause (measured, not inferred)

The pinned `@deepseek-ai/dsh-tool-fs-search` builds `rg --json --regexp=<p>` with
**no trailing `--`** when the model names no path, and declares
`stdio: { stdin: 'ignore' }`. ripgrep chooses between "search stdin" and "search
the workdir" from **fd 0**: a readable, non-tty, non-regular stdin means
SEARCH STDIN.

The Member realm's confined face reuses the launcher's streaming pipe for every
payload and implemented `stdin: 'ignore'` by *ending* that pipe (`handle.stdin.end()`).
An ended pipe is still a readable, non-tty, non-regular fd. So:

- operand-less `grep` -> rg searched the empty pipe -> exit 1 -> "No matches found";
- `grep` with an explicit path -> rg ignored stdin entirely -> real hits.

Direct measurement of the mechanism (no ripgrep involved):

```
readlink /proc/self/fd/0  with stdin:'ignore'  ->  /dev/null      (after the fix)
readlink /proc/self/fd/0  with stdin unset     ->  socket:[...]   (libuv pipe)
```

## Fix

1. `packages/runtime/sandbox-provider/provider.ts` — `SpawnRequest.stdin?: 'ignore' | 'pipe'`;
   the policy file gains `stdin: "ignore"` ONLY when asked (absence = the
   historical byte-identical policy, exactly the BL-42 `network` pattern).
2. `packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py` —
   `apply_stdin_policy(pol)` runs in the payload child BEFORE `restrict()` and
   before `close_all_except()`: it opens `/dev/null` and `dup2`s it onto fd 0
   (both arms: one-shot and streaming).
3. `packages/runtime/team-services/src/subprocess.ts` — the face forwards the
   caller's declaration (`spec.stdio.stdin === 'ignore'`), instead of pretending
   an ended pipe is an ignore.

## Discriminating tests (added, both were RED before the fix)

- `packages/runtime/test/a5sf-bl16-grep-realm.test.ts` **R8** — the REAL pinned
  `grep` tool, no `path`, real ripgrep, real launcher: asserts the request argv
  carries **no `--`** and that the tool returns `needle.txt` + the needle.
  Before the fix: `No matches found` (the live text, verbatim).
- `packages/runtime/test/a5sf-confined-subprocess.test.ts` **(ii-STDIN)** — raw
  provider, payload prints its own `readlink /proc/self/fd/0`:
  `stdin:'ignore'` must be `/dev/null`; the undeclared pipe must still deliver
  bytes (`READ:hello`, not `/dev/null`). This is the mechanism, independent of
  which binary is packaged.

Both suites are green with the fix; `a5sf-bl16-grep-realm.test.ts` 15/15,
`a5sf-confined-subprocess.test.ts` 39/39.

## Live re-measurement AFTER the fix (same instance, same member, same binary)

`leader-report-after-fix.vom.txt` (Leader's own report, verbatim):

```
A) grep pattern="alpha5-edited"  (no path) -> Found 1 match  in.txt  Line 1: alpha5-edited
B) glob pattern="*.txt"          (no path) -> in.txt, out.txt
C) grep pattern="alpha5-edited" path="/etc" -> Error: LANE_DENY: fs.read "/etc" is outside the binding's fs.read lane
```

`officer-grep-glob-facts.json` is the matching admission/execution record:
A and B are `allow`/`completed`, C is `deny`/`LANE_DENY` at locator `/etc`.

`leader-transcript-before.vom.txt` / `leader-transcript-turn.vom.txt` are the
same session before (false negative documented by the Leader) and during the
re-measurement.

## Why the fix is not a weakening

- The lane is unchanged: `/etc` is still refused by the same `LANE_DENY` fact.
- The flags (`--no-ignore-parent --no-ignore-vcs`) are unchanged; R6/R6m/R7/R7m
  still pass.
- `stdin:'pipe'` and `{ data }` still get a live pipe (negative control asserts
  a written byte reaches the payload).
- The policy file for every caller that never declares `ignore` is byte-identical
  (the key is added only when the caller asks).

## Still open (next round)

The Worker template in this trial declares an IO **ask** lane
(`write.ask: [<ws>/approvals]`). `compileExecutionProfile` refuses such a lane
(`PATH_LANE_UNSUPPORTED`, ADM-130: an ask is not an OS grant), so EVERY confined
spawn for that member dies at the top of `spawn()` and the upstream tool masks
it as `grep could not start its search command (ripgrep launch failed)`.
That is a separate defect class: correct refusal, invisible reason. See the
follow-up work on durable refusal visibility and on the corrected trial
blueprint.
