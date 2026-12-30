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
  assert.equal((await api('GET', '/feedback')).status, 200);

  const boot = await api('GET', '/api/bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.json.authenticated, false);
  assert.equal(boot.json.users, undefined);

  // SSE 未登录拒绝
  const sse = await api('GET', '/api/events');
  assert.equal(sse.status, 401);
});

test('完整业务闭环：全员建会（发起人自动签到）、15分钟双码签到、输错锁定、权限边界、补签、纪要与CSV', async () => {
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

  // 1. 普通成员 Alice 发起会议（默认状态为 pending 未开启、默认有效 15 分钟、发起人自动记为准时已签到）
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
      lateGraceMinutes: 10
    }
  });
  assert.equal(createRes.status, 200, createRes.text);
  const meetingId = createRes.json.meeting.id;
  assert.equal(createRes.json.meeting.checkinStatus, 'pending');
  assert.equal(createRes.json.meeting.checkinValidMinutes, 15);
  assert.equal(createRes.json.meeting.canManage, true);
  assert.equal(createRes.json.meeting.canManageMinutes, true);
  assert.equal(createRes.json.meeting.qrSecret, undefined);
  assert.equal(createRes.json.meeting.checkinCode, undefined);
  // 发起人 Alice 已自动签到
  assert.equal(createRes.json.meeting.stats.presentCount, 1);
  assert.equal(createRes.json.meeting.myCheckin.status, 'ontime');
  assert.equal(createRes.json.meeting.myCheckin.method, 'auto');

  // 未开启状态下查询 /qr 不应自动开启计时，且参会人无法签到
  const pendingQr = await api('GET', `/api/meetings/${meetingId}/qr`, { cookie: alice.cookie });
  assert.equal(pendingQr.status, 200);
  assert.equal(pendingQr.json.active, false);
  assert.equal(pendingQr.json.code, '');
  assert.equal(pendingQr.json.svg, '');
  const pendingCodeTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: carol.cookie, body: { code: '1234', method: 'code' } });
  assert.equal(pendingCodeTry.status, 400);
  assert.equal(pendingCodeTry.json.code, 'checkin_pending');

  // 2. 权限边界校验：普通参会人 Carol 无权打开投屏码、无权改会议、无权传纪要
  assert.equal((await api('GET', `/api/meetings/${meetingId}/qr`, { cookie: carol.cookie })).status, 403);
  assert.equal((await api('PUT', `/api/meetings/${meetingId}/minutes`, { cookie: carol.cookie, body: { content: '越权修改' } })).status, 403);
  assert.equal((await api('POST', `/api/meetings/${meetingId}/checkins/manual`, { cookie: carol.cookie, body: { userId: aliceId, status: 'manual' } })).status, 403);

  // 2.5 指定纪要人 Bob：仅可操作纪要与纪要通知，无权修改/删除会议、开关签到、拉取/重置签到码、补签或发送签到提醒
  const bobDetail = await api('GET', `/api/meetings/${meetingId}`, { cookie: bob.cookie });
  assert.equal(bobDetail.status, 200);
  assert.equal(bobDetail.json.meeting.canManage, false);
  assert.equal(bobDetail.json.meeting.canManageMinutes, true);
  assert.equal(bobDetail.json.meeting.checkinCode, undefined);
  assert.equal((await api('PATCH', `/api/meetings/${meetingId}`, { cookie: bob.cookie, body: { title: '纪要人尝试改名' } })).status, 403);
  assert.equal((await api('DELETE', `/api/meetings/${meetingId}`, { cookie: bob.cookie })).status, 403);
  assert.equal((await api('PATCH', `/api/meetings/${meetingId}/status`, { cookie: bob.cookie, body: { checkinStatus: 'open' } })).status, 403);
  assert.equal((await api('GET', `/api/meetings/${meetingId}/qr`, { cookie: bob.cookie })).status, 403);
  assert.equal((await api('POST', `/api/meetings/${meetingId}/qr/rotate`, { cookie: bob.cookie })).status, 403);
  assert.equal((await api('POST', `/api/meetings/${meetingId}/checkins/manual`, { cookie: bob.cookie, body: { userId: aliceId, status: 'manual' } })).status, 403);
  assert.equal((await api('POST', `/api/meetings/${meetingId}/notify`, { cookie: bob.cookie, body: { kind: 'remind' } })).status, 403);
  // 纪要归档通知允许纪要人通过权限校验（未配置企微时返回 400 而非 403）
  assert.equal((await api('POST', `/api/meetings/${meetingId}/notify`, { cookie: bob.cookie, body: { kind: 'minutes' } })).status, 400);

  // 3. 发起人 Alice 开启 15 分钟签到，生成二维码 SVG、限时 token 与 4 位数字验证码
  const openRes = await api('PATCH', `/api/meetings/${meetingId}/status`, { cookie: alice.cookie, body: { checkinStatus: 'open' } });
  assert.equal(openRes.status, 200, openRes.text);
  assert.equal(openRes.json.qr.active, true);
  assert.ok(openRes.json.qr.svg.includes('<svg '));
  assert.ok(openRes.json.qr.token.startsWith('w.'));
  assert.match(openRes.json.qr.code, /^\d{4}$/);
  assert.ok(openRes.json.qr.codeUrl.includes(`/checkin?id=${meetingId}&mode=code`));
  const validToken = openRes.json.qr.token;
  const validCode = openRes.json.qr.code;

  // 4. 扫码/输码落地页：未登录仅返回基础抬头，不泄露参会名单或验证码
  const pubInfo = await api('GET', `/api/checkin/${meetingId}/info?t=${encodeURIComponent(validToken)}`);
  assert.equal(pubInfo.status, 200);
  assert.equal(pubInfo.json.authenticated, false);
  assert.equal(pubInfo.json.meeting.title, '产品周例会');
  assert.ok(!pubInfo.text.includes(validCode), 'public info must never leak verification code');

  // 5. 伪造/缺失 token 签到必须被拦截
  const badCheckin = await api('POST', `/api/checkin/${meetingId}`, { cookie: carol.cookie, body: { token: 'w.1.deadbeef0000' } });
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
  assert.equal(carolDup.json.stats.presentCount, 2); // Alice(auto) + Carol(qr)

  // 6.5 Bob 通过企微卡片输码落地页查信息 + 连续输错 5 次防猜码锁定
  const bobCodeInfo = await api('GET', `/api/checkin/${meetingId}/info?mode=code`, { cookie: bob.cookie });
  assert.equal(bobCodeInfo.status, 200);
  assert.equal(bobCodeInfo.json.mode, 'code');
  assert.equal(bobCodeInfo.json.canCheckin, true);
  const wrongCode = validCode === '0000' ? '9999' : '0000';
  for (let i = 1; i <= 4; i += 1) {
    const r = await api('POST', `/api/checkin/${meetingId}`, { cookie: bob.cookie, body: { code: wrongCode, method: 'code' } });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, 'invalid_code');
    assert.equal(r.json.attemptsRemaining, 5 - i);
  }
  const lockedTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: bob.cookie, body: { code: wrongCode, method: 'code' } });
  assert.equal(lockedTry.status, 429);
  assert.equal(lockedTry.json.code, 'code_locked');
  assert.ok(lockedTry.json.retryAfterSeconds > 0);
  // 锁定期间即使填对当前轮次旧码也被拦截
  const lockedEvenCorrect = await api('POST', `/api/checkin/${meetingId}`, { cookie: bob.cookie, body: { code: validCode, method: 'code' } });
  assert.equal(lockedEvenCorrect.status, 429);

  // 7. 发起人 Alice 刷新新码（续 15 分钟）：旧二维码和旧验证码立即失效，新轮次解除旧轮次锁定，Bob 用新 4 位验证码成功签到
  const rotateRes = await api('POST', `/api/meetings/${meetingId}/qr/rotate`, { cookie: alice.cookie });
  assert.equal(rotateRes.status, 200);
  assert.notEqual(rotateRes.json.token, validToken);
  assert.notEqual(rotateRes.json.code, validCode);
  const oldTokenTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: bob.cookie, body: { token: validToken } });
  assert.equal(oldTokenTry.status, 400);
  const oldCodeTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: bob.cookie, body: { code: validCode, method: 'code' } });
  assert.equal(oldCodeTry.status, 400);
  const bobCodeSign = await api('POST', `/api/checkin/${meetingId}`, { cookie: bob.cookie, body: { code: rotateRes.json.code, method: 'code' } });
  assert.equal(bobCodeSign.status, 200, bobCodeSign.text);
  assert.equal(bobCodeSign.json.record.method, 'code');
  assert.equal(bobCodeSign.json.stats.presentCount, 3); // Alice(auto) + Carol(qr) + Bob(code)

  // 8. 人工补签/请假/外部嘉宾登记与撤销
  const leaveRes = await api('POST', `/api/meetings/${meetingId}/checkins/manual`, {
    cookie: alice.cookie,
    body: { userId: bobId, status: 'leave', note: '外出拜访客户' }
  });
  assert.equal(leaveRes.status, 200);
  assert.equal(leaveRes.json.meeting.stats.leaveCount, 1);
  assert.equal(leaveRes.json.meeting.stats.absentCount, 0);

  const guestRes = await api('POST', `/api/meetings/${meetingId}/checkins/manual`, {
    cookie: alice.cookie,
    body: { isGuest: true, name: '外部顾问陈先生', department: '咨询公司', status: 'manual', note: '特邀' }
  });
  assert.equal(guestRes.status, 200);
  assert.equal(guestRes.json.meeting.stats.guestCount, 1);
  // 纪要负责人 Bob 无权撤销签到记录
  assert.equal((await api('DELETE', `/api/meetings/${meetingId}/checkins/${guestRes.json.record.id}`, { cookie: bob.cookie })).status, 403);

  // 9. 截止签到后阻止扫码和输码签到
  const closeRes = await api('PATCH', `/api/meetings/${meetingId}/status`, { cookie: alice.cookie, body: { checkinStatus: 'closed' } });
  assert.equal(closeRes.status, 200);
  const adminClosedTry = await api('POST', `/api/checkin/${meetingId}`, { cookie: admin.cookie, body: { token: rotateRes.json.token } });
  assert.equal(adminClosedTry.status, 400);
  assert.equal(adminClosedTry.json.code, 'checkin_closed');
  const adminClosedCode = await api('POST', `/api/checkin/${meetingId}`, { cookie: admin.cookie, body: { code: rotateRes.json.code, method: 'code' } });
  assert.equal(adminClosedCode.status, 400);
  assert.equal(adminClosedCode.json.code, 'checkin_closed');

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
  assert.ok(csvRes.text.includes('发起人自动签到'));
  assert.ok(csvRes.text.includes('外部顾问陈先生'));

  // 12. 删除会议应连同磁盘附件目录一起清理
  const uploadedPath = path.join(tempDir, 'data', 'uploads', meetingId, storedName);
  assert.equal(fs.existsSync(uploadedPath), true);
  const delRes = await api('DELETE', `/api/meetings/${meetingId}`, { cookie: alice.cookie });
  assert.equal(delRes.status, 200);
  assert.equal(fs.existsSync(path.join(tempDir, 'data', 'uploads', meetingId)), false);

  // 13. 企微同步接口权限边界与系统设置（默认有效分钟数 + 主题）
  const nonAdminSync = await api('POST', '/api/wecom/sync-members', { cookie: alice.cookie, body: {} });
  assert.equal(nonAdminSync.status, 403);
  const adminSyncUnconfigured = await api('POST', '/api/wecom/sync-members', { cookie: admin.cookie, body: {} });
  assert.equal(adminSyncUnconfigured.status, 400);

  const setRes = await api('PATCH', '/api/settings', {
    cookie: admin.cookie,
    body: { wecomAutoSyncMinutes: 20, defaultCheckinValidMinutes: 25, theme: 'alabaster-iris' }
  });
  assert.equal(setRes.status, 200);
  assert.equal(setRes.json.meta.wecomAutoSyncMinutes, 20);
  assert.equal(setRes.json.meta.defaultCheckinValidMinutes, 25);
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

  // 恢复默认暖纸深松绿与 15 分钟有效时长
  const restoreRes = await api('PATCH', '/api/settings', {
    cookie: admin.cookie,
    body: { theme: 'warm-pine', defaultCheckinValidMinutes: 15 }
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.json.meta.theme, 'warm-pine');
  assert.equal(restoreRes.json.meta.defaultCheckinValidMinutes, 15);
});

test('企微通知闭环：建会立即通知、临近开会防连弹、会前5分钟自动提醒与改期重置', async () => {
  const mockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-wecom-notify-test-'));
  let mockChild = null;
  try {
    for (const name of ['server.js', 'lib', 'public']) {
      fs.cpSync(path.join(ROOT, name), path.join(mockDir, name), { recursive: true });
    }
    const logPath = path.join(mockDir, 'wecom-sent.jsonl');
    const failFlagPath = path.join(mockDir, 'wecom-fail.flag');
    const mockScriptPath = path.join(mockDir, 'wecom-https-stub.js');

    // 写入测试用企微配置
    fs.writeFileSync(path.join(mockDir, 'config.json'), JSON.stringify({
      auth: { defaultPassword: 'ms@123456' },
      wecom: {
        corpId: 'wwTestCorp',
        agentId: '1000009',
        secret: 'testSecretValue',
        publicBase: 'https://sign.test.local'
      }
    }), 'utf8');

    // 仅测试进程通过 --require 拦截企微 HTTPS 请求，记录真实发送内容
    fs.writeFileSync(mockScriptPath, `
      'use strict';
      const https = require('https');
      const fs = require('fs');
      const logPath = process.env.WECOM_MOCK_LOG;
      const failFlag = process.env.WECOM_MOCK_FAIL_FLAG;
      function makeRes(obj) {
        const text = JSON.stringify(obj);
        return {
          on(ev, fn) {
            if (ev === 'data') fn(text);
            if (ev === 'end') fn();
          }
        };
      }
      function makeReq(onEnd) {
        const chunks = [];
        return {
          write(c) { chunks.push(String(c)); },
          end() { if (onEnd) onEnd(chunks.join('')); },
          on() {},
          setTimeout() { return this; }
        };
      }
      https.get = (url, cb) => {
        const u = String(url);
        if (u.includes('/cgi-bin/gettoken')) {
          queueMicrotask(() => cb(makeRes({ errcode: 0, access_token: 'mock_tok', expires_in: 7200 })));
        } else {
          queueMicrotask(() => cb(makeRes({ errcode: 0 })));
        }
        return makeReq();
      };
      https.request = (opts, cb) => {
        return makeReq((raw) => {
          let body = null;
          try { body = JSON.parse(raw); } catch { body = raw; }
          if (String(opts.path || '').includes('/cgi-bin/message/send')) {
            if (failFlag && fs.existsSync(failFlag)) {
              queueMicrotask(() => cb(makeRes({ errcode: 60020, errmsg: 'not allow to access from your ip' })));
              return;
            }
            fs.appendFileSync(logPath, JSON.stringify({ at: Date.now(), body }) + '\\n', 'utf8');
            if (body.template_card?.main_title?.desc === '受限会议' && body.touser.includes('wangwu')) {
              queueMicrotask(() => cb(makeRes({ errcode: 0, invaliduser: 'wangwu' })));
              return;
            }
          }
          queueMicrotask(() => cb(makeRes({ errcode: 0, errmsg: 'ok' })));
        });
      };
    `, 'utf8');

    const port = await freePort();
    const mockBase = `http://127.0.0.1:${port}`;
    mockChild = spawn(process.execPath, ['--require', mockScriptPath, 'server.js'], {
      cwd: mockDir,
      env: {
        ...process.env,
        PORT: String(port),
        MEETINGSIGN_REMIND_POLL_MS: '250',
        WECOM_MOCK_LOG: logPath,
        WECOM_MOCK_FAIL_FLAG: failFlagPath
      },
      stdio: 'ignore'
    });

    const mApi = async (method, pathname, { body, cookie } = {}) => {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(mockBase + pathname, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { json = null; }
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      return { status: res.status, json, text, setCookie: setCookies.join(';') };
    };

    const readSent = () => {
      if (!fs.existsSync(logPath)) return [];
      return fs.readFileSync(logPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line).body);
    };

    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        const r = await mApi('GET', '/healthz');
        if (r.status === 200) { ready = true; break; }
      } catch { /* wait */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'wecom mock server did not become ready');

    const loginRes = await mApi('POST', '/api/auth/login', { body: { username: '管理员', password: 'ms@123456' } });
    assert.equal(loginRes.status, 200);
    const cookie = sessionCookie(loginRes.setCookie);

    const u1 = (await mApi('POST', '/api/users', { cookie, body: { name: '张三', wecomUserId: 'zhangsan' } })).json.user;
    const u2 = (await mApi('POST', '/api/users', { cookie, body: { name: '李四', wecomUserId: 'lisi' } })).json.user;
    const u3 = (await mApi('POST', '/api/users', { cookie, body: { name: '王五', wecomUserId: 'wangwu' } })).json.user;
    const uNoWecom = (await mApi('POST', '/api/users', { cookie, body: { name: '本地成员' } })).json.user;

    const toBeijingParts = (ms) => {
      const d = new Date(ms + 8 * 3600 * 1000);
      const p = (n) => String(n).padStart(2, '0');
      return {
        date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
        time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
      };
    };

    // 1. 远期会议：不传 notifyOnCreate 也默认自动推送双语模板卡片给应到人员+纪要人（去重、跳过未绑企微成员）
    const tomorrow = toBeijingParts(Date.now() + 24 * 3600 * 1000).date;
    const farRes = await mApi('POST', '/api/meetings', {
      cookie,
      body: {
        title: '季度复盘会',
        date: tomorrow,
        startTime: '14:00',
        endTime: '15:00',
        location: '一号会议室',
        expectedUserIds: [u1.id, uNoWecom.id],
        recorderIds: [u1.id, u2.id],
        remindBeforeMinutes: 5
      }
    });
    assert.equal(farRes.status, 200, farRes.text);
    assert.equal(farRes.json.notifyResult.sent, true);
    assert.equal(farRes.json.notifyResult.sentCount, 2);
    assert.equal(farRes.json.meeting.remindBeforeMinutes, 5);
    let sent = readSent();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].touser, 'zhangsan|lisi');
    assert.equal(sent[0].msgtype, 'template_card');
    assert.equal(sent[0].template_card.card_type, 'text_notice');
    assert.ok(sent[0].template_card.main_title.title.includes('新会议通知'));
    assert.ok(sent[0].template_card.main_title.title.includes('Meeting Notice'));
    assert.equal(sent[0].template_card.main_title.desc, '季度复盘会');
    assert.equal(sent[0].template_card.card_action.url, `https://sign.test.local/checkin?id=${farRes.json.meeting.id}&mode=code`);
    assert.equal(sent[0].template_card.jump_list.length, 2);

    // 1.5 应到人员留空时不打扰全员
    const emptyAttendeesRes = await mApi('POST', '/api/meetings', {
      cookie,
      body: {
        title: '留空名单会议',
        date: tomorrow,
        startTime: '15:00',
        endTime: '16:00'
      }
    });
    assert.equal(emptyAttendeesRes.status, 200);
    assert.equal(emptyAttendeesRes.json.notifyResult.sent, false);
    assert.equal(emptyAttendeesRes.json.notifyResult.skippedReason, 'no_targets');
    assert.equal(readSent().length, 1);

    // 2. 无绑定企微目标时建会成功且跳过发送
    const noTargetRes = await mApi('POST', '/api/meetings', {
      cookie,
      body: {
        title: '开放式分享会',
        date: tomorrow,
        startTime: '16:00',
        endTime: '17:00',
        expectedUserIds: [uNoWecom.id],
        notifyOnCreate: true
      }
    });
    assert.equal(noTargetRes.status, 200);
    assert.equal(noTargetRes.json.notifyResult.sent, false);
    assert.equal(noTargetRes.json.notifyResult.skippedReason, 'no_targets');
    assert.equal(readSent().length, 1);

    // 3. 企微发送报错时不阻塞会议创建，返回可读错误
    fs.writeFileSync(failFlagPath, '1', 'utf8');
    const failNotifyRes = await mApi('POST', '/api/meetings', {
      cookie,
      body: {
        title: '容错测试会',
        date: tomorrow,
        startTime: '17:00',
        endTime: '18:00',
        expectedUserIds: [u1.id],
        notifyOnCreate: true
      }
    });
    fs.unlinkSync(failFlagPath);
    assert.equal(failNotifyRes.status, 200);
    assert.equal(failNotifyRes.json.notifyResult.sent, false);
    assert.ok(failNotifyRes.json.notifyResult.error.includes('60020'));

    // 3.5 手动提醒未到人员 + 推送纪要归档均发送双语模板卡片
    const manualRemindRes = await mApi('POST', `/api/meetings/${farRes.json.meeting.id}/notify`, {
      cookie,
      body: { kind: 'remind' }
    });
    assert.equal(manualRemindRes.status, 200, manualRemindRes.text);
    const remindSent = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Check-in Reminder'));
    assert.ok(remindSent);
    assert.equal(remindSent.template_card.card_action.url, `https://sign.test.local/checkin?id=${farRes.json.meeting.id}&mode=code`);

    await mApi('PUT', `/api/meetings/${farRes.json.meeting.id}/minutes`, { cookie, body: { content: '关键纪要要点' } });
    const minPushRes = await mApi('POST', `/api/meetings/${farRes.json.meeting.id}/notify`, {
      cookie,
      body: { kind: 'minutes' }
    });
    assert.equal(minPushRes.status, 200, minPushRes.text);
    const minSent = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Minutes Ready'));
    assert.ok(minSent);
    assert.equal(minSent.template_card.card_action.url, `https://sign.test.local/?meeting=${farRes.json.meeting.id}&view=minutes`);

    // 4. 会前 5 分钟自动提醒：距离开始约 3 分钟、不勾建会通知，且 u1 提前签到 -> 后台只提醒未到的 u2/u3，且不重复发；改时间后可再次触发
    const nowBj = toBeijingParts(Date.now());
    if (nowBj.time < '23:50') {
      const start3 = toBeijingParts(Date.now() + 3 * 60 * 1000);
      const end30 = toBeijingParts(Date.now() + 30 * 60 * 1000);
      const safeEnd = end30.date === start3.date && end30.time > start3.time ? end30.time : '23:59';

      const preRes = await mApi('POST', '/api/meetings', {
        cookie,
        body: {
          title: '会前提醒测试会',
          date: start3.date,
          startTime: start3.time,
          endTime: safeEnd,
          expectedUserIds: [u1.id, u2.id],
          recorderIds: [u3.id],
          notifyOnCreate: false,
          remindBeforeMinutes: 5
        }
      });
      assert.equal(preRes.status, 200, preRes.text);
      const preId = preRes.json.meeting.id;

      // 立刻给 u1 人工补签，这样后台触发时不应提醒 u1
      const signU1 = await mApi('POST', `/api/meetings/${preId}/checkins/manual`, {
        cookie,
        body: { userId: u1.id, status: 'manual' }
      });
      assert.equal(signU1.status, 200);

      // 等待后台 250ms 调度器自动发送会前提醒
      let preMsg = null;
      for (let i = 0; i < 20; i += 1) {
        const list = readSent();
        preMsg = list.find((item) => item.template_card && item.template_card.main_title.title.includes('Starting Soon') && item.template_card.main_title.desc === '会前提醒测试会');
        if (preMsg) break;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      assert.ok(preMsg, 'expected automatic pre-start reminder to be sent');
      assert.equal(preMsg.touser, 'lisi|wangwu');
      assert.ok(preMsg.template_card.sub_title_text.includes('距离会议开始还有'));
      assert.ok(preMsg.template_card.sub_title_text.includes('Starts in'));
      assert.equal(preMsg.template_card.card_action.url, `https://sign.test.local/checkin?id=${preId}&mode=code`);

      // 多等几个轮询周期，确认不会重复发送
      const countAfterFirst = readSent().length;
      await new Promise((resolve) => setTimeout(resolve, 700));
      assert.equal(readSent().length, countAfterFirst);

      // 5. 临近 3 分钟建会且勾选 notifyOnCreate -> 立即发出并合并会前提醒，后续不连弹
      const mergedRes = await mApi('POST', '/api/meetings', {
        cookie,
        body: {
          title: '紧急临时会',
          date: start3.date,
          startTime: start3.time,
          endTime: safeEnd,
          expectedUserIds: [u1.id],
          notifyOnCreate: true,
          remindBeforeMinutes: 5
        }
      });
      assert.equal(mergedRes.status, 200);
      assert.equal(mergedRes.json.notifyResult.sent, true);
      assert.equal(mergedRes.json.notifyResult.mergedPreStartReminder, true);
      const countAfterMerged = readSent().length;
      await new Promise((resolve) => setTimeout(resolve, 700));
      assert.equal(readSent().length, countAfterMerged, 'should not double-send pre-start reminder right after imminent invite');

      // 6. 调整 preRes 的开始时间（改到 4 分钟后）后，应重置提醒标记并重新触发一次
      const start4 = toBeijingParts(Date.now() + 4 * 60 * 1000);
      if (start4.date === start3.date && start4.time !== start3.time && start4.time < safeEnd) {
        const patchRes = await mApi('PATCH', `/api/meetings/${preId}`, {
          cookie,
          body: {
            title: '会前提醒测试会',
            date: start4.date,
            startTime: start4.time,
            endTime: safeEnd,
            expectedUserIds: [u1.id, u2.id],
            recorderIds: [u3.id],
            remindBeforeMinutes: 5
          }
        });
        assert.equal(patchRes.status, 200);
        assert.equal(patchRes.json.meeting.preStartRemindedAt, 0);

        let countRescheduled = 0;
        for (let i = 0; i < 20; i += 1) {
          countRescheduled = readSent().filter((item) => item.template_card && item.template_card.main_title.title.includes('Starting Soon') && item.template_card.main_title.desc === '会前提醒测试会').length;
          if (countRescheduled >= 2) break;
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        assert.equal(countRescheduled, 2, 'rescheduled meeting should re-send pre-start reminder');
      }

      // 核对审计日志已记录 wecom.notify.invite 与 wecom.notify.prestart
      const bootAfter = await mApi('GET', '/api/bootstrap', { cookie });
      const actions = (bootAfter.json.auditLogs || []).map((a) => a.action);
      assert.ok(actions.includes('wecom.notify.invite'));
      assert.ok(actions.includes('wecom.notify.prestart'));
    }

    const restricted = await mApi('POST', '/api/meetings', {
      cookie,
      body: {
        title: '受限会议', date: tomorrow, startTime: '09:00', endTime: '10:00',
        expectedUserIds: [u1.id, u3.id], recorderIds: [u2.id], allowWalkIn: false
      }
    });
    assert.equal(restricted.json.notifyResult.sentCount, 2);
    assert.equal(restricted.json.notifyResult.failedCount, 1);
    const invites = readSent().filter((item) => item.template_card.main_title.desc === '受限会议');
    assert.equal(invites.length, 2);
    assert.equal(invites[0].template_card.jump_list.length, 2);
    assert.equal(invites[1].touser, 'lisi');
    assert.equal(invites[1].template_card.jump_list.length, 1);
    assert.ok(!JSON.stringify(invites[1]).includes('/checkin?'));
  } finally {
    if (mockChild && mockChild.exitCode === null) {
      mockChild.kill();
      await Promise.race([
        new Promise((resolve) => mockChild.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, 2000))
      ]);
    }
    fs.rmSync(mockDir, { recursive: true, force: true });
  }
});

test('培训反馈核心闭环：三角色权限隔离、匿名与管理员合规追溯、1次修改上限与导出CSV', async () => {
  const admin = await loginAs('管理员');
  const regularAdminRes = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '普通管理员小刘', nameEn: 'RegAdminLiu', department: '人事行政部', role: 'admin' } });
  const orgRes = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '培训发起人', nameEn: 'OrgA', department: '培训中心' } });
  const ownerRes = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '培训负责人小赵', nameEn: 'TrainerZhao', department: 'HR' } });
  const trainee1Res = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '学员小钱', nameEn: 'TraineeQian', department: '研发部' } });
  const trainee2Res = await api('POST', '/api/users', { cookie: admin.cookie, body: { name: '学员小孙', nameEn: 'TraineeSun', department: '产品部' } });
  const regularAdmin = await loginAs('RegAdminLiu');
  const org = await loginAs('OrgA');
  const owner = await loginAs('TrainerZhao');
  const trainee1 = await loginAs('TraineeQian');
  const trainee2 = await loginAs('TraineeSun');

  // 普通会议不允许调用培训反馈接口
  const regRes = await api('POST', '/api/meetings', {
    cookie: org.cookie,
    body: { title: '普通例会', date: '2026-12-20', startTime: '09:00', endTime: '10:00' }
  });
  assert.equal(regRes.status, 200);
  const regId = regRes.json.meeting.id;
  assert.equal((await api('GET', `/api/feedback/${regId}/info`, { cookie: trainee1.cookie })).status, 400);

  // 创建匿名培训会议
  const trRes = await api('POST', '/api/meetings', {
    cookie: org.cookie,
    body: {
      title: '年度数据安全培训',
      meetingType: 'training',
      date: '2026-12-20',
      startTime: '14:00',
      endTime: '16:00',
      location: '培训教室 A',
      hostName: '周老师',
      expectedUserIds: [trainee1Res.json.user.id, trainee2Res.json.user.id],
      trainingOwnerIds: [ownerRes.json.user.id],
      feedbackAnonymous: true
    }
  });
  assert.equal(trRes.status, 200, trRes.text);
  const trId = trRes.json.meeting.id;
  assert.equal(trRes.json.meeting.meetingType, 'training');
  assert.equal(trRes.json.meeting.feedbackAnonymous, true);

  // 学员1 提交默认 5 星满分反馈
  const sub1 = await api('POST', `/api/feedback/${trId}`, {
    cookie: trainee1.cookie,
    body: { overall: 5, takeaways: '学会了防钓鱼识别', suggestions: '' }
  });
  assert.equal(sub1.status, 200, sub1.text);
  assert.equal(sub1.json.isEdit, false);
  assert.equal(sub1.json.canEdit, true);

  // 学员1 允许修改 1 次，修改后锁定
  const edit1 = await api('POST', `/api/feedback/${trId}`, {
    cookie: trainee1.cookie,
    body: { overall: 4, takeaways: '案例很清晰', suggestions: '=HYPERLINK("bad") 建议加分组演练' }
  });
  assert.equal(edit1.status, 200, edit1.text);
  assert.equal(edit1.json.isEdit, true);
  assert.equal(edit1.json.canEdit, false);
  assert.equal(edit1.json.editLockedReason, 'edit_limit_reached');

  // 学员1 第 2 次修改被拒绝
  const edit2 = await api('POST', `/api/feedback/${trId}`, {
    cookie: trainee1.cookie,
    body: { overall: 3 }
  });
  assert.equal(edit2.status, 400);
  assert.equal(edit2.json.code, 'edit_limit_reached');

  // 权限隔离验证 1：普通参会人(学员2) 看不到任何汇总均分或他人明细，也无权导出 CSV
  const t2Detail = await api('GET', `/api/meetings/${trId}`, { cookie: trainee2.cookie });
  assert.equal(t2Detail.status, 200);
  assert.equal(t2Detail.json.meeting.canManageFeedback, false);
  assert.equal(t2Detail.json.meeting.feedbackSummary, null);
  assert.equal(t2Detail.json.meeting.feedbackResponses, null);
  assert.equal((await api('GET', `/api/meetings/${trId}/feedback/export.csv`, { cookie: trainee2.cookie })).status, 403);

  // 权限隔离验证 2：培训负责人看到汇总与匿名明细，但看不到姓名，且调用合规追溯接口返回 403
  const ownerDetail = await api('GET', `/api/meetings/${trId}`, { cookie: owner.cookie });
  assert.equal(ownerDetail.status, 200);
  assert.equal(ownerDetail.json.meeting.canManageFeedback, true);
  assert.equal(ownerDetail.json.meeting.canRevealAnonymousFeedback, false);
  assert.equal(ownerDetail.json.meeting.feedbackSummary.submittedCount, 1);
  assert.equal(ownerDetail.json.meeting.feedbackSummary.avgOverall, 4);
  assert.equal(ownerDetail.json.meeting.feedbackResponses[0].anonymous, true);
  assert.equal(ownerDetail.json.meeting.feedbackResponses[0].userName, undefined);
  assert.equal((await api('POST', `/api/meetings/${trId}/feedback/reveal`, { cookie: owner.cookie, body: {} })).status, 403);

  // 培训负责人导出的匿名 CSV 不泄露真实姓名，且防公式注入
  const ownerCsv = await api('GET', `/api/meetings/${trId}/feedback/export.csv?lang=zh&reveal=1`, { cookie: owner.cookie });
  assert.equal(ownerCsv.status, 200);
  assert.ok(ownerCsv.text.includes('匿名参会人'));
  assert.ok(!ownerCsv.text.includes('学员小钱'));
  assert.ok(ownerCsv.text.includes("'=HYPERLINK"));

  // 权限隔离验证 2.5：普通管理员同样无权查看匿名实名、无权导出实名 CSV/全量备份，且无法篡改或重置唯一超管
  const regAdminDetail = await api('GET', `/api/meetings/${trId}`, { cookie: regularAdmin.cookie });
  assert.equal(regAdminDetail.status, 200);
  assert.equal(regAdminDetail.json.meeting.canManageFeedback, true);
  assert.equal(regAdminDetail.json.meeting.canRevealAnonymousFeedback, false);
  assert.equal((await api('POST', `/api/meetings/${trId}/feedback/reveal`, { cookie: regularAdmin.cookie, body: {} })).status, 403);
  const regAdminCsv = await api('GET', `/api/meetings/${trId}/feedback/export.csv?lang=zh&reveal=1`, { cookie: regularAdmin.cookie });
  assert.equal(regAdminCsv.status, 200);
  assert.ok(regAdminCsv.text.includes('匿名参会人'));
  assert.ok(!regAdminCsv.text.includes('学员小钱'));
  assert.equal((await api('GET', '/api/export', { cookie: regularAdmin.cookie })).status, 403);
  assert.equal((await api('PATCH', '/api/users/u_admin', { cookie: regularAdmin.cookie, body: { active: false } })).status, 403);
  assert.equal((await api('PATCH', '/api/auth/password', { cookie: regularAdmin.cookie, body: { userId: 'u_admin' } })).status, 403);
  assert.equal((await api('DELETE', '/api/users/u_admin', { cookie: regularAdmin.cookie })).status, 403);

  // 权限隔离验证 3：仅唯一超级管理员可合规查看实名并写入审计日志
  const revealRes = await api('POST', `/api/meetings/${trId}/feedback/reveal`, { cookie: admin.cookie, body: {} });
  assert.equal(revealRes.status, 200, revealRes.text);
  assert.equal(revealRes.json.identities.length, 1);
  assert.equal(revealRes.json.identities[0].userName, '学员小钱');

  const adminCsvReveal = await api('GET', `/api/meetings/${trId}/feedback/export.csv?lang=zh&reveal=1`, { cookie: admin.cookie });
  assert.equal(adminCsvReveal.status, 200);
  assert.ok(adminCsvReveal.text.includes('学员小钱'));

  const bootAdmin = await api('GET', '/api/bootstrap', { cookie: admin.cookie });
  assert.ok((bootAdmin.json.auditLogs || []).some((a) => a.action === 'feedback.admin_reveal'));

  // 清理测试创建的会议与普通管理员
  await api('DELETE', `/api/meetings/${regId}`, { cookie: admin.cookie });
  await api('DELETE', `/api/meetings/${trId}`, { cookie: admin.cookie });
  await api('DELETE', `/api/users/${regularAdminRes.json.user.id}`, { cookie: admin.cookie });
});

test('培训反馈企微双向自动推送闭环：会后自动推参会人、全员交齐立刻汇总、超时自动汇总与催填重推', async () => {
  const mockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-wecom-feedback-test-'));
  let mockChild = null;
  try {
    for (const name of ['server.js', 'lib', 'public']) {
      fs.cpSync(path.join(ROOT, name), path.join(mockDir, name), { recursive: true });
    }
    const logPath = path.join(mockDir, 'wecom-fb-sent.jsonl');
    const mockScriptPath = path.join(mockDir, 'wecom-fb-stub.js');

    fs.writeFileSync(path.join(mockDir, 'config.json'), JSON.stringify({
      auth: { defaultPassword: 'ms@123456' },
      wecom: {
        corpId: 'wwFbCorp',
        agentId: '1000010',
        secret: 'testFbSecret',
        publicBase: 'https://train.test.local'
      }
    }), 'utf8');

    fs.writeFileSync(mockScriptPath, `
      'use strict';
      const https = require('https');
      const fs = require('fs');
      const logPath = process.env.WECOM_MOCK_LOG;
      function makeRes(obj) {
        const text = JSON.stringify(obj);
        return {
          on(ev, fn) {
            if (ev === 'data') fn(text);
            if (ev === 'end') fn();
          }
        };
      }
      function makeReq(onEnd) {
        const chunks = [];
        return {
          write(c) { chunks.push(String(c)); },
          end() { if (onEnd) onEnd(chunks.join('')); },
          on() {},
          setTimeout() { return this; }
        };
      }
      https.get = (url, cb) => {
        if (String(url).includes('/cgi-bin/gettoken')) {
          queueMicrotask(() => cb(makeRes({ errcode: 0, access_token: 'fb_tok', expires_in: 7200 })));
        } else {
          queueMicrotask(() => cb(makeRes({ errcode: 0 })));
        }
        return makeReq();
      };
      https.request = (opts, cb) => {
        return makeReq((raw) => {
          let body = null;
          try { body = JSON.parse(raw); } catch { body = raw; }
          if (String(opts.path || '').includes('/cgi-bin/message/send')) {
            fs.appendFileSync(logPath, JSON.stringify({ at: Date.now(), body }) + '\\n', 'utf8');
          }
          queueMicrotask(() => cb(makeRes({ errcode: 0, errmsg: 'ok' })));
        });
      };
    `, 'utf8');

    const port = await freePort();
    const mockBase = `http://127.0.0.1:${port}`;
    mockChild = spawn(process.execPath, ['--require', mockScriptPath, 'server.js'], {
      cwd: mockDir,
      env: {
        ...process.env,
        PORT: String(port),
        MEETINGSIGN_REMIND_POLL_MS: '250',
        MEETINGSIGN_FEEDBACK_SUMMARY_DELAY_MS: '1200',
        WECOM_MOCK_LOG: logPath
      },
      stdio: 'ignore'
    });

    const mApi = async (method, pathname, { body, cookie } = {}) => {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(mockBase + pathname, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { json = null; }
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      return { status: res.status, json, text, setCookie: setCookies.join(';') };
    };

    const readSent = () => {
      if (!fs.existsSync(logPath)) return [];
      return fs.readFileSync(logPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line).body);
    };

    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await mApi('GET', '/healthz')).status === 200) { ready = true; break; }
      } catch { /* wait */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'feedback mock server did not become ready');

    const adminCookie = sessionCookie((await mApi('POST', '/api/auth/login', { body: { username: '管理员', password: 'ms@123456' } })).setCookie);
    const u1 = (await mApi('POST', '/api/users', { cookie: adminCookie, body: { name: '张三', nameEn: 'u1', wecomUserId: 'wx_zs' } })).json.user;
    const u2 = (await mApi('POST', '/api/users', { cookie: adminCookie, body: { name: '李四', nameEn: 'u2', wecomUserId: 'wx_ls' } })).json.user;
    const owner = (await mApi('POST', '/api/users', { cookie: adminCookie, body: { name: '培训总监', nameEn: 'trlead', wecomUserId: 'wx_hr' } })).json.user;
    const u1Cookie = sessionCookie((await mApi('POST', '/api/auth/login', { body: { username: 'u1', password: 'ms@123456' } })).setCookie);
    const ownerCookie = sessionCookie((await mApi('POST', '/api/auth/login', { body: { username: 'trlead', password: 'ms@123456' } })).setCookie);

    const toBj = (ms) => {
      const d = new Date(ms + 8 * 3600 * 1000);
      const p = (n) => String(n).padStart(2, '0');
      return {
        date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
        time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
      };
    };

    // 构造刚结束 2 分钟的培训时间（若刚过午夜 00:05 前，改用 00:00-00:01）
    const nowMs = Date.now();
    const endBj = toBj(nowMs - 2 * 60 * 1000);
    const startBj = toBj(nowMs - 62 * 60 * 1000);
    const sameDay = startBj.date === endBj.date && startBj.time < endBj.time;
    const trDate = endBj.date;
    const trStart = sameDay ? startBj.time : '00:00';
    const trEnd = sameDay ? endBj.time : (endBj.time > '00:00' ? endBj.time : '00:01');

    // 场景 1：仅 u1 已签到 -> 结束时间自动推反馈邀请只给 u1；u1 提交后全员交齐立刻推匿名汇总卡给培训负责人，并锁定修改
    const tr1 = await mApi('POST', '/api/meetings', {
      cookie: adminCookie,
      body: {
        title: 'AI工具实战培训',
        meetingType: 'training',
        date: trDate,
        startTime: trStart,
        endTime: trEnd,
        expectedUserIds: [u1.id, u2.id],
        trainingOwnerIds: [owner.id],
        feedbackAnonymous: true,
        notifyOnCreate: false,
        remindBeforeMinutes: 0
      }
    });
    assert.equal(tr1.status, 200, tr1.text);
    const tr1Id = tr1.json.meeting.id;

    // 立即给 u1 补签（不签 u2），保证推反馈邀请优先仅发已签到人员
    const signRes = await mApi('POST', `/api/meetings/${tr1Id}/checkins/manual`, {
      cookie: adminCookie,
      body: { userId: u1.id, status: 'manual' }
    });
    assert.equal(signRes.status, 200);

    let inv1 = null;
    for (let i = 0; i < 20; i += 1) {
      inv1 = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Training Feedback') && x.template_card.main_title.desc === 'AI工具实战培训');
      if (inv1) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.ok(inv1, 'expected auto feedback invite card after training endTime');
    assert.equal(inv1.touser, 'wx_zs', 'should target checked-in attendee only');
    assert.ok(inv1.template_card.card_action.url.includes(`/feedback?id=${tr1Id}`));

    // u1 提交反馈 -> 目标人员(仅 u1)已全部交齐，立刻自动推送汇总卡给培训负责人 wx_hr
    const submit1 = await mApi('POST', `/api/feedback/${tr1Id}`, {
      cookie: u1Cookie,
      body: { overall: 5, takeaways: '效率翻倍', suggestions: '多讲实操案例' }
    });
    assert.equal(submit1.status, 200, submit1.text);
    assert.equal(submit1.json.summaryAutoSent, true);
    assert.equal(submit1.json.canEdit, false);
    assert.equal(submit1.json.editLockedReason, 'summary_sent');

    const sum1 = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Feedback Summary') && x.template_card.main_title.desc === 'AI工具实战培训');
    assert.ok(sum1, 'expected immediate summary push when all targets submitted');
    assert.equal(sum1.touser, 'wx_hr');
    assert.ok(sum1.template_card.sub_title_text.includes('已全部收齐'));
    assert.ok(sum1.template_card.sub_title_text.includes('满意度 5★'));
    assert.ok(JSON.stringify(sum1.template_card).includes('多讲实操案例'));
    assert.ok(!JSON.stringify(sum1.template_card).includes('张三'), 'anonymous summary must not leak name');

    // 汇总推送后，u1 再尝试修改必须被锁
    const lockedEdit = await mApi('POST', `/api/feedback/${tr1Id}`, {
      cookie: u1Cookie,
      body: { overall: 3 }
    });
    assert.equal(lockedEdit.status, 400);
    assert.equal(lockedEdit.json.code, 'summary_sent');

    // 场景 2：0 人签到兜底应到名单 [u1, u2] -> 超时自动发汇总 -> 仍允许补填 -> 负责人可一键催填未交与重推最新汇总
    const tr2 = await mApi('POST', '/api/meetings', {
      cookie: adminCookie,
      body: {
        title: '销售沟通技巧培训',
        meetingType: 'training',
        date: trDate,
        startTime: trStart,
        endTime: trEnd,
        expectedUserIds: [u1.id, u2.id],
        trainingOwnerIds: [owner.id],
        feedbackAnonymous: false,
        notifyOnCreate: false,
        remindBeforeMinutes: 0
      }
    });
    assert.equal(tr2.status, 200, tr2.text);
    const tr2Id = tr2.json.meeting.id;

    let inv2 = null;
    for (let i = 0; i < 20; i += 1) {
      inv2 = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Training Feedback') && x.template_card.main_title.desc === '销售沟通技巧培训');
      if (inv2) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.ok(inv2, 'expected fallback invite to expected attendees when 0 checkins');
    assert.equal(inv2.touser, 'wx_zs|wx_ls');

    // 等待超时自动汇总（测试环境 1200ms）
    let sum2 = null;
    for (let i = 0; i < 25; i += 1) {
      sum2 = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Feedback Summary') && x.template_card.main_title.desc === '销售沟通技巧培训');
      if (sum2) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.ok(sum2, 'expected timeout auto-summary to training owner');
    assert.equal(sum2.touser, 'wx_hr');
    assert.ok(sum2.template_card.sub_title_text.includes('满24小时汇总'));

    // 超时发完汇总后，未交的 u1 仍可补填（不锁死）
    const lateSubmit = await mApi('POST', `/api/feedback/${tr2Id}`, {
      cookie: u1Cookie,
      body: { overall: 4, suggestions: '补交反馈' }
    });
    assert.equal(lateSubmit.status, 200, lateSubmit.text);

    // 培训负责人点击「企微催填未交」-> 只催未交的 u2，不打扰已交的 u1
    const remindRes = await mApi('POST', `/api/meetings/${tr2Id}/notify`, {
      cookie: ownerCookie,
      body: { kind: 'feedback_remind' }
    });
    assert.equal(remindRes.status, 200, remindRes.text);
    assert.equal(remindRes.json.sentCount, 1);
    const remindCard = readSent().find((x) => x.template_card && x.template_card.main_title.title.includes('Feedback Reminder') && x.template_card.main_title.desc === '销售沟通技巧培训');
    assert.ok(remindCard);
    assert.equal(remindCard.touser, 'wx_ls');

    // 培训负责人点击「重推最新汇总」-> 再次向 wx_hr 推带实名与最新 1/2 进度的汇总卡片
    const repushRes = await mApi('POST', `/api/meetings/${tr2Id}/notify`, {
      cookie: ownerCookie,
      body: { kind: 'feedback_summary' }
    });
    assert.equal(repushRes.status, 200, repushRes.text);
    const allSum2 = readSent().filter((x) => x.template_card && x.template_card.main_title.title.includes('Feedback Summary') && x.template_card.main_title.desc === '销售沟通技巧培训');
    assert.equal(allSum2.length, 2);
    assert.ok(allSum2[1].template_card.sub_title_text.includes('已回收 1/2 份'));
    assert.ok(JSON.stringify(allSum2[1].template_card).includes('张三：补交反馈'));
  } finally {
    if (mockChild && mockChild.exitCode === null) {
      mockChild.kill();
      await Promise.race([
        new Promise((resolve) => mockChild.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, 2000))
      ]);
    }
    fs.rmSync(mockDir, { recursive: true, force: true });
  }
});

test('编辑有效时长只影响下一轮，当前双码和到期时间保持不变', async () => {
  const { cookie } = await loginAs('管理员');
  const body = { title: '时长测试', date: '2027-02-20', startTime: '09:00', endTime: '10:00', checkinStatus: 'open' };
  const created = await api('POST', '/api/meetings', { cookie, body });
  const url = '/api/meetings/' + created.json.meeting.id;
  const first = (await api('GET', url + '/qr', { cookie })).json;
  try {
    const edit = await api('PATCH', url, { cookie, body: { ...body, checkinValidMinutes: 30 } });
    assert.equal(edit.status, 200);
    assert.equal(edit.json.meeting.checkinValidMinutes, 30);
    assert.equal(edit.json.meeting.checkinWindow.validMinutes, first.validMinutes);
    const current = (await api('GET', url + '/qr', { cookie })).json;
    assert.equal(current.token, first.token);
    assert.equal(current.code, first.code);
    assert.equal(current.validMinutes, first.validMinutes);
    const next = (await api('POST', url + '/qr/rotate', { cookie })).json;
    assert.equal(next.validMinutes, 30);
    assert.notEqual(next.code, first.code);
  } finally {
    await api('DELETE', url, { cookie });
  }
});
