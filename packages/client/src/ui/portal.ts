export const css = `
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
`
