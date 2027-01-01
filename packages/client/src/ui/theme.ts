export default `.dsh-team-console { container-type: inline-size; color: var(--dsw-alias-label-primary); height: var(--dsh-conversation-viewport-height, 100%); min-height: 0; min-width: 0; width: 100%; }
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
`
