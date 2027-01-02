// ==UserScript==
// @name         Solang YouTube Karaoke Sync
// @namespace    https://solang.local/
// @version      1.9.17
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

  const SOLANG_CONFIG = { initFlag: '__SOLANG_USERSCRIPT_INITIALIZED__', label: 'Userscript', banner: 'Violentmonkey Karaoke Engine', version: '1.9.17' };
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
        const externalSignal = options.signal;
        if (externalSignal && externalSignal.aborted) {
          const abortErr = externalSignal.reason || new Error('Request aborted');
          return reject(abortErr);
        }
        let reqHandle = null;
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          try { if (reqHandle && typeof reqHandle.abort === 'function') reqHandle.abort(); } catch (_) {}
          const abortErr = (externalSignal && externalSignal.reason) || new Error('Request aborted');
          if (abortErr && !abortErr.name) abortErr.name = 'AbortError';
          reject(abortErr);
        };
        const cleanup = () => {
          if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
        };
        if (externalSignal) externalSignal.addEventListener('abort', onAbort, { once: true });
        reqHandle = gmXhr({
          method: options.method || 'GET',
          url: url,
          headers: options.headers || {},
          data: options.body || null,
          timeout: typeof options.timeout === 'number' && options.timeout > 0 ? options.timeout : 60000,
          onload: (res) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({
              ok: res.status >= 200 && res.status < 300,
              status: res.status,
              statusText: res.statusText,
              json: async () => JSON.parse(res.responseText),
              text: async () => res.responseText
            });
          },
          onerror: (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('Network error: ' + ((err && err.error) || 'GM_xmlhttpRequest failed')));
          },
          ontimeout: () => {
            if (settled) return;
            settled = true;
            cleanup();
            const timeoutErr = new Error('Request timed out');
            timeoutErr.name = 'TimeoutError';
            reject(timeoutErr);
          }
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
    showPrevLine: false,
    showNextLine: true,
    showProgressBar: true,
    bgMode: 'glass', // glass, none
    bgStyle: 'solid', // solid, gradient, fade
    bgGradientAngle: '180deg', // 180deg, 135deg, 90deg
    bgColor: '#080c18',
    bgColor2: '#1e1b4b',
    bgOpacity: 72, // 0..100
    bgBlur: 0, // 0..20 px
    borderColor: '#ffffff',
    borderWidth: 1, // 0..4 px
    borderOpacity: 18, // 0..100
    borderRadius: 16, // 0..28 px
    boxShadowOpacity: 75, // 0..100 %
    paddingX: 20, // 8..48 px
    paddingY: 8, // 4..24 px
    dockPosition: 'bottom', // bottom, top
    avoidControls: true,
    hideWhenIdle: false,
    showOffsetBadge: true,
    textAlign: 'center', // left, center, right
    maxWidth: 'normal', // compact, normal, wide
    boxSizing: 'auto', // auto, fixed
    autoFitText: false,
    autoFitMinScale: 65, // 50..90 %
    verticalMargin: 36, // 0..180 px
    fullscreenScale: 100, // 75..150 %
    fullscreenMargin: 56, // 0..180 px
    globalDefaultOffset: 0, // -5..5 s
    fontSize: 'md', // sm, md, lg, xl
    textScale: 100, // 75..150 %
    romanScale: 100, // 70..130 %
    englishScale: 100, // 70..130 %
    englishOpacity: 92, // 40..100 %
    fontFamily: 'system', // system, noto, pretendard, rounded, mono
    fontWeight: 'extrabold', // medium, bold, extrabold
    letterSpacing: -0.01, // -0.05..0.15 em
    lineHeight: 1.35, // 1.1..1.8
    englishTransform: 'none', // none, uppercase, lowercase
    maxLines: 'auto', // auto, single
    lineTransition: 'none', // none, fade, slide
    edgeStyle: 'shadow', // none, shadow, outline, glow
    outlineWidth: 1.5, // 0.5..4 px
    shadowStrength: 90, // 0..100 %
    lineGap: 3, // 0..16 px
    progressHeight: 2, // 1..6 px
    progressWidth: 60, // 30..100 %
    progressRadius: 8, // 0..8 px
    progressStyle: 'glow', // glow, solid, gradient, minimal
    progressSmooth: true,
    englishItalic: true,
    prevLineOpacity: 45, // 15..90 %
    nextLineOpacity: 55, // 20..100 %
    hangulColor: '#ffffff',
    romanColor: '#38bdf8',
    englishColor: '#cbd5e1',
    accentColor: '#38bdf8',
    lineStyles: {},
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
    'showPrevLine',
    'showNextLine',
    'showProgressBar',
    'bgMode',
    'bgStyle',
    'bgGradientAngle',
    'bgColor',
    'bgColor2',
    'bgOpacity',
    'bgBlur',
    'borderColor',
    'borderWidth',
    'borderOpacity',
    'borderRadius',
    'boxShadowOpacity',
    'paddingX',
    'paddingY',
    'dockPosition',
    'avoidControls',
    'hideWhenIdle',
    'showOffsetBadge',
    'textAlign',
    'maxWidth',
    'boxSizing',
    'autoFitText',
    'autoFitMinScale',
    'verticalMargin',
    'fullscreenScale',
    'fullscreenMargin',
    'globalDefaultOffset',
    'fontSize',
    'textScale',
    'romanScale',
    'englishScale',
    'englishOpacity',
    'fontFamily',
    'fontWeight',
    'letterSpacing',
    'lineHeight',
    'englishTransform',
    'maxLines',
    'lineTransition',
    'edgeStyle',
    'outlineWidth',
    'shadowStrength',
    'lineGap',
    'progressHeight',
    'progressWidth',
    'progressRadius',
    'progressStyle',
    'progressSmooth',
    'englishItalic',
    'prevLineOpacity',
    'nextLineOpacity',
    'hangulColor',
    'romanColor',
    'englishColor',
    'accentColor',
    'lineStyles'
  ];

  function valuesEqual(a, b) {
    if (a === b) return true;
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      try {
        return JSON.stringify(a) === JSON.stringify(b);
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  function cloneIfObject(v) {
    if (v && typeof v === 'object') {
      try {
        return JSON.parse(JSON.stringify(v));
      } catch (_) {
        return v;
      }
    }
    return v;
  }

  function applyServerSettings(incoming) {
    if (!incoming || typeof incoming !== 'object') return;
    const isInitial = lastServerSettings === null;
    let changed = false;
    for (const key of SERVER_MANAGED_KEYS) {
      if (incoming[key] === undefined) continue;
      const serverChanged = isInitial || !valuesEqual(lastServerSettings[key], incoming[key]);
      if (!serverChanged) continue;
      if (key === 'dockPosition' && incoming[key] !== settings.dockPosition) {
        settings.customPosition = null;
      }
      if (!valuesEqual(settings[key], incoming[key])) {
        settings[key] = cloneIfObject(incoming[key]);
        changed = true;
      }
    }
    lastServerSettings = {};
    for (const key of SERVER_MANAGED_KEYS) {
      if (incoming[key] !== undefined) lastServerSettings[key] = cloneIfObject(incoming[key]);
    }
    if (changed) {
      setStored('settings', settings);
      applySettings();
      if (settings.progressSmooth === false) {
        stopSmoothLoop();
      } else {
        const video = getVideo();
        if (video && !video.paused && !video.ended) startSmoothLoop();
      }
      if (songData) {
        updateLyrics(getVideo()?.currentTime || 0);
      }
    }
  }

  let syncInFlight = false;
  let syncBackoffMs = 0;
  let nextSyncAllowedAt = 0;
  const offsetSaveTimers = {};

  function getActiveOffset(vid = currentVideoId) {
    if (vid && typeof settings.videoOffsets?.[vid] === 'number') {
      return settings.videoOffsets[vid];
    }
    return 0.0;
  }

  const offsetSaveSeq = {};
  function persistOffsetToServer(vid, netOffset) {
    if (!vid) return;
    if (offsetSaveTimers[vid]) clearTimeout(offsetSaveTimers[vid]);
    const mySeq = (offsetSaveSeq[vid] || 0) + 1;
    offsetSaveSeq[vid] = mySeq;
    offsetSaveTimers[vid] = setTimeout(() => {
      delete offsetSaveTimers[vid];
      gmFetch(`${SERVER_URL}/api/companion/offset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId: vid, globalOffset: netOffset })
      }).then((res) => (res && res.ok ? res.json() : null)).then((result) => {
        if (offsetSaveSeq[vid] !== mySeq) return;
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
  let inFlightFetchId = 0;
  let inFlightVideoId = '';
  let activeFetchController = null;
  let currentVideoId = '';
  let activeLineIndex = -1;
  let isDragging = false;
  let dragStart = { x: 0, y: 0 };
  let initialPos = { x: 0, y: 0 };
  let lastSyncPostTime = 0;
  let showSettingsDrawer = false;
  let showFlagDrawer = false;
  let selectedFlagIssues = new Set();
  let flagScopeType = 'full'; // 'full' | 'from' | 'range'
  let flagScopeStartSec = null;
  let flagScopeEndSec = null;
  let flagOffsetDelta = 0;
  let fetchStartedAt = 0;
  let activeJobStage = '';
  let activeJobDetail = '';
  let lastActiveJobVideoId = '';
  let pendingRefetchForVideo = '';
  let lastLyricsVersion = null;
  let attemptedLyricsVersion = null;
  let noLyricsForVideo = '';
  let smoothRafId = 0;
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
      --solang-bg-rgb: 8, 12, 24;
      --solang-bg-paint: rgba(8, 12, 24, 0.72);
      --solang-bg-alpha: 0.72;
      --solang-blur: 0px;
      --solang-border-rgb: 255, 255, 255;
      --solang-border-width: 1px;
      --solang-border-alpha: 0.18;
      --solang-box-shadow-alpha: 0.75;
      --solang-radius: 16px;
      --solang-pad-x: 20px;
      --solang-pad-y: 8px;
      --solang-windowed-margin-v: 36px;
      --solang-fullscreen-margin-v: 56px;
      --solang-margin-v: var(--solang-windowed-margin-v);
      --solang-windowed-scale: 1;
      --solang-fullscreen-scale: 1;
      --solang-scale: var(--solang-windowed-scale);
      --solang-roman-scale: 1;
      --solang-english-scale: 1;
      --solang-english-opacity: 0.92;
      --solang-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", "Malgun Gothic", sans-serif;
      --solang-weight: 800;
      --solang-letter-spacing: -0.01em;
      --solang-line-height: 1.35;
      --solang-english-transform: none;
      --solang-line-gap: 3px;
      --solang-progress-height: 2px;
      --solang-progress-width: 60%;
      --solang-progress-radius: 8px;
      --solang-text-align: center;
      --solang-hangul-color: #ffffff;
      --solang-roman-color: #38bdf8;
      --solang-english-color: #cbd5e1;
      --solang-accent-color: #38bdf8;
      --solang-prev-opacity: 0.45;
      --solang-next-opacity: 0.55;
      --solang-max-width: min(88%, 920px);
      --solang-box-width: auto;
      --solang-english-style: italic;
      --solang-edge-shadow: 0 2px 10px rgba(0, 0, 0, 0.9), 0 0 15px rgba(255, 255, 255, 0.25);
      --solang-text-stroke: 0px transparent;

      box-sizing: border-box;
      position: absolute;
      bottom: var(--solang-margin-v);
      left: 50%;
      transform: translateX(-50%);
      z-index: 2000;
      width: var(--solang-box-width);
      min-width: 280px;
      max-width: var(--solang-max-width);
      padding: var(--solang-pad-y) var(--solang-pad-x) calc(var(--solang-pad-y) + 2px);
      border-radius: var(--solang-radius);
      background: var(--solang-bg-paint);
      border: var(--solang-border-width) solid rgba(var(--solang-border-rgb), calc(var(--solang-bg-alpha) * var(--solang-border-alpha)));
      box-shadow: 0 10px 28px -10px rgba(0, 0, 0, calc(var(--solang-bg-alpha) * var(--solang-box-shadow-alpha)));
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
      background: rgba(var(--solang-bg-rgb), 0.78);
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
    .solang-size-sm .solang-roman { font-size: calc(clamp(10px, 1.15vw, 14px) * var(--solang-scale) * var(--solang-roman-scale)); line-height: 1.3; }
    .solang-size-sm .solang-english { font-size: calc(clamp(9px, 1.0vw, 12px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.3; }

    .solang-size-md .solang-hangul { font-size: calc(clamp(18px, 2.3vw, 30px) * var(--solang-scale)); line-height: 1.35; }
    .solang-size-md .solang-roman { font-size: calc(clamp(11px, 1.35vw, 18px) * var(--solang-scale) * var(--solang-roman-scale)); line-height: 1.35; }
    .solang-size-md .solang-english { font-size: calc(clamp(10px, 1.15vw, 15px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.35; }

    .solang-size-lg .solang-hangul { font-size: calc(clamp(22px, 2.9vw, 38px) * var(--solang-scale)); line-height: 1.4; }
    .solang-size-lg .solang-roman { font-size: calc(clamp(13px, 1.7vw, 22px) * var(--solang-scale) * var(--solang-roman-scale)); line-height: 1.4; }
    .solang-size-lg .solang-english { font-size: calc(clamp(11px, 1.4vw, 18px) * var(--solang-scale) * var(--solang-english-scale)); line-height: 1.4; }

    .solang-size-xl .solang-hangul { font-size: calc(clamp(26px, 3.5vw, 46px) * var(--solang-scale)); line-height: 1.45; }
    .solang-size-xl .solang-roman { font-size: calc(clamp(15px, 2.0vw, 26px) * var(--solang-scale) * var(--solang-roman-scale)); line-height: 1.45; }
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
    .solang-prev-line:empty,
    .solang-next-line:empty {
      display: none !important;
    }

    .solang-prev-line {
      font-size: calc(12px * var(--solang-scale));
      font-weight: 500;
      color: var(--solang-hangul-color);
      opacity: var(--solang-prev-opacity);
      margin-bottom: calc(var(--solang-line-gap) + 1px);
      letter-spacing: 0.01em;
      text-shadow: var(--solang-edge-shadow);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .solang-hangul {
      font-weight: var(--solang-weight);
      letter-spacing: var(--solang-letter-spacing);
      line-height: var(--solang-line-height);
      color: var(--solang-hangul-color);
      text-shadow: var(--solang-edge-shadow);
      -webkit-text-stroke: var(--solang-text-stroke);
      paint-order: stroke fill;
      transition: color 0.15s ease;
    }

    .solang-roman {
      font-weight: 600;
      color: var(--solang-roman-color);
      text-shadow: var(--solang-edge-shadow);
      -webkit-text-stroke: var(--solang-text-stroke);
      paint-order: stroke fill;
      margin-top: var(--solang-line-gap);
      letter-spacing: 0.01em;
    }

    .solang-english {
      font-weight: 400;
      color: var(--solang-english-color);
      opacity: var(--solang-english-opacity);
      margin-top: var(--solang-line-gap);
      font-style: var(--solang-english-style);
      text-transform: var(--solang-english-transform);
      text-shadow: var(--solang-edge-shadow);
      -webkit-text-stroke: var(--solang-text-stroke);
      paint-order: stroke fill;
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
      border-radius: var(--solang-progress-radius, 8px);
      margin: calc(var(--solang-line-gap) + 3px) auto 0;
      overflow: hidden;
      position: relative;
    }
    .solang-line-progress-fill {
      height: 100%;
      width: 100%;
      background: var(--solang-accent-color);
      box-shadow: 0 0 8px var(--solang-accent-color);
      border-radius: var(--solang-progress-radius, 8px);
      transform-origin: left center;
      transform: scaleX(0);
      will-change: transform;
      transition: none;
    }
    .solang-line-progress-wrap.solang-progress-solid .solang-line-progress-fill {
      box-shadow: none;
    }
    .solang-line-progress-wrap.solang-progress-gradient .solang-line-progress-fill {
      background: linear-gradient(90deg, var(--solang-accent-color), var(--solang-roman-color, #38bdf8), var(--solang-english-color, #f0abfc));
      box-shadow: 0 0 8px var(--solang-accent-color);
    }
    .solang-line-progress-wrap.solang-progress-minimal {
      background: rgba(255, 255, 255, 0.08);
    }
    .solang-line-progress-wrap.solang-progress-minimal .solang-line-progress-fill {
      box-shadow: none;
      opacity: 0.72;
    }

    /* In-Player Flag Issue Picker */
    .solang-flag-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      margin: 6px 0;
    }
    .solang-flag-chip {
      background: rgba(15, 23, 42, 0.85);
      border: 1px solid rgba(148, 163, 184, 0.28);
      color: #cbd5e1;
      border-radius: 6px;
      padding: 4px 6px;
      font-size: 10px;
      cursor: pointer;
      text-align: left;
    }
    .solang-flag-chip.solang-btn-active {
      background: rgba(245, 158, 11, 0.25);
      border-color: rgba(245, 158, 11, 0.75);
      color: #fef3c7;
    }
    .solang-flag-note {
      width: 100%;
      box-sizing: border-box;
      background: rgba(2, 6, 23, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 6px;
      color: #f8fafc;
      font-size: 10px;
      padding: 5px 7px;
      margin-bottom: 6px;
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
        <button id="solang-btn-lock" class="solang-btn-icon" title="Lock sync & lyrics for this video">🔓</button>
        <button id="solang-btn-manual-edit" class="solang-btn-icon" title="Open Lyrics Table in Solang to mark blocks &amp; Whisper Align this video">Manual Edit</button>
        <button id="solang-btn-flag-wrong" class="solang-btn-icon" title="Flag wrong lyrics for this video">🚩</button>
        <button id="solang-btn-settings" class="solang-btn-icon" title="Quick Settings">⚙</button>
        <button id="solang-btn-reset-pos" class="solang-btn-icon" title="Reset Position to Center Bottom">⟲</button>
        <button id="solang-btn-close" class="solang-btn-icon" title="Hide Overlay (Press Alt+K to show)">✕</button>
      </div>
    </div>

    <div id="solang-progress-toast" style="display:none;align-items:center;justify-content:center;gap:6px;margin:4px auto 2px;padding:4px 10px;border-radius:999px;background:rgba(14,165,233,0.18);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;font-size:11px;font-weight:600;max-width:92%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>

    <div class="solang-lyrics-stage">
      <div class="solang-prev-line" id="solang-prev-line" style="display:none;"></div>
      <div class="solang-hangul" id="solang-hangul">Ready for playback</div>
      <div class="solang-roman" id="solang-roman">Starting Solang Engine...</div>
      <div class="solang-english" id="solang-english"></div>
      <div class="solang-line-progress-wrap">
        <div class="solang-line-progress-fill" id="solang-progress-fill"></div>
      </div>
      <div class="solang-next-line" id="solang-next-line"></div>
    </div>

    <!-- Grouped 1-Click Fix & Flag Drawer -->
    <div class="solang-drawer" id="solang-flag-drawer">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <div style="font-size:10px;font-weight:700;color:#38bdf8;letter-spacing:0.03em;text-transform:uppercase;">1-Click Fixes</div>
        <span id="solang-verified-badge" style="display:none;font-size:10px;font-weight:600;color:#6ee7b7;background:rgba(6,78,59,0.55);border:1px solid rgba(16,185,129,0.45);border-radius:999px;padding:1px 6px;"></span>
      </div>
      <div id="solang-fix-unverified-wrap" style="display:none;flex-direction:column;gap:3px;padding:6px 8px;margin-bottom:5px;border-radius:8px;background:rgba(6,78,59,0.42);border:1px solid rgba(16,185,129,0.5);">
        <button type="button" class="solang-btn-icon" id="solang-quick-fix-unverified" style="display:flex;width:100%;justify-content:center;align-items:center;gap:5px;padding:5px 8px;font-weight:700;color:#ecfdf5;background:#059669;border-color:#34d399;" title="Fix unverified spans (text + timing) while keeping verified lines untouched">✨ Fix Unverified</button>
        <div id="solang-fix-unverified-sub" style="font-size:10px;color:#a7f3d0;text-align:center;">Keeps verified lines safe</div>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px;">
        <button type="button" class="solang-btn-icon" id="solang-quick-vocal-align" title="Run RX 9070 Whisper Vocal Align on this video">🎙 Vocal Align</button>
        <button type="button" class="solang-btn-icon" id="solang-quick-deep-retry" title="Start over: re-fetch lyrics and re-align from scratch">🔁 Deep Retry</button>
        <button type="button" class="solang-btn-icon" id="solang-quick-open-editor" title="Open Manual Editor at current playback time">✏️ Open in Editor (0:00)</button>
      </div>
      <div style="font-size:10px;font-weight:700;color:#fcd34d;letter-spacing:0.03em;text-transform:uppercase;">Timing &amp; Video</div>
      <div class="solang-flag-grid" id="solang-flag-grid-timing">
        <button type="button" class="solang-flag-chip" data-issue="wrong_timing">Timing / sync off</button>
        <button type="button" class="solang-flag-chip" data-issue="wrong_video">Wrong video / version</button>
      </div>
      <div style="font-size:10px;font-weight:700;color:#fcd34d;letter-spacing:0.03em;text-transform:uppercase;margin-top:2px;">Lyrics &amp; Translation</div>
      <div class="solang-flag-grid" id="solang-flag-grid">
        <button type="button" class="solang-flag-chip" data-issue="wrong_lyrics">Wrong lyrics</button>
        <button type="button" class="solang-flag-chip" data-issue="wrong_song">Wrong song / artist</button>
        <button type="button" class="solang-flag-chip" data-issue="wrong_title">Wrong title / show name</button>
        <button type="button" class="solang-flag-chip" data-issue="no_hangul">Romanized / no Hangul</button>
        <button type="button" class="solang-flag-chip" data-issue="wrong_translation">Bad / missing English</button>
        <button type="button" class="solang-flag-chip" data-issue="missing_verses">Missing verses</button>
      </div>
      <div style="font-size:10px;font-weight:700;color:#cbd5e1;margin-top:2px;">Where is it wrong?</div>
      <div class="solang-drawer-btn-group" id="solang-flag-scope-group" style="display:flex;gap:4px;flex-wrap:wrap;">
        <button type="button" class="solang-btn-icon solang-btn-active" data-scope="full">Whole song</button>
        <button type="button" class="solang-btn-icon" data-scope="before" id="solang-scope-before-btn">Fix before here (0:00)</button>
        <button type="button" class="solang-btn-icon" data-scope="from" id="solang-scope-from-btn">Good before / fix after (0:00)</button>
        <button type="button" class="solang-btn-icon" data-scope="range">Range</button>
      </div>
      <div id="solang-flag-range-row" style="display:none;align-items:center;gap:4px;font-size:10px;color:#cbd5e1;flex-wrap:wrap;">
        <span id="solang-flag-start-label" style="display:none;">After:</span>
        <input type="text" id="solang-flag-start" class="solang-flag-note" style="width:54px;padding:3px 5px;" placeholder="0:00" />
        <button type="button" class="solang-btn-icon" id="solang-flag-set-start" title="Use current video time as start">Now</button>
        <span id="solang-flag-range-arrow">→</span>
        <span id="solang-flag-end-label" style="display:none;">Before:</span>
        <input type="text" id="solang-flag-end" class="solang-flag-note" style="width:54px;padding:3px 5px;" placeholder="End" />
        <button type="button" class="solang-btn-icon" id="solang-flag-set-end" title="Use current video time as end">Now</button>
      </div>
      <div id="solang-flag-offset-row" style="display:none;align-items:center;gap:4px;font-size:10px;color:#cbd5e1;flex-wrap:wrap;">
        <span>Shift:</span>
        <button type="button" class="solang-btn-icon" data-tail-shift="-2">-2s</button>
        <button type="button" class="solang-btn-icon" data-tail-shift="-1">-1s</button>
        <button type="button" class="solang-btn-icon solang-btn-active" data-tail-shift="0">Auto</button>
        <button type="button" class="solang-btn-icon" data-tail-shift="1">+1s</button>
        <button type="button" class="solang-btn-icon" data-tail-shift="2">+2s</button>
      </div>
      <input type="text" id="solang-flag-note" class="solang-flag-note" maxlength="300" placeholder="Optional note (e.g. 'song is DUMB HOT! by izna', 'skit until 2:45')" />
      <div style="display:flex;justify-content:flex-end;gap:6px;">
        <button type="button" class="solang-btn-icon" id="solang-flag-cancel">Cancel</button>
        <button type="button" class="solang-btn-icon solang-btn-active" id="solang-flag-submit">Submit Flag</button>
      </div>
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

  let resizeObserver = null;
  let observedContainer = null;
  let fitResizeTimer = null;

  function ensureResizeObserver(container) {
    if (typeof ResizeObserver === 'undefined' || !container) return;
    if (observedContainer === container && resizeObserver) return;
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch (_) {}
    }
    observedContainer = container;
    resizeObserver = new ResizeObserver(() => {
      if (fitResizeTimer) clearTimeout(fitResizeTimer);
      fitResizeTimer = setTimeout(() => {
        fitResizeTimer = null;
        if (settings.autoFitText) fitOverlayLines();
      }, 60);
    });
    try { resizeObserver.observe(container); } catch (_) {}
  }

  function mountInPlayerHUD() {
    const container = getPlayerContainer();
    if (container) {
      if (overlay.parentElement !== container) {
        container.appendChild(overlay);
      }
      if (topBtn.parentElement !== container) {
        container.appendChild(topBtn);
      }
      ensureResizeObserver(container);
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
  const btnLock = overlay.querySelector('#solang-btn-lock');
  function updateLockButton() {
    if (!btnLock) return;
    const isLocked = Boolean(songData && songData.locked);
    btnLock.textContent = isLocked ? '🔒' : '🔓';
    btnLock.classList.toggle('solang-btn-active', isLocked);
    btnLock.title = isLocked
      ? 'Locked: sync & lyrics are protected (click to unlock)'
      : 'Lock sync & lyrics for this video';
  }

  if (btnLock) {
    btnLock.addEventListener('click', (e) => {
      e.stopPropagation();
      const vid = getVideoId() || currentVideoId;
      if (!vid || !songData) return;
      const nextLocked = !Boolean(songData.locked);
      const trackInfo = overlay.querySelector('#solang-track-info');
      btnLock.disabled = true;
      gmFetch(`${SERVER_URL}/api/companion/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId: vid, locked: nextLocked })
      }).then(async (res) => {
        if (res && res.ok) {
          songData.locked = nextLocked;
          updateLockButton();
          if (trackInfo) trackInfo.textContent = nextLocked ? 'Locked sync & lyrics' : 'Unlocked for edits';
        } else if (trackInfo) {
          trackInfo.textContent = 'Could not update lock';
        }
      }).catch(() => {
        if (trackInfo) trackInfo.textContent = 'Solang (:3000) not reachable';
      }).finally(() => {
        btnLock.disabled = false;
      });
    });
  }

  const openInEditorAtCurrentTime = () => {
    const vid = getVideoId() || currentVideoId;
    const trackInfo = overlay.querySelector('#solang-track-info');
    if (!vid) {
      if (trackInfo) trackInfo.textContent = 'No YouTube video detected yet';
      return;
    }
    const nowSec = Math.max(0, Math.floor(getVideo()?.currentTime || 0));
    const targetUrl = `${SERVER_URL}/?video=${encodeURIComponent(vid)}&tab=table&t=${nowSec}`;
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const btnManualEdit = overlay.querySelector('#solang-btn-manual-edit');
  if (btnManualEdit) {
    btnManualEdit.addEventListener('click', (e) => {
      e.stopPropagation();
      openInEditorAtCurrentTime();
    });
  }

  const quickFixUnverifiedBtn = overlay.querySelector('#solang-quick-fix-unverified');
  const verifiedBadgeEl = overlay.querySelector('#solang-verified-badge');
  const quickVocalAlignBtn = overlay.querySelector('#solang-quick-vocal-align');
  const quickDeepRetryBtn = overlay.querySelector('#solang-quick-deep-retry');
  const quickOpenEditorBtn = overlay.querySelector('#solang-quick-open-editor');
  let quickActionPending = false;
  const setQuickActionPending = (pending) => {
    quickActionPending = Boolean(pending);
    [quickFixUnverifiedBtn, quickVocalAlignBtn, quickDeepRetryBtn].forEach((btn) => {
      if (btn) btn.disabled = quickActionPending;
    });
  };
  const showQuickActionError = async (res, fallbackMsg, targetVid) => {
    const errData = res ? await res.json().catch(() => null) : null;
    if (targetVid && (getVideoId() || currentVideoId) !== targetVid) return;
    const trackInfo = overlay.querySelector('#solang-track-info');
    if (trackInfo) {
      trackInfo.textContent = errData && errData.error ? String(errData.error) : fallbackMsg;
    }
    activeJobStage = '';
    activeJobDetail = '';
    fetchStartedAt = 0;
    updateTopStatusLabel();
  };
  if (quickFixUnverifiedBtn) {
    quickFixUnverifiedBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (quickActionPending) return;
      const vid = getVideoId() || currentVideoId;
      if (!vid) return;
      setQuickActionPending(true);
      closeFlagDrawer();
      activeJobStage = 'aligning';
      activeJobDetail = 'Fixing unverified spans around verified lines...';
      fetchStartedAt = Date.now();
      updateTopStatusLabel();
      try {
        const res = await gmFetch(`${SERVER_URL}/api/companion/fix-unverified`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoId: vid, mode: 'auto', async: true }),
          timeout: 60000,
        });
        if (!res || !res.ok) {
          await showQuickActionError(res, 'Fix Unverified failed to start.', vid);
        }
      } catch (err) {
        if (err && err.name === 'TimeoutError') {
          const trackInfoEl = overlay.querySelector('#solang-track-info');
          if (trackInfoEl) trackInfoEl.textContent = 'Still running on server — waiting for status...';
        } else {
          await showQuickActionError(null, err && err.message ? String(err.message) : 'Fix Unverified request failed.', vid);
        }
      } finally {
        setQuickActionPending(false);
      }
    });
  }
  if (quickOpenEditorBtn) {
    quickOpenEditorBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openInEditorAtCurrentTime();
      closeFlagDrawer();
    });
  }
  if (quickVocalAlignBtn) {
    quickVocalAlignBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (quickActionPending) return;
      const vid = getVideoId() || currentVideoId;
      if (!vid) return;
      const trackInfo = overlay.querySelector('#solang-track-info');
      const scoped = buildCurrentScopePayload();
      if (scoped && scoped.error) {
        if (trackInfo) trackInfo.textContent = scoped.error;
        return;
      }
      const scopePayload = scoped && scoped.scope ? scoped.scope : undefined;
      setQuickActionPending(true);
      closeFlagDrawer();
      activeJobStage = 'aligning';
      activeJobDetail = scopePayload
        ? 'Starting scoped Whisper Vocal Align...'
        : 'Starting Whisper Vocal Align...';
      fetchStartedAt = Date.now();
      updateTopStatusLabel();
      try {
        const body = { videoId: vid, async: true };
        if (scopePayload) body.scope = scopePayload;
        const res = await gmFetch(`${SERVER_URL}/api/companion/vocal-align`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          timeout: 60000,
        });
        if (!res || !res.ok) {
          await showQuickActionError(res, 'Vocal Align failed to start.', vid);
        }
      } catch (err) {
        if (err && err.name === 'TimeoutError') {
          const trackInfoEl = overlay.querySelector('#solang-track-info');
          if (trackInfoEl) trackInfoEl.textContent = 'Still running on server — waiting for status...';
        } else {
          await showQuickActionError(null, err && err.message ? String(err.message) : 'Vocal Align request failed.', vid);
        }
      } finally {
        setQuickActionPending(false);
      }
    });
  }
  if (quickDeepRetryBtn) {
    quickDeepRetryBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (quickActionPending) return;
      const vid = getVideoId() || currentVideoId;
      if (!vid) return;
      setQuickActionPending(true);
      closeFlagDrawer();
      activeJobStage = 'generating';
      activeJobDetail = 'Deep Retry queued...';
      fetchStartedAt = Date.now();
      updateTopStatusLabel();
      try {
        const res = await gmFetch(`${SERVER_URL}/api/companion/review-action`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoId: vid, action: 'deep_retry' }),
          timeout: 60000,
        });
        if (!res || !res.ok) {
          await showQuickActionError(res, 'Deep Retry failed to start.', vid);
        }
      } catch (err) {
        if (err && err.name === 'TimeoutError') {
          const trackInfoEl = overlay.querySelector('#solang-track-info');
          if (trackInfoEl) trackInfoEl.textContent = 'Still running on server — waiting for status...';
        } else {
          await showQuickActionError(null, err && err.message ? String(err.message) : 'Deep Retry request failed.', vid);
        }
      } finally {
        setQuickActionPending(false);
      }
    });
  }

  const btnFlagWrong = overlay.querySelector('#solang-btn-flag-wrong');
  const flagDrawer = overlay.querySelector('#solang-flag-drawer');
  const flagNoteInput = overlay.querySelector('#solang-flag-note');
  const flagCancelBtn = overlay.querySelector('#solang-flag-cancel');
  const flagSubmitBtn = overlay.querySelector('#solang-flag-submit');
  const flagChips = overlay.querySelectorAll('.solang-flag-chip');
  const flagScopeBtns = overlay.querySelectorAll('[data-scope]');
  const flagScopeBeforeBtn = overlay.querySelector('#solang-scope-before-btn');
  const flagScopeFromBtn = overlay.querySelector('#solang-scope-from-btn');
  const flagRangeRow = overlay.querySelector('#solang-flag-range-row');
  const flagStartInput = overlay.querySelector('#solang-flag-start');
  const flagEndInput = overlay.querySelector('#solang-flag-end');
  const flagSetStartBtn = overlay.querySelector('#solang-flag-set-start');
  const flagSetEndBtn = overlay.querySelector('#solang-flag-set-end');
  const flagOffsetRow = overlay.querySelector('#solang-flag-offset-row');
  const flagTailShiftBtns = overlay.querySelectorAll('[data-tail-shift]');

  const formatFlagTime = (sec) => {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const parseFlagTime = (val) => {
    const raw = String(val || '').trim();
    if (!raw) return null;
    if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.max(0, Math.round(parseFloat(raw) * 10) / 10);
    const match = raw.match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/);
    if (!match) return null;
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const frac = match[3] ? parseFloat(`0.${match[3]}`) : 0;
    return Math.max(0, Math.round((mins * 60 + secs + frac) * 10) / 10);
  };

  const updateFlagScopeUI = () => {
    const nowSec = Math.max(0, Math.round((getVideo()?.currentTime || 0) * 10) / 10);
    const displayFrom = flagScopeStartSec !== null ? flagScopeStartSec : nowSec;
    const displayBefore = flagScopeEndSec !== null ? flagScopeEndSec : nowSec;
    if (flagScopeBeforeBtn) flagScopeBeforeBtn.textContent = `Fix before here (${formatFlagTime(displayBefore)})`;
    if (flagScopeFromBtn) flagScopeFromBtn.textContent = `Good before / fix after (${formatFlagTime(displayFrom)})`;
    if (quickOpenEditorBtn) quickOpenEditorBtn.textContent = `✏️ Open in Editor (${formatFlagTime(nowSec)})`;
    const totalLines = Array.isArray(songData && songData.lyrics) ? songData.lyrics.length : 0;
    const verifiedLines = totalLines > 0 ? songData.lyrics.filter((l) => Boolean(l && l.verified)).length : 0;
    const unverifiedLines = Math.max(0, totalLines - verifiedLines);
    const fixUnverifiedWrapEl = overlay.querySelector('#solang-fix-unverified-wrap');
    const fixUnverifiedSubEl = overlay.querySelector('#solang-fix-unverified-sub');
    if (verifiedBadgeEl) {
      if (verifiedLines > 0) {
        verifiedBadgeEl.textContent = `${verifiedLines} verified · ${unverifiedLines} to fix`;
        verifiedBadgeEl.style.display = 'inline-block';
      } else {
        verifiedBadgeEl.style.display = 'none';
      }
    }
    if (fixUnverifiedWrapEl) {
      fixUnverifiedWrapEl.style.display = verifiedLines > 0 && unverifiedLines > 0 ? 'flex' : 'none';
    }
    if (quickFixUnverifiedBtn) {
      quickFixUnverifiedBtn.textContent =
        unverifiedLines > 0 ? `✨ Fix Unverified (${unverifiedLines})` : '✨ Fix Unverified';
    }
    if (fixUnverifiedSubEl) {
      fixUnverifiedSubEl.textContent = `Keeps ${verifiedLines} verified (protected) safe · Auto mode`;
    }
    if (quickVocalAlignBtn) {
      quickVocalAlignBtn.textContent =
        flagScopeType === 'before'
          ? `🎙 Align Before (${formatFlagTime(displayBefore)})`
          : flagScopeType === 'from'
            ? `🎙 Align From (${formatFlagTime(displayFrom)})`
            : flagScopeType === 'range'
              ? '🎙 Align Range'
              : '🎙 Vocal Align';
    }
    flagScopeBtns.forEach((b) => b.classList.toggle('solang-btn-active', b.getAttribute('data-scope') === flagScopeType));
    if (flagRangeRow) flagRangeRow.style.display = flagScopeType === 'full' ? 'none' : 'flex';
    const flagStartLabel = overlay.querySelector('#solang-flag-start-label');
    const flagEndLabel = overlay.querySelector('#solang-flag-end-label');
    const flagRangeArrow = overlay.querySelector('#solang-flag-range-arrow');
    const showStart = flagScopeType === 'from' || flagScopeType === 'range';
    const showEnd = flagScopeType === 'before' || flagScopeType === 'range';
    if (flagStartLabel) flagStartLabel.style.display = flagScopeType === 'from' ? 'inline' : 'none';
    if (flagStartInput) flagStartInput.style.display = showStart ? '' : 'none';
    if (flagSetStartBtn) flagSetStartBtn.style.display = showStart ? '' : 'none';
    if (flagRangeArrow) flagRangeArrow.style.display = flagScopeType === 'range' ? 'inline' : 'none';
    if (flagEndLabel) flagEndLabel.style.display = flagScopeType === 'before' ? 'inline' : 'none';
    if (flagEndInput) flagEndInput.style.display = showEnd ? '' : 'none';
    if (flagSetEndBtn) flagSetEndBtn.style.display = showEnd ? '' : 'none';
    const showTailShift = flagScopeType !== 'full' && selectedFlagIssues.has('wrong_timing');
    if (flagOffsetRow) flagOffsetRow.style.display = showTailShift ? 'flex' : 'none';
    flagTailShiftBtns.forEach((b) => {
      const val = parseFloat(b.getAttribute('data-tail-shift') || '0');
      b.classList.toggle('solang-btn-active', val === flagOffsetDelta);
    });
  };

  function buildCurrentScopePayload() {
    const nowSec = Math.max(0, Math.round((getVideo()?.currentTime || 0) * 10) / 10);
    if (flagScopeType === 'before') {
      const raw = flagEndInput ? flagEndInput.value.trim() : '';
      const en = raw ? parseFlagTime(raw) : (flagScopeEndSec !== null ? flagScopeEndSec : nowSec);
      if (en === null) return { error: 'Enter a valid time (e.g. 1:23)' };
      return { scope: { type: 'range', endSec: en } };
    }
    if (flagScopeType === 'from') {
      const raw = flagStartInput ? flagStartInput.value.trim() : '';
      const s = raw ? parseFlagTime(raw) : (flagScopeStartSec !== null ? flagScopeStartSec : nowSec);
      if (s === null) return { error: 'Enter a valid time (e.g. 1:23)' };
      return { scope: { type: 'from', startSec: s } };
    }
    if (flagScopeType === 'range') {
      const s = flagStartInput ? parseFlagTime(flagStartInput.value) : flagScopeStartSec;
      const en = flagEndInput ? parseFlagTime(flagEndInput.value) : flagScopeEndSec;
      if (s === null && en === null) {
        return { error: 'Enter a start or end time for Range' };
      }
      if (s !== null && en !== null && en <= s) {
        return { error: 'Range end must be after start' };
      }
      return {
        scope: {
          type: 'range',
          ...(s !== null ? { startSec: s } : {}),
          ...(en !== null ? { endSec: en } : {}),
        },
      };
    }
    return { scope: undefined };
  }

  const resetFlagScope = () => {
    flagScopeType = 'full';
    flagScopeStartSec = null;
    flagScopeEndSec = null;
    flagOffsetDelta = 0;
    if (flagStartInput) flagStartInput.value = '';
    if (flagEndInput) flagEndInput.value = '';
    updateFlagScopeUI();
  };

  const closeFlagDrawer = () => {
    showFlagDrawer = false;
    if (flagDrawer) flagDrawer.classList.remove('solang-drawer-open');
    overlay.classList.toggle('solang-drawer-open', showSettingsDrawer || showFlagDrawer);
    if (btnFlagWrong) btnFlagWrong.classList.remove('solang-btn-active');
  };

  btnSettings.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!showSettingsDrawer && showFlagDrawer) closeFlagDrawer();
    showSettingsDrawer = !showSettingsDrawer;
    drawer.classList.toggle('solang-drawer-open', showSettingsDrawer);
    overlay.classList.toggle('solang-drawer-open', showSettingsDrawer || showFlagDrawer);
    btnSettings.classList.toggle('solang-btn-active', showSettingsDrawer);
  });

  if (btnFlagWrong && flagDrawer) {
    flagChips.forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = chip.getAttribute('data-issue');
        if (!key) return;
        if (selectedFlagIssues.has(key)) selectedFlagIssues.delete(key);
        else selectedFlagIssues.add(key);
        chip.classList.toggle('solang-btn-active', selectedFlagIssues.has(key));
        updateFlagScopeUI();
      });
    });

    flagScopeBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextScope = btn.getAttribute('data-scope') || 'full';
        const nowSec = Math.max(0, Math.round((getVideo()?.currentTime || 0) * 10) / 10);
        flagScopeType = nextScope;
        if (nextScope === 'before') {
          flagScopeStartSec = null;
          flagScopeEndSec = nowSec;
          if (flagEndInput) flagEndInput.value = formatFlagTime(nowSec);
        } else if (nextScope === 'from') {
          flagScopeStartSec = nowSec;
          flagScopeEndSec = null;
          if (flagStartInput) flagStartInput.value = formatFlagTime(nowSec);
        } else if (nextScope === 'range') {
          if (flagScopeStartSec === null) {
            flagScopeStartSec = nowSec;
            if (flagStartInput) flagStartInput.value = formatFlagTime(nowSec);
          }
        } else {
          flagScopeStartSec = null;
          flagScopeEndSec = null;
          flagOffsetDelta = 0;
        }
        updateFlagScopeUI();
      });
    });

    if (flagSetStartBtn && flagStartInput) {
      flagSetStartBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowSec = Math.max(0, Math.round((getVideo()?.currentTime || 0) * 10) / 10);
        flagScopeStartSec = nowSec;
        flagStartInput.value = formatFlagTime(nowSec);
      });
    }
    if (flagSetEndBtn && flagEndInput) {
      flagSetEndBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowSec = Math.max(0, Math.round((getVideo()?.currentTime || 0) * 10) / 10);
        flagScopeEndSec = nowSec;
        flagEndInput.value = formatFlagTime(nowSec);
      });
    }
    [flagStartInput, flagEndInput].forEach((inp) => {
      if (!inp) return;
      ['keydown', 'keyup', 'keypress', 'click'].forEach((evt) => {
        inp.addEventListener(evt, (e) => e.stopPropagation());
      });
      inp.addEventListener('input', () => {
        const parsed = parseFlagTime(inp.value);
        if (parsed === null) return;
        if (inp === flagStartInput) {
          flagScopeStartSec = parsed;
          if (flagScopeFromBtn) flagScopeFromBtn.textContent = `Good before / fix after (${formatFlagTime(parsed)})`;
        } else if (inp === flagEndInput) {
          flagScopeEndSec = parsed;
          if (flagScopeBeforeBtn) flagScopeBeforeBtn.textContent = `Fix before here (${formatFlagTime(parsed)})`;
        }
      });
    });

    flagTailShiftBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        flagOffsetDelta = parseFloat(btn.getAttribute('data-tail-shift') || '0') || 0;
        updateFlagScopeUI();
      });
    });

    if (flagNoteInput) {
      flagNoteInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && flagSubmitBtn) {
          e.preventDefault();
          flagSubmitBtn.click();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeFlagDrawer();
        }
      });
      ['keyup', 'keypress', 'click'].forEach((evt) => {
        flagNoteInput.addEventListener(evt, (e) => e.stopPropagation());
      });
    }

    if (flagCancelBtn) {
      flagCancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeFlagDrawer();
      });
    }

    btnFlagWrong.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!showFlagDrawer && showSettingsDrawer) {
        showSettingsDrawer = false;
        drawer.classList.remove('solang-drawer-open');
        btnSettings.classList.remove('solang-btn-active');
      }
      showFlagDrawer = !showFlagDrawer;
      if (showFlagDrawer) {
        const nowSec = Math.max(0, Math.round((getVideo()?.currentTime || 0) * 10) / 10);
        if (flagScopeType === 'full') {
          flagScopeStartSec = nowSec;
          flagScopeEndSec = nowSec;
        }
        updateFlagScopeUI();
      }
      flagDrawer.classList.toggle('solang-drawer-open', showFlagDrawer);
      overlay.classList.toggle('solang-drawer-open', showSettingsDrawer || showFlagDrawer);
      btnFlagWrong.classList.toggle('solang-btn-active', showFlagDrawer);
    });

    if (flagSubmitBtn) {
      flagSubmitBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const vid = getVideoId() || currentVideoId;
        if (!vid) return;
        const issues = Array.from(selectedFlagIssues);
        const note = flagNoteInput ? flagNoteInput.value.trim() : '';
        const trackInfo = overlay.querySelector('#solang-track-info');
        if (issues.length === 0 && !note) {
          if (trackInfo) trackInfo.textContent = 'Pick at least one issue or enter a note';
          return;
        }
        const scoped = buildCurrentScopePayload();
        if (scoped.error) {
          if (trackInfo) trackInfo.textContent = scoped.error;
          return;
        }
        const scopePayload = scoped.scope;
        const payload = { videoId: vid, issues, note };
        if (scopePayload) payload.scope = scopePayload;
        if (flagScopeType !== 'full' && flagOffsetDelta !== 0) payload.offsetDelta = flagOffsetDelta;
        flagSubmitBtn.disabled = true;
        btnFlagWrong.disabled = true;
        gmFetch(`${SERVER_URL}/api/companion/flag-wrong`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          timeout: 60000,
          body: JSON.stringify(payload)
        }).then(async (res) => {
          if (res && res.ok) {
            let resp = null;
            try { resp = await res.json(); } catch (_) {}
            selectedFlagIssues.clear();
            flagChips.forEach((c) => c.classList.remove('solang-btn-active'));
            if (flagNoteInput) flagNoteInput.value = '';
            resetFlagScope();
            closeFlagDrawer();
            btnFlagWrong.textContent = '✓';
            btnFlagWrong.classList.add('solang-btn-active');
            if (trackInfo) {
              if (resp && resp.autoFixMode === 'skipped_locked') {
                trackInfo.textContent = 'Flagged — locked (unlock 🔒 to fix)';
              } else if (resp && resp.autoFixMode === 'skipped_protected') {
                trackInfo.textContent = 'Flagged — protected from auto-fix';
              } else if (resp && resp.autoFixMode === 'unlink_reingest') {
                trackInfo.textContent = 'Flagged — unlinking wrong alternate';
              } else if (resp && resp.autoFixQueued) {
                trackInfo.textContent = `Flagged — queued (#${resp.queuePosition || '?'})`;
              } else if (resp && resp.autoFixStarted) {
                trackInfo.textContent =
                  resp.protectedCount > 0
                    ? `Flagged — fixing (${resp.protectedCount} lines protected)`
                    : 'Flagged — auto-fix started';
              } else {
                trackInfo.textContent =
                  resp && resp.protectedCount > 0
                    ? `Flagged (${resp.protectedCount} lines protected)`
                    : 'Flagged for review';
              }
            }
            setTimeout(() => {
              btnFlagWrong.textContent = '🚩';
              btnFlagWrong.classList.remove('solang-btn-active');
              btnFlagWrong.disabled = false;
              flagSubmitBtn.disabled = false;
            }, 2500);
          } else {
            let errMsg = '';
            try {
              const errBody = await res.json();
              if (errBody && errBody.error) errMsg = String(errBody.error);
            } catch (_) {}
            if (trackInfo) trackInfo.textContent = errMsg || 'Could not flag lyrics';
            btnFlagWrong.disabled = false;
            flagSubmitBtn.disabled = false;
          }
        }).catch((err) => {
          if (trackInfo) {
            trackInfo.textContent =
              err && err.name === 'TimeoutError'
                ? 'Flag sent — server still processing'
                : 'Solang (:3000) not reachable';
          }
          btnFlagWrong.disabled = false;
          flagSubmitBtn.disabled = false;
        });
      });
    }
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
    if (songData && songData.locked) {
      const trackInfo = overlay.querySelector('#solang-track-info');
      if (trackInfo) trackInfo.textContent = 'Video is locked — unlock (🔒) to nudge sync';
      return;
    }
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
    if (songData && songData.locked) {
      const trackInfo = overlay.querySelector('#solang-track-info');
      if (trackInfo) trackInfo.textContent = 'Video is locked — unlock (🔒) to reset sync';
      return;
    }
    settings.videoOffsets[vid] = 0.0;
    setStored('settings', settings);
    applySettings();
    updateLyrics(getVideo()?.currentTime || 0);
    persistOffsetToServer(vid, songData?.globalOffset || 0);
  });

  const OVERLAY_FONT_FAMILY_MAP = {
    system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", "Malgun Gothic", sans-serif',
    noto: '"Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
    pretendard: '"Pretendard", "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
    rounded: '"NanumSquareRound", "Jua", "Pretendard", "Noto Sans KR", "Malgun Gothic", ui-rounded, sans-serif',
    mono: '"D2Coding", "NanumGothicCoding", "JetBrains Mono", "Cascadia Mono", Consolas, monospace'
  };
  const OVERLAY_WEIGHT_MAP = { medium: '500', bold: '700', extrabold: '800' };

  function getLineStyleOverride(lineId) {
    const map = settings.lineStyles;
    if (!map || typeof map !== 'object') return null;
    const entry = map[lineId];
    return entry && typeof entry === 'object' ? entry : null;
  }

  function resolveContextLineText(line, lineId) {
    if (!line) return '';
    const override = getLineStyleOverride(lineId);
    const source = override && override.source ? override.source : 'auto';
    if (source === 'hangul') return line.hangul || line.text || '';
    if (source === 'roman') return line.romanization || line.hangul || line.text || '';
    if (source === 'english') return line.english || line.romanization || line.hangul || line.text || '';
    return settings.showHangul === false
      ? (line.english || line.romanization || line.hangul || line.text || '')
      : (line.hangul || line.text || '');
  }

  function clearFittedFontSizes() {
    const ids = ['#solang-prev-line', '#solang-hangul', '#solang-roman', '#solang-english', '#solang-next-line'];
    for (const sel of ids) {
      const el = overlay.querySelector(sel);
      if (!el) continue;
      delete el.dataset.solangFitActive;
      el.style.whiteSpace = '';
      if (el.dataset.solangBaseFontSize) {
        el.style.fontSize = el.dataset.solangBaseFontSize;
      }
    }
  }

  function applyLineStyleOverrides() {
    const lineSpecs = [
      { id: 'prev', sel: '#solang-prev-line' },
      { id: 'hangul', sel: '#solang-hangul' },
      { id: 'roman', sel: '#solang-roman' },
      { id: 'english', sel: '#solang-english' },
      { id: 'next', sel: '#solang-next-line' }
    ];
    for (const spec of lineSpecs) {
      const el = overlay.querySelector(spec.sel);
      if (!el) continue;
      const ov = getLineStyleOverride(spec.id);
      if (ov && typeof ov.scale === 'number' && Number.isFinite(ov.scale)) {
        const clamped = Math.max(50, Math.min(150, ov.scale)) / 100;
        const sizeExpr =
          spec.id === 'prev' || spec.id === 'next'
            ? `calc(12px * var(--solang-scale) * ${clamped})`
            : spec.id === 'roman'
              ? `calc(var(--solang-base-roman, 14px) * ${clamped})`
              : spec.id === 'english'
                ? `calc(var(--solang-base-english, 12px) * ${clamped})`
                : `calc(var(--solang-base-hangul, 22px) * ${clamped})`;
        // Reset inline fontSize briefly to measure base CSS size cleanly when needed
        el.style.fontSize = '';
        const computedPx = parseFloat(window.getComputedStyle(el).fontSize);
        const scaledPx = Number.isFinite(computedPx) && computedPx > 0 ? `${(computedPx * clamped).toFixed(2)}px` : sizeExpr;
        el.style.fontSize = scaledPx;
        el.dataset.solangBaseFontSize = scaledPx;
      } else {
        el.style.fontSize = '';
        delete el.dataset.solangBaseFontSize;
      }
      el.style.opacity = ov && typeof ov.opacity === 'number' && Number.isFinite(ov.opacity)
        ? String(Math.max(10, Math.min(100, ov.opacity)) / 100)
        : '';
      el.style.color = ov && typeof ov.color === 'string' && /^#[0-9a-f]{6}$/i.test(ov.color)
        ? ov.color
        : '';
      el.style.fontWeight = ov && ov.fontWeight && OVERLAY_WEIGHT_MAP[ov.fontWeight]
        ? OVERLAY_WEIGHT_MAP[ov.fontWeight]
        : '';
      el.style.fontStyle = ov && typeof ov.italic === 'boolean'
        ? (ov.italic ? 'italic' : 'normal')
        : '';
      el.style.textTransform = ov && (ov.transform === 'none' || ov.transform === 'uppercase' || ov.transform === 'lowercase')
        ? ov.transform
        : '';
      el.style.textAlign = ov && (ov.textAlign === 'left' || ov.textAlign === 'center' || ov.textAlign === 'right')
        ? ov.textAlign
        : '';
      el.style.letterSpacing = ov && typeof ov.letterSpacing === 'number' && Number.isFinite(ov.letterSpacing)
        ? `${Math.max(-0.05, Math.min(0.15, ov.letterSpacing))}em`
        : '';
      el.style.fontFamily = ov && ov.fontFamily && OVERLAY_FONT_FAMILY_MAP[ov.fontFamily]
        ? OVERLAY_FONT_FAMILY_MAP[ov.fontFamily]
        : '';
    }
  }

  function fitOverlayLines() {
    const ids = ['#solang-prev-line', '#solang-hangul', '#solang-roman', '#solang-english', '#solang-next-line'];
    if (!settings.autoFitText) {
      clearFittedFontSizes();
      return;
    }
    if (!overlay.isConnected || overlay.classList.contains('solang-hidden')) return;
    const stage = overlay.querySelector('.solang-lyrics-stage');
    if (!stage || stage.clientWidth <= 0) return;

    const minScale = Math.max(50, Math.min(90, Number(settings.autoFitMinScale ?? 65))) / 100;
    const isSingleLine = settings.maxLines === 'single';

    for (const sel of ids) {
      const el = overlay.querySelector(sel);
      if (!el || el.style.display === 'none' || !el.textContent) {
        if (el) el.style.whiteSpace = '';
        continue;
      }
      // Restore base size (with any per-line scale override) before measuring
      const baseOverride = el.dataset.solangBaseFontSize || '';
      el.style.fontSize = baseOverride;
      el.style.whiteSpace = 'nowrap';

      const basePx = parseFloat(window.getComputedStyle(el).fontSize);
      if (!Number.isFinite(basePx) || basePx <= 0 || el.clientWidth <= 0) {
        el.style.whiteSpace = '';
        continue;
      }
      if (el.scrollWidth <= el.clientWidth + 0.5) {
        continue;
      }

      // Binary search (5 iterations) between minScale and 1.0
      let lo = minScale;
      let hi = 1.0;
      let best = minScale;
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) / 2;
        el.style.fontSize = `${(basePx * mid).toFixed(2)}px`;
        if (el.scrollWidth <= el.clientWidth + 0.5) {
          best = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      el.style.fontSize = `${(basePx * best).toFixed(2)}px`;
      if (el.scrollWidth > el.clientWidth + 0.5 && !isSingleLine) {
        // Still overflowing at floor: fall back to wrapping cleanly when maxLines is auto
        el.style.whiteSpace = '';
      }
    }
  }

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

    const prevLineEl = overlay.querySelector('#solang-prev-line');
    if (prevLineEl) {
      prevLineEl.style.display = settings.showPrevLine ? 'block' : 'none';
      if (songData && activeLineIndex >= 0 && activeLineIndex < songData.lyrics.length) {
        const prevLine = songData.lyrics[activeLineIndex - 1];
        prevLineEl.textContent = resolveContextLineText(prevLine, 'prev');
      }
    }

    const nextLineEl = overlay.querySelector('#solang-next-line');
    if (nextLineEl) {
      nextLineEl.style.display = settings.showNextLine !== false ? 'block' : 'none';
      if (songData && activeLineIndex >= 0 && activeLineIndex < songData.lyrics.length) {
        const nextLine = songData.lyrics[activeLineIndex + 1];
        nextLineEl.textContent = resolveContextLineText(nextLine, 'next');
      }
    }

    const progressWrapEl = overlay.querySelector('.solang-line-progress-wrap');
    if (progressWrapEl) {
      progressWrapEl.style.display = settings.showProgressBar !== false ? 'block' : 'none';
      const pStyle = settings.progressStyle || 'glow';
      progressWrapEl.classList.toggle('solang-progress-solid', pStyle === 'solid');
      progressWrapEl.classList.toggle('solang-progress-gradient', pStyle === 'gradient');
      progressWrapEl.classList.toggle('solang-progress-minimal', pStyle === 'minimal');
    }

    // Apply Solang-managed appearance CSS variables
    const parseHexRgb = (hex, fallback = '8, 12, 24') => {
      const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
      if (!m) return fallback;
      const n = parseInt(m[1], 16);
      return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
    };
    const bgRgb = parseHexRgb(settings.bgColor || '#080c18', '8, 12, 24');
    const bgRgb2 = parseHexRgb(settings.bgColor2 || '#1e1b4b', '30, 27, 75');
    const borderRgb = parseHexRgb(settings.borderColor || '#ffffff', '255, 255, 255');
    const clampNum = (v, min, max, fb) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fb;
    };
    const bgAlpha = clampNum(settings.bgOpacity ?? 72, 0, 100, 72) / 100;
    const bgBlur = clampNum(settings.bgBlur ?? 0, 0, 20, 0);
    const borderWidth = Math.round(clampNum(settings.borderWidth ?? 1, 0, 4, 1));
    const borderAlpha = clampNum(settings.borderOpacity ?? 18, 0, 100, 18) / 100;
    const boxShadowAlpha = clampNum(settings.boxShadowOpacity ?? 75, 0, 100, 75) / 100;
    const bgStyle = settings.bgStyle === 'gradient' || settings.bgStyle === 'fade' ? settings.bgStyle : 'solid';
    const bgAngle = settings.bgGradientAngle === '135deg' || settings.bgGradientAngle === '90deg' ? settings.bgGradientAngle : '180deg';
    const bgPaint =
      bgStyle === 'gradient'
        ? `linear-gradient(${bgAngle}, rgba(${bgRgb}, ${bgAlpha}), rgba(${bgRgb2}, ${bgAlpha}))`
        : bgStyle === 'fade'
          ? `linear-gradient(90deg, rgba(${bgRgb}, 0) 0%, rgba(${bgRgb}, ${bgAlpha}) 18%, rgba(${bgRgb}, ${bgAlpha}) 82%, rgba(${bgRgb}, 0) 100%)`
          : `rgba(${bgRgb}, ${bgAlpha})`;
    const radiusPx = Math.max(0, Math.min(28, Number(settings.borderRadius ?? 16)));
    const padX = Math.max(8, Math.min(48, Number(settings.paddingX ?? 20)));
    const padY = Math.max(4, Math.min(24, Number(settings.paddingY ?? 8)));
    const letterSpacing = Math.max(-0.05, Math.min(0.15, Number(settings.letterSpacing ?? -0.01)));
    const lineHeight = Math.max(1.1, Math.min(1.8, Number(settings.lineHeight ?? 1.35)));
    const progressHeight = Math.max(1, Math.min(6, Number(settings.progressHeight ?? 2)));
    const progressWidth = Math.max(30, Math.min(100, Number(settings.progressWidth ?? 60)));
    const progressRadius = Math.max(0, Math.min(8, Number(settings.progressRadius ?? 8)));
    const marginV = Math.max(0, Math.min(180, Number(settings.verticalMargin ?? 36)));
    const fullscreenMarginV = Math.max(0, Math.min(180, Number(settings.fullscreenMargin ?? 56)));
    const textScale = Math.max(75, Math.min(150, Number(settings.textScale ?? 100))) / 100;
    const fullscreenScale = Math.max(75, Math.min(150, Number(settings.fullscreenScale ?? 100))) / 100;
    const romanScale = Math.max(70, Math.min(130, Number(settings.romanScale ?? 100))) / 100;
    const englishScale = Math.max(70, Math.min(130, Number(settings.englishScale ?? 100))) / 100;
    const englishOpacity = Math.max(40, Math.min(100, Number(settings.englishOpacity ?? 92))) / 100;
    const outlineWidth = Math.max(0.5, Math.min(4, Number(settings.outlineWidth ?? 1.5)));
    const shadowAlpha = Math.max(0, Math.min(100, Number(settings.shadowStrength ?? 90))) / 100;
    const lineGap = Math.max(0, Math.min(16, Number(settings.lineGap ?? 3)));
    const prevOpacity = Math.max(15, Math.min(90, Number(settings.prevLineOpacity ?? 45))) / 100;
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
      shadow: `0 2px 10px rgba(0, 0, 0, ${(shadowAlpha * 0.96).toFixed(2)}), 0 0 14px rgba(0, 0, 0, ${(shadowAlpha * 0.7).toFixed(2)})`,
      outline: `0 2px 6px rgba(0, 0, 0, ${(shadowAlpha * 0.9).toFixed(2)})`,
      glow: `0 2px 8px rgba(0, 0, 0, ${(shadowAlpha * 0.9).toFixed(2)}), 0 0 14px ${accent}`
    };

    overlay.style.setProperty('--solang-bg-rgb', bgRgb);
    overlay.style.setProperty('--solang-bg-paint', bgPaint);
    overlay.style.setProperty('--solang-bg-alpha', String(bgAlpha));
    overlay.style.setProperty('--solang-blur', `${bgBlur}px`);
    overlay.style.setProperty('--solang-border-rgb', borderRgb);
    overlay.style.setProperty('--solang-border-width', `${borderWidth}px`);
    overlay.style.setProperty('--solang-border-alpha', String(borderAlpha));
    overlay.style.setProperty('--solang-box-shadow-alpha', String(boxShadowAlpha));
    overlay.style.setProperty('--solang-radius', `${radiusPx}px`);
    overlay.style.setProperty('--solang-pad-x', `${padX}px`);
    overlay.style.setProperty('--solang-pad-y', `${padY}px`);
    overlay.style.setProperty('--solang-letter-spacing', `${letterSpacing}em`);
    overlay.style.setProperty('--solang-line-height', String(lineHeight));
    overlay.style.setProperty('--solang-english-transform', settings.englishTransform || 'none');
    overlay.style.setProperty('--solang-progress-height', `${progressHeight}px`);
    overlay.style.setProperty('--solang-progress-width', `${progressWidth}%`);
    overlay.style.setProperty('--solang-progress-radius', `${progressRadius}px`);
    overlay.style.setProperty('--solang-windowed-margin-v', `${marginV}px`);
    overlay.style.setProperty('--solang-fullscreen-margin-v', `${fullscreenMarginV}px`);
    overlay.style.setProperty('--solang-windowed-scale', String(textScale));
    overlay.style.setProperty('--solang-fullscreen-scale', String(fullscreenScale));
    overlay.style.setProperty('--solang-roman-scale', String(romanScale));
    overlay.style.setProperty('--solang-english-scale', String(englishScale));
    overlay.style.setProperty('--solang-english-opacity', String(englishOpacity));
    overlay.style.setProperty('--solang-font-family', fontFamilyMap[settings.fontFamily] || fontFamilyMap.system);
    overlay.style.setProperty('--solang-weight', weightMap[settings.fontWeight] || '800');
    overlay.style.setProperty('--solang-line-gap', `${lineGap}px`);
    overlay.style.setProperty('--solang-text-align', settings.textAlign || 'center');
    overlay.style.setProperty('--solang-max-width', maxWidthMap[settings.maxWidth] || maxWidthMap.normal);
    overlay.style.setProperty(
      '--solang-box-width',
      settings.boxSizing === 'fixed' ? 'var(--solang-max-width)' : 'auto'
    );
    overlay.style.setProperty('--solang-english-style', settings.englishItalic === false ? 'normal' : 'italic');
    overlay.style.setProperty('--solang-prev-opacity', String(prevOpacity));
    overlay.style.setProperty('--solang-next-opacity', String(nextOpacity));
    overlay.style.setProperty('--solang-hangul-color', settings.hangulColor || '#ffffff');
    overlay.style.setProperty('--solang-roman-color', settings.romanColor || '#38bdf8');
    overlay.style.setProperty('--solang-english-color', settings.englishColor || '#cbd5e1');
    overlay.style.setProperty('--solang-accent-color', accent);
    overlay.style.setProperty('--solang-edge-shadow', edgeMap[settings.edgeStyle] || edgeMap.shadow);
    overlay.style.setProperty('--solang-text-stroke', settings.edgeStyle === 'outline' ? `${outlineWidth}px rgba(0, 0, 0, 0.92)` : '0px transparent');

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
    overlay.classList.toggle('solang-drawer-open', showSettingsDrawer || showFlagDrawer);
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

    applyLineStyleOverrides();
    fitOverlayLines();
  }

  // 4. Fetch Lyrics from Solang Server via privileged gmFetch
  async function fetchLyrics(videoId, options = {}) {
    if (!videoId) return;
    const silent = Boolean(options && options.silent);
    if (isFetchingLyrics && inFlightVideoId === videoId) {
      pendingRefetchForVideo = videoId;
      return;
    }
    if (activeFetchController) {
      try { activeFetchController.abort(); } catch (_) {}
      activeFetchController = null;
    }
    const fetchController = typeof AbortController === 'function' ? new AbortController() : null;
    activeFetchController = fetchController;
    const myFetchId = ++inFlightFetchId;
    inFlightVideoId = videoId;
    const statusPill = overlay.querySelector('#solang-status-pill');
    const trackInfo = overlay.querySelector('#solang-track-info');
    const topDot = topBtn.querySelector('#solang-top-status-dot');

    try {
      if (!silent) {
        if (statusPill) {
          statusPill.className = 'solang-status-pill';
          statusPill.style.color = '#38bdf8';
          statusPill.style.border = '1px solid rgba(56, 189, 248, 0.4)';
          statusPill.textContent = 'Syncing...';
        }
        if (topDot) topDot.className = 'solang-top-status-dot syncing';
        if (trackInfo) trackInfo.textContent = 'Resolving lyrics & timing...';
      }
      isFetchingLyrics = true;
      fetchStartedAt = Date.now();
      updateTopStatusLabel();
      if (!silent) applySettings();
      const res = await gmFetch(
        `${SERVER_URL}/api/companion/lyrics?videoId=${encodeURIComponent(videoId)}`,
        fetchController ? { timeout: 120000, signal: fetchController.signal } : { timeout: 120000 }
      );
      if (currentVideoId !== videoId || myFetchId !== inFlightFetchId) return;
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (currentVideoId !== videoId || myFetchId !== inFlightFetchId) return;
        if (data && data.success && data.lyrics?.length) {
          songData = data;
          hasLyricsForVideo = true;
          noLyricsForVideo = '';
          currentVideoId = videoId;
          updateFlagScopeUI();
          if (typeof data.lyricsVersion === 'number') {
            lastLyricsVersion = data.lyricsVersion;
            attemptedLyricsVersion = data.lyricsVersion;
          }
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
          updateLockButton();
          applySettings();
          updateLyrics(getVideo()?.currentTime || 0);
          return;
        }
      }

      if (silent && hasLyricsForVideo) return;

      // No lyrics found — close the overlay without touching saved visibility preference
      songData = null;
      hasLyricsForVideo = false;
      updateFlagScopeUI();
      noLyricsForVideo = videoId;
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
      const prevLineEl = overlay.querySelector('#solang-prev-line');
      const hangul = overlay.querySelector('#solang-hangul');
      const roman = overlay.querySelector('#solang-roman');
      const english = overlay.querySelector('#solang-english');
      const nextLineEl = overlay.querySelector('#solang-next-line');
      const progress = overlay.querySelector('#solang-progress-fill');
      if (prevLineEl) prevLineEl.textContent = '';
      if (hangul) hangul.textContent = 'No synced lyrics found for this song';
      if (roman) roman.textContent = 'Check Solang Studio to import or generate timing';
      if (english) english.textContent = '';
      if (nextLineEl) nextLineEl.textContent = '';
      if (progress) progress.style.transform = 'scaleX(0)';
    } catch (e) {
      if (currentVideoId !== videoId || myFetchId !== inFlightFetchId) return;
      if (silent && hasLyricsForVideo) return;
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
    } finally {
      if (myFetchId === inFlightFetchId) {
        isFetchingLyrics = false;
        fetchStartedAt = 0;
        inFlightVideoId = '';
        activeFetchController = null;
        updateTopStatusLabel();
      }
      if (currentVideoId === videoId && pendingRefetchForVideo === videoId) {
        pendingRefetchForVideo = '';
        if (noLyricsForVideo !== videoId) {
          fetchLyrics(videoId, { silent: hasLyricsForVideo });
        }
      }
    }
  }

  function updateTopStatusLabel() {
    const progressToast = overlay.querySelector('#solang-progress-toast');
    if (progressToast) {
      if (activeJobDetail) {
        progressToast.textContent = activeJobDetail;
        progressToast.style.display = 'inline-flex';
      } else if (activeJobStage) {
        const stageText = activeJobStage === 'linking' ? 'Linking alternate video...' : activeJobStage === 'generating' ? 'Fetching & syncing lyrics...' : 'Aligning vocals...';
        progressToast.textContent = stageText;
        progressToast.style.display = 'inline-flex';
      } else {
        progressToast.style.display = 'none';
        progressToast.textContent = '';
      }
    }
    if (!topBtn) return;
    const labelEl = topBtn.querySelector('.solang-top-label');
    if (!labelEl) return;
    if (isFetchingLyrics || activeJobStage) {
      const stageMap = {
        linking: 'Linking',
        generating: 'Generating',
        aligning: 'Aligning'
      };
      const label = activeJobDetail && activeJobDetail.length <= 36 ? activeJobDetail : (stageMap[activeJobStage] || 'Syncing');
      const elapsed = fetchStartedAt ? Math.max(0, Math.floor((Date.now() - fetchStartedAt) / 1000)) : 0;
      labelEl.textContent = activeJobDetail && activeJobDetail.length <= 36 ? label : (elapsed > 0 ? `${label}… ${elapsed}s` : `${label}…`);
    } else {
      labelEl.textContent = 'Solang';
    }
  }

  function stopSmoothLoop() {
    if (smoothRafId) {
      cancelAnimationFrame(smoothRafId);
      smoothRafId = 0;
    }
  }

  function startSmoothLoop() {
    if (smoothRafId) return;
    const tick = () => {
      const video = getVideo();
      if (
        !video ||
        video.paused ||
        video.ended ||
        !songData ||
        !songData.lyrics?.length ||
        settings.progressSmooth === false ||
        document.hidden
      ) {
        smoothRafId = 0;
        return;
      }
      updateLyrics(video.currentTime);
      smoothRafId = requestAnimationFrame(tick);
    };
    smoothRafId = requestAnimationFrame(tick);
  }

  // 5. Update Lyrics in Real-Time
  function updateLyrics(videoTime) {
    if (!songData || !songData.lyrics || !songData.lyrics.length) return;

    const netOffset = (songData.globalOffset || 0) + Number(settings.globalDefaultOffset || 0) + getActiveOffset(currentVideoId);
    const effTime = Math.max(0, videoTime - netOffset);

    const prevLineEl = overlay.querySelector('#solang-prev-line');
    const hangulEl = overlay.querySelector('#solang-hangul');
    const romanEl = overlay.querySelector('#solang-roman');
    const englishEl = overlay.querySelector('#solang-english');
    const nextLineEl = overlay.querySelector('#solang-next-line');
    const progressFill = overlay.querySelector('#solang-progress-fill');

    const INTRO_LEAD_IN_SECONDS = 2.0;
    let foundIndex = -1;
    let waitState = null; // { mode: 'intro' | 'break', remainingSec: number }

    for (let i = 0; i < songData.lyrics.length; i++) {
      const line = songData.lyrics[i];
      if (effTime >= line.startTime && effTime <= line.endTime) {
        foundIndex = i;
        break;
      }
      if (effTime < line.startTime) {
        const untilNext = line.startTime - effTime;
        if (i === 0 && untilNext > INTRO_LEAD_IN_SECONDS) {
          // Intro: keep first line hidden until just before singing starts, showing a loaded/ready cue
          foundIndex = -1;
          waitState = { mode: 'intro', remainingSec: Math.ceil(untilNext) };
        } else if (i > 0 && effTime - songData.lyrics[i - 1].endTime < 3.0) {
          foundIndex = i - 1;
        } else if (i > 0 && untilNext > INTRO_LEAD_IN_SECONDS) {
          // Long instrumental break: wait until just before the next line starts
          foundIndex = -1;
          waitState = { mode: 'break', remainingSec: Math.ceil(untilNext) };
        } else {
          foundIndex = i;
        }
        break;
      }
    }

    if (foundIndex === -1 && !waitState && effTime >= songData.lyrics[songData.lyrics.length - 1].endTime) {
      foundIndex = songData.lyrics.length - 1;
    }

    if (waitState) {
      const waitKey = waitState.mode === 'intro' ? -2 : -3;
      const enteredWait = activeLineIndex !== waitKey;
      activeLineIndex = waitKey;
      const waitLabel = waitState.mode === 'intro' ? '♪ Lyrics ready' : '♪ Instrumental';
      const countdown = waitState.mode === 'intro'
        ? `Starting in ${waitState.remainingSec}s`
        : `Next line in ${waitState.remainingSec}s`;
      if (prevLineEl) prevLineEl.textContent = '';
      if (hangulEl) hangulEl.textContent = waitLabel;
      if (romanEl) romanEl.textContent = '';
      if (englishEl) englishEl.textContent = countdown;
      if (nextLineEl) nextLineEl.textContent = '';
      if (enteredWait) clearFittedFontSizes();
      // Keep the ready indicator visible during the intro even when hideWhenIdle is enabled
      const shouldHideIdle = waitState.mode === 'break' && Boolean(settings.hideWhenIdle);
      overlay.classList.toggle('solang-idle', shouldHideIdle);
      if (progressFill) progressFill.style.transform = 'scaleX(0)';
      return;
    }

    if (foundIndex !== -1 && foundIndex !== activeLineIndex) {
      activeLineIndex = foundIndex;
      const prevLine = songData.lyrics[activeLineIndex - 1];
      const curLine = songData.lyrics[activeLineIndex];
      const nextLine = songData.lyrics[activeLineIndex + 1];
      if (prevLineEl) prevLineEl.textContent = resolveContextLineText(prevLine, 'prev');
      if (hangulEl) hangulEl.textContent = curLine.hangul || curLine.text || '';
      if (romanEl) romanEl.textContent = curLine.romanization || '';
      if (englishEl) englishEl.textContent = curLine.english || '';
      if (nextLineEl) nextLineEl.textContent = resolveContextLineText(nextLine, 'next');
      fitOverlayLines();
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
        const ratio = Math.min(1, Math.max(0, elapsed / duration));
        progressFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
    } else {
      overlay.classList.toggle('solang-idle', Boolean(settings.hideWhenIdle));
      if (progressFill) progressFill.style.transform = 'scaleX(0)';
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
        clientVersion: SOLANG_CONFIG.version || '',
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
          if (data && Array.isArray(data.activeJobs)) {
            const curJob = vid ? data.activeJobs.find((j) => j && j.videoId === vid) : null;
            const wasActiveForVid = Boolean(vid && activeJobStage && lastActiveJobVideoId === vid);
            activeJobStage = curJob ? String(curJob.stage || '') : '';
            activeJobDetail = curJob && typeof curJob.detail === 'string' ? curJob.detail : '';
            lastActiveJobVideoId = curJob && vid ? vid : '';
            updateTopStatusLabel();
            // When a background intake/auto-fix job finishes for this video, immediately re-fetch lyrics
            // unless we already got a definitive 404/no-lyrics response for it (avoids tight retry loops).
            if (wasActiveForVid && !curJob && vid === currentVideoId && noLyricsForVideo !== vid) {
              if (isFetchingLyrics) {
                pendingRefetchForVideo = vid;
              } else {
                fetchLyrics(vid, { silent: hasLyricsForVideo });
              }
            }
          }
          // Level-triggered catch-up: never miss newly generated/updated lyrics even if SSE dropped
          // or a background job finished while another fetch was in flight.
          if (data && typeof data.lyricsVersion === 'number' && vid && vid === currentVideoId) {
            const missingLyrics = !hasLyricsForVideo && data.lyricsVersion !== attemptedLyricsVersion;
            const updatedLyrics = hasLyricsForVideo && lastLyricsVersion !== null && data.lyricsVersion > lastLyricsVersion;
            if (missingLyrics || updatedLyrics) {
              attemptedLyricsVersion = data.lyricsVersion;
              noLyricsForVideo = '';
              if (isFetchingLyrics) {
                pendingRefetchForVideo = vid;
              } else {
                fetchLyrics(vid, { silent: hasLyricsForVideo });
              }
            }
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
        } catch (parseErr) {
          syncOk = false;
          if (settings.devMode && typeof console !== 'undefined' && console.debug) {
            console.debug('[Solang] Sync response parse error:', parseErr);
          }
        }
      }
    }).catch((netErr) => {
      if (settings.devMode && typeof console !== 'undefined' && console.debug) {
        console.debug('[Solang] Sync network error:', netErr?.message || netErr);
      }
    }).finally(() => {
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
  let boundVideoListeners = null;
  function bindVideoEvents() {
    const video = getVideo();
    if (!video || video === boundVideo) return;
    if (boundVideo && boundVideoListeners) {
      boundVideo.removeEventListener('timeupdate', boundVideoListeners.onTimeUpdate);
      boundVideo.removeEventListener('seeking', boundVideoListeners.onSeek);
      boundVideo.removeEventListener('seeked', boundVideoListeners.onSeek);
      boundVideo.removeEventListener('play', boundVideoListeners.onPlay);
      boundVideo.removeEventListener('pause', boundVideoListeners.onPause);
      boundVideo.removeEventListener('ratechange', boundVideoListeners.onRateChange);
    }
    boundVideo = video;
    const onTimeUpdate = () => {
      updateLyrics(video.currentTime);
      if (!video.paused && settings.progressSmooth !== false) startSmoothLoop();
      const now = Date.now();
      if (now - lastSyncPostTime > 250) {
        lastSyncPostTime = now;
        sendSync(video);
      }
    };
    const onSeek = () => {
      updateLyrics(video.currentTime);
      sendSync(video, true);
    };
    const onPlay = () => {
      startSmoothLoop();
      sendSync(video, true);
    };
    const onPause = () => {
      stopSmoothLoop();
      sendSync(video, true);
    };
    const onRateChange = () => sendSync(video, true);
    boundVideoListeners = { onTimeUpdate, onSeek, onPlay, onPause, onRateChange };

    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('seeking', onSeek);
    video.addEventListener('seeked', onSeek);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ratechange', onRateChange);
  }

  function checkVideoChange() {
    mountInPlayerHUD();
    bindVideoEvents();

    const vid = getVideoId();
    if (!vid && currentVideoId) {
      if (activeFetchController) {
        try { activeFetchController.abort(); } catch (_) {}
        activeFetchController = null;
      }
      currentVideoId = '';
      songData = null;
      hasLyricsForVideo = false;
      isFetchingLyrics = false;
      activeLineIndex = -1;
      applySettings();
    } else if (vid && vid !== currentVideoId) {
      if (activeFetchController) {
        try { activeFetchController.abort(); } catch (_) {}
        activeFetchController = null;
      }
      currentVideoId = vid;
      songData = null;
      hasLyricsForVideo = false;
      isFetchingLyrics = false;
      lastLyricsVersion = null;
      attemptedLyricsVersion = null;
      noLyricsForVideo = '';
      activeLineIndex = -1;
      updateLockButton();
      selectedFlagIssues.clear();
      flagChips.forEach((c) => c.classList.remove('solang-btn-active'));
      if (flagNoteInput) flagNoteInput.value = '';
      if (showFlagDrawer) closeFlagDrawer();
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
  const videoCheckIntervalId = setInterval(() => {
    checkVideoChange();
    if (isFetchingLyrics || activeJobStage) updateTopStatusLabel();
  }, 500);
  const syncIntervalId = setInterval(() => sendSync(getVideo()), 400);

  // Progressive-enhancement SSE listener for instant settings, offset, and lock sync.
  // Browsers that block loopback EventSource from HTTPS YouTube gracefully keep the 400ms sync loop.
  let solangEventSource = null;
  let sseReconnectTimer = null;
  let sseReconnectDelayMs = 3000;
  let sseSawError = false;
  function connectCompanionEvents() {
    if (typeof EventSource === 'undefined' || solangEventSource) return;
    let openedOnce = false;
    try {
      const es = new EventSource(`${SERVER_URL}/api/companion/events`);
      solangEventSource = es;
      es.addEventListener('ready', () => {
        const wasReconnect = sseSawError || sseReconnectDelayMs > 3000;
        openedOnce = true;
        sseSawError = false;
        sseReconnectDelayMs = 3000;
        // If we reconnected after a blip/restart and this video still lacks lyrics, pull once immediately.
        const vid = currentVideoId || getVideoId();
        if (wasReconnect && vid && !hasLyricsForVideo && !isFetchingLyrics) {
          fetchLyrics(vid, { silent: false });
        }
      });
      es.addEventListener('settings', (evt) => {
        try {
          const next = JSON.parse(evt.data);
          if (!next || typeof next !== 'object') return;
          applyServerSettings(next);
          updateLyrics(getVideo()?.currentTime || 0);
        } catch (_) {}
      });
      es.addEventListener('offset', (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const vid = currentVideoId || getVideoId();
          if (payload && payload.videoId === vid) {
            const hasOffset = typeof payload.globalOffset === 'number' && Number.isFinite(payload.globalOffset);
            const hasIntro = typeof payload.introSkipTime === 'number' && Number.isFinite(payload.introSkipTime);
            if (hasOffset || hasIntro) {
              if (songData) {
                if (hasOffset) songData.globalOffset = payload.globalOffset;
                if (hasIntro) songData.introSkipTime = payload.introSkipTime;
              }
              if (hasOffset) {
                if (!settings.videoOffsets || typeof settings.videoOffsets !== 'object') settings.videoOffsets = {};
                settings.videoOffsets[vid] = 0;
                if (settings.savedOffsets && typeof settings.savedOffsets === 'object') {
                  delete settings.savedOffsets[vid];
                }
                setStored('settings', settings);
              }
              applySettings();
              updateLyrics(getVideo()?.currentTime || 0);
            }
          }
        } catch (_) {}
      });
      es.addEventListener('lyrics_ready', (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const vid = currentVideoId || getVideoId();
          if (payload && payload.videoId && payload.videoId === vid) {
            noLyricsForVideo = '';
            if (isFetchingLyrics) {
              pendingRefetchForVideo = vid;
            } else {
              fetchLyrics(vid, { silent: hasLyricsForVideo });
            }
          }
        } catch (_) {}
      });
      es.addEventListener('queue', (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const vid = currentVideoId || getVideoId();
          const jobs = Array.isArray(payload?.activeJobs) ? payload.activeJobs : [];
          const curJob = vid ? jobs.find((j) => j && j.videoId === vid) : null;
          activeJobStage = curJob ? String(curJob.stage || '') : '';
          activeJobDetail = curJob && typeof curJob.detail === 'string' ? curJob.detail : '';
          if (curJob && !fetchStartedAt) fetchStartedAt = Number(curJob.startedAt) || Date.now();
          if (!curJob && !isFetchingLyrics) fetchStartedAt = 0;
          updateTopStatusLabel();
        } catch (_) {}
      });
      es.addEventListener('lock', (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const vid = currentVideoId || getVideoId();
          if (payload && payload.videoId === vid && songData) {
            songData.locked = Boolean(payload.locked);
            updateLockButton();
          }
        } catch (_) {}
      });
      es.onerror = () => {
        sseSawError = true;
        if (!openedOnce) {
          try { es.close(); } catch (_) {}
          solangEventSource = null;
          if (!sseReconnectTimer) {
            const delay = sseReconnectDelayMs;
            sseReconnectDelayMs = Math.min(30000, sseReconnectDelayMs * 2);
            sseReconnectTimer = setTimeout(() => {
              sseReconnectTimer = null;
              connectCompanionEvents();
            }, delay);
          }
        }
      };
    } catch (_) {
      solangEventSource = null;
    }
  }
  window.addEventListener('beforeunload', () => {
    clearInterval(videoCheckIntervalId);
    clearInterval(syncIntervalId);
    if (activeFetchController) {
      try { activeFetchController.abort(); } catch (_) {}
      activeFetchController = null;
    }
    if (sseReconnectTimer) {
      clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
    }
    if (solangEventSource) {
      try { solangEventSource.close(); } catch (_) {}
      solangEventSource = null;
    }
  });

  // Initial attach
  mountInPlayerHUD();
  applySettings();
  checkVideoChange();
  sendSync(getVideo());
  connectCompanionEvents();
})();

