// ==UserScript==
// @name         Solang YouTube Karaoke Sync
// @namespace    https://solang.local/
// @version      1.8.0
// @description  Live synced karaoke lyrics HUD directly on YouTube with Trusted Types compliance & top-right hover HUD
// @author       Solang
// @updateURL    https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/solang-karaoke.user.js
// @downloadURL  https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/solang-karaoke.user.js
// @match        *://*.youtube.com/*
// @match        *://music.youtube.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        unsafeWindow
// @connect      127.0.0.1
// @connect      127.0.0.1:3000
// @connect      localhost
// @connect      localhost:3000
// @connect      *
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const SOLANG_CONFIG = { initFlag: '__SOLANG_USERSCRIPT_INITIALIZED__', label: 'Userscript', banner: 'Violentmonkey Karaoke Engine', version: '1.8.0' };
  if (window[SOLANG_CONFIG.initFlag]) {
    console.log(`[Solang] ${SOLANG_CONFIG.label} already active on this tab.`);
    return;
  }
  // Cross-world guard: prevent the userscript and MV3 extension from both mounting on the same YouTube tab.
  if (document.documentElement && document.documentElement.dataset.solangOverlayActive) {
    console.log(`[Solang] ${SOLANG_CONFIG.label} skipped — ${document.documentElement.dataset.solangOverlayActive} is already active on this tab.`);
    return;
  }
  if (document.documentElement) {
    document.documentElement.dataset.solangOverlayActive = SOLANG_CONFIG.label;
  }
  window[SOLANG_CONFIG.initFlag] = true;

  console.log(`[Solang] Initializing ${SOLANG_CONFIG.banner} v${SOLANG_CONFIG.version} (Trusted Types Compliant)...`);

  const pWindow = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;

  // =========================================================================
  // TRUSTED TYPES POLICY ENFORCEMENT & INNERHTML BYPASS
  // =========================================================================
  let solangTrustedPolicy = null;
  try {
    if (pWindow.trustedTypes && typeof pWindow.trustedTypes.createPolicy === 'function') {
      try {
        solangTrustedPolicy = pWindow.trustedTypes.createPolicy('solang-policy', {
          createHTML: (s) => s
        });
      } catch (_) {
        solangTrustedPolicy = pWindow.trustedTypes.defaultPolicy || null;
      }
    }
  } catch (_) {}

  function setSafeHTML(el, htmlString) {
    if (!el) return;
    try {
      if (solangTrustedPolicy && typeof solangTrustedPolicy.createHTML === 'function') {
        el.innerHTML = solangTrustedPolicy.createHTML(htmlString);
        return;
      }
    } catch (_) {}

    try {
      // DOMParser avoids Trusted Types sink assignment
      const parser = new DOMParser();
      const doc = parser.parseFromString(htmlString, 'text/html');
      while (el.firstChild) el.removeChild(el.firstChild);
      while (doc.head && doc.head.firstChild) {
        el.appendChild(doc.head.firstChild);
      }
      while (doc.body && doc.body.firstChild) {
        el.appendChild(doc.body.firstChild);
      }
    } catch (err) {
      console.warn('[Solang] setSafeHTML error:', err);
    }
  }

  const SERVER_URL = 'http://127.0.0.1:3000';

    // Privileged GM network wrapper (bypasses browser Mixed Content, CORS, and PNA restrictions)
  function gmFetch(url, options = {}) {
    return new Promise((resolve, reject) => {
      const gmXhr = (typeof GM_xmlhttpRequest === 'function')
        ? GM_xmlhttpRequest
        : (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function' ? GM.xmlHttpRequest : null);

      if (gmXhr) {
        gmXhr({
          method: options.method || 'GET',
          url: url,
          headers: options.headers || {},
          data: options.body || null,
          timeout: options.timeout || 15000,
          onload: (res) => {
            resolve({
              ok: res.status >= 200 && res.status < 300,
              status: res.status,
              statusText: res.statusText,
              json: async () => JSON.parse(res.responseText),
              text: async () => res.responseText
            });
          },
          onerror: (err) => reject(new Error('Network error: ' + (err.error || 'GM_xmlhttpRequest failed'))),
          ontimeout: () => reject(new Error('Request timed out'))
        });
      } else {
        fetch(url, options).then(resolve).catch(reject);
      }
    });
  }

  // Safe storage wrappers supporting Violentmonkey GM storage with localStorage fallback
  function getStored(key, defaultValue) {
    try {
      if (typeof GM_getValue === 'function') {
        const val = GM_getValue(key, null);
        if (val !== null) return JSON.parse(val);
      }
    } catch (_) {}
    try {
      const local = localStorage.getItem(`solang_${key}`);
      if (local !== null) return JSON.parse(local);
    } catch (_) {}
    return defaultValue;
  }

  function setStored(key, value) {
    const serialized = JSON.stringify(value);
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, serialized);
      }
    } catch (_) {}
    try {
      localStorage.setItem(`solang_${key}`, serialized);
    } catch (_) {}
  }

  const DEFAULT_SETTINGS = {
    visible: true,
    showHangul: true,
    showRoman: false,
    showEnglish: true,
    showNextLine: true,
    showProgressBar: true,
    bgMode: 'glass', // glass, none
    bgOpacity: 72, // 0..100
    bgBlur: 0, // 0..20 px
    borderOpacity: 18, // 0..100
    borderRadius: 16, // 0..28 px
    paddingX: 20, // 8..48 px
    paddingY: 8, // 4..24 px
    dockPosition: 'bottom', // bottom, top
    avoidControls: true,
    hideWhenIdle: false,
    showOffsetBadge: true,
    textAlign: 'center', // left, center, right
    maxWidth: 'normal', // compact, normal, wide
    verticalMargin: 36, // 0..180 px
    fullscreenScale: 100, // 75..150 %
    fullscreenMargin: 56, // 0..180 px
    globalDefaultOffset: 0, // -5..5 s
    fontSize: 'md', // sm, md, lg, xl
    textScale: 100, // 75..150 %
    englishScale: 100, // 70..130 %
    fontFamily: 'system', // system, noto, pretendard, rounded, mono
    fontWeight: 'extrabold', // medium, bold, extrabold
    letterSpacing: -0.01, // -0.05..0.15 em
    lineHeight: 1.35, // 1.1..1.8
    englishTransform: 'none', // none, uppercase, lowercase
    maxLines: 'auto', // auto, single
    lineTransition: 'none', // none, fade, slide
    edgeStyle: 'shadow', // none, shadow, outline, glow
    lineGap: 3, // 0..16 px
    progressHeight: 2, // 1..6 px
    progressWidth: 60, // 30..100 %
    englishItalic: true,
    nextLineOpacity: 55, // 20..100 %
    hangulColor: '#ffffff',
    romanColor: '#38bdf8',
    englishColor: '#cbd5e1',
    accentColor: '#38bdf8',
    manualOffset: 0.0,
    videoOffsets: {},
    customPosition: null
  };

  let settings = { ...DEFAULT_SETTINGS, ...(getStored('settings', {}) || {}) };
  if (!settings.videoOffsets || typeof settings.videoOffsets !== 'object') {
    settings.videoOffsets = {};
  }
  if (settings.bgMode !== 'none') {
    settings.bgMode = 'glass';
  }
  if (settings.dockPosition !== 'top') {
    settings.dockPosition = 'bottom';
  }

  // Last appearance snapshot received from Solang Studio (/api/companion/sync)
  let lastServerSettings = null;
  const SERVER_MANAGED_KEYS = [
    'visible',
    'showHangul',
    'showRoman',
    'showEnglish',
    'showNextLine',
    'showProgressBar',
    'bgMode',
    'bgOpacity',
    'bgBlur',
    'borderOpacity',
    'borderRadius',
    'paddingX',
    'paddingY',
    'dockPosition',
    'avoidControls',
    'hideWhenIdle',
    'showOffsetBadge',
    'textAlign',
    'maxWidth',
    'verticalMargin',
    'fullscreenScale',
    'fullscreenMargin',
    'globalDefaultOffset',
    'fontSize',
    'textScale',
    'englishScale',
    'fontFamily',
    'fontWeight',
    'letterSpacing',
    'lineHeight',
    'englishTransform',
    'maxLines',
    'lineTransition',
    'edgeStyle',
    'lineGap',
    'progressHeight',
    'progressWidth',
    'englishItalic',
    'nextLineOpacity',
    'hangulColor',
    'romanColor',
    'englishColor',
    'accentColor'
  ];

  function applyServerSettings(incoming) {
    if (!incoming || typeof incoming !== 'object') return;
    const isInitial = lastServerSettings === null;
    let changed = false;
    for (const key of SERVER_MANAGED_KEYS) {
      if (incoming[key] === undefined) continue;
      const serverChanged = isInitial || lastServerSettings[key] !== incoming[key];
      if (!serverChanged) continue;
      if (key === 'dockPosition' && incoming[key] !== settings.dockPosition) {
        settings.customPosition = null;
      }
      if (settings[key] !== incoming[key]) {
        settings[key] = incoming[key];
        changed = true;
      }
    }
    lastServerSettings = {};
    for (const key of SERVER_MANAGED_KEYS) {
      if (incoming[key] !== undefined) lastServerSettings[key] = incoming[key];
    }
    if (changed) {
      setStored('settings', settings);
      applySettings();
    }
  }

  let syncInFlight = false;
  let syncBackoffMs = 0;
  let nextSyncAllowedAt = 0;
  let offsetSaveTimer = null;

  function getActiveOffset(vid = currentVideoId) {
    if (vid && typeof settings.videoOffsets?.[vid] === 'number') {
      return settings.videoOffsets[vid];
    }
    return 0.0;
  }

  function persistOffsetToServer(vid, netOffset) {
    if (!vid) return;
    if (offsetSaveTimer) clearTimeout(offsetSaveTimer);
    offsetSaveTimer = setTimeout(() => {
      gmFetch(`${SERVER_URL}/api/companion/offset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId: vid, globalOffset: netOffset })
      }).then((res) => (res && res.ok ? res.json() : null)).then((result) => {
        // Remember the value the Library now holds, so the next load can tell this nudge is already in it
        if (result && result.persisted) {
          if (!settings.savedOffsets || typeof settings.savedOffsets !== 'object') settings.savedOffsets = {};
          settings.savedOffsets[vid] = result.globalOffset;
          setStored('settings', settings);
        }
      }).catch(() => {});
    }, 400);
  }

  let songData = null;
  let hasLyricsForVideo = false;
  let isFetchingLyrics = false;
  let currentVideoId = '';
  let activeLineIndex = -1;
  let isDragging = false;
  let dragStart = { x: 0, y: 0 };
  let initialPos = { x: 0, y: 0 };
  let lastSyncPostTime = 0;
  let showSettingsDrawer = false;
  let boundVideo = null;

  function getVideoId() {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('v');
    if (v) return v;
    const shortsMatch = window.location.pathname.match(/\/shorts\/([a-zA-Z0-9_-]+)/);
    if (shortsMatch) return shortsMatch[1];
    return '';
  }

  function getVideo() {
    return document.querySelector('video');
  }

  function getPlayerContainer() {
    return document.querySelector('#movie_player') ||
           document.querySelector('.html5-video-player') ||
           document.querySelector('ytmusic-player') ||
           document.body;
  }

  // 1. Injected Styles
  const styleEl = document.createElement('style');
  styleEl.id = 'solang-karaoke-styles';
  styleEl.textContent = `
    #solang-karaoke-overlay {
      --solang-bg-alpha: 0.72;
      --solang-blur: 0px;
      --solang-border-alpha: 0.18;
      --solang-radius: 16px;
      --solang-pad-x: 20px;
      --solang-pad-y: 8px;
      --solang-windowed-margin-v: 36px;
      --solang-fullscreen-margin-v: 56px;
      --solang-margin-v: var(--solang-windowed-margin-v);
      --solang-windowed-scale: 1;
      --solang-fullscreen-scale: 1;
      --solang-scale: var(--solang-windowed-scale);
      --solang-english-scale: 1;
      --solang-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", "Malgun Gothic", sans-serif;
      --solang-weight: 800;
      --solang-letter-spacing: -0.01em;
      --solang-line-height: 1.35;
      --solang-english-transform: none;
      --solang-line-gap: 3px;
      --solang-progress-height: 2px;
      --solang-progress-width: 60%;
      --solang-text-align: center;
      --solang-hangul-color: #ffffff;
      --solang-roman-color: #38bdf8;
      --solang-english-color: #cbd5e1;
      --solang-accent-color: #38bdf8;
      --solang-next-opacity: 0.55;
      --solang-max-width: min(88%, 920px);
      --solang-english-style: italic;
      --solang-edge-shadow: 0 2px 10px rgba(0, 0, 0, 0.9), 0 0 15px rgba(255, 255, 255, 0.25);

      position: absolute;
      bottom: var(--solang-margin-v);
      left: 50%;
      transform: translateX(-50%);
      z-index: 2000;
      min-width: 280px;
      max-width: var(--solang-max-width);
      padding: var(--solang-pad-y) var(--solang-pad-x) calc(var(--solang-pad-y) + 2px);
      border-radius: var(--solang-radius);
      background: rgba(8, 12, 24, var(--solang-bg-alpha));
      border: 1px solid rgba(255, 255, 255, calc(var(--solang-bg-alpha) * var(--solang-border-alpha)));
      box-shadow: 0 10px 28px -10px rgba(0, 0, 0, calc(var(--solang-bg-alpha) * 0.75));
      color: #fff;
      font-family: var(--solang-font-family);
      user-select: none;
      cursor: default;
      transition: opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1), bottom 0.22s ease-out, top 0.22s ease-out, background 0.2s ease, border-color 0.2s ease;
      pointer-events: auto;
    }

    #solang-karaoke-overlay.solang-bg-none {
      background: transparent;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      border-color: transparent;
      box-shadow: none;
    }

    #solang-karaoke-overlay.solang-bg-none:hover,
    #solang-karaoke-overlay.solang-bg-none.solang-drawer-open {
      background: rgba(8, 12, 24, 0.78);
      border-color: rgba(255, 255, 255, 0.14);
    }

    /* Fullscreen overrides (zero JS resize churn) */
    #movie_player.ytp-fullscreen #solang-karaoke-overlay,
    :fullscreen #solang-karaoke-overlay {
      --solang-scale: var(--solang-fullscreen-scale);
      --solang-margin-v: var(--solang-fullscreen-margin-v);
    }

    #solang-karaoke-overlay.solang-has-blur:not(.solang-bg-none) {
      backdrop-filter: blur(var(--solang-blur));
      -webkit-backdrop-filter: blur(var(--solang-blur));
    }

    #solang-karaoke-overlay.solang-idle:not(:hover):not(.solang-drawer-open) {
      opacity: 0;
      pointer-events: none;
    }

    /* Auto-dodge YouTube bottom scrubber/controls when visible */
    #movie_player:not(.ytp-autohide) #solang-karaoke-overlay.solang-docked:not(.solang-dock-top):not(.solang-no-dodge) {
      bottom: max(92px, var(--solang-margin-v));
    }

    #solang-karaoke-overlay.solang-docked {
      transition: bottom 0.22s ease-out, background 0.2s ease, border-color 0.2s ease;
    }

    #solang-karaoke-overlay.solang-hidden {
      display: none !important;
    }

    /* Top-Right In-Player Stealth Hover HUD Button */
    #solang-top-right-hud {
      position: absolute;
      top: 14px;
      right: 14px;
      z-index: 2001;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 20px;
      background: rgba(10, 15, 30, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5), 0 0 10px rgba(56, 189, 248, 0.2);
      color: #fff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", sans-serif;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
      opacity: 0;
      transform: translateY(-4px);
      transition: opacity 0.25s ease, transform 0.25s ease, background 0.2s ease, border-color 0.2s ease;
      pointer-events: none;
    }

    /* Keep top-right pill completely hidden on non-lyric videos unless directly hovered */
    #movie_player:hover #solang-top-right-hud.solang-no-lyrics,
    .html5-video-player:hover #solang-top-right-hud.solang-no-lyrics,
    ytmusic-player:hover #solang-top-right-hud.solang-no-lyrics {
      opacity: 0;
      pointer-events: auto;
    }

    #solang-top-right-hud.solang-no-lyrics:hover {
      opacity: 0.72;
      transform: translateY(0);
      pointer-events: auto;
    }

    /* Briefly reveal pill while auto-resolving lyrics on a newly opened video */
    #solang-top-right-hud.solang-syncing {
      opacity: 0.78;
      transform: translateY(0);
      pointer-events: auto;
    }

    /* Reveal when mouse hovers over YouTube player container or over the button itself */
    #movie_player:hover #solang-top-right-hud,
    .html5-video-player:hover #solang-top-right-hud,
    ytmusic-player:hover #solang-top-right-hud,
    #solang-top-right-hud:hover,
    #solang-top-right-hud.solang-hud-pinned {
      opacity: 0.95;
      transform: translateY(0);
      pointer-events: auto;
    }

    #solang-top-right-hud:hover {
      opacity: 1;
      background: rgba(15, 23, 42, 0.92);
      border-color: rgba(56, 189, 248, 0.45);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.6), 0 0 14px rgba(56, 189, 248, 0.35);
    }

    #solang-top-right-hud .solang-top-icon {
      font-size: 13px;
      line-height: 1;
    }

    #solang-top-right-hud .solang-top-label {
      letter-spacing: 0.02em;
      color: #f1f5f9;
    }

    #solang-top-right-hud .solang-top-status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #94a3b8;
      box-shadow: 0 0 4px #94a3b8;
      transition: background 0.2s ease, box-shadow 0.2s ease;
    }

    #solang-top-right-hud .solang-top-status-dot.connected {
      background: #10b981;
      box-shadow: 0 0 6px #10b981;
    }

    #solang-top-right-hud .solang-top-status-dot.syncing {
      background: #38bdf8;
      box-shadow: 0 0 6px #38bdf8;
    }

    #solang-top-right-hud .solang-top-status-dot.no-lyrics {
      background: #f59e0b;
      box-shadow: 0 0 6px #f59e0b;
    }

    #solang-top-right-hud .solang-top-status-dot.offline {
      background: #f43f5e;
      box-shadow: 0 0 6px #f43f5e;
    }

    #solang-top-right-hud.solang-active {
      border-color: rgba(56, 189, 248, 0.5);
    }

    /* Stealth Hover-Only Header Bar */
    .solang-header-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      max-height: 0;
      opacity: 0;
      overflow: hidden;
      padding-bottom: 0;
      margin-bottom: 0;
      border-bottom: 1px solid transparent;
      cursor: grab;
      pointer-events: none;
      transition: opacity 0.2s ease, max-height 0.2s ease, padding-bottom 0.2s ease, margin-bottom 0.2s ease, border-bottom-color 0.2s ease;
    }
    #solang-karaoke-overlay:hover .solang-header-bar,
    #solang-karaoke-overlay.solang-drawer-open .solang-header-bar {
      max-height: 36px;
      opacity: 1;
      padding-bottom: 6px;
      margin-bottom: 6px;
      border-bottom-color: rgba(255, 255, 255, 0.1);
      pointer-events: auto;
    }
    .solang-header-bar:active {
      cursor: grabbing;
    }

    .solang-title-badge {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: #38bdf8;
      text-transform: uppercase;
    }

    .solang-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .solang-btn-icon {
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      width: 22px;
      height: 22px;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 11px;
      transition: all 0.15s ease;
      padding: 0;
    }
    .solang-btn-icon:hover {
      background: rgba(255, 255, 255, 0.2);
      color: #fff;
      transform: scale(1.05);
    }
    .solang-btn-active {
      background: #0284c7 !important;
      color: #fff !important;
      border-color: #38bdf8 !important;
    }

    .solang-status-pill {
      font-size: 10px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 9999px;
      background: rgba(255, 255, 255, 0.08);
      color: #94a3b8;
    }
    .solang-status-connected {
      background: rgba(16, 185, 129, 0.2);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.4);
    }
    .solang-status-offline {
      background: rgba(244, 63, 94, 0.2);
      color: #fb7185;
      border: 1px solid rgba(244, 63, 94, 0.4);
    }

    /* Lyrics Display Area */
    .solang-lyrics-stage {
      text-align: var(--solang-text-align);
      padding: 2px 0;
    }

    /* Top dock preset (avoids burned-in MV subtitles) */
    #solang-karaoke-overlay.solang-docked.solang-dock-top {
      top: var(--solang-margin-v);
      bottom: auto !important;
    }

    /* Responsive Font Size Presets (multiplied by --solang-scale) */
    .solang-size-sm .solang-hangul { font-size: calc(clamp(14px, 1.8vw, 22px) * var(--solang-scale)); line-height: 1.3; }
    .solang-size-sm .solang-roman { font-size: calc(clamp(10px, 1.15vw, 14px) * var(--solang-scale)); line-height: 1.3; }
    .solang-size-sm .solang-english { font-size: calc(clamp(9px, 1.0vw, 12px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.3; }

    .solang-size-md .solang-hangul { font-size: calc(clamp(18px, 2.3vw, 30px) * var(--solang-scale)); line-height: 1.35; }
    .solang-size-md .solang-roman { font-size: calc(clamp(11px, 1.35vw, 18px) * var(--solang-scale)); line-height: 1.35; }
    .solang-size-md .solang-english { font-size: calc(clamp(10px, 1.15vw, 15px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.35; }

    .solang-size-lg .solang-hangul { font-size: calc(clamp(22px, 2.9vw, 38px) * var(--solang-scale)); line-height: 1.4; }
    .solang-size-lg .solang-roman { font-size: calc(clamp(13px, 1.7vw, 22px) * var(--solang-scale)); line-height: 1.4; }
    .solang-size-lg .solang-english { font-size: calc(clamp(11px, 1.4vw, 18px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.4; }

    .solang-size-xl .solang-hangul { font-size: calc(clamp(26px, 3.5vw, 46px) * var(--solang-scale)); line-height: 1.45; }
    .solang-size-xl .solang-roman { font-size: calc(clamp(15px, 2.0vw, 26px) * var(--solang-scale)); line-height: 1.45; }
    .solang-size-xl .solang-english { font-size: calc(clamp(13px, 1.6vw, 21px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.45; }

    /* Single-line truncation mode */
    #solang-karaoke-overlay.solang-max-single .solang-hangul,
    #solang-karaoke-overlay.solang-max-single .solang-roman,
    #solang-karaoke-overlay.solang-max-single .solang-english {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Subtle CSS-only line transitions */
    @keyframes solang-line-fade {
      from { opacity: 0.25; }
      to { opacity: 1; }
    }
    @keyframes solang-line-slide {
      from { opacity: 0.25; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    #solang-karaoke-overlay.solang-transition-fade .solang-lyrics-stage.solang-line-enter {
      animation: solang-line-fade 0.18s ease-out;
    }
    #solang-karaoke-overlay.solang-transition-slide .solang-lyrics-stage.solang-line-enter {
      animation: solang-line-slide 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .solang-hangul:empty,
    .solang-roman:empty,
    .solang-english:empty,
    .solang-next-line:empty {
      display: none !important;
    }

    .solang-hangul {
      font-weight: var(--solang-weight);
      letter-spacing: var(--solang-letter-spacing);
      line-height: var(--solang-line-height);
      color: var(--solang-hangul-color);
      text-shadow: var(--solang-edge-shadow);
      transition: color 0.15s ease;
    }

    .solang-roman {
      font-weight: 600;
      color: var(--solang-roman-color);
      text-shadow: var(--solang-edge-shadow);
      margin-top: var(--solang-line-gap);
      letter-spacing: 0.01em;
    }

    .solang-english {
      font-weight: 400;
      color: var(--solang-english-color);
      opacity: 0.92;
      margin-top: var(--solang-line-gap);
      font-style: var(--solang-english-style);
      text-transform: var(--solang-english-transform);
      text-shadow: var(--solang-edge-shadow);
    }

    .solang-next-line {
      font-size: calc(12px * var(--solang-scale));
      font-weight: 500;
      color: var(--solang-hangul-color);
      opacity: var(--solang-next-opacity);
      margin-top: calc(var(--solang-line-gap) + 2px);
      min-height: 15px;
      letter-spacing: 0.01em;
      text-shadow: var(--solang-edge-shadow);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Slim Active-Line Progress Underline */
    .solang-line-progress-wrap {
      width: var(--solang-progress-width);
      height: var(--solang-progress-height);
      background: rgba(255, 255, 255, 0.16);
      border-radius: 9999px;
      margin: calc(var(--solang-line-gap) + 3px) auto 0;
      overflow: hidden;
      position: relative;
    }
    .solang-line-progress-fill {
      height: 100%;
      background: var(--solang-accent-color);
      box-shadow: 0 0 8px var(--solang-accent-color);
      width: 0%;
      transition: width 0.08s linear;
    }

    /* In-Player Settings Drawer */
    .solang-drawer {
      display: none;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      font-size: 11px;
      color: #cbd5e1;
      text-align: left;
    }
    .solang-drawer.solang-drawer-open {
      display: block;
    }
    .solang-drawer-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .solang-drawer-btn-group {
      display: flex;
      gap: 3px;
    }
  `;
  document.head.appendChild(styleEl);

  // 2. Build Overlay DOM
  const overlay = document.createElement('div');
  overlay.id = 'solang-karaoke-overlay';
  overlay.className = 'solang-docked solang-size-md';
  setSafeHTML(overlay, `
    <div class="solang-header-bar" id="solang-drag-handle" title="Drag to reposition. Double-click to snap back to bottom center. (Alt+K to toggle)">
      <div class="solang-title-badge">
        <span>⠿ 🎤 Solang</span>
        <span id="solang-track-info" style="font-weight:500;color:#94a3b8;font-size:10px;">Waiting for track...</span>
      </div>
      <div class="solang-actions">
        <span id="solang-status-pill" class="solang-status-pill solang-status-offline">Connecting...</span>
        <span id="solang-offset-indicator" style="font-size:10px;font-family:monospace;color:#64748b;display:none;">±0.0s</span>
        <button id="solang-btn-flag-wrong" class="solang-btn-icon" title="Flag wrong lyrics for this video">🚩</button>
        <button id="solang-btn-settings" class="solang-btn-icon" title="Quick Settings">⚙</button>
        <button id="solang-btn-reset-pos" class="solang-btn-icon" title="Reset Position to Center Bottom">⟲</button>
        <button id="solang-btn-close" class="solang-btn-icon" title="Hide Overlay (Press Alt+K to show)">✕</button>
      </div>
    </div>

    <div class="solang-lyrics-stage">
      <div class="solang-hangul" id="solang-hangul">Ready for playback</div>
      <div class="solang-roman" id="solang-roman">Starting Solang Engine...</div>
      <div class="solang-english" id="solang-english"></div>
      <div class="solang-line-progress-wrap">
        <div class="solang-line-progress-fill" id="solang-progress-fill"></div>
      </div>
      <div class="solang-next-line" id="solang-next-line"></div>
    </div>

    <!-- Quick Settings Drawer -->
    <div class="solang-drawer" id="solang-settings-drawer">
      <div class="solang-drawer-row">
        <span>Text Size:</span>
        <div class="solang-drawer-btn-group">
          <button class="solang-btn-icon" data-size="sm">S</button>
          <button class="solang-btn-icon solang-btn-active" data-size="md">M</button>
          <button class="solang-btn-icon" data-size="lg">L</button>
          <button class="solang-btn-icon" data-size="xl">XL</button>
        </div>
      </div>
      <div class="solang-drawer-row">
        <span>Sync Nudge:</span>
        <div class="solang-drawer-btn-group">
          <button class="solang-btn-icon" id="solang-nudge-sub-5" title="Delay 0.5s">-0.5s</button>
          <button class="solang-btn-icon" id="solang-nudge-sub-1" title="Delay 0.1s">-0.1s</button>
          <button class="solang-btn-icon" id="solang-nudge-reset" title="Reset Nudge">0.0s</button>
          <button class="solang-btn-icon" id="solang-nudge-add-1" title="Advance 0.1s">+0.1s</button>
          <button class="solang-btn-icon" id="solang-nudge-add-5" title="Advance 0.5s">+0.5s</button>
        </div>
      </div>
      <div class="solang-drawer-row">
        <span>Layers:</span>
        <div class="solang-drawer-btn-group">
          <button class="solang-btn-icon solang-btn-active" id="solang-toggle-roman">Roman</button>
          <button class="solang-btn-icon solang-btn-active" id="solang-toggle-english">English</button>
          <button class="solang-btn-icon solang-btn-active" id="solang-toggle-bg" title="Toggle Glass Box / Transparent">Glass</button>
          <button class="solang-btn-icon" id="solang-toggle-pos" title="Toggle Bottom / Top Placement">Bottom</button>
        </div>
      </div>
      <div style="font-size:9px;color:#64748b;margin-top:4px;text-align:right;">
        Shortcuts: <kbd style="background:#1e293b;padding:1px 4px;border-radius:3px;">Alt+K</kbd> Toggle HUD · <kbd style="background:#1e293b;padding:1px 4px;border-radius:3px;">Alt+[/]</kbd> Nudge Sync
      </div>
    </div>
  `);

  // 2.5 Build Top-Right Stealth Hover HUD Button
  const topBtn = document.createElement('div');
  topBtn.id = 'solang-top-right-hud';
  topBtn.title = 'Click to toggle Solang Karaoke Lyrics HUD (Alt+K)';
  setSafeHTML(topBtn, `
    <span class="solang-top-icon">🎤</span>
    <span class="solang-top-label">Solang</span>
    <span class="solang-top-status-dot offline" id="solang-top-status-dot" title="Server Status"></span>
  `);

  topBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    settings.visible = !settings.visible;
    setStored('settings', settings);
    applySettings();
  });

  function mountInPlayerHUD() {
    const container = getPlayerContainer();
    if (container) {
      if (overlay.parentElement !== container) {
        container.appendChild(overlay);
      }
      if (topBtn.parentElement !== container) {
        container.appendChild(topBtn);
      }
    }
  }

  function attachOverlay() {
    mountInPlayerHUD();
  }

  // 3. Dragging & Snapping Logic
  const handle = overlay.querySelector('#solang-drag-handle');
  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('.solang-actions') || e.target.closest('.solang-drawer')) return;
    isDragging = true;
    dragStart = { x: e.clientX, y: e.clientY };

    const rect = overlay.getBoundingClientRect();
    const parentRect = getPlayerContainer().getBoundingClientRect();

    initialPos = {
      x: rect.left - parentRect.left,
      y: rect.top - parentRect.top
    };

    overlay.classList.remove('solang-docked');
    overlay.style.bottom = 'auto';
    overlay.style.transform = 'none';
    overlay.style.left = `${initialPos.x}px`;
    overlay.style.top = `${initialPos.y}px`;
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    const newX = Math.max(10, initialPos.x + dx);
    const newY = Math.max(10, initialPos.y + dy);

    overlay.style.left = `${newX}px`;
    overlay.style.top = `${newY}px`;
    settings.customPosition = { top: newY, left: newX };
  });

  document.addEventListener('mouseup', () => {
    if (isDragging) {
      isDragging = false;
      setStored('settings', settings);
    }
  });

  handle.addEventListener('dblclick', (e) => {
    if (e.target.closest('.solang-actions')) return;
    resetToDocked();
  });

  overlay.querySelector('#solang-btn-reset-pos').addEventListener('click', (e) => {
    e.stopPropagation();
    resetToDocked();
  });

  function resetToDocked() {
    settings.customPosition = null;
    setStored('settings', settings);
    applySettings();
  }

  // Settings & Toggles
  const btnSettings = overlay.querySelector('#solang-btn-settings');
  const drawer = overlay.querySelector('#solang-settings-drawer');
  btnSettings.addEventListener('click', (e) => {
    e.stopPropagation();
    showSettingsDrawer = !showSettingsDrawer;
    drawer.classList.toggle('solang-drawer-open', showSettingsDrawer);
    overlay.classList.toggle('solang-drawer-open', showSettingsDrawer);
    btnSettings.classList.toggle('solang-btn-active', showSettingsDrawer);
  });

  const btnFlagWrong = overlay.querySelector('#solang-btn-flag-wrong');
  if (btnFlagWrong) {
    btnFlagWrong.addEventListener('click', (e) => {
      e.stopPropagation();
      const vid = getVideoId() || currentVideoId;
      if (!vid) return;
      const trackInfo = overlay.querySelector('#solang-track-info');
      btnFlagWrong.disabled = true;
      gmFetch(`${SERVER_URL}/api/companion/flag-wrong`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId: vid, reason: 'Marked wrong from YouTube overlay' })
      }).then(async (res) => {
        if (res && res.ok) {
          btnFlagWrong.textContent = '✓';
          btnFlagWrong.classList.add('solang-btn-active');
          if (trackInfo) trackInfo.textContent = 'Flagged wrong lyrics for review';
          setTimeout(() => {
            btnFlagWrong.textContent = '🚩';
            btnFlagWrong.classList.remove('solang-btn-active');
            btnFlagWrong.disabled = false;
          }, 2500);
        } else {
          if (trackInfo) trackInfo.textContent = 'Could not flag lyrics';
          btnFlagWrong.disabled = false;
        }
      }).catch(() => {
        if (trackInfo) trackInfo.textContent = 'Solang (:3000) not reachable';
        btnFlagWrong.disabled = false;
      });
    });
  }

  const btnClose = overlay.querySelector('#solang-btn-close');
  btnClose.addEventListener('click', (e) => {
    e.stopPropagation();
    settings.visible = false;
    setStored('settings', settings);
    applySettings();
  });

  const sizeButtons = overlay.querySelectorAll('[data-size]');
  sizeButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      settings.fontSize = btn.dataset.size;
      setStored('settings', settings);
      applySettings();
    });
  });

  const btnToggleRoman = overlay.querySelector('#solang-toggle-roman');
  btnToggleRoman.addEventListener('click', (e) => {
    e.stopPropagation();
    settings.showRoman = !settings.showRoman;
    setStored('settings', settings);
    applySettings();
  });

  const btnToggleEnglish = overlay.querySelector('#solang-toggle-english');
  btnToggleEnglish.addEventListener('click', (e) => {
    e.stopPropagation();
    settings.showEnglish = !settings.showEnglish;
    setStored('settings', settings);
    applySettings();
  });

  const btnToggleBg = overlay.querySelector('#solang-toggle-bg');
  if (btnToggleBg) {
    btnToggleBg.addEventListener('click', (e) => {
      e.stopPropagation();
      settings.bgMode = settings.bgMode === 'none' ? 'glass' : 'none';
      setStored('settings', settings);
      applySettings();
    });
  }

  const btnTogglePos = overlay.querySelector('#solang-toggle-pos');
  if (btnTogglePos) {
    btnTogglePos.addEventListener('click', (e) => {
      e.stopPropagation();
      settings.dockPosition = settings.dockPosition === 'top' ? 'bottom' : 'top';
      settings.customPosition = null;
      setStored('settings', settings);
      applySettings();
    });
  }

  function adjustOffset(delta) {
    const vid = getVideoId() || currentVideoId;
    if (!vid) return;
    const next = Math.round((getActiveOffset(vid) + delta) * 10) / 10;
    settings.videoOffsets[vid] = next;
    setStored('settings', settings);
    applySettings();
    updateLyrics(getVideo()?.currentTime || 0);
    persistOffsetToServer(vid, (songData?.globalOffset || 0) + next);
  }

  overlay.querySelector('#solang-nudge-sub-5').addEventListener('click', () => adjustOffset(-0.5));
  overlay.querySelector('#solang-nudge-sub-1').addEventListener('click', () => adjustOffset(-0.1));
  overlay.querySelector('#solang-nudge-add-1').addEventListener('click', () => adjustOffset(0.1));
  overlay.querySelector('#solang-nudge-add-5').addEventListener('click', () => adjustOffset(0.5));
  overlay.querySelector('#solang-nudge-reset').addEventListener('click', () => {
    const vid = getVideoId() || currentVideoId;
    if (!vid) return;
    settings.videoOffsets[vid] = 0.0;
    setStored('settings', settings);
    applySettings();
    updateLyrics(getVideo()?.currentTime || 0);
    persistOffsetToServer(vid, songData?.globalOffset || 0);
  });

  function applySettings() {
    if (!settings.visible || !hasLyricsForVideo) {
      overlay.classList.add('solang-hidden');
    } else {
      overlay.classList.remove('solang-hidden');
    }

    if (topBtn) {
      topBtn.classList.toggle('solang-no-lyrics', !hasLyricsForVideo && !isFetchingLyrics);
      topBtn.classList.toggle('solang-syncing', isFetchingLyrics);
      if (settings.visible) {
        topBtn.classList.add('solang-active');
      } else {
        topBtn.classList.remove('solang-active');
      }
    }

    overlay.className = overlay.className
      .replace(/solang-size-(sm|md|lg|xl)/g, '')
      .trim();
    overlay.classList.add(`solang-size-${settings.fontSize || 'md'}`);

    sizeButtons.forEach((btn) => {
      if (btn.dataset.size === settings.fontSize) {
        btn.classList.add('solang-btn-active');
      } else {
        btn.classList.remove('solang-btn-active');
      }
    });

    const hangulEl = overlay.querySelector('#solang-hangul');
    if (hangulEl) hangulEl.style.display = settings.showHangul !== false ? 'block' : 'none';

    const romanEl = overlay.querySelector('#solang-roman');
    if (romanEl) romanEl.style.display = settings.showRoman ? 'block' : 'none';
    if (btnToggleRoman) {
      btnToggleRoman.classList.toggle('solang-btn-active', settings.showRoman);
    }

    const englishEl = overlay.querySelector('#solang-english');
    if (englishEl) englishEl.style.display = settings.showEnglish ? 'block' : 'none';
    if (btnToggleEnglish) {
      btnToggleEnglish.classList.toggle('solang-btn-active', settings.showEnglish);
    }

    const nextLineEl = overlay.querySelector('#solang-next-line');
    if (nextLineEl) {
      nextLineEl.style.display = settings.showNextLine !== false ? 'block' : 'none';
      if (songData && activeLineIndex >= 0 && activeLineIndex < songData.lyrics.length) {
        const nextLine = songData.lyrics[activeLineIndex + 1];
        nextLineEl.textContent = nextLine
          ? (settings.showHangul === false
              ? (nextLine.english || nextLine.romanization || nextLine.hangul || nextLine.text || '')
              : (nextLine.hangul || nextLine.text || ''))
          : '';
      }
    }

    const progressWrapEl = overlay.querySelector('.solang-line-progress-wrap');
    if (progressWrapEl) progressWrapEl.style.display = settings.showProgressBar !== false ? 'block' : 'none';

    // Apply Solang-managed appearance CSS variables
    const bgAlpha = Math.max(0, Math.min(100, Number(settings.bgOpacity ?? 72))) / 100;
    const bgBlur = Math.max(0, Math.min(20, Number(settings.bgBlur ?? 0)));
    const borderAlpha = Math.max(0, Math.min(100, Number(settings.borderOpacity ?? 18))) / 100;
    const radiusPx = Math.max(0, Math.min(28, Number(settings.borderRadius ?? 16)));
    const padX = Math.max(8, Math.min(48, Number(settings.paddingX ?? 20)));
    const padY = Math.max(4, Math.min(24, Number(settings.paddingY ?? 8)));
    const letterSpacing = Math.max(-0.05, Math.min(0.15, Number(settings.letterSpacing ?? -0.01)));
    const lineHeight = Math.max(1.1, Math.min(1.8, Number(settings.lineHeight ?? 1.35)));
    const progressHeight = Math.max(1, Math.min(6, Number(settings.progressHeight ?? 2)));
    const progressWidth = Math.max(30, Math.min(100, Number(settings.progressWidth ?? 60)));
    const marginV = Math.max(0, Math.min(180, Number(settings.verticalMargin ?? 36)));
    const fullscreenMarginV = Math.max(0, Math.min(180, Number(settings.fullscreenMargin ?? 56)));
    const textScale = Math.max(75, Math.min(150, Number(settings.textScale ?? 100))) / 100;
    const fullscreenScale = Math.max(75, Math.min(150, Number(settings.fullscreenScale ?? 100))) / 100;
    const englishScale = Math.max(70, Math.min(130, Number(settings.englishScale ?? 100))) / 100;
    const lineGap = Math.max(0, Math.min(16, Number(settings.lineGap ?? 3)));
    const nextOpacity = Math.max(20, Math.min(100, Number(settings.nextLineOpacity ?? 55))) / 100;
    const fontFamilyMap = {
      system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", "Malgun Gothic", sans-serif',
      noto: '"Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
      pretendard: '"Pretendard", "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
      rounded: '"NanumSquareRound", "Jua", "Pretendard", "Noto Sans KR", "Malgun Gothic", ui-rounded, sans-serif',
      mono: '"D2Coding", "NanumGothicCoding", "JetBrains Mono", "Cascadia Mono", Consolas, monospace'
    };
    const weightMap = { medium: '500', bold: '700', extrabold: '800' };
    const maxWidthMap = {
      compact: 'min(72%, 640px)',
      normal: 'min(88%, 920px)',
      wide: 'min(96%, 1280px)'
    };
    const accent = settings.accentColor || '#38bdf8';
    const edgeMap = {
      none: 'none',
      shadow: '0 2px 10px rgba(0, 0, 0, 0.92), 0 0 14px rgba(0, 0, 0, 0.65)',
      outline: '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 2px 6px rgba(0, 0, 0, 0.95)',
      glow: `0 2px 8px rgba(0, 0, 0, 0.9), 0 0 14px ${accent}`
    };

    overlay.style.setProperty('--solang-bg-alpha', String(bgAlpha));
    overlay.style.setProperty('--solang-blur', `${bgBlur}px`);
    overlay.style.setProperty('--solang-border-alpha', String(borderAlpha));
    overlay.style.setProperty('--solang-radius', `${radiusPx}px`);
    overlay.style.setProperty('--solang-pad-x', `${padX}px`);
    overlay.style.setProperty('--solang-pad-y', `${padY}px`);
    overlay.style.setProperty('--solang-letter-spacing', `${letterSpacing}em`);
    overlay.style.setProperty('--solang-line-height', String(lineHeight));
    overlay.style.setProperty('--solang-english-transform', settings.englishTransform || 'none');
    overlay.style.setProperty('--solang-progress-height', `${progressHeight}px`);
    overlay.style.setProperty('--solang-progress-width', `${progressWidth}%`);
    overlay.style.setProperty('--solang-windowed-margin-v', `${marginV}px`);
    overlay.style.setProperty('--solang-fullscreen-margin-v', `${fullscreenMarginV}px`);
    overlay.style.setProperty('--solang-windowed-scale', String(textScale));
    overlay.style.setProperty('--solang-fullscreen-scale', String(fullscreenScale));
    overlay.style.setProperty('--solang-english-scale', String(englishScale));
    overlay.style.setProperty('--solang-font-family', fontFamilyMap[settings.fontFamily] || fontFamilyMap.system);
    overlay.style.setProperty('--solang-weight', weightMap[settings.fontWeight] || '800');
    overlay.style.setProperty('--solang-line-gap', `${lineGap}px`);
    overlay.style.setProperty('--solang-text-align', settings.textAlign || 'center');
    overlay.style.setProperty('--solang-max-width', maxWidthMap[settings.maxWidth] || maxWidthMap.normal);
    overlay.style.setProperty('--solang-english-style', settings.englishItalic === false ? 'normal' : 'italic');
    overlay.style.setProperty('--solang-next-opacity', String(nextOpacity));
    overlay.style.setProperty('--solang-hangul-color', settings.hangulColor || '#ffffff');
    overlay.style.setProperty('--solang-roman-color', settings.romanColor || '#38bdf8');
    overlay.style.setProperty('--solang-english-color', settings.englishColor || '#cbd5e1');
    overlay.style.setProperty('--solang-accent-color', accent);
    overlay.style.setProperty('--solang-edge-shadow', edgeMap[settings.edgeStyle] || edgeMap.shadow);

    overlay.classList.toggle('solang-bg-none', settings.bgMode === 'none');
    overlay.classList.toggle('solang-has-blur', bgBlur > 0);
    overlay.classList.toggle('solang-no-dodge', settings.avoidControls === false);
    if (!settings.hideWhenIdle) overlay.classList.remove('solang-idle');
    overlay.classList.toggle('solang-max-single', settings.maxLines === 'single');
    overlay.classList.toggle('solang-transition-fade', settings.lineTransition === 'fade');
    overlay.classList.toggle('solang-transition-slide', settings.lineTransition === 'slide');
    if (settings.lineTransition !== 'fade' && settings.lineTransition !== 'slide') {
      const stageEl = overlay.querySelector('.solang-lyrics-stage');
      if (stageEl) stageEl.classList.remove('solang-line-enter');
    }
    overlay.classList.toggle('solang-drawer-open', showSettingsDrawer);
    if (btnToggleBg) {
      btnToggleBg.classList.toggle('solang-btn-active', settings.bgMode !== 'none');
      btnToggleBg.textContent = settings.bgMode === 'none' ? 'No Box' : 'Glass';
    }
    if (btnTogglePos) {
      btnTogglePos.classList.toggle('solang-btn-active', settings.dockPosition === 'top');
      btnTogglePos.textContent = settings.dockPosition === 'top' ? 'Top' : 'Bottom';
    }

    const offsetEl = overlay.querySelector('#solang-offset-indicator');
    const activeOffset = getActiveOffset(getVideoId() || currentVideoId);
    if (offsetEl) {
      if (settings.showOffsetBadge !== false && activeOffset !== 0) {
        offsetEl.style.display = 'inline';
        const sign = activeOffset > 0 ? '+' : '';
        offsetEl.textContent = `${sign}${activeOffset.toFixed(1)}s`;
        offsetEl.style.color = '#38bdf8';
      } else {
        offsetEl.style.display = 'none';
      }
    }

    if (settings.customPosition) {
      overlay.classList.remove('solang-docked');
      overlay.classList.remove('solang-dock-top');
      overlay.style.bottom = 'auto';
      overlay.style.transform = 'none';
      const parentRect = getPlayerContainer().getBoundingClientRect();
      const maxLeft = Math.max(10, (parentRect.width || window.innerWidth) - 120);
      const maxTop = Math.max(10, (parentRect.height || window.innerHeight) - 80);
      const clampedLeft = Math.min(maxLeft, Math.max(10, Number(settings.customPosition.left) || 10));
      const clampedTop = Math.min(maxTop, Math.max(10, Number(settings.customPosition.top) || 10));
      overlay.style.left = `${clampedLeft}px`;
      overlay.style.top = `${clampedTop}px`;
    } else {
      overlay.classList.add('solang-docked');
      overlay.classList.toggle('solang-dock-top', settings.dockPosition === 'top');
      overlay.style.top = settings.dockPosition === 'top' ? '' : 'auto';
      overlay.style.left = '50%';
      overlay.style.bottom = '';
      overlay.style.transform = 'translateX(-50%)';
    }
  }

  // 4. Fetch Lyrics from Solang Server via privileged gmFetch
  async function fetchLyrics(videoId) {
    if (!videoId) return;
    const statusPill = overlay.querySelector('#solang-status-pill');
    const trackInfo = overlay.querySelector('#solang-track-info');
    const topDot = topBtn.querySelector('#solang-top-status-dot');

    try {
      if (statusPill) {
        statusPill.className = 'solang-status-pill';
        statusPill.style.color = '#38bdf8';
        statusPill.style.border = '1px solid rgba(56, 189, 248, 0.4)';
        statusPill.textContent = 'Syncing...';
      }
      if (topDot) topDot.className = 'solang-top-status-dot syncing';

      if (trackInfo) trackInfo.textContent = 'Resolving lyrics & timing...';
      isFetchingLyrics = true;
      applySettings();
      const res = await gmFetch(`${SERVER_URL}/api/companion/lyrics?videoId=${encodeURIComponent(videoId)}`, { timeout: 45000 });
      if (currentVideoId !== videoId) return;
      isFetchingLyrics = false;
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (currentVideoId !== videoId) return;
        if (data && data.success && data.lyrics?.length) {
          songData = data;
          hasLyricsForVideo = true;
          currentVideoId = videoId;
          activeLineIndex = -1;
          // If the server's offset is exactly what our last confirmed save wrote, the local nudge is already in it:
          // restart it at 0 so it isn't counted twice. Otherwise (cache-only song, failed or unanswered save)
          // the server doesn't have it, so the local nudge stays.
          const savedNet = settings.savedOffsets ? settings.savedOffsets[videoId] : undefined;
          if (typeof savedNet === 'number' && Math.abs((data.globalOffset || 0) - savedNet) < 0.05) {
            if (settings.videoOffsets) settings.videoOffsets[videoId] = 0;
            delete settings.savedOffsets[videoId];
            setStored('settings', settings);
          }
          if (statusPill) {
            statusPill.className = 'solang-status-pill solang-status-connected';
            statusPill.style.color = '';
            statusPill.style.border = '';
            statusPill.textContent = '● Synced';
          }
          if (topDot) topDot.className = 'solang-top-status-dot connected';
          if (trackInfo) trackInfo.textContent = `${data.title || 'Song'} • ${data.artist || 'Artist'}`;
          applySettings();
          updateLyrics(getVideo()?.currentTime || 0);
          return;
        }
      }

      // No lyrics found — close the overlay without touching saved visibility preference
      songData = null;
      hasLyricsForVideo = false;
      activeLineIndex = -1;
      applySettings();
      if (statusPill) {
        statusPill.className = 'solang-status-pill';
        statusPill.style.color = '#fbbf24';
        statusPill.style.border = '1px solid rgba(251, 191, 36, 0.4)';
        statusPill.textContent = 'No Lyrics';
      }
      if (topDot) topDot.className = 'solang-top-status-dot no-lyrics';
      if (trackInfo) trackInfo.textContent = 'Auto-resolving...';
      const hangul = overlay.querySelector('#solang-hangul');
      const roman = overlay.querySelector('#solang-roman');
      const english = overlay.querySelector('#solang-english');
      const nextLineEl = overlay.querySelector('#solang-next-line');
      const progress = overlay.querySelector('#solang-progress-fill');
      if (hangul) hangul.textContent = 'No synced lyrics found for this song';
      if (roman) roman.textContent = 'Check Solang Studio to import or generate timing';
      if (english) english.textContent = '';
      if (nextLineEl) nextLineEl.textContent = '';
      if (progress) progress.style.width = '0%';
    } catch (e) {
      if (currentVideoId !== videoId) return;
      isFetchingLyrics = false;
      songData = null;
      hasLyricsForVideo = false;
      activeLineIndex = -1;
      applySettings();
      if (statusPill) {
        statusPill.className = 'solang-status-pill solang-status-offline';
        statusPill.style.color = '';
        statusPill.style.border = '';
        statusPill.textContent = 'Server Offline';
      }
      if (topDot) topDot.className = 'solang-top-status-dot offline';
      if (trackInfo) trackInfo.textContent = 'Solang (:3000) not reachable';
    }
  }

  // 5. Update Lyrics in Real-Time
  function updateLyrics(videoTime) {
    if (!songData || !songData.lyrics || !songData.lyrics.length) return;

    const netOffset = (songData.globalOffset || 0) + Number(settings.globalDefaultOffset || 0) + getActiveOffset(currentVideoId);
    const effTime = Math.max(0, videoTime - netOffset);

    const hangulEl = overlay.querySelector('#solang-hangul');
    const romanEl = overlay.querySelector('#solang-roman');
    const englishEl = overlay.querySelector('#solang-english');
    const nextLineEl = overlay.querySelector('#solang-next-line');
    const progressFill = overlay.querySelector('#solang-progress-fill');

    // Find current active lyric line
    let foundIndex = -1;
    for (let i = 0; i < songData.lyrics.length; i++) {
      const line = songData.lyrics[i];
      if (effTime >= line.startTime && effTime <= line.endTime) {
        foundIndex = i;
        break;
      }
      if (effTime < line.startTime) {
        // Between lines: show the upcoming line in dim state
        if (i > 0 && effTime - songData.lyrics[i - 1].endTime < 3.0) {
          foundIndex = i - 1;
        } else {
          foundIndex = i;
        }
        break;
      }
    }

    if (foundIndex === -1 && effTime >= songData.lyrics[songData.lyrics.length - 1].endTime) {
      foundIndex = songData.lyrics.length - 1;
    }

    if (foundIndex !== -1 && foundIndex !== activeLineIndex) {
      activeLineIndex = foundIndex;
      const curLine = songData.lyrics[activeLineIndex];
      const nextLine = songData.lyrics[activeLineIndex + 1];
      if (hangulEl) hangulEl.textContent = curLine.hangul || curLine.text || '';
      if (romanEl) romanEl.textContent = curLine.romanization || '';
      if (englishEl) englishEl.textContent = curLine.english || '';
      if (nextLineEl) {
        nextLineEl.textContent = nextLine
          ? (settings.showHangul === false
              ? (nextLine.english || nextLine.romanization || nextLine.hangul || nextLine.text || '')
              : (nextLine.hangul || nextLine.text || ''))
          : '';
      }
      if (settings.lineTransition === 'fade' || settings.lineTransition === 'slide') {
        const stageEl = overlay.querySelector('.solang-lyrics-stage');
        if (stageEl) {
          stageEl.classList.remove('solang-line-enter');
          void stageEl.offsetWidth;
          stageEl.classList.add('solang-line-enter');
        }
      }
    }

    // Line progress bar percentage & idle silence detection
    if (activeLineIndex >= 0 && activeLineIndex < songData.lyrics.length) {
      const curLine = songData.lyrics[activeLineIndex];
      const isLineActive = effTime >= curLine.startTime - 0.5 && effTime <= curLine.endTime + 1.5;
      overlay.classList.toggle('solang-idle', Boolean(settings.hideWhenIdle && !isLineActive));
      if (progressFill) {
        const duration = Math.max(0.5, curLine.endTime - curLine.startTime);
        const elapsed = Math.max(0, effTime - curLine.startTime);
        const pct = Math.min(100, Math.max(0, (elapsed / duration) * 100));
        progressFill.style.width = `${pct}%`;
      }
    } else {
      overlay.classList.toggle('solang-idle', Boolean(settings.hideWhenIdle));
      if (progressFill) progressFill.style.width = '0%';
    }
  }

  // 6. Bi-directional Sync & Heartbeat Polling with Solang Studio
  // Runs continuously even while paused or on the YouTube homepage so Studio commands (play/seek/navigate) always arrive.
  function sendSync(video, force = false) {
    if (syncInFlight) return;
    if (!force && Date.now() < nextSyncAllowedAt) return;
    syncInFlight = true;
    const vid = getVideoId();
    let syncOk = false;

    gmFetch(`${SERVER_URL}/api/companion/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 4000,
      body: JSON.stringify({
        videoId: vid || '',
        currentTime: video ? video.currentTime : 0,
        isPlaying: video ? !video.paused : false,
        duration: video && Number.isFinite(video.duration) ? video.duration : 0,
        ended: Boolean(video && video.ended),
        hasFocus: typeof document.hasFocus === 'function' ? document.hasFocus() : false,
        clientLabel: SOLANG_CONFIG.label || 'Core',
        globalOffset: vid ? ((songData?.globalOffset || 0) + getActiveOffset(vid)) : null
      })
    }).then(async (res) => {
      if (res && res.ok) {
        syncOk = true;
        syncBackoffMs = 0;
        nextSyncAllowedAt = 0;
      }
      if (res && res.ok && res.json) {
        try {
          const data = await res.json();
          if (data && data.settings && typeof data.settings === 'object') {
            applyServerSettings(data.settings);
          }
          if (
            data &&
            typeof data.alignedOffset === 'number' &&
            Number.isFinite(data.alignedOffset) &&
            vid &&
            vid === currentVideoId &&
            songData &&
            getActiveOffset(vid) === 0 &&
            Math.abs((songData.globalOffset || 0) - data.alignedOffset) > 0.05
          ) {
            songData.globalOffset = data.alignedOffset;
            updateLyrics(getVideo()?.currentTime || 0);
          }
          if (data && data.commands && Array.isArray(data.commands)) {
            for (const cmd of data.commands) {
              const activeVideo = getVideo();
              if (cmd.action === 'play' && activeVideo && activeVideo.paused) {
                activeVideo.play().catch(() => {});
              } else if (cmd.action === 'pause' && activeVideo && !activeVideo.paused) {
                activeVideo.pause();
              } else if (cmd.action === 'seek' && activeVideo && typeof cmd.time === 'number') {
                activeVideo.currentTime = cmd.time;
              } else if (cmd.action === 'navigate' && cmd.videoId) {
                const startSec = Math.max(0, Math.floor(cmd.time || 0));
                const ytOrigin = window.location.hostname.includes('music.youtube.com')
                  ? 'https://music.youtube.com'
                  : 'https://www.youtube.com';
                const targetUrl = `${ytOrigin}/watch?v=${encodeURIComponent(cmd.videoId)}&t=${startSec}s`;
                const ytPlayer = document.getElementById('movie_player');
                const onWatchPage = window.location.pathname === '/watch';
                if (onWatchPage && ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
                  ytPlayer.loadVideoById(cmd.videoId, startSec);
                  history.pushState(null, '', targetUrl);
                  if (typeof checkVideoChange === 'function') checkVideoChange();
                } else {
                  window.location.href = targetUrl;
                }
              }
            }
          }
        } catch (_) {}
      }
    }).catch(() => {}).finally(() => {
      if (!syncOk) {
        syncBackoffMs = syncBackoffMs ? Math.min(8000, syncBackoffMs * 2) : 1000;
        nextSyncAllowedAt = Date.now() + syncBackoffMs;
      }
      syncInFlight = false;
    });
  }

  // 7. Keyboard Shortcuts (Alt+K to toggle, Alt+[ / Alt+] to nudge)
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;

    if (e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      settings.visible = !settings.visible;
      setStored('settings', settings);
      applySettings();
    } else if (e.altKey && (e.key === '[' || e.key === '{')) {
      e.preventDefault();
      adjustOffset(-0.1);
    } else if (e.altKey && (e.key === ']' || e.key === '}')) {
      e.preventDefault();
      adjustOffset(0.1);
    } else if (e.altKey && e.key === '\\') {
      e.preventDefault();
      const vid = getVideoId() || currentVideoId;
      if (!settings.videoOffsets || typeof settings.videoOffsets !== 'object') settings.videoOffsets = {};
      if (vid) settings.videoOffsets[vid] = 0.0;
      setStored('settings', settings);
      applySettings();
      updateLyrics(getVideo()?.currentTime || 0);
      if (vid) persistOffsetToServer(vid, songData?.globalOffset || 0);
    }
  });

  // 8. Event Wire-up and Continuous Video Watcher
  function bindVideoEvents() {
    const video = getVideo();
    if (!video || video === boundVideo) return;
    boundVideo = video;

    video.addEventListener('timeupdate', () => {
      updateLyrics(video.currentTime);
      const now = Date.now();
      if (now - lastSyncPostTime > 250) {
        lastSyncPostTime = now;
        sendSync(video);
      }
    });

    video.addEventListener('seeking', () => {
      updateLyrics(video.currentTime);
      sendSync(video, true);
    });

    video.addEventListener('seeked', () => {
      updateLyrics(video.currentTime);
      sendSync(video, true);
    });

    video.addEventListener('play', () => sendSync(video, true));
    video.addEventListener('pause', () => sendSync(video, true));
    video.addEventListener('ratechange', () => sendSync(video, true));
  }

  function checkVideoChange() {
    mountInPlayerHUD();
    bindVideoEvents();

    const vid = getVideoId();
    if (!vid && currentVideoId) {
      currentVideoId = '';
      songData = null;
      hasLyricsForVideo = false;
      isFetchingLyrics = false;
      activeLineIndex = -1;
      applySettings();
    } else if (vid && vid !== currentVideoId) {
      currentVideoId = vid;
      songData = null;
      hasLyricsForVideo = false;
      isFetchingLyrics = false;
      activeLineIndex = -1;
      applySettings();
      fetchLyrics(vid);
    }
  }

  // Register Violentmonkey / Tampermonkey menu commands
  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('🎤 Toggle Solang Karaoke HUD', () => {
        settings.visible = !settings.visible;
        setStored('settings', settings);
        applySettings();
      });
      GM_registerMenuCommand('⟲ Reset Overlay Position', resetToDocked);
    }
  } catch (_) {}

  // Monitor SPA navigation events
  window.addEventListener('yt-navigate-finish', checkVideoChange);
  window.addEventListener('yt-page-data-updated', checkVideoChange);
  window.addEventListener('spfdone', checkVideoChange);
  window.addEventListener('popstate', checkVideoChange);

  // Poll video changes and maintain continuous heartbeat even when paused or on YouTube homepage
  setInterval(checkVideoChange, 500);
  setInterval(() => sendSync(getVideo()), 400);

  // Initial attach
  mountInPlayerHUD();
  applySettings();
  checkVideoChange();
  sendSync(getVideo());
})();

