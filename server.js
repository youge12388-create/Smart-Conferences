#!/usr/bin/env node
/**
 * MeetingSign 企业微信会议签到台 - 零依赖轻量服务端
 * Node.js 内置模块实现 HTTP 服务、JSON 存储、纪要附件管理、SSE 实时广播与企微自建应用接入。
 * 无任何第三方依赖，支持桌面管理台 + 会议室投屏签到码 + 手机企微扫码签到 + 手动上传会议纪要。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');

const auth = require('./lib/auth');
const users = require('./lib/users');
const wecom = require('./lib/wecom');
const audit = require('./lib/audit');
const runtimeAlerts = require('./lib/runtime-alerts');
const qrcode = require('./lib/qrcode');
const meetings = require('./lib/meetings');
const uploads = require('./lib/uploads');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = parseInt(process.env.PORT || '3000', 10);
const DEFAULT_PASSWORD = 'ms@123456';

/* ------------------------------ 配置文件 ------------------------------ */

let CONFIG = {
  wecom: { corpId: '', agentId: '', secret: '', publicBase: '' },
  alerts: { wecomRobotWebhook: '' },
  auth: { defaultPassword: DEFAULT_PASSWORD, superAdminUserId: '', superAdminWecomUserId: '' }
};

function defaultPassword() {
  return (CONFIG.auth && CONFIG.auth.defaultPassword) || DEFAULT_PASSWORD;
}

function superAdminConfig() {
  return meetings.normalizeSuperAdminConfig(CONFIG.auth);
}

function isSuperAdminUser(u) {
  return meetings.isSuperAdmin(u, superAdminConfig());
}

function sanitizeUserOut(u) {
  return meetings.sanitizeUser(u, superAdminConfig());
}

function sanitizeMeetingOut(m, u) {
  return meetings.sanitizeMeeting(m, u, store.users, { superAdminConfig: superAdminConfig() });
}

function loadConfig() {
  const p = path.join(ROOT, 'config.json');
  if (fs.existsSync(p)) {
    try {
      const file = JSON.parse(fs.readFileSync(p, 'utf8'));
      CONFIG = Object.assign({}, CONFIG, file);
    } catch (e) {
      console.log('[config] config.json 解析失败，使用默认配置（企业微信未启用）');
    }
  }
  wecom.setConfig(CONFIG.wecom || null);
  runtimeAlerts.setConfig(CONFIG.alerts || null);
}

const sendRuntimeAlert = runtimeAlerts.createReporter();
function reportRuntimeError(scope, error) {
  console.error(`[runtime] ${scope}: ${runtimeAlerts.errorSummary(error)}`);
  return sendRuntimeAlert(scope, error);
}

/* ------------------------------ OAuth State ------------------------------ */

function sanitizeReturnTo(value) {
  const s = String(value || '').trim();
  if (!s || !s.startsWith('/') || s.startsWith('//') || /[\r\n\\]/.test(s)) return '/';
  return s.slice(0, 512);
}

// OAuth state 防 CSRF，并记录登录后回跳地址（内存态，10 分钟有效）
const oauthStates = new Map();
function newOauthState({ bindUserId = '', mode = 'oauth', returnTo = '/' } = {}) {
  const state = crypto.randomBytes(10).toString('hex');
  oauthStates.set(state, {
    expiresAt: Date.now() + 10 * 60 * 1000,
    bindUserId: String(bindUserId || ''),
    mode: mode === 'qr' ? 'qr' : 'oauth',
    returnTo: sanitizeReturnTo(returnTo)
  });
  return state;
}

function consumeOauthState(state) {
  const entry = state && oauthStates.get(state);
  if (!entry || entry.expiresAt < Date.now()) {
    oauthStates.delete(state);
    return null;
  }
  oauthStates.delete(state);
  return entry;
}

function cleanupOauthStates(now = Date.now()) {
  for (const [k, v] of oauthStates) {
    if (v.expiresAt < now) oauthStates.delete(k);
  }
}

/* ------------------------------ 数据存取 ------------------------------ */

const DEFAULT_DATA = () => ({
  version: meetings.STORE_VERSION,
  users: [
    {
      id: 'u_admin',
      name: '管理员',
      nameEn: 'Admin',
      department: '',
      wecomUserId: '',
      role: 'admin',
      active: true,
      departed: false,
      departedAt: 0,
      createdAt: Date.now()
    }
  ],
  meetings: [],
  meta: {
    theme: meetings.DEFAULT_THEME,
    defaultCheckinValidMinutes: meetings.DEFAULT_CHECKIN_VALID_MINUTES,
    defaultLateGraceMinutes: meetings.DEFAULT_LATE_GRACE_MINUTES,
    wecomAutoSyncMinutes: 15,
    lastWecomSyncAt: 0,
    lastWecomSyncSummary: null,
    createdAt: Date.now()
  },
  auditLogs: []
});

let store = null;

function ensureDataDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_DATA(), null, 2), 'utf8');
  }
}

function loadData() {
  ensureDataDirs();
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    raw = DEFAULT_DATA();
  }
  store = meetings.normalizeStore(raw);
  if (!store.users.length) {
    store.users = DEFAULT_DATA().users;
  }
}

function ensurePasswordHashes() {
  const def = defaultPassword();
  for (const u of store.users) {
    if (!u.passwordHash || typeof u.passwordHash.hash !== 'string') {
      u.passwordHash = auth.hashPassword(def);
    }
  }
}

/* ------------------------------ 自动备份与写盘 ------------------------------ */

let lastBackupAt = 0;
function pad(n) { return String(n).padStart(2, '0'); }

function createBackup(label = '') {
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const safeLabel = /^[a-z0-9-]+$/i.test(label) ? '-' + label : '';
  const t = new Date();
  const name = `meetingsign${safeLabel}-${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}-${Date.now() % 1000}.json`;
  fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, name));
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).sort();
  while (files.length > 20) fs.unlinkSync(path.join(BACKUP_DIR, files.shift()));
  return name;
}

function maybeBackup() {
  const now = Date.now();
  if (now - lastBackupAt < 60 * 60 * 1000) return;
  try {
    createBackup();
    lastBackupAt = now;
  } catch (e) {
    console.log('[backup] 自动备份失败:', e && e.message ? e.message : e);
  }
}

let saveTimer = null;
let saveChain = Promise.resolve();

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const snapshot = JSON.stringify(store);
    saveChain = saveChain.then(() => {
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, snapshot, 'utf8');
      fs.renameSync(tmp, DATA_FILE);
      maybeBackup();
    });
  }, 250);
}

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const snapshot = JSON.stringify(store);
  saveChain = saveChain.then(() => {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, snapshot, 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  });
  return saveChain;
}

/* ------------------------------ 会话与 Cookie ------------------------------ */

function parseCookies(req) {
  const out = {};
  const h = req.headers.cookie || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, maxAgeSeconds) {
  const age = maxAgeSeconds != null ? maxAgeSeconds : Math.floor(auth.SESSION_TTL / 1000);
  return `${auth.COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}`;
}

function clearSessionCookie() {
  return `${auth.COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function requireUser(req, role) {
  const token = parseCookies(req)[auth.COOKIE_NAME];
  const u = auth.sessionUser(token, store.users);
  if (!u) return { error: 'login required', status: 401, token: null };
  if (role === 'superadmin' && !isSuperAdminUser(u)) return { error: 'permission denied', status: 403, token };
  if (role === 'admin' && u.role !== 'admin') return { error: 'permission denied', status: 403, token };
  return { user: u, token };
}

/* ------------------------------ SSE 广播 ------------------------------ */

const clients = new Set();

function broadcast(event, payload) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const c of clients) {
    try { c.res.write(data); } catch (e) { clients.delete(c); }
  }
}

/* ------------------------------ 工具函数 ------------------------------ */

function uid(prefix) {
  return prefix + '_' + crypto.randomBytes(4).toString('hex');
}

function recordAudit(actor, action, target = '', details = '') {
  if (!store) return;
  if (!Array.isArray(store.auditLogs)) store.auditLogs = [];
  audit.appendAuditLog(store.auditLogs, {
    id: uid('a'),
    at: Date.now(),
    actorId: actor && actor.id ? actor.id : '',
    actorName: actor && actor.name ? actor.name : '',
    action,
    target,
    details
  });
}

function getPublicBase(req) {
  const configured = String(CONFIG.wecom && CONFIG.wecom.publicBase || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

function readJsonBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    req.on('data', (c) => {
      if (settled) return;
      size += c.length;
      if (size > limit) {
        settled = true;
        const err = new Error('body too large');
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (e) {
        const err = new Error('invalid json');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (e) => {
      if (!settled) { settled = true; reject(e); }
    });
  });
}

function readRawBody(req, limit = uploads.MAX_FILE_SIZE) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    req.on('data', (c) => {
      if (settled) return;
      size += c.length;
      if (size > limit) {
        settled = true;
        const err = new Error('file too large (max 20MB)');
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (e) => {
      if (!settled) { settled = true; reject(e); }
    });
  });
}

function send(res, status, obj, headers = {}) {
  const buff = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buff.length,
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(buff);
}

function sendText(res, status, text, contentType, headers = {}) {
  const buff = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buff.length,
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(buff);
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

const THEME_SERVER_PALETTE = {
  'warm-pine': { bg: '#F4F1EA', border: '#E4DFD4', primary: '#1F5C4D', soft: '#E3EDE8', ink2: '#4C5B54', qrFg: '#1B332B' },
  'jade-emerald': { bg: '#F5F7FA', border: '#E2E8F0', primary: '#0D7A5F', soft: '#ECFDF5', ink2: '#475569', qrFg: '#0F172A' },
  'alabaster-iris': { bg: '#FAFAFD', border: '#E8E6F0', primary: '#5E2CE6', soft: '#F2EEFD', ink2: '#524E63', qrFg: '#110E1B' },
  'ivory-violet': { bg: '#FAF9FE', border: '#E7E3F3', primary: '#6D28D9', soft: '#F5F3FF', ink2: '#524B6B', qrFg: '#18132B' }
};

function currentThemeId() {
  return meetings.normalizeTheme(store && store.meta && store.meta.theme);
}

function currentThemePalette() {
  return THEME_SERVER_PALETTE[currentThemeId()] || THEME_SERVER_PALETTE['warm-pine'];
}

function cbPage(msg, ok, redirectUrl = '') {
  const pal = currentThemePalette();
  const script = redirectUrl ? `<script>location.replace(${JSON.stringify(redirectUrl)});</script>` : '';
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>会议签到台 MeetingSign</title><style>
body{font-family:-apple-system,"Segoe UI","Microsoft YaHei","PingFang SC",sans-serif;background:${pal.bg};display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box}
.card{background:#fff;border:1px solid ${pal.border};border-radius:12px;box-shadow:0 8px 32px rgba(20,24,36,.12);padding:34px 28px;max-width:380px;width:100%;text-align:center}
h2{color:${pal.primary};margin:0 0 12px;font-size:18px;font-weight:700}p{color:${pal.ink2};font-size:14px;line-height:1.7;margin:0}
a{display:inline-block;margin-top:16px;color:${pal.primary};font-size:13px;font-weight:600;text-decoration:none}
.spin{width:34px;height:34px;border:3.5px solid ${pal.soft};border-top-color:${pal.primary};border-radius:50%;margin:0 auto 16px;animation:r .9s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}</style></head><body><div class="card">
${ok ? '<div class="spin"></div><h2>登录成功，正在进入...</h2>' : `<h2>${escapeHtml(msg)}</h2><a href="/">返回首页</a>`}
</div>${script}</body></html>`;
}

function formatWecomApiError(err) {
  const msg = String(err && err.message || err || '');
  if (msg.includes('60020')) {
    const ipMatch = /from ip:\s*([0-9a-fA-F.:]+)/i.exec(msg);
    const ipHint = ipMatch ? `（当前出口 IP: ${ipMatch[1]}）` : '';
    return `企业微信拒绝当前 IP 访问（60020）${ipHint}，请部署至可信 IP 服务器或在企微后台「企业可信 IP」中放行`;
  }
  if (msg.includes('48002')) {
    return '企业微信应用接口权限受限（48002），请检查应用可见范围与接口权限';
  }
  return '企业微信接口调用失败：' + runtimeAlerts.redact(msg);
}

// 从企业微信组织架构中查找部门路径，给新同步成员写入部门名称
function buildDeptNameMap(org) {
  const map = new Map();
  function walk(nodes, prefix) {
    for (const n of nodes || []) {
      const label = prefix ? `${prefix}/${n.name}` : n.name;
      map.set(n.id, label);
      walk(n.children, label);
    }
  }
  walk(org && org.tree, '');
  return map;
}

let wecomSyncPromise = null;

async function runWecomMemberSync({ actor = null, trigger = 'manual', addMissing = true, deactivateMissing = true } = {}) {
  if (!wecom.isConfigured()) throw new Error('wecom not configured');
  if (wecomSyncPromise) return wecomSyncPromise;

  const task = (async () => {
    const org = await wecom.getOrgTree({ force: true });
    const deptMap = buildDeptNameMap(org);
    const result = users.reconcileWecomMembers(store.users, org.users, deptMap, {
      now: Date.now(),
      addMissing,
      deactivateMissing,
      updateExisting: true,
      createUserId: () => uid('u'),
      createPasswordHash: () => auth.hashPassword(defaultPassword())
    });

    const summary = {
      added: result.added.length,
      updated: result.updated.length,
      departed: result.departed.length,
      reactivated: result.reactivated.length,
      activeWecomCount: result.activeWecomCount,
      filteredInactiveCount: org.filteredInactiveCount || 0,
      error: result.skippedReason === 'empty_wecom_org' ? '企微返回空成员列表，已跳过同步以防误操作' : ''
    };
    store.meta.lastWecomSyncAt = result.syncedAt;
    store.meta.lastWecomSyncSummary = summary;

    let backupName = '';
    if (result.changed) {
      try { backupName = createBackup('wecom-sync'); } catch (e) { /* 忽略备份异常，继续保存 */ }
    }
    if (result.changed || trigger === 'manual') {
      const detailParts = [
        `在职 ${summary.activeWecomCount}`,
        summary.added ? `新增 ${summary.added}` : '',
        summary.updated ? `更新 ${summary.updated}` : '',
        summary.departed ? `离职停用 ${summary.departed}` : '',
        summary.reactivated ? `恢复在职 ${summary.reactivated}` : ''
      ].filter(Boolean).join(' · ');
      recordAudit(
        actor || { id: 'system', name: '系统自动同步' },
        trigger === 'auto' ? 'wecom.members.auto_sync' : 'wecom.members.sync',
        '',
        detailParts || '无变更'
      );
    }
    await flushSave();
    if (result.changed || trigger === 'manual') {
      broadcast('changed', {});
    }
    return {
      ok: true,
      changed: result.changed,
      skippedReason: result.skippedReason,
      backupName,
      summary,
      added: result.added,
      updated: result.updated,
      departed: result.departed,
      reactivated: result.reactivated,
      skippedAdmins: result.skippedAdmins,
      meta: store.meta
    };
  })().finally(() => {
    if (wecomSyncPromise === task) wecomSyncPromise = null;
  });

  wecomSyncPromise = task;
  return task;
}

function maybeRunAutoWecomSync() {
  if (!store || !wecom.isConfigured()) return;
  const intervalMin = Number(store.meta && store.meta.wecomAutoSyncMinutes) || 0;
  if (intervalMin <= 0) return;
  const lastAt = Number(store.meta && store.meta.lastWecomSyncAt) || 0;
  if (Date.now() - lastAt < intervalMin * 60 * 1000) return;
  runWecomMemberSync({ trigger: 'auto', addMissing: true, deactivateMissing: true }).catch((e) => {
    const errText = formatWecomApiError(e).slice(0, 200);
    store.meta.lastWecomSyncSummary = Object.assign(
      { added: 0, updated: 0, departed: 0, reactivated: 0, activeWecomCount: 0, filteredInactiveCount: 0 },
      store.meta.lastWecomSyncSummary || {},
      { error: errText }
    );
    console.log('[wecom-sync] 自动同步失败:', errText);
  });
}

const PRE_START_CHECK_INTERVAL_MS = Math.max(
  200,
  parseInt(process.env.MEETINGSIGN_REMIND_POLL_MS || '15000', 10) || 15000
);
const FEEDBACK_SUMMARY_DELAY_MS = Math.max(
  1000,
  parseInt(process.env.MEETINGSIGN_FEEDBACK_SUMMARY_DELAY_MS || String(meetings.DEFAULT_FEEDBACK_SUMMARY_DELAY_MS), 10)
    || meetings.DEFAULT_FEEDBACK_SUMMARY_DELAY_MS
);
const PRE_START_RETRY_COOLDOWN_MS = 90 * 1000;
const PRE_START_MAX_RETRIES = 2;
const preStartRemindingIds = new Set();
const preStartRetryState = new Map();
const feedbackInvitingIds = new Set();
const feedbackInviteRetryState = new Map();
const feedbackSummarizingIds = new Set();
const feedbackSummaryRetryState = new Map();

// 失败次数随会议保存，签发新轮次时一起清空。
function getCodeAttemptState(meeting, userId, nowMs = Date.now()) {
  const entry = meeting.codeAttempts?.[userId];
  if (!entry) {
    return { locked: false, fails: 0, attemptsRemaining: meetings.CODE_MAX_ATTEMPTS, retryAfterSeconds: 0 };
  }
  if (entry.lockedUntil > 0 && nowMs < entry.lockedUntil) {
    return {
      locked: true,
      fails: entry.fails,
      attemptsRemaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - nowMs) / 1000))
    };
  }
  if (entry.lockedUntil > 0 && nowMs >= entry.lockedUntil) {
    delete meeting.codeAttempts[userId];
    return { locked: false, fails: 0, attemptsRemaining: meetings.CODE_MAX_ATTEMPTS, retryAfterSeconds: 0 };
  }
  return {
    locked: false,
    fails: entry.fails,
    attemptsRemaining: Math.max(0, meetings.CODE_MAX_ATTEMPTS - entry.fails),
    retryAfterSeconds: 0
  };
}

function recordCodeAttemptFail(meeting, userId, nowMs = Date.now()) {
  const fails = getCodeAttemptState(meeting, userId, nowMs).fails + 1;
  const locked = fails >= meetings.CODE_MAX_ATTEMPTS;
  const lockedUntil = locked ? nowMs + meetings.CODE_LOCK_MS : 0;
  meeting.codeAttempts[userId] = { fails, lockedUntil };
  return {
    locked,
    fails,
    attemptsRemaining: Math.max(0, meetings.CODE_MAX_ATTEMPTS - fails),
    retryAfterSeconds: locked ? Math.ceil(meetings.CODE_LOCK_MS / 1000) : 0
  };
}

function buildQrPayload(req, m, nowMs = Date.now()) {
  const issued = meetings.createCheckinToken(m, nowMs);
  const base = getPublicBase(req);
  const codeUrl = `${base}/checkin?id=${encodeURIComponent(m.id)}&mode=code`;
  const checkinUrl = issued.token
    ? `${base}/checkin?id=${encodeURIComponent(m.id)}&t=${encodeURIComponent(issued.token)}`
    : '';
  const svg = checkinUrl
    ? qrcode.toSvg(checkinUrl, { quietZone: 4, fg: currentThemePalette().qrFg, bg: '#FFFFFF' })
    : '';
  return {
    meetingId: m.id,
    checkinStatus: m.checkinStatus,
    ...issued,
    url: checkinUrl,
    codeUrl,
    svg,
    serverNow: nowMs
  };
}

function deliveryLabel({ sentCount, failedCount }) {
  return failedCount ? sentCount + '人，失败' + failedCount + '人' : sentCount + '人';
}

async function sendMeetingInvites(m, targetIds, options) {
  const restrictedRecorders = new Set(m.recorderIds.filter((id) => !meetings.canAttend(m, id)));
  const detailsOnly = new Set(store.users.filter((u) => restrictedRecorders.has(u.id)).map((u) => u.wecomUserId.trim()));
  let sentCount = 0;
  let lastError;
  for (const restricted of [false, true]) {
    const ids = targetIds.filter((id) => detailsOnly.has(id) === restricted);
    if (!ids.length) continue;
    const card = meetings.buildMeetingInviteCard(m, { ...options, detailsOnly: restricted });
    try {
      const result = await wecom.sendTemplateCardMessage(ids, card);
      sentCount += result.sentCount;
    } catch (e) {
      lastError = e;
    }
  }
  if (!sentCount) throw lastError;
  return { sentCount, failedCount: targetIds.length - sentCount };
}

async function runPreStartReminders(nowMs = Date.now()) {
  if (!store || !wecom.isConfigured()) return;
  const baseUrl = String(CONFIG.wecom && CONFIG.wecom.publicBase || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return;

  for (const m of [...store.meetings]) {
    const due = meetings.getPreStartReminderDueInfo(m, nowMs);
    if (!due) continue;
    if (preStartRemindingIds.has(m.id)) continue;

    const retry = preStartRetryState.get(m.id);
    if (
      retry &&
      retry.scheduleKey === due.scheduleKey &&
      (retry.attempts >= PRE_START_MAX_RETRIES || (nowMs - retry.lastFailAt) < PRE_START_RETRY_COOLDOWN_MS)
    ) {
      continue;
    }

    const targetIds = meetings.collectMeetingNotifyTargets(m, store.users, { excludeCheckedOrLeave: true });
    if (!targetIds.length) {
      m.preStartRemindedAt = nowMs;
      m.preStartReminderKey = due.scheduleKey;
      preStartRetryState.delete(m.id);
      scheduleSave();
      continue;
    }

    preStartRemindingIds.add(m.id);
    try {
      const card = meetings.buildPreStartReminderCard(m, { baseUrl, remainMinutes: due.remainMinutes });
      const delivery = await wecom.sendTemplateCardMessage(targetIds, card);
      if (store.meetings.includes(m) && meetings.meetingScheduleKey(m) === due.scheduleKey) {
        m.preStartRemindedAt = Date.now();
        m.preStartReminderKey = due.scheduleKey;
        preStartRetryState.delete(m.id);
        recordAudit(
          { id: 'system', name: '系统自动提醒' },
          'wecom.notify.prestart',
          m.id,
          `${m.title} (${deliveryLabel(delivery)})`
        );
        scheduleSave();
        broadcast('changed', {});
      }
    } catch (e) {
      const prev = preStartRetryState.get(m.id);
      const attempts = (prev && prev.scheduleKey === due.scheduleKey ? prev.attempts : 0) + 1;
      preStartRetryState.set(m.id, { scheduleKey: due.scheduleKey, attempts, lastFailAt: Date.now() });
      console.log('[wecom-remind] 会前自动提醒失败:', m.id, formatWecomApiError(e));
    } finally {
      preStartRemindingIds.delete(m.id);
    }
  }
}

async function sendTrainingFeedbackSummary(m, { trigger = 'manual', baseUrl = '', actor = null, forceManual = false } = {}) {
  if (!m || !meetings.isTrainingMeeting(m)) return { skipped: true, reason: 'not_training' };
  m.feedback = meetings.normalizeFeedback(m.feedback);
  const summary = meetings.computeFeedbackSummary(m, store.users);
  const targetIds = meetings.collectTrainingOwnerWecomTargets(m, store.users);
  if (!wecom.isConfigured()) {
    return { skipped: true, reason: 'wecom_not_configured' };
  }
  if (!targetIds.length) {
    if (!forceManual) {
      m.feedback.summarySentAt = Date.now();
      m.feedback.summaryTrigger = trigger;
      scheduleSave();
      broadcast('changed', {});
    }
    return { skipped: true, reason: 'no_targets' };
  }
  const base = String(baseUrl || (CONFIG.wecom && CONFIG.wecom.publicBase) || '').trim().replace(/\/+$/, '');
  const card = meetings.buildTrainingFeedbackSummaryCard(m, summary, { baseUrl: base, trigger });
  const delivery = await wecom.sendTemplateCardMessage(targetIds, card);
  m.feedback.summarySentAt = Date.now();
  m.feedback.summaryTrigger = trigger;
  m.updatedAt = Date.now();
  feedbackSummaryRetryState.delete(m.id);
  const triggerText = trigger === 'all_submitted'
    ? '全员交齐自动汇总'
    : (trigger === 'timeout_24h' ? '满24小时自动汇总' : '手动推送汇总');
  recordAudit(
    actor || { id: 'system', name: '系统自动汇总' },
    'wecom.notify.feedback_summary',
    m.id,
    `${m.title} (${deliveryLabel(delivery)} · ${triggerText})`
  );
  scheduleSave();
  broadcast('changed', {});
  return { sent: true, sentCount: delivery.sentCount, failedCount: delivery.failedCount, trigger };
}

async function runTrainingFeedbackAutomation(nowMs = Date.now()) {
  if (!store || !wecom.isConfigured()) return;
  const baseUrl = String(CONFIG.wecom && CONFIG.wecom.publicBase || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return;

  for (const m of [...store.meetings]) {
    if (!meetings.isTrainingMeeting(m)) continue;
    m.feedback = meetings.normalizeFeedback(m.feedback);

    // 1. 到培训结束时间自动向参会人推反馈邀请卡片
    const inviteDue = meetings.getFeedbackInviteDueInfo(m, nowMs);
    if (inviteDue && !feedbackInvitingIds.has(m.id)) {
      const retry = feedbackInviteRetryState.get(m.id);
      const blockedByRetry = Boolean(
        retry &&
        retry.scheduleKey === inviteDue.scheduleKey &&
        (retry.attempts >= PRE_START_MAX_RETRIES || (nowMs - retry.lastFailAt) < PRE_START_RETRY_COOLDOWN_MS)
      );
      if (!blockedByRetry) {
        const targetIds = meetings.collectFeedbackInviteTargets(m, store.users, { excludeSubmitted: true });
        if (!targetIds.length) {
          m.feedback.invitedAt = nowMs;
          m.feedback.inviteScheduleKey = inviteDue.scheduleKey;
          feedbackInviteRetryState.delete(m.id);
          scheduleSave();
          broadcast('changed', {});
        } else {
          feedbackInvitingIds.add(m.id);
          try {
            const card = meetings.buildTrainingFeedbackInviteCard(m, { baseUrl, isRemind: false });
            const delivery = await wecom.sendTemplateCardMessage(targetIds, card);
            if (store.meetings.includes(m) && meetings.meetingEndScheduleKey(m) === inviteDue.scheduleKey) {
              m.feedback.invitedAt = Date.now();
              m.feedback.inviteScheduleKey = inviteDue.scheduleKey;
              feedbackInviteRetryState.delete(m.id);
              recordAudit(
                { id: 'system', name: '系统自动推送' },
                'wecom.notify.feedback_invite',
                m.id,
                `${m.title} (${deliveryLabel(delivery)})`
              );
              scheduleSave();
              broadcast('changed', {});
            }
          } catch (e) {
            const prev = feedbackInviteRetryState.get(m.id);
            const attempts = (prev && prev.scheduleKey === inviteDue.scheduleKey ? prev.attempts : 0) + 1;
            feedbackInviteRetryState.set(m.id, { scheduleKey: inviteDue.scheduleKey, attempts, lastFailAt: Date.now() });
            console.log('[wecom-feedback] 会后反馈邀请推送失败:', m.id, formatWecomApiError(e));
          } finally {
            feedbackInvitingIds.delete(m.id);
          }
        }
      }
    }

    // 2. 全员交齐或发出邀请满 24 小时后自动推汇总卡片给培训负责人
    const summaryDue = meetings.getFeedbackSummaryDueInfo(m, store.users, nowMs, FEEDBACK_SUMMARY_DELAY_MS);
    if (summaryDue && !feedbackSummarizingIds.has(m.id)) {
      const retry = feedbackSummaryRetryState.get(m.id);
      const blockedByRetry = Boolean(
        retry &&
        retry.trigger === summaryDue.trigger &&
        (retry.attempts >= PRE_START_MAX_RETRIES || (nowMs - retry.lastFailAt) < PRE_START_RETRY_COOLDOWN_MS)
      );
      if (!blockedByRetry) {
        feedbackSummarizingIds.add(m.id);
        try {
          await sendTrainingFeedbackSummary(m, { trigger: summaryDue.trigger, baseUrl });
        } catch (e) {
          const prev = feedbackSummaryRetryState.get(m.id);
          const attempts = (prev && prev.trigger === summaryDue.trigger ? prev.attempts : 0) + 1;
          feedbackSummaryRetryState.set(m.id, { trigger: summaryDue.trigger, attempts, lastFailAt: Date.now() });
          console.log('[wecom-feedback] 培训反馈汇总推送失败:', m.id, formatWecomApiError(e));
        } finally {
          feedbackSummarizingIds.delete(m.id);
        }
      }
    }
  }
}

/* ------------------------------ 静态文件 ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

const staticCache = new Map();

function cacheStatic() {
  staticCache.clear();
  const files = [
    'index.html', 'screen.html', 'checkin.html', 'feedback.html',
    'theme.js', 'app.js', 'screen.js', 'checkin.js', 'feedback.js',
    'styles.css', 'i18n.js', 'favicon.svg'
  ];
  try {
    const verificationFiles = fs.readdirSync(PUBLIC_DIR).filter((f) =>
      /^WW_verify_[A-Za-z0-9_-]+\.txt$/.test(f)
    );
    files.push(...verificationFiles);
  } catch (e) { /* 忽略 */ }

  for (const f of files) {
    const fp = path.join(PUBLIC_DIR, f);
    try {
      const content = fs.readFileSync(fp);
      const ext = path.extname(f).toLowerCase();
      staticCache.set('/' + f, { content, type: MIME[ext] || 'application/octet-stream' });
    } catch (e) { /* 忽略缺失文件 */ }
  }
  if (staticCache.has('/favicon.svg')) {
    staticCache.set('/favicon.ico', staticCache.get('/favicon.svg'));
  }
}

function serveStatic(req, res, urlPath) {
  let key = urlPath;
  if (key === '/') key = '/index.html';
  else if (key === '/screen') key = '/screen.html';
  else if (key === '/checkin') key = '/checkin.html';
  else if (key === '/feedback') key = '/feedback.html';
  if (!key.startsWith('/')) key = '/' + key;

  const asset = staticCache.get(key);
  if (!asset) {
    sendText(res, 404, 'Not Found', 'text/plain; charset=utf-8');
    return;
  }
  if (asset.content.length > 1024) {
    res.writeHead(200, {
      'Content-Type': asset.type,
      'Content-Encoding': 'gzip',
      'Cache-Control': 'no-cache'
    });
    res.end(zlib.gzipSync(asset.content));
  } else {
    res.writeHead(200, {
      'Content-Type': asset.type,
      'Content-Length': asset.content.length,
      'Cache-Control': 'no-cache'
    });
    res.end(asset.content);
  }
}

/* ------------------------------ API 路由 ------------------------------ */

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // e.g. ['api', 'meetings', 'm_1']
  const method = req.method;

  // 1. GET /api/bootstrap
  if (method === 'GET' && parts.length === 2 && parts[1] === 'bootstrap') {
    const authRes = requireUser(req);
    if (!authRes.user) {
      return send(res, 200, {
        version: store.version,
        authenticated: false,
        wecom: { enabled: wecom.isConfigured() },
        meta: store.meta
      });
    }
    const me = authRes.user;
    return send(res, 200, {
      version: store.version,
      authenticated: true,
      serverNow: Date.now(),
      me: me.id,
      user: sanitizeUserOut(me),
      users: store.users.map(sanitizeUserOut),
      meetings: store.meetings.map((m) => sanitizeMeetingOut(m, me)),
      meta: store.meta,
      auditLogs: me.role === 'admin' ? store.auditLogs : [],
      wecom: { enabled: wecom.isConfigured() }
    });
  }

  // 2. GET /api/events (SSE - 要求登录态)
  if (method === 'GET' && parts.length === 2 && parts[1] === 'events') {
    const authRes = requireUser(req);
    if (authRes.error) return send(res, 401, { error: authRes.error });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'Connection': 'keep-alive'
    });
    res.write('event: connected\ndata: {"ok":true}\n\n');
    const client = { res, userId: authRes.user.id };
    clients.add(client);
    const kill = () => { clients.delete(client); };
    req.on('close', kill);
    req.on('error', kill);
    return;
  }

  // 3. 认证：/api/auth/*
  if (parts[1] === 'auth' && parts.length === 3) {
    if (parts[2] === 'login' && method === 'POST') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const u = store.users.find((x) => x.active && (
        String(x.name || '').trim().toLowerCase() === username ||
        String(x.nameEn || '').trim().toLowerCase() === username ||
        (x.wecomUserId && String(x.wecomUserId).trim().toLowerCase() === username)
      ));
      if (!u || !auth.verifyPassword(password, u.passwordHash)) {
        return send(res, 401, { error: 'invalid credentials' });
      }
      const token = auth.createSession(u.id);
      recordAudit(u, 'auth.login.password');
      scheduleSave();
      return send(res, 200, { user: sanitizeUserOut(u) }, { 'Set-Cookie': sessionCookie(token) });
    }

    if (parts[2] === 'logout' && method === 'POST') {
      const token = parseCookies(req)[auth.COOKIE_NAME];
      const actor = auth.sessionUser(token, store.users);
      auth.destroySession(token);
      if (actor) {
        recordAudit(actor, 'auth.logout');
        scheduleSave();
      }
      return send(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
    }

    if (parts[2] === 'password' && method === 'PATCH') {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      const body = await readJsonBody(req);
      const me = authRes.user;
      if (body.userId && me.role === 'admin') {
        const target = store.users.find((u) => u.id === body.userId);
        if (!target) return send(res, 404, { error: 'not found' });
        if (isSuperAdminUser(target) && !isSuperAdminUser(me)) {
          return send(res, 403, { error: 'permission denied' });
        }
        target.passwordHash = auth.hashPassword(defaultPassword());
        recordAudit(me, 'user.password.reset', target.id, target.name);
        scheduleSave();
        return send(res, 200, { ok: true });
      }
      if (typeof body.oldPassword === 'string' && typeof body.newPassword === 'string') {
        if (!auth.verifyPassword(body.oldPassword, me.passwordHash)) {
          return send(res, 400, { error: 'old password incorrect' });
        }
        if (body.newPassword.length < 6) return send(res, 400, { error: 'password too short' });
        me.passwordHash = auth.hashPassword(body.newPassword);
        recordAudit(me, 'user.password.change', me.id);
        scheduleSave();
        return send(res, 200, { ok: true });
      }
      return send(res, 400, { error: 'invalid request' });
    }
  }

  // 4. 企业微信 OAuth / 组织架构：/api/wecom/*
  if (parts[1] === 'wecom' && parts.length === 3) {
    if (parts[2] === 'auth' && method === 'GET') {
      if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
      const returnTo = sanitizeReturnTo(url.searchParams.get('returnTo'));
      return send(res, 200, { url: wecom.buildAuthUrl(newOauthState({ mode: 'oauth', returnTo })) });
    }

    if (parts[2] === 'qr' && method === 'GET') {
      if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
      const returnTo = sanitizeReturnTo(url.searchParams.get('returnTo'));
      const qrUrl = wecom.buildQrAuthUrl(newOauthState({ mode: 'qr', returnTo }));
      if (!qrUrl) return send(res, 400, { error: 'wecom QR login not configured' });
      return send(res, 200, { url: qrUrl });
    }

    if (parts[2] === 'bind' && method === 'GET') {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
      return send(res, 200, { url: wecom.buildAuthUrl(newOauthState({ bindUserId: authRes.user.id, returnTo: '/' })) });
    }

    if (parts[2] === 'cb' && method === 'GET') {
      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';
      const oauthState = consumeOauthState(state);
      if (!oauthState) {
        return sendText(res, 400, cbPage('授权状态已过期，请重新扫码或重新打开应用', false), 'text/html; charset=utf-8');
      }
      if (!code) {
        return sendText(res, 400, cbPage('未获取到授权码，请重试', false), 'text/html; charset=utf-8');
      }
      try {
        const identity = await wecom.getUserByCode(code);
        const wecomUserId = users.normalizeWecomUserId(identity && identity.userId);
        if (!identity || !wecomUserId || (!identity.userTicket && oauthState.mode !== 'qr')) {
          return sendText(res, 403, cbPage('企业微信授权未完成，或账号不在应用可见范围内，请确认后重试', false), 'text/html; charset=utf-8');
        }

        let u;
        if (oauthState.bindUserId) {
          const binding = users.validateCurrentUserWecomBinding(store.users, oauthState.bindUserId, wecomUserId);
          if (binding.error) {
            return sendText(res, 400, cbPage('企业微信绑定失败：' + binding.error, false), 'text/html; charset=utf-8');
          }
          u = binding.user;
          if (binding.status === 'ready') {
            try { createBackup('wecom-oauth-bind'); } catch (e) {
              return sendText(res, 500, cbPage('企业微信绑定失败：无法创建数据备份', false), 'text/html; charset=utf-8');
            }
            u.wecomUserId = binding.wecomUserId;
            await flushSave();
            broadcast('changed', {});
          }
        } else {
          const loginMember = users.resolveWecomLoginMember(store.users, wecomUserId);
          if (loginMember.error) {
            return sendText(res, 403, cbPage('该企业微信账号对应成员已停用，请联系管理员', false), 'text/html; charset=utf-8');
          }
          if (loginMember.status === 'new') {
            try { createBackup('wecom-oauth-provision'); } catch (e) {
              return sendText(res, 500, cbPage('首次企业微信登录失败：无法创建数据备份', false), 'text/html; charset=utf-8');
            }
            // 首次企微扫码登录时尽量拉取成员真名，权限不足时优雅降级为 userid
            let displayName = loginMember.wecomUserId;
            let nameEn = '';
            try {
              const info = await wecom.getMember(loginMember.wecomUserId);
              if (info && info.name) displayName = info.name;
              if (info && info.alias) nameEn = info.alias;
            } catch (e) { /* 降级使用 wecomUserId */ }

            u = {
              id: uid('u'),
              name: displayName,
              nameEn,
              department: '',
              wecomUserId: loginMember.wecomUserId,
              role: 'member',
              active: true,
              departed: false,
              departedAt: 0,
              passwordHash: auth.hashPassword(defaultPassword()),
              createdAt: Date.now()
            };
            store.users.push(u);
            await flushSave();
            broadcast('changed', {});
          } else {
            u = loginMember.user;
          }
        }

        recordAudit(u, oauthState.bindUserId ? 'auth.wecom.bind' : (oauthState.mode === 'qr' ? 'auth.login.wecom_qr' : 'auth.login.wecom'));
        await flushSave();
        const token = auth.createSession(u.id);
        const base = String(CONFIG.wecom && CONFIG.wecom.publicBase || '').replace(/\/+$/, '');
        const redirectUrl = (base ? base : '') + sanitizeReturnTo(oauthState.returnTo);
        return sendText(res, 200, cbPage('', true, redirectUrl), 'text/html; charset=utf-8', {
          'Set-Cookie': sessionCookie(token)
        });
      } catch (e) {
        return sendText(res, 500, cbPage('企业微信验证失败：' + (e && e.message ? e.message : '未知错误'), false), 'text/html; charset=utf-8');
      }
    }

    // 任意已登录员工发起会议时均可从企微组织架构选人；支持 ?refresh=1 强制实时拉取
    if (parts[2] === 'org' && method === 'GET') {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
      const force = url.searchParams.get('refresh') === '1' || url.searchParams.get('force') === '1';
      let org;
      try {
        org = await wecom.getOrgTree({ force });
      } catch (e) {
        return send(res, 502, { error: formatWecomApiError(e) });
      }
      const boundByUserid = new Map();
      for (const u of store.users) {
        const wid = users.normalizeWecomUserId(u.wecomUserId);
        if (wid) boundByUserid.set(wid, u);
      }
      return send(res, 200, {
        tree: org.tree,
        rootId: org.rootId,
        rootUsers: org.rootUsers,
        fetchedAt: org.fetchedAt || Date.now(),
        filteredInactiveCount: org.filteredInactiveCount || 0,
        users: org.users.map((item) => {
          const bound = boundByUserid.get(item.userid);
          return {
            userid: item.userid,
            name: item.name,
            nameEn: item.nameEn || '',
            departmentIds: item.departmentIds,
            bound: !!bound,
            boundUserId: bound ? bound.id : '',
            boundActive: bound ? !!bound.active : false
          };
        })
      });
    }

    // 管理员手动一键实时同步企业微信在职成员并自动停用离职同事
    if (parts[2] === 'sync-members' && method === 'POST') {
      const authRes = requireUser(req, 'admin');
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
      const body = await readJsonBody(req);
      const addMissing = body.addMissing !== false;
      const deactivateMissing = body.deactivateMissing !== false;
      try {
        const synced = await runWecomMemberSync({
          actor: authRes.user,
          trigger: 'manual',
          addMissing,
          deactivateMissing
        });
        return send(res, 200, synced);
      } catch (e) {
        return send(res, 502, { error: formatWecomApiError(e) });
      }
    }

    if (parts[2] === 'ensure-users' && method === 'POST') {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
      const body = await readJsonBody(req);
      const userids = Array.isArray(body.userids)
        ? body.userids.map((v) => users.normalizeWecomUserId(v)).filter(Boolean)
        : [];
      if (!userids.length || userids.length > 1000) return send(res, 400, { error: 'invalid userids' });
      const unique = [...new Set(userids)];
      let org;
      try {
        org = await wecom.getOrgTree({ force: Boolean(body.refresh) });
      } catch (e) {
        return send(res, 502, { error: formatWecomApiError(e) });
      }
      const deptMap = buildDeptNameMap(org);
      const orgById = new Map(org.users.map((u) => [u.userid, u]));
      const unknown = unique.filter((userid) => !orgById.has(userid));
      if (unknown.length) {
        return send(res, 400, { error: 'userids outside visible org', unknown: unknown.slice(0, 20) });
      }
      const result = [];
      let createdCount = 0;
      let updatedCount = 0;
      let backupName = '';
      for (const userid of unique) {
        const info = orgById.get(userid);
        const deptName = (info && info.departmentIds && info.departmentIds.length)
          ? (deptMap.get(info.departmentIds[0]) || '')
          : '';
        const existing = store.users.find((u) => users.normalizeWecomUserId(u.wecomUserId) === userid);
        if (existing) {
          let dirty = false;
          if (info && info.name && existing.name !== info.name) { existing.name = info.name.slice(0, 60); dirty = true; }
          if (info && info.nameEn && existing.nameEn !== info.nameEn) { existing.nameEn = info.nameEn.slice(0, 60); dirty = true; }
          if (deptName && existing.department !== deptName) { existing.department = deptName.slice(0, 80); dirty = true; }
          if (existing.departed) { existing.departed = false; existing.departedAt = 0; existing.active = true; dirty = true; }
          if (dirty) updatedCount += 1;
          result.push({ userid, userId: existing.id, created: false, updated: dirty });
          continue;
        }
        if (!backupName) {
          try { backupName = createBackup('wecom-ensure-users'); } catch (e) {
            return send(res, 500, { error: 'could not create backup before adding members' });
          }
        }
        const user = {
          id: uid('u'),
          name: (info && info.name) || userid,
          nameEn: (info && info.nameEn) || '',
          department: deptName,
          wecomUserId: userid,
          role: 'member',
          active: true,
          departed: false,
          departedAt: 0,
          passwordHash: auth.hashPassword(defaultPassword()),
          createdAt: Date.now()
        };
        store.users.push(user);
        recordAudit(authRes.user, 'user.create', user.id, user.name);
        result.push({ userid, userId: user.id, created: true });
        createdCount += 1;
      }
      if (createdCount || updatedCount) {
        scheduleSave();
        broadcast('changed', {});
      }
      return send(res, 200, { users: result, createdCount, updatedCount, backupName });
    }
  }

  // 5. 成员管理：/api/users
  if (parts[1] === 'users') {
    if (method === 'POST' && parts.length === 2) {
      const authRes = requireUser(req, 'admin');
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      if (!name) return send(res, 400, { error: 'name required' });
      const wecomUserId = users.normalizeWecomUserId(body.wecomUserId);
      const superCfg = superAdminConfig();
      if (!isSuperAdminUser(authRes.user) && superCfg.wecomUserId && wecomUserId.toLowerCase() === superCfg.wecomUserId) {
        return send(res, 403, { error: 'permission denied' });
      }
      if (users.isWecomUserIdTaken(store.users, wecomUserId)) {
        return send(res, 400, { error: 'wecom user id already bound' });
      }
      const user = {
        id: uid('u'),
        name: name.slice(0, 60),
        nameEn: String(body.nameEn || '').trim().slice(0, 60),
        department: String(body.department || '').trim().slice(0, 80),
        wecomUserId,
        role: body.role === 'admin' ? 'admin' : 'member',
        active: body.active !== false,
        departed: false,
        departedAt: 0,
        passwordHash: auth.hashPassword(defaultPassword()),
        createdAt: Date.now()
      };
      store.users.push(user);
      recordAudit(authRes.user, 'user.create', user.id, user.name);
      scheduleSave();
      broadcast('changed', {});
      return send(res, 200, { user: sanitizeUserOut(user) });
    }

    if (method === 'PATCH' && parts.length === 3) {
      const u = store.users.find((x) => x.id === parts[2]);
      if (!u) return send(res, 404, { error: 'not found' });
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      const isAdmin = authRes.user.role === 'admin';
      const actorIsSuper = isSuperAdminUser(authRes.user);
      const targetIsSuper = isSuperAdminUser(u);
      if (!isAdmin && authRes.user.id !== u.id) return send(res, 403, { error: 'permission denied' });
      if (targetIsSuper && !actorIsSuper) return send(res, 403, { error: 'permission denied' });
      const body = await readJsonBody(req);
      if (!isAdmin) {
        if (typeof body.nameEn === 'string') u.nameEn = body.nameEn.trim().slice(0, 60);
        if (typeof body.department === 'string') u.department = body.department.trim().slice(0, 80);
      } else {
        if (typeof body.name === 'string' && body.name.trim()) u.name = body.name.trim().slice(0, 60);
        if (typeof body.nameEn === 'string') u.nameEn = body.nameEn.trim().slice(0, 60);
        if (typeof body.department === 'string') u.department = body.department.trim().slice(0, 80);
        if (typeof body.wecomUserId === 'string') {
          const wecomUserId = users.normalizeWecomUserId(body.wecomUserId);
          const superCfg = superAdminConfig();
          if (!actorIsSuper && superCfg.wecomUserId && wecomUserId.toLowerCase() === superCfg.wecomUserId) {
            return send(res, 403, { error: 'permission denied' });
          }
          if (users.isWecomUserIdTaken(store.users, wecomUserId, u.id)) {
            return send(res, 400, { error: 'wecom user id already bound' });
          }
          u.wecomUserId = wecomUserId;
        }
        if (body.role === 'admin' || body.role === 'member') u.role = body.role;
        if (typeof body.active === 'boolean') {
          if (!body.active && u.role === 'admin' && store.users.filter((x) => x.role === 'admin' && x.active).length <= 1) {
            return send(res, 400, { error: 'cannot disable last admin' });
          }
          u.active = body.active;
          if (body.active) {
            u.departed = false;
            u.departedAt = 0;
          }
        }
      }
      recordAudit(authRes.user, 'user.update', u.id, u.name);
      scheduleSave();
      broadcast('changed', {});
      return send(res, 200, { user: sanitizeUserOut(u) });
    }

    if (method === 'DELETE' && parts.length === 3) {
      const authRes = requireUser(req, 'admin');
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      const idx = store.users.findIndex((x) => x.id === parts[2]);
      if (idx < 0) return send(res, 404, { error: 'not found' });
      const removed = store.users[idx];
      if (isSuperAdminUser(removed)) {
        return send(res, 403, { error: 'cannot remove super admin' });
      }
      if (removed.role === 'admin' && store.users.filter((x) => x.role === 'admin' && x.active).length <= 1) {
        return send(res, 400, { error: 'cannot remove last admin' });
      }
      if (removed.id === authRes.user.id) {
        return send(res, 400, { error: 'cannot remove yourself' });
      }
      store.users.splice(idx, 1);
      for (const m of store.meetings) {
        m.expectedUserIds = m.expectedUserIds.filter((id) => id !== removed.id);
        m.recorderIds = m.recorderIds.filter((id) => id !== removed.id);
        m.trainingOwnerIds = (m.trainingOwnerIds || []).filter((id) => id !== removed.id);
      }
      recordAudit(authRes.user, 'user.delete', removed.id, removed.name);
      scheduleSave();
      broadcast('changed', {});
      return send(res, 200, { ok: true });
    }
  }

  // 6. 员工手机扫码/验证码签到落地页接口：/api/checkin/:meetingId[/info]
  if (parts[1] === 'checkin' && parts.length >= 3) {
    const meetingId = parts[2];
    const m = store.meetings.find((x) => x.id === meetingId);
    if (!m) return send(res, 404, { error: 'meeting not found', code: 'not_found' });

    // GET /api/checkin/:id/info?t=...&mode=code|qr
    if (method === 'GET' && parts.length === 4 && parts[3] === 'info') {
      const authRes = requireUser(req);
      const now = Date.now();
      const token = url.searchParams.get('t') || '';
      const requestedMode = url.searchParams.get('mode') === 'code' ? 'code' : '';
      const mode = requestedMode === 'code' || !token ? 'code' : 'qr';
      const organizer = store.users.find((u) => u.id === m.organizerId);
      const win = meetings.getCheckinWindowState(m, now);
      const baseInfo = {
        id: m.id,
        title: m.title,
        date: m.date,
        startTime: m.startTime,
        endTime: m.endTime,
        location: m.location,
        hostName: m.hostName,
        agenda: m.agenda,
        organizerName: organizer ? organizer.name : '',
        checkinStatus: m.checkinStatus,
        checkinValidMinutes: win.validMinutes,
        checkinWindow: win,
        lateGraceMinutes: m.lateGraceMinutes,
        minutesUploaded: meetings.hasMinutes(m),
        meetingType: meetings.isTrainingMeeting(m) ? 'training' : 'regular',
        feedbackPromptReady: meetings.isFeedbackPromptReady(m)
      };

      if (!authRes.user) {
        return send(res, 200, {
          authenticated: false,
          theme: currentThemeId(),
          wecom: { enabled: wecom.isConfigured() },
          mode,
          serverNow: now,
          meeting: baseInfo
        });
      }

      const me = authRes.user;
      const existing = m.checkins.find((c) => c.userId === me.id) || null;
      const alreadyCheckedIn = !!(existing && existing.status !== 'leave');
      const eligible = meetings.canAttend(m, me.id);
      const tokenCheck = mode === 'qr' ? meetings.verifyCheckinToken(m, token, now) : { ok: false, reason: 'missing_token' };
      const attemptState = getCodeAttemptState(m, me.id, now);

      let blockedReason = '';
      if (!alreadyCheckedIn) {
        if (m.checkinStatus === 'pending') blockedReason = 'checkin_pending';
        else if (m.checkinStatus === 'closed') blockedReason = 'checkin_closed';
        else if (!eligible) blockedReason = 'not_expected';
        else if (mode === 'qr') {
          if (!tokenCheck.ok) blockedReason = tokenCheck.reason;
        } else {
          if (!win.active) blockedReason = 'expired_code';
          else if (attemptState.locked) blockedReason = 'code_locked';
        }
      }

      const canUseCodeFallback = Boolean(!alreadyCheckedIn && m.checkinStatus === 'open' && win.active && eligible);

      return send(res, 200, {
        authenticated: true,
        theme: currentThemeId(),
        wecom: { enabled: wecom.isConfigured() },
        user: sanitizeUserOut(me),
        meeting: baseInfo,
        mode,
        serverNow: now,
        canManage: meetings.canManageMeeting(me, m),
        alreadyCheckedIn,
        myRecord: existing,
        myFeedbackSubmitted: Boolean(meetings.isTrainingMeeting(m) && m.feedback && Array.isArray(m.feedback.responses) && m.feedback.responses.some((r) => r.userId === me.id)),
        tokenValid: tokenCheck.ok,
        tokenReason: tokenCheck.ok ? '' : tokenCheck.reason,
        canUseCodeFallback,
        codeAttemptsRemaining: attemptState.attemptsRemaining,
        codeLockRetryAfterSeconds: attemptState.retryAfterSeconds,
        canCheckin: !alreadyCheckedIn && !blockedReason,
        blockedReason
      });
    }

    // POST /api/checkin/:id { token } 或 { code }
    if (method === 'POST' && parts.length === 3) {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error, code: 'login_required' });
      const me = authRes.user;
      const body = await readJsonBody(req);
      const token = String(body.token || '').trim();
      const rawCode = body.code !== undefined && body.code !== null ? String(body.code).replace(/\s+/g, '') : '';
      const isCodeMethod = !token && (body.code !== undefined || body.method === 'code');

      const existing = m.checkins.find((c) => c.userId === me.id);
      if (existing && existing.status !== 'leave') {
        return send(res, 200, {
          alreadyCheckedIn: true,
          record: existing,
          stats: meetings.computeMeetingStats(m, store.users)
        });
      }
      if (m.checkinStatus === 'pending') {
        return send(res, 400, { error: 'check-in has not started yet', code: 'checkin_pending' });
      }
      if (m.checkinStatus === 'closed') {
        return send(res, 400, { error: 'check-in is closed', code: 'checkin_closed' });
      }
      const inExpected = m.expectedUserIds.includes(me.id);
      if (!meetings.canAttend(m, me.id)) {
        return send(res, 403, { error: 'you are not on the attendee list', code: 'not_expected' });
      }

      const now = Date.now();
      let checkinMethod = 'qr';
      if (isCodeMethod) {
        const win = meetings.getCheckinWindowState(m, now);
        if (!win.active) {
          return send(res, 400, { error: 'check-in code expired, please ask host to refresh', code: 'expired_code' });
        }
        const lockState = getCodeAttemptState(m, me.id, now);
        if (lockState.locked) {
          return send(res, 429, {
            error: 'too many wrong code attempts, please try again later',
            code: 'code_locked',
            retryAfterSeconds: lockState.retryAfterSeconds,
            attemptsRemaining: 0
          });
        }
        const codeCheck = meetings.verifyCheckinCode(m, rawCode, now);
        if (!codeCheck.ok) {
          if (codeCheck.reason === 'missing_code') {
            return send(res, 400, { error: 'verification code required', code: 'missing_code' });
          }
          if (codeCheck.reason === 'expired_code') {
            return send(res, 400, { error: 'check-in code expired, please ask host to refresh', code: 'expired_code' });
          }
          const failState = recordCodeAttemptFail(m, me.id, now);
          await flushSave();
          if (failState.locked) {
            return send(res, 429, {
              error: 'too many wrong code attempts, please try again later',
              code: 'code_locked',
              retryAfterSeconds: failState.retryAfterSeconds,
              attemptsRemaining: 0
            });
          }
          return send(res, 400, {
            error: 'invalid verification code',
            code: 'invalid_code',
            attemptsRemaining: failState.attemptsRemaining
          });
        }
        delete m.codeAttempts[me.id];
        checkinMethod = 'code';
      } else {
        const tokenCheck = meetings.verifyCheckinToken(m, token, now);
        if (!tokenCheck.ok) {
          return send(res, 400, {
            error: tokenCheck.reason === 'expired_token' ? 'QR code expired, please rescan' : 'invalid QR code token',
            code: tokenCheck.reason
          });
        }
      }

      const status = meetings.resolveCheckinStatus(m, now);
      const kind = (m.expectedUserIds.length === 0 || inExpected) ? 'expected' : 'walkin';

      let record;
      if (existing) {
        existing.status = status;
        existing.method = checkinMethod;
        existing.kind = kind;
        existing.checkedAt = now;
        existing.name = me.name;
        existing.nameEn = me.nameEn || '';
        existing.department = me.department || '';
        existing.wecomUserId = me.wecomUserId || '';
        record = existing;
      } else {
        record = {
          id: uid('c'),
          userId: me.id,
          wecomUserId: me.wecomUserId || '',
          name: me.name,
          nameEn: me.nameEn || '',
          department: me.department || '',
          kind,
          status,
          method: checkinMethod,
          checkedAt: now,
          operatorId: '',
          operatorName: '',
          note: ''
        };
        m.checkins.unshift(record);
      }
      m.updatedAt = now;
      recordAudit(me, checkinMethod === 'code' ? 'checkin.code' : 'checkin.qr', m.id, `${m.title} (${status})`);
      scheduleSave();
      const stats = meetings.computeMeetingStats(m, store.users);
      broadcast('checkin', { meetingId: m.id, record, stats });
      broadcast('changed', {});
      return send(res, 200, { alreadyCheckedIn: false, record, stats });
    }
  }

  // 6.5 培训反馈手机端落地页接口：/api/feedback/:meetingId[/info]
  if (parts[1] === 'feedback' && parts.length >= 3) {
    const meetingId = parts[2];
    const m = store.meetings.find((x) => x.id === meetingId);
    if (!m) return send(res, 404, { error: 'meeting not found', code: 'not_found' });
    if (!meetings.isTrainingMeeting(m)) {
      return send(res, 400, { error: 'this meeting is not a training session', code: 'not_training' });
    }
    m.feedback = meetings.normalizeFeedback(m.feedback);

    // GET /api/feedback/:id/info
    if (method === 'GET' && parts.length === 4 && parts[3] === 'info') {
      const authRes = requireUser(req);
      const organizer = store.users.find((u) => u.id === m.organizerId);
      const baseInfo = {
        id: m.id,
        title: m.title,
        date: m.date,
        startTime: m.startTime,
        endTime: m.endTime,
        location: m.location,
        hostName: m.hostName,
        organizerName: organizer ? organizer.name : '',
        meetingType: m.meetingType,
        feedbackAnonymous: Boolean(m.feedbackAnonymous),
        summarySentAt: Number(m.feedback.summarySentAt) || 0,
        invitedAt: Number(m.feedback.invitedAt) || 0
      };
      if (!authRes.user) {
        return send(res, 200, {
          authenticated: false,
          theme: currentThemeId(),
          wecom: { enabled: wecom.isConfigured() },
          meeting: baseInfo
        });
      }
      const me = authRes.user;
      const mine = m.feedback.responses.find((r) => r.userId === me.id) || null;
      const editState = meetings.getFeedbackEditStatus(m, mine);
      return send(res, 200, {
        authenticated: true,
        theme: currentThemeId(),
        wecom: { enabled: wecom.isConfigured() },
        user: sanitizeUserOut(me),
        meeting: baseInfo,
        canManageFeedback: meetings.canManageFeedback(me, m),
        myFeedback: mine ? { ...mine, ...editState } : null,
        canEdit: mine ? editState.canEdit : true,
        editLockedReason: mine ? editState.editLockedReason : ''
      });
    }

    // POST /api/feedback/:id （首次提交或汇总前修改 1 次）
    if (method === 'POST' && parts.length === 3) {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error, code: 'login_required' });
      const me = authRes.user;
      const body = await readJsonBody(req);
      const parsed = meetings.cleanFeedbackInput(body);
      if (parsed.error) return send(res, 400, { error: parsed.error, code: 'invalid_feedback' });

      const now = Date.now();
      const existing = m.feedback.responses.find((r) => r.userId === me.id) || null;
      let isEdit = false;
      let savedRecord;

      if (existing) {
        const editState = meetings.getFeedbackEditStatus(m, existing);
        if (!editState.canEdit) {
          const msg = editState.editLockedReason === 'summary_sent'
            ? 'feedback summary already sent; editing is locked'
            : 'feedback can only be edited once';
          return send(res, 400, { error: msg, code: editState.editLockedReason });
        }
        isEdit = true;
        Object.assign(existing, parsed.feedback, {
          userName: me.name,
          userNameEn: me.nameEn || '',
          department: me.department || '',
          updatedAt: now,
          editCount: (Number(existing.editCount) || 0) + 1
        });
        savedRecord = existing;
        recordAudit(me, 'feedback.update', m.id, m.title);
      } else {
        savedRecord = {
          id: uid('fb'),
          userId: me.id,
          userName: me.name,
          userNameEn: me.nameEn || '',
          department: me.department || '',
          ...parsed.feedback,
          submittedAt: now,
          updatedAt: now,
          editCount: 0
        };
        m.feedback.responses.unshift(savedRecord);
        recordAudit(me, 'feedback.submit', m.id, m.title);
      }
      m.updatedAt = now;

      // 全员交齐时立即自动推汇总卡片给培训负责人（不阻塞参会人提交）
      let summaryAutoSent = false;
      if (!isEdit && wecom.isConfigured() && !(m.feedback.summarySentAt > 0) && !feedbackSummarizingIds.has(m.id)) {
        const summary = meetings.computeFeedbackSummary(m, store.users);
        if (summary.allTargetsSubmitted) {
          feedbackSummarizingIds.add(m.id);
          try {
            const resSum = await sendTrainingFeedbackSummary(m, {
              trigger: 'all_submitted',
              baseUrl: getPublicBase(req)
            });
            summaryAutoSent = Boolean(resSum && resSum.sent);
          } catch (e) {
            console.log('[wecom-feedback] 全员交齐自动汇总推送失败:', m.id, formatWecomApiError(e));
          } finally {
            feedbackSummarizingIds.delete(m.id);
          }
        }
      }

      scheduleSave();
      broadcast('changed', {});
      const nextEditState = meetings.getFeedbackEditStatus(m, savedRecord);
      return send(res, 200, {
        ok: true,
        isEdit,
        feedback: { ...savedRecord, ...nextEditState },
        canEdit: nextEditState.canEdit,
        editLockedReason: nextEditState.editLockedReason,
        summaryAutoSent
      });
    }
  }

  // 7. 会议与纪要管理：/api/meetings/*
  if (parts[1] === 'meetings') {
    // POST /api/meetings （全员可发起；默认发起人自动签到，企微已配置时默认自动发双语通知）
    if (method === 'POST' && parts.length === 2) {
      const authRes = requireUser(req);
      if (authRes.error) return send(res, authRes.status, { error: authRes.error });
      const body = await readJsonBody(req);
      const { meeting: mt, error } = meetings.cleanMeetingInput(body, {
        defaultCheckinValidMinutes: store.meta && store.meta.defaultCheckinValidMinutes
      });
      if (error) return send(res, 400, { error });
      const now = Date.now();
      const orgUser = authRes.user;
      const orgInExpected = mt.expectedUserIds.includes(orgUser.id);
      const organizerCheckin = {
        id: uid('c'),
        userId: orgUser.id,
        wecomUserId: orgUser.wecomUserId || '',
        name: orgUser.name,
        nameEn: orgUser.nameEn || '',
        department: orgUser.department || '',
        kind: (mt.expectedUserIds.length === 0 || orgInExpected) ? 'expected' : 'walkin',
        status: 'ontime',
        method: 'auto',
        checkedAt: now,
        operatorId: '',
        operatorName: '',
        note: ''
      };
      const m = {
        id: uid('m'),
        ...mt,
        organizerId: orgUser.id,
        qrSecret: meetings.generateSecret(),
        checkinCode: '',
        checkinWindowStartedAt: 0,
        checkinWindowExpiresAt: 0,
        preStartRemindedAt: 0,
        preStartReminderKey: '',
        checkins: [organizerCheckin],
        minutes: { content: '', updatedAt: 0, updatedById: '', updatedByName: '', attachments: [] },
        feedback: meetings.normalizeFeedback(null),
        createdAt: now,
        updatedAt: now
      };
      if (m.checkinStatus === 'open') {
        meetings.issueCheckinWindow(m, now);
      }
      store.meetings.unshift(m);
      recordAudit(orgUser, 'meeting.create', m.id, m.title);
      recordAudit(orgUser, 'checkin.auto', m.id, `${m.title} (ontime)`);

      let notifyResult = null;
      const explicitNotify = body && body.notifyOnCreate !== undefined ? Boolean(body.notifyOnCreate) : null;
      const shouldNotify = explicitNotify === null ? wecom.isConfigured() : explicitNotify;
      if (shouldNotify) {
        if (!wecom.isConfigured()) {
          notifyResult = { requested: true, sent: false, sentCount: 0, skippedReason: 'wecom_not_configured' };
        } else {
          const targetIds = meetings.collectMeetingNotifyTargets(m, store.users, { excludeCheckedOrLeave: false });
          if (!targetIds.length) {
            notifyResult = { requested: true, sent: false, sentCount: 0, skippedReason: 'no_targets' };
          } else {
            try {
              const delivery = await sendMeetingInvites(m, targetIds, {
                baseUrl: getPublicBase(req), organizerName: orgUser.name, nowMs: now
              });
              notifyResult = { requested: true, sent: true, ...delivery };
              const due = meetings.getPreStartReminderDueInfo(m, now);
              if (due) {
                m.preStartRemindedAt = Date.now();
                m.preStartReminderKey = due.scheduleKey;
                notifyResult.mergedPreStartReminder = true;
              }
              recordAudit(orgUser, 'wecom.notify.invite', m.id, `${m.title} (${deliveryLabel(delivery)})`);
            } catch (e) {
              notifyResult = { requested: true, sent: false, sentCount: 0, error: formatWecomApiError(e) };
            }
          }
        }
      }

      scheduleSave();
      broadcast('changed', {});
      const payload = { meeting: sanitizeMeetingOut(m, orgUser) };
      if (notifyResult) payload.notifyResult = notifyResult;
      return send(res, 200, payload);
    }

    if (parts.length >= 3) {
      const m = store.meetings.find((x) => x.id === parts[2]);
      if (!m) return send(res, 404, { error: 'not found' });

      // GET /api/meetings/:id
      if (method === 'GET' && parts.length === 3) {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        return send(res, 200, {
          theme: currentThemeId(),
          meeting: sanitizeMeetingOut(m, authRes.user)
        });
      }

      // PATCH /api/meetings/:id
      if (method === 'PATCH' && parts.length === 3) {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const body = await readJsonBody(req);
        const { meeting: mt, error } = meetings.cleanMeetingInput(body, {
          existing: m,
          defaultCheckinValidMinutes: store.meta && store.meta.defaultCheckinValidMinutes
        });
        if (error) return send(res, 400, { error });
        const now = Date.now();
        const prevStatus = m.checkinStatus;
        const prevScheduleKey = meetings.meetingScheduleKey(m);
        const nextScheduleKey = meetings.meetingScheduleKey(mt);
        const prevEndKey = meetings.meetingEndScheduleKey(m);
        const nextEndKey = meetings.meetingEndScheduleKey(mt);
        Object.assign(m, mt, { updatedAt: now });
        m.feedback = meetings.normalizeFeedback(m.feedback);
        if (prevStatus !== 'open' && m.checkinStatus === 'open') {
          meetings.issueCheckinWindow(m, now);
        }
        if (prevScheduleKey !== nextScheduleKey) {
          m.preStartRemindedAt = 0;
          m.preStartReminderKey = '';
          preStartRetryState.delete(m.id);
        }
        if (prevEndKey !== nextEndKey) {
          m.feedback.inviteScheduleKey = '';
          feedbackInviteRetryState.delete(m.id);
        }
        recordAudit(authRes.user, 'meeting.update', m.id, m.title);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { meeting: sanitizeMeetingOut(m, authRes.user) });
      }

      // DELETE /api/meetings/:id
      if (method === 'DELETE' && parts.length === 3) {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const idx = store.meetings.findIndex((x) => x.id === m.id);
        store.meetings.splice(idx, 1);
        preStartRetryState.delete(m.id);
        feedbackInviteRetryState.delete(m.id);
        feedbackSummaryRetryState.delete(m.id);
        uploads.removeMeetingUploads(UPLOADS_DIR, m.id);
        recordAudit(authRes.user, 'meeting.delete', m.id, m.title);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { ok: true });
      }

      // PATCH /api/meetings/:id/status （切换签到状态；开启时同步签发新一轮 15 分钟二维码与 4 位验证码）
      if (method === 'PATCH' && parts.length === 4 && parts[3] === 'status') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const body = await readJsonBody(req);
        if (!meetings.CHECKIN_STATUSES.includes(body.checkinStatus)) {
          return send(res, 400, { error: 'invalid checkinStatus' });
        }
        const now = Date.now();
        m.checkinStatus = body.checkinStatus;
        if (m.checkinStatus === 'open') {
          meetings.issueCheckinWindow(m, now);
        }
        m.updatedAt = now;
        recordAudit(authRes.user, 'meeting.status', m.id, `${m.title} -> ${m.checkinStatus}`);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, {
          meeting: sanitizeMeetingOut(m, authRes.user),
          qr: buildQrPayload(req, m, now)
        });
      }

      // GET /api/meetings/:id/qr （查询当前限时二维码、4 位验证码与倒计时；绝不自动续期过期码）
      if (method === 'GET' && parts.length === 4 && parts[3] === 'qr') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        return send(res, 200, buildQrPayload(req, m, Date.now()));
      }

      // POST /api/meetings/:id/qr/rotate （立即开启或刷新新一轮限时二维码与 4 位验证码，同时作废旧码）
      if (method === 'POST' && parts.length === 5 && parts[3] === 'qr' && parts[4] === 'rotate') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const now = Date.now();
        m.checkinStatus = 'open';
        meetings.issueCheckinWindow(m, now);
        m.updatedAt = now;
        recordAudit(authRes.user, 'meeting.qr.rotate', m.id, m.title);
        await flushSave();
        broadcast('changed', {});
        return send(res, 200, {
          ...buildQrPayload(req, m, now),
          meeting: sanitizeMeetingOut(m, authRes.user)
        });
      }

      // POST /api/meetings/:id/checkins/manual （人工补签 / 请假 / 外部人员登记）
      if (method === 'POST' && parts.length === 5 && parts[3] === 'checkins' && parts[4] === 'manual') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const body = await readJsonBody(req);
        const status = meetings.RECORD_STATUSES.includes(body.status) ? body.status : 'manual';
        const note = String(body.note || '').trim().slice(0, 200);
        const now = Date.now();

        let record;
        if (body.isGuest || !body.userId) {
          const guestName = String(body.name || '').trim().slice(0, 60);
          if (!guestName) return send(res, 400, { error: 'guest name required' });
          record = {
            id: uid('c'),
            userId: '',
            wecomUserId: '',
            name: guestName,
            nameEn: String(body.nameEn || '').trim().slice(0, 60),
            department: String(body.department || '').trim().slice(0, 80),
            kind: 'guest',
            status: status === 'leave' ? 'manual' : status,
            method: 'manual',
            checkedAt: now,
            operatorId: authRes.user.id,
            operatorName: authRes.user.name,
            note
          };
          m.checkins.unshift(record);
          recordAudit(authRes.user, 'checkin.guest', m.id, `${m.title}: ${guestName}`);
        } else {
          const targetUser = store.users.find((u) => u.id === body.userId);
          if (!targetUser) return send(res, 404, { error: 'user not found' });
          const inExpected = m.expectedUserIds.includes(targetUser.id);
          const kind = (m.expectedUserIds.length === 0 || inExpected) ? 'expected' : 'walkin';
          const existing = m.checkins.find((c) => c.userId === targetUser.id);
          if (existing) {
            existing.status = status;
            existing.method = 'manual';
            existing.kind = kind;
            existing.checkedAt = now;
            existing.operatorId = authRes.user.id;
            existing.operatorName = authRes.user.name;
            existing.note = note;
            record = existing;
          } else {
            record = {
              id: uid('c'),
              userId: targetUser.id,
              wecomUserId: targetUser.wecomUserId || '',
              name: targetUser.name,
              nameEn: targetUser.nameEn || '',
              department: targetUser.department || '',
              kind,
              status,
              method: 'manual',
              checkedAt: now,
              operatorId: authRes.user.id,
              operatorName: authRes.user.name,
              note
            };
            m.checkins.unshift(record);
          }
          recordAudit(authRes.user, 'checkin.manual', m.id, `${m.title}: ${targetUser.name} (${status})`);
        }

        m.updatedAt = now;
        scheduleSave();
        const stats = meetings.computeMeetingStats(m, store.users);
        broadcast('checkin', { meetingId: m.id, record, stats });
        broadcast('changed', {});
        return send(res, 200, { record, meeting: sanitizeMeetingOut(m, authRes.user) });
      }

      // DELETE /api/meetings/:id/checkins/:recordId
      if (method === 'DELETE' && parts.length === 5 && parts[3] === 'checkins') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMeeting(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const idx = m.checkins.findIndex((c) => c.id === parts[4]);
        if (idx < 0) return send(res, 404, { error: 'checkin record not found' });
        const removed = m.checkins.splice(idx, 1)[0];
        m.updatedAt = Date.now();
        recordAudit(authRes.user, 'checkin.delete', m.id, `${m.title}: ${removed.name}`);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { ok: true, meeting: sanitizeMeetingOut(m, authRes.user) });
      }

      // GET /api/meetings/:id/export.csv
      if (method === 'GET' && parts.length === 4 && parts[3] === 'export.csv') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'zh';
        const csv = meetings.buildCheckinCsv(m, store.users, lang);
        const fileName = `${m.date}_${m.title}_签到表.csv`.replace(/[\r\n"/\\<>:*?|]/g, '_');
        return sendText(res, 200, csv, 'text/csv; charset=utf-8', {
          'Content-Disposition': `attachment; filename="checkin-${m.id}.csv"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          'X-Content-Type-Options': 'nosniff'
        });
      }

      // PUT /api/meetings/:id/minutes （编辑/粘贴会议纪要正文）
      if (method === 'PUT' && parts.length === 4 && parts[3] === 'minutes') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMinutes(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const body = await readJsonBody(req);
        const content = String(body.content || '').slice(0, 100000);
        const now = Date.now();
        m.minutes.content = content;
        m.minutes.updatedAt = now;
        m.minutes.updatedById = authRes.user.id;
        m.minutes.updatedByName = authRes.user.name;
        m.updatedAt = now;
        recordAudit(authRes.user, 'minutes.update', m.id, m.title);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { minutes: m.minutes, meeting: sanitizeMeetingOut(m, authRes.user) });
      }

      // POST /api/meetings/:id/minutes/files （上传纪要附件，原始二进制流 + X-File-Name 头）
      if (method === 'POST' && parts.length === 5 && parts[3] === 'minutes' && parts[4] === 'files') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMinutes(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        let rawName = '';
        try {
          rawName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
        } catch (e) {
          rawName = String(req.headers['x-file-name'] || '');
        }
        if (!rawName) return send(res, 400, { error: 'X-File-Name header required' });
        const buffer = await readRawBody(req, uploads.MAX_FILE_SIZE);
        const saved = uploads.saveAttachment(UPLOADS_DIR, m.id, rawName, buffer, authRes.user);
        if (saved.error) return send(res, 400, { error: saved.error });
        m.minutes.attachments.unshift(saved.attachment);
        m.minutes.updatedAt = Date.now();
        m.minutes.updatedById = authRes.user.id;
        m.minutes.updatedByName = authRes.user.name;
        m.updatedAt = Date.now();
        recordAudit(authRes.user, 'minutes.file.upload', m.id, saved.attachment.originalName);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { attachment: saved.attachment, meeting: sanitizeMeetingOut(m, authRes.user) });
      }

      // GET /api/meetings/:id/minutes/files/:fileId （下载或安全预览纪要附件）
      if (method === 'GET' && parts.length === 6 && parts[3] === 'minutes' && parts[4] === 'files') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        const att = (m.minutes.attachments || []).find((a) => a.id === parts[5]);
        if (!att) return send(res, 404, { error: 'file not found' });
        const fp = uploads.resolveAttachmentPath(UPLOADS_DIR, m.id, att.storedName);
        if (!fs.existsSync(fp)) return send(res, 404, { error: 'file missing on disk' });
        const inline = url.searchParams.get('inline') === '1';
        const data = fs.readFileSync(fp);
        res.writeHead(200, {
          'Content-Type': att.mimeType || 'application/octet-stream',
          'Content-Length': data.length,
          'Content-Disposition': uploads.contentDisposition(att.originalName, inline),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=300'
        });
        res.end(data);
        return;
      }

      // DELETE /api/meetings/:id/minutes/files/:fileId
      if (method === 'DELETE' && parts.length === 6 && parts[3] === 'minutes' && parts[4] === 'files') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.canManageMinutes(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const idx = (m.minutes.attachments || []).findIndex((a) => a.id === parts[5]);
        if (idx < 0) return send(res, 404, { error: 'file not found' });
        const [removed] = m.minutes.attachments.splice(idx, 1);
        uploads.removeAttachmentFile(UPLOADS_DIR, m.id, removed.storedName);
        m.minutes.updatedAt = Date.now();
        m.minutes.updatedById = authRes.user.id;
        m.minutes.updatedByName = authRes.user.name;
        m.updatedAt = Date.now();
        recordAudit(authRes.user, 'minutes.file.delete', m.id, removed.originalName);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { ok: true, meeting: sanitizeMeetingOut(m, authRes.user) });
      }

      // POST /api/meetings/:id/feedback/reveal （仅唯一超管：匿名培训反馈合规追溯实名，写入审计日志）
      if (method === 'POST' && parts.length === 5 && parts[3] === 'feedback' && parts[4] === 'reveal') {
        const authRes = requireUser(req, 'superadmin');
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.isTrainingMeeting(m)) return send(res, 400, { error: 'not a training meeting' });
        m.feedback = meetings.normalizeFeedback(m.feedback);
        const identities = m.feedback.responses.map((r) => ({
          id: r.id,
          userId: r.userId,
          userName: r.userName,
          userNameEn: r.userNameEn || '',
          department: r.department || ''
        }));
        recordAudit(authRes.user, 'feedback.admin_reveal', m.id, `${m.title} (${identities.length}条)`);
        scheduleSave();
        broadcast('changed', {});
        return send(res, 200, { ok: true, identities });
      }

      // GET /api/meetings/:id/feedback/export.csv （导出培训反馈明细 CSV）
      if (method === 'GET' && parts.length === 5 && parts[3] === 'feedback' && parts[4] === 'export.csv') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        if (!meetings.isTrainingMeeting(m)) return send(res, 400, { error: 'not a training meeting' });
        if (!meetings.canManageFeedback(authRes.user, m)) return send(res, 403, { error: 'permission denied' });
        const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'zh';
        const wantReveal = url.searchParams.get('reveal') === '1' && isSuperAdminUser(authRes.user);
        if (wantReveal && m.feedbackAnonymous) {
          recordAudit(authRes.user, 'feedback.admin_reveal', m.id, `${m.title} (CSV导出实名)`);
          scheduleSave();
        }
        const csv = meetings.buildFeedbackCsv(m, store.users, lang, { includeIdentity: wantReveal });
        const fileName = `${m.date}_${m.title}_培训反馈.csv`.replace(/[\r\n"/\\<>:*?|]/g, '_');
        return sendText(res, 200, csv, 'text/csv; charset=utf-8', {
          'Content-Disposition': `attachment; filename="feedback-${m.id}.csv"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          'X-Content-Type-Options': 'nosniff'
        });
      }

      // POST /api/meetings/:id/notify （企业微信推送：签到提醒未到人员 / 纪要已上传 / 培训反馈邀请、催填与汇总）
      if (method === 'POST' && parts.length === 4 && parts[3] === 'notify') {
        const authRes = requireUser(req);
        if (authRes.error) return send(res, authRes.status, { error: authRes.error });
        const body = await readJsonBody(req);
        const validKinds = ['remind', 'minutes', 'feedback_invite', 'feedback_remind', 'feedback_summary'];
        const kind = validKinds.includes(body.kind) ? body.kind : 'remind';
        const isFeedbackKind = kind.startsWith('feedback_');
        if (isFeedbackKind && !meetings.isTrainingMeeting(m)) {
          return send(res, 400, { error: 'not a training meeting' });
        }
        const allowed = kind === 'minutes'
          ? meetings.canManageMinutes(authRes.user, m)
          : (isFeedbackKind ? meetings.canManageFeedback(authRes.user, m) : meetings.canManageMeeting(authRes.user, m));
        if (!allowed) return send(res, 403, { error: 'permission denied' });
        if (!wecom.isConfigured()) return send(res, 400, { error: 'wecom not configured' });
        const stats = meetings.computeMeetingStats(m, store.users);
        const base = getPublicBase(req);

        if (kind === 'feedback_summary') {
          const targetIds = meetings.collectTrainingOwnerWecomTargets(m, store.users);
          if (!targetIds.length) return send(res, 400, { error: 'no WeCom training owner to notify' });
          try {
            const resSum = await sendTrainingFeedbackSummary(m, {
              trigger: 'manual',
              baseUrl: base,
              actor: authRes.user,
              forceManual: true
            });
            return send(res, 200, { ok: true, sentCount: resSum.sentCount || 0, failedCount: resSum.failedCount || 0 });
          } catch (e) {
            return send(res, 502, { error: formatWecomApiError(e) });
          }
        }

        let targetIds = [];
        let delivery;
        let card;
        if (kind === 'feedback_invite' || kind === 'feedback_remind') {
          m.feedback = meetings.normalizeFeedback(m.feedback);
          targetIds = meetings.collectFeedbackInviteTargets(m, store.users, { excludeSubmitted: true });
          if (!targetIds.length) {
            return send(res, 400, { error: 'no unsubmitted WeCom attendees to notify' });
          }
          card = meetings.buildTrainingFeedbackInviteCard(m, {
            baseUrl: base,
            isRemind: kind === 'feedback_remind'
          });
          try {
            delivery = await wecom.sendTemplateCardMessage(targetIds, card);
          } catch (e) {
            return send(res, 502, { error: formatWecomApiError(e) });
          }
          const now = Date.now();
          if (!m.feedback.invitedAt) m.feedback.invitedAt = now;
          if (kind === 'feedback_invite') {
            m.feedback.inviteScheduleKey = meetings.meetingEndScheduleKey(m);
            feedbackInviteRetryState.delete(m.id);
          }
          m.updatedAt = now;
          recordAudit(authRes.user, `wecom.notify.${kind}`, m.id, `${m.title} (${deliveryLabel(delivery)})`);
          scheduleSave();
          broadcast('changed', {});
          return send(res, 200, { ok: true, sentCount: delivery.sentCount, failedCount: delivery.failedCount });
        }

        if (kind === 'remind') {
          targetIds = stats.absentUsers.map((u) => u.wecomUserId).filter(Boolean);
          if (!targetIds.length) return send(res, 400, { error: 'no un-checked-in WeCom members to remind' });
          card = meetings.buildCheckinRemindCard(m, { baseUrl: base });
        } else {
          if (!meetings.hasMinutes(m)) return send(res, 400, { error: 'please upload minutes first' });
          const memberIdSet = new Set([
            ...m.expectedUserIds,
            ...m.checkins.map((c) => c.userId).filter(Boolean)
          ]);
          targetIds = [...memberIdSet]
            .map((id) => store.users.find((u) => u.id === id))
            .map((u) => u && u.wecomUserId)
            .filter(Boolean);
          if (!targetIds.length) return send(res, 400, { error: 'no WeCom members to notify' });
          card = meetings.buildMinutesArchivedCard(m, { baseUrl: base });
        }

        try {
          delivery = await wecom.sendTemplateCardMessage(targetIds, card);
        } catch (e) {
          return send(res, 502, { error: formatWecomApiError(e) });
        }
        recordAudit(authRes.user, `wecom.notify.${kind}`, m.id, `${m.title} (${deliveryLabel(delivery)})`);
        scheduleSave();
        return send(res, 200, { ok: true, sentCount: delivery.sentCount, failedCount: delivery.failedCount });
      }
    }
  }

  // 8. 数据备份导出与恢复（仅唯一超管，防止普通管理员通过全量 JSON 绕过匿名培训反馈保护）
  if (parts[1] === 'export' && method === 'GET' && parts.length === 2) {
    const authRes = requireUser(req, 'superadmin');
    if (authRes.error) return send(res, authRes.status, { error: authRes.error });
    recordAudit(authRes.user, 'backup.export');
    scheduleSave();
    return send(res, 200, store);
  }

  if (parts[1] === 'import' && method === 'POST' && parts.length === 2) {
    const authRes = requireUser(req, 'superadmin');
    if (authRes.error) return send(res, authRes.status, { error: authRes.error });
    const body = await readJsonBody(req, 10 * 1024 * 1024);
    if (!Array.isArray(body.users) || !Array.isArray(body.meetings)) {
      return send(res, 400, { error: 'invalid backup' });
    }
    const imported = meetings.normalizeStore(body);
    if (users.findDuplicateWecomUserId(imported.users)) {
      return send(res, 400, { error: 'duplicate wecom user id in backup' });
    }
    try { createBackup('before-import'); } catch (e) { /* 继续 */ }
    store = imported;
    ensurePasswordHashes();
    recordAudit(authRes.user, 'backup.import');
    await flushSave();
    broadcast('changed', {});
    return send(res, 200, { ok: true });
  }

  // 9. 系统设置（仅管理员）
  if (parts[1] === 'settings' && method === 'PATCH' && parts.length === 2) {
    const authRes = requireUser(req, 'admin');
    if (authRes.error) return send(res, authRes.status, { error: authRes.error });
    const body = await readJsonBody(req);
    if (typeof body.defaultCheckinValidMinutes === 'number') {
      store.meta.defaultCheckinValidMinutes = Math.max(
        meetings.MIN_CHECKIN_VALID_MINUTES,
        Math.min(meetings.MAX_CHECKIN_VALID_MINUTES, Math.round(body.defaultCheckinValidMinutes))
      );
    }
    if (typeof body.defaultLateGraceMinutes === 'number') {
      store.meta.defaultLateGraceMinutes = Math.max(0, Math.min(180, Math.round(body.defaultLateGraceMinutes)));
    }
    if (typeof body.wecomAutoSyncMinutes === 'number') {
      store.meta.wecomAutoSyncMinutes = Math.max(0, Math.min(1440, Math.round(body.wecomAutoSyncMinutes)));
    }
    if (typeof body.theme === 'string' && meetings.THEMES.includes(body.theme.trim())) {
      store.meta.theme = body.theme.trim();
    }
    recordAudit(authRes.user, 'settings.update', '', `theme=${currentThemeId()}`);
    scheduleSave();
    broadcast('changed', {});
    return send(res, 200, { meta: store.meta });
  }

  return send(res, 404, { error: 'not found' });
}

/* ------------------------------ HTTP 服务启动 ------------------------------ */

function getLANIPs() {
  const list = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) list.push(info.address);
    }
  }
  return list;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p === '/healthz' && req.method === 'GET') {
    return send(res, 200, { ok: true, uptimeSeconds: Math.floor(process.uptime()) });
  }
  try {
    if (p.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, p);
    }
  } catch (e) {
    if (e && e.statusCode) {
      return send(res, e.statusCode, { error: e.message || 'bad request' });
    }
    reportRuntimeError('http.request', e);
    if (!res.headersSent) send(res, 500, { error: 'server error' });
  }
});

loadConfig();

let fatalHandling = false;
function handleFatalRuntimeError(scope, error) {
  if (fatalHandling) return;
  fatalHandling = true;
  reportRuntimeError(scope, error).finally(() => process.exit(1));
  setTimeout(() => process.exit(1), 1500).unref();
}
process.on('uncaughtException', (error) => handleFatalRuntimeError('process.uncaughtException', error));
process.on('unhandledRejection', (error) => handleFatalRuntimeError('process.unhandledRejection', error));
server.on('error', (error) => handleFatalRuntimeError('server.error', error));

server.listen(PORT, () => {
  loadData();
  ensurePasswordHashes();
  cacheStatic();
  maybeBackup();
  const timer = setInterval(() => {
    try {
      auth.cleanupSessions();
      cleanupOauthStates();
      maybeRunAutoWecomSync();
    } catch (e) { reportRuntimeError('cleanup.scheduler', e); }
  }, 60000);
  timer.unref();
  const remindTimer = setInterval(() => {
    runPreStartReminders().catch((e) => reportRuntimeError('wecom.prestart_scheduler', e));
    runTrainingFeedbackAutomation().catch((e) => reportRuntimeError('wecom.feedback_scheduler', e));
  }, PRE_START_CHECK_INTERVAL_MS);
  remindTimer.unref();
  if (wecom.isConfigured()) {
    const bootSync = setTimeout(() => { maybeRunAutoWecomSync(); }, 8000);
    bootSync.unref();
    const bootRemind = setTimeout(() => {
      runPreStartReminders().catch((e) => reportRuntimeError('wecom.prestart_boot', e));
      runTrainingFeedbackAutomation().catch((e) => reportRuntimeError('wecom.feedback_boot', e));
    }, Math.min(3000, PRE_START_CHECK_INTERVAL_MS));
    bootRemind.unref();
  }
  console.log('==============================================');
  console.log('  企业微信会议签到台 MeetingSign 已启动');
  console.log('  本机访问:   http://localhost:' + PORT);
  for (const ip of getLANIPs()) {
    console.log('  局域网访问: http://' + ip + ':' + PORT);
  }
  console.log('  数据文件:   ' + DATA_FILE);
  console.log('  纪要附件:   ' + UPLOADS_DIR);
  console.log('  自动备份:   ' + BACKUP_DIR);
  console.log('  账号登录:   用户名=成员姓名，初始密码=' + defaultPassword());
  console.log('  企业微信:   ' + (wecom.isConfigured() ? '已启用' : '未配置（config.json）'));
  console.log('==============================================');
});
