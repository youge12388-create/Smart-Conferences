/* ============================================================
   会议签到核心领域模块（纯函数，无 IO，易单测）
   - 会议输入校验与数据结构规整（v3）
   - 权限判定（全员建会；管理员/发起人/指定纪要人可管本场）
   - 动态防代签二维码令牌生成与宽限校验 / 固定码校验
   - 准时/迟到状态判定、扫码签到、人工补签与外部嘉宾登记
   - 会议与全局签到/纪要统计、防注入 CSV 导出
   ============================================================ */
'use strict';

const crypto = require('crypto');
const audit = require('./audit');

const STORE_VERSION = 3;
const DEFAULT_QR_REFRESH_SECONDS = 60;
const MIN_QR_REFRESH_SECONDS = 30;
const MAX_QR_REFRESH_SECONDS = 300;
const DEFAULT_LATE_GRACE_MINUTES = 10;
const DEFAULT_REMIND_BEFORE_MINUTES = 5;
const MAX_REMIND_BEFORE_MINUTES = 120;
const CHECKIN_STATUSES = ['pending', 'open', 'closed'];
const QR_MODES = ['dynamic', 'static'];
const RECORD_STATUSES = ['ontime', 'late', 'manual', 'leave'];
const THEMES = ['warm-pine', 'jade-emerald', 'alabaster-iris', 'ivory-violet'];
const DEFAULT_THEME = 'warm-pine';

function normalizeTheme(theme) {
  const s = String(theme || '').trim();
  return THEMES.includes(s) ? s : DEFAULT_THEME;
}

function generateSecret() {
  return crypto.randomBytes(16).toString('hex');
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseBeijingDateTime(dateStr, timeStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') || !/^\d{2}:\d{2}$/.test(timeStr || '')) {
    return null;
  }
  const ms = Date.parse(`${dateStr}T${timeStr}:00+08:00`);
  return Number.isFinite(ms) ? ms : null;
}

function cleanIdArray(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const id = String(item || '').trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function cleanMeetingInput(body, { existing = null } = {}) {
  const b = body || {};
  const title = String(b.title || '').trim().slice(0, 120);
  const date = String(b.date || '').trim();
  const startTime = String(b.startTime || '').trim();
  const endTime = String(b.endTime || '').trim();
  const location = String(b.location || '').trim().slice(0, 100);
  const hostName = String(b.hostName || '').trim().slice(0, 60);
  const agenda = String(b.agenda || '').trim().slice(0, 2000);
  const expectedUserIds = cleanIdArray(b.expectedUserIds);
  const recorderIds = cleanIdArray(b.recorderIds);
  const allowWalkIn = b.allowWalkIn === undefined
    ? (existing ? existing.allowWalkIn !== false : true)
    : !!b.allowWalkIn;
  const qrMode = b.qrMode === 'static' ? 'static' : 'dynamic';
  const qrRefreshSeconds = clampInt(
    b.qrRefreshSeconds,
    MIN_QR_REFRESH_SECONDS,
    MAX_QR_REFRESH_SECONDS,
    existing ? existing.qrRefreshSeconds : DEFAULT_QR_REFRESH_SECONDS
  );
  const lateGraceMinutes = clampInt(
    b.lateGraceMinutes,
    0,
    180,
    existing ? existing.lateGraceMinutes : DEFAULT_LATE_GRACE_MINUTES
  );
  const existingRemind = existing
    ? clampInt(existing.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, 0)
    : DEFAULT_REMIND_BEFORE_MINUTES;
  let remindBeforeMinutes = existingRemind;
  if (b.remindBeforeMinutes === true) {
    remindBeforeMinutes = DEFAULT_REMIND_BEFORE_MINUTES;
  } else if (b.remindBeforeMinutes === false) {
    remindBeforeMinutes = 0;
  } else if (b.remindBeforeMinutes !== undefined && b.remindBeforeMinutes !== null && b.remindBeforeMinutes !== '') {
    remindBeforeMinutes = clampInt(b.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, existingRemind);
  }
  const checkinStatus = CHECKIN_STATUSES.includes(b.checkinStatus)
    ? b.checkinStatus
    : (existing ? existing.checkinStatus : 'open');

  if (!title) return { error: 'title required' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'date required' };
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return { error: 'time required' };
  if (startTime >= endTime) return { error: 'end time must be after start time' };

  return {
    meeting: {
      title,
      date,
      startTime,
      endTime,
      location,
      hostName,
      agenda,
      expectedUserIds,
      recorderIds,
      allowWalkIn,
      qrMode,
      qrRefreshSeconds,
      lateGraceMinutes,
      remindBeforeMinutes,
      checkinStatus
    }
  };
}

// 管理员、会议发起人有权管理该场会议（编辑/删除会议、开关签到、开签到码、补签、推送签到提醒）
function canManageMeeting(user, meeting) {
  if (!user || !meeting) return false;
  if (user.role === 'admin') return true;
  if (meeting.organizerId && meeting.organizerId === user.id) return true;
  return false;
}

// 管理员、会议发起人、指定纪要负责人有权管理会议纪要（编辑正文、上传/删除附件、推送纪要归档通知）
function canManageMinutes(user, meeting) {
  if (canManageMeeting(user, meeting)) return true;
  if (!user || !meeting) return false;
  if (Array.isArray(meeting.recorderIds) && meeting.recorderIds.includes(user.id)) return true;
  return false;
}

function signSlot(secret, meetingId, tag) {
  return crypto
    .createHmac('sha256', String(secret || ''))
    .update(`${meetingId}|${tag}`)
    .digest('hex')
    .slice(0, 12);
}

// 生成当前签到令牌
// dynamic: d.<slot>.<sig>   static: s.<sig>
function createCheckinToken(meeting, nowMs = Date.now()) {
  const refreshSec = clampInt(meeting.qrRefreshSeconds, MIN_QR_REFRESH_SECONDS, MAX_QR_REFRESH_SECONDS, DEFAULT_QR_REFRESH_SECONDS);
  if (meeting.qrMode === 'static') {
    const sig = signSlot(meeting.qrSecret, meeting.id, 'static');
    return {
      token: `s.${sig}`,
      mode: 'static',
      refreshSeconds: 0,
      expiresAt: 0,
      remainingSeconds: 0
    };
  }
  const slotMs = refreshSec * 1000;
  const slot = Math.floor(nowMs / slotMs);
  const sig = signSlot(meeting.qrSecret, meeting.id, `d:${slot}`);
  const expiresAt = (slot + 1) * slotMs;
  return {
    token: `d.${slot}.${sig}`,
    mode: 'dynamic',
    refreshSeconds: refreshSec,
    expiresAt,
    remainingSeconds: Math.max(1, Math.ceil((expiresAt - nowMs) / 1000))
  };
}

// 校验签到令牌：动态码允许当前时间片和上一个时间片（宽限一轮，避免临界点扫码授权回来被误拒）
function verifyCheckinToken(meeting, token, nowMs = Date.now()) {
  const raw = String(token || '').trim();
  if (!raw) return { ok: false, reason: 'missing_token' };

  if (meeting.qrMode === 'static') {
    const expected = `s.${signSlot(meeting.qrSecret, meeting.id, 'static')}`;
    const a = Buffer.from(raw);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return { ok: true };
    return { ok: false, reason: 'invalid_token' };
  }

  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'd') return { ok: false, reason: 'invalid_token' };
  const slot = Number(parts[1]);
  const sig = parts[2];
  if (!Number.isInteger(slot) || !/^[a-f0-9]{12}$/.test(sig)) {
    return { ok: false, reason: 'invalid_token' };
  }
  const refreshSec = clampInt(meeting.qrRefreshSeconds, MIN_QR_REFRESH_SECONDS, MAX_QR_REFRESH_SECONDS, DEFAULT_QR_REFRESH_SECONDS);
  const currentSlot = Math.floor(nowMs / (refreshSec * 1000));
  if (slot < currentSlot - 1 || slot > currentSlot + 1) {
    return { ok: false, reason: 'expired_token' };
  }
  const expected = signSlot(meeting.qrSecret, meeting.id, `d:${slot}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return { ok: true };
  return { ok: false, reason: 'invalid_token' };
}

// 判定本次扫码是准时还是迟到
function resolveCheckinStatus(meeting, nowMs = Date.now()) {
  const startMs = parseBeijingDateTime(meeting.date, meeting.startTime);
  if (!startMs) return 'ontime';
  const graceMs = clampInt(meeting.lateGraceMinutes, 0, 180, DEFAULT_LATE_GRACE_MINUTES) * 60 * 1000;
  return nowMs > startMs + graceMs ? 'late' : 'ontime';
}

function hasMinutes(meeting) {
  const min = meeting && meeting.minutes;
  if (!min) return false;
  return Boolean(String(min.content || '').trim()) || (Array.isArray(min.attachments) && min.attachments.length > 0);
}

function escapeCardText(value) {
  return String(value || '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
}

function meetingScheduleKey(meeting) {
  if (!meeting || !meeting.date || !meeting.startTime) return '';
  return `${String(meeting.date).trim()} ${String(meeting.startTime).trim()}`;
}

// 收集需要通过企业微信通知的会议相关人员（应到人员 + 指定纪要负责人，仅保留在职且绑定企微 ID）
function collectMeetingNotifyTargets(meeting, users = [], { excludeCheckedOrLeave = false } = {}) {
  if (!meeting) return [];
  const relatedIds = cleanIdArray([
    ...(Array.isArray(meeting.expectedUserIds) ? meeting.expectedUserIds : []),
    ...(Array.isArray(meeting.recorderIds) ? meeting.recorderIds : [])
  ]);
  if (!relatedIds.length) return [];

  const excludedUserIds = new Set();
  if (excludeCheckedOrLeave) {
    for (const r of (Array.isArray(meeting.checkins) ? meeting.checkins : [])) {
      if (r && r.userId) excludedUserIds.add(String(r.userId));
    }
  }

  const userMap = new Map((users || []).map((u) => [u.id, u]));
  const wecomIds = [];
  const seen = new Set();
  for (const id of relatedIds) {
    if (excludedUserIds.has(id)) continue;
    const u = userMap.get(id);
    if (!u || u.active === false) continue;
    const wid = String(u.wecomUserId || '').trim();
    if (wid && !seen.has(wid)) {
      seen.add(wid);
      wecomIds.push(wid);
    }
  }
  return wecomIds;
}

// 判断会议是否进入会前自动提醒窗口（例如开会前 5 分钟内且尚未开始、未截止、本时间档尚未提醒）
function getPreStartReminderDueInfo(meeting, nowMs = Date.now()) {
  if (!meeting || meeting.checkinStatus === 'closed') return null;
  const remindMinutes = clampInt(meeting.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, 0);
  if (remindMinutes <= 0) return null;
  const startMs = parseBeijingDateTime(meeting.date, meeting.startTime);
  if (!startMs) return null;
  const scheduleKey = meetingScheduleKey(meeting);
  if (Number(meeting.preStartRemindedAt) > 0 && String(meeting.preStartReminderKey || '').trim() === scheduleKey) {
    return null;
  }
  const triggerAt = startMs - remindMinutes * 60 * 1000;
  if (nowMs < triggerAt || nowMs >= startMs) return null;
  const remainMinutes = Math.max(1, Math.min(remindMinutes, Math.round((startMs - nowMs) / 60000)));
  return { scheduleKey, startMs, triggerAt, remindMinutes, remainMinutes };
}

function buildMeetingInviteCard(meeting, { baseUrl = '', organizerName = '', nowMs = Date.now() } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const lines = [
    `<div class="gray">${escapeCardText(meeting.date)} ${escapeCardText(meeting.startTime)}-${escapeCardText(meeting.endTime)}${meeting.location ? ' · ' + escapeCardText(meeting.location) : ''}</div>`
  ];
  const org = String(organizerName || '').trim();
  const host = String(meeting.hostName || '').trim();
  const people = [];
  if (org) people.push(`发起人：${escapeCardText(org)}`);
  if (host && host !== org) people.push(`主持人：${escapeCardText(host)}`);
  if (people.length) {
    lines.push(`<div class="gray">${people.join(' · ')}</div>`);
  }

  const startMs = parseBeijingDateTime(meeting.date, meeting.startTime);
  const windowMin = Math.max(DEFAULT_REMIND_BEFORE_MINUTES, clampInt(meeting.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, 0));
  const isImminent = Boolean(startMs && nowMs < startMs && (startMs - nowMs) <= windowMin * 60 * 1000);
  const agendaPreview = String(meeting.agenda || '').replace(/\s+/g, ' ').trim().slice(0, 70);

  if (isImminent) {
    const remainMin = Math.max(1, Math.round((startMs - nowMs) / 60000));
    lines.push(`<div class="highlight">会议将于 ${remainMin} 分钟后开始，请尽快到场扫码签到。</div>`);
    if (agendaPreview) {
      lines.push(`<div class="normal">议程：${escapeCardText(agendaPreview)}</div>`);
    }
  } else {
    const body = `${agendaPreview ? `议程：${escapeCardText(agendaPreview)}<br>` : ''}请准时参会，到场后扫描会场大屏二维码完成签到。`;
    lines.push(`<div class="normal">${body}</div>`);
  }

  return {
    title: `新会议通知：${meeting.title}`,
    description: lines.join(''),
    url: `${base}/?meeting=${encodeURIComponent(meeting.id)}`,
    buttonText: '查看详情'
  };
}

function buildPreStartReminderCard(meeting, { baseUrl = '', remainMinutes = DEFAULT_REMIND_BEFORE_MINUTES } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const min = Math.max(1, Math.round(Number(remainMinutes) || DEFAULT_REMIND_BEFORE_MINUTES));
  return {
    title: `会议即将开始：${meeting.title}`,
    description: `<div class="gray">${escapeCardText(meeting.date)} ${escapeCardText(meeting.startTime)}-${escapeCardText(meeting.endTime)}${meeting.location ? ' · ' + escapeCardText(meeting.location) : ''}</div><div class="highlight">距离会议开始还有 ${min} 分钟</div><div class="normal">您尚未完成本场会议签到，请提前前往会场扫描大屏二维码签到。</div>`,
    url: `${base}/?meeting=${encodeURIComponent(meeting.id)}`,
    buttonText: '查看会议'
  };
}

// 计算单场会议出勤统计与未到名单
function computeMeetingStats(meeting, users = []) {
  const userMap = new Map((users || []).map((u) => [u.id, u]));
  const expectedIds = Array.isArray(meeting.expectedUserIds) ? meeting.expectedUserIds : [];
  const expectedSet = new Set(expectedIds);
  const checkins = Array.isArray(meeting.checkins) ? meeting.checkins : [];

  const checkedExpectedIds = new Set();
  const leaveExpectedIds = new Set();
  let ontimeCount = 0;
  let lateCount = 0;
  let manualCount = 0;
  let leaveCount = 0;
  let walkInCount = 0;
  let guestCount = 0;
  let presentCount = 0;

  for (const r of checkins) {
    if (r.status === 'leave') {
      leaveCount += 1;
      if (r.userId && expectedSet.has(r.userId)) leaveExpectedIds.add(r.userId);
      continue;
    }
    presentCount += 1;
    if (r.status === 'ontime') ontimeCount += 1;
    else if (r.status === 'late') lateCount += 1;
    else if (r.status === 'manual') manualCount += 1;

    if (r.kind === 'guest' || !r.userId) {
      guestCount += 1;
    } else if (expectedSet.has(r.userId)) {
      checkedExpectedIds.add(r.userId);
    } else {
      walkInCount += 1;
    }
  }

  const absentUserIds = expectedIds.filter((id) => !checkedExpectedIds.has(id) && !leaveExpectedIds.has(id));
  const absentUsers = absentUserIds.map((id) => {
    const u = userMap.get(id);
    return u ? { id: u.id, name: u.name, nameEn: u.nameEn || '', department: u.department || '', wecomUserId: u.wecomUserId || '' } : { id, name: id, nameEn: '', department: '', wecomUserId: '' };
  });

  const expectedCount = expectedIds.length;
  const expectedPresentCount = checkedExpectedIds.size;
  const attendanceRate = expectedCount > 0 ? Math.round((expectedPresentCount / expectedCount) * 100) : null;
  const ontimeBase = ontimeCount + lateCount;
  const ontimeRate = ontimeBase > 0 ? Math.round((ontimeCount / ontimeBase) * 100) : null;

  return {
    expectedCount,
    expectedPresentCount,
    presentCount,
    ontimeCount,
    lateCount,
    manualCount,
    leaveCount,
    walkInCount,
    guestCount,
    absentCount: absentUserIds.length,
    absentUserIds,
    absentUsers,
    attendanceRate,
    ontimeRate,
    minutesUploaded: hasMinutes(meeting),
    attachmentCount: (meeting.minutes && Array.isArray(meeting.minutes.attachments)) ? meeting.minutes.attachments.length : 0
  };
}

// 脱敏输出会议给前端：非管理者不返回 qrSecret
function sanitizeMeeting(meeting, user, users = []) {
  const manageable = canManageMeeting(user, meeting);
  const minutesManageable = canManageMinutes(user, meeting);
  const { qrSecret, ...rest } = meeting;
  const stats = computeMeetingStats(meeting, users);
  const myRecord = user ? (meeting.checkins || []).find((c) => c.userId === user.id) || null : null;
  return {
    ...rest,
    canManage: manageable,
    canManageMinutes: minutesManageable,
    myCheckin: myRecord,
    stats
  };
}

// 脱敏输出用户给前端：绝对不暴露 passwordHash
function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...rest } = user;
  return rest;
}

function escapeCsvCell(val) {
  let s = String(val == null ? '' : val);
  // 防止 Excel 公式注入
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function formatBeijingTime(ms) {
  if (!ms) return '';
  const d = new Date(ms + 8 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function buildCheckinCsv(meeting, users = [], lang = 'zh') {
  const isEn = lang === 'en';
  const stats = computeMeetingStats(meeting, users);
  const kindLabel = {
    expected: isEn ? 'Expected' : '应到成员',
    walkin: isEn ? 'Walk-in' : '临时参会',
    guest: isEn ? 'External Guest' : '外部人员'
  };
  const statusLabel = {
    ontime: isEn ? 'On Time' : '准时',
    late: isEn ? 'Late' : '迟到',
    manual: isEn ? 'Manual' : '人工补签',
    leave: isEn ? 'On Leave' : '请假',
    absent: isEn ? 'Absent' : '未到'
  };
  const methodLabel = {
    qr: isEn ? 'QR Scan' : '企微扫码',
    manual: isEn ? 'Manual' : '人工登记'
  };

  const headers = isEn
    ? ['Meeting', 'Date', 'Name', 'English Name', 'WeCom ID', 'Department/Org', 'Type', 'Status', 'Method', 'Check-in Time (UTC+8)', 'Operator', 'Note']
    : ['会议名称', '会议日期', '姓名', '英文名', '企业微信ID', '部门/单位', '参会类型', '签到状态', '签到方式', '签到时间(北京时间)', '登记人', '备注'];

  const rows = [headers];
  for (const r of (meeting.checkins || [])) {
    rows.push([
      meeting.title,
      `${meeting.date} ${meeting.startTime}-${meeting.endTime}`,
      r.name,
      r.nameEn || '',
      r.wecomUserId || '',
      r.department || '',
      kindLabel[r.kind] || r.kind,
      statusLabel[r.status] || r.status,
      methodLabel[r.method] || r.method,
      formatBeijingTime(r.checkedAt),
      r.operatorName || '',
      r.note || ''
    ]);
  }
  for (const abs of stats.absentUsers) {
    rows.push([
      meeting.title,
      `${meeting.date} ${meeting.startTime}-${meeting.endTime}`,
      abs.name,
      abs.nameEn || '',
      abs.wecomUserId || '',
      abs.department || '',
      kindLabel.expected,
      statusLabel.absent,
      '',
      '',
      '',
      ''
    ]);
  }
  return '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

function normalizeCheckinRecord(r) {
  if (!r || typeof r !== 'object') return null;
  const name = String(r.name || '').trim();
  if (!name) return null;
  return {
    id: String(r.id || ''),
    userId: String(r.userId || ''),
    wecomUserId: String(r.wecomUserId || ''),
    name,
    nameEn: String(r.nameEn || ''),
    department: String(r.department || ''),
    kind: (r.kind === 'walkin' || r.kind === 'guest') ? r.kind : 'expected',
    status: RECORD_STATUSES.includes(r.status) ? r.status : 'ontime',
    method: r.method === 'manual' ? 'manual' : 'qr',
    checkedAt: Number(r.checkedAt) || Date.now(),
    operatorId: String(r.operatorId || ''),
    operatorName: String(r.operatorName || ''),
    note: String(r.note || '').slice(0, 200)
  };
}

function normalizeMinutes(min) {
  const raw = (min && typeof min === 'object') ? min : {};
  const attachments = Array.isArray(raw.attachments)
    ? raw.attachments
      .filter((a) => a && typeof a === 'object' && a.id && a.storedName && a.originalName)
      .map((a) => ({
        id: String(a.id),
        originalName: String(a.originalName),
        storedName: String(a.storedName),
        mimeType: String(a.mimeType || 'application/octet-stream'),
        size: Number(a.size) || 0,
        uploadedAt: Number(a.uploadedAt) || Date.now(),
        uploadedById: String(a.uploadedById || ''),
        uploadedByName: String(a.uploadedByName || '')
      }))
    : [];
  return {
    content: String(raw.content || ''),
    updatedAt: Number(raw.updatedAt) || 0,
    updatedById: String(raw.updatedById || ''),
    updatedByName: String(raw.updatedByName || ''),
    attachments
  };
}

function normalizeStore(raw) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  const users = Array.isArray(s.users) ? s.users : [];
  const normalizedUsers = users
    .filter((u) => u && typeof u === 'object' && u.id && u.name)
    .map((u) => ({
      id: String(u.id),
      name: String(u.name).trim(),
      nameEn: String(u.nameEn || '').trim(),
      department: String(u.department || '').trim(),
      wecomUserId: typeof u.wecomUserId === 'string' ? u.wecomUserId.trim() : '',
      role: u.role === 'admin' ? 'admin' : 'member',
      active: typeof u.active === 'boolean' ? u.active : true,
      departed: Boolean(u.departed),
      departedAt: Number(u.departedAt) || 0,
      passwordHash: (u.passwordHash && typeof u.passwordHash.salt === 'string' && typeof u.passwordHash.hash === 'string')
        ? u.passwordHash
        : null,
      createdAt: Number(u.createdAt) || Date.now()
    }));

  // 仅保留符合 v3 签到结构的会议；如从旧版 v2 排班数据升级，保留 users 但丢弃无签到结构的旧排班条目
  const rawMeetings = Array.isArray(s.meetings) ? s.meetings : [];
  const normalizedMeetings = rawMeetings
    .filter((m) => m && typeof m === 'object' && m.id && m.title && m.date && (m.startTime || m.checkinStatus || m.qrSecret))
    .map((m) => ({
      id: String(m.id),
      title: String(m.title).trim(),
      date: String(m.date).trim(),
      startTime: String(m.startTime || '09:00').trim(),
      endTime: String(m.endTime || '10:00').trim(),
      location: String(m.location || '').trim(),
      hostName: String(m.hostName || '').trim(),
      agenda: String(m.agenda || '').trim(),
      organizerId: String(m.organizerId || ''),
      recorderIds: cleanIdArray(m.recorderIds),
      expectedUserIds: cleanIdArray(m.expectedUserIds),
      allowWalkIn: m.allowWalkIn !== false,
      qrMode: QR_MODES.includes(m.qrMode) ? m.qrMode : 'dynamic',
      qrRefreshSeconds: clampInt(m.qrRefreshSeconds, MIN_QR_REFRESH_SECONDS, MAX_QR_REFRESH_SECONDS, DEFAULT_QR_REFRESH_SECONDS),
      qrSecret: typeof m.qrSecret === 'string' && m.qrSecret.length >= 16 ? m.qrSecret : generateSecret(),
      lateGraceMinutes: clampInt(m.lateGraceMinutes, 0, 180, DEFAULT_LATE_GRACE_MINUTES),
      remindBeforeMinutes: m.remindBeforeMinutes === undefined
        ? 0
        : clampInt(m.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, 0),
      preStartRemindedAt: Number(m.preStartRemindedAt) || 0,
      preStartReminderKey: String(m.preStartReminderKey || '').trim(),
      checkinStatus: CHECKIN_STATUSES.includes(m.checkinStatus) ? m.checkinStatus : 'open',
      checkins: Array.isArray(m.checkins) ? m.checkins.map(normalizeCheckinRecord).filter(Boolean) : [],
      minutes: normalizeMinutes(m.minutes),
      createdAt: Number(m.createdAt) || Date.now(),
      updatedAt: Number(m.updatedAt) || Date.now()
    }));

  const meta = (s.meta && typeof s.meta === 'object') ? s.meta : {};
  const rawSync = (meta.lastWecomSyncSummary && typeof meta.lastWecomSyncSummary === 'object')
    ? meta.lastWecomSyncSummary
    : null;
  return {
    version: STORE_VERSION,
    users: normalizedUsers,
    meetings: normalizedMeetings,
    meta: {
      theme: normalizeTheme(meta.theme),
      defaultQrMode: meta.defaultQrMode === 'static' ? 'static' : 'dynamic',
      defaultQrRefreshSeconds: clampInt(meta.defaultQrRefreshSeconds, MIN_QR_REFRESH_SECONDS, MAX_QR_REFRESH_SECONDS, DEFAULT_QR_REFRESH_SECONDS),
      defaultLateGraceMinutes: clampInt(meta.defaultLateGraceMinutes, 0, 180, DEFAULT_LATE_GRACE_MINUTES),
      wecomAutoSyncMinutes: clampInt(meta.wecomAutoSyncMinutes, 0, 1440, 15),
      lastWecomSyncAt: Number(meta.lastWecomSyncAt) || 0,
      lastWecomSyncSummary: rawSync ? {
        added: Number(rawSync.added) || 0,
        updated: Number(rawSync.updated) || 0,
        departed: Number(rawSync.departed) || 0,
        reactivated: Number(rawSync.reactivated) || 0,
        activeWecomCount: Number(rawSync.activeWecomCount) || 0,
        filteredInactiveCount: Number(rawSync.filteredInactiveCount) || 0,
        error: String(rawSync.error || '').slice(0, 200)
      } : null,
      createdAt: Number(meta.createdAt) || Date.now()
    },
    auditLogs: audit.normalizeAuditLogs(s.auditLogs)
  };
}

module.exports = {
  STORE_VERSION,
  DEFAULT_QR_REFRESH_SECONDS,
  DEFAULT_LATE_GRACE_MINUTES,
  DEFAULT_REMIND_BEFORE_MINUTES,
  MAX_REMIND_BEFORE_MINUTES,
  CHECKIN_STATUSES,
  QR_MODES,
  THEMES,
  DEFAULT_THEME,
  normalizeTheme,
  RECORD_STATUSES,
  generateSecret,
  parseBeijingDateTime,
  cleanMeetingInput,
  canManageMeeting,
  canManageMinutes,
  createCheckinToken,
  verifyCheckinToken,
  resolveCheckinStatus,
  hasMinutes,
  escapeCardText,
  meetingScheduleKey,
  collectMeetingNotifyTargets,
  getPreStartReminderDueInfo,
  buildMeetingInviteCard,
  buildPreStartReminderCard,
  computeMeetingStats,
  sanitizeMeeting,
  sanitizeUser,
  buildCheckinCsv,
  normalizeStore
};
