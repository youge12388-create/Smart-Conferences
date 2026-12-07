/* ============================================================
   MeetingSign 企业微信会议签到台 - 主管理台前端脚本（零依赖）
   ============================================================ */
(function () {
  'use strict';

  const { t, getLang, setLang, applyI18n } = window.I18N;

  const ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17h3v3M20 14v3h-3"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h4"/>',
    user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    pulse: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'
  };

  function icon(name, cls = 'ico ico-sm') {
    return `<svg class="${cls}" viewBox="0 0 24 24">${ICONS[name] || ''}</svg>`;
  }

  function avatarColorIndex(name) {
    const s = String(name || '?').trim();
    let hash = 0;
    for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return hash % 6;
  }

  function avatarHtml(name, sizeCls = '') {
    const s = String(name || '?').trim();
    const ch = (s[0] || '?').toUpperCase();
    return `<span class="avatar av-${avatarColorIndex(s)} ${sizeCls}">${esc(ch)}</span>`;
  }

  function fileBadgeInfo(name) {
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return { cls: 'fb-pdf', label: 'PDF' };
    if (ext === 'doc' || ext === 'docx') return { cls: 'fb-doc', label: 'DOC' };
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { cls: 'fb-xls', label: ext === 'csv' ? 'CSV' : 'XLS' };
    if (ext === 'ppt' || ext === 'pptx') return { cls: 'fb-ppt', label: 'PPT' };
    if (ext === 'md' || ext === 'txt') return { cls: 'fb-md', label: ext.toUpperCase() };
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return { cls: 'fb-img', label: 'IMG' };
    return { cls: 'fb-zip', label: (ext || 'FILE').slice(0, 4).toUpperCase() };
  }

  const state = {
    authenticated: false,
    me: '',
    user: null,
    users: [],
    meetings: [],
    meta: { defaultQrMode: 'dynamic', defaultQrRefreshSeconds: 60, defaultLateGraceMinutes: 10 },
    auditLogs: [],
    wecomEnabled: false,
    activeTab: 'meetings',
    statusFilter: '',
    statsScope: 'all',
    formExpectedIds: new Set(),
    formRecorderIds: new Set(),
    detailMeetingId: '',
    detailTab: 'checkins',
    detailRecordFilter: 'all',
    minutesEditing: false,
    manualKind: 'member',
    orgTarget: 'expected',
    orgData: null,
    orgSelected: new Set(),
    sse: null,
    deepLinkHandled: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function toast(msg, isErr) {
    const el = document.createElement('div');
    el.className = 'toast' + (isErr ? ' error' : '');
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  async function api(method, url, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function formatDateTime(ms) {
    if (!ms) return '-';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function formatTimeSec(ms) {
    if (!ms) return '-';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function formatFileSize(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function canPreviewExt(name) {
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    return ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'txt', 'md'].includes(ext);
  }

  function userName(id) {
    const u = state.users.find((x) => x.id === id);
    if (!u) return id || '-';
    return getLang() === 'en' && u.nameEn ? `${u.nameEn} (${u.name})` : u.name;
  }

  function shortUserName(u) {
    if (!u) return '-';
    return getLang() === 'en' && u.nameEn ? u.nameEn : u.name;
  }

  function statusPill(st) {
    const cls = st === 'open' ? 'pill-open' : (st === 'pending' ? 'pill-pending' : 'pill-closed');
    return `<span class="pill ${cls}">${esc(t('st_' + st))}</span>`;
  }

  function recordStatusPill(st) {
    const map = { ontime: 'pill-ok', late: 'pill-late', manual: 'pill-manual', leave: 'pill-leave', absent: 'pill-absent' };
    return `<span class="pill ${map[st] || 'pill-muted'}">${esc(t('rec_' + st))}</span>`;
  }

  function kpiCardHtml(label, value, { valueCls = '', iconName = 'calendar', iconCls = '' } = {}) {
    return `
      <div class="kpi-card">
        <div>
          <div class="kpi-label">${esc(label)}</div>
          <div class="kpi-value ${valueCls}">${esc(value)}</div>
        </div>
        <span class="kpi-icon ${iconCls}">${icon(iconName, 'ico')}</span>
      </div>
    `;
  }

  function emptyStateHtml(text) {
    return `<span class="empty-icon">${icon('inbox', 'ico ico-lg')}</span><div>${esc(text)}</div>`;
  }

  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModal(id) { $(id).classList.add('hidden'); }

  /* ------------------------------ 初始化与实时同步 ------------------------------ */

  function updateMeBadge() {
    if (!state.user) return;
    const display = shortUserName(state.user);
    $('meName').textContent = display;
    const av = $('meAvatar');
    av.className = `avatar av-${avatarColorIndex(state.user.name)}`;
    av.textContent = (String(state.user.name || '?').trim()[0] || '?').toUpperCase();
  }

  async function bootstrap() {
    try {
      const data = await api('GET', '/api/bootstrap');
      state.wecomEnabled = !!(data.wecom && data.wecom.enabled);
      if (data.meta) state.meta = data.meta;

      if (!data.authenticated) {
        state.authenticated = false;
        $('app').classList.add('hidden');
        $('loginOverlay').classList.remove('hidden');
        $('wecomLoginWrap').classList.toggle('hidden', !state.wecomEnabled);
        return;
      }

      state.authenticated = true;
      state.me = data.me;
      state.user = data.user;
      state.users = data.users || [];
      state.meetings = data.meetings || [];
      state.auditLogs = data.auditLogs || [];

      $('loginOverlay').classList.add('hidden');
      $('app').classList.remove('hidden');

      const isAdmin = state.user && state.user.role === 'admin';
      $('navMembers').classList.toggle('hidden', !isAdmin);
      $('mnavMembers').classList.toggle('hidden', !isAdmin);
      $('navAudit').classList.toggle('hidden', !isAdmin);
      $('adminFootLinks').classList.toggle('hidden', !isAdmin);
      $('importWecomMemberBtn').classList.toggle('hidden', !state.wecomEnabled);
      $('pickExpectedWecomBtn').classList.toggle('hidden', !state.wecomEnabled);
      updateMeBadge();

      renderFilterSelects();
      renderAll();
      connectSse();
      handleDeepLink();
    } catch (e) {
      toast(e.message || t('opFailed'), true);
    }
  }

  function handleDeepLink() {
    if (state.deepLinkHandled) return;
    state.deepLinkHandled = true;
    const params = new URLSearchParams(location.search);
    const mid = params.get('meeting');
    const view = params.get('view');
    if (mid && state.meetings.some((m) => m.id === mid)) {
      openDetailModal(mid, view === 'minutes' ? 'minutes' : 'checkins');
    }
  }

  function connectSse() {
    if (state.sse) return;
    const es = new EventSource('/api/events');
    state.sse = es;
    es.addEventListener('connected', () => {
      $('connBadge').classList.remove('offline');
      $('connText').textContent = t('connected');
    });
    es.addEventListener('changed', () => { refreshData(); });
    es.addEventListener('checkin', () => { refreshData(); });
    es.onerror = () => {
      $('connBadge').classList.add('offline');
      $('connText').textContent = t('disconnected');
    };
  }

  let refreshPromise = null;
  let refreshQueued = false;
  async function refreshData() {
    if (!state.authenticated) return;
    if (refreshPromise) {
      refreshQueued = true;
      return refreshPromise;
    }
    refreshPromise = (async () => {
      do {
        refreshQueued = false;
        try {
          const data = await api('GET', '/api/bootstrap');
          if (!data.authenticated) {
            location.reload();
            return;
          }
          state.user = data.user;
          state.users = data.users || [];
          state.meetings = data.meetings || [];
          state.meta = data.meta || state.meta;
          state.auditLogs = data.auditLogs || [];
          updateMeBadge();
          renderAll();
          if (state.detailMeetingId && !$('detailModal').classList.contains('hidden')) {
            renderDetailModal();
          }
        } catch (e) { /* 静默重试 */ }
      } while (refreshQueued);
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  /* ------------------------------ 导航与筛选 ------------------------------ */

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.nav-item, .mnav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === tab);
    });
    document.querySelectorAll('.tab').forEach((sec) => {
      sec.classList.toggle('active', sec.id === 'tab-' + tab);
    });
    $('pageTitle').textContent = t('nav_' + tab);
    closeSidebar();
    renderAll();
  }

  function closeSidebar() {
    $('sidebar').classList.remove('open');
    $('sidebarBackdrop').classList.remove('show');
  }

  function renderFilterSelects() {
    const prevMin = $('fMinutes').value;
    $('fMinutes').innerHTML = `
      <option value="">${esc(t('filterMinutesAll'))}</option>
      <option value="pending">${esc(t('minutesPending'))}</option>
      <option value="uploaded">${esc(t('minutesUploaded'))}</option>
    `;
    if (prevMin) $('fMinutes').value = prevMin;
    document.querySelectorAll('#statusFilterSeg .seg-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.fstatus === state.statusFilter);
    });
  }

  function renderAll() {
    if (!state.authenticated) return;
    renderMeetingsTab();
    if (state.activeTab === 'mine') renderMineTab();
    if (state.activeTab === 'stats') renderStatsTab();
    if (state.activeTab === 'members') renderMembersTab();
    if (state.activeTab === 'audit') renderAuditTab();
  }

  /* ------------------------------ Tab 1: 会议签到 ------------------------------ */

  function sortedMeetings(list) {
    const order = { open: 0, pending: 1, closed: 2 };
    return [...list].sort((a, b) => {
      if (order[a.checkinStatus] !== order[b.checkinStatus]) {
        return order[a.checkinStatus] - order[b.checkinStatus];
      }
      return `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`);
    });
  }

  function renderMeetingsTab() {
    const today = todayStr();
    const todayCount = state.meetings.filter((m) => m.date === today).length;
    const openCount = state.meetings.filter((m) => m.checkinStatus === 'open').length;
    const totalCheckins = state.meetings.reduce((sum, m) => sum + ((m.stats && m.stats.presentCount) || 0), 0);
    const pendingMinutes = state.meetings.filter((m) => !(m.stats && m.stats.minutesUploaded)).length;

    $('kpiGrid').innerHTML = [
      kpiCardHtml(t('kpiTodayMeetings'), todayCount, { iconName: 'calendar', iconCls: 'blue' }),
      kpiCardHtml(t('kpiOpenMeetings'), openCount, { valueCls: 'accent', iconName: 'pulse', iconCls: 'emerald' }),
      kpiCardHtml(t('kpiTotalCheckins'), totalCheckins, { iconName: 'users' }),
      kpiCardHtml(t('kpiPendingMinutes'), pendingMinutes, { valueCls: pendingMinutes > 0 ? 'amber' : '', iconName: 'file', iconCls: 'amber' })
    ].join('');

    const stFilter = state.statusFilter;
    const minFilter = $('fMinutes').value;
    const fromDate = $('fFrom').value;
    const toDate = $('fTo').value;
    const kw = $('fSearch').value.trim().toLowerCase();

    const filtered = sortedMeetings(state.meetings).filter((m) => {
      if (stFilter && m.checkinStatus !== stFilter) return false;
      if (minFilter === 'uploaded' && !(m.stats && m.stats.minutesUploaded)) return false;
      if (minFilter === 'pending' && (m.stats && m.stats.minutesUploaded)) return false;
      if (fromDate && m.date < fromDate) return false;
      if (toDate && m.date > toDate) return false;
      if (kw) {
        const hay = `${m.title} ${m.location} ${m.hostName} ${m.agenda}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const listEl = $('meetingList');
    const emptyEl = $('meetingEmpty');
    if (!filtered.length) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      emptyEl.innerHTML = emptyStateHtml(state.meetings.length ? t('emptyFiltered') : t('emptyMeetings'));
      return;
    }
    emptyEl.classList.add('hidden');

    listEl.innerHTML = filtered.map((m) => {
      const st = m.stats || {};
      const pct = st.expectedCount > 0 ? Math.min(100, Math.round((st.expectedPresentCount / st.expectedCount) * 100)) : (st.presentCount > 0 ? 100 : 0);
      const progressText = st.expectedCount > 0
        ? (st.presentCount !== st.expectedPresentCount
          ? `${t('statPresent')} ${st.presentCount} (${st.expectedPresentCount}/${st.expectedCount} · ${st.attendanceRate}%)`
          : `${st.expectedPresentCount}/${st.expectedCount} (${st.attendanceRate}%)`)
        : `${t('presentCountLabel', { n: st.presentCount || 0 })} · ${t('openCheckinMode')}`;
      const minPill = st.minutesUploaded
        ? `<span class="pill pill-ok">${icon('file', 'ico ico-sm')}<span>${esc(t('minutesUploaded'))}${st.attachmentCount ? ` (${st.attachmentCount})` : ''}</span></span>`
        : `<span class="pill pill-muted">${esc(t('minutesPending'))}</span>`;
      const myPill = m.myCheckin ? recordStatusPill(m.myCheckin.status) : '';
      const qrTag = m.qrMode === 'dynamic'
        ? t('qrModeTagDynamic', { n: m.qrRefreshSeconds })
        : t('qrModeTagStatic');

      return `
        <div class="meeting-card st-${esc(m.checkinStatus)}">
          <div class="meeting-main">
            <div class="meeting-head">
              ${statusPill(m.checkinStatus)}
              <span class="meeting-title" data-open-detail="${esc(m.id)}">${esc(m.title)}</span>
              ${minPill}
              ${myPill}
            </div>
            <div class="meeting-meta">
              <span class="meta-item">${icon('calendar')}<span class="tabular">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</span></span>
              ${m.location ? `<span class="meta-item">${icon('pin')}<span>${esc(m.location)}</span></span>` : ''}
              ${m.hostName ? `<span class="meta-item">${icon('mic')}<span>${esc(m.hostName)}</span></span>` : ''}
              <span class="meta-item">${icon(m.qrMode === 'dynamic' ? 'shield' : 'qr')}<span>${esc(qrTag)}</span></span>
            </div>
            <div class="meeting-progress">
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
              <span class="progress-text">${esc(progressText)}${st.lateCount ? ` · ${esc(t('rec_late'))} ${st.lateCount}` : ''}</span>
            </div>
          </div>
          <div class="meeting-actions">
            ${m.canManage ? `<a class="btn btn-soft btn-sm" href="/screen?id=${encodeURIComponent(m.id)}" target="_blank" rel="noopener">${icon('qr')}<span>${esc(t('openScreen'))}</span></a>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-open-minutes="${esc(m.id)}">${icon('file')}<span>${esc(t('tabMinutes'))}</span></button>
            <button type="button" class="btn btn-primary btn-sm" data-open-detail="${esc(m.id)}">${esc(t('viewDetail'))}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ------------------------------ Tab 2: 我的记录 ------------------------------ */

  function renderMineTab() {
    const meId = state.me;
    const mine = sortedMeetings(state.meetings).filter((m) =>
      m.myCheckin ||
      (m.expectedUserIds || []).includes(meId) ||
      m.organizerId === meId ||
      (m.recorderIds || []).includes(meId)
    );

    const joined = mine.filter((m) => m.myCheckin && m.myCheckin.status !== 'leave');
    const ontime = joined.filter((m) => m.myCheckin.status === 'ontime').length;
    const late = joined.filter((m) => m.myCheckin.status === 'late').length;
    const minutesReady = mine.filter((m) => m.stats && m.stats.minutesUploaded).length;

    $('mineKpiGrid').innerHTML = [
      kpiCardHtml(t('mineMeetingsCount'), joined.length, { valueCls: 'accent', iconName: 'calendar', iconCls: 'emerald' }),
      kpiCardHtml(t('mineOntimeCount'), ontime, { iconName: 'checkCircle', iconCls: 'blue' }),
      kpiCardHtml(t('mineLateCount'), late, { valueCls: late > 0 ? 'amber' : '', iconName: 'clock', iconCls: 'amber' }),
      kpiCardHtml(t('mineMinutesReady'), minutesReady, { iconName: 'file' })
    ].join('');

    const tbody = $('mineTbody');
    if (!mine.length) {
      tbody.innerHTML = '';
      $('mineEmpty').classList.remove('hidden');
      $('mineEmpty').innerHTML = emptyStateHtml(t('mineEmpty'));
      return;
    }
    $('mineEmpty').classList.add('hidden');
    tbody.innerHTML = mine.map((m) => {
      const rec = m.myCheckin;
      const stHtml = rec ? recordStatusPill(rec.status) : recordStatusPill('absent');
      const minHtml = (m.stats && m.stats.minutesUploaded)
        ? `<span class="pill pill-ok">${esc(t('minutesUploaded'))}</span>`
        : `<span class="pill pill-muted">${esc(t('minutesPending'))}</span>`;
      return `
        <tr>
          <td><strong>${esc(m.title)}</strong>${m.location ? `<div class="muted" style="font-size:12px">${esc(m.location)}</div>` : ''}</td>
          <td class="mono">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</td>
          <td>${stHtml}</td>
          <td class="mono">${rec ? esc(formatDateTime(rec.checkedAt)) : '-'}</td>
          <td>${minHtml}</td>
          <td style="text-align:right;white-space:nowrap">
            <button type="button" class="btn btn-ghost btn-sm" data-open-minutes="${esc(m.id)}">${esc(t('viewMinutes'))}</button>
            <button type="button" class="btn btn-soft btn-sm" data-open-detail="${esc(m.id)}">${esc(t('viewDetail'))}</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  /* ------------------------------ Tab 3: 统计报表 ------------------------------ */

  function meetingsInScope(scope) {
    if (scope === 'all') return state.meetings;
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    let start = '0000-00-00';
    if (scope === 'month') start = `${y}-${String(m).padStart(2, '0')}-01`;
    else if (scope === '3m') {
      const d = new Date(now.getTime() - 90 * 86400000);
      start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } else if (scope === 'year') start = `${y}-01-01`;
    return state.meetings.filter((x) => x.date >= start);
  }

  function renderStatsTab() {
    const list = sortedMeetings(meetingsInScope(state.statsScope));
    const totalMeetings = list.length;
    const totalAttend = list.reduce((s, m) => s + ((m.stats && m.stats.presentCount) || 0), 0);
    const rateList = list.map((m) => m.stats && m.stats.attendanceRate).filter((v) => typeof v === 'number');
    const avgAttendRate = rateList.length ? Math.round(rateList.reduce((a, b) => a + b, 0) / rateList.length) + '%' : '-';
    const ontimeSum = list.reduce((s, m) => s + ((m.stats && m.stats.ontimeCount) || 0), 0);
    const lateSum = list.reduce((s, m) => s + ((m.stats && m.stats.lateCount) || 0), 0);
    const avgOntimeRate = (ontimeSum + lateSum) > 0 ? Math.round((ontimeSum / (ontimeSum + lateSum)) * 100) + '%' : '-';
    const minDone = list.filter((m) => m.stats && m.stats.minutesUploaded).length;
    const minRate = totalMeetings > 0 ? Math.round((minDone / totalMeetings) * 100) + '%' : '-';

    $('statsKpiGrid').innerHTML = [
      kpiCardHtml(t('statTotalMeetings'), totalMeetings, { iconName: 'calendar', iconCls: 'blue' }),
      kpiCardHtml(t('statTotalAttend'), totalAttend, { valueCls: 'accent', iconName: 'users', iconCls: 'emerald' }),
      kpiCardHtml(`${t('statAvgAttendRate')} / ${t('statAvgOntimeRate')}`, `${avgAttendRate} / ${avgOntimeRate}`, { iconName: 'checkCircle' }),
      kpiCardHtml(t('statMinutesRate'), minRate, { valueCls: 'amber', iconName: 'file', iconCls: 'amber' })
    ].join('');

    $('statsMeetingTbody').innerHTML = list.length
      ? list.map((m) => {
        const st = m.stats || {};
        const att = st.expectedCount > 0
          ? (st.presentCount !== st.expectedPresentCount
            ? `${t('statPresent')} ${st.presentCount} (${st.expectedPresentCount}/${st.expectedCount} · ${st.attendanceRate}%)`
            : `${st.expectedPresentCount}/${st.expectedCount} (${st.attendanceRate}%)`)
          : `${st.presentCount}`;
        return `
          <tr>
            <td><strong>${esc(m.title)}</strong></td>
            <td class="mono">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</td>
            <td class="tabular">${esc(att)}</td>
            <td class="tabular">${st.lateCount || 0}</td>
            <td>${st.minutesUploaded ? `<span class="pill pill-ok">${esc(t('minutesUploaded'))}</span>` : `<span class="pill pill-muted">${esc(t('minutesPending'))}</span>`}</td>
            <td style="text-align:right"><a class="btn btn-ghost btn-sm" href="/api/meetings/${encodeURIComponent(m.id)}/export.csv?lang=${encodeURIComponent(getLang())}">${icon('download')}<span>${esc(t('exportCsv'))}</span></a></td>
          </tr>
        `;
      }).join('')
      : `<tr><td colspan="6" class="empty">${esc(t('emptyFiltered'))}</td></tr>`;

    const perUser = new Map();
    for (const u of state.users) perUser.set(u.id, { user: u, joined: 0, ontime: 0, late: 0, absent: 0 });
    for (const m of list) {
      const st = m.stats || {};
      for (const r of (m.checkins || [])) {
        if (!r.userId || !perUser.has(r.userId) || r.status === 'leave') continue;
        const row = perUser.get(r.userId);
        row.joined += 1;
        if (r.status === 'ontime') row.ontime += 1;
        else if (r.status === 'late') row.late += 1;
      }
      for (const absId of (st.absentUserIds || [])) {
        if (perUser.has(absId)) perUser.get(absId).absent += 1;
      }
    }
    const rows = [...perUser.values()]
      .filter((x) => x.joined > 0 || x.absent > 0)
      .sort((a, b) => b.joined - a.joined || b.late - a.late);

    $('statsMemberTbody').innerHTML = rows.length
      ? rows.map((x) => `
        <tr>
          <td><span class="person-cell">${avatarHtml(x.user.name, 'avatar-sm')}<strong>${esc(shortUserName(x.user))}</strong></span></td>
          <td>${esc(x.user.department || '-')}</td>
          <td class="tabular"><strong>${x.joined}</strong></td>
          <td class="tabular">${x.ontime}</td>
          <td class="tabular">${x.late ? `<span class="pill pill-late">${x.late}</span>` : '0'}</td>
          <td class="tabular">${x.absent ? `<span class="pill pill-absent">${x.absent}</span>` : '0'}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="6" class="empty">${esc(t('emptyFiltered'))}</td></tr>`;
  }

  function exportSummaryCsv() {
    const list = sortedMeetings(meetingsInScope(state.statsScope));
    const isEn = getLang() === 'en';
    const headers = isEn
      ? ['Title', 'Date', 'Time', 'Room', 'Expected', 'Present', 'OnTime', 'Late', 'Absent', 'AttendanceRate', 'Minutes']
      : ['会议名称', '日期', '时间', '地点', '应到', '实到', '准时', '迟到', '未到', '出勤率', '纪要状态'];
    const escCell = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    const rows = [headers, ...list.map((m) => {
      const st = m.stats || {};
      return [
        m.title, m.date, `${m.startTime}-${m.endTime}`, m.location || '',
        st.expectedCount || 0, st.presentCount || 0, st.ontimeCount || 0,
        st.lateCount || 0, st.absentCount || 0,
        st.attendanceRate != null ? st.attendanceRate + '%' : '-',
        st.minutesUploaded ? t('minutesUploaded') : t('minutesPending')
      ];
    })];
    const csv = '\uFEFF' + rows.map((r) => r.map(escCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `meetingsign-summary-${todayStr()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ------------------------------ Tab 4: 成员管理 ------------------------------ */

  function renderMembersTab() {
    $('memberTbody').innerHTML = state.users.map((u) => `
      <tr>
        <td><span class="person-cell">${avatarHtml(u.name, 'avatar-sm')}<strong>${esc(u.name)}</strong></span></td>
        <td>${esc(u.nameEn || '-')}</td>
        <td>${esc(u.department || '-')}</td>
        <td><span class="pill ${u.role === 'admin' ? 'pill-open' : 'pill-muted'}">${esc(u.role === 'admin' ? t('roleAdmin') : t('roleMember'))}</span></td>
        <td>${u.wecomUserId ? `<span class="pill pill-ok">${esc(u.wecomUserId)}</span>` : `<span class="muted">${esc(t('unbound'))}</span>`}</td>
        <td><span class="pill ${u.active ? 'pill-ok' : 'pill-closed'}">${u.active ? t('mActive') : 'Off'}</span></td>
        <td style="text-align:right;white-space:nowrap">
          <button type="button" class="btn btn-ghost btn-sm" data-edit-member="${esc(u.id)}">${esc(t('edit'))}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-reset-pwd="${esc(u.id)}">${esc(t('resetPwd'))}</button>
          ${u.id !== state.me ? `<button type="button" class="btn btn-danger btn-sm" data-del-member="${esc(u.id)}">${esc(t('delete'))}</button>` : ''}
        </td>
      </tr>
    `).join('');
  }

  /* ------------------------------ Tab 5: 操作审计 ------------------------------ */

  function renderAuditTab() {
    const tbody = $('auditTbody');
    if (!state.auditLogs.length) {
      tbody.innerHTML = '';
      $('auditEmpty').classList.remove('hidden');
      return;
    }
    $('auditEmpty').classList.add('hidden');
    tbody.innerHTML = state.auditLogs.slice(0, 200).map((a) => `
      <tr>
        <td class="mono" style="white-space:nowrap">${esc(formatDateTime(a.at))}</td>
        <td>${esc(a.actorName || '-')}</td>
        <td class="mono">${esc(a.action)}</td>
        <td class="mono">${esc(a.target || '-')}</td>
        <td>${esc(a.details || '-')}</td>
      </tr>
    `).join('');
  }

  /* ------------------------------ 发起/编辑会议弹窗 ------------------------------ */

  function renderMeetingFormChips() {
    const activeUsers = state.users.filter((u) => u.active);
    $('mExpectedChips').innerHTML = activeUsers.map((u) => `
      <span class="chip ${state.formExpectedIds.has(u.id) ? 'selected' : ''}" data-toggle-expected="${esc(u.id)}">
        ${esc(shortUserName(u))}${u.department ? ` · ${esc(u.department)}` : ''}
      </span>
    `).join('') || `<span class="muted">-</span>`;

    $('mRecorderChips').innerHTML = activeUsers.map((u) => `
      <span class="chip ${state.formRecorderIds.has(u.id) ? 'selected' : ''}" data-toggle-recorder="${esc(u.id)}">
        ${esc(shortUserName(u))}
      </span>
    `).join('') || `<span class="muted">-</span>`;
  }

  function updateQrRefreshVisibility() {
    $('mQrRefreshField').classList.toggle('hidden', $('mQrMode').value !== 'dynamic');
  }

  function openMeetingModal(meeting) {
    const isEdit = !!meeting;
    $('meetingModalTitle').textContent = t(isEdit ? 'editMeetingTitle' : 'createMeetingTitle');
    $('mId').value = isEdit ? meeting.id : '';
    $('mTitle').value = isEdit ? meeting.title : '';
    $('mDate').value = isEdit ? meeting.date : todayStr();
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const hhEnd = String(Math.min(23, now.getHours() + 1)).padStart(2, '0');
    $('mStart').value = isEdit ? meeting.startTime : `${hh}:00`;
    $('mEnd').value = isEdit ? meeting.endTime : `${hhEnd}:00`;
    $('mLocation').value = isEdit ? (meeting.location || '') : '';
    $('mHost').value = isEdit ? (meeting.hostName || '') : (state.user ? state.user.name : '');
    $('mStatus').value = isEdit ? meeting.checkinStatus : 'open';
    $('mQrMode').value = isEdit ? meeting.qrMode : (state.meta.defaultQrMode || 'dynamic');
    $('mQrRefresh').value = isEdit ? meeting.qrRefreshSeconds : (state.meta.defaultQrRefreshSeconds || 60);
    $('mLateGrace').value = isEdit ? meeting.lateGraceMinutes : (state.meta.defaultLateGraceMinutes || 10);
    $('mAllowWalkIn').checked = isEdit ? meeting.allowWalkIn !== false : true;
    $('mAgenda').value = isEdit ? (meeting.agenda || '') : '';

    state.formExpectedIds = new Set(isEdit ? (meeting.expectedUserIds || []) : []);
    state.formRecorderIds = new Set(isEdit ? (meeting.recorderIds || []) : []);
    renderMeetingFormChips();
    updateQrRefreshVisibility();
    openModal('meetingModal');
  }

  /* ------------------------------ 会议详情、签到与纪要工作台 ------------------------------ */

  function currentDetailMeeting() {
    return state.meetings.find((m) => m.id === state.detailMeetingId) || null;
  }

  function openDetailModal(meetingId, tab = 'checkins') {
    state.detailMeetingId = meetingId;
    state.detailTab = tab;
    state.detailRecordFilter = 'all';
    state.minutesEditing = false;
    openModal('detailModal');
    renderDetailModal();
  }

  function renderDetailModal() {
    const m = currentDetailMeeting();
    if (!m) { closeModal('detailModal'); return; }
    const st = m.stats || {};

    const recordersText = (m.recorderIds || []).map(userName).join('、') || '-';
    const toggleLabel = m.checkinStatus === 'open' ? t('closeCheckin') : (m.checkinStatus === 'closed' ? t('reopenCheckin') : t('startCheckin'));
    const nextStatus = m.checkinStatus === 'open' ? 'closed' : 'open';

    $('detailSummary').innerHTML = `
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          ${statusPill(m.checkinStatus)}
          <span class="pill pill-muted">${icon(m.qrMode === 'dynamic' ? 'shield' : 'qr')}<span>${esc(m.qrMode === 'dynamic' ? t('qrModeTagDynamic', { n: m.qrRefreshSeconds }) : t('qrModeTagStatic'))}</span></span>
          <span class="pill pill-muted">${icon('clock')}<span>${esc(t('graceLabel', { n: m.lateGraceMinutes }))}</span></span>
        </div>
        <div class="detail-title">${esc(m.title)}</div>
        <div class="detail-meta-list">
          <span class="meta-item">${icon('calendar')}<span class="tabular">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</span></span>
          ${m.location ? `<span class="meta-item">${icon('pin')}<span>${esc(m.location)}</span></span>` : ''}
          ${m.hostName ? `<span class="meta-item">${icon('mic')}<span>${esc(t('hostLabel'))}: ${esc(m.hostName)}</span></span>` : ''}
          <span class="meta-item">${icon('user')}<span>${esc(t('organizerLabel'))}: ${esc(userName(m.organizerId))}</span></span>
          <span class="meta-item">${icon('edit')}<span>${esc(t('recordersLabel'))}: ${esc(recordersText)}</span></span>
        </div>
      </div>
      ${m.agenda ? `<div class="detail-agenda">${esc(m.agenda)}</div>` : ''}
      <div class="detail-toolbar">
        ${m.canManage ? `<a class="btn btn-primary btn-sm" href="/screen?id=${encodeURIComponent(m.id)}" target="_blank" rel="noopener">${icon('qr')}<span>${esc(t('openScreen'))}</span></a>` : ''}
        ${m.canManage ? `<button type="button" class="btn ${m.checkinStatus === 'open' ? 'btn-amber' : 'btn-soft'} btn-sm" data-set-status="${esc(nextStatus)}">${esc(toggleLabel)}</button>` : ''}
        <a class="btn btn-ghost btn-sm" href="/api/meetings/${encodeURIComponent(m.id)}/export.csv?lang=${encodeURIComponent(getLang())}">${icon('download')}<span>${esc(t('exportCsv'))}</span></a>
        ${m.canManage ? `<button type="button" class="btn btn-ghost btn-sm" id="detailEditBtn">${icon('edit')}<span>${esc(t('edit'))}</span></button>` : ''}
        ${m.canManage ? `<button type="button" class="btn btn-danger btn-sm" id="detailDeleteBtn">${icon('trash')}<span>${esc(t('delete'))}</span></button>` : ''}
      </div>
    `;

    document.querySelectorAll('#detailTabSeg .seg-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dtab === state.detailTab);
    });
    $('detailCheckinsPane').classList.toggle('hidden', state.detailTab !== 'checkins');
    $('detailMinutesPane').classList.toggle('hidden', state.detailTab !== 'minutes');

    const extra = [];
    if (state.detailTab === 'checkins' && m.canManage) {
      extra.push(`<button type="button" class="btn btn-soft btn-sm" id="openManualBtn">${icon('userPlus')}<span>${esc(t('manualCheckinBtn'))}</span></button>`);
      if (state.wecomEnabled && st.absentCount > 0) {
        extra.push(`<button type="button" class="btn btn-ghost btn-sm" data-wecom-notify="remind">${icon('bell')}<span>${esc(t('notifyAbsentBtn'))}</span></button>`);
      }
    }
    if (state.detailTab === 'minutes' && m.canManage && state.wecomEnabled && st.minutesUploaded) {
      extra.push(`<button type="button" class="btn btn-soft btn-sm" data-wecom-notify="minutes">${icon('send')}<span>${esc(t('notifyMinutesBtn'))}</span></button>`);
    }
    $('detailTabExtraActions').innerHTML = extra.join('');

    if (state.detailTab === 'checkins') renderDetailCheckins(m);
    else renderDetailMinutes(m);
  }

  function renderDetailCheckins(m) {
    const st = m.stats || {};
    $('detailMiniStats').innerHTML = `
      <div class="mini-stat"><strong>${st.expectedCount > 0 ? st.expectedCount : '∞'}</strong><span>${esc(t('statExpected'))}</span></div>
      <div class="mini-stat"><strong style="color:var(--primary)">${st.presentCount || 0}</strong><span>${esc(t('statPresent'))}</span></div>
      <div class="mini-stat"><strong>${st.ontimeCount || 0}</strong><span>${esc(t('statOntime'))}</span></div>
      <div class="mini-stat"><strong style="color:var(--amber)">${st.lateCount || 0}</strong><span>${esc(t('statLate'))}</span></div>
      <div class="mini-stat"><strong style="color:var(--danger)">${st.absentCount || 0}</strong><span>${esc(t('statAbsent'))}</span></div>
      <div class="mini-stat"><strong>${st.attendanceRate != null ? st.attendanceRate + '%' : '-'}</strong><span>${esc(t('statRate'))}</span></div>
    `;

    const absentBox = $('detailAbsentBox');
    if (st.absentUsers && st.absentUsers.length) {
      absentBox.classList.remove('hidden');
      absentBox.innerHTML = `
        <div style="font-size:12.5px;font-weight:700;color:var(--amber)">${esc(t('rec_absent'))} (${st.absentUsers.length})</div>
        <div class="absent-list">
          ${st.absentUsers.map((u) => `
            <span class="absent-chip">
              ${avatarHtml(u.name, 'avatar-sm')}
              <strong>${esc(shortUserName(u))}</strong>
              ${m.canManage ? `<button type="button" class="btn-link" data-quick-sign="${esc(u.id)}" data-quick-st="manual">${esc(t('quickSign'))}</button>` : ''}
              ${m.canManage ? `<button type="button" class="btn-link" data-quick-sign="${esc(u.id)}" data-quick-st="leave">${esc(t('quickLeave'))}</button>` : ''}
            </span>
          `).join('')}
        </div>
      `;
    } else {
      absentBox.classList.add('hidden');
    }

    const records = m.checkins || [];
    const presentRecs = records.filter((r) => r.status !== 'leave');
    const lateRecs = records.filter((r) => r.status === 'late');
    const leaveRecs = records.filter((r) => r.status === 'leave');
    const extraRecs = records.filter((r) => r.kind === 'walkin' || r.kind === 'guest');

    const filters = [
      { key: 'all', label: t('filterRecAll', { n: records.length }) },
      { key: 'present', label: t('filterRecPresent', { n: presentRecs.length }) },
      { key: 'late', label: t('filterRecLate', { n: lateRecs.length }) },
      { key: 'leave', label: t('filterRecLeave', { n: leaveRecs.length }) },
      { key: 'extra', label: t('filterRecExtra', { n: extraRecs.length }) }
    ];
    $('detailRecordFilter').innerHTML = filters.map((f) => `
      <button type="button" class="sub-pill-btn ${state.detailRecordFilter === f.key ? 'active' : ''}" data-rec-filter="${f.key}">${esc(f.label)}</button>
    `).join('');

    let shown = records;
    if (state.detailRecordFilter === 'present') shown = presentRecs;
    else if (state.detailRecordFilter === 'late') shown = lateRecs;
    else if (state.detailRecordFilter === 'leave') shown = leaveRecs;
    else if (state.detailRecordFilter === 'extra') shown = extraRecs;

    const tbody = $('detailCheckinTbody');
    const emptyEl = $('detailCheckinEmpty');
    if (!shown.length) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('hidden');
      emptyEl.innerHTML = emptyStateHtml(t('noCheckinsYet'));
      return;
    }
    emptyEl.classList.add('hidden');
    tbody.innerHTML = shown.map((r) => {
      const noteParts = [];
      if (r.note) noteParts.push(r.note);
      if (r.operatorName) noteParts.push(`by ${r.operatorName}`);
      return `
        <tr>
          <td>
            <span class="person-cell">
              ${avatarHtml(r.name, 'avatar-sm')}
              <span><strong>${esc(r.name)}</strong>${r.nameEn ? `<div class="muted" style="font-size:11.5px">${esc(r.nameEn)}</div>` : ''}</span>
            </span>
          </td>
          <td>${esc(r.department || '-')}</td>
          <td><span class="pill pill-muted">${esc(t('kind_' + r.kind))}</span></td>
          <td>${recordStatusPill(r.status)}</td>
          <td>${esc(t('method_' + r.method))}</td>
          <td class="mono">${esc(formatTimeSec(r.checkedAt))}</td>
          <td>${esc(noteParts.join(' · ') || '-')}</td>
          <td style="text-align:right">
            ${m.canManage ? `<button type="button" class="btn-link" style="color:var(--danger)" data-revoke-rec="${esc(r.id)}" data-revoke-name="${esc(r.name)}">${esc(t('revokeRecord'))}</button>` : ''}
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderDetailMinutes(m) {
    const min = m.minutes || { content: '', attachments: [] };
    $('minutesUpdatedMeta').textContent = min.updatedAt
      ? t('minutesUpdatedBy', { name: min.updatedByName || '-', time: formatDateTime(min.updatedAt) })
      : '';

    $('minutesEditToggleBtn').classList.toggle('hidden', !m.canManage || state.minutesEditing);
    $('minutesReadonly').classList.toggle('hidden', state.minutesEditing);
    $('minutesEditorWrap').classList.toggle('hidden', !state.minutesEditing);

    if (state.minutesEditing) {
      $('minutesTextarea').value = min.content || '';
    } else {
      $('minutesReadonly').textContent = (min.content && min.content.trim()) ? min.content : t('minutesEmptyText');
      $('minutesReadonly').classList.toggle('muted', !(min.content && min.content.trim()));
    }

    $('minutesDropzone').classList.toggle('hidden', !m.canManage);
    const files = min.attachments || [];
    const listEl = $('minutesFileList');
    const emptyEl = $('minutesFileEmpty');
    if (!files.length) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
    } else {
      emptyEl.classList.add('hidden');
      listEl.innerHTML = files.map((f) => {
        const baseFileUrl = `/api/meetings/${encodeURIComponent(m.id)}/minutes/files/${encodeURIComponent(f.id)}`;
        const badge = fileBadgeInfo(f.originalName);
        return `
          <div class="file-item">
            <div class="file-left">
              <span class="file-badge ${badge.cls}">${esc(badge.label)}</span>
              <div class="file-meta">
                <div class="file-name">${esc(f.originalName)}</div>
                <div class="file-sub">${esc(formatFileSize(f.size))} · ${esc(f.uploadedByName || '-')} · ${esc(formatDateTime(f.uploadedAt))}</div>
              </div>
            </div>
            <div class="file-actions">
              ${canPreviewExt(f.originalName) ? `<a class="btn btn-soft btn-sm" href="${baseFileUrl}?inline=1" target="_blank" rel="noopener">${esc(t('preview'))}</a>` : ''}
              <a class="btn btn-ghost btn-sm" href="${baseFileUrl}">${esc(t('download'))}</a>
              ${m.canManage ? `<button type="button" class="btn btn-danger btn-sm" data-del-file="${esc(f.id)}" data-del-fname="${esc(f.originalName)}">${esc(t('delete'))}</button>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }
  }

  async function uploadMinuteFiles(fileList) {
    const m = currentDetailMeeting();
    if (!m || !m.canManage || !fileList || !fileList.length) return;
    const dropText = $('minutesDropText');
    for (const file of Array.from(fileList)) {
      dropText.textContent = t('minutesUploading', { name: file.name });
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(m.id)}/minutes/files`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name)
          },
          body: file
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        toast(`${t('minutesUploadDone')}: ${file.name}`);
      } catch (e) {
        toast(`${file.name}: ${e.message}`, true);
      }
    }
    dropText.textContent = t('minutesDropHint');
    $('minutesFileInput').value = '';
    await refreshData();
  }

  /* ------------------------------ 人工补签/嘉宾弹窗 ------------------------------ */

  function openManualModal() {
    state.manualKind = 'member';
    updateManualKindUi();
    const activeUsers = state.users.filter((u) => u.active);
    $('manUserId').innerHTML = activeUsers.map((u) => `<option value="${esc(u.id)}">${esc(shortUserName(u))}${u.department ? ` (${esc(u.department)})` : ''}</option>`).join('');
    $('manGuestName').value = '';
    $('manGuestDept').value = '';
    $('manStatus').value = 'manual';
    $('manNote').value = '';
    openModal('manualModal');
  }

  function updateManualKindUi() {
    document.querySelectorAll('#manualKindSeg .seg-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mkind === state.manualKind);
    });
    const isGuest = state.manualKind === 'guest';
    $('manualMemberWrap').classList.toggle('hidden', isGuest);
    $('manualGuestWrap').classList.toggle('hidden', !isGuest);
    const leaveOpt = $('manStatus').querySelector('option[value="leave"]');
    if (leaveOpt) leaveOpt.disabled = isGuest;
    if (isGuest && $('manStatus').value === 'leave') $('manStatus').value = 'manual';
  }

  /* ------------------------------ 企微组织架构树弹窗 ------------------------------ */

  async function openWecomOrgModal(target) {
    state.orgTarget = target;
    state.orgSelected = new Set();
    $('wecomOrgSearch').value = '';
    $('wecomOrgTree').innerHTML = `<div class="empty">${esc(t('wecomOrgLoading'))}</div>`;
    $('wecomOrgCount').textContent = t('wecomOrgSelected', { n: 0 });
    openModal('wecomOrgModal');
    try {
      state.orgData = await api('GET', '/api/wecom/org');
      renderOrgTree();
    } catch (e) {
      $('wecomOrgTree').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  function collectNodeUserIds(node) {
    const ids = (node.users || []).map((u) => u.userid);
    for (const c of (node.children || [])) ids.push(...collectNodeUserIds(c));
    return [...new Set(ids)];
  }

  function renderOrgTree() {
    const data = state.orgData;
    const kw = $('wecomOrgSearch').value.trim().toLowerCase();
    if (!data || ((!data.tree || !data.tree.length) && (!data.rootUsers || !data.rootUsers.length))) {
      $('wecomOrgTree').innerHTML = `<div class="empty">${esc(t('wecomOrgEmpty'))}</div>`;
      return;
    }

    function renderNode(node, isRoot) {
      const directUsers = (node.users || []).filter((u) => !kw || u.name.toLowerCase().includes(kw) || u.userid.toLowerCase().includes(kw));
      const childHtml = (node.children || []).map((c) => renderNode(c, false)).filter(Boolean).join('');
      const deptMatch = !kw || node.name.toLowerCase().includes(kw);
      if (!deptMatch && !directUsers.length && !childHtml) return '';
      const allIds = collectNodeUserIds(node);
      const allChecked = allIds.length > 0 && allIds.every((id) => state.orgSelected.has(id));
      return `
        <div class="org-node ${isRoot ? 'root' : ''}">
          <div class="org-dept-head">
            <input type="checkbox" data-org-dept="${esc(allIds.join(','))}" ${allChecked ? 'checked' : ''} ${allIds.length ? '' : 'disabled'}>
            <span>${esc(node.name)} <span class="muted" style="font-weight:400">(${allIds.length})</span></span>
          </div>
          ${directUsers.length ? `
            <div class="org-users">
              ${directUsers.map((u) => `
                <label class="org-user-item">
                  <input type="checkbox" data-org-user="${esc(u.userid)}" ${state.orgSelected.has(u.userid) ? 'checked' : ''}>
                  <span>${esc(u.name)}</span>
                </label>
              `).join('')}
            </div>
          ` : ''}
          ${childHtml}
        </div>
      `;
    }

    const parts = [];
    const rootUsers = (data.rootUsers || []).filter((u) => !kw || u.name.toLowerCase().includes(kw) || u.userid.toLowerCase().includes(kw));
    if (rootUsers.length) {
      parts.push(`<div class="org-users" style="padding-left:4px">${rootUsers.map((u) => `
        <label class="org-user-item">
          <input type="checkbox" data-org-user="${esc(u.userid)}" ${state.orgSelected.has(u.userid) ? 'checked' : ''}>
          <span>${esc(u.name)}</span>
        </label>
      `).join('')}</div>`);
    }
    for (const n of (data.tree || [])) {
      const h = renderNode(n, true);
      if (h) parts.push(h);
    }
    $('wecomOrgTree').innerHTML = parts.join('') || `<div class="empty">${esc(t('wecomOrgEmpty'))}</div>`;
    $('wecomOrgCount').textContent = t('wecomOrgSelected', { n: state.orgSelected.size });
  }

  /* ------------------------------ 全局事件委托 ------------------------------ */

  document.addEventListener('click', (ev) => {
    const langBtn = ev.target.closest('[data-setlang]');
    if (langBtn) {
      setLang(langBtn.dataset.setlang);
      document.title = t('pageTitle');
      applyI18n();
      renderFilterSelects();
      updateMeBadge();
      renderAll();
      if (!$('detailModal').classList.contains('hidden')) renderDetailModal();
      return;
    }

    const closeBtn = ev.target.closest('[data-close]');
    if (closeBtn) { closeModal(closeBtn.dataset.close); return; }

    const navBtn = ev.target.closest('[data-tab]');
    if (navBtn) { switchTab(navBtn.dataset.tab); return; }

    const openDetail = ev.target.closest('[data-open-detail]');
    if (openDetail) { openDetailModal(openDetail.dataset.openDetail, 'checkins'); return; }

    const openMinutes = ev.target.closest('[data-open-minutes]');
    if (openMinutes) { openDetailModal(openMinutes.dataset.openMinutes, 'minutes'); return; }

    const expChip = ev.target.closest('[data-toggle-expected]');
    if (expChip) {
      const id = expChip.dataset.toggleExpected;
      if (state.formExpectedIds.has(id)) state.formExpectedIds.delete(id);
      else state.formExpectedIds.add(id);
      renderMeetingFormChips();
      return;
    }
    const recChip = ev.target.closest('[data-toggle-recorder]');
    if (recChip) {
      const id = recChip.dataset.toggleRecorder;
      if (state.formRecorderIds.has(id)) state.formRecorderIds.delete(id);
      else state.formRecorderIds.add(id);
      renderMeetingFormChips();
      return;
    }

    const statusBtn = ev.target.closest('[data-set-status]');
    if (statusBtn) {
      const m = currentDetailMeeting();
      if (!m) return;
      api('PATCH', `/api/meetings/${encodeURIComponent(m.id)}/status`, { checkinStatus: statusBtn.dataset.setStatus })
        .then(() => { toast(t('saved')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    if (ev.target.closest('#detailEditBtn')) {
      const m = currentDetailMeeting();
      if (m) { closeModal('detailModal'); openMeetingModal(m); }
      return;
    }

    if (ev.target.closest('#detailDeleteBtn')) {
      const m = currentDetailMeeting();
      if (!m || !confirm(t('deleteMeetingConfirm', { title: m.title }))) return;
      api('DELETE', `/api/meetings/${encodeURIComponent(m.id)}`)
        .then(() => { closeModal('detailModal'); toast(t('deleted')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    if (ev.target.closest('#openManualBtn')) { openManualModal(); return; }

    const notifyBtn = ev.target.closest('[data-wecom-notify]');
    if (notifyBtn) {
      const m = currentDetailMeeting();
      if (!m) return;
      notifyBtn.disabled = true;
      api('POST', `/api/meetings/${encodeURIComponent(m.id)}/notify`, { kind: notifyBtn.dataset.wecomNotify })
        .then((r) => toast(t('notifySent', { n: r.sentCount || 0 })))
        .catch((e) => toast(e.message, true))
        .finally(() => { notifyBtn.disabled = false; });
      return;
    }

    const recFilterBtn = ev.target.closest('[data-rec-filter]');
    if (recFilterBtn) {
      state.detailRecordFilter = recFilterBtn.dataset.recFilter;
      renderDetailModal();
      return;
    }

    const quickSign = ev.target.closest('[data-quick-sign]');
    if (quickSign) {
      const m = currentDetailMeeting();
      if (!m) return;
      api('POST', `/api/meetings/${encodeURIComponent(m.id)}/checkins/manual`, {
        userId: quickSign.dataset.quickSign,
        status: quickSign.dataset.quickSt
      }).then(() => { toast(t('saved')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    const revokeBtn = ev.target.closest('[data-revoke-rec]');
    if (revokeBtn) {
      const m = currentDetailMeeting();
      if (!m || !confirm(t('revokeConfirm', { name: revokeBtn.dataset.revokeName }))) return;
      api('DELETE', `/api/meetings/${encodeURIComponent(m.id)}/checkins/${encodeURIComponent(revokeBtn.dataset.revokeRec)}`)
        .then(() => { toast(t('deleted')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    const delFileBtn = ev.target.closest('[data-del-file]');
    if (delFileBtn) {
      const m = currentDetailMeeting();
      if (!m || !confirm(t('minutesDeleteFileConfirm', { name: delFileBtn.dataset.delFname }))) return;
      api('DELETE', `/api/meetings/${encodeURIComponent(m.id)}/minutes/files/${encodeURIComponent(delFileBtn.dataset.delFile)}`)
        .then(() => { toast(t('deleted')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    const editMember = ev.target.closest('[data-edit-member]');
    if (editMember) {
      const u = state.users.find((x) => x.id === editMember.dataset.editMember);
      if (!u) return;
      $('memberModalTitle').textContent = t('editMember');
      $('muId').value = u.id;
      $('muName').value = u.name;
      $('muNameEn').value = u.nameEn || '';
      $('muDept').value = u.department || '';
      $('muWecom').value = u.wecomUserId || '';
      $('muRole').value = u.role;
      $('muActive').checked = u.active !== false;
      openModal('memberModal');
      return;
    }
    const resetPwd = ev.target.closest('[data-reset-pwd]');
    if (resetPwd) {
      const u = state.users.find((x) => x.id === resetPwd.dataset.resetPwd);
      if (!u || !confirm(t('confirmResetPwd', { name: u.name }))) return;
      api('PATCH', '/api/auth/password', { userId: u.id })
        .then(() => toast(t('pwdReset')))
        .catch((e) => toast(e.message, true));
      return;
    }
    const delMember = ev.target.closest('[data-del-member]');
    if (delMember) {
      const u = state.users.find((x) => x.id === delMember.dataset.delMember);
      if (!u || !confirm(t('deleteMemberConfirm', { name: u.name }))) return;
      api('DELETE', `/api/users/${encodeURIComponent(u.id)}`)
        .then(() => { toast(t('deleted')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    if (!ev.target.closest('#backupPanel') && !ev.target.closest('#backupBtn')) {
      $('backupPanel').classList.add('hidden');
    }
  });

  // 登录
  $('loginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('loginError').classList.add('hidden');
    try {
      await api('POST', '/api/auth/login', {
        username: $('loginUsername').value.trim(),
        password: $('loginPassword').value
      });
      $('loginPassword').value = '';
      await bootstrap();
    } catch (e) {
      $('loginError').textContent = t('loginFailed');
      $('loginError').classList.remove('hidden');
    }
  });

  $('wecomLoginBtn').addEventListener('click', async () => {
    try {
      const r = await api('GET', '/api/wecom/auth?returnTo=%2F');
      if (r.url) location.href = r.url;
    } catch (e) { toast(e.message, true); }
  });

  $('wecomQrBtn').addEventListener('click', async () => {
    try {
      const r = await api('GET', '/api/wecom/qr?returnTo=%2F');
      if (r.url) location.href = r.url;
    } catch (e) { toast(e.message, true); }
  });

  $('logoutBtn').addEventListener('click', async () => {
    await api('POST', '/api/auth/logout').catch(() => {});
    if (state.sse) { state.sse.close(); state.sse = null; }
    location.reload();
  });

  $('menuBtn').addEventListener('click', () => {
    $('sidebar').classList.toggle('open');
    $('sidebarBackdrop').classList.toggle('show');
  });
  $('sidebarBackdrop').addEventListener('click', closeSidebar);

  // 状态分段筛选与工具条
  $('statusFilterSeg').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-fstatus]');
    if (!btn) return;
    state.statusFilter = btn.dataset.fstatus;
    renderFilterSelects();
    renderMeetingsTab();
  });
  ['fMinutes', 'fFrom', 'fTo', 'fSearch'].forEach((id) => {
    $(id).addEventListener('input', renderMeetingsTab);
    $(id).addEventListener('change', renderMeetingsTab);
  });
  $('fReset').addEventListener('click', () => {
    state.statusFilter = '';
    $('fMinutes').value = '';
    $('fFrom').value = '';
    $('fTo').value = '';
    $('fSearch').value = '';
    renderFilterSelects();
    renderMeetingsTab();
  });

  $('statsScope').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-scope]');
    if (!btn) return;
    state.statsScope = btn.dataset.scope;
    $('statsScope').querySelectorAll('.seg-item').forEach((b) => b.classList.toggle('active', b === btn));
    renderStatsTab();
  });
  $('exportStatsBtn').addEventListener('click', exportSummaryCsv);

  // 会议表单
  $('newMeetingBtn').addEventListener('click', () => openMeetingModal(null));
  $('mQrMode').addEventListener('change', updateQrRefreshVisibility);
  $('selAllExpected').addEventListener('click', () => {
    state.formExpectedIds = new Set(state.users.filter((u) => u.active).map((u) => u.id));
    renderMeetingFormChips();
  });
  $('selNoneExpected').addEventListener('click', () => {
    state.formExpectedIds.clear();
    renderMeetingFormChips();
  });
  $('selNoneRecorders').addEventListener('click', () => {
    state.formRecorderIds.clear();
    renderMeetingFormChips();
  });
  $('pickExpectedWecomBtn').addEventListener('click', () => openWecomOrgModal('expected'));

  $('meetingForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = $('mId').value;
    const payload = {
      title: $('mTitle').value.trim(),
      date: $('mDate').value,
      startTime: $('mStart').value,
      endTime: $('mEnd').value,
      location: $('mLocation').value.trim(),
      hostName: $('mHost').value.trim(),
      checkinStatus: $('mStatus').value,
      qrMode: $('mQrMode').value,
      qrRefreshSeconds: Number($('mQrRefresh').value) || 60,
      lateGraceMinutes: Number($('mLateGrace').value) || 0,
      allowWalkIn: $('mAllowWalkIn').checked,
      expectedUserIds: [...state.formExpectedIds],
      recorderIds: [...state.formRecorderIds],
      agenda: $('mAgenda').value.trim()
    };
    try {
      const res = id
        ? await api('PATCH', `/api/meetings/${encodeURIComponent(id)}`, payload)
        : await api('POST', '/api/meetings', payload);
      closeModal('meetingModal');
      toast(t('saved'));
      if (!id && res.meeting) {
        if (!state.meetings.some((x) => x.id === res.meeting.id)) {
          state.meetings.unshift(res.meeting);
        }
        renderAll();
        openDetailModal(res.meeting.id, 'checkins');
      }
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });

  $('detailTabSeg').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-dtab]');
    if (!btn) return;
    state.detailTab = btn.dataset.dtab;
    renderDetailModal();
  });

  $('minutesEditToggleBtn').addEventListener('click', () => { state.minutesEditing = true; renderDetailModal(); });
  $('minutesCancelEditBtn').addEventListener('click', () => { state.minutesEditing = false; renderDetailModal(); });
  $('minutesSaveTextBtn').addEventListener('click', async () => {
    const m = currentDetailMeeting();
    if (!m) return;
    try {
      await api('PUT', `/api/meetings/${encodeURIComponent(m.id)}/minutes`, { content: $('minutesTextarea').value });
      state.minutesEditing = false;
      toast(t('saved'));
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });

  const dropzone = $('minutesDropzone');
  dropzone.addEventListener('click', () => $('minutesFileInput').click());
  $('minutesFileInput').addEventListener('change', (ev) => uploadMinuteFiles(ev.target.files));
  dropzone.addEventListener('dragover', (ev) => { ev.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (ev) => {
    ev.preventDefault();
    dropzone.classList.remove('dragover');
    if (ev.dataTransfer && ev.dataTransfer.files) uploadMinuteFiles(ev.dataTransfer.files);
  });

  $('manualKindSeg').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-mkind]');
    if (!btn) return;
    state.manualKind = btn.dataset.mkind;
    updateManualKindUi();
  });
  $('manualForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const m = currentDetailMeeting();
    if (!m) return;
    const isGuest = state.manualKind === 'guest';
    const payload = isGuest
      ? {
        isGuest: true,
        name: $('manGuestName').value.trim(),
        department: $('manGuestDept').value.trim(),
        status: $('manStatus').value,
        note: $('manNote').value.trim()
      }
      : {
        userId: $('manUserId').value,
        status: $('manStatus').value,
        note: $('manNote').value.trim()
      };
    try {
      await api('POST', `/api/meetings/${encodeURIComponent(m.id)}/checkins/manual`, payload);
      closeModal('manualModal');
      toast(t('saved'));
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });

  $('wecomOrgSearch').addEventListener('input', renderOrgTree);
  $('wecomOrgTree').addEventListener('change', (ev) => {
    const input = ev.target;
    if (input.dataset.orgUser) {
      if (input.checked) state.orgSelected.add(input.dataset.orgUser);
      else state.orgSelected.delete(input.dataset.orgUser);
      renderOrgTree();
    } else if (input.dataset.orgDept !== undefined) {
      const ids = input.dataset.orgDept.split(',').filter(Boolean);
      for (const id of ids) {
        if (input.checked) state.orgSelected.add(id);
        else state.orgSelected.delete(id);
      }
      renderOrgTree();
    }
  });
  $('wecomOrgConfirmBtn').addEventListener('click', async () => {
    const userids = [...state.orgSelected];
    if (!userids.length) { closeModal('wecomOrgModal'); return; }
    try {
      const res = await api('POST', '/api/wecom/ensure-users', { userids });
      await refreshData();
      if (state.orgTarget === 'expected') {
        for (const item of (res.users || [])) state.formExpectedIds.add(item.userId);
        renderMeetingFormChips();
      }
      closeModal('wecomOrgModal');
      toast(t('saved'));
    } catch (e) { toast(e.message, true); }
  });

  $('addMemberBtn').addEventListener('click', () => {
    $('memberModalTitle').textContent = t('addMember');
    $('muId').value = '';
    $('muName').value = '';
    $('muNameEn').value = '';
    $('muDept').value = '';
    $('muWecom').value = '';
    $('muRole').value = 'member';
    $('muActive').checked = true;
    openModal('memberModal');
  });
  $('importWecomMemberBtn').addEventListener('click', () => openWecomOrgModal('members'));
  $('memberForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = $('muId').value;
    const payload = {
      name: $('muName').value.trim(),
      nameEn: $('muNameEn').value.trim(),
      department: $('muDept').value.trim(),
      wecomUserId: $('muWecom').value.trim(),
      role: $('muRole').value,
      active: $('muActive').checked
    };
    try {
      if (id) await api('PATCH', `/api/users/${encodeURIComponent(id)}`, payload);
      else await api('POST', '/api/users', payload);
      closeModal('memberModal');
      toast(t('saved'));
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });

  $('profileBtn').addEventListener('click', () => {
    const u = state.user;
    if (!u) return;
    $('pfNameEn').value = u.nameEn || '';
    $('pfDept').value = u.department || '';
    if (!state.wecomEnabled) {
      $('wecomBindStatus').textContent = t('wecomNotConfiguredText');
      $('wecomBindBtn').classList.add('hidden');
    } else if (u.wecomUserId) {
      $('wecomBindStatus').textContent = t('wecomBoundText', { id: u.wecomUserId });
      $('wecomBindBtn').classList.add('hidden');
    } else {
      $('wecomBindStatus').textContent = t('wecomUnboundText');
      $('wecomBindBtn').classList.remove('hidden');
    }
    openModal('profileModal');
  });
  $('profileForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('PATCH', `/api/users/${encodeURIComponent(state.me)}`, {
        nameEn: $('pfNameEn').value.trim(),
        department: $('pfDept').value.trim()
      });
      closeModal('profileModal');
      toast(t('saved'));
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });
  $('wecomBindBtn').addEventListener('click', async () => {
    try {
      const r = await api('GET', '/api/wecom/bind');
      if (r.url) location.href = r.url;
    } catch (e) { toast(e.message, true); }
  });
  $('openPwdBtn').addEventListener('click', () => {
    closeModal('profileModal');
    $('pwOld').value = '';
    $('pwNew').value = '';
    $('pwConfirm').value = '';
    openModal('pwdModal');
  });
  $('pwdForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if ($('pwNew').value !== $('pwConfirm').value) { toast(t('pwdMismatch'), true); return; }
    try {
      await api('PATCH', '/api/auth/password', { oldPassword: $('pwOld').value, newPassword: $('pwNew').value });
      closeModal('pwdModal');
      toast(t('pwdChanged'));
    } catch (e) { toast(e.message, true); }
  });

  $('settingsBtn').addEventListener('click', () => {
    $('setQrMode').value = state.meta.defaultQrMode || 'dynamic';
    $('setQrRefresh').value = state.meta.defaultQrRefreshSeconds || 60;
    $('setLateGrace').value = state.meta.defaultLateGraceMinutes || 10;
    openModal('settingsModal');
  });
  $('settingsForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('PATCH', '/api/settings', {
        defaultQrMode: $('setQrMode').value,
        defaultQrRefreshSeconds: Number($('setQrRefresh').value) || 60,
        defaultLateGraceMinutes: Number($('setLateGrace').value) || 0
      });
      closeModal('settingsModal');
      toast(t('saved'));
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });

  $('backupBtn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    const panel = $('backupPanel');
    const rect = ev.currentTarget.getBoundingClientRect();
    panel.style.left = Math.min(window.innerWidth - 220, rect.left) + 'px';
    panel.style.bottom = (window.innerHeight - rect.top + 8) + 'px';
    panel.classList.toggle('hidden');
  });
  $('backupExportBtn').addEventListener('click', async () => {
    $('backupPanel').classList.add('hidden');
    try {
      const data = await api('GET', '/api/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `meetingsign-backup-${todayStr()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { toast(e.message, true); }
  });
  $('backupImportBtn').addEventListener('click', () => {
    $('backupPanel').classList.add('hidden');
    $('backupFileInput').click();
  });
  $('backupFileInput').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file || !confirm(t('confirmImport'))) return;
    try {
      const json = JSON.parse(await file.text());
      await api('POST', '/api/import', json);
      toast(t('importSuccess'));
      await refreshData();
    } catch (e) { toast(e.message, true); }
  });

  document.title = t('pageTitle');
  applyI18n();
  bootstrap();
})();
