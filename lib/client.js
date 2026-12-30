/* Built by scripts/build-client.mjs. Do not edit lib/client.js directly; edit src/client/. */
window.__ModuleLoader__.load({
  id: "dsh-obsidian-todo",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  default: () => index_default,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react2 = require("react");

// src/client/api.ts
var API_BASE = "/dsh-obsidian-todo";
var ApiFailure = class extends Error {
  constructor(code, message, status = 0, details = {}) {
    super(message);
    __publicField(this, "code");
    __publicField(this, "status");
    __publicField(this, "details");
    this.name = "ApiFailure";
    this.code = code;
    this.status = status;
    this.details = details;
  }
};
function toApiFailure(error) {
  if (error instanceof ApiFailure) return error;
  return new ApiFailure("NETWORK_ERROR", "DSH 待办服务暂时不可用，请检查服务后重试。");
}
function usablePayload(action, data) {
  if (action === "/setup") {
    return typeof data.cancelled === "boolean" && typeof data.configured === "boolean" && (data.cancelled || data.configured && typeof data.noteName === "string" && typeof data.noteKey === "string");
  }
  if (typeof data.noteKey !== "string" || !data.noteKey) return false;
  if (action === "/backups") {
    const b = data.backups;
    return Boolean(b && ["default", "custom"].includes(b.storage) && ["empty", "ready", "diverged", "damaged", "missing"].includes(b.status) && [b.count, b.retention, b.legacyCount].every((v) => Number.isInteger(v) && v >= 0) && (b.latestAt === null || typeof b.latestAt === "string"));
  }
  return typeof data.revision === "string" && !!data.revision && typeof data.noteName === "string" && Array.isArray(data.issues) && data.issues.every((i) => i && typeof i === "object") && Array.isArray(data.duplicateIds) && data.duplicateIds.every((v) => typeof v === "string") && Array.isArray(data.tasks) && data.tasks.every((t) => t && typeof t.title === "string" && typeof t.detail === "string" && typeof t.completed === "boolean" && [t.id, t.due, t.scheduled, t.done, t.priority].every((v) => v === null || typeof v === "string"));
}
async function request(action, options = {}) {
  const { method = "GET", body, signal } = options;
  let response;
  try {
    response = await fetch(`${API_BASE}${action}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === void 0 ? void 0 : { "content-type": "application/json" },
      body: body === void 0 ? void 0 : JSON.stringify(body),
      signal
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    const hint = method === "POST" ? "操作结果待确认，请先刷新核对，再决定是否重试。" : "请确认 DSH 正在运行，然后重试。";
    throw new ApiFailure("NETWORK_ERROR", `暂时连不上待办服务。${hint}`);
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiFailure("BAD_RESPONSE", `服务返回了无法解析的响应（HTTP ${response.status}）。`, response.status);
  }
  if (!response.ok || payload?.ok !== true) {
    const info = payload?.error ?? {};
    throw new ApiFailure(
      typeof info.code === "string" ? info.code : "HTTP_ERROR",
      typeof info.message === "string" ? info.message : `请求失败（HTTP ${response.status}）。`,
      response.status,
      info.details && typeof info.details === "object" ? info.details : {}
    );
  }
  if (typeof payload.bindingId !== "string" || !payload.bindingId) {
    throw new ApiFailure("INCOMPATIBLE_HOST", "待办服务未提供笔记绑定标识，请确认面板和 Host 已同时更新并重新加载。");
  }
  if (!usablePayload(action, payload)) {
    const hint = method === "POST" ? "操作结果待确认，请先刷新核对。" : "请重试或检查面板与 Host 的版本。";
    throw new ApiFailure("BAD_RESPONSE", `待办服务返回的数据不完整。${hint}`, response.status);
  }
  return payload;
}
var api = {
  list(signal) {
    return request("/list", { signal });
  },
  backups() {
    return request("/backups");
  },
  setup(bindingId) {
    return request("/setup", { method: "POST", body: { bindingId } });
  },
  create(input) {
    return request("/create", { method: "POST", body: input });
  },
  update(id, patch, base) {
    return request("/update", { method: "POST", body: { id, patch, ...base } });
  },
  toggle(id, completed, base) {
    return request("/toggle", { method: "POST", body: { id, completed, ...base } });
  },
  remove(id, base) {
    return request("/delete", { method: "POST", body: { id, ...base } });
  },
  undo({ undoId, bindingId, baseRevision }) {
    return request("/undo", { method: "POST", body: { bindingId, baseRevision, undoId } });
  },
  sync(base) {
    return request("/sync", { method: "POST", body: base });
  }
};

// src/client/logic.ts
var PRIORITY_EMOJI = {
  highest: "🔺",
  high: "⏫",
  medium: "🔼",
  low: "🔽"
};
var PRIORITY_LABEL = {
  highest: "最高",
  high: "高",
  medium: "中",
  low: "低"
};
var PRIORITY_OPTIONS = [
  { value: null, label: "无优先级" },
  { value: "highest", label: "🔺 最高" },
  { value: "high", label: "⏫ 高" },
  { value: "medium", label: "🔼 中" },
  { value: "low", label: "🔽 低" }
];
var PRIORITY_RANK = { highest: 0, high: 1, medium: 2, low: 3 };
function localDateString(date = /* @__PURE__ */ new Date()) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function dateUtcMs(value) {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}
function daysBetween(from, to) {
  return Math.round((dateUtcMs(to) - dateUtcMs(from)) / 864e5);
}
function shortDate(value, today) {
  if (!value) return "";
  if (value.slice(0, 4) === today.slice(0, 4)) return value.slice(5);
  return value;
}
function classifyForDay(task, today) {
  const sortDate = task.due ?? task.scheduled ?? null;
  const overdue = Boolean(
    task.due && task.due < today || !task.due && task.scheduled && task.scheduled < today
  );
  return {
    status: overdue ? "overdue" : "today",
    overdueDays: overdue && sortDate ? daysBetween(sortDate, today) : 0,
    sortDate
  };
}
function isDueForDay(task, today) {
  if (task.completed) return false;
  return Boolean(task.scheduled && task.scheduled <= today || task.due && task.due <= today);
}
function compareDayTasks(a, b, today) {
  const ca = classifyForDay(a, today);
  const cb = classifyForDay(b, today);
  const ra = ca.status === "overdue" ? 0 : 1;
  const rb = cb.status === "overdue" ? 0 : 1;
  if (ra !== rb) return ra - rb;
  if (ca.sortDate !== cb.sortDate) {
    if (ca.sortDate === null) return 1;
    if (cb.sortDate === null) return -1;
    return ca.sortDate < cb.sortDate ? -1 : 1;
  }
  const pa = PRIORITY_RANK[a.priority ?? ""] ?? 99;
  const pb = PRIORITY_RANK[b.priority ?? ""] ?? 99;
  if (pa !== pb) return pa - pb;
  return String(a.id ?? "").localeCompare(String(b.id ?? ""));
}
function compareOpenTasks(a, b, today) {
  const bucket = (task) => {
    const info = classifyForDay(task, today);
    if (info.status === "overdue") return 0;
    if (isDueForDay(task, today)) return 1;
    return 2;
  };
  const ba = bucket(a);
  const bb = bucket(b);
  if (ba !== bb) return ba - bb;
  if (ba === 0) return compareDayTasks(a, b, today);
  const sa = a.due ?? a.scheduled ?? null;
  const sb = b.due ?? b.scheduled ?? null;
  if (sa !== sb) {
    if (sa === null) return 1;
    if (sb === null) return -1;
    return sa < sb ? -1 : 1;
  }
  const pa = PRIORITY_RANK[a.priority ?? ""] ?? 99;
  const pb = PRIORITY_RANK[b.priority ?? ""] ?? 99;
  if (pa !== pb) return pa - pb;
  return String(a.id ?? "").localeCompare(String(b.id ?? ""));
}
function visibleTasks(tasks, view, today) {
  if (view === "today") {
    return tasks.filter((task) => isDueForDay(task, today)).sort((a, b) => compareDayTasks(a, b, today));
  }
  if (view === "done") {
    return tasks.filter((task) => task.completed).sort((a, b) => {
      const da = a.done ?? "";
      const db = b.done ?? "";
      if (da !== db) return da < db ? 1 : -1;
      return String(a.id ?? "").localeCompare(String(b.id ?? ""));
    });
  }
  return tasks.filter((task) => !task.completed).sort((a, b) => compareOpenTasks(a, b, today));
}
function taskIssue(task, duplicateIds) {
  return !task.id || duplicateIds.includes(task.id);
}
function todayCount(tasks, today) {
  return tasks.filter((task) => isDueForDay(task, today)).length;
}
function snapshotCounts(snapshot, today) {
  if (!snapshot) return { open: 0, today: 0, done: 0 };
  return {
    open: snapshot.tasks.filter((task) => !task.completed).length,
    today: todayCount(snapshot.tasks, today),
    done: snapshot.tasks.filter((task) => task.completed).length
  };
}

// src/client/styles.ts
var STYLE_ID = "dsh-obsidian-todo-client-style";
var CLIENT_CSS = `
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

// src/client/editor.ts
var fieldLabels = {
  title: "标题",
  detail: "详情",
  scheduled: "计划日期",
  due: "截止日期",
  priority: "优先级"
};
var fields = Object.keys(fieldLabels);
function writeBase(snapshot) {
  return { baseRevision: snapshot.revision, bindingId: snapshot.bindingId };
}
function matchesBase(snapshot, base) {
  return snapshot.bindingId === base.bindingId && snapshot.revision === base.baseRevision;
}
function openSession(snapshot, task) {
  const original = {
    title: task.title,
    detail: task.detail ?? "",
    scheduled: task.scheduled ?? "",
    due: task.due ?? "",
    priority: task.priority ?? ""
  };
  return { id: task.id, base: writeBase(snapshot), original, draft: { ...original }, conflicts: [] };
}
function hasDraft(session) {
  return Boolean(session && (session.blocked || session.conflicts.length || fields.some((field) => session.original[field] !== session.draft[field])));
}
function changedFields({ original, draft }) {
  const patch = {};
  if (draft.title.trim() !== original.title) patch.title = draft.title.trim();
  if (draft.detail !== original.detail) patch.detail = draft.detail;
  if (draft.scheduled !== original.scheduled) patch.scheduled = draft.scheduled || null;
  if (draft.due !== original.due) patch.due = draft.due || null;
  if (draft.priority !== original.priority) patch.priority = draft.priority || null;
  return patch;
}
function mergeSession(local, latest, task) {
  const sameNote = latest.bindingId === local.base.bindingId;
  if (!sameNote || !task?.id || task.id !== local.id || task.archived || latest.duplicateIds.includes(local.id)) {
    const reason = sameNote ? "原任务已移出当前视图或 ID 有变化" : "已切换笔记";
    return { ...local, blocked: `${reason}，已停止保存。请先复制草稿，再点「取消」重新读取。` };
  }
  const next = openSession(latest, { ...task, id: task.id });
  for (const field of fields) {
    const mine = local.draft[field];
    const original = local.original[field];
    const remote = next.original[field];
    if (mine === original || mine === remote) continue;
    next.draft = { ...next.draft, [field]: mine };
    if (remote !== original) next.conflicts.push(field);
  }
  return next;
}
function resolveField(session, field, useRemote) {
  return {
    ...session,
    draft: useRemote ? { ...session.draft, [field]: session.original[field] } : session.draft,
    conflicts: session.conflicts.filter((name) => name !== field)
  };
}

// src/client/backups.tsx
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var labels = {
  empty: "本笔记还没有备份。",
  ready: "最新备份与当前笔记匹配，已通过校验。",
  diverged: "备份后笔记已有变化，请勿直接回退。",
  damaged: "最新备份校验失败，已停止使用该备份。",
  missing: "源笔记暂时找不到，备份仍保留，未自动创建文件。"
};
function useBackupPreview() {
  const [preview, setPreview] = (0, import_react.useState)(null);
  const generation = (0, import_react.useRef)(0);
  const clearPreview = (0, import_react.useCallback)(() => {
    generation.current++;
    setPreview(null);
  }, []);
  (0, import_react.useEffect)(() => () => {
    generation.current++;
  }, []);
  const openPreview = async (snapshot) => {
    const ticket = ++generation.current;
    setPreview({ state: "loading" });
    try {
      const result = await api.backups();
      if (ticket !== generation.current) return;
      if (result.bindingId !== snapshot.bindingId || result.noteKey !== snapshot.noteKey) {
        setPreview({ state: "error", message: "当前笔记已切换，请先刷新待办列表。" });
        return;
      }
      setPreview({ state: "loaded", info: result.backups, outdated: result.revision !== snapshot.revision });
    } catch (error) {
      if (ticket === generation.current) {
        setPreview({ state: "error", message: `读取备份状态失败：${toApiFailure(error).message}` });
      }
    }
  };
  return { preview, clearPreview, openPreview };
}
function BackupPreview({ preview, onReload }) {
  const info = preview.state === "loaded" ? preview.info : null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { id: "dot-backup-preview", className: "dot-backup-panel", "aria-live": "polite", "aria-busy": preview.state === "loading", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-backup-heading", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("b", { children: "本笔记的备份" }),
      preview.state !== "loading" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-link-btn", onClick: onReload, children: "重新检查" })
    ] }),
    preview.state === "loading" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "正在检查本地备份…" }),
    preview.state === "error" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { role: "alert", children: preview.message }),
    info && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        info.storage === "custom" ? "自定义目录" : "笔记旁的默认目录",
        " ·",
        info.retention > 0 ? ` 已存 ${info.count} / ${info.retention} 份` : ` 下次写入后不保留备份（现存 ${info.count} 份）`
      ] }),
      info.latestAt && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        "最近备份：",
        new Date(info.latestAt).toLocaleString("zh-CN", { hour12: false })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: `dot-backup-status is-${info.status}`, children: labels[info.status] }),
      preview.state === "loaded" && preview.outdated && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: "磁盘版本有更新，待办列表尚未刷新。" }),
      info.count > info.retention && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: "超出当前保留上限；更改策略不会立即删除已有备份。" }),
      info.legacyCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-backup-legacy", children: [
        "根目录另有 ",
        info.legacyCount,
        " 份旧版备份，来源未确认，不参与撤销和清理。"
      ] })
    ] })
  ] });
}

// src/client/index.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var TAB_ID = "dsh-obsidian-todo/panel";
var TAB_KIND = "obsidianTodo";
var POLL_INTERVAL_MS = 4e3;
var VIEWS = ["open", "today", "done"];
var VIEW_LABELS = { open: "全部", today: "今日", done: "已完成" };
function ensureStyles() {
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    style.setAttribute("data-plugin", "dsh-obsidian-todo");
    document.head.appendChild(style);
  }
  style.textContent = CLIENT_CSS;
}
function clockLabel(date) {
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}
function priorityBadge(priority) {
  if (!priority) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: `dot-badge is-priority-${priority}`, title: `优先级：${PRIORITY_LABEL[priority]}`, children: [
    PRIORITY_EMOJI[priority],
    " ",
    PRIORITY_LABEL[priority]
  ] });
}
function SetupCard({
  failure,
  onRetry,
  onPick,
  picking
}) {
  const pickButton = /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn dot-btn-primary", onClick: onPick, disabled: picking, children: picking ? "请在弹出的窗口里选择…" : "选择 Obsidian 笔记…" });
  if (failure.code === "NOT_CONFIGURED") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-setup", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-setup-icon", "aria-hidden": "true", children: "⌂" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { children: "先把待办笔记接上" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: "先选 Obsidian 库，再选一篇待办笔记。也可以在库里新建 DSH待办.md。选好后立即生效。" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: "默认打开面板会自动补齐缺失或重复的任务 ID，并保留自定义块 ID。请先确认选中的是待办专用笔记。" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-setup-actions", children: [
        pickButton,
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: onRetry, disabled: picking, children: "重试" })
      ] })
    ] });
  }
  if (failure.code === "NOT_FOUND") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-setup", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-setup-icon", "aria-hidden": "true", children: "✎" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { children: "待办笔记还不存在" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: "配置已经读到，但那个路径下还没有这篇笔记。用下面的按钮重新选一篇，或新建库里的 DSH待办.md；选完立即生效。" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-setup-actions", children: [
        pickButton,
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: onRetry, disabled: picking, children: "重试" })
      ] })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-setup", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-setup-icon", "aria-hidden": "true", children: "!" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { children: "暂时读不到待办" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: failure.message || "DSH 待办服务没有响应。" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-setup-actions", children: [
      pickButton,
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: onRetry, disabled: picking, children: "重试" })
    ] })
  ] });
}
var EMPTY_QUICK = {
  title: "",
  due: "",
  priority: "",
  bindingId: void 0
};
function EditConflicts({ session, onResolve }) {
  if (session.blocked) return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { role: "alert", className: "dot-banner is-error", children: session.blocked });
  if (!session.conflicts.length) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-conflicts", children: session.conflicts.map((field) => {
    const display = (value) => field === "priority" ? PRIORITY_OPTIONS.find((item) => item.value === value)?.label ?? "无优先级" : value || "（空）";
    const label = fieldLabels[field];
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-conflict", role: "group", "aria-label": `${label}冲突`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("strong", { children: [
        label,
        " · 两边都有改动"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
        "笔记：",
        display(session.original[field])
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
        "草稿：",
        display(session.draft[field])
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-confirm-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => onResolve(field, true), children: "采用笔记值" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => onResolve(field, false), children: "保留我的修改" })
      ] })
    ] }, field);
  }) });
}
function TodoPanel() {
  const [snapshot, setSnapshot] = (0, import_react2.useState)(null);
  const snapshotRef = (0, import_react2.useRef)(null);
  const [pendingNote, setPendingNote] = (0, import_react2.useState)(null);
  const { preview, openPreview, clearPreview } = useBackupPreview();
  const [fatal, setFatal] = (0, import_react2.useState)(null);
  const [syncError, setSyncError] = (0, import_react2.useState)(null);
  const [syncing, setSyncing] = (0, import_react2.useState)(false);
  const syncingRef = (0, import_react2.useRef)(false);
  const [lastSynced, setLastSynced] = (0, import_react2.useState)(null);
  const [busy, setBusy] = (0, import_react2.useState)(null);
  const busyRef = (0, import_react2.useRef)(false);
  const [view, setView] = (0, import_react2.useState)("open");
  const [quick, setQuick] = (0, import_react2.useState)(EMPTY_QUICK);
  const { title: quickTitle, due: quickDue, priority: quickPriority } = quick;
  const quickPending = Boolean(quickTitle || quickDue || quickPriority);
  const quickDetached = quickPending && quick.bindingId !== snapshot?.bindingId;
  const [editor, setEditor] = (0, import_react2.useState)(null);
  const editorRef = (0, import_react2.useRef)(null);
  const expandedId = editor?.id;
  const draft = editor?.draft;
  const [confirmDeleteId, setConfirmDeleteId] = (0, import_react2.useState)(null);
  const [notice, setNotice] = (0, import_react2.useState)(null);
  const [picking, setPicking] = (0, import_react2.useState)(false);
  const pickingRef = (0, import_react2.useRef)(false);
  const readGeneration = (0, import_react2.useRef)(0);
  const locked = picking || busy !== null;
  const changeQuick = (patch) => {
    setQuick((prev) => ({
      ...prev,
      ...patch,
      bindingId: prev.title || prev.due || prev.priority ? prev.bindingId : snapshot?.bindingId
    }));
  };
  const showEditor = (next) => {
    editorRef.current = next;
    setEditor(next);
    setConfirmDeleteId(null);
  };
  const canLeaveEditor = () => {
    if (busyRef.current || pickingRef.current) return false;
    if (!hasDraft(editorRef.current)) return true;
    setNotice({
      kind: "info",
      text: editorRef.current?.blocked ? "当前只保留旧草稿，请先复制内容再点「取消」。" : "还有未保存的修改，请先保存或点「取消」放弃草稿。"
    });
    return false;
  };
  const clearSnapshot = (0, import_react2.useCallback)(() => {
    clearPreview();
    setPendingNote(null);
    snapshotRef.current = null;
    setSnapshot(null);
    setLastSynced(null);
    setNotice(null);
    setSyncError(null);
    setFatal(null);
  }, [clearPreview]);
  const applySnapshot = (0, import_react2.useCallback)((next) => {
    const switched = snapshotRef.current && snapshotRef.current.bindingId !== next.bindingId;
    if (switched || next.revision !== snapshotRef.current?.revision) clearPreview();
    setPendingNote(null);
    snapshotRef.current = next;
    setSnapshot(next);
    setFatal(null);
    setLastSynced(/* @__PURE__ */ new Date());
    setSyncError(null);
    setNotice((prev) => {
      if (switched) return { kind: "info", text: `当前笔记已切换为：${next.noteName}` };
      if (prev?.undo && !matchesBase(next, prev.undo)) {
        return { kind: "info", text: "笔记已变化，原归档的快捷撤销已失效。" };
      }
      return prev;
    });
  }, [clearPreview]);
  const invalidateRead = () => {
    readGeneration.current++;
    syncingRef.current = false;
    setSyncing(false);
  };
  const refresh = (0, import_react2.useCallback)(async (signal) => {
    if (editorRef.current || busyRef.current || pickingRef.current || syncingRef.current) return;
    const generation = ++readGeneration.current;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const data = await api.list(signal);
      if (generation === readGeneration.current) applySnapshot(data);
    } catch (error) {
      if (generation !== readGeneration.current || signal?.aborted) return;
      const failure = toApiFailure(error);
      const { bindingId, noteName, noteKey: noteKey2, reason } = failure.details;
      const changed = typeof bindingId === "string" && bindingId !== snapshotRef.current?.bindingId;
      if (failure.code === "NOT_CONFIGURED") {
        clearSnapshot();
        setFatal(failure);
      } else if (changed || failure.code === "NOT_FOUND" || reason === "binding") {
        clearSnapshot();
        if (typeof noteName === "string" && typeof noteKey2 === "string") {
          setPendingNote({ name: noteName, key: noteKey2 });
        }
        if (failure.code === "NOT_FOUND") setFatal(failure);
        else setSyncError(failure.message);
      } else {
        setSyncError(failure.message);
      }
    } finally {
      if (generation === readGeneration.current) {
        syncingRef.current = false;
        setSyncing(false);
      }
    }
  }, [applySnapshot, clearSnapshot]);
  (0, import_react2.useEffect)(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(onVisible, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      readGeneration.current++;
      syncingRef.current = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);
  const pickAndBind = async () => {
    if (!canLeaveEditor()) return;
    if (quickPending) {
      setNotice({ kind: "info", text: "请先添加或清空快速新增的草稿，再更换笔记。" });
      return;
    }
    invalidateRead();
    pickingRef.current = true;
    setPicking(true);
    let switched = false;
    try {
      const result = await api.setup(snapshotRef.current?.bindingId);
      if (result.cancelled) {
        setNotice((prev) => ({ kind: "info", text: "已取消，配置没有改动。", undo: prev?.undo }));
        return;
      }
      switched = true;
      showEditor(null);
      clearSnapshot();
      if (result.noteName) setPendingNote({ name: result.noteName, key: result.noteKey });
      const data = await api.list();
      applySnapshot(data);
      setNotice(data.bindingId === result.bindingId ? { kind: "ok", text: `已绑定新的待办笔记：${data.noteName}` } : { kind: "info", text: `笔记已再次切换，当前显示：${data.noteName}` });
    } catch (error) {
      const failure = toApiFailure(error);
      if (switched) {
        setSyncError(`已更换笔记，但读取列表失败。请重试：${failure.message}`);
      } else if (failure.details.reason === "binding" || ["NETWORK_ERROR", "BAD_RESPONSE", "INCOMPATIBLE_HOST"].includes(failure.code)) {
        showEditor(null);
        clearSnapshot();
        setSyncError("待办绑定结果待确认，已停用旧列表。请重试读取。");
      } else {
        setNotice({ kind: "error", text: `选择笔记失败：${failure.message}` });
      }
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  };
  const cancelEdit = () => {
    const wasBlocked = editorRef.current?.blocked;
    showEditor(null);
    setNotice((prev) => prev?.undo ? prev : null);
    if (wasBlocked) void refresh();
  };
  const openEditor = (task) => {
    if (!snapshot || !canLeaveEditor()) return;
    if (!task.id || taskIssue(task, snapshot.duplicateIds)) {
      setNotice({ kind: "error", text: "这条任务暂时只读。请查看顶部 ID 提示，先在原笔记中核对块引用。" });
      return;
    }
    invalidateRead();
    showEditor(openSession(snapshot, { ...task, id: task.id }));
  };
  const toggleExpanded = (task) => {
    if (task.id && editorRef.current?.id === task.id) {
      if (canLeaveEditor()) showEditor(null);
    } else {
      openEditor(task);
    }
  };
  const updateDraft = (patch) => {
    const current = editorRef.current;
    if (!current || current.blocked || busyRef.current) return;
    showEditor({ ...current, draft: { ...current.draft, ...patch } });
  };
  const chooseView = (mode) => {
    if (view === mode) return true;
    if (!canLeaveEditor()) return false;
    showEditor(null);
    setView(mode);
    return true;
  };
  const navigateView = (event, index) => {
    const size = VIEWS.length;
    let next;
    switch (event.key) {
      case "Home":
        next = 0;
        break;
      case "End":
        next = size - 1;
        break;
      case "ArrowLeft":
        next = (index + size - 1) % size;
        break;
      case "ArrowRight":
        next = (index + 1) % size;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (chooseView(VIEWS[next])) {
      event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next]?.focus();
    }
  };
  const handleRefresh = () => {
    if (syncingRef.current || !canLeaveEditor()) return;
    showEditor(null);
    void refresh();
  };
  const beginBusy = (key) => {
    if (busyRef.current || pickingRef.current) return false;
    if (key !== "save") {
      if (!canLeaveEditor()) return false;
      showEditor(null);
    }
    invalidateRead();
    clearPreview();
    busyRef.current = true;
    setBusy(key);
    return true;
  };
  const endBusy = () => {
    busyRef.current = false;
    setBusy(null);
  };
  const mutationFailed = async (error, hint) => {
    const failure = toApiFailure(error);
    if (failure.code !== "CONFLICT" || failure.details.reason === "selecting") {
      setNotice({ kind: "error", text: failure.message });
      return;
    }
    try {
      const latest = await api.list();
      const changedNote = latest.bindingId !== snapshotRef.current?.bindingId;
      applySnapshot(latest);
      setNotice({ kind: "error", text: changedNote ? "笔记已切换，旧操作未执行。请核对当前笔记。" : hint });
    } catch {
      setNotice({ kind: "error", text: "笔记已有变化，重新载入失败。请刷新后核对。" });
    }
  };
  const handleAdd = async (event) => {
    event.preventDefault();
    if (!snapshot || quickDetached || !quickTitle.trim() || !beginBusy("add")) return;
    const title = quickTitle.trim();
    try {
      const data = await api.create({
        title,
        due: quickDue || null,
        priority: quickPriority || null,
        ...writeBase(snapshot)
      });
      applySnapshot(data);
      setQuick(EMPTY_QUICK);
      setNotice({ kind: "ok", text: `已添加「${title}」，并写入 Obsidian 笔记。` });
    } catch (error) {
      await mutationFailed(error, "文件已在别处更新，标题已保留。核对后再点添加。");
    } finally {
      endBusy();
    }
  };
  const handleToggle = async (task, completed) => {
    if (!snapshot || !task.id || !beginBusy(`toggle:${task.id}`)) return;
    try {
      applySnapshot(await api.toggle(task.id, completed, writeBase(snapshot)));
      setNotice({ kind: "ok", text: completed ? "已完成，做得不错。" : "已恢复为未完成。" });
    } catch (error) {
      await mutationFailed(error, "文件已在别处更新，请确认最新状态后再勾选。");
    } finally {
      endBusy();
    }
  };
  const reconcileEdit = async (session) => {
    let latest;
    try {
      latest = await api.list();
    } catch {
      setNotice({ kind: "error", text: "重新读取失败，草稿和原版本已保留。可稍后再试。" });
      return;
    }
    const task = visibleTasks(latest.tasks, view, localDateString()).find((item) => item.id === session.id);
    const merged = mergeSession(session, latest, task);
    showEditor(merged);
    if (merged.blocked) {
      setNotice(null);
      return;
    }
    applySnapshot(latest);
    setNotice({
      kind: "info",
      text: merged.conflicts.length ? "同一字段在两边都被修改，请逐项选择后再保存。" : "已合并笔记中的其他改动，草稿还在。请核对后保存。"
    });
  };
  const handleSave = async () => {
    const session = editorRef.current;
    if (!session || session.blocked || session.conflicts.length || !session.draft.title.trim()) return;
    if (!beginBusy("save")) return;
    try {
      const patch = changedFields(session);
      if (Object.keys(patch).length === 0) {
        showEditor(null);
        setNotice({ kind: "info", text: "没有需要写入的改动。" });
        return;
      }
      const data = await api.update(session.id, patch, session.base);
      applySnapshot(data);
      showEditor(null);
      setNotice({ kind: "ok", text: data.changed === false ? "内容没有变化。" : "已保存到 Obsidian 笔记。" });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT" && failure.details.reason !== "selecting" || failure.code === "NOT_FOUND") {
        await reconcileEdit(session);
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const requestDelete = (task) => {
    if (!snapshot || !task.id || taskIssue(task, snapshot.duplicateIds) || !canLeaveEditor()) return;
    if (editorRef.current?.id !== task.id) openEditor(task);
    setConfirmDeleteId(task.id);
  };
  const handleDelete = async () => {
    const session = editorRef.current;
    if (!session || session.id !== confirmDeleteId || !beginBusy("delete")) return;
    try {
      const data = await api.remove(session.id, session.base);
      applySnapshot(data);
      setNotice({
        kind: "info",
        text: data.undoId ? "已移入笔记文末的归档区。" : "已归档，本次写入未保留可撤销的备份。",
        undo: data.undoId ? { ...writeBase(data), undoId: data.undoId, id: session.id } : void 0
      });
    } catch (error) {
      await mutationFailed(error, "文件已在别处更新，请确认后重新移除。");
    } finally {
      endBusy();
    }
  };
  const handleUndo = async () => {
    const receipt = notice?.undo;
    const current = snapshotRef.current;
    if (!current || !receipt || !matchesBase(current, receipt) || !beginBusy("undo")) return;
    try {
      const data = await api.undo(receipt);
      applySnapshot(data);
      const restored = data.undoneFrom === receipt.baseRevision && data.bindingId === receipt.bindingId && data.tasks.some((task) => task.id === receipt.id);
      setNotice(restored ? { kind: "ok", text: "已撤销移除，任务回到待办列表。" } : { kind: "info", text: "笔记状态已变化，请核对最新列表。" });
    } catch (error) {
      await mutationFailed(error, "笔记在移除后又有更新，原归档的快捷撤销已失效。");
    } finally {
      endBusy();
    }
  };
  const handleSync = async () => {
    if (!snapshot || !beginBusy("sync")) return;
    try {
      const data = await api.sync(writeBase(snapshot));
      applySnapshot(data);
      const count = data.assignments?.length ?? 0;
      setNotice({ kind: "ok", text: count > 0 ? `已修复 ${count} 个任务 ID。已有自定义块 ID 的行保持原样。` : "ID 检查完成，没有可自动修复的项目。" });
    } catch (error) {
      await mutationFailed(error, "文件已在别处更新，请确认后再次修复 ID。");
    } finally {
      endBusy();
    }
  };
  const today = localDateString();
  const counts = snapshotCounts(snapshot, today);
  const duplicateIds = snapshot?.duplicateIds ?? [];
  const list = snapshot ? visibleTasks(snapshot.tasks, view, today) : [];
  const issueCount = snapshot?.issues.length ?? 0;
  const protectedCount = snapshot?.issues.filter((issue) => issue.protected).length ?? 0;
  const repairCount = issueCount - protectedCount;
  const todayItems = snapshot ? visibleTasks(snapshot.tasks, "today", today) : [];
  const overdueToday = todayItems.filter((task) => classifyForDay(task, today).status === "overdue").length;
  const noteKey = snapshot?.noteKey ?? pendingNote?.key;
  const paused = Boolean(editor?.blocked);
  const syncLabel = paused ? "草稿只读" : syncing ? "同步中…" : syncError ? "同步失败" : lastSynced ? `已同步 ${clockLabel(lastSynced)}` : fatal ? "" : "等待同步…";
  const syncClass = syncing ? "is-syncing" : syncError || paused ? "is-error" : "";
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-root", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-head-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-logo", "aria-hidden": "true", children: "✓" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: "我的待办" }),
        snapshot && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-count", "aria-label": `${counts.open} 条未完成`, children: counts.open })
      ] }),
      !fatal && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-sync", "aria-live": "polite", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `dot-sync-dot ${syncClass}`, "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: syncLabel }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: `dot-icon-btn ${syncing ? "is-spinning" : ""}`,
            onClick: handleRefresh,
            disabled: locked || syncing,
            title: "立即刷新",
            "aria-label": "立即刷新",
            children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { "aria-hidden": "true", children: "↻" })
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-sub", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dot-source", children: [
        "来自 Obsidian · ",
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: snapshot?.noteName ?? pendingNote?.name ?? "未连接" })
      ] }),
      noteKey && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-source-key", title: "由笔记路径生成的简短标识，用于区分同名笔记", children: noteKey }),
      pendingNote && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-bound-pending", children: "已绑定 · 待读取" }),
      snapshot && !paused && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "button",
        {
          className: "dot-link-btn",
          type: "button",
          "aria-expanded": Boolean(preview),
          "aria-controls": preview ? "dot-backup-preview" : void 0,
          onClick: () => preview ? clearPreview() : void openPreview(snapshot),
          disabled: locked,
          children: "备份状态"
        }
      ),
      !fatal && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        "button",
        {
          type: "button",
          className: "dot-link-btn",
          onClick: () => void pickAndBind(),
          disabled: locked,
          title: "用系统对话框选择另一篇 Obsidian 待办笔记",
          children: picking ? "请在弹出的窗口里选择…" : "更换笔记…"
        }
      )
    ] }),
    snapshot && preview && !paused && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(BackupPreview, { preview, onReload: () => void openPreview(snapshot) }),
    snapshot && syncError && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-banner is-error", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
        "同步失败：",
        syncError,
        " 当前显示的是上次成功读取的内容。"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => void refresh(), disabled: locked || syncing, children: "重试" })
    ] }),
    notice && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: `dot-notice is-${notice.kind}`, role: notice.kind === "error" ? "alert" : "status", "aria-live": "polite", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-notice-text", children: notice.text }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dot-notice-actions", children: [
        notice.undo && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-link-btn", onClick: () => void handleUndo(), disabled: locked || syncing, children: busy === "undo" ? "撤销中…" : "撤销" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-icon-btn", onClick: () => setNotice(null), "aria-label": "关闭提示", title: "关闭提示", children: "×" })
      ] })
    ] }),
    snapshot && issueCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-banner", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
        protectedCount > 0 && `${protectedCount} 行已有自定义或格式异常的块 ID，已保留为只读。请在原笔记中核对引用。`,
        repairCount > 0 && `${repairCount} 处 ID 缺失或重复，修复后即可编辑。`
      ] }),
      repairCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => void handleSync(), disabled: locked || syncing, children: busy === "sync" ? "修复中…" : "修复 ID" })
    ] }),
    fatal ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(SetupCard, { failure: fatal, onRetry: () => void refresh(), onPick: () => void pickAndBind(), picking }) : !snapshot ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { role: syncError ? "alert" : "status", "aria-busy": syncing, children: [
      !syncError && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-skeleton" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-skeleton" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-skeleton" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-loading-note", children: syncError || "正在读取 Obsidian 笔记…" }),
      syncError && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-setup-actions", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => void refresh(), children: "重试" }) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("form", { className: "dot-quick", onSubmit: (event) => void handleAdd(event), children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-quick-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "input",
            {
              className: "dot-input dot-quick-title",
              value: quickTitle,
              onChange: (event) => changeQuick({ title: event.target.value }),
              placeholder: "添加一条待办，回车保存…",
              "aria-label": "新待办标题",
              maxLength: 500,
              disabled: locked
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "submit", className: "dot-btn dot-btn-primary", disabled: locked || quickDetached || quickTitle.trim() === "", children: busy === "add" ? "添加中…" : "添加" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-quick-meta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-inline-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "截止" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { type: "date", value: quickDue, onChange: (event) => changeQuick({ due: event.target.value }), "aria-label": "新待办的截止日期", disabled: locked })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-inline-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "优先级" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("select", { value: quickPriority, onChange: (event) => changeQuick({ priority: event.target.value }), "aria-label": "新待办的优先级", disabled: locked, children: PRIORITY_OPTIONS.map((option) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: option.value ?? "", children: option.label }, option.value ?? "none")) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-quick-hint", children: "详情可稍后展开填写" })
        ] }),
        quickDetached && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-banner is-error", role: "alert", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "这份新增草稿属于之前的笔记，已暂停添加。请先复制内容。" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => setQuick(EMPTY_QUICK), children: "清空草稿" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-tabs", role: "tablist", "aria-label": "待办视图", children: VIEWS.map((mode, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
        "button",
        {
          type: "button",
          className: "dot-tab",
          id: `dot-tab-${mode}`,
          title: mode === "open" ? "全部未完成任务" : VIEW_LABELS[mode],
          role: "tab",
          "aria-controls": "dot-current-view",
          "aria-selected": view === mode,
          tabIndex: view === mode ? 0 : -1,
          onClick: () => chooseView(mode),
          onKeyDown: (event) => navigateView(event, index),
          children: [
            VIEW_LABELS[mode],
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-tab-count", children: counts[mode] })
          ]
        },
        mode
      )) }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { id: "dot-current-view", role: "tabpanel", "aria-labelledby": `dot-tab-${view}`, tabIndex: 0, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-view-note", children: [
          view === "open" && "未完成的任务；逾期的排在前面。点击标题展开详情与编辑。",
          view === "today" && `今天 ${today} · 计划或截止在今天及以前 · 逾期 ${overdueToday} 条`,
          view === "done" && "已完成的任务按完成日期排列；勾选框可以恢复为未完成。"
        ] }),
        list.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-empty-icon", "aria-hidden": "true", children: view === "done" ? "✓" : view === "today" ? "☕" : "＋" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-empty-title", children: view === "done" ? "还没有完成的任务" : view === "today" ? "今天没有到期的待办" : "待办清单是空的" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-empty-text", children: view === "done" ? "完成一条后，它会带着完成日期出现在这里。" : view === "today" ? "喘口气，或者在上面的输入框加一条今天的任务。" : "在上面写下第一件想完成的事，回车就会同步到 Obsidian。" })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dot-list", role: "list", children: list.map((task, index) => {
          const issue = taskIssue(task, duplicateIds);
          const kept = !task.id && protectedCount > 0 && /(?:^|[ \t])\^[A-Za-z0-9-]+$/.test(task.title);
          const issueHint = kept ? "已有自定义块 ID，请在原笔记中核对" : "请先修复 block id";
          const isExpanded = !issue && Boolean(task.id) && expandedId === task.id;
          const info = classifyForDay(task, today);
          const overdue = !task.completed && info.status === "overdue";
          const dueToday = !task.completed && isDueForDay(task, today);
          const firstDetailLine = task.detail ? task.detail.split("\n").find((line) => line.trim() !== "") ?? "" : "";
          const editorId = task.id ? `dot-editor-${task.id}` : void 0;
          return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: `dot-item ${isExpanded ? "is-expanded" : ""} ${task.completed ? "is-done" : ""}`, role: "listitem", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  role: "checkbox",
                  "aria-checked": task.completed,
                  "aria-label": task.completed ? `恢复为未完成：${task.title || "无标题"}` : `标记完成：${task.title || "无标题"}`,
                  className: "dot-check",
                  disabled: locked || issue,
                  title: issue ? issueHint : task.completed ? "恢复为未完成" : "标记完成",
                  onClick: () => void handleToggle(task, !task.completed),
                  children: task.completed ? "✓" : ""
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "button",
                {
                  type: "button",
                  className: "dot-row-main",
                  onClick: () => toggleExpanded(task),
                  "aria-expanded": isExpanded,
                  "aria-controls": isExpanded ? editorId : void 0,
                  title: issue ? issueHint : isExpanded ? "收起详情" : "展开详情与编辑",
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-title", children: task.title || "（无标题）" }),
                    !isExpanded && firstDetailLine && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-preview", children: firstDetailLine }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dot-badges", children: [
                      issue && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-badge is-warn", children: kept ? "已有块 ID · 只读" : "需修复 ID" }),
                      overdue && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dot-badge is-overdue", children: [
                        "逾期 ",
                        info.overdueDays,
                        " 天"
                      ] }),
                      task.due && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: `dot-badge ${overdue ? "is-overdue" : dueToday && !task.completed ? "is-today" : ""}`, title: `截止日期 ${task.due}`, children: [
                        "📅 ",
                        shortDate(task.due, today)
                      ] }),
                      task.scheduled && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: `dot-badge ${!task.completed && !task.due && task.scheduled < today ? "is-overdue" : dueToday && task.scheduled === today ? "is-today" : ""}`, title: `计划日期 ${task.scheduled}`, children: [
                        "⏳ ",
                        shortDate(task.scheduled, today)
                      ] }),
                      task.completed && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dot-badge is-done", children: [
                        "✅ ",
                        task.done ? shortDate(task.done, today) : "已完成"
                      ] }),
                      priorityBadge(task.priority),
                      task.cancelled && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dot-badge is-warn", children: [
                        "❌ ",
                        shortDate(task.cancelled, today)
                      ] }),
                      !isExpanded && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-chevron", "aria-hidden": "true", children: "▸" })
                    ] })
                  ]
                }
              ),
              !task.completed && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "dot-row-delete",
                  onClick: () => requestDelete(task),
                  disabled: locked || issue,
                  title: issue ? issueHint : "移除（归档）",
                  "aria-label": `移除待办：${task.title || "无标题"}`,
                  children: "×"
                }
              )
            ] }),
            isExpanded && editor && draft && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-editor", id: editorId, children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-field", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-field-label", children: "标题" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                  "input",
                  {
                    className: "dot-input",
                    value: draft.title,
                    readOnly: Boolean(editor.blocked),
                    onChange: (event) => updateDraft({ title: event.target.value }),
                    maxLength: 500,
                    disabled: locked
                  }
                )
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-field", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-field-label", children: "详情（缩进保存在任务行下方，可写多行步骤）" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                  "textarea",
                  {
                    className: "dot-textarea",
                    rows: 4,
                    value: draft.detail,
                    readOnly: Boolean(editor.blocked),
                    onChange: (event) => updateDraft({ detail: event.target.value }),
                    placeholder: "补充步骤、链接、上下文…",
                    disabled: locked
                  }
                )
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-grid", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-field", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-field-label", children: "计划 ⏳" }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { type: "date", className: "dot-input", value: draft.scheduled, onChange: (event) => updateDraft({ scheduled: event.target.value }), disabled: locked || Boolean(editor.blocked) })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-field", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-field-label", children: "截止 📅" }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { type: "date", className: "dot-input", value: draft.due, onChange: (event) => updateDraft({ due: event.target.value }), disabled: locked || Boolean(editor.blocked) })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "dot-field", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-field-label", children: "优先级" }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("select", { className: "dot-select", value: draft.priority, onChange: (event) => updateDraft({ priority: event.target.value }), disabled: locked || Boolean(editor.blocked), children: PRIORITY_OPTIONS.map((option) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: option.value ?? "", children: option.label }, option.value ?? "none")) })
                ] })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-field-label", children: [
                "block id · ",
                task.id
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                EditConflicts,
                {
                  session: editor,
                  onResolve: (field, useRemote) => {
                    const resolved = resolveField(editor, field, useRemote);
                    showEditor(resolved);
                    if (!resolved.conflicts.length) {
                      setNotice({ kind: "info", text: "冲突已处理，请核对内容后保存。" });
                    }
                  }
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-editor-actions", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn dot-btn-primary", onClick: () => void handleSave(), disabled: locked || Boolean(editor.blocked) || editor.conflicts.length > 0 || draft.title.trim() === "", children: busy === "save" ? "保存中…" : "保存" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn dot-btn-ghost", onClick: cancelEdit, disabled: locked, children: "取消" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-spacer" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn dot-btn-danger", onClick: () => requestDelete(task), disabled: locked || hasDraft(editor), children: "移除…" })
              ] }),
              confirmDeleteId === task.id && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-confirm", role: "alertdialog", "aria-label": "确认移除待办", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                  "把「",
                  task.title || "这条待办",
                  "」移入归档区？保留备份且笔记未再变化时可立即撤销。"
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dot-confirm-actions", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn dot-btn-danger-solid", onClick: () => void handleDelete(), disabled: locked, children: busy === "delete" ? "正在移除…" : "确认移除" }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dot-btn", onClick: () => setConfirmDeleteId(null), disabled: locked, children: "取消" })
                ] })
              ] })
            ] })
          ] }, issue ? `issue-${index}` : task.id);
        }) })
      ] })
    ] })
  ] }) });
}
var inject = ["slots", "sidebarRightTabs", "sidebarRight"];
function apply(ctx) {
  ctx.effect(() => {
    ensureStyles();
    return () => {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
    };
  }, "dsh-obsidian-todo: styles");
  ctx.effect(
    () => ctx.sidebarRightTabs.register({
      id: TAB_ID,
      kind: TAB_KIND,
      priority: "extension",
      title: () => "待办",
      guide: [
        {
          id: "todos",
          title: () => "我的待办",
          description: () => "来自 Obsidian 的个人待办"
        }
      ]
    }),
    "dsh-obsidian-todo: tab type"
  );
  ctx.effect(
    () => ctx.slots.inject(
      "sidebar.right.pane.tab",
      () => ctx.slots.register({ name: "sidebar.right.pane.tab", key: TAB_ID }, TodoPanel)
    ),
    "dsh-obsidian-todo: right sidebar panel"
  );
  const Footer = ({ wide }) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "dot-footer-action", title: "打开个人待办", "aria-label": "打开个人待办", onClick: () => ctx.sidebarRight.openTab(TAB_KIND), children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dot-footer-icon", "aria-hidden": "true", children: "✓" }),
    wide !== false && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "待办" })
  ] });
  ctx.effect(
    () => ctx.slots.inject(
      "sidebar.footer.action",
      () => ctx.slots.register(
        { name: "sidebar.footer.action", id: "dsh-obsidian-todo", order: 80, label: "待办" },
        Footer
      )
    ),
    "dsh-obsidian-todo: sidebar entry"
  );
}
var index_default = { inject, apply };

    })(module, exports, require);
    return module.exports;
  }
});
