/* ============================================================
   MeetingSign 会议室行政大屏投屏页脚本 (/screen?id=<meetingId>)
   - 实时数字时钟 + 高对比扫描框二维码 + 服务端校准倒计时
   - SSE 毫秒级上墙（头像徽章 + 轻柔提示音 + 状态联动）
   ============================================================ */
(function () {
  'use strict';

  const { t, setLang, applyI18n } = window.I18N;
  const params = new URLSearchParams(location.search);
  const meetingId = params.get('id') || '';

  const ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17h3v3M20 14v3h-3"/>',
    volOn: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    volOff: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>'
  };

  function icon(name, cls = 'ico ico-sm') {
    return `<svg class="${cls}" viewBox="0 0 24 24">${ICONS[name] || ''}</svg>`;
  }

  function avatarHtml(name, extraCls = '') {
    const s = String(name || '?').trim();
    const ch = (s[0] || '?').toUpperCase();
    let hash = 0;
    for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return `<span class="avatar av-${hash % 6} ${extraCls}">${esc(ch)}</span>`;
  }

  const state = {
    authenticated: false,
    wecomEnabled: false,
    meeting: null,
    qr: null,
    clockOffset: 0,
    soundOn: true,
    latestRecordId: '',
    sse: null,
    tickTimer: null,
    reloadQr: false,
    refreshingQr: false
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
    setTimeout(() => el.remove(), 3000);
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
      err.data = data;
      throw err;
    }
    return data;
  }

  function formatTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function formatCountdown(sec) {
    const s = Math.max(0, Math.ceil(Number(sec) || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function renderCodeTiles(code, active) {
    const digits = (active && /^\d{4}$/.test(String(code || '')))
      ? String(code).split('')
      : ['-', '-', '-', '-'];
    const wrap = $('screenCodeDigits');
    if (!wrap) return;
    wrap.className = 'code-tiles screen-code-tiles' + (active ? '' : ' expired');
    wrap.innerHTML = digits.map((d) => `<span class="code-tile">${esc(d)}</span>`).join('');
  }

  function updateClock() {
    const el = $('screenClock');
    if (el) el.textContent = formatTime(Date.now() + state.clockOffset);
  }

  function playBeep() {
    if (!state.soundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.11);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
      setTimeout(() => ctx.close().catch(() => {}), 400);
    } catch (e) { /* 忽略 */ }
  }

  function showError(title, desc) {
    $('screenContent').classList.add('hidden');
    $('screenLoginOverlay').classList.add('hidden');
    $('screenErrorBox').classList.remove('hidden');
    $('screenErrorTitle').textContent = title;
    $('screenErrorText').textContent = desc;
  }

  function statusPillClass(st) {
    if (st === 'open') return 'pill pill-open';
    if (st === 'pending') return 'pill pill-pending';
    return 'pill pill-closed';
  }

  function recordStatusPill(st) {
    const map = { ontime: 'pill-ok', late: 'pill-late', manual: 'pill-manual', leave: 'pill-leave' };
    return `<span class="pill ${map[st] || 'pill-muted'}">${esc(t('rec_' + st))}</span>`;
  }

  function renderSoundBtn() {
    $('soundToggleBtn').innerHTML = `${icon(state.soundOn ? 'volOn' : 'volOff')}<span>${esc(t(state.soundOn ? 'screenSoundOn' : 'screenSoundOff'))}</span>`;
  }

  function renderMeeting() {
    const m = state.meeting;
    if (!m) return;
    $('screenContent').classList.remove('hidden');
    $('screenErrorBox').classList.add('hidden');
    $('screenLoginOverlay').classList.add('hidden');

    const pill = $('screenStatusPill');
    const isExpired = m.checkinStatus === 'open' && state.qr && state.qr.expired;
    pill.className = isExpired ? 'pill pill-pending' : statusPillClass(m.checkinStatus);
    pill.textContent = isExpired ? t('qrExpiredTag') : t('st_' + m.checkinStatus);

    const toggleBtn = $('toggleStatusBtn');
    toggleBtn.classList.remove('hidden');
    if (m.checkinStatus === 'open') {
      toggleBtn.textContent = t('closeCheckin');
      toggleBtn.className = 'screen-btn danger';
    } else {
      toggleBtn.textContent = m.checkinStatus === 'closed' ? t('reopenCheckin') : t('startCheckin');
      toggleBtn.className = 'screen-btn primary';
    }

    const validMin = m.checkinWindow?.validMinutes || m.checkinValidMinutes || 15;
    $('screenModeTag').innerHTML = `${icon('shield')}<span>${esc(t('qrValidTag', { n: validMin }))}</span>`;
    $('screenTitle').textContent = m.title;

    const metaItems = [
      `<span class="meta-item">${icon('calendar')}<span>${esc(m.date)} ${esc(m.startTime)}–${esc(m.endTime)}</span></span>`
    ];
    if (m.location) metaItems.push(`<span class="meta-item">${icon('pin')}<span>${esc(m.location)}</span></span>`);
    if (m.hostName) metaItems.push(`<span class="meta-item">${icon('mic')}<span>${esc(m.hostName)}</span></span>`);
    metaItems.push(`<span class="meta-item">${icon('clock')}<span>${esc(t('graceLabel', { n: m.lateGraceMinutes }))}</span></span>`);
    $('screenMeta').innerHTML = metaItems.join('');

    const st = m.stats || {};
    const expectedText = st.expectedCount > 0 ? String(st.expectedCount) : '∞';
    $('screenCounters').innerHTML = `
      <div class="screen-counter highlight"><strong>${st.presentCount || 0}</strong><span>${esc(t('statPresent'))}</span></div>
      <div class="screen-counter"><strong>${expectedText}</strong><span>${esc(t('statExpected'))}</span></div>
      <div class="screen-counter"><strong>${st.ontimeCount || 0}</strong><span>${esc(t('statOntime'))}</span></div>
      <div class="screen-counter amber"><strong>${st.lateCount || 0}</strong><span>${esc(t('statLate'))}</span></div>
    `;

    const records = (m.checkins || []).filter((r) => r.status !== 'leave').slice(0, 30);
    if (!records.length) {
      const emptyColor = (window.MS_THEME && window.MS_THEME.palette().screenEmpty) || '#8FB3A4';
      $('screenFeedList').innerHTML = `<div class="empty" style="color:${emptyColor};padding:34px 12px">${esc(t('screenWaitingScan'))}</div>`;
    } else {
      $('screenFeedList').innerHTML = records.map((r) => `
        <div class="screen-feed-item ${r.id === state.latestRecordId ? 'latest' : ''}">
          <div class="screen-feed-left">
            ${avatarHtml(r.name)}
            <div style="min-width:0">
              <div class="screen-feed-name">${esc(r.name)}${r.nameEn ? ` <span class="screen-feed-sub">(${esc(r.nameEn)})</span>` : ''}</div>
              <div class="screen-feed-sub">${esc(r.department || t('kind_' + r.kind))} · ${esc(t('method_' + r.method))}</div>
            </div>
          </div>
          <div style="text-align:right;flex:none">
            ${recordStatusPill(r.status)}
            <div class="screen-feed-sub mono" style="margin-top:3px">${esc(formatTime(r.checkedAt))}</div>
          </div>
        </div>
      `).join('');
    }
  }

  function renderQr() {
    if (!state.meeting) return;
    const m = state.meeting;
    const qr = state.qr || {};
    const validMin = m.checkinValidMinutes || 15;
    const isActive = m.checkinStatus === 'open' && Boolean(qr.active);
    const isExpired = m.checkinStatus === 'open' && !isActive;

    $('screenQrBox').innerHTML = qr.svg || '';
    $('screenQrBox').style.opacity = isActive ? '1' : '0.18';
    renderCodeTiles(qr.code, isActive);

    const pill = $('screenStatusPill');
    pill.className = isExpired ? 'pill pill-pending' : statusPillClass(m.checkinStatus);
    pill.textContent = isExpired ? t('qrExpiredTag') : t('st_' + m.checkinStatus);

    const overlay = $('screenStageOverlay');
    const overlayText = $('screenOverlayText');
    const overlayBtn = $('screenOverlayBtn');
    if (isActive) {
      overlay.classList.add('hidden');
      $('screenQrSub').textContent = t('screenSubtitle');
    } else {
      overlay.classList.remove('hidden');
      if (m.checkinStatus === 'pending') {
        $('screenQrSub').textContent = t('screenPendingTip');
        overlayText.textContent = t('qrModalPendingTitle');
        overlayBtn.textContent = t('screenStartNow', { n: validMin });
      } else if (m.checkinStatus === 'closed') {
        $('screenQrSub').textContent = t('screenClosedTip');
        overlayText.textContent = t('qrModalClosedTitle');
        overlayBtn.textContent = t('qrModalReopenBtn', { n: validMin });
      } else {
        $('screenQrSub').textContent = t('screenExpiredTip');
        overlayText.textContent = t('qrModalExpiredTitle');
        overlayBtn.textContent = t('screenRotateQr', { n: validMin });
      }
    }

    const rotateText = $('rotateQrBtnText');
    if (rotateText) {
      rotateText.textContent = m.checkinStatus === 'pending'
        ? t('screenStartNow', { n: validMin })
        : t('screenRotateQr', { n: validMin });
    }
    $('downloadQrBtn').disabled = !isActive || !qr.svg;
    $('copyLinkBtn').disabled = !qr.codeUrl;

    if (isActive) {
      updateCountdown();
    } else {
      $('screenCountdownFill').style.width = '0%';
      $('screenCountdownText').textContent = m.checkinStatus === 'pending'
        ? t('screenPendingTip')
        : (m.checkinStatus === 'closed' ? t('screenClosedTip') : t('screenExpiredTip'));
    }
  }

  function updateCountdown() {
    updateClock();
    if (!state.qr || !state.meeting || state.meeting.checkinStatus !== 'open' || !state.qr.active) return;
    const serverNow = Date.now() + state.clockOffset;
    const totalMs = Math.max(60 * 1000, (state.qr.validMinutes || 15) * 60 * 1000);
    const leftMs = Math.max(0, state.qr.expiresAt - serverNow);
    const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
    $('screenCountdownFill').style.width = pct + '%';

    if (leftMs <= 0) {
      state.qr.active = false;
      state.qr.expired = true;
      state.qr.remainingSeconds = 0;
      renderQr();
      return;
    }
    $('screenCountdownText').textContent = t('screenCountdownTip', { time: formatCountdown(leftMs / 1000) });
  }

  async function fetchQr(rotate = false) {
    if (!meetingId) return;
    if (state.refreshingQr) {
      if (!rotate) state.reloadQr = true;
      return;
    }
    state.refreshingQr = true;
    try {
      const data = rotate
        ? await api('POST', `/api/meetings/${encodeURIComponent(meetingId)}/qr/rotate`)
        : await api('GET', `/api/meetings/${encodeURIComponent(meetingId)}/qr`);
      if (data.meeting) state.meeting = data.meeting;
      state.qr = data;
      state.clockOffset = (data.serverNow || Date.now()) - Date.now();
      renderMeeting();
      renderQr();
      if (rotate) toast(t('saved'));
    } catch (e) {
      if (e.status === 403) showError(t('opFailed'), t('screenNoPermission'));
      else toast(e.message, true);
    } finally {
      state.refreshingQr = false;
      if (state.reloadQr) {
        state.reloadQr = false;
        fetchQr();
      }
    }
  }

  async function loadMeeting() {
    if (!meetingId) {
      showError(t('opFailed'), t('err_not_found'));
      return;
    }
    const boot = await api('GET', '/api/bootstrap');
    if (window.MS_THEME && boot.meta && boot.meta.theme) {
      window.MS_THEME.apply(boot.meta.theme, { persist: true });
    }
    state.wecomEnabled = !!(boot.wecom && boot.wecom.enabled);
    if (!boot.authenticated) {
      $('screenLoginOverlay').classList.remove('hidden');
      $('slWecomWrap').classList.toggle('hidden', !state.wecomEnabled);
      return;
    }
    state.authenticated = true;
    try {
      const res = await api('GET', `/api/meetings/${encodeURIComponent(meetingId)}`);
      if (window.MS_THEME && res.theme) {
        window.MS_THEME.apply(res.theme, { persist: true });
      }
      state.meeting = res.meeting;
      if (!state.meeting.canManage) {
        showError(t('opFailed'), t('screenNoPermission'));
        return;
      }
      renderMeeting();
      await fetchQr(false);
      connectSse();
      if (!state.tickTimer) {
        state.tickTimer = setInterval(updateCountdown, 500);
      }
    } catch (e) {
      showError(t('opFailed'), e.status === 404 ? t('err_not_found') : e.message);
    }
  }

  function connectSse() {
    if (state.sse) return;
    const es = new EventSource('/api/events');
    state.sse = es;
    es.addEventListener('connected', () => {
      syncMeeting(true);
      $('screenLiveDot').textContent = t('connected');
      $('screenLiveDot').className = 'pill pill-open';
    });
    es.addEventListener('checkin', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.meetingId !== meetingId || !state.meeting) return;
        const idx = state.meeting.checkins.findIndex((c) => c.id === data.record.id);
        if (idx >= 0) state.meeting.checkins[idx] = data.record;
        else state.meeting.checkins.unshift(data.record);
        state.meeting.stats = data.stats;
        state.latestRecordId = data.record.id;
        renderMeeting();
        playBeep();
        toast(`${data.record.name} · ${t('screenJustSigned')}`);
      } catch (e) { /* 忽略 */ }
    });
    window.addEventListener('online', () => syncMeeting(true));
    es.addEventListener('changed', () => syncMeeting(false));
    async function syncMeeting(force) {
      try {
        const res = await api('GET', `/api/meetings/${encodeURIComponent(meetingId)}`);
        const prevTheme = window.MS_THEME ? window.MS_THEME.get() : '';
        const themeChanged = !!(window.MS_THEME && res.theme && window.MS_THEME.normalize(res.theme) !== prevTheme);
        if (window.MS_THEME && res.theme) {
          window.MS_THEME.apply(res.theme, { persist: true });
        }
        const prevStatus = state.meeting && state.meeting.checkinStatus;
        const prevExp = state.meeting && state.meeting.checkinWindow && state.meeting.checkinWindow.expiresAt;
        state.meeting = res.meeting;
        renderMeeting();
        const nextExp = state.meeting && state.meeting.checkinWindow && state.meeting.checkinWindow.expiresAt;
        if (force || themeChanged || prevStatus !== state.meeting.checkinStatus || prevExp !== nextExp) {
          fetchQr(false);
        } else {
          renderQr();
        }
      } catch (e) { toast(e.message, true); }
    }
    es.onerror = () => {
      $('screenLiveDot').textContent = t('disconnected');
      $('screenLiveDot').className = 'pill pill-pending';
    };
  }

  document.querySelectorAll('[data-setlang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.setlang);
      document.title = t('screenPageTitle');
      applyI18n();
      renderSoundBtn();
      renderMeeting();
      renderQr();
    });
  });

  $('soundToggleBtn').addEventListener('click', () => {
    state.soundOn = !state.soundOn;
    renderSoundBtn();
  });

  $('fullscreenBtn').addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    $('fullscreenBtn').textContent = t(document.fullscreenElement ? 'screenExitFullscreen' : 'screenFullscreen');
  });

  $('toggleStatusBtn').addEventListener('click', async () => {
    if (!state.meeting) return;
    const next = state.meeting.checkinStatus === 'open' ? 'closed' : 'open';
    try {
      const res = await api('PATCH', `/api/meetings/${encodeURIComponent(meetingId)}/status`, { checkinStatus: next });
      state.meeting = res.meeting;
      if (res.qr) {
        state.qr = res.qr;
        state.clockOffset = (res.qr.serverNow || Date.now()) - Date.now();
      }
      renderMeeting();
      renderQr();
      toast(t('saved'));
    } catch (e) { toast(e.message, true); }
  });

  $('rotateQrBtn').addEventListener('click', () => fetchQr(true));
  $('screenOverlayBtn').addEventListener('click', () => fetchQr(true));

  $('downloadQrBtn').addEventListener('click', () => {
    if (!state.qr || !state.qr.svg) return;
    const blob = new Blob([state.qr.svg], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `checkin-qr-${(state.meeting && state.meeting.title || meetingId).replace(/[\\/:*?"<>|]/g, '_')}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('copyLinkBtn').addEventListener('click', async () => {
    const link = state.qr && (state.qr.codeUrl || state.qr.url);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast(t('copied'));
    } catch (e) {
      prompt(t('screenCopyLink'), link);
    }
  });

  $('screenLoginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('slErr').classList.add('hidden');
    try {
      await api('POST', '/api/auth/login', {
        username: $('slUser').value.trim(),
        password: $('slPass').value
      });
      await loadMeeting();
    } catch (e) {
      $('slErr').textContent = t('loginFailed');
      $('slErr').classList.remove('hidden');
    }
  });

  $('slWecomQrBtn').addEventListener('click', async () => {
    try {
      const returnTo = encodeURIComponent(location.pathname + location.search);
      const r = await api('GET', `/api/wecom/qr?returnTo=${returnTo}`);
      if (r.url) location.href = r.url;
    } catch (e) { toast(e.message, true); }
  });

  document.title = t('screenPageTitle');
  applyI18n();
  renderSoundBtn();
  updateClock();
  loadMeeting();
})();
