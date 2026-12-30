/* ============================================================
   会议签到核心领域模块（纯函数，无 IO，易单测）
   - 会议输入校验与数据结构规整（v3）
   - 权限判定（全员建会；管理员/发起人可管本场，指定纪要人可管纪要）
   - 限时有效二维码令牌 + 4 位随机数字验证码同周期签发与校验（默认 15 分钟）
   - 准时/迟到状态判定、扫码/输码签到、发起人自动签到、人工补签与外部嘉宾登记
   - 中英双语企业微信模板卡片构造、出勤/反馈统计、防注入 CSV 导出
   ============================================================ */
'use strict';

const crypto = require('crypto');
const audit = require('./audit');

const STORE_VERSION = 3;
const DEFAULT_CHECKIN_VALID_MINUTES = 15;
const MIN_CHECKIN_VALID_MINUTES = 5;
const MAX_CHECKIN_VALID_MINUTES = 120;
const CODE_MAX_ATTEMPTS = 5;
const CODE_LOCK_MS = 3 * 60 * 1000;
const DEFAULT_LATE_GRACE_MINUTES = 10;
const DEFAULT_REMIND_BEFORE_MINUTES = 5;
const MAX_REMIND_BEFORE_MINUTES = 120;
const CHECKIN_STATUSES = ['pending', 'open', 'closed'];
const MEETING_TYPES = ['regular', 'training'];
const RECORD_STATUSES = ['ontime', 'late', 'manual', 'leave'];
const CHECKIN_METHODS = ['qr', 'code', 'manual', 'auto'];
const THEMES = ['warm-pine', 'jade-emerald', 'alabaster-iris', 'ivory-violet'];
const DEFAULT_THEME = 'warm-pine';
const DEFAULT_FEEDBACK_SUMMARY_DELAY_MS = 24 * 60 * 60 * 1000;
const FEEDBACK_INVITE_WINDOW_MS = 24 * 60 * 60 * 1000;

function normalizeTheme(theme) {
  const s = String(theme || '').trim();
  return THEMES.includes(s) ? s : DEFAULT_THEME;
}

function generateSecret() {
  return crypto.randomBytes(16).toString('hex');
}

function generateCheckinCode(previousCode = '') {
  const prev = String(previousCode || '').trim();
  for (let i = 0; i < 6; i += 1) {
    const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    if (!prev || code !== prev) return code;
  }
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

function normalizeCheckinCode(code) {
  const s = String(code == null ? '' : code).replace(/\s+/g, '');
  return /^\d{4}$/.test(s) ? s : '';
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

function cleanMeetingInput(body, { existing = null, defaultCheckinValidMinutes = DEFAULT_CHECKIN_VALID_MINUTES } = {}) {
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
  const meetingType = MEETING_TYPES.includes(b.meetingType)
    ? b.meetingType
    : (existing && MEETING_TYPES.includes(existing.meetingType) ? existing.meetingType : 'regular');
  const trainingOwnerIds = meetingType === 'training'
    ? (b.trainingOwnerIds !== undefined
      ? cleanIdArray(b.trainingOwnerIds)
      : (existing ? cleanIdArray(existing.trainingOwnerIds) : []))
    : [];
  const feedbackAnonymous = meetingType === 'training'
    ? (b.feedbackAnonymous === undefined
      ? Boolean(existing && existing.feedbackAnonymous)
      : !!b.feedbackAnonymous)
    : false;
  const allowWalkIn = b.allowWalkIn === undefined
    ? (existing ? existing.allowWalkIn !== false : true)
    : !!b.allowWalkIn;
  const fallbackValidMinutes = existing
    ? clampInt(existing.checkinValidMinutes, MIN_CHECKIN_VALID_MINUTES, MAX_CHECKIN_VALID_MINUTES, DEFAULT_CHECKIN_VALID_MINUTES)
    : clampInt(defaultCheckinValidMinutes, MIN_CHECKIN_VALID_MINUTES, MAX_CHECKIN_VALID_MINUTES, DEFAULT_CHECKIN_VALID_MINUTES);
  const checkinValidMinutes = clampInt(
    b.checkinValidMinutes,
    MIN_CHECKIN_VALID_MINUTES,
    MAX_CHECKIN_VALID_MINUTES,
    fallbackValidMinutes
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
    : (existing ? existing.checkinStatus : 'pending');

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
      meetingType,
      trainingOwnerIds,
      feedbackAnonymous,
      allowWalkIn,
      checkinValidMinutes,
      lateGraceMinutes,
      remindBeforeMinutes,
      checkinStatus
    }
  };
}

// 唯一超级管理员识别（用于匿名反馈合规追溯与全量备份等最高敏感权限）
// 配置了 superAdminUserId 或 superAdminWecomUserId 时仅认配置账号；未配置时默认仅初始超管 u_admin
function normalizeSuperAdminConfig(authCfg) {
  const a = (authCfg && typeof authCfg === 'object') ? authCfg : {};
  return {
    userId: String(a.superAdminUserId || a.userId || '').trim(),
    wecomUserId: String(a.superAdminWecomUserId || a.wecomUserId || '').trim().toLowerCase()
  };
}

function isSuperAdmin(user, superAdminCfg = null) {
  if (!user || user.active === false || user.role !== 'admin') return false;
  const cfg = normalizeSuperAdminConfig(superAdminCfg);
  if (cfg.userId || cfg.wecomUserId) {
    if (cfg.userId && user.id === cfg.userId) return true;
    const wid = String(user.wecomUserId || '').trim().toLowerCase();
    if (cfg.wecomUserId && wid && wid === cfg.wecomUserId) return true;
    return false;
  }
  return user.id === 'u_admin';
}

function canRevealAnonymousFeedback(user, meeting, superAdminCfg = null) {
  return Boolean(isTrainingMeeting(meeting) && meeting.feedbackAnonymous && isSuperAdmin(user, superAdminCfg));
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

function isTrainingMeeting(meeting) {
  return Boolean(meeting && meeting.meetingType === 'training');
}

function getEffectiveTrainingOwnerIds(meeting) {
  if (!meeting) return [];
  const owners = cleanIdArray(meeting.trainingOwnerIds);
  if (owners.length) return owners;
  const orgId = String(meeting.organizerId || '').trim();
  return orgId ? [orgId] : [];
}

// 管理员、会议发起人、指定培训负责人有权管理培训反馈（看汇总与明细、催填、推汇总、导出）
function canManageFeedback(user, meeting) {
  if (!user || !meeting || !isTrainingMeeting(meeting)) return false;
  if (canManageMeeting(user, meeting)) return true;
  return Array.isArray(meeting.trainingOwnerIds) && meeting.trainingOwnerIds.includes(user.id);
}

function meetingEndScheduleKey(meeting) {
  if (!meeting || !meeting.date || !meeting.endTime) return '';
  return `${String(meeting.date).trim()} ${String(meeting.endTime).trim()}`;
}

function normalizeFeedbackScore(val, fallback = 5) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1 || n > 5) return null;
  return n;
}

function cleanFeedbackInput(body) {
  const b = body || {};
  const overall = normalizeFeedbackScore(b.overall, 5);
  if (!overall) {
    return { error: 'score must be an integer between 1 and 5' };
  }
  const takeaways = String(b.takeaways || '').trim().slice(0, 1000);
  const suggestions = String(b.suggestions || '').trim().slice(0, 1000);
  return {
    feedback: {
      overall,
      takeaways,
      suggestions
    }
  };
}

function normalizeFeedbackResponse(r) {
  if (!r || typeof r !== 'object' || !r.id || !r.userId) return null;
  return {
    id: String(r.id),
    userId: String(r.userId),
    userName: String(r.userName || '').trim().slice(0, 60),
    userNameEn: String(r.userNameEn || '').trim().slice(0, 60),
    department: String(r.department || '').trim().slice(0, 80),
    overall: clampInt(r.overall, 1, 5, 5),
    takeaways: String(r.takeaways || '').slice(0, 1000),
    suggestions: String(r.suggestions || '').slice(0, 1000),
    submittedAt: Number(r.submittedAt) || Date.now(),
    updatedAt: Number(r.updatedAt) || Number(r.submittedAt) || Date.now(),
    editCount: Math.max(0, Math.round(Number(r.editCount) || 0))
  };
}

function normalizeFeedback(raw) {
  const f = (raw && typeof raw === 'object') ? raw : {};
  const responses = Array.isArray(f.responses)
    ? f.responses.map(normalizeFeedbackResponse).filter(Boolean)
    : [];
  const trigger = ['all_submitted', 'timeout_24h', 'manual'].includes(f.summaryTrigger) ? f.summaryTrigger : '';
  return {
    invitedAt: Number(f.invitedAt) || 0,
    inviteScheduleKey: String(f.inviteScheduleKey || '').trim(),
    summarySentAt: Number(f.summarySentAt) || 0,
    summaryTrigger: trigger,
    responses
  };
}

// 培训反馈目标参会人：优先实际已签到内部员工（排除请假、外部嘉宾，以及不在应到名单内的发起人自动签到）；若无人签到则兜底应到名单
function getFeedbackTargetUsers(meeting, users = []) {
  if (!meeting) return { users: [], source: 'none' };
  const activeMap = new Map((users || []).filter((u) => u && u.active !== false).map((u) => [u.id, u]));
  const expectedSet = new Set(Array.isArray(meeting.expectedUserIds) ? meeting.expectedUserIds : []);

  const checkedIds = [];
  const seenChecked = new Set();
  for (const r of (Array.isArray(meeting.checkins) ? meeting.checkins : [])) {
    if (!r || !r.userId || r.status === 'leave') continue;
    const uid = String(r.userId).trim();
    if (!uid || seenChecked.has(uid)) continue;
    if (r.method === 'auto' && expectedSet.size > 0 && !expectedSet.has(uid)) continue;
    const u = activeMap.get(uid);
    if (u) {
      seenChecked.add(uid);
      checkedIds.push(u);
    }
  }
  if (checkedIds.length > 0) {
    return { users: checkedIds, source: 'checked_in' };
  }

  const fallbackUsers = [];
  const seenFallback = new Set();
  for (const id of (Array.isArray(meeting.expectedUserIds) ? meeting.expectedUserIds : [])) {
    const uid = String(id || '').trim();
    if (!uid || seenFallback.has(uid)) continue;
    const u = activeMap.get(uid);
    if (u) {
      seenFallback.add(uid);
      fallbackUsers.push(u);
    }
  }
  return { users: fallbackUsers, source: fallbackUsers.length ? 'expected_fallback' : 'none' };
}

function collectFeedbackInviteTargets(meeting, users = [], { excludeSubmitted = false } = {}) {
  const { users: targetUsers } = getFeedbackTargetUsers(meeting, users);
  if (!targetUsers.length) return [];
  const submittedIds = new Set(
    excludeSubmitted
      ? ((meeting.feedback && Array.isArray(meeting.feedback.responses)) ? meeting.feedback.responses.map((r) => r.userId) : [])
      : []
  );
  const wecomIds = [];
  const seen = new Set();
  for (const u of targetUsers) {
    if (submittedIds.has(u.id)) continue;
    const wid = String(u.wecomUserId || '').trim();
    if (wid && !seen.has(wid)) {
      seen.add(wid);
      wecomIds.push(wid);
    }
  }
  return wecomIds;
}

function collectTrainingOwnerWecomTargets(meeting, users = []) {
  const ownerIds = getEffectiveTrainingOwnerIds(meeting);
  if (!ownerIds.length) return [];
  const userMap = new Map((users || []).map((u) => [u.id, u]));
  const wecomIds = [];
  const seen = new Set();
  for (const id of ownerIds) {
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

function isFeedbackPromptReady(meeting, nowMs = Date.now()) {
  if (!isTrainingMeeting(meeting)) return false;
  if (meeting.feedback && Number(meeting.feedback.invitedAt) > 0) return true;
  const endMs = parseBeijingDateTime(meeting.date, meeting.endTime);
  return Boolean(endMs && nowMs >= endMs);
}

function getFeedbackEditStatus(meeting, response) {
  if (!response) return { canEdit: false, editLockedReason: '' };
  if (meeting && meeting.feedback && Number(meeting.feedback.summarySentAt) > 0) {
    return { canEdit: false, editLockedReason: 'summary_sent' };
  }
  if (Number(response.editCount) >= 1) {
    return { canEdit: false, editLockedReason: 'edit_limit_reached' };
  }
  return { canEdit: true, editLockedReason: '' };
}

function computeFeedbackSummary(meeting, users = []) {
  const fb = normalizeFeedback(meeting && meeting.feedback);
  const responses = fb.responses;
  const { users: targetUsers, source: targetSource } = getFeedbackTargetUsers(meeting, users);
  const submittedUserIds = new Set(responses.map((r) => r.userId));
  const pendingUsers = targetUsers
    .filter((u) => !submittedUserIds.has(u.id))
    .map((u) => ({
      id: u.id,
      name: u.name,
      nameEn: u.nameEn || '',
      department: u.department || '',
      wecomUserId: u.wecomUserId || ''
    }));
  const targetCount = targetUsers.length;
  const targetSubmittedCount = targetCount - pendingUsers.length;
  const submittedCount = responses.length;
  const responseRate = targetCount > 0 ? Math.round((targetSubmittedCount / targetCount) * 100) : null;
  const allTargetsSubmitted = targetCount > 0 && pendingUsers.length === 0;

  const round1 = (sum) => (submittedCount > 0 ? Math.round((sum / submittedCount) * 10) / 10 : null);
  let sumOverall = 0;
  for (const r of responses) {
    sumOverall += r.overall;
  }

  return {
    targetSource,
    targetCount,
    targetSubmittedCount,
    submittedCount,
    pendingCount: pendingUsers.length,
    pendingUsers,
    responseRate,
    allTargetsSubmitted,
    avgOverall: round1(sumOverall),
    invitedAt: fb.invitedAt,
    summarySentAt: fb.summarySentAt,
    summaryTrigger: fb.summaryTrigger,
    anonymous: Boolean(meeting && meeting.feedbackAnonymous)
  };
}

// 判定培训会议是否已到结束时间、需要自动推送反馈邀请卡片（24小时窗口内、同时间档不重复推）
function getFeedbackInviteDueInfo(meeting, nowMs = Date.now()) {
  if (!isTrainingMeeting(meeting)) return null;
  const endMs = parseBeijingDateTime(meeting.date, meeting.endTime);
  if (!endMs) return null;
  if (nowMs < endMs || (nowMs - endMs) > FEEDBACK_INVITE_WINDOW_MS) return null;
  const fb = normalizeFeedback(meeting.feedback);
  const scheduleKey = meetingEndScheduleKey(meeting);
  if (fb.invitedAt > 0 && fb.inviteScheduleKey === scheduleKey) return null;
  return { scheduleKey, endMs };
}

// 判定培训会议是否满足自动向培训负责人推送汇总卡片条件（全员交齐 OR 发出满24小时；先到先推、不重复）
function getFeedbackSummaryDueInfo(meeting, users = [], nowMs = Date.now(), summaryDelayMs = DEFAULT_FEEDBACK_SUMMARY_DELAY_MS) {
  if (!isTrainingMeeting(meeting)) return null;
  const fb = normalizeFeedback(meeting.feedback);
  if (fb.summarySentAt > 0) return null;
  const summary = computeFeedbackSummary(meeting, users);
  if (summary.allTargetsSubmitted) {
    return { trigger: 'all_submitted', summary };
  }
  const delay = Math.max(1000, Number(summaryDelayMs) || DEFAULT_FEEDBACK_SUMMARY_DELAY_MS);
  if (fb.invitedAt > 0 && (nowMs - fb.invitedAt) >= delay) {
    return { trigger: 'timeout_24h', summary };
  }
  return null;
}

function truncateCardText(value, maxLen) {
  const s = String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
  if (!s || s.length <= maxLen) return s;
  return s.slice(0, Math.max(1, maxLen - 1)) + '…';
}

function buildNoticeTemplateCard({ title, desc, subTitle, rows = [], jumps = [], cardUrl = '' }) {
  const cleanRows = (rows || [])
    .filter((item) => item && item.keyname && item.value)
    .slice(0, 6)
    .map((item) => ({
      keyname: String(item.keyname).trim().slice(0, 12),
      value: truncateCardText(item.value, 48)
    }));
  const cleanJumps = (jumps || [])
    .filter((item) => item && item.url && item.title)
    .slice(0, 3)
    .map((item) => ({
      type: 1,
      url: String(item.url),
      title: truncateCardText(item.title, 26)
    }));
  const primaryUrl = String(cardUrl || (cleanJumps[0] && cleanJumps[0].url) || '');
  return {
    card_type: 'text_notice',
    source: {
      desc: 'MeetingSign 会议签到',
      desc_color: 0
    },
    main_title: {
      title: truncateCardText(title, 36),
      desc: truncateCardText(desc, 44)
    },
    sub_title_text: truncateCardText(subTitle, 112),
    horizontal_content_list: cleanRows,
    jump_list: cleanJumps,
    card_action: {
      type: 1,
      url: primaryUrl
    }
  };
}

function buildTrainingFeedbackInviteCard(meeting, { baseUrl = '', isRemind = false } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const fbUrl = `${base}/feedback?id=${encodeURIComponent(meeting.id)}`;
  const rows = [
    { keyname: '时间 Time', value: `${meeting.date} ${meeting.startTime}-${meeting.endTime}` }
  ];
  if (meeting.location) rows.push({ keyname: '地点 Room', value: meeting.location });
  if (meeting.hostName) rows.push({ keyname: '讲师 Host', value: meeting.hostName });
  if (meeting.feedbackAnonymous) rows.push({ keyname: '方式 Mode', value: '匿名反馈 · Anonymous' });

  const subTitle = isRemind
    ? '您尚未提交培训反馈，请抽空填写。\nReminder: please submit your training feedback.'
    : '本次培训已结束，欢迎填写培训反馈。\nTraining ended. Please share your feedback.';

  return buildNoticeTemplateCard({
    title: isRemind ? '培训反馈催填 · Feedback Reminder' : '培训反馈邀请 · Training Feedback',
    desc: meeting.title,
    subTitle,
    rows,
    jumps: [
      { url: fbUrl, title: '填写反馈 · Feedback' }
    ],
    cardUrl: fbUrl
  });
}

function buildTrainingFeedbackSummaryCard(meeting, summary, { baseUrl = '', trigger = 'manual' } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const sumUrl = `${base}/?meeting=${encodeURIComponent(meeting.id)}&view=feedback`;
  const rows = [
    { keyname: '时间 Time', value: `${meeting.date} ${meeting.startTime}-${meeting.endTime}` }
  ];
  if (meeting.hostName) rows.push({ keyname: '讲师 Host', value: meeting.hostName });

  const triggerZh = trigger === 'all_submitted'
    ? '已全部收齐'
    : (trigger === 'timeout_24h' ? '满24小时汇总' : '最新汇总');
  const triggerEn = trigger === 'all_submitted'
    ? 'All submitted'
    : (trigger === 'timeout_24h' ? '24h summary' : 'Latest summary');

  let subTitle;
  if (!summary || summary.submittedCount === 0) {
    const denom = summary && summary.targetCount > 0 ? `0/${summary.targetCount}` : '0';
    rows.push({ keyname: '进度 Stat', value: `${denom} 份 (${triggerZh} · ${triggerEn})` });
    subTitle = `暂未收到培训反馈（${triggerZh}），点击可催填。\nNo feedback yet (${triggerEn}). Tap to remind.`;
  } else {
    const countLabel = summary.targetCount > 0
      ? `${summary.submittedCount}/${summary.targetCount}`
      : `${summary.submittedCount}`;
    rows.push({ keyname: '进度 Stat', value: `已回收 ${countLabel} 份 · 满意度 ${summary.avgOverall}★` });

    const fb = normalizeFeedback(meeting && meeting.feedback);
    const snippets = [];
    for (const r of fb.responses) {
      const txt = String(r.suggestions || r.takeaways || '').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const prefix = meeting.feedbackAnonymous ? '' : `${r.userName}：`;
      snippets.push(truncateCardText(`${prefix}${txt}`, 30));
      if (snippets.length >= 2) break;
    }
    if (snippets.length) {
      rows.push({ keyname: '摘要 Info', value: snippets.join('；') });
    }
    subTitle = `已回收 ${countLabel} 份（${triggerZh}）· 满意度 ${summary.avgOverall}★\n${countLabel} received (${triggerEn}) · Avg ${summary.avgOverall}★`;
  }

  return buildNoticeTemplateCard({
    title: '培训反馈汇总 · Feedback Summary',
    desc: meeting.title,
    subTitle,
    rows,
    jumps: [
      { url: sumUrl, title: '查看汇总 · View Summary' }
    ],
    cardUrl: sumUrl
  });
}

function buildFeedbackCsv(meeting, users = [], lang = 'zh', { includeIdentity = false } = {}) {
  const isEn = lang === 'en';
  const fb = normalizeFeedback(meeting && meeting.feedback);
  const anonymize = Boolean(meeting && meeting.feedbackAnonymous) && !includeIdentity;
  const headers = isEn
    ? ['Training', 'Date & Time', 'Attendee', 'Department', 'Rating (1-5)', 'Key Takeaways', 'Suggestions / Next Topics', 'Submitted At (UTC+8)', 'Updated At (UTC+8)']
    : ['培训名称', '日期时间', '提交人', '部门', '满意度评分(1-5)', '收获与工作应用', '改进建议/下期想学', '提交时间(北京时间)', '最近修改时间'];

  const rows = [headers];
  const dateRange = `${meeting.date} ${meeting.startTime}-${meeting.endTime}`;
  for (const r of fb.responses) {
    const person = anonymize
      ? (isEn ? 'Anonymous Attendee' : '匿名参会人')
      : (isEn && r.userNameEn ? `${r.userNameEn} (${r.userName})` : r.userName);
    rows.push([
      meeting.title,
      dateRange,
      person,
      anonymize ? '-' : (r.department || ''),
      r.overall,
      r.takeaways || '',
      r.suggestions || '',
      formatBeijingTime(r.submittedAt),
      r.editCount > 0 ? formatBeijingTime(r.updatedAt) : ''
    ]);
  }
  return '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

function signSlot(secret, meetingId, tag) {
  return crypto
    .createHmac('sha256', String(secret || ''))
    .update(`${meetingId}|${tag}`)
    .digest('hex')
    .slice(0, 12);
}

// 计算当前限时签到窗口的公开状态（绝不暴露密钥或 4 位验证码）
function getCheckinWindowState(meeting, nowMs = Date.now()) {
  const configuredMinutes = clampInt(
    meeting && meeting.checkinValidMinutes,
    MIN_CHECKIN_VALID_MINUTES,
    MAX_CHECKIN_VALID_MINUTES,
    DEFAULT_CHECKIN_VALID_MINUTES
  );
  const startedAt = Number(meeting && meeting.checkinWindowStartedAt) || 0;
  const expiresAt = Number(meeting && meeting.checkinWindowExpiresAt) || 0;
  const isOpen = Boolean(meeting && meeting.checkinStatus === 'open');
  const hasWindow = startedAt > 0 && expiresAt > startedAt;
  const validMinutes = isOpen && hasWindow ? (expiresAt - startedAt) / 60000 : configuredMinutes;
  const active = isOpen && hasWindow && nowMs < expiresAt;
  const expired = isOpen && (!hasWindow || nowMs >= expiresAt);
  const remainingSeconds = active ? Math.max(1, Math.ceil((expiresAt - nowMs) / 1000)) : 0;
  return {
    validMinutes,
    startedAt,
    expiresAt,
    active,
    expired,
    remainingSeconds
  };
}

// 开启或刷新新一轮限时签到窗口：同步生成新的 qrSecret、4 位数字验证码与截止时间
function issueCheckinWindow(meeting, nowMs = Date.now()) {
  const validMinutes = clampInt(
    meeting.checkinValidMinutes,
    MIN_CHECKIN_VALID_MINUTES,
    MAX_CHECKIN_VALID_MINUTES,
    DEFAULT_CHECKIN_VALID_MINUTES
  );
  meeting.checkinValidMinutes = validMinutes;
  meeting.qrSecret = generateSecret();
  meeting.checkinCode = generateCheckinCode(meeting.checkinCode || '');
  meeting.codeAttempts = Object.create(null);
  meeting.checkinWindowStartedAt = nowMs;
  meeting.checkinWindowExpiresAt = nowMs + validMinutes * 60 * 1000;
  return createCheckinToken(meeting, nowMs);
}

// 签发当前有效轮次的二维码令牌与 4 位数字验证码（超时不自动续期）
// token 格式: w.<expiresAt>.<sig>
function createCheckinToken(meeting, nowMs = Date.now()) {
  const win = getCheckinWindowState(meeting, nowMs);
  if (!win.active) {
    return {
      token: '',
      code: '',
      ...win
    };
  }
  const sig = signSlot(meeting.qrSecret, meeting.id, `w:${win.expiresAt}`);
  return {
    token: `w.${win.expiresAt}.${sig}`,
    code: normalizeCheckinCode(meeting.checkinCode),
    ...win
  };
}

// 校验限时二维码令牌：超时即刻失效，刷新旧轮次立即失效
function verifyCheckinToken(meeting, token, nowMs = Date.now()) {
  const raw = String(token || '').trim();
  if (!raw) return { ok: false, reason: 'missing_token' };

  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'w') return { ok: false, reason: 'invalid_token' };
  const tokenExpiresAt = Number(parts[1]);
  const sig = parts[2];
  if (!Number.isInteger(tokenExpiresAt) || tokenExpiresAt <= 0 || !/^[a-f0-9]{12}$/.test(sig)) {
    return { ok: false, reason: 'invalid_token' };
  }

  const currentExpiresAt = Number(meeting && meeting.checkinWindowExpiresAt) || 0;
  if (!currentExpiresAt || !meeting.qrSecret) {
    return { ok: false, reason: 'expired_token' };
  }
  if (tokenExpiresAt !== currentExpiresAt) {
    return { ok: false, reason: tokenExpiresAt < currentExpiresAt ? 'expired_token' : 'invalid_token' };
  }

  const expected = signSlot(meeting.qrSecret, meeting.id, `w:${currentExpiresAt}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'invalid_token' };
  }
  if (nowMs >= currentExpiresAt) {
    return { ok: false, reason: 'expired_token' };
  }
  return { ok: true };
}

// 校验 4 位数字签到验证码（与二维码共用同一限时窗口，超时立即失效）
function verifyCheckinCode(meeting, inputCode, nowMs = Date.now()) {
  const raw = String(inputCode == null ? '' : inputCode).replace(/\s+/g, '');
  if (!raw) return { ok: false, reason: 'missing_code' };
  if (!/^\d{4}$/.test(raw)) return { ok: false, reason: 'invalid_code' };

  const currentCode = normalizeCheckinCode(meeting && meeting.checkinCode);
  const currentExpiresAt = Number(meeting && meeting.checkinWindowExpiresAt) || 0;
  if (!currentCode || !currentExpiresAt || nowMs >= currentExpiresAt) {
    return { ok: false, reason: 'expired_code' };
  }

  const a = Buffer.from(raw);
  const b = Buffer.from(currentCode);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    return { ok: true };
  }
  return { ok: false, reason: 'invalid_code' };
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

function canAttend(meeting, userId) {
  return meeting.allowWalkIn !== false || !meeting.expectedUserIds?.length || meeting.expectedUserIds.includes(userId);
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
    if (excludeCheckedOrLeave && !canAttend(meeting, id)) continue;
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

function buildMeetingInviteCard(meeting, { baseUrl = '', organizerName = '', nowMs = Date.now(), detailsOnly = false } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const codeUrl = `${base}/checkin?id=${encodeURIComponent(meeting.id)}&mode=code`;
  const detailUrl = `${base}/?meeting=${encodeURIComponent(meeting.id)}`;
  const rows = [
    { keyname: '时间 Time', value: `${meeting.date} ${meeting.startTime}-${meeting.endTime}` }
  ];
  if (meeting.location) rows.push({ keyname: '地点 Room', value: meeting.location });
  const org = String(organizerName || '').trim();
  const host = String(meeting.hostName || '').trim();
  if (host) rows.push({ keyname: '主持 Host', value: host });
  if (org && org !== host) rows.push({ keyname: '发起 From', value: org });
  const agendaPreview = String(meeting.agenda || '').replace(/\s+/g, ' ').trim();
  if (agendaPreview) rows.push({ keyname: '议程 Note', value: agendaPreview });

  if (detailsOnly) {
    return buildNoticeTemplateCard({
      title: '新会议通知 · Meeting Notice', desc: meeting.title, rows,
      subTitle: '您是本次会议的纪要负责人，请查看会议详情。\nYou are the minutes recorder. Please review the meeting details.',
      jumps: [{ url: detailUrl, title: '查看详情 · Details' }], cardUrl: detailUrl
    });
  }

  const startMs = parseBeijingDateTime(meeting.date, meeting.startTime);
  const windowMin = Math.max(DEFAULT_REMIND_BEFORE_MINUTES, clampInt(meeting.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, 0));
  const isImminent = Boolean(startMs && nowMs < startMs && (startMs - nowMs) <= windowMin * 60 * 1000);

  let subTitle;
  if (isImminent) {
    const remainMin = Math.max(1, Math.round((startMs - nowMs) / 60000));
    subTitle = `会议将于 ${remainMin} 分钟后开始，请扫码或点下方填验证码签到。\nStarts in ${remainMin} min. Scan QR or tap below to enter code.`;
  } else {
    subTitle = '请准时参会，可现场扫码或点下方填验证码签到。\nPlease attend on time. Scan QR or tap below to enter code.';
  }

  return buildNoticeTemplateCard({
    title: '新会议通知 · Meeting Notice',
    desc: meeting.title,
    subTitle,
    rows,
    jumps: [
      { url: codeUrl, title: '输码签到 · Code Check-in' },
      { url: detailUrl, title: '查看详情 · Details' }
    ],
    cardUrl: codeUrl
  });
}

function buildPreStartReminderCard(meeting, { baseUrl = '', remainMinutes = DEFAULT_REMIND_BEFORE_MINUTES } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const codeUrl = `${base}/checkin?id=${encodeURIComponent(meeting.id)}&mode=code`;
  const detailUrl = `${base}/?meeting=${encodeURIComponent(meeting.id)}`;
  const min = Math.max(1, Math.round(Number(remainMinutes) || DEFAULT_REMIND_BEFORE_MINUTES));
  const rows = [
    { keyname: '时间 Time', value: `${meeting.date} ${meeting.startTime}-${meeting.endTime}` }
  ];
  if (meeting.location) rows.push({ keyname: '地点 Room', value: meeting.location });
  rows.push({ keyname: '倒计 Left', value: `还有 ${min} 分钟 · In ${min} min` });

  return buildNoticeTemplateCard({
    title: '会议即将开始 · Starting Soon',
    desc: meeting.title,
    subTitle: `距离会议开始还有 ${min} 分钟，请扫码或点下方填验证码签到。\nStarts in ${min} min. Scan QR or tap below to enter code.`,
    rows,
    jumps: [
      { url: codeUrl, title: '输码签到 · Code Check-in' },
      { url: detailUrl, title: '查看详情 · Details' }
    ],
    cardUrl: codeUrl
  });
}

function buildCheckinRemindCard(meeting, { baseUrl = '' } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const codeUrl = `${base}/checkin?id=${encodeURIComponent(meeting.id)}&mode=code`;
  const detailUrl = `${base}/?meeting=${encodeURIComponent(meeting.id)}`;
  const rows = [
    { keyname: '时间 Time', value: `${meeting.date} ${meeting.startTime}-${meeting.endTime}` }
  ];
  if (meeting.location) rows.push({ keyname: '地点 Room', value: meeting.location });
  if (meeting.hostName) rows.push({ keyname: '主持 Host', value: meeting.hostName });

  return buildNoticeTemplateCard({
    title: '会议签到提醒 · Check-in Reminder',
    desc: meeting.title,
    subTitle: '您尚未完成本场签到，请扫码或点下方输入验证码签到。\nNot checked in yet. Scan QR or tap below to enter code.',
    rows,
    jumps: [
      { url: codeUrl, title: '输码签到 · Code Check-in' },
      { url: detailUrl, title: '查看详情 · Details' }
    ],
    cardUrl: codeUrl
  });
}

function buildMinutesArchivedCard(meeting, { baseUrl = '' } = {}) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const minutesUrl = `${base}/?meeting=${encodeURIComponent(meeting.id)}&view=minutes`;
  const rows = [
    { keyname: '时间 Time', value: `${meeting.date} ${meeting.startTime}-${meeting.endTime}` }
  ];
  const attCount = (meeting.minutes && Array.isArray(meeting.minutes.attachments)) ? meeting.minutes.attachments.length : 0;
  if (attCount > 0) {
    rows.push({ keyname: '附件 File', value: `${attCount} 份附件 · ${attCount} file(s)` });
  }
  const preview = String(meeting.minutes && meeting.minutes.content || '').replace(/\s+/g, ' ').trim();
  if (preview) {
    rows.push({ keyname: '摘要 Info', value: preview });
  }

  return buildNoticeTemplateCard({
    title: '会议纪要归档 · Minutes Ready',
    desc: meeting.title,
    subTitle: '会议纪要已归档，请点击查看或下载完整内容。\nMeeting minutes archived. Tap below to view or download.',
    rows,
    jumps: [
      { url: minutesUrl, title: '查看纪要 · View Minutes' }
    ],
    cardUrl: minutesUrl
  });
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
    } else if (expectedSet.size) {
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

// 脱敏输出会议给前端：绝不返回 qrSecret 与 checkinCode；培训反馈严格按角色与匿名规则裁剪
function sanitizeMeeting(meeting, user, users = [], options = {}) {
  const manageable = canManageMeeting(user, meeting);
  const minutesManageable = canManageMinutes(user, meeting);
  const feedbackManageable = canManageFeedback(user, meeting);
  const superAdminConfig = options && options.superAdminConfig ? options.superAdminConfig : null;
  const nowMs = Number(options && options.nowMs) || Date.now();
  const { qrSecret, checkinCode, codeAttempts, feedback, ...rest } = meeting;
  const stats = computeMeetingStats(meeting, users);
  const checkinWindow = getCheckinWindowState(meeting, nowMs);
  const myRecord = user ? (meeting.checkins || []).find((c) => c.userId === user.id) || null : null;

  let myFeedback = null;
  let feedbackMeta = null;
  let feedbackSummary = null;
  let feedbackResponses = null;

  if (isTrainingMeeting(meeting)) {
    const fb = normalizeFeedback(feedback);
    const mine = user ? fb.responses.find((r) => r.userId === user.id) || null : null;
    if (mine) {
      const editState = getFeedbackEditStatus(meeting, mine);
      myFeedback = { ...mine, ...editState };
    }
    feedbackMeta = {
      invitedAt: fb.invitedAt,
      summarySentAt: fb.summarySentAt,
      summaryTrigger: fb.summaryTrigger,
      anonymous: Boolean(meeting.feedbackAnonymous),
      promptReady: isFeedbackPromptReady(meeting)
    };
    if (feedbackManageable) {
      feedbackSummary = computeFeedbackSummary(meeting, users);
      const isAnon = Boolean(meeting.feedbackAnonymous);
      feedbackResponses = fb.responses.map((r) => {
        if (isAnon) {
          return {
            id: r.id,
            anonymous: true,
            overall: r.overall,
            takeaways: r.takeaways,
            suggestions: r.suggestions,
            submittedAt: r.submittedAt,
            updatedAt: r.updatedAt,
            editCount: r.editCount
          };
        }
        return {
          id: r.id,
          anonymous: false,
          userId: r.userId,
          userName: r.userName,
          userNameEn: r.userNameEn,
          department: r.department,
          overall: r.overall,
          takeaways: r.takeaways,
          suggestions: r.suggestions,
          submittedAt: r.submittedAt,
          updatedAt: r.updatedAt,
          editCount: r.editCount
        };
      });
    }
  }

  return {
    ...rest,
    checkinValidMinutes: meeting.checkinValidMinutes || checkinWindow.validMinutes,
    checkinWindow,
    meetingType: isTrainingMeeting(meeting) ? 'training' : 'regular',
    trainingOwnerIds: isTrainingMeeting(meeting) ? cleanIdArray(meeting.trainingOwnerIds) : [],
    feedbackAnonymous: isTrainingMeeting(meeting) ? Boolean(meeting.feedbackAnonymous) : false,
    canManage: manageable,
    canManageMinutes: minutesManageable,
    canManageFeedback: feedbackManageable,
    canRevealAnonymousFeedback: canRevealAnonymousFeedback(user, meeting, superAdminConfig),
    myCheckin: myRecord,
    myFeedback,
    feedbackMeta,
    feedbackSummary,
    feedbackResponses,
    stats
  };
}

// 脱敏输出用户给前端：绝对不暴露 passwordHash
function sanitizeUser(user, superAdminCfg = null) {
  if (!user) return null;
  const { passwordHash, ...rest } = user;
  return {
    ...rest,
    isSuperAdmin: isSuperAdmin(user, superAdminCfg)
  };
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
    code: isEn ? 'Code Check-in' : '验证码签到',
    manual: isEn ? 'Manual' : '人工登记',
    auto: isEn ? 'Organizer Auto' : '发起人自动签到'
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
    method: CHECKIN_METHODS.includes(r.method) ? r.method : 'qr',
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
      meetingType: MEETING_TYPES.includes(m.meetingType) ? m.meetingType : 'regular',
      trainingOwnerIds: m.meetingType === 'training' ? cleanIdArray(m.trainingOwnerIds) : [],
      feedbackAnonymous: m.meetingType === 'training' ? Boolean(m.feedbackAnonymous) : false,
      allowWalkIn: m.allowWalkIn !== false,
      checkinValidMinutes: clampInt(m.checkinValidMinutes, MIN_CHECKIN_VALID_MINUTES, MAX_CHECKIN_VALID_MINUTES, DEFAULT_CHECKIN_VALID_MINUTES),
      qrSecret: typeof m.qrSecret === 'string' && m.qrSecret.length >= 16 ? m.qrSecret : generateSecret(),
      checkinCode: normalizeCheckinCode(m.checkinCode),
      codeAttempts: Object.fromEntries(Object.entries(m.codeAttempts || {})
        .filter(([, entry]) => entry && Number.isInteger(entry.fails) && entry.fails > 0 && Number.isFinite(entry.lockedUntil))),
      checkinWindowStartedAt: Number(m.checkinWindowStartedAt) || 0,
      checkinWindowExpiresAt: Number(m.checkinWindowExpiresAt) || 0,
      lateGraceMinutes: clampInt(m.lateGraceMinutes, 0, 180, DEFAULT_LATE_GRACE_MINUTES),
      remindBeforeMinutes: m.remindBeforeMinutes === undefined
        ? 0
        : clampInt(m.remindBeforeMinutes, 0, MAX_REMIND_BEFORE_MINUTES, 0),
      preStartRemindedAt: Number(m.preStartRemindedAt) || 0,
      preStartReminderKey: String(m.preStartReminderKey || '').trim(),
      // 旧版没有限时轮次，保留签到记录，等待主持人手动签发新码。
      checkinStatus: m.checkinStatus === 'open' && !(m.checkinWindowStartedAt > 0 && m.checkinWindowExpiresAt > m.checkinWindowStartedAt)
        ? 'pending' : (CHECKIN_STATUSES.includes(m.checkinStatus) ? m.checkinStatus : 'pending'),
      checkins: Array.isArray(m.checkins) ? m.checkins.map(normalizeCheckinRecord).filter(Boolean) : [],
      minutes: normalizeMinutes(m.minutes),
      feedback: normalizeFeedback(m.feedback),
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
      defaultCheckinValidMinutes: clampInt(
        meta.defaultCheckinValidMinutes,
        MIN_CHECKIN_VALID_MINUTES,
        MAX_CHECKIN_VALID_MINUTES,
        DEFAULT_CHECKIN_VALID_MINUTES
      ),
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
  DEFAULT_CHECKIN_VALID_MINUTES,
  MIN_CHECKIN_VALID_MINUTES,
  MAX_CHECKIN_VALID_MINUTES,
  CODE_MAX_ATTEMPTS,
  CODE_LOCK_MS,
  DEFAULT_LATE_GRACE_MINUTES,
  DEFAULT_REMIND_BEFORE_MINUTES,
  MAX_REMIND_BEFORE_MINUTES,
  DEFAULT_FEEDBACK_SUMMARY_DELAY_MS,
  CHECKIN_STATUSES,
  MEETING_TYPES,
  CHECKIN_METHODS,
  THEMES,
  DEFAULT_THEME,
  normalizeTheme,
  RECORD_STATUSES,
  generateSecret,
  generateCheckinCode,
  normalizeCheckinCode,
  parseBeijingDateTime,
  cleanMeetingInput,
  normalizeSuperAdminConfig,
  isSuperAdmin,
  canRevealAnonymousFeedback,
  canManageMeeting,
  canManageMinutes,
  isTrainingMeeting,
  getEffectiveTrainingOwnerIds,
  canManageFeedback,
  meetingEndScheduleKey,
  cleanFeedbackInput,
  normalizeFeedback,
  getFeedbackTargetUsers,
  collectFeedbackInviteTargets,
  collectTrainingOwnerWecomTargets,
  isFeedbackPromptReady,
  getFeedbackEditStatus,
  computeFeedbackSummary,
  getFeedbackInviteDueInfo,
  getFeedbackSummaryDueInfo,
  buildNoticeTemplateCard,
  buildTrainingFeedbackInviteCard,
  buildTrainingFeedbackSummaryCard,
  buildFeedbackCsv,
  getCheckinWindowState,
  issueCheckinWindow,
  createCheckinToken,
  verifyCheckinToken,
  verifyCheckinCode,
  resolveCheckinStatus,
  hasMinutes,
  escapeCardText,
  meetingScheduleKey,
  canAttend,
  collectMeetingNotifyTargets,
  getPreStartReminderDueInfo,
  buildMeetingInviteCard,
  buildPreStartReminderCard,
  buildCheckinRemindCard,
  buildMinutesArchivedCard,
  computeMeetingStats,
  sanitizeMeeting,
  sanitizeUser,
  buildCheckinCsv,
  normalizeStore
};
