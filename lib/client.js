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
var import_react = require("react");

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
  const message = error instanceof Error ? error.message : String(error);
  return new ApiFailure("NETWORK_ERROR", message || "网络请求失败");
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
    const message = error instanceof Error ? error.message : String(error);
    throw new ApiFailure("NETWORK_ERROR", `无法连接 DSH 待办服务：${message}`);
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
  return payload;
}
var api = {
  list(signal) {
    return request("/list", { signal });
  },
  setup() {
    return request("/setup", { method: "POST", body: {} });
  },
  create(input) {
    return request("/create", { method: "POST", body: input });
  },
  update(id, patch, baseRevision) {
    return request("/update", { method: "POST", body: { id, patch, baseRevision } });
  },
  toggle(id, completed, baseRevision) {
    return request("/toggle", { method: "POST", body: { id, completed, baseRevision } });
  },
  remove(id, baseRevision) {
    return request("/delete", { method: "POST", body: { id, baseRevision } });
  },
  undo(baseRevision) {
    return request("/undo", { method: "POST", body: { baseRevision } });
  },
  sync(baseRevision) {
    return request("/sync", { method: "POST", body: { baseRevision } });
  }
};
function emptyDraft(task) {
  return {
    title: task.title,
    detail: task.detail ?? "",
    scheduled: task.scheduled ?? "",
    due: task.due ?? "",
    priority: task.priority ?? ""
  };
}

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
  --dot-bg: var(--dsw-alias-bg-base, #ffffff);
  --dot-surface: var(--dsw-alias-bg-layer-1, #f7f8fa);
  --dot-surface-2: var(--dsw-alias-bg-layer-2, #eef1f5);
  --dot-text: var(--dsw-alias-label-primary, #1c2430);
  --dot-muted: var(--dsw-alias-label-secondary, #5f6b7a);
  --dot-faint: var(--dsw-alias-label-tertiary, #8b95a3);
  --dot-border: var(--dsw-alias-border-l2, rgba(120, 132, 148, 0.2));
  --dot-border-strong: var(--dsw-alias-border-l3, rgba(120, 132, 148, 0.34));
  --dot-accent: var(--dsw-alias-brand-primary, var(--dsw-alias-button-primary-fill, #4667ee));
  --dot-accent-soft: color-mix(in srgb, var(--dot-accent) 12%, transparent);
  --dot-accent-ink: var(--dsw-alias-label-primary-foreground, #ffffff);
  --dot-danger: var(--dsw-alias-state-error-primary, #cf4848);
  --dot-danger-soft: color-mix(in srgb, var(--dot-danger) 11%, transparent);
  --dot-success: var(--dsw-alias-state-success-primary, #168a61);
  --dot-success-soft: color-mix(in srgb, var(--dot-success) 12%, transparent);
  --dot-warn: var(--dsw-alias-state-warn-primary, #b86a12);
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
.dot-root *, .dot-root *::before, .dot-root *::after { box-sizing: border-box; }
.dot-root button, .dot-root input, .dot-root textarea, .dot-root select { font: inherit; color: inherit; }
.dot-root button { cursor: pointer; }
.dot-root button:disabled { cursor: not-allowed; opacity: 0.55; }
.dot-root button:focus-visible, .dot-root input:focus-visible, .dot-root textarea:focus-visible, .dot-root select:focus-visible {
  outline: 2px solid var(--dot-accent);
  outline-offset: 1px;
}
.dot-panel {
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
.dot-inline-field input[type="date"] { border: 0; background: transparent; color: var(--dot-muted); padding: 1px 2px; font-size: 11px; width: 112px; }
.dot-inline-field select { border: 0; background: transparent; color: var(--dot-muted); padding: 1px 2px; font-size: 11px; max-width: 96px; }
.dot-quick-hint { margin-left: auto; color: var(--dot-faint); font-size: 10.5px; white-space: nowrap; }
.dot-btn {
  border: 1px solid var(--dot-border-strong); background: var(--dot-bg); color: var(--dot-text);
  padding: 5px 10px; border-radius: 8px; font-size: 12px; line-height: 1.35; white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
}
.dot-btn:hover:not(:disabled) { background: var(--dot-hover); }
.dot-btn:active:not(:disabled) { transform: translateY(1px); }
.dot-btn-primary { background: var(--dot-accent); border-color: transparent; color: var(--dot-accent-ink); font-weight: 600; padding: 6px 12px; }
.dot-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dot-accent) 88%, #000); }
.dot-btn-ghost { border-color: transparent; background: transparent; color: var(--dot-muted); }
.dot-btn-ghost:hover:not(:disabled) { background: var(--dot-hover); color: var(--dot-text); }
.dot-btn-danger { color: var(--dot-danger); border-color: color-mix(in srgb, var(--dot-danger) 35%, var(--dot-border)); background: var(--dot-bg); }
.dot-btn-danger:hover:not(:disabled) { background: var(--dot-danger-soft); }
.dot-btn-danger-solid { color: #fff; background: var(--dot-danger); border-color: transparent; font-weight: 600; }
.dot-btn-danger-solid:hover:not(:disabled) { background: color-mix(in srgb, var(--dot-danger) 86%, #000); }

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
  background: var(--dot-surface-2); color: var(--dot-muted); font-size: 10.5px; line-height: 1.55; white-space: nowrap;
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
.dot-field-label { color: var(--dot-faint); font-size: 10.5px; letter-spacing: 0.02em; }
.dot-textarea { resize: vertical; min-height: 70px; line-height: 1.55; font-size: 12.5px; }
.dot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); gap: 7px; }
.dot-grid .dot-input, .dot-grid .dot-select { font-size: 12px; padding: 5px 6px; }
.dot-editor-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 1px; }
.dot-spacer { flex: 1 1 auto; }
.dot-confirm {
  border: 1px solid color-mix(in srgb, var(--dot-danger) 35%, var(--dot-border)); background: var(--dot-danger-soft);
  border-radius: 9px; padding: 8px 9px; display: flex; flex-direction: column; gap: 7px; font-size: 12px;
}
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
  color: var(--dsw-alias-label-secondary, #5f6b7a); padding: 6px 8px; border-radius: 8px; font: inherit; font-size: 12px;
  line-height: 1; cursor: pointer; min-height: 30px; max-width: 100%;
}
.dot-footer-action:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(120, 132, 148, 0.11)); color: var(--dsw-alias-label-primary, #1c2430); }
.dot-footer-action:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #4667ee)); outline-offset: 1px; }
.dot-footer-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 5px;
  background: var(--dsw-alias-state-business-primary, var(--dsw-alias-button-primary-fill, #4667ee)); color: #fff; font-size: 10px; font-weight: 700;
}

@keyframes dot-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes dot-pulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
@keyframes dot-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) {
  .dot-root *, .dot-root *::before, .dot-root *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
}
`;

// src/client/index.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var TAB_ID = "dsh-obsidian-todo/panel";
var TAB_KIND = "obsidianTodo";
var POLL_INTERVAL_MS = 4e3;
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
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: `dot-badge is-priority-${priority}`, title: `优先级：${PRIORITY_LABEL[priority]}`, children: [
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
  const pickButton = /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn dot-btn-primary", onClick: onPick, disabled: picking, children: picking ? "请在弹出的窗口里选择…" : "选择 Obsidian 笔记…" });
  if (failure.code === "NOT_CONFIGURED") {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-setup", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-setup-icon", "aria-hidden": "true", children: "⌂" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { children: "先把待办笔记接上" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "这个面板只读写你自己的 Obsidian Markdown 笔记。点下面的按钮，在弹窗里选 Obsidian 库目录和待办笔记（没有笔记可以新建库里的 DSH待办.md），选完立即生效，不用改配置文件，也不用重启 DSH。" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-setup-actions", children: [
        pickButton,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: onRetry, disabled: picking, children: "重试" })
      ] })
    ] });
  }
  if (failure.code === "NOT_FOUND") {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-setup", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-setup-icon", "aria-hidden": "true", children: "✎" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { children: "待办笔记还不存在" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "配置已经读到，但那个路径下还没有这篇笔记。用下面的按钮重新选一篇，或新建库里的 DSH待办.md；选完立即生效。" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-setup-actions", children: [
        pickButton,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: onRetry, disabled: picking, children: "重试" })
      ] })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-setup", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-setup-icon", "aria-hidden": "true", children: "!" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { children: "暂时读不到待办" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: failure.message || "DSH 待办服务没有响应。" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-setup-actions", children: [
      pickButton,
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: onRetry, disabled: picking, children: "重试" })
    ] })
  ] });
}
function TodoPanel() {
  const [snapshot, setSnapshot] = (0, import_react.useState)(null);
  const snapshotRef = (0, import_react.useRef)(null);
  const [fatal, setFatal] = (0, import_react.useState)(null);
  const [syncError, setSyncError] = (0, import_react.useState)(null);
  const [syncing, setSyncing] = (0, import_react.useState)(false);
  const syncingRef = (0, import_react.useRef)(false);
  const [lastSynced, setLastSynced] = (0, import_react.useState)(null);
  const [busy, setBusy] = (0, import_react.useState)(null);
  const busyRef = (0, import_react.useRef)(false);
  const [view, setView] = (0, import_react.useState)("open");
  const [quickTitle, setQuickTitle] = (0, import_react.useState)("");
  const [quickDue, setQuickDue] = (0, import_react.useState)("");
  const [quickPriority, setQuickPriority] = (0, import_react.useState)("");
  const [expandedId, setExpandedId] = (0, import_react.useState)(null);
  const expandedIdRef = (0, import_react.useRef)(null);
  const [draft, setDraft] = (0, import_react.useState)(null);
  const [confirmDeleteId, setConfirmDeleteId] = (0, import_react.useState)(null);
  const [notice, setNotice] = (0, import_react.useState)(null);
  const [picking, setPicking] = (0, import_react.useState)(false);
  const pickingRef = (0, import_react.useRef)(false);
  const applySnapshot = (0, import_react.useCallback)((next) => {
    snapshotRef.current = next;
    setSnapshot(next);
    setLastSynced(/* @__PURE__ */ new Date());
    setSyncError(null);
  }, []);
  const closeEditor = (0, import_react.useCallback)(() => {
    expandedIdRef.current = null;
    setExpandedId(null);
    setDraft(null);
    setConfirmDeleteId(null);
  }, []);
  const refresh = (0, import_react.useCallback)(async (options = {}) => {
    if (busyRef.current || syncingRef.current) return;
    if (expandedIdRef.current !== null && !options.force) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const data = await api.list();
      applySnapshot(data);
      setFatal(null);
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "NOT_CONFIGURED" || failure.code === "NOT_FOUND") {
        snapshotRef.current = null;
        setSnapshot(null);
        setFatal(failure);
        closeEditor();
      } else {
        setSyncError(failure.message);
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [applySnapshot, closeEditor]);
  const pickAndBind = (0, import_react.useCallback)(async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    setPicking(true);
    setNotice(null);
    try {
      const result = await api.setup();
      if (result.cancelled) {
        setNotice({ kind: "info", text: "已取消，配置没有改动。" });
        return;
      }
      closeEditor();
      const data = await api.list();
      applySnapshot(data);
      setFatal(null);
      setSyncError(null);
      setNotice({ kind: "ok", text: result.noteName ? `已绑定新的待办笔记：${result.noteName}` : "已绑定新的待办笔记。" });
    } catch (error) {
      const failure = toApiFailure(error);
      setNotice({ kind: "error", text: `选择笔记失败：${failure.message}` });
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  }, [applySnapshot, closeEditor]);
  (0, import_react.useEffect)(() => {
    let active = true;
    const controller = new AbortController();
    syncingRef.current = true;
    setSyncing(true);
    api.list(controller.signal).then((data) => {
      if (!active) return;
      applySnapshot(data);
      setFatal(null);
    }).catch((error) => {
      if (!active) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      const failure = toApiFailure(error);
      if (failure.code === "NOT_CONFIGURED" || failure.code === "NOT_FOUND") setFatal(failure);
      else setSyncError(failure.message);
    }).finally(() => {
      if (!active) return;
      syncingRef.current = false;
      setSyncing(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [applySnapshot]);
  (0, import_react.useEffect)(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (expandedIdRef.current !== null || busyRef.current) return;
      void refresh();
    }, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && expandedIdRef.current === null && !busyRef.current) {
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);
  const beginBusy = (key) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(key);
    return true;
  };
  const endBusy = () => {
    busyRef.current = false;
    setBusy(null);
  };
  const reloadLatest = async () => {
    try {
      const latest = await api.list();
      applySnapshot(latest);
      return true;
    } catch {
      return false;
    }
  };
  const openEditor = (task) => {
    if (taskIssue(task, snapshotRef.current?.duplicateIds ?? [])) {
      setNotice({ kind: "error", text: "这条任务的 block id 缺失或重复，请先点上方「修复 ID」后再编辑。" });
      return;
    }
    if (!task.id) return;
    expandedIdRef.current = task.id;
    setExpandedId(task.id);
    setDraft(emptyDraft(task));
    setConfirmDeleteId(null);
  };
  const toggleExpanded = (task) => {
    if (expandedIdRef.current === task.id && task.id) closeEditor();
    else openEditor(task);
  };
  const updateDraft = (patch) => {
    setDraft((current) => current ? { ...current, ...patch } : current);
  };
  const handleRefresh = () => {
    if (busyRef.current || syncingRef.current) return;
    closeEditor();
    setNotice(null);
    void refresh({ force: true });
  };
  const handleAdd = async (event) => {
    event.preventDefault();
    if (!beginBusy("add")) return;
    const title = quickTitle.trim();
    if (!title) {
      endBusy();
      setNotice({ kind: "error", text: "先写点什么再添加。" });
      return;
    }
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    const due = quickDue || null;
    const priority = quickPriority === "" ? null : quickPriority;
    try {
      const data = await api.create({ title, due, priority, baseRevision });
      applySnapshot(data);
      setQuickTitle("");
      setQuickDue("");
      setQuickPriority("");
      setNotice({ kind: "ok", text: `已添加「${title}」，并写入 Obsidian 笔记。` });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT") {
        await reloadLatest();
        setNotice({ kind: "error", text: "文件已在别处更新，已重新载入最新版本；标题已保留，请再点一次添加。" });
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const handleToggle = async (task, completed) => {
    if (!task.id || !beginBusy(`toggle:${task.id}`)) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.toggle(task.id, completed, baseRevision);
      applySnapshot(data);
      setNotice({ kind: "ok", text: completed ? "已完成，做得不错。" : "已恢复为未完成。" });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT") {
        await reloadLatest();
        setNotice({ kind: "error", text: "文件已在别处更新，已重新载入；请确认最新状态后再勾选。" });
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const handleSave = async () => {
    const id = expandedIdRef.current;
    const currentDraft = draft;
    if (!id || !currentDraft || !beginBusy("save")) return;
    const title = currentDraft.title.trim();
    if (!title) {
      endBusy();
      setNotice({ kind: "error", text: "标题不能为空。" });
      return;
    }
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    const patch = {
      title,
      detail: currentDraft.detail,
      scheduled: currentDraft.scheduled || null,
      due: currentDraft.due || null,
      priority: currentDraft.priority === "" ? null : currentDraft.priority
    };
    try {
      const data = await api.update(id, patch, baseRevision);
      applySnapshot(data);
      closeEditor();
      setNotice({ kind: "ok", text: data.changed === false ? "内容没有变化。" : "已保存到 Obsidian 笔记。" });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT") {
        const loaded = await reloadLatest();
        setNotice({
          kind: "error",
          text: loaded ? "文件已在别处更新，已载入最新版本；草稿还在，确认后再次保存即可。" : "文件已在别处更新，但重新载入失败；请点刷新后再试。"
        });
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const requestDelete = (task) => {
    if (taskIssue(task, snapshotRef.current?.duplicateIds ?? [])) {
      setNotice({ kind: "error", text: "这条任务的 block id 缺失或重复，无法定位，请先修复 ID。" });
      return;
    }
    if (!task.id) return;
    if (expandedIdRef.current !== task.id) openEditor(task);
    setConfirmDeleteId(task.id);
  };
  const handleDelete = async () => {
    const id = confirmDeleteId;
    if (!id || !beginBusy("delete")) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.remove(id, baseRevision);
      applySnapshot(data);
      closeEditor();
      setNotice({ kind: "info", text: "已移入笔记文末的归档区。", undo: true });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT") {
        await reloadLatest();
        setConfirmDeleteId(null);
        setNotice({ kind: "error", text: "文件已在别处更新，已重新载入；请确认后重新移除。" });
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const handleUndo = async () => {
    if (!beginBusy("undo")) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.undo(baseRevision);
      applySnapshot(data);
      setNotice({ kind: "ok", text: "已撤销移除，任务回到待办列表。" });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT") {
        await reloadLatest();
        setNotice({ kind: "error", text: "文件在移除后又被修改，已载入最新内容，无法自动撤销。" });
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const handleSync = async () => {
    if (!beginBusy("sync")) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.sync(baseRevision);
      applySnapshot(data);
      const count = data.assignments?.length ?? 0;
      setNotice({ kind: "ok", text: count > 0 ? `已修复 ${count} 个 block id，现在可以正常编辑。` : "ID 检查完成，没有需要修复的项目。" });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === "CONFLICT") {
        await reloadLatest();
        setNotice({ kind: "error", text: "文件已在别处更新，已重新载入；请确认后再次修复 ID。" });
      } else {
        setNotice({ kind: "error", text: failure.message });
      }
    } finally {
      endBusy();
    }
  };
  const today = localDateString();
  const counts = snapshotCounts(snapshot, today);
  const duplicateIds = snapshot?.duplicateIds ?? [];
  const list = snapshot ? visibleTasks(snapshot.tasks, view, today) : [];
  const issueCount = snapshot?.issues.length ?? 0;
  const todayItems = snapshot ? visibleTasks(snapshot.tasks, "today", today) : [];
  const overdueToday = todayItems.filter((task) => classifyForDay(task, today).status === "overdue").length;
  const syncLabel = syncing ? "同步中…" : syncError ? "同步失败" : lastSynced ? `已同步 ${clockLabel(lastSynced)}` : fatal ? "" : "等待同步…";
  const syncClass = syncing ? "is-syncing" : syncError ? "is-error" : "";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-root", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-head-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-logo", "aria-hidden": "true", children: "✓" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: "我的待办" }),
        snapshot && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-count", "aria-label": `${counts.open} 条未完成`, children: counts.open })
      ] }),
      !fatal && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-sync", "aria-live": "polite", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `dot-sync-dot ${syncClass}`, "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: syncLabel }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: `dot-icon-btn ${syncing ? "is-spinning" : ""}`,
            onClick: handleRefresh,
            disabled: busy !== null || syncing,
            title: "立即刷新（会关闭正在编辑的内容）",
            "aria-label": "立即刷新",
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { "aria-hidden": "true", children: "↻" })
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-sub", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
        "来自 Obsidian · ",
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: snapshot?.noteName ?? "未连接" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "数据只保存在你的 Markdown 笔记" }),
      !fatal && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          className: "dot-link-btn",
          onClick: () => void pickAndBind(),
          disabled: picking || busy !== null,
          title: "用系统对话框选择另一篇 Obsidian 待办笔记",
          children: picking ? "请在弹出的窗口里选择…" : "更换笔记…"
        }
      )
    ] }),
    snapshot && syncError && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-banner is-error", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
        "同步失败：",
        syncError,
        " 当前显示的是上次成功读取的内容。"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: () => void refresh(), disabled: busy !== null || syncing, children: "重试" })
    ] }),
    notice && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: `dot-notice is-${notice.kind}`, role: notice.kind === "error" ? "alert" : "status", "aria-live": "polite", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-notice-text", children: notice.text }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dot-notice-actions", children: [
        notice.undo && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-link-btn", onClick: () => void handleUndo(), disabled: busy !== null || syncing, children: busy === "undo" ? "撤销中…" : "撤销" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-icon-btn", onClick: () => setNotice(null), "aria-label": "关闭提示", title: "关闭提示", children: "×" })
      ] })
    ] }),
    snapshot && issueCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-banner", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
        "有 ",
        issueCount,
        " 个 ID 问题：缺少或重复 block id 的任务暂时无法编辑，其他任务不受影响。"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: () => void handleSync(), disabled: busy !== null || syncing, children: busy === "sync" ? "修复中…" : "修复 ID" })
    ] }),
    fatal ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SetupCard, { failure: fatal, onRetry: () => void refresh({ force: true }), onPick: () => void pickAndBind(), picking }) : !snapshot ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { "aria-label": "正在读取待办", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-skeleton" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-skeleton" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-skeleton" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-loading-note", children: syncError ? syncError : "正在读取 Obsidian 笔记…" }),
      syncError && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-setup-actions", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: () => void refresh({ force: true }), children: "重试" }) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", { className: "dot-quick", onSubmit: (event) => void handleAdd(event), children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-quick-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "input",
            {
              className: "dot-input dot-quick-title",
              value: quickTitle,
              onChange: (event) => setQuickTitle(event.target.value),
              placeholder: "添加一条待办，回车保存…",
              "aria-label": "新待办标题",
              maxLength: 500,
              disabled: busy !== null
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "submit", className: "dot-btn dot-btn-primary", disabled: busy !== null || quickTitle.trim() === "", children: busy === "add" ? "添加中…" : "添加" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-quick-meta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-inline-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "截止" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "date", value: quickDue, onChange: (event) => setQuickDue(event.target.value), "aria-label": "新待办的截止日期", disabled: busy !== null })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-inline-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "优先级" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", { value: quickPriority, onChange: (event) => setQuickPriority(event.target.value), "aria-label": "新待办的优先级", disabled: busy !== null, children: PRIORITY_OPTIONS.map((option) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: option.value ?? "", children: option.label }, option.value ?? "none")) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-quick-hint", children: "详情可稍后展开填写" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-tabs", role: "tablist", "aria-label": "待办视图", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", role: "tab", "aria-selected": view === "open", className: "dot-tab", onClick: () => {
          setView("open");
          closeEditor();
        }, children: [
          "全部",
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-tab-count", children: counts.open })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", role: "tab", "aria-selected": view === "today", className: "dot-tab", onClick: () => {
          setView("today");
          closeEditor();
        }, children: [
          "今日",
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-tab-count", children: counts.today })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", role: "tab", "aria-selected": view === "done", className: "dot-tab", onClick: () => {
          setView("done");
          closeEditor();
        }, children: [
          "已完成",
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-tab-count", children: counts.done })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-view-note", children: [
        view === "open" && "未完成的任务；逾期的排在前面。点击标题展开详情与编辑。",
        view === "today" && `今天 ${today} · 计划或截止在今天及以前 · 逾期 ${overdueToday} 条`,
        view === "done" && "已完成的任务按完成日期排列；勾选框可以恢复为未完成。"
      ] }),
      list.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-empty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-empty-icon", "aria-hidden": "true", children: view === "done" ? "✓" : view === "today" ? "☕" : "＋" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-empty-title", children: view === "done" ? "还没有完成的任务" : view === "today" ? "今天没有到期的待办" : "待办清单是空的" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-empty-text", children: view === "done" ? "完成一条后，它会带着完成日期出现在这里。" : view === "today" ? "喘口气，或者在上面的输入框加一条今天的任务。" : "在上面写下第一件想完成的事，回车就会同步到 Obsidian。" })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dot-list", role: "list", children: list.map((task, index) => {
        const issue = taskIssue(task, duplicateIds);
        const isExpanded = Boolean(task.id) && expandedId === task.id;
        const info = classifyForDay(task, today);
        const overdue = !task.completed && info.status === "overdue";
        const dueToday = !task.completed && isDueForDay(task, today);
        const firstDetailLine = task.detail ? task.detail.split("\n").find((line) => line.trim() !== "") ?? "" : "";
        const editorId = task.id ? `dot-editor-${task.id}` : void 0;
        return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: `dot-item ${isExpanded ? "is-expanded" : ""} ${task.completed ? "is-done" : ""}`, role: "listitem", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                role: "checkbox",
                "aria-checked": task.completed,
                "aria-label": task.completed ? `恢复为未完成：${task.title || "无标题"}` : `标记完成：${task.title || "无标题"}`,
                className: "dot-check",
                disabled: busy !== null || issue,
                title: issue ? "请先修复 block id" : task.completed ? "恢复为未完成" : "标记完成",
                onClick: () => void handleToggle(task, !task.completed),
                children: task.completed ? "✓" : ""
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "button",
              {
                type: "button",
                className: "dot-row-main",
                onClick: () => toggleExpanded(task),
                "aria-expanded": isExpanded,
                "aria-controls": isExpanded ? editorId : void 0,
                title: isExpanded ? "收起详情" : "展开详情与编辑",
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-title", children: task.title || "（无标题）" }),
                  !isExpanded && firstDetailLine && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-preview", children: firstDetailLine }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dot-badges", children: [
                    issue && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-badge is-warn", children: "需修复 ID" }),
                    overdue && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dot-badge is-overdue", children: [
                      "逾期 ",
                      info.overdueDays,
                      " 天"
                    ] }),
                    task.due && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: `dot-badge ${overdue ? "is-overdue" : dueToday && !task.completed ? "is-today" : ""}`, title: `截止日期 ${task.due}`, children: [
                      "📅 ",
                      shortDate(task.due, today)
                    ] }),
                    task.scheduled && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: `dot-badge ${!task.completed && !task.due && task.scheduled < today ? "is-overdue" : dueToday && task.scheduled === today ? "is-today" : ""}`, title: `计划日期 ${task.scheduled}`, children: [
                      "⏳ ",
                      shortDate(task.scheduled, today)
                    ] }),
                    task.completed && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dot-badge is-done", children: [
                      "✅ ",
                      task.done ? shortDate(task.done, today) : "已完成"
                    ] }),
                    priorityBadge(task.priority),
                    task.cancelled && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dot-badge is-warn", children: [
                      "❌ ",
                      shortDate(task.cancelled, today)
                    ] }),
                    !isExpanded && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-chevron", "aria-hidden": "true", children: "▸" })
                  ] })
                ]
              }
            ),
            !task.completed && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "dot-row-delete",
                onClick: () => requestDelete(task),
                disabled: busy !== null || issue,
                title: issue ? "请先修复 block id" : "移除（归档）",
                "aria-label": `移除待办：${task.title || "无标题"}`,
                children: "×"
              }
            )
          ] }),
          isExpanded && task.id === expandedId && draft && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-editor", id: editorId, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-field-label", children: "标题" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "input",
                {
                  className: "dot-input",
                  value: draft.title,
                  onChange: (event) => updateDraft({ title: event.target.value }),
                  maxLength: 500,
                  disabled: busy !== null
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-field", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-field-label", children: "详情（缩进保存在任务行下方，可写多行步骤）" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "textarea",
                {
                  className: "dot-textarea",
                  rows: 4,
                  value: draft.detail,
                  onChange: (event) => updateDraft({ detail: event.target.value }),
                  placeholder: "补充步骤、链接、上下文…",
                  disabled: busy !== null
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-grid", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-field", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-field-label", children: "计划 ⏳" }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "date", className: "dot-input", value: draft.scheduled, onChange: (event) => updateDraft({ scheduled: event.target.value }), disabled: busy !== null })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-field", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-field-label", children: "截止 📅" }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "date", className: "dot-input", value: draft.due, onChange: (event) => updateDraft({ due: event.target.value }), disabled: busy !== null })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "dot-field", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-field-label", children: "优先级" }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", { className: "dot-select", value: draft.priority, onChange: (event) => updateDraft({ priority: event.target.value }), disabled: busy !== null, children: PRIORITY_OPTIONS.map((option) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: option.value ?? "", children: option.label }, option.value ?? "none")) })
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-field-label", children: [
              "block id · ",
              task.id
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-editor-actions", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn dot-btn-primary", onClick: () => void handleSave(), disabled: busy !== null || draft.title.trim() === "", children: busy === "save" ? "保存中…" : "保存" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn dot-btn-ghost", onClick: closeEditor, disabled: busy !== null, children: "取消" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-spacer" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn dot-btn-danger", onClick: () => requestDelete(task), disabled: busy !== null, children: "移除…" })
            ] }),
            confirmDeleteId === task.id && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-confirm", role: "alertdialog", "aria-label": "确认移除待办", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
                "把「",
                task.title || "这条待办",
                "」移入笔记文末的归档区？归档后可以立即点“撤销”恢复。"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dot-confirm-actions", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn dot-btn-danger-solid", onClick: () => void handleDelete(), disabled: busy !== null, children: busy === "delete" ? "正在移除…" : "确认移除" }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "dot-btn", onClick: () => setConfirmDeleteId(null), disabled: busy !== null, children: "取消" })
              ] })
            ] })
          ] })
        ] }, task.id ?? `no-id-${index}`);
      }) })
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
  const Footer = ({ wide }) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: "dot-footer-action", title: "打开个人待办", "aria-label": "打开个人待办", onClick: () => ctx.sidebarRight.openTab(TAB_KIND), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dot-footer-icon", "aria-hidden": "true", children: "✓" }),
    wide !== false && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "待办" })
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
