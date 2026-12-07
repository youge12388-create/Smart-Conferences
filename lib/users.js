'use strict';

function normalizeWecomUserId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isWecomUserIdTaken(users, wecomUserId, excludeUserId) {
  const expected = normalizeWecomUserId(wecomUserId);
  if (!expected) return false;
  return (users || []).some((user) =>
    user.id !== excludeUserId && normalizeWecomUserId(user.wecomUserId) === expected
  );
}

function findDuplicateWecomUserId(users) {
  const seen = new Set();
  for (const user of users || []) {
    const wecomUserId = normalizeWecomUserId(user.wecomUserId);
    if (!wecomUserId) continue;
    if (seen.has(wecomUserId)) return wecomUserId;
    seen.add(wecomUserId);
  }
  return '';
}

// 校验“当前本地账号”能否绑定企业微信账号。只返回结果，不写盘。
function validateCurrentUserWecomBinding(members, userId, wecomUserId) {
  const user = (members || []).find((item) => item.id === userId && item.active);
  const normalized = normalizeWecomUserId(wecomUserId);
  if (!user) return { error: 'local account unavailable' };
  if (!normalized) return { error: 'wecom user id unavailable' };
  const existing = normalizeWecomUserId(user.wecomUserId);
  if (existing === normalized) return { user, status: 'already-bound' };
  if (existing) return { error: 'local account already bound to another wecom user id' };
  if (isWecomUserIdTaken(members, normalized, user.id)) return { error: 'wecom user id already bound' };
  return { user, wecomUserId: normalized, status: 'ready' };
}

// 解析企业微信登录对应的本地成员；该函数不写入数据，便于调用方先备份再创建。
function resolveWecomLoginMember(members, wecomUserId) {
  const normalized = normalizeWecomUserId(wecomUserId);
  if (!normalized) return { error: 'wecom user id unavailable' };
  const user = (members || []).find((item) => normalizeWecomUserId(item.wecomUserId) === normalized);
  if (!user) return { status: 'new', wecomUserId: normalized };
  if (!user.active) return { error: 'wecom member disabled' };
  return { status: 'existing', user };
}

// 全量对账企业微信实时在职名单与本地成员表：
// - 自动同步新入职企微成员
// - 自动更新在职成员最新姓名、英文名与部门
// - 自动将已离职/已移出可见范围的企微绑定成员停用并标记 departed=true（不硬删除，保留历史签到统计）
// - 空名单保护与最后一名管理员保护，纯本地账号不受影响
function reconcileWecomMembers(localUsers, orgUsers, deptMap, options = {}) {
  const now = Number(options.now) || Date.now();
  const addMissing = options.addMissing !== false;
  const deactivateMissing = options.deactivateMissing !== false;
  const updateExisting = options.updateExisting !== false;
  const createUserId = typeof options.createUserId === 'function'
    ? options.createUserId
    : () => 'u_' + Math.random().toString(16).slice(2, 10);
  const createPasswordHash = typeof options.createPasswordHash === 'function'
    ? options.createPasswordHash
    : () => null;

  const orgById = new Map();
  for (const item of (orgUsers || [])) {
    const wid = normalizeWecomUserId(item && item.userid);
    if (!wid) continue;
    if (!orgById.has(wid)) {
      orgById.set(wid, {
        userid: wid,
        name: String(item.name || '').trim(),
        nameEn: String(item.nameEn || item.alias || '').trim(),
        departmentIds: Array.isArray(item.departmentIds) ? item.departmentIds : []
      });
    }
  }

  // 安全保护：企微返回空名单时拒绝批量停用，避免异常误伤全员
  if (!orgById.size) {
    return {
      changed: false,
      skippedReason: 'empty_wecom_org',
      added: [],
      updated: [],
      departed: [],
      reactivated: [],
      skippedAdmins: [],
      activeWecomCount: 0,
      syncedAt: now
    };
  }

  const localByWecom = new Map();
  for (const u of (localUsers || [])) {
    const wid = normalizeWecomUserId(u && u.wecomUserId);
    if (wid) localByWecom.set(wid, u);
  }

  const resolveDeptName = (info) => {
    if (!deptMap || !info || !Array.isArray(info.departmentIds) || !info.departmentIds.length) return '';
    for (const did of info.departmentIds) {
      const label = deptMap.get(did);
      if (label) return label;
    }
    return '';
  };

  const added = [];
  const updated = [];
  const departed = [];
  const reactivated = [];
  const skippedAdmins = [];

  for (const [wid, info] of orgById) {
    const deptName = resolveDeptName(info).slice(0, 80);
    const existing = localByWecom.get(wid);
    if (existing) {
      if (!updateExisting) continue;
      const fields = [];
      const nextName = (info.name || '').slice(0, 60);
      if (nextName && existing.name !== nextName) {
        existing.name = nextName;
        fields.push('name');
      }
      const nextNameEn = (info.nameEn || '').slice(0, 60);
      if (nextNameEn && existing.nameEn !== nextNameEn) {
        existing.nameEn = nextNameEn;
        fields.push('nameEn');
      }
      if (deptName && existing.department !== deptName) {
        existing.department = deptName;
        fields.push('department');
      }
      if (existing.departed) {
        existing.departed = false;
        existing.departedAt = 0;
        if (!existing.active) {
          existing.active = true;
          reactivated.push({ id: existing.id, name: existing.name, wecomUserId: wid });
        }
        fields.push('reactivated');
      }
      if (fields.length) {
        updated.push({ id: existing.id, name: existing.name, wecomUserId: wid, fields });
      }
    } else if (addMissing) {
      const user = {
        id: createUserId(),
        name: (info.name || wid).slice(0, 60),
        nameEn: (info.nameEn || '').slice(0, 60),
        department: deptName,
        wecomUserId: wid,
        role: 'member',
        active: true,
        departed: false,
        departedAt: 0,
        passwordHash: createPasswordHash(),
        createdAt: now
      };
      localUsers.push(user);
      localByWecom.set(wid, user);
      added.push({ id: user.id, name: user.name, wecomUserId: wid, department: user.department });
    }
  }

  if (deactivateMissing) {
    for (const u of (localUsers || [])) {
      const wid = normalizeWecomUserId(u && u.wecomUserId);
      if (!wid) continue; // 纯本地账号不参与企微离职判定
      if (orgById.has(wid)) continue;
      if (!u.active && u.departed) continue;

      if (u.role === 'admin' && u.active) {
        const activeAdminCount = localUsers.filter((x) => x.role === 'admin' && x.active).length;
        if (activeAdminCount <= 1) {
          skippedAdmins.push({ id: u.id, name: u.name, wecomUserId: wid });
          continue;
        }
      }

      u.active = false;
      u.departed = true;
      u.departedAt = u.departedAt || now;
      departed.push({ id: u.id, name: u.name, wecomUserId: wid, department: u.department || '' });
    }
  }

  return {
    changed: added.length > 0 || updated.length > 0 || departed.length > 0 || reactivated.length > 0,
    skippedReason: '',
    added,
    updated,
    departed,
    reactivated,
    skippedAdmins,
    activeWecomCount: orgById.size,
    syncedAt: now
  };
}

module.exports = {
  normalizeWecomUserId, isWecomUserIdTaken, findDuplicateWecomUserId,
  validateCurrentUserWecomBinding, resolveWecomLoginMember, reconcileWecomMembers
};
