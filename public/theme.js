/* ============================================================
   MeetingSign 多套界面配色主题引擎（零外部依赖）
   支持 4 套历史精修前端配色方案，并在首屏即刻注入 data-theme 防闪烁
   ============================================================ */
(function () {
  'use strict';

  const STORAGE_KEY = 'ms_theme';
  const DEFAULT_THEME = 'warm-pine';

  const LIST = [
    {
      id: 'warm-pine',
      nameZh: '暖纸深松绿',
      nameEn: 'Warm Paper & Pine',
      tagZh: '默认 · 精装台账',
      tagEn: 'Default · Editorial Ledger',
      descZh: '经典暖纸底色、深松绿实心侧栏与琥珀大地色系，沉稳耐看',
      descEn: 'Warm paper canvas, solid pine sidebar & earthy amber tones',
      preview: {
        sidebar: '#1B3E34',
        sidebarDark: true,
        bg: '#F4F1EA',
        card: '#FFFFFF',
        border: '#E4DFD4',
        primary: '#1F5C4D',
        accent: '#B4651A'
      },
      logo: { bg1: '#256756', bg2: '#14362D', ink: '#F4F1EA', check: '#9FD0B8' },
      palette: {
        ringTrack: '#E4DFD4',
        ringStroke: '#1F5C4D',
        trendStroke: '#1F5C4D',
        trendArea: '#1F5C4D',
        trendAreaOpacity: 0.18,
        donutTrack: '#ECE7DB',
        donut: {
          ontime: '#1F5C4D',
          manual: '#3A6F82',
          leave: '#6E5A82',
          late: '#B4651A',
          absent: '#B3402E'
        },
        screenEmpty: '#8FB3A4'
      }
    },
    {
      id: 'jade-emerald',
      nameZh: '清灰翡翠绿',
      nameEn: 'Alpine Jade Emerald',
      tagZh: '清透 · 翡翠商务',
      tagEn: 'Crisp · Jade Business',
      descZh: '冷灰白画布、纯白轻盈侧栏、通透翡翠绿主色与企微蓝点缀',
      descEn: 'Cool slate canvas, pure white sidebar & vibrant jade emerald',
      preview: {
        sidebar: '#FFFFFF',
        sidebarDark: false,
        bg: '#F5F7FA',
        card: '#FFFFFF',
        border: '#E2E8F0',
        primary: '#0D7A5F',
        accent: '#10B981'
      },
      logo: { bg1: '#0F8A6B', bg2: '#095E49', ink: '#FFFFFF', check: '#6EE7B7' },
      palette: {
        ringTrack: '#E2E8F0',
        ringStroke: '#0D7A5F',
        trendStroke: '#0D7A5F',
        trendArea: '#10B981',
        trendAreaOpacity: 0.22,
        donutTrack: '#EEF2F6',
        donut: {
          ontime: '#059669',
          manual: '#0284C7',
          leave: '#7C3AED',
          late: '#D97706',
          absent: '#DC2626'
        },
        screenEmpty: '#94A3B8'
      }
    },
    {
      id: 'alabaster-iris',
      nameZh: '极简鸢尾白紫',
      nameEn: 'Alabaster & Iris',
      tagZh: '高定 · 极简线条',
      tagEn: 'Editorial · Minimal Iris',
      descZh: '雪花石膏白画布、柔灰侧栏、建筑细线与克制鸢尾紫点睛',
      descEn: 'Alabaster canvas, hairline borders & refined editorial iris',
      preview: {
        sidebar: '#F8F8FB',
        sidebarDark: false,
        bg: '#FAFAFD',
        card: '#FFFFFF',
        border: '#E8E6F0',
        primary: '#5E2CE6',
        accent: '#7C52F4'
      },
      logo: { bg1: '#6D3EF2', bg2: '#461CC2', ink: '#FFFFFF', check: '#C4B5FD' },
      palette: {
        ringTrack: '#ECEAF4',
        ringStroke: '#5E2CE6',
        trendStroke: '#5E2CE6',
        trendArea: '#7C52F4',
        trendAreaOpacity: 0.20,
        donutTrack: '#F0EFF6',
        donut: {
          ontime: '#5E2CE6',
          manual: '#4F46E5',
          leave: '#9333EA',
          late: '#D97706',
          absent: '#DC264F'
        },
        screenEmpty: '#A59EC0'
      }
    },
    {
      id: 'ivory-violet',
      nameZh: '象牙皇家白紫',
      nameEn: 'Ivory Silk & Violet',
      tagZh: '现代 · 丝绸白紫',
      tagEn: 'Modern · Royal SaaS',
      descZh: '暖象牙白柔光底色、纯白侧栏、皇家紫渐变与紫曜石大屏',
      descEn: 'Ivory silk background, royal violet accents & obsidian display',
      preview: {
        sidebar: '#FFFFFF',
        sidebarDark: false,
        bg: '#FAF9FE',
        card: '#FFFFFF',
        border: '#E7E3F3',
        primary: '#6D28D9',
        accent: '#4F46E5'
      },
      logo: { bg1: '#7C3AED', bg2: '#4F46E5', ink: '#FFFFFF', check: '#DDD6FE' },
      palette: {
        ringTrack: '#EAE5F7',
        ringStroke: '#6D28D9',
        trendStroke: '#6D28D9',
        trendArea: '#8B5CF6',
        trendAreaOpacity: 0.22,
        donutTrack: '#F3F0FA',
        donut: {
          ontime: '#6D28D9',
          manual: '#4F46E5',
          leave: '#A855F7',
          late: '#D97706',
          absent: '#E11D48'
        },
        screenEmpty: '#B4A9D6'
      }
    }
  ];

  const MAP = Object.create(null);
  LIST.forEach((item) => { MAP[item.id] = item; });

  function normalize(id) {
    const s = String(id || '').trim();
    return MAP[s] ? s : DEFAULT_THEME;
  }

  function logoDataUri(id) {
    const item = MAP[normalize(id)];
    const c = item.logo;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`
      + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.bg1}"/><stop offset="1" stop-color="${c.bg2}"/></linearGradient></defs>`
      + `<rect width="64" height="64" rx="14" fill="url(#g)"/>`
      + `<g fill="none" stroke="${c.ink}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">`
      + `<rect x="13" y="13" width="14" height="14" rx="2.5"/><rect x="37" y="13" width="14" height="14" rx="2.5"/><rect x="13" y="37" width="14" height="14" rx="2.5"/>`
      + `</g><rect x="18" y="18" width="4" height="4" rx="1" fill="${c.ink}"/><rect x="42" y="18" width="4" height="4" rx="1" fill="${c.ink}"/><rect x="18" y="42" width="4" height="4" rx="1" fill="${c.ink}"/>`
      + `<path d="M36 45l5 5 11-12" fill="none" stroke="${c.check}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function syncBrandAssets(id) {
    const uri = logoDataUri(id);
    const fav = document.querySelector('link[rel="icon"]');
    if (fav) fav.setAttribute('href', uri);
    document.querySelectorAll('img.logo-mark').forEach((img) => {
      img.setAttribute('src', uri);
    });
  }

  let current = DEFAULT_THEME;
  try {
    current = normalize(localStorage.getItem(STORAGE_KEY));
  } catch (e) {
    current = DEFAULT_THEME;
  }

  function apply(id, opts) {
    const next = normalize(id);
    const persist = !opts || opts.persist !== false;
    current = next;
    document.documentElement.setAttribute('data-theme', next);
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, next); } catch (e) { /* 忽略 */ }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => syncBrandAssets(next), { once: true });
    } else {
      syncBrandAssets(next);
      // 强制触发一次极轻量级重绘，避免弹窗 backdrop-filter 遮罩后方合成层短暂残留旧色
      if (document.body) {
        const prevOpacity = document.body.style.opacity;
        document.body.style.opacity = '0.999';
        void document.body.offsetHeight;
        document.body.style.opacity = prevOpacity;
      }
    }
    return next;
  }

  function get() {
    return current;
  }

  function palette(id) {
    return MAP[normalize(id || current)].palette;
  }

  // 脚本加载瞬间立即注入，避免首屏闪烁
  apply(current, { persist: false });

  window.MS_THEME = {
    DEFAULT_THEME,
    LIST,
    normalize,
    get,
    apply,
    palette,
    syncBrandAssets
  };
})();
