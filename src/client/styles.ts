export const STYLE_ID = 'dsh-obsidian-todo-client-style';

export const CLIENT_CSS = `
.dot-root {
  container-type: inline-size;
  --dot-bg: var(--dsw-alias-bg-base, #ffffff);
  --dot-surface: var(--dsw-alias-bg-layer-1, #f7f8fa);
  --dot-surface-2: var(--dsw-alias-bg-layer-2, #eef1f5);
  --dot-text: var(--dsw-alias-label-primary, #1c2430);
  --dot-muted: var(--dsw-alias-label-secondary, #4e5c70);
  --dot-faint: var(--dsw-alias-label-tertiary, #566579);
  --dot-border: var(--dsw-alias-border-l2, rgba(120, 132, 148, 0.2));
  --dot-border-strong: var(--dsw-alias-border-l3, rgba(120, 132, 148, 0.34));
  --dot-accent: var(--dsw-alias-brand-primary, var(--dsw-alias-button-primary-fill, #304fc4));
  --dot-accent-soft: color-mix(in srgb, var(--dot-accent) 12%, transparent);
  --dot-accent-ink: var(--dsw-alias-label-primary-foreground, #ffffff);
  --dot-danger: var(--dsw-alias-state-error-primary, #ae2639);
  --dot-danger-soft: color-mix(in srgb, var(--dot-danger) 11%, transparent);
  --dot-success: var(--dsw-alias-state-success-primary, #096249);
  --dot-success-soft: color-mix(in srgb, var(--dot-success) 12%, transparent);
  --dot-warn: var(--dsw-alias-state-warn-primary, #864607);
  --dot-warn-soft: color-mix(in srgb, var(--dot-warn) 13%, transparent);
  --dot-hover: var(--dsw-alias-interactive-bg-hover, rgba(120, 132, 148, 0.11));
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: var(--dot-text);
  background: var(--dot-bg);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
}
/* The Host's theme variables take precedence in either color scheme. */
@media (prefers-color-scheme: dark) {
  .dot-root {
    color-scheme: dark;
    --dot-bg: var(--dsw-alias-bg-base, #171c25);
    --dot-surface: var(--dsw-alias-bg-layer-1, #212938);
    --dot-surface-2: var(--dsw-alias-bg-layer-2, #2c3648);
    --dot-text: var(--dsw-alias-label-primary, #f2f5fb);
    --dot-muted: var(--dsw-alias-label-secondary, #cad3e6);
    --dot-faint: var(--dsw-alias-label-tertiary, #b3bfd6);
    --dot-accent: var(--dsw-alias-brand-primary, #a6bbff);
    --dot-accent-ink: var(--dsw-alias-label-primary-foreground, #121b38);
    --dot-danger: var(--dsw-alias-state-error-primary, #ffadb2);
    --dot-success: var(--dsw-alias-state-success-primary, #73ddb8);
    --dot-warn: var(--dsw-alias-state-warn-primary, #ffd391);
  }
}
.dot-root *, .dot-root *::before, .dot-root *::after { box-sizing: border-box; }
.dot-root :where(button, input, textarea, select) { font: inherit; color: inherit; }
.dot-root [role="tabpanel"]:focus-visible { outline: 2px solid var(--dot-accent); outline-offset: 2px; }
.dot-root button { cursor: pointer; }
.dot-root button:disabled { cursor: not-allowed; opacity: 0.55; }
.dot-root button:focus-visible, .dot-root input:focus-visible, .dot-root textarea:focus-visible, .dot-root select:focus-visible {
  outline: 2px solid var(--dot-accent);
  outline-offset: 1px;
}
.dot-panel {
  overflow-wrap: anywhere;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 12px 28px;
  scrollbar-width: thin;
}
.dot-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dot-head-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dot-logo {
  width: 24px; height: 24px; border-radius: 8px; flex: 0 0 auto;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--dot-accent); color: var(--dot-accent-ink); font-size: 13px; font-weight: 700;
  box-shadow: 0 3px 8px color-mix(in srgb, var(--dot-accent) 28%, transparent);
}
.dot-head h2 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: 0.01em; white-space: nowrap; }
.dot-count {
  min-width: 20px; padding: 0 6px; border-radius: 999px; background: var(--dot-surface-2);
  color: var(--dot-muted); font-size: 11px; line-height: 19px; text-align: center; font-variant-numeric: tabular-nums;
}
.dot-sync { display: inline-flex; align-items: center; gap: 6px; color: var(--dot-faint); font-size: 11px; white-space: nowrap; }
.dot-sync-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dot-success); flex: 0 0 auto; }
.dot-sync-dot.is-syncing { background: var(--dot-accent); animation: dot-pulse 1.1s ease-in-out infinite; }
.dot-sync-dot.is-error { background: var(--dot-danger); }
.dot-icon-btn {
  border: 0; background: transparent; color: var(--dot-muted); width: 24px; height: 24px;
  border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; font-size: 15px; line-height: 1;
}
.dot-icon-btn:hover:not(:disabled) { background: var(--dot-hover); color: var(--dot-text); }
.dot-icon-btn.is-spinning span { display: inline-block; animation: dot-spin 0.9s linear infinite; }
.dot-sub { display: flex; flex-wrap: wrap; gap: 4px 10px; margin: 5px 0 12px; color: var(--dot-faint); font-size: 11px; }
.dot-sub strong { font-weight: 500; color: var(--dot-muted); }
.dot-source { min-width: 0; overflow-wrap: anywhere; }
.dot-source-key {
  padding: 0 5px; color: var(--dot-muted); background: var(--dot-surface-2);
  font: 11px/1.7 ui-monospace, Consolas, monospace; border-radius: 4px;
}
.dot-bound-pending { color: var(--dot-warn); }
.dot-backup-panel {
  display: grid; gap: 4px; padding: 10px 12px; margin-bottom: 12px; border-radius: 10px;
  border: 1px solid var(--dot-border); background: var(--dot-surface); color: var(--dot-muted);
  font-size: 12px; line-height: 1.6; overflow-wrap: anywhere;
}
.dot-backup-heading { display: flex; justify-content: space-between; gap: 6px; flex-wrap: wrap; color: var(--dot-text); }
.dot-backup-status.is-ready { color: var(--dot-success); }
.dot-backup-status.is-damaged, .dot-backup-panel [role="alert"] { color: var(--dot-danger); }
.dot-backup-status.is-diverged, .dot-backup-legacy { color: var(--dot-warn); }

.dot-quick {
  background: var(--dot-surface); border: 1px solid var(--dot-border); border-radius: 12px;
  padding: 9px; margin-bottom: 10px; display: flex; flex-direction: column; gap: 7px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.dot-quick:focus-within { border-color: color-mix(in srgb, var(--dot-accent) 60%, var(--dot-border)); box-shadow: 0 0 0 3px var(--dot-accent-soft); }
.dot-quick-row { display: flex; gap: 6px; align-items: center; }
.dot-input, .dot-select, .dot-textarea {
  border: 1px solid var(--dot-border-strong); background: var(--dot-bg); border-radius: 8px;
  padding: 6px 8px; width: 100%; min-width: 0; outline: none; color: var(--dot-text);
}
.dot-input::placeholder, .dot-textarea::placeholder { color: var(--dot-faint); }
.dot-input:hover, .dot-select:hover, .dot-textarea:hover { border-color: color-mix(in srgb, var(--dot-accent) 40%, var(--dot-border-strong)); }
.dot-quick-title { flex: 1 1 auto; border-color: transparent; background: transparent; padding-left: 4px; font-size: 13px; }
.dot-quick-title:hover, .dot-quick-title:focus { border-color: transparent; }
.dot-quick-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 0 2px 1px; }
.dot-inline-field { display: inline-flex; align-items: center; gap: 4px; color: var(--dot-faint); font-size: 11px; min-width: 0; }
.dot-inline-field input[type="date"] { border: 0; background: transparent; color: var(--dot-muted); padding: 1px 2px; font-size: 11px; width: 122px; max-width: 100%; }
.dot-inline-field select { border: 0; background: transparent; color: var(--dot-muted); padding: 1px 2px; font-size: 11px; max-width: 96px; }
.dot-quick-hint { margin-left: auto; color: var(--dot-faint); font-size: 11px; white-space: nowrap; }
.dot-btn {
  border: 1px solid var(--dot-border-strong); background: var(--dot-bg); color: var(--dot-text);
  padding: 5px 10px; border-radius: 8px; font-size: 12px; line-height: 1.35; white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
}
.dot-btn:hover:not(:disabled) { background: var(--dot-hover); }
.dot-btn:active:not(:disabled) { transform: translateY(1px); }
.dot-root .dot-btn-primary { background: #3453c7; border-color: transparent; color: #fff; font-weight: 600; padding: 6px 12px; }
.dot-root .dot-btn-primary:hover:not(:disabled) { background: #2942a5; }
.dot-btn-ghost { border-color: transparent; background: transparent; color: var(--dot-muted); }
.dot-btn-ghost:hover:not(:disabled) { background: var(--dot-hover); color: var(--dot-text); }
.dot-btn-danger { color: var(--dot-danger); border-color: color-mix(in srgb, var(--dot-danger) 35%, var(--dot-border)); background: var(--dot-bg); }
.dot-btn-danger:hover:not(:disabled) { background: var(--dot-danger-soft); }
.dot-root .dot-btn-danger-solid { color: #fff; background: #ad2639; border-color: transparent; font-weight: 600; }
.dot-root .dot-btn-danger-solid:hover:not(:disabled) { background: #911c2c; }

.dot-notice {
  display: flex; align-items: flex-start; gap: 8px; padding: 7px 9px; border-radius: 9px;
  border: 1px solid var(--dot-border); background: var(--dot-surface); margin-bottom: 10px; font-size: 12px;
}
.dot-notice.is-ok { border-color: color-mix(in srgb, var(--dot-success) 32%, var(--dot-border)); background: var(--dot-success-soft); }
.dot-notice.is-error { border-color: color-mix(in srgb, var(--dot-danger) 34%, var(--dot-border)); background: var(--dot-danger-soft); color: var(--dot-danger); }
.dot-notice.is-info { border-color: color-mix(in srgb, var(--dot-accent) 30%, var(--dot-border)); background: var(--dot-accent-soft); }
.dot-notice-text { flex: 1 1 auto; min-width: 0; word-break: break-word; }
.dot-notice-actions { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.dot-link-btn { border: 0; background: transparent; color: var(--dot-accent); font-weight: 600; padding: 0 3px; font-size: 12px; text-decoration: underline; text-underline-offset: 2px; }
.dot-notice.is-error .dot-link-btn { color: inherit; }
.dot-notice .dot-icon-btn { width: 20px; height: 20px; font-size: 13px; color: inherit; opacity: 0.75; }

.dot-banner {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 10px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--dot-warn) 32%, var(--dot-border));
  background: var(--dot-warn-soft); color: var(--dot-text); margin-bottom: 10px; font-size: 12px;
}
.dot-banner.is-error { border-color: color-mix(in srgb, var(--dot-danger) 32%, var(--dot-border)); background: var(--dot-danger-soft); }
.dot-banner span { flex: 1 1 150px; min-width: 0; }

.dot-tabs { display: flex; gap: 2px; padding: 3px; background: var(--dot-surface); border-radius: 9px; margin-bottom: 10px; }
.dot-tab {
  flex: 1 1 0; border: 0; background: transparent; color: var(--dot-muted); padding: 5px 6px;
  border-radius: 7px; font-size: 12px; white-space: nowrap; transition: background 0.12s ease, color 0.12s ease;
}
.dot-tab:hover { color: var(--dot-text); }
.dot-tab[aria-selected="true"] { background: var(--dot-bg); color: var(--dot-text); font-weight: 600; box-shadow: 0 1px 3px rgba(20, 30, 45, 0.10); }
.dot-tab-count { margin-left: 3px; color: var(--dot-faint); font-weight: 500; font-variant-numeric: tabular-nums; }
.dot-tab[aria-selected="true"] .dot-tab-count { color: var(--dot-muted); }
.dot-view-note { margin: -3px 2px 9px; color: var(--dot-faint); font-size: 11px; }
.dot-list { display: flex; flex-direction: column; gap: 6px; }
.dot-item {
  border: 1px solid var(--dot-border); border-radius: 11px; background: var(--dot-bg);
  transition: border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
}
.dot-item:hover { border-color: var(--dot-border-strong); }
.dot-item.is-expanded { border-color: color-mix(in srgb, var(--dot-accent) 45%, var(--dot-border)); box-shadow: 0 3px 12px rgba(25, 35, 55, 0.07); }
.dot-item.is-done { background: var(--dot-surface); }
.dot-row { display: flex; align-items: flex-start; gap: 7px; padding: 8px 7px 8px 9px; }
.dot-check {
  flex: 0 0 auto; width: 18px; height: 18px; margin-top: 2px; padding: 0; border-radius: 6px;
  border: 1.5px solid var(--dot-border-strong); background: var(--dot-bg); color: var(--dot-accent-ink);
  display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; line-height: 1;
  transition: background 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
}
.dot-check:hover:not(:disabled) { border-color: var(--dot-accent); background: var(--dot-accent-soft); }
.dot-check[aria-checked="true"] { background: var(--dot-accent); border-color: var(--dot-accent); }
.dot-check:active:not(:disabled) { transform: scale(0.93); }
.dot-row-main {
  flex: 1 1 auto; min-width: 0; border: 0; background: transparent; padding: 0; margin: 0;
  display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; color: inherit;
}
.dot-title { font-size: 13px; font-weight: 550; line-height: 1.45; word-break: break-word; width: 100%; }
.dot-item.is-done .dot-title { color: var(--dot-muted); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--dot-muted) 55%, transparent); }
.dot-preview {
  width: 100%; color: var(--dot-faint); font-size: 11.5px; line-height: 1.4;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dot-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 1px; }
.dot-badge {
  display: inline-flex; align-items: center; gap: 2px; padding: 1px 6px; border-radius: 5px;
  background: var(--dot-surface-2); color: var(--dot-muted); font-size: 11px; line-height: 1.55; white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.dot-badge.is-overdue { background: var(--dot-danger-soft); color: var(--dot-danger); font-weight: 600; }
.dot-badge.is-due-soon { background: var(--dot-warn-soft); color: var(--dot-warn); }
.dot-badge.is-today { background: var(--dot-accent-soft); color: var(--dot-accent); }
.dot-badge.is-priority-highest { background: var(--dot-danger-soft); color: var(--dot-danger); }
.dot-badge.is-priority-high { background: var(--dot-warn-soft); color: var(--dot-warn); }
.dot-badge.is-priority-medium { background: var(--dot-accent-soft); color: var(--dot-accent); }
.dot-badge.is-priority-low { color: var(--dot-faint); }
.dot-badge.is-warn { background: var(--dot-warn-soft); color: var(--dot-warn); }
.dot-badge.is-done { background: var(--dot-success-soft); color: var(--dot-success); }
.dot-row-delete {
  flex: 0 0 auto; border: 0; background: transparent; color: var(--dot-faint); width: 22px; height: 22px;
  border-radius: 6px; padding: 0; font-size: 15px; line-height: 1; opacity: 0.7;
}
.dot-row-delete:hover:not(:disabled) { opacity: 1; background: var(--dot-danger-soft); color: var(--dot-danger); }
.dot-chevron { color: var(--dot-faint); font-size: 10px; margin-left: 1px; transition: transform 0.15s ease; display: inline-block; }
.dot-item.is-expanded .dot-chevron { transform: rotate(90deg); }

.dot-editor {
  border-top: 1px solid var(--dot-border); padding: 10px 10px 10px; display: flex; flex-direction: column; gap: 8px;
  background: var(--dot-surface); border-radius: 0 0 11px 11px;
}
.dot-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.dot-field-label { color: var(--dot-faint); font-size: 11px; letter-spacing: 0.02em; }
.dot-textarea { resize: vertical; min-height: 70px; line-height: 1.55; font-size: 12.5px; }
.dot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 132px), 1fr)); gap: 7px; }
.dot-grid .dot-input, .dot-grid .dot-select { font-size: 12px; padding: 5px 6px; }
.dot-editor-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 1px; }
.dot-spacer { flex: 1 1 auto; }
.dot-confirm {
  border: 1px solid color-mix(in srgb, var(--dot-danger) 35%, var(--dot-border)); background: var(--dot-danger-soft);
  border-radius: 9px; padding: 8px 9px; display: flex; flex-direction: column; gap: 7px; font-size: 12px;
}
.dot-conflicts { display: grid; gap: 7px; min-width: 0; }
.dot-conflict {
  display: grid; gap: 6px; padding: 9px; border-radius: 8px; border: 1px solid var(--dot-border-strong);
  background: var(--dot-warn-soft); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere;
}
.dot-conflict > div:not(.dot-confirm-actions) { white-space: pre-wrap; max-height: 9em; overflow-y: auto; }
.dot-confirm-actions { display: flex; flex-wrap: wrap; gap: 5px; }

.dot-empty { text-align: center; padding: 28px 12px 22px; color: var(--dot-faint); }
.dot-empty-icon {
  width: 38px; height: 38px; border-radius: 50%; margin: 0 auto 10px; display: flex; align-items: center; justify-content: center;
  background: var(--dot-surface); color: var(--dot-muted); font-size: 17px; border: 1px solid var(--dot-border);
}
.dot-empty-title { color: var(--dot-muted); font-size: 12.5px; font-weight: 550; margin-bottom: 2px; }
.dot-empty-text { font-size: 11.5px; line-height: 1.6; }

.dot-setup { padding: 22px 4px 8px; }
.dot-setup-icon {
  width: 42px; height: 42px; border-radius: 13px; display: flex; align-items: center; justify-content: center;
  background: var(--dot-accent-soft); color: var(--dot-accent); font-size: 19px; margin-bottom: 12px;
}
.dot-setup h3 { margin: 0 0 5px; font-size: 15px; font-weight: 650; }
.dot-setup p { margin: 0 0 10px; color: var(--dot-muted); font-size: 12.5px; line-height: 1.65; }
.dot-setup pre {
  margin: 0 0 10px; padding: 9px 10px; border-radius: 9px; background: var(--dot-surface); border: 1px solid var(--dot-border);
  color: var(--dot-text); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; overflow-x: auto;
}
.dot-setup-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
.dot-skeleton { border-radius: 11px; height: 58px; background: linear-gradient(90deg, var(--dot-surface) 20%, var(--dot-surface-2) 40%, var(--dot-surface) 60%); background-size: 200% 100%; animation: dot-shimmer 1.3s linear infinite; margin-bottom: 7px; }
.dot-loading-note { color: var(--dot-faint); font-size: 11.5px; padding: 4px 2px; }

.dot-footer-action {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 0; background: transparent;
  color: var(--dsw-alias-label-secondary, #4e5c70); padding: 6px 8px; border-radius: 8px; font: inherit; font-size: 12px;
  line-height: 1; cursor: pointer; min-height: 30px; max-width: 100%;
}
.dot-footer-action:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(120, 132, 148, 0.11)); color: var(--dsw-alias-label-primary, #1c2430); }
.dot-footer-action:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #304fc4)); outline-offset: 1px; }
.dot-footer-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 5px;
  background: var(--dsw-alias-state-business-primary, var(--dsw-alias-button-primary-fill, #304fc4)); color: #fff; font-size: 10px; font-weight: 700;
}

@keyframes dot-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes dot-pulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
@keyframes dot-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
@container (max-width: 320px) {
  .dot-panel { padding: 12px 10px 24px; }
  .dot-head, .dot-head-title { gap: 5px; }
  .dot-head h2 { font-size: 15px; }
  .dot-sub { gap: 5px 8px; }
  .dot-quick-hint { display: none; }
  .dot-inline-field { width: 100%; justify-content: space-between; }
  .dot-inline-field :is(input[type="date"], select) { width: 136px; max-width: 70%; }
  .dot-tab { min-width: 0; padding-inline: 2px; white-space: normal; }
  .dot-confirm-actions, .dot-setup-actions, .dot-banner, .dot-notice { flex-wrap: wrap; }
  .dot-setup .dot-btn { white-space: normal; }
  .dot-row { padding-inline: 6px; gap: 5px; }
}
@media (prefers-reduced-motion: reduce) {
  .dot-root *, .dot-root *::before, .dot-root *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
}
`;
