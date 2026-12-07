'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const users = require('../lib/users');

test('normalizeWecomUserId trims values and accepts blanks', () => {
  assert.equal(users.normalizeWecomUserId('  ZhangWei  '), 'ZhangWei');
  assert.equal(users.normalizeWecomUserId(''), '');
  assert.equal(users.normalizeWecomUserId(null), '');
});

test('isWecomUserIdTaken ignores the current member and blank IDs', () => {
  const members = [
    { id: 'u1', wecomUserId: 'ZhangWei' },
    { id: 'u2', wecomUserId: 'LiNa' }
  ];
  assert.equal(users.isWecomUserIdTaken(members, ' ZhangWei '), true);
  assert.equal(users.isWecomUserIdTaken(members, 'ZhangWei', 'u1'), false);
  assert.equal(users.isWecomUserIdTaken(members, ''), false);
});

test('findDuplicateWecomUserId returns the duplicate non-blank ID', () => {
  assert.equal(users.findDuplicateWecomUserId([
    { wecomUserId: 'ZhangWei' },
    { wecomUserId: ' LiNa ' },
    { wecomUserId: 'LiNa' }
  ]), 'LiNa');
  assert.equal(users.findDuplicateWecomUserId([{ wecomUserId: '' }, { wecomUserId: 'ZhangWei' }]), '');
});


test('validateCurrentUserWecomBinding only allows a blank active local account to claim a unique id', () => {
  const members = [
    { id: 'u1', active: true, wecomUserId: '' },
    { id: 'u2', active: true, wecomUserId: 'LiNa' },
    { id: 'u3', active: false, wecomUserId: '' }
  ];
  const ready = users.validateCurrentUserWecomBinding(members, 'u1', ' ZhangWei ');
  assert.equal(ready.status, 'ready');
  assert.equal(ready.wecomUserId, 'ZhangWei');
  assert.equal(users.validateCurrentUserWecomBinding(members, 'u1', 'LiNa').error, 'wecom user id already bound');
  assert.equal(users.validateCurrentUserWecomBinding(members, 'u2', 'ZhangWei').error, 'local account already bound to another wecom user id');
  assert.equal(users.validateCurrentUserWecomBinding(members, 'u3', 'ZhangWei').error, 'local account unavailable');
});

test('resolveWecomLoginMember returns existing active members, rejects disabled ones, and prepares new members', () => {
  const members = [
    { id: 'u1', active: true, wecomUserId: 'ZhangWei' },
    { id: 'u2', active: false, wecomUserId: 'LiNa' }
  ];
  const existing = users.resolveWecomLoginMember(members, ' ZhangWei ');
  assert.equal(existing.status, 'existing');
  assert.equal(existing.user.id, 'u1');
  assert.equal(users.resolveWecomLoginMember(members, 'LiNa').error, 'wecom member disabled');
  const fresh = users.resolveWecomLoginMember(members, ' WangLei ');
  assert.equal(fresh.status, 'new');
  assert.equal(fresh.wecomUserId, 'WangLei');
  assert.equal(users.resolveWecomLoginMember(members, '').error, 'wecom user id unavailable');
});

test('reconcileWecomMembers 准确同步新增/更新/离职停用/复职恢复，并保护本地账号与最后管理员', () => {
  const localUsers = [
    { id: 'u_admin', name: '管理员', nameEn: 'Admin', department: '', wecomUserId: '', role: 'admin', active: true, departed: false, departedAt: 0 },
    { id: 'u_stay', name: '旧名字', nameEn: '', department: '旧部门', wecomUserId: 'stay1', role: 'member', active: true, departed: false, departedAt: 0 },
    { id: 'u_left', name: '离职同事', nameEn: '', department: '市场部', wecomUserId: 'left1', role: 'member', active: true, departed: false, departedAt: 0 },
    { id: 'u_return', name: '回归同事', nameEn: '', department: '研发部', wecomUserId: 'ret1', role: 'member', active: false, departed: true, departedAt: 1000 }
  ];
  const orgUsers = [
    { userid: 'stay1', name: '新名字', nameEn: 'NewName', departmentIds: [2] },
    { userid: 'ret1', name: '回归同事', nameEn: 'Back', departmentIds: [3] },
    { userid: 'new1', name: '新同事', nameEn: 'Fresh', departmentIds: [3] }
  ];
  const deptMap = new Map([[2, '产品部'], [3, '研发部']]);
  let seq = 1;
  const res = users.reconcileWecomMembers(localUsers, orgUsers, deptMap, {
    now: 2000,
    createUserId: () => 'u_new_' + (seq++),
    createPasswordHash: () => ({ salt: 's', hash: 'h' })
  });

  assert.equal(res.changed, true);
  assert.equal(res.added.length, 1);
  assert.equal(res.added[0].wecomUserId, 'new1');
  assert.equal(res.added[0].department, '研发部');
  assert.equal(res.departed.length, 1);
  assert.equal(res.departed[0].wecomUserId, 'left1');
  assert.equal(res.reactivated.length, 1);
  assert.equal(res.reactivated[0].wecomUserId, 'ret1');

  const stay = localUsers.find((u) => u.id === 'u_stay');
  assert.equal(stay.name, '新名字');
  assert.equal(stay.nameEn, 'NewName');
  assert.equal(stay.department, '产品部');

  const left = localUsers.find((u) => u.id === 'u_left');
  assert.equal(left.active, false);
  assert.equal(left.departed, true);
  assert.equal(left.departedAt, 2000);

  const ret = localUsers.find((u) => u.id === 'u_return');
  assert.equal(ret.active, true);
  assert.equal(ret.departed, false);

  // 纯本地管理员未绑定企微，不受影响
  const admin = localUsers.find((u) => u.id === 'u_admin');
  assert.equal(admin.active, true);
  assert.equal(admin.departed, false);

  // 空名单安全保护：不误杀任何人
  const emptyRes = users.reconcileWecomMembers(localUsers, [], deptMap, { now: 3000 });
  assert.equal(emptyRes.changed, false);
  assert.equal(emptyRes.skippedReason, 'empty_wecom_org');
  assert.equal(localUsers.find((u) => u.id === 'u_stay').active, true);
});

test('reconcileWecomMembers 不会自动停用系统最后一名活跃管理员', () => {
  const localUsers = [
    { id: 'u_only_admin', name: '企微管理员', wecomUserId: 'boss1', role: 'admin', active: true, departed: false, departedAt: 0 }
  ];
  const res = users.reconcileWecomMembers(localUsers, [{ userid: 'other1', name: '员工', departmentIds: [] }], new Map(), { now: 5000 });
  assert.equal(res.departed.length, 0);
  assert.equal(res.skippedAdmins.length, 1);
  assert.equal(localUsers[0].active, true);
});
