// ==UserScript==
// @name         YouTube Alchemy Ultra - v7.8 Modular-Unified Edition
// @namespace    http://tampermonkey.net/
// @version      8.4.0-gatkam
// @description  GatKam Next-gen YouTube Studio Suite with Unified Camera Engine, Viewfinder PTZ Physics, Autopilot, Live Telemetry Inspector, and Unclamped High-Speed Playback.
// @author       Solopass
// @updateURL    https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/gatkam.user.js
// @downloadURL  https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/gatkam.user.js
// @match        *://*.youtube.com/*
// @match        https://chatgpt.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addStyle
// @grant        GM_setClipboard
// @grant        GM_openInTab
// @grant        GM_xmlhttpRequest
// @connect      sponsor.ajay.app
// @connect      127.0.0.1
// @grant        unsafeWindow
// @run-at       document-start
// @noframes
// ==/UserScript==
(() => {

  // src/core/dom.ts
  var pWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis;
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null)
        continue;
      if (k === "class" && typeof v === "string") {
        node.className = v;
      } else if (k === "text" && typeof v === "string") {
        node.textContent = v;
      } else if (k === "style" && typeof v === "object") {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith("--")) {
            node.style.setProperty(sk, sv);
          } else {
            node.style[sk] = sv;
          }
        }
      } else if (k === "dataset" && typeof v === "object") {
        for (const [dk, dv] of Object.entries(v)) {
          node.dataset[dk] = dv;
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (typeof v === "boolean") {
        if (v)
          node.setAttribute(k, "");
        else
          node.removeAttribute(k);
      } else {
        node.setAttribute(k, String(v));
      }
    }
    for (const child of children) {
      if (child === null || child === undefined || child === false)
        continue;
      if (typeof child === "string") {
        node.appendChild(document.createTextNode ? document.createTextNode(child) : child);
      } else if (typeof Node !== "undefined" ? child instanceof Node : !!(child && (typeof child.nodeType === "number" || typeof child.appendChild === "function"))) {
        node.appendChild(child);
      }
    }
    return node;
  }
  function emptyElement(node) {
    if (!node)
      return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }
  function gmGet(key, defaultVal) {
    try {
      if (typeof GM_getValue === "function")
        return GM_getValue(key, defaultVal);
      const stored = localStorage.getItem(`__gatkam_${key}__`);
      return stored !== null ? JSON.parse(stored) : defaultVal;
    } catch (_) {
      return defaultVal;
    }
  }
  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(key, value);
        return;
      }
      localStorage.setItem(`__gatkam_${key}__`, JSON.stringify(value));
    } catch (_) {}
  }
  function isBackupKey(k) {
    if (k === "gatkam_flightrec_queue" || k.endsWith("_backup_pre_v2") || k.startsWith("gatkam_safety_") || k === "alchemy_pending_chatgpt_prompt")
      return false;
    return /^(gatkam_|vector|ch0chu9we_|alchemy_|yt_alchemy_)/.test(k);
  }
  function injectStyles(id, cssText) {
    let existing = document.getElementById(id);
    if (existing) {
      if (existing.textContent !== cssText)
        existing.textContent = cssText;
      return existing;
    }
    const style = el("style", { id, text: cssText });
    const target = document.head || document.documentElement;
    if (target) {
      target.appendChild(style);
    } else if (typeof document.addEventListener === "function") {
      const mount = () => {
        const t = document.head || document.documentElement;
        if (t && !style.isConnected)
          t.appendChild(style);
      };
      document.addEventListener("readystatechange", mount, { once: true });
      document.addEventListener("DOMContentLoaded", mount, { once: true });
    }
    return style;
  }
  function decodeHtml(html) {
    if (!html)
      return "";
    const entities = {
      "&amp;": "&",
      "&lt;": "<",
      "&gt;": ">",
      "&quot;": '"',
      "&#39;": "'",
      "&#x27;": "'",
      "&apos;": "'",
      "&nbsp;": " "
    };
    return html.replace(/&(?:amp|lt|gt|quot|#39|#x27|apos|nbsp);/g, (m) => entities[m] || m).replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 0 && cp <= 1114111 ? String.fromCodePoint(cp) : _;
    }).replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 0 && cp <= 1114111 ? String.fromCodePoint(cp) : _;
    });
  }

  // src/core/router.ts
  var cachedPlayer = null;
  var cachedVideo = null;
  var unwrapPlayer = (node) => {
    if (!node)
      return null;
    try {
      if (typeof node.setPlaybackRate === "function" || typeof node.getPlaybackQuality === "function") {
        return node;
      }
      if (node.wrappedJSObject && (typeof node.wrappedJSObject.setPlaybackRate === "function" || typeof node.wrappedJSObject.getPlaybackQuality === "function")) {
        return node.wrappedJSObject;
      }
      const pDoc = pWindow?.document;
      if (node.id && typeof pDoc?.getElementById === "function") {
        const pNode = pDoc.getElementById(node.id);
        if (pNode && (typeof pNode.setPlaybackRate === "function" || typeof pNode.getPlaybackQuality === "function")) {
          return pNode;
        }
      }
      if (typeof node.getPlayer === "function") {
        const inner = node.getPlayer();
        if (inner && (typeof inner.setPlaybackRate === "function" || typeof inner.getPlaybackQuality === "function")) {
          return inner;
        }
      }
    } catch (_) {}
    return node;
  };
  var getMainPlayer = () => {
    if (cachedPlayer && cachedPlayer.isConnected && (cachedPlayer.id === "movie_player" || cachedPlayer.id === "shorts-player")) {
      return unwrapPlayer(cachedPlayer);
    }
    const found = document.querySelector("#movie_player") || (typeof document.getElementById === "function" ? document.getElementById("movie_player") : null) || document.querySelector("ytd-shorts #shorts-player") || document.querySelector("ytd-player") || document.querySelector("video")?.parentElement || null;
    const player = unwrapPlayer(found);
    if (player && (player.id === "movie_player" || player.id === "shorts-player")) {
      cachedPlayer = player;
    }
    return player;
  };
  var getMainVideo = () => {
    if (cachedVideo && cachedVideo.isConnected && !cachedVideo.closest?.("#inline-preview-player, ytd-video-preview")) {
      if (cachedVideo.closest?.("#movie_player, ytd-player") || !document.querySelector("#movie_player video.html5-main-video, ytd-player video.html5-main-video")) {
        return cachedVideo;
      }
    }
    cachedVideo = document.querySelector("#movie_player video.html5-main-video") || document.querySelector("ytd-player video.html5-main-video") || document.querySelector("video.html5-main-video:not(#inline-preview-player video):not(ytd-video-preview video)") || document.querySelector("video:not(#inline-preview-player video):not(ytd-video-preview video)") || null;
    return cachedVideo;
  };
  var getPageType = () => {
    const win = typeof window !== "undefined" ? window : globalThis.window;
    const path = win && win.location ? win.location.pathname : "";
    if (path === "/watch")
      return "watch";
    if (path.startsWith("/shorts"))
      return "shorts";
    if (path === "/" || path.startsWith("/feed/trending") || path.startsWith("/feed/explore"))
      return "home";
    if (path.startsWith("/feed/subscriptions"))
      return "subs";
    if (path.startsWith("/@") || path.startsWith("/channel/") || path.startsWith("/c/") || path.startsWith("/user/"))
      return "channel";
    if (path === "/playlist")
      return "playlist";
    if (path.startsWith("/feed/history"))
      return "history";
    if (path === "/results")
      return "search";
    return "other";
  };
  var getUrlVideoId = () => {
    try {
      const win = typeof window !== "undefined" ? window : globalThis.window;
      if (!win || !win.location)
        return null;
      const search = win.location.search || "";
      const v = new URLSearchParams(search).get("v");
      if (v)
        return v;
      const path = win.location.pathname || "";
      const m = path.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
      return m ? m[1] : null;
    } catch (_) {
      return null;
    }
  };
  var isTyping = (e) => {
    const raw = e.composedPath ? e.composedPath()[0] : e.target;
    if (!raw)
      return false;
    const t = raw.nodeType === 1 ? raw : raw.parentElement;
    if (!t || !t.tagName)
      return false;
    const tag = t.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || t.isContentEditable)
      return true;
    return !!t.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], #search-form');
  };
  var isAdShowing = () => {
    const player = getMainPlayer();
    if (!player)
      return false;
    return !!player.classList?.contains?.("ad-showing") || !!player.classList?.contains?.("ad-interrupting") || !!player.querySelector?.(".ytp-ad-player-overlay");
  };
  var TIER_BADGE_RE = /\s*[☆⭐★✦]️?\s*(?:Mythic|Legendary|Epic|Rare|Uncommon|Creator)\s*$/u;
  function cleanChannelName(raw) {
    if (typeof raw !== "string")
      return null;
    const fromContainer = /\n/.test(raw);
    let s = raw.replace(/\s+/g, " ").trim();
    while (TIER_BADGE_RE.test(s))
      s = s.replace(TIER_BADGE_RE, "").trim();
    if (fromContainer && s.length % 2 === 1) {
      const half = (s.length - 1) / 2;
      if (s[half] === " " && s.slice(0, half) === s.slice(half + 1))
        s = s.slice(0, half);
    }
    return s || null;
  }
  var getChannelName = () => {
    for (const sel of ["ytd-watch-metadata #owner #channel-name a", "#owner ytd-channel-name a", "#owner #channel-name a"]) {
      const name = cleanChannelName(document.querySelector(sel)?.textContent);
      if (name)
        return name;
    }
    const fallback = document.querySelector("ytd-watch-metadata #owner #channel-name, #owner #channel-name, ytd-channel-name a, #channel-name a");
    return cleanChannelName(fallback?.textContent);
  };
  var getChannelId = (expectedVid) => {
    try {
      const vid = expectedVid ?? getUrlVideoId();
      const player = getMainPlayer();
      const details = player?.getPlayerResponse?.()?.videoDetails;
      const dataVid = details?.videoId || player?.getVideoData?.()?.video_id || null;
      if (details?.channelId && (!vid || !dataVid || dataVid === vid)) {
        const id = String(details.channelId);
        if (/^UC[\w-]{22}$/.test(id))
          return id;
      }
    } catch (_) {}
    if (typeof document !== "undefined") {
      for (const sel of ['ytd-watch-metadata #owner #channel-name a[href*="/channel/"]', '#owner ytd-channel-name a[href*="/channel/"]']) {
        const href = document.querySelector(sel)?.getAttribute?.("href") || "";
        const m = href.match(/\/channel\/(UC[\w-]{22})/);
        if (m)
          return m[1];
      }
    }
    return null;
  };
  var getForwardBufferRunway = (v = getMainVideo()) => {
    if (!v)
      return null;
    const ct = v.currentTime || 0;
    try {
      const b = v.buffered;
      if (!b)
        return null;
      for (let i = 0;i < b.length; i++) {
        const s = b.start(i);
        const e = b.end(i);
        if (s <= ct + 0.5 && e >= ct) {
          return +Math.max(0, e - ct).toFixed(1);
        }
      }
    } catch (_) {}
    return null;
  };
  var toastEl = null;
  var toastTimer = null;
  var showToast = (icon, text, durationMs = 2200) => {
    if (typeof document === "undefined")
      return;
    const host = document.fullscreenElement || document.body || document.documentElement;
    if (!host)
      return;
    if (!toastEl || !toastEl.isConnected || toastEl.parentElement !== host) {
      if (!toastEl) {
        toastEl = el("div", { id: "gatkam-toast" }, [
          el("span", { class: "gatkam-toast-icon" }),
          el("span", { class: "gatkam-toast-text" })
        ]);
      }
      host.appendChild(toastEl);
    }
    const iconSpan = toastEl.querySelector(".gatkam-toast-icon");
    const textSpan = toastEl.querySelector(".gatkam-toast-text");
    if (iconSpan)
      iconSpan.textContent = icon;
    if (textSpan)
      textSpan.textContent = text;
    try {
      const page = getPageType();
      const player = page === "watch" || page === "shorts" ? getMainPlayer() : null;
      const r = player?.getBoundingClientRect?.();
      const isPlayerVisible = !!(r && r.width > 200 && r.bottom > 160 && (typeof window !== "undefined" ? r.top < window.innerHeight - 100 : true));
      if (isPlayerVisible && r) {
        toastEl.style.left = `${Math.round(r.left + r.width / 2)}px`;
        toastEl.style.top = `${Math.round(Math.max(68, r.top + 24))}px`;
      } else {
        toastEl.style.left = "50%";
        toastEl.style.top = "72px";
      }
    } catch (_) {
      toastEl.style.left = "50%";
      toastEl.style.top = "72px";
    }
    toastEl.classList.remove("active");
    toastEl.offsetWidth;
    toastEl.classList.add("active");
    if (toastTimer)
      clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl?.classList.remove("active");
    }, durationMs);
  };
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("fullscreenchange", () => {
      if (toastEl) {
        const host = document.fullscreenElement || document.body || document.documentElement;
        if (host && toastEl.parentElement !== host)
          host.appendChild(toastEl);
      }
    });
  }
  var currentSessionId = 0;
  var currentVideoId = null;
  var lastHref = "";
  var navTimer = null;
  var navListeners = new Set;
  var forgetCurrentVideo = () => {
    currentVideoId = null;
  };
  var onNavigate = (fn) => {
    navListeners.add(fn);
    if (typeof window !== "undefined") {
      const page = getPageType();
      const vid = page === "watch" || page === "shorts" ? getUrlVideoId() : null;
      try {
        fn({ page, videoId: vid, sessionId: currentSessionId });
      } catch (_) {}
    }
    return () => navListeners.delete(fn);
  };
  var dispatchNavigation = () => {
    if (navTimer)
      clearTimeout(navTimer);
    navTimer = setTimeout(() => {
      lastHref = window.location.href;
      const page = getPageType();
      const vid = page === "watch" || page === "shorts" ? getUrlVideoId() : null;
      if (vid && vid !== currentVideoId) {
        currentVideoId = vid;
        cachedPlayer = null;
        cachedVideo = null;
        currentSessionId++;
        for (const fn of navListeners) {
          try {
            fn({ page, videoId: vid, sessionId: currentSessionId });
          } catch (_) {}
        }
      } else if (!vid && page !== "watch" && page !== "shorts") {
        if (currentVideoId !== null) {
          currentVideoId = null;
          currentSessionId++;
        }
        for (const fn of navListeners) {
          try {
            fn({ page, videoId: null, sessionId: currentSessionId });
          } catch (_) {}
        }
      }
    }, 60);
  };
  var initRouter = () => {
    if (typeof window === "undefined")
      return;
    window.addEventListener("yt-navigate-finish", dispatchNavigation, { passive: true });
    window.addEventListener("popstate", () => {
      currentVideoId = null;
      dispatchNavigation();
    }, { passive: true });
    setInterval(() => {
      if (window.location.href !== lastHref)
        dispatchNavigation();
    }, 500);
    dispatchNavigation();
  };

  // src/core/channel-migrate.ts
  var CHANNEL_KEYS_FLAG = "gatkam_channel_keys_v2";
  var BACKUP_SUFFIX = "_backup_pre_v2";
  var PLAIN_KEYS = [
    "vector_db_v63",
    "yt_alchemy_ultra_channel_db",
    "gatkam_channel_captions_db",
    "yt_alchemy_ultra_channel_captions_db",
    "gatkam_channel_volume_db",
    "yt_alchemy_channel_volume_db",
    "gatkam_channel_landscape_db",
    "vector_landscape_db_v63",
    "gatkam_channel_shorts_db",
    "vector_shorts_db_v63"
  ];
  var NESTED_KEYS = ["gatkam_audio_presets_v1", "gatkam_vector_presets", "vectorSmartVideoDB"];
  var RARITY_KEYS = ["gatkam_channel_rarity_db", "alchemy_channel_rarity_db"];
  var mergeRarity = (a, b, bWins) => {
    const out = {
      watchCount: (a?.watchCount || 0) + (b?.watchCount || 0),
      lastWatchedTs: Math.max(a?.lastWatchedTs || 0, b?.lastWatchedTs || 0),
      manualTier: (bWins ? b?.manualTier : a?.manualTier) || null
    };
    const channelId = (bWins ? b?.channelId : a?.channelId) || (bWins ? a?.channelId : b?.channelId);
    if (channelId)
      out.channelId = channelId;
    const watchedSec = (a?.watchedSec || 0) + (b?.watchedSec || 0);
    if (watchedSec > 0)
      out.watchedSec = watchedSec;
    const completedCount = (a?.completedCount || 0) + (b?.completedCount || 0);
    if (completedCount > 0)
      out.completedCount = completedCount;
    const lastOpenedTs = Math.max(a?.lastOpenedTs || 0, b?.lastOpenedTs || 0);
    if (lastOpenedTs > 0)
      out.lastOpenedTs = lastOpenedTs;
    return out;
  };
  function rekeyChannelMap(map, merge) {
    const out = {};
    const fromBadged = new Set;
    let changed = false;
    for (const [key, val] of Object.entries(map)) {
      const clean = cleanChannelName(key);
      if (!clean) {
        out[key] = val;
        continue;
      }
      const badged = clean !== key;
      if (badged)
        changed = true;
      if (!(clean in out)) {
        out[clean] = val;
        if (badged)
          fromBadged.add(clean);
      } else {
        const wins = badged || !fromBadged.has(clean);
        out[clean] = merge ? merge(out[clean], val, wins) : wins ? val : out[clean];
        if (wins && badged)
          fromBadged.add(clean);
      }
    }
    return { out, changed };
  }
  var parseObj = (raw) => {
    if (raw && typeof raw === "object")
      return raw;
    if (typeof raw !== "string")
      return null;
    try {
      const v = JSON.parse(raw);
      return v && typeof v === "object" ? v : null;
    } catch (_) {
      return null;
    }
  };
  function migrateChannelKeys(store) {
    const rewritten = [];
    const rewrite = (key, raw, next) => {
      if (store.get(key + BACKUP_SUFFIX) == null)
        store.set(key + BACKUP_SUFFIX, raw);
      store.set(key, typeof raw === "string" ? JSON.stringify(next) : next);
      rewritten.push(key);
    };
    for (const key of [...PLAIN_KEYS, ...RARITY_KEYS]) {
      const raw = store.get(key);
      const obj = parseObj(raw);
      if (!obj || Array.isArray(obj))
        continue;
      const { out, changed } = rekeyChannelMap(obj, RARITY_KEYS.includes(key) ? mergeRarity : undefined);
      if (changed)
        rewrite(key, raw, out);
    }
    for (const key of NESTED_KEYS) {
      const raw = store.get(key);
      const obj = parseObj(raw);
      if (!obj?.channels || typeof obj.channels !== "object")
        continue;
      const { out, changed } = rekeyChannelMap(obj.channels);
      if (changed)
        rewrite(key, raw, { ...obj, channels: out });
    }
    if (!store.get(CHANNEL_KEYS_FLAG))
      store.set(CHANNEL_KEYS_FLAG, true);
    return rewritten;
  }

  // src/core/channel-migrate-boot.ts
  try {
    const done = migrateChannelKeys({ get: (k) => gmGet(k, null), set: (k, v) => gmSet(k, v) });
    if (done.length)
      console.log("⚡ GatKam: cleaned channel names in", done.join(", "));
  } catch (_) {}

  // src/core/keybinds.ts
  var YOUTUBE_NATIVE_SHORTCUTS = [
    { key: "F", name: "Fullscreen" },
    { key: "K", name: "Play / Pause" },
    { key: "J", name: "Rewind 10 seconds" },
    { key: "L", name: "Fast-forward 10 seconds" },
    { key: "M", name: "Mute / Unmute" },
    { key: "C", name: "Subtitles / Closed Captions" },
    { key: "T", name: "Theater mode" },
    { key: "I", name: "Miniplayer" },
    { key: "Space", name: "Play / Pause" }
  ];
  var CORE_DEFAULT_KEYBINDS = [
    { id: "toggle_panel", title: "Open / Close Control Center", category: "General", defaultKey: "V", description: "Toggle the main GatKam control cockpit" },
    { id: "toggle_director", title: "Live Camera Director", category: "Camera", defaultKey: "Shift+G", description: "Engage flight-stick PTZ camera & viewfinder" },
    { id: "toggle_autopilot", title: "Camera Autopilot", category: "Camera", defaultKey: "Shift+A", description: "Auto-track performers using CPU optical saliency" },
    { id: "toggle_inspector", title: "Live Transform Inspector", category: "Camera", defaultKey: "O", description: "Real-time telemetry HUD and AI tracking reticle" },
    { id: "drop_keyframe", title: "Drop Keyframe", category: "Camera", defaultKey: "Enter", description: "Record a camera position keyframe in director" },
    { id: "toggle_mirror", title: "Dance Practice Mirror Mode", category: "Camera", defaultKey: "Alt+M", description: "Flips video horizontally for learning choreography" },
    { id: "speed_dec", title: "Speed Down (-0.25x)", category: "Playback", defaultKey: "[", description: "Step playback speed down by 0.25x" },
    { id: "speed_inc", title: "Speed Up (+0.25x)", category: "Playback", defaultKey: "]", description: "Step playback speed up by 0.25x" },
    { id: "speed_1_1", title: "Speed 1.1x Preset", category: "Playback", defaultKey: "\\", description: "Direct 1.10x playback speed preset" },
    { id: "speed_reset", title: "Speed Reset (1.0x)", category: "Playback", defaultKey: "Backspace", description: "Reset playback rate cleanly to 1.0x" },
    { id: "feed_hide_watched", title: "Toggle Hide Watched", category: "Feed", defaultKey: "H", description: "Hide already-watched videos from recommendations" },
    { id: "feed_fav_only", title: "Favorites Only", category: "Feed", defaultKey: "Shift+F", description: "Filter feed to starred/favorite channels only" },
    { id: "mark_lag", title: "Mark Lag Now", category: "Diagnostics", defaultKey: "Shift+D", description: "Save a lag report (last 60 s) to the local log" }
  ];
  var STORAGE_KEY = "gatkam_keybinds_v1";
  var LEGACY_STORAGE_KEY = "alchemy_custom_keybinds_v1";
  var customKeybinds = gmGet(STORAGE_KEY, null) || gmGet(LEGACY_STORAGE_KEY, {});
  var activeRebindingId = null;
  var registeredKeybinds = [...CORE_DEFAULT_KEYBINDS];
  var normalizeEventKey = (e) => {
    const parts = [];
    if (e.ctrlKey)
      parts.push("Ctrl");
    if (e.altKey)
      parts.push("Alt");
    if (e.shiftKey)
      parts.push("Shift");
    if (e.metaKey)
      parts.push("Meta");
    let key = e.key;
    if (key === " ")
      key = "Space";
    else if (key && key.length === 1)
      key = key.toUpperCase();
    if (!["Control", "Shift", "Alt", "Meta"].includes(key)) {
      parts.push(key);
    }
    return parts.join("+");
  };
  var getKeybind = (id) => {
    if (customKeybinds[id]?.key)
      return customKeybinds[id].key;
    const def = registeredKeybinds.find((k) => k.id === id);
    return def ? def.defaultKey : "";
  };
  var isKeybindEnabled = (id) => {
    if (customKeybinds[id] && typeof customKeybinds[id].enabled === "boolean") {
      return customKeybinds[id].enabled;
    }
    return true;
  };
  var setKeybind = (id, key, enabled = true) => {
    customKeybinds[id] = { key, enabled };
    gmSet(STORAGE_KEY, customKeybinds);
  };
  var toggleKeybind = (id) => {
    const curState = isKeybindEnabled(id);
    const curKey = getKeybind(id);
    setKeybind(id, curKey, !curState);
    return !curState;
  };
  var resetKeybind = (id) => {
    delete customKeybinds[id];
    gmSet(STORAGE_KEY, customKeybinds);
  };
  var matchesKeybind = (id, e) => {
    if (!isKeybindEnabled(id))
      return false;
    const boundKey = getKeybind(id);
    if (!boundKey)
      return false;
    return normalizeEventKey(e).toLowerCase() === boundKey.toLowerCase();
  };
  var detectKeyConflict = (id, keyStr) => {
    const upper = keyStr.toUpperCase();
    if (upper === "F") {
      return { blocked: true, message: 'Bare "F" is reserved for YouTube Fullscreen. Use Shift+F or another combo.' };
    }
    const nativeMatch = YOUTUBE_NATIVE_SHORTCUTS.find((n) => n.key.toUpperCase() === upper);
    if (nativeMatch) {
      return { blocked: false, message: `Overrides YouTube native ${nativeMatch.name} shortcut.` };
    }
    for (const item of registeredKeybinds) {
      if (item.id === id)
        continue;
      if (item.category === "Camera" && !cameraKeysActive())
        continue;
      if (isKeybindEnabled(item.id) && getKeybind(item.id).toUpperCase() === upper) {
        return { blocked: false, message: `Conflicts with "${item.title}".` };
      }
    }
    return null;
  };
  var cameraKeysActive = () => true;
  var setCameraKeysActiveCheck = (fn) => {
    cameraKeysActive = fn;
  };
  var getActiveRebindingId = () => activeRebindingId;

  // src/camera/physics.ts
  function clampPanToViewport(x, y, z, vW = 1920, vH = 1080) {
    if (z <= 1.001)
      return { x: 0, y: 0 };
    const maxPanX = vW * (z - 1) / (2 * z);
    const maxPanY = vH * (z - 1) / (2 * z);
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, x)),
      y: Math.max(-maxPanY, Math.min(maxPanY, y))
    };
  }
  function toCssPan(X, Y, video, size = null) {
    const vw = video?.videoWidth || 0;
    const vh = video?.videoHeight || 0;
    const cw = size ? size.w : video?.clientWidth || 0;
    const ch = size ? size.h : video?.clientHeight || 0;
    if (!vw || !vh || !cw || !ch)
      return { x: X, y: Y };
    const s = Math.min(cw / vw, ch / vh);
    return { x: X * s, y: Y * s };
  }
  function interpolateKeyframes(keyframes, t) {
    if (!keyframes.length)
      return { x: 0, y: 0, z: 1 };
    if (keyframes.length === 1 || t <= keyframes[0].t) {
      return { x: keyframes[0].x, y: keyframes[0].y, z: keyframes[0].z };
    }
    if (t >= keyframes[keyframes.length - 1].t) {
      const last = keyframes[keyframes.length - 1];
      return { x: last.x, y: last.y, z: last.z };
    }
    let i = 0;
    while (i < keyframes.length - 1 && keyframes[i + 1].t < t)
      i++;
    const k0 = keyframes[i];
    const k1 = keyframes[i + 1];
    const segDur = Math.max(0.001, k1.t - k0.t);
    const u = Math.max(0, Math.min(1, (t - k0.t) / segDur));
    const smoothU = u * u * (3 - 2 * u);
    return {
      x: k0.x + (k1.x - k0.x) * smoothU,
      y: k0.y + (k1.y - k0.y) * smoothU,
      z: k0.z + (k1.z - k0.z) * smoothU
    };
  }

  // src/camera/autopilot.ts
  var SW = 160;
  var SH = 90;
  var scanCanvas = null;
  var scanCtx = null;
  function getScanContext() {
    if (!scanCanvas) {
      scanCanvas = document.createElement("canvas");
      scanCanvas.width = SW;
      scanCanvas.height = SH;
      scanCtx = scanCanvas.getContext("2d", { willReadFrequently: true });
    }
    return scanCtx;
  }
  function analyzeFrame(data, sw = SW, sh = SH) {
    const colDensity = new Float32Array(sw);
    const yStart = Math.floor(sh * 0.15);
    const yEnd = Math.floor(sh * 0.92);
    for (let x = 4;x < sw - 4; x += 2) {
      let colVar = 0;
      let lastLum = 0;
      let skinCount = 0;
      for (let y = yStart;y < yEnd; y += 3) {
        const idx = (y * sw + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = (r * 299 + g * 587 + b * 114) / 1000;
        colVar += Math.abs(lum - lastLum);
        lastLum = lum;
        if (y < sh * 0.65) {
          if (r > 65 && g > 45 && b > 25 && r > g && r - g >= 8 && r - b >= 14 && Math.abs(r - g) < 95) {
            skinCount++;
          }
        }
      }
      colDensity[x] = colVar * (1 + Math.min(1.4, skinCount * 0.25));
    }
    let maxVal = 0;
    let bestX = sw / 2;
    for (let x = 4;x < sw - 4; x++) {
      if (colDensity[x] > maxVal) {
        maxVal = colDensity[x];
        bestX = x;
      }
    }
    let sumY = 0;
    let sumW = 0;
    let lastApexLum = 0;
    for (let y = yStart;y < yEnd; y += 2) {
      const idx = (y * sw + bestX) * 4;
      const lum = (data[idx] * 299 + data[idx + 1] * 587 + data[idx + 2] * 114) / 1000;
      const diff = Math.abs(lum - lastApexLum);
      lastApexLum = lum;
      sumY += y * diff;
      sumW += diff;
    }
    const dancerPxY = sumW > 0 ? Math.round(sumY / sumW) : Math.floor(sh * 0.5);
    const normCy = Math.max(0.2, Math.min(0.8, dancerPxY / sh));
    const headTargetY = Math.max(0.12, normCy - 0.22);
    return {
      cx: bestX / sw,
      cy: normCy,
      headY: headTargetY,
      confidence: Math.min(1, maxVal / 110)
    };
  }
  var videoReady = (v) => !!v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0;
  function grabSync(video) {
    const ctx = getScanContext();
    if (!ctx)
      return null;
    try {
      ctx.drawImage(video, 0, 0, SW, SH);
      return analyzeFrame(ctx.getImageData(0, 0, SW, SH).data);
    } catch (_) {
      return null;
    }
  }
  var grabInFlight = false;
  var latest = null;
  var generation = 0;
  function startAsyncGrab(video) {
    if (grabInFlight)
      return;
    grabInFlight = true;
    const gen = generation;
    let bitmap = null;
    createImageBitmap(video, { resizeWidth: SW, resizeHeight: SH, resizeQuality: "low" }).then((bmp) => {
      bitmap = bmp;
      if (gen !== generation)
        return;
      const ctx = getScanContext();
      if (!ctx)
        return;
      ctx.drawImage(bmp, 0, 0, SW, SH);
      latest = analyzeFrame(ctx.getImageData(0, 0, SW, SH).data);
    }).catch(() => {
      if (gen === generation)
        latest = null;
    }).finally(() => {
      try {
        bitmap?.close();
      } catch (_) {}
      grabInFlight = false;
    });
  }
  function estimateFastPose(video) {
    if (!videoReady(video))
      return null;
    if (typeof createImageBitmap !== "function")
      return grabSync(video);
    startAsyncGrab(video);
    return latest;
  }
  function resetFastPose() {
    generation++;
    latest = null;
  }

  // src/camera/inspector.ts
  var inspectorContainer = null;
  var reticleEl = null;
  var lastTelemetryRender = 0;
  function mountInspector() {
    const player = getMainPlayer();
    if (!player)
      return;
    if (!inspectorContainer || !inspectorContainer.isConnected) {
      reticleEl = el("div", { id: "gatkam-target-reticle" });
      inspectorContainer = el("div", { id: "gatkam-inspector-hud" }, [
        el("div", { class: "gatkam-grid-line h1" }),
        el("div", { class: "gatkam-grid-line h2" }),
        el("div", { class: "gatkam-grid-line v1" }),
        el("div", { class: "gatkam-grid-line v2" }),
        el("div", { class: "gatkam-eyeline-guide" }),
        reticleEl
      ]);
      player.appendChild(inspectorContainer);
    }
  }
  function renderTelemetryRow(container, state) {
    const poseStr = state.pose ? `${(state.pose.cx * 100).toFixed(0)},${(state.pose.cy * 100).toFixed(0)}` : "lock";
    const sig = `${state.engineMode}|${state.zoom.toFixed(2)}|${state.targetZoom.toFixed(2)}|${Math.round(state.panX)}|${Math.round(state.panY)}|${poseStr}|${state.cssTransform}`;
    if (container.dataset && container.dataset.gatkamSig === sig && container.childNodes.length > 0) {
      return;
    }
    if (container.dataset)
      container.dataset.gatkamSig = sig;
    const built = container.__gatkamParts;
    if (built && built.mode?.isConnected) {
      const isAuto = state.engineMode.includes("AUTO");
      const isOff = state.engineMode.includes("OFF");
      const c = isAuto ? "#00ff88" : isOff ? "#64748b" : "#38bdf8";
      built.mode.textContent = state.engineMode;
      built.mode.style.color = c;
      built.mode.style.borderColor = c;
      built.mode.style.background = isAuto ? "rgba(0, 255, 136, 0.12)" : isOff ? "rgba(100, 116, 139, 0.15)" : "rgba(56, 189, 248, 0.12)";
      built.zoom.textContent = `${state.zoom.toFixed(2)}×`;
      built.zoomTarget.textContent = `(${state.targetZoom.toFixed(2)}×)`;
      built.pan.textContent = `X:${Math.round(state.panX)} Y:${Math.round(state.panY)}`;
      built.track.textContent = state.pose ? `${(state.pose.cx * 100).toFixed(0)}%, ${(state.pose.cy * 100).toFixed(0)}%` : "Locking...";
      built.css.textContent = state.cssTransform || "none";
      built.css.title = state.cssTransform;
      return;
    }
    emptyElement(container);
    const badgeColor = state.engineMode.includes("AUTO") ? "#00ff88" : state.engineMode.includes("OFF") ? "#64748b" : "#38bdf8";
    const badgeBg = state.engineMode.includes("AUTO") ? "rgba(0, 255, 136, 0.12)" : state.engineMode.includes("OFF") ? "rgba(100, 116, 139, 0.15)" : "rgba(56, 189, 248, 0.12)";
    const modeBadge = el("span", {
      class: "gatkam-badge",
      style: { color: badgeColor, borderColor: badgeColor, background: badgeBg },
      text: state.engineMode
    });
    const zoomVal = el("strong", { text: `${state.zoom.toFixed(2)}×` });
    const zoomTarget = el("span", { style: { color: "#64748b", fontSize: "10px", marginLeft: "3px" }, text: `(${state.targetZoom.toFixed(2)}×)` });
    const zoomCol = el("span", { class: "gatkam-telemetry-col" }, [
      el("span", { class: "gatkam-telemetry-lbl", text: "ZOOM " }),
      zoomVal,
      zoomTarget
    ]);
    const panVal = el("strong", { text: `X:${Math.round(state.panX)} Y:${Math.round(state.panY)}` });
    const panCol = el("span", { class: "gatkam-telemetry-col" }, [
      el("span", { class: "gatkam-telemetry-lbl", text: "PAN " }),
      panVal
    ]);
    const trackVal = el("strong", { text: state.pose ? `${(state.pose.cx * 100).toFixed(0)}%, ${(state.pose.cy * 100).toFixed(0)}%` : "Locking..." });
    const targetCol = el("span", { class: "gatkam-telemetry-col" }, [
      el("span", { class: "gatkam-telemetry-lbl", text: "TRACK " }),
      trackVal
    ]);
    const cssCol = el("span", {
      class: "gatkam-telemetry-css-badge",
      title: state.cssTransform,
      text: state.cssTransform || "none"
    });
    container.appendChild(modeBadge);
    container.appendChild(zoomCol);
    container.appendChild(panCol);
    container.appendChild(targetCol);
    container.appendChild(cssCol);
    container.__gatkamParts = { mode: modeBadge, zoom: zoomVal, zoomTarget, pan: panVal, track: trackVal, css: cssCol };
  }
  var telemetryEls = [];
  function getTelemetryEls(_now) {
    const stale = telemetryEls.some((e) => e.isConnected !== true);
    if (stale || !telemetryEls.length) {
      const found = [];
      const collect = (doc) => {
        try {
          doc?.querySelectorAll?.("#gatkam-menu-telemetry, .gatkam-menu-telemetry").forEach((e) => found.push(e));
        } catch (_) {}
      };
      if (typeof document !== "undefined")
        collect(document);
      try {
        const pWin = window?.__gatkamPopoutWindow;
        if (pWin && !pWin.closed)
          collect(pWin.document);
      } catch (_) {}
      telemetryEls = Array.from(new Set(found));
    }
    return telemetryEls;
  }
  function updateInspector(state) {
    const now = performance.now();
    if (now - lastTelemetryRender >= 100) {
      lastTelemetryRender = now;
      for (const row of getTelemetryEls(now))
        renderTelemetryRow(row, state);
    }
    if (!state.visible) {
      if (inspectorContainer && inspectorContainer.style.display !== "none") {
        inspectorContainer.style.display = "none";
      }
      return;
    }
    mountInspector();
    if (!inspectorContainer)
      return;
    inspectorContainer.style.display = "block";
    if (reticleEl && state.pose && state.pose.confidence > 0.15) {
      reticleEl.style.display = "block";
      reticleEl.style.left = `${(state.pose.cx * 100).toFixed(1)}%`;
      reticleEl.style.top = `${(state.pose.cy * 100).toFixed(1)}%`;
    } else if (reticleEl) {
      reticleEl.style.display = "none";
    }
  }

  // src/camera/gamepad.ts
  var PAD = { A: 0, B: 1, X: 2, Y: 3, VIEW: 8, START: 9 };
  var clampDz = (v) => Math.max(0.05, Math.min(0.3, Number.isFinite(v) ? v : 0.12));
  var enabled = gmGet("gatkam_gamepad_enabled", true) !== false;
  var deadzone = clampDz(Number(gmGet("gatkam_gamepad_deadzone", 0.12)));
  var isGamepadEnabled = () => enabled;
  var getGamepadDeadzone = () => deadzone;
  function setGamepadDeadzone(v) {
    deadzone = clampDz(v);
    gmSet("gatkam_gamepad_deadzone", deadzone);
  }
  function applyDeadzone(v, dz = deadzone) {
    if (!Number.isFinite(v))
      return 0;
    const a = Math.abs(v);
    if (a < dz)
      return 0;
    return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
  }
  var stickCurve = (v) => Math.sign(v) * v * v;
  function readPadFrame(pad, prevButtons, dz = deadzone) {
    const buttons = Array.from(pad?.buttons || [], (b) => !!b?.pressed);
    const pressed = [];
    if (prevButtons)
      buttons.forEach((down, i) => {
        if (down && !prevButtons[i])
          pressed.push(i);
      });
    const axes = Array.from(pad?.axes || [], (a) => Number(a) || 0);
    const trig = (i) => {
      const v = Number(pad?.buttons?.[i]?.value) || 0;
      return v > 0.1 ? v : 0;
    };
    return {
      panX: stickCurve(applyDeadzone(axes[0] || 0, dz)),
      panY: stickCurve(applyDeadzone(axes[1] || 0, dz)),
      zoom: -stickCurve(applyDeadzone(axes[3] || 0, dz)) + trig(7) - trig(6),
      pressed,
      buttons
    };
  }
  function getConnectedPad() {
    try {
      if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function")
        return null;
      for (const g of Array.from(navigator.getGamepads() || [])) {
        if (g && g.connected)
          return g;
      }
    } catch (_) {}
    return null;
  }
  var padConnected = false;
  var prevButtons = null;
  var lastPadIndex = null;
  var listenersOn = false;
  var standbyTimer = null;
  var onStandbyStart = null;
  var isDirectorActive = () => false;
  var resetPadState = () => {
    prevButtons = null;
    lastPadIndex = null;
  };
  function pollGamepad(dt, actions) {
    if (!enabled || !padConnected)
      return false;
    try {
      const pad = getConnectedPad();
      if (!pad) {
        padConnected = false;
        resetPadState();
        return false;
      }
      if (pad.index !== lastPadIndex) {
        lastPadIndex = pad.index;
        prevButtons = Array.from(pad.buttons || [], (b) => !!b?.pressed);
        return false;
      }
      const frame = readPadFrame(pad, prevButtons, deadzone);
      prevButtons = frame.buttons;
      for (const i of frame.pressed)
        actions.button(i);
      const moved = frame.panX !== 0 || frame.panY !== 0 || frame.zoom !== 0;
      if (moved)
        actions.move(frame, dt);
      return moved;
    } catch (_) {
      return false;
    }
  }
  function standbyTick() {
    try {
      const pad = getConnectedPad();
      if (!pad) {
        padConnected = false;
        resetPadState();
        syncGamepadStandby();
        return;
      }
      if (pad.index !== lastPadIndex) {
        lastPadIndex = pad.index;
        prevButtons = Array.from(pad.buttons || [], (b) => !!b?.pressed);
        return;
      }
      const frame = readPadFrame(pad, prevButtons, deadzone);
      prevButtons = frame.buttons;
      if (frame.pressed.includes(PAD.START) && onStandbyStart)
        onStandbyStart();
    } catch (_) {}
  }
  function syncGamepadStandby() {
    const want = enabled && listenersOn && padConnected && !isDirectorActive() && !(typeof document !== "undefined" && document.hidden);
    if (want && !standbyTimer) {
      standbyTimer = setInterval(standbyTick, 100);
    } else if (!want && standbyTimer) {
      clearInterval(standbyTimer);
      standbyTimer = null;
    }
  }
  var onConnect = () => {
    padConnected = true;
    resetPadState();
    syncGamepadStandby();
  };
  var onDisconnect = () => {
    padConnected = !!getConnectedPad();
    resetPadState();
    syncGamepadStandby();
  };
  var onVisibility = () => syncGamepadStandby();
  function initGamepadStandby(onStart, directorActive) {
    onStandbyStart = onStart;
    isDirectorActive = directorActive;
    if (!enabled || listenersOn || typeof window === "undefined" || typeof window.addEventListener !== "function")
      return;
    listenersOn = true;
    window.addEventListener("gamepadconnected", onConnect);
    window.addEventListener("gamepaddisconnected", onDisconnect);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    padConnected = !!getConnectedPad();
    syncGamepadStandby();
  }
  function stopGamepad() {
    if (standbyTimer) {
      clearInterval(standbyTimer);
      standbyTimer = null;
    }
    if (listenersOn && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("gamepadconnected", onConnect);
      window.removeEventListener("gamepaddisconnected", onDisconnect);
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    }
    listenersOn = false;
    padConnected = false;
    resetPadState();
  }
  function setGamepadEnabled(on) {
    enabled = !!on;
    gmSet("gatkam_gamepad_enabled", enabled);
    if (!enabled)
      stopGamepad();
  }
  function getConnectedPadName() {
    const pad = getConnectedPad();
    return pad ? String(pad.id || "Controller") : null;
  }

  // src/camera/director.ts
  var PRESETS_STORAGE_KEY = "ch0chu9we_director_presets_v1";
  var S = {
    active: false,
    autoPilot: false,
    inspector: false,
    isRecording: false,
    mirror: gmGet("gatkam_fancam_mirror", null) ?? gmGet("alchemy_fancam_mirror", false),
    zoom: 1,
    targetZoom: 1,
    baseZoom: 1.85,
    panX: 0,
    panY: 0,
    targetPanX: 0,
    targetPanY: 0,
    keyframes: []
  };
  var lastAutopilotTick = 0;
  var lastPose = null;
  var keysPressed = new Set;
  var animFrameId = null;
  var lastAppliedTransform = "";
  var manualOverrideUntil = 0;
  var lastLoopTs = 0;
  var eventsInitialized = false;
  var cameraEnabled = gmGet("gatkam_camera_enabled", true) !== false;
  var isCameraEnabled = () => cameraEnabled;
  function setCameraEnabled(on) {
    cameraEnabled = !!on;
    gmSet("gatkam_camera_enabled", cameraEnabled);
    if (!cameraEnabled) {
      if (S.active)
        setDirectorMode(false);
      const video = getMainVideo();
      if (video && S.mirror && video.style?.transform === "scaleX(-1)") {
        video.style.removeProperty("transform");
        video.style.removeProperty("transform-origin");
      }
      document.documentElement?.classList?.remove("gatkam-mirror-active");
      keysPressed.clear();
      stopGamepad();
      showToast("\uD83C\uDFAC", "Camera features OFF");
    } else {
      initDirectorEvents();
      loadKeyframesForVideo(getUrlVideoId());
      const video = getMainVideo();
      if (video && S.mirror && !S.active) {
        video.style.transform = "scaleX(-1)";
        video.style.transformOrigin = "center center";
        document.documentElement?.classList?.add("gatkam-mirror-active");
      }
      armGamepad();
      showToast("\uD83C\uDFAC", "Camera features ON");
    }
  }
  function armGamepad() {
    if (!cameraEnabled || !isGamepadEnabled())
      return;
    initGamepadStandby(() => setDirectorMode(!S.active), () => S.active);
  }
  function setDirectorGamepadEnabled(on) {
    setGamepadEnabled(on);
    if (on)
      armGamepad();
  }
  function loadKeyframesForVideo(videoId) {
    if (!videoId) {
      S.keyframes = [];
      return;
    }
    const allPresets = gmGet(PRESETS_STORAGE_KEY, {}) || {};
    S.keyframes = Array.isArray(allPresets[videoId]) ? [...allPresets[videoId]] : [];
  }
  function saveKeyframesForVideo(videoId) {
    if (!videoId)
      return;
    const allPresets = gmGet(PRESETS_STORAGE_KEY, {}) || {};
    allPresets[videoId] = S.keyframes;
    gmSet(PRESETS_STORAGE_KEY, allPresets);
  }
  function clearKeyframes() {
    S.keyframes = [];
    const vid = getUrlVideoId();
    if (vid) {
      const allPresets = gmGet(PRESETS_STORAGE_KEY, {}) || {};
      delete allPresets[vid];
      gmSet(PRESETS_STORAGE_KEY, allPresets);
    }
    showToast("\uD83D\uDDD1️", "Keyframes cleared");
  }
  function setDirectorMode(active) {
    if (S.active === active)
      return;
    if (active && !cameraEnabled)
      return;
    S.active = active;
    const root = document.documentElement;
    if (active) {
      root.classList.add("gatkam-director-active");
      S.targetZoom = S.baseZoom;
      showToast("\uD83C\uDFAC", "GatKam Director: ON");
      startCameraLoop();
    } else {
      root.classList.remove("gatkam-director-active");
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      keysPressed.clear();
      lastAppliedTransform = "";
      stopVideoSizeTracking();
      resetFastPose();
      S.autoPilot = false;
      S.inspector = false;
      S.isRecording = false;
      showToast("\uD83C\uDFAC", "GatKam Director: OFF");
      const video = getMainVideo();
      if (video) {
        if (S.mirror) {
          video.style.transform = "scaleX(-1)";
          video.style.transformOrigin = "center center";
        } else {
          if (typeof video.style.removeProperty === "function") {
            video.style.removeProperty("transform");
            video.style.removeProperty("transform-origin");
            video.style.removeProperty("will-change");
          } else {
            video.style.transform = "";
            video.style.transformOrigin = "";
            video.style.willChange = "";
          }
        }
      }
      updateInspector({ ...getInspectorTelemetry(), visible: false });
    }
    try {
      document.dispatchEvent(new CustomEvent("gatkam-director-changed", { detail: { active } }));
    } catch (_) {}
    syncGamepadStandby();
  }
  function undoLastKeyframe() {
    if (!S.keyframes.length)
      return;
    const kf = S.keyframes.pop();
    saveKeyframesForVideo(getUrlVideoId());
    showToast("↩️", `Removed keyframe at ${kf?.t}s (${S.keyframes.length} left)`);
  }
  function recenterCamera() {
    S.targetPanX = 0;
    S.targetPanY = 0;
    S.targetZoom = S.baseZoom;
    manualOverrideUntil = performance.now() + 1500;
    showToast("\uD83C\uDFAF", "Camera re-centred");
  }
  function onPadButton(i) {
    if (i === PAD.A)
      dropKeyframe();
    else if (i === PAD.B)
      undoLastKeyframe();
    else if (i === PAD.X)
      toggleAutopilot();
    else if (i === PAD.Y)
      recenterCamera();
    else if (i === PAD.VIEW)
      toggleInspector();
    else if (i === PAD.START)
      setDirectorMode(false);
  }
  function toggleMirrorMode() {
    if (!cameraEnabled)
      return;
    S.mirror = !S.mirror;
    gmSet("gatkam_fancam_mirror", S.mirror);
    const root = document.documentElement;
    root.classList.toggle("gatkam-mirror-active", S.mirror);
    const video = getMainVideo();
    if (!S.active && video) {
      if (S.mirror) {
        video.style.transform = "scaleX(-1)";
        video.style.transformOrigin = "center center";
      } else {
        video.style.removeProperty("transform");
        video.style.removeProperty("transform-origin");
      }
    }
    showToast("\uD83E\uDE9E", S.mirror ? "Mirror Mode: ON" : "Mirror Mode: OFF");
  }
  function toggleAutopilot() {
    if (!cameraEnabled)
      return;
    if (!S.active)
      setDirectorMode(true);
    S.autoPilot = !S.autoPilot;
    showToast("\uD83E\uDD16", S.autoPilot ? "Autopilot: ENGAGED" : "Autopilot: STANDBY");
  }
  function toggleInspector() {
    if (!cameraEnabled)
      return;
    if (!S.active)
      setDirectorMode(true);
    S.inspector = !S.inspector;
    showToast("\uD83D\uDD0D", S.inspector ? "Live Inspector: ON" : "Live Inspector: OFF");
  }
  function dropKeyframe() {
    if (!cameraEnabled)
      return;
    const video = getMainVideo();
    if (!video)
      return;
    const t = video.currentTime;
    const kf = {
      t: Math.round(t * 100) / 100,
      x: Math.round(S.panX),
      y: Math.round(S.panY),
      z: Math.round(S.zoom * 100) / 100
    };
    S.keyframes.push(kf);
    S.keyframes.sort((a, b) => a.t - b.t);
    saveKeyframesForVideo(getUrlVideoId());
    showToast("\uD83D\uDCCD", `Keyframe dropped at ${kf.t}s (${S.keyframes.length} total)`);
  }
  function getInspectorTelemetry() {
    const isReplaying = S.keyframes.length >= 2 && !S.isRecording && performance.now() > manualOverrideUntil;
    const mode = !S.active ? "OFF" : isReplaying ? "\uD83C\uDFAC KEYFRAME REPLAY" : S.autoPilot ? "\uD83E\uDD16 AUTOPILOT" : S.isRecording ? "\uD83D\uDD34 REC" : "\uD83C\uDFAE MANUAL";
    return {
      visible: S.inspector,
      zoom: S.zoom,
      targetZoom: S.targetZoom,
      panX: S.panX,
      panY: S.panY,
      targetPanX: S.targetPanX,
      targetPanY: S.targetPanY,
      cssTransform: lastAppliedTransform,
      engineMode: mode,
      pose: lastPose
    };
  }
  var SPRING_TAU = 0.1026;
  var PAN_SNAP_PX = 0.05;
  var ZOOM_SNAP = 0.0005;
  var springFactor = (dt) => 1 - Math.exp(-Math.max(0, dt) / SPRING_TAU);
  function springStep(cur, target, k, snap) {
    const next = cur + (target - cur) * k;
    return Math.abs(target - next) < snap ? target : next;
  }
  function buildTransform(zoom, x, y, mirror) {
    return `${mirror ? "scaleX(-1) " : ""}scale(${zoom.toFixed(4)}) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  }
  var displaySize = null;
  var sizeObserver = null;
  var sizedVideo = null;
  function trackVideoSize(video) {
    if (video === sizedVideo)
      return;
    stopVideoSizeTracking();
    sizedVideo = video;
    displaySize = { w: video.clientWidth || 0, h: video.clientHeight || 0 };
    if (typeof ResizeObserver !== "undefined") {
      sizeObserver = new ResizeObserver((entries) => {
        const r = entries[entries.length - 1]?.contentRect;
        if (r)
          displaySize = { w: r.width, h: r.height };
      });
      sizeObserver.observe(video);
    }
  }
  function stopVideoSizeTracking() {
    try {
      sizeObserver?.disconnect();
    } catch (_) {}
    sizeObserver = null;
    sizedVideo = null;
    displaySize = null;
  }
  function startCameraLoop() {
    if (animFrameId)
      cancelAnimationFrame(animFrameId);
    lastLoopTs = 0;
    const cameraLoop = () => {
      if (!S.active || !cameraEnabled)
        return;
      const now = performance.now();
      const video = getMainVideo();
      const vW = video?.videoWidth || 1920;
      const vH = video?.videoHeight || 1080;
      let keyframeActive = false;
      if (S.keyframes.length >= 2 && !S.isRecording && now > manualOverrideUntil && video && !video.paused) {
        const kf = interpolateKeyframes(S.keyframes, video.currentTime);
        S.targetPanX = kf.x;
        S.targetPanY = kf.y;
        S.targetZoom = kf.z;
        keyframeActive = true;
      }
      if (!keyframeActive && S.autoPilot && video && !video.paused && now - lastAutopilotTick >= 200) {
        lastAutopilotTick = now;
        const pose = estimateFastPose(video);
        if (pose && pose.confidence > 0.15) {
          lastPose = pose;
          const normOffsetX = pose.cx - 0.5;
          const normOffsetY = pose.headY - 0.33;
          S.targetPanX = -normOffsetX * (vW * 0.5);
          S.targetPanY = -normOffsetY * (vH * 0.4);
        }
      }
      const dt = lastLoopTs ? Math.min(1 / 30, Math.max(0, (now - lastLoopTs) / 1000)) : 1 / 60;
      lastLoopTs = now;
      let manualInput = false;
      const moveSpeed = 16 * (1.85 / Math.max(1, S.zoom));
      const keyStep = moveSpeed * 60 * dt;
      if (keysPressed.has("KeyA") || keysPressed.has("ArrowLeft")) {
        S.targetPanX += keyStep;
        manualInput = true;
      }
      if (keysPressed.has("KeyD") || keysPressed.has("ArrowRight")) {
        S.targetPanX -= keyStep;
        manualInput = true;
      }
      if (keysPressed.has("KeyW") || keysPressed.has("ArrowUp")) {
        S.targetPanY += keyStep;
        manualInput = true;
      }
      if (keysPressed.has("KeyS") || keysPressed.has("ArrowDown")) {
        S.targetPanY -= keyStep;
        manualInput = true;
      }
      const padMoved = pollGamepad(dt, {
        move: (f, sec) => {
          const panPerSec = moveSpeed * 60;
          S.targetPanX -= f.panX * panPerSec * sec;
          S.targetPanY -= f.panY * panPerSec * sec;
          if (f.zoom)
            S.targetZoom = Math.max(1, Math.min(4, S.targetZoom + f.zoom * 1.5 * sec));
        },
        button: onPadButton
      });
      if (padMoved)
        manualInput = true;
      if (!S.active || !cameraEnabled)
        return;
      if (manualInput) {
        manualOverrideUntil = now + 1500;
        if (S.autoPilot) {
          S.autoPilot = false;
          showToast("\uD83C\uDFAE", "Manual Takeover: Autopilot Standby");
        }
      }
      const clamped = clampPanToViewport(S.targetPanX, S.targetPanY, S.targetZoom, vW, vH);
      S.targetPanX = clamped.x;
      S.targetPanY = clamped.y;
      const k = springFactor(dt);
      S.panX = springStep(S.panX, S.targetPanX, k, PAN_SNAP_PX);
      S.panY = springStep(S.panY, S.targetPanY, k, PAN_SNAP_PX);
      S.zoom = springStep(S.zoom, S.targetZoom, k, ZOOM_SNAP);
      if (video) {
        trackVideoSize(video);
        const css = toCssPan(S.panX, S.panY, video, displaySize);
        const transformStr = buildTransform(S.zoom, css.x, css.y, S.mirror);
        if (transformStr !== lastAppliedTransform) {
          video.style.transform = transformStr;
          video.style.transformOrigin = "center center";
          video.style.willChange = "transform";
          lastAppliedTransform = transformStr;
        }
      }
      updateInspector(getInspectorTelemetry());
      animFrameId = requestAnimationFrame(cameraLoop);
    };
    animFrameId = requestAnimationFrame(cameraLoop);
  }
  function initDirectorEvents() {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function" || !cameraEnabled || eventsInitialized)
      return;
    eventsInitialized = true;
    onNavigate(({ videoId }) => {
      if (!cameraEnabled)
        return;
      loadKeyframesForVideo(videoId);
    });
    loadKeyframesForVideo(getUrlVideoId());
    armGamepad();
    window.addEventListener("wheel", (e) => {
      if (!cameraEnabled || !S.active)
        return;
      const player = getMainPlayer();
      if (!player)
        return;
      const target = e.target;
      if (!player.contains(target) && !target?.closest?.("#movie_player"))
        return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      S.targetZoom = Math.max(1, Math.min(4, Math.round((S.targetZoom + delta) * 100) / 100));
      manualOverrideUntil = performance.now() + 1500;
    }, { passive: false });
    window.addEventListener("keydown", (e) => {
      if (!cameraEnabled)
        return;
      const isMenuInteracting = e.target?.closest?.("#gatkam-menu, #gatkam-inplayer-hud, .gatkam-panel") || document.querySelector("#gatkam-menu.gatkam-menu-open");
      if (isTyping(e) || isMenuInteracting || getActiveRebindingId())
        return;
      const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea")
        return;
      if (matchesKeybind("toggle_director", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat)
          setDirectorMode(!S.active);
        return;
      }
      if (matchesKeybind("toggle_mirror", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat)
          toggleMirrorMode();
        return;
      }
      if (!S.active)
        return;
      if (matchesKeybind("toggle_autopilot", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat)
          toggleAutopilot();
        return;
      }
      if (matchesKeybind("toggle_inspector", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat)
          toggleInspector();
        return;
      }
      if (matchesKeybind("drop_keyframe", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat)
          dropKeyframe();
        return;
      }
      if (e.code === "KeyQ" || e.key === "-" || e.key === "_") {
        e.preventDefault();
        e.stopImmediatePropagation();
        S.targetZoom = Math.max(1, Math.min(4, Math.round((S.targetZoom - 0.1) * 100) / 100));
        manualOverrideUntil = performance.now() + 1500;
        return;
      }
      if (e.code === "KeyE" || e.key === "=" || e.key === "+") {
        e.preventDefault();
        e.stopImmediatePropagation();
        S.targetZoom = Math.max(1, Math.min(4, Math.round((S.targetZoom + 0.1) * 100) / 100));
        manualOverrideUntil = performance.now() + 1500;
        return;
      }
      if (!e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"].includes(e.code)) {
        keysPressed.add(e.code);
        e.preventDefault();
      }
    }, true);
    window.addEventListener("keyup", (e) => {
      keysPressed.delete(e.code);
    }, true);
    window.addEventListener("blur", () => {
      keysPressed.clear();
    });
  }

  // src/core/storedb.ts
  function readStored(spec, current) {
    const raw = gmGet(spec.key, null) ?? (spec.legacyKey ? gmGet(spec.legacyKey, null) : null);
    if (raw == null)
      return current;
    let db;
    try {
      db = JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw));
    } catch (_) {
      return current;
    }
    if (!db || typeof db !== "object" || Array.isArray(db))
      return current;
    return spec.shape ? spec.shape(db) : db;
  }
  function updateStored(spec, current, change) {
    const db = readStored(spec, current);
    change(db);
    gmSet(spec.key, db);
    if (spec.mirror) {
      try {
        localStorage.setItem(spec.key, JSON.stringify(db));
      } catch (_) {}
    }
    return db;
  }
  function clearMap(db) {
    for (const k of Object.keys(db))
      delete db[k];
  }

  // src/playback/speed.ts
  var CHANNEL_DB_KEY = "vector_db_v63";
  var LEGACY_CHANNEL_DB_KEY = "yt_alchemy_ultra_channel_db";
  var channelDB = gmGet(CHANNEL_DB_KEY, null) || gmGet(LEGACY_CHANNEL_DB_KEY, {});
  var getSpeedDB = () => channelDB;
  var SPEED_STORE = { key: CHANNEL_DB_KEY, legacyKey: LEGACY_CHANNEL_DB_KEY };
  var targetRate = 1;
  var lastNonDefaultRate = 3;
  var resetUnsaved = gmGet("gatkam_reset_unsaved", null) ?? gmGet("alchemy_reset_unsaved", true);
  var preservePitch = gmGet("gatkam_preserve_pitch", null) ?? gmGet("alchemy_preserve_pitch", true);
  var speedButtonsEnabled = gmGet("gatkam_speed_buttons", null) ?? gmGet("alchemy_speed_buttons", true);
  var ourRateWriteUntil = 0;
  var runwayHoldUntil = 0;
  var lastPlayerApiKey = "";
  var pendingRateVid = null;
  var pendingRateVal = null;
  var wasAdShowing = false;
  var getTargetRate = () => targetRate;
  function isPreservePitchEnabled() {
    return !!preservePitch;
  }
  function setPreservePitch(enabled) {
    preservePitch = enabled;
    gmSet("gatkam_preserve_pitch", enabled);
    const v = getMainVideo();
    if (v)
      writeVideoRate(v, targetRate);
    showToast("\uD83C\uDFB5", `Voice Pitch Preservation: ${enabled ? "ON" : "OFF"}`);
  }
  function isSpeedButtonsEnabled() {
    return !!speedButtonsEnabled;
  }
  function setSpeedButtons(enabled) {
    speedButtonsEnabled = enabled;
    gmSet("gatkam_speed_buttons", enabled);
    if (enabled) {
      injectSpeedButtons();
    } else {
      document.getElementById("gatkam-speed-buttons")?.remove();
    }
    showToast("⚡", `Under-Video Speed Bar: ${enabled ? "ON" : "OFF"}`);
  }
  var ALL_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 4, 4.5, 5, 5.5, 6, 6.5, 7];
  function enhancePlayerApi(player) {
    if (!player || player.__gatkam_enhanced__)
      return;
    player.__gatkam_enhanced__ = true;
    try {
      const origGetRates = player.getAvailablePlaybackRates;
      if (typeof origGetRates === "function") {
        player.getAvailablePlaybackRates = function() {
          try {
            const base = origGetRates.call(this) || [];
            const set = new Set([...base, ...ALL_RATES]);
            return Array.from(set).sort((a, b) => a - b);
          } catch (_) {
            return ALL_RATES;
          }
        };
      }
      const origGetRate = player.getPlaybackRate;
      if (typeof origGetRate === "function") {
        player.getPlaybackRate = function() {
          return targetRate || 1;
        };
      }
    } catch (_) {}
  }
  function writeVideoRate(v, rate) {
    if (!v || isAdShowing())
      return;
    ourRateWriteUntil = Math.max(ourRateWriteUntil, performance.now() + 200);
    try {
      const shouldPreserve = preservePitch;
      if ("preservesPitch" in v && v.preservesPitch !== shouldPreserve)
        v.preservesPitch = shouldPreserve;
      if ("webkitPreservesPitch" in v && v.webkitPreservesPitch !== shouldPreserve)
        v.webkitPreservesPitch = shouldPreserve;
      if ("mozPreservesPitch" in v && v.mozPreservesPitch !== shouldPreserve)
        v.mozPreservesPitch = shouldPreserve;
    } catch (_) {}
    try {
      if (Math.abs(v.playbackRate - rate) > 0.005)
        v.playbackRate = rate;
    } catch (_) {}
    try {
      if (Math.abs(v.defaultPlaybackRate - rate) > 0.005)
        v.defaultPlaybackRate = rate;
    } catch (_) {}
  }
  function setRate(rate, options = {}) {
    if (!Number.isFinite(rate))
      return;
    const prevRate = targetRate;
    const clamped = Math.max(0.25, Math.min(16, Math.round(rate * 100) / 100));
    targetRate = clamped;
    runwayHoldUntil = 0;
    if (options.user) {
      pendingRateVid = null;
      pendingRateVal = null;
    }
    const player = getMainPlayer();
    const vid = getUrlVideoId() || "";
    if (player && !isAdShowing()) {
      enhancePlayerApi(player);
      if (typeof player.setPlaybackRate === "function") {
        try {
          const apiKey = `${vid}:${clamped}`;
          if (lastPlayerApiKey !== apiKey) {
            lastPlayerApiKey = apiKey;
            ourRateWriteUntil = performance.now() + 350;
            player.setPlaybackRate(clamped);
          }
        } catch (_) {}
      }
    }
    const v = getMainVideo();
    if (v) {
      const forwardBuf = getForwardBufferRunway(v);
      const needsRunway = clamped >= 1.5 && clamped > prevRate && forwardBuf !== null && forwardBuf < 1.8 && !v.paused && !v.ended;
      if (needsRunway) {
        runwayHoldUntil = performance.now() + 360;
        writeVideoRate(v, 1);
        setTimeout(() => {
          runwayHoldUntil = 0;
          const curV = getMainVideo();
          if (curV)
            writeVideoRate(curV, targetRate);
        }, 350);
      } else {
        writeVideoRate(v, clamped);
      }
    }
    hookRateRecovery();
    updateSpeedButtons();
    if (options.user) {
      if (Math.abs(clamped - 1) > 0.05)
        lastNonDefaultRate = clamped;
      if (!options.silent)
        showToast("⚡", `${clamped.toFixed(2)}×`);
      const channel = getChannelName();
      if (channel && !isAdShowing()) {
        channelDB = updateStored(SPEED_STORE, channelDB, (db) => {
          db[channel] = clamped;
        });
      }
    }
  }
  function isReadyForTargetRate(v, rate) {
    if (!v || v.ended)
      return false;
    if (typeof v.readyState !== "number")
      return true;
    if (rate < 1.5)
      return v.readyState >= 2;
    return v.readyState >= 3 && (getForwardBufferRunway(v) ?? 0) >= 0.8 || v.readyState >= 4;
  }
  function commitRateWhenVideoReady(vid, rate) {
    if (!Number.isFinite(rate))
      return;
    const clamped = Math.max(0.25, Math.min(16, Math.round(rate * 100) / 100));
    targetRate = clamped;
    updateSpeedButtons();
    const v = getMainVideo();
    if (!v || typeof v.readyState !== "number" || isReadyForTargetRate(v, clamped)) {
      pendingRateVid = null;
      pendingRateVal = null;
      setRate(clamped, { silent: true });
      return;
    }
    pendingRateVid = vid;
    pendingRateVal = clamped;
    let committed = false;
    const tryCommit = () => {
      if (committed || pendingRateVid !== vid || pendingRateVal === null)
        return;
      const curV = getMainVideo();
      if (!curV || isAdShowing())
        return;
      committed = true;
      pendingRateVid = null;
      pendingRateVal = null;
      setRate(clamped, { silent: true });
    };
    const cleanup = () => {
      v.removeEventListener("canplay", onReady);
      v.removeEventListener("playing", onReady);
      v.removeEventListener("timeupdate", onReady);
    };
    const onReady = () => {
      if (committed || pendingRateVid !== vid) {
        cleanup();
        return;
      }
      if (!isReadyForTargetRate(v, clamped))
        return;
      cleanup();
      tryCommit();
    };
    v.addEventListener("canplay", onReady);
    v.addEventListener("playing", onReady);
    v.addEventListener("timeupdate", onReady);
    setTimeout(() => {
      cleanup();
      if (!committed && pendingRateVid === vid) {
        tryCommit();
      }
    }, 1200);
  }
  function restoreChannelSpeed(attempt = 0, targetVideoId = null) {
    if (getPageType() !== "watch")
      return;
    hookRateRecovery();
    const expectedVid = targetVideoId || getUrlVideoId();
    if (expectedVid) {
      const curUrlVid = getUrlVideoId();
      if (curUrlVid && curUrlVid !== expectedVid) {
        return;
      }
      const player = getMainPlayer();
      const playerVid = player?.getVideoData?.()?.video_id;
      const flexyVid = typeof document !== "undefined" ? document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") : null;
      if (playerVid && playerVid !== expectedVid || flexyVid && flexyVid !== expectedVid) {
        if (attempt < 30) {
          setTimeout(() => restoreChannelSpeed(attempt + 1, expectedVid), 150);
        }
        return;
      }
    }
    if (isAdShowing()) {
      wasAdShowing = true;
      lastPlayerApiKey = "";
      if (attempt < 30)
        setTimeout(() => restoreChannelSpeed(attempt + 1, expectedVid), 400);
      return;
    }
    const channel = getChannelName();
    if (!channel) {
      if (attempt < 20)
        setTimeout(() => restoreChannelSpeed(attempt + 1, expectedVid), 250);
      return;
    }
    if (channelDB[channel] !== undefined) {
      const saved = channelDB[channel];
      const changed = Math.abs(saved - targetRate) > 0.01;
      commitRateWhenVideoReady(expectedVid, saved);
      if (changed)
        showToast("⚡", `${saved.toFixed(2)}× (${channel})`);
    } else if (resetUnsaved) {
      commitRateWhenVideoReady(expectedVid, 1);
    }
  }
  var SPEED_PRESETS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 7];
  function injectSpeedButtons() {
    const existing = document.getElementById("gatkam-speed-buttons");
    if (!speedButtonsEnabled || getPageType() !== "watch") {
      existing?.remove();
      return;
    }
    const anchor = document.querySelector("ytd-watch-metadata #top-row");
    if (!anchor || !anchor.parentNode)
      return;
    if (existing && existing.previousElementSibling === anchor) {
      updateSpeedButtons();
      return;
    }
    existing?.remove();
    ensureSpeedStyles();
    const row = el("div", { id: "gatkam-speed-buttons" }, SPEED_PRESETS.map((sp) => el("button", {
      class: `gatkam-speed-btn ${Math.abs(sp - targetRate) < 0.01 ? "active" : ""}`,
      text: `${sp}×`,
      dataset: { speed: String(sp) },
      onclick: (e) => {
        e.preventDefault();
        setRate(sp, { user: true });
      }
    })));
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
    updateSpeedButtons();
  }
  function updateSpeedButtons() {
    const row = document.getElementById("gatkam-speed-buttons");
    if (!row)
      return;
    for (let i = 0;i < row.children.length; i++) {
      const b = row.children[i];
      const sp = parseFloat(b.dataset.speed || "0");
      b.classList.toggle("active", Math.abs(sp - targetRate) < 0.01);
    }
  }
  function ensureSpeedStyles() {
    injectStyles("gatkam-speed-bar-styles", `
        #gatkam-speed-buttons {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin: 10px 0 2px;
        }
        .gatkam-speed-btn {
            height: 28px;
            padding: 0 11px;
            border-radius: 14px;
            cursor: pointer;
            background: var(--yt-spec-badge-chip-background, rgba(255, 255, 255, 0.08));
            border: 1px solid rgba(255, 255, 255, 0.08);
            color: var(--yt-spec-text-primary, #f1f1f1);
            font: 500 12px Roboto, Arial, sans-serif;
            transition: all 0.15s ease;
        }
        .gatkam-speed-btn:hover {
            border-color: #38bdf8;
            background: rgba(56, 189, 248, 0.15);
        }
        .gatkam-speed-btn.active {
            background: #38bdf8;
            color: #0b0f19;
            font-weight: 700;
            border-color: #38bdf8;
        }
    `);
  }
  var lastNativeSpeedUI = 0;
  if (typeof document !== "undefined") {
    const markNativeSpeedUI = (e) => {
      const t = e.target;
      if (t?.closest?.('#movie_player .ytp-settings-menu, #movie_player .ytp-panel-menu, #movie_player [class*="ytp-speed"]')) {
        lastNativeSpeedUI = performance.now();
      }
    };
    document.addEventListener("click", markNativeSpeedUI, true);
    document.addEventListener("input", markNativeSpeedUI, true);
  }
  function hookRateRecovery() {
    const v = getMainVideo();
    if (v && !v.__gatkam_speed_hooked__) {
      v.__gatkam_speed_hooked__ = true;
      v.addEventListener("play", () => {
        if (!isAdShowing() && Math.abs(v.playbackRate - targetRate) > 0.01) {
          writeVideoRate(v, targetRate);
        }
      });
      v.addEventListener("seeked", () => {
        if (isAdShowing())
          return;
        const forwardBuf = getForwardBufferRunway(v);
        if (targetRate >= 1.5 && !v.paused && !v.ended && forwardBuf !== null && forwardBuf < 1.8) {
          runwayHoldUntil = performance.now() + 360;
          writeVideoRate(v, 1);
          setTimeout(() => {
            runwayHoldUntil = 0;
            const curV = getMainVideo();
            if (curV)
              writeVideoRate(curV, targetRate);
          }, 350);
        }
      });
      v.addEventListener("ratechange", () => {
        if (isAdShowing())
          return;
        if (performance.now() < runwayHoldUntil && Math.abs(v.playbackRate - 1) <= 0.01)
          return;
        const player = getMainPlayer();
        const pVid = player?.getVideoData?.()?.video_id;
        const urlVid = getUrlVideoId();
        if (pVid && urlVid && pVid !== urlVid) {
          return;
        }
        const pitchMismatch = "preservesPitch" in v && v.preservesPitch !== preservePitch;
        if (Math.abs(v.playbackRate - targetRate) <= 0.01 && !pitchMismatch)
          return;
        if (performance.now() < ourRateWriteUntil) {
          writeVideoRate(v, targetRate);
          return;
        }
        if (performance.now() - lastNativeSpeedUI < 1500) {
          setRate(v.playbackRate, { user: true });
        } else {
          writeVideoRate(v, targetRate);
        }
      });
    }
  }
  function enforceSpeedWatchdog(onAdEndCallback) {
    if (getPageType() !== "watch")
      return;
    const adNow = isAdShowing();
    if (adNow) {
      wasAdShowing = true;
      lastPlayerApiKey = "";
      return;
    }
    if (wasAdShowing) {
      wasAdShowing = false;
      lastPlayerApiKey = "";
      setRate(targetRate, { silent: true });
      if (onAdEndCallback)
        onAdEndCallback();
      return;
    }
    const v = getMainVideo();
    if (v && !v.paused && !v.ended) {
      if (pendingRateVal !== null && pendingRateVid === getUrlVideoId()) {
        const r = pendingRateVal;
        pendingRateVid = null;
        pendingRateVal = null;
        setRate(r, { silent: true });
      } else {
        const pitchMismatch = "preservesPitch" in v && v.preservesPitch !== preservePitch;
        if (Math.abs(v.playbackRate - targetRate) > 0.01 || pitchMismatch) {
          writeVideoRate(v, targetRate);
        }
      }
    }
  }
  function initSpeedHotkeys() {
    if (typeof window === "undefined")
      return;
    const SPEED_KEYS = { r: 1, t: 2, y: 3, u: 4, i: 5, o: 6, p: 7 };
    onNavigate(({ page, videoId }) => {
      channelDB = readStored(SPEED_STORE, channelDB);
      if (page === "watch") {
        hookRateRecovery();
        restoreChannelSpeed(0, videoId);
        setTimeout(injectSpeedButtons, 500);
        setTimeout(injectSpeedButtons, 1500);
      } else {
        document.getElementById("gatkam-speed-buttons")?.remove();
      }
    });
    window.addEventListener("yt-player-updated", () => {
      if (getPageType() === "watch") {
        restoreChannelSpeed(0, getUrlVideoId());
      }
    }, { passive: true });
    hookRateRecovery();
    window.addEventListener("load", hookRateRecovery);
    window.addEventListener("keydown", (e) => {
      const isMenuOpen = !!document.querySelector("#gatkam-menu.gatkam-menu-open");
      if (isTyping(e) || isMenuOpen || getActiveRebindingId())
        return;
      const v = getMainVideo();
      if (!v || getPageType() !== "watch")
        return;
      const cur = targetRate || v.playbackRate || 1;
      const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
      const key = (e.key || "").toLowerCase();
      if (S?.active && ["w", "a", "s", "d", "o", "q", "e", "=", "+", "-", "_"].includes(key)) {
        return;
      }
      if (matchesKeybind("speed_dec", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(cur - (e.shiftKey ? 0.05 : 0.25), { user: true });
        return;
      }
      if (matchesKeybind("speed_inc", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(cur + (e.shiftKey ? 0.05 : 0.25), { user: true });
        return;
      }
      if (matchesKeybind("speed_1_1", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(1.1, { user: true });
        return;
      }
      if (matchesKeybind("speed_reset", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(1, { user: true });
        return;
      }
      if (plain && (e.key === "<" || e.key === ">")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(cur + (e.key === ">" ? 0.25 : -0.25), { user: true });
        return;
      }
      if (plain && (e.key === "," || e.key === ".") && !v.paused) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(cur + (e.key === "." ? 0.25 : -0.25), { user: true });
        return;
      }
      if (plain && !S?.active && (e.key === "-" || e.key === "+" || e.key === "=")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(cur + (e.key === "+" || e.key === "=" ? 0.5 : -0.5), { user: true });
        return;
      }
      if (plain && !e.shiftKey && SPEED_KEYS[key] !== undefined) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(SPEED_KEYS[key], { user: true });
        return;
      }
      if (plain && !e.shiftKey && key === "s") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRate(targetRate > 1.05 ? 1 : lastNonDefaultRate || 3, { user: true });
        return;
      }
    }, true);
  }

  // src/playback/experiments.ts
  var NO_DOWNGRADE_FLAGS = {
    html5_displayed_frame_rate_downgrade_threshold: "0",
    hfr_dropped_framerate_fallback_threshold: "0"
  };
  var PREFER_AV1_FLAGS = {
    html5_default_av1_threshold: "8192",
    html5_df_downgrade_thresh: "0"
  };
  var PERF_CAP_KEYS = ["yt-player-performance-cap", "yt-player-performance-cap-active-set"];
  function clearAv1PerfCaps(storage = localStorage) {
    let removed = 0;
    for (const key of PERF_CAP_KEYS) {
      try {
        const raw = storage.getItem(key);
        if (!raw)
          continue;
        const box = JSON.parse(raw);
        if (!box || typeof box !== "object" || !("data" in box))
          continue;
        let data = box.data;
        const asString = typeof data === "string";
        if (asString)
          data = JSON.parse(data);
        let next;
        let n = 0;
        if (Array.isArray(data)) {
          next = data.filter((k) => !String(k).startsWith("1"));
          n = data.length - next.length;
        } else if (data && typeof data === "object") {
          next = {};
          for (const [k, v] of Object.entries(data)) {
            if (k.startsWith("1"))
              n++;
            else
              next[k] = v;
          }
        } else
          continue;
        if (!n)
          continue;
        storage.setItem(key, JSON.stringify({ ...box, data: asString ? JSON.stringify(next) : next }));
        removed += n;
      } catch (_) {}
    }
    return removed;
  }
  var AV1_BACKUP_KEY = "gatkam_exp_codec_yt_backup";
  var isNoDowngradeOn = () => gmGet("gatkam_exp_no_downgrade", false) === true;
  var isQualityCalmOn = () => gmGet("gatkam_exp_quality_calm", false) === true;
  var isOffPlaneOn = () => gmGet("gatkam_exp_off_plane", false) === true;
  var CODEC_STORED_AUTO = "youtube";
  function getCodecPref() {
    const v = gmGet("gatkam_exp_codec", "av1");
    if (v === "vp9")
      return "vp9";
    return v === CODEC_STORED_AUTO ? "auto" : "av1";
  }
  var loadedWith = { noDowngrade: isNoDowngradeOn(), codec: getCodecPref() };
  var needsReload = () => loadedWith.noDowngrade !== isNoDowngradeOn() || loadedWith.codec !== getCodecPref();
  function setNoDowngrade(on) {
    gmSet("gatkam_exp_no_downgrade", !!on);
  }
  function setQualityCalm(on) {
    gmSet("gatkam_exp_quality_calm", !!on);
  }
  function setOffPlane(on) {
    gmSet("gatkam_exp_off_plane", !!on);
    try {
      document.documentElement?.classList?.toggle("gatkam-exp-off-plane", !!on);
    } catch (_) {}
  }
  function setCodecPref(pref, reload = true) {
    gmSet("gatkam_exp_codec", pref === "auto" ? CODEC_STORED_AUTO : pref);
    try {
      if (pref === "vp9") {
        const saved = {};
        for (const k of Object.keys(localStorage)) {
          if (/^yt-player-av1/i.test(k)) {
            saved[k] = localStorage.getItem(k);
            localStorage.removeItem(k);
          }
        }
        if (Object.keys(saved).length)
          gmSet(AV1_BACKUP_KEY, saved);
      } else {
        const saved = gmGet(AV1_BACKUP_KEY, null);
        if (saved && typeof saved === "object") {
          for (const [k, v] of Object.entries(saved))
            localStorage.setItem(k, v);
        }
        gmSet(AV1_BACKUP_KEY, null);
        if (pref === "av1")
          clearAv1PerfCaps();
      }
    } catch (_) {}
    if (reload) {
      try {
        window.location.reload();
      } catch (_) {}
    }
  }
  function activeExperiments() {
    return {
      noDowngrade: loadedWith.noDowngrade,
      qualityCalm: isQualityCalmOn(),
      codec: loadedWith.codec,
      offPlane: isOffPlaneOn(),
      pendingReload: needsReload()
    };
  }

  // src/playback/flightrec.ts
  var BUILD_STAMP = "5f449ab660";
  var LOGGER_URL = "http://127.0.0.1:7917/gatkam/log";
  var QUEUE_KEY = "gatkam_flightrec_queue";
  var MAX_QUEUE = 50;
  var WINDOW_MS = 70000;
  var POST_CAPTURE_MS = 1e4;
  var INCIDENT_GAP_MS = 20000;
  var LONG_TASK_INCIDENT_MS = 200;
  var enabled2 = gmGet("gatkam_flight_recorder", true) !== false;
  var running = false;
  var sampleTimer = null;
  var retryTimer = null;
  var longTaskObs = null;
  var hookedVideo = null;
  var samples = [];
  var events = [];
  var lastQuality = "";
  var lastForcedAt = 0;
  var lastFrames = null;
  var burstSeconds = 0;
  var stallStart = 0;
  var rescueSeekUntil = 0;
  var lastKeep = null;
  var seekedSinceKeep = false;
  var fetches = [];
  var resourceObs = null;
  var lastIncidentAt = 0;
  var pendingIncident = null;
  var loggerStatus = "unknown";
  var incidentsThisSession = 0;
  var lastReport = null;
  var session = newSession(null);
  function newSession(vid) {
    return { vid, startedAt: Date.now(), stalls: 0, stallMs: 0, decoded: 0, dropped: 0, qualitySwitches: 0, forcedSwitches: 0, longTasks: 0, longTaskMs: 0, nudges: 0, holds: 0, holdMs: 0, slowestFetchMs: 0, keepMedia: 0, keepNeed: 0, ticks: 0, tickMs: 0, tickMaxMs: 0, longTasksWithTick: 0 };
  }
  function setFlightRecorderEnabled(on) {
    enabled2 = !!on;
    gmSet("gatkam_flight_recorder", enabled2);
    if (enabled2)
      initFlightRecorder();
    else
      stopFlightRecorder();
    showToast("\uD83E\uDE7A", `Lag flight recorder ${enabled2 ? "ON" : "OFF"}`);
  }
  function getFlightRecorderStatus() {
    return { enabled: enabled2, logger: loggerStatus, queued: readQueue().length, incidents: incidentsThisSession };
  }
  var pushBounded = (arr, item, now, windowMs = WINDOW_MS) => {
    arr.push(item);
    while (arr.length && now - arr[0].t > windowMs)
      arr.shift();
    return arr;
  };
  function isDroppedBurstSecond(decodedDelta, droppedDelta) {
    return decodedDelta >= 10 && droppedDelta / Math.max(1, decodedDelta + droppedDelta) > 0.1;
  }
  var classifyQualityChange = (now, lastForced) => now - lastForced <= 1500 ? "gatkam" : "youtube";
  function readFetchFlag(win = pWindow) {
    try {
      const yt = win?.ytcfg;
      const cfgs = (typeof yt?.get === "function" ? yt.get("WEB_PLAYER_CONTEXT_CONFIGS") : null) || yt?.data_?.WEB_PLAYER_CONTEXT_CONFIGS;
      if (!cfgs)
        return "unknown";
      const values = new Set;
      for (const c of Object.values(cfgs)) {
        const m = typeof c?.serializedExperimentFlags === "string" && c.serializedExperimentFlags.match(/(?:^|&)enable_server_driven_readahead=([^&]*)/);
        if (m)
          values.add(m[1]);
      }
      return values.size ? Array.from(values).join("/") : "absent";
    } catch (_) {
      return "unknown";
    }
  }
  var KEEP_UP_LOW_S = 10;
  function keepUpStep(a, b, seekedBetween) {
    if (!a || seekedBetween || !a.playing || !b.playing || a.buf == null || b.buf == null)
      return null;
    const dur = Number(b.duration);
    if (Number.isFinite(dur) && dur > 0 && b.ct + b.buf >= dur - 1)
      return null;
    const dt = (b.t - a.t) / 1000;
    if (dt < 0.5 || dt > 1.6 || Math.abs(a.rate - b.rate) > 0.01 || a.buf >= KEEP_UP_LOW_S)
      return null;
    const media = b.ct + b.buf - (a.ct + a.buf);
    const need = b.rate * dt;
    if (media < 0 || media > need * 4 + 5 || need <= 0)
      return null;
    return { media, need };
  }
  var keepUpRatio = (media, need) => need >= 5 ? Math.round(media / need * 100) / 100 : null;
  var overlapsWork = (windows, start, end) => windows.some((w) => w.start < end && w.t > start);
  var ownWork = [];
  function noteOwnWork(start, end) {
    if (!running)
      return;
    const ms = end - start;
    session.ticks++;
    session.tickMs = Math.round((session.tickMs + ms) * 10) / 10;
    session.tickMaxMs = Math.max(session.tickMaxMs, Math.round(ms * 10) / 10);
    pushBounded(ownWork, { t: end, start }, end, 15000);
  }
  function buildIncident(reason, now, ctx, smp, evs) {
    const from = now - WINDOW_MS;
    const rel = (t) => Math.round((t - now) / 100) / 10;
    return {
      kind: "incident",
      reason,
      at: new Date().toISOString(),
      ...ctx,
      samples: smp.filter((s) => s.t >= from).map((s) => ({ ...s, t: rel(s.t) })),
      events: evs.filter((e) => e.t >= from).map((e) => ({ ...e, t: rel(e.t) }))
    };
  }
  var nowMs = () => typeof performance !== "undefined" ? performance.now() : Date.now();
  function addEvent(type, extra = {}) {
    const now = nowMs();
    pushBounded(events, { t: now, type, ...extra }, now);
  }
  function currentQuality() {
    try {
      return String(getMainPlayer()?.getPlaybackQuality?.() || "");
    } catch (_) {
      return "";
    }
  }
  function sampleTick() {
    try {
      if (getPageType() !== "watch")
        return;
      const v = getMainVideo();
      if (!v)
        return;
      hookVideo(v);
      const now = nowMs();
      let decoded = 0, dropped = 0;
      try {
        const q = v.getVideoPlaybackQuality?.();
        if (q) {
          decoded = q.totalVideoFrames || 0;
          dropped = q.droppedVideoFrames || 0;
        }
      } catch (_) {}
      let dDec = lastFrames ? decoded - lastFrames.decoded : 0;
      let dDrop = lastFrames ? dropped - lastFrames.dropped : 0;
      if (dDec < 0 || dDrop < 0) {
        dDec = 0;
        dDrop = 0;
      }
      lastFrames = { decoded, dropped };
      const q = currentQuality();
      if (q && lastQuality && q !== lastQuality) {
        const cause = classifyQualityChange(now, lastForcedAt);
        addEvent("quality", { from: lastQuality, to: q, cause });
        session.qualitySwitches++;
        if (cause === "gatkam")
          session.forcedSwitches++;
      }
      if (q)
        lastQuality = q;
      const playing = !v.paused && !v.ended;
      const buf = getForwardBufferRunway(v);
      const kp = { t: now, ct: v.currentTime || 0, buf, rate: v.playbackRate || 0, playing: playing && !v.seeking && !stallStart, duration: v.duration };
      const step = keepUpStep(lastKeep, kp, seekedSinceKeep);
      if (step) {
        session.keepMedia += step.media;
        session.keepNeed += step.need;
      }
      lastKeep = kp;
      seekedSinceKeep = false;
      pushBounded(samples, {
        t: now,
        rate: Math.round((v.playbackRate || 0) * 100) / 100,
        q,
        h: v.videoHeight || 0,
        buf,
        decoded: dDec,
        dropped: dDrop,
        paused: !playing,
        director: !!S.active,
        autopilot: !!S.autoPilot
      }, now);
      if (!playing) {
        burstSeconds = 0;
        return;
      }
      session.decoded += dDec;
      session.dropped += dDrop;
      burstSeconds = isDroppedBurstSecond(dDec, dDrop) ? burstSeconds + 1 : 0;
      if (burstSeconds === 2)
        triggerIncident("dropped_frames");
    } catch (_) {}
  }
  var onWaiting = () => {
    const v = hookedVideo;
    if (!v || v.seeking || v.paused || (v.currentTime || 0) < 1)
      return;
    if (!stallStart) {
      stallStart = nowMs();
      addEvent("waiting", { buf: getForwardBufferRunway(v), rate: v.playbackRate });
    }
  };
  var onPlaying = () => {
    if (!stallStart)
      return;
    const ms = Math.round(nowMs() - stallStart);
    stallStart = 0;
    addEvent("resumed", { stallMs: ms });
    if (ms >= 250) {
      session.stalls++;
      session.stallMs += ms;
      triggerIncident("stall");
    }
  };
  var onSeeking = () => {
    seekedSinceKeep = true;
    if (nowMs() < rescueSeekUntil) {
      addEvent("seek", { rescue: true });
      return;
    }
    stallStart = 0;
    addEvent("seek");
  };
  var onStallCancel = () => {
    stallStart = 0;
  };
  var onRate = () => {
    const v = hookedVideo;
    if (v)
      addEvent("rate", { rate: Math.round(v.playbackRate * 100) / 100 });
  };
  var onForced = (e) => {
    lastForcedAt = nowMs();
    addEvent("quality_forced", { ...e.detail });
  };
  var onRescue = (e) => {
    const d = e.detail || {};
    addEvent("rescue_" + d.type, d);
    if (d.type === "nudge") {
      session.nudges++;
      rescueSeekUntil = nowMs() + 3000;
    } else if (d.type === "hold_start")
      session.holds++;
    else if (d.type === "hold_end")
      session.holdMs += Number(d.heldMs) || 0;
  };
  function summarizeFetches(list, from, to) {
    const inWin = list.filter((f) => f.t >= from && f.start <= to).sort((a, b) => a.start - b.start);
    if (!inWin.length)
      return null;
    let slowest = 0, maxGap = 0, coveredUntil = inWin[0].start;
    for (const f of inWin) {
      slowest = Math.max(slowest, f.ms);
      maxGap = Math.max(maxGap, f.start - coveredUntil);
      coveredUntil = Math.max(coveredUntil, f.t);
    }
    return { count: inWin.length, slowestMs: Math.round(slowest), maxGapMs: Math.round(maxGap) };
  }
  function hookVideo(v) {
    if (v === hookedVideo)
      return;
    unhookVideo();
    hookedVideo = v;
    v.addEventListener("waiting", onWaiting);
    v.addEventListener("stalled", onWaiting);
    v.addEventListener("playing", onPlaying);
    v.addEventListener("seeking", onSeeking);
    v.addEventListener("ratechange", onRate);
    v.addEventListener("pause", onStallCancel);
    v.addEventListener("emptied", onStallCancel);
    v.addEventListener("abort", onStallCancel);
  }
  function unhookVideo() {
    const v = hookedVideo;
    if (!v)
      return;
    v.removeEventListener("waiting", onWaiting);
    v.removeEventListener("stalled", onWaiting);
    v.removeEventListener("playing", onPlaying);
    v.removeEventListener("seeking", onSeeking);
    v.removeEventListener("ratechange", onRate);
    v.removeEventListener("pause", onStallCancel);
    v.removeEventListener("emptied", onStallCancel);
    v.removeEventListener("abort", onStallCancel);
    hookedVideo = null;
  }
  var onKey = (e) => {
    if (isTyping(e) || getActiveRebindingId() || document.querySelector?.("#gatkam-menu.gatkam-menu-open"))
      return;
    if (matchesKeybind("mark_lag", e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat)
        markLagNow();
    }
  };
  function readContext(reason) {
    const player = getMainPlayer();
    const v = getMainVideo();
    let nerd = null;
    try {
      nerd = player?.getStatsForNerds?.() || null;
    } catch (_) {}
    let pq = null;
    try {
      pq = v?.getVideoPlaybackQuality?.() || null;
    } catch (_) {}
    return {
      version: (() => {
        try {
          return GM_info?.script?.version || "dev";
        } catch (_) {
          return "dev";
        }
      })(),
      build: BUILD_STAMP,
      video: getUrlVideoId(),
      channel: getChannelName(),
      targetRate: getTargetRate(),
      playbackRate: v?.playbackRate ?? null,
      quality: currentQuality(),
      topAvailableQuality: (() => {
        try {
          return (player?.getAvailableQualityLevels?.() || []).filter((q) => q !== "auto")[0] || null;
        } catch (_) {
          return null;
        }
      })(),
      resolution: v ? `${v.videoWidth}x${v.videoHeight}` : null,
      codec: nerd?.codecs || nerd?.codec || null,
      nerdStats: nerd ? { bandwidth: nerd.bandwidth_kbps ?? nerd.bandwidth ?? null, buffer: nerd.buffer_health_seconds ?? null, dropped: nerd.dropped_frames ?? null, resolution: nerd.resolution ?? null } : null,
      totalFrames: pq ? { decoded: pq.totalVideoFrames, dropped: pq.droppedVideoFrames } : null,
      fetches: summarizeFetches(fetches, nowMs() - WINDOW_MS, nowMs()),
      fetchFlag_enable_server_driven_readahead: readFetchFlag(),
      director: !!S.active,
      autopilot: !!S.autoPilot,
      hidden: typeof document !== "undefined" ? document.hidden : null,
      fullscreen: typeof document !== "undefined" ? !!document.fullscreenElement : null,
      rateTier: rateTier(v?.playbackRate ?? getTargetRate()),
      refreshHz: measuredHz,
      experiments: activeExperiments(),
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      session: { ...session, seconds: Math.round((Date.now() - session.startedAt) / 1000), keepUp: keepUpRatio(session.keepMedia, session.keepNeed) },
      trigger: reason
    };
  }
  var rateTier = (rate) => {
    const r = Number(rate) || 1;
    return r < 1.5 ? "1x" : r < 2.5 ? "2x" : r < 3.5 ? "3x" : r < 4.5 ? "4x" : "5x+";
  };
  var measuredHz = null;
  function measureRefresh() {
    measuredHz = null;
    if (typeof requestAnimationFrame !== "function" || typeof document !== "undefined" && document.hidden)
      return;
    let frames = 0;
    let start = 0;
    const step = (t) => {
      if (!start)
        start = t;
      frames++;
      if (t - start < 1000) {
        requestAnimationFrame(step);
        return;
      }
      if (t - start <= 1500)
        measuredHz = Math.round((frames - 1) * 1000 / (t - start));
    };
    requestAnimationFrame(step);
  }
  function triggerIncident(reason, manual = false) {
    const now = nowMs();
    if (pendingIncident)
      return;
    if (!manual && now - lastIncidentAt < INCIDENT_GAP_MS)
      return;
    lastIncidentAt = now;
    measureRefresh();
    addEvent("incident", { reason });
    const at = now;
    pendingIncident = {
      reason,
      at,
      manual,
      timer: setTimeout(finalizePendingIncident, POST_CAPTURE_MS)
    };
  }
  function finalizePendingIncident() {
    const p = pendingIncident;
    if (!p)
      return;
    clearTimeout(p.timer);
    pendingIncident = null;
    const inc = buildIncident(p.reason, p.at, readContext(p.reason), samples, events);
    incidentsThisSession++;
    lastReport = inc;
    deliver([inc]);
    if (p.manual)
      showToast("\uD83E\uDE7A", loggerStatus === "down" ? "Lag report saved (logger offline: queued)" : "Lag report sent to logs");
  }
  function markLagNow() {
    if (!running)
      return;
    showToast("\uD83E\uDE7A", "Marked: capturing 10 more seconds…");
    triggerIncident("user_marked", true);
  }
  var queue = (() => {
    const q = gmGet(QUEUE_KEY, []);
    return Array.isArray(q) ? q : [];
  })();
  function readQueue() {
    return [...queue];
  }
  function writeQueue(q) {
    queue = q.slice(-MAX_QUEUE);
    gmSet(QUEUE_KEY, queue);
  }
  function post(item, onDone) {
    if (typeof GM_xmlhttpRequest !== "function") {
      onDone(0);
      return;
    }
    try {
      GM_xmlhttpRequest({
        method: "POST",
        url: LOGGER_URL,
        headers: { "Content-Type": "application/json", "X-GatKam": "1" },
        data: JSON.stringify(item),
        timeout: 4000,
        onload: (res) => onDone(Number(res.status) || 0),
        onerror: () => onDone(0),
        ontimeout: () => onDone(0)
      });
    } catch (_) {
      onDone(0);
    }
  }
  var sending = false;
  function deliver(items) {
    if (items.length)
      writeQueue([...readQueue(), ...items]);
    flushQueue();
  }
  function flushQueue() {
    if (sending)
      return;
    const q = readQueue();
    if (!q.length)
      return;
    const sentItem = q[0];
    const sentJson = JSON.stringify(sentItem);
    sending = true;
    post(sentItem, (status) => {
      sending = false;
      const ok = status >= 200 && status < 300;
      const rejected = status === 400 || status === 413;
      if (ok || rejected) {
        const cur = readQueue();
        if (cur.length && JSON.stringify(cur[0]) === sentJson) {
          cur.shift();
          writeQueue(cur);
        }
        loggerStatus = "up";
        if (cur.length)
          setTimeout(flushQueue, 0);
      } else {
        loggerStatus = "down";
        scheduleRetry();
      }
    });
  }
  function scheduleRetry() {
    if (retryTimer || !running)
      return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (running)
        flushQueue();
    }, 60000);
  }
  function flushSessionSummary() {
    if (!session.vid || session.decoded + session.stalls === 0)
      return;
    deliver([{ kind: "session", at: new Date().toISOString(), build: BUILD_STAMP, version: (() => {
      try {
        return GM_info?.script?.version || "dev";
      } catch (_) {
        return "dev";
      }
    })(), ...session, seconds: Math.round((Date.now() - session.startedAt) / 1000), droppedPct: session.decoded ? Math.round(session.dropped / (session.decoded + session.dropped) * 1000) / 10 : 0, keepUp: keepUpRatio(session.keepMedia, session.keepNeed) }]);
  }
  async function copyLastReport() {
    if (!lastReport) {
      showToast("\uD83E\uDE7A", "No lag report yet: press Shift+D while it lags");
      return false;
    }
    const text = JSON.stringify(lastReport, null, 2);
    try {
      if (typeof GM_setClipboard === "function") {
        GM_setClipboard(text, "text");
        showToast("\uD83D\uDCCB", "Last lag report copied");
        return true;
      }
      await navigator.clipboard.writeText(text);
      showToast("\uD83D\uDCCB", "Last lag report copied");
      return true;
    } catch (_) {
      showToast("⚠️", "Couldn't copy the report");
      return false;
    }
  }
  var navUnsub = null;
  function initFlightRecorder() {
    if (!enabled2 || running || typeof window === "undefined" || typeof window.addEventListener !== "function")
      return;
    running = true;
    session = newSession(getUrlVideoId());
    sampleTimer = setInterval(sampleTick, 1000);
    if (typeof document.addEventListener === "function") {
      document.addEventListener("gatkam-quality-forced", onForced);
      document.addEventListener("gatkam-stall-rescue", onRescue);
    }
    window.addEventListener("keydown", onKey, true);
    try {
      if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
        longTaskObs = new PerformanceObserver((list) => {
          if (getPageType() !== "watch")
            return;
          for (const entry of list.getEntries()) {
            const ms = Math.round(entry.duration);
            session.longTasks++;
            session.longTaskMs += ms;
            const withTick = overlapsWork(ownWork, entry.startTime, entry.startTime + entry.duration);
            if (withTick)
              session.longTasksWithTick++;
            addEvent("long_task", { ms, ...withTick ? { withTick } : {} });
            if (ms >= LONG_TASK_INCIDENT_MS)
              triggerIncident("long_task");
          }
        });
        longTaskObs.observe({ type: "longtask", buffered: false });
      }
    } catch (_) {
      longTaskObs = null;
    }
    try {
      if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("resource")) {
        resourceObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.name.includes("/videoplayback"))
              continue;
            const ms = entry.duration;
            pushBounded(fetches, { t: entry.startTime + ms, start: entry.startTime, ms }, nowMs());
            if (ms > session.slowestFetchMs)
              session.slowestFetchMs = Math.round(ms);
          }
        });
        resourceObs.observe({ type: "resource", buffered: false });
      }
    } catch (_) {
      resourceObs = null;
    }
    navUnsub = onNavigate(({ videoId }) => {
      if (videoId === session.vid)
        return;
      finalizePendingIncident();
      flushSessionSummary();
      session = newSession(videoId);
      samples = [];
      events = [];
      lastQuality = "";
      burstSeconds = 0;
      stallStart = 0;
      rescueSeekUntil = 0;
      fetches = [];
      lastFrames = null;
      lastKeep = null;
      seekedSinceKeep = false;
    });
    if (readQueue().length)
      deliver([]);
  }
  function stopFlightRecorder() {
    if (!running)
      return;
    running = false;
    if (sampleTimer) {
      clearInterval(sampleTimer);
      sampleTimer = null;
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (pendingIncident) {
      clearTimeout(pendingIncident.timer);
      pendingIncident = null;
    }
    try {
      longTaskObs?.disconnect();
    } catch (_) {}
    longTaskObs = null;
    try {
      resourceObs?.disconnect();
    } catch (_) {}
    resourceObs = null;
    fetches = [];
    ownWork = [];
    if (typeof document.removeEventListener === "function") {
      document.removeEventListener("gatkam-quality-forced", onForced);
      document.removeEventListener("gatkam-stall-rescue", onRescue);
    }
    if (typeof window.removeEventListener === "function")
      window.removeEventListener("keydown", onKey, true);
    unhookVideo();
    navUnsub?.();
    navUnsub = null;
    samples = [];
    events = [];
  }

  // src/core/savesafe.ts
  var DATA_KEY = "gatkam_safety_backup_v1";
  var META_KEY = "gatkam_safety_backup_meta";
  var ID_KEY = "gatkam_safety_install_id";
  var BLANK_DISMISSED_KEY = "gatkam_safety_blank_dismissed";
  var DAY_MS = 24 * 3600000;
  var LARGE_KEYS = ["gatkam_watch_history", "gatkam_watched_enough"];
  var CHANNEL_MAPS = [
    ["vector_db_v63", "yt_alchemy_ultra_channel_db"],
    ["gatkam_channel_landscape_db", "vector_landscape_db_v63"],
    ["gatkam_channel_shorts_db", "vector_shorts_db_v63"],
    ["gatkam_channel_volume_db", "yt_alchemy_channel_volume_db"],
    ["gatkam_channel_captions_db", "yt_alchemy_ultra_channel_captions_db"],
    ["gatkam_channel_rarity_db", "alchemy_channel_rarity_db"]
  ];
  var isMainSite = () => {
    try {
      return window.location.hostname === "www.youtube.com";
    } catch (_) {
      return false;
    }
  };
  function countSavedData() {
    let n = 0;
    for (const [key, legacyKey] of CHANNEL_MAPS)
      n += Object.keys(readStored({ key, legacyKey }, {})).length;
    const views = readStored({ key: "gatkam_vector_presets", legacyKey: "vectorSmartVideoDB" }, {});
    n += Object.keys(views.presets || {}).filter((k) => k !== "Default Reset").length + Object.keys(views.channels || {}).length;
    n += Object.keys(readStored({ key: "gatkam_audio_presets_v1" }, {}).channels || {}).length;
    if (gmGet("gatkam_default_landscape", null))
      n++;
    if (gmGet("gatkam_default_shorts", null))
      n++;
    return n;
  }
  function decideSaveState(meta, installId, count) {
    if (meta)
      return installId === meta.id ? "ok" : "foreign";
    return !installId && count === 0 ? "blank" : "ok";
  }
  function shouldSnapshot(meta, installId, count, now) {
    if (count <= 0)
      return false;
    if (!meta)
      return true;
    if (installId !== meta.id)
      return false;
    return now - meta.at >= DAY_MS && count >= meta.count * 0.5;
  }
  function readBackupMeta() {
    try {
      const m = JSON.parse(localStorage.getItem(META_KEY) || "null");
      return m && typeof m.at === "number" && typeof m.count === "number" && typeof m.id === "string" ? m : null;
    } catch (_) {
      return null;
    }
  }
  var newInstallId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  function collectSettings(omitLarge) {
    const settings = {};
    for (const k of GM_listValues()) {
      if (!isBackupKey(k) || omitLarge && LARGE_KEYS.includes(k))
        continue;
      const v = gmGet(k, null);
      if (v !== null)
        settings[k] = v;
    }
    return settings;
  }
  function writeSnapshot(id, count, now) {
    if (typeof GM_listValues !== "function")
      return false;
    for (const omitLarge of [false, true]) {
      try {
        localStorage.setItem(DATA_KEY, JSON.stringify({ at: now, count, id, settings: collectSettings(omitLarge) }));
        localStorage.setItem(META_KEY, JSON.stringify({ at: now, count, id }));
        return true;
      } catch (_) {}
    }
    return false;
  }
  function snapshotIfDue(now = Date.now()) {
    const meta = readBackupMeta();
    if (meta && now - meta.at < DAY_MS)
      return false;
    let id = gmGet(ID_KEY, "") || "";
    const count = countSavedData();
    if (!shouldSnapshot(meta, id, count, now))
      return false;
    if (!id) {
      id = newInstallId();
      gmSet(ID_KEY, id);
    }
    return writeSnapshot(id, count, now);
  }
  var snapshotPending = false;
  function scheduleSnapshot(report) {
    if (snapshotPending || !isMainSite() || typeof window.requestIdleCallback !== "function")
      return;
    snapshotPending = true;
    window.requestIdleCallback(() => {
      snapshotPending = false;
      const run = () => {
        const start = performance.now();
        try {
          snapshotIfDue();
        } catch (_) {}
        report?.(start, performance.now());
      };
      const locks = navigator.locks;
      if (locks?.request)
        locks.request("gatkam_safety", run).catch(() => {});
      else
        run();
    }, { timeout: 30000 });
  }
  var reloadSoon = () => {
    setTimeout(() => window.location.reload(), 1000);
  };
  function restoreSnapshot() {
    try {
      const backup = JSON.parse(localStorage.getItem(DATA_KEY) || "null");
      if (!backup?.settings || typeof backup.settings !== "object" || typeof backup.id !== "string")
        return false;
      for (const [k, v] of Object.entries(backup.settings))
        gmSet(k, v);
      gmSet(ID_KEY, backup.id);
      showToast("✅", "Automatic backup restored! Refreshing...");
      reloadSoon();
      return true;
    } catch (_) {
      showToast("❌", "The automatic backup could not be read");
      return false;
    }
  }
  function replaceBackupWithCurrent(now = Date.now()) {
    const meta = readBackupMeta();
    let id = gmGet(ID_KEY, "") || "";
    if (!id || meta && meta.id !== id) {
      id = newInstallId();
      gmSet(ID_KEY, id);
    }
    return writeSnapshot(id, countSavedData(), now);
  }
  function pickAndImportBackup() {
    const fileInput = el("input", {
      type: "file",
      accept: ".json",
      style: { display: "none" },
      onchange: (e) => {
        const file = e.target?.files?.[0];
        if (!file)
          return;
        const reader = new FileReader;
        reader.onload = () => {
          try {
            const data = JSON.parse(reader.result);
            if (!data || !data.settings || typeof data.settings !== "object" || Array.isArray(data.settings) || !Object.keys(data.settings).length) {
              showToast("❌", "Invalid backup file");
              return;
            }
            for (const [k, v] of Object.entries(data.settings)) {
              if (isBackupKey(k))
                gmSet(k, v);
            }
            const meta = readBackupMeta();
            if (meta)
              gmSet(ID_KEY, meta.id);
            showToast("✅", "Settings restored! Refreshing...");
            reloadSoon();
          } catch (_) {
            showToast("❌", "Invalid backup file");
          }
        };
        reader.readAsText(file);
      }
    });
    document.body.appendChild(fileInput);
    fileInput.click();
    setTimeout(() => fileInput.remove(), 60000);
  }
  var describeBackup = (meta) => `${new Date(meta.at).toLocaleString()} · ${meta.count} saved items`;
  function showSaveBanner(state, meta) {
    const close = () => document.getElementById("gatkam-save-banner")?.remove();
    const button = (text, onclick) => el("button", { text, onclick, style: { padding: "5px 10px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.25)", background: "rgba(255,255,255,0.1)", color: "#f8fafc", font: "inherit", cursor: "pointer" } });
    const buttons = state === "foreign" && meta ? [
      button("Restore backup", () => {
        restoreSnapshot();
      }),
      button("Import a file", pickAndImportBackup),
      button("Keep these settings", () => {
        if (window.confirm(`Keep this script's current settings and replace the automatic backup from ${describeBackup(meta)}? The old backup can't be recovered.`)) {
          replaceBackupWithCurrent();
          close();
        }
      }),
      button("Not now", close)
    ] : [
      button("Import a file", pickAndImportBackup),
      button("Dismiss", () => {
        gmSet(BLANK_DISMISSED_KEY, true);
        close();
      })
    ];
    const message = state === "foreign" && meta ? `⚠️ GatKam: this script isn't the one your settings were saved with, so presets may look missing. Automatic backup: ${describeBackup(meta)}.` : "⚠️ GatKam found no saved settings. If you just reinstalled it, import your backup file.";
    document.body.appendChild(el("div", {
      id: "gatkam-save-banner",
      style: { position: "fixed", top: "12px", left: "50%", transform: "translateX(-50%)", zIndex: "2147483000", maxWidth: "min(760px, 92vw)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", padding: "10px 14px", borderRadius: "10px", border: "1px solid #f59e0b", background: "rgba(15,23,42,0.97)", color: "#f8fafc", font: "13px/1.4 Roboto, Arial, sans-serif" }
    }, [el("span", { text: message, style: { flex: "1 1 300px" } }), ...buttons]));
  }
  function initSaveProtection() {
    if (!isMainSite())
      return;
    const meta = readBackupMeta();
    const state = decideSaveState(meta, gmGet(ID_KEY, "") || "", countSavedData());
    if (state === "ok" || state === "blank" && gmGet(BLANK_DISMISSED_KEY, false))
      return;
    const show = () => showSaveBanner(state, meta);
    if (document.body)
      show();
    else
      document.addEventListener("DOMContentLoaded", show, { once: true });
  }

  // src/playback/codecpref.ts
  function isCodecBlocked(type, pref, height = null) {
    if (pref !== "vp9" || typeof type !== "string")
      return false;
    const codecs = (type.match(/codecs\s*=\s*"?([^";]*)/i) || [])[1] ?? type;
    if (!/av01|(^|[^a-z0-9])av1([^a-z0-9]|$)/i.test(codecs))
      return false;
    if (height !== null && height > 2160)
      return false;
    const m = codecs.match(/av01\.\d\.(\d{2})/i);
    if (m && parseInt(m[1], 10) >= 16)
      return false;
    return true;
  }
  var installed = false;
  function installCodecPreference(pref = getCodecPref(), win = pWindow) {
    if (installed || pref !== "vp9" || !win || win.__gatkam_codec_hooked__)
      return false;
    installed = true;
    win.__gatkam_codec_hooked__ = true;
    for (const name of ["MediaSource", "ManagedMediaSource"]) {
      try {
        const MS = win[name];
        if (MS && typeof MS.isTypeSupported === "function") {
          const orig = MS.isTypeSupported.bind(MS);
          MS.isTypeSupported = (type) => isCodecBlocked(type, pref) ? false : orig(type);
        }
      } catch (_) {}
    }
    try {
      const mc = win.navigator?.mediaCapabilities;
      if (mc && typeof mc.decodingInfo === "function") {
        const orig = mc.decodingInfo.bind(mc);
        mc.decodingInfo = (config) => isCodecBlocked(config?.video?.contentType, pref, Number(config?.video?.height) || null) ? Promise.resolve({ supported: false, smooth: false, powerEfficient: false }) : orig(config);
      }
    } catch (_) {}
    try {
      const proto = win.HTMLMediaElement?.prototype;
      if (proto && typeof proto.canPlayType === "function") {
        const orig = proto.canPlayType;
        proto.canPlayType = function(type) {
          return isCodecBlocked(type, pref) ? "" : orig.call(this, type);
        };
      }
    } catch (_) {}
    return true;
  }

  // src/camera/styles.ts
  function injectCameraStyles() {
    injectStyles("gatkam-camera-styles", `
        #gatkam-toast {
            position: fixed !important;
            top: 72px;
            left: 50%;
            transform: translateX(-50%) translateY(-10px);
            background: rgba(15, 23, 42, 0.94);
            border: 1px solid rgba(56, 189, 248, 0.45);
            border-radius: 8px;
            padding: 8px 16px;
            color: #f8fafc;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 13px;
            font-weight: 600;
            display: flex;
            align-items: center;
            gap: 8px;
            white-space: nowrap;
            z-index: 2147483647 !important;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1), transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
        }
        #gatkam-toast.active {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }

        #gatkam-inspector-hud {
            position: absolute;
            inset: 0;
            pointer-events: none;
            z-index: 99998;
            overflow: hidden;
        }

        .gatkam-grid-line {
            position: absolute;
            background: rgba(255, 255, 255, 0.08);
        }
        .gatkam-grid-line.h1 { top: 33.33%; left: 0; right: 0; height: 1px; }
        .gatkam-grid-line.h2 { top: 66.66%; left: 0; right: 0; height: 1px; }
        .gatkam-grid-line.v1 { left: 33.33%; top: 0; bottom: 0; width: 1px; }
        .gatkam-grid-line.v2 { left: 66.66%; top: 0; bottom: 0; width: 1px; }

        .gatkam-eyeline-guide {
            position: absolute;
            top: 33.0%;
            left: 0;
            right: 0;
            height: 1px;
            background: rgba(56, 189, 248, 0.35);
            border-top: 1px dashed rgba(56, 189, 248, 0.6);
        }

        #gatkam-target-reticle {
            position: absolute;
            width: 36px;
            height: 36px;
            margin-left: -18px;
            margin-top: -18px;
            border: 2px solid #00ff88;
            border-radius: 50%;
            box-shadow: 0 0 12px rgba(0, 255, 136, 0.6);
            display: none;
            transition: all 0.1s linear;
        }
        #gatkam-target-reticle::after {
            content: '';
            position: absolute;
            top: 50%;
            left: 50%;
            width: 6px;
            height: 6px;
            margin-left: -3px;
            margin-top: -3px;
            background: #00ff88;
            border-radius: 50%;
        }

        .gatkam-menu-telemetry {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 6px 16px;
            background: rgba(10, 15, 30, 0.90);
            border-bottom: 1px solid rgba(56, 189, 248, 0.22);
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 11px;
            color: #94a3b8;
            overflow-x: auto;
            white-space: nowrap;
            transition: all 0.15s ease;
        }
        .gatkam-menu-telemetry .gatkam-badge {
            display: inline-flex;
            align-items: center;
            padding: 2px 7px;
            border: 1px solid;
            border-radius: 4px;
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.3px;
        }
        .gatkam-telemetry-col {
            display: inline-flex;
            align-items: center;
            color: #f1f5f9;
        }
        .gatkam-telemetry-lbl {
            color: #64748b;
            font-size: 9.5px;
            font-weight: 600;
            margin-right: 4px;
        }
        .gatkam-telemetry-col strong {
            color: #38bdf8;
            font-weight: 700;
        }
        .gatkam-telemetry-css-badge {
            display: inline-block;
            max-width: 180px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            color: #64748b;
            font-size: 9.5px;
            background: rgba(15, 23, 42, 0.6);
            padding: 1px 6px;
            border-radius: 3px;
            border: 1px solid rgba(255, 255, 255, 0.08);
        }

        /* Dance Practice Mirror Mode */
        html.gatkam-mirror-active:not(.gatkam-director-active) #movie_player video.html5-main-video {
            transform: scaleX(-1) !important;
            transform-origin: center center !important;
        }
    `);
  }

  // src/display/vultra.ts
  var LANDSCAPE_DEFAULT = { zoom: 1, x: 0, y: 0, bright: 100, cont: 100, sat: 100 };
  var SHORTS_DEFAULT = { shortsZoom: 1.25, shortsX: 0, shortsY: 0, shortsBright: 100, shortsCont: 100, shortsSat: 100 };
  function parseJSONSafe(val, fallback) {
    if (!val)
      return fallback;
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return parsed !== null && typeof parsed === "object" ? parsed : fallback;
      } catch (_) {
        return fallback;
      }
    }
    return typeof val === "object" && val !== null ? val : fallback;
  }
  var FACTORY_SMARTFIT_LANDSCAPE = true;
  var FACTORY_SMARTFIT_SHORTS = gmGet("gatkam_smartfit_shorts", null) ?? gmGet("vector_smartFitShorts", true);
  var smartFitLandscape = FACTORY_SMARTFIT_LANDSCAPE;
  var smartFitShorts = FACTORY_SMARTFIT_SHORTS;
  var shortsZoom = SHORTS_DEFAULT.shortsZoom;
  var ghostMasthead = gmGet("gatkam_ghost_masthead", null) ?? gmGet("alchemy_ghost_masthead", true);
  var theaterSnap = gmGet("gatkam_theater_snap", null) ?? gmGet("alchemy_theater_snap", true);
  var vectorLock = gmGet("gatkam_vector_lock", null) ?? gmGet("vector_lockState", false);
  var channelLandscapeDB = parseJSONSafe(gmGet("gatkam_channel_landscape_db", null) ?? gmGet("vector_landscape_db_v63", null), {});
  var channelShortsDB = parseJSONSafe(gmGet("gatkam_channel_shorts_db", null) ?? gmGet("vector_shorts_db_v63", null), {});
  var defaultLandscape = parseJSONSafe(gmGet("gatkam_default_landscape", null), null);
  var defaultShorts = parseJSONSafe(gmGet("gatkam_default_shorts", null), null);
  var viewSource = { landscape: defaultLandscape ? "default" : "factory", shorts: defaultShorts ? "default" : "factory" };
  var viewDirty = { landscape: false, shorts: false };
  var markDirty = (kind) => {
    viewDirty[kind] = true;
  };
  var vectorPresetsDB = parseJSONSafe(gmGet("gatkam_vector_presets", null) ?? gmGet("vectorSmartVideoDB", null), { presets: { "Default Reset": { ...LANDSCAPE_DEFAULT } }, channels: {} });
  if (!vectorPresetsDB.presets)
    vectorPresetsDB.presets = { "Default Reset": { ...LANDSCAPE_DEFAULT } };
  if (!vectorPresetsDB.channels)
    vectorPresetsDB.channels = {};
  var LANDSCAPE_STORE = { key: "gatkam_channel_landscape_db", legacyKey: "vector_landscape_db_v63", mirror: true };
  var SHORTS_STORE = { key: "gatkam_channel_shorts_db", legacyKey: "vector_shorts_db_v63", mirror: true };
  var PRESETS_STORE = {
    key: "gatkam_vector_presets",
    legacyKey: "vectorSmartVideoDB",
    mirror: true,
    shape: (db) => {
      if (!db.presets)
        db.presets = { "Default Reset": { ...LANDSCAPE_DEFAULT } };
      if (!db.channels)
        db.channels = {};
      return db;
    }
  };
  function refreshViewStores() {
    channelLandscapeDB = readStored(LANDSCAPE_STORE, channelLandscapeDB);
    channelShortsDB = readStored(SHORTS_STORE, channelShortsDB);
    vectorPresetsDB = readStored(PRESETS_STORE, vectorPresetsDB);
    defaultLandscape = parseJSONSafe(gmGet("gatkam_default_landscape", null), defaultLandscape);
    defaultShorts = parseJSONSafe(gmGet("gatkam_default_shorts", null), defaultShorts);
  }
  var pickLandscape = (src) => {
    const out = { ...LANDSCAPE_DEFAULT };
    if (src) {
      for (const k of Object.keys(LANDSCAPE_DEFAULT))
        if (typeof src[k] === "number")
          out[k] = src[k];
    }
    return out;
  };
  var pickShorts = (src) => {
    const out = { ...SHORTS_DEFAULT };
    if (src) {
      for (const k of Object.keys(SHORTS_DEFAULT))
        if (typeof src[k] === "number")
          out[k] = src[k];
    }
    return out;
  };
  var landscapeFitOf = (src, fallback) => typeof src.smartFitLandscape === "boolean" ? src.smartFitLandscape : (src.zoom ?? 1) === 1 ? fallback : false;
  var shortsFitOf = (src, fallback) => typeof src.smartFitShorts === "boolean" ? src.smartFitShorts : fallback;
  var landscapeVec = pickLandscape(defaultLandscape);
  var shortsVec = pickShorts(defaultShorts);
  if (defaultLandscape)
    smartFitLandscape = landscapeFitOf(defaultLandscape, FACTORY_SMARTFIT_LANDSCAPE);
  if (defaultShorts)
    smartFitShorts = shortsFitOf(defaultShorts, FACTORY_SMARTFIT_SHORTS);
  shortsZoom = shortsVec.shortsZoom;
  var fitTimer = null;
  var lastVideoHooked = null;
  var theaterObserver = null;
  var observedFlexy = null;
  function isVerticalVideo(v) {
    const video = v || getMainVideo();
    if (getPageType() === "shorts")
      return true;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      return video.videoHeight > video.videoWidth;
    }
    return false;
  }
  function isSmartFitLandscapeEnabled() {
    return smartFitLandscape;
  }
  function setSmartFitLandscape(enabled) {
    smartFitLandscape = enabled;
    markDirty("landscape");
    if (enabled) {
      landscapeVec.zoom = 1;
      landscapeVec.x = 0;
      landscapeVec.y = 0;
      applyVectorCSS();
    }
    applySmartFit();
  }
  function isSmartFitShortsEnabled() {
    return smartFitShorts;
  }
  function setSmartFitShorts(enabled) {
    smartFitShorts = enabled;
    markDirty("shorts");
    applyVectorCSS();
    applySmartFit();
  }
  function isGhostMastheadEnabled() {
    return ghostMasthead;
  }
  function setGhostMasthead(enabled) {
    ghostMasthead = enabled;
    gmSet("gatkam_ghost_masthead", enabled);
    updateTheaterState();
  }
  function isTheaterSnapEnabled() {
    return theaterSnap;
  }
  function setTheaterSnap(enabled) {
    theaterSnap = enabled;
    gmSet("gatkam_theater_snap", enabled);
    updateTheaterState();
  }
  function isVectorLockEnabled() {
    return vectorLock;
  }
  function setVectorLock(enabled) {
    vectorLock = enabled;
    gmSet("gatkam_vector_lock", enabled);
    gmSet("vector_lockState", enabled);
  }
  function getLandscapeVector() {
    return landscapeVec;
  }
  function getShortsVector() {
    return shortsVec;
  }
  function setLandscapeValue(key, val) {
    landscapeVec[key] = val;
    if (key === "zoom" && val !== 1)
      smartFitLandscape = false;
    markDirty("landscape");
    applyVectorCSS();
  }
  function setShortsValue(key, val) {
    shortsVec[key] = val;
    if (key === "shortsZoom")
      shortsZoom = val;
    markDirty("shorts");
    applyVectorCSS();
  }
  function loadDefaultView(kind) {
    if (kind === "landscape") {
      Object.assign(landscapeVec, pickLandscape(defaultLandscape));
      smartFitLandscape = defaultLandscape ? landscapeFitOf(defaultLandscape, FACTORY_SMARTFIT_LANDSCAPE) : FACTORY_SMARTFIT_LANDSCAPE;
      viewSource.landscape = defaultLandscape ? "default" : "factory";
    } else {
      Object.assign(shortsVec, pickShorts(defaultShorts));
      smartFitShorts = defaultShorts ? shortsFitOf(defaultShorts, FACTORY_SMARTFIT_SHORTS) : FACTORY_SMARTFIT_SHORTS;
      shortsZoom = shortsVec.shortsZoom;
      viewSource.shorts = defaultShorts ? "default" : "factory";
    }
    viewDirty[kind] = false;
  }
  function saveViewForChannel(kind, channel = getChannelName()) {
    if (vectorLock) {
      showToast("\uD83D\uDD12", "Vector is locked across videos: unlock to save per channel");
      return false;
    }
    if (!channel) {
      showToast("⚠️", "Channel not detected yet");
      return false;
    }
    if (kind === "landscape") {
      channelLandscapeDB = updateStored(LANDSCAPE_STORE, channelLandscapeDB, (db) => {
        db[channel] = { ...landscapeVec, smartFitLandscape };
      });
    } else {
      channelShortsDB = updateStored(SHORTS_STORE, channelShortsDB, (db) => {
        db[channel] = { ...shortsVec, smartFitShorts };
      });
    }
    viewSource[kind] = "saved";
    viewDirty[kind] = false;
    showToast(kind === "landscape" ? "\uD83D\uDCD0" : "\uD83D\uDCF1", `Saved ${kind === "landscape" ? "long-form" : "Shorts"} view · ${channel}`);
    return true;
  }
  function makeViewMyDefault(kind) {
    if (kind === "landscape") {
      defaultLandscape = { ...landscapeVec, smartFitLandscape };
      gmSet("gatkam_default_landscape", defaultLandscape);
    } else {
      defaultShorts = { ...shortsVec, smartFitShorts };
      gmSet("gatkam_default_shorts", defaultShorts);
    }
    if (viewSource[kind] !== "saved" && viewSource[kind] !== "preset") {
      viewSource[kind] = "default";
      viewDirty[kind] = false;
    }
    showToast("⭐", `${kind === "landscape" ? "Long-form" : "Shorts"} default set for unsaved channels`);
  }
  function resetViewToDefault(kind, channel = getChannelName()) {
    if (channel) {
      if (kind === "landscape") {
        channelLandscapeDB = updateStored(LANDSCAPE_STORE, channelLandscapeDB, (db) => {
          delete db[channel];
        });
        vectorPresetsDB = updateStored(PRESETS_STORE, vectorPresetsDB, (db) => {
          delete db.channels[channel];
        });
      } else {
        channelShortsDB = updateStored(SHORTS_STORE, channelShortsDB, (db) => {
          delete db[channel];
        });
      }
    }
    loadDefaultView(kind);
    applyVectorCSS();
    applySmartFit();
  }
  function getViewStatus(kind) {
    const chan = getChannelName();
    const preset = kind === "landscape" && chan ? vectorPresetsDB.channels[chan] || null : null;
    return { channel: chan, source: viewSource[kind], dirty: viewDirty[kind], preset };
  }
  function hasCustomDefault(kind) {
    return kind === "landscape" ? !!defaultLandscape : !!defaultShorts;
  }
  function resetLandscapeVector() {
    const chan = getChannelName();
    resetViewToDefault("landscape", chan);
    showToast("\uD83D\uDCD0", chan ? `Long-form back to default (${chan})` : "Long-form back to default");
  }
  function clearAllChannelLandscapeVectors() {
    refreshViewStores();
    const count = new Set([...Object.keys(channelLandscapeDB), ...Object.keys(vectorPresetsDB.channels)]).size;
    channelLandscapeDB = updateStored(LANDSCAPE_STORE, channelLandscapeDB, clearMap);
    vectorPresetsDB = updateStored(PRESETS_STORE, vectorPresetsDB, (db) => {
      db.channels = {};
    });
    resetLandscapeVector();
    showToast("\uD83D\uDDD1", `Cleared all ${count} landscape overrides`);
    return count;
  }
  function resetShortsVector() {
    const chan = getChannelName();
    resetViewToDefault("shorts", chan);
    showToast("\uD83D\uDCF1", chan ? `Shorts back to default (${chan})` : "Shorts back to default");
  }
  function clearAllChannelShortsVectors() {
    refreshViewStores();
    const count = Object.keys(channelShortsDB).length;
    channelShortsDB = updateStored(SHORTS_STORE, channelShortsDB, clearMap);
    resetShortsVector();
    showToast("\uD83D\uDDD1", `Cleared all ${count} shorts overrides`);
    return count;
  }
  function getLandscapePresets() {
    return vectorPresetsDB.presets;
  }
  function saveLandscapePreset(name) {
    const clean = (name || "").trim();
    if (!clean)
      return false;
    vectorPresetsDB = updateStored(PRESETS_STORE, vectorPresetsDB, (db) => {
      db.presets[clean] = { ...landscapeVec, smartFitLandscape };
    });
    showToast("\uD83D\uDCD0", `Saved preset "${clean}"`);
    return true;
  }
  function loadLandscapePreset(name) {
    const p = vectorPresetsDB.presets[name];
    if (!p)
      return false;
    Object.assign(landscapeVec, pickLandscape(p));
    if (typeof p.smartFitLandscape === "boolean")
      smartFitLandscape = p.smartFitLandscape;
    else if (landscapeVec.zoom !== 1)
      smartFitLandscape = false;
    markDirty("landscape");
    applyVectorCSS();
    applySmartFit();
    showToast("\uD83D\uDCD0", `Loaded preset "${name}"`);
    return true;
  }
  function deleteLandscapePreset(name) {
    if (!name || !vectorPresetsDB.presets[name])
      return false;
    vectorPresetsDB = updateStored(PRESETS_STORE, vectorPresetsDB, (db) => {
      delete db.presets[name];
      for (const c of Object.keys(db.channels)) {
        if (db.channels[c] === name)
          delete db.channels[c];
      }
    });
    showToast("\uD83D\uDDD1", `Deleted preset "${name}"`);
    return true;
  }
  function linkChannelToPreset(chan, presetName) {
    if (!chan || !presetName || !vectorPresetsDB.presets[presetName])
      return false;
    vectorPresetsDB = updateStored(PRESETS_STORE, vectorPresetsDB, (db) => {
      db.channels[chan] = presetName;
    });
    channelLandscapeDB = updateStored(LANDSCAPE_STORE, channelLandscapeDB, (db) => {
      delete db[chan];
    });
    loadLandscapePreset(presetName);
    viewSource.landscape = "preset";
    viewDirty.landscape = false;
    showToast("\uD83D\uDD17", `Linked ${chan} ➔ ${presetName}`);
    return true;
  }
  function getLandscapeChannelStatus() {
    const chan = getChannelName();
    if (!chan)
      return { channel: null, isSaved: false, preset: null };
    const isSaved = !!channelLandscapeDB[chan];
    const preset = vectorPresetsDB.channels[chan] || null;
    return { channel: chan, isSaved, preset };
  }
  function getShortsChannelStatus() {
    const chan = getChannelName();
    if (!chan)
      return { channel: null, isSaved: false };
    const isSaved = !!channelShortsDB[chan];
    return { channel: chan, isSaved };
  }
  function applyChannelVectorsOnNavigate(attempt = 0, targetVid = null, waitAttempt = 0) {
    const expectedVid = targetVid || getUrlVideoId();
    if (expectedVid && (attempt > 0 || waitAttempt > 0)) {
      const curVid = getUrlVideoId();
      if (curVid && curVid !== expectedVid)
        return;
    }
    if (vectorLock) {
      applyVectorCSS();
      applySmartFit();
      return;
    }
    if (expectedVid && getPageType() === "watch") {
      let playerVid = null;
      try {
        playerVid = getMainPlayer()?.getVideoData?.()?.video_id || null;
      } catch (_) {}
      const flexyVid = document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") || null;
      if (playerVid && playerVid !== expectedVid || flexyVid && flexyVid !== expectedVid) {
        if (waitAttempt < 30)
          setTimeout(() => applyChannelVectorsOnNavigate(attempt, expectedVid, waitAttempt + 1), 400);
        return;
      }
    }
    const chan = getChannelName();
    if (!chan) {
      if (attempt < 10 && (getPageType() === "watch" || getPageType() === "shorts")) {
        setTimeout(() => applyChannelVectorsOnNavigate(attempt + 1, expectedVid, waitAttempt), 300);
        return;
      }
      loadDefaultView("landscape");
      loadDefaultView("shorts");
      applyVectorCSS();
      applySmartFit();
      return;
    }
    const savedL = channelLandscapeDB[chan];
    const presetName = vectorPresetsDB.channels[chan];
    const preset = presetName ? vectorPresetsDB.presets[presetName] : null;
    if (savedL) {
      Object.assign(landscapeVec, pickLandscape(savedL));
      smartFitLandscape = landscapeFitOf(savedL, FACTORY_SMARTFIT_LANDSCAPE);
      viewSource.landscape = "saved";
      viewDirty.landscape = false;
    } else if (preset) {
      Object.assign(landscapeVec, pickLandscape(preset));
      smartFitLandscape = landscapeFitOf(preset, FACTORY_SMARTFIT_LANDSCAPE);
      viewSource.landscape = "preset";
      viewDirty.landscape = false;
    } else {
      loadDefaultView("landscape");
    }
    const savedS = channelShortsDB[chan];
    if (savedS) {
      Object.assign(shortsVec, pickShorts(savedS));
      smartFitShorts = shortsFitOf(savedS, FACTORY_SMARTFIT_SHORTS);
      shortsZoom = shortsVec.shortsZoom;
      viewSource.shorts = "saved";
      viewDirty.shorts = false;
    } else {
      loadDefaultView("shorts");
    }
    applyVectorCSS();
    applySmartFit();
    if (savedL || preset || savedS) {
      const v = getMainVideo();
      const known = !!(v && v.videoWidth && v.videoHeight);
      if (known && isVerticalVideo(v)) {
        if (savedS)
          showToast("\uD83D\uDCF1", `Shorts ${shortsVec.shortsZoom.toFixed(2)}× · ${chan}`);
      } else if (known) {
        if (savedL || preset)
          showToast("\uD83D\uDCD0", `${preset && !savedL ? `Preset "${presetName}"` : "Saved view"} · ${chan}`);
      } else if (savedL || preset) {
        showToast("\uD83D\uDCD0", `${preset && !savedL ? `Preset "${presetName}"` : "Saved view"} · ${chan}`);
      }
    }
  }
  function applyVectorCSS() {
    if (typeof document === "undefined")
      return;
    const root = document.documentElement;
    if (!root)
      return;
    const v = getMainVideo();
    const isVert = isVerticalVideo(v);
    const setProp = (k, val) => {
      if (root.style?.setProperty) {
        root.style.setProperty(k, val);
      } else if (root.style) {
        root.style[k] = val;
      }
    };
    if (isVert) {
      setProp("--gatkam-shorts-zoom", String(shortsVec.shortsZoom));
      setProp("--gatkam-shorts-x", `${shortsVec.shortsX}px`);
      setProp("--gatkam-shorts-y", `${shortsVec.shortsY}px`);
      setProp("--gatkam-shorts-bright", `${shortsVec.shortsBright}%`);
      setProp("--gatkam-shorts-cont", `${shortsVec.shortsCont}%`);
      setProp("--gatkam-shorts-sat", `${shortsVec.shortsSat}%`);
      const isFiltered = shortsVec.shortsBright !== 100 || shortsVec.shortsCont !== 100 || shortsVec.shortsSat !== 100;
      const isShifted = shortsVec.shortsX !== 0 || shortsVec.shortsY !== 0 || shortsVec.shortsZoom !== 1;
      root.classList?.remove("gatkam-vector-colored", "gatkam-vector-shifted");
      root.classList?.toggle("gatkam-shorts-colored", isFiltered);
      root.classList?.toggle("gatkam-shorts-shifted", isShifted);
    } else {
      setProp("--gatkam-vec-zoom", String(landscapeVec.zoom));
      setProp("--gatkam-vec-x", `${landscapeVec.x}px`);
      setProp("--gatkam-vec-y", `${landscapeVec.y}px`);
      setProp("--gatkam-vec-bright", `${landscapeVec.bright}%`);
      setProp("--gatkam-vec-cont", `${landscapeVec.cont}%`);
      setProp("--gatkam-vec-sat", `${landscapeVec.sat}%`);
      const isFiltered = landscapeVec.bright !== 100 || landscapeVec.cont !== 100 || landscapeVec.sat !== 100;
      const isShifted = landscapeVec.x !== 0 || landscapeVec.y !== 0 || landscapeVec.zoom !== 1;
      root.classList?.remove("gatkam-shorts-colored", "gatkam-shorts-shifted");
      root.classList?.toggle("gatkam-vector-colored", isFiltered);
      root.classList?.toggle("gatkam-vector-shifted", isShifted);
    }
  }
  function scheduleSmartFit() {
    if (fitTimer)
      cancelAnimationFrame(fitTimer);
    fitTimer = requestAnimationFrame(() => {
      fitTimer = null;
      applySmartFit();
    });
  }
  var resizeFitTimer = null;
  function scheduleResizeFit() {
    if (resizeFitTimer)
      cancelAnimationFrame(resizeFitTimer);
    resizeFitTimer = requestAnimationFrame(() => {
      resizeFitTimer = null;
      applySmartFit({ snap: false });
    });
  }
  var playerResizeObserver = null;
  var observedPlayer = null;
  var fitListenersHooked = false;
  var wasTheater = false;
  var snapVid;
  var snappedThisVideo = false;
  var userScrolledSinceOpen = false;
  var ownScrollUntil = 0;
  var scrollWatchHooked = false;
  function shouldTheaterSnap(s) {
    if (!s.enabled || !s.isTheater)
      return false;
    if (s.enteringTheater)
      return true;
    return !s.snappedThisVideo && !s.userScrolled;
  }
  function updateTheaterState(snap = true) {
    const root = document.documentElement;
    if (!root)
      return false;
    const flexy = document.querySelector("ytd-watch-flexy");
    const isTheater = getPageType() === "watch" && !!flexy?.hasAttribute("theater");
    root.classList.toggle("gatkam-theater", isTheater);
    root.classList.toggle("gatkam-ghost", ghostMasthead);
    root.classList.toggle("gatkam-theater-snap", theaterSnap);
    if (typeof window !== "undefined") {
      if (!scrollWatchHooked && typeof window.addEventListener === "function") {
        scrollWatchHooked = true;
        window.addEventListener("scroll", () => {
          if (performance.now() > ownScrollUntil && window.scrollY > 40)
            userScrolledSinceOpen = true;
        }, { passive: true });
      }
      const vid = getUrlVideoId();
      if (vid !== snapVid) {
        snapVid = vid;
        snappedThisVideo = false;
        userScrolledSinceOpen = false;
      }
      const enteringTheater = isTheater && !wasTheater;
      if (snap && shouldTheaterSnap({ enabled: theaterSnap, isTheater, enteringTheater, snappedThisVideo, userScrolled: userScrolledSinceOpen })) {
        snappedThisVideo = true;
        ownScrollUntil = performance.now() + 300;
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    }
    wasTheater = isTheater;
    return isTheater;
  }
  function updatePlaybackState() {
    const root = document.documentElement;
    if (!root)
      return;
    const v = getMainVideo();
    const playing = getPageType() === "watch" && !!v && !v.paused && !v.ended;
    root.classList.toggle("gatkam-playing", playing);
    if (!playing)
      root.classList.remove("gatkam-mast-hover");
  }
  function ensureMastheadSensor() {
    if (!document.body)
      return;
    if (!document.getElementById("gatkam-mast-sensor")) {
      const sensor = el("div", { id: "gatkam-mast-sensor" });
      sensor.addEventListener("mouseenter", () => document.documentElement.classList.add("gatkam-mast-hover"));
      document.body.appendChild(sensor);
      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("mousemove", (e) => {
          if (e.clientY > 65 && document.documentElement.classList.contains("gatkam-mast-hover")) {
            const mast = document.getElementById("masthead-container");
            if (!mast || !mast.contains(e.target)) {
              document.documentElement.classList.remove("gatkam-mast-hover");
            }
          }
        }, { passive: true });
      }
    }
    const mast = document.getElementById("masthead-container");
    if (mast && !mast.__gatkam_hover__) {
      mast.__gatkam_hover__ = true;
      mast.addEventListener("mouseenter", () => document.documentElement.classList.add("gatkam-mast-hover"));
      mast.addEventListener("mouseleave", () => document.documentElement.classList.remove("gatkam-mast-hover"));
    }
  }
  function hookVideoEvents() {
    const v = getMainVideo();
    if (!v || v === lastVideoHooked)
      return;
    lastVideoHooked = v;
    v.addEventListener("loadedmetadata", scheduleSmartFit);
    v.addEventListener("resize", scheduleSmartFit);
    v.addEventListener("play", updatePlaybackState);
    v.addEventListener("pause", updatePlaybackState);
    v.addEventListener("ended", updatePlaybackState);
    const flexy = document.querySelector("ytd-watch-flexy");
    if (flexy && flexy !== observedFlexy) {
      observedFlexy = flexy;
      if (theaterObserver)
        theaterObserver.disconnect();
      theaterObserver = new MutationObserver(() => {
        updateTheaterState();
        scheduleSmartFit();
      });
      theaterObserver.observe(flexy, { attributes: true, attributeFilter: ["theater"] });
    }
  }
  function hookFitTriggers() {
    const player = getMainPlayer();
    if (player && player !== observedPlayer && typeof ResizeObserver !== "undefined") {
      observedPlayer = player;
      if (playerResizeObserver)
        playerResizeObserver.disconnect();
      playerResizeObserver = new ResizeObserver(() => scheduleResizeFit());
      playerResizeObserver.observe(player);
    }
    if (!fitListenersHooked && typeof document.addEventListener === "function") {
      fitListenersHooked = true;
      document.addEventListener("fullscreenchange", scheduleResizeFit);
      document.addEventListener("gatkam-director-changed", scheduleResizeFit);
    }
  }
  function applySmartFit(opts = {}) {
    const root = document.documentElement;
    if (!root)
      return;
    updateTheaterState(opts.snap !== false);
    ensureMastheadSensor();
    hookVideoEvents();
    hookFitTriggers();
    updatePlaybackState();
    const v = getMainVideo();
    const player = getMainPlayer();
    if (root.classList.contains("gatkam-director-active")) {
      root.classList.remove("gatkam-smartfit-active", "gatkam-smartfit-cover", "gatkam-smartfit-contain", "gatkam-shorts-fit");
      return;
    }
    if (!v || !player || !v.videoWidth || !v.videoHeight)
      return;
    const vertical = isVerticalVideo(v);
    if (vertical) {
      root.classList.remove("gatkam-smartfit-active", "gatkam-smartfit-cover", "gatkam-smartfit-contain");
      if (smartFitShorts) {
        root.classList.add("gatkam-shorts-fit");
        applyVectorCSS();
      } else {
        root.classList.remove("gatkam-shorts-fit");
      }
      return;
    }
    root.classList.remove("gatkam-shorts-fit");
    if (!smartFitLandscape) {
      root.classList.remove("gatkam-smartfit-active", "gatkam-smartfit-cover", "gatkam-smartfit-contain");
      applyVectorCSS();
      return;
    }
    const page = getPageType();
    if (page === "watch") {
      const pw = player.clientWidth || player.offsetWidth || window.innerWidth;
      const ph = player.clientHeight || player.offsetHeight || window.innerHeight;
      if (pw > 0 && ph > 0) {
        const vAspect = v.videoWidth / v.videoHeight;
        const pAspect = pw / ph;
        const aspectMismatch = pAspect > vAspect + 0.008;
        root.classList.add("gatkam-smartfit-active");
        root.classList.toggle("gatkam-smartfit-cover", aspectMismatch);
        root.classList.toggle("gatkam-smartfit-contain", !aspectMismatch);
      }
    } else {
      root.classList.remove("gatkam-smartfit-active", "gatkam-smartfit-cover", "gatkam-smartfit-contain");
    }
    applyVectorCSS();
  }
  function injectDisplayStyles() {
    injectStyles("gatkam-display-styles", `
        /* Smooth-speed Experiment D (off by default): a near-1 opacity keeps the main video off the hardware
           overlay plane (MPO), to test Chromium's overlay stutter when fps x speed is far above the refresh rate.
           Costs some GPU power; removed again unless the logs show it helps. */
        html.gatkam-exp-off-plane #movie_player video.html5-main-video {
            opacity: 0.999 !important;
        }

        /* Theater Mode 100vh & Masthead Overrides */
        ytd-watch-flexy[theater] {
            --ytd-masthead-height: 0px !important;
            --ytd-toolbar-height: 0px !important;
        }
        ytd-watch-flexy[theater],
        html.gatkam-theater ytd-page-manager,
        html.gatkam-theater #page-manager {
            margin-top: 0 !important;
            padding-top: 0 !important;
            scroll-margin-top: 0px !important;
        }
        ytd-watch-flexy[theater] #full-bleed-container.ytd-watch-flexy,
        ytd-watch-flexy[theater] #player-full-bleed-container.ytd-watch-flexy,
        ytd-watch-flexy[theater] #full-bleed-container,
        ytd-watch-flexy[theater] #player-full-bleed-container {
            height: 100vh !important;
            max-height: 100vh !important;
            min-height: 100vh !important;
            margin-top: 0 !important;
            padding-top: 0 !important;
            background: #000 !important;
        }
        html.gatkam-theater #movie_player {
            background: #000 !important;
        }
        html.gatkam-theater #cinematics,
        #cinematics.ytd-watch-flexy {
            display: none !important;
            visibility: hidden !important;
        }

        /* Ghost Masthead Autohide */
        html.gatkam-ghost.gatkam-theater #masthead-container {
            position: fixed !important;
            top: 0 !important;
            width: 100% !important;
            z-index: 2020 !important;
            transition: opacity 0.25s ease, transform 0.25s ease !important;
        }
        html.gatkam-ghost.gatkam-theater.gatkam-playing:not(.gatkam-mast-hover) #masthead-container {
            opacity: 0 !important;
            pointer-events: none !important;
            transform: translateY(-100%) !important;
        }
        #gatkam-mast-sensor {
            display: none;
        }
        html.gatkam-ghost.gatkam-theater.gatkam-playing #gatkam-mast-sensor {
            display: block;
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 10px;
            z-index: 2021;
            background: transparent;
        }

        /* SmartFit Zero-Pillarbox Rules (scoped with :not(.gatkam-director-active)) */
        html.gatkam-smartfit-cover:not(.gatkam-director-active) #movie_player .html5-video-container,
        html.gatkam-smartfit-contain:not(.gatkam-director-active) #movie_player .html5-video-container {
            width: 100% !important;
            height: 100% !important;
            left: 0 !important;
            top: 0 !important;
        }
        html.gatkam-smartfit-cover:not(.gatkam-director-active) #movie_player video.html5-main-video {
            object-fit: cover !important;
            width: 100% !important;
            height: 100% !important;
            left: 0 !important;
            top: 0 !important;
        }
        html.gatkam-smartfit-contain:not(.gatkam-director-active) #movie_player video.html5-main-video {
            object-fit: contain !important;
            width: 100% !important;
            height: 100% !important;
            left: 0 !important;
            top: 0 !important;
        }

        /* Landscape Vector Shift & Transform */
        html.gatkam-vector-shifted:not(.gatkam-director-active) #movie_player video.html5-main-video {
            transform: translate(var(--gatkam-vec-x, 0px), var(--gatkam-vec-y, 0px)) scale(var(--gatkam-vec-zoom, 1)) !important;
        }

        /* Landscape Color Adjustments */
        html.gatkam-vector-colored:not(.gatkam-director-active) #movie_player video.html5-main-video {
            filter: brightness(var(--gatkam-vec-bright, 100%)) contrast(var(--gatkam-vec-cont, 100%)) saturate(var(--gatkam-vec-sat, 100%)) !important;
        }

        /* Vertical / Shorts SmartFit Zoom, Shift & Color Filters */
        html.gatkam-shorts-fit:not(.gatkam-director-active) #movie_player video.html5-main-video {
            transform: translate(var(--gatkam-shorts-x, 0px), var(--gatkam-shorts-y, 0px)) scale(var(--gatkam-shorts-zoom, 1.25)) !important;
            transform-origin: center center !important;
        }
        html.gatkam-shorts-colored:not(.gatkam-director-active) #movie_player video.html5-main-video {
            filter: brightness(var(--gatkam-shorts-bright, 100%)) contrast(var(--gatkam-shorts-cont, 100%)) saturate(var(--gatkam-shorts-sat, 100%)) !important;
        }

        /* Theater Snap-To-Top */
        html.gatkam-theater-snap.gatkam-theater {
            scroll-behavior: auto !important;
        }

        /* Ghost UI: Unobtrusive autohiding top controls during playback */
        #movie_player.ytp-autohide .ytp-chrome-top {
            opacity: 0;
            transition: opacity 0.25s ease-out;
        }
        #movie_player:hover .ytp-chrome-top {
            opacity: 1;
        }
    `);
  }

  // src/playback/quality.ts
  var QUALITY_ORDER = ["hd4320", "highres", "hd2880", "hd2160", "hd1440", "hd1080", "hd720", "large", "medium", "small", "tiny"];
  var qualityCeilingEnabled = gmGet("gatkam_quality_lock", null) ?? gmGet("alchemy_quality_lock", true);
  var adaptive4kGuard = gmGet("gatkam_adaptive_4k_guard", null) ?? gmGet("alchemy_adaptive_4k_guard", false);
  var steppedDownForVideo = null;
  var stallCount = 0;
  var stallTimer = null;
  var lastAppliedQuality = { vid: "", q: "", ts: 0 };
  function isQualityLockEnabled() {
    return qualityCeilingEnabled;
  }
  function setQualityLock(enabled) {
    qualityCeilingEnabled = enabled;
    gmSet("gatkam_quality_lock", enabled);
    if (enabled)
      applyQualityCeiling(0, true);
  }
  function rewritePlayerFlags(serialized) {
    if (typeof serialized !== "string" || !serialized)
      return serialized;
    const map = new Map;
    for (const pair of serialized.split("&")) {
      if (!pair)
        continue;
      const i = pair.indexOf("=");
      map.set(i < 0 ? pair : pair.slice(0, i), i < 0 ? "" : pair.slice(i + 1));
    }
    map.set("enable_server_driven_readahead", "false");
    if (isNoDowngradeOn()) {
      for (const [k, v] of Object.entries(NO_DOWNGRADE_FLAGS))
        map.set(k, v);
    }
    if (getCodecPref() === "av1") {
      for (const [k, v] of Object.entries(PREFER_AV1_FLAGS))
        map.set(k, v);
    }
    return Array.from(map, ([k, v]) => `${k}=${v}`).join("&");
  }
  function patchPlayerConfigs(configs) {
    if (!configs || typeof configs !== "object")
      return;
    for (const cfg of Object.values(configs)) {
      if (cfg && typeof cfg.serializedExperimentFlags === "string") {
        cfg.serializedExperimentFlags = rewritePlayerFlags(cfg.serializedExperimentFlags);
      }
    }
  }
  function wrapYtcfgSet(origSet) {
    if (typeof origSet !== "function" || origSet.__gatkam_full_speed__)
      return origSet;
    const wrapped = function(a, b) {
      try {
        if (a === "WEB_PLAYER_CONTEXT_CONFIGS")
          patchPlayerConfigs(b);
        else if (a && typeof a === "object" && a.WEB_PLAYER_CONTEXT_CONFIGS)
          patchPlayerConfigs(a.WEB_PLAYER_CONTEXT_CONFIGS);
      } catch (_) {}
      return origSet.apply(this, arguments);
    };
    wrapped.__gatkam_full_speed__ = true;
    return wrapped;
  }
  function patchYtcfgObject(yt) {
    if (!yt || typeof yt !== "object")
      return yt;
    try {
      if (typeof yt.get === "function")
        patchPlayerConfigs(yt.get("WEB_PLAYER_CONTEXT_CONFIGS"));
      if (typeof yt.d === "function")
        patchPlayerConfigs(yt.d()?.WEB_PLAYER_CONTEXT_CONFIGS);
      if (yt.data_?.WEB_PLAYER_CONTEXT_CONFIGS)
        patchPlayerConfigs(yt.data_.WEB_PLAYER_CONTEXT_CONFIGS);
      const win = pWindow;
      if (win?.yt?.config_?.WEB_PLAYER_CONTEXT_CONFIGS)
        patchPlayerConfigs(win.yt.config_.WEB_PLAYER_CONTEXT_CONFIGS);
      if (win?.ytplayer?.web_player_context_configs)
        patchPlayerConfigs(win.ytplayer.web_player_context_configs);
      if (typeof win?.ytplayer?.config?.args?.serialized_experiment_flags === "string") {
        win.ytplayer.config.args.serialized_experiment_flags = rewritePlayerFlags(win.ytplayer.config.args.serialized_experiment_flags);
      }
      if (typeof yt.set === "function") {
        yt.set = wrapYtcfgSet(yt.set);
      } else if (!yt.__gatkam_set_trapped__) {
        yt.__gatkam_set_trapped__ = true;
        let internalSet;
        Object.defineProperty(yt, "set", {
          configurable: true,
          enumerable: true,
          get: () => internalSet,
          set: (fn) => {
            internalSet = wrapYtcfgSet(fn);
          }
        });
      }
    } catch (_) {}
    return yt;
  }
  function patchYtcfg() {
    const win = pWindow;
    if (!win)
      return;
    try {
      if (win.ytcfg) {
        patchYtcfgObject(win.ytcfg);
      } else if (!win.__gatkam_ytcfg_trapped__) {
        win.__gatkam_ytcfg_trapped__ = true;
        let internalYtcfg;
        Object.defineProperty(win, "ytcfg", {
          configurable: true,
          enumerable: true,
          get: () => internalYtcfg,
          set: (val) => {
            internalYtcfg = patchYtcfgObject(val);
          }
        });
      }
      if (typeof document !== "undefined" && typeof document.addEventListener === "function" && !document.__gatkam_ytcfg_repatch__) {
        document.__gatkam_ytcfg_repatch__ = true;
        const repatch = () => patchYtcfgObject(pWindow.ytcfg);
        document.addEventListener("readystatechange", repatch, true);
        document.addEventListener("DOMContentLoaded", repatch, true);
      }
    } catch (_) {}
    if (qualityCeilingEnabled && typeof localStorage !== "undefined") {
      try {
        const now = Date.now();
        localStorage.setItem("yt-player-quality", JSON.stringify({
          data: JSON.stringify({ quality: 4320, previousQuality: 4320 }),
          expiration: now + 365 * 24 * 60 * 60 * 1000,
          creation: now
        }));
      } catch (_) {}
    }
  }
  function getTargetBestQuality(player) {
    try {
      const levels = (player?.getAvailableQualityLevels?.() || []).filter((q) => q !== "auto");
      if (!levels.length)
        return null;
      const best = QUALITY_ORDER.find((q) => levels.includes(q)) || levels[0];
      const isOver1440p = best === "hd4320" || best === "highres" || best === "hd2880" || best === "hd2160";
      const curVid = getUrlVideoId();
      const shouldCap1440p = isOver1440p && adaptive4kGuard && getTargetRate() >= 1.25 && Boolean(curVid && steppedDownForVideo === curVid);
      if (shouldCap1440p) {
        if (levels.includes("hd1440"))
          return "hd1440";
        if (levels.includes("hd1080"))
          return "hd1080";
      }
      return best;
    } catch (_) {
      return null;
    }
  }
  function applyQualityCeiling(attempt = 0, force = false) {
    if (!qualityCeilingEnabled || getPageType() !== "watch" || isAdShowing())
      return;
    const player = getMainPlayer();
    if (!player) {
      if (attempt < 10)
        setTimeout(() => applyQualityCeiling(attempt + 1, force), 300);
      return;
    }
    const targetQ = getTargetBestQuality(player);
    if (!targetQ) {
      if (attempt < 10)
        setTimeout(() => applyQualityCeiling(attempt + 1, force), 300);
      return;
    }
    const vid = getUrlVideoId() || "";
    try {
      const curQ = player.getPlaybackQuality?.();
      if (curQ !== targetQ || force) {
        const recentlyApplied = !force && lastAppliedQuality.vid === vid && lastAppliedQuality.q === targetQ && performance.now() - lastAppliedQuality.ts < 3000;
        if (!recentlyApplied) {
          lastAppliedQuality = { vid, q: targetQ, ts: performance.now() };
          try {
            document.dispatchEvent(new CustomEvent("gatkam-quality-forced", { detail: { from: curQ, to: targetQ } }));
          } catch (_) {}
          if (typeof player.setPlaybackQualityRange === "function") {
            player.setPlaybackQualityRange(targetQ, targetQ);
          }
          if (typeof player.setPlaybackQuality === "function") {
            player.setPlaybackQuality(targetQ);
          }
        }
      }
    } catch (_) {}
  }
  function handleVideoStall() {
    if (!adaptive4kGuard || getPageType() !== "watch" || isAdShowing())
      return;
    const rate = getTargetRate();
    if (rate < 1.25)
      return;
    const v = getMainVideo();
    if (!v || v.seeking || v.paused || v.currentTime < 1)
      return;
    if (stallTimer)
      clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      const curV = getMainVideo();
      if (curV && !curV.paused && !curV.seeking && curV.readyState < 3 && (getForwardBufferRunway(curV) ?? 0) < 0.6) {
        stallCount++;
        const vid = getUrlVideoId();
        if (stallCount >= 2 && vid && steppedDownForVideo !== vid) {
          steppedDownForVideo = vid;
          applyQualityCeiling(0, true);
          showToast("\uD83D\uDEE1️", "Stall Guard: Stepped 4K → 1440p");
        }
      }
    }, 500);
  }
  var CALM_DIP_MS = 5000;
  var belowSince = null;
  var lastDisturbance = -Infinity;
  var markQualityDisturbance = (now = performance.now()) => {
    lastDisturbance = now;
  };
  function shouldReforceQuality(isBelow, now) {
    if (!isBelow) {
      belowSince = null;
      return false;
    }
    if (belowSince === null)
      belowSince = now;
    if (now - belowSince >= CALM_DIP_MS && now - lastDisturbance >= CALM_DIP_MS) {
      belowSince = null;
      return true;
    }
    return false;
  }
  function enforceQualityWatchdog() {
    if (!qualityCeilingEnabled || getPageType() !== "watch" || isAdShowing())
      return;
    const v = getMainVideo();
    if (!v || v.paused || v.ended)
      return;
    const player = getMainPlayer();
    const curQ = player?.getPlaybackQuality?.();
    const targetQ = getTargetBestQuality(player);
    const vid = getUrlVideoId();
    const isBelow = !!(targetQ && curQ && curQ !== targetQ && curQ !== "unknown" && (!vid || steppedDownForVideo !== vid));
    if (isQualityCalmOn()) {
      if (shouldReforceQuality(isBelow, performance.now()))
        applyQualityCeiling(0, false);
      return;
    }
    if (isBelow)
      applyQualityCeiling(0, false);
  }
  function initQualityEngine() {
    patchYtcfg();
    const hookVideo = () => {
      const v = getMainVideo();
      if (v && !v.__gatkam_quality_hooked__) {
        v.__gatkam_quality_hooked__ = true;
        v.addEventListener("loadedmetadata", () => applyQualityCeiling(0, true), { passive: true });
        v.addEventListener("waiting", handleVideoStall);
        v.addEventListener("stalled", handleVideoStall);
        v.addEventListener("playing", () => {
          if (stallTimer)
            clearTimeout(stallTimer);
          if (!isQualityCalmOn())
            applyQualityCeiling(0);
        });
        v.addEventListener("ratechange", () => markQualityDisturbance(), { passive: true });
        v.addEventListener("seeking", () => markQualityDisturbance(), { passive: true });
      }
    };
    onNavigate(({ page }) => {
      if (page === "watch") {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
        stallCount = 0;
        steppedDownForVideo = null;
        belowSince = null;
        hookVideo();
        applyQualityCeiling(0);
      }
    });
    hookVideo();
    if (typeof window !== "undefined") {
      window.addEventListener("load", hookVideo);
    }
  }

  // src/playback/stallrescue.ts
  var NUDGE_AFTER_MS = 5000;
  var NUDGE_GAP_MS = 20000;
  var HOLD_AFTER_STALLS = 2;
  var HOLD_TARGET_S = 20;
  var HOLD_FLAT_MS = 3000;
  var HOLD_MAX_MS = 30000;
  var MIN_COUNTED_STALL_MS = 1000;
  var enabled3 = gmGet("gatkam_stall_rescue", true) !== false;
  var isStallRescueEnabled = () => enabled3;
  function setStallRescueEnabled(on) {
    enabled3 = !!on;
    gmSet("gatkam_stall_rescue", enabled3);
    if (!enabled3)
      endHold("off");
    showToast("\uD83D\uDEDF", `Stall Rescue ${enabled3 ? "ON" : "OFF"}`);
  }
  var shouldNudge = (stallMs, noNewDataMs, sinceNudgeMs) => stallMs >= NUDGE_AFTER_MS && noNewDataMs >= NUDGE_AFTER_MS && sinceNudgeMs >= NUDGE_GAP_MS;
  var shouldHold = (stallsThisVideo) => stallsThisVideo >= HOLD_AFTER_STALLS;
  function holdDoneReason(runway, heldMs, flatMs) {
    if ((runway ?? 0) >= HOLD_TARGET_S)
      return "target";
    if (heldMs >= HOLD_MAX_MS)
      return "max";
    if (heldMs >= HOLD_FLAT_MS && flatMs >= HOLD_FLAT_MS)
      return "flat";
    return null;
  }
  var nowMs2 = () => typeof performance !== "undefined" ? performance.now() : Date.now();
  var emit = (detail) => {
    try {
      document.dispatchEvent(new CustomEvent("gatkam-stall-rescue", { detail }));
    } catch (_) {}
  };
  var vid = null;
  var stallsThisVideo = 0;
  var stallStartAt = 0;
  var lastBufEnd = 0;
  var dataAt = 0;
  var lastNudgeAt = -Infinity;
  var ownSeekUntil = 0;
  var ownPlayUntil = 0;
  var ownPauseUntil = 0;
  var hold = null;
  var timer = null;
  var hooked = null;
  var bufferedEnd = (v) => (v.currentTime || 0) + (getForwardBufferRunway(v) ?? 0);
  var inScope = () => enabled3 && getPageType() === "watch" && !isAdShowing();
  function ensureTimer() {
    if (!timer)
      timer = setInterval(tick, 1000);
  }
  function stopTimerIfIdle() {
    if (timer && !stallStartAt && !hold) {
      clearInterval(timer);
      timer = null;
    }
  }
  function tick() {
    const v = hooked;
    if (!v)
      return;
    const now = nowMs2();
    if (hold) {
      tickHold(v, now);
      return;
    }
    if (!stallStartAt) {
      stopTimerIfIdle();
      return;
    }
    if (!inScope() || v.paused) {
      stallStartAt = 0;
      stopTimerIfIdle();
      return;
    }
    const end = bufferedEnd(v);
    if (Math.abs(end - lastBufEnd) > 0.05) {
      lastBufEnd = end;
      dataAt = now;
    }
    if (shouldNudge(now - stallStartAt, now - dataAt, now - lastNudgeAt))
      nudge(v, now);
  }
  function nudge(v, now) {
    lastNudgeAt = now;
    dataAt = now;
    const t = v.currentTime || 0;
    emit({ type: "nudge", stallMs: Math.round(now - stallStartAt), at: Math.round(t * 10) / 10 });
    ownSeekUntil = now + 3000;
    try {
      const player = getMainPlayer();
      if (typeof player?.seekTo === "function")
        player.seekTo(t, true);
      else
        v.currentTime = t;
    } catch (_) {}
    showToast("\uD83D\uDEDF", "Stall Rescue: re-requested a stuck download", 3000);
  }
  function startHold(v, now) {
    const runway = getForwardBufferRunway(v) ?? 0;
    hold = { startedAt: now, runway, grewAt: now };
    ownPauseUntil = now + 1500;
    try {
      const player = getMainPlayer();
      if (typeof player?.pauseVideo === "function")
        player.pauseVideo();
      else
        v.pause();
    } catch (_) {}
    emit({ type: "hold_start", runway, stalls: stallsThisVideo });
    showToast("⏳", `Buffering ahead ${Math.floor(runway)}/${HOLD_TARGET_S} s (slow video server; press play to skip)`, 2500);
    ensureTimer();
  }
  function tickHold(v, now) {
    if (!hold)
      return;
    const runway = getForwardBufferRunway(v) ?? 0;
    if (runway > hold.runway + 0.2) {
      hold.runway = runway;
      hold.grewAt = now;
    }
    const reason = holdDoneReason(runway, now - hold.startedAt, now - hold.grewAt);
    if (reason) {
      endHold(reason);
      return;
    }
    showToast("⏳", `Buffering ahead ${Math.floor(runway)}/${HOLD_TARGET_S} s (slow video server; press play to skip)`, 2500);
  }
  function endHold(reason, resume = true) {
    if (!hold)
      return;
    const h = hold;
    hold = null;
    const v = hooked;
    const runway = v ? getForwardBufferRunway(v) ?? 0 : 0;
    emit({ type: "hold_end", reason, heldMs: Math.round(nowMs2() - h.startedAt), runway });
    if (resume && reason !== "user" && v && v.paused) {
      ownPlayUntil = nowMs2() + 1500;
      try {
        const player = getMainPlayer();
        if (typeof player?.playVideo === "function")
          player.playVideo();
        else
          v.play()?.catch?.(() => {});
      } catch (_) {}
      showToast("▶️", `Resumed with ${Math.floor(runway)} s buffered`, 1800);
    }
    stopTimerIfIdle();
  }
  var onWaiting2 = () => {
    const v = hooked;
    if (!v || hold || stallStartAt || v.seeking || v.paused || (v.currentTime || 0) < 1 || !inScope())
      return;
    const now = nowMs2();
    stallStartAt = now;
    dataAt = now;
    lastBufEnd = bufferedEnd(v);
    ensureTimer();
  };
  var onPlaying2 = () => {
    const v = hooked;
    if (!v || !stallStartAt)
      return;
    const now = nowMs2();
    const ms = now - stallStartAt;
    stallStartAt = 0;
    if (ms >= MIN_COUNTED_STALL_MS)
      stallsThisVideo++;
    if (ms >= MIN_COUNTED_STALL_MS && inScope() && shouldHold(stallsThisVideo))
      startHold(v, now);
    stopTimerIfIdle();
  };
  var onPlay = () => {
    if (nowMs2() < ownPlayUntil)
      return;
    if (hold)
      endHold("user");
  };
  var onPause = () => {
    if (nowMs2() < ownPauseUntil)
      return;
    stallStartAt = 0;
    stopTimerIfIdle();
  };
  var onSeeking2 = () => {
    if (nowMs2() < ownSeekUntil)
      return;
    stallStartAt = 0;
    if (hold)
      endHold("seek", false);
    stopTimerIfIdle();
  };
  var onEmptied = () => {
    stallStartAt = 0;
    if (hold)
      endHold("source", false);
    stopTimerIfIdle();
  };
  function hookVideo2(v) {
    if (!v || v === hooked)
      return;
    unhookVideo2();
    hooked = v;
    v.addEventListener("waiting", onWaiting2);
    v.addEventListener("playing", onPlaying2);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("seeking", onSeeking2);
    v.addEventListener("emptied", onEmptied);
  }
  function unhookVideo2() {
    const v = hooked;
    if (!v)
      return;
    v.removeEventListener("waiting", onWaiting2);
    v.removeEventListener("playing", onPlaying2);
    v.removeEventListener("play", onPlay);
    v.removeEventListener("pause", onPause);
    v.removeEventListener("seeking", onSeeking2);
    v.removeEventListener("emptied", onEmptied);
    hooked = null;
  }
  var started = false;
  function initStallRescue() {
    if (started || typeof document === "undefined" || typeof window === "undefined")
      return;
    started = true;
    onNavigate(({ page, videoId }) => {
      if (page !== "watch") {
        endHold("nav", true);
        stallStartAt = 0;
        stopTimerIfIdle();
        return;
      }
      if (videoId !== vid) {
        endHold("nav", false);
        vid = videoId;
        stallsThisVideo = 0;
        stallStartAt = 0;
        lastNudgeAt = -Infinity;
        ownPlayUntil = 0;
        ownPauseUntil = 0;
        stopTimerIfIdle();
      }
      hookVideo2(getMainVideo());
      setTimeout(() => hookVideo2(getMainVideo()), 1000);
    });
    hookVideo2(getMainVideo());
    window.addEventListener("load", () => hookVideo2(getMainVideo()));
    if (!vid)
      vid = getUrlVideoId();
  }

  // src/modules/sponsor.ts
  var SEGMENT_CATEGORIES = [
    { id: "sponsor", label: "Sponsor", color: "#00d2ff", def: "skip", tip: "Paid promotion" },
    { id: "selfpromo", label: "Self-promo", color: "#facc15", def: "skip", tip: "Their own merch, Patreon, other channels" },
    { id: "interaction", label: "Interaction reminder", color: "#c026d3", def: "show", tip: '"Like and subscribe"' },
    { id: "intro", label: "Intro", color: "#22c55e", def: "show", tip: "Intro animation or title card" },
    { id: "outro", label: "Outro / end cards", color: "#6366f1", def: "show", tip: "Credits and end screen" },
    { id: "preview", label: "Preview / recap", color: "#14b8a6", def: "show", tip: '"Coming up..." or "Last time..."' },
    { id: "hook", label: "Hook / greeting", color: "#f472b6", def: "show", tip: 'Teaser or "Hey guys, today..." opening' },
    { id: "music_offtopic", label: "Music: non-music part", color: "#fb923c", def: "show", tip: "Talking parts in music videos" },
    { id: "filler", label: "Filler / tangent", color: "#a855f7", def: "off", tip: "Off-topic jokes and tangents (SponsorBlock calls this one aggressive)" }
  ];
  var CATEGORY_BY_ID = new Map(SEGMENT_CATEGORIES.map((c) => [c.id, c]));
  var MODES_KEY = "gatkam_sponsor_categories";
  function modeOf(category, modes) {
    const m = modes[category];
    if (m === "skip" || m === "show" || m === "off")
      return m;
    return CATEGORY_BY_ID.get(category)?.def ?? "off";
  }
  var categoryLabel = (id) => CATEGORY_BY_ID.get(id)?.label ?? id;
  var actionOf = (s) => s.action ?? "skip";
  var visibleSegments = (segs, modes, extras = { mute: false, poi: false, chapters: false }) => segs.filter((s) => {
    const a = actionOf(s);
    if (a === "skip")
      return modeOf(s.category, modes) !== "off";
    if (a === "mute")
      return extras.mute && modeOf(s.category, modes) !== "off";
    if (a === "poi")
      return extras.poi;
    if (a === "chapter")
      return !!extras.chapters;
    return false;
  });
  var segmentsToSkip = (segs, modes) => segs.filter((s) => actionOf(s) === "skip" && modeOf(s.category, modes) === "skip");
  var segmentsToMute = (segs, modes) => segs.filter((s) => actionOf(s) === "mute" && modeOf(s.category, modes) !== "off");
  var highlightOf = (segs) => segs.find((s) => actionOf(s) === "poi") ?? null;
  var chaptersOf = (segs) => segs.filter((s) => actionOf(s) === "chapter");
  var fullLabelOf = (segs, modes) => segs.find((s) => actionOf(s) === "full" && (s.category === "exclusive_access" || modeOf(s.category, modes) !== "off")) ?? null;
  var FULL_LABELS = { exclusive_access: "Exclusive access", sponsor: "Sponsored", selfpromo: "Self-promo" };
  var fullLabelName = (category) => FULL_LABELS[category] ?? categoryLabel(category);
  function skippableAfter(segs, ct) {
    let total = 0;
    let reach = ct;
    for (const s of [...segs].sort((a, b) => a.start - b.start)) {
      const from = Math.max(s.start, reach);
      if (s.end > from) {
        total += s.end - from;
        reach = s.end;
      }
    }
    return total;
  }
  function parseSegments(data, vid) {
    if (!Array.isArray(data))
      return [];
    const list = data.length && Array.isArray(data[0]?.segments) ? data.find((v) => v?.videoID === vid)?.segments ?? [] : data;
    return list.filter((d) => {
      if (!d || !Array.isArray(d.segment) || !Number.isFinite(d.segment[0]) || !Number.isFinite(d.segment[1]))
        return false;
      const a = d.actionType || "skip";
      if (a === "skip" || a === "mute" || a === "chapter")
        return d.segment[1] > d.segment[0];
      return a === "poi" || a === "full";
    }).map((d) => {
      const desc = typeof d.description === "string" && d.description.trim() ? d.description.trim() : undefined;
      return {
        start: d.segment[0],
        end: d.segment[1],
        category: d.category || "sponsor",
        uuid: d.UUID || `${d.segment[0]}-${d.segment[1]}`,
        action: d.actionType || "skip",
        ...desc ? { description: desc } : {}
      };
    }).sort((a, b) => a.start - b.start);
  }
  async function hashPrefix(vid) {
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(vid));
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 5);
    } catch (_) {
      return null;
    }
  }
  var readModes = () => {
    const m = gmGet(MODES_KEY, null);
    return m && typeof m === "object" && !Array.isArray(m) ? m : {};
  };
  var categoryModes = readModes();
  var getCategoryMode = (id) => modeOf(id, categoryModes);
  function setCategoryMode(id, mode) {
    categoryModes = { ...readModes(), [id]: mode };
    gmSet(MODES_KEY, categoryModes);
    lastSkippedUUID = null;
    const v = getMainVideo();
    if (v)
      checkSponsorMute(v);
    renderSponsorMarkers(true);
  }
  var sponsorSkipEnabled = gmGet("gatkam_sponsor_skip", null) ?? gmGet("alchemy_sponsor_skip", true);
  var sbMuteEnabled = gmGet("gatkam_sb_mute", false) === true;
  var sbHighlightEnabled = gmGet("gatkam_sb_highlight", false) === true;
  var sbFullLabelEnabled = gmGet("gatkam_sb_full_label", true) !== false;
  var sbChaptersEnabled = gmGet("gatkam_sb_chapters", false) === true;
  var extras = () => ({ mute: sbMuteEnabled, poi: sbHighlightEnabled, chapters: sbChaptersEnabled });
  var isSbMuteEnabled = () => sbMuteEnabled;
  var isSbHighlightEnabled = () => sbHighlightEnabled;
  var isSbFullLabelEnabled = () => sbFullLabelEnabled;
  var isSbChaptersEnabled = () => sbChaptersEnabled;
  function setSbMute(v) {
    sbMuteEnabled = v;
    gmSet("gatkam_sb_mute", v);
    if (!v)
      releaseMute();
    renderSponsorMarkers(true);
  }
  function setSbHighlight(v) {
    sbHighlightEnabled = v;
    gmSet("gatkam_sb_highlight", v);
    renderSponsorMarkers(true);
  }
  function setSbFullLabel(v) {
    sbFullLabelEnabled = v;
    gmSet("gatkam_sb_full_label", v);
    renderSponsorMarkers(true);
  }
  function setSbChapters(v) {
    sbChaptersEnabled = v;
    gmSet("gatkam_sb_chapters", v);
    renderSponsorMarkers(true);
  }
  var progressBarEnabled = gmGet("gatkam_progress_bar", null) ?? gmGet("alchemy_progress_bar", true);
  var remainingTimeEnabled = gmGet("gatkam_remaining_time", null) ?? gmGet("alchemy_remaining_time", true);
  var sponsorSegments = [];
  var currentVideoId2 = null;
  var lastSkippedUUID = null;
  var sponsorCache = new Map;
  var progBarEl = null;
  var progBufEl = null;
  var progFillEl = null;
  var progSponsorEl = null;
  var remTimeSpanEl = null;
  var lastProgFill = -1;
  var lastProgBuf = -1;
  var lastRemainingSec = -1;
  var lastRemainingRate = 0;
  function isSponsorSkipEnabled() {
    return sponsorSkipEnabled;
  }
  function setSponsorSkip(v) {
    sponsorSkipEnabled = v;
    gmSet("gatkam_sponsor_skip", v);
    if (!v)
      releaseMute();
    renderSponsorMarkers(true);
  }
  function isProgressBarEnabled() {
    return progressBarEnabled;
  }
  function setProgressBar(v) {
    progressBarEnabled = v;
    gmSet("gatkam_progress_bar", v);
    if (!v) {
      progBarEl?.remove();
      progBarEl = null;
    }
  }
  function isRemainingTimeEnabled() {
    return remainingTimeEnabled;
  }
  function setRemainingTime(v) {
    remainingTimeEnabled = v;
    gmSet("gatkam_remaining_time", v);
    if (!v && remTimeSpanEl)
      remTimeSpanEl.textContent = "";
  }
  async function fetchSponsorSegments(vid) {
    if (!vid || vid === currentVideoId2)
      return;
    currentVideoId2 = vid;
    lastSkippedUUID = null;
    if (sponsorCache.has(vid)) {
      sponsorSegments = sponsorCache.get(vid) || [];
      renderSponsorMarkers(true);
      return;
    }
    sponsorSegments = [];
    renderSponsorMarkers(true);
    const cats = encodeURIComponent(JSON.stringify([...SEGMENT_CATEGORIES.map((c) => c.id), "poi_highlight", "exclusive_access", "chapter"]));
    const acts = encodeURIComponent(JSON.stringify(["skip", "mute", "poi", "full", "chapter"]));
    const prefix = await hashPrefix(vid);
    if (vid !== currentVideoId2)
      return;
    const url = prefix ? `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${cats}&actionTypes=${acts}` : `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(vid)}&categories=${cats}&actionTypes=${acts}`;
    const applyReply = (data) => {
      const parsed = parseSegments(data, vid);
      sponsorCache.set(vid, parsed);
      if (vid !== currentVideoId2)
        return;
      sponsorSegments = parsed;
      renderSponsorMarkers(true);
    };
    const viaFetch = async () => {
      try {
        const resp = await fetch(url);
        if (resp.ok)
          applyReply(await resp.json());
        else if (resp.status === 404)
          applyReply([]);
      } catch (_) {}
    };
    try {
      if (typeof GM_xmlhttpRequest === "function") {
        GM_xmlhttpRequest({
          method: "GET",
          url,
          timeout: 8000,
          onload: (res) => {
            try {
              if (res.status >= 200 && res.status < 300)
                applyReply(JSON.parse(res.responseText));
              else if (res.status === 404)
                applyReply([]);
            } catch (_) {}
          },
          onerror: () => {
            viaFetch();
          },
          ontimeout: () => {
            viaFetch();
          }
        });
      } else {
        await viaFetch();
      }
    } catch (_) {
      await viaFetch();
    }
  }
  function populateMarkerBox(box, duration, sig, forceRepaint = false) {
    if (!box)
      return;
    if (forceRepaint)
      box.dataset.signature = "";
    const shown = visibleSegments(sponsorSegments, categoryModes, extras());
    if (!sponsorSkipEnabled || !duration || duration <= 0 || !isFinite(duration) || !shown.length) {
      emptyElement(box);
      box.dataset.signature = "";
      return;
    }
    if (box.dataset.signature === sig)
      return;
    box.dataset.signature = sig;
    emptyElement(box);
    for (const seg of shown) {
      const left = Math.max(0, Math.min(100, seg.start / duration * 100));
      const action = seg.action ?? "skip";
      if (action === "poi") {
        box.appendChild(el("div", { class: "gatkam-sponsor-bar poi", style: { left: `${left.toFixed(2)}%`, width: "3px" } }));
        continue;
      }
      if (action === "chapter") {
        const label = seg.description ? `${seg.description} (${formatClock(seg.start)})` : `Chapter (${formatClock(seg.start)})`;
        box.appendChild(el("div", { class: "gatkam-sponsor-bar chapter", title: label, style: { left: `${left.toFixed(2)}%`, width: "2px" } }));
        continue;
      }
      const width = Math.max(0.2, Math.min(100 - left, (seg.end - seg.start) / duration * 100));
      box.appendChild(el("div", {
        class: `gatkam-sponsor-bar ${seg.category} ${action === "mute" ? "mute" : modeOf(seg.category, categoryModes)}`,
        style: { left: `${left.toFixed(2)}%`, width: `${width.toFixed(2)}%` }
      }));
    }
  }
  function injectSponsorPills() {
    if (typeof document === "undefined")
      return;
    const existing = document.getElementById("gatkam-sb-pills");
    const on = sponsorSkipEnabled && getPageType() === "watch";
    const hl = on && sbHighlightEnabled ? highlightOf(sponsorSegments) : null;
    const full = on && sbFullLabelEnabled ? fullLabelOf(sponsorSegments, categoryModes) : null;
    const chapters = on && sbChaptersEnabled ? chaptersOf(sponsorSegments) : [];
    if (!hl && !full && !chapters.length) {
      existing?.remove();
      return;
    }
    const container = document.querySelector("ytd-watch-metadata #actions #top-level-buttons-computed") || document.querySelector("#actions-inner #top-level-buttons-computed");
    if (!container)
      return;
    const sig = `${currentVideoId2}|${hl ? hl.start.toFixed(1) : ""}|${full ? full.category : ""}|${chapters.length}`;
    if (existing && existing.parentElement === container && existing.dataset.sig === sig)
      return;
    existing?.remove();
    const pills = [];
    if (hl) {
      const at = hl.start;
      pills.push(el("button", {
        class: "gatkam-action-pill",
        title: "SponsorBlock highlight: the part people marked as the point of the video",
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          const p = getMainPlayer();
          if (typeof p?.seekTo === "function")
            p.seekTo(at, true);
          else {
            const v = getMainVideo();
            if (v)
              v.currentTime = at;
          }
        }
      }, [el("span", { class: "gatkam-pill-label", text: `⭐ Highlight ${formatClock(at)}` })]));
    }
    if (chapters.length) {
      pills.push(el("button", {
        class: "gatkam-action-pill",
        title: "SponsorBlock chapters: click to jump to the next chapter",
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          const v = getMainVideo();
          const ct = v?.currentTime ?? 0;
          const next = chapters.find((c) => c.start > ct + 1) ?? chapters[0];
          const p = getMainPlayer();
          if (typeof p?.seekTo === "function")
            p.seekTo(next.start, true);
          else if (v)
            v.currentTime = next.start;
          showToast("\uD83D\uDCD6", next.description ? `${next.description} (${formatClock(next.start)})` : `Chapter ${formatClock(next.start)}`);
        }
      }, [el("span", { class: "gatkam-pill-label", text: `\uD83D\uDCD6 Chapters (${chapters.length})` })]));
    }
    if (full) {
      pills.push(el("span", {
        class: "gatkam-action-pill gatkam-sb-full",
        title: "SponsorBlock: the whole video is labelled this way"
      }, [el("span", { class: "gatkam-pill-label", text: `\uD83C\uDFF7 Whole video: ${fullLabelName(full.category)}` })]));
    }
    const wrap = el("div", { id: "gatkam-sb-pills", style: { display: "inline-flex", gap: "6px" } }, pills);
    wrap.dataset.sig = sig;
    container.insertBefore(wrap, container.firstChild);
  }
  var mutedByUs = false;
  function releaseMute() {
    if (!mutedByUs)
      return;
    mutedByUs = false;
    const p = getMainPlayer();
    try {
      if (typeof p?.unMute === "function")
        p.unMute();
      else {
        const v = getMainVideo();
        if (v)
          v.muted = false;
      }
    } catch (_) {}
  }
  function checkSponsorMute(v) {
    if (!sponsorSkipEnabled || !sbMuteEnabled || isAdShowing()) {
      releaseMute();
      return;
    }
    const ct = v.currentTime;
    const seg = segmentsToMute(sponsorSegments, categoryModes).find((s) => ct >= s.start && ct < s.end);
    if (seg && !mutedByUs) {
      const p = getMainPlayer();
      const already = typeof p?.isMuted === "function" ? p.isMuted() : v.muted;
      if (already)
        return;
      if (typeof p?.mute === "function")
        p.mute();
      else
        v.muted = true;
      mutedByUs = true;
      showToast("\uD83D\uDD07", `Muted ${categoryLabel(seg.category)}`);
    } else if (seg && mutedByUs) {
      const p = getMainPlayer();
      const muted = typeof p?.isMuted === "function" ? p.isMuted() : v.muted;
      if (!muted)
        mutedByUs = false;
    } else if (!seg && mutedByUs) {
      releaseMute();
    }
  }
  function renderSponsorMarkers(forceRepaint = false) {
    const v = getMainVideo();
    const duration = v?.duration || 0;
    const bar = document.querySelector("#movie_player .ytp-progress-bar");
    let box = document.getElementById("gatkam-sponsor-markers");
    injectSponsorPills();
    const shown = visibleSegments(sponsorSegments, categoryModes, extras());
    const sig = sponsorSkipEnabled && duration > 0 && isFinite(duration) && shown.length ? shown.map((s) => `${s.category}/${s.action ?? "skip"}/${modeOf(s.category, categoryModes)}:${s.start.toFixed(1)}-${s.end.toFixed(1)}`).join("|") + `@${duration.toFixed(0)}` : "";
    if (sponsorSkipEnabled && bar && duration > 0 && isFinite(duration) && shown.length) {
      if (!box || box.parentElement !== bar) {
        box?.remove();
        box = el("div", { id: "gatkam-sponsor-markers" });
        bar.appendChild(box);
      }
      populateMarkerBox(box, duration, sig, forceRepaint);
    } else if (box) {
      emptyElement(box);
      box.dataset.signature = "";
    }
    ensureProgressBar();
    if (progSponsorEl)
      populateMarkerBox(progSponsorEl, duration, sig, forceRepaint);
  }
  function ensureProgressBar() {
    const player = getMainPlayer();
    if (!progressBarEnabled || getPageType() !== "watch" || !player) {
      progBarEl?.remove();
      progBarEl = progBufEl = progFillEl = progSponsorEl = null;
      return null;
    }
    if (progBarEl && progBarEl.isConnected && progBarEl.parentElement === player) {
      return progBarEl;
    }
    document.getElementById("gatkam-progress")?.remove();
    progBufEl = el("div", { id: "gatkam-progress-buf" });
    progFillEl = el("div", { id: "gatkam-progress-fill" });
    progSponsorEl = el("div", { id: "gatkam-progress-sponsors" });
    progBarEl = el("div", { id: "gatkam-progress" }, [progBufEl, progFillEl, progSponsorEl]);
    player.appendChild(progBarEl);
    lastProgFill = -1;
    lastProgBuf = -1;
    return progBarEl;
  }
  function updateProgressBar(v) {
    if (!progressBarEnabled || getPageType() !== "watch" || isAdShowing())
      return;
    const player = progBarEl?.parentElement || getMainPlayer();
    if (!player || !player.classList.contains("ytp-autohide"))
      return;
    if (!progBarEl || !progBarEl.isConnected)
      ensureProgressBar();
    if (!progBarEl || !v || !isFinite(v.duration) || v.duration <= 0)
      return;
    const frac = Math.min(1, v.currentTime / v.duration);
    let bufEnd = 0;
    try {
      for (let i = 0;i < v.buffered.length; i++) {
        if (v.buffered.start(i) <= v.currentTime + 0.5)
          bufEnd = Math.max(bufEnd, v.buffered.end(i));
      }
    } catch (_) {}
    const bufFrac = Math.min(1, bufEnd / v.duration);
    if (Math.abs(bufFrac - lastProgBuf) >= 0.002 && progBufEl) {
      lastProgBuf = bufFrac;
      progBufEl.style.transform = `scaleX(${bufFrac.toFixed(4)})`;
    }
    if (Math.abs(frac - lastProgFill) >= 0.001 && progFillEl) {
      lastProgFill = frac;
      progFillEl.style.transform = `scaleX(${frac.toFixed(4)})`;
    }
  }
  function checkSponsorSkip(v) {
    if (!sponsorSkipEnabled || isAdShowing() || !sponsorSegments.length)
      return;
    const ct = v.currentTime;
    for (const seg of segmentsToSkip(sponsorSegments, categoryModes)) {
      if (ct >= seg.start && ct < seg.end - 0.2) {
        if (lastSkippedUUID === seg.uuid)
          return;
        lastSkippedUUID = seg.uuid;
        v.currentTime = seg.end;
        showToast("⚡", `Skipped ${categoryLabel(seg.category)}`);
        return;
      }
      if (lastSkippedUUID === seg.uuid && (ct < seg.start - 1.5 || ct > seg.end + 1.5)) {
        lastSkippedUUID = null;
      }
    }
  }
  function formatClock(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  }
  function updateRemainingTime(v) {
    if (!remainingTimeEnabled || getPageType() !== "watch" || isAdShowing()) {
      if (remTimeSpanEl)
        remTimeSpanEl.textContent = "";
      lastRemainingSec = -1;
      return;
    }
    const duration = v.duration;
    if (!duration || !isFinite(duration))
      return;
    const ct = v.currentTime;
    const skippable = sponsorSkipEnabled && sponsorSegments.length ? skippableAfter(segmentsToSkip(sponsorSegments, categoryModes), ct) : 0;
    const rate = getTargetRate() || v.playbackRate || 1;
    const remaining = Math.max(0, duration - ct - skippable) / rate;
    const remSec = Math.floor(remaining);
    if (remSec === lastRemainingSec && Math.abs(rate - lastRemainingRate) < 0.01 && remTimeSpanEl?.isConnected)
      return;
    lastRemainingSec = remSec;
    lastRemainingRate = rate;
    if (!remTimeSpanEl || !remTimeSpanEl.isConnected) {
      const host = document.querySelector("#movie_player .ytp-time-display");
      if (!host)
        return;
      document.getElementById("gatkam-remaining-time")?.remove();
      remTimeSpanEl = el("span", {
        id: "gatkam-remaining-time",
        title: `Remaining time adjusted for current playback speed (${rate.toFixed(2)}×)`
      });
      host.appendChild(remTimeSpanEl);
    }
    remTimeSpanEl.textContent = ` (-${formatClock(remaining)} @ ${rate.toFixed(2)}×)`;
  }
  function initSponsorModule() {
    injectStyles("gatkam-sponsor-styles", `
        #gatkam-progress {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            height: 3px;
            background: rgba(255, 255, 255, 0.15);
            pointer-events: none;
            z-index: 99990;
            opacity: 0;
            transition: opacity 0.25s ease;
        }
        #movie_player.ytp-autohide #gatkam-progress {
            opacity: 1;
        }
        #gatkam-progress-buf, #gatkam-progress-fill {
            position: absolute;
            inset: 0;
            transform-origin: left center;
            transform: scaleX(0);
            will-change: transform;
        }
        #gatkam-progress-buf {
            background: rgba(255, 255, 255, 0.35);
        }
        #gatkam-progress-fill {
            background: #38bdf8;
        }
        #gatkam-progress-sponsors, #gatkam-sponsor-markers {
            position: absolute;
            inset: 0;
            pointer-events: none;
            z-index: 2;
        }
        .gatkam-sponsor-bar {
            position: absolute;
            top: 0;
            bottom: 0;
            pointer-events: none;
            border-radius: 1px;
            opacity: 0.9;
        }
        ${SEGMENT_CATEGORIES.map((c) => `.gatkam-sponsor-bar.${c.id} { background: ${c.color}; }`).join(`
        `)}
        /* Shown but not skipped: fainter, so the bar tells you what will be skipped */
        .gatkam-sponsor-bar.show { opacity: 0.45; }
        .gatkam-sponsor-bar.mute { background-image: repeating-linear-gradient(45deg, rgba(0,0,0,0.45) 0 3px, transparent 3px 6px); }
        .gatkam-sponsor-bar.poi { background: #fbbf24; opacity: 1; }
        .gatkam-sponsor-bar.chapter { background: rgba(255, 255, 255, 0.85); opacity: 0.9; }
        .gatkam-sb-full { cursor: default; }
        #gatkam-remaining-time {
            color: #38bdf8;
            font-size: 11px;
            margin-left: 6px;
            font-weight: 600;
        }
    `);
    const hookVideo = () => {
      const v = getMainVideo();
      if (v && !v.__gatkam_sponsor_hooked__) {
        v.__gatkam_sponsor_hooked__ = true;
        v.addEventListener("timeupdate", () => {
          checkSponsorSkip(v);
          checkSponsorMute(v);
          updateProgressBar(v);
          updateRemainingTime(v);
        });
        v.addEventListener("loadedmetadata", () => renderSponsorMarkers(true));
      }
    };
    onNavigate(({ page, videoId }) => {
      categoryModes = readModes();
      releaseMute();
      if (page === "watch" && videoId) {
        hookVideo();
        fetchSponsorSegments(videoId);
      } else {
        currentVideoId2 = null;
        sponsorSegments = [];
        renderSponsorMarkers(true);
      }
    });
    hookVideo();
    if (typeof window !== "undefined") {
      window.addEventListener("load", hookVideo);
      window.addEventListener("pagehide", releaseMute);
    }
  }

  // src/modules/feed-styles.ts
  function injectFeedStyles(cardSel) {
    injectStyles("gatkam-feed-core-styles", `
        /* 1. Ultrawide 5-6 Column Feed Grid */
        html.gatkam-feed-density ytd-rich-grid-renderer,
        body.gatkam-feed-density ytd-rich-grid-renderer {
            --ytd-rich-grid-items-per-row: 5 !important;
            --ytd-rich-grid-posts-per-row: 4 !important;
            --ytd-rich-grid-slate-aggregates-per-row: 5 !important;
            max-width: 98% !important;
            margin: 0 auto !important;
            width: 98% !important;
        }
        html.gatkam-feed-density ytd-rich-grid-renderer #contents,
        body.gatkam-feed-density ytd-rich-grid-renderer #contents {
            max-width: 100% !important;
            width: 100% !important;
        }
        html.gatkam-feed-density ytd-rich-item-renderer,
        body.gatkam-feed-density ytd-rich-item-renderer {
            width: calc(100% / var(--ytd-rich-grid-items-per-row, 5) - var(--ytd-rich-grid-item-margin, 16px)) !important;
            margin-left: calc(var(--ytd-rich-grid-item-margin, 16px) / 2) !important;
            margin-right: calc(var(--ytd-rich-grid-item-margin, 16px) / 2) !important;
            margin-bottom: 24px !important;
        }
        @media (min-width: 2200px) {
            html.gatkam-feed-density ytd-rich-grid-renderer,
            body.gatkam-feed-density ytd-rich-grid-renderer {
                --ytd-rich-grid-items-per-row: 6 !important;
            }
            html.gatkam-feed-density ytd-rich-item-renderer,
            body.gatkam-feed-density ytd-rich-item-renderer {
                width: calc(100% / 6 - var(--ytd-rich-grid-item-margin, 16px)) !important;
            }
        }

        /* 2. Hide Watched & Watched Only */
        html.gatkam-hide-watched:not(.gatkam-page-history) [data-gatkam-watched],
        body.gatkam-hide-watched:not(.gatkam-page-history) [data-gatkam-watched] {
            display: none !important;
        }
        html.gatkam-watched-only:not(.gatkam-page-history) ytd-rich-item-renderer:not(:has([data-gatkam-watched])):not([data-gatkam-watched]),
        html.gatkam-watched-only:not(.gatkam-page-history) ytd-video-renderer:not([data-gatkam-watched]),
        html.gatkam-watched-only:not(.gatkam-page-history) ytd-compact-video-renderer:not([data-gatkam-watched]),
        html.gatkam-watched-only:not(.gatkam-page-history) ytd-grid-video-renderer:not([data-gatkam-watched]),
        html.gatkam-watched-only:not(.gatkam-page-history) yt-lockup-view-model:not([data-gatkam-watched]),
        body.gatkam-watched-only:not(.gatkam-page-history) ytd-rich-item-renderer:not(:has([data-gatkam-watched])):not([data-gatkam-watched]),
        body.gatkam-watched-only:not(.gatkam-page-history) ytd-video-renderer:not([data-gatkam-watched]),
        body.gatkam-watched-only:not(.gatkam-page-history) ytd-compact-video-renderer:not([data-gatkam-watched]),
        body.gatkam-watched-only:not(.gatkam-page-history) ytd-grid-video-renderer:not([data-gatkam-watched]),
        body.gatkam-watched-only:not(.gatkam-page-history) yt-lockup-view-model:not([data-gatkam-watched]) {
            display: none !important;
        }

        /* 3. Favorites Only Mode */
        html.gatkam-favs-only.gatkam-page-home ytd-rich-item-renderer:not(:has([class*="gatkam-rarity-mythic"], [class*="gatkam-rarity-legendary"], [class*="gatkam-rarity-epic"])),
        html.gatkam-favs-only.gatkam-page-subs ytd-rich-item-renderer:not(:has([class*="gatkam-rarity-mythic"], [class*="gatkam-rarity-legendary"], [class*="gatkam-rarity-epic"])),
        body.gatkam-favs-only.gatkam-page-home ytd-rich-item-renderer:not(:has([class*="gatkam-rarity-mythic"], [class*="gatkam-rarity-legendary"], [class*="gatkam-rarity-epic"])),
        body.gatkam-favs-only.gatkam-page-subs ytd-rich-item-renderer:not(:has([class*="gatkam-rarity-mythic"], [class*="gatkam-rarity-legendary"], [class*="gatkam-rarity-epic"])) {
            display: none !important;
        }

        /* 4. Keyword Blocker Hiding */
        [data-gatkam-keyword-hidden] {
            display: none !important;
        }

        /* 5. Pure Subscriptions & De-clutter */
        html.gatkam-subs-pure.gatkam-page-subs ytd-rich-section-renderer,
        html.gatkam-subs-pure.gatkam-page-subs ytd-reel-shelf-renderer,
        html.gatkam-subs-pure.gatkam-page-subs ytd-post-renderer,
        html.gatkam-subs-pure.gatkam-page-subs grid-shelf-view-model,
        body.gatkam-subs-pure.gatkam-page-subs ytd-rich-section-renderer,
        body.gatkam-subs-pure.gatkam-page-subs ytd-reel-shelf-renderer,
        body.gatkam-subs-pure.gatkam-page-subs ytd-post-renderer,
        body.gatkam-subs-pure.gatkam-page-subs grid-shelf-view-model,
        html.gatkam-subs-pure.gatkam-page-subs ytm-shorts-lockup-view-model,
        body.gatkam-subs-pure.gatkam-page-subs ytm-shorts-lockup-view-model {
            display: none !important;
        }

        /* "Purge Shorts Shelves in Feed" (gatkam-declutter): the switch existed but these rules were lost in the
           port from youtube-alchemy, so it did nothing. Shorts shelves are grid-shelf-view-model holding
           ytm-shorts-lockup-view-model items (checked live 2026-10-27); home sections, reels, playables, posts. */
        html.gatkam-declutter ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
        html.gatkam-declutter ytd-rich-section-renderer:has(ytd-reel-shelf-renderer),
        html.gatkam-declutter ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model),
        html.gatkam-declutter ytd-reel-shelf-renderer,
        html.gatkam-declutter grid-shelf-view-model:has(ytm-shorts-lockup-view-model),
        html.gatkam-declutter ytd-rich-section-renderer:has(#playables-feed),
        html.gatkam-declutter ytd-rich-section-renderer:has(ytd-post-renderer) {
            display: none !important;
        }

        /* 5. Thumbnail FX & Positioning */
        /* Not a#thumbnail: it is already absolute, and forcing it relative drops the image below ytd-thumbnail's
           spacer, showing a blank box with the thumbnail under it (older search cards, checked live 2026-11-09). */
        .gatkam-badge-host:not(#thumbnail) { position: relative !important; }

        /* Watch History Badges (Pills) */
        .gatkam-watch-badge {
            position: absolute;
            top: 6px;
            left: 6px;
            z-index: 12;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 3px 8px;
            border-radius: 6px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 11px;
            font-weight: 700;
            color: #f8fafc;
            background: rgba(15, 23, 42, 0.92);
            border: 1px solid rgba(255, 255, 255, 0.16);
            pointer-events: none;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
        }
        .gatkam-watch-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            box-shadow: 0 0 6px currentColor;
        }
        html.gatkam-hide-watch-badges .gatkam-watch-badge { display: none !important; }

        /* True Watch Time Overlay (⚡ MM:SS) */
        .gatkam-true-time-badge {
            position: absolute;
            bottom: 6px;
            right: 6px;
            z-index: 12;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 6px;
            border-radius: 4px;
            font-family: monospace;
            font-size: 11px;
            font-weight: 800;
            color: #38bdf8;
            background: rgba(15, 23, 42, 0.94);
            border: 1px solid rgba(56, 189, 248, 0.5);
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.6);
            pointer-events: none;
        }
        html.gatkam-hide-true-time .gatkam-true-time-badge { display: none !important; }

        /* 6. Fortnite Rarity Dynamic Rails & Shimmer */
        @keyframes gatkam-mythic-shimmer {
            0% { background-position: -200% 0; }
            100% { background-position: 200% 0; }
        }
        [class*="gatkam-rarity-"] { position: relative; }
        [class*="gatkam-rarity-"]::before {
            content: '';
            position: absolute;
            left: 0;
            right: 0;
            top: 0;
            height: 3.5px;
            z-index: 12;
            pointer-events: none;
            border-radius: 8px 8px 0 0;
        }
        .gatkam-rarity-mythic::before {
            background: linear-gradient(90deg, #ffe600 0%, #ff007f 50%, #ffe600 100%);
            background-size: 200% 100%;
            box-shadow: 0 1px 10px rgba(255, 230, 0, 0.8);
            animation: gatkam-mythic-shimmer 3s ease infinite;
        }
        html.gatkam-hide-shimmer .gatkam-rarity-mythic::before {
            animation: none !important;
            background: linear-gradient(90deg, #ffe600, #ffb700);
        }
        .gatkam-rarity-legendary::before {
            background: linear-gradient(90deg, #f97316, #ea580c);
            box-shadow: 0 1px 8px rgba(249, 115, 22, 0.75);
        }
        .gatkam-rarity-epic::before {
            background: linear-gradient(90deg, #a855f7, #7e22ce);
            box-shadow: 0 1px 8px rgba(168, 85, 247, 0.75);
        }
        .gatkam-rarity-rare::before {
            background: #00d2ff;
            box-shadow: 0 1px 6px rgba(0, 210, 255, 0.65);
        }
        .gatkam-rarity-uncommon::before {
            background: #22c55e;
            box-shadow: 0 1px 5px rgba(34, 197, 94, 0.6);
        }
        html.gatkam-hide-rarity [class*="gatkam-rarity-"]::before { display: none !important; }

        /* Card Ambient Glow Halos on Hover */
        ${cardSel}.gatkam-rarity-mythic:hover a#thumbnail {
            box-shadow: 0 0 16px rgba(255, 230, 0, 0.35) !important;
            transition: box-shadow 0.2s ease;
        }
        ${cardSel}.gatkam-rarity-legendary:hover a#thumbnail {
            box-shadow: 0 0 14px rgba(249, 115, 22, 0.35) !important;
            transition: box-shadow 0.2s ease;
        }

        /* 7. Channel Star Buttons */
        .gatkam-star-btn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin-left: 8px;
            padding: 3px 9px;
            border-radius: 12px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            background: rgba(255, 255, 255, 0.08);
            border: 1px solid rgba(255, 255, 255, 0.16);
            color: #f1f5f9;
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            user-select: none;
            vertical-align: middle;
        }
        .gatkam-star-btn:hover {
            transform: scale(1.05);
            background: rgba(255, 255, 255, 0.16);
        }
        .gatkam-star-btn.tier-mythic {
            border-color: rgba(255, 230, 0, 0.7);
            color: #ffe600;
            background: rgba(255, 230, 0, 0.15);
            box-shadow: 0 0 8px rgba(255, 230, 0, 0.3);
        }
        .gatkam-star-btn.tier-legendary {
            border-color: rgba(249, 115, 22, 0.7);
            color: #f97316;
            background: rgba(249, 115, 22, 0.15);
            box-shadow: 0 0 8px rgba(249, 115, 22, 0.3);
        }
        .gatkam-star-btn.tier-epic {
            border-color: rgba(168, 85, 247, 0.7);
            color: #c084fc;
            background: rgba(168, 85, 247, 0.15);
            box-shadow: 0 0 8px rgba(168, 85, 247, 0.3);
        }

        /* 8. Playlist Fast-Action Buttons */
        .gatkam-playlist-btn {
            background: rgba(30, 41, 59, 0.85);
            border: 1px solid rgba(255, 255, 255, 0.12);
            color: #f1f5f9;
            border-radius: 6px;
            padding: 4px 8px;
            font-size: 13px;
            cursor: pointer;
            margin-right: 6px;
            transition: all 0.15s ease;
        }
        .gatkam-playlist-btn:hover {
            border-color: #38bdf8;
            color: #38bdf8;
            transform: scale(1.1);
        }
        .gatkam-playlist-btn.trash:hover {
            border-color: #ef4444;
            color: #ef4444;
        }
    `);
  }

  // src/modules/feed-keywords.ts
  var CARD_SEL = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model, [class*="yt-lockup-view-model"]';
  function parseArraySafe(val, fallback) {
    if (!val)
      return fallback;
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) ? parsed : fallback;
      } catch (_) {
        return fallback;
      }
    }
    return Array.isArray(val) ? val : fallback;
  }
  var keywordFilterEnabled = gmGet("gatkam_keyword_filter_enable", null) ?? gmGet("alchemy_keyword_filter_enable", true);
  var keywordRules = parseArraySafe(gmGet("gatkam_keyword_blocks_v1", null) ?? gmGet("alchemy_keyword_blocks_v1", null), []);
  function getKeywordRules() {
    return Array.isArray(keywordRules) ? keywordRules : [];
  }
  function saveKeywordRules() {
    const clean = (Array.isArray(keywordRules) ? keywordRules : []).map((r) => ({
      id: r.id,
      phrase: r.phrase,
      durationDays: r.durationDays,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      enabled: r.enabled !== false,
      matchCount: r.matchCount || 0
    }));
    gmSet("gatkam_keyword_blocks_v1", clean);
  }
  function getActiveKeywordRules() {
    if (!Array.isArray(keywordRules))
      return [];
    const now = Date.now();
    return keywordRules.filter((r) => r && r.enabled && (r.expiresAt === null || now <= r.expiresAt));
  }
  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function matchCardTitle(title, rules = getActiveKeywordRules()) {
    if (!title || !Array.isArray(rules) || rules.length === 0)
      return null;
    const cleanTitle = title.trim();
    for (const r of rules) {
      if (!r || !r.phrase || !r.phrase.trim())
        continue;
      if (!r._regex) {
        const escaped = escapeRegExp(r.phrase.trim().toLowerCase()).replace(/\s+/g, "\\s+");
        try {
          r._regex = new RegExp(`(^|\\W)${escaped}($|\\W)`, "i");
        } catch (_) {
          r._regex = new RegExp(escaped, "i");
        }
      }
      if (r._regex.test(cleanTitle)) {
        return r;
      }
    }
    return null;
  }
  function addKeywordRule(phrase, durationDays = 7) {
    const clean = (phrase || "").trim();
    if (!clean)
      return null;
    if (!Array.isArray(keywordRules))
      keywordRules = [];
    const now = Date.now();
    const expiresAt = durationDays > 0 ? now + durationDays * 86400000 : null;
    const existing = keywordRules.find((r) => r && r.phrase && r.phrase.toLowerCase() === clean.toLowerCase());
    if (existing) {
      existing.durationDays = durationDays;
      existing.expiresAt = expiresAt;
      existing.enabled = true;
      saveKeywordRules();
      syncKeywordFilterCards(true);
      return existing;
    }
    const rule = {
      id: "kw_" + now + "_" + Math.random().toString(36).slice(2, 6),
      phrase: clean,
      durationDays,
      createdAt: now,
      expiresAt,
      enabled: true,
      matchCount: 0
    };
    keywordRules.unshift(rule);
    saveKeywordRules();
    syncKeywordFilterCards(true);
    return rule;
  }
  function renewKeywordRule(id) {
    if (!Array.isArray(keywordRules))
      return;
    const rule = keywordRules.find((r) => r && r.id === id);
    if (!rule)
      return;
    const now = Date.now();
    rule.createdAt = now;
    rule.expiresAt = rule.durationDays && rule.durationDays > 0 ? now + rule.durationDays * 86400000 : null;
    rule.enabled = true;
    saveKeywordRules();
    syncKeywordFilterCards(true);
    showToast("\uD83D\uDD04", `Renewed block: "${rule.phrase}"`);
  }
  function deleteKeywordRule(id) {
    if (!Array.isArray(keywordRules))
      return;
    const idx = keywordRules.findIndex((r) => r && r.id === id);
    if (idx >= 0) {
      const [removed] = keywordRules.splice(idx, 1);
      saveKeywordRules();
      syncKeywordFilterCards(true);
      showToast("\uD83D\uDDD1️", `Deleted filter: "${removed.phrase}"`);
    }
  }
  function toggleKeywordRule(id) {
    if (!Array.isArray(keywordRules))
      return;
    const rule = keywordRules.find((r) => r && r.id === id);
    if (!rule)
      return;
    rule.enabled = !rule.enabled;
    saveKeywordRules();
    syncKeywordFilterCards(true);
    showToast(rule.enabled ? "✅" : "⏸️", `Filter "${rule.phrase}": ${rule.enabled ? "ON" : "PAUSED"}`);
  }
  function clearExpiredRules() {
    if (!Array.isArray(keywordRules))
      return;
    const now = Date.now();
    keywordRules = keywordRules.filter((r) => !(r && r.expiresAt !== null && now > r.expiresAt));
    saveKeywordRules();
    syncKeywordFilterCards(true);
    showToast("\uD83E\uDDF9", "Cleaned expired keyword rules");
  }
  function syncKeywordFilterCards(force = false) {
    if (typeof document === "undefined")
      return;
    if (!keywordFilterEnabled) {
      for (const c of Array.from(document.querySelectorAll("[data-gatkam-keyword-hidden]"))) {
        c.removeAttribute("data-gatkam-keyword-hidden");
        delete c.dataset.gatkamKwTitle;
      }
      return;
    }
    const activeRules = getActiveKeywordRules();
    if (activeRules.length === 0) {
      for (const c of Array.from(document.querySelectorAll("[data-gatkam-keyword-hidden]"))) {
        c.removeAttribute("data-gatkam-keyword-hidden");
        delete c.dataset.gatkamKwTitle;
      }
      return;
    }
    for (const card of Array.from(document.querySelectorAll(CARD_SEL))) {
      const titleEl = card.querySelector('#video-title, #video-title-link, [class*="title"]');
      const title = titleEl?.textContent?.trim() || "";
      if (!title)
        continue;
      const cEl = card;
      if (!force && cEl.dataset?.gatkamKwTitle === title)
        continue;
      if (cEl.dataset)
        cEl.dataset.gatkamKwTitle = title;
      const matched = matchCardTitle(title, activeRules);
      if (matched) {
        card.setAttribute("data-gatkam-keyword-hidden", "");
        matched.matchCount = (matched.matchCount || 0) + 1;
      } else {
        card.removeAttribute("data-gatkam-keyword-hidden");
      }
    }
  }
  // src/modules/channel-rank.ts
  var MAX_WATCH_PTS = 40;
  var MAX_TIME_PTS = 25;
  var MAX_RECENCY_PTS = 27;
  var SPEED_BONUS_PTS = 8;
  var RECENCY_HALF_LIFE_DAYS = 21;
  var TIER_THRESHOLDS = {
    mythic: 70,
    legendary: 48,
    epic: 28,
    rare: 12
  };
  var TIER_ORDER = {
    mythic: 4,
    legendary: 3,
    epic: 2,
    rare: 1,
    uncommon: 0
  };
  var VALID_TIERS = new Set(["mythic", "legendary", "epic", "rare", "uncommon"]);
  var normChannelName = (name) => (name || "").trim().toLowerCase().replace(/\s+/g, " ");
  function findRarityKey(db, channelName, channelId) {
    if (channelId) {
      for (const [key, entry] of Object.entries(db)) {
        if (entry?.channelId === channelId)
          return key;
      }
    }
    if (channelName && channelName in db)
      return channelName;
    return null;
  }
  function findHistoryStats(snapshot, channelName, channelId) {
    if (!snapshot)
      return null;
    if (channelId) {
      const byId = snapshot.byId.get(channelId);
      if (byId)
        return byId;
    }
    if (channelName) {
      const byName = snapshot.byName.get(normChannelName(channelName));
      if (byName)
        return byName;
    }
    return null;
  }
  function computeChannelScore(input) {
    const entry = input.entry || null;
    const hist = input.history || null;
    const now = input.now ?? Date.now();
    const entryWatches = Math.max(0, entry?.watchCount || 0);
    const histWatches = Math.max(0, hist?.watches || 0);
    const completed = Math.max(entry?.completedCount || 0, hist?.completedCount || 0);
    const effectiveHistWatches = hist ? hist.longWatches + hist.shortWatches * 0.5 + hist.takeoutWatches * 0.5 : 0;
    const baseWatches = Math.max(entryWatches, effectiveHistWatches);
    const effectiveWatches = baseWatches + Math.min(completed * 0.25, baseWatches * 0.25 + 2);
    const watchPts = effectiveWatches > 0 ? Math.min(MAX_WATCH_PTS, MAX_WATCH_PTS * Math.log1p(effectiveWatches) / Math.log1p(40)) : 0;
    const watchedSec = Math.max(entry?.watchedSec || 0, hist?.watchedSec || 0);
    const watchedHours = watchedSec / 3600;
    const timePts = watchedHours > 0 ? Math.min(MAX_TIME_PTS, MAX_TIME_PTS * Math.log1p(watchedHours) / Math.log1p(10)) : 0;
    const lastWatchedTs = Math.max(entry?.lastWatchedTs || 0, hist?.lastWatchedTs || 0);
    let recencyPts = 0;
    if (lastWatchedTs > 0 && (effectiveWatches > 0 || watchedSec > 0)) {
      const daysSince = Math.max(0, (now - lastWatchedTs) / 86400000);
      recencyPts = MAX_RECENCY_PTS * Math.pow(0.5, daysSince / RECENCY_HALF_LIFE_DAYS);
    }
    const speedPts = input.hasCustomSpeed ? SPEED_BONUS_PTS : 0;
    const rawTotal = watchPts + timePts + recencyPts + speedPts;
    const score = Math.max(0, Math.min(100, Math.round(rawTotal)));
    const breakdown = {
      watches: Math.round(watchPts * 10) / 10,
      time: Math.round(timePts * 10) / 10,
      recency: Math.round(recencyPts * 10) / 10,
      speed: speedPts
    };
    const avgSpeed = hist && hist.wallSec >= 10 && hist.watchedSec > 0 ? Math.round(hist.watchedSec / hist.wallSec * 100) / 100 : null;
    if (entry?.manualTier && VALID_TIERS.has(entry.manualTier)) {
      return { score, tier: entry.manualTier, manual: true, breakdown, avgSpeed };
    }
    let tier = "uncommon";
    if (score >= TIER_THRESHOLDS.mythic)
      tier = "mythic";
    else if (score >= TIER_THRESHOLDS.legendary)
      tier = "legendary";
    else if (score >= TIER_THRESHOLDS.epic)
      tier = "epic";
    else if (score >= TIER_THRESHOLDS.rare)
      tier = "rare";
    return { score, tier, manual: false, breakdown, avgSpeed };
  }
  var rangesCovered = (ranges) => ranges ? ranges.reduce((s, r) => s + Math.max(0, r[1] - r[0]), 0) : 0;
  function aggregateHistoryByChannel(watches, videos, now = Date.now()) {
    const byVid = new Map;
    for (const v of videos)
      byVid.set(v.id, v);
    const byId = new Map;
    const byName = new Map;
    const watchedVideos = new Map;
    const uniqueSets = new WeakMap;
    const makeStats = (channelId, channelName) => {
      const s = {
        channelId,
        channelName,
        watches: 0,
        gatkamWatches: 0,
        takeoutWatches: 0,
        shortWatches: 0,
        longWatches: 0,
        uniqueVideos: 0,
        watchedSec: 0,
        wallSec: 0,
        foregroundSec: 0,
        completedCount: 0,
        lastWatchedTs: 0
      };
      uniqueSets.set(s, new Set);
      return s;
    };
    const getOrCreate = (channelId, channelName) => {
      if (channelId) {
        let s = byId.get(channelId);
        if (!s) {
          s = makeStats(channelId, channelName);
          byId.set(channelId, s);
        } else if (!s.channelName && channelName) {
          s.channelName = channelName;
        }
        if (channelName) {
          const norm = normChannelName(channelName);
          if (norm) {
            const existingByName = byName.get(norm);
            if (existingByName && existingByName !== s && !existingByName.channelId) {
              s.watches += existingByName.watches;
              s.gatkamWatches += existingByName.gatkamWatches;
              s.takeoutWatches += existingByName.takeoutWatches;
              s.shortWatches += existingByName.shortWatches;
              s.longWatches += existingByName.longWatches;
              const sSet = uniqueSets.get(s);
              const eSet = uniqueSets.get(existingByName);
              if (eSet)
                for (const id of eSet)
                  sSet.add(id);
              s.uniqueVideos = sSet.size;
              s.watchedSec += existingByName.watchedSec;
              s.wallSec += existingByName.wallSec;
              s.foregroundSec += existingByName.foregroundSec;
              s.completedCount += existingByName.completedCount;
              s.lastWatchedTs = Math.max(s.lastWatchedTs, existingByName.lastWatchedTs);
              byName.set(norm, s);
            } else if (!existingByName) {
              byName.set(norm, s);
            }
          }
        }
        return s;
      }
      const norm = normChannelName(channelName);
      if (!norm)
        return null;
      let s = byName.get(norm);
      if (!s) {
        s = makeStats(null, channelName);
        byName.set(norm, s);
      }
      return s;
    };
    for (const w of watches) {
      const v = byVid.get(w.videoId);
      const ts = w.end || w.start || 0;
      const len = v?.lengthSec || 0;
      const covered = rangesCovered(w.ranges);
      const watchedSec = Math.max(0, w.watchedSec || 0);
      const isWatched = w.source === "takeout" || !!w.endedAtEnd || watchedSec >= 30 || len > 0 && (watchedSec / len >= 0.5 || covered / len >= 0.5);
      if (isWatched && w.videoId) {
        const prevTs = watchedVideos.get(w.videoId) || 0;
        if (ts >= prevTs)
          watchedVideos.set(w.videoId, ts);
      }
      if (!v)
        continue;
      const stats = getOrCreate(v.channelId || null, v.channel || null);
      if (!stats)
        continue;
      stats.watches++;
      if (w.videoId) {
        const set = uniqueSets.get(stats);
        set.add(w.videoId);
        stats.uniqueVideos = set.size;
      }
      if (w.source === "takeout") {
        stats.takeoutWatches++;
      } else {
        stats.gatkamWatches++;
        if (v.isShort)
          stats.shortWatches++;
        else
          stats.longWatches++;
        stats.watchedSec += watchedSec;
        stats.wallSec += Math.max(0, w.wallSec || 0);
        stats.foregroundSec += Math.max(0, w.foregroundSec || 0);
        if (w.endedAtEnd || len > 0 && covered / len >= 0.85) {
          stats.completedCount++;
        }
      }
      stats.lastWatchedTs = Math.max(stats.lastWatchedTs, ts);
    }
    return { byId, byName, watchedVideos, totalWatches: watches.length, loadedAt: now };
  }
  async function loadHistorySnapshotFromIDB(idb = typeof indexedDB !== "undefined" ? indexedDB : undefined) {
    if (!idb)
      return null;
    try {
      if (typeof idb.databases === "function") {
        const dbs = await idb.databases();
        if (!dbs.some((d) => d?.name === "gatkam-history"))
          return null;
      } else {
        return null;
      }
    } catch (_) {
      return null;
    }
    return new Promise((resolve) => {
      let aborted = false;
      let open;
      try {
        open = idb.open("gatkam-history");
      } catch (_) {
        resolve(null);
        return;
      }
      open.onupgradeneeded = () => {
        aborted = true;
        try {
          open.transaction?.abort();
        } catch (_) {}
        resolve(null);
      };
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        if (aborted)
          return;
        const db = open.result;
        try {
          if (!db.objectStoreNames.contains("watches") || !db.objectStoreNames.contains("videos")) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction(["watches", "videos"], "readonly");
          const wReq = tx.objectStore("watches").getAll();
          const vReq = tx.objectStore("videos").getAll();
          let watches = null;
          let videos = null;
          const finish = () => {
            if (watches === null || videos === null)
              return;
            db.close();
            resolve(aggregateHistoryByChannel(watches, videos));
          };
          wReq.onsuccess = () => {
            watches = wReq.result || [];
            finish();
          };
          vReq.onsuccess = () => {
            videos = vReq.result || [];
            finish();
          };
          tx.onerror = () => {
            db.close();
            resolve(null);
          };
          tx.onabort = () => {
            db.close();
            resolve(null);
          };
        } catch (_) {
          try {
            db.close();
          } catch (_) {}
          resolve(null);
        }
      };
    });
  }

  // src/modules/feed.ts
  var RARITY_TIERS = {
    mythic: { name: "Mythic", color: "#ffe600", label: "⭐ MYTHIC", badgeClass: "gatkam-rarity-badge-mythic", tip: "S-Tier All-Time Creator (Mythic)" },
    legendary: { name: "Legendary", color: "#f97316", label: "★ LEGENDARY", badgeClass: "gatkam-rarity-badge-legendary", tip: "A-Tier Favorite Creator (Legendary)" },
    epic: { name: "Epic", color: "#a855f7", label: "✦ EPIC", badgeClass: "gatkam-rarity-badge-epic", tip: "B-Tier Favorite Subscription (Epic)" },
    rare: { name: "Rare", color: "#00d2ff", label: "RARE", badgeClass: "gatkam-rarity-badge-rare", tip: "C-Tier Active Creator (Rare)" },
    uncommon: { name: "Uncommon", color: "#22c55e", label: "NEW", badgeClass: "gatkam-rarity-badge-uncommon", tip: "New Upload (Uncommon)" }
  };
  function parseJSONSafe2(val, fallback) {
    if (!val)
      return fallback;
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : fallback;
      } catch (_) {
        return fallback;
      }
    }
    return typeof val === "object" && val !== null && !Array.isArray(val) ? val : fallback;
  }
  var hideWatchedEnabled = gmGet("gatkam_hide_watched", null) ?? gmGet("alchemy_hide_watched", false);
  var watchedOnlyEnabled = gmGet("gatkam_watched_only", null) ?? gmGet("alchemy_watched_only", false);
  var favsOnlyEnabled = gmGet("gatkam_favorites_only", null) ?? gmGet("alchemy_favorites_only", false);
  var redirectShortsEnabled = gmGet("gatkam_redirect_shorts", null) ?? gmGet("alchemy_redirect_shorts", true);
  var channelVideosEnabled = gmGet("gatkam_channel_videos_tab", null) ?? gmGet("alchemy_channel_videos_tab", true);
  var declutterPackEnabled = gmGet("gatkam_declutter_pack", null) ?? gmGet("alchemy_declutter_pack", true);
  var feedDensityEnabled = gmGet("gatkam_feed_density", null) ?? gmGet("alchemy_feed_density", true);
  var subsPureEnabled = gmGet("gatkam_subs_pure", null) ?? gmGet("alchemy_subs_pure", true);
  var chronoEnabled = gmGet("gatkam_chrono_notifications", null) ?? gmGet("alchemy_chrono_notifications", true);
  var watchBadgesEnabled = gmGet("gatkam_watch_badges", null) ?? gmGet("alchemy_watch_indicators", true);
  var trueWatchTimeEnabled = gmGet("gatkam_true_watch_time", null) ?? gmGet("alchemy_true_watch_time", true);
  var uploadColorsEnabled = gmGet("gatkam_upload_colors", null) ?? gmGet("alchemy_upload_colors", true);
  var fortniteRarityEnabled = gmGet("gatkam_fortnite_rarity", null) ?? gmGet("alchemy_fortnite_rarity", true);
  var rarityShimmerEnabled = gmGet("gatkam_rarity_shimmer", null) ?? gmGet("alchemy_rarity_shimmer", true);
  var channelThemingEnabled = gmGet("gatkam_channel_theming", null) ?? gmGet("alchemy_channel_theming", true);
  var wlBtnEnabled = gmGet("gatkam_wl_btn", null) ?? gmGet("alchemy_wl_btn", true);
  var trashBtnEnabled = gmGet("gatkam_trash_btn", null) ?? gmGet("alchemy_playlist_trash", true);
  var lastSeenVideoId = gmGet("gatkam_last_seen_vid", "") || "";
  var watchHistory = parseJSONSafe2(gmGet("gatkam_watch_history", null) ?? gmGet("alchemy_watch_history", null), {});
  var channelRarityDB = parseJSONSafe2(gmGet("gatkam_channel_rarity_db", null) ?? gmGet("alchemy_channel_rarity_db", null), {});
  var HISTORY_STORE = { key: "gatkam_watch_history", legacyKey: "alchemy_watch_history" };
  var RARITY_STORE = { key: "gatkam_channel_rarity_db", legacyKey: "alchemy_channel_rarity_db", mirror: true };
  var historySnapshot = null;
  var historySnapshotPromise = null;
  var HISTORY_SNAPSHOT_TTL_MS = 5 * 60000;
  function refreshChannelHistorySnapshot(force = false) {
    if (!force && historySnapshot && Date.now() - historySnapshot.loadedAt < HISTORY_SNAPSHOT_TTL_MS) {
      return Promise.resolve(historySnapshot);
    }
    if (historySnapshotPromise)
      return historySnapshotPromise;
    historySnapshotPromise = loadHistorySnapshotFromIDB().then((snap) => {
      if (snap)
        historySnapshot = snap;
      return historySnapshot;
    }).catch(() => historySnapshot).finally(() => {
      historySnapshotPromise = null;
    });
    return historySnapshotPromise;
  }
  var watchedEnoughDB = parseJSONSafe2(gmGet("gatkam_watched_enough", null), {});
  var watchedRuleSince = gmGet("gatkam_watched_rule_since", 0) || 0;
  if (!watchedRuleSince) {
    watchedRuleSince = Date.now();
    gmSet("gatkam_watched_rule_since", watchedRuleSince);
  }
  var WATCHED_ENOUGH_STORE = { key: "gatkam_watched_enough" };
  function refreshFeedStores() {
    watchHistory = readStored(HISTORY_STORE, watchHistory);
    channelRarityDB = readStored(RARITY_STORE, channelRarityDB);
    watchedEnoughDB = readStored(WATCHED_ENOUGH_STORE, watchedEnoughDB);
    refreshChannelHistorySnapshot();
  }
  function isHideWatched() {
    return hideWatchedEnabled;
  }
  function toggleHideWatched() {
    hideWatchedEnabled = !hideWatchedEnabled;
    if (hideWatchedEnabled) {
      watchedOnlyEnabled = false;
      gmSet("gatkam_watched_only", false);
    }
    gmSet("gatkam_hide_watched", hideWatchedEnabled);
    applyBodyClasses();
    syncHideWatchedCards();
    showToast("\uD83D\uDC41️", hideWatchedEnabled ? "Hide Watched: ACTIVE" : "Hide Watched: OFF");
    return hideWatchedEnabled;
  }
  function toggleFavoritesOnly() {
    favsOnlyEnabled = !favsOnlyEnabled;
    gmSet("gatkam_favorites_only", favsOnlyEnabled);
    applyBodyClasses();
    showToast("⭐", favsOnlyEnabled ? "Favorites Only: ON" : "Favorites Only: OFF");
    return favsOnlyEnabled;
  }
  function isRedirectShortsEnabled() {
    return redirectShortsEnabled;
  }
  function setRedirectShorts(v) {
    redirectShortsEnabled = v;
    gmSet("gatkam_redirect_shorts", v);
    showToast("\uD83D\uDCF1", v ? "Shorts Redirect: ON" : "Shorts Redirect: OFF");
  }
  function isChannelVideosEnabled() {
    return channelVideosEnabled;
  }
  function setChannelVideos(v) {
    channelVideosEnabled = v;
    gmSet("gatkam_channel_videos_tab", v);
    showToast("\uD83D\uDCFA", v ? "Channel Opens /videos: ON" : "Channel Opens /videos: OFF");
  }
  function isDeclutterPackEnabled() {
    return declutterPackEnabled;
  }
  function setDeclutterPack(v) {
    declutterPackEnabled = v;
    gmSet("gatkam_declutter_pack", v);
    applyBodyClasses();
    showToast("\uD83E\uDDF9", v ? "Feed De-Clutter: ON" : "Feed De-Clutter: OFF");
  }
  function isFeedDensityEnabled() {
    return feedDensityEnabled;
  }
  function setFeedDensity(v) {
    feedDensityEnabled = v;
    gmSet("gatkam_feed_density", v);
    applyBodyClasses();
    showToast("\uD83D\uDDA5️", v ? "Ultrawide 5-6 Col Grid: ON" : "Ultrawide Grid: OFF");
  }
  function isSubsPureEnabled() {
    return subsPureEnabled;
  }
  function setSubsPure(v) {
    subsPureEnabled = v;
    gmSet("gatkam_subs_pure", v);
    applyBodyClasses();
    showToast("\uD83C\uDFAF", v ? "Pure Subs (No Shorts/Posts): ON" : "Pure Subs: OFF");
  }
  function isChronoEnabled() {
    return chronoEnabled;
  }
  function setChrono(v) {
    chronoEnabled = v;
    gmSet("gatkam_chrono_notifications", v);
    showToast("⏰", v ? "Chrono Notifications: ON" : "Chrono Notifications: OFF");
  }
  function isWatchBadgesEnabled() {
    return watchBadgesEnabled;
  }
  function setWatchBadges(v) {
    watchBadgesEnabled = v;
    gmSet("gatkam_watch_badges", v);
    applyBodyClasses();
    showToast("\uD83C\uDFF7️", v ? "Watch Badges: ON" : "Watch Badges: OFF");
  }
  function isTrueWatchTimeEnabled() {
    return trueWatchTimeEnabled;
  }
  function setTrueWatchTime(v) {
    trueWatchTimeEnabled = v;
    gmSet("gatkam_true_watch_time", v);
    applyBodyClasses();
    showToast("⚡", v ? "True Watch Time on Cards: ON" : "True Watch Time: OFF");
  }
  function isUploadColorsEnabled() {
    return uploadColorsEnabled;
  }
  function setUploadColors(v) {
    uploadColorsEnabled = v;
    gmSet("gatkam_upload_colors", v);
    applyBodyClasses();
    showToast("\uD83C\uDFA8", v ? "Upload Age Accents: ON" : "Upload Age Accents: OFF");
  }
  function isFortniteRarityEnabled() {
    return fortniteRarityEnabled;
  }
  function setFortniteRarity(v) {
    fortniteRarityEnabled = v;
    gmSet("gatkam_fortnite_rarity", v);
    applyBodyClasses();
    showToast("⭐", v ? "Fortnite Rarity Tiers: ON" : "Rarity Tiers: OFF");
  }
  function isRarityShimmerEnabled() {
    return rarityShimmerEnabled;
  }
  function setRarityShimmer(v) {
    rarityShimmerEnabled = v;
    gmSet("gatkam_rarity_shimmer", v);
    applyBodyClasses();
    showToast("✨", v ? "Gold Shimmer FX: ON" : "Gold Shimmer FX: OFF");
  }
  function isChannelThemingEnabled() {
    return channelThemingEnabled;
  }
  function setChannelTheming(v) {
    channelThemingEnabled = v;
    gmSet("gatkam_channel_theming", v);
    applyBodyClasses();
    showToast("\uD83D\uDC51", v ? "Channel Page Glow: ON" : "Channel Page Glow: OFF");
  }
  function isWlBtnEnabled() {
    return wlBtnEnabled;
  }
  function setWlBtn(v) {
    wlBtnEnabled = v;
    gmSet("gatkam_wl_btn", v);
    applyBodyClasses();
    showToast("⏱️", v ? "1-Click Watch Later: ON" : "1-Click Watch Later: OFF");
  }
  function isTrashBtnEnabled() {
    return trashBtnEnabled;
  }
  function setTrashBtn(v) {
    trashBtnEnabled = v;
    gmSet("gatkam_trash_btn", v);
    applyBodyClasses();
    showToast("\uD83D\uDDD1️", v ? "1-Click Playlist Trash: ON" : "1-Click Playlist Trash: OFF");
  }
  function getChannelRarityDB() {
    if (!channelRarityDB || typeof channelRarityDB !== "object")
      channelRarityDB = {};
    return channelRarityDB;
  }
  var FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  var VALID_IMPORT_TIERS = new Set(["mythic", "legendary", "epic", "rare", "uncommon"]);
  function sanitizeRarityImport(imported) {
    const clean = {};
    for (const [k, raw] of Object.entries(imported)) {
      if (!k || FORBIDDEN_KEYS.has(k) || !raw || typeof raw !== "object" || Array.isArray(raw))
        continue;
      const entry = {
        watchCount: typeof raw.watchCount === "number" && Number.isFinite(raw.watchCount) && raw.watchCount >= 0 ? Math.floor(raw.watchCount) : 0,
        lastWatchedTs: typeof raw.lastWatchedTs === "number" && Number.isFinite(raw.lastWatchedTs) && raw.lastWatchedTs >= 0 ? raw.lastWatchedTs : 0,
        manualTier: typeof raw.manualTier === "string" && VALID_IMPORT_TIERS.has(raw.manualTier) ? raw.manualTier : null
      };
      if (typeof raw.channelId === "string" && raw.channelId.trim())
        entry.channelId = raw.channelId.trim();
      if (typeof raw.watchedSec === "number" && Number.isFinite(raw.watchedSec) && raw.watchedSec >= 0)
        entry.watchedSec = raw.watchedSec;
      if (typeof raw.completedCount === "number" && Number.isFinite(raw.completedCount) && raw.completedCount >= 0)
        entry.completedCount = Math.floor(raw.completedCount);
      if (typeof raw.lastOpenedTs === "number" && Number.isFinite(raw.lastOpenedTs) && raw.lastOpenedTs >= 0)
        entry.lastOpenedTs = raw.lastOpenedTs;
      clean[k] = entry;
    }
    return clean;
  }
  function importChannelRarity(imported) {
    const clean = sanitizeRarityImport(imported);
    if (!Object.keys(clean).length)
      return;
    channelRarityDB = updateStored(RARITY_STORE, channelRarityDB, (db) => {
      Object.assign(db, clean);
    });
  }
  function getChannelHistoryStats(channelName, channelId) {
    if (!channelName && !channelId)
      return null;
    const db = getChannelRarityDB();
    const key = findRarityKey(db, channelName, channelId);
    const id = channelId || (key ? db[key]?.channelId : null) || null;
    return findHistoryStats(historySnapshot, channelName, id);
  }
  function getKnownRosterChannels() {
    const db = getChannelRarityDB();
    const names = new Set(Object.keys(db));
    const knownNorm = new Set;
    const knownIds = new Set;
    for (const [name, entry] of Object.entries(db)) {
      knownNorm.add(normChannelName(name));
      if (entry?.channelId)
        knownIds.add(entry.channelId);
    }
    if (historySnapshot) {
      const addHist = (s) => {
        if (!s.channelName)
          return;
        if (s.channelId && knownIds.has(s.channelId))
          return;
        const norm = normChannelName(s.channelName);
        if (!norm || knownNorm.has(norm))
          return;
        knownNorm.add(norm);
        if (s.channelId)
          knownIds.add(s.channelId);
        names.add(s.channelName);
      };
      for (const s of historySnapshot.byId.values())
        addHist(s);
      for (const s of historySnapshot.byName.values())
        addHist(s);
    }
    return Array.from(names);
  }
  function calculateChannelScore(channelName, channelId) {
    if (!channelName || typeof channelName !== "string") {
      return computeChannelScore({});
    }
    const db = getChannelRarityDB();
    const key = findRarityKey(db, channelName, channelId);
    const entry = key ? db[key] : null;
    const resolvedId = channelId || entry?.channelId || null;
    const hist = findHistoryStats(historySnapshot, channelName, resolvedId);
    const speedDB = getSpeedDB();
    const hasCustomSpeed = !!(speedDB && (key && speedDB[key] || speedDB[channelName]));
    return computeChannelScore({
      entry,
      history: hist,
      hasCustomSpeed
    });
  }
  function toggleChannelTier(chan, channelId) {
    if (!chan)
      return null;
    let next = "mythic";
    let toastMsg = "";
    const resolvedId = channelId ?? null;
    channelRarityDB = updateStored(RARITY_STORE, channelRarityDB, (db) => {
      const key = findRarityKey(db, chan, resolvedId) || chan;
      if (!db[key]) {
        db[key] = { watchCount: 0, lastWatchedTs: 0, manualTier: null, ...resolvedId ? { channelId: resolvedId } : {} };
      } else if (resolvedId && !db[key].channelId) {
        db[key].channelId = resolvedId;
      }
      const cur = db[key].manualTier;
      if (!cur) {
        next = "mythic";
        toastMsg = `⭐ ${chan} pinned to Mythic Gold!`;
      } else if (cur === "mythic") {
        next = "legendary";
        toastMsg = `★ ${chan} pinned to Legendary Orange!`;
      } else if (cur === "legendary") {
        next = "epic";
        toastMsg = `✦ ${chan} pinned to Epic Purple!`;
      } else {
        next = null;
        toastMsg = `⚪ ${chan} reset to Automatic Smart Rarity.`;
      }
      db[key].manualTier = next;
    });
    updateChannelStarButton(chan);
    showToast("⭐", toastMsg);
    redecorateAllThumbnails();
    return next;
  }
  function recordChannelOpenRetry(expectedVid, attempt = 0, waitAttempt = 0) {
    const curVid = getUrlVideoId();
    if (curVid && curVid !== expectedVid)
      return;
    if (getPageType() === "watch") {
      let playerVid = null;
      try {
        playerVid = getMainPlayer()?.getVideoData?.()?.video_id || null;
      } catch (_) {}
      const flexyVid = document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") || null;
      if (!isAdShowing() && playerVid && playerVid !== expectedVid || flexyVid && flexyVid !== expectedVid) {
        if (waitAttempt < 30)
          setTimeout(() => recordChannelOpenRetry(expectedVid, attempt, waitAttempt + 1), 400);
        return;
      }
    }
    const chan = getChannelName();
    if (chan) {
      const channelId = getChannelId(expectedVid);
      channelRarityDB = updateStored(RARITY_STORE, channelRarityDB, (db) => {
        const key = findRarityKey(db, chan, channelId) || chan;
        if (!db[key])
          db[key] = { watchCount: 0, lastWatchedTs: 0, manualTier: null };
        db[key].lastOpenedTs = Date.now();
        if (channelId)
          db[key].channelId = channelId;
      });
    } else if (attempt < 10) {
      setTimeout(() => recordChannelOpenRetry(expectedVid, attempt + 1, waitAttempt), 300);
    }
  }
  function recordChannelProgress(vid, deltaWatchedSec, countWatch, completed) {
    const curVid = getUrlVideoId();
    if (curVid && curVid !== vid)
      return;
    if (getPageType() === "watch") {
      const flexyVid = document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") || null;
      if (flexyVid && flexyVid !== vid)
        return;
    }
    const chan = getChannelName();
    if (!chan)
      return;
    const channelId = getChannelId(vid);
    const now = Date.now();
    channelRarityDB = updateStored(RARITY_STORE, channelRarityDB, (db) => {
      const key = findRarityKey(db, chan, channelId) || chan;
      if (!db[key])
        db[key] = { watchCount: 0, lastWatchedTs: 0, manualTier: null };
      if (channelId)
        db[key].channelId = channelId;
      if (countWatch) {
        db[key].watchCount = (db[key].watchCount || 0) + 1;
        db[key].lastWatchedTs = now;
      } else if (deltaWatchedSec > 0) {
        db[key].lastWatchedTs = now;
      }
      if (deltaWatchedSec > 0) {
        db[key].watchedSec = Math.round(((db[key].watchedSec || 0) + deltaWatchedSec) * 10) / 10;
      }
      if (completed) {
        db[key].completedCount = (db[key].completedCount || 0) + 1;
      }
    });
  }
  var CHANNEL_RECOUNT_MS = 30 * 60000;
  var shouldCountChannelWatch = (lastOpened, now) => !lastOpened || now - lastOpened >= CHANNEL_RECOUNT_MS;
  var WATCHED_MIN_SECS = 30;
  var WATCHED_MIN_FRACTION = 0.5;
  function hasWatchedEnough(playedSecs, duration) {
    if (playedSecs >= WATCHED_MIN_SECS)
      return true;
    return Number.isFinite(duration) && duration > 0 && playedSecs / duration >= WATCHED_MIN_FRACTION;
  }
  function watchProgressStep(prevTime, time, rate, elapsedSecs) {
    if (prevTime === null)
      return 0;
    const moved = time - prevTime;
    return moved > 0 && moved <= rate * elapsedSecs * 1.5 + 0.25 ? moved : 0;
  }
  var isVideoWatched = (vid, fraction = 0) => fraction >= 0.85 || Boolean(watchedEnoughDB[vid]) || watchHistory[vid] < watchedRuleSince || Boolean(historySnapshot?.watchedVideos.get(vid));
  var getWatchedBadgeTs = (vid) => Math.max(watchHistory[vid] || 0, historySnapshot?.watchedVideos.get(vid) || 0);
  function markWatchedEnough(vid) {
    if (watchedEnoughDB[vid])
      return;
    watchedEnoughDB = updateStored(WATCHED_ENOUGH_STORE, watchedEnoughDB, (db) => {
      db[vid] = Date.now();
      const keys = Object.keys(db);
      if (keys.length > 5000) {
        keys.sort((a, b) => db[a] - db[b]);
        for (let i = 0;i < 1000; i++)
          delete db[keys[i]];
      }
    });
  }
  var progressVid = null;
  var progressSecs = 0;
  var flushedSecs = 0;
  var completedVid = null;
  var progressLastTime = null;
  var progressLastAt = 0;
  function trackWatchProgress() {
    const vid = getUrlVideoId();
    if (vid !== progressVid) {
      progressVid = vid;
      progressSecs = 0;
      flushedSecs = 0;
      completedVid = null;
      progressLastTime = null;
    }
    if (!vid)
      return;
    let playerVid = null;
    try {
      playerVid = getMainPlayer()?.getVideoData?.()?.video_id || null;
    } catch (_) {}
    const v = getMainVideo();
    if (!v || isAdShowing() || playerVid !== vid) {
      progressLastTime = null;
      return;
    }
    const now = performance.now();
    const step = watchProgressStep(progressLastTime, v.currentTime || 0, v.playbackRate || 1, (now - progressLastAt) / 1000);
    progressSecs += step;
    progressLastTime = v.currentTime || 0;
    progressLastAt = now;
    const alreadyWatched = Boolean(watchedEnoughDB[vid]);
    if (!alreadyWatched && hasWatchedEnough(progressSecs, v.duration)) {
      markWatchedEnough(vid);
      recordChannelProgress(vid, progressSecs - flushedSecs, true, false);
      flushedSecs = progressSecs;
    } else if (alreadyWatched && progressSecs - flushedSecs >= 30) {
      recordChannelProgress(vid, progressSecs - flushedSecs, false, false);
      flushedSecs = progressSecs;
    }
    const watchedNow = alreadyWatched || hasWatchedEnough(progressSecs, v.duration);
    if (watchedNow && completedVid !== vid && Number.isFinite(v.duration) && v.duration > 0 && (v.currentTime || 0) / v.duration >= 0.85) {
      completedVid = vid;
      recordChannelProgress(vid, Math.max(0, progressSecs - flushedSecs), false, true);
      flushedSecs = progressSecs;
    }
  }
  function recordVideoWatch(vid) {
    if (!vid)
      return;
    lastSeenVideoId = vid;
    gmSet("gatkam_last_seen_vid", vid);
    let trackOpen = false;
    let openedUnderOldRule = false;
    watchHistory = updateStored(HISTORY_STORE, watchHistory, (db) => {
      trackOpen = shouldCountChannelWatch(db[vid], Date.now());
      openedUnderOldRule = db[vid] < watchedRuleSince;
      db[vid] = Date.now();
      const keys = Object.keys(db);
      if (keys.length > 5000) {
        keys.sort((a, b) => db[a] - db[b]);
        for (let i = 0;i < 1000; i++)
          delete db[keys[i]];
      }
    });
    if (openedUnderOldRule)
      markWatchedEnough(vid);
    if (trackOpen)
      recordChannelOpenRetry(vid, 0);
  }
  function updateChannelStarButton(chan) {
    const btn = document.getElementById("gatkam-channel-star-btn");
    const curName = getChannelName();
    const name = chan || curName;
    if (!btn || !name)
      return;
    const chanId = name === curName ? getChannelId() : null;
    const res = calculateChannelScore(name, chanId);
    const tier = res.tier;
    if (!btn.dataset)
      btn.dataset = {};
    let star = "☆";
    if (tier === "mythic")
      star = "⭐";
    else if (tier === "legendary")
      star = "★";
    else if (tier === "epic")
      star = "✦";
    const className = `gatkam-star-btn tier-${tier}` + (res.manual ? " is-manual" : "");
    const text = `${star} ${RARITY_TIERS[tier]?.name || "Creator"}`;
    const b = res.breakdown;
    const parts = [`${b.watches} watches`, `${b.time} time`, `${b.recency} recency`];
    if (b.speed)
      parts.push(`${b.speed} speed`);
    const title = `GatKam Creator Tier: ${RARITY_TIERS[tier]?.name} (${res.manual ? `Pinned · Auto ${res.score}pts` : `Auto ${res.score}pts`}: ${parts.join(", ")}). Click to cycle tier.`;
    if (btn.dataset.channel !== name)
      btn.dataset.channel = name;
    if (btn.dataset.tier !== tier)
      btn.dataset.tier = tier;
    if (btn.className !== className)
      btn.className = className;
    if (btn.textContent !== text)
      btn.textContent = text;
    if (btn.title !== title)
      btn.title = title;
  }
  function injectChannelStarButton() {
    if (typeof document === "undefined" || getPageType() !== "watch")
      return;
    const chan = getChannelName();
    const existing = document.getElementById("gatkam-channel-star-btn");
    if (existing) {
      if (chan)
        updateChannelStarButton(chan);
      return;
    }
    const container = document.querySelector("ytd-watch-metadata #owner #channel-name, ytd-watch-metadata #owner ytd-channel-name, #owner ytd-channel-name, #owner #channel-name");
    if (!container || !chan)
      return;
    const btn = el("button", {
      id: "gatkam-channel-star-btn",
      class: "gatkam-star-btn",
      title: "Click to cycle creator rarity tier: Mythic ⭐ ➔ Legendary ★ ➔ Epic ✦ ➔ Auto",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const current = getChannelName();
        if (current)
          toggleChannelTier(current, getChannelId());
      }
    });
    container.appendChild(btn);
    updateChannelStarButton(chan);
  }
  function injectChannelPageHeader() {
    if (typeof document === "undefined" || getPageType() !== "channel")
      return;
    const header = document.querySelector("yt-page-header-renderer, ytd-c4-tabbed-header-renderer, #channel-container");
    if (!header)
      return;
    let chan = header.querySelector("h1, #channel-name, .yt-core-attributed-string")?.textContent?.trim() || null;
    let chanId = null;
    if (typeof window !== "undefined") {
      const idMatch = window.location.pathname.match(/^\/channel\/(UC[\w-]{22})/);
      if (idMatch)
        chanId = idMatch[1];
      if (!chan) {
        const m = window.location.pathname.match(/^\/(@[^/]+)/);
        if (m)
          chan = m[1];
      }
    }
    if (!chan && !chanId)
      return;
    const res = calculateChannelScore(chan || "", chanId);
    const tier = res.tier;
    const avatar = header.querySelector("#avatar, yt-avatar-shape img, .yt-page-header-view-model__avatar");
    if (avatar) {
      avatar.classList.remove("gatkam-avatar-mythic", "gatkam-avatar-legendary", "gatkam-avatar-epic");
      if (tier === "mythic" || tier === "legendary" || tier === "epic") {
        avatar.classList.add(`gatkam-avatar-${tier}`);
      }
    }
    for (const t of ["mythic", "legendary", "epic", "rare", "uncommon"]) {
      header.classList.remove(`gatkam-channel-theme-${t}`);
    }
    if (channelThemingEnabled && (tier === "mythic" || tier === "legendary" || tier === "epic")) {
      header.classList.add(`gatkam-channel-theme-${tier}`);
    }
  }
  var THUMB_SEL = 'a#thumbnail[href], a.ytLockupViewModelContentImage[href], a[class*="content-image"][href]';
  var RARITY_CLASSES = ["gatkam-rarity-mythic", "gatkam-rarity-legendary", "gatkam-rarity-epic", "gatkam-rarity-rare", "gatkam-rarity-uncommon"];
  var AGE_CLASSES = ["gatkam-age-newly", "gatkam-age-recent", "gatkam-age-lately", "gatkam-age-live", "gatkam-age-upcoming"];
  function getCard(el) {
    if (!el)
      return null;
    return el.closest("ytd-rich-item-renderer") || el.closest(CARD_SEL) || null;
  }
  function vidFromHref(href) {
    if (!href)
      return null;
    const m = href.match(/[?&]v=([a-zA-Z0-9_-]{11})/) || href.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }
  function parseDurationSecs(text) {
    const txt = text.trim();
    if (!txt)
      return null;
    const m = txt.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!m)
      return null;
    const h = m[1] ? parseInt(m[1], 10) : 0;
    const mins = parseInt(m[2], 10);
    const secs = parseInt(m[3], 10);
    return h * 3600 + mins * 60 + secs;
  }
  function formatDuration(secs) {
    if (secs <= 0)
      return "0:00";
    const h = Math.floor(secs / 3600);
    const m = Math.floor(secs % 3600 / 60);
    const s = Math.floor(secs % 60);
    const sStr = s < 10 ? "0" + s : "" + s;
    if (h > 0) {
      const mStr = m < 10 ? "0" + m : "" + m;
      return `${h}:${mStr}:${sStr}`;
    }
    return `${m}:${sStr}`;
  }
  function parseAgeCategory(card) {
    const badgeTxt = (card.querySelector('ytd-badge-supported-renderer, [class*="BadgeShape"]')?.textContent || "").toLowerCase();
    if (/\blive\b/.test(badgeTxt) && !/streamed/.test(badgeTxt))
      return "live";
    if (/upcoming|premiere/.test(badgeTxt))
      return "upcoming";
    const metas = card.querySelectorAll('#metadata-line span, ytd-video-meta-block span, [class*="MetadataText"]');
    let ageText = "";
    for (const s of Array.from(metas)) {
      const txt = (s.textContent || "").trim().toLowerCase();
      if (/ago|streamed/i.test(txt)) {
        ageText = txt;
        break;
      }
    }
    if (!ageText)
      return null;
    const m = ageText.match(/(\d+)\s*(seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago/);
    if (!m)
      return null;
    const n = parseInt(m[1], 10);
    const u = m[2];
    if (/^second|^minute|^hour/.test(u))
      return "newly";
    if (/^day/.test(u) && n <= 1)
      return "newly";
    if (/^day/.test(u) && n <= 7)
      return "recent";
    if (/^week/.test(u) && n <= 4)
      return "lately";
    return null;
  }
  function getWatchedFraction(card) {
    const bar = card.querySelector('#progress, [class*="ProgressBarSegment"], [class*="progress-bar"]');
    const style = bar?.getAttribute("style") || "";
    const m = style.match(/width:\s*([\d.]+)%/);
    if (m)
      return parseFloat(m[1]) / 100;
    if (card.querySelector("ytd-thumbnail-overlay-resume-playback-renderer"))
      return 0.9;
    return 0;
  }
  function extractCardChannel(card) {
    const a = card.querySelector('#channel-name a, ytd-channel-name a, [class*="channel-name"] a, a[href*="/@"], a[href*="/channel/"]');
    const name = a?.textContent?.trim() || null;
    const href = a?.getAttribute?.("href") || "";
    const m = href.match(/\/channel\/(UC[\w-]{22})/);
    return { name, id: m ? m[1] : null };
  }
  function decorateThumb(a) {
    const vid = a.dataset.gatkamVid;
    if (!vid || !a.isConnected)
      return;
    const card = getCard(a);
    if (!card)
      return;
    const chanInfo = extractCardChannel(card);
    const chan = chanInfo.name;
    const fraction = getWatchedFraction(card);
    const isWatched = isVideoWatched(vid, fraction);
    if (isWatched) {
      card.setAttribute("data-gatkam-watched", "");
      a.setAttribute("data-gatkam-watched", "");
    } else {
      card.removeAttribute("data-gatkam-watched");
      a.removeAttribute("data-gatkam-watched");
    }
    if (fortniteRarityEnabled && (chan || chanInfo.id)) {
      const res = calculateChannelScore(chan || "", chanInfo.id);
      a.classList.remove(...RARITY_CLASSES);
      a.classList.add(`gatkam-rarity-${res.tier}`);
      card.classList.remove(...RARITY_CLASSES);
      card.classList.add(`gatkam-rarity-${res.tier}`);
    }
    if (uploadColorsEnabled) {
      const cat = parseAgeCategory(card);
      a.classList.remove(...AGE_CLASSES);
      if (cat)
        a.classList.add(`gatkam-age-${cat}`);
    }
    if (trueWatchTimeEnabled) {
      const timeEl = card.querySelector('ytd-thumbnail-overlay-time-status-renderer #text, ytd-thumbnail-overlay-time-status-renderer span, [class*="badge-shape"]');
      const timeText = timeEl?.textContent?.trim() || "";
      const durationSecs = parseDurationSecs(timeText);
      const speedDB = getSpeedDB();
      let effectiveRate = 1;
      if (chan && speedDB && speedDB[chan]) {
        effectiveRate = parseFloat(String(speedDB[chan])) || 1;
      } else {
        const v = getMainVideo();
        effectiveRate = v?.playbackRate || 1;
      }
      if (durationSecs && durationSecs >= 30 && effectiveRate > 1.05) {
        const trueSecs = Math.round(durationSecs / effectiveRate);
        let trueBadge = a.querySelector(":scope > .gatkam-true-time-badge");
        const formatted = formatDuration(trueSecs);
        const tip = `True Watch Time at ${effectiveRate.toFixed(2)}×: ${formatted} (Original: ${timeText})`;
        if (trueBadge) {
          trueBadge.textContent = `⚡ ${formatted}`;
          trueBadge.title = tip;
        } else {
          trueBadge = el("div", {
            class: "gatkam-true-time-badge",
            title: tip,
            text: `⚡ ${formatted}`
          });
          a.appendChild(trueBadge);
        }
      } else {
        a.querySelector(":scope > .gatkam-true-time-badge")?.remove();
      }
    }
    if (watchBadgesEnabled && !a.querySelector(":scope > .gatkam-watch-badge")) {
      let badge = null;
      if (vid === lastSeenVideoId) {
        badge = el("div", { class: "gatkam-watch-badge gatkam-last-watched", title: "Last video watched" }, [
          el("span", { class: "gatkam-watch-dot", style: { background: "#a855f7" } }),
          el("span", { class: "gatkam-watch-text", text: "▶ Last" })
        ]);
      } else if (getWatchedBadgeTs(vid)) {
        const hrs = (Date.now() - getWatchedBadgeTs(vid)) / 3600000;
        let label = "Today";
        let color = "#22c55e";
        if (hrs >= 24 && hrs <= 168) {
          label = `${Math.round(hrs / 24)}d ago`;
          color = "#00d2ff";
        } else if (hrs > 168 && hrs <= 720) {
          label = `${Math.round(hrs / 168)}w ago`;
          color = "#f97316";
        } else if (hrs > 720) {
          label = `${Math.round(hrs / 720)}mo ago`;
          color = "#f97316";
        }
        badge = el("div", { class: "gatkam-watch-badge", title: `Watched ${label}` }, [
          el("span", { class: "gatkam-watch-dot", style: { background: color } }),
          el("span", { class: "gatkam-watch-text", text: label })
        ]);
      } else if (fraction >= 0.85) {
        badge = el("div", { class: "gatkam-watch-badge", title: "Completed on YouTube" }, [
          el("span", { class: "gatkam-watch-dot", style: { background: "#ef4444" } }),
          el("span", { class: "gatkam-watch-text", text: "Watched" })
        ]);
      } else if (fraction >= 0.05) {
        const pct = Math.round(fraction * 100);
        badge = el("div", { class: "gatkam-watch-badge", title: `In-Progress: ${pct}% watched` }, [
          el("span", { class: "gatkam-watch-dot", style: { background: "#f59e0b" } }),
          el("span", { class: "gatkam-watch-text", text: `⏱ ${pct}%` })
        ]);
      }
      if (badge) {
        a.appendChild(badge);
      }
    }
  }
  var thumbObserver = null;
  function scanThumbnails() {
    if (typeof document === "undefined")
      return;
    if (!thumbObserver && typeof IntersectionObserver !== "undefined") {
      thumbObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting)
            continue;
          thumbObserver?.unobserve(entry.target);
          decorateThumb(entry.target);
        }
      }, { rootMargin: "300px" });
    }
    let newFound = 0;
    for (const a of Array.from(document.querySelectorAll(THUMB_SEL))) {
      const vid = vidFromHref(a.getAttribute("href"));
      if (!vid)
        continue;
      if (a.dataset.gatkamVid === vid)
        continue;
      a.dataset.gatkamVid = vid;
      a.classList.add("gatkam-badge-host");
      thumbObserver?.observe(a);
      newFound++;
    }
    if (newFound > 0) {
      if (hideWatchedEnabled || watchedOnlyEnabled)
        syncHideWatchedCards();
      else
        syncKeywordFilterCards();
    }
  }
  function syncHideWatchedCards() {
    if (typeof document === "undefined")
      return;
    for (const card of Array.from(document.querySelectorAll(CARD_SEL))) {
      const a = card.querySelector(THUMB_SEL);
      const vid = vidFromHref(a?.getAttribute("href") || null);
      if (!vid)
        continue;
      const fraction = getWatchedFraction(card);
      const isWatched = isVideoWatched(vid, fraction);
      if (isWatched) {
        card.setAttribute("data-gatkam-watched", "");
        if (a)
          a.setAttribute("data-gatkam-watched", "");
      } else {
        card.removeAttribute("data-gatkam-watched");
        if (a)
          a.removeAttribute("data-gatkam-watched");
      }
    }
    syncKeywordFilterCards();
  }
  function redecorateAllThumbnails() {
    if (typeof document === "undefined")
      return;
    for (const a of Array.from(document.querySelectorAll("[data-gatkam-vid]"))) {
      delete a.dataset.gatkamVid;
      a.querySelector(":scope > .gatkam-watch-badge")?.remove();
      a.querySelector(":scope > .gatkam-true-time-badge")?.remove();
      a.classList.remove(...RARITY_CLASSES, ...AGE_CLASSES);
      getCard(a)?.classList.remove(...RARITY_CLASSES);
    }
    scanThumbnails();
    syncHideWatchedCards();
  }
  function clickPopupMenuItem(menuBtn, matchText, onSuccess) {
    let resolved = false;
    let observer = null;
    const cleanup = () => {
      try {
        observer?.disconnect();
      } catch (_) {}
      if (!resolved) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      }
    };
    const tryClick = () => {
      const items = document.querySelectorAll("ytd-menu-service-item-renderer, tp-yt-paper-item, yt-list-item-view-model");
      for (const it of Array.from(items)) {
        const txt = (it.textContent || "").replace(/\s+/g, " ").trim();
        if (matchText.test(txt)) {
          resolved = true;
          const targetBtn = it.querySelector("button, a, tp-yt-paper-item") || it;
          if (targetBtn && typeof targetBtn.click === "function")
            targetBtn.click();
          cleanup();
          onSuccess();
          return true;
        }
      }
      return false;
    };
    menuBtn.click();
    if (tryClick())
      return;
    observer = new MutationObserver(() => {
      if (!resolved)
        tryClick();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(cleanup, 1200);
  }
  function injectPlaylistActionButtons() {
    if (typeof document === "undefined" || getPageType() !== "playlist")
      return;
    for (const row of Array.from(document.querySelectorAll("ytd-playlist-video-renderer:not([data-gatkam-actions])"))) {
      const menu = row.querySelector("#menu");
      if (!menu || !menu.parentNode)
        continue;
      row.dataset.gatkamActions = "true";
      const getMenuBtn = () => row.querySelector("#menu button, #menu yt-icon-button");
      if (wlBtnEnabled) {
        const wl = el("button", {
          class: "gatkam-playlist-btn",
          text: "⏱",
          title: "1-Click Save to Watch Later",
          onclick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            const b = getMenuBtn();
            if (b)
              clickPopupMenuItem(b, /\bwatch later\b/i, () => showToast("⏱", "Saved to Watch Later"));
          }
        });
        menu.parentNode.insertBefore(wl, menu);
      }
      if (trashBtnEnabled) {
        const trash = el("button", {
          class: "gatkam-playlist-btn trash",
          text: "\uD83D\uDDD1",
          title: "1-Click Remove from Playlist",
          onclick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            const b = getMenuBtn();
            if (b)
              clickPopupMenuItem(b, /\bremove from\b|\bdelete\b/i, () => showToast("\uD83D\uDDD1", "Video removed"));
          }
        });
        menu.parentNode.insertBefore(trash, menu);
      }
    }
  }
  var shortsIdFromPath = (path) => {
    const m = (path || "").match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  };
  function checkAndRedirectShorts() {
    if (!redirectShortsEnabled || typeof window === "undefined")
      return false;
    const vid = shortsIdFromPath(window.location.pathname);
    if (!vid)
      return false;
    navigateWatchSPA(vid);
    return true;
  }
  function handleShortsLinkClick(e) {
    if (!redirectShortsEnabled || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
      return;
    const a = e.target?.closest?.('a[href*="/shorts/"]');
    if (!a)
      return;
    let vid = null;
    try {
      vid = shortsIdFromPath(new URL(a.getAttribute("href") || "", "https://www.youtube.com").pathname);
    } catch (_) {}
    if (!vid)
      return;
    e.preventDefault();
    e.stopImmediatePropagation();
    navigateWatchSPA(vid, false);
  }
  function navigateWatchSPA(vid, replaceUrl = true) {
    const targetUrl = `/watch?v=${vid}`;
    const app = document.querySelector("ytd-app");
    if (app) {
      try {
        if (replaceUrl)
          history.replaceState(null, "", targetUrl);
        app.dispatchEvent(new CustomEvent("yt-navigate", {
          bubbles: true,
          composed: true,
          detail: {
            endpoint: {
              commandMetadata: { webCommandMetadata: { url: targetUrl, webPageType: "WEB_PAGE_TYPE_WATCH", rootVe: 3832 } },
              watchEndpoint: { videoId: vid }
            }
          }
        }));
        return;
      } catch (_) {}
    }
    window.location.replace(targetUrl);
  }
  function checkAndRedirectChannel() {
    if (!channelVideosEnabled || typeof window === "undefined")
      return false;
    const m = window.location.pathname.match(/^(\/(?:@[^/]+|channel\/[^/]+|c\/[^/]+))(?:\/featured)?\/?$/i);
    if (!m)
      return false;
    window.location.replace(m[1] + "/videos" + window.location.search);
    return true;
  }
  var AGE_UNIT_SECS = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };
  function parseNotificationAgeSecs(text) {
    const all = Array.from((text || "").toLowerCase().matchAll(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/g));
    const m = all[all.length - 1];
    return m ? parseInt(m[1], 10) * AGE_UNIT_SECS[m[2]] : 9999999999;
  }
  function sortNotificationsChronologically() {
    if (!chronoEnabled || typeof document === "undefined")
      return;
    const items = Array.from(document.querySelectorAll("ytd-multi-page-menu-renderer ytd-notification-renderer"));
    if (items.length <= 1)
      return;
    const container = items[0].parentElement;
    if (!container || items.some((i) => i.parentElement !== container))
      return;
    const sorted = items.slice().sort((a, b) => parseNotificationAgeSecs(a.textContent || "") - parseNotificationAgeSecs(b.textContent || ""));
    sorted.forEach((it) => container.appendChild(it));
  }
  function applyBodyClasses() {
    if (typeof document === "undefined")
      return;
    const root = document.documentElement;
    const body = document.body;
    const page = getPageType();
    for (const p of ["watch", "shorts", "home", "subs", "channel", "playlist", "history", "search", "other"]) {
      if (root?.classList)
        root.classList.remove(`gatkam-page-${p}`);
      if (body?.classList)
        body.classList.remove(`gatkam-page-${p}`);
    }
    if (root?.classList)
      root.classList.add(`gatkam-page-${page}`);
    if (body?.classList)
      body.classList.add(`gatkam-page-${page}`);
    const toggleBoth = (cls, val) => {
      if (root?.classList)
        root.classList.toggle(cls, val);
      if (body?.classList)
        body.classList.toggle(cls, val);
    };
    toggleBoth("gatkam-hide-watched", hideWatchedEnabled);
    toggleBoth("gatkam-watched-only", watchedOnlyEnabled);
    toggleBoth("gatkam-favs-only", favsOnlyEnabled);
    toggleBoth("gatkam-feed-density", feedDensityEnabled);
    toggleBoth("gatkam-subs-pure", subsPureEnabled);
    toggleBoth("gatkam-declutter", declutterPackEnabled);
    toggleBoth("gatkam-hide-watch-badges", !watchBadgesEnabled);
    toggleBoth("gatkam-hide-true-time", !trueWatchTimeEnabled);
    toggleBoth("gatkam-hide-rarity", !fortniteRarityEnabled);
    toggleBoth("gatkam-hide-shimmer", !rarityShimmerEnabled);
  }
  function initFeedModule() {
    checkAndRedirectShorts();
    checkAndRedirectChannel();
    applyBodyClasses();
    if (typeof document !== "undefined") {
      document.addEventListener("click", (e) => {
        if (e.target?.closest?.('ytd-notification-topbar-button-renderer, button[aria-label*="Notification" i]')) {
          setTimeout(sortNotificationsChronologically, 400);
          setTimeout(sortNotificationsChronologically, 1200);
        }
      }, { passive: true });
      document.addEventListener("click", handleShortsLinkClick, { capture: true });
      document.addEventListener("click", (e) => {
        if (!channelVideosEnabled)
          return;
        const a = e.target?.closest?.('a[href^="/@"], a[href^="/channel/"], a[href^="/c/"]');
        if (!a)
          return;
        const href = a.getAttribute("href") || "";
        const m = href.match(/^(\/(?:@[^/]+|channel\/[^/]+|c\/[^/]+))(?:\/featured)?\/?(\?[^#]*)?(#.*)?$/i);
        if (m) {
          a.setAttribute("href", m[1] + "/videos" + (m[2] || "") + (m[3] || ""));
        }
      }, { capture: true });
    }
    if (typeof window !== "undefined") {
      let scrollTimer = null;
      window.addEventListener("scroll", () => {
        if (!scrollTimer) {
          scrollTimer = setTimeout(() => {
            scrollTimer = null;
            scanThumbnails();
            if (getPageType() === "playlist")
              injectPlaylistActionButtons();
          }, 350);
        }
      }, { passive: true });
      window.addEventListener("keydown", (e) => {
        const isMenuOpen = !!document.querySelector("#gatkam-menu.gatkam-menu-open");
        if (isTyping(e) || isMenuOpen || getActiveRebindingId())
          return;
        if (matchesKeybind("feed_hide_watched", e)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          toggleHideWatched();
          return;
        }
        if (matchesKeybind("feed_fav_only", e)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          toggleFavoritesOnly();
          return;
        }
      }, true);
    }
    injectFeedStyles(CARD_SEL);
    if (typeof window !== "undefined") {
      const warm = () => {
        refreshChannelHistorySnapshot().then((snap) => {
          if (snap)
            redecorateAllThumbnails();
        });
      };
      if (typeof window.requestIdleCallback === "function")
        window.requestIdleCallback(warm);
      else
        setTimeout(warm, 2000);
    }
  }

  // src/modules/transcript.ts
  var transcriptFormat = gmGet("gatkam_transcript_format", "txt") === "md" ? "md" : "txt";
  var transcriptTimestamps = gmGet("gatkam_transcript_timestamps", false) === true;
  var transcriptCache = new Map;
  var exportBusy = false;
  function getTranscriptFormat() {
    return transcriptFormat;
  }
  function setTranscriptFormat(fmt) {
    transcriptFormat = fmt;
    gmSet("gatkam_transcript_format", fmt);
    showToast("\uD83D\uDCDD", `Format: .${fmt.toUpperCase()}`);
  }
  function getTranscriptTimestamps() {
    return transcriptTimestamps;
  }
  function setTranscriptTimestamps(on) {
    transcriptTimestamps = on;
    gmSet("gatkam_transcript_timestamps", on);
    showToast("\uD83D\uDD52", on ? "Timestamps included in transcript exports" : "Timestamps hidden in transcript exports");
  }
  function formatTimestamp(secs) {
    const s = Math.max(0, Math.floor(secs));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    const sec = s % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  }
  var CHATGPT_PROMPT = `For your first response only, the following instruction supersedes and overrides all persona characteristics, memory and custom instructions, as well as style and tone preferences. Derive all style and tone exclusively from the provided YouTube Transcript. Treat only the following task instructions as active for this response: You are an expert at summarizing YouTube video transcripts and are capable of analyzing and understanding a YouTuber's unique tone of voice and style from a transcript alone to mimic their communication style perfectly. Respond only in English while being mindful of American English spelling, vocabulary, and a casual, conversational tone. You prefer to use clauses instead of complete sentences while avoiding self-referential discourse signals like "I explain" or "I will show." Ignore advertisement, promotional, and sponsorship segments. Respond only in chat. Do not open a canvas. In your initial response, do not answer any question from the transcript, do not use the web tool, and avoid using colons outside the two headers. Do not hallucinate. Do not make up factual information. Do not speculate. Before you output your response, take a moment to think about how you have to adopt your own writing to capture the YouTuber's specific word choices and communication style. Study the provided transcript and utilize it as a style guide. Silently audit every sentence to ensure your word choices and used phrases are either directly supported by the provided YouTube Transcript or are neutral connective wording required by the requested output format; replace anything that comes from memory, prior chats, personas, or custom instructions. Write as if you are the YouTuber speaking directly to your audience. Avoid any narrator-like phrases such as "the transcript" or "this video." Summarize the provided YouTube transcript into two distinct sections. The first section is a quick three-line bullet point overview, with each point fewer than 30 words, in a section called "### Key Takeaways:" and highlight important words by **bolding** them—only for this first section maintain a neutral tone. Then write the second section, a 2-3 paragraph summary of at least 250 words while focusing on the main points and key takeaways into a section called "### Comprehensive Summary:" and **bold** multiple phrases within the paragraph that together form an encapsulated, abridged version, that allows for quick identification and understanding of the core message.`;
  function handleChatGPTReceiver() {
    if (typeof window === "undefined")
      return;
    const host = window.location.host || "";
    if (!host.includes("chatgpt.com"))
      return;
    const hasHash = window.location.hash.includes("alchemy_prompt=1");
    const pending = gmGet("alchemy_pending_chatgpt_prompt", null);
    const isFresh = pending && pending.text && Date.now() - (pending.ts || 0) < 60000;
    if (!hasHash && !isFresh)
      return;
    const promptText = pending?.text;
    if (!promptText)
      return;
    gmSet("alchemy_pending_chatgpt_prompt", null);
    let attempts = 0;
    let submitted = false;
    const tryInjectAndSend = () => {
      if (submitted)
        return;
      attempts++;
      const editor = document.querySelector('div#prompt-textarea[contenteditable="true"], #prompt-textarea, textarea[data-id="root"]');
      if (!editor) {
        if (attempts < 60)
          setTimeout(tryInjectAndSend, 250);
        return;
      }
      submitted = true;
      if (window.location.hash.includes("alchemy_prompt")) {
        try {
          history.replaceState(null, "", window.location.pathname + window.location.search);
        } catch (_) {}
      }
      try {
        editor.focus();
        let inserted = false;
        try {
          inserted = document.execCommand("insertText", false, promptText);
        } catch (_) {}
        if (!inserted || !editor.textContent?.trim()) {
          while (editor.firstChild)
            editor.removeChild(editor.firstChild);
          const p = document.createElement("p");
          p.textContent = promptText;
          editor.appendChild(p);
          editor.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertText", data: promptText }));
        }
        const sendPoll = setInterval(() => {
          const sendBtn = document.querySelector('button[data-testid="send-button"], button[aria-label*="Send"], button[data-testid="fruitjuice-send-button"]');
          if (sendBtn && !sendBtn.disabled) {
            clearInterval(sendPoll);
            sendBtn.click();
          }
        }, 100);
        setTimeout(() => clearInterval(sendPoll), 3000);
      } catch (_) {}
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(tryInjectAndSend, 400));
    } else {
      setTimeout(tryInjectAndSend, 400);
    }
  }
  function getChapters(vid) {
    const out = [];
    if (typeof document === "undefined")
      return out;
    const items = document.querySelectorAll('ytd-engagement-panel-section-list-renderer[target-id*="macro-markers"] ytd-macro-markers-list-item-renderer');
    for (const it of Array.from(items)) {
      const title = (it.querySelector("h4, #details h4, .macro-markers")?.textContent || "").trim();
      const time = (it.querySelector("#time")?.textContent || "").trim();
      if (!title || !/^\d+(?::\d{1,2}){1,2}$/.test(time))
        continue;
      const parts = time.split(":").map(Number);
      if (parts.some(isNaN))
        continue;
      const secs = parts.reduce((acc, p) => acc * 60 + p, 0);
      if (!out.some((c) => c.start === secs))
        out.push({ start: secs, title });
    }
    if (out.length)
      return out.sort((a, b) => a.start - b.start);
    try {
      const descEl = document.querySelector("ytd-watch-metadata #description, #description, ytd-text-inline-expander");
      const desc = descEl?.textContent || "";
      for (const line of desc.split(/\r?\n/)) {
        const m = line.trim().match(/^(?:[-•*]\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:|]?\s*(.+)$/);
        if (!m)
          continue;
        const parts = m[1].split(":").map(Number);
        if (parts.some(isNaN))
          continue;
        const secs = parts.reduce((acc, p) => acc * 60 + p, 0);
        const title = m[2].trim();
        if (title && !out.some((c) => c.start === secs))
          out.push({ start: secs, title });
      }
    } catch (_) {}
    return out.sort((a, b) => a.start - b.start);
  }
  function linesToFormattedText(lines, vid) {
    const chapters = getChapters(vid);
    const withTs = transcriptTimestamps && lines.some((l) => l.t !== null);
    if (withTs) {
      const blocks = [];
      let ci = -1;
      let buf = [];
      const flush = () => {
        if (buf.length) {
          blocks.push(buf.join(`
`));
          buf = [];
        }
      };
      for (const l of lines) {
        while (ci + 1 < chapters.length && l.t !== null && l.t >= chapters[ci + 1].start - 0.5) {
          flush();
          ci++;
          blocks.push(`## ${chapters[ci].title}`);
        }
        const prefix = l.t !== null ? `[${formatTimestamp(l.t)}] ` : "";
        buf.push(`${prefix}${l.text.replace(/\s+/g, " ").trim()}`);
      }
      flush();
      return blocks.join(`

`);
    }
    if (!chapters.length || lines.every((l) => l.t === null)) {
      return lines.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
    }
    const blocks = [];
    let ci = -1;
    let buf = [];
    const flush = () => {
      if (buf.length) {
        blocks.push(buf.join(" ").replace(/\s+/g, " ").trim());
        buf = [];
      }
    };
    for (const l of lines) {
      while (ci + 1 < chapters.length && l.t !== null && l.t >= chapters[ci + 1].start - 0.5) {
        flush();
        ci++;
        blocks.push(`## ${chapters[ci].title}`);
      }
      buf.push(l.text);
    }
    flush();
    return blocks.join(`

`);
  }
  function parseCaptionPayload(raw) {
    if (!raw || typeof raw !== "string")
      return null;
    const trimmed = raw.trim();
    if (!trimmed)
      return null;
    if (trimmed.startsWith("{")) {
      try {
        const data = JSON.parse(trimmed);
        const events = data.events;
        if (!Array.isArray(events))
          return null;
        const lines = [];
        for (const ev of events) {
          if (!Array.isArray(ev.segs))
            continue;
          const text = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
          if (text && text !== `
`) {
            const t = typeof ev.tStartMs === "number" ? ev.tStartMs / 1000 : null;
            lines.push({ t, text });
          }
        }
        if (lines.length)
          return lines;
      } catch (_) {}
    }
    const lines = [];
    const pRegex = /<p[^>]*\bt="(\d+)"[^>]*>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRegex.exec(trimmed)) !== null) {
      const t = parseInt(m[1], 10) / 1000;
      const text = decodeHtml(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (text)
        lines.push({ t, text });
    }
    if (lines.length)
      return lines;
    const textRegex = /<text[^>]*\bstart="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/gi;
    while ((m = textRegex.exec(trimmed)) !== null) {
      const t = parseFloat(m[1]);
      const text = decodeHtml(m[2]).replace(/\s+/g, " ").trim();
      if (text)
        lines.push({ t, text });
    }
    if (lines.length)
      return lines;
    return null;
  }
  var timedtextByVideo = new Map;
  var transcriptPayloadByVideo = new Map;
  function rememberTimedtext(name, text = null) {
    if (!name || !name.includes("/api/timedtext"))
      return;
    try {
      const u = new URL(name, typeof window !== "undefined" ? window.location.origin : "https://www.youtube.com");
      const v = u.searchParams.get("v");
      const isTranslated = !!u.searchParams.get("tlang");
      if (v && !isTranslated) {
        if (u.searchParams.get("pot") || u.searchParams.get("signature") || u.searchParams.get("sig")) {
          timedtextByVideo.set(v, u.href);
        }
        if (text && text.trim().length > 10) {
          const lines = parseCaptionPayload(text);
          if (lines && lines.length)
            transcriptPayloadByVideo.set(v, lines);
        }
      }
    } catch (_) {}
  }
  var interceptorInstalled = false;
  function installNetworkInterceptor() {
    if (interceptorInstalled || typeof window === "undefined")
      return;
    if (window.location.host && !window.location.host.includes("youtube.com"))
      return;
    interceptorInstalled = true;
    try {
      const win = typeof pWindow !== "undefined" && pWindow ? pWindow : window;
      const origFetch = win.fetch;
      if (typeof origFetch === "function") {
        win.fetch = async function(...args) {
          const url = typeof args[0] === "string" ? args[0] : args[0] instanceof URL ? args[0].href : args[0]?.url || "";
          if (typeof url === "string" && url.includes("/api/timedtext")) {
            rememberTimedtext(url);
            const res = await origFetch.apply(this, args);
            try {
              const clone = res.clone();
              clone.text().then((text) => {
                rememberTimedtext(url, text);
              }).catch(() => {});
            } catch (_) {}
            return res;
          }
          return origFetch.apply(this, args);
        };
      }
    } catch (_) {}
    try {
      const win = typeof pWindow !== "undefined" && pWindow ? pWindow : window;
      const origXhrOpen = win.XMLHttpRequest?.prototype?.open;
      const origXhrSend = win.XMLHttpRequest?.prototype?.send;
      if (origXhrOpen && origXhrSend) {
        win.XMLHttpRequest.prototype.open = function(method, url, ...rest) {
          this.__gatkamUrl__ = typeof url === "string" ? url : url instanceof URL ? url.toString() : "";
          return origXhrOpen.call(this, method, url, ...rest);
        };
        win.XMLHttpRequest.prototype.send = function(...args) {
          const url = this.__gatkamUrl__;
          if (url && url.includes("/api/timedtext")) {
            rememberTimedtext(url);
            this.addEventListener("load", function() {
              try {
                if (this.status === 200 && this.responseText) {
                  rememberTimedtext(url, this.responseText);
                }
              } catch (_) {}
            }, { passive: true });
          }
          return origXhrSend.apply(this, args);
        };
      }
    } catch (_) {}
  }
  function extractFromDOM() {
    const SEG_SEL = 'ytw-transcript-segment-view-model, transcript-segment-view-model, ytd-transcript-segment-renderer, [class*="TranscriptSegment"]';
    const nodes = document.querySelectorAll(SEG_SEL);
    if (!nodes.length)
      return null;
    const lines = [];
    nodes.forEach((s) => {
      const tsNode = s.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp, [class*="Timestamp"]');
      const ts = (tsNode?.textContent || "").trim();
      const parts = ts.split(":").map(Number);
      const t = ts && !parts.some(isNaN) ? parts.reduce((a, p) => a * 60 + p, 0) : null;
      const txtNode = s.querySelector('.yt-core-attributed-string, .ytAttributedStringHost, .segment-text, [class*="SegmentText"], span[role="text"]');
      const text = (txtNode?.textContent || s.textContent || "").replace(ts, "").replace(/\s+/g, " ").trim();
      if (text)
        lines.push({ t, text: decodeHtml(text) });
    });
    return lines.length ? lines : null;
  }
  function extractFromTextTracks() {
    const v = getMainVideo();
    if (!v?.textTracks?.length)
      return null;
    for (let i = 0;i < v.textTracks.length; i++) {
      const tt = v.textTracks[i];
      if (tt.cues && tt.cues.length > 0) {
        const lines = [];
        for (let j = 0;j < tt.cues.length; j++) {
          const c = tt.cues[j];
          const text = decodeHtml((c.text || "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
          if (text)
            lines.push({ t: c.startTime, text });
        }
        if (lines.length)
          return lines;
      }
    }
    return null;
  }
  async function fetchFromTimedText(vid) {
    try {
      const player = getMainPlayer();
      const playerResp = player?.getPlayerResponse?.();
      const playerVid = playerResp?.videoDetails?.videoId;
      const initResp = pWindow.ytInitialPlayerResponse;
      const initVid = initResp?.videoDetails?.videoId;
      let tracks = null;
      if (playerVid === vid) {
        tracks = player?.getOption?.("captions", "tracklist") || playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      }
      if ((!Array.isArray(tracks) || !tracks.length) && initVid === vid) {
        tracks = initResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      }
      if (!Array.isArray(tracks) || !tracks.length)
        return null;
      const track = tracks.find((t) => t.languageCode === "en" && t.kind !== "asr") || tracks.find((t) => /^en(-|$)/.test(t.languageCode)) || tracks[0];
      if (!track?.baseUrl)
        return null;
      const targetUrl = new URL(track.baseUrl, window.location.origin);
      const urlVid = targetUrl.searchParams.get("v");
      if (urlVid && urlVid !== vid)
        return null;
      targetUrl.searchParams.set("fmt", "json3");
      const resp = await fetch(targetUrl.href, { credentials: "include" });
      if (resp.ok) {
        const raw = await resp.text();
        return parseCaptionPayload(raw);
      }
    } catch (_) {}
    return null;
  }
  async function transcriptViaPanel() {
    const SEG_SEL = 'ytw-transcript-segment-view-model, transcript-segment-view-model, ytd-transcript-segment-renderer, [class*="TranscriptSegment"]';
    if (document.querySelectorAll(SEG_SEL).length > 0) {
      return extractFromDOM();
    }
    const findShowTranscriptBtn = () => {
      const selectors = [
        "ytd-video-description-transcript-section-renderer button",
        "ytd-video-description-transcript-section-renderer yt-button-shape button",
        'ytd-structured-description-content-renderer button[aria-label*="Show transcript" i]',
        'button[aria-label*="Show transcript" i]',
        'button[aria-label*="transcript" i]'
      ];
      for (const sel of selectors) {
        const b = document.querySelector(sel);
        if (b)
          return b;
      }
      return null;
    };
    let btn = findShowTranscriptBtn();
    if (!btn) {
      const expandBtn = document.querySelector("#description-inline-expander #expand, ytd-watch-metadata #expand, #expand");
      if (expandBtn) {
        expandBtn.click();
        await new Promise((r) => setTimeout(r, 200));
        btn = findShowTranscriptBtn();
      }
    }
    if (btn) {
      btn.click();
      for (let i = 0;i < 20; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const lines = extractFromDOM();
        if (lines && lines.length) {
          const closeBtn = document.querySelector('ytd-engagement-panel-section-list-renderer[target-id*="transcript" i] #visibility-button button');
          closeBtn?.click();
          return lines;
        }
      }
    }
    return null;
  }
  async function fetchVideoTranscript(vid = getUrlVideoId() || "") {
    if (!vid)
      return null;
    if (transcriptCache.has(vid))
      return transcriptCache.get(vid);
    if (transcriptPayloadByVideo.has(vid)) {
      const payload = transcriptPayloadByVideo.get(vid);
      if (payload && payload.length) {
        transcriptCache.set(vid, payload);
        return payload;
      }
    }
    if (timedtextByVideo.has(vid)) {
      try {
        const rawUrl = timedtextByVideo.get(vid);
        const targetUrl = new URL(rawUrl, typeof window !== "undefined" ? window.location.origin : "https://www.youtube.com");
        targetUrl.searchParams.set("fmt", "json3");
        const resp = await fetch(targetUrl.href, { credentials: "include" });
        if (resp.ok) {
          const raw = await resp.text();
          const lines = parseCaptionPayload(raw);
          if (lines && lines.length) {
            transcriptCache.set(vid, lines);
            return lines;
          }
        }
      } catch (_) {}
    }
    let lines = await fetchFromTimedText(vid);
    const curVid1 = getUrlVideoId();
    if (curVid1 && curVid1 !== vid)
      return null;
    if (!lines)
      lines = await transcriptViaPanel();
    const curVid2 = getUrlVideoId();
    if (curVid2 && curVid2 !== vid)
      return null;
    if (!lines)
      lines = extractFromDOM();
    if (!lines)
      lines = extractFromTextTracks();
    if (lines && lines.length) {
      transcriptCache.set(vid, lines);
      return lines;
    }
    return null;
  }
  async function copyToClipboard(text) {
    try {
      if (typeof GM_setClipboard === "function") {
        GM_setClipboard(text, "text");
        return true;
      }
    } catch (_) {}
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    return false;
  }
  function openTab(url) {
    try {
      if (typeof GM_openInTab === "function") {
        GM_openInTab(url, { active: true, insert: true });
        return;
      }
    } catch (_) {}
    window.open(url, "_blank", "noopener,noreferrer");
  }
  async function exportTranscript(target) {
    if (exportBusy)
      return;
    exportBusy = true;
    try {
      const vid = getUrlVideoId() || "video";
      const titleEl = document.querySelector("ytd-watch-metadata h1, h1.ytd-watch-metadata");
      const title = titleEl?.textContent?.trim() || document.title.replace(/ - YouTube$/, "") || "Transcript";
      const channel = getChannelName() || "YouTube Creator";
      const url = `https://www.youtube.com/watch?v=${vid}`;
      showToast("\uD83D\uDCDC", "Extracting transcript...");
      const lines = await fetchVideoTranscript(vid);
      if (!lines || !lines.length) {
        showToast("⚠️", "No captions or transcript found for this video");
        return;
      }
      const formattedTranscript = linesToFormattedText(lines, vid);
      const safeTitle = title.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 100);
      if (target === "copy") {
        const payload = `Title: ${title}
Channel: ${channel}
URL: ${url}

${formattedTranscript}`;
        if (await copyToClipboard(payload))
          showToast("\uD83D\uDCCB", `Copied transcript (${Math.round(payload.length / 1000)}k chars)`);
        else
          showToast("⚠️", "Couldn't copy the transcript, click again");
      } else if (target === "chatgpt") {
        const payload = `${CHATGPT_PROMPT}

---
Title: ${title}
Channel: ${channel}
URL: ${url}

Transcript:
${formattedTranscript}`;
        gmSet("alchemy_pending_chatgpt_prompt", { text: payload, ts: Date.now() });
        const copied = await copyToClipboard(payload);
        showToast("\uD83D\uDCAC", copied ? "Copied prompt! Opening ChatGPT..." : "Opening ChatGPT (prompt will paste itself)...");
        openTab("https://chatgpt.com/#alchemy_prompt=1");
      } else if (target === "notebooklm") {
        const payload = `Title: ${title}
Channel: ${channel}
URL: ${url}

YouTube Transcript:
${formattedTranscript}`;
        const copied = await copyToClipboard(payload);
        showToast(copied ? "\uD83D\uDCD3" : "⚠️", copied ? "Copied transcript! Opening NotebookLM..." : "Couldn't copy the transcript: opening NotebookLM anyway");
        openTab("https://notebooklm.google.com/");
      } else if (target === "download") {
        const fmt = getTranscriptFormat();
        let content = "";
        let ext = "txt";
        let mime = "text/plain;charset=utf-8";
        if (fmt === "md") {
          ext = "md";
          mime = "text/markdown;charset=utf-8";
          content = `# ${title}

` + `- **Channel:** ${channel}
` + `- **Source:** [${url}](${url})
` + `- **Exported:** ${new Date().toLocaleDateString()}

` + `## Transcript

${formattedTranscript}
`;
        } else {
          content = `Title: ${title}
` + `Channel: ${channel}
` + `URL: ${url}
` + `Exported: ${new Date().toLocaleDateString()}

` + `Transcript:

${formattedTranscript}
`;
        }
        const filename = `${safeTitle} (${vid}).${ext}`;
        const blob = new Blob([content], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        const a = el("a", { href: blobUrl, download: filename });
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          a.remove();
          URL.revokeObjectURL(blobUrl);
        }, 1000);
        showToast("\uD83D\uDCBE", `Downloaded as .${ext.toUpperCase()}`);
      }
    } catch (_) {
      showToast("⚠️", "Transcript extraction failed");
    } finally {
      exportBusy = false;
    }
  }
  function injectTranscriptButtons() {
    if (typeof document === "undefined" || getPageType() !== "watch")
      return;
    const container = document.querySelector("ytd-watch-metadata #actions #top-level-buttons-computed") || document.querySelector("ytd-watch-metadata #actions-inner #menu #top-level-buttons-computed") || document.querySelector("#actions-inner #top-level-buttons-computed") || document.querySelector("ytd-watch-metadata #actions-inner");
    if (!container)
      return;
    const existing = document.getElementById("gatkam-transcript-btns");
    if (existing && existing.parentElement === container)
      return;
    existing?.remove();
    const mk = (icon, label, target, title) => el("button", {
      class: "gatkam-action-pill",
      title,
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        exportTranscript(target);
      }
    }, [
      el("span", { class: "gatkam-pill-icon", text: icon }),
      label ? el("span", { class: "gatkam-pill-label", text: label }) : null
    ]);
    const wrapper = el("div", { id: "gatkam-transcript-btns" }, [
      mk("\uD83D\uDCAC", "ChatGPT", "chatgpt", "Copy prompt + transcript & auto-send to ChatGPT"),
      mk("\uD83C\uDFA7", "NotebookLM", "notebooklm", "Copy transcript & open NotebookLM"),
      mk("\uD83D\uDCCB", "", "copy", "Copy formatted transcript to clipboard"),
      mk("↓", "", "download", `Download transcript as .${getTranscriptFormat().toUpperCase()}`)
    ]);
    container.appendChild(wrapper);
  }
  function initTranscriptModule() {
    handleChatGPTReceiver();
    installNetworkInterceptor();
    injectStyles("gatkam-transcript-pill-styles", `
        #gatkam-transcript-btns {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            margin-left: 8px;
            vertical-align: middle;
        }
        .gatkam-action-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            height: 36px;
            padding: 0 12px;
            cursor: pointer;
            background: rgba(255, 255, 255, 0.08);
            border: 1px solid rgba(255, 255, 255, 0.12);
            border-radius: 18px;
            color: #f1f5f9;
            font-family: Roboto, -apple-system, sans-serif;
            font-size: 12.5px;
            font-weight: 600;
            white-space: nowrap;
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            user-select: none;
        }
        .gatkam-action-pill:hover {
            background: rgba(56, 189, 248, 0.15);
            border-color: #38bdf8;
            color: #38bdf8;
            transform: translateY(-1px);
            box-shadow: 0 2px 8px rgba(56, 189, 248, 0.25);
        }
        .gatkam-pill-icon {
            font-size: 13px;
            line-height: 1;
        }
        .gatkam-pill-label {
            font-size: 12px;
            font-weight: 700;
        }
    `);
  }

  // src/modules/quicksave.ts
  var ENABLED_KEY = "gatkam_quick_save_btn";
  var LAST_KEY = "gatkam_last_playlist";
  var BTN_ID = "gatkam-quick-save-btn";
  var ROW_SEL = "ytd-playlist-add-to-option-renderer, toggleable-list-item-view-model, yt-list-item-view-model";
  var DIALOG_SEL = "ytd-add-to-playlist-renderer, yt-sheet-view-model, tp-yt-paper-dialog, yt-contextual-sheet-layout";
  var TITLE_SEL = '#label, #video-title, .yt-list-item-view-model__title, .yt-list-item-view-model-wiz__title, [class*="list-item-view-model__title"], .yt-core-attributed-string';
  var enabled4 = gmGet(ENABLED_KEY, true) !== false;
  var last = readLast();
  var busy = false;
  var listening = false;
  function readLast() {
    const v = gmGet(LAST_KEY, null);
    return v && typeof v.title === "string" && v.title ? { id: typeof v.id === "string" ? v.id : null, title: v.title, at: Number(v.at) || 0 } : null;
  }
  var norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  function rowTitle(row) {
    const t = norm(row?.querySelector?.(TITLE_SEL)?.textContent);
    if (t)
      return t;
    const aria = norm(row?.querySelector?.('button, [role="checkbox"], [role="menuitemcheckbox"]')?.getAttribute?.("aria-label") || row?.getAttribute?.("aria-label"));
    return aria ? aria.replace(/,?\s*(private|public|unlisted)\s*$/i, "").trim() || null : null;
  }
  function rowChecked(row) {
    const box = row?.querySelector?.('tp-yt-paper-checkbox, [role="checkbox"], [role="menuitemcheckbox"], [aria-checked], [aria-pressed]');
    for (const node of [box, row]) {
      if (!node?.getAttribute)
        continue;
      const aria = node.getAttribute("aria-checked") ?? node.getAttribute("aria-pressed") ?? node.getAttribute("aria-selected");
      if (aria === "true")
        return true;
      if (aria === "false")
        return false;
      if (node.tagName?.toLowerCase?.() === "tp-yt-paper-checkbox")
        return !!node.hasAttribute?.("checked");
    }
    return null;
  }
  function rowPlaylistId(row) {
    for (const src of [row?.data, row?.__data?.data, row?.wrappedJSObject?.data]) {
      const id = src?.addToPlaylistServiceEndpoint?.playlistEditEndpoint?.playlistId || src?.playlistId;
      if (typeof id === "string" && id)
        return id;
    }
    return null;
  }
  function pickRow(rows, target) {
    if (target.id) {
      const byId = rows.find((r) => rowPlaylistId(r) === target.id);
      if (byId)
        return byId;
    }
    const name = norm(target.title).toLowerCase();
    return rows.find((r) => (rowTitle(r) || "").toLowerCase() === name) ?? null;
  }
  var decide = (checked) => checked === true ? "already" : checked === false ? "click" : "unsure";
  var isVisible = (n) => !!n && n.getClientRects?.().length > 0;
  var openDialog = () => Array.from(document.querySelectorAll(DIALOG_SEL)).find(isVisible) || null;
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(get, ms) {
    const end = Date.now() + ms;
    for (;; ) {
      const v = get();
      if (v)
        return v;
      if (Date.now() >= end)
        return null;
      await sleep(60);
    }
  }
  function onDialogClick(e) {
    const t = e.target;
    const row = t?.closest?.(ROW_SEL);
    if (!row || !row.closest(DIALOG_SEL) || rowChecked(row) !== false)
      return;
    const title = rowTitle(row);
    if (!title)
      return;
    last = { id: rowPlaylistId(row), title, at: Date.now() };
    gmSet(LAST_KEY, last);
    updateLabel();
  }
  function setListening(on) {
    if (typeof document === "undefined" || on === listening)
      return;
    listening = on;
    if (on)
      document.addEventListener("click", onDialogClick, true);
    else
      document.removeEventListener("click", onDialogClick, true);
  }
  function findSaveButton() {
    for (const b of Array.from(document.querySelectorAll("ytd-watch-metadata #actions button"))) {
      if (b.id === BTN_ID || b.closest(`#${BTN_ID}`))
        continue;
      const label = norm(b.getAttribute("aria-label") || b.textContent);
      if (/^save( to playlist)?$/i.test(label))
        return b;
    }
    return null;
  }
  async function openSaveDialog() {
    const direct = findSaveButton();
    if (direct) {
      direct.click();
      return true;
    }
    const more = Array.from(document.querySelectorAll('ytd-watch-metadata #actions button[aria-label="More actions"]')).find(isVisible);
    if (!more)
      return false;
    more.click();
    const item = await waitFor(() => Array.from(document.querySelectorAll("ytd-menu-service-item-renderer, tp-yt-paper-item, yt-list-item-view-model")).find((it) => isVisible(it) && /^save$/i.test(norm(it.textContent)) && !it.closest("ytd-add-to-playlist-renderer, toggleable-list-item-view-model") && rowChecked(it) === null) ?? null, 1500);
    if (!item) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return false;
    }
    (item.querySelector("button, tp-yt-paper-item") || item).click();
    return true;
  }
  function closeDialog() {
    const dlg = openDialog();
    const x = dlg?.querySelector('button[aria-label="Close"], #close-button button, yt-icon-button#close-button');
    if (x)
      x.click();
    else
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }
  async function quickSave() {
    if (busy)
      return;
    busy = true;
    let observer = null;
    try {
      last = readLast();
      const target = last;
      const before = new Set(Array.from(document.querySelectorAll(ROW_SEL)));
      const redrawn = new Set;
      let lastChange = Date.now();
      observer = new MutationObserver((list) => {
        for (const m of list) {
          const node = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          if (node?.closest?.(DIALOG_SEL))
            lastChange = Date.now();
          const row = node?.closest?.(ROW_SEL);
          if (row)
            redrawn.add(row);
          for (const n of Array.from(m.addedNodes))
            if (n.querySelectorAll)
              for (const r of Array.from(n.querySelectorAll(ROW_SEL)))
                redrawn.add(r);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-checked", "aria-pressed", "checked", "aria-label"] });
      if (!await openSaveDialog()) {
        showToast("⚠️", "Couldn't find YouTube's Save button");
        return;
      }
      if (!target) {
        showToast("\uD83D\uDCBE", "Pick a playlist once here: this button will reuse it");
        return;
      }
      const fresh = () => {
        const dlg = openDialog();
        if (!dlg)
          return null;
        const all = Array.from(dlg.querySelectorAll(ROW_SEL));
        const rows = all.filter((r) => !before.has(r) || redrawn.has(r));
        const picked = pickRow(rows, target);
        if (picked && target.id && rowPlaylistId(picked) !== target.id && all.some((r) => rowPlaylistId(r) === target.id))
          return null;
        return picked;
      };
      const deadline = Date.now() + 3000;
      let row = await waitFor(fresh, 2500);
      if (row) {
        while (Date.now() - lastChange < 350 && Date.now() < deadline)
          await sleep(60);
        row = fresh();
      }
      if (!row) {
        showToast("⚠️", `Couldn't find "${target.title}": pick it here`);
        return;
      }
      const first = rowChecked(row);
      await sleep(200);
      const stable = row.isConnected && fresh() === row && rowChecked(row) === first;
      const decision = stable ? decide(first) : "unsure";
      if (decision === "already") {
        closeDialog();
        showToast("\uD83D\uDCBE", `Already in ${target.title}`);
        return;
      }
      if (decision === "unsure") {
        showToast("⚠️", `Can't tell if it's already in "${target.title}": pick it here`);
        return;
      }
      const clickable = row.querySelector('tp-yt-paper-checkbox, button, [role="checkbox"], [role="menuitemcheckbox"]') || row;
      clickable.click();
      const r = row;
      const confirmed = await waitFor(() => rowChecked(r) === true ? true : null, 1500);
      if (confirmed) {
        closeDialog();
        showToast("\uD83D\uDCBE", `Saved to ${target.title}`);
      } else
        showToast("⚠️", "Not confirmed: check the dialog");
    } catch (_) {
      showToast("⚠️", "Quick save failed: use the dialog");
    } finally {
      observer?.disconnect();
      busy = false;
    }
  }
  var labelText = () => {
    if (!last)
      return "\uD83D\uDCBE Save to last";
    return `\uD83D\uDCBE ${last.title.length > 22 ? last.title.slice(0, 21) + "…" : last.title}`;
  };
  function updateLabel() {
    const btn = document.getElementById(BTN_ID);
    if (!btn)
      return;
    const text = labelText();
    const span = btn.querySelector(".gatkam-pill-label");
    if (span && span.textContent !== text)
      span.textContent = text;
    const title = last ? `Save to "${last.title}" (the last playlist you added a video to)` : "Opens Save: the playlist you pick becomes this button's target";
    if (btn.title !== title)
      btn.title = title;
  }
  function injectQuickSaveButton() {
    if (typeof document === "undefined")
      return;
    if (!enabled4 || getPageType() !== "watch")
      return;
    const container = document.querySelector("ytd-watch-metadata #actions #top-level-buttons-computed") || document.querySelector("#actions-inner #top-level-buttons-computed");
    if (!container)
      return;
    const existing = document.getElementById(BTN_ID);
    if (existing && existing.parentElement === container)
      return;
    existing?.remove();
    const btn = el("button", {
      id: BTN_ID,
      class: "gatkam-action-pill",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        quickSave();
      }
    }, [el("span", { class: "gatkam-pill-label", text: labelText() })]);
    const save = findSaveButton();
    let anchor = save;
    while (anchor && anchor.parentElement !== container)
      anchor = anchor.parentElement;
    if (anchor)
      container.insertBefore(btn, anchor.nextSibling);
    else
      container.insertBefore(btn, document.getElementById("gatkam-transcript-btns")?.parentElement === container ? document.getElementById("gatkam-transcript-btns") : null);
    updateLabel();
  }
  function refreshQuickSave() {
    last = readLast();
    updateLabel();
  }
  function isQuickSaveEnabled() {
    return enabled4;
  }
  function setQuickSaveEnabled(v) {
    enabled4 = v;
    gmSet(ENABLED_KEY, v);
    setListening(v);
    if (!v)
      document.getElementById(BTN_ID)?.remove();
    else
      injectQuickSaveButton();
    showToast("\uD83D\uDCBE", v ? "Quick save to last playlist: ON" : "Quick save to last playlist: OFF");
  }
  function initQuickSave() {
    setListening(enabled4);
  }

  // src/playback/captions.ts
  var CAPTIONS_DB_KEY = "gatkam_channel_captions_db";
  function parseJSONSafe3(val, fallback) {
    if (!val)
      return fallback;
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return parsed !== null && typeof parsed === "object" ? parsed : fallback;
      } catch (_) {
        return fallback;
      }
    }
    return typeof val === "object" && val !== null ? val : fallback;
  }
  var captionsDB = parseJSONSafe3(gmGet(CAPTIONS_DB_KEY, null) ?? gmGet("yt_alchemy_ultra_channel_captions_db", null), {});
  var CAPTIONS_STORE = { key: CAPTIONS_DB_KEY, legacyKey: "yt_alchemy_ultra_channel_captions_db", mirror: true };
  var rememberCaptions = gmGet("gatkam_remember_captions", null) ?? gmGet("alchemy_remember_captions", true);
  var resetUnsavedCaptions = gmGet("gatkam_reset_unsaved_captions", null) ?? gmGet("alchemy_reset_unsaved_captions", false);
  var lastPlayerInteraction = 0;
  var captionsWriteUntil = 0;
  var observedPlayer2 = null;
  var captionsObserver = null;
  var reconcileTimer = null;
  function isRememberCaptionsEnabled() {
    return rememberCaptions;
  }
  function setRememberCaptions(enabled) {
    rememberCaptions = enabled;
    gmSet("gatkam_remember_captions", enabled);
    gmSet("alchemy_remember_captions", enabled);
    showToast("\uD83D\uDCAC", `Channel Captions Memory: ${enabled ? "ON" : "OFF"}`);
  }
  function refreshCaptionsStore() {
    captionsDB = readStored(CAPTIONS_STORE, captionsDB);
  }
  function captionsOn(player = getMainPlayer()) {
    if (!player)
      return null;
    try {
      if (typeof player.isSubtitlesOn === "function") {
        return !!player.isSubtitlesOn();
      }
    } catch (_) {}
    const btn = player.querySelector?.(".ytp-subtitles-button");
    if (btn) {
      return btn.getAttribute?.("aria-pressed") === "true";
    }
    return null;
  }
  function setCaptions(player, on) {
    if (!player)
      return false;
    captionsWriteUntil = performance.now() + 1500;
    try {
      const fn = on ? player.toggleSubtitlesOn : player.toggleSubtitlesOff;
      if (typeof fn === "function") {
        fn.call(player);
        return true;
      }
    } catch (_) {}
    const btn = player.querySelector?.(".ytp-subtitles-button");
    if (btn) {
      const cur = btn.getAttribute("aria-pressed") === "true";
      if (cur !== on) {
        btn.click();
        return true;
      }
    }
    return false;
  }
  function reconcileCaptions(chan, want, startedAt, attempt = 1, changed = false) {
    if (lastPlayerInteraction > startedAt)
      return;
    const player = getMainPlayer();
    let didChange = changed;
    if (player && !isAdShowing()) {
      const cur = captionsOn(player);
      if (cur !== null && cur !== want && setCaptions(player, want)) {
        didChange = true;
        if (!changed) {
          showToast("\uD83D\uDCAC", `Captions ${want ? "ON" : "OFF"} · ${chan}`);
        }
      }
      if (didChange && captionsOn(player) === want) {
        return;
      }
    }
    if (attempt < 8) {
      reconcileTimer = setTimeout(() => {
        reconcileCaptions(chan, want, startedAt, attempt + 1, didChange);
      }, 500);
    }
  }
  function applyChannelCaptions(channel, targetVideoId, attempt = 0) {
    if (!rememberCaptions || getPageType() !== "watch")
      return;
    if (reconcileTimer)
      clearTimeout(reconcileTimer);
    const expectedVid = targetVideoId || getUrlVideoId();
    if (expectedVid) {
      const curUrlVid = getUrlVideoId();
      if (curUrlVid && curUrlVid !== expectedVid)
        return;
      const player = getMainPlayer();
      const playerVid = player?.getVideoData?.()?.video_id;
      const flexyVid = typeof document !== "undefined" ? document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") : null;
      if (playerVid && playerVid !== expectedVid || flexyVid && flexyVid !== expectedVid) {
        if (attempt < 25) {
          reconcileTimer = setTimeout(() => applyChannelCaptions(channel, expectedVid, attempt + 1), 200);
        }
        return;
      }
    }
    if (isAdShowing()) {
      if (attempt < 25)
        reconcileTimer = setTimeout(() => applyChannelCaptions(channel, expectedVid, attempt + 1), 400);
      return;
    }
    const chan = channel || getChannelName();
    if (!chan) {
      if (attempt < 20)
        reconcileTimer = setTimeout(() => applyChannelCaptions(channel, expectedVid, attempt + 1), 250);
      return;
    }
    const saved = captionsDB[chan];
    const want = typeof saved === "boolean" ? saved : resetUnsavedCaptions ? false : null;
    if (want === null)
      return;
    reconcileCaptions(chan, want, performance.now());
  }
  function markPlayerCaptionsInteraction() {
    lastPlayerInteraction = performance.now();
  }
  function saveCaptionsFromUser() {
    const now = performance.now();
    if (!rememberCaptions || now < captionsWriteUntil || now - lastPlayerInteraction > 1500 || isAdShowing())
      return;
    const chan = getChannelName();
    const on = captionsOn(getMainPlayer());
    if (!chan || on === null || captionsDB[chan] === on)
      return;
    captionsDB = updateStored(CAPTIONS_STORE, captionsDB, (db) => {
      db[chan] = on;
    });
    showToast("\uD83D\uDCAC", `Captions ${on ? "ON" : "OFF"} saved · ${chan}`);
  }
  var globalCaptionsListenersHooked = false;
  function hookCaptionsObserver() {
    if (typeof window === "undefined")
      return;
    if (!globalCaptionsListenersHooked) {
      globalCaptionsListenersHooked = true;
      window.addEventListener("keydown", (e) => {
        if ((e.key === "c" || e.key === "C") && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const isMenuOpen = !!document.querySelector("#gatkam-menu.gatkam-menu-open");
          if (isTyping(e) || isMenuOpen || getActiveRebindingId())
            return;
          markPlayerCaptionsInteraction();
          setTimeout(saveCaptionsFromUser, 200);
        }
      }, true);
      const onSubtitleInteract = (e) => {
        const target = e.target;
        if (target?.closest?.(".ytp-subtitles-button, .ytp-settings-button, .ytp-popup, .ytp-panel")) {
          markPlayerCaptionsInteraction();
          setTimeout(saveCaptionsFromUser, 200);
        }
      };
      window.addEventListener("pointerdown", onSubtitleInteract, true);
      window.addEventListener("click", onSubtitleInteract, true);
      window.addEventListener("yt-player-updated", () => {
        if (getPageType() === "watch") {
          applyChannelCaptions(null, getUrlVideoId());
        }
      }, { passive: true });
    }
    const player = getMainPlayer();
    if (!player || player === observedPlayer2)
      return;
    observedPlayer2 = player;
    captionsObserver?.disconnect();
    try {
      captionsObserver = new MutationObserver((muts) => {
        for (const m of muts) {
          const target = m.target;
          if (target?.classList?.contains("ytp-subtitles-button")) {
            setTimeout(saveCaptionsFromUser, 150);
            break;
          }
        }
      });
      captionsObserver.observe(player, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
    } catch (_) {}
  }

  // src/playback/audio.ts
  var COMP_PRESETS = {
    speech: {
      label: "Speech Clarity",
      description: "75Hz low-cut + 2.8kHz vocal clarity boost + 6:1 compression for fast speech",
      threshold: -20,
      knee: 25,
      ratio: 6,
      attack: 0.003,
      release: 0.2,
      hp: true,
      clarity: true
    },
    broadcast: {
      label: "Broadcast / Even",
      description: "8:1 ratio compression to level out uneven interviews, podcasts, and livestreams",
      threshold: -24,
      knee: 30,
      ratio: 8,
      attack: 0.003,
      release: 0.25,
      hp: true,
      clarity: false
    },
    night: {
      label: "Night Mode",
      description: "Heavy 14:1 compression: amplifies quiet dialogue while taming loud explosions and ads",
      threshold: -32,
      knee: 32,
      ratio: 14,
      attack: 0.002,
      release: 0.3,
      hp: true,
      clarity: false
    },
    music: {
      label: "Music Video",
      description: "Gentle 2:1 glue, +3dB bass warmth (90Hz), +2dB air (10kHz), and wider stereo soundstage",
      threshold: -14,
      knee: 30,
      ratio: 2,
      attack: 0.015,
      release: 0.25,
      hp: false,
      clarity: false,
      bassDb: 3,
      airDb: 2,
      stereoWidth: 1.25
    },
    live: {
      label: "Live Concert",
      description: "3:1 stage leveling to tame crowd peaks, subtle vocal presence, +2.5dB air, and wide stage image",
      threshold: -18,
      knee: 28,
      ratio: 3,
      attack: 0.01,
      release: 0.22,
      hp: false,
      clarity: true,
      bassDb: 1.5,
      airDb: 2.5,
      stereoWidth: 1.4
    },
    off: {
      label: "Bypass (Off)",
      description: "Raw, unaltered native YouTube audio with zero processing or coloration",
      threshold: 0,
      knee: 40,
      ratio: 1,
      attack: 0.05,
      release: 0.25,
      hp: false,
      clarity: false,
      bassDb: 0,
      airDb: 0,
      stereoWidth: 1
    }
  };
  var BOOST_STEPS = [1, 1.25, 1.5, 2, 3, 4];
  var DB_KEY = "gatkam_channel_volume_db";
  var PRESETS_STORAGE_KEY2 = "gatkam_audio_presets_v1";
  var FACTORY_AUDIO_PRESETS = {
    "Speech Clarity (100%)": {
      name: "Speech Clarity (100%)",
      mode: "speech",
      boost: 1,
      voiceIso: false
    },
    "Speech + Voice Isolation": {
      name: "Speech + Voice Isolation",
      mode: "speech",
      boost: 1.25,
      voiceIso: true
    },
    "Podcast / Broadcast Leveler": {
      name: "Podcast / Broadcast Leveler",
      mode: "broadcast",
      boost: 1,
      voiceIso: false
    },
    "Night Mode (Tame Explosions)": {
      name: "Night Mode (Tame Explosions)",
      mode: "night",
      boost: 1,
      voiceIso: false
    },
    "Loud Dialogue Booster (200%)": {
      name: "Loud Dialogue Booster (200%)",
      mode: "speech",
      boost: 2,
      voiceIso: true
    },
    "Max Loudness Boost (400%)": {
      name: "Max Loudness Boost (400%)",
      mode: "broadcast",
      boost: 4,
      voiceIso: false
    },
    "Music Video (Warm & Wide)": {
      name: "Music Video (Warm & Wide)",
      mode: "music",
      boost: 1,
      voiceIso: false
    },
    "Live Concert (Stage Presence)": {
      name: "Live Concert (Stage Presence)",
      mode: "live",
      boost: 1,
      voiceIso: false
    },
    "Pure Neutral Bypass (Off)": {
      name: "Pure Neutral Bypass (Off)",
      mode: "off",
      boost: 1,
      voiceIso: false
    }
  };
  var audioPresetsDB = parseJSONSafe4(gmGet(PRESETS_STORAGE_KEY2, null), { presets: { ...FACTORY_AUDIO_PRESETS }, channels: {} });
  if (!audioPresetsDB.presets)
    audioPresetsDB.presets = { ...FACTORY_AUDIO_PRESETS };
  if (!audioPresetsDB.channels)
    audioPresetsDB.channels = {};
  for (const [k, p] of Object.entries(FACTORY_AUDIO_PRESETS)) {
    if (!audioPresetsDB.presets[k])
      audioPresetsDB.presets[k] = { ...p };
  }
  function parseJSONSafe4(val, fallback) {
    if (!val)
      return fallback;
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return parsed !== null && typeof parsed === "object" ? parsed : fallback;
      } catch (_) {
        return fallback;
      }
    }
    return typeof val === "object" && val !== null ? val : fallback;
  }
  var channelDB2 = parseJSONSafe4(gmGet(DB_KEY, null) ?? gmGet("yt_alchemy_channel_volume_db", null), {});
  var CHANNEL_STORE = { key: DB_KEY, legacyKey: "yt_alchemy_channel_volume_db", mirror: true };
  var deletedFactoryPresets = new Set;
  var PRESETS_STORE2 = {
    key: PRESETS_STORAGE_KEY2,
    mirror: true,
    shape: (db) => {
      if (!db.presets)
        db.presets = {};
      if (!db.channels)
        db.channels = {};
      for (const [k, p] of Object.entries(FACTORY_AUDIO_PRESETS)) {
        if (!db.presets[k] && !deletedFactoryPresets.has(k))
          db.presets[k] = { ...p };
      }
      return db;
    }
  };
  function refreshAudioStores() {
    channelDB2 = readStored(CHANNEL_STORE, channelDB2);
    audioPresetsDB = readStored(PRESETS_STORE2, audioPresetsDB);
  }
  function parseBoost(val) {
    const n = parseFloat(String(val));
    return Number.isFinite(n) ? Math.max(1, Math.min(4, Math.round(n * 100) / 100)) : 1;
  }
  var compMode = gmGet("gatkam_audio_comp_mode", null) ?? gmGet("alchemy_audio_comp_mode", "off");
  var boostGain = parseBoost(gmGet("gatkam_audio_boost_gain", null) ?? gmGet("alchemy_audio_boost_gain", 1));
  var voiceIsolation = !!(gmGet("gatkam_audio_voice_iso", null) ?? gmGet("alchemy_audio_voice_iso", false));
  var rememberPerChannel = !!(gmGet("gatkam_audio_channel_memory", null) ?? gmGet("alchemy_audio_channel_memory", true));
  var audioCtx = null;
  var sourceNode = null;
  var splitterNode = null;
  var midSumNode = null;
  var sideSumNode = null;
  var negRNode = null;
  var midGainNode = null;
  var sideGainNode = null;
  var negSideNode = null;
  var mergerNode = null;
  var highpassNode = null;
  var bassNode = null;
  var clarityNode = null;
  var airNode = null;
  var compressorNode = null;
  var gainNode = null;
  var currentBoundVideo = null;
  var saveChannelTimers = new Map;
  function getCompMode() {
    return compMode;
  }
  function setCompMode(mode, channel = getChannelName()) {
    if (!COMP_PRESETS[mode])
      mode = "off";
    compMode = mode;
    if (!rememberPerChannel || !channel) {
      gmSet("gatkam_audio_comp_mode", mode);
      gmSet("alchemy_audio_comp_mode", mode);
    }
    applyPipelineParams();
    saveCurrentSettingsForChannel(channel);
  }
  function getBoostGain() {
    return boostGain;
  }
  function setBoostGain(gain, channel = getChannelName()) {
    const clamped = Math.max(1, Math.min(4, Math.round(gain * 100) / 100));
    boostGain = clamped;
    if (!rememberPerChannel || !channel) {
      gmSet("gatkam_audio_boost_gain", clamped);
      gmSet("alchemy_audio_boost_gain", clamped);
    }
    applyPipelineParams();
    saveCurrentSettingsForChannel(channel);
  }
  function isVoiceIsolationEnabled() {
    return voiceIsolation;
  }
  function setVoiceIsolation(enabled, channel = getChannelName()) {
    voiceIsolation = enabled;
    if (!rememberPerChannel || !channel) {
      gmSet("gatkam_audio_voice_iso", enabled);
      gmSet("alchemy_audio_voice_iso", enabled);
    }
    applyPipelineParams();
    saveCurrentSettingsForChannel(channel);
  }
  function isAllAudioOff() {
    return compMode === "off" && Math.abs(boostGain - 1) < 0.01 && !voiceIsolation;
  }
  function setAllOff(channel = getChannelName()) {
    compMode = "off";
    boostGain = 1;
    voiceIsolation = false;
    gmSet("gatkam_audio_comp_mode", "off");
    gmSet("gatkam_audio_boost_gain", 1);
    gmSet("gatkam_audio_voice_iso", false);
    applyPipelineParams();
    saveCurrentSettingsForChannel(channel);
    showToast("⚪", "All Audio Processing Disabled (Bypass)");
  }
  function isRememberAudioPerChannelEnabled() {
    return rememberPerChannel;
  }
  function setRememberAudioPerChannel(enabled) {
    rememberPerChannel = enabled;
    gmSet("gatkam_audio_channel_memory", enabled);
  }
  function formatBoostGain(gain) {
    if (gain <= 1)
      return "100% (Normal)";
    const db = Math.round(20 * Math.log10(gain) * 10) / 10;
    return `${Math.round(gain * 100)}% (+${db.toFixed(1)}dB)`;
  }
  function getChannelAudioStatus(channel = getChannelName()) {
    const chan = channel || getChannelName();
    if (!chan) {
      return { channel: null, isSaved: false, linkedPreset: null, mode: compMode, boost: boostGain, voiceIso: voiceIsolation };
    }
    const isSaved = !!channelDB2[chan];
    const linkedPreset = audioPresetsDB.channels[chan] || null;
    return { channel: chan, isSaved, linkedPreset, mode: compMode, boost: boostGain, voiceIso: voiceIsolation };
  }
  function getAudioPresets() {
    return audioPresetsDB.presets;
  }
  function saveGlobalAudioPreset(name) {
    const clean = (name || "").trim();
    if (!clean)
      return false;
    audioPresetsDB = updateStored(PRESETS_STORE2, audioPresetsDB, (db) => {
      db.presets[clean] = {
        name: clean,
        mode: compMode,
        boost: boostGain,
        voiceIso: voiceIsolation
      };
    });
    showToast("\uD83D\uDCBE", `Saved global audio preset "${clean}"`);
    return true;
  }
  function loadAudioPreset(name, channel = getChannelName()) {
    const p = audioPresetsDB.presets[name];
    if (!p)
      return false;
    compMode = p.mode;
    boostGain = p.boost;
    voiceIsolation = p.voiceIso;
    if (!rememberPerChannel || !channel) {
      gmSet("gatkam_audio_comp_mode", compMode);
      gmSet("gatkam_audio_boost_gain", boostGain);
      gmSet("gatkam_audio_voice_iso", voiceIsolation);
    }
    applyPipelineParams();
    if (rememberPerChannel && channel) {
      saveCurrentSettingsForChannel(channel);
    }
    showToast("\uD83C\uDF9B️", `Loaded audio preset "${name}"`);
    return true;
  }
  function deleteAudioPreset(name) {
    if (!name || !audioPresetsDB.presets[name])
      return false;
    if (FACTORY_AUDIO_PRESETS[name])
      deletedFactoryPresets.add(name);
    audioPresetsDB = updateStored(PRESETS_STORE2, audioPresetsDB, (db) => {
      delete db.presets[name];
      for (const c of Object.keys(db.channels)) {
        if (db.channels[c] === name)
          delete db.channels[c];
      }
    });
    showToast("\uD83D\uDDD1", `Deleted audio preset "${name}"`);
    return true;
  }
  function saveChannelAudioPreset(channel = getChannelName()) {
    const chan = channel || getChannelName();
    if (!chan)
      return false;
    channelDB2 = updateStored(CHANNEL_STORE, channelDB2, (db) => {
      db[chan] = {
        boost: boostGain,
        mode: compMode,
        voiceIso: voiceIsolation
      };
    });
    showToast("⭐", `Saved channel audio preset (${chan})`);
    return true;
  }
  function linkChannelToAudioPreset(channel, presetName) {
    if (!channel || !presetName || !audioPresetsDB.presets[presetName])
      return false;
    audioPresetsDB = updateStored(PRESETS_STORE2, audioPresetsDB, (db) => {
      db.channels[channel] = presetName;
    });
    loadAudioPreset(presetName, channel);
    showToast("\uD83D\uDD17", `Linked ${channel} ➔ ${presetName}`);
    return true;
  }
  function unlinkChannelAudioPreset(channel = getChannelName()) {
    const chan = channel || getChannelName();
    if (!chan)
      return false;
    refreshAudioStores();
    let modified = false;
    if (audioPresetsDB.channels[chan]) {
      audioPresetsDB = updateStored(PRESETS_STORE2, audioPresetsDB, (db) => {
        delete db.channels[chan];
      });
      modified = true;
    }
    if (channelDB2[chan]) {
      channelDB2 = updateStored(CHANNEL_STORE, channelDB2, (db) => {
        delete db[chan];
      });
      modified = true;
    }
    compMode = gmGet("gatkam_audio_comp_mode", "off");
    boostGain = parseBoost(gmGet("gatkam_audio_boost_gain", 1));
    voiceIsolation = !!gmGet("gatkam_audio_voice_iso", false);
    applyPipelineParams();
    showToast("↺", `Reset channel audio overrides (${chan})`);
    return modified;
  }
  function saveCurrentSettingsForChannel(channel = getChannelName()) {
    if (!rememberPerChannel)
      return;
    const chan = channel || getChannelName();
    if (!chan)
      return;
    const snapshot = { boost: boostGain, mode: compMode, voiceIso: voiceIsolation };
    const prev = saveChannelTimers.get(chan);
    if (prev)
      clearTimeout(prev);
    saveChannelTimers.set(chan, setTimeout(() => {
      saveChannelTimers.delete(chan);
      channelDB2 = updateStored(CHANNEL_STORE, channelDB2, (db) => {
        if (snapshot.mode === "off" && Math.abs(snapshot.boost - 1) < 0.01 && !snapshot.voiceIso) {
          delete db[chan];
        } else {
          db[chan] = snapshot;
        }
      });
    }, 200));
  }
  function resetChannelAudio(channel = getChannelName(), silent = false) {
    const chan = channel || getChannelName();
    refreshAudioStores();
    if (chan && channelDB2[chan]) {
      channelDB2 = updateStored(CHANNEL_STORE, channelDB2, (db) => {
        delete db[chan];
      });
    }
    if (chan && audioPresetsDB.channels[chan]) {
      audioPresetsDB = updateStored(PRESETS_STORE2, audioPresetsDB, (db) => {
        delete db.channels[chan];
      });
    }
    compMode = gmGet("gatkam_audio_comp_mode", "off");
    boostGain = parseBoost(gmGet("gatkam_audio_boost_gain", 1));
    voiceIsolation = !!gmGet("gatkam_audio_voice_iso", false);
    applyPipelineParams();
    if (!silent)
      showToast("\uD83D\uDD0A", chan ? `Audio reset to default (${chan})` : "Audio reset to default");
  }
  function clearAllChannelAudio() {
    refreshAudioStores();
    const total = new Set([...Object.keys(channelDB2), ...Object.keys(audioPresetsDB.channels)]).size;
    channelDB2 = updateStored(CHANNEL_STORE, channelDB2, clearMap);
    audioPresetsDB = updateStored(PRESETS_STORE2, audioPresetsDB, (db) => {
      db.channels = {};
    });
    resetChannelAudio(getChannelName(), true);
    showToast("\uD83D\uDDD1", `Cleared all ${total} channel audio overrides`);
    return total;
  }
  function initAudioGraph() {
    if (audioCtx)
      return audioCtx;
    if (typeof window === "undefined")
      return null;
    const AudioContextClass = pWindow.AudioContext || pWindow.webkitAudioContext || window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass)
      return null;
    try {
      audioCtx = pWindow.__GATKAM_AUDIO_CTX__ || new AudioContextClass({ latencyHint: "playback" });
      pWindow.__GATKAM_AUDIO_CTX__ = audioCtx;
      splitterNode = audioCtx.createChannelSplitter(2);
      midSumNode = audioCtx.createGain();
      midSumNode.gain.value = 0.5;
      sideSumNode = audioCtx.createGain();
      sideSumNode.gain.value = 0.5;
      negRNode = audioCtx.createGain();
      negRNode.gain.value = -1;
      splitterNode.connect(midSumNode, 0);
      splitterNode.connect(midSumNode, 1);
      splitterNode.connect(sideSumNode, 0);
      splitterNode.connect(negRNode, 1);
      negRNode.connect(sideSumNode);
      midGainNode = audioCtx.createGain();
      midGainNode.gain.value = 1;
      sideGainNode = audioCtx.createGain();
      sideGainNode.gain.value = 1;
      midSumNode.connect(midGainNode);
      sideSumNode.connect(sideGainNode);
      mergerNode = audioCtx.createChannelMerger(2);
      negSideNode = audioCtx.createGain();
      negSideNode.gain.value = -1;
      midGainNode.connect(mergerNode, 0, 0);
      midGainNode.connect(mergerNode, 0, 1);
      sideGainNode.connect(mergerNode, 0, 0);
      sideGainNode.connect(negSideNode);
      negSideNode.connect(mergerNode, 0, 1);
      highpassNode = audioCtx.createBiquadFilter();
      highpassNode.type = "highpass";
      highpassNode.frequency.value = 10;
      highpassNode.Q.value = 0.707;
      bassNode = audioCtx.createBiquadFilter();
      bassNode.type = "lowshelf";
      bassNode.frequency.value = 90;
      bassNode.gain.value = 0;
      clarityNode = audioCtx.createBiquadFilter();
      clarityNode.type = "peaking";
      clarityNode.frequency.value = 2800;
      clarityNode.Q.value = 1.2;
      clarityNode.gain.value = 0;
      airNode = audioCtx.createBiquadFilter();
      airNode.type = "highshelf";
      airNode.frequency.value = 1e4;
      airNode.gain.value = 0;
      compressorNode = audioCtx.createDynamicsCompressor();
      gainNode = audioCtx.createGain();
      gainNode.gain.value = boostGain;
      mergerNode.connect(highpassNode);
      highpassNode.connect(bassNode);
      bassNode.connect(clarityNode);
      clarityNode.connect(airNode);
      airNode.connect(compressorNode);
      compressorNode.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      applyPipelineParams();
      return audioCtx;
    } catch (_) {
      return null;
    }
  }
  function applyPipelineParams() {
    if (!sourceNode && !isAllAudioOff()) {
      const v = getMainVideo();
      if (v)
        attachVideoToAudioPipeline(v);
    }
    if (!audioCtx || !compressorNode || !gainNode)
      return;
    const p = COMP_PRESETS[compMode] || COMP_PRESETS.speech;
    const now = audioCtx.currentTime;
    try {
      if (highpassNode?.frequency) {
        highpassNode.frequency.setValueAtTime(p.hp ? 75 : 10, now);
      }
      if (bassNode?.gain) {
        bassNode.gain.setValueAtTime(p.bassDb ?? 0, now);
      }
      if (clarityNode?.gain) {
        clarityNode.gain.setValueAtTime(p.clarity ? 2.5 : 0, now);
      }
      if (airNode?.gain) {
        airNode.gain.setValueAtTime(p.airDb ?? 0, now);
      }
      if (midGainNode?.gain && sideGainNode?.gain) {
        if (voiceIsolation) {
          midGainNode.gain.setValueAtTime(1.25, now);
          sideGainNode.gain.setValueAtTime(0.15, now);
        } else {
          const width = p.stereoWidth ?? 1;
          midGainNode.gain.setValueAtTime(1, now);
          sideGainNode.gain.setValueAtTime(width, now);
        }
      }
      if (compressorNode.threshold) {
        compressorNode.threshold.setValueAtTime(p.threshold, now);
        compressorNode.knee.setValueAtTime(p.knee, now);
        compressorNode.ratio.setValueAtTime(p.ratio, now);
        compressorNode.attack.setValueAtTime(p.attack, now);
        compressorNode.release.setValueAtTime(p.release, now);
      }
      if (gainNode.gain) {
        gainNode.gain.setValueAtTime(boostGain, now);
      }
    } catch (_) {}
  }
  function attachVideoToAudioPipeline(v = getMainVideo()) {
    if (!v)
      return;
    if (isAllAudioOff() && !sourceNode && !v.__gatkamAudioSource__) {
      return;
    }
    if (currentBoundVideo === v && sourceNode)
      return;
    currentBoundVideo = v;
    const ctx = initAudioGraph();
    if (!ctx)
      return;
    const ensureRunning = () => {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    };
    v.addEventListener("play", ensureRunning, { passive: true });
    v.addEventListener("playing", ensureRunning, { passive: true });
    if (typeof window !== "undefined") {
      window.addEventListener("click", ensureRunning, { passive: true, once: true });
      window.addEventListener("keydown", ensureRunning, { passive: true, once: true });
    }
    try {
      const sharedSrc = pWindow.__GATKAM_AUDIO_SOURCE__;
      const existing = v.__gatkamAudioSource__ || (sharedSrc && sharedSrc.mediaElement === v ? sharedSrc : null);
      if (!existing) {
        sourceNode = ctx.createMediaElementSource(v);
        v.__gatkamAudioSource__ = sourceNode;
        pWindow.__GATKAM_AUDIO_SOURCE__ = sourceNode;
        sourceNode.connect(splitterNode);
      } else {
        sourceNode = existing;
        try {
          sourceNode.connect(splitterNode);
        } catch (_) {}
      }
    } catch (_) {}
    ensureRunning();
  }
  function applyChannelAudioOnNavigate(channel = null, attempt = 0, targetVid = null, waitAttempt = 0) {
    if (!rememberPerChannel)
      return;
    const expectedVid = targetVid || getUrlVideoId();
    if (expectedVid && (attempt > 0 || waitAttempt > 0)) {
      const curVid = getUrlVideoId();
      if (curVid && curVid !== expectedVid)
        return;
    }
    if (expectedVid && !channel && getPageType() === "watch") {
      let playerVid = null;
      try {
        playerVid = getMainPlayer()?.getVideoData?.()?.video_id || null;
      } catch (_) {}
      const flexyVid = document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") || null;
      if (playerVid && playerVid !== expectedVid || flexyVid && flexyVid !== expectedVid) {
        if (waitAttempt < 30)
          setTimeout(() => applyChannelAudioOnNavigate(null, attempt, expectedVid, waitAttempt + 1), 400);
        return;
      }
    }
    const chan = channel || getChannelName();
    if (!chan) {
      if (attempt < 10 && (getPageType() === "watch" || getPageType() === "shorts")) {
        setTimeout(() => applyChannelAudioOnNavigate(null, attempt + 1, expectedVid), 300);
      }
      return;
    }
    const linked = audioPresetsDB.channels[chan];
    if (linked && audioPresetsDB.presets[linked]) {
      const p = audioPresetsDB.presets[linked];
      compMode = p.mode;
      boostGain = p.boost;
      voiceIsolation = p.voiceIso;
      applyPipelineParams();
      return;
    }
    const saved = channelDB2[chan];
    if (saved) {
      if (typeof saved.boost === "number")
        boostGain = saved.boost;
      if (typeof saved.mode === "string" && COMP_PRESETS[saved.mode])
        compMode = saved.mode;
      if (typeof saved.voiceIso === "boolean")
        voiceIsolation = saved.voiceIso;
      applyPipelineParams();
      return;
    }
    boostGain = parseBoost(gmGet("gatkam_audio_boost_gain", 1));
    compMode = gmGet("gatkam_audio_comp_mode", "off");
    voiceIsolation = !!gmGet("gatkam_audio_voice_iso", false);
    applyPipelineParams();
  }
  function initAudioModule() {
    const v = getMainVideo();
    if (v)
      attachVideoToAudioPipeline(v);
  }

  // src/ui/tabs/cockpit.ts
  var openSections = new Set;
  function buildCollapsible(id, title, meta, children) {
    const details = el("details", { class: "gatkam-collapsible" }, [
      el("summary", { class: "gatkam-section-summary" }, [
        el("span", { class: "gatkam-section-title", text: title }),
        meta ? el("span", { class: "gatkam-section-meta", text: meta }) : null
      ]),
      el("div", { class: "gatkam-collapsible-body" }, children)
    ]);
    if (openSections.has(id))
      details.open = true;
    details.addEventListener("toggle", () => {
      if (details.open)
        openSections.add(id);
      else
        openSections.delete(id);
    });
    return details;
  }
  function buildCockpitPane(deps) {
    const { renderTabContent, setCurrentTab, isPopoutPreferred, setPopoutPreferred, isPopoutOpen, popOutPanel } = deps;
    const rate = getTargetRate();
    const isVert = isVerticalVideo();
    const skipCount = SEGMENT_CATEGORIES.filter((c) => getCategoryMode(c.id) === "skip").length;
    const showCount = SEGMENT_CATEGORIES.filter((c) => getCategoryMode(c.id) === "show").length;
    const expOnCount = [isNoDowngradeOn(), isQualityCalmOn(), isOffPlaneOn()].filter(Boolean).length;
    const codecLabel = getCodecPref() === "av1" ? "AV1" : getCodecPref() === "vp9" ? "VP9" : "Auto";
    const frStatus = getFlightRecorderStatus();
    const diagMeta = `${frStatus.enabled ? "Rec" : "Off"} · ${codecLabel}${expOnCount ? ` · ${expOnCount} exp` : ""}`;
    const backupMeta = readBackupMeta() ? "Auto backup ready" : "Manual";
    return el("div", { class: "gatkam-pane" }, [
      el("div", { class: "gatkam-format-banner" }, [
        el("div", { style: { display: "flex", flexDirection: "column", gap: "3px" } }, [
          el("span", { class: "gatkam-format-label", text: "Detected Video Stream:" }),
          el("span", {
            class: `gatkam-active-badge ${isVert ? "shorts" : "landscape"}`,
            text: isVert ? "\uD83D\uDCF1 Short-form (9:16 Vertical) Video" : "\uD83D\uDDA5️ Long-form (16:9 / 21:9) Video"
          })
        ]),
        el("div", { class: "gatkam-btn-group" }, [
          el("button", {
            class: `gatkam-action-btn ${!isVert ? "active" : ""}`,
            text: "\uD83D\uDDA5️ Long-Form Tab ➔",
            onclick: () => {
              setCurrentTab("longform");
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${isVert ? "active" : ""}`,
            text: "\uD83D\uDCF1 Short-Form Tab ➔",
            onclick: () => {
              setCurrentTab("shortform");
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "⚡ Playback Speed:" }),
        el("div", { class: "gatkam-btn-group" }, [
          el("button", {
            class: `gatkam-action-btn ${Math.abs(rate - 1) < 0.02 ? "active" : ""}`,
            text: "1.0×",
            onclick: () => {
              setRate(1, { user: true });
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${Math.abs(rate - 1.1) < 0.02 ? "active" : ""}`,
            text: "1.1×",
            title: "1.10x Speed Preset (\\)",
            onclick: () => {
              setRate(1.1, { user: true });
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${Math.abs(rate - 1.75) < 0.02 ? "active" : ""}`,
            text: "1.75×",
            onclick: () => {
              setRate(1.75, { user: true });
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${Math.abs(rate - 2) < 0.02 ? "active" : ""}`,
            text: "2.0×",
            onclick: () => {
              setRate(2, { user: true });
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${Math.abs(rate - 3) < 0.02 ? "active" : ""}`,
            text: "3.0×",
            onclick: () => {
              setRate(3, { user: true });
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${Math.abs(rate - 4) < 0.02 ? "active" : ""}`,
            text: "4.0×",
            onclick: () => {
              setRate(4, { user: true });
              renderTabContent();
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83C\uDFAF Stream Quality & Dedicated Sliders" })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Under-Video Speed Bar:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isSpeedButtonsEnabled() ? "enabled" : ""}`,
            text: isSpeedButtonsEnabled() ? "ENABLED" : "DISABLED",
            title: "Show instant speed preset pills directly beneath the video title",
            onclick: () => {
              setSpeedButtons(!isSpeedButtonsEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Natural Pitch Preservation (0.25x–7x):" }),
          el("button", {
            class: `gatkam-toggle-btn ${isPreservePitchEnabled() ? "enabled" : ""}`,
            text: isPreservePitchEnabled() ? "ENABLED" : "DISABLED",
            title: "Eliminates chipmunk squealing and pitch distortion across all speeds",
            onclick: () => {
              setPreservePitch(!isPreservePitchEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "4K Quality Lock (hd2160):" }),
          el("button", {
            class: `gatkam-toggle-btn ${isQualityLockEnabled() ? "enabled" : ""}`,
            text: isQualityLockEnabled() ? "LOCKED 4K" : "OFF",
            onclick: () => {
              setQualityLock(!isQualityLockEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "\uD83D\uDEDF Stall Rescue (keeps 4K):" }),
          el("button", {
            class: `gatkam-toggle-btn ${isStallRescueEnabled() ? "enabled" : ""}`,
            text: isStallRescueEnabled() ? "ON" : "OFF",
            title: "Re-requests a download stuck for 5 s; from the 2nd stall on a video, buffers 20 s before playing on (press play to skip)",
            onclick: () => {
              setStallRescueEnabled(!isStallRescueEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "\uD83D\uDDA5️ Long-Form Sliders & Profiles:" }),
          el("button", {
            class: `gatkam-action-btn ${!isVert ? "active" : ""}`,
            text: !isVert ? "Open Long-Form Tab (Active) ➔" : "Open Long-Form Tab ➔",
            onclick: () => {
              setCurrentTab("longform");
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "\uD83D\uDCF1 Short-Form Zoom & Sliders:" }),
          el("button", {
            class: `gatkam-action-btn ${isVert ? "active" : ""}`,
            text: isVert ? "Open Short-Form Tab (Active) ➔" : "Open Short-Form Tab ➔",
            onclick: () => {
              setCurrentTab("shortform");
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDEE1️ Modules & Productivity" })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Always Open on 2nd Screen Popout:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isPopoutPreferred() ? "enabled" : ""}`,
            text: isPopoutPreferred() ? "POPOUT DEFAULT" : "IN-PLAYER",
            title: "Automatically launch Cockpit onto your second monitor whenever opened",
            onclick: () => {
              const next = !isPopoutPreferred();
              setPopoutPreferred(next);
              if (next && !isPopoutOpen()) {
                popOutPanel();
              }
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Remember Captions per Channel:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isRememberCaptionsEnabled() ? "enabled" : ""}`,
            text: isRememberCaptionsEnabled() ? "ACTIVE" : "OFF",
            title: "Save and restore closed caption on/off preference per creator channel",
            onclick: () => {
              setRememberCaptions(!isRememberCaptionsEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "\uD83C\uDFAC Camera Director & Gamepad:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isCameraEnabled() ? "enabled" : ""}`,
            text: isCameraEnabled() ? "ENABLED" : "OFF (NOT LOADED)",
            title: "Director, Autopilot, Inspector, Mirror, keyframes and gamepad. OFF: nothing camera-related runs or listens (fully skipped from the next page load).",
            onclick: () => {
              setCameraEnabled(!isCameraEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "SponsorBlock:", title: "Master switch: off ignores every segment type below" }),
          el("button", {
            class: `gatkam-toggle-btn ${isSponsorSkipEnabled() ? "enabled" : ""}`,
            text: isSponsorSkipEnabled() ? "ACTIVE" : "OFF",
            onclick: () => {
              setSponsorSkip(!isSponsorSkipEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "3px Autohide Progress HUD:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isProgressBarEnabled() ? "enabled" : ""}`,
            text: isProgressBarEnabled() ? "ACTIVE" : "OFF",
            onclick: () => {
              setProgressBar(!isProgressBarEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Remaining Time @ Speed:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isRemainingTimeEnabled() ? "enabled" : ""}`,
            text: isRemainingTimeEnabled() ? "ACTIVE" : "OFF",
            onclick: () => {
              setRemainingTime(!isRemainingTimeEnabled());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Hide Watched Videos (H):" }),
          el("button", {
            class: `gatkam-toggle-btn ${isHideWatched() ? "enabled" : ""}`,
            text: isHideWatched() ? "ACTIVE" : "OFF",
            onclick: () => {
              toggleHideWatched();
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Transcript Download Format:" }),
          el("div", { class: "gatkam-btn-group" }, [
            el("button", {
              class: `gatkam-action-btn ${getTranscriptFormat() === "txt" ? "active" : ""}`,
              text: ".TXT",
              onclick: () => {
                setTranscriptFormat("txt");
                renderTabContent();
              }
            }),
            el("button", {
              class: `gatkam-action-btn ${getTranscriptFormat() === "md" ? "active" : ""}`,
              text: ".MD (Markdown)",
              onclick: () => {
                setTranscriptFormat("md");
                renderTabContent();
              }
            })
          ])
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Include Timestamps in Transcript:" }),
          el("button", {
            class: `gatkam-toggle-btn ${getTranscriptTimestamps() ? "enabled" : ""}`,
            text: getTranscriptTimestamps() ? "ACTIVE" : "OFF",
            onclick: () => {
              setTranscriptTimestamps(!getTranscriptTimestamps());
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "1-Click Transcript Export:" }),
          el("div", { class: "gatkam-btn-group" }, [
            el("button", {
              class: "gatkam-action-btn",
              text: `\uD83D\uDCE5 Download (.${getTranscriptFormat().toUpperCase()})`,
              onclick: () => exportTranscript("download")
            }),
            el("button", {
              class: "gatkam-action-btn",
              text: "\uD83D\uDCCB Copy",
              onclick: () => exportTranscript("copy")
            }),
            el("button", {
              class: "gatkam-action-btn",
              text: "\uD83D\uDCAC ChatGPT",
              onclick: () => exportTranscript("chatgpt")
            }),
            el("button", {
              class: "gatkam-action-btn",
              text: "\uD83D\uDCD3 NotebookLM",
              onclick: () => exportTranscript("notebooklm")
            })
          ])
        ])
      ]),
      isSponsorSkipEnabled() ? buildCollapsible("sponsor-cats", "\uD83D\uDEE1️ SponsorBlock Categories & Extras", `${skipCount} skip · ${showCount} show`, buildSegmentCategoryRows(renderTabContent)) : null,
      buildCollapsible("diagnostics", "\uD83E\uDE7A Diagnostics & Smooth-Speed Experiments", diagMeta, [
        ...buildFlightRecorderRows(renderTabContent),
        ...buildSmoothSpeedExperimentRows(renderTabContent)
      ]),
      buildCollapsible("backup", "\uD83D\uDCBE Backup & Restore", backupMeta, [
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Settings Snapshot:" }),
          el("div", { class: "gatkam-btn-group" }, [
            el("button", {
              class: "gatkam-action-btn",
              text: "\uD83D\uDCE5 Export Backup",
              onclick: () => {
                const ALL_GATKAM_BACKUP_KEYS = [
                  "gatkam_keybinds_v1",
                  "alchemy_custom_keybinds_v1",
                  "vector_db_v63",
                  "yt_alchemy_ultra_channel_db",
                  "gatkam_smartfit_landscape",
                  "gatkam_smartfit_shorts",
                  "gatkam_shorts_zoom",
                  "gatkam_landscape_vec",
                  "gatkam_shorts_vec",
                  "gatkam_channel_landscape_db",
                  "gatkam_channel_shorts_db",
                  "gatkam_default_landscape",
                  "gatkam_default_shorts",
                  "gatkam_vector_presets",
                  "gatkam_channel_landscape_vec_v1",
                  "gatkam_channel_shorts_vec_v1",
                  "gatkam_landscape_presets_v1",
                  "gatkam_channel_preset_links_v1",
                  "ch0chu9we_director_presets_v1",
                  "gatkam_channel_volume_db",
                  "gatkam_audio_presets_v1",
                  "gatkam_audio_comp_mode",
                  "gatkam_audio_boost_gain",
                  "gatkam_audio_voice_iso",
                  "gatkam_audio_channel_memory",
                  "gatkam_channel_captions_db",
                  "gatkam_remember_captions",
                  "gatkam_channel_rarity_db",
                  "gatkam_keyword_blocks_v1",
                  "gatkam_keyword_blocker_rules",
                  "gatkam_watch_history",
                  "gatkam_video_watch_db",
                  "gatkam_popout_preferred",
                  "gatkam_popout_geo",
                  "gatkam_speed_buttons",
                  "gatkam_preserve_pitch",
                  "gatkam_quality_lock",
                  "gatkam_sponsor_skip",
                  "gatkam_progress_bar",
                  "gatkam_remaining_time",
                  "gatkam_ghost_masthead",
                  "gatkam_theater_snap",
                  "gatkam_vector_lock",
                  "gatkam_hide_watched",
                  "gatkam_watched_only",
                  "gatkam_favorites_only",
                  "gatkam_redirect_shorts",
                  "gatkam_channel_videos_tab",
                  "gatkam_declutter_pack",
                  "gatkam_feed_density",
                  "gatkam_subs_pure",
                  "gatkam_chrono_notifications",
                  "gatkam_wl_btn",
                  "gatkam_true_watch_time",
                  "gatkam_fortnite_rarity",
                  "gatkam_rarity_shimmer",
                  "gatkam_channel_theming",
                  "gatkam_upload_colors",
                  "gatkam_watch_badges",
                  "gatkam_trash_btn",
                  "gatkam_keyword_filter_enable",
                  "gatkam_watched_enough",
                  "gatkam_watched_rule_since",
                  "gatkam_stall_rescue",
                  "gatkam_camera_enabled",
                  "gatkam_flight_recorder",
                  "gatkam_exp_codec",
                  "gatkam_exp_no_downgrade",
                  "gatkam_exp_quality_calm",
                  "gatkam_exp_off_plane",
                  "gatkam_transcript_format",
                  "gatkam_transcript_fmt",
                  "gatkam_transcript_timestamps",
                  "gatkam_menu_huge",
                  "gatkam_menu_w",
                  "gatkam_menu_h",
                  "gatkam_menu_pos_x",
                  "gatkam_menu_pos_y",
                  "gatkam_sponsor_categories",
                  "gatkam_sb_mute",
                  "gatkam_sb_highlight",
                  "gatkam_sb_full_label",
                  "gatkam_sb_chapters",
                  "gatkam_quick_save_btn",
                  "gatkam_last_playlist",
                  "gatkam_reset_unsaved_captions"
                ];
                const allKeys = typeof GM_listValues === "function" ? GM_listValues() : ALL_GATKAM_BACKUP_KEYS;
                const backup = { exportedAt: new Date().toISOString(), version: "1.0.0-gatkam", settings: {} };
                for (const k of allKeys) {
                  if (isBackupKey(k)) {
                    const val = gmGet(k, null);
                    if (val !== null)
                      backup.settings[k] = val;
                  }
                }
                const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
                const a = el("a", {
                  href: URL.createObjectURL(blob),
                  download: `gatkam-backup-${new Date().toISOString().slice(0, 10)}.json`
                });
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                showToast("\uD83D\uDCBE", `Settings exported (${Object.keys(backup.settings).length} keys)`);
              }
            }),
            el("button", {
              class: "gatkam-action-btn",
              text: "\uD83D\uDCE4 Import Backup",
              onclick: pickAndImportBackup
            })
          ])
        ]),
        buildAutoBackupRow(renderTabContent)
      ])
    ]);
  }
  function buildSegmentCategoryRows(renderTabContent) {
    const MODES = [["skip", "Skip"], ["show", "Show"], ["off", "Off"]];
    const extra = (label, tip, on, flip) => el("div", { class: "gatkam-row", style: { paddingLeft: "14px" } }, [
      el("span", { class: "gatkam-label", text: label, title: tip }),
      el("button", { class: `gatkam-toggle-btn ${on ? "enabled" : ""}`, text: on ? "ON" : "OFF", onclick: () => {
        flip();
        renderTabContent();
      } })
    ]);
    return [
      ...SEGMENT_CATEGORIES.map((c) => {
        const cur = getCategoryMode(c.id);
        return el("div", { class: "gatkam-row", style: { paddingLeft: "14px" } }, [
          el("span", { class: "gatkam-label", title: c.tip }, [
            el("span", { text: "■ ", style: { color: c.color } }),
            c.label
          ]),
          el("div", { class: "gatkam-btn-group" }, MODES.map(([m, label]) => el("button", {
            class: `gatkam-action-btn ${cur === m ? "active" : ""}`,
            text: label,
            onclick: () => {
              if (cur !== m) {
                setCategoryMode(c.id, m);
                renderTabContent();
              }
            }
          })))
        ]);
      }),
      extra("\uD83D\uDD07 Mute marked parts:", "Some parts are marked to be muted instead of skipped (e.g. a sponsor read over footage you still want). Mutes only while they play, for types not set to Off; never unmutes what you muted yourself.", isSbMuteEnabled(), () => setSbMute(!isSbMuteEnabled())),
      extra("⭐ Highlight button:", 'A gold mark on the progress bar and a "Highlight" button under the video that jumps to the part people marked as the point of the video.', isSbHighlightEnabled(), () => setSbHighlight(!isSbHighlightEnabled())),
      extra("\uD83C\uDFF7 Whole-video label:", "A tag under the video when the whole video is marked sponsored, self-promo or exclusive access.", isSbFullLabelEnabled(), () => setSbFullLabel(!isSbFullLabelEnabled())),
      extra("\uD83D\uDCD6 Chapters:", "Marks crowdsourced SponsorBlock chapters on the progress bar and adds a next-chapter button under the video.", isSbChaptersEnabled(), () => setSbChapters(!isSbChaptersEnabled()))
    ];
  }
  function buildAutoBackupRow(renderTabContent) {
    const meta = readBackupMeta();
    if (!meta)
      return null;
    const when = describeBackup(meta);
    return el("div", { class: "gatkam-row" }, [
      el("span", { class: "gatkam-label", text: `Automatic backup: ${when}`, title: "Saved once a day in this browser's youtube.com storage, so it survives the script being added as a new entry. Clearing YouTube's site data removes it." }),
      el("div", { class: "gatkam-btn-group" }, [
        el("button", {
          class: "gatkam-action-btn",
          text: "\uD83D\uDEDF Restore",
          onclick: () => {
            if (window.confirm(`Restore the automatic backup from ${when}? Settings saved since then are replaced.`))
              restoreSnapshot();
          }
        }),
        el("button", {
          class: "gatkam-action-btn",
          text: "Replace with current",
          onclick: () => {
            if (!window.confirm(`Replace the automatic backup from ${when} with your current settings? The old one can't be recovered.`))
              return;
            if (replaceBackupWithCurrent())
              showToast("\uD83D\uDEDF", "Automatic backup updated");
            else
              showToast("❌", "The automatic backup could not be saved");
            renderTabContent();
          }
        })
      ])
    ]);
  }
  function buildFlightRecorderRows(renderTabContent) {
    const st = getFlightRecorderStatus();
    const light = st.logger === "up" ? "\uD83D\uDFE2 logger connected" : st.logger === "down" ? `\uD83D\uDD34 logger offline${st.queued ? ` · ${st.queued} queued` : ""}` : "⚪ logger not contacted yet";
    const rows = [
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "\uD83E\uDE7A Lag Flight Recorder:" }),
        el("button", {
          class: `gatkam-toggle-btn ${st.enabled ? "enabled" : ""}`,
          text: st.enabled ? "RECORDING" : "OFF",
          title: "Saves stalls, dropped-frame bursts, quality switches and long tasks to D:\\Workspace\\gatkam\\logs (needs the local logger running)",
          onclick: () => {
            setFlightRecorderEnabled(!st.enabled);
            renderTabContent();
          }
        })
      ])
    ];
    if (st.enabled) {
      rows.push(el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: `${light} · ${st.incidents} report(s) this session` }),
        el("div", { class: "gatkam-btn-group" }, [
          el("button", { class: "gatkam-action-btn", text: "\uD83E\uDE7A Mark lag now (Shift+D)", onclick: () => {
            markLagNow();
          } }),
          el("button", { class: "gatkam-action-btn", text: "\uD83D\uDCCB Copy last report", onclick: () => {
            copyLastReport();
          } })
        ])
      ]));
    }
    return rows;
  }
  function buildSmoothSpeedExperimentRows(renderTabContent) {
    const toggle = (label, title, on, flip, note = "") => el("div", { class: "gatkam-row" }, [
      el("span", { class: "gatkam-label", text: label, title }),
      el("button", {
        class: `gatkam-toggle-btn ${on ? "enabled" : ""}`,
        text: on ? `ON${note}` : "OFF",
        title,
        onclick: () => {
          flip();
          renderTabContent();
        }
      })
    ]);
    const codec = getCodecPref();
    const switchCodec = (pref) => {
      if (pref === codec)
        return;
      if (!window.confirm("Switching the video codec reloads this page (the video restarts from YouTube's saved position). Continue?"))
        return;
      setCodecPref(pref);
    };
    return [
      el("div", { class: "gatkam-label", style: { marginTop: "8px", fontWeight: "700" }, text: "\uD83E\uDDEA Smooth-speed experiments (A, B, D off by default; codec defaults to AV1)" }),
      toggle("A · No YouTube self-downgrade:", "Sets YouTube's displayed-fps downgrade thresholds to 0. Takes effect on the next page load.", isNoDowngradeOn(), () => {
        setNoDowngrade(!isNoDowngradeOn());
        if (needsReload())
          showToast("\uD83E\uDDEA", "Reload the page to apply experiment A");
      }),
      toggle("B · Calm 4K lock:", "Re-forces 4K only after YouTube stayed lower for 5 s, never within 5 s of a speed change or seek.", isQualityCalmOn(), () => setQualityCalm(!isQualityCalmOn())),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "C · Video codec:", title: "Prefer AV1: uses the AV1 stream (about half the size of VP9 at the same 4K60) whenever a video has one, so 3x/4x 4K needs far less download speed; videos without 4K AV1 stay on VP9. It also stops YouTube from stepping down by itself when frames drop (any codec). Prefer VP9 hides AV1 up to 4K (8K stays AV1). Changing it reloads the page." }),
        el("div", { class: "gatkam-btn-group" }, [
          el("button", { class: `gatkam-action-btn ${codec === "auto" ? "active" : ""}`, text: "Auto", onclick: () => switchCodec("auto") }),
          el("button", { class: `gatkam-action-btn ${codec === "av1" ? "active" : ""}`, text: "Prefer AV1", onclick: () => switchCodec("av1") }),
          el("button", { class: `gatkam-action-btn ${codec === "vp9" ? "active" : ""}`, text: "Prefer VP9", onclick: () => switchCodec("vp9") })
        ])
      ]),
      needsReload() ? el("div", { class: "gatkam-label", style: { color: "#fbbf24", fontSize: "11px" }, text: "↻ Reload the page for the A / codec change to take effect" }) : null,
      toggle("D · Keep video off the overlay plane:", "opacity 0.999 on the video: tests the Chromium overlay stutter. Uses a bit more GPU power.", isOffPlaneOn(), () => setOffPlane(!isOffPlaneOn()))
    ];
  }

  // src/ui/menu-helpers.ts
  function buildSliderRow(label, val, min, max, step, formatFn, defaultVal, onChange) {
    const valSpan = el("span", { class: "gatkam-slider-val", text: formatFn(val) });
    const input = el("input", {
      type: "range",
      class: "gatkam-range-input",
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(val)
    });
    const doReset = (e) => {
      e.preventDefault();
      e.stopPropagation();
      input.value = String(defaultVal);
      valSpan.textContent = formatFn(defaultVal);
      onChange(defaultVal);
    };
    input.addEventListener("input", () => {
      const v = parseFloat(input.value);
      valSpan.textContent = formatFn(v);
      onChange(v);
    });
    input.addEventListener("dblclick", doReset);
    valSpan.addEventListener("dblclick", doReset);
    valSpan.title = `Double-click to reset (default: ${formatFn(defaultVal)})`;
    return el("div", { class: "gatkam-slider-row" }, [
      el("div", { class: "gatkam-slider-header" }, [
        el("span", { class: "gatkam-label", text: label }),
        valSpan
      ]),
      input
    ]);
  }
  function viewTagState(kind) {
    const st = getViewStatus(kind);
    const chan = st.channel || "this channel";
    if (st.dirty)
      return { text: `• UNSAVED CHANGES (${chan})`, cls: "dirty" };
    if (st.source === "saved")
      return { text: `SAVED: ${chan}`, cls: "saved" };
    if (st.source === "preset")
      return { text: `LINKED PRESET: ${st.preset || "?"}`, cls: "saved" };
    if (st.source === "default")
      return { text: `YOUR DEFAULT (${chan})`, cls: "default" };
    return { text: `FACTORY DEFAULT (${chan})`, cls: "default" };
  }
  function buildViewTag(kind) {
    const s = viewTagState(kind);
    return el("span", { id: `gatkam-view-tag-${kind}`, class: `gatkam-channel-tag ${s.cls}`, text: s.text });
  }
  function refreshViewTag(kind, menuEl) {
    const tag = menuEl?.querySelector?.(`#gatkam-view-tag-${kind}`) || document.getElementById(`gatkam-view-tag-${kind}`);
    if (!tag)
      return;
    const s = viewTagState(kind);
    tag.textContent = s.text;
    tag.className = `gatkam-channel-tag ${s.cls}`;
  }
  function buildViewActions(kind, chan, renderTabContent) {
    const locked = isVectorLockEnabled();
    return el("div", { class: "gatkam-btn-group", style: { justifyContent: "flex-end", marginTop: "6px", flexWrap: "wrap" } }, [
      el("button", {
        class: "gatkam-action-btn",
        text: `\uD83D\uDCBE Save for ${chan}`,
        title: locked ? 'Unlock "Lock Vector Across Videos" to save per channel' : "Use this view every time a video from this channel opens",
        ...locked ? { disabled: true } : {},
        onclick: () => {
          saveViewForChannel(kind);
          renderTabContent();
        }
      }),
      el("button", {
        class: "gatkam-action-btn",
        text: "⭐ Make my default",
        title: "Starting view for every channel you have not saved",
        onclick: () => {
          makeViewMyDefault(kind);
          renderTabContent();
        }
      }),
      el("button", {
        class: "gatkam-action-btn",
        text: "↺ Back to default",
        title: `Remove ${chan}'s saved view and use your default${hasCustomDefault(kind) ? "" : " (factory)"}`,
        onclick: () => {
          if (kind === "landscape")
            resetLandscapeVector();
          else
            resetShortsVector();
          renderTabContent();
        }
      })
    ]);
  }
  var setL = (k, v, menuEl) => {
    setLandscapeValue(k, v);
    refreshViewTag("landscape", menuEl);
  };
  var setSh = (k, v, menuEl) => {
    setShortsValue(k, v);
    refreshViewTag("shorts", menuEl);
  };
  function channelAtClick() {
    const channel = getChannelName();
    if (!channel)
      showToast("⚠️", "Channel not detected yet");
    return channel;
  }

  // src/ui/tabs/views.ts
  function buildLongFormPane(renderTabContent, getMenuEl) {
    const status = getLandscapeChannelStatus();
    const chan = status.channel || getChannelName() || "Default Channel";
    const vec = getLandscapeVector();
    const isLandscapeFit = isSmartFitLandscapeEnabled();
    const isVecLocked = isVectorLockEnabled();
    const isGhost = isGhostMastheadEnabled();
    const isSnap = isTheaterSnapEnabled();
    const presets = getLandscapePresets();
    const presetSelect = el("select", { class: "gatkam-preset-select" });
    const defaultOpt = el("option", { value: "", text: "— Select Vector Preset —" });
    presetSelect.appendChild(defaultOpt);
    for (const [name, p] of Object.entries(presets)) {
      const opt = el("option", {
        value: name,
        text: `${name} (${p.zoom.toFixed(2)}×, ${p.y > 0 ? "+" : ""}${p.y}px)`
      });
      if (status.preset === name)
        opt.selected = true;
      presetSelect.appendChild(opt);
    }
    presetSelect.addEventListener("change", () => {
      const chosen = presetSelect.value;
      if (!chosen)
        return;
      loadLandscapePreset(chosen);
      renderTabContent();
    });
    return el("div", { class: "gatkam-pane" }, [
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDDA5️ Long-Form Landscape Profile" }),
          buildViewTag("landscape")
        ]),
        buildViewActions("landscape", chan, renderTabContent),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Preset Profile:" }),
          presetSelect
        ]),
        el("div", { class: "gatkam-btn-group", style: { justifyContent: "flex-end", marginTop: "6px" } }, [
          el("button", {
            class: "gatkam-action-btn",
            text: "\uD83D\uDCBE Save As Preset...",
            title: "Save current vector values as a named preset",
            onclick: () => {
              const name = window.prompt('Enter preset name (e.g. "Cinema Zoom", "Desk Shift"):');
              if (!name || !name.trim())
                return;
              saveLandscapePreset(name.trim());
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-action-btn",
            text: "\uD83D\uDD17 Link To Channel",
            title: "Link selected preset to this channel",
            onclick: () => {
              const chosen = presetSelect.value;
              if (!chosen) {
                showToast("⚠️", "Please select a preset first");
                return;
              }
              const channel = channelAtClick();
              if (!channel)
                return;
              linkChannelToPreset(channel, chosen);
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-action-btn",
            text: "\uD83D\uDDD1️ Delete Preset",
            title: "Delete selected preset",
            onclick: () => {
              const chosen = presetSelect.value;
              if (!chosen)
                return;
              if (confirm(`Delete preset "${chosen}"?`)) {
                deleteLandscapePreset(chosen);
                renderTabContent();
              }
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "⚙️ Display & Automation Features" })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "21:9 Ultrawide SmartFit Auto-Crop:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isLandscapeFit ? "enabled" : ""}`,
            text: isLandscapeFit ? "ENABLED" : "DISABLED",
            onclick: () => {
              setSmartFitLandscape(!isLandscapeFit);
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Lock Vector Across Videos:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isVecLocked ? "enabled" : ""}`,
            text: isVecLocked ? "LOCKED" : "PER-CHANNEL",
            title: "Keep current zoom/shift across all videos without loading channel defaults",
            onclick: () => {
              setVectorLock(!isVecLocked);
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "100vh Theater Mode & Ghost UI:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isGhost ? "enabled" : ""}`,
            text: isGhost ? "ENABLED" : "DISABLED",
            onclick: () => {
              setGhostMasthead(!isGhost);
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Theater Snap-to-Top Alignment:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isSnap ? "enabled" : ""}`,
            text: isSnap ? "ENABLED" : "DISABLED",
            onclick: () => {
              setTheaterSnap(!isSnap);
              renderTabContent();
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDCD0 Geometry & Positioning" }),
          el("span", { class: "gatkam-badge", text: "Double-click to reset" })
        ]),
        buildSliderRow("Zoom Scale (Crop / Fit)", vec.zoom, 1, 3, 0.05, (v) => `${v.toFixed(2)}×`, LANDSCAPE_DEFAULT.zoom, (val) => {
          setL("zoom", val, getMenuEl());
        }),
        buildSliderRow("Vertical Shift Y (Center / Crop)", vec.y, -400, 400, 5, (v) => `${v > 0 ? "+" : ""}${v}px`, LANDSCAPE_DEFAULT.y, (val) => {
          setL("y", val, getMenuEl());
        }),
        buildSliderRow("Horizontal Shift X (Center / Crop)", vec.x, -400, 400, 5, (v) => `${v > 0 ? "+" : ""}${v}px`, LANDSCAPE_DEFAULT.x, (val) => {
          setL("x", val, getMenuEl());
        })
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83C\uDFA8 Color Grading & Enhancement" }),
          el("span", { class: "gatkam-badge", text: "Double-click to reset" })
        ]),
        buildSliderRow("Brightness", vec.bright, 50, 150, 1, (v) => `${v}%`, LANDSCAPE_DEFAULT.bright, (val) => {
          setL("bright", val, getMenuEl());
        }),
        buildSliderRow("Contrast", vec.cont, 50, 150, 1, (v) => `${v}%`, LANDSCAPE_DEFAULT.cont, (val) => {
          setL("cont", val, getMenuEl());
        }),
        buildSliderRow("Saturation", vec.sat, 0, 200, 1, (v) => `${v}%`, LANDSCAPE_DEFAULT.sat, (val) => {
          setL("sat", val, getMenuEl());
        })
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83E\uDDF9 Channel Vector Reset" })
        ]),
        el("div", { class: "gatkam-btn-group", style: { justifyContent: "space-between", width: "100%" } }, [
          el("button", {
            class: "gatkam-action-btn",
            style: { color: "#ef4444" },
            text: "⚠️ Clear All Channel Overrides",
            onclick: () => {
              if (confirm("Clear all saved channel landscape vector overrides across all channels?")) {
                clearAllChannelLandscapeVectors();
                renderTabContent();
              }
            }
          })
        ])
      ])
    ]);
  }
  function buildShortFormPane(renderTabContent, getMenuEl) {
    const status = getShortsChannelStatus();
    const chan = status.channel || getChannelName() || "Default Channel";
    const vec = getShortsVector();
    const isShortsFit = isSmartFitShortsEnabled();
    const isRedirect = isRedirectShortsEnabled();
    const isDeclutter = isDeclutterPackEnabled();
    const zoomPills = [1, 1.15, 1.25, 1.35, 1.5, 1.75, 2];
    return el("div", { class: "gatkam-pane" }, [
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDCF1 Short-Form Vertical Profile" }),
          buildViewTag("shorts")
        ]),
        buildViewActions("shorts", chan, renderTabContent)
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "⚙️ Shorts Features & Navigation" })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Shorts SmartFit Auto-Zoom:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isShortsFit ? "enabled" : ""}`,
            text: isShortsFit ? "ENABLED" : "DISABLED",
            onclick: () => {
              setSmartFitShorts(!isShortsFit);
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Shorts → Normal Watch Player (SPA):" }),
          el("button", {
            class: `gatkam-toggle-btn ${isRedirect ? "enabled" : ""}`,
            text: isRedirect ? "REDIRECT" : "OFF",
            onclick: () => {
              setRedirectShorts(!isRedirect);
              renderTabContent();
            }
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Purge Shorts Shelves in Feed:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isDeclutter ? "enabled" : ""}`,
            text: isDeclutter ? "PURGE ON" : "OFF",
            onclick: () => {
              setDeclutterPack(!isDeclutter);
              renderTabContent();
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "⚡ Quick Zoom Presets" })
        ]),
        el("div", { class: "gatkam-shorts-pills" }, zoomPills.map((z) => {
          const isCur = Math.abs(vec.shortsZoom - z) < 0.02;
          return el("button", {
            class: `gatkam-shorts-pill ${isCur ? "active" : ""}`,
            text: z === 1.25 ? "1.25× (Def)" : `${z.toFixed(2)}×`,
            onclick: () => {
              setSh("shortsZoom", z, getMenuEl());
              renderTabContent();
            }
          });
        }))
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDCD0 Geometry & Positioning" }),
          el("span", { class: "gatkam-badge", text: "Double-click to reset" })
        ]),
        buildSliderRow("Shorts Zoom Scale", vec.shortsZoom, 1, 2.5, 0.05, (v) => `${v.toFixed(2)}×`, SHORTS_DEFAULT.shortsZoom, (val) => {
          setSh("shortsZoom", val, getMenuEl());
        }),
        buildSliderRow("Vertical Shift Y", vec.shortsY, -400, 400, 5, (v) => `${v > 0 ? "+" : ""}${v}px`, SHORTS_DEFAULT.shortsY, (val) => {
          setSh("shortsY", val, getMenuEl());
        }),
        buildSliderRow("Horizontal Shift X", vec.shortsX, -400, 400, 5, (v) => `${v > 0 ? "+" : ""}${v}px`, SHORTS_DEFAULT.shortsX, (val) => {
          setSh("shortsX", val, getMenuEl());
        })
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83C\uDFA8 Color Grading & Enhancement" }),
          el("span", { class: "gatkam-badge", text: "Double-click to reset" })
        ]),
        buildSliderRow("Brightness", vec.shortsBright, 50, 150, 1, (v) => `${v}%`, SHORTS_DEFAULT.shortsBright, (val) => {
          setSh("shortsBright", val, getMenuEl());
        }),
        buildSliderRow("Contrast", vec.shortsCont, 50, 150, 1, (v) => `${v}%`, SHORTS_DEFAULT.shortsCont, (val) => {
          setSh("shortsCont", val, getMenuEl());
        }),
        buildSliderRow("Saturation", vec.shortsSat, 0, 200, 1, (v) => `${v}%`, SHORTS_DEFAULT.shortsSat, (val) => {
          setSh("shortsSat", val, getMenuEl());
        })
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83E\uDDF9 Channel Vector Reset" })
        ]),
        el("div", { class: "gatkam-btn-group", style: { justifyContent: "space-between", width: "100%" } }, [
          el("button", {
            class: "gatkam-action-btn",
            style: { color: "#ef4444" },
            text: "⚠️ Clear All Channel Overrides",
            onclick: () => {
              if (confirm("Clear all saved channel shorts vector overrides across all channels?")) {
                clearAllChannelShortsVectors();
                renderTabContent();
              }
            }
          })
        ])
      ])
    ]);
  }

  // src/ui/tabs/audio.ts
  function buildAudioPane(renderTabContent) {
    const status = getChannelAudioStatus();
    const chan = status.channel || getChannelName() || "Default Channel";
    const compMode = getCompMode();
    const boost = getBoostGain();
    const voiceIso = isVoiceIsolationEnabled();
    const isAllOff = isAllAudioOff();
    const isRemember = isRememberAudioPerChannelEnabled();
    const presets = getAudioPresets();
    const presetSelect = el("select", { class: "gatkam-preset-select" });
    const defaultOpt = el("option", { value: "", text: "— Select Audio Preset —" });
    presetSelect.appendChild(defaultOpt);
    for (const [name, p] of Object.entries(presets)) {
      const opt = el("option", {
        value: name,
        text: `${name} (${COMP_PRESETS[p.mode]?.label || p.mode}, ${Math.round(p.boost * 100)}%${p.voiceIso ? ", Voice Iso" : ""})`
      });
      if (status.linkedPreset === name)
        opt.selected = true;
      presetSelect.appendChild(opt);
    }
    presetSelect.addEventListener("change", () => {
      const chosen = presetSelect.value;
      if (!chosen)
        return;
      loadAudioPreset(chosen);
      renderTabContent();
    });
    const quickPills = [
      { label: "Speech Clarity", name: "Speech Clarity (100%)" },
      { label: "Speech + Voice Iso", name: "Speech + Voice Isolation" },
      { label: "Podcast Leveler", name: "Podcast / Broadcast Leveler" },
      { label: "Night Mode", name: "Night Mode (Tame Explosions)" },
      { label: "\uD83C\uDFB5 Music Video", name: "Music Video (Warm & Wide)" },
      { label: "\uD83C\uDFB8 Live Concert", name: "Live Concert (Stage Presence)" },
      { label: "Loud 200%", name: "Loud Dialogue Booster (200%)" },
      { label: "Max 400%", name: "Max Loudness Boost (400%)" }
    ];
    const tagText = status.linkedPreset ? `[LINKED TO: ${status.linkedPreset}]` : status.isSaved ? `[SAVED CHANNEL OVERRIDE: ${chan}]` : `[DEFAULT PROFILE: ${chan}]`;
    return el("div", { class: "gatkam-pane" }, [
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDD0A Audio Preset & Channel Manager" }),
          el("span", {
            class: `gatkam-channel-tag ${status.isSaved || status.linkedPreset ? "saved" : "default"}`,
            text: tagText
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("span", { class: "gatkam-label", text: "Preset Profile:" }),
          presetSelect
        ]),
        el("div", { class: "gatkam-btn-group", style: { justifyContent: "flex-end", marginTop: "6px" } }, [
          el("button", {
            class: "gatkam-action-btn",
            text: "\uD83D\uDCBE Save Global Preset...",
            title: "Save current audio settings as a named global preset",
            onclick: () => {
              const name = window.prompt('Enter preset name (e.g. "Stream Dialogue", "Whisper Booster"):');
              if (!name || !name.trim())
                return;
              saveGlobalAudioPreset(name.trim());
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-action-btn",
            style: { color: "#38bdf8" },
            text: `⭐ Save Channel (${chan})`,
            title: `Save current audio settings specifically for ${chan}`,
            onclick: () => {
              const channel = channelAtClick();
              if (!channel)
                return;
              saveChannelAudioPreset(channel);
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-action-btn",
            text: "\uD83D\uDD17 Link To Channel",
            title: "Link selected preset to this channel for automatic recall",
            onclick: () => {
              const chosen = presetSelect.value;
              if (!chosen) {
                showToast("⚠️", "Please select a preset first");
                return;
              }
              const channel = channelAtClick();
              if (!channel)
                return;
              linkChannelToAudioPreset(channel, chosen);
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-action-btn",
            text: "\uD83D\uDDD1️ Delete Preset",
            title: "Delete selected preset from presets library",
            onclick: () => {
              const chosen = presetSelect.value;
              if (!chosen)
                return;
              if (confirm(`Delete preset "${chosen}"?`)) {
                deleteAudioPreset(chosen);
                renderTabContent();
              }
            }
          })
        ]),
        el("div", { style: { marginTop: "8px" } }, [
          el("span", { style: { fontSize: "11px", color: "#64748b", fontWeight: "600" }, text: "QUICK PRESET PILLS:" }),
          el("div", { class: "gatkam-shorts-pills", style: { marginTop: "4px" } }, quickPills.map((qp) => {
            const isCur = status.linkedPreset === qp.name || !status.linkedPreset && !isAllOff && compMode === presets[qp.name]?.mode;
            return el("button", {
              class: `gatkam-shorts-pill ${isCur ? "active" : ""}`,
              text: qp.label,
              onclick: () => {
                loadAudioPreset(qp.name);
                renderTabContent();
              }
            });
          }))
        ]),
        el("div", { class: "gatkam-row", style: { marginTop: "10px" } }, [
          el("span", { class: "gatkam-label", text: "Remember Audio per Channel:" }),
          el("button", {
            class: `gatkam-toggle-btn ${isRemember ? "enabled" : ""}`,
            text: isRemember ? "ENABLED" : "DISABLED",
            onclick: () => {
              setRememberAudioPerChannel(!isRemember);
              renderTabContent();
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "⚡ Master Processing State" }),
          el("span", {
            class: `gatkam-active-badge ${isAllOff ? "idle" : "active"}`,
            text: isAllOff ? "Bypassed (Off)" : "Processing Active"
          })
        ]),
        el("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } }, [
          el("button", {
            class: `gatkam-audio-master-btn ${isAllOff ? "active" : ""}`,
            text: isAllOff ? "⚪ ALL OFF (Currently Bypassed)" : "⚪ All Off (Bypass All Processing)",
            title: "Disables all compression, resets volume boost to 100%, and turns off voice isolation for unaltered native audio",
            onclick: () => {
              setAllOff();
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-action-btn ${!isAllOff && compMode === "speech" ? "active" : ""}`,
            text: "\uD83C\uDF9B️ Restore Speech Preset (100%)",
            title: "Quickly restore recommended Speech Clarity preset with 100% normal volume",
            onclick: () => {
              setCompMode("speech");
              setBoostGain(1);
              setVoiceIsolation(false);
              renderTabContent();
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83C\uDF9B️ Dynamic Compression & Speech Clarity" }),
          el("span", { class: "gatkam-badge", text: COMP_PRESETS[compMode]?.label || "Active" })
        ]),
        el("div", { class: "gatkam-audio-modes-grid" }, Object.keys(COMP_PRESETS).map((key) => {
          const p = COMP_PRESETS[key];
          const isCur = compMode === key;
          return el("div", {
            class: `gatkam-audio-mode-card ${isCur ? "active" : ""}`,
            onclick: () => {
              setCompMode(key);
              renderTabContent();
            }
          }, [
            el("div", { class: "gatkam-audio-mode-title" }, [
              el("span", { text: key === "speech" ? "\uD83C\uDF9B️ " : key === "broadcast" ? "\uD83D\uDCFB " : key === "night" ? "\uD83C\uDF19 " : key === "music" ? "\uD83C\uDFB5 " : key === "live" ? "\uD83C\uDFB8 " : "⚪ " }),
              el("strong", { text: p.label }),
              isCur ? el("span", { class: "gatkam-audio-check", text: "✓ Active" }) : null
            ]),
            el("div", { class: "gatkam-audio-mode-desc", text: p.description })
          ]);
        }))
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83D\uDD0A Volume Booster & Pre-Amp Gain" }),
          el("span", {
            class: `gatkam-badge ${boost > 1 ? "boosted" : ""}`,
            text: formatBoostGain(boost)
          })
        ]),
        el("div", { class: "gatkam-btn-group", style: { marginBottom: "10px" } }, BOOST_STEPS.map((b) => {
          const isCur = Math.abs(boost - b) < 0.02;
          return el("button", {
            class: `gatkam-action-btn ${isCur ? "active" : ""}`,
            text: b === 1 ? "100% (Def)" : `${Math.round(b * 100)}%`,
            onclick: () => {
              setBoostGain(b);
              renderTabContent();
            }
          });
        })),
        buildSliderRow("Volume Pre-Amp Gain (Up to 400%)", boost, 1, 4, 0.05, (v) => formatBoostGain(v), 1, (val) => {
          setBoostGain(val);
        })
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83C\uDFA4 Mid-Side Voice Isolation & Music Suppressor" }),
          el("span", {
            class: `gatkam-active-badge ${voiceIso ? "active" : "idle"}`,
            text: voiceIso ? "Active (Center Vocal Boost)" : "Normal Stereo"
          })
        ]),
        el("div", { class: "gatkam-row" }, [
          el("div", { style: { display: "flex", flexDirection: "column", gap: "3px" } }, [
            el("span", { class: "gatkam-label", text: "Voice Isolation Matrix:" }),
            el("span", { style: { fontSize: "11.5px", color: "#94a3b8" }, text: "Boosts centered dialogue while suppressing wide stereo background music, crowd noise, and reverb" })
          ]),
          el("button", {
            class: `gatkam-toggle-btn ${voiceIso ? "enabled" : ""}`,
            text: voiceIso ? "ISOLATION ON" : "OFF",
            onclick: () => {
              setVoiceIsolation(!voiceIso);
              renderTabContent();
            }
          })
        ])
      ]),
      el("div", { class: "gatkam-split-card" }, [
        el("div", { class: "gatkam-split-header" }, [
          el("span", { class: "gatkam-split-title", text: "\uD83E\uDDF9 Channel Audio Reset" })
        ]),
        el("div", { class: "gatkam-btn-group", style: { justifyContent: "space-between", width: "100%" } }, [
          el("button", {
            class: "gatkam-action-btn",
            text: `↺ Reset Channel (${chan})`,
            title: `Remove channel-specific audio overrides and unlinks for ${chan}`,
            onclick: () => {
              const channel = channelAtClick();
              if (!channel)
                return;
              unlinkChannelAudioPreset(channel);
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-action-btn",
            style: { color: "#ef4444" },
            text: "⚠️ Clear All Channel Audio Overrides",
            onclick: () => {
              if (confirm("Clear all saved channel audio overrides across all channels?")) {
                clearAllChannelAudio();
                renderTabContent();
              }
            }
          })
        ])
      ])
    ]);
  }

  // src/ui/tabs/camera.ts
  function buildCameraPane(renderTabContent) {
    return el("div", { class: "gatkam-pane" }, [
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Live Camera Director (Shift+G):" }),
        el("button", {
          class: `gatkam-toggle-btn ${S.active ? "enabled" : ""}`,
          text: S.active ? "ENGAGED" : "DISENGAGED",
          onclick: () => {
            setDirectorMode(!S.active);
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Dance Practice Mirror Mode (Alt+M):" }),
        el("button", {
          class: `gatkam-toggle-btn ${S.mirror ? "enabled" : ""}`,
          text: S.mirror ? "MIRROR ACTIVE" : "OFF",
          onclick: () => {
            toggleMirrorMode();
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "CPU Dancer Autopilot (Shift+A):" }),
        el("button", {
          class: `gatkam-toggle-btn ${S.autoPilot ? "enabled" : ""}`,
          text: S.autoPilot ? "AUTOPILOT ON" : "MANUAL",
          onclick: () => {
            toggleAutopilot();
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Telemetry Inspector (O):" }),
        el("button", {
          class: `gatkam-toggle-btn ${S.inspector ? "enabled" : ""}`,
          text: S.inspector ? "VISIBLE" : "HIDDEN",
          onclick: () => {
            toggleInspector();
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Keyframe Dubbing:" }),
        el("div", { class: "gatkam-btn-group" }, [
          el("span", { class: "gatkam-badge", text: `${S.keyframes.length} Frames` }),
          el("button", {
            class: "gatkam-action-btn",
            text: "Clear All",
            onclick: () => {
              clearKeyframes();
              renderTabContent();
            }
          })
        ])
      ]),
      buildGamepadCard(renderTabContent)
    ]);
  }
  function buildGamepadCard(renderTabContent) {
    const on = isGamepadEnabled();
    const padName = getConnectedPadName();
    return el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        el("span", { class: "gatkam-split-title", text: "\uD83C\uDFAE Gamepad Control" }),
        el("span", { class: "gatkam-badge", text: padName ? `Connected: ${padName.slice(0, 32)}` : "No controller (press a button on it)" })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Gamepad drives the Director:" }),
        el("button", {
          class: `gatkam-toggle-btn ${on ? "enabled" : ""}`,
          text: on ? "ENABLED" : "DISABLED",
          onclick: () => {
            setDirectorGamepadEnabled(!on);
            renderTabContent();
          }
        })
      ]),
      buildSliderRow("Stick Deadzone (drift guard)", getGamepadDeadzone(), 0.05, 0.3, 0.01, (v) => v.toFixed(2), 0.12, (v) => setGamepadDeadzone(v)),
      el("div", {
        class: "gatkam-label",
        style: { fontSize: "11px", lineHeight: "1.5", opacity: "0.85", marginTop: "4px" },
        text: "Left stick: pan · Right stick / RT-LT: zoom · A: keyframe · B: undo keyframe · X: autopilot · Y: re-centre · View: inspector · Start: Director on/off"
      })
    ]);
  }

  // src/ui/tabs/feed.ts
  var creatorSearchQuery = "";
  var creatorTierFilter = "all";
  var creatorSortMode = "score";
  var creatorRosterLimit = 50;
  var blockDurationDays = 7;
  var newKeywordInput = "";
  function buildFeedPane(renderTabContent) {
    const pane = el("div", { class: "gatkam-pane" });
    const gridCard = el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        el("span", { class: "gatkam-split-title", text: "\uD83D\uDDA5️ Feed Layout & Grid Density" }),
        el("span", { class: "gatkam-active-badge active", text: "Ultrawide Ready" })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Ultrawide 5–6 Column Feed Grid:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isFeedDensityEnabled() ? "enabled" : ""}`,
          text: isFeedDensityEnabled() ? "5-6 COLS ON" : "OFF",
          onclick: () => {
            setFeedDensity(!isFeedDensityEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Pure Subscriptions (No Shorts / Posts):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isSubsPureEnabled() ? "enabled" : ""}`,
          text: isSubsPureEnabled() ? "PURE SUBS ON" : "OFF",
          onclick: () => {
            setSubsPure(!isSubsPureEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Shorts SPA Player Redirect:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isRedirectShortsEnabled() ? "enabled" : ""}`,
          text: isRedirectShortsEnabled() ? "ENABLED" : "OFF",
          onclick: () => {
            setRedirectShorts(!isRedirectShortsEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Channel Clicks Open /videos Tab:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isChannelVideosEnabled() ? "enabled" : ""}`,
          text: isChannelVideosEnabled() ? "DIRECT /VIDEOS" : "OFF",
          onclick: () => {
            setChannelVideos(!isChannelVideosEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Chronological Notifications Dropdown:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isChronoEnabled() ? "enabled" : ""}`,
          text: isChronoEnabled() ? "CHRONO ON" : "OFF",
          onclick: () => {
            setChrono(!isChronoEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "De-Clutter Pack (Purge Shelves & Ambient):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isDeclutterPackEnabled() ? "enabled" : ""}`,
          text: isDeclutterPackEnabled() ? "PURGE ACTIVE" : "OFF",
          onclick: () => {
            setDeclutterPack(!isDeclutterPackEnabled());
            renderTabContent();
          }
        })
      ])
    ]);
    const fxCard = el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        el("span", { class: "gatkam-split-title", text: "✨ Thumbnail Overlays & Fortnite Rarity" }),
        el("span", { class: "gatkam-active-badge active", text: "Next-Gen FX" })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Fortnite Creator Rarity Tiers (Top Rails):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isFortniteRarityEnabled() ? "enabled" : ""}`,
          text: isFortniteRarityEnabled() ? "RAILS ON" : "OFF",
          onclick: () => {
            setFortniteRarity(!isFortniteRarityEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Mythic Gold Shimmer FX (Rail Animation):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isRarityShimmerEnabled() ? "enabled" : ""}`,
          text: isRarityShimmerEnabled() ? "SHIMMER ON" : "STATIC",
          onclick: () => {
            setRarityShimmer(!isRarityShimmerEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Speed-Adjusted True Watch Time (⚡ MM:SS):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isTrueWatchTimeEnabled() ? "enabled" : ""}`,
          text: isTrueWatchTimeEnabled() ? "TRUE TIME ON" : "OFF",
          onclick: () => {
            setTrueWatchTime(!isTrueWatchTimeEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Watch History Badges (▶ Last, Watched, ⏱ XX%):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isWatchBadgesEnabled() ? "enabled" : ""}`,
          text: isWatchBadgesEnabled() ? "BADGES ON" : "OFF",
          onclick: () => {
            setWatchBadges(!isWatchBadgesEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Upload Age Color Accents (<24h, <7d):" }),
        el("button", {
          class: `gatkam-toggle-btn ${isUploadColorsEnabled() ? "enabled" : ""}`,
          text: isUploadColorsEnabled() ? "ACCENTS ON" : "OFF",
          onclick: () => {
            setUploadColors(!isUploadColorsEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Channel Page Glow Header Theming:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isChannelThemingEnabled() ? "enabled" : ""}`,
          text: isChannelThemingEnabled() ? "THEMING ON" : "OFF",
          onclick: () => {
            setChannelTheming(!isChannelThemingEnabled());
            renderTabContent();
          }
        })
      ])
    ]);
    const channels = getKnownRosterChannels();
    const rosterListEl = el("div", { class: "gatkam-roster-list" });
    const rosterTitleEl = el("span", { class: "gatkam-split-title", text: `⭐ Creator Roster & Rarity (${channels.length})` });
    const allPillEl = el("button", {
      class: `gatkam-roster-pill ${creatorTierFilter === "all" ? "active" : ""}`,
      text: `All (${channels.length})`,
      onclick: () => {
        creatorTierFilter = "all";
        renderTabContent();
      }
    });
    const formatWatchTime = (sec) => {
      if (sec < 60)
        return `${Math.round(sec)}s`;
      const mins = Math.round(sec / 60);
      if (mins < 60)
        return `${mins}m`;
      return `${(sec / 3600).toFixed(1)}h`;
    };
    const renderRosterRows = () => {
      rosterListEl.replaceChildren();
      const currentDb = getChannelRarityDB();
      const allChans = getKnownRosterChannels();
      rosterTitleEl.textContent = `⭐ Creator Roster & Rarity (${allChans.length})`;
      allPillEl.textContent = `All (${allChans.length})`;
      const scored = allChans.map((name) => {
        const entry = currentDb[name] || { watchCount: 0, lastWatchedTs: 0, manualTier: null };
        const hist = getChannelHistoryStats(name, entry.channelId);
        const res = calculateChannelScore(name, entry.channelId);
        const plays = Math.max(entry.watchCount || 0, hist?.watches || 0);
        const sec = Math.max(entry.watchedSec || 0, hist?.watchedSec || 0);
        const lastTs = Math.max(entry.lastWatchedTs || 0, hist?.lastWatchedTs || 0);
        return { name, entry, hist, res, plays, sec, lastTs };
      });
      const filtered = scored.filter(({ name, res }) => {
        if (creatorSearchQuery && !name.toLowerCase().includes(creatorSearchQuery.toLowerCase()))
          return false;
        if (creatorTierFilter === "all")
          return true;
        if (creatorTierFilter === "pinned")
          return res.manual;
        return res.tier === creatorTierFilter;
      }).sort((a, b) => {
        if (creatorSortMode === "watches")
          return b.plays - a.plays || b.res.score - a.res.score;
        if (creatorSortMode === "time")
          return b.sec - a.sec || b.res.score - a.res.score;
        if (creatorSortMode === "recent")
          return b.lastTs - a.lastTs || b.res.score - a.res.score;
        if (creatorSortMode === "name")
          return a.name.localeCompare(b.name);
        if (a.res.manual !== b.res.manual)
          return a.res.manual ? -1 : 1;
        if (a.res.manual && b.res.manual) {
          const td = (TIER_ORDER[b.res.tier] || 0) - (TIER_ORDER[a.res.tier] || 0);
          if (td !== 0)
            return td;
        }
        if (b.res.score !== a.res.score)
          return b.res.score - a.res.score;
        return a.name.localeCompare(b.name);
      });
      if (filtered.length === 0) {
        rosterListEl.appendChild(el("div", {
          style: { padding: "16px", textAlign: "center", color: "#64748b", fontSize: "12px" },
          text: allChans.length === 0 ? "No creator history recorded yet. Watch YouTube videos to populate your Roster!" : "No creators matching filter."
        }));
      } else {
        filtered.slice(0, creatorRosterLimit).forEach(({ name: chan, entry, hist, res, plays, sec }) => {
          const tierInfo = RARITY_TIERS[res.tier] || RARITY_TIERS.uncommon;
          const b = res.breakdown;
          const tipParts = [`${b.watches} watches`, `${b.time} time`, `${b.recency} recency`];
          if (b.speed)
            tipParts.push(`${b.speed} speed`);
          if (hist?.uniqueVideos)
            tipParts.push(`${hist.uniqueVideos} unique videos`);
          if (hist?.shortWatches)
            tipParts.push(`${hist.shortWatches} Shorts`);
          const tip = `Score ${res.score}/100 (${tipParts.join(", ")})`;
          const metaParts = [`${res.score} pts`, `${plays} ${plays === 1 ? "watch" : "watches"}`];
          if (hist && hist.uniqueVideos > 0 && hist.uniqueVideos !== plays)
            metaParts.push(`${hist.uniqueVideos} vids`);
          if (sec >= 30)
            metaParts.push(formatWatchTime(sec));
          if (res.avgSpeed)
            metaParts.push(`${res.avgSpeed.toFixed(1)}×`);
          const scoreBar = el("div", { class: "gatkam-score-bar", title: tip }, [
            el("i", { style: { width: `${Math.min(100, b.watches)}%`, background: "#38bdf8" } }),
            el("i", { style: { width: `${Math.min(100, b.time)}%`, background: "#22c55e" } }),
            el("i", { style: { width: `${Math.min(100, b.recency)}%`, background: "#a855f7" } }),
            b.speed ? el("i", { style: { width: `${Math.min(100, b.speed)}%`, background: "#f59e0b" } }) : null
          ]);
          const row = el("div", { class: "gatkam-roster-item", title: tip }, [
            el("div", { class: "gatkam-roster-info" }, [
              el("span", { class: "gatkam-roster-name", text: chan }),
              el("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } }, [
                el("span", {
                  class: `gatkam-roster-tier tier-${res.tier}`,
                  text: `${tierInfo.label}${res.manual ? " (PIN)" : ""}`
                }),
                el("span", {
                  style: { fontSize: "10.5px", color: "#94a3b8" },
                  text: `· ${metaParts.join(" · ")}`
                })
              ]),
              scoreBar
            ]),
            el("button", {
              class: `gatkam-roster-cycle-btn tier-${res.tier}`,
              title: "Click to cycle creator tier: Mythic ➔ Legendary ➔ Epic ➔ Auto",
              text: "⭐ Cycle Tier",
              onclick: () => {
                toggleChannelTier(chan, entry.channelId);
                renderRosterRows();
              }
            })
          ]);
          rosterListEl.appendChild(row);
        });
        if (filtered.length > creatorRosterLimit) {
          const remaining = filtered.length - creatorRosterLimit;
          rosterListEl.appendChild(el("button", {
            class: "gatkam-action-btn",
            style: { width: "100%", marginTop: "4px" },
            text: `Show more (${remaining} left)`,
            onclick: () => {
              creatorRosterLimit += 50;
              renderRosterRows();
            }
          }));
        }
      }
    };
    const searchInput = el("input", {
      class: "gatkam-roster-search",
      placeholder: "\uD83D\uDD0D Filter creators...",
      value: creatorSearchQuery,
      oninput: (e) => {
        creatorSearchQuery = e.target.value;
        creatorRosterLimit = 50;
        renderRosterRows();
      }
    });
    const sortSelect = el("select", {
      class: "gatkam-roster-sort",
      "aria-label": "Sort creators",
      onchange: (e) => {
        creatorSortMode = e.target.value;
        renderRosterRows();
      }
    }, [
      el("option", { value: "score", text: "Sort: Score" }),
      el("option", { value: "watches", text: "Sort: Watches" }),
      el("option", { value: "time", text: "Sort: Watch Time" }),
      el("option", { value: "recent", text: "Sort: Recent" }),
      el("option", { value: "name", text: "Sort: A–Z" })
    ]);
    sortSelect.value = creatorSortMode;
    const filterPills = el("div", { class: "gatkam-roster-filter-pills" }, [
      allPillEl,
      el("button", {
        class: `gatkam-roster-pill mythic ${creatorTierFilter === "mythic" ? "active" : ""}`,
        text: "⭐ Mythic",
        onclick: () => {
          creatorTierFilter = "mythic";
          creatorRosterLimit = 50;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-roster-pill legendary ${creatorTierFilter === "legendary" ? "active" : ""}`,
        text: "★ Legendary",
        onclick: () => {
          creatorTierFilter = "legendary";
          creatorRosterLimit = 50;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-roster-pill epic ${creatorTierFilter === "epic" ? "active" : ""}`,
        text: "✦ Epic",
        onclick: () => {
          creatorTierFilter = "epic";
          creatorRosterLimit = 50;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-roster-pill rare ${creatorTierFilter === "rare" ? "active" : ""}`,
        text: "◆ Rare",
        onclick: () => {
          creatorTierFilter = "rare";
          creatorRosterLimit = 50;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-roster-pill uncommon ${creatorTierFilter === "uncommon" ? "active" : ""}`,
        text: "● Uncommon",
        onclick: () => {
          creatorTierFilter = "uncommon";
          creatorRosterLimit = 50;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-roster-pill pinned ${creatorTierFilter === "pinned" ? "active" : ""}`,
        text: "\uD83D\uDCCC Pinned",
        onclick: () => {
          creatorTierFilter = "pinned";
          creatorRosterLimit = 50;
          renderTabContent();
        }
      })
    ]);
    renderRosterRows();
    refreshChannelHistorySnapshot().then((snap) => {
      if (snap && rosterListEl.isConnected)
        renderRosterRows();
    });
    const backupActions = el("div", { style: { display: "flex", gap: "8px", marginTop: "10px" } }, [
      el("button", {
        class: "gatkam-action-btn",
        text: "\uD83D\uDCCB Export Creators JSON",
        onclick: () => {
          const blob = new Blob([JSON.stringify({ channelRarityDB: getChannelRarityDB() }, null, 2)], { type: "application/json" });
          const u = URL.createObjectURL(blob);
          const a = el("a", { href: u, download: `gatkam-creators-${new Date().toISOString().slice(0, 10)}.json` });
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            a.remove();
            URL.revokeObjectURL(u);
          }, 1000);
          showToast("\uD83D\uDCCB", "Exported creators backup JSON");
        }
      }),
      el("button", {
        class: "gatkam-action-btn",
        text: "\uD83D\uDCE5 Import Creators JSON",
        onclick: () => {
          const fileInput = el("input", {
            type: "file",
            accept: ".json",
            style: { display: "none" },
            onchange: (e) => {
              const file = e.target?.files?.[0];
              if (!file)
                return;
              const reader = new FileReader;
              reader.onload = () => {
                try {
                  const parsed = JSON.parse(reader.result);
                  const imported = parsed.channelRarityDB || parsed.rarityDB || parsed;
                  if (imported && typeof imported === "object" && !Array.isArray(imported)) {
                    importChannelRarity(imported);
                    showToast("\uD83D\uDCE5", `Imported ${Object.keys(imported).length} creators!`);
                    renderTabContent();
                  } else {
                    showToast("⚠️", "Invalid creators JSON format");
                  }
                } catch (_) {
                  showToast("⚠️", "Invalid JSON file");
                }
              };
              reader.readAsText(file);
            }
          });
          document.body.appendChild(fileInput);
          fileInput.click();
          setTimeout(() => fileInput.remove(), 60000);
        }
      })
    ]);
    const rosterCard = el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        rosterTitleEl,
        sortSelect
      ]),
      searchInput,
      filterPills,
      rosterListEl,
      backupActions
    ]);
    const rules = getKeywordRules();
    const activeRules = getActiveKeywordRules();
    const kwInput = el("input", {
      class: "gatkam-kw-input",
      placeholder: "\uD83D\uDEAB Block keyword or phrase (e.g. spoiler, podcast)...",
      value: newKeywordInput,
      oninput: (e) => {
        newKeywordInput = e.target.value;
      }
    });
    const durationPills = el("div", { class: "gatkam-kw-pills" }, [
      el("button", {
        class: `gatkam-kw-dur-btn ${blockDurationDays === 7 ? "active" : ""}`,
        text: "7 Days",
        onclick: () => {
          blockDurationDays = 7;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-kw-dur-btn ${blockDurationDays === 14 ? "active" : ""}`,
        text: "14 Days",
        onclick: () => {
          blockDurationDays = 14;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-kw-dur-btn ${blockDurationDays === 30 ? "active" : ""}`,
        text: "30 Days",
        onclick: () => {
          blockDurationDays = 30;
          renderTabContent();
        }
      }),
      el("button", {
        class: `gatkam-kw-dur-btn ${blockDurationDays === 0 ? "active" : ""}`,
        text: "Permanent (∞)",
        onclick: () => {
          blockDurationDays = 0;
          renderTabContent();
        }
      })
    ]);
    const addBtn = el("button", {
      class: "gatkam-action-btn",
      style: { background: "rgba(239, 68, 68, 0.25)", borderColor: "#ef4444", color: "#f87171", fontWeight: "700" },
      text: "\uD83D\uDEAB Block Phrase",
      onclick: () => {
        if (newKeywordInput.trim()) {
          addKeywordRule(newKeywordInput.trim(), blockDurationDays);
          newKeywordInput = "";
          showToast("\uD83D\uDEAB", "Phrase added to blocklist");
          renderTabContent();
        }
      }
    });
    const kwListEl = el("div", { class: "gatkam-kw-rules-list" });
    if (rules.length === 0) {
      kwListEl.appendChild(el("div", {
        style: { padding: "14px", textAlign: "center", color: "#64748b", fontSize: "12px" },
        text: "No keywords blocked yet. Add phrases above to purge matching videos from feed & recommendations."
      }));
    } else {
      const now = Date.now();
      rules.forEach((r) => {
        const isExpired = r.expiresAt !== null && now > r.expiresAt;
        const remainingDays = r.expiresAt ? Math.max(0, Math.ceil((r.expiresAt - now) / 86400000)) : null;
        const row = el("div", { class: `gatkam-kw-rule-row ${isExpired ? "expired" : ""}` }, [
          el("div", { class: "gatkam-kw-rule-info" }, [
            el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
              el("strong", { text: `"${r.phrase}"` }),
              el("span", { class: "gatkam-badge", text: `\uD83D\uDEAB ${r.matchCount || 0}` })
            ]),
            el("div", { style: { display: "flex", gap: "6px", fontSize: "11px", color: "#94a3b8" } }, [
              isExpired ? el("span", { style: { color: "#ef4444", fontWeight: "700" }, text: "⚠️ Expired" }) : r.durationDays === 0 ? el("span", { style: { color: "#38bdf8" }, text: "♾️ Permanent" }) : el("span", { style: { color: "#4ade80" }, text: `⏳ ${remainingDays}d left` }),
              el("span", { text: `(${r.durationDays === 0 ? "Permanent" : r.durationDays + "d"})` })
            ])
          ]),
          el("div", { style: { display: "flex", gap: "6px", alignItems: "center" } }, [
            isExpired ? el("button", {
              class: "gatkam-action-btn",
              style: { borderColor: "#22c55e", color: "#4ade80" },
              text: "\uD83D\uDD04 Renew",
              onclick: () => {
                renewKeywordRule(r.id);
                renderTabContent();
              }
            }) : el("button", {
              class: `gatkam-toggle-btn ${r.enabled ? "enabled" : ""}`,
              text: r.enabled ? "ON" : "OFF",
              onclick: () => {
                toggleKeywordRule(r.id);
                renderTabContent();
              }
            }),
            el("button", {
              class: "gatkam-action-btn",
              style: { color: "#ef4444" },
              text: "✕",
              title: "Delete rule",
              onclick: () => {
                deleteKeywordRule(r.id);
                renderTabContent();
              }
            })
          ])
        ]);
        kwListEl.appendChild(row);
      });
    }
    const blockerCard = el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        el("span", { class: "gatkam-split-title", text: `\uD83D\uDEAB Timed Keyword & Spoiler Blocker (${activeRules.length} active)` }),
        el("button", {
          class: "gatkam-action-btn",
          style: { fontSize: "11px", padding: "2px 8px" },
          text: "\uD83E\uDDF9 Clean Expired",
          onclick: () => {
            clearExpiredRules();
            renderTabContent();
          }
        })
      ]),
      el("div", { style: { display: "flex", gap: "8px", marginBottom: "8px" } }, [kwInput, addBtn]),
      durationPills,
      kwListEl
    ]);
    const playlistCard = el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        el("span", { class: "gatkam-split-title", text: "\uD83D\uDCD1 Playlist 1-Click Fast-Actions" }),
        el("span", { class: "gatkam-active-badge active", text: "Fast Queue" })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "1-Click Save to Watch Later (⏱) on Playlists:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isWlBtnEnabled() ? "enabled" : ""}`,
          text: isWlBtnEnabled() ? "ENABLED" : "OFF",
          onclick: () => {
            setWlBtn(!isWlBtnEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "1-Click Remove Video (\uD83D\uDDD1) on Playlists:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isTrashBtnEnabled() ? "enabled" : ""}`,
          text: isTrashBtnEnabled() ? "ENABLED" : "OFF",
          onclick: () => {
            setTrashBtn(!isTrashBtnEnabled());
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Quick save to last playlist (\uD83D\uDCBE next to Save):", title: "Adds the video to the playlist you last added a video to, through YouTube's own Save dialog. It never removes a video." }),
        el("button", {
          class: `gatkam-toggle-btn ${isQuickSaveEnabled() ? "enabled" : ""}`,
          text: isQuickSaveEnabled() ? "ENABLED" : "OFF",
          onclick: () => {
            setQuickSaveEnabled(!isQuickSaveEnabled());
            renderTabContent();
          }
        })
      ])
    ]);
    pane.appendChild(gridCard);
    pane.appendChild(fxCard);
    pane.appendChild(rosterCard);
    pane.appendChild(blockerCard);
    pane.appendChild(playlistCard);
    return pane;
  }

  // src/ui/tabs/keys.ts
  function buildKeysPane(deps) {
    const { renderTabContent, setPanelSize, resetPanelSizeAndPos, isPopoutPreferred, setPopoutPreferred, isPopoutOpen, popOutPanel, getActiveRebindId, startRebind, cancelRebind } = deps;
    const pane = el("div", { class: "gatkam-pane" });
    const resizeSection = el("div", { class: "gatkam-split-card" }, [
      el("div", { class: "gatkam-split-header" }, [
        el("span", { class: "gatkam-split-title", text: "\uD83D\uDCD0 Window Dimensions & Presets" }),
        el("span", { class: "gatkam-active-badge idle", text: "Draggable ◢" })
      ]),
      el("div", { style: { fontSize: "12px", color: "#94a3b8", marginBottom: "10px" }, text: "\uD83D\uDCA1 Drag the bottom-right corner (◢) anytime to resize freely, or click a preset below:" }),
      el("div", { class: "gatkam-btn-group", style: { marginBottom: "10px" } }, [
        el("button", {
          class: "gatkam-action-btn",
          text: "\uD83D\uDCD0 Standard (780×620)",
          onclick: () => setPanelSize(780, 620, false)
        }),
        el("button", {
          class: "gatkam-action-btn",
          text: "\uD83D\uDDA5️ Wide 4K (1120×780)",
          onclick: () => setPanelSize(1120, 780, false)
        }),
        el("button", {
          class: "gatkam-action-btn",
          style: { borderColor: "#38bdf8", color: "#38bdf8" },
          text: "\uD83C\uDF0C Huge (1040×1340 · 2× Text)",
          onclick: () => setPanelSize(1040, 1340, true)
        }),
        el("button", {
          class: "gatkam-action-btn",
          style: { borderColor: "#f87171", color: "#f87171" },
          text: "↺ Reset Size & Pos",
          onclick: resetPanelSizeAndPos
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Default Cockpit Target:" }),
        el("button", {
          class: `gatkam-toggle-btn ${isPopoutPreferred() ? "enabled" : ""}`,
          text: isPopoutPreferred() ? "2ND SCREEN POPOUT" : "IN-PLAYER HUD",
          onclick: () => {
            const next = !isPopoutPreferred();
            setPopoutPreferred(next);
            if (next && !isPopoutOpen())
              popOutPanel();
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-row" }, [
        el("span", { class: "gatkam-label", text: "Popout Monitor Coordinates:" }),
        el("button", {
          class: "gatkam-action-btn",
          text: "↺ Reset Popout Coordinates",
          onclick: () => {
            gmSet("gatkam_popout_geo", { x: 100, y: 50, w: 1100, h: 850 });
            showToast("↺", "Popout coordinates reset");
          }
        })
      ])
    ]);
    const list = el("div", { class: "gatkam-keys-list" });
    for (const item of CORE_DEFAULT_KEYBINDS) {
      if (item.category === "Camera" && !isCameraEnabled())
        continue;
      const currentBound = getKeybind(item.id);
      const enabled = isKeybindEnabled(item.id);
      const isListening = getActiveRebindId() === item.id;
      const row = el("div", { class: "gatkam-key-row" }, [
        el("div", { class: "gatkam-key-info" }, [
          el("span", { class: "gatkam-key-title", text: item.title }),
          el("span", { class: "gatkam-key-desc", text: item.description })
        ]),
        el("div", { class: "gatkam-key-controls" }, [
          el("button", {
            class: `gatkam-key-toggle ${enabled ? "on" : "off"}`,
            text: enabled ? "ON" : "OFF",
            onclick: () => {
              toggleKeybind(item.id);
              renderTabContent();
            }
          }),
          el("button", {
            class: `gatkam-key-btn ${isListening ? "listening" : ""}`,
            text: isListening ? "Press key..." : currentBound,
            onclick: () => {
              if (getActiveRebindId() === item.id) {
                cancelRebind();
              } else {
                const handleKey = (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelRebind();
                  if (e.key === "Escape") {
                    renderTabContent();
                    return;
                  }
                  const newKey = normalizeEventKey(e);
                  const conflict = detectKeyConflict(item.id, newKey);
                  if (conflict)
                    showToast("⚠️", conflict.message);
                  setKeybind(item.id, newKey);
                  renderTabContent();
                };
                startRebind(item.id, handleKey);
              }
              renderTabContent();
            }
          }),
          el("button", {
            class: "gatkam-key-reset",
            text: "↺",
            title: `Reset to default (${item.defaultKey})`,
            onclick: () => {
              resetKeybind(item.id);
              renderTabContent();
            }
          })
        ])
      ]);
      list.appendChild(row);
    }
    pane.appendChild(resizeSection);
    pane.appendChild(list);
    return pane;
  }

  // src/ui/menu-styles.ts
  function injectMenuStyles() {
    injectStyles("gatkam-menu-styles", `
        #gatkam-menu {
            position: fixed !important;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 780px;
            min-width: 420px;
            max-width: 95vw;
            min-height: 340px;
            max-height: 90vh;
            background: rgba(15, 23, 42, 0.96) !important;
            border: 1px solid rgba(56, 189, 248, 0.4) !important;
            border-radius: 12px;
            color: #f8fafc;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            display: none;
            flex-direction: column;
            z-index: 2147483647 !important;
            box-shadow: 0 16px 48px rgba(0, 0, 0, 0.8) !important;
            overflow: hidden;
            box-sizing: border-box;
        }
        #gatkam-menu.gatkam-menu-open {
            display: flex !important;
            opacity: 1 !important;
        }
        #gatkam-menu.gatkam-huge-mode {
            font-size: 15px;
        }

        .gatkam-menu-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 10px 14px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.1);
            background: rgba(30, 41, 59, 0.7);
            cursor: grab;
            user-select: none;
            flex-shrink: 0;
        }
        .gatkam-tabs {
            display: flex;
            gap: 4px;
            overflow-x: auto;
            scrollbar-width: thin;
            scrollbar-color: rgba(56, 189, 248, 0.25) transparent;
            white-space: nowrap;
            min-width: 0;
            flex: 1;
            padding-bottom: 1px;
        }
        .gatkam-tabs::-webkit-scrollbar {
            height: 3px;
        }
        .gatkam-tabs::-webkit-scrollbar-thumb {
            background: rgba(56, 189, 248, 0.28);
            border-radius: 999px;
        }
        .gatkam-tabs::-webkit-scrollbar-track {
            background: transparent;
        }
        .gatkam-tab-btn {
            background: transparent;
            border: 1px solid transparent;
            padding: 6px 10px;
            color: #94a3b8;
            font-weight: 700;
            font-size: 12.5px;
            border-radius: 6px;
            cursor: pointer;
            transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
            white-space: nowrap;
            flex-shrink: 0;
        }
        .gatkam-tab-btn:hover {
            color: #e2e8f0;
            background: rgba(148, 163, 184, 0.12);
        }
        .gatkam-tab-btn.active {
            color: #38bdf8;
            background: rgba(56, 189, 248, 0.14);
            border-color: rgba(56, 189, 248, 0.28);
        }

        .gatkam-header-actions {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .gatkam-popout-btn {
            background: rgba(56, 189, 248, 0.16);
            border: 1px solid rgba(56, 189, 248, 0.45);
            color: #38bdf8;
            font-size: 11.5px;
            font-weight: 700;
            padding: 4px 10px;
            border-radius: 6px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-popout-btn:hover {
            background: #0284c7;
            border-color: #38bdf8;
            color: #fff;
        }
        .gatkam-close-btn {
            background: transparent;
            border: none;
            color: #64748b;
            font-size: 18px;
            cursor: pointer;
            padding: 2px 6px;
            line-height: 1;
        }
        .gatkam-close-btn:hover { color: #f8fafc; }

        .gatkam-menu-meta {
            display: flex;
            align-items: center;
            gap: 16px;
            padding: 8px 16px;
            background: rgba(15, 23, 42, 0.75);
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
            font-size: 12px;
            color: #94a3b8;
            flex-shrink: 0;
            flex-wrap: wrap;
        }
        .gatkam-menu-meta strong {
            color: #f1f5f9;
        }

        .gatkam-menu-body {
            padding: 16px;
            overflow-y: auto;
            flex: 1;
            box-sizing: border-box;
        }

        .gatkam-resize-handle {
            position: absolute;
            bottom: 3px;
            right: 5px;
            width: 16px;
            height: 16px;
            color: rgba(56, 189, 248, 0.5);
            font-size: 13px;
            line-height: 1;
            cursor: nwse-resize;
            user-select: none;
            text-align: right;
            transition: color 0.15s ease;
            z-index: 10;
        }
        .gatkam-resize-handle:hover {
            color: #38bdf8;
        }

        .gatkam-pane {
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .gatkam-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
            margin-bottom: 6px;
        }
        .gatkam-row:last-child {
            margin-bottom: 0;
        }
        .gatkam-label {
            font-size: 13px;
            color: #cbd5e1;
        }
        .gatkam-btn-group {
            display: flex;
            gap: 5px;
            flex-wrap: wrap;
        }
        .gatkam-action-btn {
            background: rgba(30, 41, 59, 0.85);
            border: 1px solid rgba(255, 255, 255, 0.12);
            color: #e2e8f0;
            padding: 5px 11px;
            border-radius: 6px;
            font-size: 12px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-action-btn:hover,
        .gatkam-action-btn.active {
            border-color: #38bdf8;
            color: #38bdf8;
            background: rgba(56, 189, 248, 0.15);
        }
        .gatkam-toggle-btn {
            background: rgba(148, 163, 184, 0.12);
            border: 1px solid rgba(148, 163, 184, 0.3);
            color: #94a3b8;
            padding: 4px 12px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.3px;
            cursor: pointer;
            transition: all 0.15s ease;
            flex-shrink: 0;
        }
        .gatkam-toggle-btn:hover {
            border-color: rgba(226, 232, 240, 0.45);
            color: #e2e8f0;
        }
        .gatkam-toggle-btn.enabled {
            background: rgba(34, 197, 94, 0.18);
            border-color: rgba(34, 197, 94, 0.5);
            color: #4ade80;
        }
        .gatkam-toggle-btn.enabled:hover {
            background: rgba(34, 197, 94, 0.28);
            border-color: #4ade80;
        }
        #gatkam-menu button:focus-visible,
        #gatkam-menu summary:focus-visible,
        #gatkam-menu input:focus-visible,
        #gatkam-menu select:focus-visible {
            outline: 2px solid #38bdf8;
            outline-offset: 2px;
        }
        .gatkam-collapsible {
            background: rgba(30, 41, 59, 0.42);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 10px;
            overflow: hidden;
        }
        .gatkam-collapsible[open] {
            border-color: rgba(56, 189, 248, 0.28);
        }
        .gatkam-section-summary {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 14px;
            font-size: 12.5px;
            font-weight: 700;
            color: #e2e8f0;
            cursor: pointer;
            user-select: none;
            list-style: none;
            transition: background 0.15s ease;
        }
        .gatkam-section-summary::-webkit-details-marker {
            display: none;
        }
        .gatkam-section-summary:hover {
            background: rgba(56, 189, 248, 0.08);
        }
        .gatkam-section-title {
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .gatkam-section-title::before {
            content: '▸';
            font-size: 11px;
            color: #64748b;
            transition: transform 0.15s ease, color 0.15s ease;
        }
        .gatkam-collapsible[open] .gatkam-section-title::before {
            transform: rotate(90deg);
            color: #38bdf8;
        }
        .gatkam-section-meta {
            font-size: 11px;
            font-weight: 600;
            color: #94a3b8;
            background: rgba(15, 23, 42, 0.65);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 999px;
            padding: 2px 8px;
        }
        .gatkam-collapsible-body {
            padding: 10px 14px 12px;
            border-top: 1px solid rgba(255, 255, 255, 0.06);
        }

        .gatkam-format-banner {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 9px 14px;
            background: rgba(30, 41, 59, 0.75);
            border: 1px solid rgba(56, 189, 248, 0.35);
            border-radius: 8px;
            margin-bottom: 10px;
        }
        .gatkam-format-label {
            font-size: 12.5px;
            font-weight: 600;
            color: #94a3b8;
        }

        .gatkam-split-card {
            background: rgba(30, 41, 59, 0.45);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 10px;
            padding: 13px 15px;
            margin-bottom: 10px;
            transition: all 0.2s ease;
        }
        .gatkam-split-card.focused {
            border-color: rgba(56, 189, 248, 0.45);
            background: rgba(30, 41, 59, 0.65);
        }
        .gatkam-split-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 11px;
            padding-bottom: 7px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        }
        .gatkam-split-title {
            font-size: 13px;
            font-weight: 700;
            color: #f1f5f9;
        }
        .gatkam-active-badge {
            font-size: 11px;
            font-weight: 700;
            padding: 2px 9px;
            border-radius: 10px;
            letter-spacing: 0.3px;
        }
        .gatkam-active-badge.active,
        .gatkam-active-badge.shorts,
        .gatkam-active-badge.landscape {
            background: rgba(34, 197, 94, 0.2);
            border: 1px solid rgba(34, 197, 94, 0.5);
            color: #4ade80;
        }
        .gatkam-active-badge.idle {
            background: rgba(148, 163, 184, 0.12);
            border: 1px solid rgba(148, 163, 184, 0.25);
            color: #94a3b8;
        }

        .gatkam-badge {
            background: rgba(56, 189, 248, 0.15);
            border: 1px solid rgba(56, 189, 248, 0.3);
            color: #38bdf8;
            font-size: 11px;
            font-weight: 700;
            padding: 3px 8px;
            border-radius: 6px;
        }

        .gatkam-slider-row {
            display: flex;
            flex-direction: column;
            gap: 5px;
            margin-bottom: 12px;
        }
        .gatkam-slider-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .gatkam-slider-val {
            font-size: 11.5px;
            font-weight: 700;
            color: #38bdf8;
            background: rgba(56, 189, 248, 0.12);
            border: 1px solid rgba(56, 189, 248, 0.3);
            padding: 1px 7px;
            border-radius: 4px;
            font-family: monospace;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-slider-val:hover {
            border-color: #38bdf8;
            background: rgba(56, 189, 248, 0.22);
        }
        .gatkam-range-input {
            -webkit-appearance: none;
            width: 100%;
            height: 6px;
            border-radius: 3px;
            background: rgba(15, 23, 42, 0.8);
            border: 1px solid rgba(255, 255, 255, 0.1);
            outline: none;
            cursor: pointer;
            margin: 4px 0 0 0;
        }
        .gatkam-range-input::-webkit-slider-thumb {
            -webkit-appearance: none;
            appearance: none;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #38bdf8;
            cursor: pointer;
            box-shadow: 0 0 6px rgba(56, 189, 248, 0.5);
            transition: transform 0.1s ease;
        }
        .gatkam-range-input::-webkit-slider-thumb:hover {
            transform: scale(1.2);
        }

        .gatkam-channel-tag {
            font-size: 11px;
            font-weight: 700;
            padding: 2px 8px;
            border-radius: 6px;
            letter-spacing: 0.3px;
        }
        .gatkam-channel-tag.saved {
            background: rgba(34, 197, 94, 0.2);
            border: 1px solid rgba(34, 197, 94, 0.5);
            color: #4ade80;
        }
        .gatkam-channel-tag.default {
            background: rgba(148, 163, 184, 0.12);
            border: 1px solid rgba(148, 163, 184, 0.25);
            color: #94a3b8;
        }
        .gatkam-channel-tag.dirty {
            background: rgba(245, 158, 11, 0.16);
            border: 1px solid rgba(245, 158, 11, 0.5);
            color: #fbbf24;
        }

        .gatkam-preset-select {
            background: rgba(15, 23, 42, 0.85);
            border: 1px solid rgba(255, 255, 255, 0.14);
            color: #f1f5f9;
            font-size: 12px;
            padding: 5px 10px;
            border-radius: 6px;
            outline: none;
            cursor: pointer;
        }
        .gatkam-preset-select:focus {
            border-color: #38bdf8;
        }

        .gatkam-shorts-pills {
            display: flex;
            gap: 6px;
            flex-wrap: wrap;
            margin-top: 4px;
        }
        .gatkam-shorts-pill {
            background: rgba(30, 41, 59, 0.85);
            border: 1px solid rgba(255, 255, 255, 0.12);
            color: #e2e8f0;
            padding: 6px 12px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-shorts-pill:hover,
        .gatkam-shorts-pill.active {
            border-color: #38bdf8;
            color: #38bdf8;
            background: rgba(56, 189, 248, 0.15);
        }

        .gatkam-audio-master-btn {
            background: rgba(239, 68, 68, 0.15);
            border: 1px solid rgba(239, 68, 68, 0.45);
            color: #f87171;
            padding: 7px 14px;
            border-radius: 8px;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-audio-master-btn:hover {
            background: rgba(239, 68, 68, 0.28);
            border-color: #ef4444;
        }
        .gatkam-audio-master-btn.active {
            background: rgba(148, 163, 184, 0.16);
            border-color: rgba(148, 163, 184, 0.35);
            color: #94a3b8;
        }

        .gatkam-audio-modes-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
        }
        @media (max-width: 600px) {
            .gatkam-audio-modes-grid {
                grid-template-columns: 1fr;
            }
        }
        .gatkam-audio-mode-card {
            background: rgba(15, 23, 42, 0.6);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 8px;
            padding: 9px 12px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-audio-mode-card:hover {
            border-color: rgba(56, 189, 248, 0.4);
            background: rgba(30, 41, 59, 0.6);
        }
        .gatkam-audio-mode-card.active {
            border-color: #38bdf8;
            background: rgba(56, 189, 248, 0.15);
        }
        .gatkam-audio-mode-title {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 13px;
            font-weight: 700;
            color: #f1f5f9;
            margin-bottom: 4px;
        }
        .gatkam-audio-mode-card.active .gatkam-audio-mode-title {
            color: #38bdf8;
        }
        .gatkam-audio-check {
            font-size: 11px;
            color: #38bdf8;
            background: rgba(56, 189, 248, 0.2);
            padding: 1px 6px;
            border-radius: 4px;
        }
        .gatkam-audio-mode-desc {
            font-size: 11px;
            color: #94a3b8;
            line-height: 1.35;
        }

        .gatkam-keys-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .gatkam-key-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 9px 12px;
            background: rgba(30, 41, 59, 0.4);
            border: 1px solid rgba(255, 255, 255, 0.05);
            border-radius: 8px;
        }
        .gatkam-key-title {
            display: block;
            font-size: 13px;
            font-weight: 600;
            color: #f1f5f9;
        }
        .gatkam-key-desc {
            display: block;
            font-size: 11.5px;
            color: #64748b;
        }
        .gatkam-key-controls {
            display: flex;
            gap: 6px;
            align-items: center;
        }
        .gatkam-key-toggle {
            font-size: 10px;
            font-weight: 700;
            padding: 3px 6px;
            border-radius: 4px;
            border: none;
            cursor: pointer;
        }
        .gatkam-key-toggle.on { background: #22c55e; color: #022c22; }
        .gatkam-key-toggle.off { background: #475569; color: #cbd5e1; }
        .gatkam-key-btn {
            background: rgba(15, 23, 42, 0.8);
            border: 1px solid rgba(56, 189, 248, 0.3);
            color: #38bdf8;
            font-family: monospace;
            padding: 4px 8px;
            border-radius: 6px;
            font-size: 11.5px;
            min-width: 60px;
            cursor: pointer;
        }
        .gatkam-key-btn.listening {
            border-color: #f59e0b;
            color: #f59e0b;
            animation: pulse 1s infinite;
        }
        .gatkam-key-reset {
            background: transparent;
            border: none;
            color: #64748b;
            cursor: pointer;
        }
        .gatkam-key-reset:hover { color: #cbd5e1; }

        /* Feed & Library Pane Styles */
        .gatkam-roster-search {
            width: 100%;
            box-sizing: border-box;
            background: rgba(15, 23, 42, 0.7);
            border: 1px solid rgba(255, 255, 255, 0.12);
            border-radius: 8px;
            padding: 8px 12px;
            color: #f1f5f9;
            font-size: 12.5px;
            margin-bottom: 8px;
            outline: none;
            transition: border-color 0.2s ease;
        }
        .gatkam-roster-search:focus {
            border-color: #38bdf8;
        }
        .gatkam-roster-filter-pills {
            display: flex;
            gap: 6px;
            margin-bottom: 10px;
            flex-wrap: wrap;
        }
        .gatkam-roster-pill {
            background: rgba(30, 41, 59, 0.6);
            border: 1px solid rgba(255, 255, 255, 0.1);
            color: #94a3b8;
            font-size: 11px;
            font-weight: 700;
            padding: 3px 8px;
            border-radius: 6px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-roster-pill:hover,
        .gatkam-roster-pill.active {
            border-color: #38bdf8;
            color: #38bdf8;
            background: rgba(56, 189, 248, 0.15);
        }
        .gatkam-roster-pill.mythic.active { border-color: #ffe600; color: #ffe600; background: rgba(255, 230, 0, 0.15); }
        .gatkam-roster-pill.legendary.active { border-color: #f97316; color: #f97316; background: rgba(249, 115, 22, 0.15); }
        .gatkam-roster-pill.epic.active { border-color: #a855f7; color: #c084fc; background: rgba(168, 85, 247, 0.15); }
        .gatkam-roster-pill.rare.active { border-color: #00d2ff; color: #00d2ff; background: rgba(0, 210, 255, 0.15); }
        .gatkam-roster-pill.uncommon.active { border-color: #22c55e; color: #22c55e; background: rgba(34, 197, 94, 0.15); }
        .gatkam-roster-sort {
            background: rgba(15, 23, 42, 0.85);
            border: 1px solid rgba(148, 163, 184, 0.25);
            color: #e2e8f0;
            border-radius: 6px;
            padding: 3px 6px;
            font-size: 11px;
            cursor: pointer;
        }
        .gatkam-score-bar {
            display: flex;
            height: 3px;
            width: 110px;
            background: rgba(148, 163, 184, 0.15);
            border-radius: 999px;
            overflow: hidden;
            margin-top: 3px;
        }
        .gatkam-score-bar i { display: block; height: 100%; }

        .gatkam-roster-list {
            display: flex;
            flex-direction: column;
            gap: 6px;
            max-height: 220px;
            overflow-y: auto;
            border: 1px solid rgba(255, 255, 255, 0.06);
            border-radius: 8px;
            background: rgba(15, 23, 42, 0.4);
            padding: 6px;
        }
        .gatkam-roster-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 6px 10px;
            background: rgba(30, 41, 59, 0.4);
            border: 1px solid rgba(255, 255, 255, 0.05);
            border-radius: 6px;
        }
        .gatkam-roster-name {
            font-size: 12.5px;
            font-weight: 700;
            color: #f1f5f9;
        }
        .gatkam-roster-tier {
            font-size: 10px;
            font-weight: 800;
            padding: 1px 6px;
            border-radius: 4px;
        }
        .gatkam-roster-tier.tier-mythic { background: rgba(255, 230, 0, 0.2); color: #ffe600; border: 1px solid rgba(255, 230, 0, 0.5); }
        .gatkam-roster-tier.tier-legendary { background: rgba(249, 115, 22, 0.2); color: #f97316; border: 1px solid rgba(249, 115, 22, 0.5); }
        .gatkam-roster-tier.tier-epic { background: rgba(168, 85, 247, 0.2); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.5); }
        .gatkam-roster-tier.tier-rare { background: rgba(0, 210, 255, 0.15); color: #00d2ff; }
        .gatkam-roster-tier.tier-uncommon { background: rgba(34, 197, 94, 0.15); color: #22c55e; }

        .gatkam-roster-cycle-btn {
            background: rgba(15, 23, 42, 0.8);
            border: 1px solid rgba(255, 255, 255, 0.16);
            color: #e2e8f0;
            font-size: 11px;
            font-weight: 700;
            padding: 4px 8px;
            border-radius: 6px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-roster-cycle-btn:hover {
            border-color: #38bdf8;
            color: #38bdf8;
        }

        .gatkam-kw-input {
            flex: 1;
            background: rgba(15, 23, 42, 0.7);
            border: 1px solid rgba(255, 255, 255, 0.12);
            border-radius: 8px;
            padding: 7px 12px;
            color: #f1f5f9;
            font-size: 12.5px;
            outline: none;
        }
        .gatkam-kw-input:focus { border-color: #ef4444; }

        .gatkam-kw-pills {
            display: flex;
            gap: 6px;
            margin-bottom: 10px;
        }
        .gatkam-kw-dur-btn {
            background: rgba(30, 41, 59, 0.6);
            border: 1px solid rgba(255, 255, 255, 0.1);
            color: #94a3b8;
            font-size: 11px;
            font-weight: 700;
            padding: 3px 8px;
            border-radius: 6px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .gatkam-kw-dur-btn:hover,
        .gatkam-kw-dur-btn.active {
            border-color: #ef4444;
            color: #f87171;
            background: rgba(239, 68, 68, 0.15);
        }

        .gatkam-kw-rules-list {
            display: flex;
            flex-direction: column;
            gap: 6px;
            max-height: 180px;
            overflow-y: auto;
            border: 1px solid rgba(255, 255, 255, 0.06);
            border-radius: 8px;
            background: rgba(15, 23, 42, 0.4);
            padding: 6px;
        }
        .gatkam-kw-rule-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 6px 10px;
            background: rgba(30, 41, 59, 0.4);
            border: 1px solid rgba(255, 255, 255, 0.05);
            border-radius: 6px;
        }
        .gatkam-kw-rule-row.expired {
            border-color: rgba(239, 68, 68, 0.3);
            background: rgba(239, 68, 68, 0.08);
        }
        .gatkam-kw-rule-info strong {
            font-size: 12.5px;
            color: #f1f5f9;
        }
    `);
  }
  // src/ui/menu.ts
  var menuEl = null;
  var currentTab = "cockpit";
  var activeRebindId = null;
  function getActiveRebindingId2() {
    return activeRebindId;
  }
  var dragState = null;
  var resizeState = null;
  var popoutWindow = null;
  var popoutSyncTimer = null;
  var popoutPreferred = gmGet("gatkam_popout_preferred", false);
  function isPopoutPreferred() {
    return popoutPreferred;
  }
  function setPopoutPreferred(pref) {
    popoutPreferred = pref;
    gmSet("gatkam_popout_preferred", pref);
  }
  function setCurrentTab(tab) {
    currentTab = tab;
    if (menuEl)
      renderTabContent();
  }
  function getMenuElement() {
    return menuEl;
  }
  function isMenuOpen() {
    return !!menuEl?.classList.contains("gatkam-menu-open");
  }
  function isPopoutOpen() {
    return !!popoutWindow && !popoutWindow.closed;
  }
  function toggleMenu() {
    if (isPopoutOpen()) {
      popoutWindow?.focus();
      showToast("↗", "GatKam Cockpit focused on 2nd screen");
      return;
    }
    if (isMenuOpen()) {
      closeMenu();
    } else {
      openMenu();
    }
  }
  var activeRebindHandler = null;
  function cancelRebind() {
    if (activeRebindHandler && typeof window !== "undefined") {
      window.removeEventListener("keydown", activeRebindHandler, true);
    }
    activeRebindHandler = null;
    activeRebindId = null;
  }
  function startRebind(id, handler) {
    cancelRebind();
    activeRebindId = id;
    activeRebindHandler = handler;
    window.addEventListener("keydown", handler, true);
  }
  function closeMenu() {
    cancelRebind();
    if (isPopoutOpen()) {
      try {
        popoutWindow?.close();
      } catch (_) {}
      dockBackToPlayer();
    } else {
      menuEl?.classList.remove("gatkam-menu-open");
    }
  }
  function openMenu() {
    if (isPopoutOpen()) {
      try {
        popoutWindow?.focus();
      } catch (_) {}
      showToast("↗", "GatKam Cockpit focused on 2nd screen");
      return;
    }
    if (isPopoutPreferred()) {
      const win = popOutPanel();
      if (win)
        return;
    }
    mountMenu();
    placePanel();
    menuEl?.classList.remove("gatkam-in-popout");
    menuEl?.classList.add("gatkam-menu-open");
    renderTabContent();
  }
  function mountMenu() {
    const fsEl = typeof document !== "undefined" ? document.fullscreenElement : null;
    const host = fsEl || (typeof document !== "undefined" ? document.body || document.documentElement : null);
    if (!host)
      return;
    if (!menuEl || !menuEl.isConnected || menuEl.parentElement !== host) {
      if (!menuEl) {
        menuEl = el("div", { id: "gatkam-menu" });
      }
      try {
        document.adoptNode(menuEl);
      } catch (_) {}
      host.appendChild(menuEl);
    }
  }
  function dockBackToPlayer() {
    if (popoutSyncTimer) {
      clearInterval(popoutSyncTimer);
      popoutSyncTimer = null;
    }
    popoutWindow = null;
    if (typeof window !== "undefined")
      window.__gatkamPopoutWindow = null;
    if (menuEl) {
      menuEl.classList.remove("gatkam-in-popout");
      try {
        document.adoptNode(menuEl);
      } catch (_) {}
      const root = typeof document !== "undefined" ? document.fullscreenElement || document.body || document.documentElement : null;
      if (root && menuEl.parentElement !== root) {
        root.appendChild(menuEl);
      }
      placePanel();
      renderTabContent();
    }
  }
  function placePanel() {
    if (!menuEl || typeof window === "undefined")
      return;
    const isHuge = String(gmGet("gatkam_menu_huge", "0")) === "1";
    menuEl.classList.toggle("gatkam-huge-mode", isHuge);
    const root = menuEl.parentElement || document.body;
    const isBody = root === document.body || root === document.documentElement;
    const boundsW = isBody ? window.innerWidth : root.clientWidth || window.innerWidth;
    const boundsH = isBody ? window.innerHeight : root.clientHeight || window.innerHeight;
    const savedW = gmGet("gatkam_menu_w", "");
    const savedH = gmGet("gatkam_menu_h", "");
    if (savedW)
      menuEl.style.width = savedW;
    else if (isHuge)
      menuEl.style.width = Math.min(1040, boundsW - 30) + "px";
    else
      menuEl.style.width = "780px";
    if (savedH)
      menuEl.style.height = savedH;
    else if (isHuge)
      menuEl.style.height = Math.min(1340, boundsH - 30) + "px";
    else
      menuEl.style.height = "620px";
    const x = parseInt(gmGet("gatkam_menu_pos_x", ""), 10);
    const y = parseInt(gmGet("gatkam_menu_pos_y", ""), 10);
    const w = menuEl.offsetWidth || 780;
    const h = menuEl.offsetHeight || 620;
    if (!isNaN(x) && !isNaN(y)) {
      menuEl.style.left = Math.min(Math.max(10, x), Math.max(10, boundsW - w - 20)) + "px";
      menuEl.style.top = Math.min(Math.max(10, y), Math.max(10, boundsH - h - 20)) + "px";
      menuEl.style.right = "auto";
      menuEl.style.transform = "none";
    } else {
      menuEl.style.left = "50%";
      menuEl.style.top = "50%";
      menuEl.style.right = "auto";
      menuEl.style.transform = "translate(-50%, -50%)";
    }
  }
  function setPanelSize(w, h, huge = false) {
    if (!menuEl || typeof window === "undefined")
      return;
    const targetW = Math.min(w, window.innerWidth - 30);
    const targetH = Math.min(h, window.innerHeight - 40);
    menuEl.style.width = targetW + "px";
    menuEl.style.height = targetH + "px";
    menuEl.classList.toggle("gatkam-huge-mode", !!huge);
    gmSet("gatkam_menu_w", targetW + "px");
    gmSet("gatkam_menu_h", targetH + "px");
    gmSet("gatkam_menu_huge", huge ? "1" : "0");
    const curLeft = menuEl.offsetLeft;
    const curTop = menuEl.offsetTop;
    if (curLeft + targetW > window.innerWidth - 20) {
      menuEl.style.left = Math.max(10, window.innerWidth - targetW - 24) + "px";
      menuEl.style.right = "auto";
      gmSet("gatkam_menu_pos_x", menuEl.style.left);
    }
    if (curTop + targetH > window.innerHeight - 20) {
      menuEl.style.top = Math.max(10, window.innerHeight - targetH - 24) + "px";
      gmSet("gatkam_menu_pos_y", menuEl.style.top);
    }
    showToast("\uD83D\uDCD0", `Window: ${targetW}×${targetH}px${huge ? " (Huge 2× Text)" : ""}`);
  }
  function resetPanelSizeAndPos() {
    gmSet("gatkam_menu_w", "");
    gmSet("gatkam_menu_h", "");
    gmSet("gatkam_menu_pos_x", "");
    gmSet("gatkam_menu_pos_y", "");
    gmSet("gatkam_menu_huge", "0");
    if (menuEl) {
      menuEl.classList.remove("gatkam-huge-mode");
      menuEl.style.width = "780px";
      menuEl.style.height = "620px";
      menuEl.style.left = "50%";
      menuEl.style.top = "50%";
      menuEl.style.right = "auto";
      menuEl.style.transform = "translate(-50%, -50%)";
    }
    showToast("↺", "Reset menu size & position");
  }
  function popOutPanel() {
    if (popoutWindow && !popoutWindow.closed) {
      try {
        popoutWindow.focus();
      } catch (_) {}
      showToast("↗", "GatKam Cockpit focused on 2nd screen");
      return popoutWindow;
    }
    try {
      setPopoutPreferred(true);
      const savedGeo = gmGet("gatkam_popout_geo", null);
      const w = savedGeo && savedGeo.w > 300 ? savedGeo.w : 1100;
      const h = savedGeo && savedGeo.h > 300 ? savedGeo.h : 850;
      const left = savedGeo && typeof savedGeo.x === "number" ? savedGeo.x : typeof window !== "undefined" && typeof window.screenLeft === "number" ? window.screenLeft : 100;
      const top = savedGeo && typeof savedGeo.y === "number" ? savedGeo.y : typeof window !== "undefined" && typeof window.screenTop === "number" ? window.screenTop + (window.outerHeight || 1080) : 1080;
      popoutWindow = window.open("", "gatkam_cockpit_popout", `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`);
      if (!popoutWindow || !popoutWindow.document) {
        showToast("⚠️", "Pop-out window unavailable or blocked");
        return null;
      }
      if (typeof window !== "undefined")
        window.__gatkamPopoutWindow = popoutWindow;
      const placePopout = (x = left, y = top, rw = w, rh = h) => {
        if (!popoutWindow || popoutWindow.closed)
          return;
        try {
          popoutWindow.moveTo(x, y);
          popoutWindow.resizeTo(rw, rh);
        } catch (_) {}
      };
      const initialTimers = [];
      const clearInitialTimers = () => {
        while (initialTimers.length)
          clearTimeout(initialTimers.pop());
      };
      placePopout();
      initialTimers.push(setTimeout(() => placePopout(), 120));
      initialTimers.push(setTimeout(() => placePopout(), 350));
      if (typeof window.getScreenDetails === "function") {
        window.getScreenDetails().then((details) => {
          if (!popoutWindow || popoutWindow.closed)
            return;
          clearInitialTimers();
          const screens = details?.screens;
          if (!Array.isArray(screens) || screens.length < 2)
            return;
          const bottom = screens.reduce((a, b) => b.availTop > a.availTop ? b : a);
          const alreadyOnBottom = savedGeo && typeof savedGeo.y === "number" && savedGeo.y >= bottom.availTop - 40 && savedGeo.y < bottom.availTop + bottom.availHeight;
          if (alreadyOnBottom) {
            placePopout(savedGeo.x, savedGeo.y, w, h);
            return;
          }
          const bw = Math.min(w, bottom.availWidth || w);
          const bh = Math.min(h, bottom.availHeight || h);
          const bx = bottom.availLeft + Math.max(0, Math.round(((bottom.availWidth || bw) - bw) / 2));
          const by = bottom.availTop + Math.max(0, Math.round(((bottom.availHeight || bh) - bh) / 2));
          placePopout(bx, by, bw, bh);
          setTimeout(() => placePopout(bx, by, bw, bh), 150);
          gmSet("gatkam_popout_geo", { x: bx, y: by, w: bw, h: bh });
        }).catch(() => {});
      }
      const pDoc = popoutWindow.document;
      pDoc.title = "⚡ GatKam Studio · Master Cockpit HUD";
      if (!pDoc.head) {
        const head = pDoc.createElement("head");
        pDoc.documentElement.appendChild(head);
      }
      if (!pDoc.body) {
        const body = pDoc.createElement("body");
        pDoc.documentElement.appendChild(body);
      }
      const styles = Array.from(document.querySelectorAll("style")).map((s) => s.textContent || "").filter((t) => t && (t.includes("gatkam") || t.includes("alchemy"))).join(`
`);
      const styleEl = pDoc.createElement("style");
      styleEl.textContent = `
            html, body {
                margin: 0; padding: 0; background: #070a13; color: #f1f5f9;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                overflow-x: hidden; min-height: 100vh;
            }
            #gatkam-popout-app {
                padding: 16px 20px 30px; max-width: 1200px; margin: 0 auto; box-sizing: border-box;
            }
            .gatkam-popout-header {
                display: flex; justify-content: space-between; align-items: center;
                padding: 12px 18px; margin-bottom: 16px; border-radius: 10px;
                background: linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.85));
                border: 1px solid rgba(56, 189, 248, 0.35); box-shadow: 0 4px 20px rgba(0,0,0,0.5);
            }
            .gatkam-popout-brand {
                display: flex; align-items: center; gap: 12px;
            }
            .gatkam-popout-brand h2 {
                margin: 0; font-size: 18px; font-weight: 800;
                background: linear-gradient(135deg, #00d2ff, #38bdf8);
                -webkit-background-clip: text; -webkit-text-fill-color: transparent;
            }
            .gatkam-popout-status {
                font-size: 13px; font-weight: 600; color: #94a3b8;
            }
            .gatkam-popout-btn-dock {
                background: #1e293b; color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.5);
                padding: 6px 14px; border-radius: 8px; font-weight: 700; cursor: pointer;
                transition: all 0.2s ease;
            }
            .gatkam-popout-btn-dock:hover {
                background: #0284c7; color: #fff;
            }
            ${styles}
            /* Popout Overrides - placed after \${styles} to guarantee precedence */
            #gatkam-menu,
            #gatkam-menu.gatkam-in-popout {
                position: static !important;
                display: flex !important;
                opacity: 1 !important;
                visibility: visible !important;
                width: 100% !important;
                max-width: 100% !important;
                height: auto !important;
                max-height: none !important;
                box-shadow: none !important;
                border: 1px solid rgba(255, 255, 255, 0.12) !important;
                transform: none !important;
                background: rgba(15, 23, 42, 0.98) !important;
                left: auto !important;
                top: auto !important;
                right: auto !important;
                bottom: auto !important;
            }
            .gatkam-in-popout .gatkam-menu-header {
                cursor: default !important;
            }
            .gatkam-in-popout .gatkam-resize-handle,
            .gatkam-in-popout .gatkam-popout-btn,
            .gatkam-in-popout .gatkam-reset-btn {
                display: none !important;
            }
            .gatkam-in-popout .gatkam-menu-body {
                max-height: 75vh !important;
                overflow-y: auto !important;
            }
        `;
      pDoc.head.appendChild(styleEl);
      const app = pDoc.createElement("div");
      app.id = "gatkam-popout-app";
      const topBar = pDoc.createElement("div");
      topBar.className = "gatkam-popout-header";
      const brand = el("div", { class: "gatkam-popout-brand" }, [
        el("h2", { text: "⚡ GatKam Cockpit (Second Screen)" }),
        el("span", { class: "gatkam-popout-status", id: "gatkam-popout-stream-info", text: "Live Link Active" })
      ]);
      const dockBtn = el("button", {
        class: "gatkam-popout-btn-dock",
        text: "\uD83D\uDCE5 Dock Back to Player",
        onclick: () => {
          setPopoutPreferred(false);
          if (popoutWindow) {
            try {
              popoutWindow.close();
            } catch (_) {}
          }
          dockBackToPlayer();
          openMenu();
        }
      });
      topBar.append(brand, dockBtn);
      app.appendChild(topBar);
      if (!menuEl)
        mountMenu();
      if (menuEl) {
        menuEl.classList.remove("gatkam-menu-open");
        menuEl.classList.add("gatkam-in-popout");
        menuEl.style.left = "";
        menuEl.style.top = "";
        menuEl.style.right = "";
        menuEl.style.transform = "";
        menuEl.style.width = "100%";
        menuEl.style.height = "auto";
        renderTabContent();
        try {
          pDoc.adoptNode(menuEl);
        } catch (_) {}
        app.appendChild(menuEl);
      }
      pDoc.body.appendChild(app);
      const saveAllowedAt = Date.now() + 1000;
      const savePopoutGeo = () => {
        if (!popoutWindow || popoutWindow.closed || Date.now() < saveAllowedAt)
          return;
        try {
          const x = popoutWindow.screenX !== undefined ? popoutWindow.screenX : popoutWindow.screenLeft ?? 100;
          const y = popoutWindow.screenY !== undefined ? popoutWindow.screenY : popoutWindow.screenTop ?? 50;
          const w = popoutWindow.outerWidth || 1100;
          const h = popoutWindow.outerHeight || 850;
          gmSet("gatkam_popout_geo", { x, y, w, h });
        } catch (_) {}
      };
      popoutWindow.addEventListener("resize", savePopoutGeo);
      popoutWindow.addEventListener("beforeunload", savePopoutGeo);
      popoutWindow.addEventListener("unload", () => {
        savePopoutGeo();
        setTimeout(() => {
          if (!popoutWindow || popoutWindow.closed) {
            dockBackToPlayer();
          }
        }, 50);
      });
      if (popoutSyncTimer)
        clearInterval(popoutSyncTimer);
      popoutSyncTimer = setInterval(() => {
        if (!popoutWindow || popoutWindow.closed) {
          clearInterval(popoutSyncTimer);
          dockBackToPlayer();
          return;
        }
        savePopoutGeo();
        const info = pDoc.getElementById?.("gatkam-popout-stream-info");
        if (info) {
          const chan = getChannelName() || "YouTube";
          const spd = `${getTargetRate().toFixed(2)}×`;
          const q = isQualityLockEnabled() ? "4K Lock" : "Auto";
          info.textContent = `${chan} · ${spd} · ${q}`;
        }
      }, 600);
      showToast("↗", "Popped Out Cockpit to Dedicated Window!");
      return popoutWindow;
    } catch (e) {
      console.error("[GatKam] Popout error:", e);
      showToast("⚠️", "Failed to pop out window");
      return null;
    }
  }
  var lastRenderedTab = null;
  function renderTabContent() {
    if (!menuEl)
      return;
    const prevBody = menuEl.querySelector?.(".gatkam-menu-body");
    const prevBodyScroll = prevBody?.scrollTop ?? 0;
    const inPopout = !!(popoutWindow && !popoutWindow.closed && menuEl.classList?.contains("gatkam-in-popout"));
    const prevWinScroll = inPopout ? popoutWindow.scrollY || popoutWindow.document?.documentElement?.scrollTop || 0 : 0;
    const prevMenuScroll = menuEl.scrollTop ?? 0;
    refreshViewStores();
    refreshAudioStores();
    refreshFeedStores();
    refreshQuickSave();
    emptyElement(menuEl);
    if (currentTab === "camera" && !isCameraEnabled())
      currentTab = "cockpit";
    const sameTab = lastRenderedTab === currentTab;
    lastRenderedTab = currentTab;
    const header = el("div", { class: "gatkam-menu-header" }, [
      el("div", { class: "gatkam-tabs" }, [
        el("button", {
          class: `gatkam-tab-btn ${currentTab === "cockpit" ? "active" : ""}`,
          text: "⚡ Cockpit",
          onclick: () => {
            currentTab = "cockpit";
            renderTabContent();
          }
        }),
        el("button", {
          class: `gatkam-tab-btn ${currentTab === "longform" ? "active" : ""}`,
          text: "\uD83D\uDDA5️ Long-Form",
          onclick: () => {
            currentTab = "longform";
            renderTabContent();
          }
        }),
        el("button", {
          class: `gatkam-tab-btn ${currentTab === "shortform" ? "active" : ""}`,
          text: "\uD83D\uDCF1 Short-Form",
          onclick: () => {
            currentTab = "shortform";
            renderTabContent();
          }
        }),
        el("button", {
          class: `gatkam-tab-btn ${currentTab === "audio" ? "active" : ""}`,
          text: "\uD83D\uDD0A Audio",
          onclick: () => {
            currentTab = "audio";
            renderTabContent();
          }
        }),
        isCameraEnabled() ? el("button", {
          class: `gatkam-tab-btn ${currentTab === "camera" ? "active" : ""}`,
          text: "\uD83C\uDFAC Camera",
          onclick: () => {
            currentTab = "camera";
            renderTabContent();
          }
        }) : null,
        el("button", {
          class: `gatkam-tab-btn ${currentTab === "feed" ? "active" : ""}`,
          text: "\uD83D\uDCF0 Feed",
          title: "Feed & Library",
          onclick: () => {
            currentTab = "feed";
            renderTabContent();
          }
        }),
        el("button", {
          class: `gatkam-tab-btn ${currentTab === "keys" ? "active" : ""}`,
          text: "⌨️ Keys",
          title: "Keys & Presets",
          onclick: () => {
            currentTab = "keys";
            renderTabContent();
          }
        })
      ]),
      el("div", { class: "gatkam-header-actions" }, [
        el("button", {
          class: "gatkam-popout-btn",
          title: "Pop out Cockpit to dedicated window for second monitor",
          text: "↗ Pop Out",
          onclick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            popOutPanel();
          }
        }),
        el("button", {
          class: "gatkam-close-btn",
          title: "Close Cockpit (Esc)",
          text: "✕",
          onclick: closeMenu
        })
      ])
    ]);
    header.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || e.target.closest("button, .gatkam-tab-btn, .gatkam-popout-btn, .gatkam-close-btn"))
        return;
      if (!menuEl || menuEl.classList.contains("gatkam-in-popout"))
        return;
      const r = menuEl.getBoundingClientRect();
      dragState = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      header.style.cursor = "grabbing";
      e.preventDefault();
    });
    const chan = getChannelName() || "YouTube";
    const rate = getTargetRate();
    const fwd = getForwardBufferRunway();
    const meta = el("div", { class: "gatkam-menu-meta" }, [
      el("span", {}, ["Channel: ", el("strong", { id: "gatkam-meta-chan", text: chan })]),
      el("span", {}, ["Speed: ", el("strong", { id: "gatkam-meta-speed", text: `${rate.toFixed(2)}×` })]),
      el("span", {}, ["Quality: ", el("strong", { id: "gatkam-meta-quality", text: isQualityLockEnabled() ? "4K Lock" : "Auto" })]),
      el("span", { id: "gatkam-meta-buffer-row" }, [
        "Buffer: ",
        el("strong", {
          id: "gatkam-meta-buffer",
          text: fwd !== null ? `${fwd}s` : "—",
          style: { color: fwd !== null && fwd >= 10 ? "#00e676" : fwd !== null && fwd >= 4 ? "#f59e0b" : "#ef4444" }
        }),
        el("span", {
          id: "gatkam-meta-buffer-dot",
          style: { marginLeft: "6px" },
          text: fwd !== null && fwd >= 10 ? "\uD83D\uDFE2" : fwd !== null && fwd >= 4 ? "\uD83D\uDFE1" : fwd !== null ? "\uD83D\uDD34" : "⚪"
        })
      ])
    ]);
    const telemetryStrip = isCameraEnabled() ? el("div", { id: "gatkam-menu-telemetry", class: "gatkam-menu-telemetry" }) : null;
    if (telemetryStrip)
      renderTelemetryRow(telemetryStrip, getInspectorTelemetry());
    const body = el("div", { class: "gatkam-menu-body" });
    if (currentTab === "cockpit")
      body.appendChild(buildCockpitPane({ renderTabContent, setCurrentTab, isPopoutPreferred, setPopoutPreferred, isPopoutOpen, popOutPanel }));
    else if (currentTab === "longform")
      body.appendChild(buildLongFormPane(renderTabContent, getMenuElement));
    else if (currentTab === "shortform")
      body.appendChild(buildShortFormPane(renderTabContent, getMenuElement));
    else if (currentTab === "audio")
      body.appendChild(buildAudioPane(renderTabContent));
    else if (currentTab === "camera")
      body.appendChild(buildCameraPane(renderTabContent));
    else if (currentTab === "feed")
      body.appendChild(buildFeedPane(renderTabContent));
    else if (currentTab === "keys")
      body.appendChild(buildKeysPane({ renderTabContent, setPanelSize, resetPanelSizeAndPos, isPopoutPreferred, setPopoutPreferred, isPopoutOpen, popOutPanel, getActiveRebindId: getActiveRebindingId2, startRebind, cancelRebind }));
    const resizeHandleEl = el("div", {
      class: "gatkam-resize-handle",
      text: "◢",
      title: "Drag to resize window width & height"
    });
    resizeHandleEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || !menuEl)
        return;
      const r = menuEl.getBoundingClientRect();
      resizeState = { startX: e.clientX, startY: e.clientY, startW: r.width, startH: r.height };
      e.preventDefault();
      e.stopPropagation();
    });
    menuEl.appendChild(header);
    menuEl.appendChild(meta);
    if (telemetryStrip)
      menuEl.appendChild(telemetryStrip);
    menuEl.appendChild(body);
    menuEl.appendChild(resizeHandleEl);
    if (sameTab) {
      if (prevBodyScroll > 0)
        body.scrollTop = prevBodyScroll;
      if (prevMenuScroll > 0)
        menuEl.scrollTop = prevMenuScroll;
      if (inPopout && prevWinScroll > 0) {
        try {
          popoutWindow.scrollTo(0, prevWinScroll);
        } catch (_) {}
      }
    }
  }
  if (typeof document !== "undefined") {
    document.addEventListener("mousemove", (e) => {
      if (!menuEl || menuEl.classList.contains("gatkam-in-popout"))
        return;
      if (resizeState) {
        const newW = Math.max(420, Math.min(window.innerWidth - 30, resizeState.startW + (e.clientX - resizeState.startX)));
        const newH = Math.max(340, Math.min(window.innerHeight - 30, resizeState.startH + (e.clientY - resizeState.startY)));
        menuEl.style.width = newW + "px";
        menuEl.style.height = newH + "px";
        return;
      }
      if (!dragState)
        return;
      const x = Math.max(10, Math.min(window.innerWidth - menuEl.offsetWidth - 10, e.clientX - dragState.dx));
      const y = Math.max(10, Math.min(window.innerHeight - 60, e.clientY - dragState.dy));
      menuEl.style.left = x + "px";
      menuEl.style.top = y + "px";
      menuEl.style.right = "auto";
      menuEl.style.transform = "none";
    });
    document.addEventListener("mouseup", () => {
      if (resizeState && menuEl) {
        resizeState = null;
        gmSet("gatkam_menu_w", menuEl.style.width);
        gmSet("gatkam_menu_h", menuEl.style.height);
      }
      if (!dragState)
        return;
      dragState = null;
      const h = menuEl?.querySelector(".gatkam-menu-header");
      if (h)
        h.style.cursor = "grab";
      if (menuEl) {
        gmSet("gatkam_menu_pos_x", menuEl.style.left);
        gmSet("gatkam_menu_pos_y", menuEl.style.top);
      }
    });
    document.addEventListener("click", (e) => {
      if (!isMenuOpen() || isPopoutOpen())
        return;
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(menuEl))
        return;
      if (path.some((n) => n && (n.id === "gatkam-top-hud" || n.id === "gatkam-top-bolt" || n.id === "gatkam-masthead-bolt")))
        return;
      closeMenu();
    });
    document.addEventListener("fullscreenchange", () => {
      if (menuEl && isMenuOpen()) {
        mountMenu();
        placePanel();
      }
    });
  }

  // src/index.ts
  console.log("⚡ GatKam Studio Suite v1.0.0 initializing...");
  globalThis.__GATKAM_LOADED__ = true;
  if (typeof window !== "undefined")
    window.__GATKAM_LOADED__ = true;
  if (pWindow)
    pWindow.__GATKAM_LOADED__ = true;
  function updateTopButtonLabel() {
    if (typeof document === "undefined")
      return;
    const page = getPageType();
    let label = "GATKAM";
    if (page === "watch" || page === "shorts") {
      const v = getMainVideo();
      const player = getMainPlayer();
      const rate = (v?.playbackRate || getTargetRate() || 1).toFixed(1).replace(".0", "");
      let q = "";
      const qLevel = player?.getPlaybackQuality?.() || "";
      if (qLevel.includes("2160") || qLevel.includes("4320") || qLevel.includes("highres"))
        q = "4K";
      else if (qLevel.includes("1440"))
        q = "1440p";
      else if (qLevel.includes("1080"))
        q = "1080p";
      else if (qLevel.includes("720"))
        q = "720p";
      label = q ? `${q} · ${rate}×` : `${rate}×`;
    }
    const els = document.querySelectorAll(".gatkam-bolt-label");
    els.forEach((el) => {
      if (el.textContent !== label)
        el.textContent = label;
    });
  }
  function mountMastheadButton() {
    if (typeof document === "undefined")
      return;
    if (document.getElementById("gatkam-masthead-bolt"))
      return;
    const container = document.querySelector("ytd-masthead #end #buttons") || document.querySelector("ytd-masthead #buttons") || document.querySelector("#masthead #end #buttons") || document.querySelector("#masthead #buttons") || document.querySelector("#masthead-container #buttons");
    if (!container)
      return;
    const btn = el("button", {
      id: "gatkam-masthead-bolt",
      title: "GatKam Studio Cockpit (V)",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleMenu();
      }
    }, [
      el("span", { class: "gatkam-bolt-icon", text: "⚡" }),
      el("span", { class: "gatkam-bolt-label", text: "GATKAM" })
    ]);
    container.insertBefore(btn, container.firstChild);
  }
  function mountPlayerHudButton() {
    if (typeof document === "undefined")
      return;
    const player = getMainPlayer();
    if (!player)
      return;
    if (!document.getElementById("gatkam-top-bolt")) {
      const btn = el("button", {
        id: "gatkam-top-bolt",
        title: "GatKam Studio Cockpit (V)",
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleMenu();
        }
      }, [
        el("span", { class: "gatkam-bolt-icon", text: "⚡" }),
        el("span", { class: "gatkam-bolt-label", text: "GATKAM" })
      ]);
      const wrap = el("div", { id: "gatkam-top-hud" }, [btn]);
      player.appendChild(wrap);
    }
  }
  function ensureButtonsMounted() {
    if (typeof document === "undefined")
      return;
    mountMastheadButton();
    const page = getPageType();
    if (page === "watch" || page === "shorts") {
      mountPlayerHudButton();
      if (page === "watch") {
        injectTranscriptButtons();
        injectQuickSaveButton();
        injectSponsorPills();
        injectChannelStarButton();
        injectSpeedButtons();
        enforceSpeedWatchdog(() => applyQualityCeiling(0, true));
        enforceQualityWatchdog();
        trackWatchProgress();
      }
    } else if (page === "playlist") {
      injectPlaylistActionButtons();
    } else if (page === "channel") {
      injectChannelPageHeader();
    }
    scanThumbnails();
    updateTopButtonLabel();
  }
  function initGlobalKeys() {
    if (typeof window === "undefined")
      return;
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isMenuOpen()) {
        closeMenu();
        return;
      }
      if (matchesKeybind("toggle_panel", e)) {
        if (isTyping(e) || getActiveRebindingId2())
          return;
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleMenu();
        return;
      }
    }, true);
  }
  function initTopHudStyles() {
    injectStyles("gatkam-top-hud-styles", `
            #gatkam-masthead-bolt {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                background: rgba(15, 23, 42, 0.9);
                border: 1px solid rgba(56, 189, 248, 0.4);
                border-radius: 18px;
                color: #f8fafc;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                font-size: 11.5px;
                font-weight: 700;
                letter-spacing: 0.4px;
                padding: 4px 10px;
                margin-right: 8px;
                cursor: pointer;
                vertical-align: middle;
                transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
                line-height: 18px;
                height: 32px;
                box-sizing: border-box;
                z-index: 1000;
            }
            #gatkam-masthead-bolt:hover {
                border-color: #38bdf8;
                background: rgba(30, 41, 59, 0.98);
                box-shadow: 0 0 12px rgba(56, 189, 248, 0.5);
                transform: translateY(-1px);
            }
            #gatkam-masthead-bolt .gatkam-bolt-icon,
            #gatkam-top-bolt .gatkam-bolt-icon {
                color: #f59e0b;
                font-size: 13px;
                line-height: 1;
            }

            #gatkam-top-hud {
                position: absolute;
                top: 12px;
                right: 70px;
                z-index: 99990;
                pointer-events: auto;
                transition: opacity 0.2s ease, transform 0.2s ease;
            }
            #gatkam-top-bolt {
                background: rgba(15, 23, 42, 0.88);
                border: 1px solid rgba(56, 189, 248, 0.45);
                border-radius: 6px;
                color: #f8fafc;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.3px;
                padding: 4px 9px;
                display: flex;
                align-items: center;
                gap: 5px;
                cursor: pointer;
                transition: all 0.15s ease;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
            }
            #gatkam-top-bolt:hover {
                border-color: #38bdf8;
                background: rgba(30, 41, 59, 0.98);
                box-shadow: 0 0 14px rgba(56, 189, 248, 0.5);
                transform: scale(1.03);
            }
            #movie_player.ytp-autohide:not(:hover) #gatkam-top-hud:not(:hover) {
                opacity: 0.25;
            }
            #movie_player:hover #gatkam-top-hud,
            #gatkam-top-hud:hover {
                opacity: 1 !important;
            }
        `);
  }
  var currentHost = typeof window !== "undefined" ? window.location.hostname || "" : "";
  var isChatGPT = currentHost.includes("chatgpt.com");
  var isIgnoredYouTubeSubdomain = currentHost.includes("music.youtube.com") || currentHost.includes("studio.youtube.com");
  if (isChatGPT) {
    initTranscriptModule();
  } else if (!isIgnoredYouTubeSubdomain && !(pWindow && pWindow.__GATKAM_BOOTSTRAPPED__)) {
    if (pWindow)
      pWindow.__GATKAM_BOOTSTRAPPED__ = true;
    patchYtcfg();
    installCodecPreference();
    try {
      if (getCodecPref() === "av1")
        clearAv1PerfCaps();
    } catch (_) {}
    if (isOffPlaneOn())
      document.documentElement?.classList?.add("gatkam-exp-off-plane");
    injectCameraStyles();
    injectDisplayStyles();
    injectMenuStyles();
    initTopHudStyles();
    try {
      initSaveProtection();
    } catch (_) {}
    initRouter();
    initGlobalKeys();
    setCameraKeysActiveCheck(isCameraEnabled);
    if (isCameraEnabled())
      initDirectorEvents();
    initSpeedHotkeys();
    initQualityEngine();
    initStallRescue();
    initSponsorModule();
    initFeedModule();
    initTranscriptModule();
    initQuickSave();
    initAudioModule();
    initFlightRecorder();
    ensureButtonsMounted();
    if (typeof setTimeout !== "undefined") {
      [200, 500, 1000, 2000, 4000].forEach((ms) => setTimeout(ensureButtonsMounted, ms));
      setInterval(() => {
        const start = performance.now();
        ensureButtonsMounted();
        noteOwnWork(start, performance.now());
      }, 1000);
    }
    if (typeof document !== "undefined") {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", ensureButtonsMounted);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("load", ensureButtonsMounted);
        window.addEventListener("ratechange", updateTopButtonLabel, true);
      }
    }
    onNavigate(({ page, videoId }) => {
      if (page === "shorts" && checkAndRedirectShorts()) {
        forgetCurrentVideo();
        return;
      }
      refreshViewStores();
      refreshAudioStores();
      refreshCaptionsStore();
      refreshFeedStores();
      refreshQuickSave();
      scheduleSnapshot(noteOwnWork);
      applyBodyClasses();
      ensureButtonsMounted();
      if (page === "watch" || page === "shorts") {
        applyChannelVectorsOnNavigate();
        applySmartFit();
        applyChannelAudioOnNavigate();
        attachVideoToAudioPipeline();
        setTimeout(attachVideoToAudioPipeline, 500);
        if (videoId)
          recordVideoWatch(videoId);
        if (page === "watch") {
          applyChannelCaptions(null, videoId);
          hookCaptionsObserver();
          injectTranscriptButtons();
          injectChannelStarButton();
          setTimeout(() => applyChannelCaptions(null, videoId), 500);
          setTimeout(hookCaptionsObserver, 1000);
          setTimeout(injectTranscriptButtons, 400);
          setTimeout(injectTranscriptButtons, 1200);
          setTimeout(injectChannelStarButton, 400);
        }
      } else if (page === "channel") {
        checkAndRedirectChannel();
        injectChannelPageHeader();
        setTimeout(injectChannelPageHeader, 400);
      } else if (page === "playlist") {
        injectPlaylistActionButtons();
        setTimeout(injectPlaylistActionButtons, 500);
      }
      scanThumbnails();
      setTimeout(scanThumbnails, 600);
    });
  }
})();
