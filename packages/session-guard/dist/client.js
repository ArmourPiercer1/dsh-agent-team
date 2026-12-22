"use strict";
window.__ModuleLoader__.load({ id: "dsh-session-guard", factory: function guardClient(load) {
        const { createElement: h, useEffect, useRef, useState } = load('react');
        const POLICY_PATH = '.dsh-guard/policy.yaml';
        const POLICY_TEMPLATE = [
            'version: 1',
            'tools:',
            '  read:',
            '    read:',
            '      allow: [src]',
            '      default: deny',
        ].join('\n');
        let sequence = 0;
        function isRecord(value) { return typeof value === 'object' && value !== null && !Array.isArray(value); }
        function parseStatus(value, id) {
            if (!isRecord(value) || value.id !== id)
                return null;
            const state = value.state;
            if (state !== 'hidden' && state !== 'paused' && state !== 'trusted' && state !== 'needs-review' && state !== 'changed')
                return null;
            return { state, id, ...(typeof value.reason === 'string' && value.reason ? { reason: value.reason } : {}) };
        }
        function parsePreview(value, id) {
            if (!isRecord(value) || value.id !== id)
                return null;
            const outcome = value.outcome;
            if (outcome === 'trusted' || outcome === 'unavailable') {
                return { id, outcome, ...(typeof value.reason === 'string' && value.reason ? { reason: value.reason } : {}) };
            }
            if (outcome !== 'preview')
                return null;
            const challenge = value.challenge;
            if (typeof challenge !== 'string' || !challenge)
                return null;
            const rawAction = value.action;
            if (rawAction !== undefined && rawAction !== 'enable' && rawAction !== 'reload')
                return null;
            const previous = typeof value.previous === 'string' && value.previous ? value.previous : undefined;
            const action = rawAction === 'enable' || rawAction === 'reload' ? rawAction : previous ? 'reload' : 'enable';
            return { id, outcome, challenge, previous, action, digest: typeof value.digest === 'string' && value.digest ? value.digest : undefined,
                preview: typeof value.preview === 'string' ? value.preview : undefined, expires: typeof value.expires === 'number' && Number.isFinite(value.expires) ? value.expires : undefined };
        }
        function parseCommit(value) {
            const outcome = isRecord(value) ? value.outcome : undefined;
            if (outcome !== 'enabled' && outcome !== 'reloaded' && outcome !== 'cancelled' && outcome !== 'changed' && outcome !== 'expired' && outcome !== 'invalid')
                return null;
            return { outcome, ...(isRecord(value) && typeof value.reason === 'string' && value.reason ? { reason: value.reason } : {}) };
        }
        async function request(path, fields, signal) {
            const body = new URLSearchParams();
            for (const [name, value] of fields)
                body.append(name, value);
            const response = await fetch(path, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal });
            if (!response.ok)
                throw new Error('request failed');
            return response.json();
        }
        const border = '1px solid rgba(127,127,127,.28)', mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const box = { font: 'inherit', fontSize: '12px', lineHeight: 1.45, color: 'inherit', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' };
        const css = {
            section: { ...box, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', padding: '6px 8px', border, borderRadius: '6px', background: 'transparent' },
            title: { fontWeight: 500, minWidth: 0 }, muted: { opacity: 0.68, minWidth: 0, overflowWrap: 'anywhere' },
            button: { ...box, minHeight: '26px', padding: '3px 8px', color: 'inherit', background: 'transparent', border, borderRadius: '5px', cursor: 'pointer', outlineOffset: '2px' },
            notice: { ...box, flex: '1 0 100%', opacity: 0.8, overflowWrap: 'anywhere' },
            panel: { ...box, flex: '1 0 100%', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
            pre: { ...box, margin: 0, padding: '8px', maxHeight: 'min(42vh, 20rem)', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', fontFamily: mono, fontSize: '11.5px', lineHeight: 1.5, border, borderRadius: '5px', background: 'transparent' },
            mono: { ...box, fontFamily: mono, fontSize: '11px', opacity: 0.68, overflowWrap: 'anywhere' },
            guide: { ...box, flex: '1 0 100%', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, padding: '8px', border, borderRadius: '5px', overflowWrap: 'anywhere' },
            guideTitle: { ...box, fontWeight: 500, minWidth: 0 },
            guideText: { ...box, margin: 0, opacity: 0.82, lineHeight: 1.5, overflowWrap: 'anywhere' },
            guidePath: { ...box, fontFamily: mono, fontSize: '11.5px', padding: '0 3px', border, borderRadius: '3px' },
            templateNote: { ...box, opacity: 0.68, overflowWrap: 'anywhere' },
            actions: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }, hidden: { display: 'none' },
        };
        function Panel({ sessionId }) {
            const id = typeof sessionId === 'string' ? sessionId : '';
            const zh = String(document.documentElement.lang || navigator.language || '').trim().toLowerCase().startsWith('zh');
            const t = zh ? {
                title: '会话权限', review: '查看权限', change: '更改权限', reviewing: '正在查看…', confirming: '正在确认…', confirm: '确认启用', reload: '重新加载更改', cancel: '取消',
                frame: '权限确认结果', preview: '权限更改预览', paused: '已暂停', trusted: '已信任', needs: '待确认', changed: '已更改', digest: 'SHA-256 ', previous: '此前 SHA-256 ',
                trustedNote: '当前权限已受信任。', unavailable: '权限暂不可用。请检查 .dsh-guard/policy.yaml 后重试。', loadError: '无法加载权限。请检查 .dsh-guard/policy.yaml 后重新查看。', commitError: '无法确认，请重新查看。',
                enabled: '已启用', reloaded: '已重新加载', cancelled: '已取消', cChanged: '已更改', expired: '已过期', invalid: '已失效',
                setupTitle: '检查会话权限配置', setupIntro: '请检查工作区中的权限文件 ', setupIntroAfter: '。再次确认权限前，会话保持暂停。',
                setupHow: '请在受限会话之外手动创建或修正该文件，例如使用外部编辑器、终端，或让不受限的会话协助准备。本页会自动刷新。',
                templateNote: '下例仅允许读取 src 目录。', templateLabel: '最小权限模板',
            } : {
                title: 'Session permissions', review: 'Review permissions', change: 'Change permissions', reviewing: 'Reviewing…', confirming: 'Confirming…', confirm: 'Confirm enable', reload: 'Reload changes', cancel: 'Cancel',
                frame: 'Permission confirmation result', preview: 'Permission change preview', paused: 'Paused', trusted: 'Trusted', needs: 'Needs review', changed: 'Changed', digest: 'SHA-256 ', previous: 'Previous SHA-256 ',
                trustedNote: 'The current permissions are trusted.', unavailable: 'Permissions are unavailable. Check .dsh-guard/policy.yaml and try again.', loadError: 'Could not load permissions. Check .dsh-guard/policy.yaml and review again.', commitError: 'Could not confirm. Review again.',
                enabled: 'enabled', reloaded: 'reloaded', cancelled: 'cancelled', cChanged: 'changed', expired: 'expired', invalid: 'invalid',
                setupTitle: 'Check session permissions', setupIntro: 'Check the workspace policy at ', setupIntroAfter: '. The session stays paused until permissions can be verified.',
                setupHow: 'Edit the file outside this session. Use a text editor or an unrestricted session. This page checks for changes automatically.',
                templateNote: 'This example allows reads under src only.', templateLabel: 'Minimal policy template',
            };
            const [status, setStatus] = useState(null), [preview, setPreview] = useState(null);
            const [notice, setNotice] = useState(null), [reviewing, setReviewing] = useState(false), [submitting, setSubmitting] = useState(false);
            const [frameName] = useState(() => 'dsh-guard-result-' + (++sequence));
            const frameRef = useRef(null), pending = useRef(null);
            const previewAbort = useRef(null), lastState = useRef(null);
            const clearPreview = () => { previewAbort.current?.abort(); previewAbort.current = null; setPreview(null); setReviewing(false); };
            const stateText = { hidden: '', paused: t.paused, trusted: t.trusted, 'needs-review': t.needs, changed: t.changed };
            const commitText = { enabled: t.enabled, reloaded: t.reloaded, cancelled: t.cancelled, changed: t.cChanged, expired: t.expired, invalid: t.invalid };
            useEffect(() => {
                clearPreview();
                pending.current = null;
                lastState.current = null;
                setStatus(null);
                setNotice(null);
                setSubmitting(false);
                if (!id)
                    return;
                let alive = true, timer;
                const controller = new AbortController();
                async function poll() {
                    let verified = false;
                    try {
                        const value = await request('/dsh-session-guard/status', [['id', id]], controller.signal);
                        const next = alive ? parseStatus(value, id) : null;
                        if (next) {
                            verified = true;
                            if (lastState.current !== null && lastState.current !== next.state)
                                clearPreview();
                            lastState.current = next.state;
                            setStatus(next);
                        }
                    }
                    catch { }
                    if (!alive)
                        return;
                    if (!verified) {
                        lastState.current = null;
                        clearPreview();
                        setStatus(null);
                    }
                    timer = setTimeout(poll, 1500);
                }
                void poll();
                return () => { alive = false; controller.abort(); if (timer !== undefined)
                    clearTimeout(timer); previewAbort.current?.abort(); previewAbort.current = null; pending.current = null; };
            }, [id]);
            async function review() {
                if (!id || !status || status.id !== id || reviewing || submitting)
                    return;
                previewAbort.current?.abort();
                const controller = new AbortController();
                previewAbort.current = controller;
                setReviewing(true);
                setNotice(null);
                setPreview(null);
                try {
                    const next = parsePreview(await request('/dsh-session-guard/preview', [['id', id]], controller.signal), id);
                    if (previewAbort.current !== controller || controller.signal.aborted)
                        return;
                    if (!next)
                        throw new Error('invalid');
                    if (next.outcome === 'preview')
                        setPreview(next);
                    else
                        setNotice(next.outcome === 'trusted' ? t.trustedNote : t.unavailable + (next.reason ? ' ' + next.reason : ''));
                }
                catch {
                    if (previewAbort.current === controller && !controller.signal.aborted) {
                        setPreview(null);
                        setNotice(t.loadError);
                    }
                }
                finally {
                    if (previewAbort.current === controller) {
                        previewAbort.current = null;
                        setReviewing(false);
                    }
                }
            }
            function submit(event, action) {
                const native = isRecord(event) && isRecord(event.nativeEvent) ? event.nativeEvent : undefined;
                const userActivation = navigator.userActivation;
                if (!isRecord(event) || (event.isTrusted !== true && native?.isTrusted !== true) || window.top !== window || userActivation?.isActive !== true)
                    return;
                if (!preview || preview.id !== id || submitting || (action !== 'cancel' && action !== preview.action))
                    return;
                const frame = frameRef.current;
                if (!frame || !document.body)
                    return;
                pending.current = { id, frame };
                setSubmitting(true);
                setNotice(null);
                setPreview(null);
                const form = document.createElement('form');
                form.method = 'POST';
                form.target = frameName;
                form.action = '/dsh-session-guard/commit';
                const fields = [['id', id], ['challenge', preview.challenge], ['action', action]];
                for (const [name, value] of fields) {
                    const input = document.createElement('input');
                    input.type = 'hidden';
                    input.name = name;
                    input.value = value;
                    form.append(input);
                }
                try {
                    document.body.append(form);
                    form.submit();
                }
                catch {
                    pending.current = null;
                    setSubmitting(false);
                    setNotice(t.commitError);
                }
                finally {
                    form.remove();
                }
            }
            function onFrameLoad() {
                const ticket = pending.current;
                if (!ticket || ticket.id !== id)
                    return;
                pending.current = null;
                let outcome = null, reason = '';
                try {
                    const text = (ticket.frame.contentDocument?.body?.textContent ?? '').trim();
                    if (text) {
                        const parsed = parseCommit(JSON.parse(text));
                        if (parsed) {
                            outcome = parsed.outcome;
                            reason = parsed.reason ?? '';
                        }
                    }
                }
                catch { }
                setSubmitting(false);
                setNotice(outcome ? commitText[outcome] + (outcome === 'invalid' && reason ? ' — ' + reason : '') : t.commitError);
            }
            if (!id)
                return null;
            const shownStatus = status && status.id === id ? status : null;
            const visible = shownStatus !== null && shownStatus.state !== 'hidden';
            const activePreview = preview && preview.id === id ? preview : null;
            const showSetup = visible && shownStatus?.state === 'paused';
            const isReload = activePreview?.action === 'reload', message = submitting ? t.confirming : notice;
            const button = (label, onClick, disabled = false) => h('button', { type: 'button', disabled, onClick, style: disabled ? { ...css.button, opacity: 0.55, cursor: 'default' } : css.button }, label);
            return h('section', { hidden: !visible, 'aria-label': t.title, 'aria-busy': reviewing || submitting, style: visible ? css.section : css.hidden }, h('iframe', { ref: (node) => { frameRef.current = node; }, name: frameName, title: t.frame, hidden: true, tabIndex: -1, style: css.hidden, onLoad: onFrameLoad }), visible ? h('span', { style: css.title }, t.title) : null, visible && shownStatus ? h('span', { style: css.muted }, stateText[shownStatus.state]) : null, visible ? button(reviewing ? t.reviewing : shownStatus?.state === 'trusted' ? t.change : t.review, () => { void review(); }, reviewing || submitting) : null, visible && message ? h('div', { role: 'status', 'aria-live': 'polite', style: css.notice }, message) : null, showSetup ? h('div', { role: 'note', 'aria-label': t.setupTitle, style: css.guide }, h('div', { style: css.guideTitle }, t.setupTitle), h('div', { style: css.guideText }, t.setupIntro, h('code', { style: css.guidePath }, POLICY_PATH), t.setupIntroAfter), shownStatus?.reason ? h('div', { style: css.guideText }, shownStatus.reason) : null, h('div', { style: css.guideText }, t.setupHow), h('div', { style: css.templateNote }, t.templateNote), h('pre', { style: css.pre, tabIndex: 0, 'aria-label': t.templateLabel }, h('code', null, POLICY_TEMPLATE))) : null, visible && activePreview ? h('div', { style: css.panel }, activePreview.preview ? h('pre', { style: css.pre, tabIndex: 0, 'aria-label': t.preview }, activePreview.preview) : null, activePreview.digest ? h('div', { style: css.mono }, t.digest + activePreview.digest) : null, isReload && activePreview.previous ? h('div', { style: css.mono }, t.previous + activePreview.previous) : null, h('div', { style: css.actions }, button(isReload ? t.reload : t.confirm, event => submit(event, isReload ? 'reload' : 'enable'), submitting), button(t.cancel, event => submit(event, 'cancel'), submitting))) : null);
        }
        return { inject: ['slots'], apply(ctx) {
                const name = 'conversation.input.dock';
                ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'session-guard', order: 10 }, ({ sessionId }) => h(Panel, { sessionId, key: sessionId ?? '' })));
            } };
    } });
