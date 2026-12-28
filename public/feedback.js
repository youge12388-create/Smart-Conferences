/* ============================================================
   MeetingSign 手机端培训反馈页脚本 (/feedback?id=<id>)
   - 企微内未登录自动 OAuth 授权回跳
   - 4 项评分默认 5 星满分，按需点选调低
   - 支持汇总推送前修改 1 次；清晰展示匿名合规提示与去向回执
   ============================================================ */
(function () {
  'use strict';

  const { t, setLang, applyI18n } = window.I18N;
  const params = new URLSearchParams(location.search);
  const meetingId = params.get('id') || '';
  const manualLogin = params.get('manual') === '1';

  const ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>',
    check: '<path d="M20 6L9 17l-5-5" stroke-width="2.5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    xCircle: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>'
  };

  const STAR_SVG = '<svg viewBox="0 0 24 24" class="star-svg"><path d="M12 2.5l2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.34l-5.81 3.06 1.11-6.47-4.7-4.58 6.5-.95L12 2.5z"/></svg>';
  const SCORE_FIELDS = ['overall', 'contentScore', 'instructorScore', 'organizationScore'];

  const state = {
    info: null,
    editing: false,
    submitting: false,
    scores: {
      overall: 5,
      contentScore: 5,
      instructorScore: 5,
      organizationScore: 5
    }
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }
  function icon(name, cls = 'ico ico-sm') {
    return `<svg class="${cls}" viewBox="0 0 24 24">${ICONS[name] || ''}</svg>`;
  }
  function avatarColorIndex(name) {
    const s = String(name || '?').trim();
    let hash = 0;
    for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return hash % 6;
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
      throw err;
    }
    return data;
  }

  function formatDateTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function scoreWord(n) {
    return t('fbScore_' + n);
  }

  function hideAllSections() {
    $('fbLoading').classList.add('hidden');
    $('fbLoginBox').classList.add('hidden');
    $('fbFormBox').classList.add('hidden');
    $('fbResultBox').classList.add('hidden');
  }

  function renderHeader(meeting) {
    if (!meeting) {
      $('fbHeader').classList.add('hidden');
      $('fbDivider').classList.add('hidden');
      return;
    }
    $('fbHeader').classList.remove('hidden');
    $('fbDivider').classList.remove('hidden');
    $('fbAnonPill').classList.toggle('hidden', !meeting.feedbackAnonymous);
    $('fbTitle').textContent = meeting.title;
    const lines = [
      `<span class="meta-item">${icon('calendar')}<span>${esc(meeting.date)} ${esc(meeting.startTime)}–${esc(meeting.endTime)}</span></span>`
    ];
    if (meeting.location) lines.push(`<span class="meta-item">${icon('pin')}<span>${esc(meeting.location)}</span></span>`);
    if (meeting.hostName) lines.push(`<span class="meta-item">${icon('mic')}<span>${esc(t('hostLabel'))}: ${esc(meeting.hostName)}</span></span>`);
    $('fbMeta').innerHTML = lines.join('');
  }

  function renderStars() {
    for (const field of SCORE_FIELDS) {
      const val = state.scores[field] || 5;
      const row = document.querySelector(`[data-star-field="${field}"]`);
      if (row) {
        row.innerHTML = [1, 2, 3, 4, 5].map((n) => `
          <button
            type="button"
            class="star-btn ${n <= val ? 'active' : ''}"
            data-star-set="${field}:${n}"
            aria-label="${n}"
            aria-pressed="${n <= val ? 'true' : 'false'}"
          >${STAR_SVG}</button>
        `).join('');
      }
      const badge = $('scoreText_' + field);
      if (badge) {
        badge.textContent = `${val}★ · ${scoreWord(val)}`;
        badge.className = 'fb-score-badge ' + (val <= 2 ? 'low' : (val === 3 ? 'mid' : 'high'));
      }
    }
  }

  function loadScoresFromFeedback(fb) {
    state.scores = {
      overall: (fb && fb.overall) || 5,
      contentScore: (fb && fb.contentScore) || 5,
      instructorScore: (fb && fb.instructorScore) || 5,
      organizationScore: (fb && fb.organizationScore) || 5
    };
    $('fbTakeaways').value = (fb && fb.takeaways) || '';
    $('fbSuggestions').value = (fb && fb.suggestions) || '';
    renderStars();
  }

  function showErrorResult(desc, meeting) {
    hideAllSections();
    $('fbResultBox').classList.remove('hidden');
    const iconEl = $('fbResultIcon');
    iconEl.className = 'checkin-icon err';
    iconEl.innerHTML = `<svg class="ico" style="width:32px;height:32px" viewBox="0 0 24 24">${ICONS.xCircle}</svg>`;
    $('fbResultTitle').textContent = t('opFailed');
    $('fbResultDesc').textContent = desc || '';
    $('fbReceipt').classList.add('hidden');
    $('fbResultActions').innerHTML = `<a class="btn btn-primary btn-block" href="/${meeting ? '?meeting=' + encodeURIComponent(meeting.id) : ''}">${esc(t('checkinGoHome'))}</a>`;
  }

  function showSubmittedReceipt(fb, { justSubmitted = false, isEdit = false, summaryAutoSent = false } = {}) {
    const info = state.info;
    const meeting = info && info.meeting;
    hideAllSections();
    $('fbResultBox').classList.remove('hidden');
    const iconEl = $('fbResultIcon');
    iconEl.className = 'checkin-icon ok';
    iconEl.innerHTML = `<svg class="ico" style="width:32px;height:32px" viewBox="0 0 24 24">${ICONS.check}</svg>`;

    if (justSubmitted) {
      $('fbResultTitle').textContent = isEdit ? t('fbUpdateSuccessTitle') : t('fbSubmitSuccessTitle');
    } else {
      $('fbResultTitle').textContent = t('fbAlreadySubmittedTitle');
    }

    const descParts = [t('fbSavedLocationHint')];
    if (summaryAutoSent) {
      descParts.push(t('fbAllSubmittedSummaryHint'));
    } else if (fb.canEdit) {
      descParts.push(t('fbCanEditHint'));
    } else if (fb.editLockedReason === 'summary_sent') {
      descParts.push(t('fbLockedSummarySent'));
    } else if (fb.editLockedReason === 'edit_limit_reached') {
      descParts.push(t('fbLockedEditLimit'));
    }
    $('fbResultDesc').textContent = descParts.join(' ');

    const receipt = $('fbReceipt');
    receipt.classList.remove('hidden');
    receipt.innerHTML = `
      <div class="checkin-receipt-row"><span class="muted">${esc(t('fbOverall'))}</span><strong class="fb-star-val">${fb.overall}★ · ${esc(scoreWord(fb.overall))}</strong></div>
      <div class="checkin-receipt-row"><span class="muted">${esc(t('fbContentScore'))}</span><span class="tabular">${fb.contentScore}★</span></div>
      <div class="checkin-receipt-row"><span class="muted">${esc(t('fbInstructorScore'))}</span><span class="tabular">${fb.instructorScore}★</span></div>
      <div class="checkin-receipt-row"><span class="muted">${esc(t('fbOrganizationScore'))}</span><span class="tabular">${fb.organizationScore}★</span></div>
      ${fb.takeaways ? `<div class="fb-receipt-text"><span class="muted">${esc(t('fbTakeawaysShort'))}</span><p>${esc(fb.takeaways)}</p></div>` : ''}
      ${fb.suggestions ? `<div class="fb-receipt-text"><span class="muted">${esc(t('fbSuggestionsShort'))}</span><p>${esc(fb.suggestions)}</p></div>` : ''}
      <div class="checkin-receipt-row"><span class="muted">${esc(t('fbSubmitTimeLabel'))}</span><span class="mono">${esc(formatDateTime(fb.updatedAt || fb.submittedAt))}</span></div>
    `;

    const actions = [];
    if (fb.canEdit) {
      actions.push(`<button type="button" id="fbEditAgainBtn" class="btn btn-soft btn-block">${esc(t('fbEditOnceBtn'))}</button>`);
    }
    if (meeting) {
      actions.push(`<a class="btn btn-primary btn-block" href="/?meeting=${encodeURIComponent(meeting.id)}&view=feedback">${esc(t('fbGoMeetingDetail'))}</a>`);
    }
    actions.push(`<a class="btn btn-ghost btn-block" href="/">${esc(t('checkinGoHome'))}</a>`);
    $('fbResultActions').innerHTML = actions.join('');

    const editBtn = $('fbEditAgainBtn');
    if (editBtn) {
      editBtn.addEventListener('click', () => {
        state.editing = true;
        loadScoresFromFeedback(fb);
        renderState();
      });
    }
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
        $('fbLoading').classList.remove('hidden');
        $('fbLoading').textContent = t('loginAutoRedirect');
        triggerWecomAuth().catch(() => {
          hideAllSections();
          $('fbLoginBox').classList.remove('hidden');
        });
        return;
      }
      hideAllSections();
      $('fbLoginBox').classList.remove('hidden');
      $('fbWecomWrap').classList.toggle('hidden', !(info.wecom && info.wecom.enabled));
      return;
    }

    if (info.myFeedback && !state.editing) {
      showSubmittedReceipt(info.myFeedback);
      return;
    }

    hideAllSections();
    $('fbFormBox').classList.remove('hidden');
    const av = $('fbUserAvatar');
    av.className = `avatar avatar-lg av-${avatarColorIndex(info.user.name)}`;
    av.textContent = (String(info.user.name || '?').trim()[0] || '?').toUpperCase();
    $('fbUserName').textContent = info.user.name + (info.user.nameEn ? ` (${info.user.nameEn})` : '');
    $('fbUserDept').textContent = info.user.department || '';

    const notice = $('fbPrivacyNotice');
    if (info.meeting && info.meeting.feedbackAnonymous) {
      notice.className = 'fb-notice anon';
      notice.innerHTML = `${icon('shield')}<span>${esc(t('fbAnonComplianceNotice'))}</span>`;
    } else {
      notice.className = 'fb-notice';
      notice.innerHTML = `${icon('shield')}<span>${esc(t('fbRealNameNotice'))}</span>`;
    }

    $('fbCancelEditBtn').classList.toggle('hidden', !state.editing);
    $('fbSubmitBtn').disabled = state.submitting;
    $('fbSubmitBtn').textContent = state.submitting
      ? t('fbSubmitting')
      : (state.editing ? t('fbSaveEditBtn') : t('fbSubmitBtn'));
    renderStars();
  }

  async function loadInfo() {
    if (!meetingId) {
      renderHeader(null);
      showErrorResult(t('err_not_found'), null);
      return;
    }
    try {
      state.info = await api('GET', `/api/feedback/${encodeURIComponent(meetingId)}/info`);
      if (window.MS_THEME && state.info && state.info.theme) {
        window.MS_THEME.apply(state.info.theme, { persist: true });
      }
      if (state.info && !state.info.myFeedback) {
        loadScoresFromFeedback(null);
      }
      renderState();
    } catch (e) {
      renderHeader(null);
      const desc = e.code ? t('err_' + e.code) : (e.status === 404 ? t('err_not_found') : e.message);
      showErrorResult(desc, null);
    }
  }

  document.addEventListener('click', (ev) => {
    const starBtn = ev.target.closest('[data-star-set]');
    if (starBtn) {
      const [field, rawVal] = starBtn.dataset.starSet.split(':');
      const n = Number(rawVal);
      if (SCORE_FIELDS.includes(field) && n >= 1 && n <= 5) {
        state.scores[field] = n;
        renderStars();
      }
    }
  });

  $('fbCancelEditBtn').addEventListener('click', () => {
    state.editing = false;
    renderState();
  });

  $('feedbackForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (state.submitting) return;
    state.submitting = true;
    $('fbSubmitBtn').disabled = true;
    $('fbSubmitBtn').textContent = t('fbSubmitting');
    try {
      const res = await api('POST', `/api/feedback/${encodeURIComponent(meetingId)}`, {
        overall: state.scores.overall,
        contentScore: state.scores.contentScore,
        instructorScore: state.scores.instructorScore,
        organizationScore: state.scores.organizationScore,
        takeaways: $('fbTakeaways').value.trim(),
        suggestions: $('fbSuggestions').value.trim()
      });
      state.editing = false;
      if (state.info) {
        state.info.myFeedback = res.feedback;
        state.info.canEdit = res.canEdit;
        state.info.editLockedReason = res.editLockedReason;
      }
      showSubmittedReceipt(res.feedback, {
        justSubmitted: true,
        isEdit: res.isEdit,
        summaryAutoSent: res.summaryAutoSent
      });
    } catch (e) {
      const desc = e.code ? t('err_' + e.code) : e.message;
      toast(desc, true);
    } finally {
      state.submitting = false;
      $('fbSubmitBtn').disabled = false;
      $('fbSubmitBtn').textContent = state.editing ? t('fbSaveEditBtn') : t('fbSubmitBtn');
    }
  });

  $('fbLoginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('fbLoginErr').classList.add('hidden');
    try {
      await api('POST', '/api/auth/login', {
        username: $('fbUser').value.trim(),
        password: $('fbPass').value
      });
      await loadInfo();
    } catch (e) {
      $('fbLoginErr').textContent = t('loginFailed');
      $('fbLoginErr').classList.remove('hidden');
    }
  });

  $('fbWecomBtn').addEventListener('click', () => {
    triggerWecomAuth().catch((e) => toast(e.message, true));
  });

  $('fbLogoutBtn').addEventListener('click', async () => {
    await api('POST', '/api/auth/logout').catch(() => {});
    location.href = `${location.pathname}?id=${encodeURIComponent(meetingId)}&manual=1`;
  });

  document.querySelectorAll('[data-setlang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.setlang);
      document.title = t('feedbackPageTitle');
      applyI18n();
      renderState();
    });
  });

  document.title = t('feedbackPageTitle');
  applyI18n();
  loadInfo();
})();
