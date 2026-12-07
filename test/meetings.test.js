'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const meetings = require('../lib/meetings');

test('cleanMeetingInput 校验必填字段并规整配置', () => {
  assert.ok(meetings.cleanMeetingInput({}).error);
  assert.ok(meetings.cleanMeetingInput({ title: '周会', date: '2026-12-07', startTime: '15:00', endTime: '14:00' }).error);

  const ok = meetings.cleanMeetingInput({
    title: '  周一例会 ',
    date: '2026-12-07',
    startTime: '09:30',
    endTime: '10:30',
    location: '3楼会议室',
    hostName: '叶总',
    expectedUserIds: ['u_1', 'u_1', 'u_2'],
    recorderIds: ['u_2'],
    qrMode: 'dynamic',
    qrRefreshSeconds: 10, // 下限 30
    lateGraceMinutes: 15
  });
  assert.equal(ok.error, undefined);
  assert.equal(ok.meeting.title, '周一例会');
  assert.deepEqual(ok.meeting.expectedUserIds, ['u_1', 'u_2']);
  assert.equal(ok.meeting.qrRefreshSeconds, 30);
  assert.equal(ok.meeting.lateGraceMinutes, 15);
  assert.equal(ok.meeting.allowWalkIn, true);
});

test('canManageMeeting 权限边界：管理员、发起人、指定纪要人可管，普通成员不可管', () => {
  const m = { id: 'm_1', organizerId: 'u_org', recorderIds: ['u_rec'] };
  assert.equal(meetings.canManageMeeting({ id: 'u_admin', role: 'admin' }, m), true);
  assert.equal(meetings.canManageMeeting({ id: 'u_org', role: 'member' }, m), true);
  assert.equal(meetings.canManageMeeting({ id: 'u_rec', role: 'member' }, m), true);
  assert.equal(meetings.canManageMeeting({ id: 'u_other', role: 'member' }, m), false);
});

test('动态二维码令牌防伪、允许单周期宽限、超时与跨会议失效', () => {
  const m = {
    id: 'm_dyn',
    qrMode: 'dynamic',
    qrRefreshSeconds: 60,
    qrSecret: '0123456789abcdef0123456789abcdef'
  };
  const t0 = 1700000010000; // slot N
  const issued = meetings.createCheckinToken(m, t0);
  assert.equal(issued.mode, 'dynamic');
  assert.ok(issued.token.startsWith('d.'));
  assert.equal(meetings.verifyCheckinToken(m, issued.token, t0 + 10000).ok, true);
  // 下一个周期内仍宽限有效（防止刚扫码跳转企微授权回来时过期）
  assert.equal(meetings.verifyCheckinToken(m, issued.token, t0 + 60000).ok, true);
  // 超过两个周期后过期失效
  const expired = meetings.verifyCheckinToken(m, issued.token, t0 + 130000);
  assert.equal(expired.ok, false);
  assert.equal(expired.reason, 'expired_token');
  // 篡改签名失效
  assert.equal(meetings.verifyCheckinToken(m, issued.token.slice(0, -1) + '0', t0).ok, false);
  // 用在另一场会议失效
  assert.equal(meetings.verifyCheckinToken({ ...m, id: 'm_other' }, issued.token, t0).ok, false);
});

test('固定码令牌可长期有效，重置 qrSecret 后立即失效', () => {
  const m = { id: 'm_fix', qrMode: 'static', qrRefreshSeconds: 60, qrSecret: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
  const issued = meetings.createCheckinToken(m, Date.now());
  assert.ok(issued.token.startsWith('s.'));
  assert.equal(meetings.verifyCheckinToken(m, issued.token, Date.now() + 86400000).ok, true);
  const rotated = { ...m, qrSecret: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' };
  assert.equal(meetings.verifyCheckinToken(rotated, issued.token, Date.now()).ok, false);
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
      { id: 'c_1', userId: 'u_1', wecomUserId: 'zhangsan', name: '张三', kind: 'expected', status: 'ontime', method: 'qr', checkedAt: Date.parse('2026-12-07T13:58:00+08:00'), note: '' },
      { id: 'c_2', userId: 'u_2', wecomUserId: 'lisi', name: '李四', kind: 'expected', status: 'late', method: 'qr', checkedAt: Date.parse('2026-12-07T14:15:00+08:00'), note: '=cmd|calc' },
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
  assert.ok(csv.includes("'=cmd|calc"));
});

test('sanitizeMeeting 与 sanitizeUser 严格脱敏 qrSecret 和 passwordHash', () => {
  const m = { id: 'm_1', title: 'T', date: '2026-12-07', startTime: '09:00', endTime: '10:00', organizerId: 'u_1', qrSecret: 'secret1234567890', checkins: [] };
  const s = meetings.sanitizeMeeting(m, { id: 'u_2', role: 'member' }, []);
  assert.equal(s.qrSecret, undefined);
  assert.equal(s.canManage, false);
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
