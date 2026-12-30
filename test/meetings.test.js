'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const meetings = require('../lib/meetings');

test('cleanMeetingInput 校验必填字段并规整配置（默认未开启 + 15 分钟有效时长）', () => {
  assert.ok(meetings.cleanMeetingInput({}).error);
  assert.ok(meetings.cleanMeetingInput({ title: '周会', date: '2026-12-07', startTime: '15:00', endTime: '14:00' }).error);

  const def = meetings.cleanMeetingInput({
    title: '默认配置会',
    date: '2026-12-07',
    startTime: '09:30',
    endTime: '10:30'
  });
  assert.equal(def.error, undefined);
  assert.equal(def.meeting.checkinStatus, 'pending');
  assert.equal(def.meeting.checkinValidMinutes, 15);

  const ok = meetings.cleanMeetingInput({
    title: '  周一例会 ',
    date: '2026-12-07',
    startTime: '09:30',
    endTime: '10:30',
    location: '3楼会议室',
    hostName: '叶总',
    expectedUserIds: ['u_1', 'u_1', 'u_2'],
    recorderIds: ['u_2'],
    checkinValidMinutes: 2, // 下限 5
    lateGraceMinutes: 15,
    checkinStatus: 'open'
  });
  assert.equal(ok.error, undefined);
  assert.equal(ok.meeting.title, '周一例会');
  assert.deepEqual(ok.meeting.expectedUserIds, ['u_1', 'u_2']);
  assert.equal(ok.meeting.checkinValidMinutes, 5);
  assert.equal(ok.meeting.lateGraceMinutes, 15);
  assert.equal(ok.meeting.checkinStatus, 'open');
  assert.equal(ok.meeting.allowWalkIn, true);
});

test('canManageMeeting 与 canManageMinutes 权限边界：纪要人仅能管纪要，不能改会议/签到', () => {
  const m = { id: 'm_1', organizerId: 'u_org', recorderIds: ['u_rec'] };
  const admin = { id: 'u_admin', role: 'admin' };
  const org = { id: 'u_org', role: 'member' };
  const rec = { id: 'u_rec', role: 'member' };
  const other = { id: 'u_other', role: 'member' };

  assert.equal(meetings.canManageMeeting(admin, m), true);
  assert.equal(meetings.canManageMeeting(org, m), true);
  assert.equal(meetings.canManageMeeting(rec, m), false);
  assert.equal(meetings.canManageMeeting(other, m), false);

  assert.equal(meetings.canManageMinutes(admin, m), true);
  assert.equal(meetings.canManageMinutes(org, m), true);
  assert.equal(meetings.canManageMinutes(rec, m), true);
  assert.equal(meetings.canManageMinutes(other, m), false);
});

test('限时 15 分钟二维码令牌与 4 位数字验证码同步生效、超时双失效、刷新双换新', () => {
  const m = {
    id: 'm_timed',
    checkinStatus: 'open',
    checkinValidMinutes: 15,
    qrSecret: '0123456789abcdef0123456789abcdef',
    checkinCode: '',
    checkinWindowStartedAt: 0,
    checkinWindowExpiresAt: 0
  };
  const t0 = 1700000000000;
  const issued = meetings.issueCheckinWindow(m, t0);
  assert.equal(issued.active, true);
  assert.equal(issued.expired, false);
  assert.equal(issued.validMinutes, 15);
  assert.ok(issued.token.startsWith('w.'));
  assert.match(issued.code, /^\d{4}$/);
  assert.equal(issued.expiresAt, t0 + 15 * 60 * 1000);

  // 14 分 59 秒内二维码与 4 位验证码均有效
  assert.equal(meetings.verifyCheckinToken(m, issued.token, t0 + 14 * 60 * 1000 + 59000).ok, true);
  assert.equal(meetings.verifyCheckinCode(m, issued.code, t0 + 14 * 60 * 1000 + 59000).ok, true);
  // 允许输入带空格的 4 位码
  assert.equal(meetings.verifyCheckinCode(m, `${issued.code.slice(0, 2)} ${issued.code.slice(2)}`, t0 + 1000).ok, true);

  // 满 15 分钟整：二维码与验证码同时失效（无自动续期）
  const expiredQr = meetings.verifyCheckinToken(m, issued.token, t0 + 15 * 60 * 1000);
  assert.equal(expiredQr.ok, false);
  assert.equal(expiredQr.reason, 'expired_token');
  const expiredCode = meetings.verifyCheckinCode(m, issued.code, t0 + 15 * 60 * 1000);
  assert.equal(expiredCode.ok, false);
  assert.equal(expiredCode.reason, 'expired_code');
  const afterExpire = meetings.createCheckinToken(m, t0 + 15 * 60 * 1000);
  assert.equal(afterExpire.active, false);
  assert.equal(afterExpire.expired, true);
  assert.equal(afterExpire.token, '');
  assert.equal(afterExpire.code, '');

  // 篡改签名、跨会议令牌、错误验证码全部拦截
  assert.equal(meetings.verifyCheckinToken(m, issued.token.slice(0, -1) + (issued.token.endsWith('0') ? '1' : '0'), t0 + 1000).ok, false);
  assert.equal(meetings.verifyCheckinToken({ ...m, id: 'm_other' }, issued.token, t0 + 1000).ok, false);
  const wrongCode = issued.code === '0000' ? '9999' : '0000';
  assert.equal(meetings.verifyCheckinCode(m, wrongCode, t0 + 1000).reason, 'invalid_code');
  assert.equal(meetings.verifyCheckinCode(m, '12', t0 + 1000).reason, 'invalid_code');
  assert.equal(meetings.verifyCheckinCode(m, '', t0 + 1000).reason, 'missing_code');

  // 主持人手动刷新后：旧码立刻作废，生成新 4 位码与新 15 分钟窗口
  const t1 = t0 + 16 * 60 * 1000;
  const renewed = meetings.issueCheckinWindow(m, t1);
  assert.equal(renewed.active, true);
  assert.notEqual(renewed.token, issued.token);
  assert.notEqual(renewed.code, issued.code);
  assert.equal(meetings.verifyCheckinToken(m, issued.token, t1 + 1000).ok, false);
  assert.equal(meetings.verifyCheckinCode(m, issued.code, t1 + 1000).ok, false);
  assert.equal(meetings.verifyCheckinToken(m, renewed.token, t1 + 1000).ok, true);
  assert.equal(meetings.verifyCheckinCode(m, renewed.code, t1 + 1000).ok, true);
});

test('resolveCheckinStatus 按北京时间与宽限分钟准确判定准时与迟到', () => {
  const m = { date: '2026-12-07', startTime: '14:00', lateGraceMinutes: 10 };
  const at1405 = Date.parse('2026-12-07T14:05:00+08:00');
  const at1410 = Date.parse('2026-12-07T14:10:00+08:00');
  const at1411 = Date.parse('2026-12-07T14:11:00+08:00');
  assert.equal(meetings.resolveCheckinStatus(m, at1405), 'ontime');
  assert.equal(meetings.resolveCheckinStatus(m, at1410), 'ontime');
  assert.equal(meetings.resolveCheckinStatus(m, at1411), 'late');
});

test('computeMeetingStats 与 buildCheckinCsv 准确计算统计与防 CSV 注入', () => {
  const users = [
    { id: 'u_1', name: '张三', nameEn: 'Sam', department: '市场部', wecomUserId: 'zhangsan' },
    { id: 'u_2', name: '李四', nameEn: 'Leo', department: '技术部', wecomUserId: 'lisi' },
    { id: 'u_3', name: '王五', nameEn: 'Will', department: '运营部', wecomUserId: 'wangwu' }
  ];
  const m = {
    id: 'm_1',
    title: 'Q4评审会',
    date: '2026-12-07',
    startTime: '14:00',
    endTime: '15:00',
    expectedUserIds: ['u_1', 'u_2', 'u_3'],
    checkins: [
      { id: 'c_1', userId: 'u_1', wecomUserId: 'zhangsan', name: '张三', kind: 'expected', status: 'ontime', method: 'auto', checkedAt: Date.parse('2026-12-07T13:58:00+08:00'), note: '' },
      { id: 'c_2', userId: 'u_2', wecomUserId: 'lisi', name: '李四', kind: 'expected', status: 'late', method: 'code', checkedAt: Date.parse('2026-12-07T14:15:00+08:00'), note: '=cmd|calc' },
      { id: 'c_3', userId: '', wecomUserId: '', name: '外部顾问', kind: 'guest', status: 'manual', method: 'manual', checkedAt: Date.parse('2026-12-07T14:00:00+08:00'), operatorName: '管理员', note: '' }
    ],
    minutes: { content: '决议一：上线签到系统', attachments: [] }
  };
  const stats = meetings.computeMeetingStats(m, users);
  assert.equal(stats.expectedCount, 3);
  assert.equal(stats.expectedPresentCount, 2);
  assert.equal(stats.presentCount, 3);
  assert.equal(stats.absentCount, 1);
  assert.deepEqual(stats.absentUserIds, ['u_3']);
  assert.equal(stats.attendanceRate, 67);
  assert.equal(stats.ontimeRate, 50);
  assert.equal(stats.minutesUploaded, true);

  const csv = meetings.buildCheckinCsv(m, users, 'zh');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('王五'));
  assert.ok(csv.includes('未到'));
  assert.ok(csv.includes('验证码签到'));
  assert.ok(csv.includes('发起人自动签到'));
  assert.ok(csv.includes("'=cmd|calc"));

  const csvEn = meetings.buildCheckinCsv(m, users, 'en');
  assert.ok(csvEn.includes('Code Check-in'));
  assert.ok(csvEn.includes('Organizer Auto'));
});

test('sanitizeMeeting 与 sanitizeUser 严格脱敏 qrSecret、checkinCode 和 passwordHash', () => {
  const m = {
    id: 'm_1',
    title: 'T',
    date: '2026-12-07',
    startTime: '09:00',
    endTime: '10:00',
    organizerId: 'u_1',
    recorderIds: ['u_rec'],
    checkinStatus: 'open',
    checkinValidMinutes: 15,
    qrSecret: 'secret1234567890',
    checkinCode: '4829',
    checkinWindowStartedAt: Date.now(),
    checkinWindowExpiresAt: Date.now() + 900000,
    checkins: []
  };
  const s = meetings.sanitizeMeeting(m, { id: 'u_2', role: 'member' }, []);
  assert.equal(s.qrSecret, undefined);
  assert.equal(s.checkinCode, undefined);
  assert.equal(s.checkinWindow.active, true);
  assert.equal(s.checkinWindow.validMinutes, 15);
  assert.equal(s.canManage, false);
  assert.equal(s.canManageMinutes, false);
  const sRec = meetings.sanitizeMeeting(m, { id: 'u_rec', role: 'member' }, []);
  assert.equal(sRec.canManage, false);
  assert.equal(sRec.canManageMinutes, true);
  const u = meetings.sanitizeUser({ id: 'u_1', name: 'A', passwordHash: { salt: 'x', hash: 'y' } });
  assert.equal(u.passwordHash, undefined);
});

test('normalizeStore 持久化离职字段与企微同步元数据并兼容旧数据', () => {
  const s = meetings.normalizeStore({
    users: [
      { id: 'u_1', name: '在职员工', active: true },
      { id: 'u_2', name: '离职员工', wecomUserId: 'left2', active: false, departed: true, departedAt: 1700000000000 }
    ],
    meetings: [],
    meta: {
      wecomAutoSyncMinutes: 30,
      lastWecomSyncAt: 1700000001000,
      lastWecomSyncSummary: { added: 2, updated: 1, departed: 3, reactivated: 0, activeWecomCount: 25, filteredInactiveCount: 4 }
    }
  });
  assert.equal(s.users[0].departed, false);
  assert.equal(s.users[1].departed, true);
  assert.equal(s.users[1].departedAt, 1700000000000);
  assert.equal(s.meta.wecomAutoSyncMinutes, 30);
  assert.equal(s.meta.lastWecomSyncAt, 1700000001000);
  assert.equal(s.meta.lastWecomSyncSummary.departed, 3);
  assert.equal(s.meta.lastWecomSyncSummary.filteredInactiveCount, 4);
  assert.equal(s.meta.theme, 'warm-pine');
});

test('normalizeTheme 与 normalizeStore 正确校验并回退配色主题', () => {
  assert.equal(meetings.normalizeTheme('warm-pine'), 'warm-pine');
  assert.equal(meetings.normalizeTheme('jade-emerald'), 'jade-emerald');
  assert.equal(meetings.normalizeTheme('alabaster-iris'), 'alabaster-iris');
  assert.equal(meetings.normalizeTheme('ivory-violet'), 'ivory-violet');
  assert.equal(meetings.normalizeTheme('unknown-neon'), 'warm-pine');
  assert.equal(meetings.normalizeTheme(''), 'warm-pine');

  const s1 = meetings.normalizeStore({ meta: { theme: 'alabaster-iris' } });
  assert.equal(s1.meta.theme, 'alabaster-iris');
  const s2 = meetings.normalizeStore({ meta: { theme: 'invalid-theme' } });
  assert.equal(s2.meta.theme, 'warm-pine');
});

test('会议提醒配置校验与历史数据兼容', () => {
  const created = meetings.cleanMeetingInput({
    title: '默认提醒会议',
    date: '2026-12-08',
    startTime: '15:00',
    endTime: '16:00'
  });
  assert.equal(created.error, undefined);
  assert.equal(created.meeting.remindBeforeMinutes, 5);

  const disabled = meetings.cleanMeetingInput({
    title: '关闭提醒会议',
    date: '2026-12-08',
    startTime: '15:00',
    endTime: '16:00',
    remindBeforeMinutes: 0
  });
  assert.equal(disabled.meeting.remindBeforeMinutes, 0);

  const editedKeep = meetings.cleanMeetingInput(
    { title: '改名后保留', date: '2026-12-08', startTime: '15:00', endTime: '16:00' },
    { existing: { remindBeforeMinutes: 0, allowWalkIn: true, qrRefreshSeconds: 60, lateGraceMinutes: 10, checkinStatus: 'open' } }
  );
  assert.equal(editedKeep.meeting.remindBeforeMinutes, 0);

  const normalized = meetings.normalizeStore({
    meetings: [
      { id: 'm_legacy', title: '老会议', date: '2026-12-01', startTime: '09:00', endTime: '10:00' },
      {
        id: 'm_new',
        title: '新会议',
        date: '2026-12-08',
        startTime: '15:00',
        endTime: '16:00',
        remindBeforeMinutes: 5,
        preStartRemindedAt: 1700000000000,
        preStartReminderKey: '2026-12-08 15:00'
      }
    ]
  });
  assert.equal(normalized.meetings[0].remindBeforeMinutes, 0);
  assert.equal(normalized.meetings[0].preStartRemindedAt, 0);
  assert.equal(normalized.meetings[1].remindBeforeMinutes, 5);
  assert.equal(normalized.meetings[1].preStartRemindedAt, 1700000000000);
  assert.equal(normalized.meetings[1].preStartReminderKey, '2026-12-08 15:00');
});

test('collectMeetingNotifyTargets 合并应到人员与纪要负责人、去重并过滤停用/已签到/请假人员', () => {
  const users = [
    { id: 'u_1', name: '张三', active: true, wecomUserId: 'zhangsan' },
    { id: 'u_2', name: '李四', active: true, wecomUserId: 'lisi' },
    { id: 'u_3', name: '王五', active: true, wecomUserId: 'wangwu' },
    { id: 'u_4', name: '无企微', active: true, wecomUserId: '' },
    { id: 'u_5', name: '已离职', active: false, wecomUserId: 'departed' },
    { id: 'u_6', name: '纪要人', active: true, wecomUserId: 'recorder' }
  ];
  const m = {
    expectedUserIds: ['u_1', 'u_2', 'u_3', 'u_4', 'u_5'],
    recorderIds: ['u_2', 'u_6'],
    checkins: [
      { userId: 'u_1', status: 'ontime' },
      { userId: 'u_3', status: 'leave' }
    ]
  };

  assert.deepEqual(
    meetings.collectMeetingNotifyTargets(m, users, { excludeCheckedOrLeave: false }),
    ['zhangsan', 'lisi', 'wangwu', 'recorder']
  );
  assert.deepEqual(
    meetings.collectMeetingNotifyTargets(m, users, { excludeCheckedOrLeave: true }),
    ['lisi', 'recorder']
  );
});

test('getPreStartReminderDueInfo 准确判定会前 5 分钟窗口、去重与改期重置', () => {
  const m = {
    id: 'm_1',
    title: '周例会',
    date: '2026-12-08',
    startTime: '14:00',
    endTime: '15:00',
    checkinStatus: 'open',
    remindBeforeMinutes: 5,
    preStartRemindedAt: 0,
    preStartReminderKey: ''
  };

  // 会前 6 分钟：未到窗口
  assert.equal(meetings.getPreStartReminderDueInfo(m, Date.parse('2026-12-08T13:54:00+08:00')), null);

  // 会前 5 分钟整：命中窗口
  const due5 = meetings.getPreStartReminderDueInfo(m, Date.parse('2026-12-08T13:55:00+08:00'));
  assert.ok(due5);
  assert.equal(due5.remainMinutes, 5);
  assert.equal(due5.scheduleKey, '2026-12-08 14:00');

  // 会前 30 秒：仍命中，至少显示 1 分钟
  const due1 = meetings.getPreStartReminderDueInfo(m, Date.parse('2026-12-08T13:59:30+08:00'));
  assert.ok(due1);
  assert.equal(due1.remainMinutes, 1);

  // 会议已开始：不再提醒
  assert.equal(meetings.getPreStartReminderDueInfo(m, Date.parse('2026-12-08T14:00:00+08:00')), null);
  assert.equal(meetings.getPreStartReminderDueInfo(m, Date.parse('2026-12-08T14:02:00+08:00')), null);

  // 已截止或关闭提醒：不触发
  assert.equal(meetings.getPreStartReminderDueInfo({ ...m, checkinStatus: 'closed' }, Date.parse('2026-12-08T13:55:00+08:00')), null);
  assert.equal(meetings.getPreStartReminderDueInfo({ ...m, remindBeforeMinutes: 0 }, Date.parse('2026-12-08T13:55:00+08:00')), null);

  // 同时间档已提醒：防重
  const reminded = { ...m, preStartRemindedAt: Date.parse('2026-12-08T13:55:05+08:00'), preStartReminderKey: '2026-12-08 14:00' };
  assert.equal(meetings.getPreStartReminderDueInfo(reminded, Date.parse('2026-12-08T13:56:00+08:00')), null);

  // 改期到 15:00 后：按新时间档重新触发
  const rescheduled = { ...reminded, startTime: '15:00', endTime: '16:00' };
  const dueNew = meetings.getPreStartReminderDueInfo(rescheduled, Date.parse('2026-12-08T14:55:10+08:00'));
  assert.ok(dueNew);
  assert.equal(dueNew.scheduleKey, '2026-12-08 15:00');
});

test('全站企微双语模板卡片：新会议通知、会前提醒、手动催签、纪要归档均符合企微规范且不泄露验证码', () => {
  const m = {
    id: 'm_9',
    title: '研发评审与架构复盘',
    date: '2026-12-08',
    startTime: '14:00',
    endTime: '15:00',
    location: '3楼大会议室',
    hostName: '叶总',
    agenda: '讨论 A&B 架构方案',
    checkinCode: '7391',
    remindBeforeMinutes: 5,
    minutes: { content: '决议：本周上线双语验证码签到', attachments: [{ id: 'f1' }] }
  };

  const normalInvite = meetings.buildMeetingInviteCard(m, {
    baseUrl: 'https://sign.example.com/',
    organizerName: '张三',
    nowMs: Date.parse('2026-12-08T13:00:00+08:00')
  });
  assert.equal(normalInvite.card_type, 'text_notice');
  assert.ok(normalInvite.main_title.title.includes('新会议通知'));
  assert.ok(normalInvite.main_title.title.includes('Meeting Notice'));
  assert.equal(normalInvite.main_title.desc, '研发评审与架构复盘');
  assert.equal(normalInvite.card_action.url, 'https://sign.example.com/checkin?id=m_9&mode=code');
  assert.equal(normalInvite.jump_list.length, 2);
  assert.equal(normalInvite.jump_list[0].url, 'https://sign.example.com/checkin?id=m_9&mode=code');
  assert.equal(normalInvite.jump_list[1].url, 'https://sign.example.com/?meeting=m_9');
  assert.ok(normalInvite.sub_title_text.includes('验证码') && normalInvite.sub_title_text.includes('code'));
  assert.ok(normalInvite.horizontal_content_list.length <= 6);
  assert.ok(!JSON.stringify(normalInvite).includes('7391'), 'card must never leak verification code');

  const imminentInvite = meetings.buildMeetingInviteCard(m, {
    baseUrl: 'https://sign.example.com',
    organizerName: '张三',
    nowMs: Date.parse('2026-12-08T13:57:00+08:00')
  });
  assert.ok(imminentInvite.sub_title_text.includes('3 分钟后开始'));
  assert.ok(imminentInvite.sub_title_text.includes('Starts in 3 min'));

  const preStart = meetings.buildPreStartReminderCard(m, {
    baseUrl: 'https://sign.example.com',
    remainMinutes: 5
  });
  assert.equal(preStart.card_type, 'text_notice');
  assert.ok(preStart.main_title.title.includes('会议即将开始') && preStart.main_title.title.includes('Starting Soon'));
  assert.equal(preStart.card_action.url, 'https://sign.example.com/checkin?id=m_9&mode=code');
  assert.ok(preStart.sub_title_text.includes('5 分钟') && preStart.sub_title_text.includes('Starts in 5 min'));
  assert.ok(!JSON.stringify(preStart).includes('7391'));

  const remind = meetings.buildCheckinRemindCard(m, { baseUrl: 'https://sign.example.com' });
  assert.equal(remind.card_type, 'text_notice');
  assert.ok(remind.main_title.title.includes('会议签到提醒') && remind.main_title.title.includes('Check-in Reminder'));
  assert.equal(remind.card_action.url, 'https://sign.example.com/checkin?id=m_9&mode=code');
  assert.ok(!JSON.stringify(remind).includes('7391'));

  const minutesCard = meetings.buildMinutesArchivedCard(m, { baseUrl: 'https://sign.example.com' });
  assert.equal(minutesCard.card_type, 'text_notice');
  assert.ok(minutesCard.main_title.title.includes('会议纪要归档') && minutesCard.main_title.title.includes('Minutes Ready'));
  assert.equal(minutesCard.card_action.url, 'https://sign.example.com/?meeting=m_9&view=minutes');
  assert.ok(minutesCard.horizontal_content_list.some((r) => r.value.includes('1 份附件')));
});

test('培训会议字段校验、权限边界与目标受众兜底逻辑', () => {
  const tr = meetings.cleanMeetingInput({
    title: '新员工合规培训',
    meetingType: 'training',
    date: '2026-12-08',
    startTime: '14:00',
    endTime: '16:00',
    trainingOwnerIds: ['u_tr', 'u_tr'],
    feedbackAnonymous: true
  });
  assert.equal(tr.error, undefined);
  assert.equal(tr.meeting.meetingType, 'training');
  assert.deepEqual(tr.meeting.trainingOwnerIds, ['u_tr']);
  assert.equal(tr.meeting.feedbackAnonymous, true);

  // 普通会议自动忽略培训专属配置
  const reg = meetings.cleanMeetingInput({
    title: '普通周会',
    meetingType: 'regular',
    date: '2026-12-08',
    startTime: '14:00',
    endTime: '15:00',
    trainingOwnerIds: ['u_tr'],
    feedbackAnonymous: true
  });
  assert.equal(reg.meeting.meetingType, 'regular');
  assert.deepEqual(reg.meeting.trainingOwnerIds, []);
  assert.equal(reg.meeting.feedbackAnonymous, false);

  // 权限边界：管理员、发起人、培训负责人可管反馈；纪要人和普通成员不可管
  const m = {
    id: 'm_tr',
    meetingType: 'training',
    organizerId: 'u_org',
    recorderIds: ['u_rec'],
    trainingOwnerIds: ['u_tr']
  };
  assert.equal(meetings.canManageFeedback({ id: 'u_admin', role: 'admin' }, m), true);
  assert.equal(meetings.canManageFeedback({ id: 'u_org', role: 'member' }, m), true);
  assert.equal(meetings.canManageFeedback({ id: 'u_tr', role: 'member' }, m), true);
  assert.equal(meetings.canManageFeedback({ id: 'u_rec', role: 'member' }, m), false);
  assert.equal(meetings.canManageFeedback({ id: 'u_other', role: 'member' }, m), false);
  assert.deepEqual(meetings.getEffectiveTrainingOwnerIds({ ...m, trainingOwnerIds: [] }), ['u_org']);

  // 目标受众：优先已签到人员（排除请假和外部嘉宾），0 人签到时兜底应到名单
  const users = [
    { id: 'u_1', name: '张三', active: true, wecomUserId: 'zs' },
    { id: 'u_2', name: '李四', active: true, wecomUserId: 'ls' },
    { id: 'u_3', name: '王五', active: true, wecomUserId: 'ww' },
    { id: 'u_4', name: '离职', active: false, wecomUserId: 'left' }
  ];
  const withCheckins = {
    expectedUserIds: ['u_1', 'u_2', 'u_4'],
    checkins: [
      { userId: 'u_1', status: 'ontime' },
      { userId: 'u_2', status: 'leave' },
      { userId: 'u_3', status: 'manual' },
      { userId: '', status: 'manual', kind: 'guest' }
    ],
    feedback: { responses: [{ id: 'fb_1', userId: 'u_1', overall: 5 }] }
  };
  const t1 = meetings.getFeedbackTargetUsers(withCheckins, users);
  assert.equal(t1.source, 'checked_in');
  assert.deepEqual(t1.users.map((u) => u.id), ['u_1', 'u_3']);
  assert.deepEqual(meetings.collectFeedbackInviteTargets(withCheckins, users, { excludeSubmitted: true }), ['ww']);

  const noCheckins = { expectedUserIds: ['u_1', 'u_2', 'u_4'], checkins: [], feedback: { responses: [] } };
  const t2 = meetings.getFeedbackTargetUsers(noCheckins, users);
  assert.equal(t2.source, 'expected_fallback');
  assert.deepEqual(t2.users.map((u) => u.id), ['u_1', 'u_2']);
  assert.deepEqual(meetings.collectFeedbackInviteTargets(noCheckins, users), ['zs', 'ls']);
});

test('培训反馈评分默认满分、匿名脱敏、定时触发判定、企微卡片与防注入 CSV', () => {
  // 默认 5 星，拦截越界分值
  const def = meetings.cleanFeedbackInput({});
  assert.equal(def.error, undefined);
  assert.equal(def.feedback.overall, 5);
  assert.ok(meetings.cleanFeedbackInput({ overall: 0 }).error);
  assert.ok(meetings.cleanFeedbackInput({ overall: 6 }).error);
  assert.ok(meetings.cleanFeedbackInput({ overall: 4.5 }).error);

  const users = [
    { id: 'u_1', name: '张三', department: '研发部', active: true, wecomUserId: 'zs' },
    { id: 'u_2', name: '李四', department: '运营部', active: true, wecomUserId: 'ls' },
    { id: 'u_tr', name: '培训负责人', department: 'HR', active: true, wecomUserId: 'hr_lead' }
  ];
  const m = {
    id: 'm_tr2',
    title: '安全<合规>&意识培训',
    meetingType: 'training',
    date: '2026-12-08',
    startTime: '14:00',
    endTime: '16:00',
    location: '报告厅',
    hostName: '王讲师',
    organizerId: 'u_org',
    trainingOwnerIds: ['u_tr'],
    expectedUserIds: ['u_1', 'u_2'],
    feedbackAnonymous: true,
    qrSecret: '0123456789abcdef0123456789abcdef',
    checkins: [
      { id: 'c_1', userId: 'u_1', name: '张三', status: 'ontime', kind: 'expected', method: 'qr', checkedAt: 1000 },
      { id: 'c_2', userId: 'u_2', name: '李四', status: 'ontime', kind: 'expected', method: 'qr', checkedAt: 1000 }
    ],
    feedback: {
      invitedAt: Date.parse('2026-12-08T16:00:10+08:00'),
      inviteScheduleKey: '2026-12-08 16:00',
      summarySentAt: 0,
      summaryTrigger: '',
      responses: [
        {
          id: 'fb_1',
          userId: 'u_1',
          userName: '张三',
          department: '研发部',
          overall: 4,
          takeaways: '案例很实用',
          suggestions: '=cmd|calc 建议加实操',
          submittedAt: Date.parse('2026-12-08T16:05:00+08:00'),
          updatedAt: Date.parse('2026-12-08T16:05:00+08:00'),
          editCount: 0
        }
      ]
    }
  };

  // 普通参会人只见自己，绝对不泄露总体均分或他人列表
  const viewMember = meetings.sanitizeMeeting(m, { id: 'u_2', role: 'member' }, users);
  assert.equal(viewMember.canManageFeedback, false);
  assert.equal(viewMember.feedbackSummary, null);
  assert.equal(viewMember.feedbackResponses, null);
  assert.equal(viewMember.myFeedback, null);

  // 培训负责人见均分但匿名场次隐藏姓名
  const viewOwner = meetings.sanitizeMeeting(m, { id: 'u_tr', role: 'member' }, users);
  assert.equal(viewOwner.canManageFeedback, true);
  assert.equal(viewOwner.canRevealAnonymousFeedback, false);
  assert.equal(viewOwner.feedbackSummary.submittedCount, 1);
  assert.equal(viewOwner.feedbackSummary.targetCount, 2);
  assert.equal(viewOwner.feedbackSummary.avgOverall, 4);
  assert.equal(viewOwner.feedbackResponses[0].anonymous, true);
  assert.equal(viewOwner.feedbackResponses[0].userName, undefined);

  // 默认未配置 superAdminWecomUserId 时，仅 u_admin 拥有合规追溯权限，普通 admin 不可见
  const viewAdmin = meetings.sanitizeMeeting(m, { id: 'u_admin', role: 'admin', active: true }, users);
  assert.equal(viewAdmin.canRevealAnonymousFeedback, true);
  assert.equal(viewAdmin.feedbackResponses[0].userName, undefined);

  const viewRegularAdmin = meetings.sanitizeMeeting(m, { id: 'u_other_admin', role: 'admin', active: true, wecomUserId: 'Lucy' }, users);
  assert.equal(viewRegularAdmin.canRevealAnonymousFeedback, false);

  // 配置 superAdminWecomUserId 后，仅匹配该企微 ID 的活跃管理员（如 Leo/youfengyi）可见，u_admin 与其他管理员均不可见
  const superCfg = { superAdminWecomUserId: 'youfengyi' };
  const leo = { id: 'u_leo', role: 'admin', active: true, wecomUserId: 'YouFengYi' };
  const otherAdmin = { id: 'u_lucy', role: 'admin', active: true, wecomUserId: 'LiuLiFang' };
  assert.equal(meetings.isSuperAdmin(leo, superCfg), true);
  assert.equal(meetings.isSuperAdmin(otherAdmin, superCfg), false);
  assert.equal(meetings.isSuperAdmin({ id: 'u_admin', role: 'admin', active: true, wecomUserId: '' }, superCfg), false);
  assert.equal(meetings.isSuperAdmin({ ...leo, active: false }, superCfg), false);
  assert.equal(meetings.isSuperAdmin({ ...leo, role: 'member' }, superCfg), false);
  assert.equal(meetings.sanitizeMeeting(m, leo, users, { superAdminConfig: superCfg }).canRevealAnonymousFeedback, true);
  assert.equal(meetings.sanitizeMeeting(m, otherAdmin, users, { superAdminConfig: superCfg }).canRevealAnonymousFeedback, false);

  // 邀请定时触发判定：同时间档不重复；未到结束时间不触发
  assert.equal(meetings.getFeedbackInviteDueInfo(m, Date.parse('2026-12-08T16:10:00+08:00')), null);
  const uninvited = { ...m, feedback: { invitedAt: 0, inviteScheduleKey: '', summarySentAt: 0, responses: [] } };
  assert.equal(meetings.getFeedbackInviteDueInfo(uninvited, Date.parse('2026-12-08T15:59:00+08:00')), null);
  assert.ok(meetings.getFeedbackInviteDueInfo(uninvited, Date.parse('2026-12-08T16:00:00+08:00')));

  // 汇总定时触发：未交齐且未满 24h 不触发；满 24h 触发 timeout_24h
  assert.equal(meetings.getFeedbackSummaryDueInfo(m, users, Date.parse('2026-12-08T20:00:00+08:00')), null);
  const due24 = meetings.getFeedbackSummaryDueInfo(m, users, Date.parse('2026-12-09T16:00:11+08:00'));
  assert.ok(due24);
  assert.equal(due24.trigger, 'timeout_24h');

  // 卡片文案与匿名脱敏校验（双语模板卡片）
  const invCard = meetings.buildTrainingFeedbackInviteCard(m, { baseUrl: 'https://sign.example.com' });
  assert.equal(invCard.card_type, 'text_notice');
  assert.ok(invCard.main_title.title.includes('培训反馈邀请') && invCard.main_title.title.includes('Training Feedback'));
  assert.ok(invCard.card_action.url.endsWith('/feedback?id=m_tr2'));
  assert.ok(invCard.horizontal_content_list.some((r) => r.value.includes('匿名反馈')));

  const sumCard = meetings.buildTrainingFeedbackSummaryCard(m, viewOwner.feedbackSummary, { baseUrl: 'https://sign.example.com', trigger: 'timeout_24h' });
  assert.equal(sumCard.card_type, 'text_notice');
  assert.ok(sumCard.main_title.title.includes('培训反馈汇总') && sumCard.main_title.title.includes('Feedback Summary'));
  assert.ok(sumCard.card_action.url.endsWith('/?meeting=m_tr2&view=feedback'));
  assert.ok(!JSON.stringify(sumCard).includes('张三'), 'anonymous summary card must not leak submitter name');

  // CSV 导出：默认匿名脱敏、单项评分且防公式注入；仅管理员 reveal 时带实名
  const anonCsv = meetings.buildFeedbackCsv(m, users, 'zh', { includeIdentity: false });
  assert.ok(anonCsv.includes('满意度评分(1-5)'));
  assert.ok(!anonCsv.includes('内容实用性'));
  assert.ok(anonCsv.includes('匿名参会人'));
  assert.ok(!anonCsv.includes('张三'));
  assert.ok(anonCsv.includes("'=cmd|calc"));

  const revealCsv = meetings.buildFeedbackCsv(m, users, 'zh', { includeIdentity: true });
  assert.ok(revealCsv.includes('张三'));
});

test('开放签到不计临时参会，限制名单时不提醒无资格的纪要负责人', () => {
  const m = { expectedUserIds: [], recorderIds: ['b'], checkins: [{ userId: 'a', kind: 'expected', status: 'ontime' }] };
  assert.equal(meetings.computeMeetingStats(m).walkInCount, 0);
  m.expectedUserIds = ['a'];
  m.allowWalkIn = false;
  const users = [{id: 'a', wecomUserId: 'A'}, {id: 'b', wecomUserId: 'B'}];
  assert.deepEqual(meetings.collectMeetingNotifyTargets(m, users, { excludeCheckedOrLeave: true }), []);
});

test('旧版会议等待手动开启，当前轮次保留锁定且不向前端返回', () => {
  const old = { id: 'm', title: 'review', date: '2027-01-01', checkinStatus: 'open', checkins: [] };
  const current = { ...old, id: 'n', checkinValidMinutes: 15 };
  meetings.issueCheckinWindow(current);
  current.codeAttempts = { a: { fails: 5, lockedUntil: Date.now() + 60000 } };
  const [legacy, active] = meetings.normalizeStore({ meetings: [old, current] }).meetings;
  assert.equal(legacy.checkinStatus, 'pending');
  assert.equal(meetings.createCheckinToken(legacy).active, false);
  assert.equal(meetings.createCheckinToken(active).token, meetings.createCheckinToken(current).token);
  assert.deepEqual(active.codeAttempts, current.codeAttempts);
  assert.equal(meetings.sanitizeMeeting(active, { id: 'a' }, []).codeAttempts, undefined);
  meetings.issueCheckinWindow(active);
  assert.equal(Object.keys(active.codeAttempts).length, 0);
});
