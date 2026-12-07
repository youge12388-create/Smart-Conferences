'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const ROOT = path.resolve(__dirname, '..');

let child = null;
let tempDir = null;
let base = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function api(method, pathname, { body, cookie, headers: extraHeaders, rawBody } = {}) {
  const headers = { ...(extraHeaders || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + pathname, {
    method,
    headers,
    body: rawBody !== undefined ? rawBody : (body === undefined ? undefined : JSON.stringify(body))
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, headers: res.headers, json, text, setCookie: setCookies.join(';') };
}

function sessionCookie(setCookieHeader) {
  const m = /ms_session=([^;]+)/.exec(setCookieHeader || '');
  return m ? `ms_session=${m[1]}` : '';
}

async function loginAs(name, password = 'ms@123456') {
  const r = await api('POST', '/api/auth/login', { body: { username: name, password } });
  assert.equal(r.status, 200, 'login failed: ' + r.text);
  return { cookie: sessionCookie(r.setCookie), user: r.json.user };
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-server-test-'));
  for (const name of ['server.js', 'lib', 'public']) {
    fs.cpSync(path.join(ROOT, name), path.join(tempDir, name), { recursive: true });
  }
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: tempDir,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore'
  });
  let ready = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await api('GET', '/healthz');
      if (r.status === 200) { ready = true; break; }
    } catch { /* wait */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'server did not become ready');
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
  }
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

test('静态页面、健康检查与未登录边界', async () => {
  assert.equal((await api('GET', '/healthz')).status, 200);
  assert.equal((await api('GET', '/')).status, 200);
  assert.equal((await api('GET', '/screen')).status, 200);
  assert.equal((await api('GET', '/checkin')).status, 200);

  const boot = await api('GET', '/api/bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.json.authenticated, false);
  assert.equal(boot.json.users, undefined);

  // SSE 未登录拒绝
  const sse = await api('GET', '/api/events');
  assert.equal(sse.status, 401);
});

test('完整业务闭环：全员建会、权限边界、动态二维码防代签、扫码签到、补签、纪要正文与附件、导出CSV', async () => {
  const admin = await loginAs('管理员');
  assert.equal(admin.user.passwordHash, undefined, 'passwordHash must never be exposed');

  // 管理员创建 3 名普通员工
  const aliceRes = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '张三', nameEn: 'Alice', department: '运营部' } });
  const bobRes = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '李四', nameEn: 'Bob', department: '行政部' } });
  const carolRes = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '王五', nameEn: 'Carol', department: '市场部' } });
  assert.equal(aliceRes.status, 200);
  assert.equal(bobRes.status, 200);
  assert.equal(carolRes.status, 200);
  const aliceId = aliceRes.json.user.id;
  const bobId = bobRes.json.user.id;
  const carolId = carolRes.json.user.id;

  const alice = await loginAs('Alice');
  const bob = await loginAs('Bob');
  const carol = await loginAs('Carol');

  // 1. 普通成员 Alice 发起会议，指定 Bob 为纪要负责人，应到人员为 [Alice, Bob, Carol]
  const createRes = await api('POST', '/api/meetings', {
    cookie: alice.cookie,
    body: {
      title: '产品周例会',
      date: '2026-12-07',
      startTime: '14:00',
      endTime: '15:30',
      location: '3楼一号会议室',
      hostName: '叶总',
      expectedUserIds: [aliceId, bobId, carolId],
      recorderIds: [bobId],
      qrMode: 'dynamic',
      qrRefreshSeconds: 60,
      lateGraceMinutes: 10,
      checkinStatus: 'open'
    }
  });
  assert.equal(createRes.status, 200, createRes.text);
  const meetingId = createRes.json.meeting.id;
  assert.equal(createRes.json.meeting.canManage, true);
  assert.equal(createRes.json.meeting.qrSecret, undefined);

  // 2. 权限边界校验：普通参会人 Carol 无权打开投屏码、无权改会议、无权传纪要
  assert.equal((await api('GET', `/api/meetings/${meetingId}/qr`, { cookie: carol.cookie })).status, 403);
  assert.equal((await api('PUT', `/api/meetings/${meetingId}/minutes`, { cookie: carol.cookie, body: { content: '越权修改' } })).status, 403);
  assert.equal((await api('POST', `/api/meetings/${meetingId}/checkins/manual`, { cookie: carol.cookie, body: { userId: aliceId, status: 'manual' } })).status, 403);

  // 3. 指定纪要人 Bob 有权拉取二维码 SVG 与动态 token
  const qrRes = await api('GET', `/api/meetings/${meetingId}/qr`, { cookie: bob.cookie });
  assert.equal(qrRes.status, 200, qrRes.text);
  assert.ok(qrRes.json.svg.includes('<svg '));
  assert.ok(qrRes.json.token.startsWith('d.'));
  const validToken = qrRes.json.token;

  // 4. 扫码落地页：未登录仅返回基础抬头，不泄露参会名单
  const pubInfo = await api('GET', `/api/checkin/${meetingId}/info?t=${encodeURIComponent(validToken)}`);
  assert.equal(pubInfo.status, 200);
  assert.equal(pubInfo.json.authenticated, false);
  assert.equal(pubInfo.json.meeting.title, '产品周例会');

  // 5. 伪造/缺失 token 签到必须被拦截
  const badCheckin = await api('POST', `/api/checkin/${meetingId}`, { cookie: carol.cookie, body: { token: 'd.1.deadbeef0000' } });
  assert.equal(badCheckin.status, 400);

  // 6. Carol 扫码正常签到 + 幂等重复签到
  const carolInfo = await api('GET', `/api/checkin/${meetingId}/info?t=${encodeURIComponent(validToken)}`, { cookie: carol.cookie });
  assert.equal(carolInfo.json.canCheckin, true);

  const carolSign = await api('POST', `/api/checkin/${meetingId}`, { cookie: carol.cookie, body: { token: validToken } });
  assert.equal(carolSign.status, 200, carolSign.text);
  assert.equal(carolSign.json.alreadyCheckedIn, false);
  assert.equal(carolSign.json.record.name, '王五');
  assert.equal(carolSign.json.record.method, 'qr');

  const carolDup = await api('POST', `/api/checkin/${meetingId}`, { cookie: carol.cookie, body: { token: validToken } });
  assert.equal(carolDup.status, 200);
  assert.equal(carolDup.json.alreadyCheckedIn, true);
  assert.equal(carolDup.json.stats.presentCount, 1);

  // 7. Bob 重置二维码后，旧 token 立刻失效，新 token 正常生效
  const rotateRes = await api('POST', `/api/meetings/${meetingId}/qr/rotate`, { cookie: bob.cookie });
  assert.equal(rotateRes.status, 200);
  assert.notEqual(rotateRes.json.token, validToken);
  const oldTokenTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: alice.cookie, body: { token: validToken } });
  assert.equal(oldTokenTry.status, 400);
  const aliceSign = await api('POST', `/api/checkin/${meetingId}`, { cookie: alice.cookie, body: { token: rotateRes.json.token } });
  assert.equal(aliceSign.status, 200);
  assert.equal(aliceSign.json.stats.presentCount, 2);

  // 8. 人工补签/请假/外部嘉宾登记与撤销
  const leaveRes = await api('POST', `/api/meetings/${meetingId}/checkins/manual`, {
    cookie: alice.cookie,
    body: { userId: bobId, status: 'leave', note: '外出拜访客户' }
  });
  assert.equal(leaveRes.status, 200);
  assert.equal(leaveRes.json.meeting.stats.leaveCount, 1);
  assert.equal(leaveRes.json.meeting.stats.absentCount, 0);

  const guestRes = await api('POST', `/api/meetings/${meetingId}/checkins/manual`, {
    cookie: bob.cookie,
    body: { isGuest: true, name: '外部顾问陈先生', department: '咨询公司', status: 'manual', note: '特邀' }
  });
  assert.equal(guestRes.status, 200);
  assert.equal(guestRes.json.meeting.stats.guestCount, 1);

  // 9. 截止签到后阻止扫码
  const closeRes = await api('PATCH', `/api/meetings/${meetingId}/status`, { cookie: alice.cookie, body: { checkinStatus: 'closed' } });
  assert.equal(closeRes.status, 200);
  const adminClosedTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: admin.cookie, body: { token: rotateRes.json.token } });
  assert.equal(adminClosedTry.status, 400);
  assert.equal(adminClosedTry.json.code, 'checkin_closed');

  // 10. 会议纪要：Bob（纪要负责人）粘贴正文 + 上传附件 + 拦截危险扩展名 + 下载与安全预览
  const minTextRes = await api('PUT', `/api/meetings/${meetingId}/minutes`, {
    cookie: bob.cookie,
    body: { content: '1. 本周上线企业微信会议签到台\n2. 会议纪要由行政部会后手动上传归档' }
  });
  assert.equal(minTextRes.status, 200);
  assert.equal(minTextRes.json.meeting.stats.minutesUploaded, true);

  const evilUpload = await api('POST', `/api/meetings/${meetingId}/minutes/files`, {
    cookie: bob.cookie,
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent('xss.html') },
    rawBody: Buffer.from('<script>alert(1)</script>')
  });
  assert.equal(evilUpload.status, 400);

  const mdContent = Buffer.from('# 产品周例会纪要\n- 决议通过\n', 'utf8');
  const uploadRes = await api('POST', `/api/meetings/${meetingId}/minutes/files`, {
    cookie: bob.cookie,
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent('产品周例会纪要.md') },
    rawBody: mdContent
  });
  assert.equal(uploadRes.status, 200, uploadRes.text);
  const fileId = uploadRes.json.attachment.id;
  const storedName = uploadRes.json.attachment.storedName;

  // 普通成员 Carol 可下载与在线预览纪要附件
  const dlRes = await api('GET', `/api/meetings/${meetingId}/minutes/files/${fileId}`, { cookie: carol.cookie });
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.text, '# 产品周例会纪要\n- 决议通过\n');
  assert.ok((dlRes.headers.get('content-disposition') || '').startsWith('attachment;'));
  assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');

  const inlineRes = await api('GET', `/api/meetings/${meetingId}/minutes/files/${fileId}?inline=1`, { cookie: carol.cookie });
  assert.equal(inlineRes.status, 200);
  assert.ok((inlineRes.headers.get('content-disposition') || '').startsWith('inline;'));

  // 11. 导出签到表 CSV
  const csvRes = await api('GET', `/api/meetings/${meetingId}/export.csv?lang=zh`, { cookie: alice.cookie });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.text.includes('产品周例会'));
  assert.ok(csvRes.text.includes('王五'));
  assert.ok(csvRes.text.includes('外部顾问陈先生'));

  // 12. 删除会议应连同磁盘附件目录一起清理
  const uploadedPath = path.join(tempDir, 'data', 'uploads', meetingId, storedName);
  assert.equal(fs.existsSync(uploadedPath), true);
  const delRes = await api('DELETE', `/api/meetings/${meetingId}`, { cookie: alice.cookie });
  assert.equal(delRes.status, 200);
  assert.equal(fs.existsSync(path.join(tempDir, 'data', 'uploads', meetingId)), false);

  // 13. 企微同步接口权限边界与自动同步间隔设置
  const nonAdminSync = await api('POST', '/api/wecom/sync-members', { cookie: alice.cookie, body: {} });
  assert.equal(nonAdminSync.status, 403);
  const adminSyncUnconfigured = await api('POST', '/api/wecom/sync-members', { cookie: admin.cookie, body: {} });
  assert.equal(adminSyncUnconfigured.status, 400);

  const setRes = await api('PATCH', '/api/settings', {
    cookie: admin.cookie,
    body: { wecomAutoSyncMinutes: 20, theme: 'alabaster-iris' }
  });
  assert.equal(setRes.status, 200);
  assert.equal(setRes.json.meta.wecomAutoSyncMinutes, 20);
  assert.equal(setRes.json.meta.theme, 'alabaster-iris');

  // 非法主题应被忽略且保持原值
  const badThemeRes = await api('PATCH', '/api/settings', {
    cookie: admin.cookie,
    body: { theme: 'neon-garbage' }
  });
  assert.equal(badThemeRes.status, 200);
  assert.equal(badThemeRes.json.meta.theme, 'alabaster-iris');

  // 静态资源 /theme.js 可正常托管，未登录 bootstrap 也能拿到当前主题
  const themeAsset = await api('GET', '/theme.js');
  assert.equal(themeAsset.status, 200);
  assert.ok(themeAsset.text.includes('MS_THEME'));
  const anonBoot = await api('GET', '/api/bootstrap');
  assert.equal(anonBoot.status, 200);
  assert.equal(anonBoot.json.meta.theme, 'alabaster-iris');

  // 恢复默认暖纸深松绿
  const restoreRes = await api('PATCH', '/api/settings', {
    cookie: admin.cookie,
    body: { theme: 'warm-pine' }
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.json.meta.theme, 'warm-pine');
});
