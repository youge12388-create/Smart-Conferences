/* ============================================================
   MeetingSign 手机企微电子通行证扫码页脚本 (/checkin?id=<id>&t=<token>)
   - 企微内未登录自动 OAuth 授权回跳
   - 电子通行证票头 + 头像身份卡 + 矢量脉冲签到凭证
   ============================================================ */
(function () {
  'use strict';

  const { t, setLang, applyI18n } = window.I18N;
  const params = new URLSearchParams(location.search);
  const meetingId = params.get('id') || '';
  const token = params.get('t') || '';
  const manualLogin = params.get('manual') === '1';

  const ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>',
    check: '<path d="M20 6L9 17l-5-5" stroke-width="2.5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    xCircle: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>'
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

  const state = {
    info: null,
    submitting: false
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
      err.code = data.code || '';
      throw err;
    }
    return data;
  }

  function formatDateTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function hideAllSections() {
    $('checkinLoading').classList.add('hidden');
    $('checkinLoginBox').classList.add('hidden');
    $('checkinActionBox').classList.add('hidden');
    $('checkinResultBox').classList.add('hidden');
  }

  function renderHeader(meeting) {
    if (!meeting) {
      $('checkinHeader').classList.add('hidden');
      $('checkinDivider').classList.add('hidden');
      return;
    }
    $('checkinHeader').classList.remove('hidden');
    $('checkinDivider').classList.remove('hidden');
    const pill = $('ciStatusPill');
    pill.className = 'pill ' + (meeting.checkinStatus === 'open' ? 'pill-open' : (meeting.checkinStatus === 'pending' ? 'pill-pending' : 'pill-closed'));
    pill.textContent = t('st_' + meeting.checkinStatus);
    $('ciTitle').textContent = meeting.title;
    const lines = [
      `<span class="meta-item">${icon('calendar')}<span>${esc(meeting.date)} ${esc(meeting.startTime)}–${esc(meeting.endTime)}</span></span>`
    ];
    if (meeting.location) lines.push(`<span class="meta-item">${icon('pin')}<span>${esc(meeting.location)}</span></span>`);
    if (meeting.hostName) lines.push(`<span class="meta-item">${icon('mic')}<span>${esc(t('hostLabel'))}: ${esc(meeting.hostName)}</span></span>`);
    $('ciMeta').innerHTML = lines.join('');
  }

  function showResult({ iconName, iconClass, title, desc, record, meeting }) {
    hideAllSections();
    $('checkinResultBox').classList.remove('hidden');
    const iconEl = $('ciResultIcon');
    iconEl.className = `checkin-icon ${iconClass}`;
    iconEl.innerHTML = `<svg class="ico" style="width:32px;height:32px" viewBox="0 0 24 24">${ICONS[iconName] || ''}</svg>`;
    $('ciResultTitle').textContent = title;
    $('ciResultDesc').textContent = desc || '';

    const receipt = $('ciReceipt');
    if (record) {
      receipt.classList.remove('hidden');
      const statusBadge = record.status === 'late' ? 'pill-late' : (record.status === 'manual' ? 'pill-manual' : 'pill-ok');
      receipt.innerHTML = `
        <div class="checkin-receipt-row"><span class="muted">${esc(t('checkinAs'))}</span><strong>${esc(record.name)}</strong></div>
        <div class="checkin-receipt-row"><span class="muted">${esc(t('checkinStatusLabel'))}</span><span class="pill ${statusBadge}">${esc(t('rec_' + record.status))}</span></div>
        <div class="checkin-receipt-row"><span class="muted">${esc(t('checkinTimeLabel'))}</span><span class="mono">${esc(formatDateTime(record.checkedAt))}</span></div>
      `;
    } else {
      receipt.classList.add('hidden');
    }

    const actions = [];
    if (meeting && meeting.meetingType === 'training' && meeting.feedbackPromptReady) {
      const fbDone = Boolean(state.info && state.info.myFeedbackSubmitted);
      actions.push(`<a class="btn btn-primary btn-block" href="/feedback?id=${encodeURIComponent(meeting.id)}">${esc(t(fbDone ? 'checkinViewFeedback' : 'checkinGoFeedback'))}</a>`);
    }
    if (meeting && meeting.minutesUploaded) {
      actions.push(`<a class="btn ${actions.length ? 'btn-soft' : 'btn-primary'} btn-block" href="/?meeting=${encodeURIComponent(meeting.id)}&view=minutes">${esc(t('checkinGoMinutes'))}</a>`);
    }
    actions.push(`<a class="btn ${actions.length ? 'btn-ghost' : 'btn-primary'} btn-block" href="/${meeting ? '?meeting=' + encodeURIComponent(meeting.id) : ''}">${esc(t('checkinGoHome'))}</a>`);
    $('ciResultActions').innerHTML = actions.join('');
  }

  async function triggerWecomAuth() {
    const returnTo = encodeURIComponent(location.pathname + location.search);
    const res = await api('GET', `/api/wecom/auth?returnTo=${returnTo}`);
    if (res.url) location.replace(res.url);
  }

  function renderState() {
    const info = state.info;
    if (!info) return;
    renderHeader(info.meeting);

    if (!info.authenticated) {
      const inWecom = /wxwork/i.test(navigator.userAgent || '');
      if (inWecom && info.wecom && info.wecom.enabled && !manualLogin) {
        $('checkinLoading').classList.remove('hidden');
        $('checkinLoading').textContent = t('loginAutoRedirect');
        triggerWecomAuth().catch(() => {
          hideAllSections();
          $('checkinLoginBox').classList.remove('hidden');
        });
        return;
      }
      hideAllSections();
      $('checkinLoginBox').classList.remove('hidden');
      $('ciWecomWrap').classList.toggle('hidden', !(info.wecom && info.wecom.enabled));
      return;
    }

    if (info.alreadyCheckedIn && info.myRecord) {
      showResult({
        iconName: 'check',
        iconClass: 'ok',
        title: t('checkinAlreadyTitle'),
        desc: '',
        record: info.myRecord,
        meeting: info.meeting
      });
      return;
    }

    if (info.blockedReason) {
      const key = 'err_' + info.blockedReason;
      showResult({
        iconName: info.blockedReason === 'expired_token' ? 'alert' : 'xCircle',
        iconClass: info.blockedReason === 'expired_token' ? 'warn' : 'err',
        title: t('opFailed'),
        desc: t(key),
        record: null,
        meeting: info.meeting
      });
      return;
    }

    hideAllSections();
    $('checkinActionBox').classList.remove('hidden');
    const av = $('ciUserAvatar');
    av.className = `avatar avatar-lg av-${avatarColorIndex(info.user.name)}`;
    av.textContent = (String(info.user.name || '?').trim()[0] || '?').toUpperCase();
    $('ciUserName').textContent = info.user.name + (info.user.nameEn ? ` (${info.user.nameEn})` : '');
    $('ciUserDept').textContent = info.user.department || '';
    $('ciSubmitBtn').disabled = state.submitting;
    $('ciSubmitBtn').textContent = t(state.submitting ? 'checkinSubmitting' : 'checkinBtn');
  }

  async function loadInfo() {
    if (!meetingId) {
      renderHeader(null);
      showResult({ iconName: 'xCircle', iconClass: 'err', title: t('opFailed'), desc: t('err_not_found'), record: null, meeting: null });
      return;
    }
    try {
      state.info = await api('GET', `/api/checkin/${encodeURIComponent(meetingId)}/info?t=${encodeURIComponent(token)}`);
      if (window.MS_THEME && state.info && state.info.theme) {
        window.MS_THEME.apply(state.info.theme, { persist: true });
      }
      renderState();
    } catch (e) {
      renderHeader(null);
      const desc = e.code ? t('err_' + e.code) : (e.status === 404 ? t('err_not_found') : e.message);
      showResult({ iconName: 'xCircle', iconClass: 'err', title: t('opFailed'), desc, record: null, meeting: null });
    }
  }

  $('ciSubmitBtn').addEventListener('click', async () => {
    if (state.submitting) return;
    state.submitting = true;
    $('ciSubmitBtn').disabled = true;
    $('ciSubmitBtn').textContent = t('checkinSubmitting');
    try {
      const res = await api('POST', `/api/checkin/${encodeURIComponent(meetingId)}`, { token });
      showResult({
        iconName: 'check',
        iconClass: 'ok',
        title: res.alreadyCheckedIn ? t('checkinAlreadyTitle') : t('checkinSuccessTitle'),
        desc: '',
        record: res.record,
        meeting: state.info && state.info.meeting
      });
    } catch (e) {
      const desc = e.code ? t('err_' + e.code) : e.message;
      showResult({
        iconName: e.code === 'expired_token' ? 'alert' : 'xCircle',
        iconClass: e.code === 'expired_token' ? 'warn' : 'err',
        title: t('opFailed'),
        desc,
        record: null,
        meeting: state.info && state.info.meeting
      });
    } finally {
      state.submitting = false;
    }
  });

  $('ciLoginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('ciLoginErr').classList.add('hidden');
    try {
      await api('POST', '/api/auth/login', {
        username: $('ciUser').value.trim(),
        password: $('ciPass').value
      });
      await loadInfo();
    } catch (e) {
      $('ciLoginErr').textContent = t('loginFailed');
      $('ciLoginErr').classList.remove('hidden');
    }
  });

  $('ciWecomBtn').addEventListener('click', () => {
    triggerWecomAuth().catch((e) => toast(e.message, true));
  });

  $('ciLogoutBtn').addEventListener('click', async () => {
    await api('POST', '/api/auth/logout').catch(() => {});
    location.href = `${location.pathname}?id=${encodeURIComponent(meetingId)}&t=${encodeURIComponent(token)}&manual=1`;
  });

  document.querySelectorAll('[data-setlang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.setlang);
      document.title = t('checkinPageTitle');
      applyI18n();
      renderState();
    });
  });

  document.title = t('checkinPageTitle');
  applyI18n();
  loadInfo();
})();
