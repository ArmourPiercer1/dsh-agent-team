export const HISTORY_STYLES = `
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
`
