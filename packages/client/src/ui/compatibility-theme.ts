export const COMPATIBILITY_STYLES = `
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
`
