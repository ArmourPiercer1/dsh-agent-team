window.__ModuleLoader__.load({id:"dsh-agent-team",factory(load){
const React = load("react")
var teamUi = (function(exports, react) {
	Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
	//#region \0rolldown/runtime.js
	var __create = Object.create;
	var __defProp = Object.defineProperty;
	var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
	var __getOwnPropNames = Object.getOwnPropertyNames;
	var __getProtoOf = Object.getPrototypeOf;
	var __hasOwnProp = Object.prototype.hasOwnProperty;
	var __copyProps = (to, from, except, desc) => {
		if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
			key = keys[i];
			if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
				get: ((k) => from[k]).bind(null, key),
				enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
			});
		}
		return to;
	};
	var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
		value: mod,
		enumerable: true
	}) : target, mod));
	//#endregion
	react = __toESM(react, 1);
	//#region packages/client/src/ui/gateway.ts
	const errors = {
		TEAM_LEGACY_HOME: "检测到旧版团队数据，Team 已暂停。请保留原目录，用独立的空 DSH_HOME 启动新版，或用原版本打开旧团队。",
		TEAM_MEMBERS_CHANGED: "团队成员或可用名额已变化，请刷新后重试。",
		TEAM_OWNER_REQUIRED: "请用有权管理团队的设备重新连接。",
		TEAM_POLICY_UNAVAILABLE: "蓝图需要当前环境无法提供的工具或权限，请核对配置。",
		TEAM_WORKSPACE_UNAVAILABLE: "找不到这个工作区，请重新选择。",
		TEAM_MODEL_REQUIRED: "请先在 DSH 里选择一个默认模型。",
		TEAM_MODEL_PROVIDER_UNAVAILABLE: "请先在 DSH 中配置蓝图要求的模型服务。",
		SKILL_LIBRARY_INVALID: "技能库登记无效；请核对库 ID、路径、技能名与 sha256 哈希。",
		SKILL_ENTRY_UNKNOWN: "运行时技能库中没有这个技能；请先保存库清单。",
		SKILL_ENTRY_DISABLED: "该技能已在模板中禁用，不能挂载。",
		SKILL_ENTRY_NOT_MOUNTABLE: "该模板不允许挂载此技能；请检查默认策略或登记条目。",
		SKILL_MOUNT_MISSING: "该成员没有这个挂载；请刷新后确认。",
		SKILL_MOUNT_CONFLICT: "该成员已挂载同名技能；请先卸载现有挂载，再挂载另一个库的条目。",
		SKILL_MOUNT_STALE: "该挂载已过期；请先更新挂载，再加载技能。",
		SKILL_ENTRY_IN_USE: "仍有成员挂载这个库或条目（含过期挂载和已归档成员）；请先卸载所有挂载。",
		SKILL_REVISION_CONFLICT: "技能库修订已变化；请刷新后重试。",
		SKILL_CONTENT_INVALID: "技能内容不可用；请核对 library/技能名、文件缺失、sha256 哈希或 frontmatter（name 须等于目录名，description 须为非空字符串，含冒号的 YAML 值需加引号）。",
		SKILL_BLUEPRINT_VERSION_REQUIRED: "只有蓝图 v8 团队支持运行时技能库与挂载。",
		SKILL_HOST_UNSUPPORTED: "当前宿主无法保证技能隔离或缺少公开技能接口；Team 已拒绝启用技能面。",
		SKILL_FORBIDDEN: "当前角色不能修改技能库或成员挂载。"
	};
	const BLUEPRINT_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
	const BLUEPRINT_PATH_LIMIT = 200;
	const BLUEPRINT_MESSAGE_LIMIT = 400;
	const REASON_LIMIT = 600;
	const SKILL_REASON_LIMIT = 2e3;
	const SKILL_FAILURE_LIMIT = 256;
	const SKILL_KINDS = /* @__PURE__ */ new Set([
		"missing_file",
		"hash_mismatch",
		"frontmatter_invalid"
	]);
	function bounded(value, max) {
		if (typeof value !== "string") return void 0;
		const clean = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
		if (!clean) return void 0;
		if (clean.length <= max) return clean;
		let end = max - 1;
		const last = clean.charCodeAt(end - 1);
		if (last >= 55296 && last <= 56319) end -= 1;
		return clean.slice(0, end) + "…";
	}
	var RequestError = class extends Error {
		code;
		path;
		detail;
		failures;
		constructor(error, blueprint, failures) {
			super(error);
			this.name = "RequestError";
			this.code = blueprint?.code;
			this.path = blueprint?.path;
			this.detail = blueprint?.message;
			this.failures = failures;
		}
	};
	function blueprintDetail(reply) {
		try {
			if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return void 0;
			const fields = reply;
			if (fields["error"] !== "TEAM_BLUEPRINT_INVALID") return void 0;
			const code = typeof fields["code"] === "string" && BLUEPRINT_CODE.test(fields["code"]) ? fields["code"] : void 0;
			const path = bounded(fields["path"], BLUEPRINT_PATH_LIMIT);
			const message = bounded(fields["message"], BLUEPRINT_MESSAGE_LIMIT);
			if (code === void 0 || path === void 0 || message === void 0) return void 0;
			return {
				code,
				path,
				message
			};
		} catch {
			return;
		}
	}
	function skillDetail(reply) {
		try {
			if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return void 0;
			const fields = reply;
			if (fields["error"] !== "SKILL_CONTENT_INVALID") return void 0;
			const raw = Array.isArray(fields["failures"]) ? fields["failures"] : [fields];
			if (raw.length === 0 || raw.length > SKILL_FAILURE_LIMIT) return void 0;
			const failures = [];
			for (const item of raw) {
				if (typeof item !== "object" || item === null || Array.isArray(item)) return void 0;
				const entry = item;
				const library = bounded(entry["library"], 128);
				const skill = bounded(entry["skill"], 128);
				const kind = typeof entry["kind"] === "string" && SKILL_KINDS.has(entry["kind"]) ? entry["kind"] : void 0;
				const reason = bounded(entry["reason"], 600);
				if (library === void 0 || skill === void 0 || kind === void 0 || reason === void 0) return void 0;
				failures.push({
					library,
					skill,
					kind,
					reason
				});
			}
			return failures;
		} catch {
			return;
		}
	}
	const reason = (e) => {
		if (e instanceof RequestError && e.failures && e.failures.length > 0) {
			const detail = e.failures.map((item) => `${item.library}/${item.skill}（${item.kind}：${item.reason}）`).join("；");
			return bounded(`技能内容不可用（${e.failures.length} 项）：${detail}`, SKILL_REASON_LIMIT) ?? "暂时无法完成操作，请刷新后重试。";
		}
		if (e instanceof RequestError && e.code && e.path && e.detail) {
			const detail = e.detail.includes(e.path) ? e.detail : `${e.path}: ${e.detail}`;
			return bounded(`蓝图核对失败（${e.code}）：${detail}`, REASON_LIMIT) ?? "暂时无法完成操作，请刷新后重试。";
		}
		return e instanceof Error && errors[e.message] || "暂时无法完成操作，请刷新后重试。";
	};
	async function rpc(action, data, signal) {
		const res = await fetch("/dsh-agent-team/v040", {
			method: "POST",
			signal,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				action,
				data
			})
		});
		if (res.status === 401 || res.status === 403) throw new Error("TEAM_OWNER_REQUIRED");
		const reply = await res.json();
		if (!res.ok || !Object.hasOwn(reply, "value")) {
			const skill = skillDetail(reply);
			if (skill) throw new RequestError("SKILL_CONTENT_INVALID", void 0, skill);
			const blueprint = blueprintDetail(reply);
			if (blueprint) throw new RequestError("TEAM_BLUEPRINT_INVALID", blueprint);
			throw new Error(reply.error);
		}
		return reply.value;
	}
	function toolNames(tools) {
		if (!tools) return ["工具暂不可用"];
		return tools.map((t) => {
			if (t.executor === "web") return t.name + (t.access === "allow" ? " 已开启" : " 未开启");
			if (t.executor === "fs" && t.name === "read") return t.read.length ? "读取文件" : "读取受限";
			return t.name;
		});
	}
	//#endregion
	//#region packages/client/src/ui/feeds.ts
	function sessionFeeds(activate) {
		const live = /* @__PURE__ */ new Map();
		const initial = {
			online: true,
			syncing: true
		};
		function create(sessionId) {
			const readers = /* @__PURE__ */ new Set();
			let snapshot = initial;
			let timer;
			let request;
			let target;
			function publish(value) {
				snapshot = value;
				for (const update of readers) update();
			}
			function pause() {
				clearTimeout(timer);
				request?.abort();
				request = void 0;
			}
			async function update(manual = false) {
				if (!sessionId || !readers.size || document.hidden || request && !manual) return;
				pause();
				const ctrl = new AbortController();
				request = ctrl;
				if (manual) publish({
					...snapshot,
					syncing: true,
					error: void 0
				});
				try {
					if (!target || manual) {
						const value = await rpc("identify", { sessionId }, ctrl.signal);
						if (ctrl.signal.aborted) return;
						if (value && !target) activate(sessionId);
						target = value;
					}
					const team = target && await rpc("show", {
						workspace: target.workspace,
						team: target.team
					}, ctrl.signal);
					if (ctrl.signal.aborted) return;
					if (target && (team?.team !== target.team || team.workspace !== target.workspace)) throw Error("TEAM_CHANGED");
					publish({
						team,
						online: true,
						syncing: false
					});
					if (target) timer = setTimeout(() => void update(), 2600);
				} catch (error) {
					if (ctrl.signal.aborted) return;
					target = void 0;
					publish({
						team: error instanceof Error && [
							"TEAM_OWNER_REQUIRED",
							"TEAM_CHANGED",
							"TEAM_WORKSPACE_UNAVAILABLE"
						].includes(error.message) ? void 0 : snapshot.team,
						online: false,
						syncing: false,
						error: reason(error)
					});
					timer = setTimeout(() => void update(), 15e3);
				} finally {
					if (request === ctrl) request = void 0;
				}
			}
			function resume() {
				if (document.hidden) pause();
				else update(true);
			}
			const feed = {
				current: () => snapshot,
				refresh: () => void update(true),
				subscribe(listener) {
					readers.add(listener);
					if (readers.size === 1) {
						live.set(sessionId, feed);
						document.addEventListener("visibilitychange", resume);
						update();
					}
					return () => {
						readers.delete(listener);
						if (!readers.size) {
							pause();
							document.removeEventListener("visibilitychange", resume);
							if (live.get(sessionId) === feed) live.delete(sessionId);
						}
					};
				}
			};
			return feed;
		}
		return (sessionId) => ({
			current: () => live.get(sessionId)?.current() ?? initial,
			refresh: () => live.get(sessionId)?.refresh(),
			subscribe: (listener) => (live.get(sessionId) ?? create(sessionId)).subscribe(listener)
		});
	}
	//#endregion
	//#region packages/client/src/ui/TeamInterventions.tsx
	const labels$1 = {
		pending: "等待你裁决",
		approved: "已允许，尚未执行",
		denied: "已拒绝",
		expired: "已过期",
		revoked: "已撤回",
		consumed: "已领取",
		"not-started": "尚未启动",
		preparing: "准备执行",
		started: "执行中",
		succeeded: "执行成功",
		failed: "执行失败",
		unknown: "执行结果待确认"
	};
	function decisionLabel(row) {
		return labels$1[row.status === "consumed" ? row.execution : row.status];
	}
	const deadlineFormat = new Intl.DateTimeFormat("zh-CN", {
		year: "numeric",
		month: "long",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23"
	});
	function Deadline({ value }) {
		const date = new Date(value);
		return /* @__PURE__ */ react.createElement("time", {
			className: "review-deadline",
			dateTime: date.toISOString()
		}, deadlineFormat.format(date), " 前有效");
	}
	function literal(value) {
		return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, (char) => "[U+" + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") + "]");
	}
	function Command({ detail }) {
		const paths = (title, entries) => !entries.length ? null : /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("dt", null, title), /* @__PURE__ */ react.createElement("dd", null, entries.map((entry) => /* @__PURE__ */ react.createElement("code", {
			key: entry,
			dir: "ltr"
		}, literal(entry)))));
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("dl", null, /* @__PURE__ */ react.createElement("dt", null, "命令"), /* @__PURE__ */ react.createElement("dd", null, /* @__PURE__ */ react.createElement("code", { dir: "ltr" }, literal(detail.command))), /* @__PURE__ */ react.createElement("dt", null, "工作目录"), /* @__PURE__ */ react.createElement("dd", null, /* @__PURE__ */ react.createElement("code", { dir: "ltr" }, literal(detail.cwd))), paths("额外读取", detail.read), paths("额外写入", detail.write)), /* @__PURE__ */ react.createElement("p", null, "命令将在独立终端执行一次。请同时核对它调用的脚本和申请范围。"));
	}
	function Intervention({ target, row, name, online, refresh }) {
		const [open, setOpen] = react.useState(false);
		const [detail, show] = react.useState();
		const [busy, setBusy] = react.useState(false);
		const [notice, report] = react.useState("");
		const [closed, finish] = react.useState(false);
		const { team, workspace } = target;
		const { id, requester: member, revision, status } = row;
		const panel = react.useId();
		const lock = react.useRef(false);
		const pending = status === "pending" && !closed;
		react.useEffect(() => {
			if (!open || !pending || !online) return;
			const controller = new AbortController();
			show(void 0);
			report("");
			rpc("review", {
				team,
				workspace,
				member,
				id
			}, controller.signal).then((value) => {
				if (!controller.signal.aborted) show(value && value.id === id && value.member === member && value.revision === revision ? value : null);
			}, (error) => {
				if (!controller.signal.aborted) report(reason(error));
			});
			return () => controller.abort();
		}, [
			open,
			pending,
			team,
			workspace,
			id,
			member,
			revision,
			online
		]);
		async function submit(decision) {
			if (lock.current || !online || !pending || !detail || detail.revision !== revision || detail.id !== id) return;
			lock.current = true;
			setBusy(true);
			try {
				const result = await rpc("decide", {
					team,
					workspace,
					member,
					id,
					revision,
					digest: detail.digest,
					decision
				});
				finish(true);
				report(result.status === "stale" ? "该请求的状态已改变，正在刷新。" : labels$1[result.status] ?? "已提交");
			} catch {
				show(void 0);
				setOpen(false);
				report("提交结果待确认，请核对更新后的状态。");
			} finally {
				lock.current = false;
				setBusy(false);
				refresh();
			}
		}
		return /* @__PURE__ */ react.createElement("article", {
			className: "dsh-team-review",
			"aria-label": name + " 的终端申请"
		}, /* @__PURE__ */ react.createElement("header", null, /* @__PURE__ */ react.createElement("strong", null, name, " · ", row.tool), !closed && /* @__PURE__ */ react.createElement("span", null, decisionLabel(row) ?? "等待确认"), pending && !(open && detail) && /* @__PURE__ */ react.createElement(Deadline, { value: row.deadline }), pending && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			"aria-expanded": open,
			"aria-controls": panel,
			disabled: busy,
			onClick: () => {
				show(void 0);
				setOpen((value) => !value);
			}
		}, open ? "收起申请" : "查看申请")), pending && open && /* @__PURE__ */ react.createElement("div", { id: panel }, detail ? /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement(Command, { detail }), /* @__PURE__ */ react.createElement("footer", null, /* @__PURE__ */ react.createElement(Deadline, { value: row.deadline }), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online,
			onClick: () => void submit("deny")
		}, "拒绝"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online,
			className: "approve",
			onClick: () => void submit("approve")
		}, "允许一次"))) : !notice && /* @__PURE__ */ react.createElement("p", { role: "status" }, detail === null ? "申请已失效或已处理。" : "正在核对申请…")), notice && /* @__PURE__ */ react.createElement("p", { role: "status" }, notice));
	}
	const reviewStyles = `
.team-dock-wrap { width:min(914px,calc(100% - 32px)); margin-inline:auto; }
.dsh-team-reviews { min-width:0; width:100%; font-size:13px; text-align:left; color:inherit; }
.team-dock-wrap .dsh-team-reviews { max-height:min(36vh,310px); overflow-y:auto; overscroll-behavior:contain; }
.dsh-team-review { min-width:0; padding:10px 12px; border:1px solid color-mix(in srgb,currentColor 14%,transparent); border-radius:12px; margin:4px 0; overflow-wrap:anywhere; }
.dsh-team-review:has(button) { border-color:color-mix(in srgb,#f5a400 48%,transparent); background:color-mix(in srgb,#f5a400 5%,transparent); }
.dsh-team-review header,.dsh-team-review footer { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.dsh-team-review header strong,.dsh-team-review time { margin-right:auto; }
.dsh-team-review p,.dsh-team-review time,.dsh-team-review header span { font-size:12px; opacity:.82; }
.dsh-team-review .review-deadline { max-width:100%; font-size:12px; line-height:1.5; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
.dsh-team-review header .review-deadline { margin-right:0; }
.dsh-team-review dl { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:6px 12px; margin:10px 0; }
.dsh-team-review dt { opacity:.75; }
.dsh-team-review dd { margin:0; }
.dsh-team-review code { display:block; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; unicode-bidi:isolate; }
.dsh-team-review button { color:inherit; background:none; border:1px solid color-mix(in srgb,currentColor 22%,transparent); border-radius:8px; font:inherit; padding:4px 10px; cursor:pointer; }
.dsh-team-review .approve { background:var(--dsw-alias-label-primary,#15171a); color:var(--dsw-alias-bg-base,white); }
.dsh-team-review button:disabled { opacity:.5; cursor:default; }
.dsh-team-review button:focus-visible { outline:2px solid #4278ed; outline-offset:1px; }
`;
	//#endregion
	//#region packages/client/src/ui/CrewPanel.tsx
	const memberName = (member) => member.name.trim() || "未命名成员";
	function avatarText(member) {
		const first = Array.from(member.name.trim())[0];
		return first ? first.toUpperCase() : "—";
	}
	function memberMeta(member) {
		const parts = [member.role.trim(), member.state.trim()].filter(Boolean);
		return parts.length > 0 ? parts.join(" · ") : "未报告";
	}
	const memberAction = (member) => member.action?.trim() || "未报告当前动作";
	function emptyMessage(query, activeOnly, archived) {
		if (query.trim()) return "没有找到匹配的成员。";
		if (archived) return "当前没有已归档的成员。";
		return activeOnly ? "当前没有在办成员。" : "当前没有成员。";
	}
	const pillClass = (isOn) => `filter-pill${isOn ? " is-on" : ""}`;
	function CrewPanel({ rows, total, activeOnly, archived, query, busy, more, change, load, focus }) {
		const [draftQuery, setDraftQuery] = react.useState(query);
		const [snapshot, setSnapshot] = react.useState({
			rows,
			total,
			more
		});
		const composingRef = react.useRef(false);
		const lastEmittedRef = react.useRef(query);
		react.useEffect(() => {
			if (busy) return;
			setSnapshot((previous) => previous.rows === rows && previous.total === total && previous.more === more ? previous : {
				rows,
				total,
				more
			});
		}, [
			busy,
			rows,
			total,
			more
		]);
		react.useEffect(() => {
			if (composingRef.current || query === lastEmittedRef.current) return;
			lastEmittedRef.current = query;
			setDraftQuery(query);
		}, [query]);
		const shown = busy ? snapshot : {
			rows,
			total,
			more
		};
		const shownRows = shown.rows;
		const emitQuery = (nextQuery) => {
			if (nextQuery === lastEmittedRef.current) return;
			lastEmittedRef.current = nextQuery;
			change(nextQuery, archived);
		};
		const handleQueryChange = (event) => {
			const nextQuery = event.currentTarget.value;
			setDraftQuery(nextQuery);
			const nativeEvent = event.nativeEvent;
			if (!(composingRef.current || "isComposing" in nativeEvent && nativeEvent.isComposing)) emitQuery(nextQuery);
		};
		const handleCompositionEnd = (event) => {
			composingRef.current = false;
			const nextQuery = event.currentTarget.value;
			setDraftQuery(nextQuery);
			emitQuery(nextQuery);
		};
		const handleSearchKeyDown = (event) => {
			if (event.key !== "Enter" || composingRef.current || event.nativeEvent.isComposing) return;
			event.preventDefault();
			event.stopPropagation();
		};
		const handleArchiveChange = (nextArchived) => {
			if (nextArchived === archived) return;
			change(draftQuery, nextArchived);
		};
		let statusText = `${activeOnly ? "仅看在办 · " : ""}已显示 ${shownRows.length} / 共 ${shown.total} 位`;
		if (busy) statusText = shownRows.length > 0 ? `正在更新成员列表，暂时保留上次结果 · 已显示 ${shownRows.length} / 共 ${shown.total} 位` : "正在更新成员列表…";
		return /* @__PURE__ */ react.createElement("section", {
			"aria-label": activeOnly ? "在办成员列表" : archived ? "归档成员列表" : "成员列表",
			"aria-busy": busy
		}, /* @__PURE__ */ react.createElement("div", {
			className: "panel-tools",
			role: "group",
			"aria-label": "成员筛选与搜索"
		}, !activeOnly && /* @__PURE__ */ react.createElement("div", {
			className: "pill-filter",
			role: "group",
			"aria-label": "成员范围"
		}, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: pillClass(!archived),
			"aria-pressed": !archived,
			onClick: () => handleArchiveChange(false)
		}, "在场"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: pillClass(archived),
			"aria-pressed": archived,
			onClick: () => handleArchiveChange(true)
		}, "归档")), /* @__PURE__ */ react.createElement("div", { className: "search-box" }, /* @__PURE__ */ react.createElement("input", {
			type: "search",
			value: draftQuery,
			onChange: handleQueryChange,
			onCompositionStart: () => {
				composingRef.current = true;
			},
			onCompositionEnd: handleCompositionEnd,
			onKeyDown: handleSearchKeyDown,
			placeholder: "搜索姓名、角色或实例 ID",
			"aria-label": "搜索成员",
			autoComplete: "off",
			spellCheck: false
		}))), shownRows.length > 0 ? /* @__PURE__ */ react.createElement("div", { className: "crew-list" }, shownRows.map((member) => /* @__PURE__ */ react.createElement("button", {
			key: member.id,
			type: "button",
			className: "crew-row",
			onClick: () => focus(member.id)
		}, /* @__PURE__ */ react.createElement("span", {
			className: "avatar",
			"aria-hidden": "true"
		}, avatarText(member)), /* @__PURE__ */ react.createElement("span", { className: "crew-copy" }, /* @__PURE__ */ react.createElement("span", { className: "crew-line" }, /* @__PURE__ */ react.createElement("span", { className: "crew-name" }, memberName(member)), /* @__PURE__ */ react.createElement("span", { className: "crew-meta" }, memberMeta(member))), /* @__PURE__ */ react.createElement("span", { className: "crew-action" }, memberAction(member))), /* @__PURE__ */ react.createElement("span", { className: "crew-tail" }, member.waiting ? "等待授权" : "")))) : busy ? null : /* @__PURE__ */ react.createElement("p", { className: "crew-action" }, emptyMessage(query, activeOnly, archived)), /* @__PURE__ */ react.createElement("div", { className: "crew-tail" }, /* @__PURE__ */ react.createElement("span", {
			className: "count-chip",
			role: "status",
			"aria-live": "polite"
		}, statusText), shown.more && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			onClick: load,
			disabled: busy
		}, "加载更多")));
	}
	//#endregion
	//#region packages/client/src/ui/MemberList.tsx
	const statuses = {
		CREATED: "空闲",
		RUNNING: "工作中",
		SETTLED: "已完成",
		ARCHIVED: "已归档",
		DISPOSED: "已停止"
	};
	function describeReply({ stage, quietSeconds }) {
		const waiting = stage === "waiting";
		const label = waiting ? "正在等待模型回复" : "正在接收模型回复";
		return quietSeconds ? label + (waiting ? " · 已等待 " : " · 距上次更新 ") + quietSeconds + " 秒" : label;
	}
	function people(team, online = true) {
		const roles = new Map(team.roles.map((role) => [role.id, role]));
		const counts = /* @__PURE__ */ new Map();
		return team.members.map(({ id, template, status, waiting, modelActivity }) => {
			const role = roles.get(template);
			const index = (counts.get(template) ?? 0) + 1;
			counts.set(template, index);
			return {
				id,
				status,
				name: (role?.title ?? template) + " " + index,
				role: role?.model ?? template,
				state: waiting ? "等待授权" : modelActivity && online ? "工作中" : statuses[status] ?? status,
				waiting,
				archived: status === "ARCHIVED" || status === "DISPOSED",
				active: status === "RUNNING" || waiting || !!modelActivity,
				action: modelActivity ? online ? describeReply(modelActivity) : "离线，当前进度未知" : !waiting && status === "CREATED" ? "等待分配工作" : void 0
			};
		});
	}
	function MemberList({ members, activeOnly, focus }) {
		const [archived, setArchived] = react.useState(false);
		const [query, setQuery] = react.useState("");
		const [limit, setLimit] = react.useState(20);
		const matches = members.filter((m) => (activeOnly ? m.active : m.archived === archived) && [
			m.name,
			m.state,
			m.role,
			m.id
		].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
		const rows = matches.slice(0, limit);
		return /* @__PURE__ */ react.createElement(CrewPanel, {
			rows,
			total: matches.length,
			activeOnly,
			archived,
			query,
			busy: false,
			more: matches.length > limit,
			focus,
			load: () => setLimit((n) => n + 20),
			change: (text, archive) => {
				setQuery(text);
				setArchived(archive);
				setLimit(20);
			}
		});
	}
	//#endregion
	//#region packages/client/src/ui/Status.tsx
	const actionNames = {
		read: "读取",
		write: "写入",
		execute: "执行",
		web: "联网"
	};
	const accessNames = {
		allow: "允许",
		ask: "需审批",
		deny: "禁止"
	};
	function scope(rule) {
		if (rule.access) return accessNames[rule.access];
		if (!rule.regions?.length) return "没有可直接访问的路径";
		return rule.regions.map(({ root, except }) => except.length ? root + "（不含 " + except.join("、") + "）" : root).join("、");
	}
	function deny(action) {
		return action === "read" || action === "write" ? {
			allow: [],
			default: "deny"
		} : "deny";
	}
	function MemberPermissions({ target, online, refresh }) {
		const [open, setOpen] = react.useState(false);
		const [report, setReport] = react.useState();
		const [change, setChange] = react.useState();
		const [message, notify] = react.useState("");
		const [busy, setBusy] = react.useState(false);
		const pending = react.useRef(false);
		async function update(edit) {
			if (pending.current || !online) return;
			pending.current = true;
			setBusy(true);
			setChange(void 0);
			notify("");
			try {
				if (edit) {
					const result = await rpc("change", {
						...target,
						change: edit
					});
					if (result.status === "applied") notify(edit.value === null ? "已恢复模板设置，请核对下方的实际范围。" : "该项权限已收回。");
					else if (result.status === "paused") notify(result.unknown ? "成员已暂停，尚未确认旧作业停止。请先检查团队插件。" : result.accepted ? "变更已保存，尚未生效。请检查运行环境后重新打开成员。" : "成员已暂停。请检查环境后重新打开成员。");
					else notify("权限未更改。请核对最新版本和模板限制。");
					refresh();
				}
				const latest = await rpc("permissions", target);
				if (latest.member !== target.member) throw new Error("Unexpected member");
				setReport(latest);
			} catch {
				setReport(void 0);
				notify(edit ? "未能确认变更结果。请刷新权限后核对，避免重复操作。" : "权限暂时不可用，请重新检查。");
			} finally {
				pending.current = false;
				setBusy(false);
			}
		}
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			"aria-expanded": open,
			disabled: !online || busy,
			onClick: () => {
				setOpen(!open);
				if (!open) update();
			}
		}, open ? "收起权限" : "查看权限"), open && /* @__PURE__ */ react.createElement("section", {
			"aria-label": "成员权限",
			style: {
				flexBasis: "100%",
				minWidth: 0,
				overflowWrap: "anywhere"
			}
		}, /* @__PURE__ */ react.createElement("div", { className: "panel-head" }, /* @__PURE__ */ react.createElement("strong", null, "工具权限", report && " · 版本 " + report.revision), /* @__PURE__ */ react.createElement("button", {
			className: "mini-btn",
			type: "button",
			disabled: !online || busy,
			onClick: () => void update()
		}, "刷新权限")), /* @__PURE__ */ react.createElement("div", { role: "status" }, !online ? "离线，暂时无法核对权限。" : busy ? "正在核对权限…" : message), report?.status === "paused" && /* @__PURE__ */ react.createElement("p", null, "权限尚未生效。请先确认旧作业已停止，再重新进入成员会话。"), report?.status === "offline" && /* @__PURE__ */ react.createElement("p", null, "成员尚未启动。进入成员会话后再检查实际权限。"), report?.status === "archived" && /* @__PURE__ */ react.createElement("p", null, "成员已归档。"), !busy && online && report?.status === "active" && /* @__PURE__ */ react.createElement(Rules, {
			report,
			change,
			choose: setChange,
			submit: update
		})));
	}
	function Rules({ report, change, choose, submit }) {
		if (!report.tools.length) return /* @__PURE__ */ react.createElement("p", null, "成员没有受管的原生工具。");
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("p", null, "以下是无需临时审批的访问范围。恢复模板可能重新开放权限。要彻底收回该项权限，请选择禁止。"), report.tools.map(({ key, rules }) => /* @__PURE__ */ react.createElement("fieldset", {
			key: JSON.stringify(key),
			style: {
				minWidth: 0,
				border: "1px solid var(--line)",
				borderRadius: 10,
				marginBlock: 8
			}
		}, /* @__PURE__ */ react.createElement("legend", null, key.name, " · ", key.owner), rules.map((rule) => {
			const { action } = rule;
			const draft = {
				action,
				key,
				expectedRevision: report.revision
			};
			const display = actionNames[action];
			const local = rule.source === "instance";
			return /* @__PURE__ */ react.createElement("div", {
				key: action,
				style: { marginBlock: 6 }
			}, /* @__PURE__ */ react.createElement("div", null, display, " · ", local ? "成员设置" : "继承模板", " · ", scope(rule)), change?.key === key && change.action === action ? /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("p", null, "确认", change.value === null ? "恢复模板" : "禁止" + display, "？变更会重新载入成员权限并停止原终端。"), /* @__PURE__ */ react.createElement("button", {
				className: "mini-btn",
				type: "button",
				onClick: () => choose()
			}, "取消"), /* @__PURE__ */ react.createElement("button", {
				className: "mini-btn",
				type: "button",
				onClick: () => void submit(change)
			}, "确认变更")) : /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("button", {
				className: "mini-btn",
				type: "button",
				onClick: () => choose({
					...draft,
					value: deny(action)
				})
			}, "禁止", display), local && /* @__PURE__ */ react.createElement("button", {
				className: "mini-btn",
				type: "button",
				onClick: () => choose({
					...draft,
					value: null
				})
			}, "恢复模板")));
		}))));
	}
	//#endregion
	//#region packages/client/src/ui/MemberActions.tsx
	function MemberActions({ team, member, online, refresh }) {
		const [confirm, setConfirm] = react.useState(null);
		const [busy, setBusy] = react.useState(false);
		const [error, setError] = react.useState(false);
		const button = react.useRef(null);
		const restore = member.archived;
		const pending = confirm === team.revision && !restore;
		const submit = async () => {
			if (busy || !online) return;
			setError(false);
			if (!restore && !pending) {
				setConfirm(team.revision);
				return;
			}
			setBusy(true);
			try {
				const answer = await rpc("member-life", {
					workspace: team.workspace,
					team: team.team,
					member: member.id,
					revision: team.revision,
					operation: restore ? "restore" : "archive",
					requestId: crypto.getRandomValues(/* @__PURE__ */ new Uint32Array(4)).join("-")
				});
				if (answer.member !== member.id || answer.status !== (restore ? "SETTLED" : "ARCHIVED")) setError(true);
			} catch {
				setError(true);
			} finally {
				setBusy(false);
				setConfirm(null);
				refresh();
			}
		};
		return /* @__PURE__ */ react.createElement(react.Fragment, null, pending && /* @__PURE__ */ react.createElement("span", { role: "status" }, "归档将停止", member.name, "的当前任务，并保留会话记录。"), restore && /* @__PURE__ */ react.createElement("span", null, "恢复后不会自动重跑任务。"), /* @__PURE__ */ react.createElement("button", {
			ref: button,
			type: "button",
			className: "mini-btn",
			disabled: !online || busy,
			onClick: () => void submit()
		}, busy ? "正在更新…" : restore ? "恢复成员" : pending ? "确认归档" : "归档成员"), pending && !busy && /* @__PURE__ */ react.createElement("button", {
			className: "mini-btn",
			type: "button",
			onClick: () => {
				setConfirm(null);
				button.current?.focus();
			}
		}, "取消归档"), !restore && !pending && /* @__PURE__ */ react.createElement(MemberPermissions, {
			key: member.id,
			target: {
				team: team.team,
				workspace: team.workspace,
				member: member.id
			},
			online: online && !busy,
			refresh
		}), error && /* @__PURE__ */ react.createElement("span", { role: "alert" }, "未能确认成员状态，请刷新后核对。"));
	}
	//#endregion
	//#region packages/client/src/ui/theme.ts
	var theme_default = `.dsh-team-console { container-type: inline-size; color: var(--dsw-alias-label-primary); height: var(--dsh-conversation-viewport-height, 100%); min-height: 0; min-width: 0; width: 100%; }
:where(.dsh-team-console) *, :where(.dsh-team-console) *::before, :where(.dsh-team-console) *::after { box-sizing: border-box; }
:where(.dsh-team-console) [hidden] { display: none !important; }
:where(.dsh-team-console) button, :where(.dsh-team-console) input { font: inherit; color: inherit; }
:where(.dsh-team-console) button { background: none; border: none; cursor: pointer; padding: 0; }
:where(.dsh-team-console) button:disabled { cursor: not-allowed; opacity: .48; }
:where(.dsh-team-console) :focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
:where(.dsh-team-console) .icon { flex: none; }
:where(.dsh-team-console) .team-view { flex: 1; min-width: 0; min-height: 0; height: 100%; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
:where(.dsh-team-console) .team-view-inner { width: 100%; max-width: calc(var(--dsh-chat-content-width, clamp(680px, 64cqw, 880px)) + 48px); margin: 0 auto; padding: 16px 24px 78px; box-sizing: border-box; }
:where(.dsh-team-console) .team-body { display: flex; flex-direction: column; min-width: 0; }
:where(.dsh-team-console) .btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; box-sizing: border-box;
  padding: 0 14px; border: 0; border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-primary);
  font: 500 14px/22px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; letter-spacing: 0;
  transition: background 150ms var(--ds-ease-in-out), color 150ms var(--ds-ease-in-out), box-shadow 150ms var(--ds-ease-in-out);
  box-shadow: none; transform: none;
}
:where(.dsh-team-console) .btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .btn:active { transform: none; }
:where(.dsh-team-console) .btn[disabled] { opacity: .4; cursor: not-allowed; }
:where(.dsh-team-console) .btn-sm { height: 28px; padding: 0 10px; border-radius: var(--dsw-radius-sm); font-size: 12px; line-height: 18px; }
:where(.dsh-team-console) .btn-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); border: 0; box-shadow: none; }
:where(.dsh-team-console) .btn-primary:hover { background: var(--dsw-alias-button-primary-hover); color: var(--dsw-alias-label-primary-foreground); }
:where(.dsh-team-console) .btn-primary[disabled], :where(.dsh-team-console) .btn-primary[disabled]:hover { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
:where(.dsh-team-console) .btn-outline { background: transparent; color: var(--dsw-alias-label-primary); border: 0.5px solid transparent; box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsw-alias-border-l3); }
:where(.dsh-team-console) .btn-outline:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .icon-btn {
  display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; flex: none;
  border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary);
  transition: background 150ms var(--ds-ease-in-out), color 150ms var(--ds-ease-in-out);
}
:where(.dsh-team-console) .icon-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); border-color: transparent; }
:where(.dsh-team-console) .icon-btn[disabled] { opacity: .4; }
:where(.dsh-team-console) .mini-btn { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; padding: 0; color: var(--dsw-alias-label-secondary); font: 500 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .mini-btn:hover { color: var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .team-context { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 2px 0 14px; }
:where(.dsh-team-console) .team-context-main { min-width: 0; flex: 1; }
:where(.dsh-team-console) .team-goal-title { margin: 0; color: var(--dsw-alias-label-primary); font: 500 16px/24px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .team-goal-copy { margin: 2px 0 0; max-width: 640px; color: var(--dsw-alias-label-secondary); font: 400 14px/22px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .team-meta-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin-top: 8px; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .team-meta-line > span { max-width: min(220px, 100%); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
:where(.dsh-team-console) .team-meta-line .team-compat { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-state-success-primary); font-weight: 500; }
:where(.dsh-team-console) .team-meta-line .team-mode { display: inline-flex; align-items: center; border: 1px solid currentColor; border-radius: 999px; padding: 0 7px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
:where(.dsh-team-console) .team-meta-line .team-managed { display: inline-flex; align-items: center; gap: 4px; padding: 0 7px; border-radius: 999px; line-height: 17px; font-weight: 500; background: var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .team-meta-line .team-managed.active { color: var(--dsw-alias-state-success-primary); }
:where(.dsh-team-console) .team-meta-line .team-managed.waiting { color: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .team-meta-line .team-managed.released,
:where(.dsh-team-console) .team-meta-line .team-managed.expired,
:where(.dsh-team-console) .team-meta-line .team-managed.incompatible,
:where(.dsh-team-console) .team-meta-line .team-managed.unavailable { color: var(--dsw-alias-state-warn-label); }
:where(.dsh-team-console) .team-meta-line .team-managed-detail { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.dsh-team-console) .team-meta-line .team-compat .icon { color: var(--dsw-alias-state-success-primary); }
:where(.dsh-team-console) .team-context-actions { flex: none; display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding-top: 1px; }
:where(.dsh-team-console) .team-nav { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 0 16px; }
:where(.dsh-team-console) .team-seg { display: inline-grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 2px; padding: 4px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .seg-tab {
  position: relative; z-index: 1; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 28px; padding: 0 16px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-secondary); font: 500 13px/20px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap;
}
:where(.dsh-team-console) .seg-tab:hover { color: var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .seg-tab.active { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); box-shadow: var(--dsw-elevation-soft); }
:where(.dsh-team-console) .seg-count { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-state-warn-tertiary); color: var(--dsw-alias-state-warn-label); font: 500 11px/16px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .team-nav-side { display: flex; align-items: center; gap: 6px; min-width: 0; }
:where(.dsh-team-console) .sync-inline { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .sync-inline .sync-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-state-success-primary); box-shadow: none; }
:where(.dsh-team-console) .sync-inline.offline { color: var(--dsw-alias-state-warn-label); }
:where(.dsh-team-console) .sync-inline.offline .sync-dot { background: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .team-nav-side .icon-btn { width: 28px; height: 28px; }
:where(.dsh-team-console) .team-view .offline-bar {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; margin: 0 0 16px; padding: 8px 12px; box-sizing: border-box;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-state-warn-tertiary); color: var(--dsw-alias-label-secondary); font: 400 13px/20px var(--dsw-font-family, system-ui, sans-serif);
}
:where(.dsh-team-console) .team-view .offline-bar .offline-title { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-state-warn-label); font-weight: 500; }
:where(.dsh-team-console) .team-view .offline-bar .offline-note { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
:where(.dsh-team-console) .team-view .offline-bar .offline-spacer { flex: 1; }
:where(.dsh-team-console) .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; min-width: 0; }
:where(.dsh-team-console) .stat-btn {
  position: relative; display: flex; flex-direction: column; align-items: stretch; min-width: 0; min-height: 108px;
  padding: 14px 16px 13px; box-sizing: border-box; text-align: left; color: inherit; cursor: pointer;
  border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-2);
  transition: background 150ms var(--ds-ease-in-out), border-color 150ms var(--ds-ease-in-out), box-shadow 150ms var(--ds-ease-in-out);
  box-shadow: none; transform: none;
}
:where(.dsh-team-console) .stat-btn:hover { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l3); box-shadow: none; }
:where(.dsh-team-console) .stat-btn:active { transform: none; }
:where(.dsh-team-console) .stat-btn.is-open { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .stat-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
:where(.dsh-team-console) .stat-label { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font: 500 13px/20px var(--dsw-font-family, system-ui, sans-serif); letter-spacing: 0; text-transform: none; white-space: nowrap; }
:where(.dsh-team-console) .stat-caret { display: inline-flex; align-items: center; color: var(--dsw-alias-label-tertiary); transition: transform 150ms var(--ds-ease-in-out), color 150ms var(--ds-ease-in-out); }
:where(.dsh-team-console) .stat-btn:hover .stat-caret { color: var(--dsw-alias-label-secondary); }
:where(.dsh-team-console) .stat-btn.is-open .stat-caret { color: var(--dsw-alias-state-business-primary); transform: rotate(180deg); }
:where(.dsh-team-console) .stat-value { display: flex; align-items: baseline; gap: 7px; margin-top: 6px; color: var(--dsw-alias-label-primary); font: 500 20px/28px var(--dsw-font-family, system-ui, sans-serif); letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
:where(.dsh-team-console) .stat-value .stat-sub { color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); letter-spacing: 0; }
:where(.dsh-team-console) .stat-note { display: block; margin-top: 6px; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.dsh-team-console) .stat-warn-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .stat-btn.decision-tile.attention { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l4)); background: var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .stat-btn.decision-tile.attention .stat-caret { color: var(--dsw-alias-state-warn-label); }
:where(.dsh-team-console) .stat-btn.decision-tile.pending-tile.attention { border-color: var(--dsw-alias-state-warn-primary); background: var(--dsw-alias-state-warn-tertiary); }
:where(.dsh-team-console) .stat-btn.decision-tile.pending-tile.attention .stat-label { color: var(--dsw-alias-state-warn-label); }
:where(.dsh-team-console) .stat-btn.decision-tile.attention.is-open { border-color: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .stat-btn.decision-tile.resolved-tile.attention.is-open { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, var(--dsw-alias-border-l4)); background: var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .stat-btn.decision-tile.resolved-tile.attention.is-open .stat-caret { color: var(--dsw-alias-label-secondary); }
:where(.dsh-team-console) .stat-btn.decision-tile.pending-tile.attention .stat-caret { color: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin: 18px 0 8px; }
:where(.dsh-team-console) .section-head.compact { margin-top: 18px; }
:where(.dsh-team-console) .section-title-wrap { min-width: 0; }
:where(.dsh-team-console) .section-kicker { display: none; }
:where(.dsh-team-console) .section-title { margin: 0; color: var(--dsw-alias-label-secondary); font: 500 13px/20px var(--dsw-font-family, system-ui, sans-serif); font-weight: 600; letter-spacing: 0; }
:where(.dsh-team-console) .section-note { max-width: 340px; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); text-align: right; }
:where(.dsh-team-console) .team-body .section-note { display: block; }
:where(.dsh-team-console) .inline-panel { margin-top: 12px; min-width: 0; overflow: hidden; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-bg-layer-2); box-shadow: none; outline: none; }
:where(.dsh-team-console) .inline-panel:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
:where(.dsh-team-console) .inline-panel .panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 14px 16px 8px; }
:where(.dsh-team-console) .inline-panel .panel-title-wrap { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; min-width: 0; }
:where(.dsh-team-console) .inline-panel .panel-title { margin: 0; color: var(--dsw-alias-label-primary); font: 500 14px/22px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .inline-panel .panel-sub { color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .inline-panel .panel-close { margin: -3px -4px 0 0; width: 28px; height: 28px; }
:where(.dsh-team-console) .inline-panel .panel-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 16px 10px; }
:where(.dsh-team-console) .crew-scroll { flex: none; min-height: 0; overflow-y: visible; padding: 2px 8px 8px; }
:where(.dsh-team-console) .crew-scroll.is-long { max-height: 368px; overflow-y: auto; overscroll-behavior: contain; }
:where(.dsh-team-console) .crew-row {
  position: relative; width: 100%; margin: 0; padding: 8px 8px; box-sizing: border-box; border: 0; border-bottom: 0.5px solid var(--dsw-alias-border-l1); border-radius: 0;
  display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: start; gap: 10px; background: transparent; color: inherit; text-align: left;
  transition: background 120ms var(--ds-ease-in-out);
}
:where(.dsh-team-console) .crew-row:last-child { border-bottom: 0; }
:where(.dsh-team-console) .crew-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .crew-row.archived { opacity: .55; }
:where(.dsh-team-console) .crew-main { min-width: 0; }
:where(.dsh-team-console) .crew-name-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
:where(.dsh-team-console) .crew-name { color: var(--dsw-alias-label-primary); font: 500 14px/20px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.dsh-team-console) .crew-role { display: flex; align-items: center; gap: 5px; margin-top: 1px; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.dsh-team-console) .crew-action { display: -webkit-box; margin-top: 2px; color: var(--dsw-alias-label-secondary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
:where(.dsh-team-console) .crew-row.selected .crew-action { color: var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .crew-right { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; padding-top: 1px; }
:where(.dsh-team-console) .crew-pending { display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px; box-sizing: border-box; border: 0; border-radius: 999px; corner-shape: round; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-label); font: 500 11px/16px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .crew-archived { margin-top: 2px; padding-top: 2px; border-top: 0.5px solid var(--dsw-alias-border-l1); }
:where(.dsh-team-console) .archived-toggle { display: flex; align-items: center; gap: 6px; width: 100%; padding: 9px 8px; box-sizing: border-box; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); text-align: left; }
:where(.dsh-team-console) .archived-toggle:hover { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .archived-toggle .chev { display: inline-flex; transition: transform 150ms var(--ds-ease-in-out); }
:where(.dsh-team-console) .archived-toggle[aria-expanded="true"] .chev { transform: rotate(90deg); }
:where(.dsh-team-console) .crew-empty { padding: 22px 8px; color: var(--dsw-alias-label-tertiary); font: 400 13px/20px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .pulse-card { position: relative; margin-top: 0; padding: 14px 16px 0; overflow: hidden; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .pulse-card::after { display: none; }
:where(.dsh-team-console) .pulse-wrap { position: relative; z-index: 1; }
:where(.dsh-team-console) .pulse-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
:where(.dsh-team-console) .pulse-legend { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 14px; color: var(--dsw-alias-label-secondary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .legend-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
:where(.dsh-team-console) .legend-swatch { display: inline-block; width: 8px; height: 8px; border-radius: 2px; }
:where(.dsh-team-console) .legend-swatch.live { background: var(--dsw-alias-state-business-primary); }
:where(.dsh-team-console) .legend-swatch.waiting { background: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .pulse-foot-note { color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .pulse-top .pulse-foot-note { font-family: var(--dsw-font-family, system-ui, sans-serif); font-size: 12px; letter-spacing: 0; text-transform: none; }
:where(.dsh-team-console) .density-chart { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 8px; margin-top: 0; position: relative; z-index: 1; }
:where(.dsh-team-console) .density-yaxis { position: relative; height: 120px; }
:where(.dsh-team-console) .density-ylabel { position: absolute; right: 0; transform: translateY(-50%); color: var(--dsw-alias-label-tertiary); font: 400 11px/16px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .density-main { min-width: 0; }
:where(.dsh-team-console) .density-plot { position: relative; height: 120px; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
:where(.dsh-team-console) .density-gridline { position: absolute; left: 0; right: 0; height: 0.5px; background: var(--dsw-alias-border-l1); opacity: 1; pointer-events: none; }
:where(.dsh-team-console) .density-bars { position: absolute; inset: 0 0 0 0; display: flex; align-items: flex-end; gap: 3px; }
:where(.dsh-team-console) .density-col { flex: 1 1 0; min-width: 0; height: 100%; display: flex; align-items: flex-end; justify-content: center; cursor: default; }
:where(.dsh-team-console) .density-bar { position: relative; width: 100%; max-width: none; min-height: 0; border-radius: 2px 2px 0 0; background: var(--dsw-alias-state-business-primary); opacity: .82; overflow: hidden; transition: filter 120ms var(--ds-ease-in-out); }
:where(.dsh-team-console) .density-col:hover .density-bar { filter: brightness(1.08); }
:where(.dsh-team-console) .density-wait { position: absolute; left: 0; right: 0; bottom: 0; min-height: 0; background: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .density-now { position: absolute; top: -2px; bottom: 0; width: 1px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 55%, transparent); pointer-events: none; }
:where(.dsh-team-console) .density-now::before { content: ""; position: absolute; top: 0; left: -2.5px; width: 6px; height: 6px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-state-business-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent); }
:where(.dsh-team-console) .density-axis { position: relative; height: 18px; margin-top: 4px; }
:where(.dsh-team-console) .density-tick { position: absolute; top: 0; transform: translateX(-50%); color: var(--dsw-alias-label-tertiary); font: 400 11px/16px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .density-tick.first { transform: none; }
:where(.dsh-team-console) .density-tick.now { color: var(--dsw-alias-state-business-primary); font-weight: 500; }
:where(.dsh-team-console) .roster-strip { position: relative; z-index: 1; margin-top: 10px; padding-top: 10px; border-top: 0; }
:where(.dsh-team-console) .roster-head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; }
:where(.dsh-team-console) .roster-title { color: var(--dsw-alias-label-secondary); font: 400 13px/20px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .roster-title strong { color: var(--dsw-alias-label-primary); font: 500 13px/20px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .roster-wait { color: var(--dsw-alias-state-warn-label); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .roster-link { margin-left: auto; color: var(--dsw-alias-link); font: 500 13px/20px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .roster-dots { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
:where(.dsh-team-console) .roster-chip {
  position: relative; display: inline-grid; place-items: center; width: 28px; height: 28px; box-sizing: border-box; padding: 0;
  border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 50%; corner-shape: round; background: var(--dsw-alias-bg-layer-2);
  transition: border-color 120ms var(--ds-ease-in-out), background 120ms var(--ds-ease-in-out);
}
:where(.dsh-team-console) .roster-chip:hover { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-interactive-bg-hover); transform: none; }
:where(.dsh-team-console) .roster-chip .avatar { width: 20px; height: 20px; font-size: 9px; border: 0; background: transparent; }
:where(.dsh-team-console) .roster-chip.waiting { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 70%, var(--dsw-alias-border-l2)); background: var(--dsw-alias-state-warn-tertiary); }
:where(.dsh-team-console) .roster-chip.waiting:hover { border-color: var(--dsw-alias-state-warn-primary); }
:where(.dsh-team-console) .roster-chip.waiting::after { content: ""; position: absolute; top: -1px; right: -1px; width: 6px; height: 6px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .roster-chip.roster-overflow { width: auto; min-width: 28px; height: 28px; padding: 0 9px; border-radius: 999px; corner-shape: round; border-style: solid; color: var(--dsw-alias-label-secondary); font: 500 12px/18px var(--dsw-font-family, system-ui, sans-serif); background: transparent; }
:where(.dsh-team-console) .roster-chip.roster-overflow:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .roster-empty { padding: 4px 0; color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .pulse-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; padding: 9px 0 12px; border-top: 0.5px solid var(--dsw-alias-border-l1); position: relative; z-index: 1; }
:where(.dsh-team-console) .pulse-foot .mini-btn { color: var(--dsw-alias-label-secondary); font-size: 12px; }
:where(.dsh-team-console) .pulse-foot .mini-btn:hover { color: var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .now-list { margin-top: 0; overflow: hidden; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-bg-layer-2); }
:where(.dsh-team-console) .now-row {
  width: 100%; display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; gap: 10px; box-sizing: border-box;
  padding: 10px 14px; min-height: 52px; border: 0; border-bottom: 0.5px solid var(--dsw-alias-border-l1); background: transparent; color: inherit; text-align: left;
  transition: background 120ms var(--ds-ease-in-out);
}
:where(.dsh-team-console) .now-row:last-child { border-bottom: 0; }
:where(.dsh-team-console) .now-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .now-row.waiting { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 4%, transparent); }
:where(.dsh-team-console) .now-row.waiting:hover { background: var(--dsw-alias-interactive-bg-hover); }
:where(.dsh-team-console) .now-row .avatar { width: 28px; height: 28px; font-size: 11px; }
:where(.dsh-team-console) .now-main { min-width: 0; }
:where(.dsh-team-console) .now-line-one { display: flex; align-items: center; gap: 6px; min-width: 0; }
:where(.dsh-team-console) .now-name { color: var(--dsw-alias-label-primary); font: 500 14px/22px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .now-role { color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.dsh-team-console) .now-action { margin-top: 2px; color: var(--dsw-alias-label-secondary); font: 400 13px/20px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.dsh-team-console) .now-row.waiting .now-action { color: var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .now-right { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; min-width: 54px; }
:where(.dsh-team-console) .now-state { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-secondary); font: 500 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .now-state.blocked { color: var(--dsw-alias-state-warn-label); }
:where(.dsh-team-console) .now-time { color: var(--dsw-alias-label-tertiary); font: 400 12px/18px var(--dsw-font-family, system-ui, sans-serif); white-space: nowrap; }
:where(.dsh-team-console) .now-empty { padding: 16px 14px; color: var(--dsw-alias-label-tertiary); font: 400 13px/20px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .now-more { display: flex; justify-content: flex-start; margin-top: 8px; }
:where(.dsh-team-console) .now-more .mini-btn { color: var(--dsw-alias-link); font: 500 13px/20px var(--dsw-font-family, system-ui, sans-serif); }
:where(.dsh-team-console) .team-meta-line > span { max-width: min(220px, 100%); white-space: nowrap; }
:where(.dsh-team-console) .team-goal-title, :where(.dsh-team-console) .team-goal-copy, :where(.dsh-team-console) .pulse-foot-note { white-space: normal; overflow-wrap: anywhere; }
:where(.dsh-team-console) .stat-value { font-variant-numeric: tabular-nums; }
:where(.dsh-team-console) .stat-btn .stat-note { white-space: normal; }
:where(.dsh-team-console) .density-yaxis, :where(.dsh-team-console) .density-axis { display: flex; justify-content: space-between; }
:where(.dsh-team-console) .density-yaxis { flex-direction: column; align-items: flex-end; }
:where(.dsh-team-console) .density-ylabel, :where(.dsh-team-console) .density-tick { position: static; transform: none; }
:where(.dsh-team-console) .density-gridline { top: 50%; }
:where(.dsh-team-console) .density-now { right: 0; }
:where(.dsh-team-console) .section-title, :where(.dsh-team-console) .panel-title { margin: 0; }
:where(.dsh-team-console) .roster-link { color: var(--dsw-alias-link); }
:where(.dsh-team-console) .avatar { display: inline-grid; place-items: center; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: 50%; width: 28px; height: 28px; font-size: 11px; }
:where(.dsh-team-console) .crew-list { max-height: min(368px,52vh); overflow-y:auto; padding: 2px 8px; overscroll-behavior: contain; }
:where(.dsh-team-console) .crew-line, :where(.dsh-team-console) .pill-filter, :where(.dsh-team-console) .crew-tail { display: flex; gap: 8px; align-items:center; }
:where(.dsh-team-console) .crew-copy { min-width:0; }
:where(.dsh-team-console) .crew-tail { font-size:12px; color:var(--dsw-alias-label-secondary); justify-content:space-between; }
:where(.dsh-team-console) .crew-list + .crew-tail { padding: 8px 16px; }
:where(.dsh-team-console) .filter-pill, :where(.dsh-team-console) .search-box input { padding: 5px 12px; border-radius: 18px; font-size: 13px; color:var(--dsw-alias-label-secondary); }
:where(.dsh-team-console) .filter-pill[aria-pressed=true] { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); }
:where(.dsh-team-console) .search-box { min-width:0; }
:where(.dsh-team-console) .search-box input { width:100%; border:.5px solid var(--dsw-alias-border-l3); background:transparent; }
@container (max-width: 768px) {
:where(.dsh-team-console) .team-view-inner { padding: 14px 18px 96px; }
:where(.dsh-team-console) .team-context { flex-wrap: wrap; gap: 10px; }
:where(.dsh-team-console) .team-context-main { flex: 1 1 260px; }
:where(.dsh-team-console) .team-context-actions { padding-top: 0; }
:where(.dsh-team-console) .team-goal-title { font-size: 16px; line-height: 24px; }
:where(.dsh-team-console) .team-nav { flex-wrap: wrap; gap: 8px; }
:where(.dsh-team-console) .team-nav-side { margin-left: auto; }
}
@container (max-width: 640px) {
:where(.dsh-team-console) .team-view-inner { padding: 12px 16px 96px; }
:where(.dsh-team-console) .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
:where(.dsh-team-console) .stat-btn { min-height: 98px; padding: 12px 12px 11px; border-radius: var(--dsw-radius-md); }
:where(.dsh-team-console) .stat-value { font-size: 20px; margin-top: 4px; }
:where(.dsh-team-console) .stat-note { font-size: 12px; white-space: normal; line-height: 1.4; }
:where(.dsh-team-console) .stat-label { font-size: 13px; }
:where(.dsh-team-console) .team-context { padding-bottom: 10px; }
:where(.dsh-team-console) .team-context-actions { width: 100%; justify-content: flex-start; }
:where(.dsh-team-console) .team-goal-copy { font-size: 13px; line-height: 20px; }
:where(.dsh-team-console) .team-meta-line { gap: 3px 10px; font-size: 11px; line-height: 16px; }
:where(.dsh-team-console) .team-meta-line > span { white-space: nowrap; }
:where(.dsh-team-console) .team-nav { align-items: flex-start; }
:where(.dsh-team-console) .team-seg { width: 100%; max-width: 320px; }
:where(.dsh-team-console) .team-nav-side { margin-left: 0; }
:where(.dsh-team-console) .section-head { flex-wrap: wrap; align-items: flex-start; gap: 4px 12px; margin-top: 16px; }
:where(.dsh-team-console) .section-note { max-width: none; text-align: left; }
:where(.dsh-team-console) .card-section .section-note { flex-basis: 100%; }
:where(.dsh-team-console) .pulse-card { padding: 12px 12px 0; border-radius: var(--dsw-radius-lg); }
:where(.dsh-team-console) .pulse-top { flex-wrap: wrap; gap: 4px 10px; }
:where(.dsh-team-console) .pulse-legend { gap: 3px 10px; font-size: 12px; }
:where(.dsh-team-console) .density-chart { grid-template-columns: 24px minmax(0, 1fr); gap: 6px; }
:where(.dsh-team-console) .density-bars { gap: 1px; }
:where(.dsh-team-console) .density-plot, :where(.dsh-team-console) .density-yaxis { height: 108px; }
:where(.dsh-team-console) .density-now::before { width: 5px; height: 5px; left: -2px; }
:where(.dsh-team-console) .roster-title { font-size: 12px; }
:where(.dsh-team-console) .roster-dots { gap: 5px; }
:where(.dsh-team-console) .roster-chip { width: 26px; height: 26px; }
:where(.dsh-team-console) .roster-chip .avatar { width: 18px; height: 18px; font-size: 8px; }
:where(.dsh-team-console) .inline-panel { border-radius: var(--dsw-radius-lg); }
:where(.dsh-team-console) .panel-head { padding: 12px 12px 6px; }
:where(.dsh-team-console) .panel-tools { padding: 0 12px 8px; }
:where(.dsh-team-console) .crew-row { grid-template-columns: 26px minmax(0, 1fr) auto; gap: 8px; padding: 8px 6px; }
:where(.dsh-team-console) .crew-name { font-size: 13px; }
:where(.dsh-team-console) .crew-action { font-size: 12px; }
:where(.dsh-team-console) .now-row { padding: 9px 10px; gap: 8px; }
:where(.dsh-team-console) .now-role { display: none; }
:where(.dsh-team-console) .now-state { font-size: 11px; }
:where(.dsh-team-console) .now-time { font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) {
:where(.dsh-team-console) * { transition: none !important; }
}

:where(.dsh-team-console) .member-detail { margin: 0 0 12px; }
:where(.dsh-team-console) .member-detail .panel-tools { font-size: 13px; overflow-wrap: anywhere; }
:where(.dsh-team-console) .crew-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--dsw-alias-label-secondary); }
:where(.dsh-team-console) .crew-name { flex-shrink: 0; max-width: 65%; }
@container (max-width: 480px) {
  :where(.dsh-team-console) .team-context-main { flex-basis: 100%; }
  :where(.dsh-team-console) .team-meta-line > span { max-width: 140px; }
  :where(.dsh-team-console) .team-nav { flex-wrap: wrap; }
  :where(.dsh-team-console) .team-nav-side { margin-left: auto; }
}

:where(.dsh-team-console) .review-rows { padding: 4px 16px 12px; font-size: 13px; overflow-wrap: anywhere; }
:where(.dsh-team-console) .team-events { list-style: none; padding: 0; margin: 0 0 12px; }
:where(.dsh-team-console) .team-events li, :where(.dsh-team-console) .event-filter {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; padding: 12px 0;
  font-size: 14px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
:where(.dsh-team-console) .team-events time, :where(.dsh-team-console) .event-filter span {
  color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums;
}
:where(.dsh-team-console) .event-filter span, :where(.dsh-team-console) .team-events button {
  margin-left: auto; max-width: 100%; overflow-wrap: anywhere;
}
:where(.dsh-team-console) .pulse-foot .pulse-foot-note { white-space: normal; }
`;
	//#endregion
	//#region packages/client/src/ui/Icon.tsx
	const marks = {
		plus: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "M12 5v14M5 12h14" })),
		x: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "M6 6l12 12M18 6 6 18" })),
		list: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1" })),
		compass: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("circle", {
			cx: "12",
			cy: "12",
			r: "8.5"
		}), /* @__PURE__ */ react.createElement("path", { d: "m15 9-2 4-4 2 2-4 4-2Z" })),
		shield: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "M12 3.5 19 6v5.4c0 4.1-2.7 7.1-7 9.1-4.3-2-7-5-7-9.1V6l7-2.5Z" }), /* @__PURE__ */ react.createElement("path", { d: "m8.8 12 2.1 2.1 4.3-4.3" })),
		check: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "m5 12.5 4.5 4.5L19 6.5" })),
		chevronDown: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "m6 9 6 6 6-6" })),
		arrowRight: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "M5 12h14M13 6l6 6-6 6" })),
		refresh: /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("path", { d: "M20 11a8 8 0 1 0 .4 4.1M20 4.5V11h-6.2" }))
	};
	function Icon({ name, size = 15 }) {
		return /* @__PURE__ */ react.createElement("svg", {
			className: "icon",
			width: size,
			height: size,
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			strokeWidth: 1.7,
			strokeLinecap: "round",
			strokeLinejoin: "round",
			"aria-hidden": "true"
		}, marks[name]);
	}
	//#endregion
	//#region packages/client/src/ui/TeamView.tsx
	const summaries = [
		[
			"members",
			"成员",
			"在场"
		],
		[
			"active",
			"在办",
			"已激活"
		],
		[
			"pending",
			"待裁决",
			"可裁决"
		],
		[
			"resolved",
			"已裁决",
			"已记录"
		]
	];
	const managedLabels = {
		waiting: "等待 Guard 验证",
		active: "Guard 已连接",
		released: "Guard 已释放",
		expired: "Guard 已过期",
		incompatible: "Guard 不兼容",
		unavailable: "Guard 不可用"
	};
	function ManagedBadge({ managed }) {
		const disabled = managed.enabled === false;
		const label = disabled ? "受管模式未启用" : managedLabels[managed.state];
		const resourceNote = "资源工具需在 Session Guard 面板人工确认";
		const detail = disabled ? resourceNote : managed.state === "active" ? [managed.activeBindings > 0 ? `${managed.activeBindings} 个受管会话` : void 0, resourceNote].filter(Boolean).join("；") : [managed.reason, resourceNote].filter(Boolean).join("；");
		return /* @__PURE__ */ react.createElement("span", {
			className: "team-managed " + managed.state,
			title: detail,
			role: "status",
			"aria-label": "受管状态：" + label
		}, label, detail && /* @__PURE__ */ react.createElement("span", { className: "team-managed-detail" }, "：", detail));
	}
	function TeamHeader({ team, boundaries, online, addMember, backToLeader }) {
		return /* @__PURE__ */ react.createElement("header", {
			className: "team-context",
			"aria-label": "团队概况"
		}, /* @__PURE__ */ react.createElement("div", { className: "team-context-main" }, /* @__PURE__ */ react.createElement("h1", { className: "team-goal-title" }, team.title), team.goal && /* @__PURE__ */ react.createElement("p", { className: "team-goal-copy" }, team.goal), /* @__PURE__ */ react.createElement("div", { className: "team-meta-line" }, /* @__PURE__ */ react.createElement("span", { title: team.workspace }, team.workspace.split("/").filter(Boolean).at(-1) ?? "/"), /* @__PURE__ */ react.createElement("span", null, team.blueprint, " · v", team.revision), /* @__PURE__ */ react.createElement("span", null, team.preset), team.mode && /* @__PURE__ */ react.createElement("span", { className: "team-mode" }, team.mode === "managed" ? "受管 Team" : "原生 Team"), team.managed && /* @__PURE__ */ react.createElement(ManagedBadge, { managed: team.managed }), team.compatibility && /* @__PURE__ */ react.createElement("span", { className: "team-compat" }, team.compatibility))), /* @__PURE__ */ react.createElement("div", { className: "team-context-actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "btn btn-outline btn-sm",
			onClick: boundaries
		}, /* @__PURE__ */ react.createElement(Icon, { name: "shield" }), "边界"), backToLeader && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "btn btn-primary btn-sm",
			onClick: backToLeader,
			disabled: !online
		}, "返回 Leader"), addMember && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "btn btn-primary btn-sm",
			onClick: addMember,
			disabled: !online,
			title: online ? void 0 : "连接中断，暂时不能创建成员"
		}, /* @__PURE__ */ react.createElement(Icon, { name: "plus" }), "新成员")));
	}
	function OfflineBar({ refresh, syncing }) {
		return /* @__PURE__ */ react.createElement("div", {
			className: "offline-bar",
			role: "status"
		}, /* @__PURE__ */ react.createElement("span", { className: "offline-title" }, "已离线"), /* @__PURE__ */ react.createElement("span", { className: "offline-note" }, "保留上次内容，暂停所有更改。"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			onClick: refresh,
			disabled: syncing
		}, "重试连接"));
	}
	function TeamToolbar({ history, waiting, counts, online, syncText, syncing, refresh, switchTo }) {
		return /* @__PURE__ */ react.createElement("div", { className: "team-nav" }, /* @__PURE__ */ react.createElement("div", {
			className: "team-seg",
			role: "group",
			"aria-label": "团队视图"
		}, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			"aria-pressed": !history,
			className: "seg-tab" + (history ? "" : " active"),
			onClick: () => switchTo(false)
		}, /* @__PURE__ */ react.createElement(Icon, { name: "compass" }), "指挥台", waiting && /* @__PURE__ */ react.createElement("span", { className: "seg-count" }, counts.pending)), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			"aria-pressed": history,
			className: "seg-tab" + (history ? " active" : ""),
			onClick: () => switchTo(true)
		}, /* @__PURE__ */ react.createElement(Icon, { name: "list" }), "团队事件")), /* @__PURE__ */ react.createElement("div", { className: "team-nav-side" }, /* @__PURE__ */ react.createElement("span", { className: "sync-inline" + (online ? "" : " offline") }, /* @__PURE__ */ react.createElement("span", { className: "sync-dot" }), syncText), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "icon-btn",
			"aria-label": "刷新团队",
			disabled: syncing,
			onClick: refresh
		}, /* @__PURE__ */ react.createElement(Icon, { name: "refresh" }))));
	}
	function SummaryCards({ counts, waiting, open, notes, buttons, panelId, close, select }) {
		return /* @__PURE__ */ react.createElement("div", {
			className: "stats",
			role: "group",
			"aria-label": "团队状态摘要"
		}, summaries.map(([key, label, unit]) => {
			const decision = key === "pending" || key === "resolved";
			const className = [
				"stat-btn",
				decision && "decision-tile",
				key + "-tile",
				decision && waiting && "attention",
				open === key && "is-open"
			].filter(Boolean).join(" ");
			return /* @__PURE__ */ react.createElement("button", {
				type: "button",
				key,
				className,
				ref: (node) => {
					buttons.current[key] = node ?? void 0;
				},
				"aria-expanded": open === key,
				"aria-controls": panelId,
				onClick: () => open === key ? close() : select(key)
			}, /* @__PURE__ */ react.createElement("span", { className: "stat-head" }, /* @__PURE__ */ react.createElement("span", { className: "stat-label" }, label, waiting && key === "pending" && /* @__PURE__ */ react.createElement("span", { className: "stat-warn-dot" })), /* @__PURE__ */ react.createElement("span", { className: "stat-caret" }, /* @__PURE__ */ react.createElement(Icon, {
				name: "chevronDown",
				size: 16
			}))), /* @__PURE__ */ react.createElement("span", { className: "stat-value" }, counts[key] ?? "—", /* @__PURE__ */ react.createElement("span", { className: "stat-sub" }, unit)), /* @__PURE__ */ react.createElement("span", { className: "stat-note" }, notes[key]));
		}));
	}
	function SummaryPanel({ open, panelRef, panelId, close, render }) {
		return /* @__PURE__ */ react.createElement("div", {
			ref: panelRef,
			id: panelId,
			hidden: !open
		}, open && /* @__PURE__ */ react.createElement("section", {
			className: "inline-panel",
			"aria-labelledby": panelId + "-title",
			key: open
		}, /* @__PURE__ */ react.createElement("div", { className: "panel-head" }, /* @__PURE__ */ react.createElement("h2", {
			className: "panel-title",
			id: panelId + "-title"
		}, summaries.find(([key]) => key === open)?.[1]), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "icon-btn panel-close",
			"aria-label": "收起面板",
			onClick: close
		}, /* @__PURE__ */ react.createElement(Icon, { name: "x" }))), render(open)));
	}
	function Console(props) {
		const [remembered] = react.useState(() => {
			try {
				return {
					panel: sessionStorage.getItem(props.storageKey + ".panel"),
					history: sessionStorage.getItem(props.storageKey) === "history"
				};
			} catch {
				return null;
			}
		});
		const [open, setOpen] = react.useState(summaries.find(([key]) => key === remembered?.panel)?.[0] ?? null);
		const [history, setHistory] = react.useState(remembered?.history ?? false);
		const scroll = react.useRef(null);
		const section = history ? "history" : "dashboard";
		react.useLayoutEffect(() => {
			try {
				sessionStorage.setItem(props.storageKey, section);
				sessionStorage.setItem(props.storageKey + ".panel", open ?? "");
			} catch {}
		}, [
			props.storageKey,
			section,
			open
		]);
		react.useLayoutEffect(() => {
			const node = scroll.current;
			if (!node) return;
			const key = props.storageKey + ".scroll." + section;
			try {
				node.scrollTop = Number(sessionStorage.getItem(key)) || 0;
			} catch {}
			function save() {
				if (!node || !node.clientHeight) return;
				try {
					sessionStorage.setItem(key, String(node.scrollTop));
				} catch {}
			}
			window.addEventListener("pagehide", save);
			return () => {
				save();
				window.removeEventListener("pagehide", save);
			};
		}, [props.storageKey, section]);
		const buttons = react.useRef({});
		const panelId = react.useId();
		const panel = react.useRef(null);
		const previous = react.useRef(open);
		react.useLayoutEffect(() => {
			if (open && previous.current !== open) panel.current?.scrollIntoView({ block: "nearest" });
			previous.current = open;
		}, [open]);
		const { active, counts, online, syncText, syncing, refresh } = props;
		const waiting = (counts.pending ?? 0) > 0;
		const notes = {
			members: counts.archived === null ? "归档数量暂不可用" : counts.archived ? counts.archived + " 已归档或已处置" : "没有已归档成员",
			active: "Leader 不计入在办",
			pending: counts.pending === null ? "数量暂不可用" : waiting ? "等待你裁决的请求" : "没有等待中的请求",
			resolved: counts.resolved === null ? "数量暂不可用" : open !== "resolved" && props.singleDecision || "批准后可查看执行结果"
		};
		function close() {
			if (!open) return;
			setOpen(null);
			buttons.current[open]?.focus({ preventScroll: true });
		}
		function switchTo(next) {
			setHistory(next);
		}
		return /* @__PURE__ */ react.createElement("div", {
			className: "team-view",
			role: "region",
			"aria-label": "团队总览",
			ref: scroll,
			hidden: !active,
			onKeyDown: (event) => {
				if (!history && open && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
					event.preventDefault();
					event.stopPropagation();
					close();
				}
			}
		}, /* @__PURE__ */ react.createElement("div", { className: "team-view-inner" }, !online && /* @__PURE__ */ react.createElement(OfflineBar, {
			syncing,
			refresh
		}), /* @__PURE__ */ react.createElement(TeamHeader, props), /* @__PURE__ */ react.createElement(TeamToolbar, {
			history,
			waiting,
			counts,
			online,
			syncText,
			syncing,
			refresh,
			switchTo
		}), props.detail, history ? props.events : /* @__PURE__ */ react.createElement("div", { className: "team-body" }, /* @__PURE__ */ react.createElement(SummaryCards, {
			counts,
			waiting,
			open,
			notes,
			buttons,
			panelId,
			close,
			select: setOpen
		}), /* @__PURE__ */ react.createElement(SummaryPanel, {
			open,
			panelRef: panel,
			panelId,
			close,
			render: props.panel
		}), props.overview(() => setOpen("active"), open))));
	}
	function TeamView(props) {
		return /* @__PURE__ */ react.createElement("div", { className: "dsh-team-console" }, /* @__PURE__ */ react.createElement("style", null, theme_default), /* @__PURE__ */ react.createElement(Console, {
			key: props.storageKey + "/" + props.team.generation,
			...props
		}));
	}
	//#endregion
	//#region packages/client/src/ui/TeamEvents.tsx
	const labels = {
		"team.create": "创建团队",
		create: "添加成员",
		assign: "分配工作",
		finish: "交回结果",
		archive: "归档成员",
		restore: "恢复成员",
		terminate: "停止工作",
		unload: "卸载成员",
		"message.submitted": "消息已排队",
		"message.claimed": "正在投递消息",
		"message.delivered": "消息已送达",
		"message.failed": "消息投递失败",
		"message.unknown": "消息回执未确认"
	};
	const stamp = new Intl.DateTimeFormat("zh-CN", {
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23"
	});
	const filters = [
		"全部",
		"团队与工作",
		"消息"
	];
	function TeamEvents({ events, names, focus, storageKey }) {
		const [{ filter, limit }, select] = react.useState(() => {
			try {
				const [selected, count] = storageKey ? (sessionStorage.getItem(storageKey) ?? "").split("/") : [];
				return {
					filter: filters.find((value) => value === selected) ?? "全部",
					limit: [
						24,
						48,
						72,
						96,
						120
					].find((value) => value === Number(count)) ?? 24
				};
			} catch {
				return {
					filter: "全部",
					limit: 24
				};
			}
		});
		react.useLayoutEffect(() => {
			if (!storageKey) return;
			try {
				sessionStorage.setItem(storageKey, filter + "/" + limit);
			} catch {}
		}, [
			storageKey,
			filter,
			limit
		]);
		const rows = events.filter((e) => filter === "全部" || e.kind.startsWith("message.") === (filter === "消息"));
		return /* @__PURE__ */ react.createElement("section", { "aria-label": "团队事件" }, /* @__PURE__ */ react.createElement("div", {
			className: "event-filter",
			role: "group",
			"aria-label": "事件类别"
		}, filters.map((f) => /* @__PURE__ */ react.createElement("button", {
			key: f,
			type: "button",
			"aria-pressed": filter === f,
			className: "filter-pill" + (filter === f ? " is-on" : ""),
			onClick: () => {
				select({
					filter: f,
					limit: 24
				});
			}
		}, f)), /* @__PURE__ */ react.createElement("span", null, rows.length, " 条记录")), !rows.length ? /* @__PURE__ */ react.createElement("p", { className: "crew-empty" }, "暂无此类事件。") : /* @__PURE__ */ react.createElement("ol", { className: "team-events" }, rows.slice(0, limit).map((row) => {
			const member = row.member;
			return /* @__PURE__ */ react.createElement("li", { key: row.id }, /* @__PURE__ */ react.createElement("time", { dateTime: new Date(row.at).toISOString() }, stamp.format(row.at)), /* @__PURE__ */ react.createElement("span", null, labels[row.kind] ?? "团队更新"), member && names.has(member) && /* @__PURE__ */ react.createElement("button", {
				type: "button",
				className: "mini-btn",
				onClick: () => focus(member)
			}, names.get(member)));
		})), limit < rows.length && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			onClick: () => select({
				filter,
				limit: limit + 24
			})
		}, "加载更多"), events.length === 100 && /* @__PURE__ */ react.createElement("p", { className: "crew-empty" }, "仅显示最近 100 条事件。"));
	}
	//#endregion
	//#region packages/client/src/ui/SkillsPanel.tsx
	const styles$1 = `.team-skills{margin:12px 0;padding:12px;border:1px solid var(--border);border-radius:8px}
.team-skills h2{font-size:14px;margin:0 0 8px}
.team-skills fieldset{border:0;padding:0;margin:8px 0}
.team-skills label{display:block;font-size:12px;margin:4px 0}
.team-skills input,.team-skills textarea,.team-skills select{font:inherit;font-size:12px;max-width:100%}
.team-skills textarea{width:100%;min-height:60px}
.team-skills .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0}
.team-skills .stale{color:#b45309}.team-skills .disabled{color:#6b7280}.team-skills .error{color:#b91c1c}
.team-skills button{font:inherit;font-size:12px}`;
	function emptyForm() {
		return {
			id: "",
			path: "",
			skills: []
		};
	}
	function SkillsPanel({ team, online, refresh }) {
		const [status, setStatus] = react.useState(null);
		const [error, setError] = react.useState("");
		const [busy, setBusy] = react.useState(false);
		const [reload, bump] = react.useState(0);
		const [form, edit] = react.useState(emptyForm);
		const [skillsJson, setSkillsJson] = react.useState("[]");
		const [member, setMember] = react.useState("");
		const [library, setLibrary] = react.useState("");
		const [name, setName] = react.useState("");
		const { team: id, workspace } = team;
		react.useEffect(() => {
			if (!online) return;
			const controller = new AbortController();
			rpc("skills", {
				team: id,
				workspace
			}, controller.signal).then((value) => {
				if (!controller.signal.aborted) {
					setStatus(value);
					setError("");
				}
			}, (cause) => {
				if (!controller.signal.aborted) setError(reason(cause));
			});
			return () => controller.abort();
		}, [
			id,
			workspace,
			online,
			reload
		]);
		async function act(operation) {
			if (busy || !online) return;
			setBusy(true);
			setError("");
			try {
				await operation();
				bump((value) => value + 1);
				refresh();
			} catch (cause) {
				setError(reason(cause));
			} finally {
				setBusy(false);
			}
		}
		const revision = status?.revision ?? 0;
		const libraries = status?.libraries ?? [];
		const members = Object.entries(status?.members ?? {});
		function saveLibrary() {
			let skills;
			try {
				skills = JSON.parse(skillsJson);
			} catch {
				setError("技能清单不是合法 JSON");
				return;
			}
			if (!Array.isArray(skills)) {
				setError("技能清单必须是数组");
				return;
			}
			return act(() => rpc("skill-library-set", {
				team: id,
				workspace,
				revision,
				library: {
					id: form.id,
					path: form.path,
					skills
				}
			}));
		}
		function removeLibrary(libraryId) {
			return act(() => rpc("skill-library-remove", {
				team: id,
				workspace,
				revision,
				library: libraryId
			}));
		}
		function changeMemberSkill(action, target, libraryId, skill) {
			return act(() => rpc("member-skill-change", {
				team: id,
				workspace,
				revision,
				member: target,
				library: libraryId,
				name: skill,
				action
			}));
		}
		return /* @__PURE__ */ react.createElement("section", {
			className: "team-skills",
			"aria-label": "技能管理"
		}, /* @__PURE__ */ react.createElement("style", null, styles$1), /* @__PURE__ */ react.createElement("h2", null, "技能库与成员挂载"), !online && /* @__PURE__ */ react.createElement("p", null, "离线时不加载或更改技能。"), error && /* @__PURE__ */ react.createElement("p", {
			className: "error",
			role: "alert"
		}, error), /* @__PURE__ */ react.createElement("p", null, "运行时修订：", status?.revision ?? "未加载"), libraries.map((item) => /* @__PURE__ */ react.createElement("div", {
			key: item.id,
			className: "row",
			"aria-label": "技能库 " + item.id
		}, /* @__PURE__ */ react.createElement("strong", null, item.id), /* @__PURE__ */ react.createElement("code", null, item.path), /* @__PURE__ */ react.createElement("span", null, item.digest.slice(0, 19), "…"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online,
			onClick: () => void removeLibrary(item.id)
		}, "移除库"), /* @__PURE__ */ react.createElement("ul", null, item.skills.map((skill) => /* @__PURE__ */ react.createElement("li", { key: skill.name }, /* @__PURE__ */ react.createElement("code", null, skill.name), " · ", skill.hash.slice(0, 19), "… · 修订 ", skill.revision))))), status && libraries.length === 0 && /* @__PURE__ */ react.createElement("p", null, "运行时还没有技能库。"), status?.templates && Object.keys(status.templates).length > 0 && /* @__PURE__ */ react.createElement("fieldset", null, /* @__PURE__ */ react.createElement("legend", null, "模板技能策略"), Object.entries(status.templates).map(([templateId, policy]) => /* @__PURE__ */ react.createElement("div", {
			key: templateId,
			className: "row",
			"aria-label": "模板策略 " + templateId
		}, /* @__PURE__ */ react.createElement("strong", null, team.roles.find((role) => role.id === templateId)?.title ?? templateId), /* @__PURE__ */ react.createElement("span", null, "未登记条目：", policy.default === "disabled" ? "禁用" : "运行时调整"), policy.entries.length === 0 && /* @__PURE__ */ react.createElement("span", null, "没有登记条目"), policy.entries.map((entry) => /* @__PURE__ */ react.createElement("span", {
			key: entry.library + "/" + entry.name,
			className: entry.availability === "disabled" ? "disabled" : void 0
		}, entry.availability === "disabled" ? "禁用" : entry.mountOnStart ? "初始挂载" : "可用", " ", /* @__PURE__ */ react.createElement("code", null, entry.library, "/", entry.name)))))), /* @__PURE__ */ react.createElement("fieldset", null, /* @__PURE__ */ react.createElement("legend", null, "新增或替换运行时库"), /* @__PURE__ */ react.createElement("label", null, "库 ID ", /* @__PURE__ */ react.createElement("input", {
			value: form.id,
			onChange: (event) => edit({
				...form,
				id: event.target.value
			})
		})), /* @__PURE__ */ react.createElement("label", null, "库位置 ", /* @__PURE__ */ react.createElement("input", {
			value: form.path,
			onChange: (event) => edit({
				...form,
				path: event.target.value
			})
		})), /* @__PURE__ */ react.createElement("label", null, "技能清单 JSON ", /* @__PURE__ */ react.createElement("textarea", {
			value: skillsJson,
			onChange: (event) => setSkillsJson(event.target.value)
		})), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online,
			onClick: () => void saveLibrary()
		}, "保存库")), /* @__PURE__ */ react.createElement("fieldset", null, /* @__PURE__ */ react.createElement("legend", null, "成员挂载"), members.map(([who, mounts]) => /* @__PURE__ */ react.createElement("div", {
			key: who,
			className: "row"
		}, /* @__PURE__ */ react.createElement("strong", null, who), mounts.length === 0 && /* @__PURE__ */ react.createElement("span", null, "没有挂载"), mounts.map((mount) => /* @__PURE__ */ react.createElement("span", {
			key: mount.library + "/" + mount.name,
			className: mount.stale ? "stale" : void 0
		}, /* @__PURE__ */ react.createElement("code", null, mount.name), " @ ", mount.library, " ", mount.stale ? "（过期，需更新挂载）" : "（有效）", /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online || mount.effective === true,
			onClick: () => void changeMemberSkill("update", who, mount.library, mount.name)
		}, "更新挂载"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online,
			onClick: () => void changeMemberSkill("unmount", who, mount.library, mount.name)
		}, "卸载"))))), /* @__PURE__ */ react.createElement("div", { className: "row" }, /* @__PURE__ */ react.createElement("input", {
			"aria-label": "成员 ID",
			placeholder: "成员 ID",
			value: member,
			onChange: (event) => setMember(event.target.value)
		}), /* @__PURE__ */ react.createElement("select", {
			"aria-label": "运行时库",
			value: library,
			onChange: (event) => setLibrary(event.target.value)
		}, /* @__PURE__ */ react.createElement("option", { value: "" }, "选择库"), libraries.map((item) => /* @__PURE__ */ react.createElement("option", {
			key: item.id,
			value: item.id
		}, item.id))), /* @__PURE__ */ react.createElement("input", {
			"aria-label": "技能名",
			placeholder: "技能名",
			value: name,
			onChange: (event) => setName(event.target.value)
		}), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy || !online,
			onClick: () => void changeMemberSkill("mount", member, library, name)
		}, "挂载"))));
	}
	//#endregion
	//#region packages/client/src/ui/WorkPulse.tsx
	const clock = new Intl.DateTimeFormat("zh-CN", {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit"
	});
	function Density({ samples }) {
		const last = samples.at(-1);
		if (!last) return /* @__PURE__ */ react.createElement("p", { className: "pulse-foot-note" }, "还没有可显示的工作记录。");
		const end = Math.floor(last.at / 6e4);
		const values = new Map(samples.map((s) => [Math.floor(s.at / 6e4), s]));
		const slots = Array.from({ length: 60 }, (_, i) => values.get(end - 59 + i));
		const peak = Math.max(...samples.map((s) => s.active));
		const scale = Math.max(2, Math.ceil(peak / 2) * 2);
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("div", { className: "pulse-top" }, /* @__PURE__ */ react.createElement("div", { className: "pulse-legend" }, /* @__PURE__ */ react.createElement("span", { className: "legend-item" }, /* @__PURE__ */ react.createElement("span", { className: "legend-swatch live" }), "在办成员"), /* @__PURE__ */ react.createElement("span", { className: "legend-item" }, /* @__PURE__ */ react.createElement("span", { className: "legend-swatch waiting" }), "其中等待授权")), /* @__PURE__ */ react.createElement("span", { className: "pulse-foot-note" }, "最近 60 分钟")), /* @__PURE__ */ react.createElement("div", {
			className: "density-chart",
			role: "img",
			"aria-label": "在办成员随时间的变化，峰值 " + peak + " 位，最近一次采样 " + samples.at(-1)?.active + " 位"
		}, /* @__PURE__ */ react.createElement("div", {
			className: "density-yaxis",
			"aria-hidden": "true"
		}, [
			scale,
			scale / 2,
			0
		].map((v) => /* @__PURE__ */ react.createElement("span", {
			key: v,
			className: "density-ylabel"
		}, v))), /* @__PURE__ */ react.createElement("div", { className: "density-main" }, /* @__PURE__ */ react.createElement("div", { className: "density-plot" }, /* @__PURE__ */ react.createElement("span", { className: "density-gridline" }), /* @__PURE__ */ react.createElement("div", { className: "density-bars" }, slots.map((s, i) => !s ? /* @__PURE__ */ react.createElement("span", {
			className: "density-col",
			"aria-hidden": "true",
			key: "gap" + i
		}) : /* @__PURE__ */ react.createElement("span", {
			key: s.at,
			className: "density-col",
			title: clock.format(s.at) + " · " + s.active + " 位在办，" + s.waiting + " 位等待授权"
		}, /* @__PURE__ */ react.createElement("span", {
			className: "density-bar",
			style: { height: s.active ? 100 * s.active / scale + "%" : "2px" }
		}, s.waiting > 0 && /* @__PURE__ */ react.createElement("span", {
			className: "density-wait",
			style: { height: 100 * s.waiting / s.active + "%" }
		}))))), /* @__PURE__ */ react.createElement("span", { className: "density-now" })), /* @__PURE__ */ react.createElement("div", {
			className: "density-axis",
			"aria-hidden": "true"
		}, [
			1,
			.75,
			.5,
			.25,
			0
		].map((ratio) => /* @__PURE__ */ react.createElement("span", {
			key: ratio,
			className: "density-tick" + (ratio ? "" : " now")
		}, ratio ? Math.round(60 * ratio) + "m" : "最近"))))));
	}
	function WorkPulse({ samples, members, idle, hideList, total, waiting, focus, showCrew, boundaries }) {
		const roster = members.slice(0, 24);
		const additional = total === null ? null : total - roster.length;
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("div", { className: "section-head" }, /* @__PURE__ */ react.createElement("h2", { className: "section-title" }, "工作脉冲"), /* @__PURE__ */ react.createElement("span", { className: "section-note" }, "按时间查看在办人数和等待授权人数")), /* @__PURE__ */ react.createElement("section", {
			className: "pulse-card",
			"aria-label": "工作脉冲"
		}, /* @__PURE__ */ react.createElement("div", { className: "pulse-wrap" }, /* @__PURE__ */ react.createElement(Density, { samples }), /* @__PURE__ */ react.createElement("div", { className: "roster-strip" }, /* @__PURE__ */ react.createElement("div", { className: "roster-head" }, /* @__PURE__ */ react.createElement("span", { className: "roster-title" }, "当前在办 ", /* @__PURE__ */ react.createElement("strong", null, total ?? "—"), " 位"), waiting !== null && waiting > 0 && /* @__PURE__ */ react.createElement("span", { className: "roster-wait" }, "等待授权 ", waiting, " 位"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn roster-link",
			onClick: showCrew
		}, "成员列表 ", /* @__PURE__ */ react.createElement(Icon, {
			name: "arrowRight",
			size: 12
		}))), /* @__PURE__ */ react.createElement("div", { className: "roster-dots" }, roster.map((person) => /* @__PURE__ */ react.createElement("button", {
			key: person.id,
			type: "button",
			title: person.name + " · " + person.role,
			className: "roster-chip" + (person.waiting ? " waiting" : ""),
			"aria-label": "查看 " + person.name + " 的详情，" + person.state,
			onClick: () => focus(person.id)
		}, /* @__PURE__ */ react.createElement("span", { className: "avatar" }, Array.from(person.name)[0]))), additional !== null && additional > 0 && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "roster-chip roster-overflow",
			"aria-label": "查看其余 " + additional + " 位在办成员",
			onClick: showCrew
		}, "+", additional), total === 0 && /* @__PURE__ */ react.createElement("span", { className: "roster-empty" }, "当前没有在办成员。")))), /* @__PURE__ */ react.createElement("div", { className: "pulse-foot" }, /* @__PURE__ */ react.createElement("span", { className: "pulse-foot-note" }, "仅统计在办成员。空白时段没有采样。"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			onClick: boundaries
		}, /* @__PURE__ */ react.createElement(Icon, {
			name: "shield",
			size: 13
		}), "当前边界"))), !hideList && /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("div", { className: "section-head" }, /* @__PURE__ */ react.createElement("h2", { className: "section-title" }, total === 0 && idle.length ? "在场成员" : "此刻"), /* @__PURE__ */ react.createElement("span", { className: "section-note" }, "点击成员查看详情")), /* @__PURE__ */ react.createElement("div", { className: "now-list" }, (total === 0 ? idle : members).slice(0, 5).map((p) => /* @__PURE__ */ react.createElement("button", {
			key: p.id,
			type: "button",
			className: "now-row" + (p.waiting ? " waiting" : ""),
			onClick: () => focus(p.id)
		}, /* @__PURE__ */ react.createElement("span", { className: "avatar" }, Array.from(p.name)[0]), /* @__PURE__ */ react.createElement("span", { className: "now-main" }, /* @__PURE__ */ react.createElement("span", { className: "now-line-one" }, /* @__PURE__ */ react.createElement("span", { className: "now-name" }, p.name), /* @__PURE__ */ react.createElement("span", { className: "now-role" }, p.role)), /* @__PURE__ */ react.createElement("span", { className: "now-action" }, p.action)), /* @__PURE__ */ react.createElement("span", { className: "now-right" }, /* @__PURE__ */ react.createElement("span", { className: "now-state " + (p.waiting ? "blocked" : total ? "working" : "") }, p.state)))), total === 0 && /* @__PURE__ */ react.createElement("p", { className: "now-empty" }, "可以在 Leader 会话中分配工作。"), total !== null && total > 5 && /* @__PURE__ */ react.createElement("div", { className: "now-more" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			onClick: showCrew
		}, "查看全部 ", total, " 位在办成员")))));
	}
	//#endregion
	//#region packages/client/src/ui/Invite.tsx
	const styles = `
.dsh-invite-dialog { position:fixed; inset:0; box-sizing:border-box; width:min(calc(100vw - 24px), 520px); max-width:calc(100vw - 24px); max-height:calc(100vh - 24px); max-height:calc(100dvh - 24px); margin:auto; padding:0; overflow:hidden; border:1px solid var(--dsh-invite-border); border-radius:10px; background:var(--dsh-invite-bg); color:var(--dsh-invite-text); box-shadow:0 12px 32px rgba(0,0,0,.18); font-family:inherit; font-size:14px; line-height:1.5; color-scheme:light dark; --dsh-invite-bg:#fff; --dsh-invite-surface:#f6f7f8; --dsh-invite-text:#1f2328; --dsh-invite-muted:#59636e; --dsh-invite-border:#d0d7de; --dsh-invite-hover:#eef1f3; --dsh-invite-primary:#24292f; --dsh-invite-on-primary:#fff; --dsh-invite-focus:#57606a; --dsh-invite-error:#a4262c; }
.dsh-invite-dialog[open] { display:flex; flex-direction:column; } .dsh-invite-dialog::backdrop { background:rgba(0,0,0,.44); }
.dsh-invite-dialog *, .dsh-invite-dialog *::before, .dsh-invite-dialog *::after { box-sizing:border-box; }
.dsh-invite-body { flex:1 1 auto; min-height:0; padding:20px; overflow-y:auto; overscroll-behavior:contain; }
.dsh-invite-head, .dsh-invite-actions { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.dsh-invite-title { margin:0; font-size:18px; line-height:1.35; font-weight:600; } .dsh-invite-capacity { flex:none; color:var(--dsh-invite-muted); font-size:13px; }
.dsh-invite-lead, .dsh-invite-note, .dsh-invite-empty, .dsh-invite-description { margin:8px 0 0; color:var(--dsh-invite-muted); font-size:13px; overflow-wrap:anywhere; }
.dsh-invite-section { min-width:0; margin:16px 0 0; padding:0; border:0; } .dsh-invite-legend { margin:0 0 8px; padding:0; font-size:13px; font-weight:600; }
.dsh-invite-options { display:grid; gap:6px; max-height:196px; overflow-y:auto; }
.dsh-invite-option { display:flex; align-items:flex-start; gap:10px; min-height:44px; padding:9px 11px; border:1px solid var(--dsh-invite-border); border-radius:6px; background:var(--dsh-invite-bg); cursor:pointer; }
.dsh-invite-option:hover { background:var(--dsh-invite-hover); } .dsh-invite-option.is-selected { border-color:var(--dsh-invite-text); background:var(--dsh-invite-surface); }
.dsh-invite-option input { flex:none; width:18px; height:18px; margin:1px 0 0; accent-color:var(--dsh-invite-primary); }
.dsh-invite-option-title, .dsh-invite-detail-title { font-weight:600; overflow-wrap:anywhere; } .dsh-invite-option-title, .dsh-invite-option-meta { display:block; } .dsh-invite-option-copy { min-width:0; } .dsh-invite-option-meta { color:var(--dsh-invite-muted); font-size:12px; overflow-wrap:anywhere; }
.dsh-invite-detail { margin-top:12px; padding:12px; border:1px solid var(--dsh-invite-border); border-radius:6px; background:var(--dsh-invite-surface); } .dsh-invite-detail-title { margin:0; font-size:14px; }
.dsh-invite-facts { display:grid; grid-template-columns:max-content minmax(0, 1fr); gap:6px 12px; margin:10px 0 0; } .dsh-invite-facts dt { color:var(--dsh-invite-muted); } .dsh-invite-facts dd { min-width:0; margin:0; overflow-wrap:anywhere; }
.dsh-invite-error { margin:12px 0 0; color:var(--dsh-invite-error); font-weight:600; overflow-wrap:anywhere; } .dsh-invite-status { min-height:21px; margin:10px 0 0; color:var(--dsh-invite-muted); font-size:13px; }
.dsh-invite-actions { flex:none; justify-content:flex-end; padding:12px 20px; border-top:1px solid var(--dsh-invite-border); }
.dsh-invite-button { min-height:40px; padding:8px 14px; border:1px solid var(--dsh-invite-border); border-radius:6px; background:var(--dsh-invite-bg); color:var(--dsh-invite-text); font:inherit; cursor:pointer; } .dsh-invite-button:hover:not(:disabled) { background:var(--dsh-invite-hover); }
.dsh-invite-button-primary { border-color:var(--dsh-invite-primary); background:var(--dsh-invite-primary); color:var(--dsh-invite-on-primary); } .dsh-invite-button-primary:hover:not(:disabled) { background:#111418; }
.dsh-invite-button:disabled, .dsh-invite-option:has(input:disabled) { cursor:not-allowed; opacity:.55; } .dsh-invite-option:has(input:disabled):hover { background:var(--dsh-invite-bg); }
.dsh-invite-dialog :focus-visible { outline:2px solid var(--dsh-invite-focus); outline-offset:2px; }
@media (prefers-color-scheme: dark) { .dsh-invite-dialog { --dsh-invite-bg:#1c1d1f; --dsh-invite-surface:#25272a; --dsh-invite-text:#f0f1f3; --dsh-invite-muted:#a9afb7; --dsh-invite-border:#44484d; --dsh-invite-hover:#2d3034; --dsh-invite-primary:#f0f1f3; --dsh-invite-on-primary:#17181a; --dsh-invite-focus:#b8c0ca; --dsh-invite-error:#ffb4ab; } .dsh-invite-button-primary:hover:not(:disabled) { background:#fff; } .dsh-invite-dialog::backdrop { background:rgba(0,0,0,.64); } }
@media (max-width: 480px) { .dsh-invite-dialog { width:calc(100vw - 16px); max-width:calc(100vw - 16px); max-height:calc(100vh - 16px); max-height:calc(100dvh - 16px); } .dsh-invite-body { padding:16px; } .dsh-invite-head { align-items:flex-start; flex-wrap:wrap; gap:2px 12px; } .dsh-invite-options { max-height:168px; } .dsh-invite-actions { padding:12px 16px; flex-direction:column; } .dsh-invite-button { width:100%; min-height:44px; } }
`;
	function InviteRolePicker({ id, roles, selectedRoleId, busy, select }) {
		return /* @__PURE__ */ react.createElement("fieldset", {
			className: "dsh-invite-section",
			disabled: busy
		}, /* @__PURE__ */ react.createElement("legend", { className: "dsh-invite-legend" }, "选择角色"), roles.length === 0 ? /* @__PURE__ */ react.createElement("p", { className: "dsh-invite-empty" }, "当前没有可添加的角色。") : /* @__PURE__ */ react.createElement("div", { className: "dsh-invite-options" }, roles.map((role) => {
			const checked = selectedRoleId === role.id;
			const model = role.model.trim() || "未指定";
			const blocked = Boolean(role.disabledReason?.trim());
			return /* @__PURE__ */ react.createElement("label", {
				key: role.id,
				className: `dsh-invite-option${checked ? " is-selected" : ""}`
			}, /* @__PURE__ */ react.createElement("input", {
				type: "radio",
				name: `${id}-role`,
				value: role.id,
				checked,
				disabled: busy,
				"aria-label": `${role.title}，模型 ${model}${blocked ? "，当前不可用" : ""}`,
				onChange: () => select(role.id)
			}), /* @__PURE__ */ react.createElement("span", { className: "dsh-invite-option-copy" }, /* @__PURE__ */ react.createElement("span", { className: "dsh-invite-option-title" }, role.title), /* @__PURE__ */ react.createElement("span", { className: "dsh-invite-option-meta" }, "模型：", model, blocked ? " · 当前不可用" : "")));
		})));
	}
	function InviteRoleDetail({ id, selectedRole, disabledReason }) {
		const permissions = selectedRole?.permissions.map((item) => item.trim()).filter(Boolean).join("、") || "无额外权限";
		return /* @__PURE__ */ react.createElement("section", {
			className: "dsh-invite-detail",
			"aria-live": "polite",
			"aria-atomic": "true",
			"aria-labelledby": `${id}-detail`
		}, /* @__PURE__ */ react.createElement("h3", {
			id: `${id}-detail`,
			className: "dsh-invite-detail-title"
		}, selectedRole ? selectedRole.title : "未选择角色"), selectedRole ? /* @__PURE__ */ react.createElement(react.Fragment, null, selectedRole.description.trim() ? /* @__PURE__ */ react.createElement("p", { className: "dsh-invite-description" }, selectedRole.description) : null, /* @__PURE__ */ react.createElement("dl", { className: "dsh-invite-facts" }, /* @__PURE__ */ react.createElement("dt", null, "模型"), /* @__PURE__ */ react.createElement("dd", null, selectedRole.model.trim() || "未指定"), /* @__PURE__ */ react.createElement("dt", null, "权限摘要"), /* @__PURE__ */ react.createElement("dd", null, permissions), disabledReason ? /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("dt", null, "不可用原因"), /* @__PURE__ */ react.createElement("dd", null, disabledReason)) : null)) : /* @__PURE__ */ react.createElement("p", { className: "dsh-invite-description" }, "请选择一个角色查看说明。"));
	}
	function Invite(props) {
		const id = react.useId();
		const dialogRef = react.useRef(null);
		const previousFocusRef = react.useRef(null);
		const submittedRef = react.useRef(false);
		const closingRef = react.useRef(false);
		const [selectedId, setSelectedId] = react.useState(() => props.roles.find((role) => !role.disabledReason?.trim())?.id ?? props.roles[0]?.id ?? null);
		const selectedRole = props.roles.find((role) => role.id === selectedId) ?? props.roles.find((role) => !role.disabledReason?.trim()) ?? props.roles[0];
		const slots = Number.isFinite(props.remaining) ? Math.max(0, Math.floor(props.remaining)) : 0;
		const error = props.error?.trim();
		const disabledReason = selectedRole?.disabledReason?.trim();
		const canAdd = Boolean(selectedRole && !disabledReason && slots > 0 && !props.busy);
		const status = props.busy ? "正在添加成员，请稍候…" : props.roles.length === 0 ? "当前没有可添加的角色。" : slots === 0 ? "可用名额已用完，无法添加新成员。" : disabledReason ? `不可添加：${disabledReason}` : "";
		react.useEffect(() => {
			const dialog = dialogRef.current;
			if (!dialog) return;
			const previous = document.activeElement;
			previousFocusRef.current = previous instanceof HTMLElement && previous !== document.body ? previous : null;
			if (typeof dialog.showModal === "function") {
				if (!dialog.open) dialog.showModal();
			} else dialog.setAttribute("open", "");
			(dialog.querySelector("input[type=\"radio\"]:checked:not(:disabled)") ?? dialog).focus();
			return () => {
				if (dialog.open && typeof dialog.close === "function") dialog.close();
				const target = previousFocusRef.current;
				if (target?.isConnected) target.focus();
			};
		}, []);
		react.useEffect(() => {
			if (!props.busy) submittedRef.current = false;
		}, [props.busy, props.error]);
		const cancel = () => {
			if (props.busy || closingRef.current) return;
			closingRef.current = true;
			props.cancel();
		};
		const handleCancel = (event) => {
			event.preventDefault();
			cancel();
		};
		const select = (roleId) => {
			if (props.busy) return;
			submittedRef.current = false;
			setSelectedId(roleId);
		};
		const submit = () => {
			if (!canAdd || submittedRef.current || !selectedRole) return;
			submittedRef.current = true;
			props.add(selectedRole.id);
		};
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("style", null, styles), /* @__PURE__ */ react.createElement("dialog", {
			ref: dialogRef,
			className: "dsh-invite-dialog",
			"aria-labelledby": `${id}-title`,
			"aria-describedby": `${id}-lead ${id}-note`,
			"aria-busy": props.busy,
			tabIndex: -1,
			onCancel: handleCancel
		}, /* @__PURE__ */ react.createElement("div", { className: "dsh-invite-body" }, /* @__PURE__ */ react.createElement("div", { className: "dsh-invite-head" }, /* @__PURE__ */ react.createElement("h2", {
			id: `${id}-title`,
			className: "dsh-invite-title"
		}, "添加新成员"), /* @__PURE__ */ react.createElement("span", { className: "dsh-invite-capacity" }, slots === Number.MAX_SAFE_INTEGER ? "名额不限" : "还可添加 " + slots + " 人")), /* @__PURE__ */ react.createElement("p", {
			id: `${id}-lead`,
			className: "dsh-invite-lead"
		}, "成员创建后会保持空闲，直到你或 Leader 分派工作。"), /* @__PURE__ */ react.createElement(InviteRolePicker, {
			id,
			roles: props.roles,
			selectedRoleId: selectedRole?.id ?? null,
			busy: props.busy,
			select
		}), /* @__PURE__ */ react.createElement(InviteRoleDetail, {
			id,
			selectedRole,
			disabledReason
		}), /* @__PURE__ */ react.createElement("p", {
			id: `${id}-note`,
			className: "dsh-invite-note"
		}, "新成员有自己的会话。如果想让已有成员继续工作，请从成员列表打开。"), error ? /* @__PURE__ */ react.createElement("p", {
			className: "dsh-invite-error",
			role: "alert"
		}, /* @__PURE__ */ react.createElement("strong", null, "添加失败："), error) : null, /* @__PURE__ */ react.createElement("p", {
			className: "dsh-invite-status",
			role: "status",
			"aria-live": "polite"
		}, status)), /* @__PURE__ */ react.createElement("div", { className: "dsh-invite-actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "dsh-invite-button",
			disabled: props.busy,
			onClick: cancel
		}, "取消"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "dsh-invite-button dsh-invite-button-primary",
			disabled: !canAdd,
			"aria-busy": props.busy,
			onClick: submit
		}, props.busy ? "正在添加…" : "确认添加"))));
	}
	//#endregion
	//#region packages/client/src/ui/Board.tsx
	function Board({ team, sessionId, refresh, visit, online, syncing }) {
		const [mode, select] = react.useState(null);
		const [busy, pending] = react.useState(false);
		const [error, fail] = react.useState("");
		const [selected, inspect] = react.useState();
		const roster = people(team, online);
		const person = roster.find((m) => m.id === selected);
		const names = new Map(roster.map((m) => [m.id, m.name]));
		const { reviews } = team;
		const active = roster.filter((m) => m.active);
		const archived = roster.filter((m) => m.archived);
		const leader = sessionId === team.leaderSessionId;
		const dismiss = () => {
			select(null);
			fail("");
		};
		const focus = (id) => {
			inspect(id);
			select(null);
		};
		const add = async (template) => {
			pending(true);
			fail("");
			try {
				await rpc("hire", {
					team: team.team,
					workspace: team.workspace,
					revision: team.revision,
					template
				});
				dismiss();
			} catch (e) {
				fail(reason(e));
			} finally {
				pending(false);
				refresh();
			}
		};
		const storageKey = "dsh-agent-team.view." + team.leaderSessionId + "." + sessionId;
		const eventList = {
			events: team.events,
			names,
			focus,
			storageKey: storageKey + ".events"
		};
		function panel(kind) {
			if (kind === "active" || kind === "members") return /* @__PURE__ */ react.createElement(MemberList, {
				members: roster,
				activeOnly: kind === "active",
				focus
			});
			return /* @__PURE__ */ react.createElement(ReviewList, {
				kind,
				team,
				names,
				refresh,
				online
			});
		}
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement(TeamView, {
			storageKey,
			active: true,
			team: {
				title: team.name,
				id: team.team,
				workspace: team.workspace,
				goal: team.description,
				generation: team.generation,
				preset: leader ? "Leader 会话" : "成员会话",
				mode: team.mode,
				managed: team.managed,
				blueprint: team.blueprint,
				revision: team.blueprintRevision
			},
			counts: {
				members: roster.length - archived.length,
				active: active.length,
				pending: reviews.pendingCount,
				resolved: reviews.resolvedCount,
				archived: archived.length
			},
			singleDecision: reviews.resolved.length === 1 ? decisionLabel(reviews.resolved[0]) : void 0,
			online,
			syncing,
			syncText: syncing ? "正在更新" : online ? "已同步" : "已离线",
			boundaries: () => select(mode === "info" ? null : "info"),
			refresh,
			panel,
			backToLeader: leader ? void 0 : () => void visit(),
			detail: person && /* @__PURE__ */ react.createElement(MemberDetail, {
				key: person.id,
				member: person,
				lifecycle: leader && team.memberLifecycle && person.status !== "DISPOSED" ? /* @__PURE__ */ react.createElement(MemberActions, {
					key: person.status,
					team,
					member: person,
					online,
					refresh
				}) : null,
				close: () => inspect(void 0),
				enter: online && !person.archived ? () => void visit(person.id) : void 0
			}),
			addMember: leader && team.remaining > 0 ? () => select("invite") : void 0,
			overview: (show, expanded) => /* @__PURE__ */ react.createElement(react.Fragment, null, mode === "info" && /* @__PURE__ */ react.createElement(TeamBoundaries, {
				team,
				close: dismiss
			}), leader && /* @__PURE__ */ react.createElement(SkillsPanel, {
				team,
				online,
				refresh
			}), /* @__PURE__ */ react.createElement(WorkPulse, {
				samples: team.samples,
				members: active,
				idle: roster.filter((m) => !m.archived),
				hideList: expanded === "members" || expanded === "active",
				total: active.length,
				waiting: reviews.complete ? active.filter((m) => m.waiting).length : null,
				focus,
				showCrew: show,
				boundaries: () => select("info")
			}), expanded !== "pending" && reviews.pending.length > 0 && panel("pending")),
			events: /* @__PURE__ */ react.createElement(TeamEvents, eventList)
		}), mode === "invite" && /* @__PURE__ */ react.createElement(Invite, {
			roles: team.roles.map((r) => ({
				id: r.id,
				title: r.title,
				description: r.remaining > 0 ? "当前可添加 " + r.remaining + " 名" + r.title : "该角色的名额已用完",
				model: r.provider + "/" + r.model,
				permissions: toolNames(r.tools),
				disabledReason: !r.tools ? "角色工具不可用" : r.remaining === 0 ? "名额已满" : void 0
			})),
			busy,
			remaining: team.remaining,
			error,
			cancel: dismiss,
			add
		}));
	}
	function ReviewList({ kind, team, names, refresh, online }) {
		const { reviews } = team;
		const rows = kind === "pending" ? reviews.pending : reviews.resolved;
		return /* @__PURE__ */ react.createElement("div", {
			className: "review-rows dsh-team-reviews",
			role: "region",
			"aria-label": kind === "pending" ? "待我审批" : "已裁决"
		}, /* @__PURE__ */ react.createElement("style", null, reviewStyles), !reviews.complete && /* @__PURE__ */ react.createElement("p", { role: "status" }, "部分会话尚未恢复，审批记录可能不完整。"), reviews.complete && !rows.length && /* @__PURE__ */ react.createElement("p", null, kind === "pending" ? "暂无待处理的审批。" : "暂无已处理的审批。"), rows.map((row) => /* @__PURE__ */ react.createElement(Intervention, {
			key: row.id + "/" + row.revision,
			row,
			target: team,
			refresh,
			online,
			name: names.get(row.requester) ?? "团队成员"
		})));
	}
	function TeamBoundaries({ team, close }) {
		return /* @__PURE__ */ react.createElement("section", { className: "inline-panel" }, /* @__PURE__ */ react.createElement("h2", null, "团队边界"), /* @__PURE__ */ react.createElement("p", { style: { overflowWrap: "anywhere" } }, team.backend, " · ", team.workspace), team.roles.map((role) => /* @__PURE__ */ react.createElement("p", { key: role.id }, role.title, " · ", toolNames(role.tools).join("、"))), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			onClick: close,
			className: "mini-btn"
		}, "收起边界"));
	}
	function MemberDetail({ member, close, enter, lifecycle }) {
		const region = react.useRef(null);
		react.useLayoutEffect(() => {
			const trigger = document.activeElement;
			region.current?.focus({ preventScroll: true });
			region.current?.scrollIntoView({ block: "nearest" });
			return () => {
				if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
			};
		}, []);
		return /* @__PURE__ */ react.createElement("section", {
			"aria-label": "成员详情",
			className: "inline-panel member-detail",
			ref: region,
			tabIndex: -1,
			onKeyDown: (e) => {
				if (e.key === "Escape" && !e.nativeEvent.isComposing) {
					e.stopPropagation();
					close();
				}
			}
		}, /* @__PURE__ */ react.createElement("div", { className: "panel-head" }, /* @__PURE__ */ react.createElement("h2", { className: "panel-title" }, member.name), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "mini-btn",
			onClick: close
		}, "收起详情")), /* @__PURE__ */ react.createElement("div", { className: "panel-tools" }, /* @__PURE__ */ react.createElement("span", null, member.role, " · ", member.state), member.action && /* @__PURE__ */ react.createElement("span", null, member.action), lifecycle, enter && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "btn btn-primary btn-sm",
			onClick: enter
		}, "进入成员会话")), /* @__PURE__ */ react.createElement("p", { className: "section-note" }, "工作区的文件变化也可能来自其他进程。请对照成员会话中的工具记录确认来源。"));
	}
	//#endregion
	//#region packages/client/src/ui/history-theme.ts
	const HISTORY_STYLES = `
.tm-hist {
  --tm-hist-bg: #ffffff;
  --tm-hist-surface: #f7f8fa;
  --tm-hist-hover: #eef1f5;
  --tm-hist-selected: #edf4ff;
  --tm-hist-border: #dfe4ea;
  --tm-hist-border-strong: #b9c2cd;
  --tm-hist-text: #18212b;
  --tm-hist-muted: #64707d;
  --tm-hist-accent: #2563eb;
  --tm-hist-accent-hover: #1d4ed8;
  --tm-hist-on-accent: #ffffff;
  --tm-hist-danger: #b42318;
  --tm-hist-focus: rgba(37, 99, 235, 0.18);
  color-scheme: light;
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  min-width: 0;
  max-height: min(76vh, 720px);
  padding: 2px;
  color: var(--tm-hist-text);
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  text-align: left;
}

@media (prefers-color-scheme: dark) {
  .tm-hist {
    --tm-hist-bg: #17191d;
    --tm-hist-surface: #1d2026;
    --tm-hist-hover: #272c35;
    --tm-hist-selected: #1b2d4d;
    --tm-hist-border: #343b46;
    --tm-hist-border-strong: #556170;
    --tm-hist-text: #eef1f5;
    --tm-hist-muted: #9da8b6;
    --tm-hist-accent: #78a9ff;
    --tm-hist-accent-hover: #94b8ff;
    --tm-hist-on-accent: #0b1220;
    --tm-hist-danger: #ff9b91;
    --tm-hist-focus: rgba(120, 169, 255, 0.32);
    color-scheme: dark;
  }
}

.tm-hist *,
.tm-hist *::before,
.tm-hist *::after {
  box-sizing: border-box;
}

.tm-hist__header {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.tm-hist__heading {
  min-width: 0;
}

.tm-hist__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: -0.01em;
}

.tm-hist__subtitle {
  margin: 4px 0 0;
  color: var(--tm-hist-muted);
  font-size: 13px;
  line-height: 1.55;
}

.tm-hist__button {
  appearance: none;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--tm-hist-border);
  border-radius: 8px;
  background: var(--tm-hist-bg);
  color: var(--tm-hist-text);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.tm-hist__button:hover:not(:disabled) {
  background: var(--tm-hist-hover);
  border-color: var(--tm-hist-border-strong);
}

.tm-hist__button:focus-visible {
  outline: 2px solid var(--tm-hist-accent);
  outline-offset: 2px;
}

.tm-hist__button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tm-hist__button--primary {
  border-color: var(--tm-hist-accent);
  background: var(--tm-hist-accent);
  color: var(--tm-hist-on-accent);
}

.tm-hist__button--primary:hover:not(:disabled) {
  border-color: var(--tm-hist-accent-hover);
  background: var(--tm-hist-accent-hover);
}

.tm-hist__toolbar {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.tm-hist__search {
  position: relative;
  flex: 1 1 220px;
  min-width: 0;
}

.tm-hist__visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.tm-hist__input {
  appearance: none;
  display: block;
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--tm-hist-border);
  border-radius: 8px;
  outline: none;
  background: var(--tm-hist-bg);
  color: var(--tm-hist-text);
  font: inherit;
  font-size: 13px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.tm-hist__input::placeholder {
  color: var(--tm-hist-muted);
  opacity: 0.85;
}

.tm-hist__input:hover:not(:disabled) {
  border-color: var(--tm-hist-border-strong);
}

.tm-hist__input:focus {
  border-color: var(--tm-hist-accent);
  box-shadow: 0 0 0 3px var(--tm-hist-focus);
}

.tm-hist__input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.tm-hist__count {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  color: var(--tm-hist-muted);
  font-size: 12px;
  white-space: nowrap;
}

.tm-hist__results {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--tm-hist-border);
  border-radius: 10px;
  background: var(--tm-hist-surface);
  scrollbar-width: thin;
  scrollbar-color: var(--tm-hist-border-strong) transparent;
}

.tm-hist__results--grouped {
  display: flex;
  flex-direction: column;
}

.tm-hist__group {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.tm-hist__group + .tm-hist__group {
  border-top: 1px solid var(--tm-hist-border);
}

.tm-hist__group-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--tm-hist-border);
  background: var(--tm-hist-bg);
}

.tm-hist__group-title {
  margin: 0;
  color: var(--tm-hist-text);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
}

.tm-hist__group-count {
  flex: none;
  color: var(--tm-hist-muted);
  font-size: 12px;
  line-height: 1.45;
  white-space: nowrap;
}

.tm-hist__group .tm-hist__state,
.tm-hist__group .tm-hist__empty {
  min-height: 150px;
  padding: 20px 16px;
}

.tm-hist__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.tm-hist__item {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--tm-hist-border);
}

.tm-hist__item:last-child {
  border-bottom: 0;
}

.tm-hist__team {
  appearance: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  min-width: 0;
  padding: 12px 14px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.tm-hist__team:hover:not(:disabled) {
  background: var(--tm-hist-hover);
}

.tm-hist__team:focus-visible {
  outline: 2px solid var(--tm-hist-accent);
  outline-offset: -2px;
}

.tm-hist__team:disabled {
  opacity: 0.58;
  cursor: default;
}

.tm-hist__team[aria-busy="true"] {
  opacity: 1;
  background: var(--tm-hist-selected);
  cursor: progress;
}

.tm-hist__identity {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.tm-hist__name {
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.tm-hist__name-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tm-hist__badge {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--tm-hist-border-strong);
  border-radius: 999px;
  color: var(--tm-hist-muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
}

.tm-hist__meta {
  min-width: 0;
  color: var(--tm-hist-muted);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.tm-hist__session {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--tm-hist-hover);
  color: var(--tm-hist-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  overflow-wrap: anywhere;
}

.tm-hist__action {
  flex: none;
  color: var(--tm-hist-accent);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.tm-hist__open-error {
  margin: 0;
  padding: 0 14px 12px;
  color: var(--tm-hist-danger);
  font-size: 12px;
}

.tm-hist__state,
.tm-hist__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 220px;
  padding: 28px 20px;
  color: var(--tm-hist-muted);
  font-size: 13px;
  text-align: center;
}

.tm-hist__state {
  flex-direction: row;
}

.tm-hist__state--error {
  flex-direction: column;
}

.tm-hist__state-text {
  margin: 0;
  color: var(--tm-hist-text);
}

.tm-hist__spinner {
  display: inline-block;
  width: 15px;
  height: 15px;
  border: 2px solid var(--tm-hist-border);
  border-top-color: var(--tm-hist-accent);
  border-radius: 50%;
  animation: tm-hist-spin 0.8s linear infinite;
}

.tm-hist__empty-title {
  margin: 0;
  color: var(--tm-hist-text);
  font-size: 14px;
  font-weight: 600;
}

.tm-hist__empty-text {
  max-width: 36ch;
  margin: 0;
  line-height: 1.6;
}

.tm-hist__empty .tm-hist__button {
  margin-top: 8px;
}

.tm-hist__footer {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.tm-hist__more {
  min-width: 156px;
}

.tm-hist__more-error {
  margin: 0;
  color: var(--tm-hist-danger);
  font-size: 12px;
  text-align: center;
}

.tm-hist__end {
  margin: 0;
  color: var(--tm-hist-muted);
  font-size: 12px;
  text-align: center;
}

@keyframes tm-hist-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 520px) {
  .tm-hist {
    gap: 12px;
    max-height: min(82vh, 720px);
  }

  .tm-hist__header {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .tm-hist__header .tm-hist__button {
    align-self: flex-start;
  }

  .tm-hist__toolbar {
    align-items: flex-start;
    gap: 8px;
  }

  .tm-hist__search {
    flex-basis: 100%;
  }

  .tm-hist__count {
    min-height: 20px;
  }

  .tm-hist__group-header {
    padding: 10px 12px;
  }

  .tm-hist__team {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 12px;
  }

  .tm-hist__action {
    white-space: normal;
  }

  .tm-hist__open-error {
    padding: 0 12px 12px;
  }

  .tm-hist__state,
  .tm-hist__empty {
    min-height: 190px;
    padding: 24px 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tm-hist *,
  .tm-hist *::before,
  .tm-hist *::after {
    transition: none !important;
  }

  .tm-hist__spinner {
    animation: none;
  }
}
`;
	//#endregion
	//#region packages/client/src/ui/History.tsx
	const EMPTY_ARCHIVED = async () => [];
	const UNAVAILABLE_ARCHIVE_OPEN = async () => {
		throw new Error("TEAM_ARCHIVE_UNAVAILABLE");
	};
	const INITIAL_STATE = {
		items: [],
		total: 0,
		nextAfter: null,
		status: "loading",
		loadingMore: false,
		moreFailed: false
	};
	function appendUnique(existing, incoming) {
		const seen = new Set(existing.map((item) => item.team));
		const additions = [];
		for (const item of incoming) {
			if (seen.has(item.team)) continue;
			seen.add(item.team);
			additions.push(item);
		}
		return additions.length === 0 ? existing : [...existing, ...additions];
	}
	function readNextAfter(value, previous) {
		if (typeof value !== "number" || !Number.isFinite(value)) return null;
		if (previous !== void 0 && value === previous) return null;
		return value;
	}
	function normalizeSearch(value) {
		return value.normalize("NFKC").toLowerCase();
	}
	function archivedName(item) {
		return (typeof item.name === "string" ? item.name.trim() : "") || "未命名团队";
	}
	function archivedDate(value) {
		if (typeof value !== "string" || !value.trim()) return "未知时间";
		const time = Date.parse(value);
		if (!Number.isFinite(time)) return value;
		try {
			return new Intl.DateTimeFormat("zh-CN", {
				year: "numeric",
				month: "2-digit",
				day: "2-digit"
			}).format(time);
		} catch {
			return value;
		}
	}
	function matchesArchived(item, query) {
		if (!query) return true;
		return [
			item.name,
			item.rootSessionId,
			item.workspace,
			item.createdAt,
			item.blueprintId
		].some((value) => normalizeSearch(String(value ?? "")).includes(query));
	}
	function History(props) {
		return /* @__PURE__ */ react.createElement(HistoryView, {
			key: props.workspace,
			...props
		});
	}
	function usePages(page) {
		const [state, set] = react.useState(INITIAL_STATE);
		const current = react.useRef(0);
		const busy = react.useRef(false);
		const load = react.useCallback(async (after) => {
			if (busy.current) return;
			busy.current = true;
			const ticket = ++current.current;
			set((s) => after === void 0 ? INITIAL_STATE : {
				...s,
				loadingMore: true,
				moreFailed: false
			});
			try {
				const result = await page(after);
				if (current.current !== ticket) return;
				set((s) => ({
					items: appendUnique(after === void 0 ? [] : s.items, result.items),
					total: result.total,
					nextAfter: readNextAfter(result.nextAfter, after),
					status: "ready",
					loadingMore: false,
					moreFailed: false
				}));
			} catch {
				if (current.current !== ticket) return;
				set((s) => after === void 0 ? {
					...INITIAL_STATE,
					status: "error"
				} : {
					...s,
					loadingMore: false,
					moreFailed: true
				});
			} finally {
				if (current.current === ticket) busy.current = false;
			}
		}, [page]);
		react.useEffect(() => {
			load();
			return () => {
				current.current++;
				busy.current = false;
			};
		}, [load]);
		return {
			state,
			loadInitial: () => void load(),
			loadMore: () => {
				if (state.nextAfter !== null) load(state.nextAfter);
			}
		};
	}
	function useArchived(archived, workspace) {
		const [state, set] = react.useState({
			status: "loading",
			items: []
		});
		const current = react.useRef(0);
		const load = react.useCallback(() => {
			const ticket = ++current.current;
			set({
				status: "loading",
				items: []
			});
			archived(workspace).then((items) => {
				if (current.current === ticket) set({
					status: "ready",
					items
				});
			}, (error) => {
				if (current.current === ticket) set({
					status: "error",
					items: [],
					error: reason(error)
				});
			});
		}, [archived, workspace]);
		react.useEffect(() => {
			load();
			return () => {
				current.current++;
			};
		}, [load]);
		return {
			state,
			retry: load
		};
	}
	function HistoryToolbar({ query, searchDisabled, countLabel, onQueryChange }) {
		return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__toolbar" }, /* @__PURE__ */ react.createElement("label", { className: "tm-hist__search" }, /* @__PURE__ */ react.createElement("span", { className: "tm-hist__visually-hidden" }, "搜索已加载的团队"), /* @__PURE__ */ react.createElement("input", {
			className: "tm-hist__input",
			type: "search",
			value: query,
			onChange: (event) => onQueryChange(event.currentTarget.value),
			placeholder: "搜索已加载的团队",
			autoComplete: "off",
			spellCheck: false,
			disabled: searchDisabled
		})), /* @__PURE__ */ react.createElement("span", {
			className: "tm-hist__count",
			"aria-live": "polite"
		}, countLabel));
	}
	function HistoryRow({ item, titleId, disabled, isOpening, hasOpenError, open }) {
		return /* @__PURE__ */ react.createElement("li", { className: "tm-hist__item" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-hist__team",
			"aria-label": item.name,
			"aria-describedby": titleId + "-detail-" + item.team,
			onClick: () => {
				open(item.team);
			},
			disabled,
			"aria-busy": isOpening ? true : void 0
		}, /* @__PURE__ */ react.createElement("span", { className: "tm-hist__identity" }, /* @__PURE__ */ react.createElement("span", { className: "tm-hist__name" }, item.name), /* @__PURE__ */ react.createElement("span", {
			className: "tm-hist__meta",
			id: titleId + "-detail-" + item.team
		}, "Leader 会话：", /* @__PURE__ */ react.createElement("code", { className: "tm-hist__session" }, item.leaderSessionId))), /* @__PURE__ */ react.createElement("span", { className: "tm-hist__action" }, isOpening ? "正在打开…" : hasOpenError ? "重试打开" : "打开 Leader")), hasOpenError ? /* @__PURE__ */ react.createElement("p", {
			className: "tm-hist__open-error",
			role: "alert"
		}, "无法打开这个团队，请重试。") : null);
	}
	function ArchivedRow({ item, titleId, disabled, isOpening, hasOpenError, open }) {
		const name = archivedName(item);
		const detailId = titleId + "-archived-detail-" + item.rootSessionId;
		const badgeId = titleId + "-archived-badge-" + item.rootSessionId;
		return /* @__PURE__ */ react.createElement("li", { className: "tm-hist__item tm-hist__item--archived" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-hist__team",
			"aria-label": name,
			"aria-describedby": badgeId + " " + detailId,
			onClick: () => {
				open(item.rootSessionId);
			},
			disabled,
			"aria-busy": isOpening ? true : void 0
		}, /* @__PURE__ */ react.createElement("span", { className: "tm-hist__identity" }, /* @__PURE__ */ react.createElement("span", { className: "tm-hist__name-row" }, /* @__PURE__ */ react.createElement("span", { className: "tm-hist__name" }, name), /* @__PURE__ */ react.createElement("span", {
			className: "tm-hist__badge",
			id: badgeId
		}, "已归档")), /* @__PURE__ */ react.createElement("span", {
			className: "tm-hist__meta",
			id: detailId
		}, "旧版根会话：", /* @__PURE__ */ react.createElement("code", { className: "tm-hist__session" }, item.rootSessionId)), /* @__PURE__ */ react.createElement("span", { className: "tm-hist__meta tm-hist__meta--archived" }, "工作区：", item.workspace || "未知工作区"), /* @__PURE__ */ react.createElement("span", { className: "tm-hist__meta tm-hist__meta--archived" }, /* @__PURE__ */ react.createElement("time", { dateTime: item.createdAt || void 0 }, archivedDate(item.createdAt)), " · ", "蓝图 ", /* @__PURE__ */ react.createElement("code", { className: "tm-hist__session" }, item.blueprintId || "未知蓝图"), " · ", "成员数 ", typeof item.memberCount === "number" ? item.memberCount : "未知")), /* @__PURE__ */ react.createElement("span", { className: "tm-hist__action" }, isOpening ? "正在打开…" : hasOpenError ? "重试打开" : "打开归档会话")), hasOpenError ? /* @__PURE__ */ react.createElement("p", {
			className: "tm-hist__open-error",
			role: "alert"
		}, "无法打开这个归档团队，请重试。") : null);
	}
	function HistoryResults({ state, visibleItems, titleId, openingTeam, openErrorTeam, loadInitial, handleNewTeam, clearSearch, handleOpen, archive, visibleArchived, loadArchive, openingArchived, openErrorArchived, handleOpenArchived }) {
		const archiveItems = archive.status === "ready" ? archive.items : [];
		const showArchive = archive.status === "error" || archiveItems.length > 0;
		const searchEmpty = /* @__PURE__ */ react.createElement("div", { className: "tm-hist__empty" }, /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-title" }, "没有找到已加载的团队"), /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-text" }, state.nextAfter !== null ? "可以换个关键词，或加载更早的团队后继续搜索。" : "可以换个关键词再试试。"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-hist__button tm-hist__clear",
			onClick: clearSearch
		}, "清除搜索"));
		const newList = /* @__PURE__ */ react.createElement("ul", {
			className: "tm-hist__list",
			"aria-label": "已加载的历史团队"
		}, visibleItems.map((item) => {
			const isOpening = openingTeam === item.team;
			const hasOpenError = !isOpening && openErrorTeam === item.team;
			return /* @__PURE__ */ react.createElement(HistoryRow, {
				key: item.team,
				item,
				titleId,
				disabled: openingTeam !== null,
				isOpening,
				hasOpenError,
				open: handleOpen
			});
		}));
		const renderNew = (grouped) => {
			if (state.status === "loading") return /* @__PURE__ */ react.createElement("div", {
				className: "tm-hist__state",
				role: "status"
			}, /* @__PURE__ */ react.createElement("span", {
				className: "tm-hist__spinner",
				"aria-hidden": "true"
			}), /* @__PURE__ */ react.createElement("span", null, "正在加载历史团队…"));
			if (state.status === "error") return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__state tm-hist__state--error" }, /* @__PURE__ */ react.createElement("p", {
				className: "tm-hist__state-text",
				role: "alert"
			}, "历史团队暂时无法加载。"), /* @__PURE__ */ react.createElement("button", {
				type: "button",
				className: "tm-hist__button tm-hist__retry",
				onClick: loadInitial
			}, "重试"));
			if (state.items.length === 0) {
				if (grouped) return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__empty tm-hist__empty--group" }, /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-title" }, "还没有新版团队"), /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-text" }, "当前工作区创建新版团队后，会显示在这里。"), /* @__PURE__ */ react.createElement("button", {
					type: "button",
					className: "tm-hist__button tm-hist__button--primary",
					onClick: handleNewTeam,
					disabled: openingTeam !== null
				}, "新建团队"));
				return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__empty" }, /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-title" }, "还没有历史团队"), /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-text" }, "当前工作区创建团队后，会显示在这里。"), /* @__PURE__ */ react.createElement("button", {
					type: "button",
					className: "tm-hist__button tm-hist__button--primary",
					onClick: handleNewTeam,
					disabled: openingTeam !== null
				}, "新建团队"));
			}
			if (visibleItems.length === 0) {
				if (grouped) return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__empty tm-hist__empty--group" }, /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-title" }, "没有找到匹配的新版团队"), /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-text" }, "可以换个关键词再试试。"));
				return searchEmpty;
			}
			return newList;
		};
		if (!showArchive) return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__results" }, renderNew(false));
		if (archive.status === "ready" && state.status === "ready" && state.items.length + archiveItems.length > 0 && visibleItems.length + visibleArchived.length === 0) return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__results" }, searchEmpty);
		const archiveContent = archive.status === "error" ? /* @__PURE__ */ react.createElement("div", { className: "tm-hist__state tm-hist__state--error" }, /* @__PURE__ */ react.createElement("p", {
			className: "tm-hist__state-text",
			role: "alert"
		}, "旧版团队暂时无法加载。", archive.error), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-hist__button tm-hist__retry",
			onClick: loadArchive
		}, "重试")) : visibleArchived.length === 0 ? /* @__PURE__ */ react.createElement("div", { className: "tm-hist__empty tm-hist__empty--group" }, /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-title" }, "没有找到匹配的旧版团队"), /* @__PURE__ */ react.createElement("p", { className: "tm-hist__empty-text" }, "可以换个关键词再试试。")) : /* @__PURE__ */ react.createElement("ul", {
			className: "tm-hist__list",
			"aria-label": "旧版团队（已归档）"
		}, visibleArchived.map((item) => {
			const isOpening = openingArchived === item.rootSessionId;
			const hasOpenError = !isOpening && openErrorArchived === item.rootSessionId;
			return /* @__PURE__ */ react.createElement(ArchivedRow, {
				key: item.rootSessionId,
				item,
				titleId,
				disabled: openingArchived !== null,
				isOpening,
				hasOpenError,
				open: handleOpenArchived
			});
		}));
		return /* @__PURE__ */ react.createElement("div", { className: "tm-hist__results tm-hist__results--grouped" }, /* @__PURE__ */ react.createElement("section", {
			className: "tm-hist__group",
			"aria-labelledby": titleId + "-new-group"
		}, /* @__PURE__ */ react.createElement("header", { className: "tm-hist__group-header" }, /* @__PURE__ */ react.createElement("h3", {
			className: "tm-hist__group-title",
			id: titleId + "-new-group"
		}, "新版团队"), /* @__PURE__ */ react.createElement("span", { className: "tm-hist__group-count" }, "已载入 ", state.items.length, " 个")), renderNew(true)), /* @__PURE__ */ react.createElement("section", {
			className: "tm-hist__group",
			"aria-labelledby": titleId + "-archived-group"
		}, /* @__PURE__ */ react.createElement("header", { className: "tm-hist__group-header" }, /* @__PURE__ */ react.createElement("h3", {
			className: "tm-hist__group-title",
			id: titleId + "-archived-group"
		}, "旧版团队（已归档）"), /* @__PURE__ */ react.createElement("span", { className: "tm-hist__group-count" }, archive.status === "error" ? "暂时无法加载" : `已载入 ${archiveItems.length} 个`)), archiveContent));
	}
	function HistoryFooter({ state, loadMore, grouped = false }) {
		return /* @__PURE__ */ react.createElement("footer", { className: "tm-hist__footer" }, state.moreFailed ? /* @__PURE__ */ react.createElement("p", {
			className: "tm-hist__more-error",
			role: "alert"
		}, "更早的团队暂时无法加载。") : null, state.nextAfter !== null ? /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-hist__button tm-hist__more",
			onClick: loadMore,
			disabled: state.loadingMore
		}, state.loadingMore ? "正在加载…" : state.moreFailed ? "重试加载更早的团队" : "加载更早的团队") : /* @__PURE__ */ react.createElement("p", { className: "tm-hist__end" }, grouped ? `新版团队已加载全部 ${state.total} 个` : `已加载全部 ${state.total} 个团队`));
	}
	function HistoryView({ workspace, page, open, archived, openArchived, newTeam }) {
		const { state, loadInitial, loadMore } = usePages(page);
		const loadArchived = archived ?? EMPTY_ARCHIVED;
		const openArchive = openArchived ?? UNAVAILABLE_ARCHIVE_OPEN;
		const { state: archive, retry: loadArchive } = useArchived(loadArchived, workspace);
		const titleId = react.useId();
		const [query, setQuery] = react.useState("");
		const [openingTeam, setOpeningTeam] = react.useState(null);
		const [openErrorTeam, setOpenErrorTeam] = react.useState(null);
		const opening = react.useRef(false);
		const [openingArchived, setOpeningArchived] = react.useState(null);
		const [openErrorArchived, setOpenErrorArchived] = react.useState(null);
		const openingArchivedRef = react.useRef(false);
		async function handleOpen(team) {
			if (opening.current) return;
			opening.current = true;
			setOpeningTeam(team);
			setOpenErrorTeam(null);
			try {
				await open(team);
			} catch {
				setOpenErrorTeam(team);
			} finally {
				opening.current = false;
				setOpeningTeam(null);
			}
		}
		async function handleOpenArchived(sessionId) {
			if (openingArchivedRef.current) return;
			openingArchivedRef.current = true;
			setOpeningArchived(sessionId);
			setOpenErrorArchived(null);
			try {
				await openArchive(sessionId);
			} catch {
				setOpenErrorArchived(sessionId);
			} finally {
				openingArchivedRef.current = false;
				setOpeningArchived(null);
			}
		}
		function handleNewTeam() {
			if (!opening.current) newTeam();
		}
		const normalizedQuery = normalizeSearch(query.trim());
		const visibleItems = normalizedQuery.length === 0 ? state.items : state.items.filter((item) => normalizeSearch(item.name).includes(normalizedQuery) || normalizeSearch(item.team).includes(normalizedQuery) || normalizeSearch(item.leaderSessionId).includes(normalizedQuery));
		const archiveItems = archive.status === "ready" ? archive.items : [];
		const visibleArchived = normalizedQuery.length === 0 ? archiveItems : archiveItems.filter((item) => matchesArchived(item, normalizedQuery));
		const hasArchived = archive.status === "ready" && archive.items.length > 0;
		const searchDisabled = state.status !== "ready" && archiveItems.length === 0 || state.items.length === 0 && archiveItems.length === 0;
		let countLabel = "";
		if (state.status === "ready") {
			if (archive.status === "ready" && archive.items.length > 0) countLabel = normalizedQuery.length > 0 ? `已显示 ${visibleItems.length} 个新版、${visibleArchived.length} 个旧版（已归档）` : `已载入 ${state.items.length} 个新版、${archive.items.length} 个旧版（已归档），新版共 ${state.total} 个`;
			else countLabel = normalizedQuery.length > 0 ? `已显示 ${visibleItems.length} 个，已载入 ${state.items.length} 个，共 ${state.total} 个` : `已载入 ${state.items.length} 个，共 ${state.total} 个`;
		} else if (archive.status === "ready" && archive.items.length > 0) countLabel = state.status === "loading" ? `正在加载新版团队，已载入 ${archive.items.length} 个旧版（已归档）` : `已载入 ${archive.items.length} 个旧版（已归档），新版团队暂时无法加载`;
		return /* @__PURE__ */ react.createElement("section", {
			className: "tm-hist",
			"aria-labelledby": titleId
		}, /* @__PURE__ */ react.createElement("style", null, HISTORY_STYLES), /* @__PURE__ */ react.createElement("header", { className: "tm-hist__header" }, /* @__PURE__ */ react.createElement("div", { className: "tm-hist__heading" }, /* @__PURE__ */ react.createElement("h2", {
			id: titleId,
			className: "tm-hist__title"
		}, "历史团队"), /* @__PURE__ */ react.createElement("p", { className: "tm-hist__subtitle" }, hasArchived ? "仅显示当前工作区。旧版团队已归档，点击后仅打开其只读历史。" : "仅显示当前工作区。点击团队后进入其 Leader，不会打开其他成员。")), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-hist__button tm-hist__button--primary",
			onClick: handleNewTeam,
			disabled: openingTeam !== null
		}, "新建团队")), /* @__PURE__ */ react.createElement(HistoryToolbar, {
			query,
			searchDisabled,
			countLabel,
			onQueryChange: setQuery
		}), /* @__PURE__ */ react.createElement(HistoryResults, {
			state,
			visibleItems,
			titleId,
			openingTeam,
			openErrorTeam,
			loadInitial,
			handleNewTeam,
			clearSearch: () => setQuery(""),
			handleOpen,
			archive,
			visibleArchived,
			loadArchive,
			openingArchived,
			openErrorArchived,
			handleOpenArchived
		}), state.status === "ready" && state.items.length > 0 ? /* @__PURE__ */ react.createElement(HistoryFooter, {
			state,
			loadMore,
			grouped: hasArchived
		}) : null);
	}
	//#endregion
	//#region packages/client/src/ui/portal.ts
	const css = `
.team-portal,.team-portal *{box-sizing:border-box}
.team-dock-wrap{display:flex;align-items:center;justify-content:space-between;margin:0 16px;gap:10px;flex-wrap:wrap}
.team-shortcuts{display:flex;align-items:center;gap:2px;margin:2px 8px;border:1px solid color-mix(in srgb,currentColor 13%,transparent);border-radius:11px;padding:2px}
.team-shortcuts[data-wide=false]{flex-direction:column;margin:0;border-color:transparent}
.team-shortcuts .team-launch{margin:0;flex:1;width:auto;min-width:0;min-height:36px}
.team-shortcuts .team-recent{flex:0 0 auto;padding-inline:10px}
.team-shortcuts[data-wide=false] .team-launch{padding-inline:8px}
.team-launch{background:none;border:0;color:inherit;font:inherit;font-size:14px;display:flex;gap:9px;align-items:center;text-align:left;margin:0 5px;padding:8px 12px;cursor:pointer;border-radius:9px;width:calc(100% - 10px)}
.team-launch:hover,.team-dock:hover{background:color-mix(in srgb,currentColor 6%,transparent)}
.team-dock{display:inline-flex;align-items:center;gap:7px;padding:5px 11px;border-radius:9px;background:none;color:inherit;border:1px solid color-mix(in srgb,currentColor 14%,transparent);font-size:13px;cursor:pointer}
.team-portal{--line:color-mix(in srgb, currentColor 13%,transparent);background:Canvas;color:CanvasText;border:1px solid var(--line);border-radius:18px;padding:24px;width:min(510px,calc(100vw - 24px));max-height:min(87dvh,820px);margin:auto;box-shadow:0 24px 78px #0002;overflow:auto;font-size:14px;line-height:1.55;color-scheme:light dark}
.team-portal::backdrop{background:#10182848}
.team-portal h2{font-size:19px;font-weight:600;margin:0 0 15px}
.team-portal button,.team-portal input,.team-portal select{color:inherit;font:inherit}
.team-portal button{cursor:pointer}
.team-portal button:disabled{opacity:.44;cursor:default}
.team-portal .tc-workspace,.team-portal .tc-hint,.team-portal .tc-blueprint-roles,.team-portal .tc-hint{font-size:13px;color:color-mix(in srgb,currentColor 64%,transparent);overflow-wrap:anywhere}
.team-portal .tc-blueprints{margin:16px 0;border:none;padding:0}
.team-portal .tc-blueprint,.team-portal .tc-field input,.team-portal select{display:flex;width:100%;border-radius:10px;padding:11px;align-items:flex-start;gap:10px;border:1px solid var(--line);margin:9px 0}
.team-portal .tc-blueprint{cursor:pointer}
.team-portal .tc-blueprint:has(:checked){border-color:#3476ff;background:#3476ff08}
.team-portal .tc-blueprint-body,.team-portal label{display:grid;gap:4px}
.team-portal input[type=radio]{margin:4px 0}
.team-portal .tc-create dd{margin:3px 0 10px;overflow-wrap:anywhere}
.team-portal .tc-create dt{font-size:13px;font-weight:600}
.team-portal .tc-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:22px}
.team-portal .tc-button{border:1px solid var(--line);padding:7px 15px;border-radius:10px}
.team-portal .tc-button-primary{background:CanvasText;color:Canvas}
.team-portal [role=alert]{color:#c84539}

.team-portal .tc-role-rows{display:grid;gap:7px;margin-top:3px;min-width:0}
.team-portal .tc-role{display:grid;grid-template-columns:1fr auto;column-gap:12px;align-items:baseline}
.team-portal .tc-role strong{color:CanvasText;font-weight:500}
.team-portal .tc-model{grid-column:1/-1;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;color:color-mix(in srgb,currentColor 84%,transparent);font-size:12px}
.team-dock-wrap>span{font-size:12px;color:color-mix(in srgb,currentColor 68%,transparent)}
.team-launch-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
.team-launch-actions button{background:none;padding:6px 9px;border-radius:9px;cursor:pointer;color:inherit;font-size:13px;border:1px solid var(--line)}
@media (max-width:600px){
 .team-portal{padding:17px}
}
`;
	//#endregion
	//#region packages/client/src/ui/compatibility-theme.ts
	const COMPATIBILITY_STYLES = `
.tm-compat-wrap {
  box-sizing: border-box;
  width: 100%;
  max-width: 750px;
  margin: 0 auto;
  padding: 20px;
  color: #18212b;
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.6;
  text-align: left;
}

.tm-compat,
.tm-compat *,
.tm-compat *::before,
.tm-compat *::after {
  box-sizing: border-box;
}

.tm-compat {
  --tm-compat-bg: #ffffff;
  --tm-compat-surface: #f7f8fa;
  --tm-compat-border: #dfe4ea;
  --tm-compat-border-strong: #b9c2cd;
  --tm-compat-text: #18212b;
  --tm-compat-muted: #64707d;
  --tm-compat-accent: #2563eb;
  --tm-compat-accent-hover: #1d4ed8;
  --tm-compat-on-accent: #ffffff;
  --tm-compat-warning: #b54708;
  --tm-compat-focus: rgba(37, 99, 235, 0.18);
  color-scheme: light;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--tm-compat-border);
  border-radius: 12px;
  background: var(--tm-compat-bg);
  color: var(--tm-compat-text);
}

.tm-compat--conflict {
  border-color: var(--tm-compat-warning);
}

@media (prefers-color-scheme: dark) {
  .tm-compat-wrap {
    color: #eef1f5;
  }

  .tm-compat {
    --tm-compat-bg: #17191d;
    --tm-compat-surface: #1d2026;
    --tm-compat-border: #343b46;
    --tm-compat-border-strong: #556170;
    --tm-compat-text: #eef1f5;
    --tm-compat-muted: #9da8b6;
    --tm-compat-accent: #78a9ff;
    --tm-compat-accent-hover: #94b8ff;
    --tm-compat-on-accent: #0b1220;
    --tm-compat-warning: #f5a65b;
    --tm-compat-focus: rgba(120, 169, 255, 0.32);
    color-scheme: dark;
  }
}

.tm-compat__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.4;
}

.tm-compat__text {
  margin: 0;
  max-width: 62ch;
  color: var(--tm-compat-text);
}

.tm-compat__meta {
  margin: 0;
  color: var(--tm-compat-muted);
  font-size: 13px;
}

.tm-compat__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}

.tm-compat__button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--tm-compat-border);
  border-radius: 8px;
  background: var(--tm-compat-bg);
  color: var(--tm-compat-text);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.tm-compat__button:hover:not(:disabled) {
  border-color: var(--tm-compat-border-strong);
  background: var(--tm-compat-surface);
}

.tm-compat__button:focus-visible {
  outline: 2px solid var(--tm-compat-accent);
  outline-offset: 2px;
}

.tm-compat__button--primary {
  border-color: var(--tm-compat-accent);
  background: var(--tm-compat-accent);
  color: var(--tm-compat-on-accent);
}

.tm-compat__button--primary:hover:not(:disabled) {
  border-color: var(--tm-compat-accent-hover);
  background: var(--tm-compat-accent-hover);
}

.tm-compat-state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 180px;
  margin: 0;
  padding: 20px;
  border: 1px solid var(--tm-compat-border, #dfe4ea);
  border-radius: 12px;
  background: var(--tm-compat-surface, #f7f8fa);
  color: var(--tm-compat-text, #18212b);
  font-size: 14px;
  line-height: 1.6;
  text-align: center;
}

.tm-compat-state__button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid #b9c2cd;
  border-radius: 8px;
  background: #ffffff;
  color: #18212b;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.tm-compat-state__button:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}

@media (prefers-color-scheme: dark) {
  .tm-compat-state {
    border-color: #343b46;
    background: #1d2026;
    color: #eef1f5;
  }

  .tm-compat-state__button {
    border-color: #556170;
    background: #17191d;
    color: #eef1f5;
  }
}

@media (max-width: 520px) {
  .tm-compat-wrap {
    padding: 12px;
  }

  .tm-compat {
    padding: 16px;
  }

  .tm-compat__button {
    white-space: normal;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tm-compat *,
  .tm-compat *::before,
  .tm-compat *::after {
    transition: none !important;
  }
}
`;
	//#endregion
	//#region packages/client/src/ui/Scope.tsx
	function useVisit(sessionId, open) {
		const ticket = react.useRef(0);
		const [opening, setOpening] = react.useState(false);
		react.useLayoutEffect(() => () => {
			ticket.current++;
		}, [sessionId]);
		return {
			opening,
			visit: react.useCallback(async (target) => {
				const current = ++ticket.current;
				setOpening(true);
				try {
					const next = await rpc("open", target);
					if (current === ticket.current && next.sessionId !== sessionId) await open(next.sessionId);
				} catch (error) {
					if (current === ticket.current) throw error;
				} finally {
					if (current === ticket.current) setOpening(false);
				}
			}, [sessionId, open]),
			openSession: react.useCallback(async (id) => {
				const current = ++ticket.current;
				setOpening(true);
				try {
					await open(id);
				} finally {
					if (current === ticket.current) setOpening(false);
				}
			}, [open])
		};
	}
	function Scope({ sessionId, open, active, dock, feeds, occupy, start }) {
		const feed = react.useMemo(() => feeds(sessionId), [feeds, sessionId]);
		const { team, online, syncing: busy, error } = react.useSyncExternalStore(feed.subscribe, feed.current);
		const reload = feed.refresh;
		const { opening, visit: navigate } = useVisit(sessionId, open);
		const [issue, fail] = react.useState("");
		const visible = dock || active !== false;
		react.useLayoutEffect(() => {
			if (visible && !dock) return occupy?.(sessionId);
		}, [
			visible,
			dock,
			sessionId,
			occupy
		]);
		if (!visible) return null;
		if (!team) {
			if (dock) return null;
			if (!online) return /* @__PURE__ */ react.createElement("p", { role: "status" }, error, " ", /* @__PURE__ */ react.createElement("button", { onClick: reload }, "重试"));
			return team === null ? /* @__PURE__ */ react.createElement(WorkspaceTeams, {
				sessionId,
				open,
				start
			}) : /* @__PURE__ */ react.createElement("p", { role: "status" }, "正在读取团队…");
		}
		const visit = async (member) => {
			try {
				fail("");
				await navigate({
					team: team.team,
					workspace: team.workspace,
					member
				});
			} catch (e) {
				fail(reason(e));
			}
		};
		if (opening && !dock) return /* @__PURE__ */ react.createElement("p", { role: "status" }, "正在切换会话…");
		const content = /* @__PURE__ */ react.createElement(Board, {
			team,
			sessionId,
			refresh: reload,
			visit,
			online,
			syncing: busy
		});
		if (!dock) return /* @__PURE__ */ react.createElement(react.Fragment, null, issue && /* @__PURE__ */ react.createElement("p", { role: "alert" }, issue), content);
		const leader = team.leaderSessionId === sessionId;
		const rows = team.reviews.pending;
		if (leader && !rows.length) return null;
		const roster = people(team);
		return /* @__PURE__ */ react.createElement("div", { className: "team-dock-wrap" }, /* @__PURE__ */ react.createElement("style", null, css + reviewStyles), !leader && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "team-dock",
			disabled: opening,
			onClick: () => void visit()
		}, "返回 Leader"), rows.length > 0 && /* @__PURE__ */ react.createElement("section", {
			"aria-label": "待我审批",
			className: "dsh-team-reviews"
		}, rows.map((row) => /* @__PURE__ */ react.createElement(Intervention, {
			key: row.id + "/" + row.revision,
			row,
			target: team,
			refresh: reload,
			online,
			name: roster.find((m) => m.id === row.requester)?.name ?? "团队成员"
		}))), (error || issue) && /* @__PURE__ */ react.createElement("p", { role: "status" }, issue || error));
	}
	const fetchArchived$1 = (workspace) => rpc("archived", { workspace });
	function useCompatibility(sessionId) {
		const [state, set] = react.useState({ status: "loading" });
		const [attempt, retry] = react.useState(0);
		react.useEffect(() => {
			let live = true;
			set({ status: "loading" });
			rpc("compatibility", { sessionId }).then((value) => {
				if (live) set({
					status: "ready",
					value
				});
			}, (error) => {
				if (live) set({
					status: "error",
					error: reason(error)
				});
			});
			return () => {
				live = false;
			};
		}, [sessionId, attempt]);
		return {
			state,
			retry: react.useCallback(() => retry((n) => n + 1), [])
		};
	}
	function useWorkspace(sessionId, enabled) {
		const [state, set] = react.useState({ status: "loading" });
		const [attempt, retry] = react.useState(0);
		react.useEffect(() => {
			let live = true;
			set({ status: "loading" });
			if (!enabled) return;
			rpc("workspaces", { sessionId }).then((rows) => {
				if (!live) return;
				const root = rows.find((x) => x.selected);
				if (root) set({
					status: "ready",
					path: root.path
				});
				else set({
					status: "error",
					error: "请先选择一个工作区。"
				});
			}, (error) => {
				if (live) set({
					status: "error",
					error: reason(error)
				});
			});
			return () => {
				live = false;
			};
		}, [
			sessionId,
			enabled,
			attempt
		]);
		return {
			state,
			retry: react.useCallback(() => retry((n) => n + 1), [])
		};
	}
	function CompatibilityStatus({ children }) {
		return /* @__PURE__ */ react.createElement("div", { className: "tm-compat-wrap" }, /* @__PURE__ */ react.createElement("style", null, COMPATIBILITY_STYLES), /* @__PURE__ */ react.createElement("p", {
			className: "tm-compat-state",
			role: "status"
		}, children));
	}
	function LegacyTeamNotice({ role, start }) {
		const titleId = react.useId();
		return /* @__PURE__ */ react.createElement("div", { className: "tm-compat-wrap" }, /* @__PURE__ */ react.createElement("style", null, COMPATIBILITY_STYLES), /* @__PURE__ */ react.createElement("section", {
			className: "tm-compat tm-compat--legacy",
			"aria-labelledby": titleId
		}, /* @__PURE__ */ react.createElement("h2", {
			id: titleId,
			className: "tm-compat__title"
		}, "此团队由旧版 Team 创建"), /* @__PURE__ */ react.createElement("p", {
			className: "tm-compat__text",
			role: "status"
		}, "当前版本不支持继续运行此团队。原有会话和历史记录已保留，成员、任务及授权不会恢复。"), /* @__PURE__ */ react.createElement("p", { className: "tm-compat__text" }, "你可以创建一个新团队继续工作。"), /* @__PURE__ */ react.createElement("p", { className: "tm-compat__meta" }, role === "leader" ? "Leader 会话" : "Member 会话"), /* @__PURE__ */ react.createElement("div", { className: "tm-compat__actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-compat__button tm-compat__button--primary",
			onClick: start
		}, "新建团队"))));
	}
	function ConflictNotice({ reason: detail, start, retry }) {
		const titleId = react.useId();
		return /* @__PURE__ */ react.createElement("div", { className: "tm-compat-wrap" }, /* @__PURE__ */ react.createElement("style", null, COMPATIBILITY_STYLES), /* @__PURE__ */ react.createElement("section", {
			className: "tm-compat tm-compat--conflict",
			"aria-labelledby": titleId
		}, /* @__PURE__ */ react.createElement("h2", {
			id: titleId,
			className: "tm-compat__title"
		}, "团队身份冲突"), /* @__PURE__ */ react.createElement("p", {
			className: "tm-compat__text",
			role: "alert"
		}, detail || "当前会话同时包含旧版与新版团队身份，无法安全区分。"), /* @__PURE__ */ react.createElement("p", { className: "tm-compat__text" }, "此会话不会被接管，旧团队的成员、任务及授权不会恢复。"), /* @__PURE__ */ react.createElement("div", { className: "tm-compat__actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-compat__button tm-compat__button--primary",
			onClick: start
		}, "新建团队"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-compat__button",
			onClick: retry
		}, "重试"))));
	}
	function WorkspaceTeams({ sessionId, open, start }) {
		const compatibility = useCompatibility(sessionId);
		const workspace = useWorkspace(sessionId, compatibility.state.status === "ready" && (compatibility.state.value.kind === "ordinary" || compatibility.state.value.kind === "new"));
		const { visit: navigate, openSession: openArchived } = useVisit(sessionId, open);
		const path = workspace.state.status === "ready" ? workspace.state.path : "";
		const page = react.useCallback((after) => rpc("list", {
			workspace: path,
			after
		}), [path]);
		const visit = react.useCallback((team) => navigate({
			team,
			workspace: path
		}), [path, navigate]);
		if (compatibility.state.status === "loading") return /* @__PURE__ */ react.createElement(CompatibilityStatus, null, "正在确认会话兼容性…");
		if (compatibility.state.status === "error") return /* @__PURE__ */ react.createElement(CompatibilityStatus, null, compatibility.state.error, " ", /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-compat-state__button",
			onClick: compatibility.retry
		}, "重试"));
		if (compatibility.state.value.kind === "legacy") return /* @__PURE__ */ react.createElement(LegacyTeamNotice, {
			role: compatibility.state.value.role,
			start
		});
		if (compatibility.state.value.kind === "conflict") return /* @__PURE__ */ react.createElement(ConflictNotice, {
			reason: compatibility.state.value.reason,
			start,
			retry: compatibility.retry
		});
		if (workspace.state.status === "loading") return /* @__PURE__ */ react.createElement(CompatibilityStatus, null, "正在读取工作区…");
		if (workspace.state.status === "error") return /* @__PURE__ */ react.createElement(CompatibilityStatus, null, workspace.state.error, " ", /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tm-compat-state__button",
			onClick: workspace.retry
		}, "重试"));
		if (!workspace.state.path) return /* @__PURE__ */ react.createElement(CompatibilityStatus, null, "请先选择一个工作区。");
		return /* @__PURE__ */ react.createElement("div", { style: {
			maxWidth: 750,
			margin: "auto",
			padding: 20
		} }, /* @__PURE__ */ react.createElement(History, {
			workspace: workspace.state.path,
			page,
			open: visit,
			archived: fetchArchived$1,
			openArchived,
			newTeam: start
		}));
	}
	//#endregion
	//#region packages/client/src/ui/CreateTeam.tsx
	function RoleRows({ rows }) {
		return /* @__PURE__ */ react.createElement("span", { className: "tc-role-rows" }, rows.map((row, index) => /* @__PURE__ */ react.createElement("span", {
			className: "tc-role",
			key: index
		}, /* @__PURE__ */ react.createElement("strong", null, row.title), /* @__PURE__ */ react.createElement("span", null, row.tools.join("、") || "未开放工具"), /* @__PURE__ */ react.createElement("span", { className: "tc-model" }, row.model))));
	}
	function BlueprintStep({ uid, workspace, choices, selectedId, fatal, locked, onSelect }) {
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("p", { className: "tc-workspace" }, "工作区：", /* @__PURE__ */ react.createElement("code", null, workspace || "未提供")), choices.length === 0 ? /* @__PURE__ */ react.createElement("p", {
			id: `${uid}-choice-hint`,
			className: "tc-empty",
			role: "status"
		}, "当前没有可用预设，暂时无法创建团队。") : /* @__PURE__ */ react.createElement("fieldset", {
			className: "tc-blueprints",
			disabled: locked,
			"aria-describedby": !locked && (!selectedId || fatal) ? `${uid}-choice-hint` : void 0
		}, /* @__PURE__ */ react.createElement("legend", null, "蓝图预设"), choices.map((choice) => /* @__PURE__ */ react.createElement("label", {
			className: "tc-blueprint",
			key: choice.id
		}, /* @__PURE__ */ react.createElement("input", {
			type: "radio",
			name: `${uid}-blueprint`,
			value: choice.id,
			checked: selectedId === choice.id,
			onChange: () => onSelect(choice.id),
			disabled: locked
		}), /* @__PURE__ */ react.createElement("span", { className: "tc-blueprint-body" }, /* @__PURE__ */ react.createElement("span", { className: "tc-blueprint-title" }, choice.title), /* @__PURE__ */ react.createElement("span", { className: "tc-blueprint-roles" }, /* @__PURE__ */ react.createElement(RoleRows, { rows: choice.roles })), choice.warnings.length > 0 && /* @__PURE__ */ react.createElement("span", { className: "tc-warning" }, choice.warnings.join("；")), choice.errors.length > 0 && /* @__PURE__ */ react.createElement("span", { className: "tc-error" }, choice.errors.join("；")))))), !locked && !selectedId && choices.length > 0 && /* @__PURE__ */ react.createElement("p", {
			id: `${uid}-choice-hint`,
			className: "tc-hint"
		}, "选择蓝图后，可以为团队命名。"), !locked && fatal && /* @__PURE__ */ react.createElement("p", {
			id: `${uid}-choice-hint`,
			className: "tc-hint",
			role: "status"
		}, "这个蓝图暂时无法使用。"));
	}
	function NameStep({ nameId, managedId, hint, name, onNameChange, selected, workspace, locked, managed, managedChoice, onManagedChange }) {
		return /* @__PURE__ */ react.createElement(react.Fragment, null, selected === null ? /* @__PURE__ */ react.createElement("p", {
			className: "tc-empty",
			role: "alert"
		}, "所选蓝图已不可用，请返回重新选择。") : /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("div", { className: "tc-field" }, /* @__PURE__ */ react.createElement("label", { htmlFor: nameId }, "团队名称"), /* @__PURE__ */ react.createElement("input", {
			id: nameId,
			"aria-describedby": hint ? `${nameId}-hint` : void 0,
			type: "text",
			value: name,
			onChange: (event) => onNameChange(event.target.value),
			maxLength: 80,
			autoComplete: "off",
			required: true,
			disabled: locked
		})), managed?.enabled && /* @__PURE__ */ react.createElement("div", { className: "tc-field" }, /* @__PURE__ */ react.createElement("label", { htmlFor: managedId }, /* @__PURE__ */ react.createElement("input", {
			id: managedId,
			type: "checkbox",
			checked: managedChoice,
			disabled: locked || !managed.available,
			onChange: (event) => onManagedChange(event.target.checked)
		}), " ", "强化模式（受管 Team）"), !managed.available && /* @__PURE__ */ react.createElement("p", {
			className: "tc-hint",
			role: "status"
		}, "强化模式暂不可用：", managed.reason ?? "Session Guard 不可用或版本不兼容。"), managedChoice && /* @__PURE__ */ react.createElement("p", {
			className: "tc-hint",
			role: "note"
		}, "资源由 Session Guard 管理，需在 Guard 面板人工确认。工作区信任会与同工作区其他 Guard 会话共享；仅本会话信任只在本次 Guard 激活内有效。")), /* @__PURE__ */ react.createElement("dl", { className: "tc-summary" }, /* @__PURE__ */ react.createElement("div", null, /* @__PURE__ */ react.createElement("dt", null, "蓝图"), /* @__PURE__ */ react.createElement("dd", null, selected.title)), /* @__PURE__ */ react.createElement("div", null, /* @__PURE__ */ react.createElement("dt", null, "角色"), /* @__PURE__ */ react.createElement("dd", null, /* @__PURE__ */ react.createElement(RoleRows, { rows: selected.roles }))), /* @__PURE__ */ react.createElement("div", null, /* @__PURE__ */ react.createElement("dt", null, "工作区"), /* @__PURE__ */ react.createElement("dd", null, /* @__PURE__ */ react.createElement("code", null, workspace || "未提供")))), selected.warnings.length > 0 && /* @__PURE__ */ react.createElement("p", { className: "tc-warning" }, selected.warnings.join("；")), selected.errors.length > 0 && /* @__PURE__ */ react.createElement("p", {
			className: "tc-error",
			role: "alert"
		}, selected.errors.join("；"))), hint && /* @__PURE__ */ react.createElement("p", {
			id: `${nameId}-hint`,
			className: "tc-hint",
			role: "status"
		}, hint));
	}
	function CreateTeam({ choices, workspace, online, busy, error, cancel, managed, managedChoice, onManagedChange, create }) {
		const uid = (0, react.useId)();
		const managedId = `${uid}-managed`;
		const headingId = `${uid}-heading`;
		const nameId = `${uid}-name`;
		const [step, setStep] = (0, react.useState)(1);
		const [selectedId, setSelectedId] = (0, react.useState)("");
		const [name, setName] = (0, react.useState)("");
		const [submitting, setSubmitting] = (0, react.useState)(false);
		const headingRef = (0, react.useRef)(null);
		const previousStepRef = (0, react.useRef)(step);
		const submitLockRef = (0, react.useRef)(false);
		const wasBusyRef = (0, react.useRef)(busy);
		const errorAtSubmitRef = (0, react.useRef)(void 0);
		const selected = choices.find((choice) => choice.id === selectedId) ?? null;
		const fatal = selected !== null && selected.errors.length > 0;
		const locked = busy || submitting;
		const nameHint = locked ? void 0 : !online ? "恢复在线后才能创建团队。" : fatal ? "这个蓝图暂时无法使用。" : selected && !name.trim() ? "填写团队名称后即可创建。" : void 0;
		const canCreate = online && selected !== null && !fatal && name.trim().length > 0 && (!managedChoice || managed?.available === true);
		(0, react.useEffect)(() => {
			if (previousStepRef.current !== step) {
				headingRef.current?.focus();
				previousStepRef.current = step;
			}
		}, [step]);
		(0, react.useEffect)(() => {
			if (submitLockRef.current && !busy && (wasBusyRef.current || error && error !== errorAtSubmitRef.current)) {
				submitLockRef.current = false;
				setSubmitting(false);
			}
			wasBusyRef.current = busy;
		}, [busy, error]);
		const goNext = () => {
			if (selected !== null && !fatal && !locked) setStep(2);
		};
		return /* @__PURE__ */ react.createElement("form", {
			className: "tc-create",
			onSubmit: (event) => {
				event.preventDefault();
				if (step !== 2 || !canCreate || locked || submitLockRef.current || selected === null) return;
				errorAtSubmitRef.current = error;
				submitLockRef.current = true;
				setSubmitting(true);
				create(selected.id, name.trim(), managedChoice);
			}
		}, /* @__PURE__ */ react.createElement("header", { className: "tc-create-header" }, /* @__PURE__ */ react.createElement("p", { className: "tc-step" }, "第 ", step, " 步，共 2 步"), /* @__PURE__ */ react.createElement("h2", {
			id: headingId,
			ref: headingRef,
			tabIndex: -1
		}, step === 1 ? "选择蓝图预设" : "命名并创建团队")), !online && /* @__PURE__ */ react.createElement("p", {
			className: "tc-offline",
			role: "status"
		}, "当前离线，可以查看已有内容，但不能创建团队。"), error && /* @__PURE__ */ react.createElement("p", {
			className: "tc-error",
			role: "alert"
		}, error), step === 1 ? /* @__PURE__ */ react.createElement(BlueprintStep, {
			uid,
			workspace,
			choices,
			selectedId: selected?.id ?? "",
			fatal,
			locked,
			onSelect: setSelectedId
		}) : /* @__PURE__ */ react.createElement(NameStep, {
			nameId,
			managedId,
			hint: nameHint,
			name,
			onNameChange: setName,
			selected,
			workspace,
			locked,
			managed,
			managedChoice,
			onManagedChange
		}), /* @__PURE__ */ react.createElement("footer", { className: "tc-actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tc-button tc-button-quiet",
			onClick: cancel,
			disabled: locked
		}, "取消"), step === 2 && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tc-button tc-button-secondary",
			onClick: () => setStep(1),
			disabled: locked
		}, "上一步"), step === 1 ? /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tc-button tc-button-primary",
			onClick: goNext,
			"aria-describedby": !locked && (!selected || fatal) ? `${uid}-choice-hint` : void 0,
			disabled: locked || !selected || fatal
		}, "下一步") : /* @__PURE__ */ react.createElement("button", {
			type: "submit",
			className: "tc-button tc-button-primary",
			disabled: locked || !canCreate,
			"aria-describedby": nameHint ? `${nameId}-hint` : void 0
		}, busy || submitting ? "正在创建…" : "创建团队")));
	}
	//#endregion
	//#region packages/client/src/ui/starter.ts
	const starter = `---
schemaVersion: 7
blueprintId: project-team
revision: "1"
displayName: 项目协作
description: 检查项目资料，分工整理结论。
leader:
  templateId: leader
  persona: Assign the investigation and sign off on the result.
members:
  - templateId: researcher
    displayName: Researcher
    persona: Search the project sources and report the affected files.
  - templateId: operator
    displayName: Operator
    persona: Review the findings and prepare a written summary.
requirements: []
teamEnvelope:
  allow: [assign-task, create-member, send-message, report-progress, request-control, resolve-control, archive-member, restore-member]
memberEnvelopes:
  - templateId: leader
    envelope:
      allow: [assign-task, create-member, send-message, resolve-control, archive-member, restore-member]
      deny: []
  - templateId: researcher
    envelope:
      allow: [send-message, report-progress, request-control]
      deny: []
  - templateId: operator
    envelope:
      allow: [send-message, report-progress, request-control]
      deny: []
policyStates:
  - id: default
    description: Local only.
quotas:
  team: { maxInstances: 4, maxConcurrent: 4 }
  members: { maxInstances: 4, maxConcurrent: 2 }
permissionMutationEnvelope:
  rules: []
teamHardEnvelope:
  rules: []
memberIoCeilings:
  - templateId: researcher
    io:
      read: { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write: { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
  - templateId: operator
    io:
      read: { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write: { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
toolBindings:
  - owner: dsh.fs
    name: read
    authorization: allow
    io:
      read: { mode: restricted, allow: ["@WORKSPACE@"], ask: [], deny: [] }
      write: { mode: restricted, allow: [], ask: [], deny: [] }
      network: { mode: deny, default: deny }
    execution:
      implementationOrigin: dsh-native
      executionBoundary: trusted-host
metadata: {}
---
`;
	//#endregion
	//#region packages/client/src/ui/Diagnostics.tsx
	const LABELS = {
		ready: "可用",
		unavailable: "异常",
		"missing-evidence": "待核实"
	};
	const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[0-9A-Za-z.-]{1,24})?(?:\+[0-9A-Za-z.-]{1,16})?$/;
	const CODE = /^V040_[A-Z0-9_]{1,32}$/;
	const ID = /^[a-z][a-z0-9-]{0,31}$/;
	const HAN = /[\u4e00-\u9fff]/;
	const BAD_TEXT = /* @__PURE__ */ new Set([
		"/",
		"\\",
		":",
		";",
		"：",
		"；",
		"`",
		"<",
		">",
		"{",
		"}",
		"|"
	]);
	const FAILURES = {
		route: {
			status: "unavailable",
			code: "V040_ROUTE_UNAVAILABLE",
			message: "当前版本没有诊断入口。",
			advice: "请更新或重新安装团队插件。"
		},
		offline: {
			status: "unavailable",
			code: "V040_DISCONNECTED",
			message: "无法连接团队插件。",
			advice: "请检查连接后重试。"
		},
		invalid: {
			status: "unavailable",
			code: "V040_INVALID_RESPONSE",
			message: "诊断结果无法使用。",
			advice: "请重新检查，仍异常时请反馈。"
		},
		other: {
			status: "unavailable",
			code: "V040_CHECK_UNAVAILABLE",
			message: "暂时无法检查团队插件。",
			advice: "请稍后重试。"
		}
	};
	const STYLES = `.tc-diag{--diag-fg:var(--text-1,#1f2937);--diag-muted:var(--text-2,#526071);--diag-line:var(--border-1,#d4dbe6);--diag-bg:var(--surface-1,#fff);--diag-soft:var(--surface-2,#f5f7fa);--diag-ok:#147a4b;--diag-bad:#b42318;--diag-warn:#946200;margin-top:12px;min-width:0;font-size:12px;line-height:1.45;color:var(--diag-fg);color-scheme:light dark}.tc-diag summary,.tc-diag__button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:28px;max-width:100%;padding:5px 10px;border:1px solid var(--diag-line);border-radius:8px;background:var(--diag-soft);color:var(--diag-fg);font:inherit;font-weight:600;cursor:pointer;list-style:none}.tc-diag summary::-webkit-details-marker{display:none}.tc-diag summary::before{content:'▸';font-size:10px}.tc-diag[open] summary::before{content:'▾'}.tc-diag__body{display:grid;gap:8px;margin-top:8px;padding:10px;border:1px solid var(--diag-line);border-radius:10px;background:var(--diag-bg);min-width:0;overflow-wrap:anywhere}.tc-diag__head,.tc-diag__row,.tc-diag__meta,.tc-diag__actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0}.tc-diag__head,.tc-diag__row{justify-content:space-between}.tc-diag__row{align-items:baseline}.tc-diag__list{display:grid;gap:0;margin:0;padding:0;list-style:none}.tc-diag__item{display:grid;gap:3px;padding:6px 0;border-top:1px solid var(--diag-line);min-width:0}.tc-diag__label{font-weight:600}.tc-diag__state{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}.tc-diag__state::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}.tc-diag__state[data-status='ready']{color:var(--diag-ok)}.tc-diag__state[data-status='unavailable']{color:var(--diag-bad)}.tc-diag__state[data-status='missing-evidence']{color:var(--diag-warn)}.tc-diag__muted,.tc-diag__detail,.tc-diag__note,.tc-diag__code{color:var(--diag-muted)}.tc-diag__detail,.tc-diag__note,.tc-diag__advice{margin:0}.tc-diag__advice{color:var(--diag-fg)}.tc-diag__code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace}.tc-diag__copy{margin:0;padding:8px;border-radius:8px;background:var(--diag-soft);color:var(--diag-fg);font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;user-select:text;overflow-wrap:anywhere}@media (prefers-color-scheme:dark){.tc-diag{--diag-fg:var(--text-1,#e5e7eb);--diag-muted:var(--text-2,#a8b3c2);--diag-line:var(--border-1,#3a4554);--diag-bg:var(--surface-1,#18202b);--diag-soft:var(--surface-2,#222d3a);--diag-ok:#6ee7a8;--diag-bad:#ff9b91;--diag-warn:#f5c451}}@media (max-width:520px){.tc-diag summary{width:100%}.tc-diag__head{align-items:flex-start}.tc-diag__actions{width:100%}.tc-diag__button{flex:1 1 auto}}`;
	const isObject = (value) => typeof value === "object" && value !== null;
	const isArray = (value) => Array.isArray(value);
	const isStatus = (value) => value === "ready" || value === "unavailable" || value === "missing-evidence";
	function shortText(value, empty, chinese = false) {
		if (typeof value !== "string" || value.length > 80 || !empty && value.length === 0) return null;
		if (chinese && value.length > 0 && !HAN.test(value)) return null;
		for (const char of value) if (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 || BAD_TEXT.has(char)) return null;
		return value;
	}
	function readCheck(value) {
		if (!isObject(value)) return null;
		const status = value.status;
		if (typeof value.id !== "string" || !ID.test(value.id) || !isStatus(status)) return null;
		const label = shortText(value.label, false), message = shortText(value.message, status === "ready", true), advice = shortText(value.advice, status === "ready", true);
		if (!label || message === null || advice === null || typeof value.code !== "string" || !CODE.test(value.code)) return null;
		return {
			id: value.id,
			label,
			code: value.code,
			status,
			message,
			advice
		};
	}
	function readReport(value) {
		if (!isObject(value) || !isStatus(value.status) || !isArray(value.checks) || value.checks.length !== 7) return null;
		const checks = [], ids = /* @__PURE__ */ new Set();
		for (const item of value.checks) {
			const check = readCheck(item);
			if (!check || ids.has(check.id)) return null;
			ids.add(check.id);
			checks.push(check);
		}
		return {
			version: typeof value.version === "string" && VERSION.test(value.version) ? value.version : null,
			status: value.status,
			checks
		};
	}
	function readFailure(error) {
		if (!isObject(error)) return FAILURES.other;
		const text = [
			error.code,
			error.name,
			error.message,
			isObject(error.cause) ? error.cause.message : ""
		].filter((item) => typeof item === "string").join(" ").toLowerCase();
		const response = isObject(error.response) ? error.response : error;
		if ((typeof error.status === "number" ? error.status : typeof response.status === "number" ? response.status : typeof response.statusCode === "number" ? response.statusCode : 0) === 404 || /route|not found|404|no endpoint|无路由|未找到/.test(text)) return FAILURES.route;
		if (error.name === "SyntaxError" || /invalid|unexpected|json|malformed|无效响应|格式/.test(text)) return FAILURES.invalid;
		if (error.name === "TypeError" || /network|fetch|offline|disconnect|abort|timeout|断线|连接/.test(text)) return FAILURES.offline;
		return FAILURES.other;
	}
	function summaryText(view) {
		if (view.kind === "failure") return `状态 ${LABELS[view.failure.status]}\n${view.failure.code}`;
		if (view.kind !== "report") return "";
		const lines = [`状态 ${LABELS[view.report.status]}`];
		if (view.report.version) lines.push(`版本 ${view.report.version}`);
		for (const check of view.report.checks) lines.push(`${LABELS[check.status]} ${check.code}`);
		return lines.join("\n");
	}
	function Diagnostics({ inspect }) {
		const [view, setView] = react.useState({ kind: "idle" });
		const [copyState, setCopyState] = react.useState("idle");
		const run = react.useRef(0);
		react.useEffect(() => () => {
			run.current += 1;
		}, []);
		const check = react.useCallback(() => {
			const ticket = ++run.current;
			setCopyState("idle");
			setView({ kind: "loading" });
			Promise.resolve().then(inspect).then(readReport).then((report) => {
				if (ticket === run.current) setView(report ? {
					kind: "report",
					report
				} : {
					kind: "failure",
					failure: FAILURES.invalid
				});
			}, (error) => {
				if (ticket === run.current) setView({
					kind: "failure",
					failure: readFailure(error)
				});
			});
		}, [inspect]);
		function copy() {
			const text = summaryText(view);
			if (!text) return;
			const ticket = ++run.current;
			setCopyState("idle");
			Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => {
				if (ticket === run.current) setCopyState("copied");
			}, () => {
				if (ticket === run.current) setCopyState("manual");
			});
		}
		function collapse() {
			run.current += 1;
			setCopyState("idle");
			if (view.kind === "loading") setView({ kind: "idle" });
		}
		return /* @__PURE__ */ react.createElement("details", {
			className: "tc-diag",
			onToggle: (event) => {
				if (!event.currentTarget.open) collapse();
				else if (view.kind === "idle") check();
			}
		}, /* @__PURE__ */ react.createElement("style", null, STYLES), /* @__PURE__ */ react.createElement("summary", { className: "tc-button" }, "检查团队插件"), /* @__PURE__ */ react.createElement(DiagnosticBody, {
			view,
			copyState,
			summary: summaryText(view),
			check,
			copy
		}));
	}
	function CheckRow({ item }) {
		return /* @__PURE__ */ react.createElement("li", { className: "tc-diag__item" }, /* @__PURE__ */ react.createElement("div", { className: "tc-diag__row" }, /* @__PURE__ */ react.createElement("span", { className: "tc-diag__label" }, item.label), /* @__PURE__ */ react.createElement("span", {
			className: "tc-diag__state",
			"data-status": item.status
		}, LABELS[item.status])), /* @__PURE__ */ react.createElement("code", { className: "tc-diag__code" }, item.code), item.status !== "ready" && /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("p", { className: "tc-diag__detail" }, "原因 ", item.message), /* @__PURE__ */ react.createElement("p", { className: "tc-diag__detail tc-diag__advice" }, "下一步 ", item.advice)));
	}
	function DiagnosticBody({ view, copyState, summary, check, copy }) {
		if (view.kind === "idle" || view.kind === "loading") return /* @__PURE__ */ react.createElement("div", { className: "tc-diag__body" }, /* @__PURE__ */ react.createElement("div", { className: "tc-diag__head" }, /* @__PURE__ */ react.createElement("p", {
			className: "tc-diag__note",
			role: "status"
		}, view.kind === "loading" ? "正在检查团队插件…" : "尚未检查。"), view.kind === "loading" && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tc-button tc-diag__button",
			onClick: check
		}, "重新检查")));
		const failure = view.kind === "failure" ? view.failure : null;
		const report = view.kind === "report" ? view.report : null;
		const status = report ? report.status : failure ? failure.status : "unavailable";
		return /* @__PURE__ */ react.createElement("div", { className: "tc-diag__body" }, /* @__PURE__ */ react.createElement("div", { className: "tc-diag__head" }, /* @__PURE__ */ react.createElement("div", { className: "tc-diag__meta" }, /* @__PURE__ */ react.createElement("strong", null, "团队插件诊断"), /* @__PURE__ */ react.createElement("span", {
			className: "tc-diag__state",
			"data-status": status
		}, LABELS[status]), report && /* @__PURE__ */ react.createElement("span", { className: "tc-diag__muted" }, report.version ? `插件版本 ${report.version}` : "版本未知")), /* @__PURE__ */ react.createElement("div", { className: "tc-diag__actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tc-button tc-diag__button",
			onClick: check
		}, failure ? "重试" : "重新检查"), summary && /* @__PURE__ */ react.createElement("button", {
			type: "button",
			className: "tc-button tc-diag__button",
			onClick: copy
		}, "复制摘要"), copyState === "copied" && /* @__PURE__ */ react.createElement("span", {
			className: "tc-diag__muted",
			role: "status"
		}, "已复制"))), report && /* @__PURE__ */ react.createElement("ol", {
			className: "tc-diag__list",
			"aria-label": "七项团队插件检查"
		}, report.checks.map((item) => /* @__PURE__ */ react.createElement(CheckRow, {
			key: item.id,
			item
		}))), failure && /* @__PURE__ */ react.createElement("div", { className: "tc-diag__item" }, /* @__PURE__ */ react.createElement("p", { className: "tc-diag__detail" }, failure.message), /* @__PURE__ */ react.createElement("p", { className: "tc-diag__detail tc-diag__advice" }, "下一步 ", failure.advice), /* @__PURE__ */ react.createElement("code", { className: "tc-diag__code" }, failure.code)), copyState === "manual" && summary !== "" && /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("p", {
			className: "tc-diag__note",
			role: "status"
		}, "剪贴板不可用，请选中摘要复制。"), /* @__PURE__ */ react.createElement("pre", {
			className: "tc-diag__copy",
			"aria-label": "可复制的诊断摘要",
			tabIndex: 0
		}, summary)));
	}
	//#endregion
	//#region packages/client/src/ui/Launch.tsx
	const fetchArchived = (workspace) => rpc("archived", { workspace });
	function Launch({ open, wide, requests }) {
		const [dialog, show] = react.useState(null);
		react.useEffect(() => {
			const launch = () => show("new");
			requests.add(launch);
			return () => {
				requests.delete(launch);
			};
		}, [requests]);
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("style", null, css), /* @__PURE__ */ react.createElement("div", {
			className: "team-shortcuts",
			"data-wide": !!wide
		}, /* @__PURE__ */ react.createElement("button", {
			className: "team-launch",
			type: "button",
			"aria-label": "新建团队",
			onClick: () => show("new")
		}, /* @__PURE__ */ react.createElement("svg", {
			width: "18",
			height: "18",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			strokeWidth: "1.6",
			"aria-hidden": "true"
		}, /* @__PURE__ */ react.createElement("circle", {
			cx: "9",
			cy: "8",
			r: "3.5"
		}), /* @__PURE__ */ react.createElement("path", {
			d: "M2.5 20v-1a6.5 5 0 0 1 13 0v1M19 6v8m-4-4h8",
			strokeLinecap: "round"
		})), wide && "新建团队"), !dialog && /* @__PURE__ */ react.createElement("button", {
			className: "team-launch team-recent",
			type: "button",
			"aria-label": "历史团队",
			title: "历史团队",
			onClick: () => show("history")
		}, /* @__PURE__ */ react.createElement("svg", {
			width: "17",
			height: "17",
			viewBox: "0 0 24 24",
			stroke: "currentColor",
			fill: "none",
			strokeWidth: "1.7",
			strokeLinecap: "round",
			strokeLinejoin: "round",
			"aria-hidden": "true"
		}, /* @__PURE__ */ react.createElement("path", { d: "M3 4v6h6M3.2 10a9 9 0 1 1 .9 6.1M12 7v5l3.5 2" })), wide && "历史团队")), dialog && /* @__PURE__ */ react.createElement(LaunchDialog, {
			history: dialog === "history",
			browse: (on) => show(on ? "history" : "new"),
			open,
			close: () => show(null)
		}));
	}
	function LaunchDialog({ open, close, history, browse }) {
		const dialog = react.useRef(null);
		const [rows, folders] = react.useState();
		const [workspace, choose] = react.useState("");
		const visit = react.useRef(0);
		react.useLayoutEffect(() => () => {
			visit.current++;
		}, [workspace, history]);
		const [busy, pending] = react.useState(false);
		const [error, fail] = react.useState("");
		react.useEffect(() => {
			const node = dialog.current;
			node.showModal();
			let live = true;
			rpc("workspaces", {}).then((rows) => {
				if (!live) return;
				choose((rows.find((w) => w.selected) ?? rows[0])?.path ?? "");
				folders(rows);
			}, (e) => {
				if (live) fail(reason(e));
			});
			return () => {
				live = false;
				node.close();
			};
		}, []);
		const page = react.useCallback((after) => rpc("list", {
			workspace,
			after
		}), [workspace]);
		const revisit = react.useCallback(async (team) => {
			const token = ++visit.current;
			const session = await rpc("open", {
				workspace,
				team
			});
			if (token !== visit.current) return;
			await open(session.sessionId);
			if (token === visit.current) close();
		}, [
			workspace,
			open,
			close
		]);
		const revisitArchived = react.useCallback(async (sessionId) => {
			const token = ++visit.current;
			await open(sessionId);
			if (token === visit.current) close();
		}, [open, close]);
		return /* @__PURE__ */ react.createElement("dialog", {
			"aria-label": history ? "历史团队" : "新建团队",
			ref: dialog,
			className: "team-portal",
			onCancel: (e) => {
				e.preventDefault();
				if (!busy) close();
			}
		}, rows && rows.length > 1 && /* @__PURE__ */ react.createElement("label", null, "选择工作区", /* @__PURE__ */ react.createElement("select", {
			disabled: busy,
			value: workspace,
			onChange: (e) => choose(e.target.value)
		}, rows.map((w) => /* @__PURE__ */ react.createElement("option", {
			key: w.path,
			value: w.path
		}, w.path)))), workspace ? history ? /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement(History, {
			key: workspace,
			workspace,
			page,
			open: revisit,
			archived: fetchArchived,
			openArchived: revisitArchived,
			newTeam: () => browse(false)
		}), /* @__PURE__ */ react.createElement("div", { className: "tc-actions" }, /* @__PURE__ */ react.createElement("button", {
			className: "tc-button",
			onClick: close
		}, "关闭"))) : /* @__PURE__ */ react.createElement(Setup, {
			open,
			close,
			key: workspace,
			workspace,
			busy,
			pending,
			history: () => browse(true)
		}) : /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("h2", null, "新建团队"), /* @__PURE__ */ react.createElement("p", { role: "status" }, error || (rows ? "请先添加工作区。" : "正在读取工作区…")), /* @__PURE__ */ react.createElement("button", { onClick: close }, "返回")), /* @__PURE__ */ react.createElement(Diagnostics, { inspect: () => rpc("diagnostics", {}) }));
	}
	function BlueprintSource({ busy, pending, history, sample, choose }) {
		const input = react.useRef(null);
		async function load(file) {
			if (file.size > 9e5) {
				choose(null, "蓝图文件过大，请选择较小的文件。");
				return;
			}
			choose(null);
			pending(true);
			try {
				choose(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
			} catch {
				choose(null, "无法读取蓝图，请检查文件和编码。");
			} finally {
				pending(false);
			}
		}
		return /* @__PURE__ */ react.createElement("div", { className: "team-launch-actions" }, /* @__PURE__ */ react.createElement("input", {
			ref: input,
			type: "file",
			disabled: busy,
			hidden: true,
			accept: ".md,.yaml,.yml",
			"aria-label": "导入蓝图文件",
			onChange: (event) => {
				const file = event.target.files?.[0];
				if (file) load(file);
				event.target.value = "";
			}
		}), /* @__PURE__ */ react.createElement("button", {
			disabled: busy,
			onClick: () => input.current?.click()
		}, "导入蓝图"), !sample && /* @__PURE__ */ react.createElement("button", {
			disabled: busy,
			onClick: () => choose(starter)
		}, "使用示例"), /* @__PURE__ */ react.createElement("button", {
			disabled: busy,
			onClick: history
		}, "历史团队"));
	}
	function Setup({ open, close, workspace, busy, pending, history }) {
		const [plan, set] = react.useState();
		const [created, remember] = react.useState();
		const [source, select] = react.useState(starter);
		const [managed, chooseManaged] = react.useState(false);
		const [error, fail] = react.useState("");
		const current = react.useRef(0);
		react.useEffect(() => {
			const token = ++current.current;
			set(void 0);
			chooseManaged(false);
			if (source === null) return;
			fail("");
			rpc("preview", {
				source,
				workspace
			}).then((value) => {
				if (token === current.current) set(value);
			}, (e) => {
				if (token === current.current) fail(reason(e));
			});
			return () => {
				current.current++;
			};
		}, [workspace, source]);
		async function enter(destination) {
			const token = current.current;
			pending(true);
			fail("");
			try {
				await open(destination.sessionId, destination.title);
				if (token === current.current) close();
			} catch {
				if (token === current.current) fail("暂时无法打开 Leader。请重试，或稍后从历史团队进入。");
			} finally {
				if (token === current.current) pending(false);
			}
		}
		async function create(digest, name, managedChoice) {
			if (source === null || plan?.digest !== digest) return;
			const token = current.current;
			pending(true);
			fail("");
			try {
				const team = await rpc("create", {
					source,
					workspace,
					digest,
					name,
					...managedChoice ? { managed: true } : {}
				});
				if (token !== current.current) return;
				const destination = {
					sessionId: team.sessionId,
					title: name + " · Leader"
				};
				remember(destination);
				await enter(destination);
			} catch (e) {
				if (token !== current.current) return;
				fail(reason(e));
				pending(false);
			}
		}
		if (created) return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("h2", null, "团队已创建"), /* @__PURE__ */ react.createElement("p", { role: "status" }, error || "正在打开 Leader 会话…"), /* @__PURE__ */ react.createElement("div", { className: "tc-actions" }, /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy,
			onClick: () => void enter(created)
		}, "打开 Leader"), /* @__PURE__ */ react.createElement("button", {
			type: "button",
			disabled: busy,
			onClick: close
		}, "关闭")));
		const choices = plan ? [{
			id: plan.digest,
			title: plan.title,
			roles: plan.roles.map((t) => ({
				title: t.role === "leader" ? "Leader" : t.title,
				model: t.provider + "/" + t.model,
				tools: t.role === "leader" ? ["协调团队"] : toolNames(t.tools)
			})),
			warnings: [],
			errors: []
		}] : [];
		return /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement(BlueprintSource, {
			busy,
			history,
			pending,
			sample: source === starter,
			choose: (value, problem = "") => {
				if (value !== source) set(void 0);
				fail(problem);
				select(value);
			}
		}), plan ? /* @__PURE__ */ react.createElement(CreateTeam, {
			key: plan.digest,
			workspace,
			choices,
			online: true,
			busy,
			error,
			cancel: close,
			managed: plan.managed,
			managedChoice: managed,
			onManagedChange: chooseManaged,
			create
		}) : /* @__PURE__ */ react.createElement(react.Fragment, null, /* @__PURE__ */ react.createElement("h2", null, "新建团队"), /* @__PURE__ */ react.createElement("p", { role: "status" }, error || "正在核对蓝图…"), /* @__PURE__ */ react.createElement("button", {
			className: "tc-button",
			onClick: close
		}, "取消")));
	}
	//#endregion
	//#region packages/client/src/plugin/team-mount-core.ts
	function teamClient() {
		return {
			inject: [
				"slots",
				"uiWorkspace",
				"sessions",
				"uiConversation"
			],
			apply(ctx) {
				const presence = "dsh-agent-team.presence";
				ctx.uiConversation.views.register({
					target: presence,
					create: () => ({
						empty: false,
						replace: () => true,
						apply: () => true
					}),
					isActive: (ready) => ready
				});
				const feeds = sessionFeeds((id) => ctx.uiConversation.binding(id).activate(presence));
				const occupy = (id) => ctx.slots.inject("conversation.composer", () => ctx.slots.register({
					name: "conversation.composer",
					priority: -20,
					select: ({ sessionId, pendingInteraction }) => sessionId === id && pendingInteraction == null ? {} : null
				}, () => null));
				const show = /* @__PURE__ */ new Set();
				const start = () => {
					for (const fn of show) fn();
				};
				const open = async (id, title) => {
					if (title) try {
						if (!(await ctx.sessions.using(id, { source: "dsh-agent-team" }, (ref) => ref.binding.session.rename(title))).ok) console.warn("Team title remains available in the Team panel.");
					} catch {
						console.warn("Team title remains available in the Team panel.");
					}
					ctx.uiWorkspace.openSession(id);
				};
				const view = "conversation.view", dock = "conversation.input.dock", sidebar = "sidebar.footer.action";
				ctx.slots.inject(view, () => ctx.slots.register({
					name: view,
					id: "team",
					label: () => "团队",
					order: 20
				}, (props) => props.active === false ? react.createElement(react.Fragment) : react.createElement(Scope, {
					...props,
					key: props.sessionId,
					open,
					feeds,
					occupy,
					start
				})));
				ctx.slots.inject(dock, () => ctx.slots.register({
					name: dock,
					id: "team-dock",
					order: 20
				}, (props) => react.createElement(Scope, {
					...props,
					key: props.sessionId,
					dock: true,
					open,
					feeds,
					start
				})));
				ctx.slots.inject(sidebar, () => ctx.slots.register({
					name: sidebar,
					id: "team-new",
					order: 15
				}, (props) => react.createElement(Launch, {
					wide: props.wide,
					open,
					requests: show
				})));
			}
		};
	}
	//#endregion
	exports.teamClient = teamClient;
	return exports;
})({}, React);

return teamUi.teamClient(load)
}})
