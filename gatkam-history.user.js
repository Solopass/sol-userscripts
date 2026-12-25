// ==UserScript==
// @name         GatKam - Watch History
// @namespace    https://github.com/Solopass/gatkam
// @version      1.2.0
// @description  Records every YouTube video you watch (title, channel, time, how much you played, at what speed) in this browser, with export, Google Takeout import and a copy on disk through the GatKam logger.
// @author       Solopass
// @updateURL    https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/gatkam-history.user.js
// @downloadURL  https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/gatkam-history.user.js
// @match        *://www.youtube.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      127.0.0.1
// @run-at       document-end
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

  // src/history/model.ts
  var HISTORY_V = 1;
  var CONTINUE_MS = 30 * 60000;
  var FLUSH_MS = 15000;
  var MAX_RANGES = 50;
  var TAKEOUT_NEAR_MS = 10 * 60000;
  var newWatchId = (start, rand = Math.random) => `${start.toString(36)}-${rand().toString(36).slice(2, 8)}`;
  var shouldContinue = (prev, now) => !!prev && prev.source === "gatkam" && now - prev.end < CONTINUE_MS;
  function classifyStep(prev, time, rate, elapsedSec) {
    const d = time - prev;
    if (d <= 0 && d > -0.5)
      return "none";
    if (d > 0 && d <= Math.max(rate, 0.1) * elapsedSec * 1.5 + 0.25)
      return "play";
    return "jump";
  }
  function addRange(ranges, from, to) {
    if (!(to > from))
      return ranges;
    const all = [...ranges, [from, to]].sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const r of all) {
      const last = out[out.length - 1];
      if (last && r[0] <= last[1] + 1)
        last[1] = Math.max(last[1], r[1]);
      else
        out.push([r[0], r[1]]);
    }
    while (out.length > MAX_RANGES) {
      let best = 0;
      for (let i = 1;i < out.length - 1; i++)
        if (out[i + 1][0] - out[i][1] < out[best + 1][0] - out[best][1])
          best = i;
      out[best][1] = out[best + 1][1];
      out.splice(best + 1, 1);
    }
    return out;
  }
  var coveredSec = (ranges) => ranges.reduce((s, r) => s + (r[1] - r[0]), 0);
  var r1 = (n) => n === null ? null : Math.round(n * 10) / 10;
  function toLine(w, video) {
    const { pending, syncedAt, ...rest } = w;
    return {
      type: "watch",
      ...rest,
      v: HISTORY_V,
      watchedSec: r1(w.watchedSec),
      wallSec: r1(w.wallSec),
      foregroundSec: r1(w.foregroundSec),
      furthestSec: r1(w.furthestSec),
      avgSpeed: w.watchedSec && w.wallSec ? Math.round(w.watchedSec / w.wallSec * 100) / 100 : null,
      overheadMs: Math.round(w.overheadMs),
      ranges: w.ranges.map(([a, b]) => [r1(a), r1(b)]),
      title: video?.title ?? null,
      channel: video?.channel ?? null,
      channelId: video?.channelId ?? null,
      lengthSec: video?.lengthSec ?? null,
      isShort: video?.isShort ?? null,
      isLive: video?.isLive ?? null
    };
  }
  function blankWatch(videoId, start, extra = {}) {
    return {
      watchId: newWatchId(start),
      videoId,
      start,
      end: start,
      watchedSec: 0,
      wallSec: 0,
      foregroundSec: 0,
      furthestSec: 0,
      ranges: [],
      loops: 0,
      endedAtEnd: false,
      page: null,
      from: null,
      playlistId: null,
      source: "gatkam",
      product: null,
      overheadMs: 0,
      updatedAt: start,
      syncedAt: 0,
      pending: 1,
      v: HISTORY_V,
      ...extra
    };
  }
  function mergeVideo(old, seen, now) {
    const pick = (k) => seen[k] !== undefined && seen[k] !== null && seen[k] !== "" ? seen[k] : old?.[k] ?? null;
    return {
      id: seen.id,
      title: pick("title"),
      channel: pick("channel"),
      channelId: pick("channelId"),
      lengthSec: pick("lengthSec"),
      isShort: !!(seen.isShort ?? old?.isShort),
      isLive: !!(seen.isLive ?? old?.isLive),
      firstSeen: old?.firstSeen ?? now,
      lastSeen: Math.max(old?.lastSeen ?? 0, now)
    };
  }
  function parseTakeout(data) {
    if (!Array.isArray(data))
      return [];
    const out = [];
    for (const e of data) {
      if (!e || typeof e !== "object")
        continue;
      if (Array.isArray(e.details) && e.details.some((d) => /google ads/i.test(String(d?.name || ""))))
        continue;
      const url = typeof e.titleUrl === "string" ? e.titleUrl : "";
      const id = url.match(/[?&]v=([\w-]{11})/)?.[1] || url.match(/\/shorts\/([\w-]{11})/)?.[1];
      const t = Date.parse(e.time);
      if (!id || !Number.isFinite(t))
        continue;
      const sub = Array.isArray(e.subtitles) ? e.subtitles[0] : null;
      const rawTitle = typeof e.title === "string" ? e.title : null;
      const title = rawTitle && !/^https?:\/\//.test(rawTitle) ? rawTitle.replace(/^Watched\s+/, "") : null;
      out.push({
        watch: blankWatch(id, t, {
          watchId: `takeout-${id}-${t}`,
          watchedSec: null,
          wallSec: null,
          foregroundSec: null,
          furthestSec: null,
          source: "takeout",
          product: e.header === "YouTube Music" ? "music" : "youtube",
          updatedAt: t
        }),
        video: {
          id,
          title,
          channel: typeof sub?.name === "string" ? sub.name : null,
          channelId: typeof sub?.url === "string" ? sub.url.match(/\/channel\/(UC[\w-]{22})/)?.[1] ?? null : null,
          lengthSec: null,
          isShort: /\/shorts\//.test(url),
          isLive: false,
          firstSeen: t,
          lastSeen: t
        }
      });
    }
    return out;
  }
  var pad2 = (n) => String(n).padStart(2, "0");
  var dayKey = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  var isShortRow = (r) => r.w.page === "shorts" || !!r.v?.isShort;
  var isFinishedRow = (r) => {
    if (r.w.endedAtEnd)
      return true;
    const len = r.v?.lengthSec || 0;
    return len > 0 && coveredSec(r.w.ranges) / len >= 0.85;
  };
  var rowChannelKey = (r) => r.v?.channelId || r.v?.channel || "";
  var rowSpeed = (r) => r.w.watchedSec && r.w.wallSec && r.w.wallSec > 0 ? r.w.watchedSec / r.w.wallSec : 0;
  function filterPanelRows(rows, opts) {
    const kind = opts.kind ?? "all";
    const range = opts.range ?? "all";
    const sort = opts.sort ?? "newest";
    const now = opts.now ?? Date.now();
    const channelFilter = (opts.channel || "").trim();
    const words = (opts.query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const today = range === "today" ? dayKey(now) : "";
    const minTs = range === "7d" ? now - 7 * 86400000 : range === "30d" ? now - 30 * 86400000 : range === "90d" ? now - 90 * 86400000 : 0;
    let rewatchIds = null;
    if (kind === "rewatched") {
      const counts = new Map;
      for (const r of rows)
        counts.set(r.w.videoId, (counts.get(r.w.videoId) || 0) + 1);
      rewatchIds = new Set;
      for (const [id, c] of counts)
        if (c > 1)
          rewatchIds.add(id);
    }
    const out = rows.filter((r) => {
      if (kind === "takeout" && r.w.source !== "takeout")
        return false;
      if (kind === "gatkam" && r.w.source !== "gatkam")
        return false;
      if (kind === "shorts" && !isShortRow(r))
        return false;
      if (kind === "videos" && isShortRow(r))
        return false;
      if (kind === "finished" && !isFinishedRow(r))
        return false;
      if (kind === "looped" && !(r.w.loops > 0))
        return false;
      if (rewatchIds && !rewatchIds.has(r.w.videoId))
        return false;
      if (today && (r.day ?? dayKey(r.w.start)) !== today)
        return false;
      if (minTs > 0 && r.w.start < minTs)
        return false;
      if (channelFilter) {
        const key = rowChannelKey(r);
        const name = r.v?.channel || "";
        if (key !== channelFilter && name !== channelFilter)
          return false;
      }
      if (!words.length)
        return true;
      const hay = `${r.v?.title || ""} ${r.v?.channel || ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (sort === "oldest")
      return out.sort((a, b) => a.w.start - b.w.start);
    if (sort === "wall")
      return out.sort((a, b) => (b.w.wallSec || 0) - (a.w.wallSec || 0) || b.w.start - a.w.start);
    if (sort === "speed")
      return out.sort((a, b) => rowSpeed(b) - rowSpeed(a) || b.w.start - a.w.start);
    for (let i = 1;i < out.length; i++)
      if (out[i - 1].w.start < out[i].w.start)
        return out.sort((a, b) => b.w.start - a.w.start);
    return out;
  }
  function groupByDay(sortedRows) {
    const out = [];
    for (const r of sortedRows) {
      const day = r.day ?? dayKey(r.w.start);
      let g = out[out.length - 1];
      if (!g || g.day !== day) {
        g = { day, rows: [], wallSec: 0 };
        out.push(g);
      }
      g.rows.push(r);
      g.wallSec += r.w.wallSec || 0;
    }
    return out;
  }
  function historyTotals(rows, now) {
    const today = dayKey(now);
    const weekStart = now - 7 * 86400000;
    const monthStart = now - 30 * 86400000;
    let t = 0, wk = 0, mo = 0, all = 0;
    let speedWatched = 0, speedWall = 0;
    const vids = new Set;
    const chans = new Set;
    for (const r of rows) {
      const s = r.w.wallSec || 0;
      all += s;
      if (r.w.start >= monthStart)
        mo += s;
      if (r.w.start >= weekStart)
        wk += s;
      if ((r.day ?? dayKey(r.w.start)) === today)
        t += s;
      if (r.w.watchedSec && r.w.wallSec && r.w.wallSec > 0) {
        speedWatched += r.w.watchedSec;
        speedWall += r.w.wallSec;
      }
      vids.add(r.w.videoId);
      if (r.v?.channelId || r.v?.channel)
        chans.add(r.v.channelId || r.v.channel);
    }
    return {
      today: t,
      week: wk,
      month: mo,
      all,
      watches: rows.length,
      videos: vids.size,
      channels: chans.size,
      avgSpeed: speedWall > 0 ? Math.round(speedWatched / speedWall * 100) / 100 : null
    };
  }
  function historyBreakdown(rows, now, topLimit = 10) {
    const chMap = new Map;
    const srcMap = new Map;
    const dayMap = new Map;
    for (const r of rows) {
      const s = r.w.wallSec || 0;
      const cKey = rowChannelKey(r);
      if (cKey) {
        let c = chMap.get(cKey);
        if (!c) {
          c = { key: cKey, name: r.v?.channel || cKey, watches: 0, wallSec: 0, watchedSec: 0, speedWall: 0 };
          chMap.set(cKey, c);
        } else if ((!c.name || c.name === c.key) && r.v?.channel) {
          c.name = r.v.channel;
        }
        c.watches++;
        c.wallSec += s;
        if (r.w.watchedSec && r.w.wallSec && r.w.wallSec > 0) {
          c.watchedSec += r.w.watchedSec;
          c.speedWall += r.w.wallSec;
        }
      }
      if (r.w.from) {
        let src = srcMap.get(r.w.from);
        if (!src) {
          src = { from: r.w.from, watches: 0, wallSec: 0 };
          srcMap.set(r.w.from, src);
        }
        src.watches++;
        src.wallSec += s;
      }
      const d = r.day ?? dayKey(r.w.start);
      let dg = dayMap.get(d);
      if (!dg) {
        dg = { wallSec: 0, watches: 0 };
        dayMap.set(d, dg);
      }
      dg.wallSec += s;
      dg.watches++;
    }
    const topChannels = [...chMap.values()].sort((a, b) => b.wallSec - a.wallSec || b.watches - a.watches).slice(0, topLimit).map((c) => ({
      key: c.key,
      name: c.name,
      watches: c.watches,
      wallSec: c.wallSec,
      avgSpeed: c.speedWall > 0 ? Math.round(c.watchedSec / c.speedWall * 100) / 100 : null
    }));
    const sources = [...srcMap.values()].sort((a, b) => b.watches - a.watches || b.wallSec - a.wallSec);
    let peakDay = null;
    for (const [day, dg] of dayMap) {
      if (!peakDay || dg.wallSec > peakDay.wallSec || dg.wallSec === peakDay.wallSec && dg.watches > peakDay.watches) {
        peakDay = { day, wallSec: dg.wallSec, watches: dg.watches };
      }
    }
    let streakDays = 0;
    const cursor = new Date(now);
    cursor.setHours(12, 0, 0, 0);
    if (!dayMap.has(dayKey(cursor.getTime()))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (dayMap.has(dayKey(cursor.getTime()))) {
      streakDays++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return { topChannels, sources, peakDay, streakDays };
  }
  function formatSpan(sec) {
    const s = Math.max(0, Math.round(sec));
    if (s < 60)
      return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60)
      return `${m}m`;
    return `${Math.floor(m / 60)}h ${pad2(m % 60)}m`;
  }
  function batchBySize(items, size, maxBytes) {
    const out = [];
    let cur = [];
    let bytes = 0;
    for (const x of items) {
      const n = size(x);
      if (cur.length && bytes + n > maxBytes) {
        out.push(cur);
        cur = [];
        bytes = 0;
      }
      cur.push(x);
      bytes += n;
    }
    if (cur.length)
      out.push(cur);
    return out;
  }

  // src/history/tracker.ts
  var MAX_GAP_SEC = 5;

  class WatchTracker {
    store;
    w;
    lastTime = null;
    lastAt = 0;
    lastRate = 1;
    segStart = null;
    dirty = false;
    lastFlush;
    constructor(store, w, now) {
      this.store = store;
      this.w = w;
      this.lastFlush = now;
    }
    sample(time, rate, visible, nowMs, lengthSec) {
      if (this.lastTime === null) {
        this.lastTime = time;
        this.segStart = time;
        this.lastAt = nowMs;
        this.lastRate = rate;
        return;
      }
      const elapsed = Math.min((nowMs - this.lastAt) / 1000, MAX_GAP_SEC);
      const step = classifyStep(this.lastTime, time, Math.max(rate, this.lastRate), elapsed);
      const w = this.w;
      if (step === "play") {
        const d = time - this.lastTime;
        w.watchedSec = (w.watchedSec || 0) + d;
        w.wallSec = (w.wallSec || 0) + elapsed;
        if (visible)
          w.foregroundSec = (w.foregroundSec || 0) + elapsed;
        w.furthestSec = Math.max(w.furthestSec || 0, time);
        this.lastTime = time;
        this.dirty = true;
      } else if (step === "jump") {
        if (lengthSec && this.lastTime >= lengthSec - 1.5 && time < 1.5)
          w.loops++;
        this.breakSegment();
        this.lastTime = time;
        this.segStart = time;
        this.dirty = true;
      } else {
        this.lastTime = Math.max(this.lastTime, time);
      }
      this.lastAt = nowMs;
      this.lastRate = rate;
    }
    resume(nowMs) {
      this.lastAt = nowMs;
    }
    seek(to, lengthSec) {
      if (lengthSec && this.lastTime !== null && this.lastTime >= lengthSec - 1.5 && to < 1.5) {
        this.w.loops++;
        this.dirty = true;
      }
      this.breakSegment();
    }
    breakSegment() {
      if (this.segStart !== null && this.lastTime !== null && this.lastTime > this.segStart) {
        this.w.ranges = addRange(this.w.ranges, this.segStart, this.lastTime);
      }
      this.segStart = null;
      this.lastTime = null;
    }
    ended() {
      this.w.endedAtEnd = true;
      this.dirty = true;
    }
    addOverhead(ms) {
      this.w.overheadMs += ms;
    }
    snapshot(now) {
      let ranges = this.w.ranges;
      if (this.segStart !== null && this.lastTime !== null && this.lastTime > this.segStart)
        ranges = addRange(ranges, this.segStart, this.lastTime);
      return { ...this.w, ranges, end: Math.max(this.w.end, now), updatedAt: now, pending: 1 };
    }
    async flush(now) {
      const snap = this.snapshot(now);
      this.w.end = snap.end;
      this.w.updatedAt = snap.updatedAt;
      this.dirty = false;
      this.lastFlush = now;
      await this.store.putWatch(snap);
    }
    flushIfDue(now) {
      return this.dirty && now - this.lastFlush >= FLUSH_MS ? this.flush(now) : null;
    }
  }

  // src/history/idb.ts
  var DB_NAME = "gatkam-history";
  var req = (r) => new Promise((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
  var done = (tx) => new Promise((ok, fail) => {
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);
  });
  function openHistoryDB(idb = indexedDB) {
    return new Promise((resolve, reject) => {
      const open = idb.open(DB_NAME, 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        db.createObjectStore("videos", { keyPath: "id" });
        const watches = db.createObjectStore("watches", { keyPath: "watchId" });
        watches.createIndex("byVideoStart", ["videoId", "start"]);
        watches.createIndex("byStart", "start");
        watches.createIndex("byPending", "pending");
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(wrap(open.result));
    });
  }
  function wrap(db) {
    const store = (name, mode = "readonly") => db.transaction(name, mode).objectStore(name);
    return {
      getVideo: async (id) => await req(store("videos").get(id)) ?? null,
      putVideo: async (v) => {
        await req(store("videos", "readwrite").put(v));
      },
      putWatch: async (w) => {
        await req(store("watches", "readwrite").put(w));
      },
      async putMany(watches, videos) {
        const tx = db.transaction(["watches", "videos"], "readwrite");
        for (const w of watches)
          tx.objectStore("watches").put(w);
        for (const v of videos)
          tx.objectStore("videos").put(v);
        await done(tx);
      },
      async lastWatchFor(videoId) {
        const range = IDBKeyRange.bound([videoId, -Infinity], [videoId, Infinity]);
        const cursor = await req(store("watches").index("byVideoStart").openCursor(range, "prev"));
        return cursor?.value ?? null;
      },
      pending: async (limit) => await req(store("watches").index("byPending").getAll(1, limit)),
      async markSynced(sent) {
        const tx = db.transaction("watches", "readwrite");
        const os = tx.objectStore("watches");
        for (const s of sent) {
          const r = os.get(s.watchId);
          r.onsuccess = () => {
            const w = r.result;
            if (w && w.updatedAt === s.updatedAt)
              os.put({ ...w, pending: 0, syncedAt: s.updatedAt });
          };
        }
        await done(tx);
      },
      allWatches: async () => await req(store("watches").index("byStart").getAll()),
      allVideos: async () => await req(store("videos").getAll()),
      async count() {
        const tx = db.transaction(["watches", "videos"]);
        const [watches, pending, videos] = await Promise.all([
          req(tx.objectStore("watches").count()),
          req(tx.objectStore("watches").index("byPending").count(1)),
          req(tx.objectStore("videos").count())
        ]);
        return { watches, pending, videos };
      }
    };
  }

  // src/history/panel.ts
  var PAGE = 100;
  var FROM_LABELS = {
    home: "home",
    search: "search",
    subs: "subscriptions",
    channel: "channel page",
    playlist: "playlist",
    watch: "from a video",
    autoplay: "autoplay",
    external: "outside link",
    direct: "typed / opened directly",
    youtube: "YouTube",
    history: "history page",
    shorts: "Shorts"
  };
  var CSS = `
:host { all: initial; }
.backdrop { position: fixed; inset: 0; background: rgba(2,6,23,0.55); z-index: 2147483000; display: flex; align-items: center; justify-content: center; font: 13px/1.4 Roboto, "Segoe UI", Arial, sans-serif; color: #e2e8f0; }
.panel { width: min(920px, 94vw); height: min(86vh, 900px); background: #0f172a; border: 1px solid #334155; border-radius: 14px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.6); }
.head { padding: 14px 16px 10px; border-bottom: 1px solid #1e293b; display: flex; flex-direction: column; gap: 10px; }
.title { display: flex; align-items: center; justify-content: space-between; font-size: 16px; font-weight: 700; color: #f8fafc; }
.close { background: none; border: 0; color: #94a3b8; font-size: 20px; cursor: pointer; padding: 0 4px; }
.close:hover { color: #f8fafc; }
.stats { display: flex; flex-wrap: wrap; gap: 8px; }
.stat { background: #1e293b; border-radius: 8px; padding: 6px 10px; }
.stat b { display: block; font-size: 15px; color: #38bdf8; }
.stat span { font-size: 11px; color: #94a3b8; }
.controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
input { flex: 1 1 200px; background: #020617; border: 1px solid #334155; border-radius: 8px; padding: 7px 10px; color: #f8fafc; font: inherit; outline: none; }
input:focus { border-color: #38bdf8; }
select { background: #020617; border: 1px solid #334155; border-radius: 8px; padding: 6px 8px; color: #e2e8f0; font: inherit; font-size: 12px; cursor: pointer; }
select:focus-visible { outline: 2px solid #38bdf8; outline-offset: 1px; }
.chip { background: #1e293b; border: 1px solid #334155; color: #cbd5e1; border-radius: 999px; padding: 4px 10px; cursor: pointer; font: inherit; font-size: 11.5px; }
.chip.on { background: #0369a1; border-color: #38bdf8; color: #f8fafc; }
.chip.chan { background: #1e3a5f; border-color: #38bdf8; color: #e0f2fe; }
.summary { font-size: 11.5px; color: #94a3b8; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
details.breakdown { background: #0b1220; border: 1px solid #1e293b; border-radius: 10px; padding: 6px 10px; }
details.breakdown summary { cursor: pointer; font-size: 12px; font-weight: 600; color: #cbd5e1; user-select: none; }
details.breakdown summary:focus-visible { outline: 2px solid #38bdf8; outline-offset: 2px; border-radius: 4px; }
.bd-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; padding-top: 8px; }
.bd-box h4 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #94a3b8; }
.bd-row { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 2px 0; }
.bd-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #e2e8f0; background: none; border: 0; padding: 0; font: inherit; text-align: left; cursor: pointer; }
.bd-name:hover { color: #38bdf8; }
.bd-val { color: #94a3b8; font-size: 11px; white-space: nowrap; }
.bd-bar { width: 54px; height: 5px; background: #1e293b; border-radius: 999px; overflow: hidden; flex: none; }
.bd-bar i { display: block; height: 100%; background: #38bdf8; }
.bd-kpi { display: flex; gap: 10px; flex-wrap: wrap; font-size: 12px; color: #cbd5e1; }
.bd-kpi b { color: #38bdf8; }
.list { flex: 1; overflow-y: auto; padding: 4px 16px 16px; }
.day { position: sticky; top: 0; background: #0f172a; padding: 10px 0 6px; font-weight: 700; color: #f8fafc; display: flex; justify-content: space-between; border-bottom: 1px solid #1e293b; z-index: 1; }
.day span { color: #94a3b8; font-weight: 500; font-size: 12px; }
.row { display: flex; gap: 12px; padding: 9px 0; border-bottom: 1px solid #1e293b; }
.thumb { width: 120px; height: 68px; border-radius: 6px; background: #1e293b; object-fit: cover; flex: none; }
.info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
a.t { color: #f8fafc; font-weight: 600; text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
a.t:hover { color: #38bdf8; }
button.ch { background: none; border: 0; padding: 0; font: inherit; color: #94a3b8; font-size: 12px; text-align: left; cursor: pointer; align-self: flex-start; }
button.ch:hover { color: #38bdf8; }
.ch { color: #94a3b8; font-size: 12px; }
.meta { color: #94a3b8; font-size: 12px; display: flex; gap: 8px; flex-wrap: wrap; }
.tag { background: #1e293b; border-radius: 4px; padding: 0 6px; font-size: 11px; color: #cbd5e1; }
.played { position: relative; height: 4px; background: #1e293b; border-radius: 2px; overflow: hidden; margin-top: 2px; }
.played i { position: absolute; top: 0; bottom: 0; background: #38bdf8; }
.foot { padding: 10px 16px; border-top: 1px solid #1e293b; display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.btn { background: #1e293b; border: 1px solid #334155; color: #e2e8f0; border-radius: 8px; padding: 6px 12px; cursor: pointer; font: inherit; font-size: 12px; }
.btn:hover { border-color: #38bdf8; }
.btn:focus-visible, .chip:focus-visible, .close:focus-visible, a.t:focus-visible, button.ch:focus-visible, .bd-name:focus-visible { outline: 2px solid #38bdf8; outline-offset: 2px; }
.empty, .more { color: #94a3b8; text-align: center; padding: 24px 0; }
`;
  var host = null;
  var searchTimer = null;
  var onDocKey = (e) => {
    if (e.key === "Escape" && isHistoryPanelOpen()) {
      e.stopPropagation();
      closeHistoryPanel();
    }
  };
  var isHistoryPanelOpen = () => !!host?.isConnected;
  function closeHistoryPanel() {
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    host?.remove();
    host = null;
    document.removeEventListener("keydown", onDocKey, true);
  }
  async function toggleHistoryPanel(store, actions) {
    if (isHistoryPanelOpen()) {
      closeHistoryPanel();
      return;
    }
    const myHost = el("div", { id: "gatkam-history-panel" });
    host = myHost;
    const root = myHost.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    root.appendChild(style);
    const list = el("div", { class: "list" }, [el("div", { class: "empty", text: "Loading your history…" })]);
    const stats = el("div", { class: "stats" });
    const summaryEl = el("div", { class: "summary" });
    const breakdownBody = el("div", { class: "bd-grid" });
    const breakdownEl = el("details", { class: "breakdown" }, [
      el("summary", { text: "\uD83D\uDCCA Stats breakdown (top channels, sources & streak)" }),
      breakdownBody
    ]);
    const search = el("input", { type: "search", placeholder: "Search titles and channels" });
    const rangeSel = el("select", { "aria-label": "Date range" }, [
      el("option", { value: "all", text: "All time" }),
      el("option", { value: "today", text: "Today" }),
      el("option", { value: "7d", text: "Last 7 days" }),
      el("option", { value: "30d", text: "Last 30 days" }),
      el("option", { value: "90d", text: "Last 90 days" })
    ]);
    const sortSel = el("select", { "aria-label": "Sort order" }, [
      el("option", { value: "newest", text: "Newest" }),
      el("option", { value: "oldest", text: "Oldest" }),
      el("option", { value: "wall", text: "Most watched" }),
      el("option", { value: "speed", text: "Highest speed" })
    ]);
    const chips = el("div", { class: "controls" });
    const panel = el("div", { class: "panel", role: "dialog", "aria-label": "Watch history", tabindex: "-1" }, [
      el("div", { class: "head" }, [
        el("div", { class: "title" }, [el("span", { text: "\uD83D\uDCDC Watch History" }), el("button", { class: "close", title: "Close (Esc)", text: "✕", onclick: closeHistoryPanel })]),
        stats,
        breakdownEl,
        el("div", { class: "controls" }, [search, rangeSel, sortSel]),
        chips,
        summaryEl
      ]),
      list,
      el("div", { class: "foot" }, [
        el("button", { class: "btn", text: "\uD83D\uDCE4 Export (JSONL)", onclick: () => actions.exportAll() }),
        el("button", { class: "btn", text: "\uD83D\uDCBE Save to disk now", onclick: () => actions.saveToDisk() }),
        el("button", { class: "btn", text: "\uD83D\uDCE5 Import Takeout", onclick: () => actions.importTakeout() })
      ])
    ]);
    const backdrop = el("div", { class: "backdrop", onclick: (e) => {
      if (e.target === backdrop)
        closeHistoryPanel();
    } }, [panel]);
    backdrop.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape")
        closeHistoryPanel();
    });
    panel.addEventListener("mousedown", (e) => {
      const t = e.target;
      if (!t.closest("input, select, button, a, summary"))
        setTimeout(() => panel.focus({ preventScroll: true }), 0);
    });
    root.appendChild(backdrop);
    document.body.appendChild(host);
    document.addEventListener("keydown", onDocKey, true);
    const [watches, videos] = await Promise.all([store.allWatches(), store.allVideos()]);
    if (host !== myHost || !myHost.isConnected)
      return;
    const byId = new Map(videos.map((v) => [v.id, v]));
    const rows = watches.map((w) => ({ w, v: byId.get(w.videoId) ?? null, day: dayKey(w.start) })).sort((a, b) => b.w.start - a.w.start);
    const now = Date.now();
    const t = historyTotals(rows, now);
    const stat = (value, label) => el("div", { class: "stat" }, [el("b", { text: value }), el("span", { text: label })]);
    stats.append(stat(formatSpan(t.today), "today"), stat(formatSpan(t.week), "last 7 days"), stat(formatSpan(t.month), "last 30 days"), stat(formatSpan(t.all), "all recorded"), stat(t.avgSpeed ? `${t.avgSpeed.toFixed(2)}×` : "—", "avg speed"), stat(t.watches.toLocaleString(), "watches"), stat(t.videos.toLocaleString(), "videos"), stat(t.channels.toLocaleString(), "channels"));
    let kind = "all";
    let range = "all";
    let sort = "newest";
    let channelFilter = null;
    let channelFilterLabel = "";
    const setChannelFilter = (key, label = "") => {
      channelFilter = key;
      channelFilterLabel = label || key || "";
      drawChips();
      redraw();
    };
    const drawBreakdown = (sourceRows) => {
      const bd = historyBreakdown(sourceRows, now, 10);
      const maxCh = Math.max(1, ...bd.topChannels.map((c) => c.wallSec || c.watches));
      const maxSrc = Math.max(1, ...bd.sources.map((s) => s.watches));
      const chBox = el("div", { class: "bd-box" }, [
        el("h4", { text: "Top channels" }),
        ...bd.topChannels.length ? bd.topChannels.map((c) => {
          const metric = c.wallSec > 0 ? c.wallSec : c.watches;
          const val = c.wallSec > 0 ? `${formatSpan(c.wallSec)}${c.avgSpeed ? ` · ${c.avgSpeed.toFixed(1)}×` : ""}` : `${c.watches} ${c.watches === 1 ? "watch" : "watches"}`;
          return el("div", { class: "bd-row" }, [
            el("button", {
              class: "bd-name",
              text: c.name,
              title: `Filter by ${c.name}`,
              onclick: () => setChannelFilter(c.key, c.name)
            }),
            el("div", { class: "bd-bar" }, [el("i", { style: { width: `${Math.max(4, metric / maxCh * 100).toFixed(0)}%` } })]),
            el("span", { class: "bd-val", text: val })
          ]);
        }) : [el("div", { class: "bd-val", text: "No channel data yet." })]
      ]);
      const srcBox = el("div", { class: "bd-box" }, [
        el("h4", { text: "Where watches came from" }),
        ...bd.sources.length ? bd.sources.slice(0, 8).map((s) => el("div", { class: "bd-row" }, [
          el("span", { class: "bd-name", text: FROM_LABELS[s.from] || s.from }),
          el("div", { class: "bd-bar" }, [el("i", { style: { width: `${Math.max(4, s.watches / maxSrc * 100).toFixed(0)}%` } })]),
          el("span", { class: "bd-val", text: `${s.watches}${s.wallSec > 0 ? ` · ${formatSpan(s.wallSec)}` : ""}` })
        ])) : [el("div", { class: "bd-val", text: "No navigation source data yet." })]
      ]);
      const kpiBox = el("div", { class: "bd-box" }, [
        el("h4", { text: "Activity" }),
        el("div", { class: "bd-kpi" }, [
          el("span", {}, ["Streak: ", el("b", { text: `${bd.streakDays} ${bd.streakDays === 1 ? "day" : "days"}` })]),
          bd.peakDay ? el("span", {}, ["Peak day: ", el("b", { text: `${bd.peakDay.day}` }), ` (${bd.peakDay.wallSec > 0 ? formatSpan(bd.peakDay.wallSec) : `${bd.peakDay.watches} watches`})`]) : null
        ])
      ]);
      breakdownBody.replaceChildren(chBox, srcBox, kpiBox);
    };
    const KINDS = [
      ["all", "All"],
      ["videos", "Videos"],
      ["shorts", "Shorts"],
      ["gatkam", "GatKam"],
      ["takeout", "Takeout"],
      ["finished", "Finished"],
      ["rewatched", "Rewatched"],
      ["looped", "Looped"]
    ];
    const drawChips = () => {
      const items = KINDS.map(([k, label]) => el("button", {
        class: `chip ${k === kind ? "on" : ""}`,
        text: label,
        onclick: () => {
          kind = k;
          drawChips();
          redraw();
        }
      }));
      if (channelFilter) {
        items.push(el("button", {
          class: "chip chan",
          text: `Channel: ${channelFilterLabel} ✕`,
          title: "Clear channel filter",
          onclick: () => setChannelFilter(null)
        }));
      }
      chips.replaceChildren(...items);
    };
    let flat = [];
    let shown = 0;
    let lastDay = "";
    const todayKey = dayKey(now);
    const yesterdayKey = dayKey(now - 86400000);
    const dayTotals = new Map;
    const rowEl = (r) => {
      const { w, v } = r;
      const href = `https://www.youtube.com/watch?v=${w.videoId}`;
      const d = new Date(w.start);
      const when = sort === "wall" || sort === "speed" ? d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const meta = [el("span", { text: when })];
      if (w.wallSec)
        meta.push(el("span", { text: `${formatSpan(w.wallSec)} watched${w.watchedSec ? ` at ${(w.watchedSec / w.wallSec).toFixed(2)}×` : ""}` }));
      if (w.from && FROM_LABELS[w.from])
        meta.push(el("span", { class: "tag", text: FROM_LABELS[w.from] }));
      if (w.page === "shorts" || v?.isShort)
        meta.push(el("span", { class: "tag", text: "Short" }));
      if (w.source === "takeout")
        meta.push(el("span", { class: "tag", text: "Takeout" }));
      if (isFinishedRow(r))
        meta.push(el("span", { class: "tag", text: "Finished" }));
      if (w.loops)
        meta.push(el("span", { class: "tag", text: `${w.loops + 1}× looped` }));
      const len = v?.lengthSec || 0;
      const played = len && w.ranges.length ? el("div", { class: "played", title: "The parts you played" }, w.ranges.map(([a, b]) => el("i", { style: { left: `${(a / len * 100).toFixed(2)}%`, width: `${Math.max(0.5, (b - a) / len * 100).toFixed(2)}%` } }))) : null;
      const chKey = rowChannelKey(r);
      const chEl = v?.channel ? el("button", {
        class: "ch",
        text: v.channel,
        title: `Filter by ${v.channel}`,
        onclick: () => setChannelFilter(chKey || v.channel, v.channel)
      }) : el("div", { class: "ch", text: "" });
      return el("div", { class: "row" }, [
        el("img", { class: "thumb", src: `https://i.ytimg.com/vi/${w.videoId}/mqdefault.jpg`, loading: "lazy", alt: "" }),
        el("div", { class: "info" }, [
          el("a", { class: "t", href, text: v?.title || w.videoId, title: v?.title || w.videoId }),
          chEl,
          el("div", { class: "meta" }, meta),
          played
        ])
      ]);
    };
    const dayLabel = (day) => day === todayKey ? "Today" : day === yesterdayKey ? "Yesterday" : new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const more = el("div", { class: "more", text: "" });
    const drawMore = () => {
      const end = Math.min(flat.length, shown + PAGE);
      const frag = document.createDocumentFragment();
      const groupByDays = sort === "newest" || sort === "oldest";
      for (let i = shown;i < end; i++) {
        const r = flat[i];
        if (groupByDays) {
          const day = r.day ?? dayKey(r.w.start);
          if (day !== lastDay) {
            lastDay = day;
            const total = dayTotals.get(day) || 0;
            frag.appendChild(el("div", { class: "day" }, [el("div", { text: dayLabel(day) }), el("span", { text: total ? `${formatSpan(total)} watched` : "" })]));
          }
        }
        frag.appendChild(rowEl(r));
      }
      shown = end;
      more.textContent = shown < flat.length ? `Showing ${shown.toLocaleString()} of ${flat.length.toLocaleString()}…` : "";
      list.insertBefore(frag, more);
    };
    const redraw = () => {
      flat = filterPanelRows(rows, { query: search.value, kind, range, channel: channelFilter, sort, now });
      const ft = historyTotals(flat, now);
      const isFiltered = !!(search.value.trim() || kind !== "all" || range !== "all" || channelFilter);
      if (isFiltered) {
        const parts = [
          `${flat.length.toLocaleString()} ${flat.length === 1 ? "watch" : "watches"}`,
          `${ft.videos.toLocaleString()} ${ft.videos === 1 ? "video" : "videos"}`
        ];
        if (ft.all > 0)
          parts.push(`${formatSpan(ft.all)} watched`);
        if (ft.avgSpeed)
          parts.push(`${ft.avgSpeed.toFixed(2)}× avg`);
        summaryEl.replaceChildren(el("span", { text: `Filtered: ${parts.join(" · ")}` }), el("button", {
          class: "chip",
          text: "Reset filters",
          onclick: () => {
            search.value = "";
            kind = "all";
            range = "all";
            channelFilter = null;
            channelFilterLabel = "";
            rangeSel.value = "all";
            drawChips();
            redraw();
          }
        }));
      } else {
        summaryEl.replaceChildren();
      }
      if (breakdownEl.open)
        drawBreakdown(flat);
      dayTotals.clear();
      if (sort === "newest" || sort === "oldest") {
        for (const g of groupByDay(flat))
          dayTotals.set(g.day, g.wallSec);
      }
      shown = 0;
      lastDay = "";
      list.replaceChildren(more);
      if (!flat.length) {
        list.replaceChildren(el("div", { class: "empty", text: rows.length ? "Nothing matches." : "No history yet: watch something, or import your Google Takeout." }));
        return;
      }
      drawMore();
      list.scrollTop = 0;
    };
    breakdownEl.addEventListener("toggle", () => {
      if (breakdownEl.open)
        drawBreakdown(flat);
    });
    rangeSel.addEventListener("change", () => {
      range = rangeSel.value;
      redraw();
    });
    sortSel.addEventListener("change", () => {
      sort = sortSel.value;
      redraw();
    });
    list.addEventListener("scroll", () => {
      if (shown < flat.length && list.scrollTop + list.clientHeight > list.scrollHeight - 600)
        drawMore();
    }, { passive: true });
    search.addEventListener("input", () => {
      if (searchTimer)
        clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        redraw();
      }, 150);
    });
    drawChips();
    redraw();
    search.focus();
  }

  // src/history/standalone.ts
  var HISTORY_URL = "http://127.0.0.1:7917/gatkam/history";
  var HEALTH_URL = "http://127.0.0.1:7917/gatkam/health";
  var MAX_BATCH_BYTES = 200 * 1024;
  function pageType() {
    const p = location.pathname;
    if (p === "/watch")
      return "watch";
    if (p.startsWith("/shorts/"))
      return "shorts";
    if (p === "/")
      return "home";
    if (p.startsWith("/feed/subscriptions"))
      return "subs";
    if (p.startsWith("/feed/history"))
      return "history";
    if (p === "/playlist")
      return "playlist";
    if (p === "/results")
      return "search";
    if (p.startsWith("/@") || p.startsWith("/channel/") || p.startsWith("/c/") || p.startsWith("/user/"))
      return "channel";
    return "other";
  }
  function urlVideoId() {
    const v = new URLSearchParams(location.search).get("v");
    if (v && /^[\w-]{11}$/.test(v))
      return v;
    return location.pathname.match(/^\/shorts\/([\w-]{11})/)?.[1] ?? null;
  }
  function playerFor(page) {
    const doc = pWindow?.document || document;
    return page === "shorts" ? doc.querySelector("ytd-reel-video-renderer[is-active] #shorts-player, #shorts-player") : doc.getElementById("movie_player");
  }
  function isActiveVideo(v, page) {
    if (page === "watch")
      return !!v.closest("#movie_player") && !v.closest("ytd-shorts");
    if (page === "shorts")
      return !!v.closest("ytd-reel-video-renderer[is-active], #shorts-player");
    return false;
  }
  function readMeta(page, vid) {
    try {
      const p = playerFor(page);
      const data = p?.getVideoData?.();
      const details = p?.getPlayerResponse?.()?.videoDetails;
      if ((data?.video_id || details?.videoId) !== vid)
        return null;
      const len = Number(details?.lengthSeconds);
      return {
        id: vid,
        title: details?.title || data?.title || null,
        channel: details?.author || data?.author || null,
        channelId: details?.channelId || null,
        lengthSec: Number.isFinite(len) && len > 0 ? len : null,
        isShort: page === "shorts",
        isLive: !!(details?.isLiveContent || data?.isLive)
      };
    } catch (_) {
      return null;
    }
  }
  function tryLock(name) {
    const locks = navigator.locks;
    if (!locks?.request)
      return Promise.resolve(() => {});
    return new Promise((resolve) => {
      locks.request(`gatkam-history-${name}`, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        return new Promise((release) => resolve(release));
      }).catch(() => resolve(null));
    });
  }
  function firstFrom() {
    try {
      if (!document.referrer)
        return "direct";
      return /(^|\.)youtube\.com$/.test(new URL(document.referrer).hostname) ? "youtube" : "external";
    } catch (_) {
      return "direct";
    }
  }

  class HistoryCapture {
    store;
    tracker = null;
    release = null;
    vid = null;
    navVid = null;
    page = "other";
    prevPage = null;
    prevEnded = false;
    navToken = 0;
    metaDone = false;
    checkAt = 0;
    wrongVideo = false;
    lengthSec = null;
    syncRun = null;
    syncBlockedUntil = 0;
    constructor(store) {
      this.store = store;
    }
    async navigate() {
      const page = pageType();
      const vid = page === "watch" || page === "shorts" ? urlVideoId() : null;
      if (!vid && this.navVid === null && !this.tracker) {
        this.page = page;
        this.prevPage = page;
        return;
      }
      if (vid && vid === this.navVid) {
        this.page = page;
        return;
      }
      this.navVid = vid;
      const token = ++this.navToken;
      const still = () => token === this.navToken;
      await this.closeCurrent();
      if (!still())
        return;
      if (!vid) {
        this.page = page;
        this.prevPage = page;
        return;
      }
      const now = Date.now();
      const prev = await this.store.lastWatchFor(vid);
      if (!still())
        return;
      let w = null;
      let release = null;
      if (prev && shouldContinue(prev, now)) {
        release = await tryLock(prev.watchId);
        const fresh = release ? await this.store.lastWatchFor(vid) : null;
        if (fresh && fresh.watchId === prev.watchId && shouldContinue(fresh, now)) {
          w = { ...fresh, ranges: fresh.ranges.map((r) => [r[0], r[1]]) };
        } else if (release) {
          release();
          release = null;
        }
      }
      if (!still()) {
        release?.();
        return;
      }
      if (!w) {
        const from = this.prevPage === null ? firstFrom() : this.prevPage === "watch" || this.prevPage === "shorts" ? this.prevEnded ? "autoplay" : "watch" : this.prevPage;
        w = blankWatch(vid, now, { page: page === "watch" || page === "shorts" ? page : null, from, playlistId: new URLSearchParams(location.search).get("list") });
        release = await tryLock(w.watchId);
      }
      if (!still()) {
        release?.();
        return;
      }
      this.vid = vid;
      const pageNow = pageType();
      this.page = pageNow === "watch" || pageNow === "shorts" ? pageNow : page;
      this.prevPage = page;
      this.release = release;
      this.metaDone = false;
      this.lengthSec = null;
      this.checkAt = 0;
      this.wrongVideo = false;
      this.tracker = new WatchTracker(this.store, w, now);
      await this.tracker.flush(now);
      await this.updateMeta();
    }
    async updateMeta() {
      if (this.metaDone || !this.vid)
        return;
      const seen = readMeta(this.page, this.vid);
      if (!seen?.title)
        return;
      if (this.tracker?.w.page === "shorts")
        seen.isShort = true;
      this.metaDone = true;
      this.lengthSec = seen.lengthSec ?? null;
      await this.store.putVideo(mergeVideo(await this.store.getVideo(seen.id), seen, Date.now()));
    }
    async closeCurrent() {
      const t = this.tracker;
      if (!t)
        return;
      this.tracker = null;
      this.vid = null;
      t.breakSegment();
      this.prevEnded = t.w.endedAtEnd;
      try {
        await t.flush(Date.now());
      } catch (_) {}
      this.release?.();
      this.release = null;
      this.syncToDisk();
    }
    onTimeUpdate(v) {
      const t = this.tracker;
      if (!t || !isActiveVideo(v, this.page))
        return;
      const start = performance.now();
      if (start - this.checkAt > 1000) {
        this.checkAt = start;
        const p = playerFor(this.page);
        let current = null;
        try {
          current = p?.getVideoData?.()?.video_id || null;
        } catch (_) {}
        this.wrongVideo = !!p?.classList?.contains("ad-showing") || current !== null && current !== this.vid;
        if (!this.metaDone)
          this.updateMeta();
      }
      if (this.wrongVideo) {
        t.breakSegment();
      } else {
        t.sample(v.currentTime || 0, v.playbackRate || 1, document.visibilityState === "visible", start, this.lengthSec);
        t.flushIfDue(Date.now());
      }
      t.addOverhead(performance.now() - start);
    }
    onSeeking(v) {
      if (this.tracker && isActiveVideo(v, this.page))
        this.tracker.seek(v.currentTime || 0, this.lengthSec);
    }
    onPlay(v) {
      if (this.tracker && isActiveVideo(v, this.page))
        this.tracker.resume(performance.now());
    }
    onEnded(v) {
      if (this.tracker && isActiveVideo(v, this.page))
        this.tracker.ended();
    }
    onHide() {
      if (this.tracker)
        this.tracker.flush(Date.now());
    }
    syncToDisk(manual = false) {
      if (this.syncRun)
        return this.syncRun;
      if (typeof GM_xmlhttpRequest !== "function")
        return Promise.resolve({ sent: 0, ok: false });
      if (!manual && Date.now() < this.syncBlockedUntil)
        return Promise.resolve({ sent: 0, ok: false });
      this.syncRun = this.runSync().then((r) => {
        if (!r.ok)
          this.syncBlockedUntil = Date.now() + 5 * 60000;
        return r;
      }).finally(() => {
        this.syncRun = null;
      });
      return this.syncRun;
    }
    async runSync() {
      let sent = 0;
      try {
        if (!await loggerUp())
          return { sent: 0, ok: false };
        const active = this.tracker?.w.watchId;
        const pending = (await this.store.pending(20000)).filter((w) => w.watchId !== active);
        if (!pending.length)
          return { sent: 0, ok: true };
        const videos = new Map;
        const lines = [];
        for (const w of pending) {
          if (!videos.has(w.videoId))
            videos.set(w.videoId, await this.store.getVideo(w.videoId));
          lines.push({ line: JSON.stringify(toLine(w, videos.get(w.videoId) ?? null)), w });
        }
        const encoder = new TextEncoder;
        for (const batch of batchBySize(lines, (x) => encoder.encode(x.line).length + 1, MAX_BATCH_BYTES)) {
          if (!await postLines(batch.map((x) => x.line)))
            return { sent, ok: false };
          await this.store.markSynced(batch.map((x) => ({ watchId: x.w.watchId, updatedAt: x.w.updatedAt })));
          sent += batch.length;
        }
        return { sent, ok: true };
      } catch (_) {
        return { sent, ok: false };
      }
    }
  }
  function loggerUp() {
    return new Promise((resolve) => {
      try {
        GM_xmlhttpRequest({
          method: "GET",
          url: HEALTH_URL,
          timeout: 2000,
          onload: (r) => resolve(r.status === 200),
          onerror: () => resolve(false),
          ontimeout: () => resolve(false)
        });
      } catch (_) {
        resolve(false);
      }
    });
  }
  function postLines(lines) {
    return new Promise((resolve) => {
      try {
        GM_xmlhttpRequest({
          method: "POST",
          url: HISTORY_URL,
          headers: { "Content-Type": "application/json", "X-GatKam": "1" },
          data: `[${lines.join(",")}]`,
          timeout: 5000,
          onload: (r) => resolve(r.status === 200),
          onerror: () => resolve(false),
          ontimeout: () => resolve(false)
        });
      } catch (_) {
        resolve(false);
      }
    });
  }
  async function importTakeout(store, data) {
    const parsed = parseTakeout(data);
    const captured = new Map;
    for (const w of await store.allWatches()) {
      if (w.source !== "gatkam")
        continue;
      const list = captured.get(w.videoId) || [];
      list.push(w.start);
      captured.set(w.videoId, list);
    }
    const known = new Set((await store.allVideos()).map((v) => v.id));
    const keep = parsed.filter(({ watch }) => !(captured.get(watch.videoId) || []).some((s) => Math.abs(s - watch.start) < TAKEOUT_NEAR_MS));
    for (let i = 0;i < keep.length; i += 1000) {
      const chunk = keep.slice(i, i + 1000);
      const videos = [];
      for (const { video } of chunk) {
        if (known.has(video.id))
          continue;
        known.add(video.id);
        videos.push(video);
      }
      await store.putMany(chunk.map((x) => x.watch), videos);
    }
    return { added: keep.length, skipped: parsed.length - keep.length };
  }
  async function exportLines(store) {
    const videos = new Map((await store.allVideos()).map((v) => [v.id, v]));
    return (await store.allWatches()).map((w) => JSON.stringify(toLine(w, videos.get(w.videoId) ?? null))).join(`
`) + `
`;
  }
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/x-ndjson" }));
    const a = el("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }
  function pickFile(onText) {
    const input = el("input", {
      type: "file",
      accept: ".json",
      style: { display: "none" },
      onchange: (e) => {
        const file = e.target?.files?.[0];
        if (!file)
          return;
        const reader = new FileReader;
        reader.onload = () => onText(String(reader.result || ""));
        reader.readAsText(file);
      }
    });
    document.body.appendChild(input);
    input.click();
    setTimeout(() => input.remove(), 60000);
  }
  function isTypingTarget(e) {
    const raw = e.composedPath?.()[0] || e.target;
    if (!raw)
      return false;
    const t = raw.nodeType === 1 ? raw : raw.parentElement;
    if (!t || !t.tagName)
      return false;
    const tag = t.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || !!t.isContentEditable)
      return true;
    return !!t.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], #search-form');
  }
  function registerMenu(cap) {
    const actions = {
      exportAll: async () => download(`gatkam-history-${new Date().toISOString().slice(0, 10)}.jsonl`, await exportLines(cap.store)),
      saveToDisk: async () => {
        const r = await cap.syncToDisk(true);
        alert(r.ok ? `Saved ${r.sent} watches to D:\\Workspace\\gatkam\\history` : `Couldn't reach the Lag Logger (saved ${r.sent}). Start it from SOL HUD, then try again.`);
      },
      importTakeout: () => pickFile(async (text) => {
        try {
          const r = await importTakeout(cap.store, JSON.parse(text));
          alert(`Imported ${r.added} watches from Takeout (${r.skipped} were already recorded by this script).`);
          if (isHistoryPanelOpen()) {
            closeHistoryPanel();
            toggleHistoryPanel(cap.store, actions);
          }
        } catch (_) {
          alert("That file isn't Takeout's watch-history.json. In Takeout, set the history format to JSON.");
        }
      })
    };
    const open = async () => {
      if (!isHistoryPanelOpen())
        await cap.tracker?.flush(Date.now());
      toggleHistoryPanel(cap.store, actions);
    };
    document.addEventListener("keydown", (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== "KeyH" || isTypingTarget(e))
        return;
      if (document.querySelector(".gatkam-key-btn.listening"))
        return;
      e.preventDefault();
      open();
    }, true);
    if (typeof GM_registerMenuCommand !== "function")
      return;
    GM_registerMenuCommand("\uD83D\uDCDC History: open (Alt+H)", open);
    GM_registerMenuCommand("\uD83D\uDCCA History: stats", async () => {
      const c = await cap.store.count();
      alert(`GatKam Watch History

${c.watches} watches of ${c.videos} videos
${c.pending} not saved to disk yet (start the Lag Logger, then "Save to disk now")`);
    });
    GM_registerMenuCommand("\uD83D\uDCBE History: save to disk now", actions.saveToDisk);
    GM_registerMenuCommand("\uD83D\uDCE4 History: export everything (JSONL)", actions.exportAll);
    GM_registerMenuCommand("\uD83D\uDCE5 History: import Google Takeout (watch-history.json)", actions.importTakeout);
    GM_registerMenuCommand("\uD83D\uDD12 History: ask the browser to keep it", async () => {
      const ok = await navigator.storage?.persist?.();
      alert(ok ? "The browser will keep this history even when the disk runs low." : "The browser didn't agree (it decides by itself). The disk copy is the backup.");
    });
  }
  async function startHistory() {
    if (location.hostname !== "www.youtube.com")
      return;
    const cap = new HistoryCapture(await openHistoryDB());
    pWindow.__gatkamHistory = { v: HISTORY_V, capture: cap };
    const media = (fn) => (e) => {
      if (e.target instanceof HTMLVideoElement)
        fn(e.target);
    };
    document.addEventListener("timeupdate", media((v) => cap.onTimeUpdate(v)), true);
    document.addEventListener("seeking", media((v) => cap.onSeeking(v)), true);
    document.addEventListener("play", media((v) => cap.onPlay(v)), true);
    document.addEventListener("ended", media((v) => cap.onEnded(v)), true);
    document.addEventListener("loadstart", () => {
      cap.navigate();
    }, true);
    window.addEventListener("yt-navigate-finish", () => {
      cap.navigate();
    }, { passive: true });
    window.addEventListener("popstate", () => {
      cap.navigate();
    }, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden")
        cap.onHide();
    });
    window.addEventListener("pagehide", () => cap.onHide());
    registerMenu(cap);
    await cap.navigate();
    cap.syncToDisk();
  }
  if (typeof GM_registerMenuCommand === "function" && typeof window !== "undefined") {
    startHistory().catch((e) => console.warn("[GatKam History] not started:", e));
  }
})();
