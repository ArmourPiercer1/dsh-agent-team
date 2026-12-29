const __DSH_LINUX_BUNDLE__ = Object.freeze({ helper: new URL('./dsh-tool-guard', import.meta.url), sha256: "9c748cfd2a538b60e5e94bdbab111973dbabcb72a5790cb3905f38e92f8d1a9c", resolveRg: async () => (await import('@deepseek-ai/dsh-tool-fs-search')).resolveRgPath() })
import { basename, isAbsolute, join, resolve } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, ftruncateSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { types } from "node:util";
import { spawn } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
//#region packages/session-guard/src/routes.ts
function registerGuardRoutes(host, activation) {
	const limit = 256;
	const pending = /* @__PURE__ */ new Map();
	const records = /* @__PURE__ */ new Map();
	let pages = /* @__PURE__ */ new WeakMap();
	const attempt = (action, fallback) => {
		try {
			return action();
		} catch {
			return fallback;
		}
	};
	const message = (error) => error instanceof Error ? error.message : String(error);
	const send = (res, status, value) => {
		try {
			res.writeHead(status, {
				"content-type": "application/json",
				"cache-control": "no-store",
				"x-frame-options": "SAMEORIGIN"
			});
			res.end(JSON.stringify(value));
		} catch {}
	};
	const human = (peer) => {
		if (typeof peer !== "object" || peer === null) return false;
		const value = peer, hub = host.deviceHub;
		return value.principal?.kind === "owner" && value.interactions === "answer" && !!value.signal && value.signal.aborted === false && !!hub && attempt(() => !!hub.lookup(value) && hub.hasPresence(value), false);
	};
	const pageFor = (peer) => {
		let page = pages.get(peer);
		if (page === void 0) {
			page = Symbol();
			pages.set(peer, page);
		}
		return page;
	};
	const binding = (id) => {
		if (!id) return void 0;
		const agent = attempt(() => host.agents.get(id), void 0);
		if (!agent || agent.session.id !== id) return void 0;
		const cwd = agent.session.header?.cwd;
		if (typeof cwd !== "string" || !cwd) return void 0;
		const roots = attempt(() => host.workspaceRegistry?.list(), void 0);
		if (!Array.isArray(roots)) return void 0;
		let root;
		for (const raw of roots) {
			if (typeof raw !== "object" || raw === null) return void 0;
			const entry = raw, ids = entry.sessionIds, path = entry.path;
			if (!Array.isArray(ids) || !ids.every((value) => typeof value === "string" && value.length > 0)) return void 0;
			if (!ids.includes(id)) continue;
			if (root !== void 0 || typeof path !== "string" || !path) return void 0;
			root = path;
		}
		if (root === void 0 || root !== cwd) return void 0;
		if (attempt(() => host.agentPresets.presetForSession(agent.session), void 0) !== activation.id) return void 0;
		if (attempt(() => host.agentPresets.composedPreset(agent.ctx), void 0) !== activation.id) return void 0;
		return {
			agent,
			root
		};
	};
	const put = (map, id, value) => {
		map.delete(id);
		map.set(id, value);
		while (map.size > limit) {
			const oldest = map.keys().next().value;
			if (oldest === void 0) break;
			map.delete(oldest);
		}
	};
	const forget = (id) => {
		if (id) {
			pending.delete(id);
			records.delete(id);
		}
	};
	const cancel = (id) => {
		try {
			activation.cancel(id);
		} catch {}
	};
	const sync = (id, live) => {
		const record = records.get(id), ticket = pending.get(id);
		if (record && (record.agent !== live.agent || record.root !== live.root)) records.delete(id);
		if (ticket && (ticket.agent !== live.agent || ticket.root !== live.root)) pending.delete(id);
	};
	const remember = (id, live, patch) => {
		const prior = records.get(id);
		const record = {
			agent: live.agent,
			root: live.root,
			everTrusted: patch.everTrusted ?? prior?.everTrusted ?? false,
			digest: "digest" in patch ? patch.digest : prior?.digest,
			observation: "observation" in patch ? patch.observation : prior?.observation
		};
		put(records, id, record);
		return record;
	};
	const statusFor = async (id, live) => {
		sync(id, live);
		const prior = records.get(id);
		if (attempt(() => activation.owns(live.agent), false)) {
			try {
				await activation.ready?.(live.agent);
			} catch (error) {
				return {
					state: "paused",
					reason: message(error)
				};
			}
			pending.delete(id);
			remember(id, live, {
				everTrusted: true,
				observation: void 0
			});
			return { state: "trusted" };
		}
		if (prior?.observation === "needs-review" || prior?.observation === "changed") return { state: prior.observation };
		const ticket = pending.get(id);
		if (ticket) {
			const state = ticket.action === "reload" ? "changed" : "needs-review";
			remember(id, live, {
				everTrusted: ticket.action === "reload" ? true : prior?.everTrusted ?? false,
				observation: state
			});
			return { state };
		}
		let challenge;
		try {
			challenge = activation.begin(id);
		} catch (error) {
			pending.delete(id);
			remember(id, live, { observation: "paused" });
			return {
				state: "paused",
				reason: message(error)
			};
		}
		if (challenge === void 0) {
			try {
				await activation.ready?.(live.agent);
			} catch (error) {
				return {
					state: "paused",
					reason: message(error)
				};
			}
			remember(id, live, {
				everTrusted: true,
				observation: void 0
			});
			return { state: "trusted" };
		}
		const state = prior?.everTrusted === true ? "changed" : "needs-review";
		remember(id, live, { observation: state });
		return { state };
	};
	const previewFor = async (id, live, peer, res) => {
		sync(id, live);
		const prior = records.get(id);
		const active = prior?.everTrusted === true && attempt(() => activation.owns(live.agent), false);
		let challenge;
		try {
			challenge = prior?.everTrusted === true ? activation.reload(id) : activation.begin(id);
		} catch (error) {
			pending.delete(id);
			remember(id, live, { observation: "paused" });
			return send(res, 200, {
				id,
				outcome: "unavailable",
				reason: message(error)
			});
		}
		if (challenge === void 0) {
			try {
				await activation.ready?.(live.agent);
			} catch (error) {
				return send(res, 200, {
					id,
					outcome: "unavailable",
					reason: message(error)
				});
			}
			pending.delete(id);
			remember(id, live, {
				everTrusted: true,
				observation: void 0,
				...active ? {} : { digest: void 0 }
			});
			return send(res, 200, {
				id,
				outcome: "trusted"
			});
		}
		const action = prior?.everTrusted === true ? "reload" : "enable", previous = action === "reload" ? prior?.digest : void 0;
		put(pending, id, {
			peer,
			page: pageFor(peer),
			agent: live.agent,
			root: live.root,
			challenge,
			action
		});
		remember(id, live, { observation: action === "reload" ? "changed" : "needs-review" });
		return send(res, 200, {
			id,
			outcome: "preview",
			challenge: challenge.token,
			digest: challenge.digest,
			preview: challenge.preview,
			expires: challenge.expires,
			action,
			...previous === void 0 ? {} : { previous }
		});
	};
	const commitFor = async (form, id, live, peer, res) => {
		sync(id, live);
		const token = form.get("challenge"), action = form.get("action"), ticket = pending.get(id);
		if (!ticket || ticket.peer !== peer || ticket.page !== pageFor(peer) || ticket.agent !== live.agent || ticket.root !== live.root || ticket.challenge.token !== token) return send(res, 200, { outcome: "invalid" });
		pending.delete(id);
		const observation = ticket.action === "reload" ? "changed" : "needs-review";
		if (action === "cancel") {
			cancel(id);
			remember(id, live, { observation });
			return send(res, 200, { outcome: "cancelled" });
		}
		if (action !== ticket.action) {
			cancel(id);
			remember(id, live, { observation });
			return send(res, 200, { outcome: "invalid" });
		}
		if (Date.now() >= ticket.challenge.expires) {
			cancel(id);
			remember(id, live, { observation });
			return send(res, 200, { outcome: "expired" });
		}
		try {
			activation.accept(id, ticket.challenge);
			await activation.ready?.(live.agent);
		} catch (error) {
			const reason = message(error);
			const outcome = /changed/.test(reason) ? "changed" : /expired/.test(reason) ? "expired" : "invalid";
			remember(id, live, { observation });
			return send(res, 200, {
				outcome,
				reason
			});
		}
		const digest = ticket.challenge.digest;
		remember(id, live, {
			everTrusted: true,
			digest,
			observation: void 0
		});
		return send(res, 200, {
			outcome: ticket.action === "reload" ? "reloaded" : "enabled",
			digest
		});
	};
	host.effect(() => {
		const releases = [];
		const track = (value) => {
			if (typeof value === "function") releases.push(value);
		};
		const cleanup = () => {
			for (const release of releases.splice(0).reverse()) try {
				release();
			} catch {}
			pending.clear();
			records.clear();
			pages = /* @__PURE__ */ new WeakMap();
		};
		try {
			track(host.on("webserver/index-inject", (_rows, peer) => {
				if (typeof peer !== "object" || peer === null) return;
				const key = peer;
				pages.set(key, Symbol());
				for (const [id, ticket] of pending) if (ticket.peer === key) pending.delete(id);
			}));
			const route = (path, kind, navigation, handle) => {
				const keys = kind === "commit" ? "id,challenge,action" : "id";
				const reject = (res, status, id = "") => {
					send(res, status, kind === "status" ? {
						state: status >= 500 ? "paused" : "hidden",
						id
					} : kind === "preview" ? {
						id,
						outcome: "unavailable"
					} : { outcome: "invalid" });
				};
				track(host.webServer.register({
					kind: "exact",
					path,
					auth: "required",
					async handler(req, res, peer) {
						let id = "";
						try {
							if (!human(peer) || req.method !== "POST") return reject(res, 403);
							const origin = attempt(() => host.webServer.getOrigin(), void 0);
							if (!origin || req.headers.origin !== origin || req.headers["sec-fetch-site"] !== "same-origin" || navigation && (req.headers["sec-fetch-user"] !== "?1" || req.headers["sec-fetch-dest"] !== "iframe" || req.headers["sec-fetch-mode"] !== "navigate" || req.headers["content-type"] !== "application/x-www-form-urlencoded")) return reject(res, 403);
							let body = "";
							for await (const chunk of req) {
								body += typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
								if (body.length > 1024) return reject(res, 400);
							}
							const form = new URLSearchParams(body);
							if ([...form.keys()].join(",") !== keys) return reject(res, 400);
							id = form.get("id") ?? "";
							if (!human(peer) || res.destroyed === true) return reject(res, 403, id);
							await handle(form, id, peer, res);
						} catch {
							reject(res, 500, id);
						}
					}
				}));
			};
			route("/dsh-session-guard/status", "status", false, async (_form, id, _peer, res) => {
				const live = binding(id);
				if (!live) {
					forget(id);
					return send(res, 200, {
						state: "hidden",
						id
					});
				}
				return send(res, 200, {
					...await statusFor(id, live),
					id
				});
			});
			route("/dsh-session-guard/preview", "preview", false, (_form, id, peer, res) => {
				const live = binding(id);
				if (!live) {
					forget(id);
					return send(res, 403, {
						id,
						outcome: "unavailable"
					});
				}
				return previewFor(id, live, peer, res);
			});
			route("/dsh-session-guard/commit", "commit", true, (form, id, peer, res) => {
				const live = binding(id);
				if (!live) {
					forget(id);
					return send(res, 403, { outcome: "invalid" });
				}
				return commitFor(form, id, live, peer, res);
			});
		} catch (error) {
			cleanup();
			throw error;
		}
		return cleanup;
	});
}
//#endregion
//#region packages/policy/src/data.ts
function requireValue(condition, reason) {
	if (!condition) throw new TypeError(reason);
}
function fields(value, allowed, name) {
	requireValue(value !== null && typeof value === "object" && !Array.isArray(value), "invalid " + name);
	for (const key of Object.keys(value)) requireValue(allowed.includes(key), "unknown field in " + name + ": " + key);
}
function text$2(value, name) {
	requireValue(typeof value === "string" && value.length && value === value.trim() && !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value), "invalid " + name);
}
function copy(value, depth) {
	requireValue(depth < 16, "unexpected nesting");
	if (value === null || [
		"number",
		"string",
		"boolean"
	].includes(typeof value)) return value;
	requireValue(typeof value === "object", "expected plain data");
	const array = Array.isArray(value);
	const proto = Object.getPrototypeOf(value);
	requireValue(array ? proto === Array.prototype : proto === Object.prototype || proto === null, "non-plain input");
	const keys = Reflect.ownKeys(value);
	const entries = [];
	for (const key of keys) {
		if (array && key === "length") continue;
		const desc = Object.getOwnPropertyDescriptor(value, key);
		requireValue(typeof key === "string" && desc?.enumerable && "value" in desc, "unexpected property");
		requireValue(!array || key === String(entries.length), "sparse array or extra field");
		entries.push([key, copy(desc.value, depth + 1)]);
	}
	if (!array) return Object.fromEntries(entries);
	requireValue(entries.length === value.length, "sparse array");
	return entries.map(([, item]) => item);
}
function data(value) {
	return copy(value, 0);
}
function freeze(value) {
	if (value && typeof value === "object" && !Object.isFrozen(value)) {
		for (const child of Object.values(value)) freeze(child);
		Object.freeze(value);
	}
	return value;
}
function compare(a, b) {
	return a < b ? -1 : a > b ? 1 : 0;
}
//#endregion
//#region packages/policy/src/resources.ts
function validate(path) {
	text$2(path, "path");
	if (path === "/") return;
	requireValue(!path.includes("\\") && !path.includes("@WORKSPACE@") && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path), "expected a POSIX path");
	for (const segment of (path.startsWith("/") ? path.slice(1) : path).split("/")) requireValue(segment && segment !== "." && segment !== ".." && segment.trim() === segment, "ambiguous path segment");
}
function canonicalPath(input, workspace) {
	validate(workspace);
	requireValue(workspace.startsWith("/"), "workspace must be absolute");
	if (input === ".") return workspace;
	validate(input);
	return input.startsWith("/") ? input : (workspace === "/" ? "" : workspace) + "/" + input;
}
function containsCanonical(parent, path) {
	return parent === path || path.startsWith(parent === "/" ? "/" : parent + "/");
}
function coversPath(parent, path) {
	validate(parent);
	validate(path);
	requireValue(parent.startsWith("/") && path.startsWith("/"), "expected canonical absolute paths");
	return containsCanonical(parent, path);
}
function compilePaths(rule, workspace) {
	canonicalPath(".", workspace);
	const record = data(rule);
	fields(record, [
		"deny",
		"ask",
		"allow",
		"default"
	], "path rule");
	const fallback = record.default === void 0 ? "deny" : record.default;
	requireValue(fallback === "deny" || fallback === "ask", "invalid default verdict");
	const list = (values = []) => {
		requireValue(Array.isArray(values), "expected path list");
		const paths = values.map((path) => canonicalPath(path, workspace));
		requireValue(new Set(paths).size === paths.length, "duplicate path");
		return paths.sort();
	};
	return freeze({
		allow: list(record.allow),
		ask: list(record.ask),
		deny: list(record.deny),
		default: fallback
	});
}
function tracePath(rule, resource, contains = containsCanonical) {
	for (const verdict of [
		"deny",
		"ask",
		"allow"
	]) {
		const root = rule[verdict].findLast((path) => contains(path, resource));
		if (root) return {
			verdict,
			root
		};
	}
	return {
		verdict: rule.default,
		root: "default"
	};
}
//#endregion
//#region packages/policy/src/layers.ts
const rank = {
	deny: 0,
	ask: 1,
	allow: 2
};
function strictest(matches) {
	return matches.reduce((a, b) => rank[a.verdict] <= rank[b.verdict] ? a : b);
}
function layers(tool, action) {
	return [Object.hasOwn(tool.instance, action) ? {
		source: "instance",
		rules: tool.instance
	} : {
		source: "template",
		rules: tool.template
	}, ...tool.hard];
}
function match(rules, effect, target, source) {
	if (effect === "read" || effect === "write") {
		const rule = rules[effect];
		if (rule) return {
			source,
			effect,
			...tracePath(rule, target)
		};
	} else if (rules[effect]) return {
		source,
		effect,
		verdict: rules[effect]
	};
	return {
		source,
		effect,
		verdict: "deny",
		root: "omitted"
	};
}
function evaluate(tool, action, target) {
	return layers(tool, action).map(({ source, rules }) => match(rules, action, target, source));
}
function boundaries(tool, action) {
	if (action !== "read" && action !== "write") return [""];
	const roots = /* @__PURE__ */ new Set(["/"]);
	for (const { rules } of layers(tool, action)) {
		const rule = rules[action];
		if (rule) for (const path of [
			...rule.allow,
			...rule.ask,
			...rule.deny
		]) roots.add(path);
	}
	return [...roots].sort();
}
function checkReplacements(tool) {
	for (const action of Object.keys(tool.instance)) for (const root of boundaries(tool, action)) {
		const proposed = match(tool.instance, action, root, "instance");
		for (const limit of tool.hard) {
			const ceiling = match(limit.rules, action, root, limit.source);
			if (rank[proposed.verdict] > rank[ceiling.verdict]) throw new TypeError("instance " + action + " exceeds " + limit.source + (root ? " at " + root : ""));
		}
	}
}
function grants(tool, action) {
	if (!tool.capability.effects.includes(action)) return [];
	const changes = [];
	for (const root of boundaries(tool, action)) {
		const verdict = strictest(evaluate(tool, action, root)).verdict;
		const parent = changes.findLast((change) => coversPath(change.root, root));
		if (parent?.verdict === verdict) continue;
		if (parent?.verdict === "allow") parent.except.push(root);
		changes.push({
			root,
			verdict,
			except: []
		});
	}
	return changes.filter((change) => change.verdict === "allow").map(({ root, except }) => ({
		root,
		except
	}));
}
//#endregion
//#region packages/policy/src/compile.ts
const actions = [
	"read",
	"write",
	"execute",
	"web"
];
function toolId(key) {
	fields(key, [
		"source",
		"owner",
		"name"
	], "tool key");
	text$2(key.source, "tool source");
	text$2(key.owner, "tool owner");
	text$2(key.name, "tool name");
	return JSON.stringify([
		key.source,
		key.owner,
		key.name
	]);
}
function contextId(ctx) {
	fields(ctx, [
		"subject",
		"workspace",
		"revision"
	], "context");
	canonicalPath(".", ctx.workspace);
	const s = ctx.subject;
	const allowed = [
		"host",
		"session",
		"product",
		"generation"
	];
	if (s?.product === "team") {
		allowed.push("teamRoot", "role");
		text$2(s.teamRoot, "team root");
		requireValue(s.role === "leader" || s.role === "member", "missing Team role");
		if (s.role === "member") {
			allowed.push("member");
			text$2(s.member, "member identity");
		}
	} else requireValue(s?.product === "guard", "unknown product");
	fields(s, allowed, "subject");
	text$2(s.host, "host");
	text$2(s.session, "session");
	for (const version of [s.generation, ctx.revision]) requireValue(Number.isSafeInteger(version) && version >= 0, "invalid generation or revision");
	return JSON.stringify([
		ctx.workspace,
		ctx.revision,
		s.host,
		s.session,
		s.product,
		s.generation,
		...s.product === "team" ? [
			s.teamRoot,
			s.role,
			s.role === "member" ? s.member : null
		] : []
	]);
}
function capability(raw, workspace) {
	fields(raw, [
		"key",
		"service",
		"executor",
		"effects",
		"runtime"
	], "capability");
	toolId(raw.key);
	text$2(raw.service, "service");
	const { executor, effects } = raw;
	requireValue(Array.isArray(effects) && effects.length && new Set(effects).size === effects.length, "invalid effects");
	const process = executor === "process" || executor === "terminal";
	const supported = process ? [
		"read",
		"write",
		"execute"
	] : executor === "fs" ? ["read", "write"] : executor === "web" ? ["web"] : [];
	requireValue(effects.every((effect) => supported.includes(effect)), "unknown executor or unsupported effect");
	const sorted = effects.toSorted();
	if (!process) {
		requireValue(raw.runtime === void 0, "unexpected runtime files");
		return {
			...raw,
			effects: sorted
		};
	}
	requireValue(effects.includes("execute") && raw.runtime, "process requires execution and runtime declarations");
	fields(raw.runtime, ["read", "write"], "runtime");
	const paths = (input) => {
		requireValue(Array.isArray(input), "expected explicit runtime files");
		const list = input.map((path) => canonicalPath(path, workspace)).sort();
		requireValue(!list.includes("/") && list.length === new Set(list).size, "invalid runtime roots");
		return list;
	};
	return {
		...raw,
		effects: sorted,
		runtime: {
			read: paths(raw.runtime.read),
			write: paths(raw.runtime.write)
		}
	};
}
function rules$1(raw, context, replacing = false) {
	fields(raw, actions, "rule");
	const normalized = {};
	for (const action of actions) {
		const value = raw?.[action];
		if (value === void 0 || replacing && value === null) continue;
		if (action === "read" || action === "write") {
			requireValue(value && typeof value === "object", "invalid " + action + " rule");
			const rule = compilePaths(value, context.workspace);
			requireValue(context.subject.product === "team" || !rule.ask.length && rule.default !== "ask", "ask not supported for ordinary " + action);
			normalized[action] = rule;
		} else {
			requireValue(value === "allow" || value === "ask" || value === "deny", "invalid " + action + " switch");
			requireValue(context.subject.product === "team" || value !== "ask", "ask not supported for ordinary " + action);
			normalized[action] = value;
		}
	}
	return normalized;
}
function bind(raw, registry, context) {
	fields(raw, [
		"key",
		"template",
		"instance",
		"hard"
	], "tool policy");
	const id = toolId(raw.key);
	const capability = registry.get(id);
	requireValue(capability && registry.delete(id), "unknown or duplicate tool binding");
	requireValue(Array.isArray(raw.hard) && raw.hard.length, "missing hard limits");
	const sources = /* @__PURE__ */ new Set(["template", "instance"]);
	const hard = raw.hard.map((limit) => {
		fields(limit, ["source", "rules"], "limit");
		text$2(limit.source, "limit source");
		requireValue(!sources.has(limit.source), "ambiguous rule source");
		sources.add(limit.source);
		return {
			source: limit.source,
			rules: rules$1(limit.rules, context)
		};
	}).sort((a, b) => compare(a.source, b.source));
	const template = rules$1(raw.template, context);
	const instance = raw.instance === void 0 ? {} : rules$1(raw.instance, context, true);
	for (const key of [...Object.keys(template), ...Object.keys(instance)]) requireValue(capability.effects.includes(key), "unsupported " + key + " for bound tool");
	const tool = {
		capability,
		hard,
		template,
		instance
	};
	checkReplacements(tool);
	return {
		...tool,
		read: grants(tool, "read"),
		write: grants(tool, "write")
	};
}
var Snapshot = class {
	context;
	backend;
	tools;
	digest;
	#compiled = true;
	static valid(snapshot) {
		return !!snapshot && typeof snapshot === "object" && #compiled in snapshot;
	}
	constructor(input) {
		fields(input, [
			"context",
			"backend",
			"tools",
			"capabilities"
		], "policy input");
		contextId(input.context);
		this.context = input.context;
		requireValue(input.backend === "landlock" || input.backend === "bwrap", "unknown backend");
		this.backend = input.backend;
		requireValue(Array.isArray(input.capabilities) && Array.isArray(input.tools), "missing registry or tools");
		const registry = /* @__PURE__ */ new Map();
		for (const item of input.capabilities) {
			const entry = capability(item, input.context.workspace);
			const key = toolId(entry.key);
			requireValue(!registry.has(key), "duplicate capability");
			registry.set(key, entry);
		}
		const entries = [...registry.entries()].sort(([a], [b]) => compare(a, b));
		this.tools = input.tools.map((tool) => bind(tool, registry, this.context)).sort((a, b) => compare(toolId(a.capability.key), toolId(b.capability.key)));
		if (this.context.subject.product === "guard") requireValue(new Set(this.tools.map((tool) => tool.capability.key.name)).size === this.tools.length, "ambiguous ordinary tool name");
		const payload = [
			this.context,
			this.backend,
			entries,
			this.tools
		];
		const normalized = JSON.stringify(payload, (_, value) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value);
		this.digest = createHash("sha256").update(normalized).digest("hex");
		freeze(this);
	}
};
function compilePolicy(input) {
	try {
		return {
			ok: true,
			value: new Snapshot(data(input))
		};
	} catch (error) {
		return {
			ok: false,
			code: "INVALID_POLICY",
			reason: error instanceof TypeError ? error.message : "invalid policy data"
		};
	}
}
//#endregion
//#region packages/policy/src/decide.ts
function resolve$2(snapshot, binding) {
	requireValue(Snapshot.valid(snapshot), "unverified policy snapshot");
	requireValue(contextId(binding.context) === contextId(snapshot.context), "stale or foreign policy context");
	const key = toolId(binding.key);
	const found = snapshot.tools.find((tool) => toolId(tool.capability.key) === key);
	requireValue(found, "tool is not bound to this subject");
	return found;
}
function explain(hit) {
	return hit.source + " " + hit.effect + " " + hit.verdict + (hit.root ? " at " + hit.root : "");
}
function decide(snapshot, operation) {
	try {
		const request = data(operation);
		fields(request, [
			"context",
			"key",
			"effects"
		], "operation");
		const tool = resolve$2(snapshot, request);
		requireValue(Array.isArray(request.effects) && request.effects.length, "missing effects");
		const seen = /* @__PURE__ */ new Set();
		const matches = [];
		for (const item of request.effects) {
			const action = item?.effect;
			const path = action === "read" || action === "write";
			fields(item, path ? ["effect", "target"] : ["effect"], "effect");
			requireValue(tool.capability.effects.includes(action), "unsupported effect");
			const target = path ? canonicalPath(item.target, snapshot.context.workspace) : "";
			const id = JSON.stringify([action, target]);
			requireValue(!seen.has(id), "duplicate effect");
			seen.add(id);
			matches.push(...evaluate(tool, action, target));
		}
		const hit = strictest(matches);
		return freeze({
			verdict: hit.verdict,
			reason: explain(hit),
			matches
		});
	} catch (error) {
		return {
			verdict: "deny",
			reason: error instanceof TypeError ? error.message : "invalid operation",
			matches: []
		};
	}
}
function launchRequirements(snapshot, input) {
	try {
		const binding = data(input);
		fields(binding, ["context", "key"], "launch binding");
		const tool = resolve$2(snapshot, binding);
		const { executor, service, runtime, key } = tool.capability;
		requireValue((executor === "terminal" || executor === "process") && runtime, "not a process tool");
		const hit = strictest(evaluate(tool, "execute", ""));
		requireValue(hit.verdict === "allow", explain(hit));
		return {
			ok: true,
			value: freeze({
				context: snapshot.context,
				key,
				digest: snapshot.digest,
				backend: snapshot.backend,
				executor,
				service,
				read: tool.read,
				write: tool.write,
				runtime
			})
		};
	} catch (error) {
		return {
			ok: false,
			code: "LAUNCH_DENIED",
			reason: error instanceof TypeError ? error.message : "invalid launch"
		};
	}
}
//#endregion
//#region packages/dsh-adapter/src/file-changes.ts
function reject$1() {
	throw new Error("managed file change refused");
}
function record$3(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
function mutationsFor(binding) {
	const names = [];
	for (const { capability } of binding.snapshot.tools) {
		const { name, owner, source } = capability.key;
		if (name !== "edit" && name !== "write") continue;
		if (owner !== binding.key.owner || source !== binding.key.source || capability.executor !== "fs" || capability.service !== binding.service || names.includes(name) || !capability.effects.includes("write") || name === "edit" && !capability.effects.includes("read")) reject$1();
		names.push(name);
	}
	return names;
}
function applyEdit(text, edit) {
	if (!record$3(edit) || typeof edit.oldString !== "string" || typeof edit.newString !== "string" || typeof edit.replaceAll !== "boolean") reject$1();
	const before = text.replaceAll("\r\n", "\n");
	const old = edit.oldString.replaceAll("\r\n", "\n"), next = edit.newString.replaceAll("\r\n", "\n");
	if (!old || old === next || !before.includes(old)) reject$1();
	const parts = before.split(old);
	if (!edit.replaceAll && parts.length !== 2) reject$1();
	if (before.length + (parts.length - 1) * (next.length - old.length) > 1048576) reject$1();
	const after = parts.join(next);
	return {
		before,
		after,
		content: text.includes("\r\n") && !text.replaceAll("\r\n", "").includes("\n") ? after.replaceAll("\n", "\r\n") : after
	};
}
function resultVersion(result) {
	if (result.ok) return result.version;
	if (result.effect) throw new Error(result.effect === "applied" ? "file changed but confirmation failed" : "file state unknown; verify before retrying");
	return reject$1();
}
function fileChanges(fs, current) {
	const requests = /* @__PURE__ */ new WeakMap();
	async function resolve(path, options) {
		const { name, token, binding } = current();
		if (options.cwd !== binding.context.workspace || options.signal?.aborted) reject$1();
		const expected = canonicalPath(path, options.cwd);
		const target = await fs.resolve(path, options);
		if (!record$3(target) || current().token !== token || options.signal?.aborted || fs.processPath(target) !== expected) reject$1();
		requests.set(target, {
			name,
			path: expected,
			token
		});
		return target;
	}
	function take(target, name, signal) {
		const { token, call, session, key, service, external, binding } = current();
		if (!record$3(target)) reject$1();
		const request = requests.get(target);
		if (!request || request.name !== name && !external || request.token !== token || signal?.aborted || fs.processPath(target) !== request.path) reject$1();
		requests.delete(target);
		const { context, snapshot } = binding;
		const path = request.path;
		if (decide(snapshot, {
			context,
			key,
			effects: [{
				effect: "write",
				target: path
			}]
		}).verdict !== "allow") reject$1();
		const fields = () => ({
			context,
			key,
			service,
			callId: call(),
			deadline: Date.now() + 3e4,
			target: path
		});
		return {
			fields,
			session,
			token
		};
	}
	async function writeText(target, content, intent, signal, sandbox) {
		if (sandbox !== void 0 || typeof content !== "string") reject$1();
		const { fields, token, session } = take(target, "write", signal);
		let expectedVersion;
		let mode;
		if (intent === void 0) mode = await fs.stat(target, signal) === void 0 ? "create" : "overwrite";
		else if (record$3(intent) && intent.kind === "createIfAbsent") mode = "create";
		else if (record$3(intent) && intent.kind === "replaceIfVersion" && typeof intent.version === "string") {
			mode = "overwrite";
			expectedVersion = intent.version;
		} else reject$1();
		if (current().token !== token || signal?.aborted) reject$1();
		return {
			version: resultVersion(session.publishVersioned({
				...fields(),
				content,
				mode,
				...expectedVersion !== void 0 ? { expectedVersion } : {}
			})),
			operation: mode === "create" ? "create" : "update",
			before: null,
			after: content.replaceAll("\r\n", "\n")
		};
	}
	async function editText(target, edit, expected, signal, sandbox) {
		if (sandbox !== void 0) reject$1();
		const { fields, token, session } = take(target, "edit", signal);
		const prior = session.readVersioned(fields());
		if (!prior.ok || expected !== void 0 && (!record$3(expected) || expected.version !== prior.version)) reject$1();
		const { before, after, content } = applyEdit(prior.value, edit);
		if (current().token !== token || signal?.aborted) reject$1();
		return {
			version: resultVersion(session.publishVersioned({
				...fields(),
				content,
				mode: "overwrite",
				expectedVersion: prior.version
			})),
			before,
			after
		};
	}
	return {
		resolve,
		writeText,
		editText
	};
}
//#endregion
//#region packages/dsh-adapter/src/team-tools.ts
function teamTools(host, agent, product) {
	let outside;
	function accepts(name, definition) {
		return outside !== void 0 && typeof definition === "object" && definition !== null && name.startsWith("mcp__") && host.tools.get(name, agent) === definition && outside.owns(agent, name, definition);
	}
	const definitions = /* @__PURE__ */ new Map();
	const stops = [];
	const release = async () => {
		outside = void 0;
		definitions.clear();
		const pending = stops.splice(0).reverse().map(async (stop) => {
			await stop();
		});
		const failures = (await Promise.allSettled(pending)).flatMap((r) => r.status === "rejected" ? [r.reason] : []);
		if (failures.length) throw new AggregateError(failures, "Team tools could not be removed");
	};
	function install(tools, external) {
		if (external !== void 0) {
			if (product !== "team" || typeof external.owns !== "function" || typeof external.release !== "function") throw new Error("invalid external registration");
			outside = external;
			stops.push(() => external.release());
		}
		if (tools === void 0) return;
		if (product !== "team" || !Array.isArray(tools)) throw new Error("unexpected Team registration");
		const catalog = agent.ctx.tools;
		for (const tool of tools) {
			const name = Object.getOwnPropertyDescriptor(tool, "name")?.value;
			if (typeof name !== "string" || !/^(?:team_[a-z][a-z0-9_]*|wait_agent)$/.test(name) || definitions.has(name) || host.tools.get(name, agent) != null) throw new Error("invalid Team tool");
			const stop = catalog.register(tool);
			if (typeof stop !== "function") {
				const error = /* @__PURE__ */ new Error("missing Team tool disposer");
				stops.push(() => {
					throw error;
				});
				throw error;
			}
			stops.push(stop);
			if (host.tools.get(name, agent) !== tool) throw new Error("unverified Team tool");
			definitions.set(name, tool);
		}
	}
	return {
		definitions,
		install,
		accepts,
		release
	};
}
//#endregion
//#region packages/execution/src/fs.ts
const MAX_BYTES = 1048576;
const FAILURE = "bound file read failed";
const PUBLISH_FAILURE = "bound file publish failed";
const PUBLISH_UNCERTAIN = "bound file publish failed; target state is uncertain";
const PUBLISH_CHANGED = "bound file publish failed after target changed";
const WRITE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_NOCTTY;
const OVERWRITE_FLAGS = constants.O_WRONLY | constants.O_NONBLOCK | constants.O_NOCTTY;
const DIR_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK | constants.O_NOCTTY;
const FILE_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY;
var PublishFailure = class extends Error {
	effect;
	constructor(effect = "none") {
		super(effect === "none" ? PUBLISH_FAILURE : effect === "applied" ? PUBLISH_CHANGED : PUBLISH_UNCERTAIN);
		this.name = "PublishFailure";
		this.effect = effect;
	}
};
function fail$2() {
	throw new Error(FAILURE);
}
function closeSafe(fd) {
	if (fd !== void 0) try {
		closeSync(fd);
	} catch {}
}
const inspectFd = (fd) => fstatSync(fd, { bigint: true });
const inspectPath = (path) => lstatSync(path, { bigint: true });
const same = (a, b) => a.dev === b.dev && a.ino === b.ino && a.mode === b.mode;
const sameObject = (a, b) => a.dev === b.dev && a.ino === b.ino;
const sameSnapshot = (a, b) => same(a, b) && a.nlink === b.nlink && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
const bounded = (stat) => stat.size >= 0n && stat.size <= BigInt(MAX_BYTES);
const regular = (stat) => stat.isFile() && bounded(stat);
const valid = (stat, directory) => directory ? stat.isDirectory() : regular(stat) && stat.nlink === 1n;
function versionOf(stat) {
	return createHash("sha256").update(`${stat.dev}\0${stat.ino}\0${stat.mode}\0${stat.nlink}\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}`).digest("hex");
}
function parse(path) {
	if (typeof path !== "string" || path.length < 2 || path.length > 4096 || path[0] !== "/" || path.includes("\0") || path.includes("\\") || path.includes("@WORKSPACE@") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) fail$2();
	const parts = path.slice(1).split("/");
	if (parts.some((part) => !part || part === "." || part === ".." || part.trim() !== part)) fail$2();
	return parts;
}
const at = (parent, name) => `/proc/self/fd/${parent}/${name}`;
function openRegular(path, expected, flags) {
	if (process.platform !== "linux" || process.arch !== "x64") fail$2();
	const handle = openSync(path, 2097152 | constants.O_NOFOLLOW);
	try {
		const pinned = inspectFd(handle);
		if (!valid(pinned, false) || !sameSnapshot(expected, pinned)) fail$2();
		return openSync(`/proc/self/fd/${handle}`, flags);
	} finally {
		closeSafe(handle);
	}
}
function checkedOpen(path, directory) {
	const before = inspectPath(path);
	if (!valid(before, directory)) fail$2();
	const fd = directory ? openSync(path, DIR_FLAGS) : openRegular(path, before, FILE_FLAGS);
	try {
		const after = inspectFd(fd), entry = inspectPath(path);
		if (!valid(after, directory) || !valid(entry, directory) || !same(before, after) || !same(after, entry)) fail$2();
		return {
			fd,
			stat: after
		};
	} catch (error) {
		closeSafe(fd);
		throw error;
	}
}
function openChain(names) {
	let current = checkedOpen("/", true);
	const identities = [current.stat];
	try {
		for (const name of names) {
			const parent = current.fd;
			current = checkedOpen(at(parent, name), true);
			closeSync(parent);
			identities.push(current.stat);
		}
		return {
			fd: current.fd,
			identities
		};
	} catch (error) {
		closeSafe(current.fd);
		throw error;
	}
}
function openPublishParents(names, validate, validateParent) {
	let current = checkedOpen("/", true);
	const identities = [current.stat];
	let prefix = "";
	try {
		for (const name of names) {
			const parent = current.fd;
			prefix += "/" + name;
			let missing = false;
			try {
				inspectPath(at(parent, name));
			} catch (error) {
				if (errno(error) === "ENOENT") missing = true;
				else fail$2();
			}
			if (missing) {
				guard(validate);
				if (validateParent?.(prefix) !== true) fail$2();
				try {
					mkdirSync(at(parent, name), { mode: 493 });
				} catch (error) {
					if (errno(error) !== "EEXIST") fail$2();
				}
				guard(validate);
			}
			current = checkedOpen(at(parent, name), true);
			closeSync(parent);
			identities.push(current.stat);
		}
		return {
			fd: current.fd,
			identities
		};
	} catch (error) {
		closeSafe(current.fd);
		throw error;
	}
}
function sameIdentities(expected, actual) {
	return expected.length === actual.length && expected.every((item, index) => {
		const other = actual[index];
		return other !== void 0 && same(item, other);
	});
}
function verifyChain(names, expected, name, file) {
	const again = openChain(names);
	try {
		if (!sameIdentities(expected, again.identities)) fail$2();
		const entry = inspectPath(at(again.fd, name));
		if (!valid(entry, false) || !same(entry, file)) fail$2();
	} finally {
		closeSync(again.fd);
	}
}
function errno(error) {
	return error !== null && typeof error === "object" ? error.code : void 0;
}
function guard(validate) {
	if (validate() !== true) fail$2();
}
function verifyParents(names, expected) {
	const again = openChain(names);
	try {
		if (!sameIdentities(expected, again.identities)) fail$2();
	} finally {
		closeSafe(again.fd);
	}
}
const entryAt = (fd, name) => inspectPath(at(fd, name));
function absent(fd, name) {
	try {
		entryAt(fd, name);
	} catch (error) {
		if (errno(error) === "ENOENT") return;
	}
	fail$2();
}
function createTemp(fd, target, validate) {
	for (let attempt = 0; attempt < 16; attempt += 1) {
		const name = `.dsh-publish-${randomBytes(16).toString("hex")}`, path = at(fd, name);
		if (name === target) continue;
		guard(validate);
		let fileFd;
		try {
			fileFd = openSync(path, WRITE_FLAGS, 384);
		} catch (error) {
			if (errno(error) === "EEXIST") continue;
			fail$2();
		}
		try {
			const stat = inspectFd(fileFd), entry = entryAt(fd, name);
			if (!valid(stat, false) || stat.size !== 0n || !valid(entry, false) || !same(entry, stat)) fail$2();
			return {
				fd: fileFd,
				path,
				name,
				stat
			};
		} catch (error) {
			try {
				const owned = inspectFd(fileFd), entry = entryAt(fd, name);
				if (entry.isFile() && entry.nlink === 1n && sameObject(entry, owned)) unlinkSync(path);
			} catch {}
			closeSafe(fileFd);
			throw error;
		}
	}
	return fail$2();
}
function discardTemp(temp) {
	try {
		const entry = inspectPath(temp.path);
		if (entry.isFile() && entry.nlink === 1n && sameObject(entry, temp.stat)) unlinkSync(temp.path);
	} catch {}
}
function retireTemp(temp) {
	const entry = inspectPath(temp.path);
	if (!entry.isFile() || entry.nlink !== 2n || !sameObject(entry, temp.stat)) fail$2();
	unlinkSync(temp.path);
}
function readExact(fd, output) {
	let offset = 0;
	while (offset < output.length) {
		const remaining = output.length - offset;
		const count = readSync(fd, output, offset, remaining, offset);
		if (!Number.isSafeInteger(count) || count <= 0 || count > remaining) fail$2();
		offset += count;
	}
}
function verifyStaged(fd, path, identity, data, observed) {
	const file = inspectFd(fd), entry = inspectPath(path);
	if (!valid(file, false) || !valid(entry, false) || !same(file, identity) || !same(entry, identity)) fail$2();
	if (!sameSnapshot(file, entry) || file.size !== BigInt(data.length)) fail$2();
	const reader = openRegular(path, file, FILE_FLAGS);
	try {
		const opened = inspectFd(reader);
		if (!valid(opened, false) || !sameSnapshot(file, opened)) fail$2();
		readExact(reader, observed);
		const after = inspectFd(fd), current = inspectPath(path);
		if (!observed.equals(data)) fail$2();
		if (!valid(after, false) || !valid(current, false) || !sameSnapshot(file, after) || !sameSnapshot(file, current)) fail$2();
		return after;
	} finally {
		closeSync(reader);
	}
}
function publishNewFile(path, data, validate, validateParent) {
	let parentFd, tempFd, temp, published = false, confirmed = false;
	let finalVersion;
	try {
		const parts = parse(path), name = parts[parts.length - 1];
		if (!name) fail$2();
		const parents = parts.slice(0, -1), chain = openPublishParents(parents, validate, validateParent), parent = chain.fd;
		parentFd = parent;
		guard(validate);
		absent(parent, name);
		verifyParents(parents, chain.identities);
		const active = createTemp(parent, name, () => {
			guard(validate);
			verifyParents(parents, chain.identities);
			return true;
		});
		temp = active;
		tempFd = active.fd;
		let offset = 0;
		while (offset < data.length) {
			guard(validate);
			verifyChain(parents, chain.identities, active.name, active.stat);
			const count = writeSync(active.fd, data, offset, data.length - offset, null);
			if (!Number.isSafeInteger(count) || count <= 0) fail$2();
			offset += count;
		}
		guard(validate);
		const observed = Buffer.allocUnsafe(data.length);
		const staged = () => {
			verifyStaged(active.fd, active.path, active.stat, data, observed);
		};
		staged();
		fsyncSync(active.fd);
		guard(validate);
		verifyParents(parents, chain.identities);
		staged();
		absent(parent, name);
		linkSync(active.path, at(parent, name));
		published = true;
		retireTemp(active);
		temp = void 0;
		fsyncSync(parent);
		verifyParents(parents, chain.identities);
		finalVersion = versionOf(verifyStaged(active.fd, at(parent, name), active.stat, data, observed));
		confirmed = true;
	} catch {} finally {
		if (temp !== void 0 && parentFd !== void 0) {
			if (published) try {
				retireTemp(temp);
			} catch {}
			else discardTemp(temp);
		}
		if (tempFd !== void 0) closeSafe(tempFd);
		if (parentFd !== void 0) closeSafe(parentFd);
	}
	if (!confirmed || finalVersion === void 0) throw new PublishFailure(published ? "applied" : "none");
	return finalVersion;
}
function publishExistingFile(path, data, validate, expectedVersion) {
	let parentFd, fileFd;
	let attempted = false, changed = false, failed = false;
	let finalVersion;
	try {
		const parts = parse(path), name = parts[parts.length - 1];
		if (!name) fail$2();
		const parents = parts.slice(0, -1), chain = openChain(parents), parent = chain.fd;
		parentFd = parent;
		const before = entryAt(parent, name);
		if (!valid(before, false)) fail$2();
		verifyParents(parents, chain.identities);
		const checked = entryAt(parent, name);
		if (!valid(checked, false) || !sameSnapshot(before, checked)) fail$2();
		guard(validate);
		const immediate = entryAt(parent, name);
		if (!valid(immediate, false) || !sameSnapshot(checked, immediate)) fail$2();
		const openedFd = openRegular(at(parent, name), immediate, OVERWRITE_FLAGS);
		fileFd = openedFd;
		const opened = inspectFd(openedFd), entry = entryAt(parent, name);
		if (!valid(opened, false) || !valid(entry, false) || !sameSnapshot(before, opened) || !sameSnapshot(before, entry) || !sameSnapshot(opened, entry)) fail$2();
		let targetSize = opened.size;
		let snapshot = opened;
		const observe = () => {
			const file = inspectFd(openedFd), current = entryAt(parent, name);
			if (!valid(file, false) || !valid(current, false) || !sameObject(file, opened) || !sameObject(current, opened) || !sameObject(file, current) || file.size !== targetSize || current.size !== targetSize) fail$2();
			if (!sameSnapshot(file, current)) fail$2();
			return file;
		};
		if (expectedVersion !== void 0 && versionOf(observe()) !== expectedVersion) fail$2();
		const checkpoint = () => {
			guard(validate);
			verifyParents(parents, chain.identities);
			const current = observe();
			if (!sameSnapshot(current, snapshot)) fail$2();
			return current;
		};
		let offset = 0;
		while (offset < data.length) {
			checkpoint();
			const remaining = data.length - offset;
			attempted = true;
			const count = writeSync(openedFd, data, offset, remaining, offset);
			if (count > 0) changed = true;
			if (!Number.isSafeInteger(count) || count <= 0 || count > remaining) fail$2();
			offset += count;
			targetSize = BigInt(Math.max(Number(opened.size), offset));
			snapshot = observe();
		}
		if (targetSize !== BigInt(data.length)) {
			checkpoint();
			attempted = true;
			ftruncateSync(openedFd, data.length);
			changed = true;
			targetSize = BigInt(data.length);
			snapshot = observe();
		}
		fsyncSync(openedFd);
		finalVersion = versionOf(checkpoint());
	} catch {
		failed = true;
	}
	const effect = changed ? "applied" : attempted ? "possible" : "none";
	let closeFailed = false;
	if (fileFd !== void 0) try {
		closeSync(fileFd);
	} catch {
		closeFailed = true;
	}
	if (parentFd !== void 0) try {
		closeSync(parentFd);
	} catch {}
	if (failed || closeFailed || finalVersion === void 0) throw new PublishFailure(effect);
	return finalVersion;
}
function publishBound(path, content, mode, validate, expectedVersion, validateParent) {
	if (typeof path !== "string" || typeof content !== "string" || typeof validate !== "function" || content.length > MAX_BYTES) throw new PublishFailure();
	if (expectedVersion !== void 0 && (typeof expectedVersion !== "string" || mode !== "overwrite")) throw new PublishFailure();
	const data = Buffer.from(content, "utf8");
	if (data.length > MAX_BYTES) throw new PublishFailure();
	if (mode === "overwrite") return publishExistingFile(path, data, validate, expectedVersion);
	if (mode !== "create") throw new PublishFailure();
	return publishNewFile(path, data, validate, validateParent);
}
function publishBoundFile(path, content, mode, validate, validateParent) {
	publishBound(path, content, mode, validate, void 0, validateParent);
}
function publishBoundFileVersioned(path, content, mode, validate, expectedVersion, validateParent) {
	if (mode !== "create" && mode !== "overwrite") throw new PublishFailure();
	return publishBound(path, content, mode, validate, expectedVersion, validateParent);
}
function readText(fd) {
	const before = inspectFd(fd);
	if (!valid(before, false)) fail$2();
	const buffer = Buffer.allocUnsafe(Number(before.size) + 1);
	let total = 0;
	while (total < buffer.length) {
		const count = readSync(fd, buffer, total, buffer.length - total, total);
		if (count === 0) break;
		if (!Number.isSafeInteger(count) || count < 0) fail$2();
		total += count;
	}
	const after = inspectFd(fd);
	if (total !== Number(before.size) || !valid(after, false) || before.size !== after.size || before.ctimeNs !== after.ctimeNs || !same(before, after)) fail$2();
	return {
		value: new TextDecoder("utf-8", {
			fatal: true,
			ignoreBOM: true
		}).decode(buffer.subarray(0, total)),
		stat: after
	};
}
function readBound(path, validate, versioned) {
	let parentFd, fileFd, output, version, failed = false;
	try {
		if (typeof validate !== "function") fail$2();
		const parts = parse(path), name = parts[parts.length - 1];
		if (!name) fail$2();
		const parents = parts.slice(0, -1);
		if (validate() !== true) fail$2();
		const chain = openChain(parents);
		parentFd = chain.fd;
		fileFd = checkedOpen(at(parentFd, name), false).fd;
		const stat = inspectFd(fileFd);
		if (!valid(stat, false)) fail$2();
		const initialVersion = versioned ? versionOf(stat) : void 0;
		if (validate() !== true) fail$2();
		verifyChain(parents, chain.identities, name, stat);
		const text = readText(fileFd);
		if (initialVersion !== void 0 && versionOf(text.stat) !== initialVersion) fail$2();
		output = text;
		guard(validate);
		verifyChain(parents, chain.identities, name, stat);
		if (versioned) {
			const final = inspectFd(fileFd);
			if (!valid(final, false) || initialVersion === void 0) fail$2();
			const finalVersion = versionOf(final);
			if (finalVersion !== initialVersion) fail$2();
			version = finalVersion;
		}
	} catch {
		failed = true;
	}
	let closeFailed = false;
	for (const fd of [fileFd, parentFd]) if (fd !== void 0) try {
		closeSync(fd);
	} catch {
		closeFailed = true;
	}
	if (failed || closeFailed || output === void 0 || versioned && version === void 0) throw new Error(FAILURE);
	return {
		value: output.value,
		version
	};
}
function readBoundFile(path, validate) {
	return readBound(path, validate, false).value;
}
function readBoundFileVersioned(path, validate) {
	const result = readBound(path, validate, true);
	if (result.version === void 0) throw new Error(FAILURE);
	return {
		value: result.value,
		version: result.version
	};
}
//#endregion
//#region packages/execution/src/sandbox/command.ts
function mode(input) {
	return input.mode;
}
function workingDirectory(input) {
	const { cwd, namespaceProvider, read, write } = input;
	return namespaceProvider === "bwrap" && ![...read, ...write].some((file) => cwd.path === file.path || cwd.path.startsWith(file.path + "/")) ? `c:v:0:0:${cwd.path}` : `c:d:${cwd.dev}:${cwd.ino}:${cwd.path}`;
}
function grant(file, access) {
	return `${access}:${file.directory ? "d" : "f"}:${file.dev}:${file.ino}:${file.real}`;
}
function rules(input) {
	return [.../* @__PURE__ */ new Set([
		...input.read.map((file) => grant(file, "r")),
		...input.write.map((file) => grant(file, "w")),
		...input.runtime.map((file) => grant(file, "r")),
		...input.execute.map((file) => grant(file, "x"))
	])];
}
//#endregion
//#region packages/execution/src/sandbox/bwrap.ts
function contains$1(parent, path) {
	return parent === path || path.startsWith(parent + "/");
}
function strictlyContains(parent, path) {
	return path !== parent && contains$1(parent, path);
}
function depth(path) {
	return path.split("/").length;
}
function sortByDepth(files) {
	return [...files].sort((left, right) => depth(left.path) - depth(right.path));
}
function sortMounts(mounts) {
	return [...mounts].sort((left, right) => depth(left.path) - depth(right.path));
}
function addMount(mounts, file, write) {
	const found = mounts.get(file.path);
	if (found !== void 0 && found.real !== file.real) throw new Error("conflicting mount identity");
	if (found?.write === true && !write) return;
	mounts.set(file.path, {
		real: file.real,
		path: file.path,
		write
	});
}
function findMask(masks, path) {
	return masks.find((mask) => strictlyContains(mask.path, path));
}
function parentDirectories(mask, path) {
	const segments = path.slice(mask.length + 1).split("/");
	const directories = [];
	for (let index = 1; index < segments.length; index++) directories.push(mask + "/" + segments.slice(0, index).join("/"));
	return directories;
}
function mountArguments(input) {
	const writes = input.write.map((file) => file.path);
	const mounts = /* @__PURE__ */ new Map();
	for (const file of input.read) if (!writes.some((parent) => contains$1(parent, file.path))) addMount(mounts, file, false);
	for (const file of input.write) addMount(mounts, file, true);
	for (const file of input.runtime) addMount(mounts, file, false);
	for (const file of input.execute) addMount(mounts, file, false);
	const hidden = /* @__PURE__ */ new Map();
	for (const file of sortByDepth(input.hidden)) {
		if ([...hidden.keys()].some((parent) => contains$1(parent, file.path))) continue;
		hidden.set(file.path, file);
	}
	const readonly = /* @__PURE__ */ new Map();
	for (const file of sortByDepth(input.readonlyMasks)) {
		const mount = mounts.get(file.path);
		if (mount !== void 0 && !mount.write) continue;
		if ([...hidden.keys()].some((parent) => contains$1(parent, file.path))) continue;
		readonly.set(file.path, file);
	}
	const hiddenMasks = [...hidden.values()];
	const readonlyMasks = [...readonly.values()];
	const hiddenOverrides = /* @__PURE__ */ new Map();
	const readonlyOverrides = /* @__PURE__ */ new Map();
	for (const file of input.write) {
		if (findMask(hiddenMasks, file.path) !== void 0) addMount(hiddenOverrides, file, true);
		if (findMask(readonlyMasks, file.path) !== void 0) addMount(readonlyOverrides, file, true);
	}
	for (const file of input.read) {
		const mask = findMask(hiddenMasks, file.path);
		if (mask === void 0) continue;
		if (!input.write.some((write) => strictlyContains(mask.path, write.path) && contains$1(write.path, file.path))) addMount(hiddenOverrides, file, false);
	}
	const args = [];
	for (const mount of sortMounts([...mounts.values()])) args.push(mount.write ? "--bind" : "--ro-bind", mount.real, mount.path);
	args.push("--ro-bind", input.spec.helper, input.spec.helper);
	for (const file of readonlyMasks) args.push("--ro-bind", file.real, file.path);
	for (const mount of sortMounts([...readonlyOverrides.values()])) args.push("--bind", mount.real, mount.path);
	for (const mask of hiddenMasks) {
		const overrides = sortMounts([...hiddenOverrides.values()].filter((mount) => strictlyContains(mask.path, mount.path)));
		args.push("--tmpfs", mask.path);
		const directories = /* @__PURE__ */ new Set();
		for (const mount of overrides) for (const directory of parentDirectories(mask.path, mount.path)) directories.add(directory);
		for (const directory of [...directories].sort((left, right) => depth(left) - depth(right))) args.push("--dir", directory);
		for (const mount of overrides) args.push(mount.write ? "--bind" : "--ro-bind", mount.real, mount.path);
		args.push("--remount-ro", mask.path);
	}
	return args;
}
function bwrap(input) {
	return {
		bin: "/usr/bin/bwrap",
		args: [
			"--unshare-user",
			"--unshare-pid",
			"--as-pid-1",
			"--die-with-parent",
			"--unshare-net",
			"--dev",
			"/dev",
			...input.spec.programLink === true ? [
				"--symlink",
				input.spec.program,
				"/proc/self/exe"
			] : [],
			"--dir",
			input.spec.cwd,
			...mountArguments(input),
			input.spec.helper,
			mode(input),
			workingDirectory(input),
			...rules(input),
			"--",
			input.spec.program,
			...input.spec.args
		]
	};
}
//#endregion
//#region packages/execution/src/sandbox/landlock.ts
function landlock(input) {
	return {
		bin: "/usr/bin/unshare",
		args: [
			"--user",
			"--map-current-user",
			"--pid",
			"--net",
			"--fork",
			"--kill-child=KILL",
			input.spec.helper,
			mode(input),
			workingDirectory(input),
			...rules(input),
			"--",
			input.spec.program,
			...input.spec.args
		]
	};
}
//#endregion
//#region packages/execution/src/sandbox/plan.ts
const MAX_RULES = 128;
const MAX_PATH = 4095;
const MAX_FILES = 128;
const MAX_REGIONS = 64;
const MAX_EXCEPTIONS = 64;
const MAX_ARGS$2 = 512;
const MAX_ARG$1 = 8192;
const MAX_ARG_BYTES$2 = 65536;
const MAX_COMMAND_ARGS = 4096;
const MAX_HELPER_BYTES = 16777216;
const SYSTEM_ROOTS = [
	"/etc",
	"/usr",
	"/bin",
	"/sbin",
	"/lib",
	"/lib64",
	"/boot",
	"/proc",
	"/sys",
	"/dev",
	"/run",
	"/var"
];
const BROAD_ROOTS = /* @__PURE__ */ new Set([
	"/home",
	"/root",
	"/tmp",
	"/opt",
	"/srv",
	"/mnt",
	"/media"
]);
const RUNTIME_ROOTS = [
	"/usr/lib",
	"/usr/lib64",
	"/lib",
	"/lib64"
];
const MODULE_NAME = /^(?:lib[^/]*\.so(?:\.[0-9]+)*|ld-[^/]*\.so\.[0-9]+)$/;
const LOADER_NAME = /^ld-[^/]*\.so\.[0-9]+$/;
const SHELLS = /* @__PURE__ */ new Set([
	"sh",
	"bash",
	"dash",
	"zsh",
	"ksh",
	"csh",
	"tcsh",
	"fish"
]);
function fail$1(reason) {
	throw new Error("launch refused: " + reason);
}
function list$2(value) {
	return Array.isArray(value) ? value : fail$1("invalid list");
}
function text$1(value, limit, reason) {
	return typeof value === "string" && value.length <= limit && !value.includes("\0") ? value : fail$1(reason);
}
function within$1(parent, child) {
	return child === parent || child.startsWith(parent + "/");
}
function strictlyWithin$1(parent, child) {
	return child !== parent && within$1(parent, child);
}
function statOf(path) {
	try {
		return lstatSync(path, { bigint: true });
	} catch {
		return fail$1("missing target");
	}
}
function canonical(path) {
	try {
		return realpathSync(path);
	} catch {
		return fail$1("missing target");
	}
}
function byPath(left, right) {
	return left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
}
function modulePath(path) {
	return RUNTIME_ROOTS.some((root) => within$1(root, path)) && MODULE_NAME.test(basename(path));
}
function freezeCopy(value) {
	const copy = structuredClone(value);
	const visit = (item) => {
		if (typeof item !== "object" || item === null) return;
		for (const key of Object.keys(item)) visit(item[key]);
		Object.freeze(item);
	};
	visit(copy);
	return copy;
}
function literal(path) {
	text$1(path, MAX_PATH, "invalid path");
	if (path.length < 2 || path[0] !== "/" || path.endsWith("/") || path.includes("\\")) fail$1("invalid path");
	for (const segment of path.slice(1).split("/")) if (!segment || segment === "." || segment === "..") fail$1("invalid path");
	return path;
}
function validatedArgs(values) {
	const items = list$2(values);
	if (items.length > MAX_ARGS$2) fail$1("too many arguments");
	let bytes = 0;
	for (const value of items) {
		bytes += Buffer.byteLength(text$1(value, MAX_ARG$1, "invalid argument"), "utf8");
		if (bytes > MAX_ARG_BYTES$2) fail$1("arguments too large");
	}
	return items;
}
function refFor(state, path, mode) {
	literal(path);
	const real = canonical(path), info = statOf(real);
	if (path !== real && (mode !== "runtime" || !modulePath(path) || !modulePath(real))) fail$1("path alias");
	if (info.isDirectory()) {
		if (mode === "exec" || mode === "runtime") fail$1("directory is not a runtime file");
	} else if (!info.isFile()) fail$1("unsupported target");
	else {
		if (mode === "dir") fail$1("directory required");
		if (info.nlink !== 1n) fail$1("hardlinked target");
		if (mode === "exec" && (info.mode & 73n) === 0n) fail$1("target is not executable");
	}
	const ref = Object.freeze({
		path,
		real,
		directory: info.isDirectory(),
		dev: info.dev,
		ino: info.ino
	});
	state.tracked.push(Object.freeze({
		ref,
		executable: mode === "exec"
	}));
	return ref;
}
function digestOf(path) {
	const info = statOf(path);
	if (!info.isFile() || info.size > MAX_HELPER_BYTES) fail$1("invalid helper");
	try {
		return createHash("sha256").update(readFileSync(path)).digest("hex");
	} catch {
		return fail$1("unreadable helper");
	}
}
function safeData(path) {
	if (SYSTEM_ROOTS.some((root) => within$1(root, path)) || BROAD_ROOTS.has(path) || /^\/home\/[^/]+$/.test(path) || within$1("/root", path)) fail$1("unsafe location");
}
function denyProtected(secrets, path, real = path) {
	if (secrets.some((secret) => within$1(secret, path) || within$1(secret, real))) fail$1("protected location");
}
function protectRegions(region, secrets) {
	for (const secret of secrets) {
		if (within$1(secret, region.root.path)) fail$1("protected location");
		if (within$1(region.root.path, secret) && !region.excepts.some((excluded) => within$1(excluded.path, secret))) fail$1("unprotected secret");
	}
}
function regionRef(state, raw, effect, backend) {
	if (typeof raw !== "object" || raw === null) fail$1("invalid region");
	const root = refFor(state, literal(raw.root), "any"), except = list$2(raw.except);
	if (except.length > MAX_EXCEPTIONS || backend === "landlock" && except.length > 0) fail$1("exclusion unsupported");
	if (!root.directory && except.length > 0) fail$1("file exclusions unsupported");
	const refs = [];
	for (const value of except) {
		const ref = refFor(state, literal(value), "any");
		if (ref.path === root.path || !within$1(root.path, ref.path)) fail$1("exclusion outside root");
		if (effect === "read" && !ref.directory) fail$1("secret mask must be a directory");
		if (refs.some((prior) => within$1(prior.path, ref.path) || within$1(ref.path, prior.path))) fail$1("overlapping exclusion");
		if (++state.exceptions > MAX_EXCEPTIONS) fail$1("too many exclusions");
		refs.push(ref);
	}
	refs.sort(byPath);
	return Object.freeze({
		root,
		excepts: Object.freeze(refs)
	});
}
function regionsFor(state, raw, effect, backend, secrets) {
	const values = list$2(raw);
	if (values.length > MAX_REGIONS) fail$1("too many regions");
	const output = [], seen = /* @__PURE__ */ new Map();
	for (const value of values) {
		const region = regionRef(state, value, effect, backend);
		safeData(region.root.path);
		protectRegions(region, secrets);
		const signature = region.excepts.map((ref) => ref.path).join("\0"), previous = seen.get(region.root.path);
		if (previous !== void 0) {
			if (previous !== signature) fail$1("overlapping exclusions");
			continue;
		}
		seen.set(region.root.path, signature);
		output.push(region);
	}
	return output;
}
function exposesMask(region, target) {
	return within$1(region.root.path, target) && !region.excepts.some((excluded) => within$1(excluded.path, target));
}
function verifyTracked(entry) {
	const { ref } = entry, info = statOf(ref.real);
	if (canonical(ref.path) !== ref.real || canonical(ref.real) !== ref.real || info.dev !== ref.dev || info.ino !== ref.ino || info.isDirectory() !== ref.directory) fail$1("changed target");
	if (!ref.directory && (!info.isFile() || info.nlink !== 1n || entry.executable && (info.mode & 73n) === 0n)) fail$1("changed target");
}
function overlapCheck(left, right, self = false) {
	for (const a of left) for (const b of right) if ((!self || a !== b) && (within$1(a.path, b.path) || within$1(b.path, a.path))) fail$1("overlapping masks");
}
function adapt(input) {
	try {
		return input.namespaceProvider === "unshare" ? landlock(input) : bwrap(input);
	} catch {
		return fail$1("backend refused plan");
	}
}
function buildPlan(rawSpec, temporaryScript) {
	const temporary = temporaryScript !== void 0;
	const spec = freezeCopy(rawSpec), requirements = spec.requirements, backend = requirements.backend;
	if (backend !== "landlock" && backend !== "bwrap") fail$1("unsupported backend");
	if (requirements.executor !== "process" && requirements.executor !== "terminal") fail$1("unsupported executor");
	if (temporary) {
		if (requirements.executor !== "terminal") fail$1("temporary execution requires terminal");
		const subject = requirements.context?.subject;
		if (!subject || subject.product !== "team" || subject.role !== "member") fail$1("temporary execution requires team member");
	}
	const mode = temporary ? "run" : requirements.executor === "terminal" ? "pty" : "run";
	const namespaceProvider = spec.namespaceProvider === void 0 ? backend === "landlock" ? "unshare" : "bwrap" : spec.namespaceProvider;
	if (namespaceProvider !== "bwrap" && !(namespaceProvider === "unshare" && backend === "landlock")) fail$1("unsupported namespace provider");
	const state = {
		tracked: [],
		exceptions: 0
	};
	if (spec.programLink !== void 0 && (spec.programLink !== true || namespaceProvider !== "bwrap" || requirements.executor !== "process")) fail$1("invalid program link request");
	const secrets = list$2(spec.protectedRoots).map((path) => refFor(state, literal(path), "dir").path);
	if (typeof spec.helperSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(spec.helperSha256)) fail$1("invalid helper digest");
	const expectedDigest = spec.helperSha256.toLowerCase(), helper = refFor(state, spec.helper, "exec");
	denyProtected(secrets, helper.path, helper.real);
	if (digestOf(helper.path) !== expectedDigest) fail$1("helper digest mismatch");
	const workspace = refFor(state, requirements.context.workspace, "dir"), cwd = refFor(state, spec.cwd, "dir");
	safeData(workspace.path);
	if (!within$1(workspace.path, cwd.path)) fail$1("cwd outside workspace");
	denyProtected(secrets, workspace.path, workspace.real);
	denyProtected(secrets, cwd.path, cwd.real);
	const executableValues = list$2(spec.executables), executables = /* @__PURE__ */ new Map();
	if (executableValues.length > MAX_FILES) fail$1("too many executables");
	for (const value of executableValues) {
		const path = literal(value);
		if (executables.has(path)) continue;
		const ref = refFor(state, path, "exec");
		denyProtected(secrets, ref.path, ref.real);
		if (ref.real === helper.real) fail$1("helper cannot be executable");
		executables.set(path, ref);
	}
	const program = executables.get(literal(spec.program));
	if (!program) fail$1("program is not approved");
	const argValues = validatedArgs(spec.args);
	if (temporary && argValues.length !== 0) fail$1("temporary execution requires no arguments");
	if (mode === "pty") {
		if (basename(program.path) !== "bash" || argValues.length !== 0) fail$1("pty requires bash without arguments");
	} else if (temporary) {
		if (basename(program.path) !== "bash") fail$1("temporary execution requires bash");
	} else if (SHELLS.has(basename(program.path))) fail$1("run cannot launch a shell");
	let effectiveArgs = argValues;
	if (temporaryScript !== void 0) {
		const script = text$1(temporaryScript, MAX_ARG$1, "invalid script");
		effectiveArgs = Object.freeze([
			"--noprofile",
			"--norc",
			"-c",
			script
		]);
		validatedArgs(effectiveArgs);
	}
	const executionSpec = temporary ? Object.freeze({
		...spec,
		args: effectiveArgs
	}) : spec;
	const runtime = requirements.runtime, runtimeRead = list$2(runtime.read);
	if (list$2(runtime.write).length !== 0 || runtimeRead.length > MAX_FILES) fail$1("unsupported runtime");
	const runtimeByPath = /* @__PURE__ */ new Map(), runtimeEntries = [];
	for (const value of runtimeRead) {
		const path = literal(value);
		if (runtimeByPath.has(path)) continue;
		const ref = refFor(state, path, "runtime");
		if (!executables.has(path) && !(modulePath(ref.path) && modulePath(ref.real))) fail$1("untrusted runtime file");
		if (ref.real === helper.real) fail$1("helper in runtime");
		denyProtected(secrets, ref.path, ref.real);
		runtimeByPath.set(path, ref);
		runtimeEntries.push(ref);
	}
	for (const path of executables.keys()) if (!runtimeByPath.has(path)) fail$1("executable missing from runtime");
	const loaders = runtimeEntries.filter((ref) => LOADER_NAME.test(basename(ref.real)));
	if (loaders.length === 0) fail$1("missing ELF loader");
	for (const loader of loaders) if (!runtimeByPath.has("/lib64/" + basename(loader.real))) fail$1("missing explicit interpreter path");
	const readRegions = regionsFor(state, requirements.read, "read", backend, secrets);
	const writeRegions = regionsFor(state, requirements.write, "write", backend, secrets);
	const hiddenMap = /* @__PURE__ */ new Map(), readonlyMap = /* @__PURE__ */ new Map();
	for (const region of readRegions) for (const excluded of region.excepts) hiddenMap.set(excluded.path, excluded);
	for (const region of writeRegions) for (const excluded of region.excepts) if (!hiddenMap.has(excluded.path)) readonlyMap.set(excluded.path, excluded);
	const hidden = [...hiddenMap.values()].sort(byPath), readonlyMasks = [...readonlyMap.values()].sort(byPath);
	overlapCheck(hidden, hidden, true);
	overlapCheck(readonlyMasks, readonlyMasks, true);
	overlapCheck(hidden, readonlyMasks);
	const hiddenMaskFor = (ref) => hidden.find((mask) => strictlyWithin$1(mask.path, ref.path));
	const readonlyMaskFor = (ref) => readonlyMasks.find((mask) => strictlyWithin$1(mask.path, ref.path));
	if (!temporary) {
		if (readRegions.some((region) => hiddenMaskFor(region.root) !== void 0) || writeRegions.some((region) => hiddenMaskFor(region.root) !== void 0 || readonlyMaskFor(region.root) !== void 0)) fail$1("nested grant requires temporary execution");
	} else {
		for (const region of readRegions) if (hiddenMaskFor(region.root) !== void 0 && region.excepts.length !== 0) fail$1("narrow grant has exclusions");
		for (const region of writeRegions) {
			const hiddenMask = hiddenMaskFor(region.root), readonlyMask = readonlyMaskFor(region.root);
			if ((hiddenMask !== void 0 || readonlyMask !== void 0) && region.excepts.length !== 0) fail$1("narrow grant has exclusions");
			if (hiddenMask !== void 0) {
				if (!readRegions.some((read) => read.excepts.length === 0 && strictlyWithin$1(hiddenMask.path, read.root.path) && within$1(read.root.path, region.root.path))) fail$1("write grant lacks approved read scope");
			}
		}
	}
	for (const mask of hidden) {
		for (const region of readRegions) if (exposesMask(region, mask.path)) fail$1("read exclusion leaves grants");
		for (const region of writeRegions) if (exposesMask(region, mask.path)) fail$1("read exclusion crosses write grant");
		for (const ref of runtimeEntries) if (within$1(mask.path, ref.path) || within$1(mask.path, ref.real)) fail$1("mask hides runtime");
		for (const ref of executables.values()) if (within$1(mask.path, ref.path) || within$1(mask.path, ref.real)) fail$1("mask hides executable");
		if (within$1(mask.path, cwd.path) || within$1(mask.path, helper.path) || within$1(mask.path, helper.real)) fail$1("mask hides working path");
	}
	for (const mask of readonlyMasks) for (const region of writeRegions) if (exposesMask(region, mask.path)) fail$1("write exclusion conflicts");
	const read = readRegions.map((region) => region.root), write = writeRegions.map((region) => region.root), execute = [...executables.values()];
	if (read.length + write.length + runtimeEntries.length + execute.length > MAX_RULES) fail$1("too many confinement rules");
	const input = Object.freeze({
		namespaceProvider,
		spec: executionSpec,
		cwd,
		read: Object.freeze(read),
		write: Object.freeze(write),
		runtime: Object.freeze([...runtimeEntries]),
		execute: Object.freeze(execute),
		hidden: Object.freeze([...hidden]),
		readonlyMasks: Object.freeze([...readonlyMasks]),
		mode
	});
	const expectedBin = namespaceProvider === "unshare" ? "/usr/bin/unshare" : "/usr/bin/bwrap";
	const rawCommand = adapt(input);
	if (typeof rawCommand !== "object" || rawCommand === null || rawCommand.bin !== expectedBin) fail$1("invalid backend command");
	const commandArgs = list$2(rawCommand.args);
	if (commandArgs.length > MAX_COMMAND_ARGS) fail$1("command too long");
	for (const arg of commandArgs) text$1(arg, MAX_ARG$1, "invalid command argument");
	const command = Object.freeze({
		bin: rawCommand.bin,
		args: Object.freeze([...commandArgs])
	});
	refFor(state, expectedBin, "exec");
	const checks = Object.freeze([...state.tracked]);
	const verify = () => {
		for (const entry of checks) verifyTracked(entry);
		if (digestOf(helper.path) !== expectedDigest) fail$1("helper changed");
	};
	if (!temporary) return Object.freeze({
		command,
		mode,
		verify
	});
	let consumed = false;
	const claim = () => {
		if (consumed) fail$1("temporary plan already used");
		consumed = true;
	};
	return Object.freeze({
		command,
		mode,
		verify,
		claim
	});
}
function planLaunch(rawSpec) {
	return buildPlan(rawSpec);
}
function planTemporary(rawSpec, script) {
	return buildPlan(rawSpec, text$1(script, MAX_ARG$1, "invalid script"));
}
const PROVIDER_BINS = {
	bwrap: "/usr/bin/bwrap",
	unshare: "/usr/bin/unshare"
};
/**
* Report whether each namespace provider executable used by plans is present
* as a trusted executable. This reuses the same reference validation that
* buildPlan applies to every launch, so configuration can fail before a trust
* record is written instead of failing when the first process starts.
*/
function sandboxAvailability() {
	const available = (provider) => {
		try {
			refFor({
				tracked: [],
				exceptions: 0
			}, PROVIDER_BINS[provider], "exec");
			return true;
		} catch {
			return false;
		}
	};
	return Object.freeze({
		bwrap: available("bwrap"),
		unshare: available("unshare")
	});
}
//#endregion
//#region packages/execution/src/one-shot.ts
const REFUSED$1 = "one-shot refused";
function refuse$2() {
	throw new Error(REFUSED$1);
}
function checked(operation) {
	try {
		return operation();
	} catch {
		return refuse$2();
	}
}
function contains(parent, child) {
	if (parent === child) return true;
	return parent === "/" ? child.startsWith("/") : child.startsWith(parent + "/");
}
function scopes(raw, workspace) {
	if (!Array.isArray(raw)) return refuse$2();
	const seen = /* @__PURE__ */ new Set();
	const paths = [];
	for (const value of raw) {
		if (typeof value !== "string") return refuse$2();
		const path = canonicalPath(value, workspace);
		if (seen.has(path)) return refuse$2();
		seen.add(path);
		paths.push(path);
	}
	return Object.freeze(paths);
}
function normalizeGrant(raw, workspace) {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse$2();
	const record = raw;
	if (Object.keys(record).length !== 2 || !Object.hasOwn(record, "read") || !Object.hasOwn(record, "write")) return refuse$2();
	return Object.freeze({
		read: scopes(record.read, workspace),
		write: scopes(record.write, workspace)
	});
}
function boundTool(snapshot, key) {
	return snapshot.tools.find((tool) => {
		const candidate = tool.capability.key;
		return candidate.source === key.source && candidate.owner === key.owner && candidate.name === key.name;
	}) ?? refuse$2();
}
function activeRules(tool, effect) {
	const replaced = Object.hasOwn(tool.instance, effect);
	return [effect === "read" ? replaced ? tool.instance.read : tool.template.read : replaced ? tool.instance.write : tool.template.write, ...tool.hard.map((limit) => effect === "read" ? limit.rules.read : limit.rules.write)];
}
function explicitRoots(tool, effect) {
	const roots = /* @__PURE__ */ new Set();
	for (const rule of activeRules(tool, effect)) {
		if (rule === void 0) continue;
		for (const path of rule.allow) roots.add(path);
		for (const path of rule.ask) roots.add(path);
		for (const path of rule.deny) roots.add(path);
	}
	return [...roots];
}
function verdict(snapshot, binding, effect, target) {
	return decide(snapshot, {
		context: binding.context,
		key: binding.key,
		effects: [{
			effect,
			target
		}]
	}).verdict;
}
function checkGrant(snapshot, binding, tool, effect, granted) {
	if (granted.length === 0) return;
	const breakpoints = explicitRoots(tool, effect);
	for (const root of granted) {
		if (verdict(snapshot, binding, effect, root) !== "ask") return refuse$2();
		for (const point of breakpoints) {
			if (!contains(root, point)) continue;
			if (verdict(snapshot, binding, effect, point) === "deny") return refuse$2();
		}
	}
}
function addRoot(regions, root) {
	const output = [];
	let covered = false;
	for (const region of regions) {
		if (contains(root, region.root)) continue;
		const except = region.except.filter((path) => !contains(root, path));
		if (contains(region.root, root) && !except.some((path) => contains(path, root))) covered = true;
		output.push({
			root: region.root,
			except
		});
	}
	if (!covered) output.push({
		root,
		except: []
	});
	return output;
}
function unionRegions(base, roots) {
	let regions = base;
	for (const root of roots) regions = addRoot(regions, root);
	return regions.map((region) => ({
		root: region.root,
		except: region.except
	})).sort((left, right) => left.root < right.root ? -1 : left.root > right.root ? 1 : 0);
}
function freezeRegions(regions) {
	return Object.freeze(regions.map((region) => Object.freeze({
		root: region.root,
		except: Object.freeze([...region.except])
	})));
}
function freezeRequirements(base, read, write) {
	return Object.freeze({
		context: base.context,
		key: base.key,
		digest: base.digest,
		backend: base.backend,
		service: base.service,
		executor: base.executor,
		runtime: base.runtime,
		read: freezeRegions(read),
		write: freezeRegions(write)
	});
}
function extend(snapshot, binding, grant) {
	const launched = launchRequirements(snapshot, binding);
	if (!launched.ok) return refuse$2();
	const base = launched.value;
	if (base.executor !== "terminal" || base.service !== "pty") return refuse$2();
	const subject = snapshot.context.subject;
	if (subject.product !== "team" || subject.role !== "member") return refuse$2();
	const canonicalGrant = normalizeGrant(grant, snapshot.context.workspace);
	const tool = boundTool(snapshot, base.key);
	checkGrant(snapshot, base, tool, "read", canonicalGrant.read);
	checkGrant(snapshot, base, tool, "write", canonicalGrant.write);
	return freezeRequirements(base, unionRegions(base.read, canonicalGrant.read), unionRegions(base.write, canonicalGrant.write));
}
function prepareOneShot(snapshot, binding, grant, runtime, script) {
	return checked(() => {
		if (typeof runtime !== "object" || runtime === null || Array.isArray(runtime)) return refuse$2();
		if (typeof script !== "string" || script.includes("\0")) return refuse$2();
		return planTemporary({
			requirements: extend(snapshot, binding, grant),
			namespaceProvider: runtime.namespaceProvider,
			helper: runtime.helper,
			helperSha256: runtime.helperSha256,
			program: runtime.program,
			cwd: runtime.cwd,
			args: [],
			executables: runtime.executables,
			protectedRoots: runtime.protectedRoots
		}, script);
	});
}
//#endregion
//#region packages/execution/src/process.ts
const DEFAULT_MAX_BYTES = 1048576;
const MAX_PROTOCOL_TEXT = 64;
const TERMINATE_TIMEOUT_MS = 5e3;
function deferred$1() {
	let resolve = () => void 0;
	let reject = () => void 0;
	return {
		promise: new Promise((res, rej) => {
			resolve = res;
			reject = rej;
		}),
		resolve,
		reject
	};
}
function parseExit(line) {
	const digits = line.startsWith("EXIT ") ? line.slice(5) : "";
	if (!/^(0|[1-9][0-9]{0,2})$/.test(digits)) return null;
	const value = Number(digits);
	return value <= 255 ? value : null;
}
function createOutput(limit, onOutput) {
	const decoder = new TextDecoder(), parts = [];
	let bytes = 0, truncated = false;
	function emit(text) {
		if (!onOutput || text.length === 0) return;
		try {
			const result = onOutput(text);
			if (result !== void 0 && result !== null) Promise.resolve(result).catch(() => void 0);
		} catch {}
	}
	function append(data) {
		const text = decoder.decode(data, { stream: true });
		if (text.length > 0) {
			parts.push(text);
			emit(text);
		}
	}
	return {
		push(chunk) {
			if (truncated) return false;
			const remaining = limit - bytes;
			const kept = remaining >= chunk.length ? chunk : chunk.subarray(0, remaining);
			if (kept.length > 0) {
				bytes += kept.length;
				append(kept);
			}
			if (chunk.length <= remaining) return false;
			truncated = true;
			return true;
		},
		finish() {
			if (truncated) return;
			const tail = decoder.decode();
			if (tail.length > 0) {
				parts.push(tail);
				emit(tail);
			}
		},
		snapshot() {
			return {
				text: parts.join(""),
				truncated
			};
		}
	};
}
function createProtocol(events) {
	let pending = "", readySeen = false, exitSeen = false, invalid = false;
	let exitCode = null;
	function invalidate() {
		invalid = true;
		exitCode = null;
		exitSeen = false;
	}
	function reject() {
		if (invalid) return;
		invalidate();
		events.invalid();
	}
	function accept(line) {
		if (invalid) return;
		if (exitSeen) return reject();
		if (!readySeen) {
			if (line === "READY") {
				readySeen = true;
				events.ready();
				return;
			}
			if (parseExit(line) === 125) {
				exitCode = 125;
				exitSeen = true;
				events.setupFailed();
				return;
			}
			return reject();
		}
		const code = parseExit(line);
		if (code === null) return reject();
		exitCode = code;
		exitSeen = true;
	}
	return {
		push(chunk) {
			if (invalid) return;
			if (pending.length + chunk.length > MAX_PROTOCOL_TEXT) return reject();
			pending += chunk.toString("latin1");
			for (let end = pending.indexOf("\n"); end >= 0 && !invalid; end = pending.indexOf("\n")) {
				const line = pending.slice(0, end);
				pending = pending.slice(end + 1);
				accept(line);
			}
		},
		eofInvalid() {
			return !invalid && (pending.length > 0 || !exitSeen || !readySeen && exitCode !== 125);
		},
		invalidate,
		get ready() {
			return readySeen;
		},
		get exitCode() {
			return exitCode;
		}
	};
}
function createTerminator(child, isFinalized, onTimeout) {
	let timer;
	let requested = false, inputClosed = false, forced = false;
	function closeInput() {
		if (inputClosed) return;
		inputClosed = true;
		try {
			child.stdin.destroy();
		} catch {}
	}
	return {
		get requested() {
			return requested;
		},
		get forceKilled() {
			return forced;
		},
		closeInput,
		inputError() {
			inputClosed = true;
		},
		cancel() {
			if (timer !== void 0) clearTimeout(timer);
			timer = void 0;
		},
		request() {
			requested = true;
			closeInput();
			if (isFinalized() || timer !== void 0) return;
			timer = setTimeout(() => {
				timer = void 0;
				if (isFinalized()) return;
				forced = true;
				try {
					child.kill("SIGKILL");
				} catch {}
				child.stdout.destroy();
				child.stderr.destroy();
				onTimeout();
			}, TERMINATE_TIMEOUT_MS);
		}
	};
}
function spawnSandbox(plan, onOutput, maxBytes, overflow = "stop") {
	const limit = maxBytes === void 0 ? DEFAULT_MAX_BYTES : maxBytes;
	if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("invalid output limit");
	plan.claim?.();
	plan.verify();
	const child = spawn(plan.command.bin, [...plan.command.args], {
		stdio: [
			"pipe",
			"pipe",
			"pipe"
		],
		env: {},
		shell: false,
		cwd: "/"
	});
	const ready = deferred$1(), completed = deferred$1();
	ready.promise.catch(() => void 0);
	const output = createOutput(limit, onOutput);
	let protocolError = false, spawnFailed = false, stopRequested = false, readySettled = false, finalized = false;
	const terminator = createTerminator(child, () => finalized, () => finalize(null));
	const protocol = createProtocol({
		ready: () => {
			readySettled = true;
			ready.resolve();
		},
		setupFailed: () => failReady("sandbox setup failed"),
		invalid: () => protocolFailure()
	});
	function failReady(message) {
		if (readySettled) return;
		readySettled = true;
		ready.reject(new Error(message));
	}
	function protocolFailure() {
		if (protocolError || finalized) return;
		protocolError = true;
		protocol.invalidate();
		failReady("invalid sandbox protocol");
		terminator.request();
	}
	function finalize(status) {
		if (finalized) return;
		finalized = true;
		terminator.cancel();
		terminator.closeInput();
		output.finish();
		if (!protocol.ready) failReady("sandbox did not become ready");
		let kind = "unknown", code = null;
		const exitCode = protocol.exitCode;
		const clean = !protocolError && !spawnFailed && !terminator.forceKilled && status !== null && exitCode !== null && status === exitCode;
		if (clean && protocol.ready) {
			kind = stopRequested && exitCode === 130 ? "stopped" : "exit";
			code = exitCode;
		} else if (clean && !protocol.ready && exitCode === 125) code = 125;
		const snapshot = output.snapshot();
		completed.resolve({
			kind,
			code,
			output: snapshot.text,
			truncated: snapshot.truncated
		});
	}
	child.stdout.on("data", (chunk) => {
		if (!finalized && output.push(chunk) && overflow !== "truncate") {
			stopRequested = true;
			terminator.request();
		}
	});
	child.stderr.on("data", (chunk) => {
		if (!finalized && !protocolError) protocol.push(chunk);
	});
	child.stderr.on("end", () => {
		if (!finalized && !protocolError && protocol.eofInvalid()) protocolFailure();
	});
	child.stdout.on("error", protocolFailure);
	child.stderr.on("error", protocolFailure);
	child.stdin.on("error", () => {
		terminator.inputError();
	});
	child.on("error", () => {
		spawnFailed = true;
		failReady("sandbox launch failed");
		if (child.pid === void 0) finalize(null);
		else terminator.request();
	});
	child.on("close", (code) => finalize(code));
	function stop() {
		if (!finalized) {
			stopRequested = true;
			terminator.request();
		}
		return completed.promise;
	}
	function send(data) {
		if (plan.mode !== "pty") throw new Error("terminal input is unavailable");
		if (!protocol.ready || terminator.requested || child.exitCode !== null || child.signalCode !== null) throw new Error("terminal is not active");
		if (data.length > 0) child.stdin.write(data, "utf8");
	}
	return {
		ready: ready.promise,
		completed: completed.promise,
		stop,
		send
	};
}
//#endregion
//#region packages/execution/src/invocation.ts
const EMPTY_SERVICES = Object.freeze({ entries: Object.freeze([]) });
const EMPTY = Object.freeze([]);
const STOPPED_DONE = Object.freeze({
	kind: "stopped",
	code: null,
	output: "",
	truncated: false
});
const UNKNOWN_DONE = Object.freeze({
	kind: "unknown",
	code: null,
	output: "",
	truncated: false
});
const STOPPED = STOPPED_DONE;
const UNKNOWN = UNKNOWN_DONE;
const SENT = Object.freeze({
	kind: "sent",
	code: null,
	output: "",
	truncated: false
});
function invalid$1() {
	throw new Error("invalid runtime configuration");
}
function nonempty(value) {
	return typeof value === "string" && value.length > 0;
}
function own$2(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value) || types.isProxy(value)) return void 0;
	try {
		const out = Object.create(null);
		for (const key of Reflect.ownKeys(value)) {
			if (typeof key !== "string") return void 0;
			const desc = Object.getOwnPropertyDescriptor(value, key);
			if (!desc || !("value" in desc)) return void 0;
			Object.defineProperty(out, key, {
				value: desc.value,
				enumerable: true,
				configurable: true,
				writable: true
			});
		}
		return out;
	} catch {
		return;
	}
}
function list$1(value) {
	if (!Array.isArray(value) || types.isProxy(value)) return void 0;
	try {
		const size = Object.getOwnPropertyDescriptor(value, "length")?.value;
		if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) return void 0;
		const out = [];
		for (let index = 0; index < size; index += 1) {
			const desc = Object.getOwnPropertyDescriptor(value, String(index));
			if (!desc || !("value" in desc)) return void 0;
			out.push(desc.value);
		}
		return out;
	} catch {
		return;
	}
}
function exact$2(value, required, optional = []) {
	const fields = own$2(value);
	if (!fields) return void 0;
	const keys = Object.keys(fields);
	return required.every((key) => Object.hasOwn(fields, key)) && keys.every((key) => required.includes(key) || optional.includes(key)) ? fields : void 0;
}
function texts(value, strict) {
	const items = list$1(value);
	if (!items) return void 0;
	const out = [];
	for (const item of items) {
		if (typeof item !== "string" || strict && item.length === 0) return void 0;
		out.push(item);
	}
	return Object.freeze(out);
}
function checkedList(value) {
	const items = texts(value, true);
	if (!items) invalid$1();
	return items;
}
function checkedKey(value) {
	const fields = exact$2(value, [
		"source",
		"owner",
		"name"
	]);
	if (!fields) invalid$1();
	const { source, owner, name } = fields;
	if (!nonempty(source) || !nonempty(owner) || !nonempty(name)) invalid$1();
	return Object.freeze({
		source,
		owner,
		name
	});
}
function keyId(key) {
	return JSON.stringify([
		key.source,
		key.owner,
		key.name
	]);
}
function sameKey$1(left, right) {
	return left.source === right.source && left.owner === right.owner && left.name === right.name;
}
function checkedRuntime(value) {
	const fields = exact$2(value, [
		"helper",
		"helperSha256",
		"program",
		"cwd",
		"executables",
		"protectedRoots"
	], [
		"namespaceProvider",
		"programLink",
		"maxOutputBytes",
		"output",
		"onExit"
	]);
	if (!fields) invalid$1();
	const { helper, helperSha256, program, cwd, executables, protectedRoots, namespaceProvider, maxOutputBytes, output, onExit } = fields;
	if (!nonempty(helper) || !nonempty(helperSha256) || !/^[0-9a-f]{64}$/i.test(helperSha256)) invalid$1();
	if (!nonempty(program) || !nonempty(cwd)) invalid$1();
	if (fields.programLink !== void 0 && (fields.programLink !== true || namespaceProvider !== "bwrap")) invalid$1();
	if (namespaceProvider !== void 0 && namespaceProvider !== "bwrap" && namespaceProvider !== "unshare") invalid$1();
	if (maxOutputBytes !== void 0 && (typeof maxOutputBytes !== "number" || !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 0)) invalid$1();
	if (onExit !== void 0 && typeof onExit !== "function") invalid$1();
	if (output !== void 0 && typeof output !== "function") invalid$1();
	return Object.freeze({
		helper,
		helperSha256,
		program,
		cwd,
		executables: checkedList(executables),
		protectedRoots: checkedList(protectedRoots),
		...fields.programLink === true ? { programLink: true } : {},
		...namespaceProvider === void 0 ? {} : { namespaceProvider },
		...maxOutputBytes === void 0 ? {} : { maxOutputBytes },
		...onExit === void 0 ? {} : { onExit },
		...output === void 0 ? {} : { output }
	});
}
function checkedTemporary(value) {
	const prepare = exact$2(value, ["prepare"])?.prepare;
	if (typeof prepare !== "function" || types.isProxy(prepare)) invalid$1();
	return Object.freeze({ prepare: (request) => Reflect.apply(prepare, value, [request]) });
}
function checkedServices(value, snapshot) {
	const fields = exact$2(value, ["entries"], ["temporary"]);
	const rawEntries = fields ? list$1(fields.entries) : void 0;
	if (!fields || !rawEntries) invalid$1();
	const entries = /* @__PURE__ */ new Map();
	for (const raw of rawEntries) {
		const item = exact$2(raw, ["key", "runtime"], ["resident"]);
		if (!item) invalid$1();
		const resident = item.resident;
		if (resident !== void 0 && typeof resident !== "boolean") invalid$1();
		const key = checkedKey(item.key);
		const runtime = checkedRuntime(item.runtime);
		const id = keyId(key);
		const executor = snapshot.tools.find((candidate) => sameKey$1(candidate.capability.key, key))?.capability.executor;
		if (entries.has(id) || executor !== "process" && executor !== "terminal") invalid$1();
		if (resident === true && executor !== "terminal") invalid$1();
		if (runtime.onExit && !resident) invalid$1();
		entries.set(id, Object.freeze({
			id,
			key,
			runtime,
			resident: resident === true
		}));
	}
	return {
		entries,
		temporary: fields.temporary === void 0 ? void 0 : checkedTemporary(fields.temporary)
	};
}
function runtimeFields(runtime) {
	const { namespaceProvider, helper, helperSha256, program, cwd, executables, protectedRoots } = runtime;
	return {
		helper,
		helperSha256,
		program,
		cwd,
		executables,
		protectedRoots,
		...runtime.programLink === true ? { programLink: true } : {},
		...namespaceProvider === void 0 ? {} : { namespaceProvider }
	};
}
function deferred() {
	let resolve = () => void 0;
	return {
		promise: new Promise((done) => {
			resolve = () => {
				done();
			};
		}),
		resolve
	};
}
function receiptOf(done) {
	return {
		kind: done.kind,
		code: done.code,
		output: done.output,
		truncated: done.truncated
	};
}
function isThenable(value) {
	if (value === null) return false;
	if (typeof value !== "object" && typeof value !== "function") return false;
	if (types.isPromise(value) || types.isProxy(value)) return true;
	let current = value;
	try {
		while (current !== null) {
			const descriptor = Object.getOwnPropertyDescriptor(current, "then");
			if (descriptor !== void 0) return !("value" in descriptor) || typeof descriptor.value === "function";
			current = Object.getPrototypeOf(current);
		}
		return false;
	} catch {
		return true;
	}
}
function suppressRejection(value) {
	if (!types.isPromise(value)) return;
	try {
		Reflect.apply(Promise.prototype.then, value, [void 0, () => void 0]);
	} catch {}
}
function parsePrepared(value) {
	const fields = exact$2(value, ["grant", "consume"], ["cancel"]);
	if (!fields) return void 0;
	const consume = fields.consume;
	const cancel = fields.cancel;
	if (typeof consume !== "function" || types.isProxy(consume)) return void 0;
	if (cancel !== void 0 && (typeof cancel !== "function" || types.isProxy(cancel))) return void 0;
	const grantFields = exact$2(fields.grant, ["read", "write"]);
	if (!grantFields) return void 0;
	const read = texts(grantFields.read, false);
	const write = texts(grantFields.write, false);
	if (!read || !write) return void 0;
	const original = value;
	const grant = Object.freeze({
		read,
		write
	});
	const boundConsume = () => Reflect.apply(consume, original, []);
	return Object.freeze({
		grant,
		consume: boundConsume,
		cancel: cancel === void 0 ? void 0 : () => {
			Reflect.apply(cancel, original, []);
		}
	});
}
function cancelPrepared(prepared) {
	const cancel = prepared.cancel;
	if (cancel === void 0) return true;
	try {
		const result = cancel();
		if (!isThenable(result)) return true;
		suppressRejection(result);
		return false;
	} catch {
		return false;
	}
}
function consumePrepared(prepared) {
	let result;
	try {
		result = prepared.consume();
	} catch {
		return "unknown";
	}
	if (result === true) return "committed";
	if (result === false) return "refused";
	if (isThenable(result)) suppressRejection(result);
	return "unknown";
}
function watch(signal, expiresAt) {
	const controller = new AbortController();
	let timer;
	let disposed = false;
	const abort = () => {
		controller.abort();
		if (timer !== void 0) clearTimeout(timer);
		timer = void 0;
	};
	const schedule = () => {
		const remaining = expiresAt - performance.now();
		if (remaining <= 0) {
			abort();
			return;
		}
		timer = setTimeout(() => {
			timer = void 0;
			if (!disposed) schedule();
		}, Math.min(remaining, 2147483647));
		timer.unref();
	};
	if (signal?.aborted) abort();
	else signal?.addEventListener("abort", abort, { once: true });
	if (!controller.signal.aborted) schedule();
	const dispose = () => {
		disposed = true;
		if (timer !== void 0) clearTimeout(timer);
		signal?.removeEventListener("abort", abort);
	};
	return {
		controller,
		dispose
	};
}
function capture(raw) {
	const fields = own$2(raw);
	if (!fields) return void 0;
	let key;
	try {
		key = checkedKey(fields.key);
	} catch {
		return;
	}
	const { kind, service, callId, deadline, args, data, signal } = fields;
	if (kind !== "process" && kind !== "send" && kind !== "temporary" || !nonempty(service) || !nonempty(callId)) return void 0;
	if (typeof deadline !== "number" || !Number.isSafeInteger(deadline)) return void 0;
	if (signal !== void 0) try {
		if (types.isProxy(signal) || !(signal instanceof AbortSignal)) return void 0;
	} catch {
		return;
	}
	const checkedSignal = signal;
	if (kind === "process") {
		if (data !== void 0) return void 0;
		const values = args === void 0 ? EMPTY : texts(args, false);
		if (!values) return void 0;
		return {
			key,
			call: Object.freeze({
				kind,
				service,
				callId,
				deadline,
				args: values,
				data: void 0,
				signal: checkedSignal
			})
		};
	}
	if (args !== void 0 || typeof data !== "string") return void 0;
	return {
		key,
		call: Object.freeze({
			kind,
			service,
			callId,
			deadline,
			args: EMPTY,
			data,
			signal: checkedSignal
		})
	};
}
function createInvocations(binding, snapshot, services = EMPTY_SERVICES, stopAdmission) {
	const { entries, temporary } = checkedServices(services, snapshot);
	const terminals = /* @__PURE__ */ new Map();
	const pending = /* @__PURE__ */ new Set();
	const active = /* @__PURE__ */ new Set();
	let closed = false;
	let halted = false;
	let starting;
	let closing;
	let activation = "idle";
	function requirementsFor(key) {
		const launched = launchRequirements(snapshot, {
			context: binding,
			key
		});
		if (!launched.ok) throw new Error(launched.reason);
		return launched.value;
	}
	function failure(message) {
		return Promise.reject(new Error(message));
	}
	function stoppedOf(record) {
		if (record.stop !== void 0) return record.stop;
		let pendingStop;
		try {
			pendingStop = record.child.stop();
		} catch {
			pendingStop = Promise.reject(/* @__PURE__ */ new Error("stop failed"));
		}
		record.stop = pendingStop;
		return pendingStop;
	}
	function requestStop(record, clean) {
		if (record.stopping) return;
		record.stopping = true;
		stoppedOf(record).then((done) => {
			if (done.kind === "unknown") {
				fence();
				return;
			}
			clean();
		}, fence);
	}
	function stopAll() {
		for (const state of terminals.values()) requestStop(state, () => void 0);
		for (const record of pending) requestStop(record, () => pending.delete(record));
	}
	function fence() {
		if (halted) return;
		halted = true;
		try {
			stopAdmission?.();
		} catch {}
		for (const state of terminals.values()) state.gate.open = false;
		for (const item of [...active]) try {
			item.controller.abort();
		} catch {}
		stopAll();
	}
	function unknown() {
		fence();
		return UNKNOWN;
	}
	function observePending(record) {
		record.completion.then((done) => {
			if (done.kind === "unknown") fence();
			else pending.delete(record);
		}, fence);
	}
	function observeTerminal(state, entry) {
		state.completion.then((done) => {
			const natural = state.gate.open && !closed && !halted && !state.stopping && state.ready;
			state.gate.open = false;
			state.done = done;
			if (done.kind === "unknown" || !closed) fence();
			if (natural && done.kind === "exit" && done.code !== null && entry.runtime.onExit) try {
				const result = entry.runtime.onExit(done.code);
				if (isThenable(result)) suppressRejection(result);
			} catch {}
		}, () => {
			state.gate.open = false;
			state.done = UNKNOWN_DONE;
			fence();
		});
	}
	function launchChild(plan, signal, maxBytes, kind) {
		if (signal.aborted) {
			if (kind === "temporary") return Promise.resolve(UNKNOWN_DONE);
			plan.claim?.();
			return Promise.resolve(STOPPED_DONE);
		}
		let child;
		try {
			child = spawnSandbox(plan, void 0, maxBytes, kind === "temporary" ? "truncate" : "stop");
		} catch (error) {
			if (kind === "temporary") return Promise.resolve(UNKNOWN_DONE);
			throw error;
		}
		const record = {
			child,
			completion: child.completed,
			stopping: false,
			stop: void 0
		};
		pending.add(record);
		observePending(record);
		const abort = () => requestStop(record, () => pending.delete(record));
		signal.addEventListener("abort", abort, { once: true });
		if (signal.aborted) abort();
		return child.completed.finally(() => signal.removeEventListener("abort", abort));
	}
	function terminalObserver(entry, gate) {
		const output = entry.runtime.output;
		if (output === void 0) return void 0;
		return (chunk) => {
			if (!gate.open || closed || halted) return;
			let result;
			try {
				result = output(chunk);
			} catch {
				gate.open = false;
				fence();
				return;
			}
			if (isThenable(result)) {
				gate.open = false;
				suppressRejection(result);
				fence();
			}
		};
	}
	async function launchResidents() {
		let planned;
		try {
			planned = [...entries.values()].filter((entry) => entry.resident).map((entry) => {
				const requirements = requirementsFor(entry.key);
				if (requirements.executor !== "terminal" || !sameKey$1(requirements.key, entry.key)) throw new Error("runtime configuration mismatch");
				return {
					entry,
					plan: planLaunch({
						...runtimeFields(entry.runtime),
						requirements,
						args: []
					})
				};
			});
		} catch (error) {
			fence();
			throw error;
		}
		const started = [];
		try {
			for (const { entry, plan } of planned) {
				if (closed || halted) throw new Error("session closed");
				const gate = { open: true };
				const child = spawnSandbox(plan, terminalObserver(entry, gate), entry.runtime.maxOutputBytes);
				const state = {
					id: entry.id,
					child,
					completion: child.completed,
					gate,
					ready: false,
					done: void 0,
					stopping: false,
					stop: void 0
				};
				terminals.set(entry.id, state);
				started.push(state);
				observeTerminal(state, entry);
				if (closed || halted) throw new Error("session closed");
			}
			await Promise.all(started.map(async (state) => {
				await state.child.ready;
				if (closed || halted || state.done !== void 0) throw new Error("terminal is not active");
				state.ready = true;
			}));
			if (closed || halted) throw new Error("session closed");
		} catch (error) {
			fence();
			await Promise.all(started.map((state) => state.completion.then(() => void 0, () => void 0)));
			throw error;
		}
	}
	async function executeProcess(call, entry, signal, requirements, live) {
		if (requirements.executor !== "process") throw new Error("unsupported executor");
		const plan = planLaunch({
			...runtimeFields(entry.runtime),
			requirements,
			args: call.args
		});
		if (!live()) return STOPPED;
		return receiptOf(await launchChild(plan, signal, entry.runtime.maxOutputBytes, "process"));
	}
	function executeSend(call, entry, requirements, live) {
		if (requirements.executor !== "terminal" || !entry.resident || call.data === void 0) throw new Error("unsupported executor");
		const terminal = terminals.get(entry.id);
		if (!terminal || !terminal.ready || terminal.done !== void 0 || terminal.stopping) throw new Error("terminal is not active");
		if (!live()) return STOPPED;
		terminal.child.send(call.data);
		return SENT;
	}
	async function executeTemporary(call, entry, signal, requirements, live) {
		const data = call.data;
		if (requirements.executor !== "terminal" || requirements.service !== "pty" || temporary === void 0 || data === void 0) throw new Error("temporary execution refused");
		const request = Object.freeze({
			context: requirements.context,
			key: requirements.key,
			service: requirements.service,
			callId: call.callId,
			data,
			deadline: call.deadline
		});
		if (!live()) return STOPPED;
		const raw = temporary.prepare(request);
		if (raw === void 0) throw new Error("temporary execution refused");
		if (isThenable(raw)) {
			suppressRejection(raw);
			return unknown();
		}
		const prepared = parsePrepared(raw);
		if (!prepared) throw new Error("temporary execution refused");
		const cancelResult = () => cancelPrepared(prepared) ? void 0 : unknown();
		if (!live()) return cancelResult() ?? STOPPED;
		let plan;
		try {
			plan = prepareOneShot(snapshot, {
				context: requirements.context,
				key: requirements.key
			}, prepared.grant, runtimeFields(entry.runtime), data);
			plan.verify();
		} catch (error) {
			if (cancelPrepared(prepared)) throw error;
			return unknown();
		}
		if (!live()) return cancelResult() ?? STOPPED;
		const outcome = consumePrepared(prepared);
		if (outcome === "refused") {
			if (cancelPrepared(prepared)) throw new Error("temporary execution refused");
			return unknown();
		}
		if (outcome !== "committed") return unknown();
		if (!live()) return unknown();
		try {
			plan.verify();
		} catch {
			return unknown();
		}
		if (!live()) return unknown();
		try {
			const done = await launchChild(plan, signal, entry.runtime.maxOutputBytes, "temporary");
			return done.kind === "unknown" ? unknown() : receiptOf(done);
		} catch {
			return unknown();
		}
	}
	async function execute(call, entry, signal, deadlineNow) {
		if (closed || halted || signal.aborted) return STOPPED;
		const requirements = requirementsFor(entry.key);
		if (!sameKey$1(requirements.key, entry.key) || requirements.service !== call.service) throw new Error("runtime configuration mismatch");
		const live = () => !closed && !halted && !signal.aborted && Date.now() < call.deadline && performance.now() < deadlineNow && requirements.context === snapshot.context && sameKey$1(requirements.key, entry.key) && requirements.service === call.service;
		if (!live()) return STOPPED;
		if (call.kind === "process") return executeProcess(call, entry, signal, requirements, live);
		if (call.kind === "send") return executeSend(call, entry, requirements, live);
		return executeTemporary(call, entry, signal, requirements, live);
	}
	function launch(call, entry) {
		const deadlineNow = performance.now() + Math.max(0, call.deadline - Date.now());
		const control = watch(call.signal, deadlineNow);
		const settled = deferred();
		const record = {
			controller: control.controller,
			settled: settled.promise
		};
		active.add(record);
		const operation = execute(call, entry, control.controller.signal, deadlineNow);
		const finish = () => {
			try {
				control.dispose();
			} catch {}
			active.delete(record);
			settled.resolve();
		};
		operation.then((result) => {
			try {
				if (result.kind === "unknown") fence();
			} finally {
				finish();
			}
		}, finish).catch(() => void 0);
		return operation;
	}
	function start() {
		if (closed) return failure("session closed");
		if (halted) return failure("session halted");
		if (starting) return starting;
		activation = "starting";
		const task = launchResidents().then(() => {
			if (closed || halted) throw new Error("session closed");
			activation = "ready";
		}).catch((error) => {
			activation = "failed";
			fence();
			throw error;
		});
		starting = task;
		return task;
	}
	function run(raw) {
		if (closed) return failure("session closed");
		if (halted) return failure("session halted");
		if (activation === "starting") return failure("session is starting");
		if (activation === "failed") return failure("activation failed");
		const captured = capture(raw);
		if (!captured) return failure("malformed call");
		const entry = entries.get(keyId(captured.key));
		if (!entry || !sameKey$1(entry.key, captured.key)) return failure("missing runtime configuration");
		try {
			return launch(captured.call, entry);
		} catch {
			return failure("invalid call");
		}
	}
	async function finishClose(prior, runs) {
		if (prior !== void 0) await prior.then(() => void 0, () => void 0);
		await Promise.all(runs.map((promise) => promise.then(() => void 0, () => void 0)));
		stopAll();
		let failed = false;
		const records = [...terminals.values(), ...pending];
		await Promise.all(records.map(async (record) => {
			try {
				if ((await stoppedOf(record)).kind === "unknown") {
					failed = true;
					record.stop = void 0;
				}
			} catch {
				failed = true;
				record.stop = void 0;
			}
		}));
		if (failed) return "unknown";
		terminals.clear();
		pending.clear();
		return "stopped";
	}
	function close() {
		if (closing) return closing;
		closed = true;
		for (const state of terminals.values()) state.gate.open = false;
		for (const item of [...active]) try {
			item.controller.abort();
		} catch {}
		stopAll();
		const guarded = finishClose(starting, [...active].map((item) => item.settled)).then((status) => {
			if (status === "unknown") closing = void 0;
			return status;
		}, () => {
			closing = void 0;
			return "unknown";
		});
		closing = guarded;
		return guarded;
	}
	return Object.freeze({
		start,
		run,
		close
	});
}
//#endregion
//#region packages/execution/src/web.ts
const native = Object.freeze({
	source: "dsh-native",
	owner: "dsh.web",
	service: "web",
	executor: "web"
});
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function authorizeWeb(binding, name) {
	try {
		if (!isRecord(binding) || name !== "web_search" && name !== "web_fetch") return false;
		if (!isRecord(binding.web) || !Object.hasOwn(binding.web, name)) return false;
		const key = binding.web[name];
		if (!isRecord(key) || key.source !== native.source || key.owner !== native.owner || key.name !== name) return false;
		const snapshot = binding.snapshot;
		if (!isRecord(snapshot)) return false;
		const capability = snapshot.tools.find((candidate) => {
			if (!isRecord(candidate) || !isRecord(candidate.capability)) return false;
			const capabilityKey = candidate.capability.key;
			return isRecord(capabilityKey) && capabilityKey.source === native.source && capabilityKey.owner === native.owner && capabilityKey.name === name;
		})?.capability;
		if (!isRecord(capability) || capability.service !== native.service || capability.executor !== native.executor) return false;
		return decide(binding.snapshot, {
			context: binding.context,
			key,
			effects: [{ effect: "web" }]
		}).verdict === "allow";
	} catch {
		return false;
	}
}
//#endregion
//#region packages/execution/src/session.ts
const REASON = {
	closed: "session closed",
	malformed: "malformed call",
	malformedContext: "malformed context",
	foreign: "foreign context",
	malformedTool: "malformed tool",
	duplicate: "duplicate call",
	expired: "expired call",
	tool: "unsupported tool",
	service: "wrong service",
	denied: "read denied",
	ask: "read requires approval",
	failed: "read failed",
	binding: "invalid session binding",
	publishDenied: "publish denied",
	publishAsk: "publish requires approval",
	publishFailed: "publish failed",
	publishChanged: "publish failed after target changed",
	publishUncertain: "publish failed; target state is uncertain",
	runFailed: "run failed",
	halted: "session halted"
};
const MAX_CALL_ID_BYTES = 512;
const MAX_CALLS = 65536;
const MAX_REJECTIONS = 65536;
const MAX_ARGS$1 = 512;
const MAX_ARG = 8192;
const MAX_ARG_BYTES$1 = 65536;
const MAX_DATA = 1048576;
const refuse$1 = (reason) => ({
	ok: false,
	reason
});
const reject = (reason) => Promise.reject(new Error(reason));
function publishFailure(error) {
	const effect = error instanceof PublishFailure ? error.effect : "none";
	if (effect === "none") return refuse$1(REASON.publishFailed);
	return {
		ok: false,
		reason: effect === "applied" ? REASON.publishChanged : REASON.publishUncertain,
		effect
	};
}
function own$1(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
	const output = {};
	try {
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = typeof key === "string" ? Object.getOwnPropertyDescriptor(value, key) : void 0;
			if (!descriptor || !("value" in descriptor)) return void 0;
			Object.defineProperty(output, key, {
				value: descriptor.value,
				enumerable: true,
				configurable: true,
				writable: true
			});
		}
	} catch {
		return;
	}
	return output;
}
function exact$1(value, keys) {
	const output = own$1(value);
	return output && Object.keys(output).length === keys.length && keys.every((key) => Object.hasOwn(output, key)) ? output : void 0;
}
const has = (fields, keys) => keys.every((key) => Object.hasOwn(fields, key));
const text = (value) => typeof value === "string" && value.length > 0;
const version = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const integer = (value) => typeof value === "number" && Number.isSafeInteger(value);
const guardKeys = [
	"host",
	"session",
	"generation",
	"product"
];
const leaderKeys = [
	...guardKeys,
	"teamRoot",
	"role"
];
const memberKeys = [...leaderKeys, "member"];
const fileKeys = [
	"context",
	"key",
	"service",
	"callId",
	"target",
	"deadline"
];
const runKeys = [
	"context",
	"key",
	"service",
	"callId",
	"deadline",
	"kind"
];
function readContext(value) {
	const fields = exact$1(value, [
		"subject",
		"workspace",
		"revision"
	]);
	const workspace = fields?.workspace, revision = fields?.revision, subject = fields ? own$1(fields.subject) : void 0;
	if (!fields || !subject || !text(workspace) || !version(revision)) return void 0;
	try {
		canonicalPath(".", workspace);
	} catch {
		return;
	}
	const { host, session, generation, product, teamRoot, role, member } = subject;
	if (!text(host) || !text(session) || !version(generation)) return void 0;
	const keys = product === "guard" ? guardKeys : product === "team" && text(teamRoot) ? role === "leader" ? leaderKeys : role === "member" && text(member) ? memberKeys : void 0 : void 0;
	if (!keys || Object.keys(subject).length !== keys.length || !keys.every((key) => Object.hasOwn(subject, key))) return void 0;
	return Object.freeze({
		subject: Object.freeze(subject),
		workspace,
		revision
	});
}
function readKey(value) {
	const fields = exact$1(value, [
		"source",
		"owner",
		"name"
	]), source = fields?.source, owner = fields?.owner, name = fields?.name;
	return text(source) && text(owner) && text(name) ? Object.freeze({
		source,
		owner,
		name
	}) : void 0;
}
const sameKey = (left, right) => left.source === right.source && left.owner === right.owner && left.name === right.name;
function sameContext(left, right) {
	const a = left.subject, b = right.subject;
	if (left.workspace !== right.workspace || left.revision !== right.revision || a.host !== b.host || a.session !== b.session || a.generation !== b.generation || a.product !== b.product) return false;
	if (a.product === "guard" || b.product === "guard") return a.product === b.product;
	if (a.teamRoot !== b.teamRoot || a.role !== b.role) return false;
	if (a.role === "member" && b.role === "member" && a.member !== b.member) return false;
	return true;
}
function callIdentifier(value) {
	return text(value) && !value.includes("\0") && Buffer.byteLength(value, "utf8") <= MAX_CALL_ID_BYTES;
}
function strings(value) {
	if (!Array.isArray(value)) return void 0;
	try {
		const descriptor = Object.getOwnPropertyDescriptor(value, "length");
		if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "number" || !Number.isSafeInteger(descriptor.value) || descriptor.value < 0 || descriptor.value > MAX_ARGS$1) return void 0;
		const items = [];
		let bytes = 0;
		for (let index = 0; index < descriptor.value; index += 1) {
			const entry = Object.getOwnPropertyDescriptor(value, String(index));
			if (!entry || !("value" in entry) || typeof entry.value !== "string" || entry.value.includes("\0")) return void 0;
			const size = Buffer.byteLength(entry.value, "utf8");
			bytes += size;
			if (size > MAX_ARG || bytes > MAX_ARG_BYTES$1) return void 0;
			items.push(entry.value);
		}
		return Object.freeze(items);
	} catch {
		return;
	}
}
function readFileCall(fields) {
	if (!has(fields, fileKeys)) return REASON.malformed;
	const context = readContext(fields.context), key = readKey(fields.key), { service, callId, target, deadline } = fields;
	if (!context) return REASON.malformedContext;
	if (!key) return REASON.malformedTool;
	if (!text(service) || !callIdentifier(callId) || !text(target) || !integer(deadline)) return REASON.malformed;
	return {
		context,
		key,
		service,
		callId,
		target,
		deadline
	};
}
function readRunCall(fields) {
	if (!has(fields, runKeys)) return REASON.malformed;
	const context = readContext(fields.context), key = readKey(fields.key);
	if (!context) return REASON.malformedContext;
	if (!key) return REASON.malformedTool;
	const { service, callId, deadline, kind, args, data, signal } = fields;
	if (!text(service) || !callIdentifier(callId) || !integer(deadline) || kind !== "process" && kind !== "send" && kind !== "temporary") return REASON.malformed;
	if (signal !== void 0) try {
		if (!(signal instanceof AbortSignal)) return REASON.malformed;
	} catch {
		return REASON.malformed;
	}
	const control = signal === void 0 ? {} : { signal };
	if (kind === "process") {
		const safeArgs = args === void 0 ? Object.freeze([]) : strings(args);
		if (!safeArgs || data !== void 0) return REASON.malformed;
		return Object.freeze({
			context,
			key,
			service,
			callId,
			deadline,
			kind,
			args: safeArgs,
			...control
		});
	}
	if (args !== void 0 || typeof data !== "string" || data.includes("\0") || Buffer.byteLength(data, "utf8") > (kind === "temporary" ? MAX_ARG : MAX_DATA)) return REASON.malformed;
	return Object.freeze({
		context,
		key,
		service,
		callId,
		deadline,
		kind,
		data,
		...control
	});
}
function bound(tools, key) {
	try {
		return tools.find((item) => sameKey(item.capability.key, key));
	} catch {
		return;
	}
}
function replacementRefusal(current, next) {
	const a = current.subject, b = next.subject;
	if (a.host !== b.host || a.session !== b.session || a.product !== b.product) return "replacement requires the same session subject";
	if (a.product === "guard" || b.product === "guard") return next.subject.generation > current.subject.generation ? void 0 : "replacement requires a newer generation";
	if (a.teamRoot !== b.teamRoot || a.role !== b.role || a.role === "member" && b.role === "member" && a.member !== b.member) return "replacement requires the same session subject";
	return next.subject.generation > current.subject.generation ? void 0 : "replacement requires a newer generation";
}
function verifiedBinding(binding, snapshot) {
	const raw = own$1(snapshot), context = readContext(raw?.context), bindingContext = readContext(binding);
	if (!raw || !Array.isArray(raw.tools) || !context || !bindingContext || !sameContext(context, bindingContext)) return void 0;
	return {
		context,
		tools: raw.tools
	};
}
function openSession(binding, snapshot, services) {
	const verified = verifiedBinding(binding, snapshot);
	if (!verified) throw new Error(REASON.binding);
	const { context, tools } = verified;
	const used = /* @__PURE__ */ new Set(), rejected = /* @__PURE__ */ new Set();
	let closed = false, halted = false, closing;
	let activation = "idle", starting, startFailed = false;
	function failStop() {
		halted = true;
		if (!closed) activation = "failed";
	}
	const invocation = createInvocations(context, snapshot, services, failStop);
	const known = (id) => used.has(id) || rejected.has(id);
	function rememberRejected(id) {
		if (known(id)) return;
		if (rejected.size >= MAX_REJECTIONS) {
			failStop();
			return;
		}
		rejected.add(id);
	}
	function reserve(id) {
		if (known(id)) return "duplicate";
		if (used.size >= MAX_CALLS) return "full";
		used.add(id);
		return "ok";
	}
	function close() {
		if (closing) return closing;
		closed = true;
		used.clear();
		rejected.clear();
		let result = Promise.resolve("unknown");
		try {
			result = Promise.resolve(invocation.close());
		} catch {}
		const unknown = () => {
			closing = void 0;
			return "unknown";
		};
		closing = result.then((status) => status === "stopped" ? "stopped" : unknown(), unknown);
		return closing;
	}
	function start() {
		if (closed) return reject(REASON.closed);
		if (startFailed && starting) return starting;
		if (halted || activation === "failed") return reject(REASON.halted);
		if (starting) return starting;
		activation = "starting";
		try {
			starting = Promise.resolve(invocation.start()).then(() => {
				if (closed) throw new Error(REASON.closed);
				if (halted) throw new Error(REASON.halted);
				activation = "ready";
			}, (error) => {
				startFailed = true;
				if (!closed) {
					halted = true;
					activation = "failed";
				}
				throw error;
			});
		} catch (error) {
			startFailed = true;
			halted = true;
			activation = "failed";
			starting = Promise.reject(error);
		}
		return starting;
	}
	function authorizeFile(fields, effect, denied, ask, full) {
		const parsed = readFileCall(fields);
		if (typeof parsed === "string") return refuse$1(parsed);
		if (known(parsed.callId)) return refuse$1(REASON.duplicate);
		const rejectedCall = (reason) => {
			rememberRejected(parsed.callId);
			return refuse$1(reason);
		};
		if (parsed.deadline <= Date.now()) return rejectedCall(REASON.expired);
		if (!sameContext(parsed.context, context)) return rejectedCall(REASON.foreign);
		const tool = bound(tools, parsed.key);
		if (!tool) return rejectedCall(REASON.tool);
		const capability = tool.capability;
		if (capability.executor !== "fs" || !Array.isArray(capability.effects) || !capability.effects.includes(effect)) return rejectedCall(REASON.tool);
		if (capability.service !== parsed.service) return rejectedCall(REASON.service);
		let path;
		try {
			path = canonicalPath(parsed.target, context.workspace);
		} catch {
			return rejectedCall(REASON.malformed);
		}
		const decision = decide(snapshot, {
			context: parsed.context,
			key: parsed.key,
			effects: [{
				effect,
				target: path
			}]
		});
		if (decision.verdict !== "allow") return rejectedCall(decision.verdict === "ask" ? ask : denied);
		const reserved = reserve(parsed.callId);
		if (reserved !== "ok") return refuse$1(reserved === "duplicate" ? REASON.duplicate : full);
		return {
			path,
			key: capability.key,
			deadline: parsed.deadline
		};
	}
	function prepareRead(call) {
		if (closed) return refuse$1(REASON.closed);
		if (halted) return refuse$1(REASON.failed);
		try {
			const fields = own$1(call);
			if (!fields) return refuse$1(REASON.malformed);
			const admission = authorizeFile(fields, "read", REASON.denied, REASON.ask, REASON.failed);
			if (!("path" in admission)) return admission;
			const validate = () => !closed && !halted && admission.deadline > Date.now() && decide(snapshot, {
				context,
				key: admission.key,
				effects: [{
					effect: "read",
					target: admission.path
				}]
			}).verdict === "allow";
			return {
				path: admission.path,
				validate
			};
		} catch {
			return refuse$1(REASON.failed);
		}
	}
	function read(call) {
		const prepared = prepareRead(call);
		if ("ok" in prepared) return prepared;
		try {
			return {
				ok: true,
				value: readBoundFile(prepared.path, prepared.validate)
			};
		} catch {
			return refuse$1(REASON.failed);
		}
	}
	function readVersioned(call) {
		const prepared = prepareRead(call);
		if ("ok" in prepared) return prepared;
		try {
			const result = readBoundFileVersioned(prepared.path, prepared.validate);
			return {
				ok: true,
				value: result.value,
				version: result.version
			};
		} catch {
			return refuse$1(REASON.failed);
		}
	}
	function authorizePublish(fields, content, mode) {
		const admission = authorizeFile(fields, "write", REASON.publishDenied, REASON.publishAsk, REASON.publishFailed);
		if (!("path" in admission)) return admission;
		if (mode === "replace") return refuse$1(REASON.publishFailed);
		const validateParent = (candidate) => !closed && !halted && admission.deadline > Date.now() && decide(snapshot, {
			context,
			key: admission.key,
			effects: [{
				effect: "write",
				target: candidate
			}]
		}).verdict === "allow";
		const validate = () => validateParent(admission.path);
		return {
			path: admission.path,
			validate,
			validateParent,
			content,
			mode
		};
	}
	function publish(call) {
		if (closed) return refuse$1(REASON.closed);
		if (halted) return refuse$1(REASON.publishFailed);
		try {
			const fields = own$1(call);
			if (!fields) return refuse$1(REASON.malformed);
			const content = fields.content, mode = fields.mode;
			if (typeof content !== "string" || mode !== "create" && mode !== "replace" && mode !== "overwrite") return refuse$1(REASON.malformed);
			const prepared = authorizePublish(fields, content, mode);
			if ("ok" in prepared) return prepared;
			publishBoundFile(prepared.path, prepared.content, prepared.mode, prepared.validate, prepared.validateParent);
			return {
				ok: true,
				value: ""
			};
		} catch (error) {
			return publishFailure(error);
		}
	}
	function publishVersioned(call) {
		if (closed) return refuse$1(REASON.closed);
		if (halted) return refuse$1(REASON.publishFailed);
		try {
			const fields = own$1(call);
			if (!fields) return refuse$1(REASON.malformed);
			const content = fields.content, mode = fields.mode, expectedVersion = fields.expectedVersion;
			if (typeof content !== "string" || mode !== "create" && mode !== "overwrite") return refuse$1(REASON.malformed);
			if (mode === "create" && expectedVersion !== void 0) return refuse$1(REASON.malformed);
			if (expectedVersion !== void 0 && typeof expectedVersion !== "string") return refuse$1(REASON.malformed);
			const prepared = authorizePublish(fields, content, mode);
			if ("ok" in prepared) return prepared;
			return {
				ok: true,
				value: "",
				version: publishBoundFileVersioned(prepared.path, prepared.content, prepared.mode, prepared.validate, expectedVersion, prepared.validateParent)
			};
		} catch (error) {
			return publishFailure(error);
		}
	}
	function blocked(kind) {
		return closed || halted || activation === "failed" || activation === "starting" || kind === "send" && activation !== "ready";
	}
	function run(call) {
		if (closed) return reject(REASON.closed);
		if (halted) return reject(REASON.runFailed);
		const fields = own$1(call);
		if (!fields) return reject(REASON.malformed);
		const parsed = readRunCall(fields);
		if (typeof parsed === "string") return reject(parsed);
		if (known(parsed.callId)) return reject(REASON.duplicate);
		const rejectedCall = (reason) => {
			rememberRejected(parsed.callId);
			return reject(reason);
		};
		if (parsed.deadline <= Date.now()) return rejectedCall(REASON.expired);
		if (!sameContext(parsed.context, context)) return rejectedCall(REASON.foreign);
		const tool = bound(tools, parsed.key);
		if (!tool) return rejectedCall(REASON.tool);
		if (tool.capability.service !== parsed.service) return rejectedCall(REASON.service);
		if (tool.capability.executor !== (parsed.kind === "process" ? "process" : "terminal")) return rejectedCall(REASON.tool);
		if (blocked(parsed.kind)) return rejectedCall(REASON.runFailed);
		const admitted = reserve(parsed.callId);
		if (admitted !== "ok") return reject(admitted === "duplicate" ? REASON.duplicate : REASON.runFailed);
		try {
			return Promise.resolve(invocation.run(parsed));
		} catch {
			return reject(REASON.runFailed);
		}
	}
	function replace(binding, snapshot, services) {
		if (closed) return reject(REASON.closed);
		if (halted || activation === "failed") return reject(REASON.halted);
		const verified = verifiedBinding(binding, snapshot);
		if (!verified) return reject(REASON.binding);
		const refusal = replacementRefusal(context, verified.context);
		if (refusal) return reject(refusal);
		return close().then(async (status) => {
			if (status !== "stopped" || halted) throw new Error("session closure not confirmed");
			const fresh = openSession(binding, snapshot, services);
			try {
				await fresh.start();
				return fresh;
			} catch (error) {
				await fresh.close();
				throw error;
			}
		});
	}
	return Object.freeze({
		publish,
		publishVersioned,
		read,
		readVersioned,
		start,
		run,
		replace,
		close
	});
}
//#endregion
//#region packages/dsh-adapter/src/services.ts
function runtimeFiles(files) {
	const bash = files.canonical("/usr/bin/bash");
	const loader = "/lib64/ld-linux-x86-64.so.2", target = files.canonical(loader);
	const loaderNames = [.../* @__PURE__ */ new Set([loader, target])];
	const read = /* @__PURE__ */ new Set([bash, ...loaderNames]);
	for (const library of ["libc.so.6", "libtinfo.so.6"]) {
		const path = "/usr/lib/x86_64-linux-gnu/" + library;
		read.add(path);
		read.add(files.canonical(path));
	}
	return {
		loader: target,
		loaderNames,
		bash,
		read: [...read].sort()
	};
}
function searchProgram(path, loader, loaderNames, name, invokedAs) {
	return {
		path,
		loader,
		...invokedAs !== void 0 && invokedAs !== path ? { invokedAs } : {},
		capability: {
			key: {
				source: "native",
				owner: "dsh.fs-search",
				name
			},
			service: "search",
			executor: "process",
			effects: ["read", "execute"],
			runtime: {
				read: [path, ...loaderNames],
				write: []
			}
		}
	};
}
async function installedPrograms(assets, bundle = typeof __DSH_LINUX_BUNDLE__ === "undefined" ? void 0 : __DSH_LINUX_BUNDLE__) {
	if (!bundle || process.platform !== "linux" || process.arch !== "x64") return void 0;
	const helper = assets.prepare(bundle.helper, bundle.sha256);
	const files = runtimeFiles(assets);
	const bash = {
		path: files.bash,
		loader: files.loader,
		capability: {
			key: {
				source: "native",
				owner: "dsh.bash-persistent",
				name: "bash"
			},
			service: "pty",
			executor: "terminal",
			effects: [
				"read",
				"write",
				"execute"
			],
			runtime: {
				read: files.read,
				write: []
			}
		}
	};
	let grep;
	let glob;
	let rg;
	try {
		const invokedAs = await bundle.resolveRg();
		const canonical = assets.canonical(invokedAs);
		if (canonical.endsWith("/@vscode/ripgrep-linux-x64/bin/rg")) rg = {
			canonical,
			invokedAs
		};
	} catch {}
	if (rg !== void 0) {
		const search = assets.prepareSearch(rg.canonical);
		grep = searchProgram(search, files.loader, files.loaderNames, "grep", rg.invokedAs);
		glob = searchProgram(search, files.loader, files.loaderNames, "glob", rg.invokedAs);
	}
	return Object.freeze({
		helper,
		helperSha256: bundle.sha256,
		bash,
		...grep ? { grep } : {},
		...glob ? { glob } : {}
	});
}
function programEntries(programs, names, binding, callbacks) {
	const cwd = binding.context.workspace;
	return names.map((name) => {
		const program = programs[name];
		if (!program) throw new Error("managed program not installed");
		return {
			key: program.capability.key,
			resident: name === "bash" && !!callbacks,
			runtime: {
				namespaceProvider: "bwrap",
				helper: programs.helper,
				helperSha256: programs.helperSha256,
				cwd,
				program: program.path,
				executables: [program.path, program.loader],
				protectedRoots: binding.context.subject.product === "guard" ? [cwd.replace(/\/$/, "") + "/.dsh-guard"] : [],
				maxOutputBytes: 1048576,
				...name === "glob" ? { programLink: true } : {},
				...name === "bash" && callbacks ? {
					output: callbacks.output,
					onExit: callbacks.onExit
				} : {}
			}
		};
	});
}
const CALL_TTL_MS$1 = 15e3;
const MAX_TIMER_DELAY_MS = 2147483647;
const MAX_ARGS = 512;
const MAX_ARG_BYTES = 8192;
const MAX_ARGS_BYTES = 65536;
const REGEXP_PREFIX = "--regexp=";
const GLOB_PREFIX = "--glob=";
const REFUSED = "guarded native grep refused process execution outside its boundary";
const INVALID = "guarded native grep received an unsupported subprocess request";
const UNCONFIRMED = "guarded packaged ripgrep execution was not confirmed";
const FAILED = "guarded packaged ripgrep did not complete cleanly";
function own(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
	try {
		const out = Object.create(null);
		for (const key of Reflect.ownKeys(value)) {
			if (typeof key !== "string") return void 0;
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (!descriptor || !("value" in descriptor)) return void 0;
			out[key] = descriptor.value;
		}
		return out;
	} catch {
		return;
	}
}
function exact(value, required, optional = []) {
	const fields = own(value);
	if (!fields) return void 0;
	const keys = Object.keys(fields);
	return required.every((key) => Object.hasOwn(fields, key)) && keys.every((key) => required.includes(key) || optional.includes(key)) ? fields : void 0;
}
function list(value) {
	if (!Array.isArray(value)) return void 0;
	try {
		const descriptor = Object.getOwnPropertyDescriptor(value, "length");
		if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "number" || !Number.isSafeInteger(descriptor.value) || descriptor.value < 0 || descriptor.value > 513) return void 0;
		const size = descriptor.value;
		const out = [];
		for (let index = 0; index < size; index += 1) {
			const entry = Object.getOwnPropertyDescriptor(value, String(index));
			if (!entry || !("value" in entry)) return void 0;
			out.push(entry.value);
		}
		return Object.freeze(out);
	} catch {
		return;
	}
}
function invalid() {
	throw new Error(INVALID);
}
function boundedArg(value) {
	return typeof value === "string" && value.length > 0 && !value.includes("\0") && Buffer.byteLength(value, "utf8") <= MAX_ARG_BYTES;
}
function signalOf(value) {
	try {
		if (!(value instanceof AbortSignal)) return void 0;
		Reflect.get(AbortSignal.prototype, "aborted", value);
		return value;
	} catch {
		return;
	}
}
function collectCap(value) {
	const fields = exact(value, ["maxBytes"], ["spill"]);
	const maxBytes = fields?.maxBytes;
	if (!fields || fields.spill !== void 0 || typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) return void 0;
	return maxBytes;
}
function globArguments(args) {
	const controls = [...args];
	const first = controls.indexOf("--no-config");
	if (first >= 0 && (controls.indexOf("--") < 0 || first < controls.indexOf("--"))) controls.splice(first, 1);
	if (controls.shift() !== "--files") invalid();
	let filters = 0;
	while (controls[0]?.startsWith(GLOB_PREFIX)) if (!controls.shift()?.slice(7).trim() || ++filters > 3) invalid();
	if (!filters || controls.shift() !== "--sort=modified" || controls.shift() !== "--no-ignore" || controls.shift() !== "--hidden") invalid();
	while (controls[0]?.startsWith("--glob=!")) controls.shift();
	if (controls.length && (controls.length !== 2 || controls[0] !== "--" || !controls[1]?.trim())) invalid();
	return Object.freeze(first < 0 || args.indexOf("--") >= 0 && first > args.indexOf("--") ? ["--no-config", ...args] : args);
}
function createSearchBridge(session, context, key, current, program, workspace, invokedAs = program) {
	if (typeof current !== "function" || typeof program !== "string" || program.length === 0 || program.includes("\0") || typeof invokedAs !== "string" || invokedAs.length === 0 || invokedAs.includes("\0") || typeof workspace !== "string" || workspace.length === 0 || workspace.includes("\0")) throw new Error("invalid guarded native grep configuration");
	function parseArgs(value) {
		const raw = list(value);
		if (!raw || raw.length < 2 || raw[0] !== program && raw[0] !== invokedAs) invalid();
		const args = [];
		let bytes = 0;
		for (const item of raw.slice(1)) {
			if (!boundedArg(item)) invalid();
			bytes += Buffer.byteLength(item, "utf8");
			if (bytes > MAX_ARGS_BYTES) invalid();
			args.push(item);
		}
		if (args.length > MAX_ARGS) invalid();
		if (key.name === "glob") return globArguments(args);
		let noConfig = false;
		let json = false;
		let regexp = false;
		let glob = false;
		let separator = false;
		let target = false;
		for (const arg of args) {
			if (separator) {
				if (target || arg.trim().length === 0) invalid();
				target = true;
				continue;
			}
			if (arg === "--") separator = true;
			else if (arg === "--no-config") {
				if (noConfig) invalid();
				noConfig = true;
			} else if (arg === "--json") {
				if (json) invalid();
				json = true;
			} else if (arg.startsWith(REGEXP_PREFIX)) {
				if (regexp || arg.length === 9) invalid();
				regexp = true;
			} else if (arg.startsWith(GLOB_PREFIX)) {
				const include = arg.slice(7);
				if (glob || include.trim().length === 0 || include.startsWith("!")) invalid();
				glob = true;
			} else invalid();
		}
		if (!noConfig || !json || !regexp || !separator || !target) invalid();
		return Object.freeze(args);
	}
	function parseSpec(value) {
		const fields = exact(value, [
			"argv",
			"cwd",
			"stdio",
			"graceMs"
		], ["signal", "env"]);
		if (!fields || fields.cwd !== workspace || fields.env !== void 0) invalid();
		const graceMs = fields.graceMs;
		if (typeof graceMs !== "number" || !Number.isFinite(graceMs) || graceMs <= 0 || graceMs > MAX_TIMER_DELAY_MS) invalid();
		let signal;
		if (fields.signal !== void 0) {
			signal = signalOf(fields.signal);
			if (signal === void 0) invalid();
		}
		const stdio = exact(fields.stdio, [
			"stdin",
			"stdout",
			"stderr"
		], ["control"]);
		if (!stdio || stdio.stdin !== "ignore" || stdio.control !== void 0) invalid();
		const stdoutMax = collectCap(stdio.stdout);
		const stderrMax = collectCap(stdio.stderr);
		if (stdoutMax === void 0 || stderrMax === void 0) invalid();
		return {
			args: parseArgs(fields.argv),
			signal,
			stdoutMax
		};
	}
	function start(parsed) {
		const controller = new AbortController();
		let state = "pending";
		let failure;
		let stdoutBytes;
		let stderrBytes;
		let observed = false;
		let detach;
		const external = parsed.signal;
		if (external !== void 0) {
			const abort = () => {
				controller.abort();
			};
			external.addEventListener("abort", abort, { once: true });
			detach = () => {
				external.removeEventListener("abort", abort);
			};
			if (external.aborted) controller.abort();
		}
		const fail = (message, cause) => {
			const error = cause === void 0 ? new Error(message) : new Error(message, { cause });
			failure = error;
			state = "failed";
			throw error;
		};
		const done = (async () => {
			let receipt;
			try {
				receipt = await session.run({
					context,
					key,
					service: "search",
					callId: `${key.name}-bridge-${globalThis.crypto.randomUUID()}`,
					deadline: Date.now() + CALL_TTL_MS$1,
					kind: "process",
					args: parsed.args,
					signal: controller.signal
				});
			} catch (cause) {
				return fail(UNCONFIRMED, cause);
			} finally {
				detach?.();
				detach = void 0;
			}
			const fields = own(receipt);
			const kind = fields?.kind;
			if (fields !== void 0 && kind !== "unknown") observed = true;
			const output = fields?.output;
			if (!fields || kind !== "exit" || fields.code !== 0 && fields.code !== 1 || fields.truncated !== false || typeof output !== "string") return fail(FAILED);
			const bytes = Buffer.from(output, "utf8");
			if (bytes.length > parsed.stdoutMax) return fail(FAILED);
			stdoutBytes = bytes;
			stderrBytes = Buffer.alloc(0);
			state = "ok";
			return Object.freeze({
				exitCode: fields.code,
				signal: null
			});
		})();
		done.catch(() => void 0);
		const reader = (name) => Object.freeze({ readFrom(fromByte) {
			if (failure !== void 0) throw failure;
			const bytes = state === "ok" ? name === "stdout" ? stdoutBytes : stderrBytes : void 0;
			if (bytes === void 0) throw new Error(`collected ${name} is unavailable before the guarded process completes`);
			if (!Number.isSafeInteger(fromByte) || fromByte < 0 || fromByte > bytes.length) throw new RangeError("invalid collected-output offset");
			return Object.freeze({
				text: bytes.subarray(fromByte).toString("utf8"),
				nextOffset: bytes.length,
				lossy: false
			});
		} });
		async function waitForExit(bound) {
			const boundSignal = bound === void 0 ? void 0 : signalOf(bound);
			if (bound !== void 0 && boundSignal === void 0) throw new TypeError("invalid subprocess wait signal");
			if (boundSignal?.aborted === true) return false;
			let release;
			let stopped;
			if (boundSignal !== void 0) {
				const signal = boundSignal;
				stopped = new Promise((resolve) => {
					const onAbort = () => {
						resolve(false);
					};
					signal.addEventListener("abort", onAbort, { once: true });
					release = () => {
						signal.removeEventListener("abort", onAbort);
					};
				});
			}
			try {
				const drained = done.then(() => observed, () => observed);
				return stopped === void 0 ? await drained : await Promise.race([drained, stopped]);
			} finally {
				release?.();
			}
		}
		return Object.freeze({
			stdin: void 0,
			stdout: void 0,
			stderr: void 0,
			control: void 0,
			collected: Object.freeze({
				stdout: reader("stdout"),
				stderr: reader("stderr")
			}),
			done,
			terminate: () => {
				controller.abort();
			},
			waitForExit
		});
	}
	return Object.freeze({ spawn(spec) {
		let allowed = false;
		try {
			allowed = current() === true;
		} catch {
			allowed = false;
		}
		if (!allowed) throw new Error(REFUSED);
		const parsed = parseSpec(spec);
		if (parsed.signal?.aborted === true) {
			const error = /* @__PURE__ */ new Error("guarded native grep aborted before process creation");
			error.name = "AbortError";
			throw error;
		}
		return start(parsed);
	} });
}
//#endregion
//#region packages/dsh-adapter/src/dispose.ts
function utf8Bytes(value) {
	return Buffer.byteLength(value, "utf8");
}
function dropUtf8Prefix(text, minimumBytes) {
	let index = 0;
	let bytes = 0;
	while (index < text.length && bytes < minimumBytes) {
		const unit = text.charCodeAt(index);
		if (unit >= 55296 && unit <= 56319 && index + 1 < text.length) {
			const low = text.charCodeAt(index + 1);
			if (low >= 56320 && low <= 57343) {
				index += 2;
				bytes += 4;
				continue;
			}
		}
		index += 1;
		bytes += unit <= 127 ? 1 : unit <= 2047 ? 2 : 3;
	}
	return {
		text: text.slice(index),
		bytes
	};
}
var Utf8Tail = class {
	entries = [];
	totalBytes = 0;
	limitBytes;
	constructor(limitBytes) {
		this.limitBytes = limitBytes;
	}
	get size() {
		return this.totalBytes;
	}
	append(chunk) {
		if (chunk.length === 0) return false;
		if (this.limitBytes === 0) {
			this.clear();
			return true;
		}
		const index = this.entries.length - 1;
		const last = index >= 0 ? this.entries[index] : void 0;
		if (last !== void 0 && last.text.length > 0) {
			const finalUnit = last.text.charCodeAt(last.text.length - 1);
			const initialUnit = chunk.charCodeAt(0);
			if (finalUnit >= 55296 && finalUnit <= 56319 && initialUnit >= 56320 && initialUnit <= 57343) {
				const combined = last.text + chunk;
				const bytes = utf8Bytes(combined);
				this.totalBytes += bytes - last.bytes;
				this.entries[index] = {
					text: combined,
					bytes
				};
				return this.trim();
			}
		}
		const bytes = utf8Bytes(chunk);
		this.entries.push({
			text: chunk,
			bytes
		});
		this.totalBytes += bytes;
		return this.trim();
	}
	value() {
		if (this.entries.length === 0) return "";
		if (this.entries.length === 1) return this.entries[0]?.text ?? "";
		return this.entries.map((entry) => entry.text).join("");
	}
	take() {
		const value = this.value();
		this.clear();
		return value;
	}
	clear() {
		this.entries = [];
		this.totalBytes = 0;
	}
	trim() {
		let dropped = false;
		while (this.totalBytes > this.limitBytes) {
			const first = this.entries[0];
			if (first === void 0) {
				this.totalBytes = 0;
				break;
			}
			const excess = this.totalBytes - this.limitBytes;
			if (first.bytes <= excess) {
				this.entries.shift();
				this.totalBytes -= first.bytes;
			} else {
				const cut = dropUtf8Prefix(first.text, excess);
				if (cut.text.length === 0) this.entries.shift();
				else this.entries[0] = {
					text: cut.text,
					bytes: first.bytes - cut.bytes
				};
				this.totalBytes -= cut.bytes;
			}
			dropped = true;
		}
		return dropped;
	}
};
const SERVICE$1 = "pty";
const CALL_TTL_MS = 6e4;
const OUTPUT_BYTE_LIMIT = 1048576;
const SCROLLBACK_LINE_LIMIT = 2048;
const INITIAL_IDLE_MS = 250;
const IDLE_MS = 150;
const EMPTY_SEND_READ = Object.freeze({
	delta: "",
	truncated: false
});
const EXITED_STATUS = Object.freeze({
	kind: "exited",
	exitCode: null,
	signal: null
});
function nonNegativeInteger(value) {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function createResidentBridge(session, context, key, current) {
	let closing = false;
	let closed = false;
	let closePromise;
	let currentStatus = { kind: "running" };
	let active;
	let sequence = 0;
	const scrollback = [];
	let scrollbackBytes = 0;
	let scrollbackDropped = false;
	let skipLineFeed = false;
	const partial = new Utf8Tail(OUTPUT_BYTE_LIMIT);
	const unread = new Utf8Tail(OUTPUT_BYTE_LIMIT);
	let unreadTruncated = false;
	function snapshotStatus() {
		return currentStatus.kind === "running" ? { kind: "running" } : {
			kind: "exited",
			exitCode: currentStatus.exitCode,
			signal: currentStatus.signal
		};
	}
	function evictOldestLine() {
		const removed = scrollback.shift();
		if (removed === void 0) return;
		scrollbackBytes -= utf8Bytes(removed) + 1;
		scrollbackDropped = true;
	}
	function fitHistory() {
		while (scrollback.length > 0 && scrollbackBytes + partial.size > OUTPUT_BYTE_LIMIT) evictOldestLine();
	}
	function pushLine(line) {
		scrollback.push(line);
		scrollbackBytes += utf8Bytes(line) + 1;
		while (scrollback.length > SCROLLBACK_LINE_LIMIT || scrollbackBytes + partial.size > OUTPUT_BYTE_LIMIT) evictOldestLine();
	}
	function appendPartial(text) {
		if (text.length === 0) return;
		if (partial.append(text)) scrollbackDropped = true;
		fitHistory();
	}
	function appendScrollback(chunk) {
		let start = 0;
		if (skipLineFeed) {
			skipLineFeed = false;
			if (chunk.charCodeAt(0) === 10) start = 1;
		}
		let segmentStart = start;
		for (let index = start; index < chunk.length; index += 1) {
			const code = chunk.charCodeAt(index);
			if (code !== 10 && code !== 13) continue;
			if (index > segmentStart) appendPartial(chunk.slice(segmentStart, index));
			pushLine(partial.take());
			if (code === 13) {
				if (index + 1 < chunk.length) {
					if (chunk.charCodeAt(index + 1) === 10) index += 1;
				} else skipLineFeed = true;
			}
			segmentStart = index + 1;
		}
		if (segmentStart < chunk.length) appendPartial(chunk.slice(segmentStart));
	}
	function settle(operation, waitReason) {
		if (operation.settled) return;
		operation.settled = true;
		if (operation.timer !== void 0) {
			clearTimeout(operation.timer);
			operation.timer = void 0;
		}
		if (operation.detachAbort !== void 0) {
			operation.detachAbort();
			operation.detachAbort = void 0;
		}
		if (active === operation) active = void 0;
		const viewport = unread.take();
		const truncated = operation.truncated || unreadTruncated;
		unreadTruncated = false;
		operation.resolve(Object.freeze({
			viewport,
			waitReason,
			sessionStatus: snapshotStatus(),
			truncated
		}));
	}
	function arm(operation, delay) {
		if (operation.settled) return;
		if (operation.timer !== void 0) clearTimeout(operation.timer);
		operation.timer = setTimeout(() => {
			operation.timer = void 0;
			settle(operation, "inferred_idle");
		}, delay);
	}
	function touch(operation) {
		if (operation.settled || closing) return;
		arm(operation, IDLE_MS);
	}
	function collect(chunk) {
		if (closed || typeof chunk !== "string" || chunk.length === 0) return;
		if (unread.append(chunk)) unreadTruncated = true;
		appendScrollback(chunk);
		if (!closing && active !== void 0) touch(active);
	}
	function unavailable() {
		if (currentStatus.kind === "running") currentStatus = EXITED_STATUS;
		if (active !== void 0) settle(active, "session_exit");
	}
	function nextCallId() {
		sequence += 1;
		return `resident-pty-${Date.now().toString(36)}-${sequence.toString(36)}`;
	}
	function dispatch(data) {
		if (closed || closing || currentStatus.kind !== "running") {
			unavailable();
			return;
		}
		const call = Object.freeze({
			context,
			key,
			service: SERVICE$1,
			callId: nextCallId(),
			deadline: Date.now() + CALL_TTL_MS,
			kind: "send",
			data
		});
		let allowed = false;
		try {
			allowed = current();
		} catch {
			allowed = false;
		}
		if (!allowed) {
			unavailable();
			return;
		}
		let pendingReceipt;
		try {
			pendingReceipt = session.run(call);
		} catch {
			unavailable();
			return;
		}
		pendingReceipt.then((receipt) => {
			if (!closing && receipt.kind !== "sent") unavailable();
		}, () => {
			if (!closing) unavailable();
		});
	}
	function startSend(request) {
		if (closed || closing || currentStatus.kind !== "running") throw new Error("resident terminal session is closed");
		if (active !== void 0) throw new Error("resident terminal send is already active");
		if (!request || typeof request !== "object" || typeof request.text !== "string" || typeof request.submit !== "boolean") throw new TypeError("invalid terminal send request");
		const signal = request.signal;
		if (signal !== void 0) {
			let valid = false;
			try {
				valid = signal instanceof AbortSignal;
			} catch {
				valid = false;
			}
			if (!valid) throw new TypeError("invalid terminal send signal");
		}
		const { promise: done, resolve, reject } = Promise.withResolvers();
		const operation = {
			done,
			resolve,
			reject,
			settled: false,
			truncated: false,
			cancelRequested: false,
			timer: void 0,
			detachAbort: void 0,
			readOutput() {
				if (operation.settled) return EMPTY_SEND_READ;
				const delta = unread.take();
				const truncated = unreadTruncated;
				unreadTruncated = false;
				if (truncated) operation.truncated = true;
				return Object.freeze({
					delta,
					truncated
				});
			},
			cancel() {
				if (operation.settled) return false;
				if (!operation.cancelRequested) {
					operation.cancelRequested = true;
					if (!closed && !closing) dispatch("");
				}
				return true;
			}
		};
		active = operation;
		arm(operation, INITIAL_IDLE_MS);
		if (signal !== void 0) {
			if (signal.aborted) {
				settle(operation, "timeout");
				return operation;
			}
			const onAbort = () => {
				if (operation.settled || closing) return;
				operation.cancel();
				settle(operation, "timeout");
			};
			signal.addEventListener("abort", onAbort, { once: true });
			operation.detachAbort = () => signal.removeEventListener("abort", onAbort);
		}
		const data = request.text + (request.submit ? "\n" : "");
		if (!signal?.aborted && data.length > 0) dispatch(data);
		return operation;
	}
	function read(request) {
		const options = request !== null && typeof request === "object" ? request : void 0;
		const requestedOffset = options !== void 0 && nonNegativeInteger(options.offset) ? options.offset : 0;
		const requestedCount = options !== void 0 && nonNegativeInteger(options.count) ? options.count : SCROLLBACK_LINE_LIMIT;
		const lines = [...scrollback, partial.value()];
		const totalLines = lines.length;
		const offset = Math.min(requestedOffset, totalLines);
		const count = Math.min(requestedCount, SCROLLBACK_LINE_LIMIT);
		const end = Math.max(0, totalLines - offset);
		const begin = Math.max(0, end - count);
		const page = lines.slice(begin, end);
		return {
			text: page.join("\n"),
			totalLines,
			lineBegin: totalLines - end,
			lineEnd: totalLines - begin,
			truncated: scrollbackDropped || begin > 0 || requestedCount > count && page.length === count
		};
	}
	function close(reason) {
		if (closePromise !== void 0) return closePromise;
		closing = true;
		if (active !== void 0) {
			if (active.timer !== void 0) {
				clearTimeout(active.timer);
				active.timer = void 0;
			}
			if (active.detachAbort !== void 0) {
				active.detachAbort();
				active.detachAbort = void 0;
			}
		}
		const attempt = (async () => {
			let result = "unknown";
			try {
				result = await session.close();
			} catch {
				result = "unknown";
			}
			if (result !== "stopped") {
				const error = /* @__PURE__ */ new Error("resident terminal cleanup was not confirmed: " + reason);
				if (active) {
					active.settled = true;
					active.reject(error);
					active = void 0;
				}
				throw error;
			}
			if (currentStatus.kind === "running") currentStatus = EXITED_STATUS;
			closed = true;
			if (active !== void 0) settle(active, "session_exit");
		})();
		closePromise = attempt;
		attempt.then(void 0, () => {
			if (closePromise === attempt) closePromise = void 0;
		});
		return attempt;
	}
	function takeInitialOutput() {
		const text = unread.take();
		const truncated = unreadTruncated;
		unreadTruncated = false;
		return Object.freeze({
			text,
			truncated
		});
	}
	return Object.freeze({
		output: collect,
		exited(code) {
			if (closing || closed || currentStatus.kind !== "running") return;
			currentStatus = {
				kind: "exited",
				exitCode: code,
				signal: null
			};
			if (active) settle(active, "session_exit");
		},
		startSend,
		read,
		status: snapshotStatus,
		close,
		takeInitialOutput
	});
}
function webLifetime() {
	const active = /* @__PURE__ */ new Map();
	let suspended = false;
	function revoke(owner) {
		const calls = [...active].filter(([, v]) => owner === void 0 || owner === v.owner);
		for (const [abort] of calls) abort.abort();
		return Promise.all(calls.map(([, v]) => v.done)).then(() => void 0);
	}
	async function run(owner, caller, invoke) {
		if (suspended || caller !== void 0 && !(caller instanceof AbortSignal)) throw new Error("managed web refused");
		const control = new AbortController();
		const signal = caller === void 0 ? control.signal : AbortSignal.any([control.signal, caller]);
		signal.throwIfAborted();
		let resolve;
		const promise = new Promise((finish) => {
			resolve = finish;
		});
		active.set(control, {
			owner,
			done: promise
		});
		try {
			const result = await invoke(signal);
			signal.throwIfAborted();
			return result;
		} finally {
			active.delete(control);
			resolve();
		}
	}
	return {
		run,
		revoke: (owner) => revoke(owner),
		suspend() {
			suspended = true;
			return revoke();
		}
	};
}
function nativeLifetime(programs) {
	const stopping = /* @__PURE__ */ new Map();
	const checks = /* @__PURE__ */ new Set();
	let timer;
	function monitor(check) {
		checks.add(check);
		timer ??= setInterval(() => {
			for (const run of checks) run();
		}, 1e3).unref();
	}
	function forget(check) {
		checks.delete(check);
		if (!checks.size) {
			clearInterval(timer);
			timer = void 0;
		}
	}
	function open(binding, current) {
		const selected = [];
		for (const { capability } of binding.snapshot.tools) {
			if (capability.executor !== "process" && capability.executor !== "terminal") continue;
			const { name, owner, source } = capability.key;
			if (name !== "grep" && name !== "glob" && name !== "bash") throw new Error("unsupported program");
			const expected = programs?.[name]?.capability;
			if (!expected || expected.key.owner !== owner || expected.key.source !== source || expected.key.name !== name || expected.service !== capability.service || expected.executor !== capability.executor) throw new Error("unregistered program");
			selected.push(name);
		}
		let resident;
		const context = binding.context;
		const id = context.subject.product === "guard" ? context.workspace : context.subject.session;
		const entries = selected.length && programs ? programEntries(programs, selected, binding, {
			output: (data) => resident?.output(data),
			onExit: (code) => resident?.exited(code)
		}) : void 0;
		const session = openSession(context, binding.snapshot, entries ? { entries } : void 0);
		const previous = stopping.get(id);
		let running = !entries && !previous, closed = false;
		let end;
		const active = () => !closed && running && current();
		const bridgeFor = (name) => {
			if (!selected.includes(name)) return void 0;
			const program = programs?.[name];
			return program === void 0 ? void 0 : createSearchBridge(session, context, program.capability.key, active, program.path, context.workspace, program.invokedAs);
		};
		const search = bridgeFor("grep");
		const glob = bridgeFor("glob");
		if (selected.includes("bash") && programs?.bash) resident = createResidentBridge(session, context, programs.bash.capability.key, active);
		async function preflight() {
			for (const [name, program] of [["grep", programs?.grep], ["glob", programs?.glob]]) {
				if (!program || !selected.includes(name)) continue;
				const result = await session.run({
					context,
					key: program.capability.key,
					service: "search",
					kind: "process",
					args: ["--version"],
					callId: name + "-preflight",
					deadline: Date.now() + 1e4
				});
				if (result.kind !== "exit" || result.code !== 0 || !/^ripgrep\s/.test(result.output)) throw new Error("search runtime unavailable");
			}
		}
		const close = () => {
			if (end) return end;
			closed = true;
			forget(watch);
			const stop = resident ? resident.close("managed session retired") : session.close().then((status) => {
				if (status !== "stopped") throw new Error("managed cleanup could not be verified");
			});
			end = Promise.all([stopping.get(id), stop]).then(() => void 0);
			if (entries || previous) {
				stopping.set(id, end);
				end.then(() => {
					if (stopping.get(id) === end) stopping.delete(id);
				}, () => void 0);
			}
			return end;
		};
		const started = running ? Promise.resolve() : Promise.resolve(previous).then(async () => {
			if (closed || !current()) throw new Error("managed launch cancelled");
			await session.start();
			await preflight();
			if (closed || !current()) throw new Error("managed session changed during launch");
			running = true;
			if (resident) monitor(watch);
		});
		started.catch(() => close()).catch(() => void 0);
		const live = () => running && !closed && (!resident || resident.status().kind === "running");
		async function ready() {
			try {
				await started;
				if (resident) await session.start();
				if (!live() || !current()) throw new Error("managed session unavailable");
			} catch (error) {
				await close();
				throw error;
			}
		}
		function watch() {
			ready().catch(() => void 0);
		}
		return Object.freeze({
			session,
			programs: selected,
			ready,
			close,
			running: live,
			...search ? { search } : {},
			...glob ? { glob } : {},
			...resident ? { terminal: resident } : {}
		});
	}
	const published = /* @__PURE__ */ new Map();
	function select(agent, session) {
		const publication = published.get(agent);
		if (publication) publication.session = session;
	}
	function detach(agent, session) {
		const publication = published.get(agent);
		if (publication?.session === session) delete publication.session;
	}
	function publish(agent, id, dispatch, current) {
		if (!id || published.has(agent)) throw new Error("duplicate managed terminal");
		const session = dispatch(false);
		if (session !== current() || !session.terminal) throw new Error("managed terminal unavailable");
		const publication = {
			id,
			session
		};
		const selected = () => published.get(agent) === publication && current() === publication.session ? publication.session : void 0;
		const terminal = (finalRead = false) => {
			const active = selected();
			if (!active?.terminal || dispatch(finalRead) !== active) throw new Error("managed terminal retired");
			return active.terminal;
		};
		const initial = session.terminal.takeInitialOutput();
		published.set(agent, publication);
		return Object.freeze({
			motd: initial.text,
			startSend: (request) => terminal().startSend(request),
			read: (request) => terminal(true).read(request),
			status() {
				const active = selected();
				const status = active?.terminal?.status();
				return status && (status.kind === "exited" || active?.running()) ? status : EXITED_STATUS;
			},
			async signal() {
				throw new Error("managed terminal signal unsupported");
			},
			async close() {
				if (published.get(agent) !== publication) return;
				const target = publication.session;
				await selected()?.close();
				if (published.get(agent) === publication && publication.session === target) published.delete(agent);
			}
		});
	}
	async function drain(terminals) {
		const closing = [...stopping.values()];
		if (terminals) for (const [owner, { id }] of published) closing.push(terminals.kill(owner, id, "managed preset disposed").then(() => void 0));
		if ((await Promise.allSettled(closing)).some((item) => item.status === "rejected")) throw new Error("managed cleanup failed");
	}
	return {
		open,
		publish,
		select,
		detach,
		drain
	};
}
//#endregion
//#region packages/dsh-adapter/src/identity.ts
const DENIED = "managed read refused";
const WEB_DENIED = "managed web refused";
const WEB_NAMES = ["web_search", "web_fetch"];
function refuse() {
	throw new Error(DENIED);
}
function refuseWeb() {
	throw new Error(WEB_DENIED);
}
function present(value) {
	return typeof value === "object" && value !== null || typeof value === "function";
}
function record$2(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isWebName(value) {
	return value === "web_search" || value === "web_fetch";
}
function bindingCurrent(binding) {
	const current = binding.current;
	return current === void 0 || typeof current === "function" && current() === true;
}
function snapshotHasTool(snapshot, key) {
	try {
		if (!record$2(snapshot)) return false;
		const tools = snapshot.tools;
		if (!Array.isArray(tools)) return false;
		for (const item of tools) {
			if (!record$2(item) || !record$2(item.capability)) continue;
			const actual = item.capability.key;
			if (!record$2(actual)) continue;
			if (actual.source === key.source && actual.owner === key.owner && actual.name === key.name) return true;
		}
	} catch {}
	return false;
}
function webKey(map, name) {
	if (!record$2(map)) return void 0;
	const key = map[name];
	if (!record$2(key)) return void 0;
	const { source, owner, name: actual } = key;
	if (typeof source !== "string" || !source.length || typeof owner !== "string" || !owner.length || actual !== name) return void 0;
	return key;
}
function freezeBinding(source) {
	const key = source.key, current = source.current, sourceWeb = source.web, admit = source.admit, declaredTools = source.declaredTools;
	if (admit !== void 0 && (source.context.subject.product !== "team" || typeof admit !== "function")) refuse();
	if (current !== void 0 && typeof current !== "function") refuse();
	const copiedKey = Object.freeze({
		source: key.source,
		owner: key.owner,
		name: key.name
	});
	const copy = {
		context: source.context,
		snapshot: source.snapshot,
		key: copiedKey,
		service: source.service,
		...current === void 0 ? {} : { current },
		...admit === void 0 ? {} : { admit },
		...declaredTools === void 0 ? {} : { declaredTools }
	};
	if (sourceWeb === void 0) return Object.freeze(copy);
	const web = {};
	for (const name of WEB_NAMES) {
		const entry = webKey(sourceWeb, name);
		if (entry) web[name] = Object.freeze({
			source: entry.source,
			owner: entry.owner,
			name: entry.name
		});
	}
	return Object.freeze({
		...copy,
		web: Object.freeze(web)
	});
}
//#endregion
//#region packages/dsh-adapter/src/visibility.ts
const READ$1 = "read";
function hostWebOf(ctx) {
	try {
		const value = ctx.web;
		if (!present(value)) return void 0;
		const methods = value;
		if (typeof methods.search !== "function" || typeof methods.fetch !== "function" || typeof methods.searchReady !== "function" || typeof methods.fetchReady !== "function") return void 0;
		return value;
	} catch {
		return;
	}
}
function visibleMatches(ctx, installed, native, agent, readVisible, webNames, commands, team, declared, creating = false) {
	if (native === void 0) return false;
	const visible = ctx.tools.getAll(agent);
	const actual = visible.map((tool) => tool.name);
	const expected = /* @__PURE__ */ new Set([...webNames, ...commands]);
	for (const name of commands) if (!installed.has(name) || ctx.tools.get(name, agent) !== installed.get(name)) return false;
	for (const [name, definition] of team.definitions) {
		if (ctx.tools.get(name, agent) !== definition) return false;
		expected.add(name);
	}
	for (const item of visible) if (team.accepts(item.name, item)) expected.add(item.name);
	for (const [name, definition] of declared) {
		if (ctx.tools.get(name, agent) !== definition) return false;
		expected.add(name);
	}
	if (readVisible) expected.add(READ$1);
	if (!creating && actual.length !== expected.size) return false;
	if (new Set(actual).size !== actual.length || actual.includes(READ$1) !== readVisible) return false;
	if (!actual.every((name) => expected.has(name))) return false;
	if (readVisible) return ctx.tools.get(READ$1, agent) === native.value;
	return ctx.tools.get(READ$1, agent) !== native.value;
}
//#endregion
//#region packages/dsh-adapter/src/calls.ts
async function readRegular(fs, path, options, lease, current) {
	try {
		const { signal } = options;
		if (typeof path !== "string" || !path || options.cwd !== lease.workspace || signal?.aborted || !current()) refuse();
		const callId = lease.call(), deadline = Date.now() + 3e4;
		const target = signal === void 0 ? await fs.resolve(path, { cwd: options.cwd }) : await fs.resolve(path, {
			cwd: options.cwd,
			signal
		});
		if (!current() || signal?.aborted) refuse();
		const canonical = fs.processPath(target);
		if (typeof canonical !== "string" || !canonical.length) refuse();
		const info = await fs.stat(target, signal);
		if (!current() || signal?.aborted) refuse();
		const result = lease.native.session.readVersioned({
			context: lease.context,
			key: lease.key,
			service: lease.service,
			callId,
			target: canonical,
			deadline
		});
		if (!result.ok || typeof result.value !== "string" || signal?.aborted || !current()) refuse();
		if (!record$2(info)) refuse();
		return {
			status: "file",
			target,
			info: {
				...info,
				version: result.version
			},
			content: result.value
		};
	} catch {
		throw new Error(DENIED);
	}
}
const BINDING = "managedBinding";
function presetBinding(ctx, id, product, current) {
	const other = product === "guard" ? "dsh-team-v040" : "dsh-guard-v040";
	function runtime(agent, gen) {
		try {
			return ctx.agentPresets.composedPreset(agent.ctx) === id && ctx.agentPresets.presetForSession(agent.session) === id && ctx.agentPresets.serviceFor(agent, "fs") === gen.fs && ctx.agentPresets.serviceFor(agent, "managedBinding") === gen.binding && (!gen.subprocess || ctx.agentPresets.serviceFor(agent, "subprocess") === gen.subprocess);
		} catch {
			return false;
		}
	}
	function ordinary(agent) {
		try {
			const composed = ctx.agentPresets.composedPreset(agent.ctx), selected = ctx.agentPresets.presetForSession(agent.session);
			return typeof composed === "string" && composed.length > 0 && composed === selected && composed !== id && composed !== other;
		} catch {
			return false;
		}
	}
	function handoff(agent, old) {
		const composed = ctx.agentPresets.composedPreset(agent.ctx), selected = ctx.agentPresets.presetForSession(agent.session);
		const foreign = composed === other && selected === other, same = composed === id && selected === id;
		if (!foreign && !same) return false;
		if (same && old?.state.active && current() === old) return false;
		const fs = ctx.agentPresets.serviceFor(agent, "fs"), binding = ctx.agentPresets.serviceFor(agent, BINDING);
		if (!present(fs) || !present(binding) || old && (fs === old.fs || binding === old.binding)) return false;
		const next = binding;
		if (next.fs !== fs || !Number.isSafeInteger(next.generation) || !Object.isFrozen(binding) || !Object.isFrozen(fs)) return false;
		const owns = next.owns;
		return typeof owns === "function" && owns.call(binding, agent) === true;
	}
	function handedOff(agent, old) {
		try {
			return handoff(agent, old);
		} catch {
			return false;
		}
	}
	function ours(agent) {
		if (agent.session.header.agentPreset === id) return true;
		return ctx.agentPresets.composedPreset(agent.ctx) === id || ctx.agentPresets.presetForSession(agent.session) === id;
	}
	return {
		runtime,
		ordinary,
		handoff,
		handedOff,
		ours
	};
}
//#endregion
//#region packages/dsh-adapter/src/session-lease.ts
function releaseQueue() {
	const retired = /* @__PURE__ */ new WeakMap();
	const draining = /* @__PURE__ */ new Set();
	function stopped(agent) {
		return retired.get(agent) ?? Promise.resolve();
	}
	function finish(agent, parts) {
		const done = Promise.allSettled([stopped(agent), ...parts]).then((results) => {
			const errors = results.flatMap((r) => r.status === "rejected" ? [r.reason] : []);
			if (errors.length) throw new AggregateError(errors, "managed release incomplete");
		});
		retired.set(agent, done);
		draining.add(done);
		done.then(() => {
			draining.delete(done);
			if (retired.get(agent) === done) retired.delete(agent);
		}, () => void 0);
	}
	function pending() {
		return [...draining];
	}
	return {
		finish,
		stopped,
		pending
	};
}
//#endregion
//#region packages/dsh-adapter/src/tools.ts
const ASK = "ask_user_question";
const READ = "read";
const WEB = "web";
function thenable(value) {
	return present(value) && typeof value.then === "function";
}
function quiet(value) {
	try {
		if (typeof value !== "function") return;
		const result = value();
		if (thenable(result)) Promise.resolve(result).then(() => void 0, () => void 0);
	} catch {}
}
function proceed(value) {
	return typeof value === "function" ? value() : void 0;
}
function createReader(ctx, id, product, authorizeWeb, programs, backendType = id) {
	if (!id || product !== "guard" && product !== "team") throw new Error("invalid managed reader");
	if (authorizeWeb !== void 0 && typeof authorizeWeb !== "function") throw new Error("invalid web policy");
	const calls = webLifetime(), machines = nativeLifetime(programs);
	let installed = /* @__PURE__ */ new Map();
	let terminals;
	const leases = /* @__PURE__ */ new Map(), states = /* @__PURE__ */ new WeakMap();
	const owners = /* @__PURE__ */ new WeakMap(), dispatch = new AsyncLocalStorage();
	const definitions = /* @__PURE__ */ new WeakMap();
	const pins = /* @__PURE__ */ new WeakMap();
	let suspended = false, closed = false, applied = false, enabled = false, sequence = 0;
	let generation, native;
	let stopGuard, stopExecute, stopPreStep;
	const { runtime, ordinary, handoff, handedOff, ours } = presetBinding(ctx, id, product, () => generation);
	function environment(agent, gen, readVisible, webNames, commands, team, declared) {
		try {
			return runtime(agent, gen) && visibleMatches(ctx, installed, native, agent, readVisible, webNames, commands, team, declared);
		} catch {
			return false;
		}
	}
	function currentBinding(agent, lease) {
		try {
			return ctx.agents.get(agent.session.id) === agent && !closed && generation === lease.generation && lease.generation.state.active && leases.get(agent) === lease && agent.session.header.cwd === lease.workspace && bindingCurrent(lease.binding) && lease.context.subject.product === product && lease.context.subject.session === agent.session.id && environment(agent, lease.generation, lease.readVisible, lease.authorizedWeb, lease.pinned, lease.team, lease.declared);
		} catch {
			return false;
		}
	}
	function validLease(agent, lease, finalRead = false) {
		if (!currentBinding(agent, lease)) return false;
		if (!lease.native.running()) {
			const status = finalRead ? lease.native.terminal?.status() : void 0;
			if (status?.kind !== "exited" || status.exitCode === null) return false;
		}
		if (lease.authorizedWeb.length === 0) return true;
		const pinned = definitions.get(lease);
		if (!pinned || !hostWebOf(ctx)) return false;
		try {
			return lease.authorizedWeb.every((name) => pinned.has(name) && ctx.tools.get(name, agent) === pinned.get(name));
		} catch {
			return false;
		}
	}
	function declaredTool(lease, exec) {
		if (exec.host || !present(exec.definition)) return void 0;
		if (lease.declared.get(exec.name) !== exec.definition) return void 0;
		return lease.binding.declaredTools?.find((tool) => tool.name === exec.name);
	}
	function live(exec, state) {
		if (exec.host || !state.active || closed) return void 0;
		const lease = leases.get(exec.agent);
		if (!lease || lease !== dispatch.getStore()?.lease || lease.generation.state !== state || !validLease(exec.agent, lease)) return void 0;
		if (exec.name === READ) return lease;
		const declared = declaredTool(lease, exec);
		return declared?.method === "fs" && declared.effect === "read" && declared.key !== void 0 ? lease : void 0;
	}
	function webAllowed(binding, name) {
		const key = webKey(binding.web, name);
		if (authorizeWeb === void 0 || key === void 0 || !snapshotHasTool(binding.snapshot, key)) return false;
		try {
			return authorizeWeb(binding, name) === true;
		} catch {
			return false;
		}
	}
	function pinWeb(lease) {
		if (!lease.authorizedWeb.length) return;
		const { agent } = lease;
		const stop = agent.ctx.on("agent/created", () => {
			if (definitions.has(lease) || !currentBinding(agent, lease)) return;
			const native = /* @__PURE__ */ new Map();
			for (const name of lease.authorizedWeb) {
				const tool = ctx.tools.get(name, agent);
				if (!present(tool)) return;
				native.set(name, tool);
			}
			definitions.set(lease, native);
		});
		if (typeof stop !== "function") refuseWeb();
		pins.set(lease, () => Reflect.apply(stop, void 0, []));
	}
	function webCall(lease, state, exec, name) {
		try {
			const gen = lease.generation;
			if (authorizeWeb === void 0 || gen.web === void 0 || !state.active || gen.state !== state || closed) return false;
			if (!validLease(lease.agent, lease)) return false;
			if (ctx.agentPresets.serviceFor(lease.agent, WEB) !== gen.web) return false;
			const declared = declaredTool(lease, exec);
			if (declared?.method === "web" && declared.effect === "network" && declared.key !== void 0) {
				if (exec.host || exec.definition === void 0 || ctx.tools.get(exec.name, lease.agent) !== exec.definition || !snapshotHasTool(lease.binding.snapshot, declared.key)) return false;
				return hostWebOf(ctx) !== void 0;
			}
			if (exec.name !== name || exec.host || !present(exec.definition) || definitions.get(lease)?.get(name) !== exec.definition) return false;
			if (!lease.authorizedWeb.includes(name) || !webAllowed(lease.binding, name)) return false;
			if (ctx.tools.get(name, lease.agent) !== exec.definition) return false;
			return hostWebOf(ctx) !== void 0;
		} catch {
			return false;
		}
	}
	function admitted(lease) {
		try {
			return lease.binding.admit === void 0 || lease.binding.admit() === true;
		} catch {
			return false;
		}
	}
	function preStepAllowed(agent) {
		const lease = leases.get(agent);
		if (lease) return validLease(agent, lease) ? admitted(lease) : handedOff(agent, lease.generation) || ordinary(agent);
		const state = states.get(agent);
		if (state) return handedOff(agent, state.generation) || ordinary(agent);
		return handedOff(agent, void 0) || ordinary(agent) || !ours(agent);
	}
	function onPreStep(args) {
		const next = args[args.length - 1];
		if (!enabled || closed) return proceed(next);
		let allowed;
		try {
			const event = args[0];
			const agent = record$2(event) ? event.agent : void 0;
			if (!record$2(agent)) return { kind: "reject" };
			const lease = leases.get(agent);
			if (lease?.native.terminal) return ready(lease.agent).then(() => leases.get(lease.agent) === lease && preStepAllowed(lease.agent) ? proceed(next) : { kind: "reject" }, () => ({ kind: "reject" }));
			allowed = preStepAllowed(agent);
		} catch {
			return { kind: "reject" };
		}
		return allowed ? proceed(next) : { kind: "reject" };
	}
	async function read(state, path, options) {
		const frame = dispatch.getStore();
		if (!frame?.live) refuse();
		const lease = live(frame.exec, state);
		if (!lease) refuse();
		let fileLease;
		if (frame.exec.name === READ) {
			if (!lease.readVisible) refuse();
			fileLease = lease;
		} else {
			const declared = declaredTool(lease, frame.exec);
			if (declared?.method !== "fs" || declared.effect !== "read" || declared.key === void 0) refuse();
			fileLease = {
				...lease,
				key: declared.key,
				service: declared.service ?? "files"
			};
		}
		return readRegular(ctx.fs, path, options, fileLease, () => frame.live && frame.exec.signal?.aborted !== true && live(frame.exec, state) === lease && admitted(lease));
	}
	const { finish, stopped, pending } = releaseQueue();
	async function detach(stop) {
		await stop?.();
	}
	function release(agent, lease) {
		if (leases.get(agent) !== lease) return;
		leases.delete(agent);
		machines.detach(agent, lease.native);
		const stop = pins.get(lease);
		pins.delete(lease);
		definitions.delete(lease);
		finish(agent, [
			detach(stop),
			calls.revoke(lease),
			lease.native.close(),
			lease.team.release(),
			detach(lease.visibility)
		]);
	}
	function revokeGeneration(gen) {
		for (const lease of [...leases.values()]) if (lease.generation === gen) release(lease.agent, lease);
	}
	function revoke(agent) {
		const lease = leases.get(agent);
		if (lease) release(agent, lease);
	}
	function guard(exec) {
		if (!enabled || closed) return void 0;
		try {
			const agent = exec.agent;
			if (!present(agent)) return DENIED;
			const webName = isWebName(exec.name) ? exec.name : void 0, lease = leases.get(agent);
			if (lease) {
				if (!validLease(agent, lease)) {
					if (handoff(agent, lease.generation) || ordinary(agent)) return void 0;
					return webName === void 0 ? DENIED : WEB_DENIED;
				}
				if (!admitted(lease)) return DENIED;
				if (webName !== void 0) return webCall(lease, lease.generation.state, exec, webName) ? void 0 : WEB_DENIED;
				if (exec.name === ASK && ctx.questionsReady !== true) return DENIED;
				if (exec.name === ASK || exec.name === "write" || exec.name === "edit" || exec.name === "grep" || exec.name === "glob" || exec.name === "bash" || exec.name === "skill") return !exec.host && lease.pinned.includes(exec.name) && exec.definition === installed.get(exec.name) ? void 0 : "managed program refused";
				if (exec.name === READ) return lease.readVisible && !exec.host ? void 0 : DENIED;
				if (product === "team" && !exec.host && present(exec.definition) && (lease.declared.get(exec.name) === exec.definition || lease.team.definitions.get(exec.name) === exec.definition || lease.team.accepts(exec.name, exec.definition))) return void 0;
				return "managed tool not enabled";
			}
			const state = states.get(agent);
			if (state) {
				if (handoff(agent, state.generation) || ordinary(agent)) return void 0;
				return webName === void 0 ? DENIED : WEB_DENIED;
			}
			if (handoff(agent, void 0)) return void 0;
			const gen = generation, active = gen !== void 0 && gen.state.active;
			try {
				const fs = ctx.agentPresets.serviceFor(agent, "fs"), binding = ctx.agentPresets.serviceFor(agent, BINDING);
				const web = authorizeWeb === void 0 ? void 0 : ctx.agentPresets.serviceFor(agent, WEB);
				const fsOwner = present(fs) ? owners.get(fs) : void 0, bindOwner = present(binding) ? owners.get(binding) : void 0;
				const webOwner = present(web) ? owners.get(web) : void 0;
				if (fsOwner !== void 0 || bindOwner !== void 0 || webOwner !== void 0) return webName === void 0 ? "managed read requires a live binding" : WEB_DENIED;
				return;
			} catch {
				return active ? DENIED : void 0;
			}
		} catch {
			return enabled && !closed ? DENIED : void 0;
		}
	}
	function restrictVisibility(agent, allow) {
		const tools = agent.ctx.tools;
		if (!present(tools)) return void 0;
		const restrict = tools.restrict;
		if (typeof restrict !== "function") return void 0;
		const released = Reflect.apply(restrict, tools, [{ allow }]);
		if (typeof released !== "function") throw new Error("managed visibility has no disposer");
		return () => Reflect.apply(released, void 0, []);
	}
	function activate(gen, agent, source, creating) {
		const team = teamTools(ctx, agent, product);
		let machine, visibility, created, fresh;
		try {
			if (closed || generation !== gen || !gen.state.active || !native) refuse();
			const existing = leases.get(agent);
			if (existing) {
				if (validLease(agent, existing)) refuse();
				release(agent, existing);
			}
			const prior = states.get(agent);
			if (prior && prior.generation !== gen) refuse();
			const cwd = agent.session.header.cwd, { context, key, service } = source;
			if (typeof cwd !== "string" || !cwd.length || typeof service !== "string" || !service.length || typeof agent.session.id !== "string" || !agent.session.id.length || context.subject.product !== product || context.subject.session !== agent.session.id || context.workspace !== cwd || key.name !== READ || typeof key.source !== "string" || !key.source.length || typeof key.owner !== "string" || !key.owner.length) refuse();
			if (!runtime(agent, gen)) refuse();
			const binding = freezeBinding(source);
			if (!bindingCurrent(binding)) refuse();
			const readVisible = snapshotHasTool(binding.snapshot, binding.key);
			const allowedWeb = [];
			if (authorizeWeb !== void 0) {
				if (gen.web === void 0) refuse();
				for (const name of WEB_NAMES) if (webAllowed(binding, name)) allowedWeb.push(name);
			}
			machine = machines.open(binding, () => created !== void 0 && currentBinding(agent, created));
			team.install(source.teamTools, source.externalTools);
			const pinned = [...machine.programs, ...mutationsFor(binding)];
			if (installed.has("skill") && source.skill !== false) pinned.push("skill");
			if (product === "team" && source.allowQuestions === true && ctx.questionsReady === true && binding.context.subject.product === "team" && binding.context.subject.role === "leader" && installed.has(ASK)) pinned.push(ASK);
			const declared = /* @__PURE__ */ new Map();
			for (const tool of binding.declaredTools ?? []) {
				const definition = ctx.tools.get(tool.name, agent);
				if (present(definition)) declared.set(tool.name, definition);
			}
			const expected = [
				...readVisible ? [READ] : [],
				...allowedWeb,
				...pinned,
				...declared.keys()
			];
			if (programs || authorizeWeb !== void 0 || !readVisible || installed.has("write") || installed.has("edit")) {
				visibility = restrictVisibility(agent, expected);
				if (!visibility) {
					if (programs || authorizeWeb !== void 0) refuseWeb();
					refuse();
				}
			}
			if (!runtime(agent, gen) || !visibleMatches(ctx, installed, native, agent, readVisible, allowedWeb, pinned, team, declared, creating)) refuse();
			let webTools;
			if (!creating && authorizeWeb !== void 0) {
				webTools = /* @__PURE__ */ new Map();
				for (const name of allowedWeb) {
					const tool = ctx.tools.get(name, agent);
					if (!present(tool)) refuseWeb();
					webTools.set(name, tool);
				}
			}
			let calls = 0;
			const nextCallId = () => {
				if (calls >= Number.MAX_SAFE_INTEGER) refuse();
				return `managed-read-${++calls}`;
			};
			const next = Object.freeze({
				agent,
				team,
				generation: gen,
				workspace: cwd,
				context,
				key: binding.key,
				binding,
				pinned,
				authorizedWeb: Object.freeze(allowedWeb.slice()),
				readVisible,
				service,
				native: machine,
				call: nextCallId,
				declared,
				...visibility === void 0 ? {} : { visibility }
			});
			created = next;
			if (!prior) {
				const state = { generation: gen };
				states.set(agent, state);
				fresh = state;
				agent.ctx.effect(() => () => {
					const current = leases.get(agent);
					if (current && current.generation === state.generation) release(agent, current);
				});
			}
			leases.set(agent, next);
			if (webTools !== void 0) definitions.set(next, webTools);
			if (creating) pinWeb(next);
			machine = void 0;
			visibility = void 0;
		} catch {
			const parts = [];
			if (created && leases.get(agent) === created) {
				leases.delete(agent);
				definitions.delete(created);
				const stop = pins.get(created);
				pins.delete(created);
				parts.push(detach(stop));
			}
			if (fresh) states.delete(agent);
			if (machine) parts.push(machine.close());
			parts.push(team.release(), detach(visibility));
			finish(agent, parts);
			refuse();
		}
	}
	function owns(agent) {
		const lease = leases.get(agent);
		return lease !== void 0 && validLease(agent, lease);
	}
	function executing(name, finalRead = false) {
		const frame = dispatch.getStore();
		if (!frame?.live || frame.exec.name !== name || frame.exec.host) throw new Error("managed program requires a live native dispatch");
		const { agent } = frame.exec;
		const lease = leases.get(agent);
		if (!lease || frame.lease !== lease || !validLease(agent, lease, finalRead) || !admitted(lease)) throw new Error("managed program unavailable");
		const native = lease.pinned.includes(name) && frame.exec.definition === installed.get(name);
		const declared = declaredTool(lease, frame.exec);
		const external = declared?.method === "fs" && declared.effect === "write" && declared.key !== void 0;
		if (!native && !external) throw new Error("managed program unavailable");
		return lease;
	}
	async function spawnTerminal(spec) {
		const lease = executing("bash");
		if (!record$2(spec) || spec.type !== backendType || !lease.native.terminal || spec.owner !== lease.agent || typeof spec.sessionId !== "string" || spec.signal instanceof AbortSignal && spec.signal.aborted) throw new Error("managed terminal refused");
		const owner = lease.agent;
		return machines.publish(owner, spec.sessionId, (finalRead) => {
			const active = executing("bash", finalRead);
			if (active.agent !== owner) throw new Error("managed terminal belongs to another agent");
			return active.native;
		}, () => leases.get(owner)?.native);
	}
	function apply(owner) {
		if (closed || suspended || applied) throw new Error("managed reader already applied");
		applied = true;
		const state = { active: true }, number = ++sequence;
		const fs = Object.freeze({
			...fileChanges(ctx.fs, () => {
				const token = dispatch.getStore();
				const name = token?.exec.name;
				if (!token || token.exec.host || token.exec.signal?.aborted) refuse();
				if (name === "write" || name === "edit") {
					const lease = executing(name);
					if (!state.active || lease.generation.state !== state || !admitted(lease)) refuse();
					return {
						name,
						token,
						binding: lease.binding,
						call: lease.call,
						session: lease.native.session,
						key: {
							...lease.binding.key,
							name
						},
						service: lease.binding.service,
						external: false
					};
				}
				const frame = dispatch.getStore();
				const lease = frame ? leases.get(frame.exec.agent) : void 0;
				if (!frame || !lease || frame.exec.definition === void 0) refuse();
				const declared = declaredTool(lease, frame.exec);
				if (declared?.method !== "fs" || declared.effect !== "write" || declared.key === void 0 || frame.lease !== lease || !validLease(frame.exec.agent, lease) || !admitted(lease) || lease.generation.state !== state) refuse();
				return {
					name: "write",
					token,
					binding: lease.binding,
					call: lease.call,
					session: lease.native.session,
					key: declared.key,
					service: declared.service ?? "files",
					external: true
				};
			}),
			readRegular: (path, options) => read(state, path, options),
			processPath: (target) => ctx.fs.processPath(target)
		});
		const binding = Object.freeze({
			generation: number,
			fs,
			owns: (agent) => owns(agent)
		});
		let owned, web;
		if (authorizeWeb !== void 0) {
			if (hostWebOf(ctx) === void 0) throw new Error("native web unavailable");
			const callWeb = (name, args) => {
				const current = owned;
				if (current === void 0 || current.state !== state || !state.active || closed) refuseWeb();
				const frame = dispatch.getStore();
				if (frame === void 0 || !frame.live) refuseWeb();
				const exec = frame.exec;
				if (!present(exec.agent)) refuseWeb();
				const lease = leases.get(exec.agent);
				if (lease === void 0 || lease !== frame.lease || lease.generation !== current || !webCall(lease, state, exec, name)) refuseWeb();
				const target = hostWebOf(ctx);
				if (target === void 0) refuseWeb();
				const method = name === "web_search" ? target.search : target.fetch;
				if (typeof method !== "function" || args.length > 2) refuseWeb();
				return calls.run(lease, args[1], (signal) => Reflect.apply(method, target, [args[0], signal]));
			};
			web = Object.freeze({
				searchReady: (...args) => state.active && !closed ? hostWebOf(ctx)?.searchReady(...args) ?? Promise.resolve(false) : Promise.resolve(false),
				fetchReady: (...args) => state.active && !closed ? hostWebOf(ctx)?.fetchReady(...args) ?? Promise.resolve(false) : Promise.resolve(false),
				search: (...args) => callWeb("web_search", args),
				fetch: (...args) => callWeb("web_fetch", args)
			});
		}
		const subprocess = programs?.grep || programs?.glob ? Object.freeze({ spawn(spec) {
			const name = dispatch.getStore()?.exec.name;
			if (name !== "grep" && name !== "glob") refuse();
			const lease = executing(name);
			const search = name === "grep" ? lease.native.search : lease.native.glob;
			if (!state.active || owned !== lease.generation || !search) throw new Error("managed search unavailable");
			return search.spawn(spec);
		} }) : void 0;
		const gen = Object.freeze({
			number,
			state,
			fs,
			binding,
			...web ? { web } : {},
			...subprocess ? { subprocess } : {}
		});
		owned = gen;
		generation = gen;
		owners.set(fs, gen);
		owners.set(binding, gen);
		if (web !== void 0) owners.set(web, gen);
		const releaseGen = () => {
			state.active = false;
			if (generation === gen) generation = void 0;
			if (owned === gen) owned = void 0;
			revokeGeneration(gen);
		};
		try {
			if (programs?.bash) {
				terminals = owner.terminals;
				if (!terminals) throw new Error("preset terminal service unavailable");
				const release = terminals.registerBackend({
					type: backendType,
					spawn: spawnTerminal
				});
				if (typeof release !== "function") throw new Error("preset terminal has no disposer");
				owner.effect(() => release);
			}
			if (subprocess) owner.provide("subprocess", subprocess);
			owner.provide("fs", fs);
			owner.provide(BINDING, binding);
			if (web !== void 0) owner.provide(WEB, web);
			owner.effect(() => releaseGen);
		} catch (error) {
			releaseGen();
			throw error;
		}
	}
	function install(value, defs) {
		if (closed || native !== void 0) throw new Error("managed reader already installed");
		if (!present(value)) refuse();
		if (authorizeWeb && !hostWebOf(ctx)) refuseWeb();
		let first, second, stepped;
		try {
			first = ctx.tools.guard((exec) => guard(exec));
			if (typeof first !== "function") throw new Error("managed guard has no disposer");
			second = ctx.on("tools/execute", (exec, next) => {
				if (!enabled || closed) return next();
				const call = {
					exec,
					live: true,
					lease: leases.get(exec.agent)
				};
				return dispatch.run(call, async () => {
					try {
						if (exec.name === "bash" && call.lease?.native.terminal && guard(exec) === void 0) machines.select(exec.agent, executing("bash").native);
						return await next();
					} finally {
						call.live = false;
					}
				});
			});
			if (typeof second !== "function") throw new Error("managed event has no disposer");
			stepped = ctx.on("agent/pre-step", (...args) => onPreStep(args));
			if (typeof stepped !== "function") throw new Error("managed pre-step has no disposer");
			native = { value };
			installed = defs;
			enabled = true;
			stopGuard = first;
			stopExecute = second;
			stopPreStep = stepped;
		} catch (error) {
			quiet(stepped);
			quiet(second);
			quiet(first);
			throw error;
		}
	}
	function bind(agent, source, creating) {
		const gen = generation;
		if (!gen) refuse();
		activate(gen, agent, source, creating);
	}
	function suspend() {
		suspended = true;
		if (generation) {
			generation.state.active = false;
			revokeGeneration(generation);
		}
		return Promise.all([
			calls.suspend(),
			machines.drain(terminals),
			...pending()
		]).then(() => void 0);
	}
	function close() {
		if (closed) return;
		closed = true;
		enabled = false;
		const gen = generation;
		if (gen) {
			generation = void 0;
			gen.state.active = false;
			revokeGeneration(gen);
		}
		const priorGuard = stopGuard, priorExecute = stopExecute, priorPreStep = stopPreStep;
		stopGuard = stopExecute = stopPreStep = void 0;
		native = void 0;
		terminals = void 0;
		quiet(priorPreStep);
		quiet(priorExecute);
		quiet(priorGuard);
	}
	async function ready(agent) {
		const lease = leases.get(agent);
		if (!lease) throw new Error("managed binding unavailable");
		await lease.native.ready();
		if (!validLease(agent, lease)) throw new Error("managed binding changed");
	}
	const provider = Object.freeze(programs?.bash ? {
		inject: ["terminals"],
		apply
	} : { apply });
	return Object.freeze({
		provider,
		install,
		bind,
		owns,
		ready,
		revoke,
		stopped,
		suspend,
		close
	});
}
//#endregion
//#region packages/dsh-adapter/src/skills.ts
const PROVIDER = "dsh-agent-team";
/** Preset-scoped plugin that attaches one public skill provider to each agent. */
function skillBinder(skills, createScope) {
	return {
		inject: ["skills"],
		apply(pluginCtx) {
			const records = /* @__PURE__ */ new Map();
			const register = (agent) => {
				if (typeof agent.id !== "string" || records.has(agent.id)) return;
				const scoped = createScope(pluginCtx, agent);
				const registry = scoped.ctx.get("skills");
				if (!registry || typeof registry.registerProvider !== "function") {
					scoped.dispose();
					return;
				}
				const record = { scope: scoped };
				const dispose = registry.registerProvider((control) => {
					record.control = control;
					return {
						name: PROVIDER,
						list: (options) => skills.list(agent, options?.signal),
						get: (candidate, options) => skills.get(agent, candidate.locator, options?.signal)
					};
				});
				records.set(agent.id, record);
				agent.ctx.effect(() => () => {
					try {
						dispose();
					} catch {}
					try {
						scoped.dispose();
					} catch {}
					records.delete(agent.id);
				});
			};
			pluginCtx.on("agent/created", (value) => {
				const agent = value?.agent;
				if (agent) register(agent);
			});
			pluginCtx.effect(() => skills.subscribe((agentId) => {
				for (const [id, record] of records) if (agentId === void 0 || agentId === id) try {
					record.control?.invalidate();
				} catch {}
			}));
		}
	};
}
//#endregion
//#region packages/dsh-adapter/src/launcher.ts
const MAX_ASSET_BYTES = 16777216;
const MAX_SEARCH_BYTES = 33554432;
function preparePrograms(home, bundle) {
	function privateHome() {
		const dir = lstatSync(home);
		const uid = process.geteuid?.();
		if (uid === void 0 || !dir.isDirectory() || dir.uid !== uid || dir.mode & 63 || realpathSync(home) !== home) throw new Error("private DSH home required");
		return uid;
	}
	function digest(data) {
		return createHash("sha256").update(data).digest("hex");
	}
	function publish(prefix, label, bytes, uid, sha256) {
		const target = resolve(home, "." + prefix + sha256);
		try {
			writeFileSync(target, bytes, {
				flag: "wx",
				mode: 320
			});
		} catch (error) {
			if (error.code !== "EEXIST") throw error;
		}
		const file = lstatSync(target);
		if (!file.isFile() || file.uid !== uid || file.nlink !== 1 || (file.mode & 4095) !== 320 || file.size !== bytes.length || digest(readFileSync(target)) !== sha256) throw new Error("private " + label + " unavailable");
		return target;
	}
	function prepare(source, sha256) {
		const uid = privateHome();
		const asset = lstatSync(source);
		if (!asset.isFile() || asset.size > MAX_ASSET_BYTES || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error("invalid sandbox launcher asset");
		const bytes = readFileSync(source);
		if (digest(bytes) !== sha256) throw new Error("sandbox launcher asset mismatch");
		return publish("dsh-v040-launcher-", "launcher", bytes, uid, sha256);
	}
	function prepareSearch(source) {
		const uid = privateHome();
		const asset = lstatSync(source);
		if (!asset.isFile() || asset.size > MAX_SEARCH_BYTES) throw new Error("invalid ripgrep asset");
		const bytes = readFileSync(source);
		if (bytes.length !== asset.size) throw new Error("invalid ripgrep asset");
		return publish("dsh-v040-ripgrep-", "ripgrep", bytes, uid, digest(bytes));
	}
	return installedPrograms({
		canonical: (path) => realpathSync(path),
		prepare,
		prepareSearch
	}, bundle);
}
//#endregion
//#region packages/dsh-adapter/src/preset.ts
function record$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function objectValue(value) {
	return typeof value === "object" && value !== null || typeof value === "function";
}
function isRelease(value) {
	return typeof value === "function";
}
function requireRelease(value, label) {
	if (!isRelease(value)) throw new Error(`missing ${label} disposer`);
	return value;
}
async function callRelease(value) {
	if (value) await value();
}
function recordFailure(failure, error) {
	if (failure.failed) return;
	failure.failed = true;
	failure.error = error;
}
async function attempt(failure, action) {
	try {
		await action();
	} catch (error) {
		recordFailure(failure, error);
	}
}
function allFunctions(value, names) {
	return names.every((name) => isRelease(value[name]));
}
function assertHost(value, withWeb) {
	if (!record$1(value)) throw new Error("invalid host");
	const loader = value.loader;
	if (!record$1(loader)) throw new Error("invalid loader");
	const builtins = loader.builtins;
	if (!record$1(builtins) || !builtins.group) throw new Error("missing loader group: " + Object.keys(builtins ?? {}).join(","));
	const presets = value.agentPresets;
	if (!record$1(presets) || !allFunctions(presets, [
		"register",
		"acquireScope",
		"mount",
		"serviceFor",
		"composedPreset",
		"presetForSession"
	])) throw new Error("invalid agent presets");
	const agents = value.agents;
	if (!record$1(agents) || !isRelease(agents.get)) throw new Error("invalid agents");
	const fs = value.fs;
	if (!record$1(fs) || !allFunctions(fs, [
		"resolve",
		"processPath",
		"stat"
	])) throw new Error("invalid fs");
	if (withWeb) {
		const web = value.web;
		if (!record$1(web) || !allFunctions(web, [
			"search",
			"fetch",
			"searchReady",
			"fetchReady"
		])) throw new Error("invalid web service");
	}
	const tools = value.tools;
	if (!record$1(tools) || !allFunctions(tools, [
		"get",
		"getAll",
		"guard"
	])) throw new Error("invalid tools");
	if (!isRelease(value.on)) throw new Error("invalid events");
}
function presetId(product) {
	if (product !== "guard" && product !== "team") throw new Error("unsupported product");
	return `dsh-${product}-v040`;
}
function presetName(product) {
	return product === "guard" ? "受限会话" : "团队会话";
}
function conditionFrom(source) {
	if (!record$1(source)) throw new Error("invalid managed binding");
	const value = source.current;
	if (value === void 0) return void 0;
	if (typeof value !== "function") throw new Error("invalid binding condition");
	return value;
}
function conditionHolds(condition) {
	try {
		return Reflect.apply(condition, void 0, []) === true;
	} catch {
		return false;
	}
}
function trustedAgent(ctx, agent) {
	try {
		if (!record$1(agent)) return false;
		const session = agent.session;
		if (!record$1(session)) return false;
		const sessionId = session.id;
		if (typeof sessionId !== "string" || !sessionId.length) return false;
		if (!record$1(session.header)) return false;
		if (!objectValue(agent.ctx)) return false;
		return ctx.agents.get(sessionId) === agent;
	} catch {
		return false;
	}
}
function trustedWorkspace(ctx, agent) {
	let registry;
	try {
		registry = ctx.workspaceRegistry;
	} catch {
		throw new Error("workspace registry unavailable");
	}
	if (!objectValue(registry)) throw new Error("workspace registry unavailable");
	let list;
	try {
		list = registry.list;
	} catch {
		throw new Error("workspace registry unavailable");
	}
	if (typeof list !== "function") throw new Error("workspace registry unavailable");
	let entries;
	try {
		entries = Reflect.apply(list, registry, []);
	} catch {
		throw new Error("workspace registry unavailable");
	}
	if (!Array.isArray(entries)) throw new Error("workspace registry unavailable");
	const sessionId = agent.session.id;
	const cwd = agent.session.header.cwd;
	if (typeof sessionId !== "string" || !sessionId.length || typeof cwd !== "string" || !cwd.length) throw new Error("untrusted agent workspace");
	const matches = [];
	for (const entry of entries) {
		if (!record$1(entry)) continue;
		const ids = entry.sessionIds;
		if (!Array.isArray(ids)) continue;
		if (!ids.includes(sessionId)) continue;
		matches.push(entry);
	}
	if (matches.length !== 1) throw new Error("untrusted agent workspace");
	const root = matches[0];
	if (root === void 0 || root.path !== cwd) throw new Error("untrusted agent workspace");
	return cwd;
}
function claimBuiltin(ctx, id, provider) {
	const { builtins } = ctx.loader;
	for (let attempt = 0; attempt < 8; attempt += 1) {
		const key = `${id.replaceAll("-", "_")}_provider_${globalThis.crypto.randomUUID().replaceAll("-", "")}`;
		if (Reflect.has(builtins, key)) continue;
		builtins[key] = provider;
		if (builtins[key] === provider) return {
			key,
			provider,
			builtins
		};
		throw new Error("provider installation was shadowed");
	}
	throw new Error("provider name collision");
}
function removeBuiltin(claim) {
	if (!claim) return;
	if (claim.builtins[claim.key] === claim.provider) delete claim.builtins[claim.key];
}
function presetDefinition(id, name, providerKey, skillKey, skillServiceKey, toolSkillKey, withWeb, builtins, programs, backendType, questions) {
	const isolate = {
		fs: true,
		managedBinding: true,
		...withWeb ? { web: true } : {},
		...skillKey === void 0 ? {} : { skills: true }
	};
	const config = [
		...programs?.bash ? [{
			id: "terminals",
			name: builtins.terminal ? "cordis:terminal" : "@deepseek-ai/dsh-terminal"
		}] : [],
		{
			id: "provider",
			name: `cordis:${providerKey}`
		},
		...skillKey === void 0 ? [] : [
			{
				id: "skill-service",
				name: skillServiceKey === void 0 ? "@deepseek-ai/dsh-skill" : `cordis:${skillServiceKey}`
			},
			{
				id: "tool-skill",
				name: toolSkillKey === void 0 ? "@deepseek-ai/dsh-tool-skill" : `cordis:${toolSkillKey}`
			},
			{
				id: "skills-binder",
				name: `cordis:${skillKey}`
			}
		],
		{
			id: "native",
			name: builtins.read ? "cordis:read" : "@deepseek-ai/dsh-tool-fs",
			config: {
				read: true,
				readImage: false,
				write: true,
				edit: true,
				applyPatch: false
			}
		},
		...programs?.grep || programs?.glob ? [{
			id: "native-search",
			name: builtins.fsSearch ? "cordis:fsSearch" : "@deepseek-ai/dsh-tool-fs-search",
			config: { sampleOverCapGlobResults: false }
		}] : [],
		...programs?.bash ? [{
			id: "native-pty",
			name: builtins.bashPersistent ? "cordis:bashPersistent" : "@deepseek-ai/dsh-tool-bash-persistent",
			config: {
				backendType,
				timeoutMs: 3e4,
				maxOutputChars: 32768
			}
		}] : [],
		...questions ? [{
			id: "native-questions",
			name: builtins.askUser ? "cordis:askUser" : "@deepseek-ai/dsh-tool-ask-user",
			config: {
				mode: "timed",
				timeout: 120
			}
		}] : [],
		...withWeb ? [{
			id: "native-web",
			name: builtins.webTools ? "cordis:webTools" : "@deepseek-ai/dsh-tool-web",
			config: {}
		}] : []
	];
	return {
		id,
		name,
		plugins: [{
			id: "isolated",
			name: "cordis:group",
			group: true,
			isolate: {
				...isolate,
				...programs?.grep || programs?.glob ? { subprocess: true } : {},
				...programs?.bash ? { terminals: true } : {}
			},
			config
		}]
	};
}
async function acquireNative(ctx, id, programs, skills = false, globalSkill) {
	const scope = await ctx.agentPresets.acquireScope(id);
	try {
		const read = ctx.tools.get("read", scope.key);
		if (read === void 0 || read === null) throw new Error("native read unavailable");
		const definitions = /* @__PURE__ */ new Map();
		for (const name of [
			"write",
			"edit",
			"ask_user_question"
		]) {
			const definition = ctx.tools.get(name, scope.key);
			if (objectValue(definition)) definitions.set(name, definition);
		}
		if (skills) {
			const definition = ctx.tools.get("skill", scope.key);
			if (!objectValue(definition)) throw new Error("native skill tool unavailable");
			if (globalSkill !== void 0 && globalSkill !== null && definition === globalSkill) throw new Error("SKILL_HOST_UNSUPPORTED: CORE_SEAM_BLOCKER: a global skill tool conflicts with the isolated Team skill surface");
			definitions.set("skill", definition);
		}
		for (const name of [
			"grep",
			"glob",
			"bash"
		]) {
			if (!programs?.[name]) continue;
			const tool = ctx.tools.get(name, scope.key);
			if (!objectValue(tool)) throw new Error("native tool unavailable: " + name);
			definitions.set(name, tool);
		}
		return {
			read,
			definitions
		};
	} finally {
		await scope[Symbol.asyncDispose]();
	}
}
function protectWeb(ctx, web) {
	if (!web) return () => void 0;
	const direct = ctx.web === web;
	const { search, fetch, searchReady, fetchReady } = web;
	const bound = Object.freeze({
		search: search.bind(web),
		fetch: fetch.bind(web),
		searchReady: searchReady.bind(web),
		fetchReady: fetchReady.bind(web)
	});
	return () => {
		if (!ctx.web) return void 0;
		if (direct && (ctx.web !== web || web.search !== search || web.fetch !== fetch || web.searchReady !== searchReady || web.fetchReady !== fetchReady)) return void 0;
		return bound;
	};
}
async function registerPreset(ctx, product, authorizeWeb, programs, skills) {
	const id = presetId(product);
	const name = presetName(product);
	if (authorizeWeb !== void 0 && typeof authorizeWeb !== "function") throw new Error("invalid web policy");
	const withWeb = authorizeWeb !== void 0;
	assertHost(ctx, withWeb);
	const questions = product === "team" && ctx.questionsReady === true;
	const useSkills = product === "team" && skills !== void 0;
	let globalSkillTool;
	if (useSkills) try {
		globalSkillTool = ctx.tools.get?.("skill");
	} catch {
		globalSkillTool = void 0;
	}
	const conditions = /* @__PURE__ */ new WeakMap();
	const acquired = /* @__PURE__ */ new WeakSet();
	const allows = (agent) => {
		const condition = conditions.get(agent);
		return condition === void 0 || conditionHolds(condition);
	};
	const stillSelected = (agent) => {
		try {
			return ctx.agentPresets.composedPreset(agent.ctx) === id && ctx.agentPresets.presetForSession(agent.session) === id;
		} catch {
			return false;
		}
	};
	const presets = ctx.agentPresets;
	const agentPresets = {
		register: (definition) => presets.register(definition),
		acquireScope: (scopeId) => presets.acquireScope(scopeId),
		mount: (scope, preset) => presets.mount(scope, preset),
		serviceFor: (agent, key) => {
			if (!allows(agent) && stillSelected(agent)) return void 0;
			return presets.serviceFor(agent, key);
		},
		composedPreset: (scope) => presets.composedPreset(scope),
		presetForSession: (session) => presets.presetForSession(session)
	};
	const on = ((...args) => Reflect.apply(ctx.on, ctx, args));
	const currentWeb = protectWeb(ctx, withWeb ? ctx.web : void 0);
	const backendType = id + "-" + globalThis.crypto.randomUUID();
	const reader = createReader({
		loader: ctx.loader,
		agentPresets,
		agents: ctx.agents,
		fs: ctx.fs,
		get web() {
			return currentWeb();
		},
		get questionsReady() {
			return questions && ctx.questionsReady === true;
		},
		tools: ctx.tools,
		on
	}, id, product, authorizeWeb, programs, backendType);
	let claim;
	let skillClaim;
	let skillServiceClaim;
	let toolSkillClaim;
	let unregister;
	let selectedHook;
	let disposeHook;
	let open = true;
	let cleanupTask;
	let finishSetup;
	const initialized = new Promise((resolve) => {
		finishSetup = resolve;
	});
	function releaseAgent(agent) {
		if (!objectValue(agent)) return;
		conditions.delete(agent);
		try {
			reader.revoke(agent);
		} finally {
			acquired.delete(agent);
		}
	}
	function acquire(agent, source, creating) {
		if (acquired.has(agent)) throw new Error("agent already attached");
		const condition = conditionFrom(source);
		if (condition !== void 0) conditions.set(agent, condition);
		try {
			reader.bind(agent, source, creating);
			acquired.add(agent);
		} catch (error) {
			if (condition !== void 0) conditions.delete(agent);
			throw error;
		}
	}
	const dispose = () => {
		if (cleanupTask) return cleanupTask;
		open = false;
		const failure = {
			failed: false,
			error: void 0
		};
		let draining;
		try {
			const pending = reader.suspend();
			draining = Promise.resolve(pending).then(() => true, (error) => {
				recordFailure(failure, error);
				return false;
			});
		} catch (error) {
			recordFailure(failure, error);
			draining = Promise.resolve(false);
		}
		cleanupTask = Promise.resolve().then(async () => {
			await initialized;
			const release = unregister;
			unregister = void 0;
			let unregistered = false;
			if (release) try {
				await release();
				unregistered = true;
			} catch (error) {
				recordFailure(failure, error);
			}
			const drained = await draining;
			if (unregistered && drained) await attempt(failure, () => reader.close());
			const selected = selectedHook;
			selectedHook = void 0;
			await attempt(failure, () => callRelease(selected));
			const disposed = disposeHook;
			disposeHook = void 0;
			await attempt(failure, () => callRelease(disposed));
			await attempt(failure, () => {
				const owned = claim;
				claim = void 0;
				removeBuiltin(owned);
			});
			await attempt(failure, () => {
				const owned = skillClaim;
				skillClaim = void 0;
				removeBuiltin(owned);
			});
			for (const name of ["skillServiceClaim", "toolSkillClaim"]) await attempt(failure, () => {
				const owned = name === "skillServiceClaim" ? skillServiceClaim : toolSkillClaim;
				if (name === "skillServiceClaim") skillServiceClaim = void 0;
				else toolSkillClaim = void 0;
				removeBuiltin(owned);
			});
			if (failure.failed) throw failure.error;
		});
		cleanupTask.catch(() => void 0);
		return cleanupTask;
	};
	try {
		disposeHook = requireRelease(ctx.on("dispose", () => dispose().catch(() => void 0)), "dispose hook");
		claim = claimBuiltin(ctx, id, reader.provider);
		if (useSkills && skills !== void 0) {
			let scopeModule;
			let skillModule;
			let toolModule;
			try {
				scopeModule = await import("@deepseek-ai/dsh-scope");
				skillModule = await import("@deepseek-ai/dsh-skill");
				toolModule = await import("@deepseek-ai/dsh-tool-skill");
			} catch {
				throw new Error("SKILL_HOST_UNSUPPORTED: CORE_SEAM_BLOCKER: required host skill packages are unavailable");
			}
			if (typeof scopeModule.createScope !== "function" || skillModule.default === void 0 || toolModule === void 0) throw new Error("SKILL_HOST_UNSUPPORTED: CORE_SEAM_BLOCKER: required host skill exports are unavailable");
			skillServiceClaim = claimBuiltin(ctx, id + "-skill-service", skillModule.default);
			toolSkillClaim = claimBuiltin(ctx, id + "-tool-skill", toolModule);
			skillClaim = claimBuiltin(ctx, id + "-skills", skillBinder(skills, scopeModule.createScope));
		}
		unregister = requireRelease(await ctx.agentPresets.register(presetDefinition(id, name, claim.key, skillClaim?.key, skillServiceClaim?.key, toolSkillClaim?.key, withWeb, claim.builtins, programs, backendType, questions)), "preset registration");
		if (!open) throw new Error("registration disposed");
		const native = await acquireNative(ctx, id, programs, useSkills, globalSkillTool);
		if (!open) throw new Error("registration disposed");
		reader.install(native.read, native.definitions);
		selectedHook = requireRelease(ctx.on("agent-preset/selected", (agentId, selection) => {
			if (!open || selection === id) return;
			try {
				const agent = ctx.agents.get(agentId);
				if (agent) releaseAgent(agent);
			} catch {}
		}), "selection hook");
		finishSetup();
	} catch (error) {
		finishSetup();
		await dispose().catch(() => void 0);
		throw error;
	}
	return Object.freeze({
		id,
		async setup(scope, agent, resolve) {
			if (!open) throw new Error("registration disposed");
			await ctx.agentPresets.mount(scope, id);
			if (!open) throw new Error("registration disposed");
			const binding = resolve(agent);
			if (!open) throw new Error("registration disposed");
			acquire(agent, binding, true);
		},
		attach(agent, resolve) {
			if (!open) throw new Error("registration disposed");
			if (!trustedAgent(ctx, agent)) throw new Error("untrusted agent");
			if (acquired.has(agent)) throw new Error("agent already attached");
			if (typeof resolve !== "function") throw new Error("invalid binding resolver");
			trustedWorkspace(ctx, agent);
			let composed;
			let selected;
			try {
				composed = ctx.agentPresets.composedPreset(agent.ctx);
				selected = ctx.agentPresets.presetForSession(agent.session);
			} catch {
				throw new Error("managed preset unavailable");
			}
			if (composed !== id || selected !== id) throw new Error("managed preset not composed");
			const source = resolve(agent);
			if (!open) throw new Error("registration disposed");
			acquire(agent, source, false);
		},
		revoke(agent) {
			releaseAgent(agent);
		},
		async retire(agent) {
			releaseAgent(agent);
			await reader.stopped(agent);
		},
		ready: reader.ready,
		owns(agent) {
			return open && reader.owns(agent);
		},
		dispose
	});
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/identity.js
const ALIAS = Symbol.for("yaml.alias");
const DOC = Symbol.for("yaml.document");
const MAP = Symbol.for("yaml.map");
const PAIR = Symbol.for("yaml.pair");
const SCALAR$1 = Symbol.for("yaml.scalar");
const SEQ = Symbol.for("yaml.seq");
const NODE_TYPE = Symbol.for("yaml.node.type");
const isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
const isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
const isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
const isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
const isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR$1;
const isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
function isCollection(node) {
	if (node && typeof node === "object") switch (node[NODE_TYPE]) {
		case MAP:
		case SEQ: return true;
	}
	return false;
}
function isNode(node) {
	if (node && typeof node === "object") switch (node[NODE_TYPE]) {
		case ALIAS:
		case MAP:
		case SCALAR$1:
		case SEQ: return true;
	}
	return false;
}
const hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/visit.js
const BREAK$1 = Symbol("break visit");
const SKIP$1 = Symbol("skip children");
const REMOVE$1 = Symbol("remove node");
/**
* Apply a visitor to an AST node or document.
*
* Walks through the tree (depth-first) starting from `node`, calling a
* `visitor` function with three arguments:
*   - `key`: For sequence values and map `Pair`, the node's index in the
*     collection. Within a `Pair`, `'key'` or `'value'`, correspondingly.
*     `null` for the root node.
*   - `node`: The current node.
*   - `path`: The ancestry of the current node.
*
* The return value of the visitor may be used to control the traversal:
*   - `undefined` (default): Do nothing and continue
*   - `visit.SKIP`: Do not visit the children of this node, continue with next
*     sibling
*   - `visit.BREAK`: Terminate traversal completely
*   - `visit.REMOVE`: Remove the current node, then continue with the next one
*   - `Node`: Replace the current node, then continue by visiting it
*   - `number`: While iterating the items of a sequence or map, set the index
*     of the next step. This is useful especially if the index of the current
*     node has changed.
*
* If `visitor` is a single function, it will be called with all values
* encountered in the tree, including e.g. `null` values. Alternatively,
* separate visitor functions may be defined for each `Map`, `Pair`, `Seq`,
* `Alias` and `Scalar` node. To define the same visitor function for more than
* one node type, use the `Collection` (map and seq), `Value` (map, seq & scalar)
* and `Node` (alias, map, seq & scalar) targets. Of all these, only the most
* specific defined one will be used for each node.
*/
function visit$1(node, visitor) {
	const visitor_ = initVisitor(visitor);
	if (isDocument(node)) {
		if (visit_(null, node.contents, visitor_, Object.freeze([node])) === REMOVE$1) node.contents = null;
	} else visit_(null, node, visitor_, Object.freeze([]));
}
/** Terminate visit traversal completely */
visit$1.BREAK = BREAK$1;
/** Do not visit the children of the current node */
visit$1.SKIP = SKIP$1;
/** Remove the current node */
visit$1.REMOVE = REMOVE$1;
function visit_(key, node, visitor, path) {
	const ctrl = callVisitor(key, node, visitor, path);
	if (isNode(ctrl) || isPair(ctrl)) {
		replaceNode(key, path, ctrl);
		return visit_(key, ctrl, visitor, path);
	}
	if (typeof ctrl !== "symbol") {
		if (isCollection(node)) {
			path = Object.freeze(path.concat(node));
			for (let i = 0; i < node.items.length; ++i) {
				const ci = visit_(i, node.items[i], visitor, path);
				if (typeof ci === "number") i = ci - 1;
				else if (ci === BREAK$1) return BREAK$1;
				else if (ci === REMOVE$1) {
					node.items.splice(i, 1);
					i -= 1;
				}
			}
		} else if (isPair(node)) {
			path = Object.freeze(path.concat(node));
			const ck = visit_("key", node.key, visitor, path);
			if (ck === BREAK$1) return BREAK$1;
			else if (ck === REMOVE$1) node.key = null;
			const cv = visit_("value", node.value, visitor, path);
			if (cv === BREAK$1) return BREAK$1;
			else if (cv === REMOVE$1) node.value = null;
		}
	}
	return ctrl;
}
/**
* Apply an async visitor to an AST node or document.
*
* Walks through the tree (depth-first) starting from `node`, calling a
* `visitor` function with three arguments:
*   - `key`: For sequence values and map `Pair`, the node's index in the
*     collection. Within a `Pair`, `'key'` or `'value'`, correspondingly.
*     `null` for the root node.
*   - `node`: The current node.
*   - `path`: The ancestry of the current node.
*
* The return value of the visitor may be used to control the traversal:
*   - `Promise`: Must resolve to one of the following values
*   - `undefined` (default): Do nothing and continue
*   - `visit.SKIP`: Do not visit the children of this node, continue with next
*     sibling
*   - `visit.BREAK`: Terminate traversal completely
*   - `visit.REMOVE`: Remove the current node, then continue with the next one
*   - `Node`: Replace the current node, then continue by visiting it
*   - `number`: While iterating the items of a sequence or map, set the index
*     of the next step. This is useful especially if the index of the current
*     node has changed.
*
* If `visitor` is a single function, it will be called with all values
* encountered in the tree, including e.g. `null` values. Alternatively,
* separate visitor functions may be defined for each `Map`, `Pair`, `Seq`,
* `Alias` and `Scalar` node. To define the same visitor function for more than
* one node type, use the `Collection` (map and seq), `Value` (map, seq & scalar)
* and `Node` (alias, map, seq & scalar) targets. Of all these, only the most
* specific defined one will be used for each node.
*/
async function visitAsync(node, visitor) {
	const visitor_ = initVisitor(visitor);
	if (isDocument(node)) {
		if (await visitAsync_(null, node.contents, visitor_, Object.freeze([node])) === REMOVE$1) node.contents = null;
	} else await visitAsync_(null, node, visitor_, Object.freeze([]));
}
/** Terminate visit traversal completely */
visitAsync.BREAK = BREAK$1;
/** Do not visit the children of the current node */
visitAsync.SKIP = SKIP$1;
/** Remove the current node */
visitAsync.REMOVE = REMOVE$1;
async function visitAsync_(key, node, visitor, path) {
	const ctrl = await callVisitor(key, node, visitor, path);
	if (isNode(ctrl) || isPair(ctrl)) {
		replaceNode(key, path, ctrl);
		return visitAsync_(key, ctrl, visitor, path);
	}
	if (typeof ctrl !== "symbol") {
		if (isCollection(node)) {
			path = Object.freeze(path.concat(node));
			for (let i = 0; i < node.items.length; ++i) {
				const ci = await visitAsync_(i, node.items[i], visitor, path);
				if (typeof ci === "number") i = ci - 1;
				else if (ci === BREAK$1) return BREAK$1;
				else if (ci === REMOVE$1) {
					node.items.splice(i, 1);
					i -= 1;
				}
			}
		} else if (isPair(node)) {
			path = Object.freeze(path.concat(node));
			const ck = await visitAsync_("key", node.key, visitor, path);
			if (ck === BREAK$1) return BREAK$1;
			else if (ck === REMOVE$1) node.key = null;
			const cv = await visitAsync_("value", node.value, visitor, path);
			if (cv === BREAK$1) return BREAK$1;
			else if (cv === REMOVE$1) node.value = null;
		}
	}
	return ctrl;
}
function initVisitor(visitor) {
	if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) return Object.assign({
		Alias: visitor.Node,
		Map: visitor.Node,
		Scalar: visitor.Node,
		Seq: visitor.Node
	}, visitor.Value && {
		Map: visitor.Value,
		Scalar: visitor.Value,
		Seq: visitor.Value
	}, visitor.Collection && {
		Map: visitor.Collection,
		Seq: visitor.Collection
	}, visitor);
	return visitor;
}
function callVisitor(key, node, visitor, path) {
	if (typeof visitor === "function") return visitor(key, node, path);
	if (isMap(node)) return visitor.Map?.(key, node, path);
	if (isSeq(node)) return visitor.Seq?.(key, node, path);
	if (isPair(node)) return visitor.Pair?.(key, node, path);
	if (isScalar(node)) return visitor.Scalar?.(key, node, path);
	if (isAlias(node)) return visitor.Alias?.(key, node, path);
}
function replaceNode(key, path, node) {
	const parent = path[path.length - 1];
	if (isCollection(parent)) parent.items[key] = node;
	else if (isPair(parent)) {
		if (key === "key") parent.key = node;
		else parent.value = node;
	} else if (isDocument(parent)) parent.contents = node;
	else {
		const pt = isAlias(parent) ? "alias" : "scalar";
		throw new Error(`Cannot replace node with ${pt} parent`);
	}
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/doc/directives.js
const escapeChars = {
	"!": "%21",
	",": "%2C",
	"[": "%5B",
	"]": "%5D",
	"{": "%7B",
	"}": "%7D"
};
const escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
var Directives = class Directives {
	constructor(yaml, tags) {
		/**
		* The directives-end/doc-start marker `---`. If `null`, a marker may still be
		* included in the document's stringified representation.
		*/
		this.docStart = null;
		/** The doc-end marker `...`.  */
		this.docEnd = false;
		this.yaml = Object.assign({}, Directives.defaultYaml, yaml);
		this.tags = Object.assign({}, Directives.defaultTags, tags);
	}
	clone() {
		const copy = new Directives(this.yaml, this.tags);
		copy.docStart = this.docStart;
		return copy;
	}
	/**
	* During parsing, get a Directives instance for the current document and
	* update the stream state according to the current version's spec.
	*/
	atDocument() {
		const res = new Directives(this.yaml, this.tags);
		switch (this.yaml.version) {
			case "1.1":
				this.atNextDocument = true;
				break;
			case "1.2":
				this.atNextDocument = false;
				this.yaml = {
					explicit: Directives.defaultYaml.explicit,
					version: "1.2"
				};
				this.tags = Object.assign({}, Directives.defaultTags);
		}
		return res;
	}
	/**
	* @param onError - May be called even if the action was successful
	* @returns `true` on success
	*/
	add(line, onError) {
		if (this.atNextDocument) {
			this.yaml = {
				explicit: Directives.defaultYaml.explicit,
				version: "1.1"
			};
			this.tags = Object.assign({}, Directives.defaultTags);
			this.atNextDocument = false;
		}
		const parts = line.trim().split(/[ \t]+/);
		const name = parts.shift();
		switch (name) {
			case "%TAG": {
				if (parts.length !== 2) {
					onError(0, "%TAG directive should contain exactly two parts");
					if (parts.length < 2) return false;
				}
				const [handle, prefix] = parts;
				this.tags[handle] = prefix;
				return true;
			}
			case "%YAML": {
				this.yaml.explicit = true;
				if (parts.length !== 1) {
					onError(0, "%YAML directive should contain exactly one part");
					return false;
				}
				const [version] = parts;
				if (version === "1.1" || version === "1.2") {
					this.yaml.version = version;
					return true;
				} else {
					const isValid = /^\d+\.\d+$/.test(version);
					onError(6, `Unsupported YAML version ${version}`, isValid);
					return false;
				}
			}
			default:
				onError(0, `Unknown directive ${name}`, true);
				return false;
		}
	}
	/**
	* Resolves a tag, matching handles to those defined in %TAG directives.
	*
	* @returns Resolved tag, which may also be the non-specific tag `'!'` or a
	*   `'!local'` tag, or `null` if unresolvable.
	*/
	tagName(source, onError) {
		if (source === "!") return "!";
		if (source[0] !== "!") {
			onError(`Not a valid tag: ${source}`);
			return null;
		}
		if (source[1] === "<") {
			const verbatim = source.slice(2, -1);
			if (verbatim === "!" || verbatim === "!!") {
				onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
				return null;
			}
			if (source[source.length - 1] !== ">") onError("Verbatim tags must end with a >");
			return verbatim;
		}
		const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
		if (!suffix) onError(`The ${source} tag has no suffix`);
		const prefix = this.tags[handle];
		if (prefix) try {
			return prefix + decodeURIComponent(suffix);
		} catch (error) {
			onError(String(error));
			return null;
		}
		if (handle === "!") return source;
		onError(`Could not resolve tag: ${source}`);
		return null;
	}
	/**
	* Given a fully resolved tag, returns its printable string form,
	* taking into account current tag prefixes and defaults.
	*/
	tagString(tag) {
		for (const [handle, prefix] of Object.entries(this.tags)) if (tag.startsWith(prefix)) return handle + escapeTagName(tag.substring(prefix.length));
		return tag[0] === "!" ? tag : `!<${tag}>`;
	}
	toString(doc) {
		const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
		const tagEntries = Object.entries(this.tags);
		let tagNames;
		if (doc && tagEntries.length > 0 && isNode(doc.contents)) {
			const tags = {};
			visit$1(doc.contents, (_key, node) => {
				if (isNode(node) && node.tag) tags[node.tag] = true;
			});
			tagNames = Object.keys(tags);
		} else tagNames = [];
		for (const [handle, prefix] of tagEntries) {
			if (handle === "!!" && prefix === "tag:yaml.org,2002:") continue;
			if (!doc || tagNames.some((tn) => tn.startsWith(prefix))) lines.push(`%TAG ${handle} ${prefix}`);
		}
		return lines.join("\n");
	}
};
Directives.defaultYaml = {
	explicit: false,
	version: "1.2"
};
Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/doc/anchors.js
/**
* Verify that the input string is a valid anchor.
*
* Will throw on errors.
*/
function anchorIsValid(anchor) {
	if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
		const msg = `Anchor must not contain whitespace or control characters: ${JSON.stringify(anchor)}`;
		throw new Error(msg);
	}
	return true;
}
function anchorNames(root) {
	const anchors = /* @__PURE__ */ new Set();
	visit$1(root, { Value(_key, node) {
		if (node.anchor) anchors.add(node.anchor);
	} });
	return anchors;
}
/** Find a new anchor name with the given `prefix` and a one-indexed suffix. */
function findNewAnchor(prefix, exclude) {
	for (let i = 1;; ++i) {
		const name = `${prefix}${i}`;
		if (!exclude.has(name)) return name;
	}
}
function createNodeAnchors(doc, prefix) {
	const aliasObjects = [];
	const sourceObjects = /* @__PURE__ */ new Map();
	let prevAnchors = null;
	return {
		onAnchor: (source) => {
			aliasObjects.push(source);
			prevAnchors ?? (prevAnchors = anchorNames(doc));
			const anchor = findNewAnchor(prefix, prevAnchors);
			prevAnchors.add(anchor);
			return anchor;
		},
		/**
		* With circular references, the source node is only resolved after all
		* of its child nodes are. This is why anchors are set only after all of
		* the nodes have been created.
		*/
		setAnchors: () => {
			for (const source of aliasObjects) {
				const ref = sourceObjects.get(source);
				if (typeof ref === "object" && ref.anchor && (isScalar(ref.node) || isCollection(ref.node))) ref.node.anchor = ref.anchor;
				else {
					const error = /* @__PURE__ */ new Error("Failed to resolve repeated object (this should not happen)");
					error.source = source;
					throw error;
				}
			}
		},
		sourceObjects
	};
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/doc/applyReviver.js
/**
* Applies the JSON.parse reviver algorithm as defined in the ECMA-262 spec,
* in section 24.5.1.1 "Runtime Semantics: InternalizeJSONProperty" of the
* 2021 edition: https://tc39.es/ecma262/#sec-json.parse
*
* Includes extensions for handling Map and Set objects.
*/
function applyReviver(reviver, obj, key, val) {
	if (val && typeof val === "object") {
		if (Array.isArray(val)) for (let i = 0, len = val.length; i < len; ++i) {
			const v0 = val[i];
			const v1 = applyReviver(reviver, val, String(i), v0);
			if (v1 === void 0) delete val[i];
			else if (v1 !== v0) val[i] = v1;
		}
		else if (val instanceof Map) for (const k of Array.from(val.keys())) {
			const v0 = val.get(k);
			const v1 = applyReviver(reviver, val, k, v0);
			if (v1 === void 0) val.delete(k);
			else if (v1 !== v0) val.set(k, v1);
		}
		else if (val instanceof Set) for (const v0 of Array.from(val)) {
			const v1 = applyReviver(reviver, val, v0, v0);
			if (v1 === void 0) val.delete(v0);
			else if (v1 !== v0) {
				val.delete(v0);
				val.add(v1);
			}
		}
		else for (const [k, v0] of Object.entries(val)) {
			const v1 = applyReviver(reviver, val, k, v0);
			if (v1 === void 0) delete val[k];
			else if (v1 !== v0) val[k] = v1;
		}
	}
	return reviver.call(obj, key, val);
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/toJS.js
/**
* Recursively convert any node or its contents to native JavaScript
*
* @param value - The input value
* @param arg - If `value` defines a `toJSON()` method, use this
*   as its first argument
* @param ctx - Conversion context, originally set in Document#toJS(). If
*   `{ keep: true }` is not set, output should be suitable for JSON
*   stringification.
*/
function toJS(value, arg, ctx) {
	if (Array.isArray(value)) return value.map((v, i) => toJS(v, String(i), ctx));
	if (value && typeof value.toJSON === "function") {
		if (!ctx || !hasAnchor(value)) return value.toJSON(arg, ctx);
		const data = {
			aliasCount: 0,
			count: 1,
			res: void 0
		};
		ctx.anchors.set(value, data);
		ctx.onCreate = (res) => {
			data.res = res;
			delete ctx.onCreate;
		};
		const res = value.toJSON(arg, ctx);
		if (ctx.onCreate) ctx.onCreate(res);
		return res;
	}
	if (typeof value === "bigint" && !ctx?.keep) return Number(value);
	return value;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/Node.js
var NodeBase = class {
	constructor(type) {
		Object.defineProperty(this, NODE_TYPE, { value: type });
	}
	/** Create a copy of this node.  */
	clone() {
		const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
		if (this.range) copy.range = this.range.slice();
		return copy;
	}
	/** A plain JavaScript representation of this node. */
	toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
		if (!isDocument(doc)) throw new TypeError("A document argument is required");
		const ctx = {
			anchors: /* @__PURE__ */ new Map(),
			doc,
			keep: true,
			mapAsMap: mapAsMap === true,
			mapKeyWarned: false,
			maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
		};
		const res = toJS(this, "", ctx);
		if (typeof onAnchor === "function") for (const { count, res } of ctx.anchors.values()) onAnchor(res, count);
		return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/Alias.js
var Alias = class extends NodeBase {
	constructor(source) {
		super(ALIAS);
		this.source = source;
		Object.defineProperty(this, "tag", { set() {
			throw new Error("Alias nodes cannot have tags");
		} });
	}
	/**
	* Resolve the value of this alias within `doc`, finding the last
	* instance of the `source` anchor before this node.
	*/
	resolve(doc, ctx) {
		if (ctx?.maxAliasCount === 0) throw new ReferenceError("Alias resolution is disabled");
		let nodes;
		if (ctx?.aliasResolveCache) nodes = ctx.aliasResolveCache;
		else {
			nodes = [];
			visit$1(doc, { Node: (_key, node) => {
				if (isAlias(node) || hasAnchor(node)) nodes.push(node);
			} });
			if (ctx) ctx.aliasResolveCache = nodes;
		}
		let found = void 0;
		for (const node of nodes) {
			if (node === this) break;
			if (node.anchor === this.source) found = node;
		}
		return found;
	}
	toJSON(_arg, ctx) {
		if (!ctx) return { source: this.source };
		const { anchors, doc, maxAliasCount } = ctx;
		const source = this.resolve(doc, ctx);
		if (!source) {
			const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
			throw new ReferenceError(msg);
		}
		let data = anchors.get(source);
		if (!data) {
			toJS(source, null, ctx);
			data = anchors.get(source);
		}
		/* istanbul ignore if */
		if (data?.res === void 0) throw new ReferenceError("This should not happen: Alias anchor was not resolved?");
		if (maxAliasCount >= 0) {
			data.count += 1;
			if (data.aliasCount === 0) data.aliasCount = getAliasCount(doc, source, anchors);
			if (data.count * data.aliasCount > maxAliasCount) throw new ReferenceError("Excessive alias count indicates a resource exhaustion attack");
		}
		return data.res;
	}
	toString(ctx, _onComment, _onChompKeep) {
		const src = `*${this.source}`;
		if (ctx) {
			anchorIsValid(this.source);
			if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
				const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
				throw new Error(msg);
			}
			if (ctx.implicitKey) return `${src} `;
		}
		return src;
	}
};
function getAliasCount(doc, node, anchors) {
	if (isAlias(node)) {
		const source = node.resolve(doc);
		const anchor = anchors && source && anchors.get(source);
		return anchor ? anchor.count * anchor.aliasCount : 0;
	} else if (isCollection(node)) {
		let count = 0;
		for (const item of node.items) {
			const c = getAliasCount(doc, item, anchors);
			if (c > count) count = c;
		}
		return count;
	} else if (isPair(node)) {
		const kc = getAliasCount(doc, node.key, anchors);
		const vc = getAliasCount(doc, node.value, anchors);
		return Math.max(kc, vc);
	}
	return 1;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/Scalar.js
const isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
var Scalar = class extends NodeBase {
	constructor(value) {
		super(SCALAR$1);
		this.value = value;
	}
	toJSON(arg, ctx) {
		return ctx?.keep ? this.value : toJS(this.value, arg, ctx);
	}
	toString() {
		return String(this.value);
	}
};
Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
Scalar.PLAIN = "PLAIN";
Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/doc/createNode.js
const defaultTagPrefix = "tag:yaml.org,2002:";
function findTagObject(value, tagName, tags) {
	if (tagName) {
		const match = tags.filter((t) => t.tag === tagName);
		const tagObj = match.find((t) => !t.format) ?? match[0];
		if (!tagObj) throw new Error(`Tag ${tagName} not found`);
		return tagObj;
	}
	return tags.find((t) => t.identify?.(value) && !t.format);
}
function createNode(value, tagName, ctx) {
	if (isDocument(value)) value = value.contents;
	if (isNode(value)) return value;
	if (isPair(value)) {
		const map = ctx.schema[MAP].createNode?.(ctx.schema, null, ctx);
		map.items.push(value);
		return map;
	}
	if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) value = value.valueOf();
	const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
	let ref = void 0;
	if (aliasDuplicateObjects && value && typeof value === "object") {
		ref = sourceObjects.get(value);
		if (ref) {
			ref.anchor ?? (ref.anchor = onAnchor(value));
			return new Alias(ref.anchor);
		} else {
			ref = {
				anchor: null,
				node: null
			};
			sourceObjects.set(value, ref);
		}
	}
	if (tagName?.startsWith("!!")) tagName = defaultTagPrefix + tagName.slice(2);
	let tagObj = findTagObject(value, tagName, schema.tags);
	if (!tagObj) {
		if (value && typeof value.toJSON === "function") value = value.toJSON();
		if (!value || typeof value !== "object") {
			const node = new Scalar(value);
			if (ref) ref.node = node;
			return node;
		}
		tagObj = value instanceof Map ? schema[MAP] : Symbol.iterator in Object(value) ? schema[SEQ] : schema[MAP];
	}
	if (onTagObj) {
		onTagObj(tagObj);
		delete ctx.onTagObj;
	}
	const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar(value);
	if (tagName) node.tag = tagName;
	else if (!tagObj.default) node.tag = tagObj.tag;
	if (ref) ref.node = node;
	return node;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/Collection.js
function collectionFromPath(schema, path, value) {
	let v = value;
	for (let i = path.length - 1; i >= 0; --i) {
		const k = path[i];
		if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
			const a = [];
			a[k] = v;
			v = a;
		} else v = /* @__PURE__ */ new Map([[k, v]]);
	}
	return createNode(v, void 0, {
		aliasDuplicateObjects: false,
		keepUndefined: false,
		onAnchor: () => {
			throw new Error("This should not happen, please report a bug.");
		},
		schema,
		sourceObjects: /* @__PURE__ */ new Map()
	});
}
const isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
var Collection = class extends NodeBase {
	constructor(type, schema) {
		super(type);
		Object.defineProperty(this, "schema", {
			value: schema,
			configurable: true,
			enumerable: false,
			writable: true
		});
	}
	/**
	* Create a copy of this collection.
	*
	* @param schema - If defined, overwrites the original's schema
	*/
	clone(schema) {
		const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
		if (schema) copy.schema = schema;
		copy.items = copy.items.map((it) => isNode(it) || isPair(it) ? it.clone(schema) : it);
		if (this.range) copy.range = this.range.slice();
		return copy;
	}
	/**
	* Adds a value to the collection. For `!!map` and `!!omap` the value must
	* be a Pair instance or a `{ key, value }` object, which may not have a key
	* that already exists in the map.
	*/
	addIn(path, value) {
		if (isEmptyPath(path)) this.add(value);
		else {
			const [key, ...rest] = path;
			const node = this.get(key, true);
			if (isCollection(node)) node.addIn(rest, value);
			else if (node === void 0 && this.schema) this.set(key, collectionFromPath(this.schema, rest, value));
			else throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
		}
	}
	/**
	* Removes a value from the collection.
	* @returns `true` if the item was found and removed.
	*/
	deleteIn(path) {
		const [key, ...rest] = path;
		if (rest.length === 0) return this.delete(key);
		const node = this.get(key, true);
		if (isCollection(node)) return node.deleteIn(rest);
		else throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
	}
	/**
	* Returns item at `key`, or `undefined` if not found. By default unwraps
	* scalar values from their surrounding node; to disable set `keepScalar` to
	* `true` (collections are always returned intact).
	*/
	getIn(path, keepScalar) {
		const [key, ...rest] = path;
		const node = this.get(key, true);
		if (rest.length === 0) return !keepScalar && isScalar(node) ? node.value : node;
		else return isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
	}
	hasAllNullValues(allowScalar) {
		return this.items.every((node) => {
			if (!isPair(node)) return false;
			const n = node.value;
			return n == null || allowScalar && isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
		});
	}
	/**
	* Checks if the collection includes a value with the key `key`.
	*/
	hasIn(path) {
		const [key, ...rest] = path;
		if (rest.length === 0) return this.has(key);
		const node = this.get(key, true);
		return isCollection(node) ? node.hasIn(rest) : false;
	}
	/**
	* Sets a value in this collection. For `!!set`, `value` needs to be a
	* boolean to add/remove the item from the set.
	*/
	setIn(path, value) {
		const [key, ...rest] = path;
		if (rest.length === 0) this.set(key, value);
		else {
			const node = this.get(key, true);
			if (isCollection(node)) node.setIn(rest, value);
			else if (node === void 0 && this.schema) this.set(key, collectionFromPath(this.schema, rest, value));
			else throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
		}
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringifyComment.js
/**
* Stringifies a comment.
*
* Empty comment lines are left empty,
* lines consisting of a single space are replaced by `#`,
* and all other lines are prefixed with a `#`.
*/
const stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
function indentComment(comment, indent) {
	if (/^\n+$/.test(comment)) return comment.substring(1);
	return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
}
const lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/foldFlowLines.js
const FOLD_FLOW = "flow";
const FOLD_BLOCK = "block";
const FOLD_QUOTED = "quoted";
/**
* Tries to keep input at up to `lineWidth` characters, splitting only on spaces
* not followed by newlines or spaces unless `mode` is `'quoted'`. Lines are
* terminated with `\n` and started with `indent`.
*/
function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
	if (!lineWidth || lineWidth < 0) return text;
	if (lineWidth < minContentWidth) minContentWidth = 0;
	const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
	if (text.length <= endStep) return text;
	const folds = [];
	const escapedFolds = {};
	let end = lineWidth - indent.length;
	if (typeof indentAtStart === "number") {
		if (indentAtStart > lineWidth - Math.max(2, minContentWidth)) folds.push(0);
		else end = lineWidth - indentAtStart;
	}
	let split = void 0;
	let prev = void 0;
	let overflow = false;
	let i = -1;
	let escStart = -1;
	let escEnd = -1;
	if (mode === "block") {
		i = consumeMoreIndentedLines(text, i, indent.length);
		if (i !== -1) end = i + endStep;
	}
	for (let ch; ch = text[i += 1];) {
		if (mode === "quoted" && ch === "\\") {
			escStart = i;
			switch (text[i + 1]) {
				case "x":
					i += 3;
					break;
				case "u":
					i += 5;
					break;
				case "U":
					i += 9;
					break;
				default: i += 1;
			}
			escEnd = i;
		}
		if (ch === "\n") {
			if (mode === "block") i = consumeMoreIndentedLines(text, i, indent.length);
			end = i + indent.length + endStep;
			split = void 0;
		} else {
			if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
				const next = text[i + 1];
				if (next && next !== " " && next !== "\n" && next !== "	") split = i;
			}
			if (i >= end) {
				if (split) {
					folds.push(split);
					end = split + endStep;
					split = void 0;
				} else if (mode === "quoted") {
					while (prev === " " || prev === "	") {
						prev = ch;
						ch = text[i += 1];
						overflow = true;
					}
					const j = i > escEnd + 1 ? i - 2 : escStart - 1;
					if (escapedFolds[j]) return text;
					folds.push(j);
					escapedFolds[j] = true;
					end = j + endStep;
					split = void 0;
				} else overflow = true;
			}
		}
		prev = ch;
	}
	if (overflow && onOverflow) onOverflow();
	if (folds.length === 0) return text;
	if (onFold) onFold();
	let res = text.slice(0, folds[0]);
	for (let i = 0; i < folds.length; ++i) {
		const fold = folds[i];
		const end = folds[i + 1] || text.length;
		if (fold === 0) res = `\n${indent}${text.slice(0, end)}`;
		else {
			if (mode === "quoted" && escapedFolds[fold]) res += `${text[fold]}\\`;
			res += `\n${indent}${text.slice(fold + 1, end)}`;
		}
	}
	return res;
}
/**
* Presumes `i + 1` is at the start of a line
* @returns index of last newline in more-indented block
*/
function consumeMoreIndentedLines(text, i, indent) {
	let end = i;
	let start = i + 1;
	let ch = text[start];
	while (ch === " " || ch === "	") if (i < start + indent) ch = text[++i];
	else {
		do
			ch = text[++i];
		while (ch && ch !== "\n");
		end = i;
		start = i + 1;
		ch = text[start];
	}
	return end;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringifyString.js
const getFoldOptions = (ctx, isBlock) => ({
	indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
	lineWidth: ctx.options.lineWidth,
	minContentWidth: ctx.options.minContentWidth
});
const containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
function lineLengthOverLimit(str, lineWidth, indentLength) {
	if (!lineWidth || lineWidth < 0) return false;
	const limit = lineWidth - indentLength;
	const strLen = str.length;
	if (strLen <= limit) return false;
	for (let i = 0, start = 0; i < strLen; ++i) if (str[i] === "\n") {
		if (i - start > limit) return true;
		start = i + 1;
		if (strLen - start <= limit) return false;
	}
	return true;
}
function doubleQuotedString(value, ctx) {
	const json = JSON.stringify(value);
	if (ctx.options.doubleQuotedAsJSON) return json;
	const { implicitKey } = ctx;
	const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
	const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
	let str = "";
	let start = 0;
	for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
		if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
			str += json.slice(start, i) + "\\ ";
			i += 1;
			start = i;
			ch = "\\";
		}
		if (ch === "\\") switch (json[i + 1]) {
			case "u":
				{
					str += json.slice(start, i);
					const code = json.substr(i + 2, 4);
					switch (code) {
						case "0000":
							str += "\\0";
							break;
						case "0007":
							str += "\\a";
							break;
						case "000b":
							str += "\\v";
							break;
						case "001b":
							str += "\\e";
							break;
						case "0085":
							str += "\\N";
							break;
						case "00a0":
							str += "\\_";
							break;
						case "2028":
							str += "\\L";
							break;
						case "2029":
							str += "\\P";
							break;
						default: if (code.substr(0, 2) === "00") str += "\\x" + code.substr(2);
						else str += json.substr(i, 6);
					}
					i += 5;
					start = i + 1;
				}
				break;
			case "n":
				if (implicitKey || json[i + 2] === "\"" || json.length < minMultiLineLength) i += 1;
				else {
					str += json.slice(start, i) + "\n\n";
					while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== "\"") {
						str += "\n";
						i += 2;
					}
					str += indent;
					if (json[i + 2] === " ") str += "\\";
					i += 1;
					start = i + 1;
				}
				break;
			default: i += 1;
		}
	}
	str = start ? str + json.slice(start) : json;
	return implicitKey ? str : foldFlowLines(str, indent, FOLD_QUOTED, getFoldOptions(ctx, false));
}
function singleQuotedString(value, ctx) {
	if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value)) return doubleQuotedString(value, ctx);
	const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
	const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&\n${indent}`) + "'";
	return ctx.implicitKey ? res : foldFlowLines(res, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function quotedString(value, ctx) {
	const { singleQuote } = ctx.options;
	let qs;
	if (singleQuote === false) qs = doubleQuotedString;
	else {
		const hasDouble = value.includes("\"");
		const hasSingle = value.includes("'");
		if (hasDouble && !hasSingle) qs = singleQuotedString;
		else if (hasSingle && !hasDouble) qs = doubleQuotedString;
		else qs = singleQuote ? singleQuotedString : doubleQuotedString;
	}
	return qs(value, ctx);
}
let blockEndNewlines;
try {
	blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
} catch {
	blockEndNewlines = /\n+(?!\n|$)/g;
}
function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
	const { blockQuote, commentString, lineWidth } = ctx.options;
	if (!blockQuote || /\n[\t ]+$/.test(value)) return quotedString(value, ctx);
	const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
	const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.BLOCK_FOLDED ? false : type === Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
	if (!value) return literal ? "|\n" : ">\n";
	let chomp;
	let endStart;
	for (endStart = value.length; endStart > 0; --endStart) {
		const ch = value[endStart - 1];
		if (ch !== "\n" && ch !== "	" && ch !== " ") break;
	}
	let end = value.substring(endStart);
	const endNlPos = end.indexOf("\n");
	if (endNlPos === -1) chomp = "-";
	else if (value === end || endNlPos !== end.length - 1) {
		chomp = "+";
		if (onChompKeep) onChompKeep();
	} else chomp = "";
	if (end) {
		value = value.slice(0, -end.length);
		if (end[end.length - 1] === "\n") end = end.slice(0, -1);
		end = end.replace(blockEndNewlines, `$&${indent}`);
	}
	let startWithSpace = false;
	let startEnd;
	let startNlPos = -1;
	for (startEnd = 0; startEnd < value.length; ++startEnd) {
		const ch = value[startEnd];
		if (ch === " ") startWithSpace = true;
		else if (ch === "\n") startNlPos = startEnd;
		else break;
	}
	let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
	if (start) {
		value = value.substring(start.length);
		start = start.replace(/\n+/g, `$&${indent}`);
	}
	let header = (startWithSpace ? indent ? "2" : "1" : "") + chomp;
	if (comment) {
		header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
		if (onComment) onComment();
	}
	if (!literal) {
		const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
		let literalFallback = false;
		const foldOptions = getFoldOptions(ctx, true);
		if (blockQuote !== "folded" && type !== Scalar.BLOCK_FOLDED) foldOptions.onOverflow = () => {
			literalFallback = true;
		};
		const body = foldFlowLines(`${start}${foldedValue}${end}`, indent, FOLD_BLOCK, foldOptions);
		if (!literalFallback) return `>${header}\n${indent}${body}`;
	}
	value = value.replace(/\n+/g, `$&${indent}`);
	return `|${header}\n${indent}${start}${value}${end}`;
}
function plainString(item, ctx, onComment, onChompKeep) {
	const { type, value } = item;
	const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
	if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) return quotedString(value, ctx);
	if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
	if (!implicitKey && !inFlow && type !== Scalar.PLAIN && value.includes("\n")) return blockString(item, ctx, onComment, onChompKeep);
	if (containsDocumentMarker(value)) {
		if (indent === "") {
			ctx.forceBlockIndent = true;
			return blockString(item, ctx, onComment, onChompKeep);
		} else if (implicitKey && indent === indentStep) return quotedString(value, ctx);
	}
	const str = value.replace(/\n+/g, `$&\n${indent}`);
	if (actualString) {
		const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
		const { compat, tags } = ctx.doc.schema;
		if (tags.some(test) || compat?.some(test)) return quotedString(value, ctx);
	}
	return implicitKey ? str : foldFlowLines(str, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function stringifyString(item, ctx, onComment, onChompKeep) {
	const { implicitKey, inFlow } = ctx;
	const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
	let { type } = item;
	if (type !== Scalar.QUOTE_DOUBLE) {
		if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value)) type = Scalar.QUOTE_DOUBLE;
	}
	const _stringify = (_type) => {
		switch (_type) {
			case Scalar.BLOCK_FOLDED:
			case Scalar.BLOCK_LITERAL: return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
			case Scalar.QUOTE_DOUBLE: return doubleQuotedString(ss.value, ctx);
			case Scalar.QUOTE_SINGLE: return singleQuotedString(ss.value, ctx);
			case Scalar.PLAIN: return plainString(ss, ctx, onComment, onChompKeep);
			default: return null;
		}
	};
	let res = _stringify(type);
	if (res === null) {
		const { defaultKeyType, defaultStringType } = ctx.options;
		const t = implicitKey && defaultKeyType || defaultStringType;
		res = _stringify(t);
		if (res === null) throw new Error(`Unsupported default string type ${t}`);
	}
	return res;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringify.js
function createStringifyContext(doc, options) {
	const opt = Object.assign({
		blockQuote: true,
		commentString: stringifyComment,
		defaultKeyType: null,
		defaultStringType: "PLAIN",
		directives: null,
		doubleQuotedAsJSON: false,
		doubleQuotedMinMultiLineLength: 40,
		falseStr: "false",
		flowCollectionPadding: true,
		indentSeq: true,
		lineWidth: 80,
		minContentWidth: 20,
		nullStr: "null",
		simpleKeys: false,
		singleQuote: null,
		trailingComma: false,
		trueStr: "true",
		verifyAliasOrder: true
	}, doc.schema.toStringOptions, options);
	let inFlow;
	switch (opt.collectionStyle) {
		case "block":
			inFlow = false;
			break;
		case "flow":
			inFlow = true;
			break;
		default: inFlow = null;
	}
	return {
		anchors: /* @__PURE__ */ new Set(),
		doc,
		flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
		indent: "",
		indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
		inFlow,
		options: opt
	};
}
function getTagObject(tags, item) {
	if (item.tag) {
		const match = tags.filter((t) => t.tag === item.tag);
		if (match.length > 0) return match.find((t) => t.format === item.format) ?? match[0];
	}
	let tagObj = void 0;
	let obj;
	if (isScalar(item)) {
		obj = item.value;
		let match = tags.filter((t) => t.identify?.(obj));
		if (match.length > 1) {
			const testMatch = match.filter((t) => t.test);
			if (testMatch.length > 0) match = testMatch;
		}
		tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
	} else {
		obj = item;
		tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
	}
	if (!tagObj) {
		const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
		throw new Error(`Tag not resolved for ${name} value`);
	}
	return tagObj;
}
function stringifyProps(node, tagObj, { anchors, doc }) {
	if (!doc.directives) return "";
	const props = [];
	const anchor = (isScalar(node) || isCollection(node)) && node.anchor;
	if (anchor && anchorIsValid(anchor)) {
		anchors.add(anchor);
		props.push(`&${anchor}`);
	}
	const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
	if (tag) props.push(doc.directives.tagString(tag));
	return props.join(" ");
}
function stringify(item, ctx, onComment, onChompKeep) {
	if (isPair(item)) return item.toString(ctx, onComment, onChompKeep);
	if (isAlias(item)) {
		if (ctx.doc.directives) return item.toString(ctx);
		if (ctx.resolvedAliases?.has(item)) throw new TypeError(`Cannot stringify circular structure without alias nodes`);
		else {
			if (ctx.resolvedAliases) ctx.resolvedAliases.add(item);
			else ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
			item = item.resolve(ctx.doc);
		}
	}
	let tagObj = void 0;
	const node = isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
	tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
	const props = stringifyProps(node, tagObj, ctx);
	if (props.length > 0) ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
	const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : isScalar(node) ? stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
	if (!props) return str;
	return isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}\n${ctx.indent}${str}`;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringifyPair.js
function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
	const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
	let keyComment = isNode(key) && key.comment || null;
	if (simpleKeys) {
		if (keyComment) throw new Error("With simple keys, key nodes cannot have comments");
		if (isCollection(key) || !isNode(key) && typeof key === "object") throw new Error("With simple keys, collection cannot be used as a key value");
	}
	let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || isCollection(key) || (isScalar(key) ? key.type === Scalar.BLOCK_FOLDED || key.type === Scalar.BLOCK_LITERAL : typeof key === "object"));
	ctx = Object.assign({}, ctx, {
		allNullValues: false,
		implicitKey: !explicitKey && (simpleKeys || !allNullValues),
		indent: indent + indentStep
	});
	let keyCommentDone = false;
	let chompKeep = false;
	let str = stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
	if (!explicitKey && !ctx.inFlow && str.length > 1024) {
		if (simpleKeys) throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
		explicitKey = true;
	}
	if (ctx.inFlow) {
		if (allNullValues || value == null) {
			if (keyCommentDone && onComment) onComment();
			return str === "" ? "?" : explicitKey ? `? ${str}` : str;
		}
	} else if (allNullValues && !simpleKeys || value == null && explicitKey) {
		str = `? ${str}`;
		if (keyComment && !keyCommentDone) str += lineComment(str, ctx.indent, commentString(keyComment));
		else if (chompKeep && onChompKeep) onChompKeep();
		return str;
	}
	if (keyCommentDone) keyComment = null;
	if (explicitKey) {
		if (keyComment) str += lineComment(str, ctx.indent, commentString(keyComment));
		str = `? ${str}\n${indent}:`;
	} else {
		str = `${str}:`;
		if (keyComment) str += lineComment(str, ctx.indent, commentString(keyComment));
	}
	let vsb, vcb, valueComment;
	if (isNode(value)) {
		vsb = !!value.spaceBefore;
		vcb = value.commentBefore;
		valueComment = value.comment;
	} else {
		vsb = false;
		vcb = null;
		valueComment = null;
		if (value && typeof value === "object") value = doc.createNode(value);
	}
	ctx.implicitKey = false;
	if (!explicitKey && !keyComment && isScalar(value)) ctx.indentAtStart = str.length + 1;
	chompKeep = false;
	if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && isSeq(value) && !value.flow && !value.tag && !value.anchor) ctx.indent = ctx.indent.substring(2);
	let valueCommentDone = false;
	const valueStr = stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
	let ws = " ";
	if (keyComment || vsb || vcb) {
		ws = vsb ? "\n" : "";
		if (vcb) {
			const cs = commentString(vcb);
			ws += `\n${indentComment(cs, ctx.indent)}`;
		}
		if (valueStr === "" && !ctx.inFlow) {
			if (ws === "\n" && valueComment) ws = "\n\n";
		} else ws += `\n${ctx.indent}`;
	} else if (!explicitKey && isCollection(value)) {
		const vs0 = valueStr[0];
		const nl0 = valueStr.indexOf("\n");
		const hasNewline = nl0 !== -1;
		const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
		if (hasNewline || !flow) {
			let hasPropsLine = false;
			if (hasNewline && (vs0 === "&" || vs0 === "!")) {
				let sp0 = valueStr.indexOf(" ");
				if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") sp0 = valueStr.indexOf(" ", sp0 + 1);
				if (sp0 === -1 || nl0 < sp0) hasPropsLine = true;
			}
			if (!hasPropsLine) ws = `\n${ctx.indent}`;
		}
	} else if (valueStr === "" || valueStr[0] === "\n") ws = "";
	str += ws + valueStr;
	if (ctx.inFlow) {
		if (valueCommentDone && onComment) onComment();
	} else if (valueComment && !valueCommentDone) str += lineComment(str, ctx.indent, commentString(valueComment));
	else if (chompKeep && onChompKeep) onChompKeep();
	return str;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/log.js
function warn(logLevel, warning) {
	if (logLevel === "debug" || logLevel === "warn") console.warn(warning);
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/merge.js
const MERGE_KEY = "<<";
const merge = {
	identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
	default: "key",
	tag: "tag:yaml.org,2002:merge",
	test: /^<<$/,
	resolve: () => Object.assign(new Scalar(Symbol(MERGE_KEY)), { addToJSMap: addMergeToJSMap }),
	stringify: () => MERGE_KEY
};
const isMergeKey = (ctx, key) => (merge.identify(key) || isScalar(key) && (!key.type || key.type === Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
function addMergeToJSMap(ctx, map, value) {
	const source = resolveAliasValue(ctx, value);
	if (isSeq(source)) for (const it of source.items) mergeValue(ctx, map, it);
	else if (Array.isArray(source)) for (const it of source) mergeValue(ctx, map, it);
	else mergeValue(ctx, map, source);
}
function mergeValue(ctx, map, value) {
	const source = resolveAliasValue(ctx, value);
	if (!isMap(source)) throw new Error("Merge sources must be maps or map aliases");
	const srcMap = source.toJSON(null, ctx, Map);
	for (const [key, value] of srcMap) if (map instanceof Map) {
		if (!map.has(key)) map.set(key, value);
	} else if (map instanceof Set) map.add(key);
	else if (!Object.prototype.hasOwnProperty.call(map, key)) Object.defineProperty(map, key, {
		value,
		writable: true,
		enumerable: true,
		configurable: true
	});
	return map;
}
function resolveAliasValue(ctx, value) {
	return ctx && isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/addPairToJSMap.js
function addPairToJSMap(ctx, map, { key, value }) {
	if (isNode(key) && key.addToJSMap) key.addToJSMap(ctx, map, value);
	else if (isMergeKey(ctx, key)) addMergeToJSMap(ctx, map, value);
	else {
		const jsKey = toJS(key, "", ctx);
		if (map instanceof Map) map.set(jsKey, toJS(value, jsKey, ctx));
		else if (map instanceof Set) map.add(jsKey);
		else {
			const stringKey = stringifyKey(key, jsKey, ctx);
			const jsValue = toJS(value, stringKey, ctx);
			if (stringKey in map) Object.defineProperty(map, stringKey, {
				value: jsValue,
				writable: true,
				enumerable: true,
				configurable: true
			});
			else map[stringKey] = jsValue;
		}
	}
	return map;
}
function stringifyKey(key, jsKey, ctx) {
	if (jsKey === null) return "";
	if (typeof jsKey !== "object") return String(jsKey);
	if (isNode(key) && ctx?.doc) {
		const strCtx = createStringifyContext(ctx.doc, {});
		strCtx.anchors = /* @__PURE__ */ new Set();
		for (const node of ctx.anchors.keys()) strCtx.anchors.add(node.anchor);
		strCtx.inFlow = true;
		strCtx.inStringifyKey = true;
		const strKey = key.toString(strCtx);
		if (!ctx.mapKeyWarned) {
			let jsonStr = JSON.stringify(strKey);
			if (jsonStr.length > 40) jsonStr = jsonStr.substring(0, 36) + "...\"";
			warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
			ctx.mapKeyWarned = true;
		}
		return strKey;
	}
	return JSON.stringify(jsKey);
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/Pair.js
function createPair(key, value, ctx) {
	return new Pair(createNode(key, void 0, ctx), createNode(value, void 0, ctx));
}
var Pair = class Pair {
	constructor(key, value = null) {
		Object.defineProperty(this, NODE_TYPE, { value: PAIR });
		this.key = key;
		this.value = value;
	}
	clone(schema) {
		let { key, value } = this;
		if (isNode(key)) key = key.clone(schema);
		if (isNode(value)) value = value.clone(schema);
		return new Pair(key, value);
	}
	toJSON(_, ctx) {
		return addPairToJSMap(ctx, ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {}, this);
	}
	toString(ctx, onComment, onChompKeep) {
		return ctx?.doc ? stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringifyCollection.js
function stringifyCollection(collection, ctx, options) {
	return (ctx.inFlow ?? collection.flow ? stringifyFlowCollection : stringifyBlockCollection)(collection, ctx, options);
}
function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
	const { indent, options: { commentString } } = ctx;
	const itemCtx = Object.assign({}, ctx, {
		indent: itemIndent,
		type: null
	});
	let chompKeep = false;
	const lines = [];
	for (let i = 0; i < items.length; ++i) {
		const item = items[i];
		let comment = null;
		if (isNode(item)) {
			if (!chompKeep && item.spaceBefore) lines.push("");
			addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
			if (item.comment) comment = item.comment;
		} else if (isPair(item)) {
			const ik = isNode(item.key) ? item.key : null;
			if (ik) {
				if (!chompKeep && ik.spaceBefore) lines.push("");
				addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
			}
		}
		chompKeep = false;
		let str = stringify(item, itemCtx, () => comment = null, () => chompKeep = true);
		if (comment) str += lineComment(str, itemIndent, commentString(comment));
		if (chompKeep && comment) chompKeep = false;
		lines.push(blockItemPrefix + str);
	}
	let str;
	if (lines.length === 0) str = flowChars.start + flowChars.end;
	else {
		str = lines[0];
		for (let i = 1; i < lines.length; ++i) {
			const line = lines[i];
			str += line ? `\n${indent}${line}` : "\n";
		}
	}
	if (comment) {
		str += "\n" + indentComment(commentString(comment), indent);
		if (onComment) onComment();
	} else if (chompKeep && onChompKeep) onChompKeep();
	return str;
}
function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
	const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
	itemIndent += indentStep;
	const itemCtx = Object.assign({}, ctx, {
		indent: itemIndent,
		inFlow: true,
		type: null
	});
	let reqNewline = false;
	let linesAtValue = 0;
	const lines = [];
	for (let i = 0; i < items.length; ++i) {
		const item = items[i];
		let comment = null;
		if (isNode(item)) {
			if (item.spaceBefore) lines.push("");
			addCommentBefore(ctx, lines, item.commentBefore, false);
			if (item.comment) comment = item.comment;
		} else if (isPair(item)) {
			const ik = isNode(item.key) ? item.key : null;
			if (ik) {
				if (ik.spaceBefore) lines.push("");
				addCommentBefore(ctx, lines, ik.commentBefore, false);
				if (ik.comment) reqNewline = true;
			}
			const iv = isNode(item.value) ? item.value : null;
			if (iv) {
				if (iv.comment) comment = iv.comment;
				if (iv.commentBefore) reqNewline = true;
			} else if (item.value == null && ik?.comment) comment = ik.comment;
		}
		if (comment) reqNewline = true;
		let str = stringify(item, itemCtx, () => comment = null);
		reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
		if (i < items.length - 1) str += ",";
		else if (ctx.options.trailingComma) {
			if (ctx.options.lineWidth > 0) reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
			if (reqNewline) str += ",";
		}
		if (comment) str += lineComment(str, itemIndent, commentString(comment));
		lines.push(str);
		linesAtValue = lines.length;
	}
	const { start, end } = flowChars;
	if (lines.length === 0) return start + end;
	else {
		if (!reqNewline) {
			const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
			reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
		}
		if (reqNewline) {
			let str = start;
			for (const line of lines) str += line ? `\n${indentStep}${indent}${line}` : "\n";
			return `${str}\n${indent}${end}`;
		} else return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
	}
}
function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
	if (comment && chompKeep) comment = comment.replace(/^\n+/, "");
	if (comment) {
		const ic = indentComment(commentString(comment), indent);
		lines.push(ic.trimStart());
	}
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/YAMLMap.js
function findPair(items, key) {
	const k = isScalar(key) ? key.value : key;
	for (const it of items) if (isPair(it)) {
		if (it.key === key || it.key === k) return it;
		if (isScalar(it.key) && it.key.value === k) return it;
	}
}
var YAMLMap = class extends Collection {
	static get tagName() {
		return "tag:yaml.org,2002:map";
	}
	constructor(schema) {
		super(MAP, schema);
		this.items = [];
	}
	/**
	* A generic collection parsing method that can be extended
	* to other node classes that inherit from YAMLMap
	*/
	static from(schema, obj, ctx) {
		const { keepUndefined, replacer } = ctx;
		const map = new this(schema);
		const add = (key, value) => {
			if (typeof replacer === "function") value = replacer.call(obj, key, value);
			else if (Array.isArray(replacer) && !replacer.includes(key)) return;
			if (value !== void 0 || keepUndefined) map.items.push(createPair(key, value, ctx));
		};
		if (obj instanceof Map) for (const [key, value] of obj) add(key, value);
		else if (obj && typeof obj === "object") for (const key of Object.keys(obj)) add(key, obj[key]);
		if (typeof schema.sortMapEntries === "function") map.items.sort(schema.sortMapEntries);
		return map;
	}
	/**
	* Adds a value to the collection.
	*
	* @param overwrite - If not set `true`, using a key that is already in the
	*   collection will throw. Otherwise, overwrites the previous value.
	*/
	add(pair, overwrite) {
		let _pair;
		if (isPair(pair)) _pair = pair;
		else if (!pair || typeof pair !== "object" || !("key" in pair)) _pair = new Pair(pair, pair?.value);
		else _pair = new Pair(pair.key, pair.value);
		const prev = findPair(this.items, _pair.key);
		const sortEntries = this.schema?.sortMapEntries;
		if (prev) {
			if (!overwrite) throw new Error(`Key ${_pair.key} already set`);
			if (isScalar(prev.value) && isScalarValue(_pair.value)) prev.value.value = _pair.value;
			else prev.value = _pair.value;
		} else if (sortEntries) {
			const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
			if (i === -1) this.items.push(_pair);
			else this.items.splice(i, 0, _pair);
		} else this.items.push(_pair);
	}
	delete(key) {
		const it = findPair(this.items, key);
		if (!it) return false;
		return this.items.splice(this.items.indexOf(it), 1).length > 0;
	}
	get(key, keepScalar) {
		const node = findPair(this.items, key)?.value;
		return (!keepScalar && isScalar(node) ? node.value : node) ?? void 0;
	}
	has(key) {
		return !!findPair(this.items, key);
	}
	set(key, value) {
		this.add(new Pair(key, value), true);
	}
	/**
	* @param ctx - Conversion context, originally set in Document#toJS()
	* @param {Class} Type - If set, forces the returned collection type
	* @returns Instance of Type, Map, or Object
	*/
	toJSON(_, ctx, Type) {
		const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
		if (ctx?.onCreate) ctx.onCreate(map);
		for (const item of this.items) addPairToJSMap(ctx, map, item);
		return map;
	}
	toString(ctx, onComment, onChompKeep) {
		if (!ctx) return JSON.stringify(this);
		for (const item of this.items) if (!isPair(item)) throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
		if (!ctx.allNullValues && this.hasAllNullValues(false)) ctx = Object.assign({}, ctx, { allNullValues: true });
		return stringifyCollection(this, ctx, {
			blockItemPrefix: "",
			flowChars: {
				start: "{",
				end: "}"
			},
			itemIndent: ctx.indent || "",
			onChompKeep,
			onComment
		});
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/common/map.js
const map = {
	collection: "map",
	default: true,
	nodeClass: YAMLMap,
	tag: "tag:yaml.org,2002:map",
	resolve(map, onError) {
		if (!isMap(map)) onError("Expected a mapping for this tag");
		return map;
	},
	createNode: (schema, obj, ctx) => YAMLMap.from(schema, obj, ctx)
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/nodes/YAMLSeq.js
var YAMLSeq = class extends Collection {
	static get tagName() {
		return "tag:yaml.org,2002:seq";
	}
	constructor(schema) {
		super(SEQ, schema);
		this.items = [];
	}
	add(value) {
		this.items.push(value);
	}
	/**
	* Removes a value from the collection.
	*
	* `key` must contain a representation of an integer for this to succeed.
	* It may be wrapped in a `Scalar`.
	*
	* @returns `true` if the item was found and removed.
	*/
	delete(key) {
		const idx = asItemIndex(key);
		if (typeof idx !== "number") return false;
		return this.items.splice(idx, 1).length > 0;
	}
	get(key, keepScalar) {
		const idx = asItemIndex(key);
		if (typeof idx !== "number") return void 0;
		const it = this.items[idx];
		return !keepScalar && isScalar(it) ? it.value : it;
	}
	/**
	* Checks if the collection includes a value with the key `key`.
	*
	* `key` must contain a representation of an integer for this to succeed.
	* It may be wrapped in a `Scalar`.
	*/
	has(key) {
		const idx = asItemIndex(key);
		return typeof idx === "number" && idx < this.items.length;
	}
	/**
	* Sets a value in this collection. For `!!set`, `value` needs to be a
	* boolean to add/remove the item from the set.
	*
	* If `key` does not contain a representation of an integer, this will throw.
	* It may be wrapped in a `Scalar`.
	*/
	set(key, value) {
		const idx = asItemIndex(key);
		if (typeof idx !== "number") throw new Error(`Expected a valid index, not ${key}.`);
		const prev = this.items[idx];
		if (isScalar(prev) && isScalarValue(value)) prev.value = value;
		else this.items[idx] = value;
	}
	toJSON(_, ctx) {
		const seq = [];
		if (ctx?.onCreate) ctx.onCreate(seq);
		let i = 0;
		for (const item of this.items) seq.push(toJS(item, String(i++), ctx));
		return seq;
	}
	toString(ctx, onComment, onChompKeep) {
		if (!ctx) return JSON.stringify(this);
		return stringifyCollection(this, ctx, {
			blockItemPrefix: "- ",
			flowChars: {
				start: "[",
				end: "]"
			},
			itemIndent: (ctx.indent || "") + "  ",
			onChompKeep,
			onComment
		});
	}
	static from(schema, obj, ctx) {
		const { replacer } = ctx;
		const seq = new this(schema);
		if (obj && Symbol.iterator in Object(obj)) {
			let i = 0;
			for (let it of obj) {
				if (typeof replacer === "function") {
					const key = obj instanceof Set ? it : String(i++);
					it = replacer.call(obj, key, it);
				}
				seq.items.push(createNode(it, void 0, ctx));
			}
		}
		return seq;
	}
};
function asItemIndex(key) {
	let idx = isScalar(key) ? key.value : key;
	if (idx && typeof idx === "string") idx = Number(idx);
	return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/common/seq.js
const seq = {
	collection: "seq",
	default: true,
	nodeClass: YAMLSeq,
	tag: "tag:yaml.org,2002:seq",
	resolve(seq, onError) {
		if (!isSeq(seq)) onError("Expected a sequence for this tag");
		return seq;
	},
	createNode: (schema, obj, ctx) => YAMLSeq.from(schema, obj, ctx)
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/common/string.js
const string = {
	identify: (value) => typeof value === "string",
	default: true,
	tag: "tag:yaml.org,2002:str",
	resolve: (str) => str,
	stringify(item, ctx, onComment, onChompKeep) {
		ctx = Object.assign({ actualString: true }, ctx);
		return stringifyString(item, ctx, onComment, onChompKeep);
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/common/null.js
const nullTag = {
	identify: (value) => value == null,
	createNode: () => new Scalar(null),
	default: true,
	tag: "tag:yaml.org,2002:null",
	test: /^(?:~|[Nn]ull|NULL)?$/,
	resolve: () => new Scalar(null),
	stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/core/bool.js
const boolTag = {
	identify: (value) => typeof value === "boolean",
	default: true,
	tag: "tag:yaml.org,2002:bool",
	test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
	resolve: (str) => new Scalar(str[0] === "t" || str[0] === "T"),
	stringify({ source, value }, ctx) {
		if (source && boolTag.test.test(source)) {
			if (value === (source[0] === "t" || source[0] === "T")) return source;
		}
		return value ? ctx.options.trueStr : ctx.options.falseStr;
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringifyNumber.js
function stringifyNumber({ format, minFractionDigits, tag, value }) {
	if (typeof value === "bigint") return String(value);
	const num = typeof value === "number" ? value : Number(value);
	if (!isFinite(num)) return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
	let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
	if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
		let i = n.indexOf(".");
		if (i < 0) {
			i = n.length;
			n += ".";
		}
		let d = minFractionDigits - (n.length - i - 1);
		while (d-- > 0) n += "0";
	}
	return n;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/core/float.js
const floatNaN$1 = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
	resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
	stringify: stringifyNumber
};
const floatExp$1 = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	format: "EXP",
	test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
	resolve: (str) => parseFloat(str),
	stringify(node) {
		const num = Number(node.value);
		return isFinite(num) ? num.toExponential() : stringifyNumber(node);
	}
};
const float$1 = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
	resolve(str) {
		const node = new Scalar(parseFloat(str));
		const dot = str.indexOf(".");
		if (dot !== -1 && str[str.length - 1] === "0") node.minFractionDigits = str.length - dot - 1;
		return node;
	},
	stringify: stringifyNumber
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/core/int.js
const intIdentify$2 = (value) => typeof value === "bigint" || Number.isInteger(value);
const intResolve$1 = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
function intStringify$1(node, radix, prefix) {
	const { value } = node;
	if (intIdentify$2(value) && value >= 0) return prefix + value.toString(radix);
	return stringifyNumber(node);
}
const intOct$1 = {
	identify: (value) => intIdentify$2(value) && value >= 0,
	default: true,
	tag: "tag:yaml.org,2002:int",
	format: "OCT",
	test: /^0o[0-7]+$/,
	resolve: (str, _onError, opt) => intResolve$1(str, 2, 8, opt),
	stringify: (node) => intStringify$1(node, 8, "0o")
};
const int$1 = {
	identify: intIdentify$2,
	default: true,
	tag: "tag:yaml.org,2002:int",
	test: /^[-+]?[0-9]+$/,
	resolve: (str, _onError, opt) => intResolve$1(str, 0, 10, opt),
	stringify: stringifyNumber
};
const intHex$1 = {
	identify: (value) => intIdentify$2(value) && value >= 0,
	default: true,
	tag: "tag:yaml.org,2002:int",
	format: "HEX",
	test: /^0x[0-9a-fA-F]+$/,
	resolve: (str, _onError, opt) => intResolve$1(str, 2, 16, opt),
	stringify: (node) => intStringify$1(node, 16, "0x")
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/core/schema.js
const schema$2 = [
	map,
	seq,
	string,
	nullTag,
	boolTag,
	intOct$1,
	int$1,
	intHex$1,
	floatNaN$1,
	floatExp$1,
	float$1
];
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/json/schema.js
function intIdentify$1(value) {
	return typeof value === "bigint" || Number.isInteger(value);
}
const stringifyJSON = ({ value }) => JSON.stringify(value);
const jsonScalars = [
	{
		identify: (value) => typeof value === "string",
		default: true,
		tag: "tag:yaml.org,2002:str",
		resolve: (str) => str,
		stringify: stringifyJSON
	},
	{
		identify: (value) => value == null,
		createNode: () => new Scalar(null),
		default: true,
		tag: "tag:yaml.org,2002:null",
		test: /^null$/,
		resolve: () => null,
		stringify: stringifyJSON
	},
	{
		identify: (value) => typeof value === "boolean",
		default: true,
		tag: "tag:yaml.org,2002:bool",
		test: /^true$|^false$/,
		resolve: (str) => str === "true",
		stringify: stringifyJSON
	},
	{
		identify: intIdentify$1,
		default: true,
		tag: "tag:yaml.org,2002:int",
		test: /^-?(?:0|[1-9][0-9]*)$/,
		resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
		stringify: ({ value }) => intIdentify$1(value) ? value.toString() : JSON.stringify(value)
	},
	{
		identify: (value) => typeof value === "number",
		default: true,
		tag: "tag:yaml.org,2002:float",
		test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
		resolve: (str) => parseFloat(str),
		stringify: stringifyJSON
	}
];
const schema$1 = [map, seq].concat(jsonScalars, {
	default: true,
	tag: "",
	test: /^/,
	resolve(str, onError) {
		onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
		return str;
	}
});
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/binary.js
const binary = {
	identify: (value) => value instanceof Uint8Array,
	default: false,
	tag: "tag:yaml.org,2002:binary",
	/**
	* Returns a Buffer in node and an Uint8Array in browsers
	*
	* To use the resulting buffer as an image, you'll want to do something like:
	*
	*   const blob = new Blob([buffer], { type: 'image/jpeg' })
	*   document.querySelector('#photo').src = URL.createObjectURL(blob)
	*/
	resolve(src, onError) {
		if (typeof atob === "function") {
			const str = atob(src.replace(/[\n\r]/g, ""));
			const buffer = new Uint8Array(str.length);
			for (let i = 0; i < str.length; ++i) buffer[i] = str.charCodeAt(i);
			return buffer;
		} else {
			onError("This environment does not support reading binary tags; either Buffer or atob is required");
			return src;
		}
	},
	stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
		if (!value) return "";
		const buf = value;
		let str;
		if (typeof btoa === "function") {
			let s = "";
			for (let i = 0; i < buf.length; ++i) s += String.fromCharCode(buf[i]);
			str = btoa(s);
		} else throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
		type ?? (type = Scalar.BLOCK_LITERAL);
		if (type !== Scalar.QUOTE_DOUBLE) {
			const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
			const n = Math.ceil(str.length / lineWidth);
			const lines = new Array(n);
			for (let i = 0, o = 0; i < n; ++i, o += lineWidth) lines[i] = str.substr(o, lineWidth);
			str = lines.join(type === Scalar.BLOCK_LITERAL ? "\n" : " ");
		}
		return stringifyString({
			comment,
			type,
			value: str
		}, ctx, onComment, onChompKeep);
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/pairs.js
function resolvePairs(seq, onError) {
	if (isSeq(seq)) for (let i = 0; i < seq.items.length; ++i) {
		let item = seq.items[i];
		if (isPair(item)) continue;
		else if (isMap(item)) {
			if (item.items.length > 1) onError("Each pair must have its own sequence indicator");
			const pair = item.items[0] || new Pair(new Scalar(null));
			if (item.commentBefore) pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}\n${pair.key.commentBefore}` : item.commentBefore;
			if (item.comment) {
				const cn = pair.value ?? pair.key;
				cn.comment = cn.comment ? `${item.comment}\n${cn.comment}` : item.comment;
			}
			item = pair;
		}
		seq.items[i] = isPair(item) ? item : new Pair(item);
	}
	else onError("Expected a sequence for this tag");
	return seq;
}
function createPairs(schema, iterable, ctx) {
	const { replacer } = ctx;
	const pairs = new YAMLSeq(schema);
	pairs.tag = "tag:yaml.org,2002:pairs";
	let i = 0;
	if (iterable && Symbol.iterator in Object(iterable)) for (let it of iterable) {
		if (typeof replacer === "function") it = replacer.call(iterable, String(i++), it);
		let key, value;
		if (Array.isArray(it)) {
			if (it.length === 2) {
				key = it[0];
				value = it[1];
			} else throw new TypeError(`Expected [key, value] tuple: ${it}`);
		} else if (it && it instanceof Object) {
			const keys = Object.keys(it);
			if (keys.length === 1) {
				key = keys[0];
				value = it[key];
			} else throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
		} else key = it;
		pairs.items.push(createPair(key, value, ctx));
	}
	return pairs;
}
const pairs = {
	collection: "seq",
	default: false,
	tag: "tag:yaml.org,2002:pairs",
	resolve: resolvePairs,
	createNode: createPairs
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/omap.js
var YAMLOMap = class YAMLOMap extends YAMLSeq {
	constructor() {
		super();
		this.add = YAMLMap.prototype.add.bind(this);
		this.delete = YAMLMap.prototype.delete.bind(this);
		this.get = YAMLMap.prototype.get.bind(this);
		this.has = YAMLMap.prototype.has.bind(this);
		this.set = YAMLMap.prototype.set.bind(this);
		this.tag = YAMLOMap.tag;
	}
	/**
	* If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
	* but TypeScript won't allow widening the signature of a child method.
	*/
	toJSON(_, ctx) {
		if (!ctx) return super.toJSON(_);
		const map = /* @__PURE__ */ new Map();
		if (ctx?.onCreate) ctx.onCreate(map);
		for (const pair of this.items) {
			let key, value;
			if (isPair(pair)) {
				key = toJS(pair.key, "", ctx);
				value = toJS(pair.value, key, ctx);
			} else key = toJS(pair, "", ctx);
			if (map.has(key)) throw new Error("Ordered maps must not include duplicate keys");
			map.set(key, value);
		}
		return map;
	}
	static from(schema, iterable, ctx) {
		const pairs = createPairs(schema, iterable, ctx);
		const omap = new this();
		omap.items = pairs.items;
		return omap;
	}
};
YAMLOMap.tag = "tag:yaml.org,2002:omap";
const omap = {
	collection: "seq",
	identify: (value) => value instanceof Map,
	nodeClass: YAMLOMap,
	default: false,
	tag: "tag:yaml.org,2002:omap",
	resolve(seq, onError) {
		const pairs = resolvePairs(seq, onError);
		const seenKeys = [];
		for (const { key } of pairs.items) if (isScalar(key)) {
			if (seenKeys.includes(key.value)) onError(`Ordered maps must not include duplicate keys: ${key.value}`);
			else seenKeys.push(key.value);
		}
		return Object.assign(new YAMLOMap(), pairs);
	},
	createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/bool.js
function boolStringify({ value, source }, ctx) {
	if (source && (value ? trueTag : falseTag).test.test(source)) return source;
	return value ? ctx.options.trueStr : ctx.options.falseStr;
}
const trueTag = {
	identify: (value) => value === true,
	default: true,
	tag: "tag:yaml.org,2002:bool",
	test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
	resolve: () => new Scalar(true),
	stringify: boolStringify
};
const falseTag = {
	identify: (value) => value === false,
	default: true,
	tag: "tag:yaml.org,2002:bool",
	test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
	resolve: () => new Scalar(false),
	stringify: boolStringify
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/float.js
const floatNaN = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
	resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
	stringify: stringifyNumber
};
const floatExp = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	format: "EXP",
	test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
	resolve: (str) => parseFloat(str.replace(/_/g, "")),
	stringify(node) {
		const num = Number(node.value);
		return isFinite(num) ? num.toExponential() : stringifyNumber(node);
	}
};
const float = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
	resolve(str) {
		const node = new Scalar(parseFloat(str.replace(/_/g, "")));
		const dot = str.indexOf(".");
		if (dot !== -1) {
			const f = str.substring(dot + 1).replace(/_/g, "");
			if (f[f.length - 1] === "0") node.minFractionDigits = f.length;
		}
		return node;
	},
	stringify: stringifyNumber
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/int.js
const intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
function intResolve(str, offset, radix, { intAsBigInt }) {
	const sign = str[0];
	if (sign === "-" || sign === "+") offset += 1;
	str = str.substring(offset).replace(/_/g, "");
	if (intAsBigInt) {
		switch (radix) {
			case 2:
				str = `0b${str}`;
				break;
			case 8:
				str = `0o${str}`;
				break;
			case 16: str = `0x${str}`;
		}
		const n = BigInt(str);
		return sign === "-" ? BigInt(-1) * n : n;
	}
	const n = parseInt(str, radix);
	return sign === "-" ? -1 * n : n;
}
function intStringify(node, radix, prefix) {
	const { value } = node;
	if (intIdentify(value)) {
		const str = value.toString(radix);
		return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
	}
	return stringifyNumber(node);
}
const intBin = {
	identify: intIdentify,
	default: true,
	tag: "tag:yaml.org,2002:int",
	format: "BIN",
	test: /^[-+]?0b[0-1_]+$/,
	resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
	stringify: (node) => intStringify(node, 2, "0b")
};
const intOct = {
	identify: intIdentify,
	default: true,
	tag: "tag:yaml.org,2002:int",
	format: "OCT",
	test: /^[-+]?0[0-7_]+$/,
	resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
	stringify: (node) => intStringify(node, 8, "0")
};
const int = {
	identify: intIdentify,
	default: true,
	tag: "tag:yaml.org,2002:int",
	test: /^[-+]?[0-9][0-9_]*$/,
	resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
	stringify: stringifyNumber
};
const intHex = {
	identify: intIdentify,
	default: true,
	tag: "tag:yaml.org,2002:int",
	format: "HEX",
	test: /^[-+]?0x[0-9a-fA-F_]+$/,
	resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
	stringify: (node) => intStringify(node, 16, "0x")
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/set.js
var YAMLSet = class YAMLSet extends YAMLMap {
	constructor(schema) {
		super(schema);
		this.tag = YAMLSet.tag;
	}
	add(key) {
		let pair;
		if (isPair(key)) pair = key;
		else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null) pair = new Pair(key.key, null);
		else pair = new Pair(key, null);
		if (!findPair(this.items, pair.key)) this.items.push(pair);
	}
	/**
	* If `keepPair` is `true`, returns the Pair matching `key`.
	* Otherwise, returns the value of that Pair's key.
	*/
	get(key, keepPair) {
		const pair = findPair(this.items, key);
		return !keepPair && isPair(pair) ? isScalar(pair.key) ? pair.key.value : pair.key : pair;
	}
	set(key, value) {
		if (typeof value !== "boolean") throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
		const prev = findPair(this.items, key);
		if (prev && !value) this.items.splice(this.items.indexOf(prev), 1);
		else if (!prev && value) this.items.push(new Pair(key));
	}
	toJSON(_, ctx) {
		return super.toJSON(_, ctx, Set);
	}
	toString(ctx, onComment, onChompKeep) {
		if (!ctx) return JSON.stringify(this);
		if (this.hasAllNullValues(true)) return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
		else throw new Error("Set items must all have null values");
	}
	static from(schema, iterable, ctx) {
		const { replacer } = ctx;
		const set = new this(schema);
		if (iterable && Symbol.iterator in Object(iterable)) for (let value of iterable) {
			if (typeof replacer === "function") value = replacer.call(iterable, value, value);
			set.items.push(createPair(value, null, ctx));
		}
		return set;
	}
};
YAMLSet.tag = "tag:yaml.org,2002:set";
const set = {
	collection: "map",
	identify: (value) => value instanceof Set,
	nodeClass: YAMLSet,
	default: false,
	tag: "tag:yaml.org,2002:set",
	createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
	resolve(map, onError) {
		if (isMap(map)) {
			if (map.hasAllNullValues(true)) return Object.assign(new YAMLSet(), map);
			else onError("Set items must all have null values");
		} else onError("Expected a mapping for this tag");
		return map;
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/timestamp.js
/** Internal types handle bigint as number, because TS can't figure it out. */
function parseSexagesimal(str, asBigInt) {
	const sign = str[0];
	const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
	const num = (n) => asBigInt ? BigInt(n) : Number(n);
	const res = parts.replace(/_/g, "").split(":").reduce((res, p) => res * num(60) + num(p), num(0));
	return sign === "-" ? num(-1) * res : res;
}
/**
* hhhh:mm:ss.sss
*
* Internal types handle bigint as number, because TS can't figure it out.
*/
function stringifySexagesimal(node) {
	let { value } = node;
	let num = (n) => n;
	if (typeof value === "bigint") num = (n) => BigInt(n);
	else if (isNaN(value) || !isFinite(value)) return stringifyNumber(node);
	let sign = "";
	if (value < 0) {
		sign = "-";
		value *= num(-1);
	}
	const _60 = num(60);
	const parts = [value % _60];
	if (value < 60) parts.unshift(0);
	else {
		value = (value - parts[0]) / _60;
		parts.unshift(value % _60);
		if (value >= 60) {
			value = (value - parts[0]) / _60;
			parts.unshift(value);
		}
	}
	return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
}
const intTime = {
	identify: (value) => typeof value === "bigint" || Number.isInteger(value),
	default: true,
	tag: "tag:yaml.org,2002:int",
	format: "TIME",
	test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
	resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
	stringify: stringifySexagesimal
};
const floatTime = {
	identify: (value) => typeof value === "number",
	default: true,
	tag: "tag:yaml.org,2002:float",
	format: "TIME",
	test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
	resolve: (str) => parseSexagesimal(str, false),
	stringify: stringifySexagesimal
};
const timestamp = {
	identify: (value) => value instanceof Date,
	default: true,
	tag: "tag:yaml.org,2002:timestamp",
	test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
	resolve(str) {
		const match = str.match(timestamp.test);
		if (!match) throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
		const [, year, month, day, hour, minute, second] = match.map(Number);
		const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
		let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
		const tz = match[8];
		if (tz && tz !== "Z") {
			let d = parseSexagesimal(tz, false);
			if (Math.abs(d) < 30) d *= 60;
			date -= 6e4 * d;
		}
		return new Date(date);
	},
	stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/yaml-1.1/schema.js
const schema = [
	map,
	seq,
	string,
	nullTag,
	trueTag,
	falseTag,
	intBin,
	intOct,
	int,
	intHex,
	floatNaN,
	floatExp,
	float,
	binary,
	merge,
	omap,
	pairs,
	set,
	intTime,
	floatTime,
	timestamp
];
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/tags.js
const schemas = /* @__PURE__ */ new Map([
	["core", schema$2],
	["failsafe", [
		map,
		seq,
		string
	]],
	["json", schema$1],
	["yaml11", schema],
	["yaml-1.1", schema]
]);
const tagsByName = {
	binary,
	bool: boolTag,
	float: float$1,
	floatExp: floatExp$1,
	floatNaN: floatNaN$1,
	floatTime,
	int: int$1,
	intHex: intHex$1,
	intOct: intOct$1,
	intTime,
	map,
	merge,
	null: nullTag,
	omap,
	pairs,
	seq,
	set,
	timestamp
};
const coreKnownTags = {
	"tag:yaml.org,2002:binary": binary,
	"tag:yaml.org,2002:merge": merge,
	"tag:yaml.org,2002:omap": omap,
	"tag:yaml.org,2002:pairs": pairs,
	"tag:yaml.org,2002:set": set,
	"tag:yaml.org,2002:timestamp": timestamp
};
function getTags(customTags, schemaName, addMergeTag) {
	const schemaTags = schemas.get(schemaName);
	if (schemaTags && !customTags) return addMergeTag && !schemaTags.includes(merge) ? schemaTags.concat(merge) : schemaTags.slice();
	let tags = schemaTags;
	if (!tags) {
		if (Array.isArray(customTags)) tags = [];
		else {
			const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
			throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
		}
	}
	if (Array.isArray(customTags)) for (const tag of customTags) tags = tags.concat(tag);
	else if (typeof customTags === "function") tags = customTags(tags.slice());
	if (addMergeTag) tags = tags.concat(merge);
	return tags.reduce((tags, tag) => {
		const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
		if (!tagObj) {
			const tagName = JSON.stringify(tag);
			const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
			throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
		}
		if (!tags.includes(tagObj)) tags.push(tagObj);
		return tags;
	}, []);
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/schema/Schema.js
const sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
var Schema = class Schema {
	constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
		this.compat = Array.isArray(compat) ? getTags(compat, "compat") : compat ? getTags(null, compat) : null;
		this.name = typeof schema === "string" && schema || "core";
		this.knownTags = resolveKnownTags ? coreKnownTags : {};
		this.tags = getTags(customTags, this.name, merge);
		this.toStringOptions = toStringDefaults ?? null;
		Object.defineProperty(this, MAP, { value: map });
		Object.defineProperty(this, SCALAR$1, { value: string });
		Object.defineProperty(this, SEQ, { value: seq });
		this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
	}
	clone() {
		const copy = Object.create(Schema.prototype, Object.getOwnPropertyDescriptors(this));
		copy.tags = this.tags.slice();
		return copy;
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/stringify/stringifyDocument.js
function stringifyDocument(doc, options) {
	const lines = [];
	let hasDirectives = options.directives === true;
	if (options.directives !== false && doc.directives) {
		const dir = doc.directives.toString(doc);
		if (dir) {
			lines.push(dir);
			hasDirectives = true;
		} else if (doc.directives.docStart) hasDirectives = true;
	}
	if (hasDirectives) lines.push("---");
	const ctx = createStringifyContext(doc, options);
	const { commentString } = ctx.options;
	if (doc.commentBefore) {
		if (lines.length !== 1) lines.unshift("");
		const cs = commentString(doc.commentBefore);
		lines.unshift(indentComment(cs, ""));
	}
	let chompKeep = false;
	let contentComment = null;
	if (doc.contents) {
		if (isNode(doc.contents)) {
			if (doc.contents.spaceBefore && hasDirectives) lines.push("");
			if (doc.contents.commentBefore) {
				const cs = commentString(doc.contents.commentBefore);
				lines.push(indentComment(cs, ""));
			}
			ctx.forceBlockIndent = !!doc.comment;
			contentComment = doc.contents.comment;
		}
		const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
		let body = stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
		if (contentComment) body += lineComment(body, "", commentString(contentComment));
		if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") lines[lines.length - 1] = `--- ${body}`;
		else lines.push(body);
	} else lines.push(stringify(doc.contents, ctx));
	if (doc.directives?.docEnd) {
		if (doc.comment) {
			const cs = commentString(doc.comment);
			if (cs.includes("\n")) {
				lines.push("...");
				lines.push(indentComment(cs, ""));
			} else lines.push(`... ${cs}`);
		} else lines.push("...");
	} else {
		let dc = doc.comment;
		if (dc && chompKeep) dc = dc.replace(/^\n+/, "");
		if (dc) {
			if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "") lines.push("");
			lines.push(indentComment(commentString(dc), ""));
		}
	}
	return lines.join("\n") + "\n";
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/doc/Document.js
var Document = class Document {
	constructor(value, replacer, options) {
		/** A comment before this Document */
		this.commentBefore = null;
		/** A comment immediately after this Document */
		this.comment = null;
		/** Errors encountered during parsing. */
		this.errors = [];
		/** Warnings encountered during parsing. */
		this.warnings = [];
		Object.defineProperty(this, NODE_TYPE, { value: DOC });
		let _replacer = null;
		if (typeof replacer === "function" || Array.isArray(replacer)) _replacer = replacer;
		else if (options === void 0 && replacer) {
			options = replacer;
			replacer = void 0;
		}
		const opt = Object.assign({
			intAsBigInt: false,
			keepSourceTokens: false,
			logLevel: "warn",
			prettyErrors: true,
			strict: true,
			stringKeys: false,
			uniqueKeys: true,
			version: "1.2"
		}, options);
		this.options = opt;
		let { version } = opt;
		if (options?._directives) {
			this.directives = options._directives.atDocument();
			if (this.directives.yaml.explicit) version = this.directives.yaml.version;
		} else this.directives = new Directives({ version });
		this.setSchema(version, options);
		this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
	}
	/**
	* Create a deep copy of this Document and its contents.
	*
	* Custom Node values that inherit from `Object` still refer to their original instances.
	*/
	clone() {
		const copy = Object.create(Document.prototype, { [NODE_TYPE]: { value: DOC } });
		copy.commentBefore = this.commentBefore;
		copy.comment = this.comment;
		copy.errors = this.errors.slice();
		copy.warnings = this.warnings.slice();
		copy.options = Object.assign({}, this.options);
		if (this.directives) copy.directives = this.directives.clone();
		copy.schema = this.schema.clone();
		copy.contents = isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
		if (this.range) copy.range = this.range.slice();
		return copy;
	}
	/** Adds a value to the document. */
	add(value) {
		if (assertCollection(this.contents)) this.contents.add(value);
	}
	/** Adds a value to the document. */
	addIn(path, value) {
		if (assertCollection(this.contents)) this.contents.addIn(path, value);
	}
	/**
	* Create a new `Alias` node, ensuring that the target `node` has the required anchor.
	*
	* If `node` already has an anchor, `name` is ignored.
	* Otherwise, the `node.anchor` value will be set to `name`,
	* or if an anchor with that name is already present in the document,
	* `name` will be used as a prefix for a new unique anchor.
	* If `name` is undefined, the generated anchor will use 'a' as a prefix.
	*/
	createAlias(node, name) {
		if (!node.anchor) {
			const prev = anchorNames(this);
			node.anchor = !name || prev.has(name) ? findNewAnchor(name || "a", prev) : name;
		}
		return new Alias(node.anchor);
	}
	createNode(value, replacer, options) {
		let _replacer = void 0;
		if (typeof replacer === "function") {
			value = replacer.call({ "": value }, "", value);
			_replacer = replacer;
		} else if (Array.isArray(replacer)) {
			const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
			const asStr = replacer.filter(keyToStr).map(String);
			if (asStr.length > 0) replacer = replacer.concat(asStr);
			_replacer = replacer;
		} else if (options === void 0 && replacer) {
			options = replacer;
			replacer = void 0;
		}
		const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
		const { onAnchor, setAnchors, sourceObjects } = createNodeAnchors(this, anchorPrefix || "a");
		const ctx = {
			aliasDuplicateObjects: aliasDuplicateObjects ?? true,
			keepUndefined: keepUndefined ?? false,
			onAnchor,
			onTagObj,
			replacer: _replacer,
			schema: this.schema,
			sourceObjects
		};
		const node = createNode(value, tag, ctx);
		if (flow && isCollection(node)) node.flow = true;
		setAnchors();
		return node;
	}
	/**
	* Convert a key and a value into a `Pair` using the current schema,
	* recursively wrapping all values as `Scalar` or `Collection` nodes.
	*/
	createPair(key, value, options = {}) {
		return new Pair(this.createNode(key, null, options), this.createNode(value, null, options));
	}
	/**
	* Removes a value from the document.
	* @returns `true` if the item was found and removed.
	*/
	delete(key) {
		return assertCollection(this.contents) ? this.contents.delete(key) : false;
	}
	/**
	* Removes a value from the document.
	* @returns `true` if the item was found and removed.
	*/
	deleteIn(path) {
		if (isEmptyPath(path)) {
			if (this.contents == null) return false;
			this.contents = null;
			return true;
		}
		return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
	}
	/**
	* Returns item at `key`, or `undefined` if not found. By default unwraps
	* scalar values from their surrounding node; to disable set `keepScalar` to
	* `true` (collections are always returned intact).
	*/
	get(key, keepScalar) {
		return isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
	}
	/**
	* Returns item at `path`, or `undefined` if not found. By default unwraps
	* scalar values from their surrounding node; to disable set `keepScalar` to
	* `true` (collections are always returned intact).
	*/
	getIn(path, keepScalar) {
		if (isEmptyPath(path)) return !keepScalar && isScalar(this.contents) ? this.contents.value : this.contents;
		return isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
	}
	/**
	* Checks if the document includes a value with the key `key`.
	*/
	has(key) {
		return isCollection(this.contents) ? this.contents.has(key) : false;
	}
	/**
	* Checks if the document includes a value at `path`.
	*/
	hasIn(path) {
		if (isEmptyPath(path)) return this.contents !== void 0;
		return isCollection(this.contents) ? this.contents.hasIn(path) : false;
	}
	/**
	* Sets a value in this document. For `!!set`, `value` needs to be a
	* boolean to add/remove the item from the set.
	*/
	set(key, value) {
		if (this.contents == null) this.contents = collectionFromPath(this.schema, [key], value);
		else if (assertCollection(this.contents)) this.contents.set(key, value);
	}
	/**
	* Sets a value in this document. For `!!set`, `value` needs to be a
	* boolean to add/remove the item from the set.
	*/
	setIn(path, value) {
		if (isEmptyPath(path)) this.contents = value;
		else if (this.contents == null) this.contents = collectionFromPath(this.schema, Array.from(path), value);
		else if (assertCollection(this.contents)) this.contents.setIn(path, value);
	}
	/**
	* Change the YAML version and schema used by the document.
	* A `null` version disables support for directives, explicit tags, anchors, and aliases.
	* It also requires the `schema` option to be given as a `Schema` instance value.
	*
	* Overrides all previously set schema options.
	*/
	setSchema(version, options = {}) {
		if (typeof version === "number") version = String(version);
		let opt;
		switch (version) {
			case "1.1":
				if (this.directives) this.directives.yaml.version = "1.1";
				else this.directives = new Directives({ version: "1.1" });
				opt = {
					resolveKnownTags: false,
					schema: "yaml-1.1"
				};
				break;
			case "1.2":
			case "next":
				if (this.directives) this.directives.yaml.version = version;
				else this.directives = new Directives({ version });
				opt = {
					resolveKnownTags: true,
					schema: "core"
				};
				break;
			case null:
				if (this.directives) delete this.directives;
				opt = null;
				break;
			default: {
				const sv = JSON.stringify(version);
				throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
			}
		}
		if (options.schema instanceof Object) this.schema = options.schema;
		else if (opt) this.schema = new Schema(Object.assign(opt, options));
		else throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
	}
	toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
		const ctx = {
			anchors: /* @__PURE__ */ new Map(),
			doc: this,
			keep: !json,
			mapAsMap: mapAsMap === true,
			mapKeyWarned: false,
			maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
		};
		const res = toJS(this.contents, jsonArg ?? "", ctx);
		if (typeof onAnchor === "function") for (const { count, res } of ctx.anchors.values()) onAnchor(res, count);
		return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
	}
	/**
	* A JSON representation of the document `contents`.
	*
	* @param jsonArg Used by `JSON.stringify` to indicate the array index or
	*   property name.
	*/
	toJSON(jsonArg, onAnchor) {
		return this.toJS({
			json: true,
			jsonArg,
			mapAsMap: false,
			onAnchor
		});
	}
	/** A YAML representation of the document. */
	toString(options = {}) {
		if (this.errors.length > 0) throw new Error("Document with errors cannot be stringified");
		if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
			const s = JSON.stringify(options.indent);
			throw new Error(`"indent" option must be a positive integer, not ${s}`);
		}
		return stringifyDocument(this, options);
	}
};
function assertCollection(contents) {
	if (isCollection(contents)) return true;
	throw new Error("Expected a YAML collection as document contents");
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/errors.js
var YAMLError = class extends Error {
	constructor(name, pos, code, message) {
		super();
		this.name = name;
		this.code = code;
		this.message = message;
		this.pos = pos;
	}
};
var YAMLParseError = class extends YAMLError {
	constructor(pos, code, message) {
		super("YAMLParseError", pos, code, message);
	}
};
var YAMLWarning = class extends YAMLError {
	constructor(pos, code, message) {
		super("YAMLWarning", pos, code, message);
	}
};
const prettifyError = (src, lc) => (error) => {
	if (error.pos[0] === -1) return;
	error.linePos = error.pos.map((pos) => lc.linePos(pos));
	const { line, col } = error.linePos[0];
	error.message += ` at line ${line}, column ${col}`;
	let ci = col - 1;
	let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
	if (ci >= 60 && lineStr.length > 80) {
		const trimStart = Math.min(ci - 39, lineStr.length - 79);
		lineStr = "…" + lineStr.substring(trimStart);
		ci -= trimStart - 1;
	}
	if (lineStr.length > 80) lineStr = lineStr.substring(0, 79) + "…";
	if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
		let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
		if (prev.length > 80) prev = prev.substring(0, 79) + "…\n";
		lineStr = prev + lineStr;
	}
	if (/[^ ]/.test(lineStr)) {
		let count = 1;
		const end = error.linePos[1];
		if (end?.line === line && end.col > col) count = Math.max(1, Math.min(end.col - col, 80 - ci));
		const pointer = " ".repeat(ci) + "^".repeat(count);
		error.message += `:\n\n${lineStr}\n${pointer}\n`;
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-props.js
function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
	let spaceBefore = false;
	let atNewline = startOnNewline;
	let hasSpace = startOnNewline;
	let comment = "";
	let commentSep = "";
	let hasNewline = false;
	let reqSpace = false;
	let tab = null;
	let anchor = null;
	let tag = null;
	let newlineAfterProp = null;
	let comma = null;
	let found = null;
	let start = null;
	for (const token of tokens) {
		if (reqSpace) {
			if (token.type !== "space" && token.type !== "newline" && token.type !== "comma") onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
			reqSpace = false;
		}
		if (tab) {
			if (atNewline && token.type !== "comment" && token.type !== "newline") onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
			tab = null;
		}
		switch (token.type) {
			case "space":
				if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) tab = token;
				hasSpace = true;
				break;
			case "comment": {
				if (!hasSpace) onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
				const cb = token.source.substring(1) || " ";
				if (!comment) comment = cb;
				else comment += commentSep + cb;
				commentSep = "";
				atNewline = false;
				break;
			}
			case "newline":
				if (atNewline) {
					if (comment) comment += token.source;
					else if (!found || indicator !== "seq-item-ind") spaceBefore = true;
				} else commentSep += token.source;
				atNewline = true;
				hasNewline = true;
				if (anchor || tag) newlineAfterProp = token;
				hasSpace = true;
				break;
			case "anchor":
				if (anchor) onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
				if (token.source.endsWith(":")) onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
				anchor = token;
				start ?? (start = token.offset);
				atNewline = false;
				hasSpace = false;
				reqSpace = true;
				break;
			case "tag":
				if (tag) onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
				tag = token;
				start ?? (start = token.offset);
				atNewline = false;
				hasSpace = false;
				reqSpace = true;
				break;
			case indicator:
				if (anchor || tag) onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
				if (found) onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
				found = token;
				atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
				hasSpace = false;
				break;
			case "comma": if (flow) {
				if (comma) onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
				comma = token;
				atNewline = false;
				hasSpace = false;
				break;
			}
			default:
				onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
				atNewline = false;
				hasSpace = false;
		}
	}
	const last = tokens[tokens.length - 1];
	const end = last ? last.offset + last.source.length : offset;
	if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
	if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq")) onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
	return {
		comma,
		found,
		spaceBefore,
		comment,
		hasNewline,
		anchor,
		tag,
		newlineAfterProp,
		end,
		start: start ?? end
	};
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/util-contains-newline.js
function containsNewline(key) {
	if (!key) return null;
	switch (key.type) {
		case "alias":
		case "scalar":
		case "double-quoted-scalar":
		case "single-quoted-scalar":
			if (key.source.includes("\n")) return true;
			if (key.end) {
				for (const st of key.end) if (st.type === "newline") return true;
			}
			return false;
		case "flow-collection":
			for (const it of key.items) {
				for (const st of it.start) if (st.type === "newline") return true;
				if (it.sep) {
					for (const st of it.sep) if (st.type === "newline") return true;
				}
				if (containsNewline(it.key) || containsNewline(it.value)) return true;
			}
			return false;
		default: return true;
	}
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/util-flow-indent-check.js
function flowIndentCheck(indent, fc, onError) {
	if (fc?.type === "flow-collection") {
		const end = fc.end[0];
		if (end.indent === indent && (end.source === "]" || end.source === "}") && containsNewline(fc)) onError(end, "BAD_INDENT", "Flow end indicator should be more indented than parent", true);
	}
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/util-map-includes.js
function mapIncludes(ctx, items, search) {
	const { uniqueKeys } = ctx.options;
	if (uniqueKeys === false) return false;
	const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || isScalar(a) && isScalar(b) && a.value === b.value;
	return items.some((pair) => isEqual(pair.key, search));
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-block-map.js
const startColMsg = "All mapping items must start at the same column";
function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
	const map = new ((tag?.nodeClass) ?? YAMLMap)(ctx.schema);
	if (ctx.atRoot) ctx.atRoot = false;
	let offset = bm.offset;
	let commentEnd = null;
	for (const collItem of bm.items) {
		const { start, key, sep, value } = collItem;
		const keyProps = resolveProps(start, {
			indicator: "explicit-key-ind",
			next: key ?? sep?.[0],
			offset,
			onError,
			parentIndent: bm.indent,
			startOnNewline: true
		});
		const implicitKey = !keyProps.found;
		if (implicitKey) {
			if (key) {
				if (key.type === "block-seq") onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
				else if ("indent" in key && key.indent !== bm.indent) onError(offset, "BAD_INDENT", startColMsg);
			}
			if (!keyProps.anchor && !keyProps.tag && !sep) {
				commentEnd = keyProps.end;
				if (keyProps.comment) {
					if (map.comment) map.comment += "\n" + keyProps.comment;
					else map.comment = keyProps.comment;
				}
				continue;
			}
			if (keyProps.newlineAfterProp || containsNewline(key)) onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
		} else if (keyProps.found?.indent !== bm.indent) onError(offset, "BAD_INDENT", startColMsg);
		ctx.atKey = true;
		const keyStart = keyProps.end;
		const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
		if (ctx.schema.compat) flowIndentCheck(bm.indent, key, onError);
		ctx.atKey = false;
		if (mapIncludes(ctx, map.items, keyNode)) onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
		const valueProps = resolveProps(sep ?? [], {
			indicator: "map-value-ind",
			next: value,
			offset: keyNode.range[2],
			onError,
			parentIndent: bm.indent,
			startOnNewline: !key || key.type === "block-scalar"
		});
		offset = valueProps.end;
		if (valueProps.found) {
			if (implicitKey) {
				if (value?.type === "block-map" && !valueProps.hasNewline) onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
				if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024) onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
			}
			const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
			if (ctx.schema.compat) flowIndentCheck(bm.indent, value, onError);
			offset = valueNode.range[2];
			const pair = new Pair(keyNode, valueNode);
			if (ctx.options.keepSourceTokens) pair.srcToken = collItem;
			map.items.push(pair);
		} else {
			if (implicitKey) onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
			if (valueProps.comment) {
				if (keyNode.comment) keyNode.comment += "\n" + valueProps.comment;
				else keyNode.comment = valueProps.comment;
			}
			const pair = new Pair(keyNode);
			if (ctx.options.keepSourceTokens) pair.srcToken = collItem;
			map.items.push(pair);
		}
	}
	if (commentEnd && commentEnd < offset) onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
	map.range = [
		bm.offset,
		offset,
		commentEnd ?? offset
	];
	return map;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-block-seq.js
function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
	const seq = new ((tag?.nodeClass) ?? YAMLSeq)(ctx.schema);
	if (ctx.atRoot) ctx.atRoot = false;
	if (ctx.atKey) ctx.atKey = false;
	let offset = bs.offset;
	let commentEnd = null;
	for (const { start, value } of bs.items) {
		const props = resolveProps(start, {
			indicator: "seq-item-ind",
			next: value,
			offset,
			onError,
			parentIndent: bs.indent,
			startOnNewline: true
		});
		if (!props.found) {
			if (props.anchor || props.tag || value) {
				if (value?.type === "block-seq") onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
				else onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
			} else {
				commentEnd = props.end;
				if (props.comment) seq.comment = props.comment;
				continue;
			}
		}
		const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
		if (ctx.schema.compat) flowIndentCheck(bs.indent, value, onError);
		offset = node.range[2];
		seq.items.push(node);
	}
	seq.range = [
		bs.offset,
		offset,
		commentEnd ?? offset
	];
	return seq;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-end.js
function resolveEnd(end, offset, reqSpace, onError) {
	let comment = "";
	if (end) {
		let hasSpace = false;
		let sep = "";
		for (const token of end) {
			const { source, type } = token;
			switch (type) {
				case "space":
					hasSpace = true;
					break;
				case "comment": {
					if (reqSpace && !hasSpace) onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
					const cb = source.substring(1) || " ";
					if (!comment) comment = cb;
					else comment += sep + cb;
					sep = "";
					break;
				}
				case "newline":
					if (comment) sep += source;
					hasSpace = true;
					break;
				default: onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
			}
			offset += source.length;
		}
	}
	return {
		comment,
		offset
	};
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-flow-collection.js
const blockMsg = "Block collections are not allowed within flow collections";
const isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
	const isMap = fc.start.source === "{";
	const fcName = isMap ? "flow map" : "flow sequence";
	const coll = new ((tag?.nodeClass) ?? (isMap ? YAMLMap : YAMLSeq))(ctx.schema);
	coll.flow = true;
	const atRoot = ctx.atRoot;
	if (atRoot) ctx.atRoot = false;
	if (ctx.atKey) ctx.atKey = false;
	let offset = fc.offset + fc.start.source.length;
	for (let i = 0; i < fc.items.length; ++i) {
		const collItem = fc.items[i];
		const { start, key, sep, value } = collItem;
		const props = resolveProps(start, {
			flow: fcName,
			indicator: "explicit-key-ind",
			next: key ?? sep?.[0],
			offset,
			onError,
			parentIndent: fc.indent,
			startOnNewline: false
		});
		if (!props.found) {
			if (!props.anchor && !props.tag && !sep && !value) {
				if (i === 0 && props.comma) onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
				else if (i < fc.items.length - 1) onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
				if (props.comment) {
					if (coll.comment) coll.comment += "\n" + props.comment;
					else coll.comment = props.comment;
				}
				offset = props.end;
				continue;
			}
			if (!isMap && ctx.options.strict && containsNewline(key)) onError(key, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
		}
		if (i === 0) {
			if (props.comma) onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
		} else {
			if (!props.comma) onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
			if (props.comment) {
				let prevItemComment = "";
				loop: for (const st of start) switch (st.type) {
					case "comma":
					case "space": break;
					case "comment":
						prevItemComment = st.source.substring(1);
						break loop;
					default: break loop;
				}
				if (prevItemComment) {
					let prev = coll.items[coll.items.length - 1];
					if (isPair(prev)) prev = prev.value ?? prev.key;
					if (prev.comment) prev.comment += "\n" + prevItemComment;
					else prev.comment = prevItemComment;
					props.comment = props.comment.substring(prevItemComment.length + 1);
				}
			}
		}
		if (!isMap && !sep && !props.found) {
			const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
			coll.items.push(valueNode);
			offset = valueNode.range[2];
			if (isBlock(value)) onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
		} else {
			ctx.atKey = true;
			const keyStart = props.end;
			const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
			if (isBlock(key)) onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
			ctx.atKey = false;
			const valueProps = resolveProps(sep ?? [], {
				flow: fcName,
				indicator: "map-value-ind",
				next: value,
				offset: keyNode.range[2],
				onError,
				parentIndent: fc.indent,
				startOnNewline: false
			});
			if (valueProps.found) {
				if (!isMap && !props.found && ctx.options.strict) {
					if (sep) for (const st of sep) {
						if (st === valueProps.found) break;
						if (st.type === "newline") {
							onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
							break;
						}
					}
					if (props.start < valueProps.found.offset - 1024) onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
				}
			} else if (value) {
				if ("source" in value && value.source?.[0] === ":") onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
				else onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
			}
			const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
			if (valueNode) {
				if (isBlock(value)) onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
			} else if (valueProps.comment) {
				if (keyNode.comment) keyNode.comment += "\n" + valueProps.comment;
				else keyNode.comment = valueProps.comment;
			}
			const pair = new Pair(keyNode, valueNode);
			if (ctx.options.keepSourceTokens) pair.srcToken = collItem;
			if (isMap) {
				const map = coll;
				if (mapIncludes(ctx, map.items, keyNode)) onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
				map.items.push(pair);
			} else {
				const map = new YAMLMap(ctx.schema);
				map.flow = true;
				map.items.push(pair);
				const endRange = (valueNode ?? keyNode).range;
				map.range = [
					keyNode.range[0],
					endRange[1],
					endRange[2]
				];
				coll.items.push(map);
			}
			offset = valueNode ? valueNode.range[2] : valueProps.end;
		}
	}
	const expectedEnd = isMap ? "}" : "]";
	const [ce, ...ee] = fc.end;
	let cePos = offset;
	if (ce?.source === expectedEnd) cePos = ce.offset + ce.source.length;
	else {
		const name = fcName[0].toUpperCase() + fcName.substring(1);
		const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
		onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
		if (ce && ce.source.length !== 1) ee.unshift(ce);
	}
	if (ee.length > 0) {
		const end = resolveEnd(ee, cePos, ctx.options.strict, onError);
		if (end.comment) {
			if (coll.comment) coll.comment += "\n" + end.comment;
			else coll.comment = end.comment;
		}
		coll.range = [
			fc.offset,
			cePos,
			end.offset
		];
	} else coll.range = [
		fc.offset,
		cePos,
		cePos
	];
	return coll;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/compose-collection.js
function resolveCollection(CN, ctx, token, onError, tagName, tag) {
	const coll = token.type === "block-map" ? resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection(CN, ctx, token, onError, tag);
	const Coll = coll.constructor;
	if (tagName === "!" || tagName === Coll.tagName) {
		coll.tag = Coll.tagName;
		return coll;
	}
	if (tagName) coll.tag = tagName;
	return coll;
}
function composeCollection(CN, ctx, token, props, onError) {
	const tagToken = props.tag;
	const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
	if (token.type === "block-seq") {
		const { anchor, newlineAfterProp: nl } = props;
		const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
		if (lastProp && (!nl || nl.offset < lastProp.offset)) onError(lastProp, "MISSING_CHAR", "Missing newline after block sequence props");
	}
	const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
	if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.tagName && expType === "seq") return resolveCollection(CN, ctx, token, onError, tagName);
	let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
	if (!tag) {
		const kt = ctx.schema.knownTags[tagName];
		if (kt?.collection === expType) {
			ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
			tag = kt;
		} else {
			if (kt) onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
			else onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
			return resolveCollection(CN, ctx, token, onError, tagName);
		}
	}
	const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
	const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
	const node = isNode(res) ? res : new Scalar(res);
	node.range = coll.range;
	node.tag = tagName;
	if (tag?.format) node.format = tag.format;
	return node;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-block-scalar.js
function resolveBlockScalar(ctx, scalar, onError) {
	const start = scalar.offset;
	const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
	if (!header) return {
		value: "",
		type: null,
		comment: "",
		range: [
			start,
			start,
			start
		]
	};
	const type = header.mode === ">" ? Scalar.BLOCK_FOLDED : Scalar.BLOCK_LITERAL;
	const lines = scalar.source ? splitLines(scalar.source) : [];
	let chompStart = lines.length;
	for (let i = lines.length - 1; i >= 0; --i) {
		const content = lines[i][1];
		if (content === "" || content === "\r") chompStart = i;
		else break;
	}
	if (chompStart === 0) {
		const value = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
		let end = start + header.length;
		if (scalar.source) end += scalar.source.length;
		return {
			value,
			type,
			comment: header.comment,
			range: [
				start,
				end,
				end
			]
		};
	}
	let trimIndent = scalar.indent + header.indent;
	let offset = scalar.offset + header.length;
	let contentStart = 0;
	for (let i = 0; i < chompStart; ++i) {
		const [indent, content] = lines[i];
		if (content === "" || content === "\r") {
			if (header.indent === 0 && indent.length > trimIndent) trimIndent = indent.length;
		} else {
			if (indent.length < trimIndent) onError(offset + indent.length, "MISSING_CHAR", "Block scalars with more-indented leading empty lines must use an explicit indentation indicator");
			if (header.indent === 0) trimIndent = indent.length;
			contentStart = i;
			if (trimIndent === 0 && !ctx.atRoot) onError(offset, "BAD_INDENT", "Block scalar values in collections must be indented");
			break;
		}
		offset += indent.length + content.length + 1;
	}
	for (let i = lines.length - 1; i >= chompStart; --i) if (lines[i][0].length > trimIndent) chompStart = i + 1;
	let value = "";
	let sep = "";
	let prevMoreIndented = false;
	for (let i = 0; i < contentStart; ++i) value += lines[i][0].slice(trimIndent) + "\n";
	for (let i = contentStart; i < chompStart; ++i) {
		let [indent, content] = lines[i];
		offset += indent.length + content.length + 1;
		const crlf = content[content.length - 1] === "\r";
		if (crlf) content = content.slice(0, -1);
		/* istanbul ignore if already caught in lexer */
		if (content && indent.length < trimIndent) {
			const message = `Block scalar lines must not be less indented than their ${header.indent ? "explicit indentation indicator" : "first line"}`;
			onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
			indent = "";
		}
		if (type === Scalar.BLOCK_LITERAL) {
			value += sep + indent.slice(trimIndent) + content;
			sep = "\n";
		} else if (indent.length > trimIndent || content[0] === "	") {
			if (sep === " ") sep = "\n";
			else if (!prevMoreIndented && sep === "\n") sep = "\n\n";
			value += sep + indent.slice(trimIndent) + content;
			sep = "\n";
			prevMoreIndented = true;
		} else if (content === "") {
			if (sep === "\n") value += "\n";
			else sep = "\n";
		} else {
			value += sep + content;
			sep = " ";
			prevMoreIndented = false;
		}
	}
	switch (header.chomp) {
		case "-": break;
		case "+":
			for (let i = chompStart; i < lines.length; ++i) value += "\n" + lines[i][0].slice(trimIndent);
			if (value[value.length - 1] !== "\n") value += "\n";
			break;
		default: value += "\n";
	}
	const end = start + header.length + scalar.source.length;
	return {
		value,
		type,
		comment: header.comment,
		range: [
			start,
			end,
			end
		]
	};
}
function parseBlockScalarHeader({ offset, props }, strict, onError) {
	/* istanbul ignore if should not happen */
	if (props[0].type !== "block-scalar-header") {
		onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
		return null;
	}
	const { source } = props[0];
	const mode = source[0];
	let indent = 0;
	let chomp = "";
	let error = -1;
	for (let i = 1; i < source.length; ++i) {
		const ch = source[i];
		if (!chomp && (ch === "-" || ch === "+")) chomp = ch;
		else {
			const n = Number(ch);
			if (!indent && n) indent = n;
			else if (error === -1) error = offset + i;
		}
	}
	if (error !== -1) onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
	let hasSpace = false;
	let comment = "";
	let length = source.length;
	for (let i = 1; i < props.length; ++i) {
		const token = props[i];
		switch (token.type) {
			case "space": hasSpace = true;
			case "newline":
				length += token.source.length;
				break;
			case "comment":
				if (strict && !hasSpace) onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
				length += token.source.length;
				comment = token.source.substring(1);
				break;
			case "error":
				onError(token, "UNEXPECTED_TOKEN", token.message);
				length += token.source.length;
				break;
			/* istanbul ignore next should not happen */
			default: {
				onError(token, "UNEXPECTED_TOKEN", `Unexpected token in block scalar header: ${token.type}`);
				const ts = token.source;
				if (ts && typeof ts === "string") length += ts.length;
			}
		}
	}
	return {
		mode,
		indent,
		chomp,
		comment,
		length
	};
}
/** @returns Array of lines split up as `[indent, content]` */
function splitLines(source) {
	const split = source.split(/\n( *)/);
	const first = split[0];
	const m = first.match(/^( *)/);
	const lines = [m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first]];
	for (let i = 1; i < split.length; i += 2) lines.push([split[i], split[i + 1]]);
	return lines;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/resolve-flow-scalar.js
function resolveFlowScalar(scalar, strict, onError) {
	const { offset, type, source, end } = scalar;
	let _type;
	let value;
	const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
	switch (type) {
		case "scalar":
			_type = Scalar.PLAIN;
			value = plainValue(source, _onError);
			break;
		case "single-quoted-scalar":
			_type = Scalar.QUOTE_SINGLE;
			value = singleQuotedValue(source, _onError);
			break;
		case "double-quoted-scalar":
			_type = Scalar.QUOTE_DOUBLE;
			value = doubleQuotedValue(source, _onError);
			break;
		/* istanbul ignore next should not happen */
		default:
			onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
			return {
				value: "",
				type: null,
				comment: "",
				range: [
					offset,
					offset + source.length,
					offset + source.length
				]
			};
	}
	const valueEnd = offset + source.length;
	const re = resolveEnd(end, valueEnd, strict, onError);
	return {
		value,
		type: _type,
		comment: re.comment,
		range: [
			offset,
			valueEnd,
			re.offset
		]
	};
}
function plainValue(source, onError) {
	let badChar = "";
	switch (source[0]) {
		/* istanbul ignore next should not happen */
		case "	":
			badChar = "a tab character";
			break;
		case ",":
			badChar = "flow indicator character ,";
			break;
		case "%":
			badChar = "directive indicator character %";
			break;
		case "|":
		case ">":
			badChar = `block scalar indicator ${source[0]}`;
			break;
		case "@":
		case "`": badChar = `reserved character ${source[0]}`;
	}
	if (badChar) onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
	return foldLines(source);
}
function singleQuotedValue(source, onError) {
	if (source[source.length - 1] !== "'" || source.length === 1) onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
	return foldLines(source.slice(1, -1)).replace(/''/g, "'");
}
function foldLines(source) {
	/**
	* The negative lookbehind here and in the `re` RegExp is to
	* prevent causing a polynomial search time in certain cases.
	*
	* The try-catch is for Safari, which doesn't support this yet:
	* https://caniuse.com/js-regexp-lookbehind
	*/
	let first, line;
	try {
		first = new RegExp("(.*?)(?<![ 	])[ 	]*\r?\n", "sy");
		line = new RegExp("[ 	]*(.*?)(?:(?<![ 	])[ 	]*)?\r?\n", "sy");
	} catch {
		first = /(.*?)[ \t]*\r?\n/sy;
		line = /[ \t]*(.*?)[ \t]*\r?\n/sy;
	}
	let match = first.exec(source);
	if (!match) return source;
	let res = match[1];
	let sep = " ";
	let pos = first.lastIndex;
	line.lastIndex = pos;
	while (match = line.exec(source)) {
		if (match[1] === "") {
			if (sep === "\n") res += sep;
			else sep = "\n";
		} else {
			res += sep + match[1];
			sep = " ";
		}
		pos = line.lastIndex;
	}
	const last = /[ \t]*(.*)/sy;
	last.lastIndex = pos;
	match = last.exec(source);
	return res + sep + (match?.[1] ?? "");
}
function doubleQuotedValue(source, onError) {
	let res = "";
	for (let i = 1; i < source.length - 1; ++i) {
		const ch = source[i];
		if (ch === "\r" && source[i + 1] === "\n") continue;
		if (ch === "\n") {
			const { fold, offset } = foldNewline(source, i);
			res += fold;
			i = offset;
		} else if (ch === "\\") {
			let next = source[++i];
			const cc = escapeCodes[next];
			if (cc) res += cc;
			else if (next === "\n") {
				next = source[i + 1];
				while (next === " " || next === "	") next = source[++i + 1];
			} else if (next === "\r" && source[i + 1] === "\n") {
				next = source[++i + 1];
				while (next === " " || next === "	") next = source[++i + 1];
			} else if (next === "x" || next === "u" || next === "U") {
				const length = next === "x" ? 2 : next === "u" ? 4 : 8;
				res += parseCharCode(source, i + 1, length, onError);
				i += length;
			} else {
				const raw = source.substr(i - 1, 2);
				onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
				res += raw;
			}
		} else if (ch === " " || ch === "	") {
			const wsStart = i;
			let next = source[i + 1];
			while (next === " " || next === "	") next = source[++i + 1];
			if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n")) res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
		} else res += ch;
	}
	if (source[source.length - 1] !== "\"" || source.length === 1) onError(source.length, "MISSING_CHAR", "Missing closing \"quote");
	return res;
}
/**
* Fold a single newline into a space, multiple newlines to N - 1 newlines.
* Presumes `source[offset] === '\n'`
*/
function foldNewline(source, offset) {
	let fold = "";
	let ch = source[offset + 1];
	while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
		if (ch === "\r" && source[offset + 2] !== "\n") break;
		if (ch === "\n") fold += "\n";
		offset += 1;
		ch = source[offset + 1];
	}
	if (!fold) fold = " ";
	return {
		fold,
		offset
	};
}
const escapeCodes = {
	"0": "\0",
	a: "\x07",
	b: "\b",
	e: "\x1B",
	f: "\f",
	n: "\n",
	r: "\r",
	t: "	",
	v: "\v",
	N: "",
	_: "\xA0",
	L: "\u2028",
	P: "\u2029",
	" ": " ",
	"\"": "\"",
	"/": "/",
	"\\": "\\",
	"	": "	"
};
function parseCharCode(source, offset, length, onError) {
	const cc = source.substr(offset, length);
	const code = cc.length === length && /^[0-9a-fA-F]+$/.test(cc) ? parseInt(cc, 16) : NaN;
	try {
		return String.fromCodePoint(code);
	} catch {
		const raw = source.substr(offset - 2, length + 2);
		onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
		return raw;
	}
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/compose-scalar.js
function composeScalar(ctx, token, tagToken, onError) {
	const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar(ctx, token, onError) : resolveFlowScalar(token, ctx.options.strict, onError);
	const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
	let tag;
	if (ctx.options.stringKeys && ctx.atKey) tag = ctx.schema[SCALAR$1];
	else if (tagName) tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
	else if (token.type === "scalar") tag = findScalarTagByTest(ctx, value, token, onError);
	else tag = ctx.schema[SCALAR$1];
	let scalar;
	try {
		const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
		scalar = isScalar(res) ? res : new Scalar(res);
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
		scalar = new Scalar(value);
	}
	scalar.range = range;
	scalar.source = value;
	if (type) scalar.type = type;
	if (tagName) scalar.tag = tagName;
	if (tag.format) scalar.format = tag.format;
	if (comment) scalar.comment = comment;
	return scalar;
}
function findScalarTagByName(schema, value, tagName, tagToken, onError) {
	if (tagName === "!") return schema[SCALAR$1];
	const matchWithTest = [];
	for (const tag of schema.tags) if (!tag.collection && tag.tag === tagName) {
		if (tag.default && tag.test) matchWithTest.push(tag);
		else return tag;
	}
	for (const tag of matchWithTest) if (tag.test?.test(value)) return tag;
	const kt = schema.knownTags[tagName];
	if (kt && !kt.collection) {
		schema.tags.push(Object.assign({}, kt, {
			default: false,
			test: void 0
		}));
		return kt;
	}
	onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
	return schema[SCALAR$1];
}
function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
	const tag = schema.tags.find((tag) => (tag.default === true || atKey && tag.default === "key") && tag.test?.test(value)) || schema[SCALAR$1];
	if (schema.compat) {
		const compat = schema.compat.find((tag) => tag.default && tag.test?.test(value)) ?? schema[SCALAR$1];
		if (tag.tag !== compat.tag) onError(token, "TAG_RESOLVE_FAILED", `Value may be parsed as either ${directives.tagString(tag.tag)} or ${directives.tagString(compat.tag)}`, true);
	}
	return tag;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/util-empty-scalar-position.js
function emptyScalarPosition(offset, before, pos) {
	if (before) {
		pos ?? (pos = before.length);
		for (let i = pos - 1; i >= 0; --i) {
			let st = before[i];
			switch (st.type) {
				case "space":
				case "comment":
				case "newline":
					offset -= st.source.length;
					continue;
			}
			st = before[++i];
			while (st?.type === "space") {
				offset += st.source.length;
				st = before[++i];
			}
			break;
		}
	}
	return offset;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/compose-node.js
const CN = {
	composeNode,
	composeEmptyNode
};
function composeNode(ctx, token, props, onError) {
	const atKey = ctx.atKey;
	const { spaceBefore, comment, anchor, tag } = props;
	let node;
	let isSrcToken = true;
	switch (token.type) {
		case "alias":
			node = composeAlias(ctx, token, onError);
			if (anchor || tag) onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
			break;
		case "scalar":
		case "single-quoted-scalar":
		case "double-quoted-scalar":
		case "block-scalar":
			node = composeScalar(ctx, token, tag, onError);
			if (anchor) node.anchor = anchor.source.substring(1);
			break;
		case "block-map":
		case "block-seq":
		case "flow-collection":
			try {
				node = composeCollection(CN, ctx, token, props, onError);
				if (anchor) node.anchor = anchor.source.substring(1);
			} catch (error) {
				onError(token, "RESOURCE_EXHAUSTION", error instanceof Error ? error.message : String(error));
			}
			break;
		default:
			onError(token, "UNEXPECTED_TOKEN", token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`);
			isSrcToken = false;
	}
	node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
	if (anchor && node.anchor === "") onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
	if (atKey && ctx.options.stringKeys && (!isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) onError(tag ?? token, "NON_STRING_KEY", "With stringKeys, all keys must be strings");
	if (spaceBefore) node.spaceBefore = true;
	if (comment) {
		if (token.type === "scalar" && token.source === "") node.comment = comment;
		else node.commentBefore = comment;
	}
	if (ctx.options.keepSourceTokens && isSrcToken) node.srcToken = token;
	return node;
}
function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
	const node = composeScalar(ctx, {
		type: "scalar",
		offset: emptyScalarPosition(offset, before, pos),
		indent: -1,
		source: ""
	}, tag, onError);
	if (anchor) {
		node.anchor = anchor.source.substring(1);
		if (node.anchor === "") onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
	}
	if (spaceBefore) node.spaceBefore = true;
	if (comment) {
		node.comment = comment;
		node.range[2] = end;
	}
	return node;
}
function composeAlias({ options }, { offset, source, end }, onError) {
	const alias = new Alias(source.substring(1));
	if (alias.source === "") onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
	if (alias.source.endsWith(":")) onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
	const valueEnd = offset + source.length;
	const re = resolveEnd(end, valueEnd, options.strict, onError);
	alias.range = [
		offset,
		valueEnd,
		re.offset
	];
	if (re.comment) alias.comment = re.comment;
	return alias;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/compose-doc.js
function composeDoc(options, directives, { offset, start, value, end }, onError) {
	const doc = new Document(void 0, Object.assign({ _directives: directives }, options));
	const ctx = {
		atKey: false,
		atRoot: true,
		directives: doc.directives,
		options: doc.options,
		schema: doc.schema
	};
	const props = resolveProps(start, {
		indicator: "doc-start",
		next: value ?? end?.[0],
		offset,
		onError,
		parentIndent: 0,
		startOnNewline: true
	});
	if (props.found) {
		doc.directives.docStart = true;
		if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline) onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
	}
	doc.contents = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
	const contentEnd = doc.contents.range[2];
	const re = resolveEnd(end, contentEnd, false, onError);
	if (re.comment) doc.comment = re.comment;
	doc.range = [
		offset,
		contentEnd,
		re.offset
	];
	return doc;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/compose/composer.js
function getErrorPos(src) {
	if (typeof src === "number") return [src, src + 1];
	if (Array.isArray(src)) return src.length === 2 ? src : [src[0], src[1]];
	const { offset, source } = src;
	return [offset, offset + (typeof source === "string" ? source.length : 1)];
}
function parsePrelude(prelude) {
	let comment = "";
	let atComment = false;
	let afterEmptyLine = false;
	for (let i = 0; i < prelude.length; ++i) {
		const source = prelude[i];
		switch (source[0]) {
			case "#":
				comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
				atComment = true;
				afterEmptyLine = false;
				break;
			case "%":
				if (prelude[i + 1]?.[0] !== "#") i += 1;
				atComment = false;
				break;
			default:
				if (!atComment) afterEmptyLine = true;
				atComment = false;
		}
	}
	return {
		comment,
		afterEmptyLine
	};
}
/**
* Compose a stream of CST nodes into a stream of YAML Documents.
*
* ```ts
* import { Composer, Parser } from 'yaml'
*
* const src: string = ...
* const tokens = new Parser().parse(src)
* const docs = new Composer().compose(tokens)
* ```
*/
var Composer = class {
	constructor(options = {}) {
		this.doc = null;
		this.atDirectives = false;
		this.prelude = [];
		this.errors = [];
		this.warnings = [];
		this.onError = (source, code, message, warning) => {
			const pos = getErrorPos(source);
			if (warning) this.warnings.push(new YAMLWarning(pos, code, message));
			else this.errors.push(new YAMLParseError(pos, code, message));
		};
		this.directives = new Directives({ version: options.version || "1.2" });
		this.options = options;
	}
	decorate(doc, afterDoc) {
		const { comment, afterEmptyLine } = parsePrelude(this.prelude);
		if (comment) {
			const dc = doc.contents;
			if (afterDoc) doc.comment = doc.comment ? `${doc.comment}\n${comment}` : comment;
			else if (afterEmptyLine || doc.directives.docStart || !dc) doc.commentBefore = comment;
			else if (isCollection(dc) && !dc.flow && dc.items.length > 0) {
				let it = dc.items[0];
				if (isPair(it)) it = it.key;
				const cb = it.commentBefore;
				it.commentBefore = cb ? `${comment}\n${cb}` : comment;
			} else {
				const cb = dc.commentBefore;
				dc.commentBefore = cb ? `${comment}\n${cb}` : comment;
			}
		}
		if (afterDoc) {
			for (let i = 0; i < this.errors.length; ++i) doc.errors.push(this.errors[i]);
			for (let i = 0; i < this.warnings.length; ++i) doc.warnings.push(this.warnings[i]);
		} else {
			doc.errors = this.errors;
			doc.warnings = this.warnings;
		}
		this.prelude = [];
		this.errors = [];
		this.warnings = [];
	}
	/**
	* Current stream status information.
	*
	* Mostly useful at the end of input for an empty stream.
	*/
	streamInfo() {
		return {
			comment: parsePrelude(this.prelude).comment,
			directives: this.directives,
			errors: this.errors,
			warnings: this.warnings
		};
	}
	/**
	* Compose tokens into documents.
	*
	* @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
	* @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
	*/
	*compose(tokens, forceDoc = false, endOffset = -1) {
		for (const token of tokens) yield* this.next(token);
		yield* this.end(forceDoc, endOffset);
	}
	/** Advance the composer by one CST token. */
	*next(token) {
		switch (token.type) {
			case "directive":
				this.directives.add(token.source, (offset, message, warning) => {
					const pos = getErrorPos(token);
					pos[0] += offset;
					this.onError(pos, "BAD_DIRECTIVE", message, warning);
				});
				this.prelude.push(token.source);
				this.atDirectives = true;
				break;
			case "document": {
				const doc = composeDoc(this.options, this.directives, token, this.onError);
				if (this.atDirectives && !doc.directives.docStart) this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
				this.decorate(doc, false);
				if (this.doc) yield this.doc;
				this.doc = doc;
				this.atDirectives = false;
				break;
			}
			case "byte-order-mark":
			case "space": break;
			case "comment":
			case "newline":
				this.prelude.push(token.source);
				break;
			case "error": {
				const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
				const error = new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
				if (this.atDirectives || !this.doc) this.errors.push(error);
				else this.doc.errors.push(error);
				break;
			}
			case "doc-end": {
				if (!this.doc) {
					this.errors.push(new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", "Unexpected doc-end without preceding document"));
					break;
				}
				this.doc.directives.docEnd = true;
				const end = resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
				this.decorate(this.doc, true);
				if (end.comment) {
					const dc = this.doc.comment;
					this.doc.comment = dc ? `${dc}\n${end.comment}` : end.comment;
				}
				this.doc.range[2] = end.offset;
				break;
			}
			default: this.errors.push(new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
		}
	}
	/**
	* Call at end of input to yield any remaining document.
	*
	* @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
	* @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
	*/
	*end(forceDoc = false, endOffset = -1) {
		if (this.doc) {
			this.decorate(this.doc, true);
			yield this.doc;
			this.doc = null;
		} else if (forceDoc) {
			const doc = new Document(void 0, Object.assign({ _directives: this.directives }, this.options));
			if (this.atDirectives) this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
			doc.range = [
				0,
				endOffset,
				endOffset
			];
			this.decorate(doc, false);
			yield doc;
		}
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/parse/cst-visit.js
const BREAK = Symbol("break visit");
const SKIP = Symbol("skip children");
const REMOVE = Symbol("remove item");
/**
* Apply a visitor to a CST document or item.
*
* Walks through the tree (depth-first) starting from the root, calling a
* `visitor` function with two arguments when entering each item:
*   - `item`: The current item, which included the following members:
*     - `start: SourceToken[]` – Source tokens before the key or value,
*       possibly including its anchor or tag.
*     - `key?: Token | null` – Set for pair values. May then be `null`, if
*       the key before the `:` separator is empty.
*     - `sep?: SourceToken[]` – Source tokens between the key and the value,
*       which should include the `:` map value indicator if `value` is set.
*     - `value?: Token` – The value of a sequence item, or of a map pair.
*   - `path`: The steps from the root to the current node, as an array of
*     `['key' | 'value', number]` tuples.
*
* The return value of the visitor may be used to control the traversal:
*   - `undefined` (default): Do nothing and continue
*   - `visit.SKIP`: Do not visit the children of this token, continue with
*      next sibling
*   - `visit.BREAK`: Terminate traversal completely
*   - `visit.REMOVE`: Remove the current item, then continue with the next one
*   - `number`: Set the index of the next step. This is useful especially if
*     the index of the current token has changed.
*   - `function`: Define the next visitor for this item. After the original
*     visitor is called on item entry, next visitors are called after handling
*     a non-empty `key` and when exiting the item.
*/
function visit(cst, visitor) {
	if ("type" in cst && cst.type === "document") cst = {
		start: cst.start,
		value: cst.value
	};
	_visit(Object.freeze([]), cst, visitor);
}
/** Terminate visit traversal completely */
visit.BREAK = BREAK;
/** Do not visit the children of the current item */
visit.SKIP = SKIP;
/** Remove the current item */
visit.REMOVE = REMOVE;
/** Find the item at `path` from `cst` as the root */
visit.itemAtPath = (cst, path) => {
	let item = cst;
	for (const [field, index] of path) {
		const tok = item?.[field];
		if (tok && "items" in tok) item = tok.items[index];
		else return void 0;
	}
	return item;
};
/**
* Get the immediate parent collection of the item at `path` from `cst` as the root.
*
* Throws an error if the collection is not found, which should never happen if the item itself exists.
*/
visit.parentCollection = (cst, path) => {
	const parent = visit.itemAtPath(cst, path.slice(0, -1));
	const field = path[path.length - 1][0];
	const coll = parent?.[field];
	if (coll && "items" in coll) return coll;
	throw new Error("Parent collection not found");
};
function _visit(path, item, visitor) {
	let ctrl = visitor(item, path);
	if (typeof ctrl === "symbol") return ctrl;
	for (const field of ["key", "value"]) {
		const token = item[field];
		if (token && "items" in token) {
			for (let i = 0; i < token.items.length; ++i) {
				const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
				if (typeof ci === "number") i = ci - 1;
				else if (ci === BREAK) return BREAK;
				else if (ci === REMOVE) {
					token.items.splice(i, 1);
					i -= 1;
				}
			}
			if (typeof ctrl === "function" && field === "key") ctrl = ctrl(item, path);
		}
	}
	return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
}
/** Identify the type of a lexer token. May return `null` for unknown tokens. */
function tokenType(source) {
	switch (source) {
		case "﻿": return "byte-order-mark";
		case "": return "doc-mode";
		case "": return "flow-error-end";
		case "": return "scalar";
		case "---": return "doc-start";
		case "...": return "doc-end";
		case "":
		case "\n":
		case "\r\n": return "newline";
		case "-": return "seq-item-ind";
		case "?": return "explicit-key-ind";
		case ":": return "map-value-ind";
		case "{": return "flow-map-start";
		case "}": return "flow-map-end";
		case "[": return "flow-seq-start";
		case "]": return "flow-seq-end";
		case ",": return "comma";
	}
	switch (source[0]) {
		case " ":
		case "	": return "space";
		case "#": return "comment";
		case "%": return "directive-line";
		case "*": return "alias";
		case "&": return "anchor";
		case "!": return "tag";
		case "'": return "single-quoted-scalar";
		case "\"": return "double-quoted-scalar";
		case "|":
		case ">": return "block-scalar-header";
	}
	return null;
}
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/parse/lexer.js
function isEmpty(ch) {
	switch (ch) {
		case void 0:
		case " ":
		case "\n":
		case "\r":
		case "	": return true;
		default: return false;
	}
}
const hexDigits = /* @__PURE__ */ new Set("0123456789ABCDEFabcdef");
const tagChars = /* @__PURE__ */ new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
const flowIndicatorChars = /* @__PURE__ */ new Set(",[]{}");
const invalidAnchorChars = /* @__PURE__ */ new Set(" ,[]{}\n\r	");
const isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
/**
* Splits an input string into lexical tokens, i.e. smaller strings that are
* easily identifiable by `tokens.tokenType()`.
*
* Lexing starts always in a "stream" context. Incomplete input may be buffered
* until a complete token can be emitted.
*
* In addition to slices of the original input, the following control characters
* may also be emitted:
*
* - `\x02` (Start of Text): A document starts with the next token
* - `\x18` (Cancel): Unexpected end of flow-mode (indicates an error)
* - `\x1f` (Unit Separator): Next token is a scalar value
* - `\u{FEFF}` (Byte order mark): Emitted separately outside documents
*/
var Lexer = class {
	constructor() {
		/**
		* Flag indicating whether the end of the current buffer marks the end of
		* all input
		*/
		this.atEnd = false;
		/**
		* Explicit indent set in block scalar header, as an offset from the current
		* minimum indent, so e.g. set to 1 from a header `|2+`. Set to -1 if not
		* explicitly set.
		*/
		this.blockScalarIndent = -1;
		/**
		* Block scalars that include a + (keep) chomping indicator in their header
		* include trailing empty lines, which are otherwise excluded from the
		* scalar's contents.
		*/
		this.blockScalarKeep = false;
		/** Current input */
		this.buffer = "";
		/**
		* Flag noting whether the map value indicator : can immediately follow this
		* node within a flow context.
		*/
		this.flowKey = false;
		/** Count of surrounding flow collection levels. */
		this.flowLevel = 0;
		/**
		* Minimum level of indentation required for next lines to be parsed as a
		* part of the current scalar value.
		*/
		this.indentNext = 0;
		/** Indentation level of the current line. */
		this.indentValue = 0;
		/** Position of the next \n character. */
		this.lineEndPos = null;
		/** Stores the state of the lexer if reaching the end of incpomplete input */
		this.next = null;
		/** A pointer to `buffer`; the current position of the lexer. */
		this.pos = 0;
	}
	/**
	* Generate YAML tokens from the `source` string. If `incomplete`,
	* a part of the last line may be left as a buffer for the next call.
	*
	* @returns A generator of lexical tokens
	*/
	*lex(source, incomplete = false) {
		if (source) {
			if (typeof source !== "string") throw TypeError("source is not a string");
			this.buffer = this.buffer ? this.buffer + source : source;
			this.lineEndPos = null;
		}
		this.atEnd = !incomplete;
		let next = this.next ?? "stream";
		while (next && (incomplete || this.hasChars(1))) next = yield* this.parseNext(next);
	}
	atLineEnd() {
		let i = this.pos;
		let ch = this.buffer[i];
		while (ch === " " || ch === "	") ch = this.buffer[++i];
		if (!ch || ch === "#" || ch === "\n") return true;
		if (ch === "\r") return this.buffer[i + 1] === "\n";
		return false;
	}
	charAt(n) {
		return this.buffer[this.pos + n];
	}
	continueScalar(offset) {
		let ch = this.buffer[offset];
		if (this.indentNext > 0) {
			let indent = 0;
			while (ch === " ") ch = this.buffer[++indent + offset];
			if (ch === "\r") {
				const next = this.buffer[indent + offset + 1];
				if (next === "\n" || !next && !this.atEnd) return offset + indent + 1;
			}
			return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
		}
		if (ch === "-" || ch === ".") {
			const dt = this.buffer.substr(offset, 3);
			if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3])) return -1;
		}
		return offset;
	}
	getLine() {
		let end = this.lineEndPos;
		if (typeof end !== "number" || end !== -1 && end < this.pos) {
			end = this.buffer.indexOf("\n", this.pos);
			this.lineEndPos = end;
		}
		if (end === -1) return this.atEnd ? this.buffer.substring(this.pos) : null;
		if (this.buffer[end - 1] === "\r") end -= 1;
		return this.buffer.substring(this.pos, end);
	}
	hasChars(n) {
		return this.pos + n <= this.buffer.length;
	}
	setNext(state) {
		this.buffer = this.buffer.substring(this.pos);
		this.pos = 0;
		this.lineEndPos = null;
		this.next = state;
		return null;
	}
	peek(n) {
		return this.buffer.substr(this.pos, n);
	}
	*parseNext(next) {
		switch (next) {
			case "stream": return yield* this.parseStream();
			case "line-start": return yield* this.parseLineStart();
			case "block-start": return yield* this.parseBlockStart();
			case "doc": return yield* this.parseDocument();
			case "flow": return yield* this.parseFlowCollection();
			case "quoted-scalar": return yield* this.parseQuotedScalar();
			case "block-scalar": return yield* this.parseBlockScalar();
			case "plain-scalar": return yield* this.parsePlainScalar();
		}
	}
	*parseStream() {
		let line = this.getLine();
		if (line === null) return this.setNext("stream");
		if (line[0] === "﻿") {
			yield* this.pushCount(1);
			line = line.substring(1);
		}
		if (line[0] === "%") {
			let dirEnd = line.length;
			let cs = line.indexOf("#");
			while (cs !== -1) {
				const ch = line[cs - 1];
				if (ch === " " || ch === "	") {
					dirEnd = cs - 1;
					break;
				} else cs = line.indexOf("#", cs + 1);
			}
			while (true) {
				const ch = line[dirEnd - 1];
				if (ch === " " || ch === "	") dirEnd -= 1;
				else break;
			}
			const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
			yield* this.pushCount(line.length - n);
			this.pushNewline();
			return "stream";
		}
		if (this.atLineEnd()) {
			const sp = yield* this.pushSpaces(true);
			yield* this.pushCount(line.length - sp);
			yield* this.pushNewline();
			return "stream";
		}
		yield "";
		return yield* this.parseLineStart();
	}
	*parseLineStart() {
		const ch = this.charAt(0);
		if (!ch && !this.atEnd) return this.setNext("line-start");
		if (ch === "-" || ch === ".") {
			if (!this.atEnd && !this.hasChars(4)) return this.setNext("line-start");
			const s = this.peek(3);
			if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
				yield* this.pushCount(3);
				this.indentValue = 0;
				this.indentNext = 0;
				return s === "---" ? "doc" : "stream";
			}
		}
		this.indentValue = yield* this.pushSpaces(false);
		if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1))) this.indentNext = this.indentValue;
		return yield* this.parseBlockStart();
	}
	*parseBlockStart() {
		const [ch0, ch1] = this.peek(2);
		if (!ch1 && !this.atEnd) return this.setNext("block-start");
		if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
			const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
			this.indentNext = this.indentValue + 1;
			this.indentValue += n;
			return "block-start";
		}
		return "doc";
	}
	*parseDocument() {
		yield* this.pushSpaces(true);
		const line = this.getLine();
		if (line === null) return this.setNext("doc");
		let n = yield* this.pushIndicators();
		switch (line[n]) {
			case "#": yield* this.pushCount(line.length - n);
			case void 0:
				yield* this.pushNewline();
				return yield* this.parseLineStart();
			case "{":
			case "[":
				yield* this.pushCount(1);
				this.flowKey = false;
				this.flowLevel = 1;
				return "flow";
			case "}":
			case "]":
				yield* this.pushCount(1);
				return "doc";
			case "*":
				yield* this.pushUntil(isNotAnchorChar);
				return "doc";
			case "\"":
			case "'": return yield* this.parseQuotedScalar();
			case "|":
			case ">":
				n += yield* this.parseBlockScalarHeader();
				n += yield* this.pushSpaces(true);
				yield* this.pushCount(line.length - n);
				yield* this.pushNewline();
				return yield* this.parseBlockScalar();
			default: return yield* this.parsePlainScalar();
		}
	}
	*parseFlowCollection() {
		let nl, sp;
		let indent = -1;
		do {
			nl = yield* this.pushNewline();
			if (nl > 0) {
				sp = yield* this.pushSpaces(false);
				this.indentValue = indent = sp;
			} else sp = 0;
			sp += yield* this.pushSpaces(true);
		} while (nl + sp > 0);
		const line = this.getLine();
		if (line === null) return this.setNext("flow");
		if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
			if (!(indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}"))) {
				this.flowLevel = 0;
				yield "";
				return yield* this.parseLineStart();
			}
		}
		let n = 0;
		while (line[n] === ",") {
			n += yield* this.pushCount(1);
			n += yield* this.pushSpaces(true);
			this.flowKey = false;
		}
		n += yield* this.pushIndicators();
		switch (line[n]) {
			case void 0: return "flow";
			case "#":
				yield* this.pushCount(line.length - n);
				return "flow";
			case "{":
			case "[":
				yield* this.pushCount(1);
				this.flowKey = false;
				this.flowLevel += 1;
				return "flow";
			case "}":
			case "]":
				yield* this.pushCount(1);
				this.flowKey = true;
				this.flowLevel -= 1;
				return this.flowLevel ? "flow" : "doc";
			case "*":
				yield* this.pushUntil(isNotAnchorChar);
				return "flow";
			case "\"":
			case "'":
				this.flowKey = true;
				return yield* this.parseQuotedScalar();
			case ":": {
				const next = this.charAt(1);
				if (this.flowKey || isEmpty(next) || next === ",") {
					this.flowKey = false;
					yield* this.pushCount(1);
					yield* this.pushSpaces(true);
					return "flow";
				}
			}
			default:
				this.flowKey = false;
				return yield* this.parsePlainScalar();
		}
	}
	*parseQuotedScalar() {
		const quote = this.charAt(0);
		let end = this.buffer.indexOf(quote, this.pos + 1);
		if (quote === "'") while (end !== -1 && this.buffer[end + 1] === "'") end = this.buffer.indexOf("'", end + 2);
		else while (end !== -1) {
			let n = 0;
			while (this.buffer[end - 1 - n] === "\\") n += 1;
			if (n % 2 === 0) break;
			end = this.buffer.indexOf("\"", end + 1);
		}
		const qb = this.buffer.substring(0, end);
		let nl = qb.indexOf("\n", this.pos);
		if (nl !== -1) {
			while (nl !== -1) {
				const cs = this.continueScalar(nl + 1);
				if (cs === -1) break;
				nl = qb.indexOf("\n", cs);
			}
			if (nl !== -1) end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
		}
		if (end === -1) {
			if (!this.atEnd) return this.setNext("quoted-scalar");
			end = this.buffer.length;
		}
		yield* this.pushToIndex(end + 1, false);
		return this.flowLevel ? "flow" : "doc";
	}
	*parseBlockScalarHeader() {
		this.blockScalarIndent = -1;
		this.blockScalarKeep = false;
		let i = this.pos;
		while (true) {
			const ch = this.buffer[++i];
			if (ch === "+") this.blockScalarKeep = true;
			else if (ch > "0" && ch <= "9") this.blockScalarIndent = Number(ch) - 1;
			else if (ch !== "-") break;
		}
		return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
	}
	*parseBlockScalar() {
		let nl = this.pos - 1;
		let indent = 0;
		let ch;
		loop: for (let i = this.pos; ch = this.buffer[i]; ++i) switch (ch) {
			case " ":
				indent += 1;
				break;
			case "\n":
				nl = i;
				indent = 0;
				break;
			case "\r": {
				const next = this.buffer[i + 1];
				if (!next && !this.atEnd) return this.setNext("block-scalar");
				if (next === "\n") break;
			}
			default: break loop;
		}
		if (!ch && !this.atEnd) return this.setNext("block-scalar");
		if (indent >= this.indentNext) {
			if (this.blockScalarIndent === -1) this.indentNext = indent;
			else this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
			do {
				const cs = this.continueScalar(nl + 1);
				if (cs === -1) break;
				nl = this.buffer.indexOf("\n", cs);
			} while (nl !== -1);
			if (nl === -1) {
				if (!this.atEnd) return this.setNext("block-scalar");
				nl = this.buffer.length;
			}
		}
		let i = nl + 1;
		ch = this.buffer[i];
		while (ch === " ") ch = this.buffer[++i];
		if (ch === "	") {
			while (ch === "	" || ch === " " || ch === "\r" || ch === "\n") ch = this.buffer[++i];
			nl = i - 1;
		} else if (!this.blockScalarKeep) do {
			let i = nl - 1;
			let ch = this.buffer[i];
			if (ch === "\r") ch = this.buffer[--i];
			const lastChar = i;
			while (ch === " ") ch = this.buffer[--i];
			if (ch === "\n" && i >= this.pos && i + 1 + indent > lastChar) nl = i;
			else break;
		} while (true);
		yield "";
		yield* this.pushToIndex(nl + 1, true);
		return yield* this.parseLineStart();
	}
	*parsePlainScalar() {
		const inFlow = this.flowLevel > 0;
		let end = this.pos - 1;
		let i = this.pos - 1;
		let ch;
		while (ch = this.buffer[++i]) if (ch === ":") {
			const next = this.buffer[i + 1];
			if (isEmpty(next) || inFlow && flowIndicatorChars.has(next)) break;
			end = i;
		} else if (isEmpty(ch)) {
			let next = this.buffer[i + 1];
			if (ch === "\r") {
				if (next === "\n") {
					i += 1;
					ch = "\n";
					next = this.buffer[i + 1];
				} else end = i;
			}
			if (next === "#" || inFlow && flowIndicatorChars.has(next)) break;
			if (ch === "\n") {
				const cs = this.continueScalar(i + 1);
				if (cs === -1) break;
				i = Math.max(i, cs - 2);
			}
		} else {
			if (inFlow && flowIndicatorChars.has(ch)) break;
			end = i;
		}
		if (!ch && !this.atEnd) return this.setNext("plain-scalar");
		yield "";
		yield* this.pushToIndex(end + 1, true);
		return inFlow ? "flow" : "doc";
	}
	*pushCount(n) {
		if (n > 0) {
			yield this.buffer.substr(this.pos, n);
			this.pos += n;
			return n;
		}
		return 0;
	}
	*pushToIndex(i, allowEmpty) {
		const s = this.buffer.slice(this.pos, i);
		if (s) {
			yield s;
			this.pos += s.length;
			return s.length;
		} else if (allowEmpty) yield "";
		return 0;
	}
	*pushIndicators() {
		let n = 0;
		loop: while (true) {
			switch (this.charAt(0)) {
				case "!":
					n += yield* this.pushTag();
					n += yield* this.pushSpaces(true);
					continue loop;
				case "&":
					n += yield* this.pushUntil(isNotAnchorChar);
					n += yield* this.pushSpaces(true);
					continue loop;
				case "-":
				case "?":
				case ":": {
					const inFlow = this.flowLevel > 0;
					const ch1 = this.charAt(1);
					if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
						if (!inFlow) this.indentNext = this.indentValue + 1;
						else if (this.flowKey) this.flowKey = false;
						n += yield* this.pushCount(1);
						n += yield* this.pushSpaces(true);
						continue loop;
					}
				}
			}
			break loop;
		}
		return n;
	}
	*pushTag() {
		if (this.charAt(1) === "<") {
			let i = this.pos + 2;
			let ch = this.buffer[i];
			while (!isEmpty(ch) && ch !== ">") ch = this.buffer[++i];
			return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
		} else {
			let i = this.pos + 1;
			let ch = this.buffer[i];
			while (ch) if (tagChars.has(ch)) ch = this.buffer[++i];
			else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) ch = this.buffer[i += 3];
			else break;
			return yield* this.pushToIndex(i, false);
		}
	}
	*pushNewline() {
		const ch = this.buffer[this.pos];
		if (ch === "\n") return yield* this.pushCount(1);
		else if (ch === "\r" && this.charAt(1) === "\n") return yield* this.pushCount(2);
		else return 0;
	}
	*pushSpaces(allowTabs) {
		let i = this.pos - 1;
		let ch;
		do
			ch = this.buffer[++i];
		while (ch === " " || allowTabs && ch === "	");
		const n = i - this.pos;
		if (n > 0) {
			yield this.buffer.substr(this.pos, n);
			this.pos = i;
		}
		return n;
	}
	*pushUntil(test) {
		let i = this.pos;
		let ch = this.buffer[i];
		while (!test(ch)) ch = this.buffer[++i];
		return yield* this.pushToIndex(i, false);
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/parse/line-counter.js
/**
* Tracks newlines during parsing in order to provide an efficient API for
* determining the one-indexed `{ line, col }` position for any offset
* within the input.
*/
var LineCounter = class {
	constructor() {
		this.lineStarts = [];
		/**
		* Should be called in ascending order. Otherwise, call
		* `lineCounter.lineStarts.sort()` before calling `linePos()`.
		*/
		this.addNewLine = (offset) => this.lineStarts.push(offset);
		/**
		* Performs a binary search and returns the 1-indexed { line, col }
		* position of `offset`. If `line === 0`, `addNewLine` has never been
		* called or `offset` is before the first known newline.
		*/
		this.linePos = (offset) => {
			let low = 0;
			let high = this.lineStarts.length;
			while (low < high) {
				const mid = low + high >> 1;
				if (this.lineStarts[mid] < offset) low = mid + 1;
				else high = mid;
			}
			if (this.lineStarts[low] === offset) return {
				line: low + 1,
				col: 1
			};
			if (low === 0) return {
				line: 0,
				col: offset
			};
			const start = this.lineStarts[low - 1];
			return {
				line: low,
				col: offset - start + 1
			};
		};
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/parse/parser.js
function includesToken(list, type) {
	for (let i = 0; i < list.length; ++i) if (list[i].type === type) return true;
	return false;
}
function findNonEmptyIndex(list) {
	for (let i = 0; i < list.length; ++i) switch (list[i].type) {
		case "space":
		case "comment":
		case "newline": break;
		default: return i;
	}
	return -1;
}
function isFlowToken(token) {
	switch (token?.type) {
		case "alias":
		case "scalar":
		case "single-quoted-scalar":
		case "double-quoted-scalar":
		case "flow-collection": return true;
		default: return false;
	}
}
function getPrevProps(parent) {
	switch (parent.type) {
		case "document": return parent.start;
		case "block-map": {
			const it = parent.items[parent.items.length - 1];
			return it.sep ?? it.start;
		}
		case "block-seq": return parent.items[parent.items.length - 1].start;
		/* istanbul ignore next should not happen */
		default: return [];
	}
}
/** Note: May modify input array */
function getFirstKeyStartProps(prev) {
	if (prev.length === 0) return [];
	let i = prev.length;
	loop: while (--i >= 0) switch (prev[i].type) {
		case "doc-start":
		case "explicit-key-ind":
		case "map-value-ind":
		case "seq-item-ind":
		case "newline": break loop;
	}
	while (prev[++i]?.type === "space");
	return prev.splice(i, prev.length);
}
function arrayPushArray(target, source) {
	if (source.length < 1e5) Array.prototype.push.apply(target, source);
	else for (let i = 0; i < source.length; ++i) target.push(source[i]);
}
function fixFlowSeqItems(fc) {
	if (fc.start.type === "flow-seq-start") {
		for (const it of fc.items) if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
			if (it.key) it.value = it.key;
			delete it.key;
			if (isFlowToken(it.value)) {
				if (it.value.end) arrayPushArray(it.value.end, it.sep);
				else it.value.end = it.sep;
			} else arrayPushArray(it.start, it.sep);
			delete it.sep;
		}
	}
}
/**
* A YAML concrete syntax tree (CST) parser
*
* ```ts
* const src: string = ...
* for (const token of new Parser().parse(src)) {
*   // token: Token
* }
* ```
*
* To use the parser with a user-provided lexer:
*
* ```ts
* function* parse(source: string, lexer: Lexer) {
*   const parser = new Parser()
*   for (const lexeme of lexer.lex(source))
*     yield* parser.next(lexeme)
*   yield* parser.end()
* }
*
* const src: string = ...
* const lexer = new Lexer()
* for (const token of parse(src, lexer)) {
*   // token: Token
* }
* ```
*/
var Parser = class {
	/**
	* @param onNewLine - If defined, called separately with the start position of
	*   each new line (in `parse()`, including the start of input).
	*/
	constructor(onNewLine) {
		/** If true, space and sequence indicators count as indentation */
		this.atNewLine = true;
		/** If true, next token is a scalar value */
		this.atScalar = false;
		/** Current indentation level */
		this.indent = 0;
		/** Current offset since the start of parsing */
		this.offset = 0;
		/** On the same line with a block map key */
		this.onKeyLine = false;
		/** Top indicates the node that's currently being built */
		this.stack = [];
		/** The source of the current token, set in parse() */
		this.source = "";
		/** The type of the current token, set in parse() */
		this.type = "";
		this.lexer = new Lexer();
		this.onNewLine = onNewLine;
	}
	/**
	* Parse `source` as a YAML stream.
	* If `incomplete`, a part of the last line may be left as a buffer for the next call.
	*
	* Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
	*
	* @returns A generator of tokens representing each directive, document, and other structure.
	*/
	*parse(source, incomplete = false) {
		if (this.onNewLine && this.offset === 0) this.onNewLine(0);
		for (const lexeme of this.lexer.lex(source, incomplete)) yield* this.next(lexeme);
		if (!incomplete) yield* this.end();
	}
	/**
	* Advance the parser by the `source` of one lexical token.
	*/
	*next(source) {
		this.source = source;
		if (this.atScalar) {
			this.atScalar = false;
			yield* this.step();
			this.offset += source.length;
			return;
		}
		const type = tokenType(source);
		if (!type) {
			const message = `Not a YAML token: ${source}`;
			yield* this.pop({
				type: "error",
				offset: this.offset,
				message,
				source
			});
			this.offset += source.length;
		} else if (type === "scalar") {
			this.atNewLine = false;
			this.atScalar = true;
			this.type = "scalar";
		} else {
			this.type = type;
			yield* this.step();
			switch (type) {
				case "newline":
					this.atNewLine = true;
					this.indent = 0;
					if (this.onNewLine) this.onNewLine(this.offset + source.length);
					break;
				case "space":
					if (this.atNewLine && source[0] === " ") this.indent += source.length;
					break;
				case "explicit-key-ind":
				case "map-value-ind":
				case "seq-item-ind":
					if (this.atNewLine) this.indent += source.length;
					break;
				case "doc-mode":
				case "flow-error-end": return;
				default: this.atNewLine = false;
			}
			this.offset += source.length;
		}
	}
	/** Call at end of input to push out any remaining constructions */
	*end() {
		while (this.stack.length > 0) yield* this.pop();
	}
	get sourceToken() {
		return {
			type: this.type,
			offset: this.offset,
			indent: this.indent,
			source: this.source
		};
	}
	*step() {
		const top = this.peek(1);
		if (this.type === "doc-end" && top?.type !== "doc-end") {
			while (this.stack.length > 0) yield* this.pop();
			this.stack.push({
				type: "doc-end",
				offset: this.offset,
				source: this.source
			});
			return;
		}
		if (!top) return yield* this.stream();
		switch (top.type) {
			case "document": return yield* this.document(top);
			case "alias":
			case "scalar":
			case "single-quoted-scalar":
			case "double-quoted-scalar": return yield* this.scalar(top);
			case "block-scalar": return yield* this.blockScalar(top);
			case "block-map": return yield* this.blockMap(top);
			case "block-seq": return yield* this.blockSequence(top);
			case "flow-collection": return yield* this.flowCollection(top);
			case "doc-end": return yield* this.documentEnd(top);
		}
		/* istanbul ignore next should not happen */
		yield* this.pop();
	}
	peek(n) {
		return this.stack[this.stack.length - n];
	}
	*pop(error) {
		const token = error ?? this.stack.pop();
		/* istanbul ignore if should not happen */
		if (!token) yield {
			type: "error",
			offset: this.offset,
			source: "",
			message: "Tried to pop an empty stack"
		};
		else if (this.stack.length === 0) yield token;
		else {
			const top = this.peek(1);
			if (token.type === "block-scalar") token.indent = "indent" in top ? top.indent : 0;
			else if (token.type === "flow-collection" && top.type === "document") token.indent = 0;
			if (token.type === "flow-collection") fixFlowSeqItems(token);
			switch (top.type) {
				case "document":
					top.value = token;
					break;
				case "block-scalar":
					top.props.push(token);
					break;
				case "block-map": {
					const it = top.items[top.items.length - 1];
					if (it.value) {
						top.items.push({
							start: [],
							key: token,
							sep: []
						});
						this.onKeyLine = true;
						return;
					} else if (it.sep) it.value = token;
					else {
						Object.assign(it, {
							key: token,
							sep: []
						});
						this.onKeyLine = !it.explicitKey;
						return;
					}
					break;
				}
				case "block-seq": {
					const it = top.items[top.items.length - 1];
					if (it.value) top.items.push({
						start: [],
						value: token
					});
					else it.value = token;
					break;
				}
				case "flow-collection": {
					const it = top.items[top.items.length - 1];
					if (!it || it.value) top.items.push({
						start: [],
						key: token,
						sep: []
					});
					else if (it.sep) it.value = token;
					else Object.assign(it, {
						key: token,
						sep: []
					});
					return;
				}
				/* istanbul ignore next should not happen */
				default:
					yield* this.pop();
					yield* this.pop(token);
			}
			if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
				const last = token.items[token.items.length - 1];
				if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
					if (top.type === "document") top.end = last.start;
					else top.items.push({ start: last.start });
					token.items.splice(-1, 1);
				}
			}
		}
	}
	*stream() {
		switch (this.type) {
			case "directive-line":
				yield {
					type: "directive",
					offset: this.offset,
					source: this.source
				};
				return;
			case "byte-order-mark":
			case "space":
			case "comment":
			case "newline":
				yield this.sourceToken;
				return;
			case "doc-mode":
			case "doc-start": {
				const doc = {
					type: "document",
					offset: this.offset,
					start: []
				};
				if (this.type === "doc-start") doc.start.push(this.sourceToken);
				this.stack.push(doc);
				return;
			}
		}
		yield {
			type: "error",
			offset: this.offset,
			message: `Unexpected ${this.type} token in YAML stream`,
			source: this.source
		};
	}
	*document(doc) {
		if (doc.value) return yield* this.lineEnd(doc);
		switch (this.type) {
			case "doc-start":
				if (findNonEmptyIndex(doc.start) !== -1) {
					yield* this.pop();
					yield* this.step();
				} else doc.start.push(this.sourceToken);
				return;
			case "anchor":
			case "tag":
			case "space":
			case "comment":
			case "newline":
				doc.start.push(this.sourceToken);
				return;
		}
		const bv = this.startBlockValue(doc);
		if (bv) this.stack.push(bv);
		else yield {
			type: "error",
			offset: this.offset,
			message: `Unexpected ${this.type} token in YAML document`,
			source: this.source
		};
	}
	*scalar(scalar) {
		if (this.type === "map-value-ind") {
			const start = getFirstKeyStartProps(getPrevProps(this.peek(2)));
			let sep;
			if (scalar.end) {
				sep = scalar.end;
				sep.push(this.sourceToken);
				delete scalar.end;
			} else sep = [this.sourceToken];
			const map = {
				type: "block-map",
				offset: scalar.offset,
				indent: scalar.indent,
				items: [{
					start,
					key: scalar,
					sep
				}]
			};
			this.onKeyLine = true;
			this.stack[this.stack.length - 1] = map;
		} else yield* this.lineEnd(scalar);
	}
	*blockScalar(scalar) {
		switch (this.type) {
			case "space":
			case "comment":
			case "newline":
				scalar.props.push(this.sourceToken);
				return;
			case "scalar":
				scalar.source = this.source;
				this.atNewLine = true;
				this.indent = 0;
				if (this.onNewLine) {
					let nl = this.source.indexOf("\n") + 1;
					while (nl !== 0) {
						this.onNewLine(this.offset + nl);
						nl = this.source.indexOf("\n", nl) + 1;
					}
				}
				yield* this.pop();
				break;
			/* istanbul ignore next should not happen */
			default:
				yield* this.pop();
				yield* this.step();
		}
	}
	*blockMap(map) {
		const it = map.items[map.items.length - 1];
		switch (this.type) {
			case "newline":
				this.onKeyLine = false;
				if (it.value) {
					const end = "end" in it.value ? it.value.end : void 0;
					if ((Array.isArray(end) ? end[end.length - 1] : void 0)?.type === "comment") end?.push(this.sourceToken);
					else map.items.push({ start: [this.sourceToken] });
				} else if (it.sep) it.sep.push(this.sourceToken);
				else it.start.push(this.sourceToken);
				return;
			case "space":
			case "comment":
				if (it.value) map.items.push({ start: [this.sourceToken] });
				else if (it.sep) it.sep.push(this.sourceToken);
				else {
					if (this.atIndentedComment(it.start, map.indent)) {
						const end = map.items[map.items.length - 2]?.value?.end;
						if (Array.isArray(end)) {
							arrayPushArray(end, it.start);
							end.push(this.sourceToken);
							map.items.pop();
							return;
						}
					}
					it.start.push(this.sourceToken);
				}
				return;
		}
		if (this.indent >= map.indent) {
			const atMapIndent = !this.onKeyLine && this.indent === map.indent;
			const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
			let start = [];
			if (atNextItem && it.sep && !it.value) {
				const nl = [];
				for (let i = 0; i < it.sep.length; ++i) {
					const st = it.sep[i];
					switch (st.type) {
						case "newline":
							nl.push(i);
							break;
						case "space": break;
						case "comment":
							if (st.indent > map.indent) nl.length = 0;
							break;
						default: nl.length = 0;
					}
				}
				if (nl.length >= 2) start = it.sep.splice(nl[1]);
			}
			switch (this.type) {
				case "anchor":
				case "tag":
					if (atNextItem || it.value) {
						start.push(this.sourceToken);
						map.items.push({ start });
						this.onKeyLine = true;
					} else if (it.sep) it.sep.push(this.sourceToken);
					else it.start.push(this.sourceToken);
					return;
				case "explicit-key-ind":
					if (!it.sep && !it.explicitKey) {
						it.start.push(this.sourceToken);
						it.explicitKey = true;
					} else if (atNextItem || it.value) {
						start.push(this.sourceToken);
						map.items.push({
							start,
							explicitKey: true
						});
					} else this.stack.push({
						type: "block-map",
						offset: this.offset,
						indent: this.indent,
						items: [{
							start: [this.sourceToken],
							explicitKey: true
						}]
					});
					this.onKeyLine = true;
					return;
				case "map-value-ind":
					if (it.explicitKey) {
						if (!it.sep) {
							if (includesToken(it.start, "newline")) Object.assign(it, {
								key: null,
								sep: [this.sourceToken]
							});
							else {
								const start = getFirstKeyStartProps(it.start);
								this.stack.push({
									type: "block-map",
									offset: this.offset,
									indent: this.indent,
									items: [{
										start,
										key: null,
										sep: [this.sourceToken]
									}]
								});
							}
						} else if (it.value) map.items.push({
							start: [],
							key: null,
							sep: [this.sourceToken]
						});
						else if (includesToken(it.sep, "map-value-ind")) this.stack.push({
							type: "block-map",
							offset: this.offset,
							indent: this.indent,
							items: [{
								start,
								key: null,
								sep: [this.sourceToken]
							}]
						});
						else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
							const start = getFirstKeyStartProps(it.start);
							const key = it.key;
							const sep = it.sep;
							sep.push(this.sourceToken);
							delete it.key;
							delete it.sep;
							this.stack.push({
								type: "block-map",
								offset: this.offset,
								indent: this.indent,
								items: [{
									start,
									key,
									sep
								}]
							});
						} else if (start.length > 0) it.sep = it.sep.concat(start, this.sourceToken);
						else it.sep.push(this.sourceToken);
					} else if (!it.sep) Object.assign(it, {
						key: null,
						sep: [this.sourceToken]
					});
					else if (it.value || atNextItem) map.items.push({
						start,
						key: null,
						sep: [this.sourceToken]
					});
					else if (includesToken(it.sep, "map-value-ind")) this.stack.push({
						type: "block-map",
						offset: this.offset,
						indent: this.indent,
						items: [{
							start: [],
							key: null,
							sep: [this.sourceToken]
						}]
					});
					else it.sep.push(this.sourceToken);
					this.onKeyLine = true;
					return;
				case "alias":
				case "scalar":
				case "single-quoted-scalar":
				case "double-quoted-scalar": {
					const fs = this.flowScalar(this.type);
					if (atNextItem || it.value) {
						map.items.push({
							start,
							key: fs,
							sep: []
						});
						this.onKeyLine = true;
					} else if (it.sep) this.stack.push(fs);
					else {
						Object.assign(it, {
							key: fs,
							sep: []
						});
						this.onKeyLine = true;
					}
					return;
				}
				default: {
					const bv = this.startBlockValue(map);
					if (bv) {
						if (bv.type === "block-seq") {
							if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
								yield* this.pop({
									type: "error",
									offset: this.offset,
									message: "Unexpected block-seq-ind on same line with key",
									source: this.source
								});
								return;
							}
						} else if (atMapIndent) map.items.push({ start });
						this.stack.push(bv);
						return;
					}
				}
			}
		}
		yield* this.pop();
		yield* this.step();
	}
	*blockSequence(seq) {
		const it = seq.items[seq.items.length - 1];
		switch (this.type) {
			case "newline":
				if (it.value) {
					const end = "end" in it.value ? it.value.end : void 0;
					if ((Array.isArray(end) ? end[end.length - 1] : void 0)?.type === "comment") end?.push(this.sourceToken);
					else seq.items.push({ start: [this.sourceToken] });
				} else it.start.push(this.sourceToken);
				return;
			case "space":
			case "comment":
				if (it.value) seq.items.push({ start: [this.sourceToken] });
				else {
					if (this.atIndentedComment(it.start, seq.indent)) {
						const end = seq.items[seq.items.length - 2]?.value?.end;
						if (Array.isArray(end)) {
							arrayPushArray(end, it.start);
							end.push(this.sourceToken);
							seq.items.pop();
							return;
						}
					}
					it.start.push(this.sourceToken);
				}
				return;
			case "anchor":
			case "tag":
				if (it.value || this.indent <= seq.indent) break;
				it.start.push(this.sourceToken);
				return;
			case "seq-item-ind":
				if (this.indent !== seq.indent) break;
				if (it.value || includesToken(it.start, "seq-item-ind")) seq.items.push({ start: [this.sourceToken] });
				else it.start.push(this.sourceToken);
				return;
		}
		if (this.indent > seq.indent) {
			const bv = this.startBlockValue(seq);
			if (bv) {
				this.stack.push(bv);
				return;
			}
		}
		yield* this.pop();
		yield* this.step();
	}
	*flowCollection(fc) {
		const it = fc.items[fc.items.length - 1];
		if (this.type === "flow-error-end") {
			let top;
			do {
				yield* this.pop();
				top = this.peek(1);
			} while (top?.type === "flow-collection");
		} else if (fc.end.length === 0) {
			switch (this.type) {
				case "comma":
				case "explicit-key-ind":
					if (!it || it.sep) fc.items.push({ start: [this.sourceToken] });
					else it.start.push(this.sourceToken);
					return;
				case "map-value-ind":
					if (!it || it.value) fc.items.push({
						start: [],
						key: null,
						sep: [this.sourceToken]
					});
					else if (it.sep) it.sep.push(this.sourceToken);
					else Object.assign(it, {
						key: null,
						sep: [this.sourceToken]
					});
					return;
				case "space":
				case "comment":
				case "newline":
				case "anchor":
				case "tag":
					if (!it || it.value) fc.items.push({ start: [this.sourceToken] });
					else if (it.sep) it.sep.push(this.sourceToken);
					else it.start.push(this.sourceToken);
					return;
				case "alias":
				case "scalar":
				case "single-quoted-scalar":
				case "double-quoted-scalar": {
					const fs = this.flowScalar(this.type);
					if (!it || it.value) fc.items.push({
						start: [],
						key: fs,
						sep: []
					});
					else if (it.sep) this.stack.push(fs);
					else Object.assign(it, {
						key: fs,
						sep: []
					});
					return;
				}
				case "flow-map-end":
				case "flow-seq-end":
					fc.end.push(this.sourceToken);
					return;
			}
			const bv = this.startBlockValue(fc);
			/* istanbul ignore else should not happen */
			if (bv) this.stack.push(bv);
			else {
				yield* this.pop();
				yield* this.step();
			}
		} else {
			const parent = this.peek(2);
			if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
				yield* this.pop();
				yield* this.step();
			} else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
				const start = getFirstKeyStartProps(getPrevProps(parent));
				fixFlowSeqItems(fc);
				const sep = fc.end.splice(1, fc.end.length);
				sep.push(this.sourceToken);
				const map = {
					type: "block-map",
					offset: fc.offset,
					indent: fc.indent,
					items: [{
						start,
						key: fc,
						sep
					}]
				};
				this.onKeyLine = true;
				this.stack[this.stack.length - 1] = map;
			} else yield* this.lineEnd(fc);
		}
	}
	flowScalar(type) {
		if (this.onNewLine) {
			let nl = this.source.indexOf("\n") + 1;
			while (nl !== 0) {
				this.onNewLine(this.offset + nl);
				nl = this.source.indexOf("\n", nl) + 1;
			}
		}
		return {
			type,
			offset: this.offset,
			indent: this.indent,
			source: this.source
		};
	}
	startBlockValue(parent) {
		switch (this.type) {
			case "alias":
			case "scalar":
			case "single-quoted-scalar":
			case "double-quoted-scalar": return this.flowScalar(this.type);
			case "block-scalar-header": return {
				type: "block-scalar",
				offset: this.offset,
				indent: this.indent,
				props: [this.sourceToken],
				source: ""
			};
			case "flow-map-start":
			case "flow-seq-start": return {
				type: "flow-collection",
				offset: this.offset,
				indent: this.indent,
				start: this.sourceToken,
				items: [],
				end: []
			};
			case "seq-item-ind": return {
				type: "block-seq",
				offset: this.offset,
				indent: this.indent,
				items: [{ start: [this.sourceToken] }]
			};
			case "explicit-key-ind": {
				this.onKeyLine = true;
				const start = getFirstKeyStartProps(getPrevProps(parent));
				start.push(this.sourceToken);
				return {
					type: "block-map",
					offset: this.offset,
					indent: this.indent,
					items: [{
						start,
						explicitKey: true
					}]
				};
			}
			case "map-value-ind": {
				this.onKeyLine = true;
				const start = getFirstKeyStartProps(getPrevProps(parent));
				return {
					type: "block-map",
					offset: this.offset,
					indent: this.indent,
					items: [{
						start,
						key: null,
						sep: [this.sourceToken]
					}]
				};
			}
		}
		return null;
	}
	atIndentedComment(start, indent) {
		if (this.type !== "comment") return false;
		if (this.indent <= indent) return false;
		return start.every((st) => st.type === "newline" || st.type === "space");
	}
	*documentEnd(docEnd) {
		if (this.type !== "doc-mode") {
			if (docEnd.end) docEnd.end.push(this.sourceToken);
			else docEnd.end = [this.sourceToken];
			if (this.type === "newline") yield* this.pop();
		}
	}
	*lineEnd(token) {
		switch (this.type) {
			case "comma":
			case "doc-start":
			case "doc-end":
			case "flow-seq-end":
			case "flow-map-end":
			case "map-value-ind":
				yield* this.pop();
				yield* this.step();
				break;
			case "newline": this.onKeyLine = false;
			default:
				if (token.end) token.end.push(this.sourceToken);
				else token.end = [this.sourceToken];
				if (this.type === "newline") yield* this.pop();
		}
	}
};
//#endregion
//#region node_modules/.pnpm/yaml@2.9.0/node_modules/yaml/browser/dist/public-api.js
function parseOptions(options) {
	const prettyErrors = options.prettyErrors !== false;
	return {
		lineCounter: options.lineCounter || prettyErrors && new LineCounter() || null,
		prettyErrors
	};
}
/** Parse an input string into a single YAML.Document */
function parseDocument(source, options = {}) {
	const { lineCounter, prettyErrors } = parseOptions(options);
	const parser = new Parser(lineCounter?.addNewLine);
	const composer = new Composer(options);
	let doc = null;
	for (const _doc of composer.compose(parser.parse(source), true, source.length)) if (!doc) doc = _doc;
	else if (doc.options.logLevel !== "silent") {
		doc.errors.push(new YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
		break;
	}
	if (prettyErrors && lineCounter) {
		doc.errors.forEach(prettifyError(source, lineCounter));
		doc.warnings.forEach(prettifyError(source, lineCounter));
	}
	return doc;
}
//#endregion
//#region packages/session-guard/src/config.ts
const MAX_POLICY_BYTES = 4096;
const POLICY_DIR = ".dsh-guard";
const POLICY_FILE = "policy.yaml";
const LAUNCH_TOOLS = /* @__PURE__ */ new Set([
	"grep",
	"glob",
	"bash"
]);
const TOP_KEYS = /* @__PURE__ */ new Set([
	"version",
	"sandboxBackend",
	"tools"
]);
const TOOL_KEYS = /* @__PURE__ */ new Set([
	"read",
	"write",
	"web"
]);
const PATH_KEYS = /* @__PURE__ */ new Set([
	"allow",
	"deny",
	"default"
]);
const PROTECTED = {
	allow: ["."],
	deny: [POLICY_DIR],
	default: "deny"
};
const DENY_PATHS = { default: "deny" };
function fail(field, remedy) {
	throw new Error(`field ${field}: ${remedy}`);
}
function io(field, remedy, action) {
	try {
		return action();
	} catch {
		return fail(field, remedy);
	}
}
const compareText = (left, right) => left < right ? -1 : left > right ? 1 : 0;
function closeQuietly(fd) {
	if (fd >= 0) try {
		closeSync(fd);
	} catch {}
}
function sameStat(left, right) {
	return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode && left.nlink === right.nlink && left.size === right.size && left.ctimeNs === right.ctimeNs && left.mtimeNs === right.mtimeNs;
}
function onlyKeys(map, allowed, field, remedy) {
	for (const key of map.keys()) if (typeof key !== "string" || !allowed.has(key)) fail(field, remedy);
}
function freezeContext(context) {
	if (!context || typeof context !== "object") fail("context", "provide a guard Context");
	if (!context.subject || context.subject.product !== "guard") fail("context.subject.product", "use readConfig only for an explicit guard session");
	const workspace = context.workspace;
	if (typeof workspace !== "string" || io("context.workspace", "provide one canonical absolute workspace directory", () => canonicalPath(".", workspace)) !== workspace) fail("context.workspace", "provide one canonical absolute workspace directory");
	const subject = Object.freeze({ ...context.subject });
	return Object.freeze({
		...context,
		subject
	});
}
function readSource(workspace) {
	const control = workspace === "/" ? "/.dsh-guard" : workspace + "/.dsh-guard";
	const source = control + "/policy.yaml";
	const dirFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
	const fileFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
	let rootFd = -1, dirFd = -1, fileFd = -1;
	try {
		rootFd = io("context.workspace", "provide an existing real workspace directory", () => openSync(workspace, dirFlags));
		const rootStat = io("context.workspace", "provide an existing real workspace directory", () => fstatSync(rootFd, { bigint: true }));
		if (io("context.workspace", "provide a real workspace directory without symlinks", () => realpathSync("/proc/self/fd/" + rootFd)) !== workspace) fail("context.workspace", "provide a real workspace directory without symlinks or aliases");
		const rootId = `${rootStat.dev}:${rootStat.ino}`;
		dirFd = io("policy.source", "create a real .dsh-guard directory in the workspace", () => openSync(`/proc/self/fd/${rootFd}/${POLICY_DIR}`, dirFlags));
		const parent = io("policy.source", "create a real .dsh-guard directory in the workspace", () => fstatSync(dirFd, { bigint: true }));
		if (io("policy.source", "remove symlinks or aliases from .dsh-guard", () => realpathSync("/proc/self/fd/" + dirFd)) !== control) fail("policy.source", "remove symlinks or aliases from .dsh-guard");
		fileFd = io("policy.source", "create a real regular .dsh-guard/policy.yaml", () => openSync(`/proc/self/fd/${dirFd}/${POLICY_FILE}`, fileFlags));
		const file = io("policy.source", "make .dsh-guard/policy.yaml readable", () => fstatSync(fileFd, { bigint: true }));
		if (!file.isFile() || file.nlink !== 1n) fail("policy.source", "use a regular policy.yaml with exactly one name");
		const size = Number(file.size);
		if (!Number.isSafeInteger(size) || size < 1 || size > MAX_POLICY_BYTES) fail("policy.source", `use policy.yaml between 1 and ${MAX_POLICY_BYTES} bytes`);
		if (io("policy.source", "remove symlinks or aliases from policy.yaml", () => realpathSync("/proc/self/fd/" + fileFd)) !== source) fail("policy.source", "remove symlinks or aliases from policy.yaml");
		const buffer = Buffer.alloc(4097);
		let length = 0;
		while (length < buffer.length) {
			const count = io("policy.source", "make policy.yaml readable", () => readSync(fileFd, buffer, length, buffer.length - length, null));
			if (count === 0) break;
			length += count;
		}
		if (length !== size) fail("policy.source", "keep policy.yaml unchanged while it is read");
		const fileAfter = io("policy.source", "keep policy.yaml stable while it is read", () => fstatSync(fileFd, { bigint: true }));
		const parentAfter = io("policy.source", "keep .dsh-guard stable while policy.yaml is read", () => fstatSync(dirFd, { bigint: true }));
		if (!sameStat(file, fileAfter) || !sameStat(parent, parentAfter)) fail("policy.source", "keep policy.yaml and .dsh-guard unchanged while they are read");
		const finalRoot = io("policy.source", "keep the workspace in place while policy.yaml is read", () => realpathSync("/proc/self/fd/" + rootFd));
		const finalParent = io("policy.source", "keep .dsh-guard in place while policy.yaml is read", () => realpathSync("/proc/self/fd/" + dirFd));
		const finalFile = io("policy.source", "keep policy.yaml in place while it is read", () => realpathSync("/proc/self/fd/" + fileFd));
		if (finalRoot !== workspace || finalParent !== control || finalFile !== source) fail("policy.source", "keep the workspace, .dsh-guard, and policy.yaml in place while reading");
		const bytes = buffer.subarray(0, length);
		let text;
		try {
			text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
		} catch {
			return fail("policy.source", "encode policy.yaml as valid UTF-8");
		}
		const digest = createHash("sha256").update(bytes).digest("hex");
		return {
			rootId,
			sourceId: `p:${parent.dev}:${parent.ino}:${parent.ctimeNs}|f:${file.dev}:${file.ino}:${file.ctimeNs}:${file.size}`,
			digest,
			source,
			text
		};
	} finally {
		closeQuietly(fileFd);
		closeQuietly(dirFd);
		closeQuietly(rootFd);
	}
}
function parsePolicy(text) {
	let raw;
	try {
		const doc = parseDocument(text, {
			strict: true,
			uniqueKeys: true,
			version: "1.2",
			prettyErrors: false
		});
		if (doc.errors.length > 0 || doc.warnings.length > 0) fail("policy", "provide one valid YAML mapping without duplicate keys or aliases");
		raw = doc.toJS({
			mapAsMap: true,
			maxAliasCount: 0
		});
	} catch {
		fail("policy", "provide one valid YAML mapping without duplicate keys or aliases");
	}
	if (!(raw instanceof Map)) fail("policy", "provide one valid YAML mapping without duplicate keys or aliases");
	return raw;
}
function parseRule(value, tool, effect, workspace) {
	const field = `policy.tools.${tool}.${effect}`;
	if (!(value instanceof Map)) fail(field, "use a mapping with allow and deny path lists");
	onlyKeys(value, PATH_KEYS, field, "use only allow, deny, and default: deny");
	if (value.has("default") && value.get("default") !== "deny") fail(`${field}.default`, "use deny; approval is not supported");
	const parsed = { default: "deny" };
	const seen = {
		allow: /* @__PURE__ */ new Set(),
		deny: /* @__PURE__ */ new Set()
	};
	for (const key of ["allow", "deny"]) {
		if (!value.has(key)) continue;
		const input = value.get(key);
		if (!Array.isArray(input)) fail(`${field}.${key}`, "provide a list of workspace paths");
		const list = input;
		const paths = [];
		for (let index = 0; index < list.length; index += 1) {
			const itemField = `${field}.${key}[${index}]`;
			const raw = list[index];
			if (typeof raw !== "string") fail(itemField, "provide a workspace path string");
			const canonical = io(itemField, "use a canonical workspace path", () => canonicalPath(raw, workspace));
			if (!coversPath(workspace, canonical)) fail(itemField, "use a path inside the bound workspace");
			if (seen[key].has(canonical)) fail(itemField, "remove duplicate paths from this list");
			seen[key].add(canonical);
			paths.push(canonical);
		}
		parsed[key] = paths;
	}
	for (const path of seen.allow) if (seen.deny.has(path)) fail(`${field}.deny`, "do not list one path as both allow and deny");
	return parsed;
}
function rulesFor(value, tool, capability, workspace) {
	const field = `policy.tools.${tool}`;
	if (!(value instanceof Map)) fail(field, "use a mapping of read, write, and web rules");
	onlyKeys(value, TOOL_KEYS, field, "use only read, write, and web; execution is derived from launch tools");
	const rules = {};
	for (const effect of ["read", "write"]) {
		if (!capability.effects.includes(effect)) {
			if (value.has(effect)) fail(`${field}.${effect}`, "use only effects declared by the registered capability");
			continue;
		}
		rules[effect] = value.has(effect) ? parseRule(value.get(effect), tool, effect, workspace) : DENY_PATHS;
	}
	if (value.has("web") && !capability.effects.includes("web")) fail(`${field}.web`, "use web only on a registered web capability");
	if (capability.effects.includes("web")) {
		const web = value.get("web");
		if (value.has("web") && web !== "allow" && web !== "deny") fail(`${field}.web`, "use allow or deny; approval is not supported");
		rules.web = web === "allow" ? "allow" : "deny";
	}
	if (capability.effects.includes("execute")) rules.execute = LAUNCH_TOOLS.has(tool) ? "allow" : "deny";
	return rules;
}
function hardFor(capability) {
	const hard = {};
	if (capability.effects.includes("read")) hard.read = PROTECTED;
	if (capability.effects.includes("write")) hard.write = PROTECTED;
	if (capability.effects.includes("execute")) hard.execute = "allow";
	if (capability.effects.includes("web")) hard.web = "allow";
	return hard;
}
function registryByName(registry) {
	if (!Array.isArray(registry)) fail("registry", "provide the verified capability registry");
	const byName = /* @__PURE__ */ new Map();
	for (const capability of registry) {
		const name = capability?.key?.name;
		if (typeof name !== "string" || name.length === 0) fail("registry", "provide verified capabilities with nonempty names");
		const current = byName.get(name);
		if (current) current.push(capability);
		else byName.set(name, [capability]);
	}
	return byName;
}
function within(parent, child) {
	return child === parent || child.startsWith(parent === "/" ? "/" : parent + "/");
}
function strictlyWithin(parent, child) {
	return child !== parent && within(parent, child);
}
function assertRepresentable(backend, snapshot, selected) {
	for (const tool of snapshot.tools) {
		if (tool.capability.executor !== "process" && tool.capability.executor !== "terminal") continue;
		const entry = selected.find((item) => item.capability.key.source === tool.capability.key.source && item.capability.key.owner === tool.capability.key.owner && item.capability.key.name === tool.capability.key.name);
		const name = entry?.name ?? tool.capability.key.name;
		if (backend === "landlock") {
			for (const effect of ["read", "write"]) for (const region of tool[effect]) {
				if (region.except.length === 0) continue;
				const denied = entry?.rules[effect]?.deny ?? [];
				fail(`policy.tools.${name}.${effect}` + (region.except.some((path) => denied.includes(path)) ? ".deny" : ".allow"), `landlock cannot exclude ${[...new Set(region.except)].join(", ")} from ${region.root}; narrow the allow list to a data subdirectory or set sandboxBackend to bwrap`);
			}
			continue;
		}
		const hidden = [...new Set(tool.read.flatMap((region) => region.except))];
		const readonly = [...new Set(tool.write.flatMap((region) => region.except))].filter((path) => !hidden.includes(path));
		const hiddenMaskFor = (root) => hidden.find((mask) => strictlyWithin(mask, root));
		const readonlyMaskFor = (root) => readonly.find((mask) => strictlyWithin(mask, root));
		for (const region of tool.read) {
			const mask = hiddenMaskFor(region.root);
			if (mask !== void 0) fail(`policy.tools.${name}.read`, `bwrap cannot grant read inside excluded ${mask}; move the read grant outside it or remove the exclusion`);
		}
		for (const region of tool.write) {
			const mask = hiddenMaskFor(region.root) ?? readonlyMaskFor(region.root);
			if (mask !== void 0) fail(`policy.tools.${name}.write`, `bwrap cannot grant write inside excluded ${mask}; move the write grant outside it or remove the exclusion`);
		}
		const exposes = (region, target) => within(region.root, target) && !region.except.some((path) => within(path, target));
		for (const mask of hidden) {
			for (const region of tool.read) if (exposes(region, mask)) fail(`policy.tools.${name}.read`, `bwrap read exclusion ${mask} is undone by a wider read grant ${region.root}; remove the overlapping read allow or narrow it`);
			for (const region of tool.write) if (exposes(region, mask)) fail(`policy.tools.${name}.write`, `bwrap cannot grant write under read-excluded ${mask} at ${region.root}; move the write grant outside the exclusion`);
		}
		for (const mask of readonly) for (const region of tool.write) if (exposes(region, mask)) fail(`policy.tools.${name}.write`, `bwrap write exclusion ${mask} is undone by a wider write grant ${region.root}; remove the overlapping write allow or narrow it`);
	}
}
function readConfig(context, registry) {
	const frozenContext = freezeContext(context);
	const workspace = frozenContext.workspace;
	const source = readSource(workspace);
	const doc = parsePolicy(source.text);
	onlyKeys(doc, TOP_KEYS, "policy", "use only version, sandboxBackend, and tools");
	if (doc.get("version") !== 1) fail("policy.version", "set version to the integer 1");
	let backend = "landlock";
	if (doc.has("sandboxBackend")) {
		const value = doc.get("sandboxBackend");
		if (value !== "landlock" && value !== "bwrap") fail("policy.sandboxBackend", "use landlock or bwrap");
		backend = value;
	}
	const rawTools = doc.get("tools");
	if (!(rawTools instanceof Map)) fail("policy.tools", "provide a tools mapping of registered tool names");
	const byName = registryByName(registry);
	const selected = [];
	for (const [rawName, rawRules] of rawTools) {
		if (typeof rawName !== "string" || rawName.length === 0) fail("policy.tools", "use nonempty registered tool names as keys");
		const matches = byName.get(rawName);
		const capability = matches?.length === 1 ? matches[0] : void 0;
		if (!capability) fail("policy.tools", "select each tool by its exact unambiguous registered name");
		selected.push({
			name: rawName,
			capability,
			rules: rulesFor(rawRules, rawName, capability, workspace)
		});
	}
	selected.sort((left, right) => compareText(left.name, right.name));
	const names = selected.map((item) => item.name);
	const tools = selected.map((item) => ({
		key: item.capability.key,
		hard: [{
			source: "guard-protection",
			rules: hardFor(item.capability)
		}],
		template: item.rules
	}));
	const compiled = compilePolicy({
		context: frozenContext,
		backend,
		capabilities: selected.map((item) => item.capability),
		tools
	});
	if (!compiled.ok) fail("policy", "use only supported effects and valid static rules for registered tools");
	assertRepresentable(backend, compiled.value, selected);
	return Object.freeze({
		context: frozenContext,
		rootId: source.rootId,
		sourceId: source.sourceId,
		digest: source.digest,
		snapshot: compiled.value,
		source: source.source,
		tools: Object.freeze([...names])
	});
}
//#endregion
//#region packages/session-guard/src/preview.ts
const cmp = (left, right) => left < right ? -1 : left > right ? 1 : 0;
function regions(list) {
	return list.map((item) => [item.root, [...new Set(item.except)].toSorted()]).toSorted((left, right) => cmp(left[0], right[0]) || cmp(left[1].join("\0"), right[1].join("\0")));
}
const sorted = (values) => values ? [...values].toSorted(cmp) : [];
const listed = (values) => {
	const value = sorted(values);
	return value.length > 0 ? value.join("、") : "无";
};
const regionText = ([root, except]) => except.length > 0 ? `${root}（排除 ${except.join("、")}）` : root;
const regionsText = (label, list) => list.length > 0 ? `${label}：${list.map(regionText).join("；")}` : `${label}：拒绝`;
const verdictText = (verdict) => verdict === "allow" ? "允许" : verdict === "ask" ? "拒绝（不支持审批）" : "拒绝";
function effective(config, tool, effect) {
	if (!tool.capability.effects.includes(effect)) return null;
	return decide(config.snapshot, {
		context: config.context,
		key: tool.capability.key,
		effects: [{ effect }]
	}).verdict;
}
function resolve$1(config) {
	const byName = /* @__PURE__ */ new Map();
	for (const tool of config.snapshot.tools) byName.set(tool.capability.key.name, tool);
	const result = [];
	for (const name of [...new Set(config.tools)].toSorted(cmp)) {
		const tool = byName.get(name);
		if (!tool) continue;
		const read = regions(tool.read);
		const write = regions(tool.write);
		result.push(Object.freeze({
			name,
			tool,
			read,
			write,
			execute: effective(config, tool, "execute"),
			web: effective(config, tool, "web")
		}));
	}
	return result;
}
function assertAvailable(config, availability) {
	const launchTools = config.snapshot.tools.filter((tool) => tool.capability.executor === "process" || tool.capability.executor === "terminal").map((tool) => tool.capability.key.name).toSorted(cmp);
	if (launchTools.length === 0) return;
	if (!availability.bwrap) throw new Error(`field policy.tools.${launchTools[0]}: managed process tools (${launchTools.join(", ")}) require an available bwrap executable (/usr/bin/bwrap); install bwrap or remove the process tools`);
}
function previewConfig(config, availability) {
	if (availability !== void 0) assertAvailable(config, availability);
	const tools = resolve$1(config);
	const guardDir = config.source.endsWith("/policy.yaml") ? config.source.slice(0, -12) : config.source;
	const permissions = tools.map(({ name, tool, read, write, execute, web }) => {
		const parts = [];
		if (tool.capability.effects.includes("read")) parts.push(regionsText("读取", read));
		if (tool.capability.effects.includes("write")) parts.push(regionsText("写入", write));
		if (execute !== null) parts.push(`执行：${verdictText(execute)}`);
		if (web !== null) parts.push(`Web：${verdictText(web)}`);
		return `- ${name}：${parts.length > 0 ? parts.join("；") : "全部效果：拒绝"}`;
	});
	const dependencies = tools.filter(({ tool }) => tool.capability.executor === "process" || tool.capability.executor === "terminal").map(({ name, tool, execute }) => {
		const runtime = tool.capability.runtime;
		return `- ${name}：执行器 ${tool.capability.executor}；服务 ${tool.capability.service}；运行文件读取：${listed(runtime?.read)}；运行文件写入：${listed(runtime?.write)}；执行：${verdictText(execute)}`;
	});
	const lines = [
		"会话守卫配置预览",
		`规则来源：${config.source}`,
		`工作区：${config.context.workspace}`,
		`沙箱后端：${config.snapshot.backend}`,
		`内容摘要（SHA-256）：${config.digest}`,
		`已选工具：${tools.length > 0 ? tools.map((item) => item.name).join("、") : "无"}`,
		"",
		"生效权限",
		...permissions.length > 0 ? permissions : ["- 无"],
		"未列出的工具、未声明的效果以及无能力支持的效果一律拒绝。",
		"",
		"执行依赖",
		...dependencies.length > 0 ? dependencies : ["- 无（未选择可启动进程的工具）"],
		"",
		"限制",
		`- 强制保护：读取与写入 ${guardDir} 及其子树一律拒绝，任何 allow 都不能覆盖。`,
		"- 工作区外读写一律拒绝；普通会话仅支持静态 allow/deny，不支持 ask。",
		"- Web 仅按已选 Web 工具的 allow/deny 生效，不限制其他进程、终端或模型网络。",
		"- 执行权限仅由已选 grep、bash 的实际能力推导；能力缺失或未选择时拒绝。",
		"- 本预览只描述当前配置与依赖，不代替执行层对身份、版本和真实对象的实时核验。"
	];
	const payload = JSON.stringify([
		"dsh-session-guard-preview-v1",
		config.context.workspace,
		config.rootId,
		config.source,
		config.sourceId,
		config.digest,
		config.snapshot.backend,
		guardDir,
		tools.map(({ name, tool, read, write, execute, web }) => [
			name,
			tool.capability.key.source,
			tool.capability.key.owner,
			tool.capability.key.name,
			tool.capability.service,
			tool.capability.executor,
			[...tool.capability.effects].toSorted(cmp),
			tool.capability.runtime ? [sorted(tool.capability.runtime.read), sorted(tool.capability.runtime.write)] : null,
			read,
			write,
			execute,
			web
		])
	]);
	const digest = createHash("sha256").update(payload ?? "").digest("hex");
	return Object.freeze({
		text: lines.join("\n"),
		digest
	});
}
//#endregion
//#region packages/session-guard/src/trust.ts
function createGuardTrust(home, read, stop, userId, sandbox) {
	const store = createTrustStore(home, userId);
	const maxAgeMs = 3e5;
	let active;
	let pending;
	let closed = false;
	let busy = false;
	let failure;
	const poison = (error) => {
		failure = Object.freeze({ error });
		throw error;
	};
	const stopActive = () => {
		const running = active;
		active = void 0;
		pending = void 0;
		if (running !== void 0) try {
			stop();
		} catch (error) {
			poison(error);
		}
	};
	const suspend = (error) => {
		stopActive();
		throw error;
	};
	const same = (left, right) => Object.keys(left).every((key) => left[key] === right[key]);
	const fresh = () => {
		const config = read();
		if (!config?.context?.subject || config.context.subject.product !== "guard") throw new Error("guard trust requires a guard session");
		const { context } = config, subject = context.subject;
		const preview = previewConfig(config, sandbox?.());
		const binding = Object.freeze({
			user: userId,
			workspace: context.workspace,
			rootId: config.rootId,
			sourceId: config.sourceId,
			source: config.source,
			host: subject.host,
			session: subject.session,
			generation: subject.generation,
			revision: context.revision,
			configDigest: config.digest,
			previewDigest: preview.digest
		});
		return Object.freeze({
			config,
			preview,
			binding
		});
	};
	const beginNow = () => {
		pending = void 0;
		let next;
		try {
			next = fresh();
		} catch (error) {
			if (active !== void 0) return suspend(error);
			throw error;
		}
		let state;
		try {
			state = store.inspect(next.config, next.binding.previewDigest);
		} catch (error) {
			if (active !== void 0) return suspend(error);
			throw error;
		}
		if (state.trusted) {
			if (active !== void 0 && same(active.binding, next.binding) && active.revision === state.revision) return void 0;
			stopActive();
			active = Object.freeze({
				config: next.config,
				binding: next.binding,
				revision: state.revision
			});
			return;
		}
		if (active !== void 0) stopActive();
		const challenge = Object.freeze({
			token: randomBytes(32).toString("hex"),
			preview: next.preview.text,
			digest: next.preview.digest,
			expires: Date.now() + maxAgeMs
		});
		pending = Object.freeze({
			challenge,
			binding: next.binding,
			revision: state.revision
		});
		return challenge;
	};
	const confirmNow = (challenge) => {
		const entry = pending;
		if (entry === void 0 || entry.challenge !== challenge) throw new Error("guard confirmation challenge is invalid or already used");
		pending = void 0;
		if (Date.now() >= challenge.expires) throw new Error("guard confirmation challenge has expired");
		const next = fresh();
		if (!same(entry.binding, next.binding)) throw new Error("guard configuration or effective preview changed; begin a new confirmation");
		const revision = store.approve(next.config, next.binding.previewDigest, entry.revision);
		if (!Number.isSafeInteger(revision) || revision !== entry.revision + 1) throw new Error("trust store did not apply the expected revision");
		active = Object.freeze({
			config: next.config,
			binding: next.binding,
			revision
		});
	};
	const cancelNow = () => {
		stopActive();
	};
	const currentNow = () => {
		const running = active;
		if (running === void 0) throw new Error("guard session is not active; begin an explicit reload");
		let next;
		try {
			next = fresh();
		} catch (error) {
			return suspend(error);
		}
		if (!same(running.binding, next.binding)) return suspend(/* @__PURE__ */ new Error("guard session identity or configuration changed; reload required"));
		let state;
		try {
			state = store.inspect(next.config, next.binding.previewDigest);
		} catch (error) {
			return suspend(error);
		}
		if (!state.trusted) return suspend(/* @__PURE__ */ new Error("guard configuration is no longer trusted; reload required"));
		if (state.revision !== running.revision) return suspend(/* @__PURE__ */ new Error("guard trust revision changed; reload required"));
		return running.config;
	};
	const closeNow = () => {
		if (closed) return;
		const running = active;
		active = void 0;
		pending = void 0;
		closed = true;
		try {
			if (running !== void 0) stop();
		} catch (error) {
			poison(error);
		} finally {
			store.close();
		}
	};
	const run = (action, closing = false) => {
		if (failure !== void 0) throw failure.error;
		if (busy) throw new Error("guard trust operation is in progress");
		if (closed && !closing) throw new Error("guard trust session is closed");
		busy = true;
		try {
			return action();
		} finally {
			busy = false;
		}
	};
	return Object.freeze({
		begin: () => run(beginNow),
		confirm: (challenge) => run(() => confirmNow(challenge)),
		cancel: () => run(cancelNow),
		current: () => run(currentNow),
		bind(call) {
			const lease = run(() => {
				currentNow();
				return active;
			});
			return (...args) => {
				if (!lease || active !== lease) throw new Error("guard activation has expired");
				run(currentNow);
				return call(...args);
			};
		},
		close: () => run(closeNow, true)
	});
}
const dbDirName = "dsh-session-guard";
const dbFileName = "trust.sqlite";
const dbPreset = "dsh-session-guard";
const dbSchemaVersion = 1;
const dbApplicationId = 1146308657;
const dbMaxText = 4096;
const dbSchemaSql = `CREATE TABLE db_guard_trust (user_id TEXT NOT NULL CHECK(length(user_id) > 0), root_id TEXT NOT NULL CHECK(length(root_id) > 0), preset TEXT NOT NULL CHECK(preset = 'dsh-session-guard'), revision INTEGER NOT NULL CHECK(revision > 0), source_id TEXT NOT NULL CHECK(length(source_id) > 0), content_digest TEXT NOT NULL CHECK(length(content_digest) > 0), effective_digest TEXT NOT NULL CHECK(length(effective_digest) > 0), confirmed_at INTEGER NOT NULL CHECK(confirmed_at >= 0), PRIMARY KEY(user_id, root_id, preset)) STRICT, WITHOUT ROWID`;
function dbFail(message) {
	throw new Error(message);
}
function dbSanitize(error) {
	if (error instanceof Error && error.message.startsWith("trust store ")) throw error;
	return dbFail("trust store operation failed");
}
function dbErrno(error) {
	if (error === null || typeof error !== "object" || !("code" in error)) return void 0;
	return typeof error.code === "string" ? error.code : void 0;
}
function dbText(value) {
	if (typeof value !== "string" || value.length === 0 || value.length > dbMaxText || /[\u0000-\u001f\u007f]/.test(value)) return dbFail("trust store contains invalid data");
	return value;
}
function dbEuid() {
	if (!process.geteuid) dbFail("trust store requires POSIX ownership");
	return process.geteuid();
}
function dbIsPrivate(info) {
	return Number(info.uid) === dbEuid() && (info.mode & 63n) === 0n;
}
function dbHome(home) {
	let info;
	try {
		info = lstatSync(home, { bigint: true });
	} catch {
		return dbFail("trust store home is unavailable");
	}
	let real;
	try {
		real = realpathSync(home);
	} catch {
		return dbFail("trust store home is unavailable");
	}
	if (!info.isDirectory() || info.isSymbolicLink() || !dbIsPrivate(info) || real !== home) dbFail("trust store home is not private");
}
function dbGuardDirectory(home) {
	const guardDir = join(home, dbDirName);
	let info;
	try {
		info = lstatSync(guardDir, { bigint: true });
	} catch (error) {
		if (dbErrno(error) === "ENOENT") return void 0;
		return dbFail("trust store directory is unavailable");
	}
	let real;
	try {
		real = realpathSync(guardDir);
	} catch {
		return dbFail("trust store directory is unavailable");
	}
	if (!info.isDirectory() || info.isSymbolicLink() || !dbIsPrivate(info) || (info.mode & 4095n) !== 448n || real !== guardDir) dbFail("trust store directory is not private");
	return guardDir;
}
function dbEnsureDirectory(home) {
	const existing = dbGuardDirectory(home);
	if (existing !== void 0) return existing;
	const guardDir = join(home, dbDirName);
	try {
		mkdirSync(guardDir, { mode: 448 });
	} catch (error) {
		if (dbErrno(error) !== "EEXIST") dbFail("trust store directory cannot be created");
	}
	if (dbGuardDirectory(home) === void 0) dbFail("trust store directory is unavailable");
	return guardDir;
}
function dbRejectSidecars(path) {
	for (const suffix of [
		"-wal",
		"-shm",
		"-journal"
	]) try {
		lstatSync(path + suffix);
		dbFail("trust store uses unsupported sidecar storage");
	} catch (error) {
		if (dbErrno(error) !== "ENOENT") dbSanitize(error);
	}
}
function dbDatabaseStamp(path) {
	let info;
	try {
		info = lstatSync(path, { bigint: true });
	} catch (error) {
		if (dbErrno(error) === "ENOENT") return void 0;
		return dbFail("trust store file is unavailable");
	}
	let real;
	try {
		real = realpathSync(path);
	} catch {
		return dbFail("trust store file is unavailable");
	}
	if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n || !dbIsPrivate(info) || (info.mode & 4095n) !== 384n || real !== path) dbFail("trust store file is not private");
	return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}
function dbJournalMode(database) {
	const row = database.prepare("PRAGMA journal_mode").get();
	if (typeof row?.journal_mode !== "string" || row.journal_mode.toLowerCase() !== "delete") dbFail("trust store journal mode is unsupported");
}
function dbValidateDatabase(database) {
	const integrity = database.prepare("PRAGMA integrity_check").all();
	if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") dbFail("trust store is damaged");
	dbJournalMode(database);
	const version = database.prepare("PRAGMA user_version").get();
	const application = database.prepare("PRAGMA application_id").get();
	if (version?.user_version !== dbSchemaVersion || application?.application_id !== dbApplicationId) dbFail("trust store schema version is unsupported");
	const schema = database.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all();
	const entry = schema[0];
	if (schema.length !== 1 || entry === void 0 || entry.type !== "table" || entry.name !== "db_guard_trust" || entry.tbl_name !== "db_guard_trust" || entry.sql !== dbSchemaSql) dbFail("trust store schema is invalid");
}
function dbIsBlank(database) {
	const count = database.prepare("SELECT count(*) AS count FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get();
	const version = database.prepare("PRAGMA user_version").get();
	const application = database.prepare("PRAGMA application_id").get();
	return count?.count === 0 && version?.user_version === 0 && application?.application_id === 0;
}
function dbInitializeDatabase(database) {
	database.exec(dbSchemaSql);
	database.exec(`PRAGMA application_id = ${dbApplicationId}`);
	database.exec(`PRAGMA user_version = ${dbSchemaVersion}`);
}
function dbReadRecord(database, key) {
	const row = database.prepare("SELECT user_id, root_id, preset, revision, source_id, content_digest, effective_digest, confirmed_at FROM db_guard_trust WHERE user_id = ? AND root_id = ? AND preset = ?").get(key.userId, key.rootId, dbPreset);
	if (row === void 0) return void 0;
	if (row.user_id !== key.userId || row.root_id !== key.rootId || row.preset !== dbPreset || typeof row.revision !== "number" || !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.confirmed_at !== "number" || !Number.isSafeInteger(row.confirmed_at) || row.confirmed_at < 0) dbFail("trust store record is invalid");
	return Object.freeze({
		revision: row.revision,
		sourceId: dbText(row.source_id),
		contentDigest: dbText(row.content_digest),
		effectiveDigest: dbText(row.effective_digest)
	});
}
function dbInspectState(home, key) {
	dbHome(home);
	const guardDir = dbGuardDirectory(home);
	if (guardDir === void 0) return Object.freeze({
		exists: false,
		revision: 0,
		trusted: false
	});
	const path = join(guardDir, dbFileName);
	dbRejectSidecars(path);
	const before = dbDatabaseStamp(path);
	if (before === void 0) return Object.freeze({
		exists: false,
		revision: 0,
		trusted: false
	});
	let database;
	try {
		database = new DatabaseSync(path, { readOnly: true });
		database.exec("PRAGMA busy_timeout = 5000");
		dbValidateDatabase(database);
		const record = dbReadRecord(database, key);
		const revision = record?.revision ?? 0;
		const trusted = record !== void 0 && record.sourceId === key.sourceId && record.contentDigest === key.contentDigest && record.effectiveDigest === key.effectiveDigest;
		return Object.freeze({
			exists: true,
			revision,
			trusted
		});
	} finally {
		if (database !== void 0) database.close();
		if (dbDatabaseStamp(path) !== before) dbFail("trust store changed while inspected");
	}
}
function dbApproveState(home, key, expected) {
	const preview = dbInspectState(home, key);
	if (preview.revision !== expected) dbFail("trust store revision is stale");
	const path = join(dbEnsureDirectory(home), dbFileName);
	dbRejectSidecars(path);
	let database;
	try {
		if (!preview.exists) {
			const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 384);
			closeSync(fd);
		}
		dbDatabaseStamp(path);
		database = new DatabaseSync(path);
		database.exec("PRAGMA busy_timeout = 5000");
		database.exec("PRAGMA trusted_schema = OFF");
		dbDatabaseStamp(path);
		database.exec("BEGIN IMMEDIATE");
		let committed = false;
		try {
			dbJournalMode(database);
			if (!preview.exists && dbIsBlank(database)) dbInitializeDatabase(database);
			dbValidateDatabase(database);
			const record = dbReadRecord(database, key);
			const current = record?.revision ?? 0;
			if (current !== expected) dbFail("trust store revision is stale");
			const next = current + 1;
			if (!Number.isSafeInteger(next)) dbFail("trust store revision is exhausted");
			const now = Date.now();
			if (record === void 0) {
				const result = database.prepare("INSERT INTO db_guard_trust (user_id, root_id, preset, revision, source_id, content_digest, effective_digest, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(key.userId, key.rootId, dbPreset, next, key.sourceId, key.contentDigest, key.effectiveDigest, now);
				if (Number(result.changes) !== 1) dbFail("trust store revision is stale");
			} else {
				const result = database.prepare("UPDATE db_guard_trust SET revision = ?, source_id = ?, content_digest = ?, effective_digest = ?, confirmed_at = ? WHERE user_id = ? AND root_id = ? AND preset = ? AND revision = ?").run(next, key.sourceId, key.contentDigest, key.effectiveDigest, now, key.userId, key.rootId, dbPreset, expected);
				if (Number(result.changes) !== 1) dbFail("trust store revision is stale");
			}
			database.exec("COMMIT");
			committed = true;
			return next;
		} finally {
			if (!committed) try {
				database.exec("ROLLBACK");
			} catch {}
		}
	} finally {
		if (database !== void 0) database.close();
	}
}
function createTrustStore(homeInput, userId) {
	if (typeof homeInput !== "string" || !isAbsolute(homeInput) || homeInput.includes("\0") || homeInput.length > 8192) dbFail("trust store home is invalid");
	const home = resolve(homeInput);
	const ownerId = dbText(userId);
	dbHome(home);
	let closed = false;
	const assertOpen = () => {
		if (closed) dbFail("trust store is closed");
	};
	const makeKey = (config, digest) => {
		if (config === null || typeof config !== "object") dbFail("trust store configuration is invalid");
		const workspace = config.context.workspace;
		if (workspace === home || workspace.startsWith(home + "/") || home.startsWith(workspace + "/")) dbFail("trust store overlaps workspace");
		return Object.freeze({
			userId: ownerId,
			rootId: dbText(config.rootId),
			sourceId: dbText(config.sourceId),
			contentDigest: dbText(config.digest),
			effectiveDigest: dbText(digest)
		});
	};
	return Object.freeze({
		inspect(config, digest) {
			try {
				assertOpen();
				const state = dbInspectState(home, makeKey(config, digest));
				return Object.freeze({
					revision: state.revision,
					trusted: state.trusted
				});
			} catch (error) {
				return dbSanitize(error);
			}
		},
		approve(config, digest, expected) {
			try {
				assertOpen();
				if (!Number.isSafeInteger(expected) || expected < 0) dbFail("trust store revision is invalid");
				return dbApproveState(home, makeKey(config, digest), expected);
			} catch (error) {
				return dbSanitize(error);
			}
		},
		close() {
			closed = true;
		}
	});
}
//#endregion
//#region packages/session-guard/src/index.ts
const SERVICE = "files";
const READ_KEY = Object.freeze({
	source: "native",
	owner: "dsh-agent-team",
	name: "read"
});
const WEB_SEARCH_KEY = Object.freeze({
	source: "dsh-native",
	owner: "dsh.web",
	name: "web_search"
});
const WEB_FETCH_KEY = Object.freeze({
	source: "dsh-native",
	owner: "dsh.web",
	name: "web_fetch"
});
const WEB_KEYS = Object.freeze({
	web_search: WEB_SEARCH_KEY,
	web_fetch: WEB_FETCH_KEY
});
const READ_CAPABILITY = Object.freeze({
	key: READ_KEY,
	service: SERVICE,
	executor: "fs",
	effects: Object.freeze(["read"])
});
const WRITE_CAPABILITY = Object.freeze({
	key: {
		...READ_KEY,
		name: "write"
	},
	service: SERVICE,
	executor: "fs",
	effects: Object.freeze(["write"])
});
const EDIT_CAPABILITY = Object.freeze({
	key: {
		...READ_KEY,
		name: "edit"
	},
	service: SERVICE,
	executor: "fs",
	effects: Object.freeze(["read", "write"])
});
const WEB_SEARCH_CAPABILITY = Object.freeze({
	key: WEB_SEARCH_KEY,
	service: "web",
	executor: "web",
	effects: Object.freeze(["web"])
});
const WEB_FETCH_CAPABILITY = Object.freeze({
	key: WEB_FETCH_KEY,
	service: "web",
	executor: "web",
	effects: Object.freeze(["web"])
});
const CAPABILITIES = Object.freeze([
	READ_CAPABILITY,
	WRITE_CAPABILITY,
	EDIT_CAPABILITY,
	WEB_SEARCH_CAPABILITY,
	WEB_FETCH_CAPABILITY
]);
function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function supportedCapability(name, programs) {
	if (name === "bash" || name === "grep" || name === "glob") return programs?.[name]?.capability;
	if (name === "read") return READ_CAPABILITY;
	if (name === "write") return WRITE_CAPABILITY;
	if (name === "edit") return EDIT_CAPABILITY;
	if (name === "web_search") return WEB_SEARCH_CAPABILITY;
	if (name === "web_fetch") return WEB_FETCH_CAPABILITY;
}
function incrementCounter(value, label) {
	if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) throw new Error(`${label} is exhausted`);
	return value + 1;
}
function createGenerationAllocator() {
	let sequence = 0;
	return () => {
		sequence = incrementCounter(sequence, "guard activation generation");
		return sequence;
	};
}
function presetMatches(host, agent, id) {
	return host.agentPresets.presetForSession(agent.session) === id && host.agentPresets.composedPreset(agent.ctx) === id;
}
function workspacePath(host, agent, deps) {
	if (typeof deps.home !== "string" || !deps.home || typeof deps.user !== "string" || !deps.user || typeof deps.hostId !== "string" || !deps.hostId || typeof deps.workspaces !== "function") throw new Error("guard activation identity is invalid");
	const session = agent.session;
	if (typeof session.id !== "string" || !session.id || host.agents.get(session.id) !== agent || typeof session.header.cwd !== "string" || !session.header.cwd) throw new Error("guard session is not registered by the host");
	const roots = deps.workspaces();
	if (!Array.isArray(roots)) throw new Error("authoritative workspaces are unavailable");
	let found;
	for (const root of roots) {
		if (!record(root)) throw new Error("authoritative workspace registry is invalid");
		const path = root.path, ids = root.sessionIds;
		if (typeof path !== "string" || !path || !Array.isArray(ids) || !ids.every((value) => typeof value === "string" && value.length > 0)) throw new Error("authoritative workspace registry is invalid");
		if (!ids.includes(session.id)) continue;
		if (found !== void 0) throw new Error("guard session belongs to more than one workspace");
		found = path;
	}
	if (found === void 0 || session.header.cwd !== found) throw new Error("guard session does not match its authoritative workspace");
	return found;
}
function assertSafeWorkspaceHome(workspace, home) {
	const current = resolve(workspace), store = resolve(home);
	if (current === "/" || store === "/" || current === store || current.startsWith(store + "/") || store.startsWith(current + "/")) throw new Error("trust store overlaps workspace");
}
function sameCapability(actual, expected) {
	return actual.key.source === expected.key.source && actual.key.owner === expected.key.owner && actual.key.name === expected.key.name && actual.service === expected.service && actual.executor === expected.executor && actual.effects.length === expected.effects.length && actual.effects.every((effect) => expected.effects.includes(effect));
}
function assertSupported(config, programs) {
	if (!Array.isArray(config.tools) || config.tools.length !== config.snapshot.tools.length) throw new Error("registered tools do not match the policy");
	const names = /* @__PURE__ */ new Set();
	for (const name of config.tools) {
		if (typeof name !== "string" || names.has(name)) throw new Error("registered tools do not match the policy");
		names.add(name);
		const expected = supportedCapability(name, programs);
		const tool = config.snapshot.tools.find((entry) => entry.capability.key.name === name);
		if (!expected || !tool || !sameCapability(tool.capability, expected)) throw new Error("registered tools do not match the policy");
	}
}
function configIdentity(config) {
	const subject = config.context.subject;
	const identity = JSON.stringify([
		subject.host,
		subject.session,
		subject.product,
		config.context.workspace,
		config.rootId,
		config.sourceId,
		config.digest,
		config.tools
	]);
	if (identity === void 0) throw new Error("guard configuration identity is invalid");
	return identity;
}
function readAuthoritative(host, agent, id, deps, generation, revision) {
	const workspace = workspacePath(host, agent, deps);
	assertSafeWorkspaceHome(workspace, deps.home);
	if (!presetMatches(host, agent, id)) throw new Error("guard preset is not composed for this session");
	const subject = Object.freeze({
		host: deps.hostId,
		session: agent.session.id,
		generation,
		product: "guard"
	});
	const context = Object.freeze({
		workspace,
		revision,
		subject
	});
	const configured = [...CAPABILITIES];
	if (deps.programs?.glob) configured.push(deps.programs.glob.capability);
	if (deps.programs?.grep) configured.push(deps.programs.grep.capability);
	if (deps.programs?.bash) configured.push(deps.programs.bash.capability);
	const config = readConfig(context, configured);
	assertSupported(config, deps.programs);
	return config;
}
function makeEntry(host, agent, registration, deps, nextGeneration) {
	let closed = false, epoch = 0, acquired = false;
	let confirmed;
	let observed;
	assertSafeWorkspaceHome(workspacePath(host, agent, deps), deps.home);
	const generation = nextGeneration();
	const authoritative = () => {
		const base = observed;
		const probe = readAuthoritative(host, agent, registration.id, deps, base?.generation ?? generation, base?.revision ?? 1);
		const identity = configIdentity(probe);
		if (base === void 0) {
			observed = Object.freeze({
				identity,
				generation,
				revision: 1
			});
			return probe;
		}
		if (base.identity === identity) return probe;
		const revision = incrementCounter(base.revision, "guard policy revision");
		const fresh = readAuthoritative(host, agent, registration.id, deps, base.generation, revision);
		observed = Object.freeze({
			identity: configIdentity(fresh),
			generation: base.generation,
			revision
		});
		return fresh;
	};
	const detach = () => {
		epoch += 1;
		confirmed = void 0;
		if (!acquired) return;
		acquired = false;
		registration.revoke(agent);
	};
	const trust = createGuardTrust(deps.home, authoritative, detach, deps.user, deps.sandbox ?? sandboxAvailability);
	const current = (requireOwnership = true) => {
		if (closed) return false;
		try {
			if (trust.current() !== confirmed) return false;
			return acquired && (!requireOwnership || registration.owns(agent));
		} catch {
			return false;
		}
	};
	const acquire = (config) => {
		detach();
		const token = ++epoch;
		confirmed = config;
		const binding = Object.freeze({
			context: config.context,
			snapshot: config.snapshot,
			key: READ_KEY,
			service: SERVICE,
			web: WEB_KEYS,
			current: () => token === epoch && acquired && current(false)
		});
		let resolved = false;
		acquired = true;
		try {
			registration.attach(agent, (requested) => {
				if (requested !== agent || token !== epoch || confirmed !== config) throw new Error("guard binding request is stale");
				resolved = true;
				return binding;
			});
			if (!resolved || token !== epoch || !acquired || confirmed !== config) throw new Error("guard registration did not bind the composed scope");
		} catch (error) {
			if (epoch === token) {
				epoch += 1;
				acquired = false;
				confirmed = void 0;
				try {
					registration.revoke(agent);
				} catch {}
			}
			throw error;
		}
	};
	const settle = () => {
		const config = trust.current();
		if (confirmed !== config || !acquired || !registration.owns(agent)) acquire(config);
	};
	const abort = () => {
		try {
			trust.cancel();
		} catch {}
		try {
			detach();
		} catch {}
	};
	const begin = () => {
		if (closed) throw new Error("guard activation is closed");
		try {
			const challenge = trust.begin();
			if (challenge !== void 0) {
				detach();
				return challenge;
			}
			settle();
			return;
		} catch (error) {
			abort();
			throw error;
		}
	};
	const accept = (challenge) => {
		if (closed) throw new Error("guard activation is closed");
		try {
			trust.confirm(challenge);
			settle();
		} catch (error) {
			abort();
			throw error;
		}
	};
	const cancel = () => {
		if (closed) return;
		try {
			trust.cancel();
		} finally {
			detach();
		}
	};
	const close = () => {
		if (closed) return;
		closed = true;
		try {
			trust.close();
		} finally {
			detach();
		}
	};
	const ready = async () => {
		const token = epoch;
		try {
			await registration.ready?.(agent);
			if (epoch !== token || !current()) throw new Error("guard binding unavailable");
		} catch (error) {
			if (token === epoch) detach();
			throw error;
		}
	};
	return Object.freeze({
		begin,
		accept,
		cancel,
		close,
		reload: begin,
		ready,
		current: () => current(true)
	});
}
function createGuardActivation(host, agent, registration, deps) {
	return makeEntry(host, agent, registration, deps, createGenerationAllocator());
}
function managedRegistration(value) {
	const candidate = value;
	if (!record(candidate) || typeof candidate.id !== "string" || !candidate.id || [
		"setup",
		"attach",
		"revoke",
		"owns",
		"dispose"
	].some((key) => typeof candidate[key] !== "function")) throw new Error("registration does not implement the managed guard interface");
	return candidate;
}
async function activateGuard(host, deps, existing) {
	const raw = existing ?? await registerPreset(host, "guard", authorizeWeb, deps.programs);
	let registration;
	try {
		registration = managedRegistration(raw);
	} catch (error) {
		try {
			await raw.dispose();
		} catch {}
		throw error;
	}
	const entries = /* @__PURE__ */ new Map(), releases = [];
	const nextGeneration = createGenerationAllocator();
	let open = true, closing;
	const retire = (sessionId) => {
		const entry = entries.get(sessionId);
		if (!entry) return;
		entries.delete(sessionId);
		entry.activation.close();
	};
	const ensure = (sessionId) => {
		if (typeof sessionId !== "string" || !sessionId) throw new Error("guard session id is invalid");
		const agent = host.agents.get(sessionId);
		if (!agent || agent.session.id !== sessionId) throw new Error("guard session is not registered by the host");
		const existingEntry = entries.get(sessionId);
		let matches = false;
		try {
			matches = presetMatches(host, agent, registration.id);
		} catch {
			matches = false;
		}
		if (existingEntry?.agent === agent && matches) return existingEntry.activation;
		if (existingEntry) retire(sessionId);
		if (!matches) throw new Error("guard preset is not composed for this session");
		const activation = makeEntry(host, agent, registration, deps, nextGeneration);
		entries.set(sessionId, Object.freeze({
			agent,
			activation
		}));
		return activation;
	};
	function checkWorkspace(id) {
		const selected = ensure(id);
		const root = entries.get(id)?.agent.session.header.cwd;
		for (const { activation, agent } of entries.values()) if (activation !== selected && agent.session.header.cwd === root) activation.current();
		return selected;
	}
	const node = (sessionId) => {
		if (typeof sessionId !== "string" || !sessionId) throw new Error("guard session id is invalid");
		const agent = host.agents.get(sessionId), entry = entries.get(sessionId);
		if (!agent || !entry || entry.agent !== agent) throw new Error("guard session is not an active selection");
		return entry;
	};
	const requireOpen = () => {
		if (!open) throw new Error("guard activation is closed");
	};
	const close = () => {
		if (closing) return closing;
		open = false;
		closing = (async () => {
			const errors = [];
			for (const sessionId of [...entries.keys()]) try {
				retire(sessionId);
			} catch (error) {
				errors.push(error);
			}
			for (const release of releases.splice(0).reverse()) try {
				await release();
			} catch (error) {
				errors.push(error);
			}
			try {
				await registration.dispose();
			} catch (error) {
				errors.push(error);
			}
			if (errors.length > 0) throw errors[0];
		})();
		return closing;
	};
	try {
		releases.push(host.on("agent-preset/selected", (sessionId, selection) => {
			if (!open || typeof sessionId !== "string" || !sessionId) return;
			if (selection !== registration.id) {
				retire(sessionId);
				return;
			}
			const entry = entries.get(sessionId), agent = host.agents.get(sessionId);
			if (entry && (!agent || entry.agent !== agent)) retire(sessionId);
		}));
		releases.push(host.on("dispose", () => close()));
	} catch (error) {
		await close().catch(() => void 0);
		throw error;
	}
	return Object.freeze({
		id: registration.id,
		setup: registration.setup,
		attach: registration.attach,
		revoke(agent) {
			if (entries.get(agent.session.id)?.agent === agent) retire(agent.session.id);
			else registration.revoke(agent);
		},
		dispose: close,
		async retire(agent) {
			if (entries.get(agent.session.id)?.agent === agent) retire(agent.session.id);
			await registration.retire(agent);
		},
		async ready(agent) {
			requireOpen();
			const entry = entries.get(agent.session.id);
			if (!entry) return registration.ready?.(agent);
			if (entry.agent !== agent) throw new Error("guard agent changed");
			return entry.activation.ready();
		},
		owns(agent) {
			if (!open) return false;
			try {
				const entry = entries.get(agent.session.id);
				return entry?.agent === agent ? entry.activation.current() : registration.owns(agent);
			} catch {
				return false;
			}
		},
		begin(sessionId) {
			requireOpen();
			return checkWorkspace(sessionId).begin();
		},
		accept(sessionId, challenge) {
			requireOpen();
			node(sessionId).activation.accept(challenge);
		},
		cancel(sessionId) {
			requireOpen();
			node(sessionId).activation.cancel();
		},
		reload(sessionId) {
			requireOpen();
			return checkWorkspace(sessionId).reload();
		},
		close
	});
}
const inject = [
	"loader",
	"fs",
	"agentPresets",
	"agents",
	"tools",
	"workspaceRegistry",
	"webServer",
	"deviceHub",
	"web"
];
const active = /* @__PURE__ */ new WeakMap();
function registerManaged(ctx) {
	return registerPreset(ctx, "guard");
}
function apply(ctx) {
	if (active.has(ctx)) throw new Error("plugin already active on this context");
	const incarnation = Symbol();
	active.set(ctx, incarnation);
	let activation;
	const release = () => {
		if (active.get(ctx) === incarnation) active.delete(ctx);
		return activation?.close();
	};
	try {
		if (!("effect" in ctx)) {
			ctx.on("dispose", release);
			return;
		}
		if (typeof ctx.effect !== "function") throw new Error("lifecycle effect unavailable");
		ctx.effect(() => release);
	} catch (error) {
		release();
		throw error;
	}
	return start(ctx).catch(async (error) => {
		await release();
		throw error;
	});
	async function start(host) {
		const { resolveDshHome } = await import("@deepseek-ai/dsh-home-paths");
		if (active.get(ctx) !== incarnation) return;
		const home = resolveDshHome();
		const uid = process.geteuid?.();
		if (typeof home !== "string" || !home || uid === void 0 || !host.workspaceRegistry) throw new Error("DSH Home, user or workspace registry unavailable");
		const registry = host.workspaceRegistry;
		const programs = await preparePrograms(home);
		if (active.get(ctx) !== incarnation) return;
		activation = await activateGuard(host, {
			...programs ? { programs } : {},
			home,
			user: String(uid),
			hostId: randomUUID(),
			workspaces: () => registry.list()
		});
		if (active.get(ctx) !== incarnation) {
			await activation.close();
			return;
		}
		registerGuardRoutes(host, activation);
	}
}
function guardClient(load) {
	const { createElement: h, useEffect, useRef, useState } = load("react");
	const POLICY_PATH = ".dsh-guard/policy.yaml";
	const POLICY_TEMPLATE = [
		"version: 1",
		"tools:",
		"  read:",
		"    read:",
		"      allow: [src]",
		"      default: deny"
	].join("\n");
	let sequence = 0;
	function isRecord(value) {
		return typeof value === "object" && value !== null && !Array.isArray(value);
	}
	function parseStatus(value, id) {
		if (!isRecord(value) || value.id !== id) return null;
		const state = value.state;
		if (state !== "hidden" && state !== "paused" && state !== "trusted" && state !== "needs-review" && state !== "changed") return null;
		return {
			state,
			id,
			...typeof value.reason === "string" && value.reason ? { reason: value.reason } : {}
		};
	}
	function parsePreview(value, id) {
		if (!isRecord(value) || value.id !== id) return null;
		const outcome = value.outcome;
		if (outcome === "trusted" || outcome === "unavailable") return {
			id,
			outcome,
			...typeof value.reason === "string" && value.reason ? { reason: value.reason } : {}
		};
		if (outcome !== "preview") return null;
		const challenge = value.challenge;
		if (typeof challenge !== "string" || !challenge) return null;
		const rawAction = value.action;
		if (rawAction !== void 0 && rawAction !== "enable" && rawAction !== "reload") return null;
		const previous = typeof value.previous === "string" && value.previous ? value.previous : void 0;
		return {
			id,
			outcome,
			challenge,
			previous,
			action: rawAction === "enable" || rawAction === "reload" ? rawAction : previous ? "reload" : "enable",
			digest: typeof value.digest === "string" && value.digest ? value.digest : void 0,
			preview: typeof value.preview === "string" ? value.preview : void 0,
			expires: typeof value.expires === "number" && Number.isFinite(value.expires) ? value.expires : void 0
		};
	}
	function parseCommit(value) {
		const outcome = isRecord(value) ? value.outcome : void 0;
		if (outcome !== "enabled" && outcome !== "reloaded" && outcome !== "cancelled" && outcome !== "changed" && outcome !== "expired" && outcome !== "invalid") return null;
		return {
			outcome,
			...isRecord(value) && typeof value.reason === "string" && value.reason ? { reason: value.reason } : {}
		};
	}
	async function request(path, fields, signal) {
		const body = new URLSearchParams();
		for (const [name, value] of fields) body.append(name, value);
		const response = await fetch(path, {
			method: "POST",
			credentials: "same-origin",
			cache: "no-store",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body,
			signal
		});
		if (!response.ok) throw new Error("request failed");
		return response.json();
	}
	const border = "1px solid rgba(127,127,127,.28)", mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
	const box = {
		font: "inherit",
		fontSize: "12px",
		lineHeight: 1.45,
		color: "inherit",
		minWidth: 0,
		maxWidth: "100%",
		boxSizing: "border-box"
	};
	const css = {
		section: {
			...box,
			display: "flex",
			flexWrap: "wrap",
			alignItems: "center",
			gap: "6px 8px",
			padding: "6px 8px",
			border,
			borderRadius: "6px",
			background: "transparent"
		},
		title: {
			fontWeight: 500,
			minWidth: 0
		},
		muted: {
			opacity: .68,
			minWidth: 0,
			overflowWrap: "anywhere"
		},
		button: {
			...box,
			minHeight: "26px",
			padding: "3px 8px",
			color: "inherit",
			background: "transparent",
			border,
			borderRadius: "5px",
			cursor: "pointer",
			outlineOffset: "2px"
		},
		notice: {
			...box,
			flex: "1 0 100%",
			opacity: .8,
			overflowWrap: "anywhere"
		},
		panel: {
			...box,
			flex: "1 0 100%",
			display: "flex",
			flexDirection: "column",
			gap: "6px",
			minWidth: 0
		},
		pre: {
			...box,
			margin: 0,
			padding: "8px",
			maxHeight: "min(42vh, 20rem)",
			overflow: "auto",
			whiteSpace: "pre-wrap",
			overflowWrap: "anywhere",
			wordBreak: "break-word",
			fontFamily: mono,
			fontSize: "11.5px",
			lineHeight: 1.5,
			border,
			borderRadius: "5px",
			background: "transparent"
		},
		mono: {
			...box,
			fontFamily: mono,
			fontSize: "11px",
			opacity: .68,
			overflowWrap: "anywhere"
		},
		guide: {
			...box,
			flex: "1 0 100%",
			display: "flex",
			flexDirection: "column",
			gap: "4px",
			minWidth: 0,
			padding: "8px",
			border,
			borderRadius: "5px",
			overflowWrap: "anywhere"
		},
		guideTitle: {
			...box,
			fontWeight: 500,
			minWidth: 0
		},
		guideText: {
			...box,
			margin: 0,
			opacity: .82,
			lineHeight: 1.5,
			overflowWrap: "anywhere"
		},
		guidePath: {
			...box,
			fontFamily: mono,
			fontSize: "11.5px",
			padding: "0 3px",
			border,
			borderRadius: "3px"
		},
		templateNote: {
			...box,
			opacity: .68,
			overflowWrap: "anywhere"
		},
		actions: {
			display: "flex",
			flexWrap: "wrap",
			gap: "6px",
			alignItems: "center"
		},
		hidden: { display: "none" }
	};
	function Panel({ sessionId }) {
		const id = typeof sessionId === "string" ? sessionId : "";
		const t = String(document.documentElement.lang || navigator.language || "").trim().toLowerCase().startsWith("zh") ? {
			title: "会话权限",
			review: "查看权限",
			change: "更改权限",
			reviewing: "正在查看…",
			confirming: "正在确认…",
			confirm: "确认启用",
			reload: "重新加载更改",
			cancel: "取消",
			frame: "权限确认结果",
			preview: "权限更改预览",
			paused: "已暂停",
			trusted: "已信任",
			needs: "待确认",
			changed: "已更改",
			digest: "SHA-256 ",
			previous: "此前 SHA-256 ",
			trustedNote: "当前权限已受信任。",
			unavailable: "权限暂不可用。请检查 .dsh-guard/policy.yaml 后重试。",
			loadError: "无法加载权限。请检查 .dsh-guard/policy.yaml 后重新查看。",
			commitError: "无法确认，请重新查看。",
			enabled: "已启用",
			reloaded: "已重新加载",
			cancelled: "已取消",
			cChanged: "已更改",
			expired: "已过期",
			invalid: "已失效",
			setupTitle: "检查会话权限配置",
			setupIntro: "请检查工作区中的权限文件 ",
			setupIntroAfter: "。再次确认权限前，会话保持暂停。",
			setupHow: "请在受限会话之外手动创建或修正该文件，例如使用外部编辑器、终端，或让不受限的会话协助准备。本页会自动刷新。",
			templateNote: "下例仅允许读取 src 目录。",
			templateLabel: "最小权限模板"
		} : {
			title: "Session permissions",
			review: "Review permissions",
			change: "Change permissions",
			reviewing: "Reviewing…",
			confirming: "Confirming…",
			confirm: "Confirm enable",
			reload: "Reload changes",
			cancel: "Cancel",
			frame: "Permission confirmation result",
			preview: "Permission change preview",
			paused: "Paused",
			trusted: "Trusted",
			needs: "Needs review",
			changed: "Changed",
			digest: "SHA-256 ",
			previous: "Previous SHA-256 ",
			trustedNote: "The current permissions are trusted.",
			unavailable: "Permissions are unavailable. Check .dsh-guard/policy.yaml and try again.",
			loadError: "Could not load permissions. Check .dsh-guard/policy.yaml and review again.",
			commitError: "Could not confirm. Review again.",
			enabled: "enabled",
			reloaded: "reloaded",
			cancelled: "cancelled",
			cChanged: "changed",
			expired: "expired",
			invalid: "invalid",
			setupTitle: "Check session permissions",
			setupIntro: "Check the workspace policy at ",
			setupIntroAfter: ". The session stays paused until permissions can be verified.",
			setupHow: "Edit the file outside this session. Use a text editor or an unrestricted session. This page checks for changes automatically.",
			templateNote: "This example allows reads under src only.",
			templateLabel: "Minimal policy template"
		};
		const [status, setStatus] = useState(null), [preview, setPreview] = useState(null);
		const [notice, setNotice] = useState(null), [reviewing, setReviewing] = useState(false), [submitting, setSubmitting] = useState(false);
		const [frameName] = useState(() => "dsh-guard-result-" + ++sequence);
		const frameRef = useRef(null), pending = useRef(null);
		const previewAbort = useRef(null), lastState = useRef(null);
		const clearPreview = () => {
			previewAbort.current?.abort();
			previewAbort.current = null;
			setPreview(null);
			setReviewing(false);
		};
		const stateText = {
			hidden: "",
			paused: t.paused,
			trusted: t.trusted,
			"needs-review": t.needs,
			changed: t.changed
		};
		const commitText = {
			enabled: t.enabled,
			reloaded: t.reloaded,
			cancelled: t.cancelled,
			changed: t.cChanged,
			expired: t.expired,
			invalid: t.invalid
		};
		useEffect(() => {
			clearPreview();
			pending.current = null;
			lastState.current = null;
			setStatus(null);
			setNotice(null);
			setSubmitting(false);
			if (!id) return;
			let alive = true, timer;
			const controller = new AbortController();
			async function poll() {
				let verified = false;
				try {
					const value = await request("/dsh-session-guard/status", [["id", id]], controller.signal);
					const next = alive ? parseStatus(value, id) : null;
					if (next) {
						verified = true;
						if (lastState.current !== null && lastState.current !== next.state) clearPreview();
						lastState.current = next.state;
						setStatus(next);
					}
				} catch {}
				if (!alive) return;
				if (!verified) {
					lastState.current = null;
					clearPreview();
					setStatus(null);
				}
				timer = setTimeout(poll, 1500);
			}
			poll();
			return () => {
				alive = false;
				controller.abort();
				if (timer !== void 0) clearTimeout(timer);
				previewAbort.current?.abort();
				previewAbort.current = null;
				pending.current = null;
			};
		}, [id]);
		async function review() {
			if (!id || !status || status.id !== id || reviewing || submitting) return;
			previewAbort.current?.abort();
			const controller = new AbortController();
			previewAbort.current = controller;
			setReviewing(true);
			setNotice(null);
			setPreview(null);
			try {
				const next = parsePreview(await request("/dsh-session-guard/preview", [["id", id]], controller.signal), id);
				if (previewAbort.current !== controller || controller.signal.aborted) return;
				if (!next) throw new Error("invalid");
				if (next.outcome === "preview") setPreview(next);
				else setNotice(next.outcome === "trusted" ? t.trustedNote : t.unavailable + (next.reason ? " " + next.reason : ""));
			} catch {
				if (previewAbort.current === controller && !controller.signal.aborted) {
					setPreview(null);
					setNotice(t.loadError);
				}
			} finally {
				if (previewAbort.current === controller) {
					previewAbort.current = null;
					setReviewing(false);
				}
			}
		}
		function submit(event, action) {
			const native = isRecord(event) && isRecord(event.nativeEvent) ? event.nativeEvent : void 0;
			const userActivation = navigator.userActivation;
			if (!isRecord(event) || event.isTrusted !== true && native?.isTrusted !== true || window.top !== window || userActivation?.isActive !== true) return;
			if (!preview || preview.id !== id || submitting || action !== "cancel" && action !== preview.action) return;
			const frame = frameRef.current;
			if (!frame || !document.body) return;
			pending.current = {
				id,
				frame
			};
			setSubmitting(true);
			setNotice(null);
			setPreview(null);
			const form = document.createElement("form");
			form.method = "POST";
			form.target = frameName;
			form.action = "/dsh-session-guard/commit";
			const fields = [
				["id", id],
				["challenge", preview.challenge],
				["action", action]
			];
			for (const [name, value] of fields) {
				const input = document.createElement("input");
				input.type = "hidden";
				input.name = name;
				input.value = value;
				form.append(input);
			}
			try {
				document.body.append(form);
				form.submit();
			} catch {
				pending.current = null;
				setSubmitting(false);
				setNotice(t.commitError);
			} finally {
				form.remove();
			}
		}
		function onFrameLoad() {
			const ticket = pending.current;
			if (!ticket || ticket.id !== id) return;
			pending.current = null;
			let outcome = null, reason = "";
			try {
				const text = (ticket.frame.contentDocument?.body?.textContent ?? "").trim();
				if (text) {
					const parsed = parseCommit(JSON.parse(text));
					if (parsed) {
						outcome = parsed.outcome;
						reason = parsed.reason ?? "";
					}
				}
			} catch {}
			setSubmitting(false);
			setNotice(outcome ? commitText[outcome] + (outcome === "invalid" && reason ? " — " + reason : "") : t.commitError);
		}
		if (!id) return null;
		const shownStatus = status && status.id === id ? status : null;
		const visible = shownStatus !== null && shownStatus.state !== "hidden";
		const activePreview = preview && preview.id === id ? preview : null;
		const showSetup = visible && shownStatus?.state === "paused";
		const isReload = activePreview?.action === "reload", message = submitting ? t.confirming : notice;
		const button = (label, onClick, disabled = false) => h("button", {
			type: "button",
			disabled,
			onClick,
			style: disabled ? {
				...css.button,
				opacity: .55,
				cursor: "default"
			} : css.button
		}, label);
		return h("section", {
			hidden: !visible,
			"aria-label": t.title,
			"aria-busy": reviewing || submitting,
			style: visible ? css.section : css.hidden
		}, h("iframe", {
			ref: (node) => {
				frameRef.current = node;
			},
			name: frameName,
			title: t.frame,
			hidden: true,
			tabIndex: -1,
			style: css.hidden,
			onLoad: onFrameLoad
		}), visible ? h("span", { style: css.title }, t.title) : null, visible && shownStatus ? h("span", { style: css.muted }, stateText[shownStatus.state]) : null, visible ? button(reviewing ? t.reviewing : shownStatus?.state === "trusted" ? t.change : t.review, () => {
			review();
		}, reviewing || submitting) : null, visible && message ? h("div", {
			role: "status",
			"aria-live": "polite",
			style: css.notice
		}, message) : null, showSetup ? h("div", {
			role: "note",
			"aria-label": t.setupTitle,
			style: css.guide
		}, h("div", { style: css.guideTitle }, t.setupTitle), h("div", { style: css.guideText }, t.setupIntro, h("code", { style: css.guidePath }, POLICY_PATH), t.setupIntroAfter), shownStatus?.reason ? h("div", { style: css.guideText }, shownStatus.reason) : null, h("div", { style: css.guideText }, t.setupHow), h("div", { style: css.templateNote }, t.templateNote), h("pre", {
			style: css.pre,
			tabIndex: 0,
			"aria-label": t.templateLabel
		}, h("code", null, POLICY_TEMPLATE))) : null, visible && activePreview ? h("div", { style: css.panel }, activePreview.preview ? h("pre", {
			style: css.pre,
			tabIndex: 0,
			"aria-label": t.preview
		}, activePreview.preview) : null, activePreview.digest ? h("div", { style: css.mono }, t.digest + activePreview.digest) : null, isReload && activePreview.previous ? h("div", { style: css.mono }, t.previous + activePreview.previous) : null, h("div", { style: css.actions }, button(isReload ? t.reload : t.confirm, (event) => submit(event, isReload ? "reload" : "enable"), submitting), button(t.cancel, (event) => submit(event, "cancel"), submitting))) : null);
	}
	return {
		inject: ["slots"],
		apply(ctx) {
			const name = "conversation.input.dock";
			ctx.slots.inject(name, () => ctx.slots.register({
				name,
				id: "session-guard",
				order: 10
			}, ({ sessionId }) => h(Panel, {
				sessionId,
				key: sessionId ?? ""
			})));
		}
	};
}
//#endregion
export { activateGuard, apply, createGuardActivation, guardClient, inject, preparePrograms, registerGuardRoutes, registerManaged };
