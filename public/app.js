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
    check: '<path d="M20 6L9 17l-5-5" stroke-width="2.4"/>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    refresh: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    sparkles: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/>',
    star: '<path d="M12 2.5l2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.34l-5.81 3.06 1.11-6.47-4.7-4.58 6.5-.95L12 2.5z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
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
    meta: { defaultCheckinValidMinutes: 15, defaultLateGraceMinutes: 10 },
    auditLogs: [],
    wecomEnabled: false,
    activeTab: 'meetings',
    statusFilter: '',
    mineFilter: 'all',
    statsScope: 'all',
    statsDept: '',
    statsView: 'meetings',
    statsMemberSort: 'joined',
    statsOnlyActive: true,
    memberFilter: 'active',
    memberDept: '',
    wecomSyncing: false,
    auditCat: 'all',
    formExpectedIds: new Set(),
    formRecorderIds: new Set(),
    formTrainingOwnerIds: new Set(),
    detailMeetingId: '',
    detailTab: 'checkins',
    detailRecordFilter: 'all',
    minutesEditing: false,
    revealedFeedbackByMeeting: new Map(),
    qrModalMeetingId: '',
    qrModalData: null,
    qrModalClockOffset: 0,
    qrModalTimer: null,
    qrModalJustCreated: false,
    qrModalBusy: false,
    clockOffset: 0,
    expiryTimer: null,
    codeCheckinMeetingId: '',
    manualKind: 'member',
    orgTarget: 'expected',
    orgData: null,
    orgSelected: new Set(),
    settingsOriginalTheme: '',
    settingsDraftTheme: '',
    sse: null,
    deepLinkHandled: false
  };

  function themePalette() {
    return (window.MS_THEME && window.MS_THEME.palette)
      ? window.MS_THEME.palette()
      : {
          ringTrack: '#E4DFD4',
          ringStroke: '#1F5C4D',
          trendStroke: '#1F5C4D',
          trendArea: '#1F5C4D',
          trendAreaOpacity: 0.18,
          donutTrack: '#ECE7DB',
          donut: { ontime: '#1F5C4D', manual: '#3A6F82', leave: '#6E5A82', late: '#B4651A', absent: '#B3402E' },
          screenEmpty: '#8FB3A4'
        };
  }

  function themeDisplayName(id) {
    const list = (window.MS_THEME && window.MS_THEME.LIST) || [];
    const item = list.find((x) => x.id === id);
    if (!item) return id || '';
    return getLang() === 'en' ? item.nameEn : item.nameZh;
  }

  function isSettingsOpen() {
    const el = $('settingsModal');
    return !!(el && !el.classList.contains('hidden'));
  }

  function syncThemeFromMeta(meta) {
    if (!window.MS_THEME || !meta || !meta.theme) return;
    if (isSettingsOpen()) return;
    const prev = window.MS_THEME.get();
    const next = window.MS_THEME.apply(meta.theme, { persist: true });
    if (prev !== next && state.authenticated) {
      renderAll();
    }
  }

  function renderThemePicker() {
    const grid = $('themePickerGrid');
    if (!grid || !window.MS_THEME) return;
    const activeId = window.MS_THEME.normalize(state.settingsDraftTheme || window.MS_THEME.get());
    const en = getLang() === 'en';
    grid.innerHTML = window.MS_THEME.LIST.map((item) => {
      const p = item.preview;
      const selected = item.id === activeId;
      const name = en ? item.nameEn : item.nameZh;
      const tag = en ? item.tagEn : item.tagZh;
      const desc = en ? item.descEn : item.descZh;
      return `
        <button type="button" class="theme-option ${selected ? 'active' : ''}" data-pick-theme="${esc(item.id)}" aria-pressed="${selected ? 'true' : 'false'}">
          <div class="theme-thumb" style="--th-bg:${p.bg};--th-side:${p.sidebar};--th-card:${p.card};--th-border:${p.border};--th-primary:${p.primary};--th-accent:${p.accent}">
            <div class="theme-thumb-side ${p.sidebarDark ? 'is-dark' : ''}">
              <div class="theme-thumb-dot-row"><span class="theme-thumb-logo"></span></div>
              <span class="theme-thumb-bar active"></span>
              <span class="theme-thumb-bar"></span>
              <span class="theme-thumb-bar"></span>
            </div>
            <div class="theme-thumb-main">
              <div class="theme-thumb-top">
                <span class="theme-thumb-title"></span>
                <span class="theme-thumb-cta"></span>
              </div>
              <div class="theme-thumb-cards">
                <span class="theme-thumb-kpi"></span>
                <span class="theme-thumb-kpi"></span>
                <span class="theme-thumb-kpi"></span>
              </div>
              <div class="theme-thumb-panel">
                <span class="theme-thumb-line"></span>
                <span class="theme-thumb-line accent"></span>
              </div>
            </div>
          </div>
          <span class="theme-check" aria-hidden="true">${icon('check', 'ico ico-sm')}</span>
          <div class="theme-option-body">
            <div class="theme-option-head">
              <span class="theme-option-name">
                <span>${esc(name)}</span>
                <span class="theme-swatches">
                  <span class="theme-swatch" style="background:${p.primary}"></span>
                  <span class="theme-swatch" style="background:${p.accent}"></span>
                  <span class="theme-swatch" style="background:${p.bg}"></span>
                </span>
              </span>
              <span class="theme-option-tag">${esc(tag)}</span>
            </div>
            <div class="theme-option-desc">${esc(desc)}</div>
          </div>
        </button>
      `;
    }).join('');
  }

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
      err.code = data.code || '';
      err.data = data;
      throw err;
    }
    return data;
  }

  function formatCountdown(sec) {
    const s = Math.max(0, Math.ceil(Number(sec) || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  async function copyText(str) {
    if (!str) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(str);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = str;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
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

  function displayStatus(m) {
    if (m.checkinStatus !== 'open') return m.checkinStatus;
    return m.checkinWindow?.expiresAt > Date.now() + state.clockOffset ? 'open' : 'expired';
  }

  function canEnterCode(m) {
    return displayStatus(m) === 'open' && (!m.myCheckin || m.myCheckin.status === 'leave') &&
      (m.allowWalkIn || !m.expectedUserIds.length || m.expectedUserIds.includes(state.me));
  }

  function statusPill(st) {
    if (st === 'expired') return '<span class="pill pill-pending">' + esc(t('qrExpiredTag')) + '</span>';
    const cls = st === 'open' ? 'pill-open' : (st === 'pending' ? 'pill-pending' : 'pill-closed');
    return `<span class="pill ${cls}">${esc(t('st_' + st))}</span>`;
  }

  function statusDot(st) {
    const cls = st === 'open' ? 'sdot-open' : (st === 'pending' ? 'sdot-pending' : 'sdot-closed');
    return `<span class="sdot ${cls}">${esc(t('st_' + st))}</span>`;
  }

  function recordStatusPill(st) {
    const map = { ontime: 'pill-ok', late: 'pill-late', manual: 'pill-manual', leave: 'pill-leave', absent: 'pill-absent' };
    return `<span class="pill ${map[st] || 'pill-muted'}">${esc(t('rec_' + st))}</span>`;
  }

  function recordStatusDot(st) {
    const map = { ontime: 'sdot-ok', late: 'sdot-late', manual: 'sdot-manual', leave: 'sdot-leave', absent: 'sdot-absent' };
    return `<span class="sdot ${map[st] || ''}">${esc(t('rec_' + st))}</span>`;
  }

  function kpiCardHtml(label, value, { valueCls = '', sub = '', barPct = null } = {}) {
    return `
      <div class="kpi-card">
        <div class="kpi-body">
          <div class="kpi-label">${esc(label)}</div>
          <div class="kpi-value ${valueCls}">${esc(value)}</div>
          ${sub ? `<div class="kpi-sub">${esc(sub)}</div>` : ''}
          ${typeof barPct === 'number' ? `<div class="kpi-bar"><div class="kpi-bar-fill" style="width:${Math.max(0, Math.min(100, barPct))}%"></div></div>` : ''}
        </div>
      </div>
    `;
  }

  function emptyStateHtml(text) {
    return `<span class="empty-icon">${icon('inbox', 'ico ico-lg')}</span><div>${esc(text)}</div>`;
  }

  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModal(id) {
    $(id).classList.add('hidden');
    if (id === 'detailModal') {
      state.revealedFeedbackByMeeting.clear();
    }
    if (id === 'qrCodeModal') {
      if (state.qrModalTimer) {
        clearInterval(state.qrModalTimer);
        state.qrModalTimer = null;
      }
      state.qrModalMeetingId = '';
      state.qrModalData = null;
      state.qrModalJustCreated = false;
    }
    if (id === 'codeCheckinModal') {
      state.codeCheckinMeetingId = '';
    }
    if (id === 'settingsModal' && window.MS_THEME && state.settingsOriginalTheme) {
      if (window.MS_THEME.get() !== state.settingsOriginalTheme) {
        window.MS_THEME.apply(state.settingsOriginalTheme, { persist: false });
        if (state.authenticated) renderAll();
      }
      state.settingsOriginalTheme = '';
      state.settingsDraftTheme = '';
    }
  }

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
      if (data.meta) {
        state.meta = data.meta;
        syncThemeFromMeta(data.meta);
      }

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
      state.clockOffset = (data.serverNow || Date.now()) - Date.now();
      state.meetings = data.meetings || [];
      state.auditLogs = data.auditLogs || [];

      $('loginOverlay').classList.add('hidden');
      $('app').classList.remove('hidden');

      const isAdmin = state.user && state.user.role === 'admin';
      const isSuperAdmin = Boolean(state.user && state.user.isSuperAdmin);
      if ($('navAdminGroup')) $('navAdminGroup').classList.toggle('hidden', !isAdmin);
      $('navMembers').classList.toggle('hidden', !isAdmin);
      $('mnavMembers').classList.toggle('hidden', !isAdmin);
      $('navAudit').classList.toggle('hidden', !isAdmin);
      $('adminFootLinks').classList.toggle('hidden', !isAdmin);
      if ($('backupBtn')) $('backupBtn').classList.toggle('hidden', !isSuperAdmin);
      $('importWecomMemberBtn').classList.toggle('hidden', !state.wecomEnabled);
      $('pickExpectedWecomBtn').classList.toggle('hidden', !state.wecomEnabled);
      if ($('pickTrainingOwnerWecomBtn')) $('pickTrainingOwnerWecomBtn').classList.toggle('hidden', !state.wecomEnabled);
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
      const target = state.meetings.find((m) => m.id === mid);
      const tab = view === 'minutes'
        ? 'minutes'
        : (view === 'feedback' && target && target.meetingType === 'training' ? 'feedback' : 'checkins');
      openDetailModal(mid, tab);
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
          state.clockOffset = (data.serverNow || Date.now()) - Date.now();
          state.meetings = data.meetings || [];
          state.meta = data.meta || state.meta;
          syncThemeFromMeta(state.meta);
          state.auditLogs = data.auditLogs || [];
          updateMeBadge();
          renderAll();
          if (state.detailMeetingId && !$('detailModal').classList.contains('hidden')) {
            renderDetailModal();
          }
          if (state.qrModalMeetingId && !$('qrCodeModal').classList.contains('hidden')) {
            fetchQrModalData(false);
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
    if ($('pageSub')) $('pageSub').textContent = t('sub_' + tab);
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
    clearTimeout(state.expiryTimer);
    const now = Date.now() + state.clockOffset;
    let next = Infinity;
    for (const m of state.meetings) {
      if (m.checkinStatus === 'open' && m.checkinWindow?.expiresAt > now) {
        next = Math.min(next, m.checkinWindow.expiresAt);
      }
    }
    if (Number.isFinite(next)) {
      state.expiryTimer = setTimeout(() => {
        renderAll();
        if (!$('detailModal').classList.contains('hidden')) renderDetailModal(true);
        const entry = state.meetings.find((m) => m.id === state.codeCheckinMeetingId);
        if (entry && displayStatus(entry) === 'expired') {
          closeModal('codeCheckinModal');
          toast(t('err_expired_code'), true);
        }
      }, next - now);
    }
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
    const openCount = state.meetings.filter((m) => displayStatus(m) === 'open').length;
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
      if (stFilter && displayStatus(m) !== stFilter) return false;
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
      listEl.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      emptyEl.innerHTML = emptyStateHtml(state.meetings.length ? t('emptyFiltered') : t('emptyMeetings'));
      return;
    }
    listEl.classList.remove('hidden');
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
      const isTraining = m.meetingType === 'training';
      const trainingPill = isTraining
        ? `<span class="pill pill-training">${icon('star')}<span>${esc(t('trainingBadge'))}</span></span>`
        : '';
      let fbPill = '';
      if (isTraining) {
        if (m.canManageFeedback && m.feedbackSummary) {
          const fs = m.feedbackSummary;
          const label = fs.targetCount > 0
            ? t('feedbackProgressTag', { done: fs.submittedCount, total: fs.targetCount })
            : t('feedbackCountOnlyTag', { n: fs.submittedCount });
          const avgSuffix = fs.avgOverall != null ? ` · ${fs.avgOverall}★` : '';
          fbPill = `<span class="pill ${fs.allTargetsSubmitted ? 'pill-ok' : 'pill-manual'}">${esc(label + avgSuffix)}</span>`;
        } else if (m.myFeedback) {
          fbPill = `<span class="pill pill-ok">${esc(t('feedbackSubmittedBadge'))}</span>`;
        } else if (m.feedbackMeta && m.feedbackMeta.promptReady) {
          fbPill = `<span class="pill pill-pending">${esc(t('feedbackPendingBadge'))}</span>`;
        }
      }
      const validMin = m.checkinWindow?.validMinutes || m.checkinValidMinutes || 15;
      const canCodeSign = canEnterCode(m);

      return `
        <div class="meeting-card st-${esc(displayStatus(m))}">
          <div class="meeting-main">
            <div class="meeting-head">
              ${statusPill(displayStatus(m))}
              ${trainingPill}
              <span class="meeting-title" data-open-detail="${esc(m.id)}">${esc(m.title)}</span>
              ${minPill}
              ${fbPill}
              ${myPill}
            </div>
            <div class="meeting-meta">
              <span class="meta-item">${icon('calendar')}<span class="tabular">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</span></span>
              ${m.location ? `<span class="meta-item">${icon('pin')}<span>${esc(m.location)}</span></span>` : ''}
              ${m.hostName ? `<span class="meta-item">${icon('mic')}<span>${esc(m.hostName)}</span></span>` : ''}
              <span class="meta-item">${icon('shield')}<span>${esc(t('qrValidTag', { n: validMin }))}</span></span>
            </div>
            <div class="meeting-progress">
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
              <span class="progress-text">${esc(progressText)}${st.lateCount ? ` · ${esc(t('rec_late'))} ${st.lateCount}` : ''}</span>
            </div>
          </div>
          <div class="meeting-actions">
            ${canCodeSign ? `<button type="button" class="btn btn-primary btn-sm" data-open-code-checkin="${esc(m.id)}">${icon('check')}<span>${esc(t('codeCheckinBtn'))}</span></button>` : ''}
            ${m.canManage ? `<button type="button" class="btn btn-soft btn-sm" data-open-qr="${esc(m.id)}">${icon('qr')}<span>${esc(t('openQrPopup'))}</span></button>` : ''}
            ${isTraining ? `<button type="button" class="btn btn-soft btn-sm" data-open-feedback="${esc(m.id)}">${icon('star')}<span>${esc(t('tabFeedback'))}</span></button>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-open-minutes="${esc(m.id)}">${icon('file')}<span>${esc(t('tabMinutes'))}</span></button>
            <button type="button" class="btn ${canCodeSign ? 'btn-ghost' : 'btn-primary'} btn-sm" data-open-detail="${esc(m.id)}">${esc(t('viewDetail'))}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ------------------------------ Tab 2: 我的记录（重构） ------------------------------ */

  function mineStatusBadge(m, meId) {
    const rec = m.myCheckin;
    if (rec) {
      return {
        pill: recordStatusPill(rec.status),
        timeText: rec.checkedAt ? formatTimeSec(rec.checkedAt) : ''
      };
    }
    const isExpected = (m.expectedUserIds || []).includes(meId);
    if (m.checkinStatus === 'closed') {
      return {
        pill: isExpected
          ? recordStatusPill('absent')
          : `<span class="pill pill-muted">${esc(t('mineStatusNotJoined'))}</span>`,
        timeText: ''
      };
    }
    return {
      pill: `<span class="pill pill-pending">${esc(t('mineStatusUpcoming'))}</span>`,
      timeText: ''
    };
  }

  function renderMineTab() {
    const meId = state.me;
    const allMine = sortedMeetings(state.meetings).filter((m) =>
      m.myCheckin ||
      (m.expectedUserIds || []).includes(meId) ||
      m.organizerId === meId ||
      (m.recorderIds || []).includes(meId) ||
      (m.trainingOwnerIds || []).includes(meId)
    );

    const joinedList = allMine.filter((m) => m.myCheckin && m.myCheckin.status !== 'leave');
    const managedList = allMine.filter((m) =>
      m.organizerId === meId ||
      (m.recorderIds || []).includes(meId) ||
      (m.trainingOwnerIds || []).includes(meId)
    );
    const minutesList = allMine.filter((m) => m.stats && m.stats.minutesUploaded);
    const pendingManagedMinutes = managedList.filter((m) => !(m.stats && m.stats.minutesUploaded));

    const expectedClosedCount = allMine.filter((m) =>
      (m.expectedUserIds || []).includes(meId) &&
      (m.checkinStatus === 'closed' || (m.myCheckin && m.myCheckin.status !== 'leave'))
    ).length;
    const myExpectedJoined = allMine.filter((m) =>
      (m.expectedUserIds || []).includes(meId) && m.myCheckin && m.myCheckin.status !== 'leave'
    ).length;
    const attendRate = expectedClosedCount > 0
      ? Math.round((myExpectedJoined / expectedClosedCount) * 100)
      : (joinedList.length > 0 ? 100 : null);

    const ontime = joinedList.filter((m) => m.myCheckin.status === 'ontime').length;
    const late = joinedList.filter((m) => m.myCheckin.status === 'late').length;

    const ringR = 21;
    const ringC = 2 * Math.PI * ringR;
    const ringDash = attendRate != null ? ((attendRate / 100) * ringC).toFixed(2) : '0';
    const pal = themePalette();

    $('mineHeroStrip').innerHTML = `
      <div class="mine-hero-main">
        <div class="mine-ring-wrap">
          <svg viewBox="0 0 54 54" class="mine-ring-svg">
            <circle cx="27" cy="27" r="${ringR}" fill="none" stroke="${pal.ringTrack}" stroke-width="4.8"/>
            <circle cx="27" cy="27" r="${ringR}" fill="none" stroke="${pal.ringStroke}" stroke-width="4.8" stroke-linecap="round" stroke-dasharray="${ringDash} ${ringC.toFixed(2)}"/>
          </svg>
          <div class="mine-ring-meta">
            <strong>${attendRate != null ? attendRate + '%' : '–'}</strong>
            <span>${esc(t('mineAttendRate'))}</span>
          </div>
        </div>
        <div class="mine-stat-pills">
          <div class="mine-stat-chip"><span>${esc(t('mineMeetingsCount'))}</span><strong class="tabular">${joinedList.length}</strong></div>
          <div class="mine-stat-chip"><span>${esc(t('mineOntimeCount'))}</span><strong class="tabular text-ok">${ontime}</strong></div>
          <div class="mine-stat-chip"><span>${esc(t('mineLateCount'))}</span><strong class="tabular ${late > 0 ? 'text-amber' : ''}">${late}</strong></div>
          <div class="mine-stat-chip"><span>${esc(t('mineMinutesReady'))}</span><strong class="tabular text-primary">${minutesList.length}</strong></div>
        </div>
      </div>
      ${pendingManagedMinutes.length ? `
        <button type="button" class="mine-pending-alert ${state.mineFilter === 'pending_minutes' ? 'active' : ''}" data-mfilter="pending_minutes">
          ${icon('file', 'ico ico-sm')}
          <span>${esc(t('minePendingMinutesBanner', { n: pendingManagedMinutes.length }))}</span>
        </button>
      ` : ''}
    `;

    // 同步分段器计数与激活态
    const tabCounts = {
      all: allMine.length,
      joined: joinedList.length,
      managed: managedList.length,
      minutes: minutesList.length
    };
    document.querySelectorAll('#mineFilterSeg .seg-item').forEach((btn) => {
      const key = btn.dataset.mfilter;
      btn.classList.toggle('active', key === state.mineFilter);
      const baseLabel = t('mineTab' + key[0].toUpperCase() + key.slice(1));
      btn.innerHTML = `${esc(baseLabel)} <span class="seg-count">${tabCounts[key] || 0}</span>`;
    });

    const range = $('mineRange') ? $('mineRange').value : 'all';
    const kw = $('mineSearch') ? $('mineSearch').value.trim().toLowerCase() : '';
    const scopeIds = new Set(meetingsInScope(range).map((m) => m.id));

    const filtered = allMine.filter((m) => {
      if (!scopeIds.has(m.id)) return false;
      if (state.mineFilter === 'joined' && !(m.myCheckin && m.myCheckin.status !== 'leave')) return false;
      if (state.mineFilter === 'managed' && !(m.organizerId === meId || (m.recorderIds || []).includes(meId) || (m.trainingOwnerIds || []).includes(meId))) return false;
      if (state.mineFilter === 'minutes' && !(m.stats && m.stats.minutesUploaded)) return false;
      if (state.mineFilter === 'pending_minutes' && !((m.organizerId === meId || (m.recorderIds || []).includes(meId)) && !(m.stats && m.stats.minutesUploaded))) return false;
      if (kw) {
        const hay = `${m.title} ${m.location || ''} ${m.hostName || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const listEl = $('mineList');
    const emptyEl = $('mineEmpty');
    if (!filtered.length) {
      listEl.innerHTML = '';
      listEl.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      emptyEl.innerHTML = emptyStateHtml(allMine.length ? t('emptyFiltered') : t('mineEmpty'));
      return;
    }
    listEl.classList.remove('hidden');
    emptyEl.classList.add('hidden');

    listEl.innerHTML = filtered.map((m) => {
      const badge = mineStatusBadge(m, meId);
      const hasMin = Boolean(m.stats && m.stats.minutesUploaded);
      const attCount = (m.stats && m.stats.attachmentCount) || 0;
      const roleLabels = [];
      if (m.organizerId === meId) roleLabels.push(t('mineRoleOrganizer'));
      if ((m.recorderIds || []).includes(meId)) roleLabels.push(t('mineRoleRecorder'));
      if ((m.trainingOwnerIds || []).includes(meId)) roleLabels.push(t('mineRoleTrainer'));
      const isTraining = m.meetingType === 'training';
      const parts = String(m.date || '').split('-');
      const shortDate = parts.length === 3 ? `${parts[1]}/${parts[2]}` : m.date;

      const primaryAction = hasMin
        ? `<button type="button" class="btn btn-soft btn-sm" data-open-minutes="${esc(m.id)}">${icon('file')}<span>${esc(t('viewMinutes'))}${attCount ? ` (${attCount})` : ''}</span></button>`
        : (m.canManageMinutes
          ? `<button type="button" class="btn btn-amber btn-sm" data-open-minutes="${esc(m.id)}">${icon('edit')}<span>${esc(t('uploadMinutes'))}</span></button>`
          : '');
      const feedbackAction = isTraining
        ? `<button type="button" class="btn ${!m.myFeedback && m.feedbackMeta && m.feedbackMeta.promptReady ? 'btn-amber' : 'btn-soft'} btn-sm" data-open-feedback="${esc(m.id)}">${icon('star')}<span>${esc(t('tabFeedback'))}</span></button>`
        : '';

      return `
        <div class="mine-row">
          <div class="mine-date-col">
            <div class="mine-date-md tabular">${esc(shortDate)}</div>
            <div class="mine-date-time tabular">${esc(m.startTime)}–${esc(m.endTime)}</div>
          </div>
          <div class="mine-main">
            <div class="mine-title-line">
              ${isTraining ? `<span class="pill pill-training">${esc(t('trainingBadge'))}</span>` : ''}
              <span class="meeting-title" data-open-detail="${esc(m.id)}">${esc(m.title)}</span>
              ${roleLabels.map((rl) => `<span class="pill pill-violet">${esc(rl)}</span>`).join('')}
              ${hasMin ? `<span class="pill pill-ok">${esc(t('minutesUploaded'))}</span>` : ''}
              ${isTraining && m.myFeedback ? `<span class="pill pill-ok">${esc(t('feedbackSubmittedBadge'))}</span>` : ''}
            </div>
            <div class="mine-meta-line">
              ${badge.pill}
              ${badge.timeText ? `<span class="meta-item mono">${icon('clock')}<span>${esc(badge.timeText)}</span></span>` : ''}
              ${m.location ? `<span class="meta-item">${icon('pin')}<span>${esc(m.location)}</span></span>` : ''}
              ${m.hostName ? `<span class="meta-item">${icon('mic')}<span>${esc(m.hostName)}</span></span>` : ''}
            </div>
          </div>
          <div class="mine-actions">
            ${canEnterCode(m) ? `<button type="button" class="btn btn-primary btn-sm" data-open-code-checkin="${esc(m.id)}">${icon('check')}<span>${esc(t('codeCheckinBtn'))}</span></button>` : ''}
            ${m.canManage ? `<button type="button" class="btn btn-soft btn-sm" data-open-qr="${esc(m.id)}">${icon('qr')}<span>${esc(t('openQrPopup'))}</span></button>` : ''}
            ${feedbackAction}
            ${primaryAction}
            <button type="button" class="btn btn-ghost btn-sm" data-open-detail="${esc(m.id)}">${esc(t('viewDetail'))}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ------------------------------ Tab 3: 统计报表（重构） ------------------------------ */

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

  function allDepartments() {
    const set = new Set();
    for (const u of state.users) {
      if (u.department) set.add(u.department);
    }
    for (const m of state.meetings) {
      for (const r of (m.checkins || [])) {
        if (r.department) set.add(r.department);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }

  function computeScopedMeetingView(m, dept, userById) {
    if (!dept) return { meeting: m, stats: m.stats || {}, relevant: true };
    const expectedIds = (m.expectedUserIds || []).filter((id) => {
      const u = userById.get(id);
      return u && u.department === dept;
    });
    const expectedSet = new Set(expectedIds);
    const checkins = (m.checkins || []).filter((r) => {
      if (r.department === dept) return true;
      const u = r.userId ? userById.get(r.userId) : null;
      return Boolean(u && u.department === dept);
    });
    if (!expectedIds.length && !checkins.length) return { meeting: m, stats: null, relevant: false };

    const checkedExpectedIds = new Set();
    const leaveExpectedIds = new Set();
    let ontimeCount = 0;
    let lateCount = 0;
    let manualCount = 0;
    let leaveCount = 0;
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
      if (r.userId && expectedSet.has(r.userId)) checkedExpectedIds.add(r.userId);
    }
    const absentUserIds = expectedIds.filter((id) => !checkedExpectedIds.has(id) && !leaveExpectedIds.has(id));
    const expectedCount = expectedIds.length;
    const expectedPresentCount = checkedExpectedIds.size;
    const attendanceRate = expectedCount > 0 ? Math.round((expectedPresentCount / expectedCount) * 100) : null;
    return {
      meeting: m,
      relevant: true,
      stats: {
        ...(m.stats || {}),
        expectedCount,
        expectedPresentCount,
        presentCount,
        ontimeCount,
        lateCount,
        manualCount,
        leaveCount,
        absentCount: absentUserIds.length,
        absentUserIds,
        attendanceRate
      }
    };
  }

  function renderStatsTrendChart(items) {
    const el = $('statsTrendChart');
    const badge = $('statsTrendBadge');
    const recent = [...items]
      .sort((a, b) => `${a.meeting.date} ${a.meeting.startTime}`.localeCompare(`${b.meeting.date} ${b.meeting.startTime}`))
      .slice(-8);

    if (!recent.length) {
      badge.textContent = '0';
      el.innerHTML = `<div class="viz-empty">${esc(t('statsDistEmpty'))}</div>`;
      return;
    }
    badge.textContent = `${recent.length} ${getLang() === 'en' ? 'recent' : '场近期会议'}`;

    const W = 560;
    const H = 182;
    const padL = 38;
    const padR = 22;
    const padT = 22;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxPresent = Math.max(1, ...recent.map((x) => x.stats.presentCount || 0));

    const pts = recent.map((item, i) => {
      const m = item.meeting;
      const st = item.stats;
      const hasRate = typeof st.attendanceRate === 'number';
      const pct = hasRate ? Math.max(0, Math.min(100, st.attendanceRate)) : Math.round(((st.presentCount || 0) / maxPresent) * 100);
      const x = recent.length === 1
        ? padL + plotW / 2
        : padL + (plotW * (i + 0.5)) / recent.length;
      const y = padT + plotH - (pct / 100) * plotH;
      const displayVal = hasRate ? `${st.attendanceRate}%` : `${st.presentCount || 0}`;
      const shortTitle = m.title.length > 8 ? m.title.slice(0, 7) + '…' : m.title;
      const md = String(m.date || '').slice(5);
      const tip = `${m.title} · ${m.date} · ${t('statPresent')} ${st.presentCount || 0}${st.expectedCount ? '/' + st.expectedCount : ''}${hasRate ? ' (' + st.attendanceRate + '%)' : ''}`;
      return { id: m.id, x, y, pct, displayVal, shortTitle, md, tip };
    });

    const lineD = pts.length > 1
      ? pts.map((p, i) => {
        if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
        const prev = pts[i - 1];
        const cx = ((prev.x + p.x) / 2).toFixed(1);
        return `C ${cx} ${prev.y.toFixed(1)}, ${cx} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      }).join(' ')
      : '';
    const baseY = (padT + plotH).toFixed(1);
    const areaD = pts.length > 1
      ? `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`
      : '';

    const maxPct = Math.max(...pts.map((p) => p.pct));
    const maxIdx = pts.findIndex((p) => p.pct === maxPct);
    const colW = plotW / Math.max(1, recent.length);
    const gridLevels = [100, 50, 0];
    const pal = themePalette();

    el.innerHTML = `
      <div class="trend-svg-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="trend-svg" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${pal.trendArea}" stop-opacity="${pal.trendAreaOpacity}"/>
              <stop offset="100%" stop-color="${pal.trendArea}" stop-opacity="0.0"/>
            </linearGradient>
          </defs>
          ${gridLevels.map((lv) => {
            const gy = (padT + plotH - (lv / 100) * plotH).toFixed(1);
            return `
              <line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" class="trend-grid-line"/>
              <text x="${padL - 8}" y="${Number(gy) + 3.5}" text-anchor="end" class="trend-axis-text">${lv}%</text>
            `;
          }).join('')}
          ${areaD ? `<path d="${areaD}" fill="url(#trendAreaGrad)"/>` : ''}
          ${lineD ? `<path d="${lineD}" fill="none" stroke="${pal.trendStroke}" stroke-width="2.2" stroke-linecap="round"/>` : ''}
          ${pts.map((p, idx) => {
            const isMax = pts.length > 1 && idx === maxIdx;
            return `
            <g class="trend-point-group" data-open-detail="${esc(p.id)}">
              <title>${esc(p.tip)}</title>
              <rect x="${(p.x - colW / 2).toFixed(1)}" y="${padT}" width="${colW.toFixed(1)}" height="${plotH}" rx="5" class="trend-bar-bg"/>
              <line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${baseY}" stroke="${pal.trendStroke}" stroke-opacity="0.16" stroke-width="1"/>
              <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7" class="trend-point-halo ${isMax ? 'is-max' : ''}"/>
              <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" class="trend-point-dot ${isMax ? 'is-max' : ''}"/>
              <text x="${p.x.toFixed(1)}" y="${Math.max(12, p.y - 10).toFixed(1)}" text-anchor="middle" class="trend-point-val ${isMax ? 'is-max' : ''}">${esc(p.displayVal)}</text>
              <text x="${p.x.toFixed(1)}" y="${H - 18}" text-anchor="middle" class="trend-x-label">${esc(p.shortTitle)}</text>
              <text x="${p.x.toFixed(1)}" y="${H - 4}" text-anchor="middle" class="trend-x-date">${esc(p.md)}</text>
            </g>
          `;
          }).join('')}
        </svg>
      </div>
    `;
  }

  function renderStatsDistChart(totals) {
    const el = $('statsDistChart');
    const pal = themePalette();
    const d = pal.donut || {};
    const segments = [
      { key: 'ontime', label: t('rec_ontime'), count: totals.ontime, color: d.ontime || '#1F5C4D' },
      { key: 'manual', label: t('rec_manual'), count: totals.manual, color: d.manual || '#3A6F82' },
      { key: 'leave', label: t('rec_leave'), count: totals.leave, color: d.leave || '#6E5A82' },
      { key: 'late', label: t('rec_late'), count: totals.late, color: d.late || '#B4651A' },
      { key: 'absent', label: t('rec_absent'), count: totals.absent, color: d.absent || '#B3402E' }
    ];
    const total = segments.reduce((s, x) => s + x.count, 0);
    if (!total) {
      el.innerHTML = `<div class="viz-empty">${esc(t('statsDistEmpty'))}</div>`;
      return;
    }

    const r = 49;
    const c = 2 * Math.PI * r;
    let offset = 0;
    const circles = segments.filter((s) => s.count > 0).map((s) => {
      const len = (s.count / total) * c;
      const gap = segments.filter((x) => x.count > 0).length > 1 ? 2.4 : 0;
      const drawLen = Math.max(1.5, len - gap);
      const svg = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${s.color}" stroke-width="9.5" stroke-dasharray="${drawLen.toFixed(2)} ${(c - drawLen).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" stroke-linecap="butt"/>`;
      offset += len;
      return svg;
    }).join('');

    el.innerHTML = `
      <div class="dist-wrap">
        <div class="donut-box">
          <svg viewBox="0 0 120 120" class="donut-svg">
            <circle cx="60" cy="60" r="${r}" fill="none" stroke="${pal.donutTrack}" stroke-width="9.5"/>
            ${circles}
          </svg>
          <div class="donut-center">
            <strong class="tabular">${total}</strong>
            <span>${esc(t('statsDistTotal'))}</span>
          </div>
        </div>
        <div class="dist-legend">
          ${segments.map((s) => {
            const pct = Math.round((s.count / total) * 100);
            return `
              <div class="dist-row">
                <span class="dist-key"><span class="dist-dot" style="background:${s.color}"></span>${esc(s.label)}</span>
                <span class="dist-val tabular"><strong>${s.count}</strong> <span class="muted">(${pct}%)</span></span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function buildStatsData() {
    const userById = new Map(state.users.map((u) => [u.id, u]));
    const scopedRaw = sortedMeetings(meetingsInScope(state.statsScope));
    const items = scopedRaw
      .map((m) => computeScopedMeetingView(m, state.statsDept, userById))
      .filter((x) => x.relevant);

    const perUser = new Map();
    for (const u of state.users) {
      if (state.statsDept && u.department !== state.statsDept) continue;
      perUser.set(u.id, { user: u, joined: 0, ontime: 0, late: 0, manual: 0, leave: 0, absent: 0 });
    }
    for (const item of items) {
      const m = item.meeting;
      const st = item.stats;
      for (const r of (m.checkins || [])) {
        if (!r.userId || !perUser.has(r.userId)) continue;
        const row = perUser.get(r.userId);
        if (r.status === 'leave') { row.leave += 1; continue; }
        row.joined += 1;
        if (r.status === 'ontime') row.ontime += 1;
        else if (r.status === 'late') row.late += 1;
        else if (r.status === 'manual') row.manual += 1;
      }
      for (const absId of (st.absentUserIds || [])) {
        if (perUser.has(absId)) perUser.get(absId).absent += 1;
      }
    }

    const memberRows = [...perUser.values()]
      .filter((x) => (x.joined > 0 || x.absent > 0 || x.leave > 0))
      .filter((x) => !state.statsOnlyActive || x.user.active)
      .map((x) => {
        const denom = x.joined + x.absent;
        return { ...x, rate: denom > 0 ? Math.round((x.joined / denom) * 100) : 100 };
      });

    return { items, memberRows };
  }

  function renderStatsTab() {
    // 填充部门下拉
    const depts = allDepartments();
    const deptSelect = $('statsDeptFilter');
    if (deptSelect) {
      if (state.statsDept && !depts.includes(state.statsDept)) state.statsDept = '';
      deptSelect.innerHTML = `<option value="">${esc(t('allDepartments'))}</option>` +
        depts.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
      deptSelect.value = state.statsDept;
    }

    const { items, memberRows } = buildStatsData();

    const totalMeetings = items.length;
    const openMeetings = items.filter((x) => displayStatus(x.meeting) === 'open').length;
    const closedMeetings = items.filter((x) => x.meeting.checkinStatus === 'closed').length;
    const totalAttend = items.reduce((s, x) => s + (x.stats.presentCount || 0), 0);
    const rateList = items.map((x) => x.stats.attendanceRate).filter((v) => typeof v === 'number');
    const avgAttendNum = rateList.length ? Math.round(rateList.reduce((a, b) => a + b, 0) / rateList.length) : null;
    const ontimeSum = items.reduce((s, x) => s + (x.stats.ontimeCount || 0), 0);
    const lateSum = items.reduce((s, x) => s + (x.stats.lateCount || 0), 0);
    const manualSum = items.reduce((s, x) => s + (x.stats.manualCount || 0), 0);
    const leaveSum = items.reduce((s, x) => s + (x.stats.leaveCount || 0), 0);
    const absentSum = items.reduce((s, x) => s + (x.stats.absentCount || 0), 0);
    const avgOntimeNum = (ontimeSum + lateSum) > 0 ? Math.round((ontimeSum / (ontimeSum + lateSum)) * 100) : null;
    const minDone = items.filter((x) => x.meeting.stats && x.meeting.stats.minutesUploaded).length;
    const minRateNum = totalMeetings > 0 ? Math.round((minDone / totalMeetings) * 100) : null;

    $('statsKpiGrid').innerHTML = [
      kpiCardHtml(t('statTotalMeetings'), totalMeetings, {
        iconName: 'calendar', iconCls: 'blue',
        sub: t('statMeetingsSub', { open: openMeetings, closed: closedMeetings })
      }),
      kpiCardHtml(t('statAvgAttendRate'), avgAttendNum != null ? avgAttendNum + '%' : '-', {
        valueCls: 'accent', iconName: 'users', iconCls: 'emerald',
        sub: `${t('statTotalAttend')} ${totalAttend}`,
        barPct: avgAttendNum
      }),
      kpiCardHtml(t('statAvgOntimeRate'), avgOntimeNum != null ? avgOntimeNum + '%' : '-', {
        iconName: 'checkCircle', iconCls: 'emerald',
        sub: t('statOntimeSub', { ontime: ontimeSum, late: lateSum }),
        barPct: avgOntimeNum
      }),
      kpiCardHtml(t('statMinutesRate'), minRateNum != null ? minRateNum + '%' : '-', {
        valueCls: minRateNum != null && minRateNum < 80 ? 'amber' : '', iconName: 'file', iconCls: 'amber',
        sub: t('statMinutesSub', { done: minDone, total: totalMeetings }),
        barPct: minRateNum
      })
    ].join('');

    // 培训满意度概览条（仅当当前用户可见至少 1 场培训会议时展示）
    const trainingStrip = $('statsTrainingStrip');
    if (trainingStrip) {
      const trainingItems = items.filter((x) => x.meeting.meetingType === 'training' && x.meeting.canManageFeedback && x.meeting.feedbackSummary);
      if (!trainingItems.length) {
        trainingStrip.classList.add('hidden');
        trainingStrip.innerHTML = '';
      } else {
        const allResps = [];
        for (const ti of trainingItems) {
          for (const r of (ti.meeting.feedbackResponses || [])) allResps.push(r);
        }
        const n = allResps.length;
        const avgOverall = n > 0
          ? (allResps.reduce((s, r) => s + (Number(r.overall) || 0), 0) / n).toFixed(1) + '★'
          : '–';
        trainingStrip.classList.remove('hidden');
        trainingStrip.innerHTML = `
          <div class="training-strip-head">
            <span class="pill pill-training">${icon('star')}<span>${esc(t('statsTrainingTitle'))}</span></span>
            <span class="muted" style="font-size:12.5px">${esc(t('statsTrainingCount'))} <strong class="tabular">${trainingItems.length}</strong> · ${esc(t('statsTrainingResponses'))} <strong class="tabular">${n}</strong></span>
          </div>
          <div class="training-strip-metrics">
            <div class="training-strip-item primary"><span>${esc(t('statsTrainingAvg'))}</span><strong class="tabular">${esc(avgOverall)}</strong></div>
          </div>
        `;
      }
    }

    renderStatsTrendChart(items);
    renderStatsDistChart({
      ontime: ontimeSum,
      manual: manualSum,
      late: lateSum,
      leave: leaveSum,
      absent: absentSum
    });

    // 双 Tab 状态与工具条联动
    const isMembers = state.statsView === 'members';
    $('statsViewMeetingsBtn').classList.toggle('active', !isMembers);
    $('statsViewMembersBtn').classList.toggle('active', isMembers);
    $('statsViewMeetingsBtn').innerHTML = `${esc(t('statsTabMeetings'))} <span class="seg-count">${items.length}</span>`;
    $('statsViewMembersBtn').innerHTML = `${esc(t('statsTabMembers'))} <span class="seg-count">${memberRows.length}</span>`;
    $('statsMeetingsPane').classList.toggle('hidden', isMembers);
    $('statsMembersPane').classList.toggle('hidden', !isMembers);
    $('statsMemberSort').classList.toggle('hidden', !isMembers);
    $('statsOnlyActiveWrap').classList.toggle('hidden', !isMembers);
    $('statsSearch').placeholder = t(isMembers ? 'statsSearchMemberPh' : 'statsSearchMeetingPh');
    $('exportStatsBtnText').textContent = t(isMembers ? 'exportMemberCsv' : 'exportReportCsv');

    const kw = $('statsSearch').value.trim().toLowerCase();

    if (!isMembers) {
      const shownMeetings = items.filter((x) => {
        if (!kw) return true;
        const m = x.meeting;
        return `${m.title} ${m.location || ''} ${m.hostName || ''}`.toLowerCase().includes(kw);
      });
      $('statsMeetingTbody').innerHTML = shownMeetings.length
        ? shownMeetings.map((x) => {
          const m = x.meeting;
          const st = x.stats;
          const pct = st.expectedCount > 0 ? Math.min(100, Math.round((st.expectedPresentCount / st.expectedCount) * 100)) : (st.presentCount > 0 ? 100 : 0);
          const attLabel = st.expectedCount > 0
            ? `${st.expectedPresentCount}/${st.expectedCount} (${st.attendanceRate}%)`
            : `${st.presentCount || 0}`;
          return `
            <tr>
              <td>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  ${m.meetingType === 'training' ? `<span class="pill pill-training">${esc(t('trainingBadge'))}</span>` : ''}
                  <span class="meeting-title-sm" data-open-detail="${esc(m.id)}">${esc(m.title)}</span>
                  ${m.meetingType === 'training' && m.canManageFeedback && m.feedbackSummary && m.feedbackSummary.avgOverall != null ? `<span class="pill pill-ok tabular">${m.feedbackSummary.avgOverall}★ (${m.feedbackSummary.submittedCount})</span>` : ''}
                </div>
                ${m.location ? `<div class="muted" style="font-size:12px">${esc(m.location)}</div>` : ''}
              </td>
              <td class="mono">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</td>
              <td>
                <div class="inline-progress">
                  <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                  <span class="tabular">${esc(attLabel)}</span>
                </div>
              </td>
              <td class="tabular">${st.lateCount ? `<span class="pill pill-late">${st.lateCount}</span>` : '<span class="muted">0</span>'}</td>
              <td>${m.stats && m.stats.minutesUploaded ? `<span class="pill pill-ok">${esc(t('minutesUploaded'))}</span>` : `<span class="pill pill-muted">${esc(t('minutesPending'))}</span>`}</td>
              <td style="text-align:right"><a class="btn btn-ghost btn-sm" href="/api/meetings/${encodeURIComponent(m.id)}/export.csv?lang=${encodeURIComponent(getLang())}">${icon('download')}<span>CSV</span></a></td>
            </tr>
          `;
        }).join('')
        : `<tr><td colspan="6" class="empty">${esc(t('emptyFiltered'))}</td></tr>`;
    } else {
      const sortKey = state.statsMemberSort;
      const shownMembers = memberRows
        .filter((x) => {
          if (!kw) return true;
          return `${x.user.name} ${x.user.nameEn || ''} ${x.user.department || ''}`.toLowerCase().includes(kw);
        })
        .sort((a, b) => {
          if (sortKey === 'rate') return b.rate - a.rate || b.joined - a.joined;
          if (sortKey === 'late') return b.late - a.late || b.joined - a.joined;
          if (sortKey === 'absent') return b.absent - a.absent || b.joined - a.joined;
          return b.joined - a.joined || b.rate - a.rate;
        });

      $('statsMemberTbody').innerHTML = shownMembers.length
        ? shownMembers.map((x, idx) => `
          <tr>
            <td><span class="rank-badge ${idx < 3 ? 'top-' + (idx + 1) : ''}">${idx + 1}</span></td>
            <td>
              <span class="person-cell">
                ${avatarHtml(x.user.name, 'avatar-sm')}
                <strong>${esc(shortUserName(x.user))}</strong>
                ${x.user.departed ? `<span class="pill pill-absent">${esc(t('mDeparted'))}</span>` : (!x.user.active ? `<span class="pill pill-closed">${esc(t('mDisabled'))}</span>` : '')}
              </span>
            </td>
            <td>${esc(x.user.department || '-')}</td>
            <td>
              <div class="inline-progress">
                <div class="progress-track"><div class="progress-fill" style="width:${x.rate}%"></div></div>
                <span class="tabular">${x.rate}%</span>
              </div>
            </td>
            <td class="tabular"><strong>${x.joined}</strong></td>
            <td class="tabular">${x.ontime}</td>
            <td class="tabular">${x.late ? `<span class="pill pill-late">${x.late}</span>` : '<span class="muted">0</span>'}</td>
            <td class="tabular">${x.absent ? `<span class="pill pill-absent">${x.absent}</span>` : '<span class="muted">0</span>'}</td>
          </tr>
        `).join('')
        : `<tr><td colspan="8" class="empty">${esc(t('emptyFiltered'))}</td></tr>`;
    }
  }

  function exportSummaryCsv() {
    const { items, memberRows } = buildStatsData();
    const isEn = getLang() === 'en';
    const escCell = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    };

    let rows;
    let fileName;
    if (state.statsView === 'members') {
      const headers = isEn
        ? ['Name', 'English Name', 'Department', 'Status', 'AttendanceRate', 'Attended', 'OnTime', 'Late', 'Absent']
        : ['姓名', '英文名', '部门', '在职状态', '出勤率', '参会次数', '准时', '迟到', '未到'];
      rows = [headers, ...memberRows.map((x) => [
        x.user.name, x.user.nameEn || '', x.user.department || '',
        x.user.departed ? t('mDeparted') : (x.user.active ? t('mActive') : t('mDisabled')),
        x.rate + '%', x.joined, x.ontime, x.late, x.absent
      ])];
      fileName = `meetingsign-members-${todayStr()}.csv`;
    } else {
      const headers = isEn
        ? ['Title', 'Date', 'Time', 'Room', 'Expected', 'Present', 'OnTime', 'Late', 'Absent', 'AttendanceRate', 'Minutes']
        : ['会议名称', '日期', '时间', '地点', '应到', '实到', '准时', '迟到', '未到', '出勤率', '纪要状态'];
      rows = [headers, ...items.map((x) => {
        const m = x.meeting;
        const st = x.stats || {};
        return [
          m.title, m.date, `${m.startTime}-${m.endTime}`, m.location || '',
          st.expectedCount || 0, st.presentCount || 0, st.ontimeCount || 0,
          st.lateCount || 0, st.absentCount || 0,
          st.attendanceRate != null ? st.attendanceRate + '%' : '-',
          m.stats && m.stats.minutesUploaded ? t('minutesUploaded') : t('minutesPending')
        ];
      })];
      fileName = `meetingsign-summary-${todayStr()}.csv`;
    }
    const csv = '\uFEFF' + rows.map((r) => r.map(escCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ------------------------------ Tab 4: 成员管理（企微实时同步与离职过滤） ------------------------------ */

  function renderWecomSyncBanner() {
    const banner = $('wecomSyncBanner');
    if (!banner) return;
    banner.classList.toggle('hidden', !state.wecomEnabled);
    if (!state.wecomEnabled) return;

    const lastAt = Number(state.meta && state.meta.lastWecomSyncAt) || 0;
    const sum = state.meta && state.meta.lastWecomSyncSummary;
    const autoMin = Number(state.meta && state.meta.wecomAutoSyncMinutes) || 0;

    $('wecomSyncStatusText').textContent = lastAt
      ? t('syncWecomLastAt', { time: formatDateTime(lastAt) })
      : t('syncWecomNever');
    $('wecomAutoSyncBadge').textContent = autoMin > 0
      ? t('syncWecomAutoOn', { n: autoMin })
      : t('syncWecomAutoOff');

    if (sum && sum.error) {
      $('wecomSyncSubText').innerHTML = `<span class="text-danger">${esc(sum.error)}</span>`;
    } else if (sum && lastAt) {
      $('wecomSyncSubText').textContent = t('syncWecomSummaryTag', {
        active: sum.activeWecomCount || 0,
        departed: sum.departed || 0
      });
    } else {
      $('wecomSyncSubText').textContent = '';
    }

    const btn = $('syncWecomMembersBtn');
    btn.disabled = state.wecomSyncing;
    $('syncWecomBtnText').textContent = t(state.wecomSyncing ? 'syncWecomRunning' : 'syncWecomNow');
    $('syncWecomIcon').classList.toggle('spin-ico', state.wecomSyncing);
  }

  function renderMembersTab() {
    renderWecomSyncBanner();

    const activeCount = state.users.filter((u) => u.active).length;
    const inactiveCount = state.users.length - activeCount;
    $('memFilterActiveBtn').innerHTML = `${esc(t('memberFilterActive'))} <span class="seg-count">${activeCount}</span>`;
    $('memFilterInactiveBtn').innerHTML = `${esc(t('memberFilterInactive'))} <span class="seg-count">${inactiveCount}</span>`;
    $('memFilterAllBtn').innerHTML = `${esc(t('all'))} <span class="seg-count">${state.users.length}</span>`;
    document.querySelectorAll('#memberFilterSeg .seg-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.memfilter === state.memberFilter);
    });

    const depts = [...new Set(state.users.map((u) => u.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const deptSelect = $('memberDeptFilter');
    if (deptSelect) {
      if (state.memberDept && !depts.includes(state.memberDept)) state.memberDept = '';
      deptSelect.innerHTML = `<option value="">${esc(t('allDepartments'))}</option>` +
        depts.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
      deptSelect.value = state.memberDept;
    }

    const kw = $('memberSearch') ? $('memberSearch').value.trim().toLowerCase() : '';
    const shown = state.users.filter((u) => {
      if (state.memberFilter === 'active' && !u.active) return false;
      if (state.memberFilter === 'inactive' && u.active) return false;
      if (state.memberDept && u.department !== state.memberDept) return false;
      if (kw) {
        const hay = `${u.name} ${u.nameEn || ''} ${u.department || ''} ${u.wecomUserId || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const tbody = $('memberTbody');
    const emptyEl = $('memberEmpty');
    if (!shown.length) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('hidden');
      emptyEl.innerHTML = emptyStateHtml(t('emptyFiltered'));
      return;
    }
    emptyEl.classList.add('hidden');

    const actorIsSuper = Boolean(state.user && state.user.isSuperAdmin);
    tbody.innerHTML = shown.map((u) => {
      const statusBadge = u.active
        ? `<span class="pill pill-ok">${esc(t('mActive'))}</span>`
        : (u.departed
          ? `<span class="pill pill-absent" title="${esc(u.departedAt ? formatDateTime(u.departedAt) : '')}">${esc(t('mDeparted'))}</span>`
          : `<span class="pill pill-closed">${esc(t('mDisabled'))}</span>`);
      const roleBadge = u.isSuperAdmin
        ? `<span class="pill pill-training">${icon('shield')}<span>${esc(t('roleSuperAdmin'))}</span></span>`
        : `<span class="pill ${u.role === 'admin' ? 'pill-violet' : 'pill-muted'}">${esc(u.role === 'admin' ? t('roleAdmin') : t('roleMember'))}</span>`;
      const canManageRow = !u.isSuperAdmin || actorIsSuper;
      return `
        <tr class="${u.active ? '' : 'row-dimmed'}">
          <td>
            <span class="person-cell">
              ${avatarHtml(u.name, 'avatar-sm')}
              <span><strong>${esc(u.name)}</strong>${u.nameEn ? `<div class="muted" style="font-size:11.5px">${esc(u.nameEn)}</div>` : ''}</span>
            </span>
          </td>
          <td>${esc(u.department || '-')}</td>
          <td>${roleBadge}</td>
          <td>${u.wecomUserId ? `<span class="pill pill-soft-mono mono">${esc(u.wecomUserId)}</span>` : `<span class="muted">${esc(t('unbound'))}</span>`}</td>
          <td>${statusBadge}</td>
          <td style="text-align:right;white-space:nowrap">
            ${canManageRow && !u.active ? `<button type="button" class="btn btn-soft btn-sm" data-restore-member="${esc(u.id)}">${esc(t('restoreMember'))}</button>` : ''}
            ${canManageRow ? `<button type="button" class="btn btn-ghost btn-sm" data-edit-member="${esc(u.id)}">${esc(t('edit'))}</button>` : ''}
            ${canManageRow ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-pwd="${esc(u.id)}">${esc(t('resetPwd'))}</button>` : ''}
            ${!u.isSuperAdmin && u.id !== state.me ? `<button type="button" class="btn btn-danger btn-sm" data-del-member="${esc(u.id)}">${esc(t('delete'))}</button>` : ''}
          </td>
        </tr>
      `;
    }).join('');
  }

  /* ------------------------------ Tab 5: 操作审计（重构可读版） ------------------------------ */

  function auditActionMeta(action) {
    const a = String(action || '');
    const key = 'act_' + a.replace(/\./g, '_');
    const label = t(key) !== key ? t(key) : a;
    if (a.startsWith('checkin.')) return { cat: 'checkin', label, cls: 'pill-ok' };
    if (a.startsWith('meeting.') || a === 'wecom.notify.invite') return { cat: 'meeting', label, cls: 'pill-violet' };
    if (a.startsWith('feedback.') || a.startsWith('wecom.notify.feedback_')) return { cat: 'meeting', label, cls: 'pill-training' };
    if (a.startsWith('minutes.') || a === 'wecom.notify.minutes') return { cat: 'minutes', label, cls: 'pill-manual' };
    if (a.startsWith('user.') || a.startsWith('wecom.members.')) return { cat: 'member', label, cls: 'pill-leave' };
    if (a.startsWith('wecom.notify.')) return { cat: 'checkin', label, cls: 'pill-pending' };
    return { cat: 'auth', label, cls: 'pill-muted' };
  }

  function resolveAuditTarget(a) {
    const target = String(a.target || '').trim();
    if (!target) return '-';
    if (target.startsWith('m_')) {
      const m = state.meetings.find((x) => x.id === target);
      if (m) return m.title;
    }
    if (target.startsWith('u_')) {
      const u = state.users.find((x) => x.id === target);
      if (u) return shortUserName(u);
    }
    return target;
  }

  function formatAuditDetails(details) {
    let s = String(details || '').trim();
    if (!s) return '-';
    s = s.replace(/\btheme=([a-z0-9-]+)\b/g, (_, id) => `${t('themeAuditPrefix')}: ${themeDisplayName(id)}`);
    s = s.replace(/\((ontime|late|manual|leave)\)/g, (_, st) => `(${t('rec_' + st)})`);
    s = s.replace(/->\s*(open|pending|closed)\b/g, (_, st) => `→ ${t('st_' + st)}`);
    return s;
  }

  function renderAuditTab() {
    const tbody = $('auditTbody');
    const emptyEl = $('auditEmpty');
    const kw = $('auditSearch') ? $('auditSearch').value.trim().toLowerCase() : '';
    document.querySelectorAll('#auditCatSeg .seg-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.acat === state.auditCat);
    });

    const shown = state.auditLogs.slice(0, 300).filter((a) => {
      const meta = auditActionMeta(a.action);
      if (state.auditCat !== 'all' && meta.cat !== state.auditCat) return false;
      if (kw) {
        const hay = `${a.actorName || ''} ${meta.label} ${resolveAuditTarget(a)} ${formatAuditDetails(a.details)}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    if (!shown.length) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');
    tbody.innerHTML = shown.map((a) => {
      const meta = auditActionMeta(a.action);
      const targetText = resolveAuditTarget(a);
      const detailsText = formatAuditDetails(a.details);
      return `
        <tr>
          <td class="mono" style="white-space:nowrap">${esc(formatDateTime(a.at))}</td>
          <td><span class="person-cell">${avatarHtml(a.actorName || 'S', 'avatar-sm')}<span>${esc(a.actorName || '-')}</span></span></td>
          <td><span class="pill ${meta.cls}">${esc(meta.label)}</span></td>
          <td>${esc(targetText)}</td>
          <td class="muted">${esc(detailsText)}</td>
        </tr>
      `;
    }).join('');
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

    if ($('mTrainingOwnerChips')) {
      $('mTrainingOwnerChips').innerHTML = activeUsers.map((u) => `
        <span class="chip ${state.formTrainingOwnerIds.has(u.id) ? 'selected' : ''}" data-toggle-training-owner="${esc(u.id)}">
          ${esc(shortUserName(u))}
        </span>
      `).join('') || `<span class="muted">-</span>`;
    }

    updateWecomNotifyHint();
  }

  function updateTrainingSectionVisibility() {
    const sec = $('mTrainingSection');
    if (sec && $('mType')) {
      sec.classList.toggle('hidden', $('mType').value !== 'training');
    }
  }

  function countFormWecomTargets() {
    const relatedIds = new Set([...state.formExpectedIds, ...state.formRecorderIds]);
    const seen = new Set();
    for (const u of state.users) {
      if (!u.active || !relatedIds.has(u.id)) continue;
      const wid = String(u.wecomUserId || '').trim();
      if (wid) seen.add(wid);
    }
    return seen.size;
  }

  function updateWecomNotifyHint() {
    const hint = $('mWecomNotifyHint');
    if (!hint) return;
    if (!state.wecomEnabled) {
      hint.textContent = '';
      return;
    }
    const n = countFormWecomTargets();
    hint.textContent = n > 0 ? t('fWecomNotifyTargetCount', { n }) : '';
  }

  function openMeetingModal(meeting) {
    const isEdit = !!meeting;
    $('meetingModalTitle').textContent = t(isEdit ? 'editMeetingTitle' : 'createMeetingTitle');
    $('mId').value = isEdit ? meeting.id : '';
    $('mTitle').value = isEdit ? meeting.title : '';
    if ($('mType')) $('mType').value = isEdit ? (meeting.meetingType || 'regular') : 'regular';
    $('mDate').value = isEdit ? meeting.date : todayStr();
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const hhEnd = String(Math.min(23, now.getHours() + 1)).padStart(2, '0');
    $('mStart').value = isEdit ? meeting.startTime : `${hh}:00`;
    $('mEnd').value = isEdit ? meeting.endTime : `${hhEnd}:00`;
    $('mLocation').value = isEdit ? (meeting.location || '') : '';
    $('mHost').value = isEdit ? (meeting.hostName || '') : (state.user ? state.user.name : '');
    $('mStatus').value = isEdit ? meeting.checkinStatus : 'pending';
    $('mValidMinutes').value = isEdit
      ? (meeting.checkinValidMinutes || 15)
      : (state.meta.defaultCheckinValidMinutes || 15);
    $('mLateGrace').value = isEdit ? meeting.lateGraceMinutes : (state.meta.defaultLateGraceMinutes || 10);
    $('mAllowWalkIn').checked = isEdit ? meeting.allowWalkIn !== false : true;
    $('mAgenda').value = isEdit ? (meeting.agenda || '') : '';

    const notifyBox = $('mWecomNotifyBox');
    if (notifyBox) {
      notifyBox.classList.toggle('hidden', !state.wecomEnabled);
      $('mNotifyOnCreateWrap').classList.toggle('hidden', isEdit);
      $('mNotifyOnCreate').checked = !isEdit;
      $('mRemindBeforeStart').checked = isEdit ? Number(meeting.remindBeforeMinutes || 0) > 0 : true;
      const scheduleKey = isEdit ? `${meeting.date} ${meeting.startTime}` : '';
      const alreadySent = isEdit && Number(meeting.preStartRemindedAt) > 0 && meeting.preStartReminderKey === scheduleKey;
      $('mRemindSentHint').classList.toggle('hidden', !alreadySent);
    }

    state.formExpectedIds = new Set(isEdit ? (meeting.expectedUserIds || []) : []);
    state.formRecorderIds = new Set(isEdit ? (meeting.recorderIds || []) : []);
    state.formTrainingOwnerIds = new Set(isEdit ? (meeting.trainingOwnerIds || []) : []);
    if ($('mFeedbackAnonymous')) $('mFeedbackAnonymous').checked = isEdit ? Boolean(meeting.feedbackAnonymous) : false;
    renderMeetingFormChips();
    updateTrainingSectionVisibility();
    openModal('meetingModal');
  }

  /* ------------------------------ 签到码弹窗（二维码 + 4 位验证码） ------------------------------ */

  function currentQrModalMeeting() {
    return state.meetings.find((m) => m.id === state.qrModalMeetingId) || null;
  }

  async function openQrCodeModal(meetingId, { justCreated = false } = {}) {
    if (state.qrModalTimer) {
      clearInterval(state.qrModalTimer);
      state.qrModalTimer = null;
    }
    state.qrModalMeetingId = meetingId;
    state.qrModalData = null;
    state.qrModalJustCreated = Boolean(justCreated);
    state.qrModalBusy = false;
    openModal('qrCodeModal');
    renderQrCodeModal();
    state.qrModalTimer = setInterval(tickQrModalCountdown, 1000);
    await fetchQrModalData(false);
  }

  async function fetchQrModalData(rotate = false) {
    const id = state.qrModalMeetingId;
    if (!id || state.qrModalBusy) return;
    const timer = state.qrModalTimer;
    state.qrModalBusy = true;
    try {
      const data = rotate
        ? await api('POST', `/api/meetings/${encodeURIComponent(id)}/qr/rotate`)
        : await api('GET', `/api/meetings/${encodeURIComponent(id)}/qr`);
      if (state.qrModalTimer !== timer) return;
      state.qrModalData = data;
      state.qrModalClockOffset = (data.serverNow || Date.now()) - Date.now();
      if (data.meeting) {
        const idx = state.meetings.findIndex((x) => x.id === data.meeting.id);
        if (idx >= 0) state.meetings[idx] = data.meeting;
        else state.meetings.unshift(data.meeting);
        renderAll();
      }
      renderQrCodeModal();
      if (rotate) toast(t('saved'));
    } catch (e) {
      if (state.qrModalTimer === timer) toast(e.message, true);
    } finally {
      if (state.qrModalTimer === timer) state.qrModalBusy = false;
    }
  }

  function tickQrModalCountdown() {
    if (!state.qrModalMeetingId || !state.qrModalData || !state.qrModalData.active) return;
    const serverNow = Date.now() + state.qrModalClockOffset;
    const leftMs = Math.max(0, state.qrModalData.expiresAt - serverNow);
    if (leftMs <= 0) {
      state.qrModalData.active = false;
      state.qrModalData.expired = true;
      state.qrModalData.remainingSeconds = 0;
      renderQrCodeModal();
      return;
    }
    const totalMs = Math.max(60 * 1000, (state.qrModalData.validMinutes || 15) * 60 * 1000);
    const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
    const fill = $('qrModalCountdownFill');
    const txt = $('qrModalCountdownText');
    if (fill) fill.style.width = pct + '%';
    if (txt) txt.textContent = t('qrModalRemaining', { time: formatCountdown(leftMs / 1000) });
  }

  function renderQrCodeModal() {
    const m = currentQrModalMeeting();
    if (!m) return;
    const qr = state.qrModalData;
    const validMin = (qr && qr.validMinutes) || m.checkinValidMinutes || 15;
    const st = (qr && qr.checkinStatus) || m.checkinStatus;
    const isActive = st === 'open' && Boolean(qr && qr.active);
    const isExpired = st === 'open' && qr && !qr.active;

    $('qrModalTitle').textContent = m.title;
    $('qrModalSub').textContent = `${m.date} ${m.startTime}–${m.endTime}${m.location ? ' · ' + m.location : ''}`;
    $('qrModalCreatedBanner').classList.toggle('hidden', !state.qrModalJustCreated);

    const body = $('qrModalBody');
    const foot = $('qrModalFoot');

    if (!qr) {
      body.innerHTML = `<div class="empty">Loading...</div>`;
      foot.innerHTML = `<div class="grow"></div><button type="button" class="btn btn-ghost" data-close="qrCodeModal">${esc(t('close'))}</button>`;
      return;
    }

    if (st === 'pending') {
      body.innerHTML = `
        <div class="qr-modal-state-box">
          <div class="qr-modal-state-icon">${icon('qr', 'ico ico-lg')}</div>
          <h4>${esc(t('qrModalPendingTitle'))}</h4>
          <p>${esc(t('qrModalPendingDesc', { n: validMin }))}</p>
          <button type="button" id="qrModalRotateBtn" class="btn btn-primary btn-lg">${icon('qr')}<span>${esc(t('qrModalStartBtn', { n: validMin }))}</span></button>
        </div>
      `;
    } else if (st === 'closed') {
      body.innerHTML = `
        <div class="qr-modal-state-box">
          <div class="qr-modal-state-icon">${icon('clock', 'ico ico-lg')}</div>
          <h4>${esc(t('qrModalClosedTitle'))}</h4>
          <p>${esc(t('qrModalClosedDesc'))}</p>
          <button type="button" id="qrModalRotateBtn" class="btn btn-primary">${icon('refresh')}<span>${esc(t('qrModalReopenBtn', { n: validMin }))}</span></button>
        </div>
      `;
    } else if (isExpired) {
      body.innerHTML = `
        <div class="qr-modal-state-box warn">
          <div class="qr-modal-state-icon">${icon('clock', 'ico ico-lg')}</div>
          <h4>${esc(t('qrModalExpiredTitle'))}</h4>
          <p>${esc(t('qrModalExpiredDesc', { n: validMin }))}</p>
          <button type="button" id="qrModalRotateBtn" class="btn btn-primary">${icon('refresh')}<span>${esc(t('qrModalRefreshBtn', { n: m.checkinValidMinutes || 15 }))}</span></button>
        </div>
      `;
    } else if (isActive) {
      const digits = String(qr.code || '----').padStart(4, '-').slice(0, 4).split('');
      const leftSec = Math.max(0, Math.ceil((qr.expiresAt - (Date.now() + state.qrModalClockOffset)) / 1000));
      const pct = Math.max(0, Math.min(100, (leftSec / (validMin * 60)) * 100));
      body.innerHTML = `
        <div class="qr-modal-grid">
          <div class="qr-modal-qr-wrap">${qr.svg || ''}</div>
          <div class="qr-modal-code-panel">
            <div>
              <div class="qr-modal-code-label">${esc(t('qrModalCodeLabel'))}</div>
              <div class="code-tiles" style="margin-top:6px">
                ${digits.map((d) => `<span class="code-tile">${esc(d)}</span>`).join('')}
              </div>
            </div>
            <p class="field-hint" style="margin:0">${esc(t('qrModalCodeHint'))}</p>
            <div class="qr-modal-countdown">
              <div class="screen-countdown-bar"><div id="qrModalCountdownFill" class="screen-countdown-fill" style="width:${pct}%"></div></div>
              <div id="qrModalCountdownText" class="qr-modal-countdown-text">${esc(t('qrModalRemaining', { time: formatCountdown(leftSec) }))}</div>
            </div>
            <div class="qr-modal-code-actions">
              <button type="button" id="qrModalCopyCodeBtn" class="btn btn-soft btn-sm">${esc(t('qrModalCopyCode'))}</button>
              <button type="button" id="qrModalCopyLinkBtn" class="btn btn-ghost btn-sm">${icon('link')}<span>${esc(t('qrModalCopyCodeLink'))}</span></button>
              <button type="button" id="qrModalDownloadBtn" class="btn btn-ghost btn-sm">${icon('download')}<span>${esc(t('screenDownloadQr'))}</span></button>
            </div>
          </div>
        </div>
      `;
    }

    foot.innerHTML = `
      ${isActive ? `<button type="button" id="qrModalRotateBtn" class="btn btn-soft btn-sm">${icon('refresh')}<span>${esc(t('qrModalRefreshBtn', { n: m.checkinValidMinutes || 15 }))}</span></button>` : ''}
      <a class="btn btn-ghost btn-sm" href="/screen?id=${encodeURIComponent(m.id)}" target="_blank" rel="noopener">${icon('qr')}<span>${esc(t('openScreen'))}</span></a>
      <button type="button" id="qrModalGoDetailBtn" class="btn btn-ghost btn-sm">${esc(t('viewDetail'))}</button>
      <div class="grow"></div>
      <button type="button" class="btn btn-primary btn-sm" data-close="qrCodeModal">${esc(t('close'))}</button>
    `;
  }

  /* ------------------------------ 网页端普通参会人「输码签到」弹窗 ------------------------------ */

  function openCodeCheckinModal(meetingId) {
    const m = state.meetings.find((x) => x.id === meetingId);
    if (!m) return;
    state.codeCheckinMeetingId = meetingId;
    $('ccMeetingTitle').textContent = m.title;
    $('ccCodeInput').value = '';
    $('ccError').classList.add('hidden');
    $('ccSubmitBtn').disabled = false;
    openModal('codeCheckinModal');
    setTimeout(() => { try { $('ccCodeInput').focus(); } catch (e) { /* ignore */ } }, 60);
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

  function renderDetailModal(summaryOnly = false) {
    const m = currentDetailMeeting();
    if (!m) { closeModal('detailModal'); return; }
    const st = m.stats || {};

    const isTraining = m.meetingType === 'training';
    if (!isTraining && state.detailTab === 'feedback') {
      state.detailTab = 'checkins';
    }
    const recordersText = (m.recorderIds || []).map(userName).join('、') || '-';
    const effectiveOwnerIds = (m.trainingOwnerIds && m.trainingOwnerIds.length)
      ? m.trainingOwnerIds
      : (m.organizerId ? [m.organizerId] : []);
    const trainingOwnersText = effectiveOwnerIds.map(userName).join('、') || '-';
    const toggleLabel = m.checkinStatus === 'open' ? t('closeCheckin') : (m.checkinStatus === 'closed' ? t('reopenCheckin') : t('startCheckin'));
    const nextStatus = m.checkinStatus === 'open' ? 'closed' : 'open';

    const scheduleKey = `${m.date} ${m.startTime}`;
    const preStartSent = Number(m.preStartRemindedAt) > 0 && m.preStartReminderKey === scheduleKey;
    const preStartMin = Number(m.remindBeforeMinutes || 0);
    const preStartPill = (state.wecomEnabled && preStartMin > 0 && (preStartSent || m.checkinStatus !== 'closed'))
      ? `<span class="pill ${preStartSent ? 'pill-ok' : 'pill-muted'}">${icon('bell')}<span>${esc(preStartSent ? t('preStartRemindedTag') : t('preStartRemindTag', { n: preStartMin }))}</span></span>`
      : '';

    const validMin = m.checkinWindow?.validMinutes || m.checkinValidMinutes || 15;
    const canCodeSign = canEnterCode(m);

    $('detailSummary').innerHTML = `
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          ${statusPill(displayStatus(m))}
          ${isTraining ? `<span class="pill pill-training">${icon('star')}<span>${esc(t('meetingTypeTraining'))}</span></span>` : ''}
          ${isTraining && m.feedbackAnonymous ? `<span class="pill pill-leave">${icon('shield')}<span>${esc(t('feedbackAnonymousTag'))}</span></span>` : ''}
          <span class="pill pill-muted">${icon('shield')}<span>${esc(t('qrValidTag', { n: validMin }))}</span></span>
          <span class="pill pill-muted">${icon('clock')}<span>${esc(t('graceLabel', { n: m.lateGraceMinutes }))}</span></span>
          ${preStartPill}
        </div>
        <div class="detail-title">${esc(m.title)}</div>
        <div class="detail-meta-list">
          <span class="meta-item">${icon('calendar')}<span class="tabular">${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</span></span>
          ${m.location ? `<span class="meta-item">${icon('pin')}<span>${esc(m.location)}</span></span>` : ''}
          ${m.hostName ? `<span class="meta-item">${icon('mic')}<span>${esc(t('hostLabel'))}: ${esc(m.hostName)}</span></span>` : ''}
          <span class="meta-item">${icon('user')}<span>${esc(t('organizerLabel'))}: ${esc(userName(m.organizerId))}</span></span>
          <span class="meta-item">${icon('edit')}<span>${esc(t('recordersLabel'))}: ${esc(recordersText)}</span></span>
          ${isTraining ? `<span class="meta-item">${icon('star')}<span>${esc(t('trainingOwnersLabel'))}: ${esc(trainingOwnersText)}</span></span>` : ''}
        </div>
      </div>
      ${m.agenda ? `<div class="detail-agenda">${esc(m.agenda)}</div>` : ''}
      <div class="detail-toolbar">
        ${canCodeSign ? `<button type="button" class="btn btn-primary btn-sm" data-open-code-checkin="${esc(m.id)}">${icon('check')}<span>${esc(t('codeCheckinBtn'))}</span></button>` : ''}
        ${m.canManage ? `<button type="button" class="btn ${canCodeSign ? 'btn-soft' : 'btn-primary'} btn-sm" data-open-qr="${esc(m.id)}">${icon('qr')}<span>${esc(t('openQrPopup'))}</span></button>` : ''}
        ${m.canManage ? `<a class="btn btn-soft btn-sm" href="/screen?id=${encodeURIComponent(m.id)}" target="_blank" rel="noopener">${icon('qr')}<span>${esc(t('openScreen'))}</span></a>` : ''}
        ${m.canManage ? `<button type="button" class="btn ${m.checkinStatus === 'open' ? 'btn-amber' : 'btn-soft'} btn-sm" data-set-status="${esc(nextStatus)}">${esc(toggleLabel)}</button>` : ''}
        <a class="btn btn-ghost btn-sm" href="/api/meetings/${encodeURIComponent(m.id)}/export.csv?lang=${encodeURIComponent(getLang())}">${icon('download')}<span>${esc(t('exportCsv'))}</span></a>
        ${m.canManage ? `<button type="button" class="btn btn-ghost btn-sm" id="detailEditBtn">${icon('edit')}<span>${esc(t('edit'))}</span></button>` : ''}
        ${m.canManage ? `<button type="button" class="btn btn-danger btn-sm" id="detailDeleteBtn">${icon('trash')}<span>${esc(t('delete'))}</span></button>` : ''}
      </div>
    `;

    if (summaryOnly) return;
    if ($('detailFeedbackTabBtn')) {
      $('detailFeedbackTabBtn').classList.toggle('hidden', !isTraining);
    }
    document.querySelectorAll('#detailTabSeg .seg-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dtab === state.detailTab);
    });
    $('detailCheckinsPane').classList.toggle('hidden', state.detailTab !== 'checkins');
    $('detailMinutesPane').classList.toggle('hidden', state.detailTab !== 'minutes');
    if ($('detailFeedbackPane')) {
      $('detailFeedbackPane').classList.toggle('hidden', state.detailTab !== 'feedback');
    }

    const extra = [];
    if (state.detailTab === 'checkins' && m.canManage) {
      extra.push(`<button type="button" class="btn btn-soft btn-sm" id="openManualBtn">${icon('userPlus')}<span>${esc(t('manualCheckinBtn'))}</span></button>`);
      if (state.wecomEnabled && st.absentCount > 0) {
        extra.push(`<button type="button" class="btn btn-ghost btn-sm" data-wecom-notify="remind">${icon('bell')}<span>${esc(t('notifyAbsentBtn'))}</span></button>`);
      }
    }
    if (state.detailTab === 'minutes' && m.canManageMinutes && state.wecomEnabled && st.minutesUploaded) {
      extra.push(`<button type="button" class="btn btn-soft btn-sm" data-wecom-notify="minutes">${icon('send')}<span>${esc(t('notifyMinutesBtn'))}</span></button>`);
    }
    if (state.detailTab === 'feedback' && isTraining) {
      extra.push(`<a class="btn btn-soft btn-sm" href="/feedback?id=${encodeURIComponent(m.id)}" target="_blank" rel="noopener">${icon('star')}<span>${esc(m.canManageFeedback ? t('fbPreviewFormBtn') : t('fbOpenFormBtn'))}</span></a>`);
      if (m.canManageFeedback) {
        extra.push(`<button type="button" class="btn btn-ghost btn-sm" id="copyFeedbackLinkBtn">${icon('link')}<span>${esc(t('fbCopyLinkBtn'))}</span></button>`);
        if (state.wecomEnabled) {
          const fs = m.feedbackSummary || {};
          if (fs.pendingCount > 0) {
            const inviteKind = fs.invitedAt > 0 ? 'feedback_remind' : 'feedback_invite';
            const inviteLabel = fs.invitedAt > 0 ? t('fbRemindBtn') : t('fbInviteBtn');
            extra.push(`<button type="button" class="btn btn-amber btn-sm" data-wecom-notify="${inviteKind}">${icon('bell')}<span>${esc(inviteLabel)}</span></button>`);
          }
          const sumLabel = fs.summarySentAt > 0 ? t('fbRepushSummaryBtn') : t('fbPushSummaryBtn');
          extra.push(`<button type="button" class="btn btn-primary btn-sm" data-wecom-notify="feedback_summary">${icon('send')}<span>${esc(sumLabel)}</span></button>`);
        }
        extra.push(`<a class="btn btn-ghost btn-sm" href="/api/meetings/${encodeURIComponent(m.id)}/feedback/export.csv?lang=${encodeURIComponent(getLang())}">${icon('download')}<span>${esc(t('fbExportCsvBtn'))}</span></a>`);
      }
    }
    $('detailTabExtraActions').innerHTML = extra.join('');

    if (state.detailTab === 'checkins') renderDetailCheckins(m);
    else if (state.detailTab === 'minutes') renderDetailMinutes(m);
    else renderDetailFeedback(m);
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
    const metaEl = $('minutesUpdatedMeta');
    if (metaEl) {
      metaEl.textContent = min.updatedAt
        ? t('minutesUpdatedBy', { name: min.updatedByName || '-', time: formatDateTime(min.updatedAt) })
        : '';
      metaEl.classList.toggle('hidden', !min.updatedAt);
    }

    $('minutesEditToggleBtn').classList.toggle('hidden', !m.canManageMinutes || state.minutesEditing);
    $('minutesReadonly').classList.toggle('hidden', state.minutesEditing);
    $('minutesEditorWrap').classList.toggle('hidden', !state.minutesEditing);

    if (state.minutesEditing) {
      $('minutesTextarea').value = min.content || '';
    } else {
      $('minutesReadonly').textContent = (min.content && min.content.trim()) ? min.content : t('minutesEmptyText');
      $('minutesReadonly').classList.toggle('muted', !(min.content && min.content.trim()));
    }

    $('minutesDropzone').classList.toggle('hidden', !m.canManageMinutes);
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
              ${m.canManageMinutes ? `<button type="button" class="btn btn-danger btn-sm" data-del-file="${esc(f.id)}" data-del-fname="${esc(f.originalName)}">${esc(t('delete'))}</button>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }
  }

  async function uploadMinuteFiles(fileList) {
    const m = currentDetailMeeting();
    if (!m || !m.canManageMinutes || !fileList || !fileList.length) return;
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

  function renderDetailFeedback(m) {
    const pane = $('detailFeedbackPane');
    if (!pane) return;

    // 1. 普通参会人视图：仅展示个人填报状态与内容，严禁展示他人明细或整体均分
    if (!m.canManageFeedback) {
      const myFb = m.myFeedback;
      if (!myFb) {
        pane.innerHTML = `
          <div class="fb-self-card">
            <div class="fb-self-head">
              <h4>${esc(t('fbMyStatusTitle'))}</h4>
              <span class="pill pill-pending">${esc(t('feedbackPendingBadge'))}</span>
            </div>
            <p class="muted" style="font-size:13.5px;margin-bottom:4px">${esc(t('fbMyPendingHint'))}</p>
            <div>
              <a class="btn btn-primary" href="/feedback?id=${encodeURIComponent(m.id)}">${icon('star')}<span>${esc(t('fbOpenFormBtn'))}</span></a>
            </div>
          </div>
        `;
        return;
      }

      pane.innerHTML = `
        <div class="fb-self-card">
          <div class="fb-self-head">
            <h4>${esc(t('fbMyStatusTitle'))}</h4>
            <span class="pill pill-ok">${esc(t('feedbackSubmittedBadge'))}</span>
          </div>
          <div class="fb-self-score">
            <span class="muted">${esc(t('fbOverall'))}</span>
            <strong class="fb-star-val tabular">${myFb.overall}★ · ${esc(t('fbScore_' + myFb.overall))}</strong>
          </div>
          ${myFb.takeaways ? `<div class="fb-text-item"><strong>${esc(t('fbTakeawaysShort'))}</strong><p>${esc(myFb.takeaways)}</p></div>` : ''}
          ${myFb.suggestions ? `<div class="fb-text-item"><strong>${esc(t('fbSuggestionsShort'))}</strong><p>${esc(myFb.suggestions)}</p></div>` : ''}
          <div class="fb-self-foot">
            <span class="muted" style="font-size:12.5px">${esc(t('fbSubmitTimeLabel'))}：${esc(formatDateTime(myFb.updatedAt || myFb.submittedAt))}</span>
            ${myFb.canEdit ? `<a class="btn btn-soft btn-sm" href="/feedback?id=${encodeURIComponent(m.id)}">${icon('edit')}<span>${esc(t('fbEditOnceBtn'))}</span></a>` : ''}
          </div>
        </div>
      `;
      return;
    }

    // 2. 管理者/培训负责人视图：完整回收进度、均分条、未填名单与明细列表
    const fs = m.feedbackSummary || {};
    const responses = m.feedbackResponses || [];
    const revealedMap = state.revealedFeedbackByMeeting.get(m.id) || null;
    const isRevealed = Boolean(revealedMap && m.canRevealAnonymousFeedback);

    const statusTags = [];
    if (fs.invitedAt > 0) {
      statusTags.push(`<span class="pill pill-ok">${icon('bell')}<span>${esc(t('fbStatusInvitedAt', { time: formatDateTime(fs.invitedAt) }))}</span></span>`);
    } else {
      statusTags.push(`<span class="pill pill-muted">${icon('clock')}<span>${esc(t('fbStatusWaitEnd'))}</span></span>`);
    }
    if (fs.summarySentAt > 0) {
      statusTags.push(`<span class="pill pill-manual">${icon('send')}<span>${esc(t('fbStatusSummarySent', { time: formatDateTime(fs.summarySentAt) }))}</span></span>`);
    }

    const progressVal = fs.targetCount > 0
      ? `${fs.submittedCount}/${fs.targetCount}`
      : String(fs.submittedCount || 0);
    const progressSub = fs.responseRate != null ? `${fs.responseRate}%` : '';

    const dimBar = (label, val) => {
      const pct = val != null ? Math.round((val / 5) * 100) : 0;
      return `
        <div class="fb-dim-card">
          <div class="fb-dim-top">
            <span>${esc(label)}</span>
            <strong class="tabular">${val != null ? val + '★' : '–'}</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    };

    const pendingBox = fs.pendingUsers && fs.pendingUsers.length
      ? `
        <div class="absent-box" style="margin-bottom:14px">
          <div style="font-size:12.5px;font-weight:700;color:var(--amber)">${esc(t('fbPendingListTitle', { n: fs.pendingUsers.length }))}</div>
          <div class="absent-list">
            ${fs.pendingUsers.map((u) => `
              <span class="absent-chip">
                ${avatarHtml(u.name, 'avatar-sm')}
                <strong>${esc(shortUserName(u))}</strong>
              </span>
            `).join('')}
          </div>
        </div>
      `
      : (fs.allTargetsSubmitted
        ? `<div class="fb-all-done-bar">${icon('checkCircle')}<span>${esc(t('fbAllSubmittedBanner'))}</span></div>`
        : '');

    const adminControls = (m.canRevealAnonymousFeedback && responses.length > 0)
      ? `
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button type="button" class="btn ${isRevealed ? 'btn-amber' : 'btn-ghost'} btn-sm" id="toggleRevealFeedbackBtn">
            ${icon('eye')}<span>${esc(isRevealed ? t('fbHideRevealBtn') : t('fbRevealAdminBtn'))}</span>
          </button>
          ${isRevealed ? `<a class="btn btn-amber btn-sm" href="/api/meetings/${encodeURIComponent(m.id)}/feedback/export.csv?lang=${encodeURIComponent(getLang())}&reveal=1">${icon('download')}<span>${esc(t('fbExportRevealCsvBtn'))}</span></a>` : ''}
        </div>
      `
      : '';

    const respListHtml = responses.length
      ? responses.map((r) => {
        const revealed = isRevealed ? revealedMap.get(r.id) : null;
        let authorHtml = '';
        if (r.anonymous) {
          authorHtml = `<span class="pill pill-muted">${esc(t('fbAnonAttendee'))}</span>`;
          if (revealed) {
            const realLabel = revealed.userName + (revealed.department ? ` · ${revealed.department}` : '');
            authorHtml += `<span class="pill pill-late">${icon('shield')}<span>${esc(t('fbAdminTraceTag'))}: ${esc(realLabel)}</span></span>`;
          }
        } else {
          const disp = getLang() === 'en' && r.userNameEn ? `${r.userNameEn} (${r.userName})` : (r.userName || '-');
          authorHtml = `
            <span class="person-cell">
              ${avatarHtml(r.userName || '?', 'avatar-sm')}
              <strong>${esc(disp)}</strong>
              ${r.department ? `<span class="muted" style="font-size:12px">${esc(r.department)}</span>` : ''}
            </span>
          `;
        }
        return `
          <div class="fb-resp-card">
            <div class="fb-resp-head">
              <div class="fb-resp-author">
                ${authorHtml}
                ${r.editCount > 0 ? `<span class="pill pill-muted">${esc(t('fbEditedTag'))}</span>` : ''}
              </div>
              <div class="fb-resp-meta">
                <span class="fb-resp-overall tabular">${r.overall}★</span>
                <span class="muted mono" style="font-size:12px">${esc(formatDateTime(r.updatedAt || r.submittedAt))}</span>
              </div>
            </div>
            ${r.takeaways ? `<div class="fb-text-item"><strong>${esc(t('fbTakeawaysShort'))}</strong><p>${esc(r.takeaways)}</p></div>` : ''}
            ${r.suggestions ? `<div class="fb-text-item"><strong>${esc(t('fbSuggestionsShort'))}</strong><p>${esc(r.suggestions)}</p></div>` : ''}
          </div>
        `;
      }).join('')
      : `<div class="empty">${emptyStateHtml(t('fbNoResponsesYet'))}</div>`;

    pane.innerHTML = `
      <div class="fb-status-strip">${statusTags.join('')}</div>
      <div class="fb-summary-grid">
        <div class="fb-dim-card fb-dim-highlight">
          <div class="fb-dim-top">
            <span>${esc(t('fbStatProgress'))}</span>
            <strong class="tabular">${esc(progressVal)}${progressSub ? ` <small>(${esc(progressSub)})</small>` : ''}</strong>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${fs.responseRate || 0}%"></div></div>
        </div>
        ${dimBar(t('fbStatOverall'), fs.avgOverall)}
      </div>
      ${pendingBox}
      <div class="minutes-section-head" style="margin-bottom:10px">
        <h4>${icon('star')}<span>${esc(t('fbResponsesTitle', { n: responses.length }))}</span></h4>
        ${adminControls}
      </div>
      <div class="fb-resp-list">${respListHtml}</div>
    `;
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

  async function loadWecomOrg(forceRefresh = false) {
    $('wecomOrgTree').innerHTML = `<div class="empty">${esc(t('wecomOrgLoading'))}</div>`;
    if ($('wecomOrgMeta')) $('wecomOrgMeta').textContent = '';
    const refreshBtn = $('wecomOrgRefreshBtn');
    if (refreshBtn) refreshBtn.disabled = true;
    try {
      state.orgData = await api('GET', '/api/wecom/org' + (forceRefresh ? '?refresh=1' : ''));
      if ($('wecomOrgMeta') && state.orgData) {
        $('wecomOrgMeta').textContent = state.orgData.fetchedAt
          ? t('wecomOrgFetchedAt', { time: formatTimeSec(state.orgData.fetchedAt) })
          : '';
      }
      renderOrgTree();
    } catch (e) {
      $('wecomOrgTree').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  async function openWecomOrgModal(target) {
    state.orgTarget = target;
    state.orgSelected = new Set();
    $('wecomOrgSearch').value = '';
    $('wecomOrgCount').textContent = t('wecomOrgSelected', { n: 0 });
    openModal('wecomOrgModal');
    await loadWecomOrg(false);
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
      $('pageTitle').textContent = t('nav_' + state.activeTab);
      if ($('pageSub')) $('pageSub').textContent = t('sub_' + state.activeTab);
      renderFilterSelects();
      updateMeBadge();
      renderAll();
      if (!$('meetingModal').classList.contains('hidden')) updateWecomNotifyHint();
      if (!$('detailModal').classList.contains('hidden')) renderDetailModal();
      if (!$('qrCodeModal').classList.contains('hidden')) renderQrCodeModal();
      if (isSettingsOpen()) renderThemePicker();
      return;
    }

    const pickThemeBtn = ev.target.closest('[data-pick-theme]');
    if (pickThemeBtn && window.MS_THEME) {
      const next = window.MS_THEME.normalize(pickThemeBtn.dataset.pickTheme);
      state.settingsDraftTheme = next;
      window.MS_THEME.apply(next, { persist: false });
      renderThemePicker();
      if (state.authenticated) renderAll();
      return;
    }

    const closeBtn = ev.target.closest('[data-close]');
    if (closeBtn) { closeModal(closeBtn.dataset.close); return; }

    const navBtn = ev.target.closest('[data-tab]');
    if (navBtn) { switchTab(navBtn.dataset.tab); return; }

    const openQr = ev.target.closest('[data-open-qr]');
    if (openQr) { openQrCodeModal(openQr.dataset.openQr, { justCreated: false }); return; }

    const openCodeSign = ev.target.closest('[data-open-code-checkin]');
    if (openCodeSign) { openCodeCheckinModal(openCodeSign.dataset.openCodeCheckin); return; }

    if (ev.target.closest('#qrModalRotateBtn')) {
      fetchQrModalData(true);
      return;
    }
    if (ev.target.closest('#qrModalCopyCodeBtn')) {
      const code = state.qrModalData && state.qrModalData.code;
      if (code) copyText(code).then(() => toast(t('copied'))).catch(() => toast(code));
      return;
    }
    if (ev.target.closest('#qrModalCopyLinkBtn')) {
      const link = state.qrModalData && (state.qrModalData.codeUrl || state.qrModalData.url);
      if (link) copyText(link).then(() => toast(t('copied'))).catch(() => toast(link));
      return;
    }
    if (ev.target.closest('#qrModalDownloadBtn')) {
      const qr = state.qrModalData;
      const m = currentQrModalMeeting();
      if (!qr || !qr.svg) return;
      const blob = new Blob([qr.svg], { type: 'image/svg+xml;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `checkin-qr-${(m && m.title || state.qrModalMeetingId).replace(/[\\/:*?"<>|]/g, '_')}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    if (ev.target.closest('#qrModalGoDetailBtn')) {
      const id = state.qrModalMeetingId;
      closeModal('qrCodeModal');
      if (id) openDetailModal(id, 'checkins');
      return;
    }

    const openDetail = ev.target.closest('[data-open-detail]');
    if (openDetail) { openDetailModal(openDetail.dataset.openDetail, 'checkins'); return; }

    const openMinutes = ev.target.closest('[data-open-minutes]');
    if (openMinutes) { openDetailModal(openMinutes.dataset.openMinutes, 'minutes'); return; }

    const openFeedback = ev.target.closest('[data-open-feedback]');
    if (openFeedback) { openDetailModal(openFeedback.dataset.openFeedback, 'feedback'); return; }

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
    const trOwnerChip = ev.target.closest('[data-toggle-training-owner]');
    if (trOwnerChip) {
      const id = trOwnerChip.dataset.toggleTrainingOwner;
      if (state.formTrainingOwnerIds.has(id)) state.formTrainingOwnerIds.delete(id);
      else state.formTrainingOwnerIds.add(id);
      renderMeetingFormChips();
      return;
    }

    if (ev.target.closest('#copyFeedbackLinkBtn')) {
      const m = currentDetailMeeting();
      if (!m) return;
      const link = `${location.origin}/feedback?id=${encodeURIComponent(m.id)}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(() => toast(t('copied'))).catch(() => toast(link));
      } else {
        const ta = document.createElement('textarea');
        ta.value = link;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast(t('copied')); } catch (e) { toast(link); }
        ta.remove();
      }
      return;
    }

    if (ev.target.closest('#toggleRevealFeedbackBtn')) {
      const m = currentDetailMeeting();
      if (!m || !m.canRevealAnonymousFeedback) return;
      if (state.revealedFeedbackByMeeting.has(m.id)) {
        state.revealedFeedbackByMeeting.delete(m.id);
        renderDetailModal();
        return;
      }
      if (!confirm(t('fbRevealConfirm'))) return;
      api('POST', `/api/meetings/${encodeURIComponent(m.id)}/feedback/reveal`, {})
        .then((res) => {
          const map = new Map();
          for (const item of (res.identities || [])) map.set(item.id, item);
          state.revealedFeedbackByMeeting.set(m.id, map);
          toast(t('fbRevealSuccess'));
          renderDetailModal();
          return refreshData();
        })
        .catch((e) => toast(e.message, true));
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
        .then((r) => {
          toast(t(r.failedCount ? 'notifyPartial' : 'notifySent', { n: r.sentCount, failed: r.failedCount }), !!r.failedCount);
          return refreshData();
        })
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

    const restoreMember = ev.target.closest('[data-restore-member]');
    if (restoreMember) {
      api('PATCH', `/api/users/${encodeURIComponent(restoreMember.dataset.restoreMember)}`, { active: true })
        .then(() => { toast(t('saved')); return refreshData(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    const mineFilterBtn = ev.target.closest('[data-mfilter]');
    if (mineFilterBtn) {
      const next = mineFilterBtn.dataset.mfilter;
      state.mineFilter = (next === 'pending_minutes' && state.mineFilter === 'pending_minutes') ? 'all' : next;
      renderMineTab();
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
  $('statsDeptFilter').addEventListener('change', (ev) => {
    state.statsDept = ev.target.value;
    renderStatsTab();
  });
  $('statsViewSeg').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-sview]');
    if (!btn) return;
    state.statsView = btn.dataset.sview;
    $('statsSearch').value = '';
    renderStatsTab();
  });
  $('statsSearch').addEventListener('input', renderStatsTab);
  $('statsMemberSort').addEventListener('change', (ev) => {
    state.statsMemberSort = ev.target.value;
    renderStatsTab();
  });
  $('statsOnlyActive').addEventListener('change', (ev) => {
    state.statsOnlyActive = ev.target.checked;
    renderStatsTab();
  });
  $('exportStatsBtn').addEventListener('click', exportSummaryCsv);

  // 我的记录筛选
  $('mineSearch').addEventListener('input', renderMineTab);
  $('mineRange').addEventListener('change', renderMineTab);

  // 成员筛选与企微实时同步
  $('memberFilterSeg').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-memfilter]');
    if (!btn) return;
    state.memberFilter = btn.dataset.memfilter;
    renderMembersTab();
  });
  $('memberSearch').addEventListener('input', renderMembersTab);
  $('memberDeptFilter').addEventListener('change', (ev) => {
    state.memberDept = ev.target.value;
    renderMembersTab();
  });
  $('syncWecomMembersBtn').addEventListener('click', async () => {
    if (state.wecomSyncing) return;
    state.wecomSyncing = true;
    renderWecomSyncBanner();
    try {
      const res = await api('POST', '/api/wecom/sync-members', { addMissing: true, deactivateMissing: true });
      const sum = res.summary || {};
      if (res.changed) {
        toast(t('syncWecomDone', {
          active: sum.activeWecomCount || 0,
          added: sum.added || 0,
          updated: sum.updated || 0,
          departed: sum.departed || 0
        }));
      } else {
        toast(t('syncWecomNoChange', { active: sum.activeWecomCount || 0 }));
      }
      await refreshData();
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.wecomSyncing = false;
      renderWecomSyncBanner();
    }
  });
  $('wecomOrgRefreshBtn').addEventListener('click', () => loadWecomOrg(true));

  // 操作记录筛选
  $('auditCatSeg').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-acat]');
    if (!btn) return;
    state.auditCat = btn.dataset.acat;
    renderAuditTab();
  });
  $('auditSearch').addEventListener('input', renderAuditTab);

  // 会议表单
  $('newMeetingBtn').addEventListener('click', () => openMeetingModal(null));
  if ($('mType')) $('mType').addEventListener('change', updateTrainingSectionVisibility);

  // 网页端输码签到表单
  $('ccCodeInput').addEventListener('input', () => {
    const cleaned = $('ccCodeInput').value.replace(/\D/g, '').slice(0, 4);
    if ($('ccCodeInput').value !== cleaned) $('ccCodeInput').value = cleaned;
    $('ccError').classList.add('hidden');
  });
  $('codeCheckinForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const mid = state.codeCheckinMeetingId;
    if (!mid) return;
    const code = $('ccCodeInput').value.replace(/\D/g, '').slice(0, 4);
    if (code.length !== 4) {
      $('ccError').textContent = t('err_missing_code');
      $('ccError').classList.remove('hidden');
      return;
    }
    $('ccError').classList.add('hidden');
    $('ccSubmitBtn').disabled = true;
    try {
      const result = await api('POST', `/api/checkin/${encodeURIComponent(mid)}`, { code, method: 'code' });
      closeModal('codeCheckinModal');
      toast(result.alreadyCheckedIn
        ? t('checkinAlreadyTitle') + ' · ' + formatDateTime(result.record.checkedAt)
        : t('codeCheckinSuccess'));
      await refreshData();
    } catch (e) {
      let msg = e.code ? t('err_' + e.code) : e.message;
      if (e.code === 'invalid_code' && e.data && typeof e.data.attemptsRemaining === 'number') {
        msg = t('err_invalid_code_left', { n: e.data.attemptsRemaining });
      } else if (e.code === 'code_locked') {
        msg = t('err_code_locked', { sec: (e.data && e.data.retryAfterSeconds) || 60 });
      }
      $('ccError').textContent = msg;
      $('ccError').classList.remove('hidden');
      $('ccCodeInput').classList.remove('shake');
      void $('ccCodeInput').offsetWidth;
      $('ccCodeInput').classList.add('shake');
      $('ccCodeInput').focus();
      $('ccCodeInput').select();
    } finally {
      $('ccSubmitBtn').disabled = false;
    }
  });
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
  if ($('selNoneTrainingOwners')) {
    $('selNoneTrainingOwners').addEventListener('click', () => {
      state.formTrainingOwnerIds.clear();
      renderMeetingFormChips();
    });
  }
  $('pickExpectedWecomBtn').addEventListener('click', () => openWecomOrgModal('expected'));
  if ($('pickTrainingOwnerWecomBtn')) {
    $('pickTrainingOwnerWecomBtn').addEventListener('click', () => openWecomOrgModal('trainingOwners'));
  }

  $('meetingForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = $('mId').value;
    const meetingType = $('mType') ? $('mType').value : 'regular';
    const payload = {
      title: $('mTitle').value.trim(),
      meetingType,
      date: $('mDate').value,
      startTime: $('mStart').value,
      endTime: $('mEnd').value,
      location: $('mLocation').value.trim(),
      hostName: $('mHost').value.trim(),
      checkinStatus: $('mStatus').value,
      checkinValidMinutes: Number($('mValidMinutes').value) || 15,
      lateGraceMinutes: Number($('mLateGrace').value) || 0,
      allowWalkIn: $('mAllowWalkIn').checked,
      expectedUserIds: [...state.formExpectedIds],
      recorderIds: [...state.formRecorderIds],
      trainingOwnerIds: meetingType === 'training' ? [...state.formTrainingOwnerIds] : [],
      feedbackAnonymous: meetingType === 'training' && $('mFeedbackAnonymous') ? $('mFeedbackAnonymous').checked : false,
      agenda: $('mAgenda').value.trim()
    };
    if (state.wecomEnabled) {
      payload.remindBeforeMinutes = $('mRemindBeforeStart').checked ? 5 : 0;
      if (!id) payload.notifyOnCreate = $('mNotifyOnCreate').checked;
    }
    const submitBtn = ev.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const res = id
        ? await api('PATCH', `/api/meetings/${encodeURIComponent(id)}`, payload)
        : await api('POST', '/api/meetings', payload);
      closeModal('meetingModal');
      const nr = res.notifyResult;
      if (nr && nr.sent) {
        toast(t(nr.failedCount ? 'notifyPartial' : 'savedWithNotify', { n: nr.sentCount, failed: nr.failedCount }), !!nr.failedCount);
      } else if (nr && nr.skippedReason === 'no_targets') {
        toast(t('savedNotifyNoTargets'));
      } else if (nr && nr.error) {
        toast(t('savedNotifyFailed', { err: nr.error }), true);
      } else {
        toast(t(id ? 'saved' : 'savedAutoCheckedIn'));
      }
      if (!id && res.meeting) {
        if (!state.meetings.some((x) => x.id === res.meeting.id)) {
          state.meetings.unshift(res.meeting);
        }
        renderAll();
        openQrCodeModal(res.meeting.id, { justCreated: true });
      }
      await refreshData();
    } catch (e) {
      toast(e.message, true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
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
      } else if (state.orgTarget === 'trainingOwners') {
        for (const item of (res.users || [])) state.formTrainingOwnerIds.add(item.userId);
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
    $('setCheckinValidMinutes').value = state.meta.defaultCheckinValidMinutes || 15;
    $('setLateGrace').value = state.meta.defaultLateGraceMinutes || 10;
    if ($('setWecomAutoSync')) $('setWecomAutoSync').value = state.meta.wecomAutoSyncMinutes != null ? state.meta.wecomAutoSyncMinutes : 15;
    const savedTheme = window.MS_THEME
      ? window.MS_THEME.normalize(state.meta && state.meta.theme ? state.meta.theme : window.MS_THEME.get())
      : 'warm-pine';
    state.settingsOriginalTheme = savedTheme;
    state.settingsDraftTheme = savedTheme;
    renderThemePicker();
    openModal('settingsModal');
  });
  $('settingsForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const chosenTheme = window.MS_THEME
        ? window.MS_THEME.normalize(state.settingsDraftTheme || window.MS_THEME.get())
        : 'warm-pine';
      await api('PATCH', '/api/settings', {
        theme: chosenTheme,
        defaultCheckinValidMinutes: Number($('setCheckinValidMinutes').value) || 15,
        defaultLateGraceMinutes: Number($('setLateGrace').value) || 0,
        wecomAutoSyncMinutes: $('setWecomAutoSync') ? (Number($('setWecomAutoSync').value) || 0) : 15
      });
      state.settingsOriginalTheme = chosenTheme;
      state.settingsDraftTheme = chosenTheme;
      if (window.MS_THEME) window.MS_THEME.apply(chosenTheme, { persist: true });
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
