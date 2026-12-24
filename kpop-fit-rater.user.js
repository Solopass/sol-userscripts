// ==UserScript==
// @name         K-Pop Fit Rater
// @namespace    kpop-fit-rater
// @version      2.7.2
// @description  Local-first K-pop outfit rater for YouTube watch and live pages: capture portraits, crop, rate, annotate, and export summary cards.
// @updateURL    https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/kpop-fit-rater.user.js
// @downloadURL  https://raw.githubusercontent.com/Solopass/sol-userscripts/dev/kpop-fit-rater.user.js
// @match        https://www.youtube.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// ==/UserScript==

(function () {
  'use strict';

  /* __KFR_CORE_START__ */
  // =========================================================================
  // 1. Config & Seed Data (Pure)
  // =========================================================================
  const SCRIPT_VERSION = '2.7.2'; // Shown in the panel; keep in step with @version
  const SCHEMA_VERSION = 1;
  const DB_NAME = 'kpop-fit-rater';
  const DB_VERSION = 1;
  const STORE_SESSIONS = 'sessions';
  const STORE_FRAMES = 'frames';
  const STORE_THUMBS = 'thumbnails';

  const GM_KEY_SETTINGS = 'kfr_settings_v1';
  const GM_KEY_ROSTERS = 'kfr_rosters_v1';
  const GM_KEY_SEEDED_IDS = 'kfr_seeded_ids_v1';
  const GM_KEY_AUTO_DOWNLOADED = 'kfr_auto_downloaded_until_v1';

  // Settings with a fixed list of choices: [value, label]. The first entry is the default.
  const SETTING_OPTIONS = {
    captureFormat: [
      ['jpeg', 'JPEG, standard'],
      ['jpeg-high', 'JPEG, high quality'],
      ['png', 'PNG, lossless (large files)'],
    ],
    captureMaxWidth: [
      [1920, 'Up to 1920 px'],
      [1280, 'Up to 1280 px'],
      [2560, 'Up to 2560 px'],
      [0, 'Full video size'],
    ],
    removedKeepHours: [
      [1, '1 hour'],
      [24, '1 day'],
      [168, '1 week'],
      [720, '30 days'],
    ],
    autoDownload: [
      ['off', 'Off'],
      ['1', 'After every capture'],
      ['10', 'Every 10 captures'],
      ['25', 'Every 25 captures'],
      ['50', 'Every 50 captures'],
      ['15m', 'Every 15 minutes'],
      ['30m', 'Every 30 minutes'],
      ['60m', 'Every hour'],
    ],
    zipFolders: [
      ['none', 'One folder'],
      ['video', 'A folder per video'],
      ['group', 'A folder per group'],
      ['member', 'A folder per member'],
    ],
    folderPictures: [
      ['files', 'Separate pictures'],
      ['zip', 'One ZIP file'],
    ],
    fileNames: [
      ['date', 'Date, group, song, member'],
      ['member', 'Member, group, song, date'],
      ['group', 'Group, member, song, date'],
    ],
    dateSource: [
      ['title', 'Video title, then upload date'],
      ['upload', 'Upload date only'],
      ['title-only', 'Video title only'],
    ],
    openAs: [
      ['last', 'The way I last used it'],
      ['panel', 'Panel on the YouTube page'],
      ['window', 'Separate window'],
    ],
    popoutPosition: [
      ['remember', 'Where I last put it'],
      ['youtube', 'Always on the YouTube monitor'],
    ],
    panelWidth: [
      [380, 'Normal'],
      [460, 'Wide'],
      [560, 'Extra wide'],
    ],
    textSize: [
      [1, 'Normal'],
      [1.15, 'Large'],
      [1.3, 'Extra large'],
    ],
    burstCount: [
      [5, '5 frames'],
      [3, '3 frames'],
      [9, '9 frames'],
    ],
    burstSpacing: [
      [200, '0.2 seconds apart'],
      [100, '0.1 seconds apart'],
      [500, 'Half a second apart'],
    ],
    frameStepFps: [
      [30, '1/30 second (most videos)'],
      [60, '1/60 second (60 fps videos)'],
    ],
    cardTheme: [
      ['violet', 'Violet'],
      ['rose', 'Rose'],
      ['sky', 'Sky'],
      ['mint', 'Mint'],
      ['gold', 'Gold'],
      ['light', 'Light'],
      ['custom', 'Custom'],
    ],
    cardColumns: [
      [0, 'Automatic'],
      [1, '1 column'],
      [2, '2 columns'],
      [3, '3 columns'],
      [4, '4 columns'],
      [5, '5 columns'],
    ],
    logLevel: [
      ['all', 'Everything'],
      ['problems', 'Only problems'],
    ],
  };

  const MAX_MEMBERS = 16;
  const MAX_THUMB_WIDTH = 320;
  const THUMB_QUALITY = 0.8;
  const LOW_LUMA_THRESHOLD = 8;
  const SAVE_DEBOUNCE_MS = 500;
  const NAV_RETRY_INTERVAL_MS = 250;
  const NAV_RETRY_MAX_MS = 3000;

  const DEFAULT_TAGS = [
    'Best fit',
    'Cute fit',
    'Cool fit',
    'Elegant',
    'Sporty',
    'Y2K',
    'Unique',
    'Colors',
    'Accessories',
    'Hair carries',
    'Makeup',
    'Styling',
    'Stage presence',
    'Needs work',
  ];
  // Presets that were renamed. Saved sessions and captures switch to the new name.
  const RENAMED_TAGS = { Outfit: 'Cute fit' };
  const MAX_PRESET_TAGS = 40;
  const MAX_TAG_LENGTH = 40;

  // Lowest score for each tier. Anything under C is D.
  const DEFAULT_TIER_CUTS = { S: 9, A: 8, B: 7, C: 6 };
  let tierCuts = DEFAULT_TIER_CUTS;

  // Card colors. `accent` marks the average and A tier.
  const CARD_THEMES = {
    violet: { bg: ['#0f0f14', '#15151d', '#0d0d12'], text: '#f8fafc', sub: '#a1a1aa', accent: '#8b5cf6', pill: '#241b3d', mvp: '#fbbf24', line: 'rgba(255,255,255,0.08)', empty: '#22222a' },
    rose: { bg: ['#160d12', '#22111b', '#120a0f'], text: '#fff1f5', sub: '#c4a3b0', accent: '#f43f5e', pill: '#3d1526', mvp: '#fda4af', line: 'rgba(255,255,255,0.08)', empty: '#2a1c23' },
    sky: { bg: ['#0a1018', '#0f1b2b', '#080d14'], text: '#f0f9ff', sub: '#94a9bd', accent: '#38bdf8', pill: '#0f2a43', mvp: '#7dd3fc', line: 'rgba(255,255,255,0.08)', empty: '#1a2533' },
    mint: { bg: ['#0a120f', '#0f1f19', '#08100d'], text: '#ecfdf5', sub: '#93b3a6', accent: '#34d399', pill: '#0f3226', mvp: '#6ee7b7', line: 'rgba(255,255,255,0.08)', empty: '#1a2a23' },
    gold: { bg: ['#13100a', '#1f1a0f', '#0f0d08'], text: '#fefce8', sub: '#b8ad8c', accent: '#d4a017', pill: '#3a2f0e', mvp: '#fcd34d', line: 'rgba(255,255,255,0.08)', empty: '#28231a' },
    light: { bg: ['#ffffff', '#f4f2fa', '#ebe8f5'], text: '#18181b', sub: '#52525b', accent: '#7c3aed', pill: '#ede9fe', mvp: '#b45309', line: 'rgba(0,0,0,0.1)', empty: '#d4d4d8', isLight: true },
  };

  // What a saved setup remembers: how pictures are taken and how the card looks
  const SETUP_KEYS = ['captureFormat', 'captureMaxWidth', 'burstCount', 'burstSpacing', 'cardAspect', 'cardTheme', 'cardColumns', 'showAverage', 'showMvp', 'showScores', 'showNotesOnCard', 'includeMissing'];
  const BUILT_IN_SETUPS = [
    { name: 'Quick', values: { captureFormat: 'jpeg', captureMaxWidth: 1280, burstCount: 3, burstSpacing: 200 } },
    { name: 'Full quality', values: { captureFormat: 'png', captureMaxWidth: 0, burstCount: 9, burstSpacing: 100 } },
  ];
  const MAX_SETUPS = 12;

  const CARD_PRESETS = {
    '4:5': {
      id: '4:5',
      width: 1080,
      height: 1350,
      margin: 24,
      gap: 16,
      headerH: 160,
      footerH: 60,
    },
    '1:1': {
      id: '1:1',
      width: 1080,
      height: 1080,
      margin: 24,
      gap: 16,
      headerH: 120,
      footerH: 60,
    },
  };

  const FONT_STACK =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif';

  const DEFAULT_SETTINGS = {
    schemaVersion: SCHEMA_VERSION,
    cardAspect: '4:5',
    ratingMode: 'score', // 'score' | 'tier'
    includeMissing: true,
    showNotesOnCard: true,
    handle: '',
    cardFooter: '',
    cardEraBadge: '',
    maxSessions: 10,
    maxStaging: 48,
    keepAllCaptures: false,
    burstForMembers: false,
    ...Object.fromEntries(Object.entries(SETTING_OPTIONS).map(([key, opts]) => [key, opts[0][0]])),
    zipDetails: true,
    videoMessages: true,
    showAverage: true,
    showMvp: true,
    showScores: true,
    showRankStrip: false,
    cardAccentFrame: 'none',
    cardWatermark: false,
    showVideoUrlOnCard: false,
    cardLayout: 'grid',
    customThemeBg: '#0f0f14',
    customThemeAccent: '#8b5cf6',
    startWithRoster: true,
    tierCuts: null, // null = DEFAULT_TIER_CUTS
    setups: [], // Saved by name: [{ name, values }]
    tags: null, // null = DEFAULT_TAGS
    poppedOut: false,
    popoutPlace: null, // { w, h } plus { x, y } once the person has moved the window
    hotkeys: {
      toggleDrawer: { code: 'KeyF', alt: true, shift: true, ctrl: false, enabled: true },
      captureStaging: { code: 'Backquote', alt: false, shift: false, ctrl: false, enabled: true },
      burst: { code: 'Backslash', alt: false, shift: false, ctrl: false, enabled: true },
      stepBack: { code: 'BracketLeft', alt: false, shift: false, ctrl: false, enabled: true },
      stepForward: { code: 'BracketRight', alt: false, shift: false, ctrl: false, enabled: true },
      rate: { code: 'KeyR', alt: true, shift: true, ctrl: false, enabled: true },
      captureSlotsEnabled: true, // Shift+Digit1..9 by default
      slotModifiers: { alt: false, shift: true, ctrl: false },
    },
  };

  const DEFAULT_ROSTERS = [
    {
      id: 'aespa',
      name: 'aespa',
      aliases: ['aespa', '에스파'],
      members: [
        { id: 'm1', name: 'Karina' },
        { id: 'm2', name: 'Giselle' },
        { id: 'm3', name: 'Winter' },
        { id: 'm4', name: 'Ningning' },
      ],
    },
    {
      id: 'le-sserafim',
      name: 'LE SSERAFIM',
      aliases: ['le sserafim', 'lesserafim', '르세라핌', 'lsf'],
      members: [
        { id: 'm1', name: 'Sakura' },
        { id: 'm2', name: 'Chaewon' },
        { id: 'm3', name: 'Yunjin' },
        { id: 'm4', name: 'Kazuha' },
        { id: 'm5', name: 'Eunchae' },
      ],
    },
    {
      id: 'illit',
      name: 'ILLIT',
      aliases: ['illit', '아일릿'],
      members: [
        { id: 'm1', name: 'Yunah' },
        { id: 'm2', name: 'Minju' },
        { id: 'm3', name: 'Moka' },
        { id: 'm4', name: 'Wonhee' },
        { id: 'm5', name: 'Iroha' },
      ],
    },
    {
      id: 'babymonster',
      name: 'BABYMONSTER',
      aliases: ['babymonster', 'baby monster', 'baemon', '베이비몬스터'],
      members: [
        { id: 'm1', name: 'Ruka' },
        { id: 'm2', name: 'Pharita' },
        { id: 'm3', name: 'Asa' },
        { id: 'm4', name: 'Ahyeon' },
        { id: 'm5', name: 'Rami' },
        { id: 'm6', name: 'Rora' },
        { id: 'm7', name: 'Chiquita' },
      ],
    },
    {
      id: 'meovv',
      name: 'MEOVV',
      aliases: ['meovv', '미야오'],
      members: [
        { id: 'm1', name: 'Sooin' },
        { id: 'm2', name: 'Gawon' },
        { id: 'm3', name: 'Anna' },
        { id: 'm4', name: 'Narin' },
        { id: 'm5', name: 'Ella' },
      ],
    },
    {
      id: 'kiiikiii',
      name: 'KiiiKiii',
      aliases: ['kiiikiii', '키키'],
      members: [
        { id: 'm1', name: 'Jiyu' },
        { id: 'm2', name: 'Leesol' },
        { id: 'm3', name: 'Sui' },
        { id: 'm4', name: 'Haum' },
        { id: 'm5', name: 'Kya' },
      ],
    },
    {
      id: 'ive',
      name: 'IVE',
      aliases: ['ive', '아이브'],
      members: [
        { id: 'm1', name: 'Yujin' },
        { id: 'm2', name: 'Gaeul' },
        { id: 'm3', name: 'Rei' },
        { id: 'm4', name: 'Wonyoung' },
        { id: 'm5', name: 'Liz' },
        { id: 'm6', name: 'Leeseo' },
      ],
    },
    {
      id: 'newjeans',
      name: 'NewJeans',
      aliases: ['newjeans', 'new jeans', 'njz', '뉴진스', '엔제이지'],
      members: [
        { id: 'm1', name: 'Minji' },
        { id: 'm2', name: 'Hanni' },
        { id: 'm3', name: 'Haerin' },
        { id: 'm4', name: 'Hyein' },
      ],
    },
    {
      id: 'nmixx',
      name: 'NMIXX',
      aliases: ['nmixx', '엔믹스'],
      members: [
        { id: 'm1', name: 'Lily' },
        { id: 'm2', name: 'Haewon' },
        { id: 'm3', name: 'Sullyoon' },
        { id: 'm4', name: 'Bae' },
        { id: 'm5', name: 'Jiwoo' },
        { id: 'm6', name: 'Kyujin' },
      ],
    },
    {
      id: 'izna',
      name: 'izna',
      aliases: ['izna', '이즈나'],
      members: [
        { id: 'm1', name: 'Mai' },
        { id: 'm2', name: 'Jeemin' },
        { id: 'm3', name: 'Koko' },
        { id: 'm4', name: 'Sarang' },
        { id: 'm5', name: 'Jungeun' },
        { id: 'm6', name: 'Saebi' },
      ],
    },
    {
      id: 'twice',
      name: 'TWICE',
      aliases: ['twice', '트와이스'],
      members: [
        { id: 'm1', name: 'Nayeon' },
        { id: 'm2', name: 'Jeongyeon' },
        { id: 'm3', name: 'Momo' },
        { id: 'm4', name: 'Sana' },
        { id: 'm5', name: 'Jihyo' },
        { id: 'm6', name: 'Mina' },
        { id: 'm7', name: 'Dahyun' },
        { id: 'm8', name: 'Chaeyoung' },
        { id: 'm9', name: 'Tzuyu' },
      ],
    },
    {
      id: 'itzy',
      name: 'ITZY',
      aliases: ['itzy'],
      members: [
        { id: 'm1', name: 'Yeji' },
        { id: 'm2', name: 'Lia' },
        { id: 'm3', name: 'Ryujin' },
        { id: 'm4', name: 'Chaeryeong' },
        { id: 'm5', name: 'Yuna' },
      ],
    },
    {
      id: 'red-velvet',
      name: 'Red Velvet',
      aliases: ['red velvet', '레드벨벳'],
      members: [
        { id: 'm1', name: 'Irene' },
        { id: 'm2', name: 'Seulgi' },
        { id: 'm3', name: 'Wendy' },
        { id: 'm4', name: 'Joy' },
        { id: 'm5', name: 'Yeri' },
      ],
    },
    {
      id: 'blackpink',
      name: 'BLACKPINK',
      aliases: ['blackpink', '블랙핑크'],
      members: [
        { id: 'm1', name: 'Jisoo' },
        { id: 'm2', name: 'Jennie' },
        { id: 'm3', name: 'Rosé' },
        { id: 'm4', name: 'Lisa' },
      ],
    },
    {
      id: 'i-dle',
      name: 'i-dle',
      aliases: ['i-dle', '(g)i-dle', 'gidle', '(여자)아이들', '여자아이들'],
      members: [
        { id: 'm1', name: 'Miyeon' },
        { id: 'm2', name: 'Minnie' },
        { id: 'm3', name: 'Soyeon' },
        { id: 'm4', name: 'Yuqi' },
        { id: 'm5', name: 'Shuhua' },
      ],
    },
    {
      id: 'stayc',
      name: 'STAYC',
      aliases: ['stayc', '스테이씨'],
      members: [
        { id: 'm1', name: 'Sumin' },
        { id: 'm2', name: 'Sieun' },
        { id: 'm3', name: 'Isa' },
        { id: 'm4', name: 'Seeun' },
        { id: 'm5', name: 'Yoon' },
        { id: 'm6', name: 'J' },
      ],
    },
    {
      id: 'hearts2hearts',
      name: 'Hearts2Hearts',
      aliases: ['hearts2hearts', '하츠투하츠', 'h2h'],
      members: [
        { id: 'm1', name: 'Carmen' },
        { id: 'm2', name: 'Jiwoo' },
        { id: 'm3', name: 'Yuha' },
        { id: 'm4', name: 'Stella' },
        { id: 'm5', name: 'Juun' },
        { id: 'm6', name: 'A-na' },
        { id: 'm7', name: 'Ian' },
        { id: 'm8', name: 'Ye-on' },
      ],
    },
    {
      id: 'kiss-of-life',
      name: 'KISS OF LIFE',
      aliases: ['kiss of life', '키스오브라이프', '키스 오브 라이프', 'kiof'],
      members: [
        { id: 'm1', name: 'Julie' },
        { id: 'm2', name: 'Natty' },
        { id: 'm3', name: 'Belle' },
        { id: 'm4', name: 'Haneul' },
      ],
    },
    {
      id: 'fromis-9',
      name: 'fromis_9',
      aliases: ['fromis_9', 'fromis 9', '프로미스나인'],
      members: [
        { id: 'm1', name: 'Hayoung' },
        { id: 'm2', name: 'Jiwon' },
        { id: 'm3', name: 'Chaeyoung' },
        { id: 'm4', name: 'Nagyung' },
        { id: 'm5', name: 'Jiheon' },
      ],
    },
    {
      id: 'kep1er',
      name: 'Kep1er',
      aliases: ['kep1er', '케플러'],
      members: [
        { id: 'm1', name: 'Yujin' },
        { id: 'm2', name: 'Xiaoting' },
        { id: 'm3', name: 'Chaehyun' },
        { id: 'm4', name: 'Dayeon' },
        { id: 'm5', name: 'Hikaru' },
        { id: 'm6', name: 'Bahiyyih' },
      ],
    },
    {
      id: 'viviz',
      name: 'VIVIZ',
      aliases: ['viviz', '비비지'],
      members: [
        { id: 'm1', name: 'Eunha' },
        { id: 'm2', name: 'SinB' },
        { id: 'm3', name: 'Umji' },
      ],
    },
  ];

  // Groups without a built-in roster. Knowing the name helps find the song in a title.
  const OTHER_GROUPS = [
    ["Girls' Generation", "girls' generation", 'girls generation', 'snsd', '소녀시대'],
    ['tripleS', '트리플에스'],
    ['Billlie', '빌리'],
    ['BADVILLAIN', '배드빌런'],
    ['UNIS', '유니스'],
    ['H1-KEY', '하이키'],
    ['ALLDAY PROJECT', '올데이 프로젝트'],
    ['MAMAMOO', '마마무'],
    ['OH MY GIRL', '오마이걸'],
    ['Apink', '에이핑크'],
    ['Dreamcatcher', '드림캐쳐'],
    ['Weki Meki', '위키미키'],
    ['EVERGLOW', '에버글로우'],
    ['PURPLE KISS', '퍼플키스'],
    ['Lapillus', '라필루스'],
    ['LOONA', '이달의 소녀'],
    ['GFRIEND', '여자친구'],
    ['IZ*ONE', '아이즈원'],
    ['BTS', '방탄소년단'],
    ['SEVENTEEN', '세븐틴'],
    ['Stray Kids', '스트레이 키즈', '스트레이키즈'],
    ['TOMORROW X TOGETHER', 'txt', '투모로우바이투게더'],
    ['ENHYPEN', '엔하이픈'],
    ['ATEEZ', '에이티즈'],
    ['NCT DREAM', '엔시티 드림'],
    ['NCT WISH', '엔시티 위시'],
    ['NCT 127', '엔시티 127'],
    ['RIIZE', '라이즈'],
    ['ZEROBASEONE', '제로베이스원'],
    ['BOYNEXTDOOR', '보이넥스트도어'],
    ['TWS', '투어스'],
    ['CORTIS', '코르티스'],
    ['THE BOYZ', '더보이즈'],
    ['MONSTA X', '몬스타엑스'],
    ['SHINee', '샤이니'],
    ['EXO', '엑소'],
  ].map(([name, ...aliases]) => ({ id: '', name, aliases: [name, ...aliases] }));

  // Everyday English words that only mean the group when written exactly like this
  const EXACT_CASE_ALIASES = {
    twice: 'TWICE',
    seventeen: 'SEVENTEEN',
    'kiss of life': 'KISS OF LIFE',
    'oh my girl': 'OH MY GIRL',
    'purple kiss': 'PURPLE KISS',
    'red velvet': 'Red Velvet',
    dreamcatcher: 'Dreamcatcher',
  };

  const SHOW_PATTERNS = [
    { name: 'Show! Music Core', latin: ['show! music core', 'show music core', 'music core'], hangul: ['쇼! 음악중심', '음악중심', '음중'] },
    { name: 'M Countdown', latin: ['m countdown', 'mcountdown', 'm! countdown'], hangul: ['엠카운트다운', '엠카'] },
    { name: 'Music Bank', latin: ['music bank', 'musicbank'], hangul: ['뮤직뱅크', '뮤뱅'] },
    { name: 'Inkigayo', latin: ['inkigayo'], hangul: ['인기가요'] },
    { name: 'Studio Choom', latin: ['studio choom', 'be original'], hangul: ['스튜디오 춤'] },
    { name: 'Show Champion', latin: ['show champion'], hangul: ['쇼 챔피언', '쇼챔피언', '쇼챔'] },
    { name: 'The Show', latin: ['the show'], hangul: ['더 쇼', '더쇼'] },
    { name: 'Relay Dance', latin: ['relay dance'], hangul: ['릴레이댄스', '릴레이 댄스'] },
    { name: 'Simply K-Pop', latin: ['simply k-pop'], hangul: ['심플리케이팝'] },
    { name: 'Official MV', latin: ['official mv', 'official m/v', 'official music video', 'music video', 'm/v'], hangul: ['뮤직비디오'] },
  ];

  // =========================================================================
  // 2. Pure Helpers & Math
  // =========================================================================
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeText(str) {
    if (typeof str !== 'string') return '';
    return str.normalize('NFKC').toLowerCase();
  }

  function hasLatinChars(str) {
    return /[a-z0-9]/i.test(str);
  }

  function hasHangulChars(str) {
    return /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(str);
  }

  function matchesAlias(normalizedText, rawAlias) {
    const alias = normalizeText(rawAlias).trim();
    if (!alias) return false;
    if (hasHangulChars(alias) && !hasLatinChars(alias)) {
      return normalizedText.includes(alias);
    }
    const pattern = new RegExp(`(?<![a-z0-9])${escapeRegExp(alias)}(?![a-z0-9])`, 'i');
    return pattern.test(normalizedText);
  }

  function isValidCalendarDate(year, month, day) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
    if (year < 2000 || year > 2099) return false;
    if (month < 1 || month > 12) return false;
    if (day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  }

  function formatIsoDate(year, month, day) {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function extractDateFromText(rawText) {
    const text = (typeof rawText === 'string' ? rawText : '').normalize('NFKC');
    // YYYY.MM.DD, YYYY-MM-DD, YYYY/MM/DD
    const fullRegex = /(?<!\d)(20\d{2})[./-](\d{1,2})[./-](\d{1,2})(?!\d)/g;
    let m;
    while ((m = fullRegex.exec(text)) !== null) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        return { value: formatIsoDate(y, mo, d), confidence: 'high', raw: m[0] };
      }
    }
    // YYYYMMDD
    const longRegex = /(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g;
    while ((m = longRegex.exec(text)) !== null) {
      const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (isValidCalendarDate(y, mo, d)) {
        return { value: formatIsoDate(y, mo, d), confidence: 'high', raw: m[0] };
      }
    }
    // YYMMDD (6 digits not surrounded by digits)
    const compactRegex = /(?<!\d)(\d{2})(\d{2})(\d{2})(?!\d)/g;
    while ((m = compactRegex.exec(text)) !== null) {
      const yy = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      const y = 2000 + yy;
      if (isValidCalendarDate(y, mo, d)) {
        return { value: formatIsoDate(y, mo, d), confidence: 'high', raw: m[0] };
      }
    }
    return { value: '', confidence: 'none', raw: '' };
  }

  // =========================================================================
  // 3. Parser (Pure)
  // =========================================================================
  function parseShow(rawTitle, rawChannel) {
    const normTitle = normalizeText(rawTitle);
    const normChannel = normalizeText(rawChannel);
    for (const show of SHOW_PATTERNS) {
      const allAliases = show.latin.concat(show.hangul);
      for (const alias of allAliases) {
        if (matchesAlias(normTitle, alias)) {
          return { value: show.name, confidence: 'high' };
        }
      }
    }
    for (const show of SHOW_PATTERNS) {
      const allAliases = show.latin.concat(show.hangul);
      for (const alias of allAliases) {
        if (matchesAlias(normChannel, alias)) {
          return { value: show.name, confidence: 'medium' };
        }
      }
    }
    // Standalone MV fallback (word boundary so "mve" doesn't match)
    if (/(?<![a-z0-9])mv(?![a-z0-9])/i.test(normTitle)) {
      return { value: 'Official MV', confidence: 'medium' };
    }
    return { value: '', confidence: 'none' };
  }

  // Position of a group's alias in the text, or -1
  function findAlias(rawText, rawAlias) {
    const alias = normalizeText(rawAlias).trim();
    if (!alias) return -1;
    const exact = Object.hasOwn(EXACT_CASE_ALIASES, alias) ? EXACT_CASE_ALIASES[alias] : '';
    const text = (typeof rawText === 'string' ? rawText : '').normalize('NFKC');
    if (exact) return text.search(new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(exact)}(?![A-Za-z0-9])`));
    const lower = text.toLowerCase();
    if (hasHangulChars(alias) && !hasLatinChars(alias)) return lower.indexOf(alias);
    return lower.search(new RegExp(`(?<![a-z0-9])${escapeRegExp(alias)}(?![a-z0-9])`));
  }

  function groupAliases(group) {
    return Array.isArray(group.aliases) && group.aliases.length > 0 ? group.aliases : [group.name];
  }

  // The group named first wins, so a cover isn't credited to the original artist.
  // Rosters come before OTHER_GROUPS, and only they give an id.
  function parseGroup(rawTitle, rawChannel, rosters) {
    const list = (Array.isArray(rosters) ? rosters : DEFAULT_ROSTERS).concat(OTHER_GROUPS);
    for (const [text, confidence] of [[rawTitle, 'high'], [rawChannel, 'medium']]) {
      let best = null;
      for (const group of list) {
        for (const alias of groupAliases(group)) {
          const at = findAlias(text, alias);
          if (at < 0) continue;
          if (!best || at < best.at || (at === best.at && alias.length > best.len)) best = { group, at, len: alias.length };
        }
      }
      if (best) {
        const { id, name } = best.group;
        return { id, value: name, aliases: [name, ...groupAliases(best.group)], confidence };
      }
    }
    return { id: '', value: '', aliases: [], confidence: 'none' };
  }

  function stripOuterUnbalancedParens(str) {
    let s = str;
    // Only trim unmatched leading '(' or trailing ')' so balanced titles like "Cherish (My Love)" stay intact
    const count = (ch) => {
      let n = 0;
      for (const c of s) if (c === ch) n++;
      return n;
    };
    while (s.endsWith(')') && count(')') > count('(')) s = s.slice(0, -1).trim();
    while (s.startsWith('(') && count('(') > count(')')) s = s.slice(1).trim();
    return s;
  }

  function cleanSongCandidate(str) {
    let s = str.normalize('NFKC').trim();
    // Remove leading/trailing separators & quotes, preserving parentheses for balanced check below
    s = s.replace(/^[\s\-–—|:[\]'‘’"“”]+|[\s\-–—|:[\]'‘’"“”]+$/g, '');
    // Strip trailing tags like Official MV, M/V, 4K, Fancam, Inkigayo, date
    // Note: JS \b does not work around Hangul, so strip Hangul suffixes separately.
    s = s.replace(/\s+\b(official\s*m\/?v|official\s*music\s*video|m\/?v|mv|4k|8k|hd|fancam|(?:(?:comeback|special|encore|debut)\s+)?stage|performance|live|full\s*cam)\b.*$/i, '');
    s = s.replace(/(?:^|\s)(직캠|페이스캠)(?:\s|$).*$/i, '');
    s = s.replace(/\s*\|\s*.*$/, '');
    s = s.replace(/\s*\(@[^)]+\)\s*$/, '');
    s = s.replace(/^[\s\-–—|:[\]'‘’"“”]+|[\s\-–—|:[\]'‘’"“”]+$/g, '');
    s = stripOuterUnbalancedParens(s);
    // Strip wrapping empty or leftover outer parens around nothing, then re-trim separators
    s = s.replace(/\(\s*\)$/g, '').trim();
    s = s.replace(/^[\s\-–—|:[\]'‘’"“”]+|[\s\-–—|:[\]'‘’"“”]+$/g, '');
    return s.trim();
  }

  function extractQuotedSongCandidates(text) {
    const out = [];
    // Paired quote patterns: avoid opening a single-quote match on an apostrophe inside a word (e.g. "aespa's")
    const patterns = [
      /(?<![a-z0-9])'([^']{2,48})'(?![a-z0-9])/gi,
      /"([^"]{2,48})"/g,
      /‘([^’]{2,48})’/g,
      /“([^”]{2,48})”/g,
      /「([^」]{2,48})」/g,
      /『([^』]{2,48})』/g,
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(text)) !== null) {
        out.push({ value: m[1], index: m.index });
      }
    }
    out.sort((a, b) => a.index - b.index);
    return out.map((x) => x.value);
  }

  // Words that describe the video. A phrase made only of these isn't a song.
  const LABEL_WORDS = /^(?:official|full|special|comeback|hot|debut|encore|relay|solo|live|performance|dance|lyrics?|music|stage|practice|video|ver\.?|version|clip|cam|focused|unfiltered|mirrored|choreography)$/i;
  const SURE_LABEL_WORDS = /^(?:m\/?v|fancam|teaser|trailer|visualizer|showcase|vlog|diy|tutorial|unboxing|reaction|podcast|interview|4k|8k|u?hd|\d+p|\d+fps|ep\.?\d*|최초|공개|컴백|데뷔|스페셜|스테이지|무대|직캠|페이스캠|풀캠|세로|방송|1위|앵콜|교차편집)$/i;

  // One ordinary word such as "Encore" or "Debut" may be a real song, so it needs company
  function isLabel(text) {
    const words = text.split(/[\s·:!#,.]+/).filter(Boolean);
    if (words.length === 0) return true;
    if (/^(?:kbs|mbc|sbs|mnet|jtbc|arirang)(?:\s|$)/i.test(text) && words.length <= 5) return true;
    const sure = words.some((w) => SURE_LABEL_WORDS.test(w));
    return (sure || words.length > 1) && words.every((w) => SURE_LABEL_WORDS.test(w) || LABEL_WORDS.test(w) || /^\d+$/.test(w));
  }

  function hasShow(text) {
    const norm = normalizeText(text);
    return SHOW_PATTERNS.some((sp) => sp.latin.concat(sp.hangul).some((alias) => matchesAlias(norm, alias)));
  }

  function parseSong(rawTitle, groupMatch, dateMatch, rawChannel) {
    const none = { value: '', confidence: 'none' };
    if (!rawTitle || typeof rawTitle !== 'string') return none;
    const hasGroup = (text) => groupMatch.aliases.some((alias) => findAlias(text, alias) >= 0);
    const isSong = (text) => Boolean(text) && text.length <= 48 && !hasGroup(text) && !hasShow(text) && !isLabel(text);
    // Drops labels in brackets, then tidies the rest. Text naming the group comes back empty.
    const stripTrailingShow = (str) => {
      let s = str.trim();
      for (const sp of SHOW_PATTERNS) {
        for (const alias of sp.latin.concat(sp.hangul)) {
          const re = new RegExp(`\\s+(?:(?:sbs|kbs|mbc|mnet|jtbc|arirang)\\s+)?${escapeRegExp(alias)}$`, 'i');
          const next = s.replace(re, '').trim();
          if (next && next !== s) return next;
        }
      }
      return s;
    };
    const clean = (text) => {
      const bare = text.replace(/\(([^()]*)\)/g, (all, inner) => {
        const t = inner.trim();
        return isLabel(t) || hasShow(t) || hasGroup(t) || /^(?:live|official|performance|encore|relay|full\s*cam|selfie\s*cam|fan\s*cam)$/i.test(t) || /^(?:feat|ft|prod|with)\b/i.test(t) ? ' ' : all;
      });
      if (hasGroup(bare)) return '';
      return stripTrailingShow(cleanSongCandidate(bare).replace(/\s+/g, ' '));
    };

    let text = rawTitle.normalize('NFKC');
    if (dateMatch && dateMatch.raw) text = text.replace(dateMatch.raw, ' ');
    // Trailing hashtags and "@show" credits
    text = text.replace(/(?<=[^\s\-–—|:]\s+)#.*$/, '').replace(/\s\(?@(?!.*\s[-–—]\s).*$/, '');

    // Pattern 1: a quoted song title
    for (const quoted of extractQuotedSongCandidates(text)) {
      const song = clean(quoted);
      if (!isLabel(quoted.trim()) && isSong(song)) return { value: song, confidence: 'high' };
    }

    // Pattern 2: "Group - Song" or "Song - Group", between "|" separators
    const songFirst = /\[music bank\]\s*(?:\||$)/i.test(text) || /kbs world/i.test(rawChannel || '');
    const sections = text
      .replace(/【[^】]*】|《[^》]*》/g, ' ')
      .replace(/\[([^\]]*)\]/g, (all, inner) => (hasGroup(inner) && /\s[-–—]\s/.test(inner) ? ` ${inner} ` : ' '))
      .split(/\s*[|ㅣ]\s*|\sl\s/)
      .map((part) => part.split(/\s[-–—]\s/));
    const known = Boolean(groupMatch.value) && hasGroup(text);
    if (!known) {
      // Either the channel is the group's, or nobody we know is named
      const songs = (sections.find((x) => x.length > 1) || []).map(clean).filter(isSong);
      if (songs.length === 0 || (songs.length === 1 && !groupMatch.value)) return none;
      return { value: songFirst || songs.length === 1 ? songs[0] : songs[1], confidence: 'medium' };
    }
    const own = sections.find((x) => x.length > 1 && x.some(hasGroup));
    let parts = own || [];
    // "Group | Song | Show" only counts when something says this is a performance
    if (!own && (hasShow(rawTitle) || (dateMatch && dateMatch.raw))) parts = sections.flat();
    const song = parts.map(clean).find(isSong);
    return song ? { value: song, confidence: 'medium' } : none;
  }

  // YouTube gives a plain date or a timestamp. A timestamp becomes the viewer's local date.
  function uploadDateToIso(raw) {
    const text = typeof raw === 'string' ? raw : '';
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(T.+)?$/);
    if (!m) return '';
    let [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4]) {
      const at = new Date(text);
      if (Number.isNaN(at.getTime())) return '';
      [y, mo, d] = [at.getFullYear(), at.getMonth() + 1, at.getDate()];
    }
    return isValidCalendarDate(y, mo, d) ? formatIsoDate(y, mo, d) : '';
  }

  function chooseDate(parsed, uploadDate, source) {
    if (source !== 'upload' && parsed.date) return { date: parsed.date, dateConfidence: parsed.dateConfidence };
    if (source !== 'title-only' && uploadDate) return { date: uploadDate, dateConfidence: 'upload' };
    return { date: '', dateConfidence: 'none' };
  }

  // Where the separate window goes. `page` is the YouTube window and `screen` its monitor.
  function popoutRect(position, place, page, screen) {
    const w = place ? place.w : Math.min(1360, screen.w - 40);
    const h = place ? place.h : Math.min(940, screen.h - 80);
    if (position === 'remember' && place && Number.isFinite(place.x)) return { x: place.x, y: place.y, w, h };
    return {
      x: Math.round(clamp(page.x + page.w - w - 20, screen.x, Math.max(screen.x, screen.x + screen.w - w))),
      y: Math.round(screen.y + 40),
      w,
      h,
    };
  }

  // Times a burst grabs: mostly before the key press, because people react late
  function burstTimes(now, count, spacingSec, duration) {
    const last = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
    const times = [];
    for (let i = 0; i < count; i++) {
      const t = clamp(now + (i - (count - 2)) * spacingSec, 0, last);
      if (!times.includes(t)) times.push(t);
    }
    return times;
  }

  // Keys for the first 14 tags while rating. They skip S, A, B, C and D, which set tiers.
  const RATE_TAG_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'F', 'G', 'H', 'J'];

  // What one key press does while rating, or null if the key isn't used there
  function rateKeyAction(code) {
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(code);
    if (digit) return { type: 'score', value: Number(digit[1]) || 10 };
    if (code === 'Period' || code === 'NumpadDecimal') return { type: 'half' };
    if (code === 'Backspace' || code === 'Delete') return { type: 'clear' };
    if (code === 'ArrowLeft' || code === 'ArrowUp') return { type: 'move', by: -1 };
    if (code === 'ArrowRight' || code === 'ArrowDown' || code === 'Enter') return { type: 'move', by: 1 };
    if (code === 'KeyN') return { type: 'note' };
    if (code === 'Escape') return { type: 'exit' };
    const letter = /^Key([A-Z])$/.exec(code);
    if (!letter) return null;
    if ('SABCD'.includes(letter[1])) return { type: 'tier', value: letter[1] };
    const tag = RATE_TAG_KEYS.indexOf(letter[1]);
    return tag === -1 ? null : { type: 'tag', index: tag };
  }

  // 8 becomes 8.5 and back again. 10 has no half above it.
  function toggleHalf(score) {
    if (score === null || score === undefined || score >= 10) return score;
    return Number.isInteger(score) ? score + 0.5 : score - 0.5;
  }

  // Sessions matching every filter. Member, tag and score filters must all hold for one member.
  function searchSessions(sessions, query, groupNames) {
    const words = normalizeText(query.text || '').split(' ').filter(Boolean);
    const minScore = Number(query.minScore) || 0;
    const perMember = Boolean(query.member || query.tag || minScore);
    const out = [];
    for (const s of sessions) {
      if (query.group && s.groupId !== query.group) continue;
      const all = s.order.map((id) => s.members[id]).filter(Boolean);
      const meta = s.meta || {};
      const haystack = normalizeText([
        s.videoId, groupNames[s.groupId] || '', meta.song, meta.show, meta.date, meta.videoTitle,
        ...all.map((m) => `${m.name} ${m.note || ''}`),
      ].join(' '));
      if (!words.every((w) => haystack.includes(w))) continue;
      const matched = !perMember ? [] : all.filter((m) =>
        (!query.member || m.name === query.member) &&
        (!query.tag || (Array.isArray(m.tags) && m.tags.includes(query.tag))) &&
        (!minScore || (m.score !== null && m.score >= minScore)));
      if (perMember && matched.length === 0) continue;
      out.push({ session: s, matched });
    }
    return out;
  }

  function renameTags(tags) {
    return Array.isArray(tags) ? [...new Set(tags.map((t) => (Object.hasOwn(RENAMED_TAGS, t) ? RENAMED_TAGS[t] : t)))] : [];
  }

  function parseVideoTitle(rawTitle, rawChannel, rosters) {
    const title = typeof rawTitle === 'string' ? rawTitle : '';
    const channel = typeof rawChannel === 'string' ? rawChannel : '';
    const date = extractDateFromText(title);
    const show = parseShow(title, channel);
    const group = parseGroup(title, channel, rosters);
    const song = parseSong(title, group, date, channel);
    return {
      groupId: group.id,
      group: group.value,
      groupConfidence: group.confidence,
      song: song.value,
      songConfidence: song.confidence,
      show: show.value,
      showConfidence: show.confidence,
      date: date.value,
      dateConfidence: date.confidence,
    };
  }

  // =========================================================================
  // 4. Layout Solver (Pure)
  // =========================================================================
  function solveGrid(count, aspectKey, columns) {
    const preset = CARD_PRESETS[aspectKey] || CARD_PRESETS['4:5'];
    const innerW = preset.width - preset.margin * 2;
    const innerH = preset.height - preset.margin * 2 - preset.headerH - preset.footerH;
    const gap = preset.gap;

    const n = Math.max(0, Math.floor(count));
    if (n === 0) {
      return {
        preset,
        innerW,
        innerH,
        cols: 1,
        rows: 0,
        rowCounts: [],
        tileW: innerW,
        tileH: innerH,
        tileAspect: innerW / innerH,
        tiles: [],
      };
    }

    const candidates = [];
    const MIN_RATIO = 0.6;
    const MAX_RATIO = 1.0;

    const fixed = columns ? Math.min(columns, n) : 0;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const lastRowCount = n - cols * (rows - 1);
      if (fixed ? cols !== fixed : n >= 5 && lastRowCount === 1) continue;

      const cellW = (innerW - gap * (cols - 1)) / cols;
      const cellH = (innerH - gap * (rows - 1)) / rows;
      if (cellW <= 0 || cellH <= 0) continue;

      // Fit tile inside cell while clamping aspect ratio tileW/tileH to [0.6, 1.0]
      let tileW = cellW;
      let tileH = cellH;
      const cellRatio = cellW / cellH;
      if (cellRatio < MIN_RATIO) {
        tileH = cellW / MIN_RATIO;
      } else if (cellRatio > MAX_RATIO) {
        tileW = cellH * MAX_RATIO;
      }

      const emptySlots = cols * rows - n;
      candidates.push({
        cols,
        rows,
        tileW,
        tileH,
        ratio: tileW / tileH,
        area: tileW * tileH,
        emptySlots,
      });
    }

    const pool = candidates.length > 0 ? candidates : [{
      cols: n,
      rows: 1,
      tileW: (innerW - gap * (n - 1)) / n,
      tileH: innerH,
      ratio: ((innerW - gap * (n - 1)) / n) / innerH,
      area: ((innerW - gap * (n - 1)) / n) * innerH,
      emptySlots: 0,
    }];

    pool.sort((a, b) => {
      const areaDiff = b.area - a.area;
      if (Math.abs(areaDiff) > 0.5) return areaDiff;
      return a.emptySlots - b.emptySlots;
    });

    const best = pool[0];
    const rowCounts = [];
    let remaining = n;
    for (let r = 0; r < best.rows; r++) {
      const c = Math.min(best.cols, remaining);
      rowCounts.push(c);
      remaining -= c;
    }

    const gridStartY = preset.margin + preset.headerH;
    const totalGridH = best.rows * best.tileH + (best.rows - 1) * gap;
    const offsetY = gridStartY + Math.max(0, (innerH - totalGridH) / 2);

    const tiles = [];
    let idx = 0;
    for (let r = 0; r < rowCounts.length; r++) {
      const cnt = rowCounts[r];
      const rowW = cnt * best.tileW + (cnt - 1) * gap;
      const startX = preset.margin + (innerW - rowW) / 2;
      const y = offsetY + r * (best.tileH + gap);
      for (let c = 0; c < cnt; c++) {
        tiles.push({
          index: idx++,
          row: r,
          col: c,
          x: startX + c * (best.tileW + gap),
          y,
          w: best.tileW,
          h: best.tileH,
        });
      }
    }

    return {
      preset,
      innerW,
      innerH,
      cols: best.cols,
      rows: best.rows,
      rowCounts,
      tileW: best.tileW,
      tileH: best.tileH,
      tileAspect: best.ratio,
      tiles,
    };
  }

  // =========================================================================
  // 5. Crop Math (Pure — shared by Cropper & Renderer)
  // =========================================================================
  function normalizeCrop(crop) {
    const fx = crop && Number.isFinite(crop.fx) ? clamp(crop.fx, 0, 1) : 0.5;
    const fy = crop && Number.isFinite(crop.fy) ? clamp(crop.fy, 0, 1) : 0.35;
    const zoom = crop && Number.isFinite(crop.zoom) ? clamp(crop.zoom, 1, 4) : 1;
    return { fx, fy, zoom };
  }

  function sourceRect(imageW, imageH, targetAspect, rawCrop) {
    const imgW = Math.max(1, Number(imageW) || 1);
    const imgH = Math.max(1, Number(imageH) || 1);
    const aspect = Math.max(0.05, Number(targetAspect) || 1);
    const crop = normalizeCrop(rawCrop);

    const imgAspect = imgW / imgH;
    let baseW;
    let baseH;
    if (imgAspect > aspect) {
      // Image is wider than target -> fit height, crop width
      baseH = imgH;
      baseW = imgH * aspect;
    } else {
      // Image is taller than target -> fit width, crop height
      baseW = imgW;
      baseH = imgW / aspect;
    }

    const sw = Math.min(imgW, baseW / crop.zoom);
    const sh = Math.min(imgH, baseH / crop.zoom);

    const rawSx = crop.fx * imgW - sw / 2;
    const rawSy = crop.fy * imgH - sh / 2;

    const sx = clamp(rawSx, 0, imgW - sw);
    const sy = clamp(rawSy, 0, imgH - sh);

    return { sx, sy, sw, sh };
  }

  // =========================================================================
  // 6. Rating Math (Pure)
  // =========================================================================
  function normalizeScore(score) {
    if (score === null || score === undefined || score === '') return null;
    const num = Number(score);
    if (!Number.isFinite(num)) return null;
    const stepped = Math.round(num * 2) / 2;
    return clamp(stepped, 1.0, 10.0);
  }

  function scoreToTier(score) {
    const s = normalizeScore(score);
    if (s === null) return null;
    for (const t of ['S', 'A', 'B', 'C']) if (s >= tierCuts[t]) return t;
    return 'D';
  }

  // The usual score for a tier, moved inside the tier if the cutoffs were changed
  function tierToDefaultScore(tier) {
    const t = String(tier || '').toUpperCase();
    const usual = { S: 9.5, A: 8.5, B: 7.5, C: 6.5, D: 5 }[t];
    if (usual === undefined) return null;
    const low = t === 'D' ? 1 : tierCuts[t];
    const above = { A: 'S', B: 'A', C: 'B', D: 'C' }[t];
    const high = above ? tierCuts[above] - 0.5 : 10;
    return clamp(usual, low, high);
  }

  function tierBorderColor(tier) {
    if (tier === 'S') return '#f59e0b'; // gold
    if (tier === 'A') return '#8b5cf6'; // violet
    return '#475569'; // slate
  }

  function computeSessionRatings(memberList) {
    const rated = [];
    for (const m of memberList) {
      const s = normalizeScore(m.score);
      if (s !== null) {
        rated.push({ id: m.id, name: m.name, score: s });
      }
    }
    if (rated.length === 0) {
      return { ratedCount: 0, average: null, maxScore: null, mvpIds: [], mvpNames: [] };
    }
    const sum = rated.reduce((acc, item) => acc + item.score, 0);
    const average = sum / rated.length;
    const maxScore = Math.max(...rated.map((r) => r.score));
    const mvps = rated.filter((r) => r.score === maxScore);
    return {
      ratedCount: rated.length,
      average,
      maxScore,
      mvpIds: mvps.map((r) => r.id),
      mvpNames: mvps.map((r) => r.name),
    };
  }

  function formatRatingDisplay(score, mode) {
    const s = normalizeScore(score);
    if (s === null) return '—';
    if (mode === 'tier') return scoreToTier(s) || '—';
    return Number.isInteger(s) ? `${s}.0` : s.toFixed(1);
  }

  // =========================================================================
  // 7. Schema Migrations & Retention Logic (Pure)
  // =========================================================================
  function migrateSession(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const s = { ...raw };
    if (!s.schemaVersion || s.schemaVersion < 1) {
      s.schemaVersion = 1;
    }
    if (!Number.isInteger(s.revision) || s.revision < 1) s.revision = 1;
    if (!s.status) s.status = 'draft';
    s.pinned = Boolean(s.pinned);
    if (!s.meta || typeof s.meta !== 'object') {
      s.meta = { show: '', date: '', song: '', era: '', videoTitle: '', manualFields: [] };
    }
    s.meta.era = typeof s.meta.era === 'string' ? s.meta.era.trim().slice(0, 40) : '';
    if (!Array.isArray(s.meta.manualFields)) s.meta.manualFields = [];
    if (!Array.isArray(s.order)) s.order = [];
    if (!s.members || typeof s.members !== 'object') s.members = {};
    for (const m of Object.values(s.members)) {
      if (m && Array.isArray(m.tags)) m.tags = renameTags(m.tags);
    }
    if (!Array.isArray(s.staging)) s.staging = [];
    if (!s.createdAt) s.createdAt = Date.now();
    if (!s.updatedAt) s.updatedAt = s.createdAt;
    return s;
  }

  // Keeps only setup settings with a valid value
  function pickSetupValues(source) {
    const out = {};
    for (const key of SETUP_KEYS) {
      const value = source[key];
      const opts = SETTING_OPTIONS[key];
      if (opts) {
        if (opts.some(([v]) => v === value)) out[key] = value;
      } else if (key === 'cardAspect') {
        if (value === '4:5' || value === '1:1') out[key] = value;
      } else if (typeof value === 'boolean') out[key] = value;
    }
    return out;
  }

  function setupMatches(settings, values) {
    return Object.entries(values).every(([key, value]) => settings[key] === value);
  }

  // Cutoffs run from S down to C in half points, each at least half a point under the one above
  function normalizeTierCuts(raw) {
    const out = {};
    let ceiling = 10;
    const tiers = ['S', 'A', 'B', 'C'];
    tiers.forEach((t, i) => {
      const floor = 1.5 + (tiers.length - 1 - i) * 0.5;
      const num = Number(raw && raw[t]);
      const value = Number.isFinite(num) && num > 0 ? Math.round(num * 2) / 2 : DEFAULT_TIER_CUTS[t];
      out[t] = clamp(value, floor, ceiling);
      ceiling = out[t] - 0.5;
    });
    return out;
  }

  function setTierCuts(cuts) {
    tierCuts = cuts ? normalizeTierCuts(cuts) : DEFAULT_TIER_CUTS;
  }

  function migrateSettings(raw) {
    const base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (!raw || typeof raw !== 'object') return base;
    const out = { ...base, ...raw };
    out.schemaVersion = SCHEMA_VERSION;
    out.hotkeys = {
      ...base.hotkeys,
      ...(raw.hotkeys || {}),
      toggleDrawer: { ...base.hotkeys.toggleDrawer, ...((raw.hotkeys && raw.hotkeys.toggleDrawer) || {}) },
      captureStaging: { ...base.hotkeys.captureStaging, ...((raw.hotkeys && raw.hotkeys.captureStaging) || {}) },
      burst: { ...base.hotkeys.burst, ...((raw.hotkeys && raw.hotkeys.burst) || {}) },
      stepBack: { ...base.hotkeys.stepBack, ...((raw.hotkeys && raw.hotkeys.stepBack) || {}) },
      stepForward: { ...base.hotkeys.stepForward, ...((raw.hotkeys && raw.hotkeys.stepForward) || {}) },
      rate: { ...base.hotkeys.rate, ...((raw.hotkeys && raw.hotkeys.rate) || {}) },
      slotModifiers: { ...base.hotkeys.slotModifiers, ...((raw.hotkeys && raw.hotkeys.slotModifiers) || {}) },
    };
    out.maxSessions = clamp(Number(out.maxSessions) || 10, 1, 100);
    out.maxStaging = clamp(Number(out.maxStaging) || 48, 4, 200);
    out.keepAllCaptures = Boolean(out.keepAllCaptures);
    out.burstForMembers = Boolean(out.burstForMembers);
    out.zipDetails = Boolean(out.zipDetails);
    out.videoMessages = Boolean(out.videoMessages);
    out.poppedOut = Boolean(out.poppedOut);
    if (Array.isArray(out.tags)) {
      const names = out.tags.filter((t) => typeof t === 'string').map((t) => t.trim().slice(0, MAX_TAG_LENGTH));
      out.tags = [...new Set(names.filter(Boolean))].slice(0, MAX_PRESET_TAGS);
    } else {
      out.tags = null;
    }
    delete out.popoutGeo; // Up to v0.4.0: could hold a spot the browser chose, and grew on every open
    const place = out.popoutPlace;
    out.popoutPlace = null;
    if (place && place.w >= 320 && place.h >= 320) {
      out.popoutPlace = { w: place.w, h: place.h };
      if (Number.isFinite(place.x) && Number.isFinite(place.y)) Object.assign(out.popoutPlace, { x: place.x, y: place.y });
    }
    for (const [key, opts] of Object.entries(SETTING_OPTIONS)) {
      if (!opts.some(([value]) => value === out[key])) out[key] = base[key];
    }
    for (const key of ['showAverage', 'showMvp', 'showScores', 'showRankStrip', 'cardWatermark', 'showVideoUrlOnCard', 'startWithRoster']) out[key] = Boolean(out[key]);
    out.cardFooter = typeof out.cardFooter === 'string' ? out.cardFooter.slice(0, 80) : '';
    out.cardEraBadge = normalizeEraBadge(out.cardEraBadge);
    out.cardAccentFrame = normalizeAccentFrame(out.cardAccentFrame);
    out.cardLayout = out.cardLayout === 'tierlist' ? 'tierlist' : 'grid';
    out.customThemeBg = normalizeHexColor(out.customThemeBg, '#0f0f14');
    out.customThemeAccent = normalizeHexColor(out.customThemeAccent, '#8b5cf6');
    out.tierCuts = out.tierCuts ? normalizeTierCuts(out.tierCuts) : null;
    out.setups = (Array.isArray(out.setups) ? out.setups : [])
      .filter((x) => x && typeof x.name === 'string' && x.name.trim() && x.values && typeof x.values === 'object')
      .map((x) => ({ name: x.name.trim().slice(0, 40), values: pickSetupValues(x.values) }))
      .slice(0, MAX_SETUPS);
    return out;
  }

  // Captures taken while "Keep every capture" is on get a `k-` id. Cleanup never removes them,
  // even after the setting is turned off, so only a delete in the Library does.
  function isKeptFrameId(id) {
    return String(id).startsWith('k-');
  }

  function activeSessionMembers(s) {
    if (!s || !s.members) return [];
    if (Array.isArray(s.order) && s.order.length > 0) {
      return s.order.map((id) => s.members[id]).filter(Boolean);
    }
    return Object.values(s.members).filter(Boolean);
  }

  function hasKeptFrames(s) {
    return (
      activeSessionMembers(s).some((m) => isKeptFrameId(m.frameId)) ||
      (s.staging || []).some((x) => x && isKeptFrameId(x.frameId))
    );
  }

  // True for a session that was created automatically and never used
  function isUntouchedSession(s) {
    if (s.startedByUser || s.pinned || s.status === 'finalized') return false;
    if ((s.staging || []).length > 0 || ((s.meta && s.meta.manualFields) || []).length > 0) return false;
    return !activeSessionMembers(s).some(
      (m) => m.frameId || typeof m.score === 'number' || m.note || (m.tags || []).length > 0
    );
  }

  function selectSessionsToPrune(sessions, maxSessions, activeVideoId) {
    const limit = Math.max(1, Number(maxSessions) || 10);
    // Older versions saved a session for every video opened. Those shouldn't push out real ones.
    const untouched = sessions.filter((s) => s.videoId !== activeVideoId && isUntouchedSession(s));
    const real = sessions.filter((s) => !untouched.includes(s));
    const prunable = real
      .filter((s) => s.status !== 'finalized' && !s.pinned && s.videoId !== activeVideoId && !hasKeptFrames(s))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    const protectedCount = real.length - prunable.length;
    const keepPrunable = Math.max(0, limit - protectedCount);
    return [...untouched, ...prunable.slice(keepPrunable)].map((s) => s.videoId);
  }

  function findOrphanFrameIds(sessions, allFrameIds, protectedFrameIds) {
    const referenced = new Set(protectedFrameIds || []);
    for (const s of sessions) {
      for (const m of activeSessionMembers(s)) {
        if (m && m.frameId) referenced.add(m.frameId);
        if (m && m.originalFrameId) referenced.add(m.originalFrameId);
      }
      if (Array.isArray(s.staging)) {
        for (const item of s.staging) {
          if (item && item.frameId) referenced.add(item.frameId);
        }
      }
    }
    return allFrameIds.filter((id) => !referenced.has(id));
  }

  // Frame ids are `f-<base36 ms timestamp>-<random>` (see genId).
  function isRecentFrameId(id, now, keepHours) {
    const m = /^f-([0-9a-z]+)-/.exec(String(id));
    return Boolean(m) && now - parseInt(m[1], 36) < keepHours * 60 * 60 * 1000;
  }

  function checkRevisionConflict(storedRevision, expectedRevision) {
    if (typeof storedRevision !== 'number' || typeof expectedRevision !== 'number') return false;
    return storedRevision > expectedRevision;
  }

  // Everything known about one capture. The saved session wins, because it has later edits;
  // `frame.info` covers captures whose session no longer refers to them.
  function describeCapture(frame, session, groupName) {
    const info = frame.info || {};
    const meta = (session && session.meta) || {};
    const activeMembers = activeSessionMembers(session);
    const member = activeMembers.find((m) => m && m.frameId === frame.id) || null;
    const staged = Boolean(session && Array.isArray(session.staging) && session.staging.some((x) => x && x.frameId === frame.id));
    const rated = member || info;
    const score = typeof rated.score === 'number' ? rated.score : null;
    const seconds = Math.max(0, Math.floor(Number(frame.time) || 0));
    return {
      id: frame.id,
      videoId: frame.videoId,
      videoUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(frame.videoId)}&t=${seconds}s`,
      videoTitle: meta.videoTitle || info.videoTitle || '',
      time: Number(frame.time) || 0,
      capturedAt: new Date(frame.createdAt || 0).toISOString(),
      width: frame.width,
      height: frame.height,
      group: groupName || info.group || '',
      song: meta.song || info.song || '',
      show: meta.show || info.show || '',
      date: meta.date || info.date || '',
      member: (member && member.name) || info.member || '',
      place: member ? 'member' : staged ? 'staging' : 'library',
      score,
      tier: score === null ? '' : scoreToTier(score),
      tags: renameTags(rated.tags),
      note: rated.note || '',
      crop: rated.crop ? { ...rated.crop } : null,
    };
  }

  // `createdTimes` are the captures not downloaded yet
  function isAutoDownloadDue(option, createdTimes, now) {
    if (option === 'off' || createdTimes.length === 0) return false;
    if (option.endsWith('m')) return now - Math.min(...createdTimes) >= parseInt(option, 10) * 60 * 1000;
    return createdTimes.length >= Number(option);
  }

  const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // Uncompressed ZIP layout (JPEGs don't shrink). Each file is { name, size, crc, date }.
  // Returns one local header per file, plus the directory that goes after the last file.
  function buildZipHeaders(files) {
    const ZIP_LIMIT = 0xffffffff;
    if (files.length > 65000) throw new Error('Too many captures for one ZIP. Export one video at a time.');
    const enc = new TextEncoder();
    const locals = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const d = f.date instanceof Date && !Number.isNaN(f.date.getTime()) ? f.date : new Date();
      const year = clamp(d.getFullYear(), 1980, 2107);
      const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
      const dosDate = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
      const fill = (v, at) => {
        v.setUint16(at, 20, true); // Version needed
        v.setUint16(at + 2, 0x0800, true); // UTF-8 names
        v.setUint16(at + 4, 0, true); // Stored
        v.setUint16(at + 6, dosTime, true);
        v.setUint16(at + 8, dosDate, true);
        v.setUint32(at + 10, f.crc, true);
        v.setUint32(at + 14, f.size, true);
        v.setUint32(at + 18, f.size, true);
        v.setUint16(at + 22, name.length, true);
      };
      const local = new Uint8Array(30 + name.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      fill(lv, 4);
      local.set(name, 30);
      locals.push(local);

      const entry = new Uint8Array(46 + name.length);
      const cv = new DataView(entry.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      fill(cv, 6);
      cv.setUint32(42, offset, true);
      entry.set(name, 46);
      central.push(entry);
      offset += local.length + f.size;
    }
    const centralSize = central.reduce((n, e) => n + e.length, 0);
    if (offset + centralSize > ZIP_LIMIT) {
      throw new Error('These captures are over 4 GB. Export one video at a time.');
    }
    const directory = new Uint8Array(centralSize + 22);
    let at = 0;
    for (const e of central) {
      directory.set(e, at);
      at += e.length;
    }
    const ev = new DataView(directory.buffer);
    ev.setUint32(at, 0x06054b50, true);
    ev.setUint16(at + 8, files.length, true);
    ev.setUint16(at + 10, files.length, true);
    ev.setUint32(at + 12, centralSize, true);
    ev.setUint32(at + 16, offset, true);
    return { locals, directory };
  }

  function computeHistoryStats(sessions, groupFilter) {
    const filtered = (Array.isArray(sessions) ? sessions : []).filter(
      (s) => s && (!groupFilter || s.groupId === groupFilter)
    );
    const byMember = new Map();
    const tagCounts = new Map();
    let scoreSum = 0;
    let ratedCount = 0;

    for (const s of filtered) {
      const members = s.members && typeof s.members === 'object' ? Object.values(s.members) : [];
      const ratings = computeSessionRatings(members);
      const mvps = new Set(ratings.mvpNames);
      for (const m of members) {
        if (!m || !m.name) continue;
        if (Array.isArray(m.tags)) {
          for (const t of m.tags) {
            if (!t) continue;
            tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
          }
        }
        if (typeof m.score !== 'number' || !Number.isFinite(m.score)) continue;
        scoreSum += m.score;
        ratedCount += 1;
        const entry = byMember.get(m.name) || { name: m.name, sum: 0, count: 0, mvpCount: 0 };
        entry.sum += m.score;
        entry.count += 1;
        if (mvps.has(m.name)) entry.mvpCount += 1;
        byMember.set(m.name, entry);
      }
    }

    const memberList = [...byMember.values()]
      .map((e) => ({ name: e.name, avg: e.sum / e.count, count: e.count, mvpCount: e.mvpCount }))
      .sort((a, b) => b.avg - a.avg || b.mvpCount - a.mvpCount || a.name.localeCompare(b.name));

    const topTags = [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

    return {
      sessionCount: filtered.length,
      ratedCount,
      overallAvg: ratedCount > 0 ? scoreSum / ratedCount : null,
      members: memberList,
      topTags,
    };
  }

  function buildTextSummary(sess, groupName, opts) {
    if (!sess) return '';
    const s = opts || {};
    const title = [groupName || '', sess.meta && sess.meta.song || ''].filter(Boolean).join(' — ') || sess.videoId || 'K-Pop Fit Rater';
    const sub = [sess.meta && sess.meta.show || '', sess.meta && sess.meta.date || ''].filter(Boolean).join(' · ');
    const ordered = (sess.order || []).map((id) => sess.members && sess.members[id]).filter(Boolean);
    const stats = computeSessionRatings(ordered);
    const lines = [`**${title}**`];
    if (sub) lines.push(sub);
    if (stats.average !== null) lines.push(`Average: ${stats.average.toFixed(2)}`);
    if (stats.mvpNames.length > 0) lines.push(`MVP: ${stats.mvpNames.join(', ')}`);
    lines.push('');
    for (const m of ordered) {
      const score = m.score !== null && typeof m.score === 'number'
        ? `${m.score.toFixed(1)} (${scoreToTier(m.score)})`
        : 'Unrated';
      const tags = Array.isArray(m.tags) && m.tags.length > 0 ? ` [${m.tags.join(', ')}]` : '';
      const note = m.note ? ` — ${m.note}` : '';
      lines.push(`- ${m.name}: ${score}${tags}${note}`);
    }
    const footer = [s.cardFooter ? s.cardFooter.trim() : '', s.handle ? `@${s.handle.replace(/^@/, '')}` : ''].filter(Boolean).join(' · ');
    if (footer) {
      lines.push('');
      lines.push(footer);
    }
    return lines.join('\n');
  }

  function normalizeEraBadge(val) {
    return typeof val === 'string' ? val.trim().slice(0, 24) : '';
  }

  function formatScoreDelta(prevScore, currScore) {
    if (typeof prevScore !== 'number' || !Number.isFinite(prevScore)) return null;
    if (typeof currScore !== 'number' || !Number.isFinite(currScore)) return null;
    const diff = Math.round((currScore - prevScore) * 10) / 10;
    if (diff > 0) return { text: `+${diff.toFixed(1)}`, cls: 'up' };
    if (diff < 0) return { text: diff.toFixed(1), cls: 'down' };
    return { text: '0.0', cls: 'flat' };
  }

  function csvCell(val) {
    const str = String(val === null || val === undefined ? '' : val);
    return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  }

  function buildStatsCsv(stats, groupLabel) {
    const st = stats || { members: [], topTags: [] };
    const scope = groupLabel || 'All groups';
    const lines = ['Section,Name,Avg Score,Tier,Rated Fits,MVP Count,Count,Group'];
    for (const m of st.members || []) {
      const tier = scoreToTier(m.avg) || '';
      lines.push([
        'Member',
        m.name,
        typeof m.avg === 'number' ? m.avg.toFixed(2) : '',
        tier,
        m.count,
        m.mvpCount,
        '',
        scope,
      ].map(csvCell).join(','));
    }
    for (const t of st.topTags || []) {
      lines.push([
        'Tag',
        t.tag,
        '',
        '',
        '',
        '',
        t.count,
        scope,
      ].map(csvCell).join(','));
    }
    return lines.join('\r\n');
  }

  function buildRankStripText(members, limit) {
    const maxItems = typeof limit === 'number' && limit > 0 ? limit : 3;
    const scored = (Array.isArray(members) ? members : [])
      .filter((m) => m && m.name && typeof m.score === 'number' && Number.isFinite(m.score))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    if (scored.length === 0) return '';
    const ordinals = ['1st', '2nd', '3rd', '4th', '5th'];
    return scored.slice(0, maxItems).map((m, idx) => {
      const rank = ordinals[idx] || `#${idx + 1}`;
      return `${rank} ${m.name} ${m.score.toFixed(1)}`;
    }).join('  ·  ');
  }

  function computeTierDistribution(sessions, groupFilter) {
    const counts = { S: 0, A: 0, B: 0, C: 0, D: 0, total: 0 };
    const filtered = (Array.isArray(sessions) ? sessions : []).filter(
      (s) => s && (!groupFilter || s.groupId === groupFilter)
    );
    for (const s of filtered) {
      const members = s.members && typeof s.members === 'object' ? Object.values(s.members) : [];
      for (const m of members) {
        if (!m || typeof m.score !== 'number' || !Number.isFinite(m.score)) continue;
        const tier = scoreToTier(m.score);
        if (tier && Object.prototype.hasOwnProperty.call(counts, tier)) {
          counts[tier] += 1;
          counts.total += 1;
        }
      }
    }
    return counts;
  }

  function summarizeComparison(selectedSessions, memberFilter) {
    const list = Array.isArray(selectedSessions) ? selectedSessions : [];
    if (list.length < 2) return null;
    const first = list[0];
    const last = list[list.length - 1];
    const firstMap = new Map(
      Object.values(first.members || {})
        .filter((m) => m && m.name && typeof m.score === 'number' && Number.isFinite(m.score))
        .map((m) => [m.name, m.score])
    );
    const diffs = [];
    for (const m of Object.values(last.members || {})) {
      if (!m || !m.name || (memberFilter && m.name !== memberFilter)) continue;
      if (typeof m.score !== 'number' || !Number.isFinite(m.score)) continue;
      if (!firstMap.has(m.name)) continue;
      const diff = Math.round((m.score - firstMap.get(m.name)) * 10) / 10;
      diffs.push({ name: m.name, diff, from: firstMap.get(m.name), to: m.score });
    }
    if (diffs.length === 0) return null;
    const avgShift = diffs.reduce((acc, d) => acc + d.diff, 0) / diffs.length;
    const sorted = [...diffs].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || b.diff - a.diff);
    return {
      count: diffs.length,
      avgShift: Math.round(avgShift * 100) / 100,
      biggest: sorted[0],
    };
  }

  function normalizeAccentFrame(val) {
    return val === 'thin' || val === 'double' || val === 'glow' ? val : 'none';
  }

  function getMemberBestFits(sessions, memberName, groupFilter, limit) {
    if (!memberName) return [];
    const maxItems = typeof limit === 'number' && limit > 0 ? limit : 3;
    const filtered = (Array.isArray(sessions) ? sessions : []).filter(
      (s) => s && (!groupFilter || s.groupId === groupFilter)
    );
    const fits = [];
    for (const s of filtered) {
      const members = s.members && typeof s.members === 'object' ? Object.values(s.members) : [];
      for (const m of members) {
        if (!m || m.name !== memberName) continue;
        if (typeof m.score !== 'number' || !Number.isFinite(m.score)) continue;
        fits.push({
          videoId: s.videoId || '',
          groupId: s.groupId || '',
          song: (s.meta && s.meta.song) || '',
          show: (s.meta && s.meta.show) || '',
          date: (s.meta && s.meta.date) || '',
          updatedAt: s.updatedAt || 0,
          score: m.score,
          tier: scoreToTier(m.score),
          tags: Array.isArray(m.tags) ? m.tags : [],
          note: m.note || '',
          frameId: m.frameId || '',
        });
      }
    }
    return fits
      .sort((a, b) => b.score - a.score || (b.date || '').localeCompare(a.date || '') || b.updatedAt - a.updatedAt)
      .slice(0, maxItems);
  }

  function findLastSameGroupSession(sessions, activeSession) {
    if (!activeSession || !activeSession.groupId) return null;
    const list = (Array.isArray(sessions) ? sessions : [])
      .filter((s) => s && s.videoId !== activeSession.videoId && s.groupId === activeSession.groupId)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return list[0] || null;
  }

  function computeEraStats(sessions, groupFilter) {
    const filtered = (Array.isArray(sessions) ? sessions : []).filter(
      (s) => s && (!groupFilter || s.groupId === groupFilter) && s.meta && typeof s.meta.era === 'string' && s.meta.era.trim()
    );
    const byEra = new Map();
    for (const s of filtered) {
      const label = s.meta.era.trim();
      const key = label.toLowerCase();
      let entry = byEra.get(key);
      if (!entry) {
        entry = { era: label, sessionCount: 0, scoreSum: 0, ratedCount: 0, byMember: new Map() };
        byEra.set(key, entry);
      }
      entry.sessionCount += 1;
      const members = s.members && typeof s.members === 'object' ? Object.values(s.members) : [];
      for (const m of members) {
        if (!m || typeof m.score !== 'number' || !Number.isFinite(m.score)) continue;
        entry.scoreSum += m.score;
        entry.ratedCount += 1;
        if (m.name) {
          const ms = entry.byMember.get(m.name) || { sum: 0, count: 0 };
          ms.sum += m.score;
          ms.count += 1;
          entry.byMember.set(m.name, ms);
        }
      }
    }
    return [...byEra.values()]
      .map((e) => {
        const top = [...e.byMember.entries()]
          .map(([name, ms]) => ({ name, avg: ms.sum / ms.count }))
          .sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name))[0] || null;
        return {
          era: e.era,
          sessionCount: e.sessionCount,
          ratedCount: e.ratedCount,
          avg: e.ratedCount > 0 ? e.scoreSum / e.ratedCount : null,
          topMember: top ? `${top.name} (${top.avg.toFixed(1)})` : '',
        };
      })
      .sort((a, b) => (b.avg === null ? -1 : b.avg) - (a.avg === null ? -1 : a.avg) || b.ratedCount - a.ratedCount || a.era.localeCompare(b.era));
  }

  function groupMembersByTier(members) {
    const buckets = { S: [], A: [], B: [], C: [], D: [], unrated: [] };
    for (const m of Array.isArray(members) ? members : []) {
      if (!m) continue;
      if (typeof m.score !== 'number' || !Number.isFinite(m.score)) {
        buckets.unrated.push(m);
        continue;
      }
      const tier = scoreToTier(m.score);
      if (tier && Object.prototype.hasOwnProperty.call(buckets, tier)) {
        buckets[tier].push(m);
      } else {
        buckets.unrated.push(m);
      }
    }
    for (const key of ['S', 'A', 'B', 'C', 'D']) {
      buckets[key].sort((a, b) => b.score - a.score || (a.name || '').localeCompare(b.name || ''));
    }
    buckets.unrated.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return buckets;
  }

  function normalizeHexColor(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const t = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(t)) return t.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(t)) {
      return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase();
    }
    return fallback;
  }

  function shiftHexLightness(hex, delta) {
    const clean = normalizeHexColor(hex, '#0f0f14').slice(1);
    const r = clamp(parseInt(clean.slice(0, 2), 16) + delta, 0, 255);
    const g = clamp(parseInt(clean.slice(2, 4), 16) + delta, 0, 255);
    const b = clamp(parseInt(clean.slice(4, 6), 16) + delta, 0, 255);
    return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
  }

  function resolveCardTheme(settings) {
    const s = settings || {};
    if (s.cardTheme !== 'custom') {
      return CARD_THEMES[s.cardTheme] || CARD_THEMES.violet;
    }
    const bgHex = normalizeHexColor(s.customThemeBg, '#0f0f14');
    const accent = normalizeHexColor(s.customThemeAccent, '#8b5cf6');
    const r = parseInt(bgHex.slice(1, 3), 16);
    const g = parseInt(bgHex.slice(3, 5), 16);
    const b = parseInt(bgHex.slice(5, 7), 16);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const isLight = lum > 0.55;
    const midBg = shiftHexLightness(bgHex, isLight ? -12 : 14);
    const endBg = shiftHexLightness(bgHex, isLight ? -24 : -6);
    const ar = parseInt(accent.slice(1, 3), 16);
    const ag = parseInt(accent.slice(3, 5), 16);
    const ab = parseInt(accent.slice(5, 7), 16);
    return {
      bg: [bgHex, midBg, endBg],
      text: isLight ? '#18181b' : '#f8fafc',
      sub: isLight ? '#52525b' : '#b4b4c4',
      accent,
      pill: `rgba(${ar},${ag},${ab},${isLight ? '0.16' : '0.24'})`,
      mvp: isLight ? '#b45309' : '#fbbf24',
      line: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.10)',
      empty: shiftHexLightness(bgHex, isLight ? -26 : 18),
      isLight,
    };
  }
  /* __KFR_CORE_END__ */

  // If loaded in a pure test runner (no document/window), export core and stop.
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  // =========================================================================
  // 8. Browser Runtime Utilities & Cleanup Registry
  // =========================================================================
  const HOST_ID = 'kpop-fit-rater-host';
  const prevHost = document.getElementById(HOST_ID);
  // A host without our cleanup hook belongs to a second installed copy of this script
  let otherCopyFound = Boolean(prevHost && typeof prevHost.__kfrCleanup !== 'function');
  if (prevHost) {
    if (typeof prevHost.__kfrCleanup === 'function') prevHost.__kfrCleanup();
    prevHost.remove();
  }

  const cleanupCallbacks = [];
  const activeObjectUrls = new Set();
  const pendingTimers = new Set();

  function addListener(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanupCallbacks.push(() => target.removeEventListener(type, handler, options));
  }

  function trackTimeout(fn, ms) {
    const entry = { id: null, isInterval: false };
    entry.id = setTimeout(() => {
      pendingTimers.delete(entry);
      fn();
    }, ms);
    pendingTimers.add(entry);
    return entry;
  }

  function trackInterval(fn, ms) {
    const entry = { id: setInterval(fn, ms), isInterval: true };
    pendingTimers.add(entry);
    return entry;
  }

  function cancelTimer(entry) {
    if (!entry) return;
    if (entry.isInterval) clearInterval(entry.id);
    else clearTimeout(entry.id);
    pendingTimers.delete(entry);
  }

  function makeObjectUrl(blob) {
    const url = URL.createObjectURL(blob);
    activeObjectUrls.add(url);
    return url;
  }

  function revokeObjectUrl(url) {
    if (url && activeObjectUrls.has(url)) {
      URL.revokeObjectURL(url);
      activeObjectUrls.delete(url);
    }
  }

  function revokeAllObjectUrls() {
    for (const url of activeObjectUrls) URL.revokeObjectURL(url);
    activeObjectUrls.clear();
  }

  function runCleanup() {
    flushPendingSave();
    for (const entry of pendingTimers) {
      if (entry.isInterval) clearInterval(entry.id);
      else clearTimeout(entry.id);
    }
    pendingTimers.clear();
    revokeAllObjectUrls();
    thumbUrlCache.clear();
    while (cleanupCallbacks.length > 0) {
      try {
        cleanupCallbacks.pop()();
      } catch (_) {
        // Ignore teardown errors
      }
    }
  }

  function genId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec)) return '0:00';
    const total = Math.max(0, Math.floor(sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlobSync(dataUrl) {
    const parts = String(dataUrl || '').split(',');
    if (parts.length !== 2) throw new Error('Invalid data URL');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bin = atob(parts[1]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    activeObjectUrls.add(url);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    trackTimeout(() => {
      if (activeObjectUrls.delete(url)) URL.revokeObjectURL(url);
    }, 5000);
  }

  function sanitizeFilename(name) {
    return String(name || 'kpop-fit-card')
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
      .replace(/\s+/g, '_')
      .replace(/[. ]+$/, '')
      .slice(0, 80) || 'kpop-fit-card';
  }

  // =========================================================================
  // 9. RosterStore (GM_getValue / GM_setValue)
  // =========================================================================
  const RosterStore = {
    getSettings() {
      try {
        const raw = typeof GM_getValue === 'function' ? GM_getValue(GM_KEY_SETTINGS, null) : null;
        return migrateSettings(raw);
      } catch (_) {
        return migrateSettings(null);
      }
    },
    saveSettings(settings) {
      const clean = migrateSettings(settings);
      if (typeof GM_setValue === 'function') {
        GM_setValue(GM_KEY_SETTINGS, clean);
      }
      return clean;
    },
    getRosters() {
      let seededIds = null;
      try {
        const rawSeeded = typeof GM_getValue === 'function' ? GM_getValue(GM_KEY_SEEDED_IDS, null) : null;
        if (Array.isArray(rawSeeded)) seededIds = rawSeeded;
      } catch (_) {
        seededIds = null;
      }

      try {
        const raw = typeof GM_getValue === 'function' ? GM_getValue(GM_KEY_ROSTERS, null) : null;
        if (Array.isArray(raw)) {
          const list = raw;
          const seen = new Set(seededIds || list.map((r) => r && r.id).filter(Boolean));
          let changed = false;
          let seededChanged = !seededIds;

          for (const def of DEFAULT_ROSTERS) {
            if (seen.has(def.id)) continue;
            const exists = list.some(
              (r) => r && (r.id === def.id || (typeof r.name === 'string' && r.name.toLowerCase() === def.name.toLowerCase()))
            );
            if (!exists) {
              list.push(JSON.parse(JSON.stringify(def)));
              changed = true;
            }
            seen.add(def.id);
            seededChanged = true;
          }

          if (changed) this.saveRosters(list);
          if (seededChanged && typeof GM_setValue === 'function') {
            GM_setValue(GM_KEY_SEEDED_IDS, Array.from(seen));
          }
          return list;
        }
      } catch (_) {
        // Fallback to seed
      }

      const fresh = JSON.parse(JSON.stringify(DEFAULT_ROSTERS));
      if (typeof GM_setValue === 'function') {
        GM_setValue(GM_KEY_SEEDED_IDS, DEFAULT_ROSTERS.map((r) => r.id));
      }
      return fresh;
    },
    addMissingDefaults(list) {
      const added = [];
      let seededIds = [];
      try {
        const rawSeeded = typeof GM_getValue === 'function' ? GM_getValue(GM_KEY_SEEDED_IDS, null) : null;
        if (Array.isArray(rawSeeded)) seededIds = rawSeeded;
      } catch (_) {
        seededIds = [];
      }
      const seen = new Set(seededIds);
      for (const def of DEFAULT_ROSTERS) {
        const exists = list.some(
          (r) => r && (r.id === def.id || (typeof r.name === 'string' && r.name.toLowerCase() === def.name.toLowerCase()))
        );
        if (!exists) {
          list.push(JSON.parse(JSON.stringify(def)));
          added.push(def.name);
        }
        seen.add(def.id);
      }
      if (added.length > 0) this.saveRosters(list);
      if (typeof GM_setValue === 'function') {
        GM_setValue(GM_KEY_SEEDED_IDS, Array.from(seen));
      }
      return added;
    },
    saveRosters(rosters) {
      if (typeof GM_setValue === 'function') {
        GM_setValue(GM_KEY_ROSTERS, rosters);
      }
      return rosters;
    },
  };

  // =========================================================================
  // 10. SessionStore (IndexedDB)
  // =========================================================================
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          db.createObjectStore(STORE_SESSIONS, { keyPath: 'videoId' });
        }
        if (!db.objectStoreNames.contains(STORE_FRAMES)) {
          db.createObjectStore(STORE_FRAMES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_THUMBS)) {
          db.createObjectStore(STORE_THUMBS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    });
  }

  const SessionStore = {
    async getSession(videoId) {
      const db = await openDb();
      try {
        const raw = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SESSIONS, 'readonly');
          const req = tx.objectStore(STORE_SESSIONS).get(videoId);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
        return migrateSession(raw);
      } finally {
        db.close();
      }
    },

    async listSessions() {
      const db = await openDb();
      try {
        const rows = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SESSIONS, 'readonly');
          const req = tx.objectStore(STORE_SESSIONS).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => reject(req.error);
        });
        return rows.map(migrateSession).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      } finally {
        db.close();
      }
    },

    async saveSessionWithRevision(session, expectedRevision, forceOverwrite) {
      const db = await openDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SESSIONS, 'readwrite');
          const store = tx.objectStore(STORE_SESSIONS);
          const getReq = store.get(session.videoId);
          let conflict = false;
          let saved = null;

          getReq.onsuccess = () => {
            const existing = getReq.result;
            if (!forceOverwrite && existing && checkRevisionConflict(existing.revision, expectedRevision)) {
              conflict = true;
              return;
            }
            const nextRev = existing ? Math.max(existing.revision || 0, expectedRevision || 0) + 1 : 1;
            saved = {
              ...session,
              schemaVersion: SCHEMA_VERSION,
              revision: nextRev,
              updatedAt: Date.now(),
            };
            store.put(saved);
          };
          getReq.onerror = () => reject(getReq.error);
          tx.oncomplete = () => resolve({ conflict, session: saved });
          tx.onerror = () => reject(tx.error || new Error('Session write failed'));
          tx.onabort = () => reject(tx.error || new Error('Session write aborted'));
        });
      } finally {
        db.close();
      }
    },

    async deleteSession(videoId) {
      const db = await openDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SESSIONS, 'readwrite');
          tx.objectStore(STORE_SESSIONS).delete(videoId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Session delete failed'));
          tx.onabort = () => reject(tx.error || new Error('Session delete aborted'));
        });
      } finally {
        db.close();
      }
    },

    async putFrameAndThumb(frameRecord, thumbBlob) {
      const db = await openDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_FRAMES, STORE_THUMBS], 'readwrite');
          tx.objectStore(STORE_FRAMES).put(frameRecord);
          if (thumbBlob) {
            tx.objectStore(STORE_THUMBS).put({
              id: frameRecord.id,
              schemaVersion: SCHEMA_VERSION,
              blob: thumbBlob,
              createdAt: frameRecord.createdAt,
            });
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Frame write failed'));
          tx.onabort = () => reject(tx.error || new Error('Frame write aborted'));
        });
      } finally {
        db.close();
      }
    },

    async getFrame(id) {
      const db = await openDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_FRAMES, 'readonly');
          const req = tx.objectStore(STORE_FRAMES).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
      } finally {
        db.close();
      }
    },

    // Details of every stored capture, newest first, without holding the images in memory
    async listCaptures() {
      const db = await openDb();
      try {
        const rows = await new Promise((resolve, reject) => {
          const out = [];
          const tx = db.transaction(STORE_FRAMES, 'readonly');
          const req = tx.objectStore(STORE_FRAMES).openCursor();
          req.onsuccess = () => {
            const cur = req.result;
            if (!cur) {
              resolve(out);
              return;
            }
            const { blob, ...rest } = cur.value;
            out.push({ ...rest, size: blob instanceof Blob ? blob.size : 0 });
            cur.continue();
          };
          req.onerror = () => reject(req.error);
        });
        return rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      } finally {
        db.close();
      }
    },

    async updateFrameInfo(id, patch) {
      const db = await openDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_FRAMES, 'readwrite');
          const store = tx.objectStore(STORE_FRAMES);
          const req = store.get(id);
          req.onsuccess = () => {
            if (req.result) store.put({ ...req.result, info: { ...(req.result.info || {}), ...patch } });
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Capture details write failed'));
          tx.onabort = () => reject(tx.error || new Error('Capture details write aborted'));
        });
      } finally {
        db.close();
      }
    },

    async getThumb(id) {
      const db = await openDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_THUMBS, 'readonly');
          const req = tx.objectStore(STORE_THUMBS).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
      } finally {
        db.close();
      }
    },

    async listAllFrameIds() {
      const db = await openDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_FRAMES, 'readonly');
          const req = tx.objectStore(STORE_FRAMES).getAllKeys();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => reject(req.error);
        });
      } finally {
        db.close();
      }
    },

    async deleteFrames(ids) {
      if (!ids || ids.length === 0) return;
      const db = await openDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_FRAMES, STORE_THUMBS], 'readwrite');
          const fStore = tx.objectStore(STORE_FRAMES);
          const tStore = tx.objectStore(STORE_THUMBS);
          for (const id of ids) {
            fStore.delete(id);
            tStore.delete(id);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Frame delete failed'));
          tx.onabort = () => reject(tx.error || new Error('Frame delete aborted'));
        });
      } finally {
        db.close();
      }
    },

    async pruneAndCleanOrphans(maxSessions, activeVideoId, protectedFrameIds) {
      const sessions = await this.listSessions();
      const toDelete = selectSessionsToPrune(sessions, maxSessions, activeVideoId);
      for (const vid of toDelete) {
        await this.deleteSession(vid);
      }
      const remaining = toDelete.length > 0 ? await this.listSessions() : sessions;
      const allFrameIds = await this.listAllFrameIds();
      // Keep recent images: another tab may hold them in unsaved state that this tab can't see
      const now = Date.now();
      const orphans = findOrphanFrameIds(remaining, allFrameIds, protectedFrameIds).filter(
        (id) => !isRecentFrameId(id, now, settings.removedKeepHours) && !isKeptFrameId(id)
      );
      if (orphans.length > 0) {
        await this.deleteFrames(orphans);
      }
      return { prunedSessions: toDelete.length, prunedFrames: orphans.length, orphanIds: orphans };
    },

    async exportBackup(rosters, settings) {
      const sessions = await this.listSessions();
      const frameIds = await this.listAllFrameIds();
      const frames = [];
      for (const id of frameIds) {
        const f = await this.getFrame(id);
        const t = await this.getThumb(id);
        if (!f || !(f.blob instanceof Blob)) continue;
        const dataUrl = await blobToBase64(f.blob);
        const thumbUrl = t && t.blob instanceof Blob ? await blobToBase64(t.blob) : '';
        frames.push({
          id: f.id,
          schemaVersion: f.schemaVersion || SCHEMA_VERSION,
          videoId: f.videoId,
          time: f.time,
          width: f.width,
          height: f.height,
          createdAt: f.createdAt,
          info: f.info || null,
          dataUrl,
          thumbUrl,
        });
      }
      return {
        format: 'kpop-fit-rater-backup',
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        settings,
        rosters,
        sessions,
        frames,
      };
    },

    async importBackup(backup) {
      if (!backup || backup.format !== 'kpop-fit-rater-backup') {
        throw new Error('Invalid backup file format.');
      }

      // Decode frames and migrate sessions first so corrupt backups never overwrite existing data
      const preparedFrames = [];
      if (Array.isArray(backup.frames)) {
        for (const f of backup.frames) {
          if (!f || !f.id || !f.dataUrl) continue;
          const blob = dataUrlToBlobSync(f.dataUrl);
          const thumbBlob = f.thumbUrl ? dataUrlToBlobSync(f.thumbUrl) : null;
          preparedFrames.push({
            record: {
              id: f.id,
              schemaVersion: SCHEMA_VERSION,
              videoId: f.videoId || '',
              time: f.time || 0,
              width: f.width || 0,
              height: f.height || 0,
              createdAt: f.createdAt || Date.now(),
              info: f.info && typeof f.info === 'object' ? f.info : null,
              blob,
            },
            thumbBlob,
          });
        }
      }

      const preparedSessions = [];
      if (Array.isArray(backup.sessions)) {
        for (const s of backup.sessions) {
          const migrated = migrateSession(s);
          if (!migrated || !migrated.videoId) continue;
          preparedSessions.push(migrated);
        }
      }

      if (backup.settings) RosterStore.saveSettings(backup.settings);
      if (Array.isArray(backup.rosters)) RosterStore.saveRosters(backup.rosters);

      for (const item of preparedFrames) {
        await this.putFrameAndThumb(item.record, item.thumbBlob);
      }
      for (const s of preparedSessions) {
        await this.saveSessionWithRevision(s, s.revision, true);
      }
      return { sessionCount: preparedSessions.length, frameCount: preparedFrames.length };
    },
  };

  // =========================================================================
  // 11. Navigation & Live Metadata Extraction
  // =========================================================================
  function getVideoIdFromUrl(href) {
    try {
      const u = new URL(href || location.href);
      if (u.pathname === '/watch') return u.searchParams.get('v') || '';
      const m = u.pathname.match(/^\/live\/([^/?#]+)/);
      return m ? m[1] : '';
    } catch (_) {
      return '';
    }
  }

  function currentPageVideoId() {
    return getVideoIdFromUrl(location.href);
  }

  function getPlayerElement() {
    return document.querySelector('#movie_player, .html5-video-player');
  }

  function getVideoElement() {
    const p = getPlayerElement();
    if (p) {
      const v = p.querySelector('video');
      if (v) return v;
    }
    return document.querySelector('video.html5-main-video, video');
  }

  function isAdShowing() {
    const p = getPlayerElement();
    return Boolean(p && p.classList.contains('ad-showing'));
  }

  function readLiveVideoMeta(expectedVideoId) {
    if (!expectedVideoId) return null;

    // 1. Try live player API via unsafeWindow (never ytInitialPlayerResponse)
    try {
      const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
      const player = win.document.querySelector('#movie_player');
      if (player && typeof player.getPlayerResponse === 'function') {
        const resp = player.getPlayerResponse();
        const details = resp && resp.videoDetails;
        if (details && details.videoId === expectedVideoId) {
          const micro = (resp.microformat && resp.microformat.playerMicroformatRenderer) || {};
          return {
            videoId: details.videoId,
            title: details.title || '',
            channel: details.author || '',
            uploadDate: uploadDateToIso(micro.publishDate || micro.uploadDate),
            source: 'live-player',
          };
        }
      }
    } catch (_) {
      // Fallback to DOM
    }

    // 2. Fallback to DOM only when URL matches expectedVideoId
    if (getVideoIdFromUrl(location.href) !== expectedVideoId) return null;
    const titleEl = document.querySelector(
      'ytd-watch-metadata h1 yt-formatted-string, h1.ytd-watch-metadata, h1.title yt-formatted-string'
    );
    const channelEl = document.querySelector(
      'ytd-watch-metadata ytd-channel-name a, #owner #channel-name a, #upload-info #channel-name a'
    );
    const title = titleEl ? titleEl.textContent.trim() : '';
    const channel = channelEl ? channelEl.textContent.trim() : '';
    if (!title) return null;
    return { videoId: expectedVideoId, title, channel, uploadDate: '', source: 'dom' };
  }

  // =========================================================================
  // 12. Frame Capture
  // =========================================================================
  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('toBlob returned null'))),
          type,
          quality
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  function sampleAverageLuma(canvas) {
    const pw = 32;
    const ph = 18;
    const probe = document.createElement('canvas');
    probe.width = pw;
    probe.height = ph;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    if (!pctx) return 128;
    pctx.drawImage(canvas, 0, 0, pw, ph);
    const d = pctx.getImageData(0, 0, pw, ph).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    }
    return sum / (pw * ph);
  }

  async function captureCurrentFrame(videoId, info) {
    const shot = await grabFrame(videoId, info);
    await SessionStore.putFrameAndThumb(shot.frameRecord, shot.thumbBlob);
    return shot;
  }

  // Reads the picture on screen without storing it
  async function grabFrame(videoId, info) {
    if (!videoId) throw new Error('Open a YouTube watch or live video first.');
    if (isAdShowing()) throw new Error('Ad is playing (.ad-showing); capture blocked.');
    const video = getVideoElement();
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error('Video frame not ready (readyState < 2).');
    }

    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const scale = settings.captureMaxWidth ? Math.min(1, settings.captureMaxWidth / srcW) : 1;
    const width = Math.round(srcW * scale);
    const height = Math.round(srcH * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(video, 0, 0, width, height);

    const avgLuma = sampleAverageLuma(canvas); // Throws SecurityError if tainted
    const blob = await canvasToBlob(
      canvas,
      settings.captureFormat === 'png' ? 'image/png' : 'image/jpeg',
      settings.captureFormat === 'jpeg-high' ? 0.98 : 0.92
    );

    const tScale = Math.min(1, MAX_THUMB_WIDTH / width);
    const tc = document.createElement('canvas');
    tc.width = Math.max(1, Math.round(width * tScale));
    tc.height = Math.max(1, Math.round(height * tScale));
    const tctx = tc.getContext('2d');
    if (!tctx) throw new Error('Thumbnail Canvas 2D context unavailable.');
    tctx.drawImage(canvas, 0, 0, tc.width, tc.height);
    const thumbBlob = await canvasToBlob(tc, 'image/jpeg', THUMB_QUALITY);

    const warnings = [];
    if (srcW < 1280) warnings.push(`Low resolution source (${srcW}×${srcH}).`);
    if (avgLuma < LOW_LUMA_THRESHOLD) warnings.push('Frame looks very dark/black.');

    const frameRecord = {
      id: genId(settings.keepAllCaptures ? 'k' : 'f'),
      schemaVersion: SCHEMA_VERSION,
      videoId,
      time: video.currentTime,
      width,
      height,
      createdAt: Date.now(),
      info,
      blob,
    };

    return { frameRecord, thumbBlob, warnings };
  }

  // =========================================================================
  // 13. Card Renderer (Shared between Preview & Export)
  // =========================================================================
  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function truncateText(ctx, text, maxWidth) {
    if (maxWidth <= 0) return '';
    const s = String(text || '');
    if (ctx.measureText(s).width <= maxWidth) return s;
    const chars = Array.from(s); // Preserve surrogate pairs / emoji
    const ellipsis = '…';
    let lo = 0;
    let hi = chars.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(chars.slice(0, mid).join('') + ellipsis).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return chars.slice(0, lo).join('') + ellipsis;
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Image decode failed'));
      };
      img.src = url;
    });
  }

  async function renderCard(session, settings, rosterName) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const orderedMembers = session.order
      .map((id) => {
        const m = session.members[id];
        return m ? { id, ...m } : null;
      })
      .filter(Boolean);

    const visibleMembers = settings.includeMissing
      ? orderedMembers
      : orderedMembers.filter((m) => Boolean(m.frameId));

    setTierCuts(settings.tierCuts);
    const theme = resolveCardTheme(settings);
    const layout = solveGrid(visibleMembers.length, settings.cardAspect, settings.cardColumns);
    const { preset, tiles, tileAspect } = layout;

    const canvas = document.createElement('canvas');
    canvas.width = preset.width;
    canvas.height = preset.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Card Canvas 2D context unavailable.');

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, preset.width, preset.height);
    theme.bg.forEach((color, i) => bgGrad.addColorStop(i / 2, color));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, preset.width, preset.height);

    // Optional card accent frame
    const accentFrame = normalizeAccentFrame(settings.cardAccentFrame);
    if (accentFrame === 'glow') {
      const glow = ctx.createRadialGradient(
        preset.width * 0.5, preset.height * 0.1, 40,
        preset.width * 0.5, preset.height * 0.5, preset.height * 0.72
      );
      glow.addColorStop(0, theme.isLight ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.08)');
      glow.addColorStop(1, theme.isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(0, 0, 0, 0.28)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, preset.width, preset.height);
      ctx.save();
      roundRectPath(ctx, 14, 14, preset.width - 28, preset.height - 28, 22);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.65;
      ctx.stroke();
      ctx.restore();
    } else if (accentFrame === 'thin') {
      ctx.save();
      roundRectPath(ctx, 14, 14, preset.width - 28, preset.height - 28, 20);
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.line;
      ctx.stroke();
      ctx.restore();
    } else if (accentFrame === 'double') {
      ctx.save();
      roundRectPath(ctx, 12, 12, preset.width - 24, preset.height - 24, 22);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.55;
      ctx.stroke();
      roundRectPath(ctx, 20, 20, preset.width - 40, preset.height - 40, 16);
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.line;
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    const stats = computeSessionRatings(orderedMembers);
    const avgText = stats.average !== null ? `AVG ${stats.average.toFixed(1)}` : 'UNRATED';

    // Header
    const padX = preset.margin + 4;
    const groupTitle = rosterName || session.groupId || 'K-Pop Fit Rater';
    const songTitle = (session.meta && session.meta.song) || '';
    const isSquare = settings.cardAspect === '1:1';

    ctx.textBaseline = 'top';
    ctx.fillStyle = theme.text;
    ctx.font = `800 ${isSquare ? 40 : 48}px ${FONT_STACK}`;
    const showAverage = settings.showAverage && settings.showScores;
    const avgMeasure = showAverage ? 190 : 0;
    const headerMain = songTitle ? `${groupTitle} · ${songTitle}` : groupTitle;
    ctx.fillText(truncateText(ctx, headerMain, preset.width - padX * 2 - avgMeasure), padX, preset.margin + 14);

    // Subheader (show + date + optional era badge)
    const subParts = [];
    if (session.meta && session.meta.show) subParts.push(session.meta.show);
    if (session.meta && session.meta.date) subParts.push(session.meta.date);
    const subText = subParts.join(' · ') || 'Outfit Ratings';
    const subY = preset.margin + (isSquare ? 68 : 82);
    const eraBadge = normalizeEraBadge(settings.cardEraBadge);
    let eraW = 0;
    const subFontSize = isSquare ? 22 : 26;
    ctx.font = `500 ${subFontSize}px ${FONT_STACK}`;
    if (eraBadge) {
      const badgeFontSize = isSquare ? 15 : 17;
      ctx.save();
      ctx.font = `700 ${badgeFontSize}px ${FONT_STACK}`;
      eraW = Math.min(220, Math.ceil(ctx.measureText(eraBadge).width) + 24);
      ctx.restore();
    }
    const maxSubW = preset.width - padX * 2 - avgMeasure - (eraW > 0 ? eraW + 14 : 0);
    const truncatedSub = truncateText(ctx, subText, maxSubW);
    ctx.fillStyle = theme.sub;
    ctx.font = `500 ${subFontSize}px ${FONT_STACK}`;
    ctx.fillText(truncatedSub, padX, subY);
    if (eraBadge && eraW > 0) {
      const bx = padX + ctx.measureText(truncatedSub).width + 12;
      const bh = isSquare ? 26 : 30;
      const by = subY - 1;
      roundRectPath(ctx, bx, by, eraW, bh, 999);
      ctx.fillStyle = theme.pill;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.accent;
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.font = `700 ${isSquare ? 15 : 17}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, eraBadge, eraW - 18), bx + eraW / 2, by + bh / 2 + 1);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }

    // Average pill
    if (showAverage) {
      const pillW = 166;
      const pillH = isSquare ? 44 : 52;
      const pillX = preset.width - padX - pillW;
      const pillY = preset.margin + (isSquare ? 24 : 36);
      roundRectPath(ctx, pillX, pillY, pillW, pillH, 999);
      ctx.fillStyle = theme.pill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.accent;
      ctx.stroke();

      ctx.fillStyle = theme.text;
      ctx.font = `700 ${isSquare ? 20 : 24}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(avgText, pillX + pillW / 2, pillY + pillH / 2 + 1);
      ctx.textAlign = 'left';
    }

    // Load images for tiles
    const imageMap = new Map();
    await Promise.all(
      visibleMembers.map(async (m) => {
        if (!m.frameId) return;
        try {
          const rec = await SessionStore.getFrame(m.frameId);
          if (rec && rec.blob instanceof Blob) {
            const img = await loadImageFromBlob(rec.blob);
            imageMap.set(m.id, img);
          }
        } catch (_) {
          // Leave missing -> placeholder
        }
      })
    );

    // Draw member tiles
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const member = visibleMembers[i];
      const tier = scoreToTier(member.score);
      // Tier colors would give the scores away when they are hidden
      const borderColor = !settings.showScores || !tier ? tierBorderColor(null) : tier === 'A' ? theme.accent : tierBorderColor(tier);
      const img = imageMap.get(member.id);

      ctx.save();
      roundRectPath(ctx, tile.x, tile.y, tile.w, tile.h, 20);
      ctx.clip();

      if (img) {
        const sr = sourceRect(img.naturalWidth || img.width, img.naturalHeight || img.height, tileAspect, member.crop);
        ctx.drawImage(img, sr.sx, sr.sy, sr.sw, sr.sh, tile.x, tile.y, tile.w, tile.h);
      } else {
        ctx.fillStyle = theme.empty;
        ctx.fillRect(tile.x, tile.y, tile.w, tile.h);
        ctx.fillStyle = '#52525b';
        ctx.font = `600 20px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('No Photo', tile.x + tile.w / 2, tile.y + tile.h / 2 - 12);
        ctx.textAlign = 'left';
      }

      // Dark bottom gradient overlay
      const gradH = Math.min(150, tile.h * 0.45);
      const grad = ctx.createLinearGradient(0, tile.y + tile.h - gradH, 0, tile.y + tile.h);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.62)');
      grad.addColorStop(1, 'rgba(0,0,0,0.9)');
      ctx.fillStyle = grad;
      ctx.fillRect(tile.x, tile.y + tile.h - gradH, tile.w, gradH);

      // Rating badge (top-right inside tile)
      if (settings.showScores) {
        const badgeText = formatRatingDisplay(member.score, settings.ratingMode);
        const badgeSize = clamp(Math.round(tile.w * 0.16), 36, 56);
        const bx = tile.x + tile.w - badgeSize - 12;
        const by = tile.y + 12;
        roundRectPath(ctx, bx, by, badgeSize, Math.round(badgeSize * 0.72), 12);
        ctx.fillStyle = tier === 'S' ? 'rgba(245, 158, 11, 0.94)' : tier === 'A' ? theme.accent : 'rgba(30, 41, 59, 0.88)';
        ctx.fill();
        ctx.fillStyle = tier === 'S' ? '#18181b' : '#f8fafc';
        ctx.font = `800 ${Math.round(badgeSize * 0.4)}px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + badgeSize / 2, by + (badgeSize * 0.72) / 2 + 1);
        ctx.textAlign = 'left';
      }

      // Name + optional note
      const innerPad = 14;
      const nameSize = clamp(Math.round(tile.w * 0.095), 18, 30);
      const noteText = settings.showNotesOnCard
        ? [member.note, Array.isArray(member.tags) ? member.tags.join(' · ') : ''].filter(Boolean).join(' · ')
        : '';
      ctx.textBaseline = 'bottom';
      if (noteText) {
        ctx.fillStyle = '#d4d4d8';
        ctx.font = `500 ${clamp(Math.round(nameSize * 0.56), 12, 16)}px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, noteText, tile.w - innerPad * 2), tile.x + innerPad, tile.y + tile.h - 12);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${nameSize}px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, member.name, tile.w - innerPad * 2), tile.x + innerPad, tile.y + tile.h - 16 - clamp(Math.round(nameSize * 0.62), 14, 19));
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${nameSize}px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, member.name, tile.w - innerPad * 2), tile.x + innerPad, tile.y + tile.h - 14);
      }

      ctx.restore();

      // Tile border
      roundRectPath(ctx, tile.x + 1.5, tile.y + 1.5, tile.w - 3, tile.h - 3, 20);
      ctx.lineWidth = 3;
      ctx.strokeStyle = borderColor;
      ctx.stroke();
    }

    // Footer
    const fy = preset.height - preset.footerH;
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, fy);
    ctx.lineTo(preset.width - padX, fy);
    ctx.stroke();

    const rankStrip = settings.showRankStrip && settings.showScores
      ? buildRankStripText(orderedMembers, 3)
      : '';
    if (rankStrip) {
      ctx.fillStyle = theme.accent;
      ctx.font = `700 15px ${FONT_STACK}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'center';
      ctx.fillText(truncateText(ctx, rankStrip, preset.width - padX * 2), preset.width / 2, fy + 8);
      ctx.textAlign = 'left';
    }

    const fCenterY = rankStrip ? fy + preset.footerH * 0.64 : fy + preset.footerH / 2 + 2;
    ctx.textBaseline = 'middle';
    const leftLabel = [
      settings.cardFooter ? settings.cardFooter.trim() : '',
      settings.handle ? `@${settings.handle.replace(/^@/, '')}` : '',
      settings.showVideoUrlOnCard && session.videoId ? `https://youtu.be/${session.videoId}` : '',
      (session.meta && session.meta.videoTitle) || '',
    ].filter(Boolean).join(' · ');
    const mvpLabel = stats.mvpNames.length > 0 ? `MVP: ${stats.mvpNames.join(', ')}` : 'MVP: —';
    const showMvp = settings.showMvp && settings.showScores;
    const mvpMaxW = showMvp ? 380 : 0;

    ctx.fillStyle = theme.sub;
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, leftLabel, preset.width - padX * 2 - mvpMaxW - 20), padX, fCenterY);

    if (showMvp) {
      ctx.fillStyle = theme.mvp;
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.fillText(truncateText(ctx, mvpLabel, mvpMaxW), preset.width - padX, fCenterY);
      ctx.textAlign = 'left';
    }

    // Optional subtle @handle watermark above footer divider
    if (settings.cardWatermark && settings.handle) {
      const wmText = `@${settings.handle.replace(/^@/, '')}`;
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = theme.text;
      ctx.font = `700 16px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(truncateText(ctx, wmText, 260), preset.width - padX, fy - 10);
      ctx.restore();
    }

    return canvas;
  }

  async function renderCompareCard(selectedSessions, groupNames, memberFilter, settings) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const list = (Array.isArray(selectedSessions) ? selectedSessions : []).slice(0, 3);
    if (list.length < 2) throw new Error('Select at least 2 sessions to export a comparison card.');

    setTierCuts(settings.tierCuts);
    const theme = resolveCardTheme(settings);
    const cols = list.length;
    const width = 1200;
    const margin = 36;
    const gap = 20;
    const headerH = 104;
    const footerH = 56;
    const colHdrH = 68;
    const rowH = 112;
    const rowGap = 12;

    const colItems = list.map((s) =>
      (s.order || [])
        .map((id) => s.members && s.members[id])
        .filter(Boolean)
        .filter((m) => !memberFilter || m.name === memberFilter)
    );
    const maxRows = Math.max(1, ...colItems.map((items) => items.length));
    const height = headerH + colHdrH + maxRows * (rowH + rowGap) + footerH + margin;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Comparison Canvas 2D context unavailable.');

    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    theme.bg.forEach((color, i) => bgGrad.addColorStop(i / 2, color));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Header
    ctx.textBaseline = 'top';
    ctx.fillStyle = theme.text;
    ctx.font = `800 34px ${FONT_STACK}`;
    const heading = memberFilter ? `${memberFilter} · Fit Comparison` : 'Outfit Comparison';
    ctx.fillText(truncateText(ctx, heading, width - margin * 2), margin, 28);

    const cmpSummary = summarizeComparison(list, memberFilter);
    let subLine = `${cols} stages compared`;
    if (cmpSummary) {
      const jd = cmpSummary.biggest.diff;
      const jt = jd > 0 ? `+${jd.toFixed(1)}` : jd.toFixed(1);
      const at = cmpSummary.avgShift > 0 ? `+${cmpSummary.avgShift.toFixed(2)}` : cmpSummary.avgShift.toFixed(2);
      subLine += `  ·  Biggest shift: ${cmpSummary.biggest.name} ${jt}  ·  Avg shift: ${at}`;
    }
    ctx.fillStyle = theme.sub;
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, subLine, width - margin * 2), margin, 72);

    // Load thumbnails in parallel
    const imgMap = new Map();
    const frameIds = [...new Set(colItems.flat().map((m) => m.frameId).filter(Boolean))];
    await Promise.all(
      frameIds.map(async (fid) => {
        try {
          const rec = await SessionStore.getFrame(fid);
          if (rec && rec.blob instanceof Blob) {
            imgMap.set(fid, await loadImageFromBlob(rec.blob));
          }
        } catch (_) {}
      })
    );

    const colW = (width - margin * 2 - gap * (cols - 1)) / cols;
    for (let c = 0; c < cols; c++) {
      const s = list[c];
      const cx = margin + c * (colW + gap);
      const cy = headerH;
      const prevScores = c > 0
        ? new Map(
            Object.values(list[c - 1].members || {})
              .filter((pm) => pm && pm.name)
              .map((pm) => [pm.name, pm.score])
          )
        : null;

      // Column header card
      roundRectPath(ctx, cx, cy, colW, colHdrH - 10, 14);
      ctx.fillStyle = theme.pill;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.line;
      ctx.stroke();

      ctx.fillStyle = theme.text;
      ctx.font = `700 20px ${FONT_STACK}`;
      ctx.textBaseline = 'top';
      const cTitle = (s.meta && s.meta.song) || groupNames[s.groupId] || s.videoId;
      ctx.fillText(truncateText(ctx, cTitle, colW - 24), cx + 12, cy + 10);
      ctx.fillStyle = theme.sub;
      ctx.font = `500 14px ${FONT_STACK}`;
      const cSub = [s.meta && s.meta.show, s.meta && s.meta.date].filter(Boolean).join(' · ') || '—';
      ctx.fillText(truncateText(ctx, cSub, colW - 24), cx + 12, cy + 35);

      const items = colItems[c];
      for (let r = 0; r < items.length; r++) {
        const m = items[r];
        const ry = cy + colHdrH + r * (rowH + rowGap);
        roundRectPath(ctx, cx, ry, colW, rowH, 14);
        ctx.fillStyle = theme.isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(15, 23, 42, 0.52)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        const tier = scoreToTier(m.score);
        ctx.strokeStyle = tier ? (tier === 'A' ? theme.accent : tierBorderColor(tier)) : theme.line;
        ctx.stroke();

        // Thumbnail
        const tx = cx + 10;
        const ty = ry + 10;
        const tw = 74;
        const th = rowH - 20;
        ctx.save();
        roundRectPath(ctx, tx, ty, tw, th, 10);
        ctx.clip();
        const im = m.frameId ? imgMap.get(m.frameId) : null;
        if (im) {
          const sr = sourceRect(im.naturalWidth || im.width, im.naturalHeight || im.height, tw / th, m.crop);
          ctx.drawImage(im, sr.sx, sr.sy, sr.sw, sr.sh, tx, ty, tw, th);
        } else {
          ctx.fillStyle = theme.empty;
          ctx.fillRect(tx, ty, tw, th);
        }
        ctx.restore();

        // Text info
        const ix = tx + tw + 12;
        const iw = colW - (ix - cx) - 12;
        ctx.fillStyle = theme.text;
        ctx.font = `700 18px ${FONT_STACK}`;
        ctx.textBaseline = 'top';
        ctx.fillText(truncateText(ctx, m.name, iw), ix, ry + 14);

        if (typeof m.score === 'number' && Number.isFinite(m.score)) {
          let scoreLine = `${m.score.toFixed(1)} (${tier})`;
          if (prevScores && prevScores.has(m.name)) {
            const d = formatScoreDelta(prevScores.get(m.name), m.score);
            if (d) scoreLine += `  ${d.text}`;
          }
          ctx.fillStyle = tier === 'S' ? (theme.isLight ? theme.mvp : '#fde047') : theme.accent;
          ctx.font = `700 15px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, scoreLine, iw), ix, ry + 42);
        } else {
          ctx.fillStyle = theme.sub;
          ctx.font = `500 14px ${FONT_STACK}`;
          ctx.fillText('Unrated', ix, ry + 42);
        }

        const extra = [Array.isArray(m.tags) ? m.tags.join(' · ') : '', m.note || ''].filter(Boolean).join(' — ');
        if (extra) {
          ctx.fillStyle = theme.sub;
          ctx.font = `500 13px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, extra, iw), ix, ry + 70);
        }
      }
    }

    // Footer
    const fy = height - footerH;
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(margin, fy);
    ctx.lineTo(width - margin, fy);
    ctx.stroke();

    const fLeft = [
      settings.cardFooter ? settings.cardFooter.trim() : '',
      settings.handle ? `@${settings.handle.replace(/^@/, '')}` : '',
      'K-Pop Fit Rater',
    ].filter(Boolean).join(' · ');
    ctx.fillStyle = theme.sub;
    ctx.font = `500 16px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(truncateText(ctx, fLeft, width - margin * 2), margin, fy + footerH / 2);

    return canvas;
  }

  async function renderTierListCard(session, settings, rosterName) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    setTierCuts(settings.tierCuts);
    const theme = resolveCardTheme(settings);

    const orderedMembers = (session.order || [])
      .map((id) => {
        const m = session.members && session.members[id];
        return m ? { id, ...m } : null;
      })
      .filter(Boolean);
    const visibleMembers = settings.includeMissing
      ? orderedMembers
      : orderedMembers.filter((m) => Boolean(m.frameId));
    const buckets = groupMembersByTier(visibleMembers);
    const tierOrder = ['S', 'A', 'B', 'C', 'D'];
    if (buckets.unrated.length > 0) tierOrder.push('unrated');

    const tierColors = {
      S: { bg: '#f59e0b', fg: '#18181b', label: 'S' },
      A: { bg: theme.accent || '#8b5cf6', fg: '#ffffff', label: 'A' },
      B: { bg: '#0ea5e9', fg: '#0f172a', label: 'B' },
      C: { bg: '#10b981', fg: '#0f172a', label: 'C' },
      D: { bg: '#64748b', fg: '#f8fafc', label: 'D' },
      unrated: { bg: '#27273a', fg: '#cbd5e1', label: '—' },
    };

    const width = 1440;
    const margin = 24;
    const headerH = 88;
    const footerH = 46;
    const labelW = 54;
    const gap = 10;
    const tileW = 248;
    const tileH = 310;
    const rowPad = 6;
    const rowGap = 8;
    const maxPerRow = Math.max(1, Math.floor((width - margin * 2 - labelW - gap - rowPad * 2) / (tileW + gap)));

    const rowHeights = tierOrder.map((key) => {
      const count = buckets[key].length;
      if (count === 0) return 52;
      const lines = Math.ceil(count / maxPerRow);
      return lines * tileH + (lines - 1) * gap + rowPad * 2;
    });
    const rowsTotalH = rowHeights.reduce((a, b) => a + b, 0) + Math.max(0, tierOrder.length - 1) * rowGap;
    const height = margin + headerH + rowsTotalH + 14 + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Tier List Canvas 2D context unavailable.');

    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    theme.bg.forEach((color, i) => bgGrad.addColorStop(i / 2, color));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const accentFrame = normalizeAccentFrame(settings.cardAccentFrame);
    if (accentFrame === 'glow') {
      const glow = ctx.createRadialGradient(width * 0.5, height * 0.08, 40, width * 0.5, height * 0.5, height * 0.72);
      glow.addColorStop(0, theme.isLight ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.08)');
      glow.addColorStop(1, theme.isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(0, 0, 0, 0.28)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      roundRectPath(ctx, 14, 14, width - 28, height - 28, 22);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.65;
      ctx.stroke();
      ctx.restore();
    } else if (accentFrame === 'thin') {
      ctx.save();
      roundRectPath(ctx, 14, 14, width - 28, height - 28, 20);
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.line;
      ctx.stroke();
      ctx.restore();
    } else if (accentFrame === 'double') {
      ctx.save();
      roundRectPath(ctx, 12, 12, width - 24, height - 24, 22);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.55;
      ctx.stroke();
      roundRectPath(ctx, 20, 20, width - 40, height - 40, 16);
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.line;
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    const stats = computeSessionRatings(orderedMembers);
    const padX = margin + 4;
    const showAverage = settings.showAverage && settings.showScores;
    const avgMeasure = showAverage ? 190 : 0;
    const groupTitle = rosterName || session.groupId || 'K-Pop Fit Rater';
    const songTitle = (session.meta && session.meta.song) || '';
    const headerMain = songTitle ? `${groupTitle} · ${songTitle}` : groupTitle;

    ctx.textBaseline = 'top';
    ctx.fillStyle = theme.text;
    ctx.font = `800 36px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, headerMain, width - padX * 2 - avgMeasure), padX, margin + 4);

    const subParts = [];
    if (session.meta && session.meta.show) subParts.push(session.meta.show);
    if (session.meta && session.meta.date) subParts.push(session.meta.date);
    subParts.push('Tier List');
    const subText = subParts.join(' · ');
    const eraBadge = normalizeEraBadge(settings.cardEraBadge);
    let eraW = 0;
    if (eraBadge) {
      ctx.save();
      ctx.font = `700 14px ${FONT_STACK}`;
      eraW = Math.min(200, Math.ceil(ctx.measureText(eraBadge).width) + 22);
      ctx.restore();
    }
    const maxSubW = width - padX * 2 - avgMeasure - (eraW > 0 ? eraW + 12 : 0);
    ctx.font = `500 19px ${FONT_STACK}`;
    const truncSub = truncateText(ctx, subText, maxSubW);
    ctx.fillStyle = theme.sub;
    ctx.fillText(truncSub, padX, margin + 48);
    if (eraBadge && eraW > 0) {
      const bx = padX + ctx.measureText(truncSub).width + 10;
      const by = margin + 45;
      roundRectPath(ctx, bx, by, eraW, 24, 999);
      ctx.fillStyle = theme.pill;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.accent;
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, eraBadge, eraW - 16), bx + eraW / 2, by + 13);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }

    if (showAverage) {
      const avgText = stats.average !== null ? `AVG ${stats.average.toFixed(1)}` : 'UNRATED';
      const pillW = 158;
      const pillH = 42;
      const pillX = width - padX - pillW;
      const pillY = margin + 16;
      roundRectPath(ctx, pillX, pillY, pillW, pillH, 999);
      ctx.fillStyle = theme.pill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.accent;
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.font = `700 20px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(avgText, pillX + pillW / 2, pillY + pillH / 2 + 1);
      ctx.textAlign = 'left';
    }

    // Load images
    const imageMap = new Map();
    await Promise.all(
      visibleMembers.map(async (m) => {
        if (!m.frameId) return;
        try {
          const rec = await SessionStore.getFrame(m.frameId);
          if (rec && rec.blob instanceof Blob) {
            imageMap.set(m.id, await loadImageFromBlob(rec.blob));
          }
        } catch (_) {}
      })
    );

    // Draw tier rows
    let curY = margin + headerH;
    for (let ti = 0; ti < tierOrder.length; ti++) {
      const key = tierOrder[ti];
      const rh = rowHeights[ti];
      const tc = tierColors[key];
      const items = buckets[key];

      // Row container
      roundRectPath(ctx, margin, curY, width - margin * 2, rh, 14);
      ctx.fillStyle = theme.isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(15, 23, 42, 0.56)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.line;
      ctx.stroke();

      // Left tier badge block
      roundRectPath(ctx, margin, curY, labelW, rh, 12);
      ctx.fillStyle = tc.bg;
      ctx.fill();
      ctx.fillStyle = tc.fg;
      ctx.font = `800 ${key === 'unrated' ? 24 : 30}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tc.label, margin + labelW / 2, curY + rh / 2 + 1);
      ctx.textAlign = 'left';

      const startX = margin + labelW + rowPad + 4;
      if (items.length === 0) {
        ctx.fillStyle = theme.isLight ? 'rgba(100, 116, 139, 0.45)' : 'rgba(148, 163, 184, 0.4)';
        ctx.font = `500 18px ${FONT_STACK}`;
        ctx.textBaseline = 'middle';
        ctx.fillText('—', startX + 10, curY + rh / 2);
      } else {
        for (let i = 0; i < items.length; i++) {
          const m = items[i];
          const col = i % maxPerRow;
          const line = Math.floor(i / maxPerRow);
          const tx = startX + col * (tileW + gap);
          const ty = curY + rowPad + line * (tileH + gap);

          ctx.save();
          roundRectPath(ctx, tx, ty, tileW, tileH, 12);
          ctx.clip();
          const img = imageMap.get(m.id);
          if (img) {
            const sr = sourceRect(img.naturalWidth || img.width, img.naturalHeight || img.height, tileW / tileH, m.crop);
            ctx.drawImage(img, sr.sx, sr.sy, sr.sw, sr.sh, tx, ty, tileW, tileH);
          } else {
            ctx.fillStyle = theme.empty;
            ctx.fillRect(tx, ty, tileW, tileH);
            ctx.fillStyle = '#52525b';
            ctx.font = `600 16px ${FONT_STACK}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('No Photo', tx + tileW / 2, ty + tileH / 2 - 10);
            ctx.textAlign = 'left';
          }

          const g = ctx.createLinearGradient(0, ty + tileH - 70, 0, ty + tileH);
          g.addColorStop(0, 'rgba(0,0,0,0)');
          g.addColorStop(1, 'rgba(0,0,0,0.88)');
          ctx.fillStyle = g;
          ctx.fillRect(tx, ty + tileH - 70, tileW, 70);

          if (settings.showScores && typeof m.score === 'number' && Number.isFinite(m.score)) {
            roundRectPath(ctx, tx + tileW - 58, ty + 8, 50, 30, 8);
            ctx.fillStyle = key === 'S' ? 'rgba(245, 158, 11, 0.94)' : 'rgba(15, 23, 42, 0.85)';
            ctx.fill();
            ctx.fillStyle = key === 'S' ? '#18181b' : '#f8fafc';
            ctx.font = `800 16px ${FONT_STACK}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(m.score.toFixed(1), tx + tileW - 33, ty + 24);
            ctx.textAlign = 'left';
          }

          ctx.fillStyle = '#ffffff';
          ctx.font = `700 20px ${FONT_STACK}`;
          ctx.textBaseline = 'bottom';
          ctx.fillText(truncateText(ctx, m.name || '', tileW - 18), tx + 9, ty + tileH - 9);
          ctx.restore();

          roundRectPath(ctx, tx + 1, ty + 1, tileW - 2, tileH - 2, 12);
          ctx.lineWidth = 2;
          ctx.strokeStyle = key === 'unrated' ? theme.line : tc.bg;
          ctx.stroke();
        }
      }

      curY += rh + rowGap;
    }

    // Footer
    const fy = height - footerH;
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, fy);
    ctx.lineTo(width - padX, fy);
    ctx.stroke();

    const fCenterY = fy + footerH / 2 + 2;
    ctx.textBaseline = 'middle';
    const leftLabel = [
      settings.cardFooter ? settings.cardFooter.trim() : '',
      settings.handle ? `@${settings.handle.replace(/^@/, '')}` : '',
      settings.showVideoUrlOnCard && session.videoId ? `https://youtu.be/${session.videoId}` : '',
      (session.meta && session.meta.videoTitle) || '',
    ].filter(Boolean).join(' · ');
    const mvpLabel = stats.mvpNames.length > 0 ? `MVP: ${stats.mvpNames.join(', ')}` : 'MVP: —';
    const showMvp = settings.showMvp && settings.showScores;
    const mvpMaxW = showMvp ? 380 : 0;

    ctx.fillStyle = theme.sub;
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, leftLabel, width - padX * 2 - mvpMaxW - 20), padX, fCenterY);

    if (showMvp) {
      ctx.fillStyle = theme.mvp;
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.fillText(truncateText(ctx, mvpLabel, mvpMaxW), width - padX, fCenterY);
      ctx.textAlign = 'left';
    }

    if (settings.cardWatermark && settings.handle) {
      const wmText = `@${settings.handle.replace(/^@/, '')}`;
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = theme.text;
      ctx.font = `700 16px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(truncateText(ctx, wmText, 260), width - padX, fy - 10);
      ctx.restore();
    }

    return canvas;
  }

  // =========================================================================
  // 14. App State & Persistence Coordinator
  // =========================================================================
  let settings = RosterStore.getSettings();
  setTierCuts(settings.tierCuts);
  let rosters = RosterStore.getRosters();
  let session = null;
  let activeVideoId = ''; // Video of the open session, '' when none is open
  let pageVideoId = ''; // Video on the page, which can move on while a session stays open
  let pageHasSaved = false;
  let loadToken = 0;
  let activeTab = 'session'; // 'session' | 'members' | 'library' | 'export' | 'settings'
  let drawerOpen = false;
  let selectedStagingId = '';
  let cropMemberId = '';
  let saveTimer = null;
  let dirtySave = false;
  let conflictWarning = '';
  let navRetryTimer = null;
  const undoStack = [];
  const scrollByView = new Map(); // Scroll position per tab, with the cropper as its own view
  let renderedView = '';
  const thumbUrlCache = new Map();
  let confirmActionKey = '';
  let confirmActionTimer = null;
  let editRosterId = '';

  function getRosterById(id) {
    return rosters.find((r) => r.id === id) || null;
  }

  function createEmptySession(videoId, roster, detectedMeta) {
    const members = {};
    const order = [];
    if (roster && Array.isArray(roster.members)) {
      for (const rm of roster.members.slice(0, MAX_MEMBERS)) {
        const mid = genId('m');
        order.push(mid);
        members[mid] = {
          name: rm.name,
          frameId: '',
          crop: { fx: 0.5, fy: 0.35, zoom: 1 },
          score: null,
          note: '',
          tags: [],
        };
      }
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      videoId,
      revision: 1,
      status: 'draft',
      pinned: false,
      groupId: roster ? roster.id : '',
      meta: {
        show: detectedMeta ? detectedMeta.show || '' : '',
        date: detectedMeta ? detectedMeta.date || '' : '',
        song: detectedMeta ? detectedMeta.song || '' : '',
        videoTitle: detectedMeta ? detectedMeta.videoTitle || '' : '',
        manualFields: [],
      },
      order,
      members,
      staging: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  function updateUndoButton() {
    if (typeof undoBtn === 'undefined' || !undoBtn) return;
    if (undoStack.length === 0) {
      undoBtn.disabled = true;
      undoBtn.title = 'Nothing to undo';
    } else {
      const top = undoStack[undoStack.length - 1];
      undoBtn.disabled = false;
      undoBtn.title = top && top.label ? `Undo: ${top.label}` : 'Undo last change';
    }
  }

  function pushUndo(label, snapshot) {
    undoStack.push({ label, snapshot: JSON.stringify(snapshot) });
    if (undoStack.length > 25) undoStack.shift();
    updateUndoButton();
  }

  function revokeThumbIds(ids) {
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      const url = thumbUrlCache.get(id);
      if (url) {
        revokeObjectUrl(url);
        thumbUrlCache.delete(id);
      }
    }
  }

  function clearThumbCache() {
    for (const url of thumbUrlCache.values()) {
      revokeObjectUrl(url);
    }
    thumbUrlCache.clear();
  }

  function isTypingInDrawer() {
    const active = isPopoutOpen() ? popoutWindow.document.activeElement : shadow.activeElement;
    if (!active || !active.tagName) return false;
    const tag = String(active.tagName).toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function popUndo() {
    if (!session || undoStack.length === 0) {
      updateUndoButton();
      return false;
    }
    const currentRev = session.revision;
    const item = undoStack.pop();
    updateUndoButton();
    let parsed;
    try {
      parsed = JSON.parse(item.snapshot);
    } catch (_) {
      logStatus('Skipped corrupted Undo entry.', 'warn');
      return false;
    }
    session = migrateSession(parsed);
    session.revision = currentRev;
    scheduleSave();
    logStatus(`Undid: ${item.label}`, 'info');
    renderActiveTab();
    return true;
  }

  function scheduleSave() {
    if (!session) return;
    dirtySave = true;
    if (saveTimer !== null) cancelTimer(saveTimer);
    saveTimer = trackTimeout(() => {
      saveTimer = null;
      flushPendingSave();
    }, SAVE_DEBOUNCE_MS);
  }

  async function saveSessionNow(forceOverwrite) {
    if (!session) return { ok: false, conflict: false };
    const savingVideoId = session.videoId;
    const snapshot = JSON.parse(JSON.stringify(session));
    const expectedRev = session.revision;
    const wasDirty = dirtySave;
    dirtySave = false;
    try {
      const res = await SessionStore.saveSessionWithRevision(snapshot, expectedRev, Boolean(forceOverwrite));
      if (res.conflict) {
        dirtySave = dirtySave || wasDirty;
        if (session && session.videoId === savingVideoId) {
          conflictWarning = 'Another tab updated this session. Save blocked to prevent overwriting.';
          logStatus(conflictWarning, 'warn');
          renderStatusBanner();
        }
        return { ok: false, conflict: true };
      }
      // Only bump revision/timestamp on active session without clobbering concurrent edits
      if (session && session.videoId === savingVideoId && res.session) {
        conflictWarning = '';
        session.revision = res.session.revision;
        session.updatedAt = res.session.updatedAt;
        renderStatusBanner();
      }
      return { ok: true, conflict: false };
    } catch (err) {
      dirtySave = true;
      logStatus(`Storage error (${err.name || 'Error'}): ${err.message}`, 'err');
      return { ok: false, conflict: false };
    }
  }

  function flushPendingSave() {
    if (saveTimer !== null) {
      cancelTimer(saveTimer);
      saveTimer = null;
    }
    if (dirtySave && session) {
      saveSessionNow(false);
    }
  }

  async function getThumbUrl(frameId) {
    if (!frameId) return '';
    if (thumbUrlCache.has(frameId)) return thumbUrlCache.get(frameId);
    const thumbVid = activeVideoId;
    try {
      const rec = await SessionStore.getThumb(frameId);
      if (activeVideoId !== thumbVid) return '';
      if (rec && rec.blob instanceof Blob) {
        const url = makeObjectUrl(rec.blob);
        thumbUrlCache.set(frameId, url);
        return url;
      }
    } catch (_) {
      // Ignore
    }
    return '';
  }

  let detectedConfidence = {};

  async function checkStorageQuota() {
    if (!navigator.storage || typeof navigator.storage.estimate !== 'function') return null;
    try {
      const est = await navigator.storage.estimate();
      const usage = Number(est && est.usage) || 0;
      const quota = Number(est && est.quota) || 0;
      if (quota > 0) {
        const pct = (usage / quota) * 100;
        if (pct >= 80) {
          logStatus(`Storage nearing quota (${formatBytes(usage)} / ${formatBytes(quota)}, ${pct.toFixed(0)}%). Consider exporting a backup.`, 'warn');
        }
        return { usage, quota, pct };
      }
      return { usage, quota: 0, pct: 0 };
    } catch (_) {
      return null;
    }
  }

  function applyDetectedMeta(parsed, videoTitle) {
    if (!session) return false;
    let changed = false;
    const manual = new Set(session.meta.manualFields || []);
    if (!manual.has('videoTitle') && videoTitle && session.meta.videoTitle !== videoTitle) {
      session.meta.videoTitle = videoTitle;
      changed = true;
    }
    if (!manual.has('show') && parsed.show) {
      if (!session.meta.show) {
        session.meta.show = parsed.show;
        changed = true;
      }
      if (session.meta.show === parsed.show && parsed.showConfidence && parsed.showConfidence !== 'none') {
        detectedConfidence.show = parsed.showConfidence;
      }
    }
    if (!manual.has('date') && parsed.date) {
      if (!session.meta.date) {
        session.meta.date = parsed.date;
        changed = true;
      }
      if (session.meta.date === parsed.date && parsed.dateConfidence && parsed.dateConfidence !== 'none') {
        detectedConfidence.date = parsed.dateConfidence;
      }
    }
    if (!manual.has('song') && parsed.song) {
      // Songs nobody typed came from an earlier guess, so a better guess may replace them
      if (session.meta.song !== parsed.song && (!session.meta.song || session.status !== 'finalized')) {
        session.meta.song = parsed.song;
        changed = true;
      }
      if (session.meta.song === parsed.song && parsed.songConfidence && parsed.songConfidence !== 'none') {
        detectedConfidence.song = parsed.songConfidence;
      }
    }
    if (!manual.has('groupId') && parsed.groupId) {
      const r = getRosterById(parsed.groupId);
      if (r && !session.groupId) {
        session.groupId = r.id;
        changed = true;
        if (session.order.length === 0 && settings.startWithRoster) {
          for (const rm of r.members.slice(0, MAX_MEMBERS)) {
            const mid = genId('m');
            session.order.push(mid);
            session.members[mid] = {
              name: rm.name,
              frameId: '',
              crop: { fx: 0.5, fy: 0.35, zoom: 1 },
              score: null,
              note: '',
              tags: [],
            };
          }
        }
      }
      if (r && session.groupId === r.id && parsed.groupConfidence && parsed.groupConfidence !== 'none') {
        detectedConfidence.groupId = parsed.groupConfidence;
      }
    }
    return changed;
  }

  async function loadVideoSession(videoId, opts) {
    const skipFlush = Boolean(opts && opts.skipFlush);
    const create = Boolean(opts && opts.create); // Only a button press creates a session
    if (skipFlush) {
      if (saveTimer !== null) {
        cancelTimer(saveTimer);
        saveTimer = null;
      }
      dirtySave = false;
    } else {
      flushPendingSave();
    }
    if (navRetryTimer !== null) {
      cancelTimer(navRetryTimer);
      navRetryTimer = null;
    }
    conflictWarning = '';
    cropMemberId = '';
    rateMemberId = '';
    rateShowOriginal = false;
    selectedStagingId = '';
    openTagDropdownId = '';
    enhancePendingPreview = null;
    detectedConfidence = {};
    undoStack.length = 0;
    updateUndoButton();
    clearThumbCache();
    scrollByView.clear();
    renderedView = '';
    const token = ++loadToken;
    session = null;
    activeVideoId = '';

    if (videoId) {
      let existing = null;
      try {
        existing = await SessionStore.getSession(videoId);
      } catch (err) {
        if (token === loadToken) logStatus(`Load session failed: ${err.message}`, 'err');
      }
      if (token !== loadToken) return; // A newer load took over
      if (create) {
        session = existing || createEmptySession(videoId, null, {});
        session.startedByUser = true;
      } else if (existing && !isUntouchedSession(existing)) {
        session = existing;
      }
    }
    if (!session) {
      renderActiveTab();
      return;
    }
    activeVideoId = videoId;
    if (create) scheduleSave();

    // Retry live metadata detection up to 3 seconds
    if (navRetryTimer !== null) {
      cancelTimer(navRetryTimer);
      navRetryTimer = null;
    }
    let elapsed = 0;
    let shown = false;
    const tryDetect = () => {
      if (activeVideoId !== videoId) return true;
      const meta = readLiveVideoMeta(videoId);
      if (meta && meta.title) {
        const parsed = parseVideoTitle(meta.title, meta.channel, rosters);
        Object.assign(parsed, chooseDate(parsed, meta.uploadDate, settings.dateSource));
        const changed = applyDetectedMeta(parsed, meta.title);
        if (changed) scheduleSave();
        if ((changed || !shown) && activeTab === 'session' && !isTypingInDrawer()) {
          renderActiveTab();
        }
        shown = true;
        // Only the player knows the upload date, so keep trying until it answers
        return meta.source === 'live-player';
      }
      return false;
    };

    if (!tryDetect()) {
      navRetryTimer = trackInterval(() => {
        elapsed += NAV_RETRY_INTERVAL_MS;
        if (tryDetect() || elapsed >= NAV_RETRY_MAX_MS) {
          cancelTimer(navRetryTimer);
          navRetryTimer = null;
        }
      }, NAV_RETRY_INTERVAL_MS);
    }

    renderActiveTab();
  }

  function collectUndoFrameIds() {
    const ids = new Set();
    for (const item of undoStack) {
      try {
        const snap = JSON.parse(item.snapshot);
        if (snap && snap.members) {
          for (const m of Object.values(snap.members)) {
            if (m && m.frameId) ids.add(m.frameId);
          }
        }
        if (snap && Array.isArray(snap.staging)) {
          for (const st of snap.staging) {
            if (st && st.frameId) ids.add(st.frameId);
          }
        }
      } catch (_) {
        // Ignore malformed undo entry
      }
    }
    return ids;
  }

  // Captures only go into a session the person opened for the video that is playing
  function readyToCapture() {
    const vid = currentPageVideoId();
    if (session && vid === session.videoId) return true;
    if (!vid) {
      logStatus('Open a YouTube watch or live video first.', 'warn');
      return false;
    }
    logStatus('Nothing captured. Press the session button for this video first.', 'warn');
    activeTab = 'session';
    cropMemberId = '';
    toggleDrawer(true);
    renderActiveTab();
    return false;
  }

  function stagingFullMessage() {
    return settings.keepAllCaptures
      ? `Staging full (${settings.maxStaging}); oldest item moved to the Library.`
      : `Staging full (${settings.maxStaging}); oldest item dropped.`;
  }

  function currentCaptureInfo(memberName) {
    const roster = getRosterById(session.groupId);
    const { videoTitle, song, show, date } = session.meta;
    return { group: roster ? roster.name : '', videoTitle, song, show, date, member: memberName };
  }

  // Automatic cleanup. While "Keep every capture" is on, nothing is removed.
  async function cleanUpStorage(keepVideoId, protectedFrameIds) {
    if (settings.keepAllCaptures) return;
    const pruneRes = await SessionStore.pruneAndCleanOrphans(settings.maxSessions, keepVideoId, protectedFrameIds);
    revokeThumbIds(pruneRes.orphanIds);
  }

  async function handleCaptureToStaging() {
    if (!readyToCapture()) return;
    const captureVid = session.videoId;
    try {
      const { frameRecord, warnings } = await captureCurrentFrame(captureVid, currentCaptureInfo(''));
      if (!session || activeVideoId !== captureVid) return;
      pushUndo('capture to staging', session);
      session.staging.unshift({ frameId: frameRecord.id, time: frameRecord.time });
      if (session.staging.length > settings.maxStaging) {
        session.staging.splice(settings.maxStaging);
        logStatus(stagingFullMessage(), 'warn');
      }
      const saveRes = await saveSessionNow(false);
      if (saveRes && saveRes.ok) {
        await cleanUpStorage(captureVid, collectUndoFrameIds());
        logStatus(`Captured frame @ ${formatTime(frameRecord.time)} to staging.`, 'ok');
        videoToast('Saved to staging');
        checkStorageQuota();
        maybeAutoDownload();
      } else {
        logStatus(`Frame captured @ ${formatTime(frameRecord.time)}, but session save did not complete. Resolve warning before reloading.`, 'warn');
      }
      for (const w of warnings) logStatus(w, 'warn');
      renderActiveTab();
    } catch (err) {
      logStatus(`Capture failed: ${err.message}`, 'err');
      videoToast(`Capture failed: ${err.message}`);
    }
  }

  async function handleCaptureToMember(memberId) {
    if (!readyToCapture() || !session.members[memberId]) return;
    if (settings.burstForMembers) {
      return handleBurst(memberId);
    }
    const captureVid = session.videoId;
    try {
      const { frameRecord, warnings } = await captureCurrentFrame(
        captureVid,
        currentCaptureInfo(session.members[memberId].name)
      );
      if (!session || activeVideoId !== captureVid || !session.members[memberId]) return;
      const memberName = session.members[memberId].name;
      pushUndo(`capture for ${memberName}`, session);
      session.members[memberId].frameId = frameRecord.id;
      const saveRes = await saveSessionNow(false);
      if (saveRes && saveRes.ok) {
        await cleanUpStorage(captureVid, collectUndoFrameIds());
        logStatus(`Captured ${memberName} @ ${formatTime(frameRecord.time)}.`, 'ok');
        videoToast(`Saved ${memberName}`);
        checkStorageQuota();
        maybeAutoDownload();
      } else {
        logStatus(`Captured ${memberName} @ ${formatTime(frameRecord.time)}, but session save did not complete. Resolve warning before reloading.`, 'warn');
      }
      for (const w of warnings) logStatus(w, 'warn');
      renderActiveTab();
    } catch (err) {
      logStatus(`Capture failed: ${err.message}`, 'err');
      videoToast(`Capture failed: ${err.message}`);
    }
  }

  let confirmActionReset = null;

  function armInlineConfirm(key, btn, label, onConfirm) {
    if (confirmActionKey === key) {
      confirmActionKey = '';
      confirmActionReset = null;
      if (confirmActionTimer !== null) {
        cancelTimer(confirmActionTimer);
        confirmActionTimer = null;
      }
      onConfirm();
      return;
    }
    if (confirmActionTimer !== null) {
      cancelTimer(confirmActionTimer);
      confirmActionTimer = null;
    }
    if (typeof confirmActionReset === 'function') {
      confirmActionReset();
      confirmActionReset = null;
    }
    confirmActionKey = key;
    const orig = btn.textContent;
    btn.textContent = label || 'Confirm?';
    const reset = () => {
      btn.textContent = orig;
    };
    confirmActionReset = reset;
    confirmActionTimer = trackTimeout(() => {
      confirmActionKey = '';
      confirmActionTimer = null;
      confirmActionReset = null;
      reset();
    }, 4000);
  }

  // --- Messages on the video, so captures are confirmed even in fullscreen ---
  let toastHost = null;
  let toastTimer = null;

  function removeToast() {
    if (toastTimer !== null) cancelTimer(toastTimer);
    toastTimer = null;
    if (toastHost) toastHost.remove();
    toastHost = null;
  }
  cleanupCallbacks.push(removeToast);

  function videoToast(message) {
    if (!settings.videoMessages) return;
    removeToast();
    // Only what is inside the fullscreen element is drawn in fullscreen
    const parent = document.fullscreenElement || getPlayerElement() || document.documentElement;
    toastHost = document.createElement('div');
    toastHost.id = 'kpop-fit-rater-toast';
    const inPage = parent === document.documentElement;
    toastHost.style.cssText = `all: initial; position: ${inPage ? 'fixed' : 'absolute'}; left: 50%; bottom: 14%; transform: translateX(-50%); z-index: 2147483640; pointer-events: none;`;
    const box = el('div', '', message);
    box.style.cssText = `font: 600 15px/1.4 ${FONT_STACK}; color: #f5f3ff; background: rgba(20, 20, 25, 0.88); border: 1px solid #8b5cf6; border-radius: 999px; padding: 8px 18px; white-space: nowrap;`;
    toastHost.attachShadow({ mode: 'open' }).appendChild(box);
    parent.appendChild(toastHost);
    toastTimer = trackTimeout(removeToast, 1800);
  }

  // --- Frame steps ---
  function stepFrame(direction) {
    const video = getVideoElement();
    if (!video || video.readyState < 1) return;
    video.pause();
    video.currentTime = Math.max(0, video.currentTime + direction / settings.frameStepFps);
  }

  // --- Burst: several frames around the moment, then keep the best ---
  const MAX_PENDING_BURSTS = 6;
  const pendingBursts = []; // { videoId, shots: [{ frameRecord, thumbBlob, url, stored }], chosen }
  let burstRunning = false;

  function pendingBurst() {
    return (session && pendingBursts.find((b) => b.videoId === session.videoId)) || null;
  }

  function dropBurst(burst) {
    const at = pendingBursts.indexOf(burst);
    if (at !== -1) pendingBursts.splice(at, 1);
    for (const shot of burst.shots) revokeObjectUrl(shot.url);
  }

  // Resolves once the video shows the frame at `time`, or false if it never does
  function seekTo(video, time) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        video.removeEventListener('seeked', onSeeked);
        cancelTimer(limit);
        resolve(ok);
      };
      const onSeeked = () => {
        // `seeked` can arrive just before the picture is painted
        trackTimeout(() => finish(true), 60);
      };
      const limit = trackTimeout(() => finish(false), 3000);
      if (Math.abs(video.currentTime - time) < 0.005) {
        finish(true);
        return;
      }
      video.addEventListener('seeked', onSeeked);
      video.currentTime = time;
    });
  }

  async function handleBurst(targetMemberId) {
    if (burstRunning || !readyToCapture()) return;
    if (pendingBursts.length >= MAX_PENDING_BURSTS) {
      logStatus('Pick or discard an earlier burst first.', 'warn');
      videoToast('Pick an earlier burst first');
      return;
    }
    const vid = session.videoId;
    const memberId = targetMemberId && session.members[targetMemberId] ? targetMemberId : '';
    const memberName = memberId ? session.members[memberId].name : '';
    const video = getVideoElement();
    if (isAdShowing() || !video || video.readyState < 2) {
      logStatus('Burst needs a playing or paused video, not an ad.', 'warn');
      videoToast('Burst failed: video not ready');
      return;
    }
    burstRunning = true;
    const start = video.currentTime;
    const wasPlaying = !video.paused;
    const shots = [];
    const warnings = new Set();
    try {
      video.pause();
      videoToast(memberName ? `Burst for ${memberName}…` : 'Burst…');
      const info = currentCaptureInfo(memberName);
      for (const time of burstTimes(start, settings.burstCount, settings.burstSpacing / 1000, video.duration)) {
        if (currentPageVideoId() !== vid || !(await seekTo(video, time))) break;
        if (currentPageVideoId() !== vid) break; // Another video loaded during the seek
        const shot = await grabFrame(vid, { ...info });
        for (const w of shot.warnings) warnings.add(w);
        // With "Keep every capture" on, every frame of a burst is kept too
        const stored = settings.keepAllCaptures;
        if (stored) await SessionStore.putFrameAndThumb(shot.frameRecord, shot.thumbBlob);
        shots.push({ frameRecord: shot.frameRecord, thumbBlob: shot.thumbBlob, url: makeObjectUrl(shot.thumbBlob), stored });
      }
    } catch (err) {
      logStatus(`Burst failed: ${err.message}`, 'err');
    } finally {
      if (currentPageVideoId() === vid) {
        video.currentTime = start;
        if (wasPlaying) Promise.resolve(video.play()).catch(() => {});
      }
      burstRunning = false;
    }
    for (const w of warnings) logStatus(w, 'warn');
    if (shots.length === 0) {
      videoToast('Burst failed');
      return;
    }
    // Score frame sharpness and flag near-duplicate consecutive shots locally
    let bestSharpIdx = -1;
    let bestSharp = -1;
    const prevSigs = [];
    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i];
      try {
        const im = await loadImageFromBlob(shot.thumbBlob);
        const sw = 64;
        const sh = 36;
        const c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        const cx = c.getContext('2d', { willReadFrequently: true });
        if (cx) {
          cx.drawImage(im, 0, 0, sw, sh);
          const data = cx.getImageData(0, 0, sw, sh).data;
          const lum = new Float32Array(sw * sh);
          for (let p = 0, q = 0; p < data.length; p += 4, q++) {
            lum[q] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
          }
          // Simple horizontal+vertical gradient energy for sharpness
          let sharp = 0;
          for (let y = 0; y < sh - 1; y++) {
            for (let x = 0; x < sw - 1; x++) {
              const idx = y * sw + x;
              sharp += Math.abs(lum[idx] - lum[idx + 1]) + Math.abs(lum[idx] - lum[idx + sw]);
            }
          }
          shot.sharpness = sharp / ((sw - 1) * (sh - 1));
          if (shot.sharpness > bestSharp) {
            bestSharp = shot.sharpness;
            bestSharpIdx = i;
          }
          // Tiny 16x9 signature to spot near-duplicate consecutive frames
          const dc = document.createElement('canvas');
          dc.width = 16;
          dc.height = 9;
          const dx = dc.getContext('2d', { willReadFrequently: true });
          if (dx) {
            dx.drawImage(c, 0, 0, 16, 9);
            const dd = dx.getImageData(0, 0, 16, 9).data;
            const sig = new Uint8Array(16 * 9);
            for (let p = 0, q = 0; p < dd.length; p += 4, q++) {
              sig[q] = Math.round(0.299 * dd[p] + 0.587 * dd[p + 1] + 0.114 * dd[p + 2]);
            }
            if (prevSigs.length > 0) {
              const last = prevSigs[prevSigs.length - 1];
              let diff = 0;
              for (let q = 0; q < sig.length; q++) diff += Math.abs(sig[q] - last[q]);
              if (diff / sig.length < 4.5) shot.isDup = true;
            }
            prevSigs.push(sig);
          }
        }
      } catch (_) {
        // Leave shot unmarked if canvas analysis fails
      }
    }
    if (shots.length > 1 && bestSharpIdx >= 0) shots[bestSharpIdx].isSharpest = true;

    // Default to sharpest shot when analyzed, otherwise nearest the key press
    let chosen = bestSharpIdx >= 0 ? bestSharpIdx : 0;
    if (bestSharpIdx < 0) {
      shots.forEach((shot, i) => {
        if (Math.abs(shot.frameRecord.time - start) < Math.abs(shots[chosen].frameRecord.time - start)) chosen = i;
      });
    }
    pendingBursts.push({ videoId: vid, shots, chosen, targetMemberId: memberId });
    logStatus(
      memberName
        ? `Burst for ${memberName}: ${shots.length} frames. Pick one on the Session tab.`
        : `Burst: ${shots.length} frames. Pick the ones to keep on the Session tab.`,
      'ok'
    );
    if (currentPageVideoId() === vid && session && session.videoId === vid) {
      videoToast(memberName ? `${shots.length} frames for ${memberName}` : `${shots.length} frames ready to pick`);
      activeTab = 'session';
      cropMemberId = '';
      rateMemberId = '';
      if (!drawerOpen) toggleDrawer(true);
      renderActiveTab();
    }
  }

  // Saves picked burst frames into staging, or one of them straight to a member
  async function keepBurstShots(burst, shots, memberId) {
    if (!session || session.videoId !== burst.videoId || burst.busy) return;
    if (memberId && !session.members[memberId]) return;
    burst.busy = true;
    const vid = burst.videoId;
    const name = memberId ? session.members[memberId].name : '';
    try {
      for (const shot of shots) {
        shot.frameRecord.info = { ...shot.frameRecord.info, member: name };
        if (!shot.stored || name) await SessionStore.putFrameAndThumb(shot.frameRecord, shot.thumbBlob);
      }
      if (!session || session.videoId !== vid) return;
      if (memberId) {
        // Keep the burst waiting if the member changed underneath us
        if (!(await assignFrame(shots[0].frameRecord.id, memberId))) return;
      } else {
        pushUndo('keep burst frames', session);
        session.staging.unshift(...shots.map((s) => ({ frameId: s.frameRecord.id, time: s.frameRecord.time })));
        if (session.staging.length > settings.maxStaging) {
          session.staging.splice(settings.maxStaging);
          logStatus(stagingFullMessage(), 'warn');
        }
      }
      dropBurst(burst);
      const saveRes = await saveSessionNow(false);
      if (saveRes && saveRes.ok) {
        await cleanUpStorage(vid, collectUndoFrameIds());
        const what = name ? `Saved ${name}` : `Kept ${shots.length === 1 ? '1 frame' : `${shots.length} frames`}`;
        logStatus(`${what}.`, 'ok');
        videoToast(what);
        checkStorageQuota();
        maybeAutoDownload();
      }
    } catch (err) {
      logStatus(`Could not save the frame: ${err.message}`, 'err');
    } finally {
      burst.busy = false;
      renderActiveTab();
    }
  }

  // --- Moving pictures between staging and members ---
  async function frameTime(frameId) {
    try {
      const rec = await SessionStore.getFrame(frameId);
      return rec && Number.isFinite(rec.time) ? rec.time : 0;
    } catch (_) {
      return 0;
    }
  }

  // Gives a picture to a member. Their earlier picture swaps to where this one came from,
  // or goes back to staging, so nothing is lost.
  async function assignFrame(frameId, memberId) {
    if (!session || !frameId || !session.members[memberId]) return false;
    const vid = session.videoId;
    const previous = session.members[memberId].frameId;
    if (previous === frameId) return false;
    const previousTime = previous ? await frameTime(previous) : 0;
    if (!session || session.videoId !== vid || !session.members[memberId]) return false;
    if (session.members[memberId].frameId !== previous) return false;
    const member = session.members[memberId];
    pushUndo(`assign to ${member.name}`, session);
    const fromId = session.order.find((id) => id !== memberId && session.members[id] && session.members[id].frameId === frameId);
    session.staging = session.staging.filter((x) => x.frameId !== frameId);
    if (fromId) session.members[fromId].frameId = previous;
    else if (previous) {
      session.staging.unshift({ frameId: previous, time: previousTime });
      if (session.staging.length > settings.maxStaging) {
        session.staging.splice(settings.maxStaging);
        logStatus(stagingFullMessage(), 'warn');
      }
    }
    member.frameId = frameId;
    if (selectedStagingId === frameId) selectedStagingId = '';
    const rename = (id, name) => SessionStore.updateFrameInfo(id, { member: name }).catch((err) => {
      logStatus(`Could not save capture details: ${err.message}`, 'warn');
    });
    rename(frameId, member.name);
    if (previous) rename(previous, fromId ? session.members[fromId].name : '');
    scheduleSave();
    renderActiveTab();
    return true;
  }

  async function unassignMember(memberId) {
    if (!session || !session.members[memberId]) return;
    const vid = session.videoId;
    const fid = session.members[memberId].frameId;
    if (!fid) return;
    const time = await frameTime(fid);
    if (!session || activeVideoId !== vid || !session.members[memberId] || session.members[memberId].frameId !== fid) return;
    pushUndo(`unassign ${session.members[memberId].name}`, session);
    session.staging.unshift({ frameId: fid, time });
    if (session.staging.length > settings.maxStaging) {
      session.staging.splice(settings.maxStaging);
      logStatus(stagingFullMessage(), 'warn');
    }
    session.members[memberId].frameId = '';
    if (cropMemberId === memberId) cropMemberId = '';
    scheduleSave();
    renderActiveTab();
  }

  async function deleteMemberPhoto(memberId) {
    if (!session || !session.members[memberId]) return;
    const vid = session.videoId;
    const member = session.members[memberId];
    const fid = member.frameId;
    if (!fid) return;
    const name = member.name || 'member';
    member.frameId = '';
    if (cropMemberId === memberId) cropMemberId = '';
    const stillUsedInCurrent =
      activeSessionMembers(session).some((m) => m.frameId === fid) ||
      (Array.isArray(session.staging) && session.staging.some((x) => x.frameId === fid));
    scheduleSave();
    renderActiveTab();
    try {
      const allSessions = await SessionStore.listSessions();
      const stillUsedElsewhere = allSessions.some((s) =>
        s.videoId !== vid && (
          activeSessionMembers(s).some((m) => m.frameId === fid) ||
          (Array.isArray(s.staging) && s.staging.some((x) => x.frameId === fid))
        )
      );
      if (!stillUsedInCurrent && !stillUsedElsewhere) {
        await SessionStore.deleteFrames([fid]);
        showDrawerToast(`Deleted photo from ${name}.`, 'info');
        logStatus(`Deleted photo from ${name}.`, 'info');
      } else {
        showDrawerToast(`Removed photo from ${name} (still used elsewhere).`, 'info');
        logStatus(`Removed photo from ${name}; kept file because it is still referenced.`, 'info');
      }
    } catch (err) {
      logStatus(`Removed from ${name}, but could not delete file: ${err.message}`, 'warn');
    }
  }

  let draggedFrame = null; // { frameId, fromMember }

  function makeDraggable(node, frameId, fromMember) {
    node.draggable = true;
    node.addEventListener('dragstart', (e) => {
      draggedFrame = { frameId, fromMember };
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', 'K-Pop Fit Rater picture');
      }
    });
    node.addEventListener('dragend', () => { draggedFrame = null; });
  }

  // Only pictures dragged from this panel can be dropped
  function makeDropTarget(node, accepts, onDrop) {
    const over = (e) => {
      if (!draggedFrame || !accepts(draggedFrame)) return;
      e.preventDefault();
      e.stopPropagation();
      node.classList.add('drop-over');
    };
    node.addEventListener('dragenter', over);
    node.addEventListener('dragover', over);
    node.addEventListener('dragleave', (e) => {
      if (!node.contains(e.relatedTarget)) node.classList.remove('drop-over');
    });
    node.addEventListener('drop', (e) => {
      node.classList.remove('drop-over');
      if (!draggedFrame || !accepts(draggedFrame)) return;
      e.preventDefault();
      e.stopPropagation();
      const dragged = draggedFrame;
      draggedFrame = null;
      onDrop(dragged);
    });
  }

  let rateShowOriginal = false;

  function renderBurstCard(burst) {
    const card = el('div', 'card burst-card');
    if (!burst || !Array.isArray(burst.shots) || burst.shots.length === 0) return card;
    burst.chosen = clamp(burst.chosen || 0, 0, burst.shots.length - 1);
    if (!(burst.selected instanceof Set)) burst.selected = new Set();
    const targetMember = burst.targetMemberId && session && session.members[burst.targetMemberId]
      ? session.members[burst.targetMemberId]
      : null;
    const hdr = el('div', 'row-between');
    const waiting = pendingBursts.filter((b) => b.videoId === burst.videoId).length - 1;
    hdr.appendChild(
      el(
        'strong',
        '',
        `Pick from burst${targetMember ? ` for ${targetMember.name}` : ''}${waiting ? ` (${waiting} more waiting)` : ''}`
      )
    );
    hdr.appendChild(
      el(
        'span',
        'muted',
        targetMember
          ? `← → choose · Enter give to ${targetMember.name} · 1–9 other · Esc discard`
          : '← → choose · Enter keep · 1–9 give to member · Esc discard'
      )
    );
    card.appendChild(hdr);
    const burstLayout = el('div', 'burst-layout');
    const big = document.createElement('img');
    big.className = 'burst-big';
    big.alt = 'Chosen frame';
    big.src = burst.shots[burst.chosen].url;
    burstLayout.appendChild(big);
    const strip = el('div', 'staging-strip');
    burst.shots.forEach((shot, i) => {
      const isChecked = burst.selected.has(i);
      const tile = el('div', `stage-item burst-item ${i === burst.chosen ? 'selected' : ''}`);
      const thumbWrap = el('div', 'stage-thumb-wrap');
      const img = document.createElement('img');
      img.alt = `Burst frame ${i + 1}`;
      img.src = shot.url;
      thumbWrap.appendChild(img);
      if (shot.isSharpest) thumbWrap.appendChild(el('span', 'badge sharp', 'Sharpest'));
      if (shot.isDup) thumbWrap.appendChild(el('span', 'badge dup', 'Dup'));
      const metaRow = el('div', 'row-between');
      metaRow.style.width = '100%';
      const tenth = Math.floor((shot.frameRecord.time % 1) * 10);
      metaRow.appendChild(el('span', 'muted', `${formatTime(shot.frameRecord.time)}.${tenth}`));
      const selCb = document.createElement('input');
      selCb.type = 'checkbox';
      selCb.checked = isChecked;
      selCb.title = 'Select frame to keep with Keep selected';
      selCb.addEventListener('click', (e) => {
        e.stopPropagation();
        if (selCb.checked) burst.selected.add(i);
        else burst.selected.delete(i);
        renderActiveTab();
      });
      metaRow.appendChild(selCb);
      tile.append(thumbWrap, metaRow);
      tile.addEventListener('click', (e) => {
        burst.chosen = i;
        if (e.shiftKey) {
          if (burst.selected.has(i)) burst.selected.delete(i);
          else burst.selected.add(i);
        }
        renderActiveTab();
      });
      strip.appendChild(tile);
    });
    burstLayout.appendChild(strip);
    card.appendChild(burstLayout);
    const actions = el('div', 'row');
    const mkBtn = (cls, label, onClick) => {
      const b = el('button', `btn sm ${cls}`, label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      actions.appendChild(b);
      return b;
    };
    if (targetMember) {
      mkBtn('primary', `Use for ${targetMember.name}`, () => keepBurstShots(burst, [burst.shots[burst.chosen]], burst.targetMemberId));
      mkBtn('', 'Keep to staging', () => keepBurstShots(burst, [burst.shots[burst.chosen]]));
    } else {
      mkBtn('primary', 'Keep this one', () => keepBurstShots(burst, [burst.shots[burst.chosen]]));
    }
    const selIndices = [...burst.selected].filter((idx) => idx >= 0 && idx < burst.shots.length).sort((a, b) => a - b);
    const keepSelBtn = mkBtn(
      selIndices.length > 0 ? 'primary' : '',
      `Keep selected (${selIndices.length})`,
      () => keepBurstShots(burst, selIndices.map((idx) => burst.shots[idx]))
    );
    keepSelBtn.disabled = selIndices.length === 0;
    mkBtn('', 'Keep all', () => keepBurstShots(burst, burst.shots));
    mkBtn('danger', 'Discard', () => {
      dropBurst(burst);
      renderActiveTab();
    });
    card.appendChild(actions);
    const give = el('div', 'row');
    give.appendChild(el('span', 'muted', 'Give to:'));
    session.order.forEach((id, i) => {
      const m = session.members[id];
      if (!m) return;
      const b = el('button', 'btn sm', `${i < 9 ? `${i + 1}. ` : ''}${m.name}`);
      b.type = 'button';
      b.addEventListener('click', () => keepBurstShots(burst, [burst.shots[burst.chosen]], id));
      give.appendChild(b);
    });
    card.appendChild(give);
    return card;
  }

  // Keys that apply to what is picked in the panel: a burst, or a selected staged picture
  function handlePickKeys(event) {
    const visible = drawerOpen && activeTab === 'session' && session && !cropMemberId && !isRating() &&
      (isPopoutOpen() || !document.fullscreenElement);
    if (!visible || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const burst = pendingBurst();
    const digit = /^(Digit|Numpad)[1-9]$/.test(event.code) ? Number(event.code.slice(-1)) : 0;
    let act = null;
    if (selectedStagingId) {
      const id = session.order[digit - 1];
      if (digit && session.members[id]) act = () => assignFrame(selectedStagingId, id);
      else if (event.code === 'Escape') {
        act = () => {
          selectedStagingId = '';
          renderActiveTab();
        };
      }
    } else if (burst) {
      const id = session.order[digit - 1];
      const move = (by) => () => {
        if (!burst.shots.length) return;
        burst.chosen = (burst.chosen + by + burst.shots.length) % burst.shots.length;
        renderActiveTab();
      };
      const first = typeof event.composedPath === 'function' ? event.composedPath()[0] : event.target;
      const onButton = first && String(first.tagName).toUpperCase() === 'BUTTON';
      if (digit && session.members[id]) act = () => keepBurstShots(burst, [burst.shots[burst.chosen]], id);
      else if (event.code === 'ArrowLeft') act = move(-1);
      else if (event.code === 'ArrowRight') act = move(1);
      else if (event.code === 'Enter' && !onButton) {
        const targetId = burst.targetMemberId && session.members[burst.targetMemberId] ? burst.targetMemberId : '';
        act = () => keepBurstShots(burst, [burst.shots[burst.chosen]], targetId || undefined);
      } else if (event.code === 'Escape') {
        act = () => {
          dropBurst(burst);
          renderActiveTab();
        };
      }
    }
    if (!act) return false;
    event.preventDefault();
    event.stopPropagation();
    act();
    return true;
  }

  // --- Rate view: one member at a time, all from the keyboard ---
  let rateMemberId = ''; // '' when the view is closed
  let rateImage = { frameId: '', url: '' };

  function clearRateImage() {
    if (rateImage.url) revokeObjectUrl(rateImage.url);
    rateImage = { frameId: '', url: '' };
  }

  function isRating() {
    return Boolean(rateMemberId && session && session.members[rateMemberId]);
  }

  function openRate(memberId) {
    if (!session) {
      logStatus('Start or open a session first.', 'warn');
      return;
    }
    const first = memberId || session.order.find((id) => session.members[id] && session.members[id].score === null) || session.order[0];
    if (!first) return;
    rateMemberId = first;
    selectedStagingId = '';
    cropMemberId = '';
    activeTab = 'session';
    if (!drawerOpen) toggleDrawer(true);
    renderActiveTab();
  }

  function closeRate() {
    rateMemberId = '';
    clearRateImage();
    renderActiveTab();
  }

  function moveRate(by) {
    if (!session) { closeRate(); return; }
    const ids = session.order.filter((id) => session.members[id]);
    if (ids.length === 0) { closeRate(); return; }
    const at = ids.indexOf(rateMemberId);
    rateMemberId = ids[(at + by + ids.length) % ids.length];
    renderActiveTab();
  }

  function setRating(change, label) {
    if (!session) return;
    const member = session.members[rateMemberId];
    if (!member) return;
    pushUndo(`${label} for ${member.name}`, session);
    change(member);
    scheduleSave();
    renderActiveTab();
  }

  function toggleTag(tag) {
    setRating((m) => {
      const cur = Array.isArray(m.tags) ? m.tags : [];
      m.tags = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
    }, 'tag');
  }

  function runRateAction(action) {
    if (!session) return;
    const member = session.members[rateMemberId];
    if (!member) return;
    if (action.type === 'score') setRating((m) => { m.score = action.value; }, 'score');
    else if (action.type === 'tier') setRating((m) => { m.score = tierToDefaultScore(action.value); }, 'tier');
    else if (action.type === 'half') {
      if (toggleHalf(member.score) !== member.score) setRating((m) => { m.score = toggleHalf(m.score); }, 'half point');
    } else if (action.type === 'clear') {
      if (member.score !== null) setRating((m) => { m.score = null; }, 'clear score');
    } else if (action.type === 'move') moveRate(action.by);
    else if (action.type === 'exit') closeRate();
    else if (action.type === 'note') {
      const note = bodyEl.querySelector('.rate-note');
      if (note) note.focus();
    } else if (action.type === 'tag') {
      const tag = (settings.tags || DEFAULT_TAGS)[action.index];
      if (tag) toggleTag(tag);
    }
  }

  function handleRateKeys(event) {
    if (!isRating() || !drawerOpen || activeTab !== 'session' || cropMemberId) return false;
    if (!isPopoutOpen() && document.fullscreenElement) return false;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const action = rateKeyAction(event.code);
    if (!action) return false;
    // Enter on a focused button still presses that button
    const first = typeof event.composedPath === 'function' ? event.composedPath()[0] : event.target;
    if (event.code === 'Enter' && first && String(first.tagName).toUpperCase() === 'BUTTON') return false;
    event.preventDefault();
    event.stopPropagation();
    runRateAction(action);
    return true;
  }

  function renderRateView(token) {
    const member = session.members[rateMemberId];
    if (!member) {
      closeRate();
      return;
    }
    const card = el('div', 'card rate-card');
    const button = (cls, label, onClick) => {
      const b = el('button', `btn sm ${cls}`, label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    };

    const rateTopBar = el('div', 'rate-top-bar');
    const who = el('div', 'row');
    let ratedTotal = 0;
    let memberTotal = 0;
    for (const id of session.order) {
      const m = session.members[id];
      if (!m) continue;
      memberTotal += 1;
      if (normalizeScore(m.score) !== null) ratedTotal += 1;
      const score = m.score === null ? '' : ` · ${formatRatingDisplay(m.score, settings.ratingMode)}`;
      who.appendChild(button(id === rateMemberId ? 'active' : '', `${m.name}${score}`, () => openRate(id)));
    }
    rateTopBar.appendChild(who);
    rateTopBar.appendChild(el('span', 'rate-progress', `${ratedTotal} / ${memberTotal} rated`));
    card.appendChild(rateTopBar);

    const rateLayout = el('div', 'rate-layout');
    const photoCol = el('div', 'rate-photo-col');
    const ctrlCol = el('div', 'rate-ctrl-col');
    const head = el('div', 'row-between');
    head.appendChild(el('strong', 'rate-name', member.name));
    head.appendChild(el('strong', 'rate-score', member.score === null ? 'Not rated' : formatRatingDisplay(member.score, settings.ratingMode)));
    ctrlCol.appendChild(head);

    if (member.frameId) {
      const hasOrig = Boolean(member.originalFrameId);
      const showFrameId = hasOrig && rateShowOriginal ? member.originalFrameId : member.frameId;
      const img = document.createElement('img');
      img.className = 'rate-photo';
      img.alt = member.name;
      photoCol.appendChild(img);
      if (rateImage.frameId === showFrameId) img.src = rateImage.url;
      else {
        SessionStore.getFrame(showFrameId).then((rec) => {
          if (token !== renderToken || !rec || !(rec.blob instanceof Blob)) return;
          clearRateImage();
          rateImage = { frameId: showFrameId, url: makeObjectUrl(rec.blob) };
          img.src = rateImage.url;
        }).catch((err) => logStatus(`Could not load the photo: ${err.message}`, 'warn'));
      }
      if (hasOrig) {
        const flipBtn = button(rateShowOriginal ? 'active' : '', rateShowOriginal ? 'Showing: Original (click for Enhanced)' : 'Showing: Enhanced (click for Original)', () => {
          rateShowOriginal = !rateShowOriginal;
          renderActiveTab();
        });
        flipBtn.style.marginTop = '6px';
        photoCol.appendChild(flipBtn);
      }
    } else {
      photoCol.appendChild(el('div', 'rate-photo rate-empty muted', 'No photo yet'));
    }

    const scores = el('div', 'row');
    for (let n = 1; n <= 10; n++) {
      scores.appendChild(button(member.score !== null && Math.floor(member.score) === n ? 'active' : '', String(n), () => runRateAction({ type: 'score', value: n })));
    }
    scores.appendChild(button('', '+.5', () => runRateAction({ type: 'half' })));
    ctrlCol.appendChild(scores);

    const tiers = el('div', 'row');
    for (const t of ['S', 'A', 'B', 'C', 'D']) {
      const activeCls = scoreToTier(member.score) === t ? 'active' : '';
      tiers.appendChild(button(`tier-btn tier-btn-${t} ${activeCls}`, t, () => runRateAction({ type: 'tier', value: t })));
    }
    tiers.appendChild(button('', 'Clear', () => runRateAction({ type: 'clear' })));
    ctrlCol.appendChild(tiers);

    const tagRow = el('div', 'row');
    const memberTags = Array.isArray(member.tags) ? member.tags : [];
    const presets = settings.tags || DEFAULT_TAGS;
    [...presets, ...memberTags.filter((t) => !presets.includes(t))].forEach((tag, i) => {
      const key = i < presets.length && RATE_TAG_KEYS[i];
      const pill = el('button', `tag-pill ${memberTags.includes(tag) ? 'selected' : ''}`, key ? `${key} · ${tag}` : tag);
      pill.type = 'button';
      pill.addEventListener('click', () => toggleTag(tag));
      tagRow.appendChild(pill);
    });
    ctrlCol.appendChild(tagRow);

    const note = document.createElement('input');
    note.type = 'text';
    note.className = 'rate-note';
    note.placeholder = 'Short outfit note…';
    note.value = member.note || '';
    note.addEventListener('input', () => {
      member.note = note.value;
      scheduleSave();
    });
    // Typing keys are left alone, so Enter and Escape are handled here to get back to rating
    note.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      note.blur();
    });
    ctrlCol.appendChild(note);

    const nav = el('div', 'row');
    nav.appendChild(button('', '← Previous', () => moveRate(-1)));
    nav.appendChild(button('primary', 'Next →', () => moveRate(1)));
    if (member.frameId) {
      nav.appendChild(button('', 'Crop', () => {
        cropMemberId = rateMemberId;
        renderActiveTab();
      }));
    }
    nav.appendChild(button('', 'Done', closeRate));
    ctrlCol.appendChild(nav);
    ctrlCol.appendChild(el('div', 'muted', '1–9 score, 0 is 10, . half point, S–D tier, letters tag, ← → member, N note, Esc done'));
    rateLayout.append(photoCol, ctrlCol);
    card.appendChild(rateLayout);
    bodyEl.appendChild(card);
  }

  // =========================================================================
  // 15. Shadow DOM UI
  // =========================================================================
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.all = 'initial';
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.right = '0';
  host.style.zIndex = '2147483640';
  host.style.pointerEvents = 'none';
  host.__kfrCleanup = runCleanup;

  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = `
    :host {
      all: initial;
      font-family: ${FONT_STACK};
      color: #f4f4f5;
      font-size: 12px;
      line-height: 1.4;
    }
    * { box-sizing: border-box; }
    /* The host resets inherited styles inline, so set the font on our own elements */
    .drawer { font-family: ${FONT_STACK}; font-size: 13px; line-height: 1.4; }
    button { font-family: inherit; }
    .card > .btn, .split-col > .btn { align-self: flex-start; }
    .pill {
      position: fixed;
      top: 12px;
      right: 16px;
      pointer-events: auto;
      background: rgba(15, 23, 42, 0.82);
      color: #f8fafc;
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 6px;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.3px;
      line-height: 18px;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
      opacity: 0.85;
      transition: opacity 0.2s ease, background 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
    }
    .pill.is-idle { opacity: 0.25; }
    .pill:hover {
      opacity: 1 !important;
      background: rgba(30, 41, 59, 0.88);
      border-color: #8b5cf6;
      transform: scale(1.03);
    }
    .drawer {
      position: fixed;
      top: 0;
      right: 0;
      width: var(--kfr-width, 380px);
      max-width: calc(100vw / var(--kfr-zoom, 1));
      height: calc(100vh / var(--kfr-zoom, 1));
      zoom: var(--kfr-zoom, 1);
      pointer-events: auto;
      background: #141419;
      color: #f4f4f5;
      border-left: 1px solid #2e2e38;
      display: flex;
      flex-direction: column;
      box-shadow: -8px 0 32px rgba(0,0,0,0.55);
    }
    .drawer.hidden { display: none; }
    .drawer.in-popout {
      position: static;
      width: 100%;
      max-width: 100%;
      height: 100vh;
      zoom: 1;
      border-left: none;
      box-shadow: none;
    }
    .popout-btn {
      background: rgba(56, 189, 248, 0.16);
      border: 1px solid rgba(56, 189, 248, 0.45);
      color: #38bdf8;
      font-weight: 700;
    }
    .popout-btn:hover {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
    }
    button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, .stage-item:focus-visible, .tab-btn:focus-visible {
      outline: 2px solid #a78bfa;
      outline-offset: 2px;
    }
    .body, .staging-strip, .status-log, .tag-dropdown-menu {
      scrollbar-width: thin;
      scrollbar-color: #3a3a4b transparent;
    }
    .body::-webkit-scrollbar, .staging-strip::-webkit-scrollbar, .status-log::-webkit-scrollbar, .tag-dropdown-menu::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }
    .body::-webkit-scrollbar-track, .staging-strip::-webkit-scrollbar-track, .status-log::-webkit-scrollbar-track, .tag-dropdown-menu::-webkit-scrollbar-track {
      background: transparent;
    }
    .body::-webkit-scrollbar-thumb, .staging-strip::-webkit-scrollbar-thumb, .status-log::-webkit-scrollbar-thumb, .tag-dropdown-menu::-webkit-scrollbar-thumb {
      background: #3a3a4b;
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: content-box;
    }
    .body::-webkit-scrollbar-thumb:hover, .staging-strip::-webkit-scrollbar-thumb:hover, .status-log::-webkit-scrollbar-thumb:hover, .tag-dropdown-menu::-webkit-scrollbar-thumb:hover {
      background: #52526a;
      background-clip: content-box;
    }
    .top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      border-bottom: 1px solid #272730;
      background: #191920;
      gap: 8px;
    }
    .version { margin-left: 6px; font-size: 11px; font-weight: 600; color: #a78bfa; white-space: nowrap; }
    .brand { font-size: 14px; font-weight: 800; color: #f8fafc; letter-spacing: -0.01em; }
    .tabs {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      border-bottom: 1px solid #272730;
      background: #18181f;
    }
    .tab-btn {
      background: transparent;
      color: #a1a1aa;
      border: none;
      border-bottom: 2px solid transparent;
      padding: 9px 4px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: color 120ms ease, border-color 120ms ease;
    }
    .tab-btn:hover { color: #f4f4f5; }
    .tab-btn.active { color: #c4b5fd; border-bottom-color: #8b5cf6; }
    .banner {
      padding: 7px 12px;
      font-size: 11px;
      background: #3f1d24;
      color: #fecaca;
      border-bottom: 1px solid #7f1d1d;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .banner.hidden { display: none; }
    .page-bar { background: #1e1b3a; color: #ddd6fe; border-bottom-color: #4c1d95; }
    .page-bar span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .page-bar .btn { flex: none; }
    .body {
      flex: 1;
      overflow-y: auto;
      overflow-anchor: none;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card {
      background: #1c1c24;
      border: 1px solid #2e2e3b;
      border-radius: 10px;
      padding: 11px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.28);
    }
    .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .row-between { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    label.field { display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; font-weight: 600; letter-spacing: 0.02em; color: #a1a1aa; }
    input[type="text"], input[type="number"], select, textarea {
      width: 100%;
      background: #121217;
      color: #f4f4f5;
      border: 1px solid #32323e;
      border-radius: 6px;
      padding: 6px 8px;
      font-size: 12px;
      font-family: inherit;
    }
    textarea { resize: vertical; min-height: 44px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      background: #272732;
      color: #f4f4f5;
      border: 1px solid #3a3a48;
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.25;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .btn:hover { background: #323240; border-color: #4b4b60; }
    .btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .btn.sm { padding: 3px 7px; font-size: 11px; border-radius: 6px; }
    .btn.primary { background: #6d28d9; border-color: #7c3aed; }
    .btn.primary:hover { background: #7c3aed; }
    .btn.danger { background: #3f1d24; border-color: #7f1d1d; color: #fecaca; }
    .btn.danger:hover { background: #4f222c; border-color: #b91c1c; }
    .btn.gold { background: #78350f; border-color: #f59e0b; color: #fef3c7; }
    .btn.active { background: #5b21b6; border-color: #a78bfa; color: #f5f3ff; }
    .muted { color: #a1a1aa; font-size: 11px; }
    .staging-strip {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding: 2px 2px 6px;
      scrollbar-width: thin;
      scrollbar-color: #3f3f52 transparent;
    }
    .stage-item {
      flex: 0 0 84px;
      background: #121218;
      border: 2px solid #2e2e3b;
      border-radius: 8px;
      padding: 3px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 3px;
      transition: border-color 140ms ease, transform 140ms ease, box-shadow 140ms ease, background 140ms ease;
    }
    .stage-item:hover { border-color: #6d28d9; transform: translateY(-1px); }
    .stage-thumb-wrap { position: relative; border-radius: 5px; overflow: hidden; background: #0d0d12; }
    .stage-badge {
      position: absolute;
      top: 3px;
      left: 3px;
      padding: 1px 4px;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 800;
      line-height: 1.2;
      color: #f8fafc;
      background: rgba(15, 15, 22, 0.8);
      border: 1px solid rgba(255, 255, 255, 0.16);
      pointer-events: none;
    }
    .stage-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 3px;
      padding: 0 1px;
    }
    .stage-foot .muted { font-size: 10px; line-height: 1.1; }
    .stage-del.btn.sm { padding: 0 5px; font-size: 11px; line-height: 1.2; min-width: 18px; }
    .library-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
      gap: 6px;
    }
    .library-item {
      background: #121217;
      border: 1px solid #2e2e38;
      border-radius: 8px;
      padding: 4px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
      transition: border-color 140ms ease, transform 140ms ease;
    }
    .library-item:hover { border-color: #6d28d9; transform: translateY(-1px); }
    .library-item img {
      width: 100%;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      border-radius: 4px;
      background: #0f0f14;
      display: block;
    }
    .library-item { font-size: 12px; }
    .library-item .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .stage-item.selected {
      border-color: #a78bfa;
      background: #1b162d;
      box-shadow: 0 0 0 2px rgba(167, 139, 250, 0.35);
    }
    .burst-card { border-color: #7c3aed; }
    .session-thumb { width: 66px; min-width: 0; text-align: center; }
    .session-thumb img { width: 66px; height: 44px; object-fit: cover; border-radius: 4px; display: block; }
    .session-thumb .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; }
    .in-popout .session-thumb, .in-popout .session-thumb img { width: 110px; }
    .in-popout .session-thumb img { height: 70px; }
    .rate-photo { width: 100%; height: 42vh; min-height: 200px; object-fit: contain; border-radius: 8px; background: #0f0f14; }
    .rate-empty { display: flex; align-items: center; justify-content: center; }
    .rate-name { font-size: 18px; }
    .rate-score { font-size: 18px; color: #c4b5fd; }
    .in-popout .rate-photo { height: 58vh; }
    .burst-big { width: 100%; max-height: 40vh; object-fit: contain; border-radius: 6px; background: #0f0f14; }
    .drop-over { outline: 2px dashed #a78bfa; outline-offset: -2px; }
    .stage-item img {
      width: 100%;
      height: 52px;
      object-fit: cover;
      border-radius: 4px;
      display: block;
    }
    .member-card {
      background: #171721;
      border: 1px solid #2e2e3c;
      border-left: 3px solid #475569;
      border-radius: 10px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      transition: border-color 140ms ease, background 140ms ease;
    }
    .member-card:hover { border-color: #424258; }
    .member-card:has(.tag-dropdown[open]) { position: relative; z-index: 20; }
    .member-card.tier-S { border-left-color: #f59e0b; background: linear-gradient(90deg, rgba(245, 158, 11, 0.08), #171721 38%); }
    .member-card.tier-A { border-left-color: #8b5cf6; background: linear-gradient(90deg, rgba(139, 92, 246, 0.08), #171721 38%); }
    .member-card.tier-B { border-left-color: #38bdf8; background: linear-gradient(90deg, rgba(56, 189, 248, 0.07), #171721 38%); }
    .member-card.tier-C { border-left-color: #94a3b8; }
    .member-card.tier-D { border-left-color: #52525b; }
    .session-progress { padding: 8px 10px; gap: 6px; }
    .toast-banner {
      position: absolute;
      left: 50%;
      bottom: 52px;
      transform: translateX(-50%) translateY(8px);
      z-index: 50;
      padding: 7px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      pointer-events: none;
      opacity: 0;
      transition: opacity 160ms ease, transform 160ms ease;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      background: #1f1f2b;
      border: 1px solid #3f3f52;
      color: #f4f4f5;
      max-width: calc(100% - 28px);
      text-align: center;
    }
    .drawer.in-popout .toast-banner { position: fixed; bottom: 22px; }
    .toast-banner.show { opacity: 1; transform: translateX(-50%) translateY(0); }
    .toast-banner.toast-ok { border-color: rgba(34, 197, 94, 0.55); color: #bbf7d0; background: #13221a; }
    .toast-banner.toast-warn { border-color: rgba(245, 158, 11, 0.55); color: #fde68a; background: #261f12; }
    .toast-banner.toast-err { border-color: rgba(239, 68, 68, 0.6); color: #fecaca; background: #291518; }
    .thumb-box {
      width: 52px;
      height: 64px;
      background: #0f0f14;
      border: 1px solid #2e2e38;
      border-radius: 6px;
      overflow: hidden;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      color: #71717a;
      cursor: pointer;
    }
    .thumb-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .tag-pill {
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10px;
      background: #23232e;
      border: 1px solid #383848;
      color: #d4d4d8;
      cursor: pointer;
    }
    .tag-pill.selected { background: #4c1d95; border-color: #8b5cf6; color: #f5f3ff; }
    .tag-dropdown { position: relative; display: inline-block; }
    .tag-dropdown-btn { list-style: none; user-select: none; }
    .tag-dropdown-btn::-webkit-details-marker { display: none; }
    .tag-dropdown[open] > .tag-dropdown-btn { border-color: #8b5cf6; color: #f5f3ff; background: rgba(139, 92, 246, 0.22); }
    .tag-dropdown-menu {
      position: absolute;
      left: 0;
      top: calc(100% + 4px);
      z-index: 25;
      min-width: 190px;
      max-height: 240px;
      overflow-y: auto;
      background: #1b1b26;
      border: 1px solid #3f3f52;
      border-radius: 8px;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.55);
    }
    .tag-dropdown-item {
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 4px 6px;
      border-radius: 5px;
      font-size: 11.5px;
      color: #e4e4e7;
      cursor: pointer;
    }
    .tag-dropdown-item:hover { background: #272736; }
    .tag-dropdown-item.selected { background: rgba(139, 92, 246, 0.22); color: #f5f3ff; }
    .tag-dropdown-input { width: 100% !important; margin-top: 3px; box-sizing: border-box; }
    .crop-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      background: #101015;
      border: 1px solid #2e2e3a;
      border-radius: 10px;
      padding: 10px;
    }
    .crop-canvas {
      border-radius: 12px;
      border: 2px solid #8b5cf6;
      cursor: grab;
      touch-action: none;
      max-width: 100%;
    }
    .crop-canvas:active { cursor: grabbing; }
    .preview-canvas {
      width: 100%;
      height: auto;
      border-radius: 10px;
      border: 1px solid #32323e;
      display: block;
    }
    .status-log {
      border-top: 1px solid #272730;
      background: #101015;
      padding: 7px 10px;
      max-height: 82px;
      overflow-y: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10.5px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .log-ok { color: #86efac; }
    .log-warn { color: #fde68a; }
    .log-err { color: #fca5a5; }
    .log-info { color: #a1a1aa; }
    .status-log:empty { display: none; }
    .split, .split-col { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .member-list { display: flex; flex-direction: column; gap: 10px; }
    .member-name-row { align-items: center; gap: 6px; flex-wrap: nowrap; }
    .member-meta-actions { display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0; }
    .member-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 5px;
      padding-top: 2px;
    }
    .member-action-group { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; }
    .member-action-group.secondary { margin-left: auto; }
    .rate-top-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .rate-progress { font-size: 11px; font-weight: 700; color: #c4b5fd; white-space: nowrap; }
    .export-sec-label {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #a1a1aa;
      margin-top: 2px;
    }
    .export-divider { height: 1px; background: #272735; margin: 2px 0; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      background: rgba(16, 185, 129, 0.18);
      border: 1px solid rgba(52, 211, 153, 0.45);
      color: #6ee7b7;
      white-space: nowrap;
    }
    .badge.sharp {
      position: absolute;
      top: 3px;
      left: 3px;
      background: rgba(120, 53, 15, 0.9);
      border-color: rgba(245, 158, 11, 0.75);
      color: #fef08a;
      font-size: 8.5px;
      padding: 1px 4px;
      pointer-events: none;
    }
    .badge.dup {
      position: absolute;
      top: 3px;
      right: 3px;
      background: rgba(30, 41, 59, 0.9);
      border-color: rgba(148, 163, 184, 0.55);
      color: #cbd5e1;
      font-size: 8.5px;
      padding: 1px 4px;
      pointer-events: none;
    }
    .preset-chip { display: inline-flex; align-items: center; gap: 2px; }
    .tier-btn.btn.sm { padding: 2px 7px; min-width: 26px; }
    .tier-btn-S:hover { border-color: rgba(245, 158, 11, 0.7); color: #fde047; }
    .tier-btn-A:hover { border-color: rgba(139, 92, 246, 0.7); color: #ddd6fe; }
    .tier-btn-B:hover { border-color: rgba(56, 189, 248, 0.7); color: #7dd3fc; }
    .tier-btn-C:hover { border-color: rgba(16, 185, 129, 0.7); color: #6ee7b7; }
    .tier-btn-D:hover { border-color: rgba(148, 163, 184, 0.65); color: #e2e8f0; }
    .tier-btn-S.active { background: rgba(245, 158, 11, 0.25); border-color: #f59e0b; color: #fef08a; }
    .tier-btn-A.active { background: rgba(139, 92, 246, 0.3); border-color: #a78bfa; color: #f5f3ff; }
    .tier-btn-B.active { background: rgba(14, 165, 233, 0.25); border-color: #38bdf8; color: #bae6fd; }
    .tier-btn-C.active { background: rgba(16, 185, 129, 0.25); border-color: #34d399; color: #a7f3d0; }
    .tier-btn-D.active { background: rgba(100, 116, 139, 0.32); border-color: #94a3b8; color: #f1f5f9; }
    input[type="text"].tag-input { width: 72px; padding: 2px 6px; font-size: 10px; }
    .sub-tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      background: #14141c;
      border: 1px solid #2a2a36;
      border-radius: 10px;
      padding: 3px;
    }
    .sub-tab {
      background: transparent;
      color: #a1a1aa;
      border: 1px solid transparent;
      border-radius: 7px;
      padding: 6px 8px;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .sub-tab:hover { color: #f4f4f5; background: #20202b; }
    .sub-tab.active {
      color: #f5f3ff;
      background: linear-gradient(135deg, rgba(139, 92, 246, 0.35), rgba(56, 189, 248, 0.22));
      border-color: rgba(139, 92, 246, 0.6);
    }
    .btn:focus-visible, .sub-tab:focus-visible, .cmp-chip:focus-visible, .stat-row-btn:focus-visible, .chip-arrow:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible {
      outline: 2px solid #8b5cf6;
      outline-offset: 1px;
    }
    .kfr-details {
      border: 1px solid #282838;
      border-radius: 8px;
      padding: 6px 8px;
      background: rgba(20, 20, 31, 0.55);
    }
    .kfr-details > summary {
      cursor: pointer;
      font-size: 11px;
      font-weight: 700;
      color: #c4b5fd;
      list-style: none;
      user-select: none;
    }
    .kfr-details > summary::before { content: '▸ '; color: #8b5cf6; }
    .kfr-details[open] > summary::before { content: '▾ '; }
    .kfr-details-body { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
    .preview-sticky { align-self: flex-start; }
    @media (min-width: 721px) {
      .preview-sticky { position: sticky; top: 8px; }
    }
    .hex-readout { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #a1a1aa; }
    .swatch-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .swatch-btn {
      width: 22px;
      height: 22px;
      border-radius: 6px;
      border: 1.5px solid rgba(255, 255, 255, 0.25);
      cursor: pointer;
      padding: 0;
    }
    .swatch-btn:hover { transform: scale(1.08); }
    .chip-idx { font-size: 9px; font-weight: 800; color: #8b5cf6; margin-right: 1px; }
    .chip-arrow:disabled { opacity: 0.28; cursor: default; }
    .empty-state { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
    }
    .kpi-card {
      background: linear-gradient(145deg, #1b1b26, #16161f);
      border: 1px solid #2d2d3d;
      border-radius: 10px;
      padding: 10px;
      text-align: center;
      transition: border-color 0.15s ease, transform 0.15s ease;
    }
    .kpi-card:hover { border-color: rgba(139, 92, 246, 0.55); transform: translateY(-1px); }
    .kpi-val { font-size: 17px; font-weight: 800; color: #f8fafc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .kpi-lbl { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #a1a1aa; margin-top: 2px; }
    .stat-row { display: flex; flex-direction: column; gap: 3px; }
    .stat-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; }
    .stat-num { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; color: #d4d4d8; }
    .stat-bar-track { height: 7px; border-radius: 999px; background: #232330; overflow: hidden; }
    .stat-bar-fill { height: 100%; border-radius: 999px; background: #8b5cf6; transition: width 0.25s ease; }
    .stat-bar-fill.tier-s { background: linear-gradient(90deg, #f59e0b, #fde047); }
    .stat-bar-fill.tier-a { background: linear-gradient(90deg, #8b5cf6, #c4b5fd); }
    .stat-bar-fill.tier-b { background: linear-gradient(90deg, #0ea5e9, #7dd3fc); }
    .stat-bar-fill.tier-c { background: linear-gradient(90deg, #10b981, #6ee7b7); }
    .stat-bar-fill.tier-d { background: linear-gradient(90deg, #64748b, #94a3b8); }
    .stat-bar-fill.tag-fill { background: linear-gradient(90deg, #38bdf8, #8b5cf6); }
    .tier-pill {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.03em;
      background: #272735;
      color: #f4f4f5;
    }
    .tier-pill.tier-s { background: rgba(250, 204, 21, 0.22); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.45); }
    .tier-pill.tier-a { background: rgba(139, 92, 246, 0.22); color: #c4b5fd; border: 1px solid rgba(139, 92, 246, 0.45); }
    .tier-pill.tier-b { background: rgba(14, 165, 233, 0.22); color: #7dd3fc; border: 1px solid rgba(14, 165, 233, 0.45); }
    .tier-pill.tier-c { background: rgba(16, 185, 129, 0.22); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.45); }
    .tier-pill.tier-d { background: rgba(100, 116, 139, 0.25); color: #cbd5e1; border: 1px solid rgba(100, 116, 139, 0.45); }
    .delta-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      border-radius: 999px;
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.02em;
      margin-left: 3px;
    }
    .delta-pill.delta-up { background: rgba(34, 197, 94, 0.2); color: #86efac; border: 1px solid rgba(34, 197, 94, 0.45); }
    .delta-pill.delta-down { background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45); }
    .delta-pill.delta-flat { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.35); }
    .stat-row-btn {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 4px 5px;
      margin: 0 -5px;
      width: calc(100% + 10px);
      text-align: left;
      color: inherit;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .stat-row-btn:hover { background: rgba(139, 92, 246, 0.1); border-color: rgba(139, 92, 246, 0.25); }
    .stat-row-btn.active { background: rgba(139, 92, 246, 0.16); border-color: rgba(139, 92, 246, 0.45); }
    .best-gallery { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-top: 6px; }
    .best-tile {
      display: flex;
      flex-direction: column;
      gap: 3px;
      background: #14141f;
      border: 1px solid #2b2b3d;
      border-radius: 8px;
      padding: 4px;
      font-size: 10px;
    }
    .best-thumb { width: 100%; aspect-ratio: 3 / 4; object-fit: cover; border-radius: 6px; background: #1e1e2b; }
    .cmp-picker { display: flex; flex-wrap: wrap; gap: 5px; max-height: 112px; overflow-y: auto; }
    .cmp-chip {
      background: #1d1d29;
      color: #d4d4d8;
      border: 1px solid #323244;
      border-radius: 999px;
      padding: 3px 9px;
      font-size: 10.5px;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .cmp-chip:hover { border-color: #8b5cf6; color: #f8fafc; }
    .cmp-chip.active { background: rgba(139, 92, 246, 0.28); border-color: #a78bfa; color: #f5f3ff; font-weight: 700; }
    .cmp-grid { display: grid; gap: 8px; }
    .cmp-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .cmp-hdr {
      background: #191924;
      border: 1px solid #2b2b3b;
      border-radius: 8px;
      padding: 6px 8px;
      font-size: 11px;
    }
    .cmp-tile {
      background: #171720;
      border: 1px solid #292938;
      border-radius: 8px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .cmp-thumb { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; display: block; background: #101016; }
    .cmp-empty { display: flex; align-items: center; justify-content: center; font-size: 10px; color: #71717a; }
    .cmp-info { padding: 6px; display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; }
    .order-chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .order-chip {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      background: #1c1c26;
      border: 1px solid #303040;
      border-radius: 999px;
      padding: 2px 5px;
      font-size: 10.5px;
      color: #f4f4f5;
    }
    .chip-arrow {
      background: transparent;
      border: none;
      color: #a78bfa;
      cursor: pointer;
      padding: 0 2px;
      font-size: 11px;
      line-height: 1;
    }
    .chip-arrow:disabled { opacity: 0.25; cursor: default; }
    .chip-arrow:not(:disabled):hover { color: #fde047; }
    .folder-name { font-weight: 700; color: #c4b5fd; overflow-wrap: anywhere; }

    /* Separate window: bigger controls, and two columns when there is room */
    .in-popout { font-size: 13px; }
    .in-popout .top-bar { padding: 12px 16px; }
    .in-popout .brand { font-size: 17px; }
    .in-popout .tab-btn { font-size: 14px; padding: 12px 6px; }
    .in-popout .body { padding: 14px 16px; gap: 14px; }
    .in-popout .split, .in-popout .split-col, .in-popout .member-list { gap: 14px; }
    .in-popout .card { padding: 14px; gap: 10px; }
    .in-popout .member-card { padding: 12px; gap: 10px; }
    .in-popout .member-card strong { font-size: 15px; }
    .in-popout .btn { font-size: 13px; padding: 7px 13px; }
    .in-popout .btn.sm { font-size: 12px; padding: 5px 9px; }
    .in-popout .tier-btn.btn.sm { min-width: 32px; padding: 5px 8px; }
    .in-popout .tag-pill { font-size: 12px; padding: 4px 10px; }
    .in-popout input[type="text"], .in-popout input[type="number"], .in-popout select { font-size: 13px; padding: 7px 9px; }
    .in-popout input[type="text"].tag-input { width: 90px; font-size: 12px; padding: 4px 8px; }
    .in-popout input[type="checkbox"] { width: 16px; height: 16px; }
    .in-popout label.field, .in-popout .muted { font-size: 12px; }
    .in-popout .thumb-box { width: 108px; height: 136px; }
    .in-popout .stage-item { flex-basis: 156px; }
    .in-popout .stage-item img { width: 146px; height: 84px; }
    .in-popout .library-grid { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
    .in-popout .status-log { max-height: 56px; padding: 8px 16px; font-size: 11.5px; }
    .in-popout .preview-canvas { max-width: 780px; }
    .popout-size-btn { display: none; }
    .in-popout .popout-size-btn { display: inline-flex; }
    .burst-layout, .rate-layout, .crop-layout { display: flex; flex-direction: column; gap: 10px; }
    .rate-photo-col, .rate-ctrl-col { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .grid-meta-3 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grid-meta-3 > :last-child { grid-column: 1 / -1; }
    .filter-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .sessions-grid { display: flex; flex-direction: column; gap: 8px; }
    .crop-canvas { max-width: 100%; height: auto; }
    @media (min-width: 720px) {
      .in-popout .split {
        display: grid;
        grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
        align-items: start;
      }
      .in-popout .split.even { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
      .in-popout .split.export-split { grid-template-columns: minmax(320px, 440px) minmax(0, 1fr); }
      .in-popout .split-col.sticky { position: sticky; top: 0; }
      .in-popout .staging-strip { flex-wrap: wrap; overflow-x: hidden; max-height: 290px; overflow-y: auto; }
      .in-popout .rate-layout {
        display: grid;
        grid-template-columns: minmax(280px, 5fr) minmax(300px, 6fr);
        gap: 18px;
        align-items: start;
      }
      .in-popout .rate-photo { height: 64vh; max-height: 68vh; object-fit: contain; width: 100%; }
      .in-popout .crop-layout {
        display: grid;
        grid-template-columns: minmax(0, auto) minmax(220px, 1fr);
        gap: 18px;
        align-items: center;
        width: 100%;
      }
      .in-popout .burst-layout {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
        gap: 12px;
        align-items: start;
      }
      .in-popout .burst-big { max-height: 56vh; }
      .in-popout .cmp-hdr { position: sticky; top: 0; z-index: 2; background: #1c1c26; padding: 6px 8px; border-radius: 6px; }
      .in-popout .kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    @media (min-width: 980px) {
      .in-popout .grid-meta-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .in-popout .grid-meta-3 > :last-child { grid-column: auto; }
      .in-popout .filter-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .in-popout .stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
    }
    @media (min-width: 1100px) {
      .in-popout .member-list { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; }
      .in-popout .sessions-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
    }
    @media (min-width: 1550px) {
      .in-popout .member-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .in-popout .sessions-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
  `;
  shadow.appendChild(styleEl);

  const pillBtn = el('button', 'pill', 'Fits');
  pillBtn.type = 'button';
  pillBtn.title = 'Open K-Pop Fit Rater (Alt+Shift+F)';
  shadow.appendChild(pillBtn);

  const drawer = el('div', 'drawer hidden');
  shadow.appendChild(drawer);

  const topBar = el('div', 'top-bar');
  const brand = el('div', 'brand', 'K-Pop Fit Rater');
  brand.appendChild(el('span', 'version', `v${SCRIPT_VERSION}`));
  const topActions = el('div', 'row');
  const undoBtn = el('button', 'btn sm', 'Undo');
  undoBtn.type = 'button';
  undoBtn.disabled = true;
  undoBtn.title = 'Nothing to undo';
  const wideBtn = el('button', 'btn sm popout-size-btn', 'Wide');
  wideBtn.type = 'button';
  wideBtn.title = 'Resize pop-out window to comfortable wide view (1360×940)';
  const maxBtn = el('button', 'btn sm popout-size-btn', 'Max');
  maxBtn.type = 'button';
  maxBtn.title = 'Expand pop-out window to fill this monitor';
  const popoutBtn = el('button', 'btn sm popout-btn', '↗ Pop Out');
  popoutBtn.type = 'button';
  popoutBtn.title = 'Pop out K-Pop Fit Rater into a separate window';
  const closeBtn = el('button', 'btn sm', 'Hide');
  closeBtn.type = 'button';
  topActions.appendChild(undoBtn);
  topActions.appendChild(wideBtn);
  topActions.appendChild(maxBtn);
  topActions.appendChild(popoutBtn);
  topActions.appendChild(closeBtn);
  topBar.appendChild(brand);
  topBar.appendChild(topActions);
  drawer.appendChild(topBar);

  const tabBar = el('div', 'tabs');
  const tabDefs = [
    ['session', 'Session'],
    ['sessions', 'History'],
    ['members', 'Members'],
    ['library', 'Library'],
    ['export', 'Export'],
    ['settings', 'Settings'],
  ];
  const tabButtons = {};
  for (const [id, label] of tabDefs) {
    const b = el('button', 'tab-btn', label);
    b.type = 'button';
    b.addEventListener('click', () => {
      openTagDropdownId = '';
      activeTab = id;
      renderActiveTab();
    });
    tabButtons[id] = b;
    tabBar.appendChild(b);
  }
  drawer.appendChild(tabBar);

  const banner = el('div', 'banner hidden');
  const bannerText = el('span', '');
  const bannerReloadBtn = el('button', 'btn sm', 'Reload');
  bannerReloadBtn.type = 'button';
  const bannerOverwriteBtn = el('button', 'btn sm danger', 'Force Save');
  bannerOverwriteBtn.type = 'button';
  const bannerBtns = el('div', 'row');
  bannerBtns.appendChild(bannerReloadBtn);
  bannerBtns.appendChild(bannerOverwriteBtn);
  banner.appendChild(bannerText);
  banner.appendChild(bannerBtns);
  drawer.appendChild(banner);

  const pageBar = el('div', 'banner page-bar hidden');
  const pageBarText = el('span', '');
  const pageBarBtn = el('button', 'btn sm primary', '');
  pageBarBtn.type = 'button';
  pageBar.appendChild(pageBarText);
  pageBar.appendChild(pageBarBtn);
  drawer.appendChild(pageBar);

  const bodyEl = el('div', 'body');
  drawer.appendChild(bodyEl);

  const statusLogEl = el('div', 'status-log');
  drawer.appendChild(statusLogEl);

  document.documentElement.appendChild(host);

  let drawerToastEl = null;
  let drawerToastTimer = null;
  function showDrawerToast(message, level) {
    if (!drawerOpen || !drawer) return;
    if (!drawerToastEl) {
      drawerToastEl = el('div', 'toast-banner');
      drawer.appendChild(drawerToastEl);
    }
    drawerToastEl.textContent = message;
    drawerToastEl.className = `toast-banner toast-${level || 'info'} show`;
    if (drawerToastTimer !== null) cancelTimer(drawerToastTimer);
    drawerToastTimer = trackTimeout(() => {
      if (drawerToastEl) drawerToastEl.classList.remove('show');
      drawerToastTimer = null;
    }, 2400);
  }

  function logStatus(message, level) {
    if (settings.logLevel === 'problems' && level !== 'warn' && level !== 'err') return;
    const line = el('div', `log-${level || 'info'}`, `[${new Date().toLocaleTimeString()}] ${message}`);
    statusLogEl.prepend(line);
    while (statusLogEl.childElementCount > 40) statusLogEl.lastElementChild.remove();
    if (level === 'ok' || level === 'warn' || level === 'err') showDrawerToast(message, level);
  }

  addListener(drawer, 'click', (e) => {
    if (!openTagDropdownId) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const inside = path.some((n) => n && n.classList && n.classList.contains('tag-dropdown'));
    if (!inside) {
      openTagDropdownId = '';
      renderActiveTab();
    }
  });

  function renderPageBar() {
    const show = Boolean(session && pageVideoId && pageVideoId !== session.videoId);
    pageBar.classList.toggle('hidden', !show);
    if (!show) return;
    const meta = readLiveVideoMeta(pageVideoId);
    pageBarText.textContent = `Now playing: ${(meta && meta.title) || 'another video'}`;
    pageBarText.title = (meta && meta.title) || '';
    pageBarBtn.textContent = pageHasSaved ? 'Open saved session' : 'Start new session';
  }

  // Rebuilding a tab empties it, so put the scroll position back afterwards. Some content
  // (library, cropper) arrives a moment later, so hold the position until it settles or the
  // person scrolls.
  const SCROLL_HOLD_MS = 1000;
  let scrollTarget = null;
  let scrollHoldTimer = null;

  function releaseScroll() {
    scrollTarget = null;
    if (scrollHoldTimer !== null) {
      cancelTimer(scrollHoldTimer);
      scrollHoldTimer = null;
    }
  }

  function holdScroll(top) {
    releaseScroll();
    scrollTarget = top;
    bodyEl.scrollTop = top;
    scrollHoldTimer = trackTimeout(releaseScroll, SCROLL_HOLD_MS);
  }

  function rememberScroll() {
    if (renderedView) scrollByView.set(renderedView, scrollTarget === null ? bodyEl.scrollTop : scrollTarget);
    releaseScroll();
  }

  // Call before the panel is hidden or moved, because the browser resets its scroll position
  function parkScroll() {
    rememberScroll();
    renderedView = '';
  }

  const scrollObserver = new MutationObserver(() => {
    if (scrollTarget !== null) bodyEl.scrollTop = scrollTarget;
  });
  scrollObserver.observe(bodyEl, { childList: true, subtree: true });
  cleanupCallbacks.push(() => scrollObserver.disconnect());
  for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
    bodyEl.addEventListener(type, releaseScroll, { passive: true, capture: true });
  }

  function renderStatusBanner() {
    if (conflictWarning) {
      banner.classList.remove('hidden');
      bannerText.textContent = conflictWarning;
    } else {
      banner.classList.add('hidden');
    }
  }

  let pillRafId = 0;
  let observedPlayer = null;
  let playerAttrObserver = null;
  let playerHoverCleanups = [];

  function detachPlayerObservers() {
    if (playerAttrObserver) {
      playerAttrObserver.disconnect();
      playerAttrObserver = null;
    }
    while (playerHoverCleanups.length > 0) {
      const fn = playerHoverCleanups.pop();
      try { fn(); } catch (_) { /* ignore */ }
    }
    observedPlayer = null;
  }

  function attachPlayerObservers(player) {
    if (player === observedPlayer) return;
    detachPlayerObservers();
    if (!player) return;
    observedPlayer = player;
    if (typeof MutationObserver === 'function') {
      playerAttrObserver = new MutationObserver(schedulePillPosition);
      playerAttrObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
    }
    const onEnter = () => schedulePillPosition();
    const onLeave = () => schedulePillPosition();
    player.addEventListener('pointerenter', onEnter, { passive: true });
    player.addEventListener('pointerleave', onLeave, { passive: true });
    playerHoverCleanups.push(() => {
      player.removeEventListener('pointerenter', onEnter);
      player.removeEventListener('pointerleave', onLeave);
    });
  }

  function updatePillPosition() {
    pillRafId = 0;
    if (drawerOpen || document.fullscreenElement) return;
    const gatkamHud = document.getElementById('gatkam-top-hud');
    const player = document.getElementById('movie_player');
    attachPlayerObservers(player);

    if (gatkamHud) {
      const gRect = gatkamHud.getBoundingClientRect();
      if (gRect.width > 0 && gRect.height > 0 && gRect.bottom > 0 && gRect.top < window.innerHeight) {
        const pillW = pillBtn.offsetWidth || 44;
        const targetLeft = Math.round(gRect.right + 8);
        const clampedLeft = Math.max(4, Math.min(targetLeft, window.innerWidth - pillW - 4));
        pillBtn.style.top = `${Math.max(4, Math.round(gRect.top))}px`;
        pillBtn.style.left = `${clampedLeft}px`;
        pillBtn.style.right = 'auto';
        pillBtn.style.bottom = 'auto';
      } else {
        pillBtn.style.top = '12px';
        pillBtn.style.right = '16px';
        pillBtn.style.left = 'auto';
        pillBtn.style.bottom = 'auto';
      }
    } else if (player) {
      const pRect = player.getBoundingClientRect();
      if (pRect.width > 0 && pRect.height > 0 && pRect.bottom > 48 && pRect.top < window.innerHeight) {
        pillBtn.style.top = `${Math.max(4, Math.round(pRect.top + 12))}px`;
        pillBtn.style.right = `${Math.max(12, Math.round(window.innerWidth - pRect.right + 12))}px`;
        pillBtn.style.left = 'auto';
        pillBtn.style.bottom = 'auto';
      } else {
        pillBtn.style.top = '12px';
        pillBtn.style.right = '16px';
        pillBtn.style.left = 'auto';
        pillBtn.style.bottom = 'auto';
      }
    } else {
      pillBtn.style.top = '12px';
      pillBtn.style.right = '16px';
      pillBtn.style.left = 'auto';
      pillBtn.style.bottom = 'auto';
    }

    const isAutohide = Boolean(player && player.classList.contains('ytp-autohide') && !player.matches(':hover'));
    pillBtn.classList.toggle('is-idle', isAutohide);
  }

  function schedulePillPosition() {
    if (pillRafId) return;
    pillRafId = requestAnimationFrame(updatePillPosition);
  }

  cleanupCallbacks.push(() => {
    if (pillRafId) {
      cancelAnimationFrame(pillRafId);
      pillRafId = 0;
    }
    detachPlayerObservers();
  });

  let popoutWindow = null;
  let popoutSyncTimer = null;
  let popoutDocking = false;
  let openTagDropdownId = '';
  let libraryStatusFilter = 'all'; // 'all' | 'library' | 'member' | 'staging'

  function isPopoutOpen() {
    try {
      return Boolean(popoutWindow && !popoutWindow.closed);
    } catch (_) {
      return false;
    }
  }

  function updatePopoutBtnLabel() {
    const popped = isPopoutOpen();
    popoutBtn.textContent = popped ? '↙ Dock' : '↗ Pop Out';
    popoutBtn.title = popped
      ? 'Dock K-Pop Fit Rater back onto the YouTube page'
      : 'Pop out K-Pop Fit Rater into a separate window';
    wideBtn.style.display = popped ? '' : 'none';
    maxBtn.style.display = popped ? '' : 'none';
  }

  function resizePopoutTo(mode) {
    if (!isPopoutOpen()) return;
    try {
      const sc = popoutWindow.screen || youtubeScreen();
      const sx = sc.availLeft || 0;
      const sy = sc.availTop || 0;
      const sw = sc.availWidth || 1280;
      const sh = sc.availHeight || 800;
      const w = mode === 'max' ? sw : Math.max(360, Math.min(1360, sw - 40));
      const h = mode === 'max' ? sh : Math.max(360, Math.min(940, sh - 80));
      const x = mode === 'max' ? sx : Math.round(sx + Math.max(0, (sw - w) / 2));
      const y = mode === 'max' ? sy : Math.round(sy + Math.max(0, (sh - h) / 2));
      popoutWindow.resizeTo(w, h);
      popoutWindow.moveTo(x, y);
      trackTimeout(savePopoutPlace, 250);
    } catch (_) {
      logStatus('Could not resize pop-out window (browser blocked it).', 'warn');
    }
  }

  // Merges into the stored settings, so another tab's changes aren't undone
  function patchSettings(patch) {
    Object.assign(settings, patch);
    RosterStore.saveSettings({ ...RosterStore.getSettings(), ...patch });
  }

  // The position the window settled in after opening. Only later changes are the person's.
  let popoutBaseline = null;
  let popoutBeforeUnload = null;

  function readPopoutPlace() {
    const { screenX: x, screenY: y, innerWidth: w, innerHeight: h } = popoutWindow;
    return { x, y, w, h };
  }

  function savePopoutPlace() {
    if (!isPopoutOpen() || !popoutBaseline) return;
    try {
      const now = readPopoutPlace();
      // Windows reports a far-off position while a window is minimized
      if (popoutWindow.document.hidden || now.x < -20000 || now.w < 320 || now.h < 320) return;
      const moved = now.x !== popoutBaseline.x || now.y !== popoutBaseline.y;
      const resized = now.w !== popoutBaseline.w || now.h !== popoutBaseline.h;
      if (!moved && !resized) return;
      const old = settings.popoutPlace || {};
      patchSettings({ popoutPlace: moved ? now : { ...old, w: now.w, h: now.h } });
      popoutBaseline = now;
    } catch (_) {
      // Ignore cross-window errors during teardown
    }
  }

  function youtubeScreen() {
    const sc = window.screen;
    return { x: sc.availLeft || 0, y: sc.availTop || 0, w: sc.availWidth, h: sc.availHeight };
  }

  // Browsers may ignore the requested position, so check it and try once more
  function settlePopout(win, target) {
    const isOff = () => Math.abs(win.screenX - target.x) > 60 || Math.abs(win.screenY - target.y) > 60;
    const finish = () => {
      if (win !== popoutWindow || !isPopoutOpen()) return;
      popoutBaseline = readPopoutPlace();
      const at = win.screenX + win.outerWidth / 2;
      const want = target.x + target.w / 2;
      const sc = youtubeScreen();
      const onYoutube = (x) => x >= sc.x && x < sc.x + sc.w;
      if (isOff() && onYoutube(at) !== onYoutube(want)) {
        logStatus('Your browser put the window on a different monitor. Settings > Window can allow the right one.', 'warn');
      }
    };
    trackTimeout(() => {
      if (win !== popoutWindow || !isPopoutOpen()) return;
      if (!isOff()) {
        finish();
        return;
      }
      try { win.moveTo(target.x, target.y); } catch (_) { /* ignore */ }
      trackTimeout(finish, 400);
    }, 400);
  }

  function dockBack(opts) {
    if (popoutDocking) return;
    popoutDocking = true;
    const hideDrawer = Boolean(opts && opts.hideDrawer);
    parkScroll();
    try {
      if (popoutSyncTimer) {
        cancelTimer(popoutSyncTimer);
        popoutSyncTimer = null;
      }
      const win = popoutWindow;
      if (win && !win.closed) savePopoutPlace();
      popoutWindow = null;
      popoutBaseline = null;
      if (win) {
        try { win.removeEventListener('keydown', handleGlobalKeydown, true); } catch (_) { /* ignore */ }
        if (popoutBeforeUnload) {
          try { win.removeEventListener('beforeunload', popoutBeforeUnload); } catch (_) { /* ignore */ }
          popoutBeforeUnload = null;
        }
        try { if (!win.closed) win.close(); } catch (_) { /* ignore */ }
      }
      drawer.classList.remove('in-popout');
      try {
        document.adoptNode(drawer);
      } catch (_) { /* ignore */ }
      if (drawer.parentNode !== shadow) shadow.appendChild(drawer);
      updatePopoutBtnLabel();
      if (hideDrawer) {
        if (activeHotkeyRecord) activeHotkeyRecord();
        drawerOpen = false;
        drawer.classList.add('hidden');
        pillBtn.style.display = '';
        schedulePillPosition();
      } else {
        drawerOpen = true;
        drawer.classList.remove('hidden');
        pillBtn.style.display = 'none';
        renderActiveTab();
      }
    } finally {
      popoutDocking = false;
    }
  }

  function openPopout() {
    if (isPopoutOpen()) {
      try { popoutWindow.focus(); } catch (_) { /* ignore */ }
      return true;
    }
    const page = {
      x: typeof window.screenLeft === 'number' ? window.screenLeft : 0,
      w: window.outerWidth || 1200,
    };
    settings.popoutPlace = RosterStore.getSettings().popoutPlace; // Another tab may have moved it
    const target = popoutRect(settings.popoutPosition, settings.popoutPlace, page, youtubeScreen());

    let win = null;
    try {
      win = window.open(
        '',
        'kfr_popout_window',
        `width=${target.w},height=${target.h},left=${target.x},top=${target.y},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`
      );
    } catch (_) {
      win = null;
    }
    if (!win || !win.document) {
      logStatus('Pop-out blocked by browser. Allow pop-ups for youtube.com and retry.', 'warn');
      return false;
    }
    popoutWindow = win;
    popoutBaseline = null;
    patchSettings({ poppedOut: true });
    settlePopout(win, target);
    const pDoc = win.document;
    pDoc.title = 'K-Pop Fit Rater';
    if (!pDoc.head) pDoc.documentElement.appendChild(pDoc.createElement('head'));
    if (!pDoc.body) pDoc.documentElement.appendChild(pDoc.createElement('body'));

    const existingStyle = pDoc.getElementById('kfr-popout-style');
    if (existingStyle) existingStyle.remove();
    const pStyle = pDoc.createElement('style');
    pStyle.id = 'kfr-popout-style';
    pStyle.textContent = `
      html, body {
        margin: 0;
        padding: 0;
        background: #141419;
        color: #f4f4f5;
        font-family: ${FONT_STACK};
        font-size: 12px;
        line-height: 1.4;
        height: 100vh;
        overflow: hidden;
      }
      ${styleEl.textContent}
    `;
    pDoc.head.appendChild(pStyle);

    parkScroll();
    drawer.classList.remove('hidden');
    drawer.classList.add('in-popout');
    try {
      pDoc.adoptNode(drawer);
    } catch (_) { /* ignore */ }
    pDoc.body.appendChild(drawer);

    drawerOpen = true;
    pillBtn.style.display = 'none';
    updatePopoutBtnLabel();
    renderActiveTab();

    try {
      win.addEventListener('keydown', handleGlobalKeydown, true);
      popoutBeforeUnload = () => {
        savePopoutPlace();
        dockBack({ hideDrawer: true });
      };
      win.addEventListener('beforeunload', popoutBeforeUnload);
    } catch (_) { /* ignore */ }

    if (popoutSyncTimer) cancelTimer(popoutSyncTimer);
    popoutSyncTimer = trackInterval(() => {
      if (!isPopoutOpen()) dockBack({ hideDrawer: true });
      else savePopoutPlace();
    }, 1500);
    logStatus('Popped out to separate window.', 'info');
    return true;
  }

  cleanupCallbacks.push(() => {
    if (isPopoutOpen()) dockBack({ hideDrawer: true });
    else if (popoutSyncTimer) {
      cancelTimer(popoutSyncTimer);
      popoutSyncTimer = null;
    }
  });

  function toggleDrawer(force) {
    const next = typeof force === 'boolean' ? force : !drawerOpen;
    if (isPopoutOpen()) {
      if (next) {
        try { popoutWindow.focus(); } catch (_) { /* ignore */ }
      } else {
        dockBack({ hideDrawer: true });
      }
      return;
    }
    const asWindow = settings.openAs === 'window' || (settings.openAs === 'last' && settings.poppedOut);
    const mayOpen = !navigator.userActivation || navigator.userActivation.isActive;
    if (next && !drawerOpen && asWindow && mayOpen && openPopout()) return;
    if (!next && drawerOpen) {
      if (activeHotkeyRecord) activeHotkeyRecord();
      parkScroll();
    }
    drawerOpen = next;
    drawer.classList.toggle('hidden', !drawerOpen);
    pillBtn.style.display = drawerOpen ? 'none' : '';
    if (drawerOpen) renderActiveTab();
    else schedulePillPosition();
  }

  function applyLook() {
    drawer.style.setProperty('--kfr-width', `${settings.panelWidth}px`);
    drawer.style.setProperty('--kfr-zoom', String(settings.textSize));
  }

  // Two groups of cards: stacked in the panel, side by side in a wide separate window
  function addSplit(variant) {
    const split = el('div', `split ${variant || ''}`);
    const cols = [el('div', 'split-col'), el('div', 'split-col')];
    split.append(...cols);
    bodyEl.appendChild(split);
    return cols;
  }

  let renderToken = 0;

  // --- Cropper Component ---
  let activeCropRedraw = null;

  function handleCropKeys(event) {
    if (!drawerOpen || activeTab !== 'session' || !cropMemberId || !session) return false;
    const member = session.members[cropMemberId];
    if (!member || !member.frameId) return false;
    const key = event.key;
    const step = event.shiftKey ? 0.05 : 0.01;
    const c = normalizeCrop(member.crop);
    let changed = false;
    if (key === 'ArrowLeft') { member.crop = normalizeCrop({ ...c, fx: c.fx - step }); changed = true; }
    else if (key === 'ArrowRight') { member.crop = normalizeCrop({ ...c, fx: c.fx + step }); changed = true; }
    else if (key === 'ArrowUp') { member.crop = normalizeCrop({ ...c, fy: c.fy - step }); changed = true; }
    else if (key === 'ArrowDown') { member.crop = normalizeCrop({ ...c, fy: c.fy + step }); changed = true; }
    else if (key === '+' || key === '=') { member.crop = normalizeCrop({ ...c, zoom: c.zoom + 0.1 }); changed = true; }
    else if (key === '-' || key === '_') { member.crop = normalizeCrop({ ...c, zoom: c.zoom - 0.1 }); changed = true; }
    else if (key === '0') { member.crop = { fx: 0.5, fy: 0.35, zoom: 1 }; changed = true; }
    else if (key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const withPhotos = session.order.filter((id) => session.members[id] && session.members[id].frameId);
      const curIdx = withPhotos.indexOf(cropMemberId);
      const nextId = curIdx >= 0 && curIdx + 1 < withPhotos.length ? withPhotos[curIdx + 1] : '';
      cropMemberId = nextId;
      activeCropRedraw = null;
      renderActiveTab();
      return true;
    }
    if (!changed) return false;
    event.preventDefault();
    event.stopPropagation();
    if (typeof activeCropRedraw === 'function') activeCropRedraw();
    scheduleSave();
    return true;
  }

  async function renderCropper(container, member, token) {
    let frame;
    try {
      frame = await SessionStore.getFrame(member.frameId);
    } catch (err) {
      if (token !== renderToken) return;
      container.appendChild(el('div', 'muted', `Could not load frame: ${err.message}`));
      return;
    }
    if (token !== renderToken) return;
    if (!frame || !(frame.blob instanceof Blob)) {
      container.appendChild(el('div', 'muted', 'Frame image missing from IndexedDB.'));
      return;
    }
    let img;
    try {
      img = await loadImageFromBlob(frame.blob);
    } catch (err) {
      if (token !== renderToken) return;
      container.appendChild(el('div', 'muted', `Could not decode frame image: ${err.message}`));
      return;
    }
    if (token !== renderToken || !session) return;
    const layoutCount = settings.includeMissing
      ? session.order.filter((id) => Boolean(session.members[id])).length
      : session.order.filter((id) => session.members[id] && session.members[id].frameId).length;
    const layout = solveGrid(Math.max(1, layoutCount), settings.cardAspect, settings.cardColumns);
    const aspect = layout.tileAspect;

    const previewW = isPopoutOpen() ? Math.round(Math.min(540, 620 * aspect)) : 280;
    const previewH = Math.round(previewW / aspect);

    const wrap = el('div', 'crop-wrap');
    const hdr = el('div', 'row-between');
    hdr.style.width = '100%';
    hdr.appendChild(el('strong', '', `Crop: ${member.name}`));
    const doneBtn = el('button', 'btn sm primary', 'Done');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', () => {
      cropMemberId = '';
      activeCropRedraw = null;
      renderActiveTab();
    });
    hdr.appendChild(doneBtn);
    wrap.appendChild(hdr);

    const cropLayout = el('div', 'crop-layout');
    const canvas = document.createElement('canvas');
    canvas.className = 'crop-canvas';
    canvas.width = previewW;
    canvas.height = previewH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      wrap.appendChild(el('div', 'muted', 'Canvas 2D context unavailable.'));
      container.appendChild(wrap);
      return;
    }
    cropLayout.appendChild(canvas);

    const ctrlSide = el('div', 'rate-ctrl-col');
    const zoomLabel = el('div', 'muted', '');
    const controls = el('div', 'row');
    const zoomRange = document.createElement('input');
    zoomRange.type = 'range';
    zoomRange.min = '1';
    zoomRange.max = '4';
    zoomRange.step = '0.05';
    zoomRange.value = String(normalizeCrop(member.crop).zoom);
    zoomRange.style.width = '160px';

    const resetBtn = el('button', 'btn sm', 'Reset');
    resetBtn.type = 'button';
    controls.appendChild(el('span', 'muted', 'Zoom'));
    controls.appendChild(zoomRange);
    controls.appendChild(resetBtn);
    ctrlSide.appendChild(controls);
    ctrlSide.appendChild(zoomLabel);
    ctrlSide.appendChild(el('div', 'muted', 'Drag to pan · Arrows nudge (Shift fast) · +/- zoom · 0 reset · Enter next'));
    cropLayout.appendChild(ctrlSide);
    wrap.appendChild(cropLayout);

    const draw = () => {
      const c = normalizeCrop(member.crop);
      const imgW = img.naturalWidth || img.width;
      const imgH = img.naturalHeight || img.height;
      if (!imgW || !imgH) return;
      const sr = sourceRect(imgW, imgH, aspect, c);
      ctx.clearRect(0, 0, previewW, previewH);
      ctx.drawImage(img, sr.sx, sr.sy, sr.sw, sr.sh, 0, 0, previewW, previewH);
      zoomRange.value = String(c.zoom);
      zoomLabel.textContent = `${c.zoom.toFixed(2)}× · fx ${c.fx.toFixed(2)} · fy ${c.fy.toFixed(2)}`;
    };

    const pointers = new Map();
    let lastPinchDist = null;
    let lastX = 0;
    let lastY = 0;

    function getPinchDist() {
      const pts = Array.from(pointers.values());
      if (pts.length < 2) return null;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }

    canvas.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      lastX = e.clientX;
      lastY = e.clientY;
      lastPinchDist = pointers.size >= 2 ? getPinchDist() : null;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const c = normalizeCrop(member.crop);

      if (pointers.size >= 2) {
        const dist = getPinchDist();
        if (lastPinchDist && dist) {
          const factor = dist / lastPinchDist;
          member.crop = normalizeCrop({ ...c, zoom: c.zoom * factor });
          draw();
          scheduleSave();
        }
        lastPinchDist = dist;
        return;
      }

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const sensitivity = 0.0028 / c.zoom;
      member.crop = normalizeCrop({
        fx: c.fx - dx * sensitivity,
        fy: c.fy - dy * sensitivity,
        zoom: c.zoom,
      });
      draw();
      scheduleSave();
    });
    const endDrag = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinchDist = null;
      if (pointers.size === 1) {
        const remaining = Array.from(pointers.values())[0];
        lastX = remaining.x;
        lastY = remaining.y;
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const c = normalizeCrop(member.crop);
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      member.crop = normalizeCrop({ ...c, zoom: c.zoom + delta });
      draw();
      scheduleSave();
    }, { passive: false });

    zoomRange.addEventListener('input', () => {
      const c = normalizeCrop(member.crop);
      member.crop = normalizeCrop({ ...c, zoom: Number(zoomRange.value) });
      draw();
      scheduleSave();
    });

    resetBtn.addEventListener('click', () => {
      member.crop = { fx: 0.5, fy: 0.35, zoom: 1 };
      draw();
      scheduleSave();
    });

    activeCropRedraw = draw;
    draw();
    container.prepend(wrap);
  }

  // --- Tab: Session ---
  function renderSessionTab(token) {
    if (!session) {
      const c = el('div', 'card');
      if (pageVideoId) {
        const meta = readLiveVideoMeta(pageVideoId);
        c.appendChild(el('strong', '', 'No session for this video yet'));
        if (meta && meta.title) c.appendChild(el('div', 'muted', meta.title));
        const startBtn = el('button', 'btn primary', 'Start new session');
        startBtn.type = 'button';
        startBtn.addEventListener('click', () => loadVideoSession(currentPageVideoId(), { create: true }));
        c.appendChild(startBtn);
        bodyEl.appendChild(c);
        return;
      }
      c.appendChild(el('strong', '', 'No Active Video'));
      c.appendChild(el('div', 'muted', 'Navigate to a YouTube watch (/watch?v=...) or live (/live/...) page to start rating outfits.'));
      bodyEl.appendChild(c);
      return;
    }

    // Active cropper takes focus when open (prepended so it stays above session cards)
    if (cropMemberId && session.members[cropMemberId] && session.members[cropMemberId].frameId) {
      renderCropper(bodyEl, session.members[cropMemberId], token);
    }
    if (isRating() && !cropMemberId) {
      renderRateView(token);
      return;
    }

    const [sideCol, mainCol] = addSplit();
    sideCol.classList.add('sticky');
    if (pendingBurst()) sideCol.appendChild(renderBurstCard(pendingBurst()));

    // Session metadata card
    const metaCard = el('div', 'card');
    const metaTop = el('div', 'row-between');
    metaTop.appendChild(el('strong', '', `Session · ${session.videoId}`));
    const metaBadges = el('div', 'row');
    const pinBtn = el('button', `btn sm ${session.pinned ? 'gold' : ''}`, session.pinned ? 'Pinned' : 'Pin');
    pinBtn.type = 'button';
    pinBtn.addEventListener('click', () => {
      session.pinned = !session.pinned;
      scheduleSave();
      renderActiveTab();
    });
    const finBtn = el('button', `btn sm ${session.status === 'finalized' ? 'active' : ''}`, session.status === 'finalized' ? 'Finalized' : 'Finalize');
    finBtn.type = 'button';
    finBtn.addEventListener('click', () => {
      session.status = session.status === 'finalized' ? 'draft' : 'finalized';
      scheduleSave();
      renderActiveTab();
    });
    metaBadges.appendChild(pinBtn);
    metaBadges.appendChild(finBtn);
    metaTop.appendChild(metaBadges);
    metaCard.appendChild(metaTop);

    const makeMetaLabel = (labelText, key) => {
      const lbl = el('label', 'field', '');
      const topRow = el('div', 'row-between');
      topRow.appendChild(el('span', '', labelText));
      const badge = el('span', 'muted', '');
      badge.style.fontSize = '10px';
      badge.style.opacity = '0.85';
      const setBadge = (state) => {
        if (state === 'high' || state === 'medium' || state === 'manual' || state === 'upload') {
          badge.textContent = { medium: 'med', upload: 'upload date' }[state] || state;
          badge.style.color = state === 'high' ? '#86efac' : state === 'medium' || state === 'upload' ? '#fde68a' : '#a1a1aa';
          badge.style.display = '';
        } else {
          badge.textContent = '';
          badge.style.display = 'none';
        }
      };
      const isManual = Array.isArray(session.meta.manualFields) && session.meta.manualFields.includes(key);
      setBadge(isManual ? 'manual' : detectedConfidence[key]);
      topRow.appendChild(badge);
      lbl.appendChild(topRow);
      lbl.__kfrSetBadge = setBadge;
      return lbl;
    };

    const groupField = makeMetaLabel('Group', 'groupId');
    const groupSelect = document.createElement('select');
    const groupPromptSlot = el('div', '');
    groupSelect.appendChild(new Option('(Unassigned)', ''));
    for (const r of rosters) {
      groupSelect.appendChild(new Option(r.name, r.id));
    }
    groupSelect.value = session.groupId || '';
    groupSelect.addEventListener('change', () => {
      const nextId = groupSelect.value;
      if (nextId === session.groupId) {
        clearChildren(groupPromptSlot);
        return;
      }
      const roster = getRosterById(nextId);
      const hasData = session.order.some((id) => session.members[id] && (session.members[id].frameId || session.members[id].score !== null));

      if (hasData) {
        clearChildren(groupPromptSlot);
        const promptRow = el('div', 'row');
        promptRow.style.paddingTop = '4px';
        promptRow.appendChild(el('span', 'muted', 'Keep current photos/scores?'));
        const keepBtn = el('button', 'btn sm primary', 'Keep');
        keepBtn.type = 'button';
        const clearBtn = el('button', 'btn sm danger', 'Replace');
        clearBtn.type = 'button';
        const cancelBtn = el('button', 'btn sm', 'Cancel');
        cancelBtn.type = 'button';
        keepBtn.addEventListener('click', () => {
          session.groupId = nextId;
          delete detectedConfidence.groupId;
          if (!session.meta.manualFields.includes('groupId')) session.meta.manualFields.push('groupId');
          scheduleSave();
          renderActiveTab();
        });
        clearBtn.addEventListener('click', () => {
          pushUndo('replace group', session);
          cropMemberId = '';
          session.groupId = nextId;
          delete detectedConfidence.groupId;
          if (!session.meta.manualFields.includes('groupId')) session.meta.manualFields.push('groupId');
          session.order = [];
          session.members = {};
          if (roster && settings.startWithRoster) {
            for (const rm of roster.members.slice(0, MAX_MEMBERS)) {
              const mid = genId('m');
              session.order.push(mid);
              session.members[mid] = { name: rm.name, frameId: '', crop: { fx: 0.5, fy: 0.35, zoom: 1 }, score: null, note: '', tags: [] };
            }
          }
          scheduleSave();
          renderActiveTab();
        });
        cancelBtn.addEventListener('click', () => {
          groupSelect.value = session.groupId || '';
          clearChildren(groupPromptSlot);
        });
        promptRow.appendChild(keepBtn);
        promptRow.appendChild(clearBtn);
        promptRow.appendChild(cancelBtn);
        groupPromptSlot.appendChild(promptRow);
        return;
      }

      session.groupId = nextId;
      delete detectedConfidence.groupId;
      if (!session.meta.manualFields.includes('groupId')) session.meta.manualFields.push('groupId');
      if (roster && session.order.length === 0 && settings.startWithRoster) {
        for (const rm of roster.members.slice(0, MAX_MEMBERS)) {
          const mid = genId('m');
          session.order.push(mid);
          session.members[mid] = { name: rm.name, frameId: '', crop: { fx: 0.5, fy: 0.35, zoom: 1 }, score: null, note: '', tags: [] };
        }
      }
      scheduleSave();
      renderActiveTab();
    });
    groupField.appendChild(groupSelect);
    metaCard.appendChild(groupField);
    metaCard.appendChild(groupPromptSlot);

    const gridMeta = el('div', 'grid-meta-3');
    const makeMetaInput = (label, key, placeholder) => {
      const lbl = makeMetaLabel(label, key);
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = session.meta[key] || '';
      inp.placeholder = placeholder || '';
      if (key === 'era') inp.maxLength = 40;
      inp.addEventListener('input', () => {
        session.meta[key] = inp.value;
        delete detectedConfidence[key];
        if (!session.meta.manualFields.includes(key)) session.meta.manualFields.push(key);
        if (typeof lbl.__kfrSetBadge === 'function') lbl.__kfrSetBadge('manual');
        scheduleSave();
      });
      lbl.appendChild(inp);
      return lbl;
    };
    gridMeta.appendChild(makeMetaInput('Song', 'song', 'e.g. Whiplash'));
    gridMeta.appendChild(makeMetaInput('Show', 'show', 'e.g. Inkigayo'));
    gridMeta.appendChild(makeMetaInput('Era', 'era', 'e.g. Whiplash, REBEL HEART'));
    metaCard.appendChild(gridMeta);

    const gridMeta2 = el('div', 'grid-2');
    gridMeta2.appendChild(makeMetaInput('Date', 'date', 'YYYY-MM-DD'));
    gridMeta2.appendChild(makeMetaInput('Video title (footer)', 'videoTitle', 'Short title'));
    metaCard.appendChild(gridMeta2);
    sideCol.appendChild(metaCard);

    // Capture & staging card
    const stageCard = el('div', 'card');
    const stageHdr = el('div', 'row-between');
    stageHdr.appendChild(el('strong', '', `Staging (${session.staging.length}/${settings.maxStaging})`));
    const stageBtns = el('div', 'row');
    const capBtn = el('button', 'btn sm primary', 'Capture (`)');
    capBtn.type = 'button';
    capBtn.addEventListener('click', handleCaptureToStaging);
    const clrStageBtn = el('button', 'btn sm danger', 'Clear');
    clrStageBtn.type = 'button';
    clrStageBtn.addEventListener('click', () => {
      if (session.staging.length === 0) return;
      armInlineConfirm('clear-staging', clrStageBtn, 'Confirm?', () => {
        pushUndo('clear staging', session);
        session.staging = [];
        selectedStagingId = '';
        scheduleSave();
        renderActiveTab();
      });
    });
    const dlStageBtn = el('button', 'btn sm', 'Save');
    dlStageBtn.type = 'button';
    dlStageBtn.title = 'Save every staged picture to your folder';
    dlStageBtn.disabled = session.staging.length === 0;
    dlStageBtn.addEventListener('click', () => runSave(dlStageBtn, () => {
      const staged = new Set(session.staging.map((x) => x.frameId));
      const name = ['kpop-fit-staging', (session.meta && session.meta.song) || session.videoId, today()].join('-');
      return savePictures(() => loadCaptureRows((f) => staged.has(f.id)), name);
    }));
    const burstBtn = el('button', 'btn sm', 'Burst (\\)');
    burstBtn.type = 'button';
    burstBtn.title = 'Grab several frames around this moment and pick the best';
    burstBtn.addEventListener('click', handleBurst);
    stageBtns.appendChild(capBtn);
    stageBtns.appendChild(burstBtn);
    stageBtns.appendChild(dlStageBtn);
    stageBtns.appendChild(clrStageBtn);
    stageHdr.appendChild(stageBtns);
    stageCard.appendChild(stageHdr);

    if (session.staging.length === 0) {
      stageCard.appendChild(el('div', 'muted', 'Press Backtick (`) or click Capture to grab a frame here. Click a thumbnail to assign it to a member.'));
    } else {
      const strip = el('div', 'staging-strip');
      for (let idx = 0; idx < session.staging.length; idx++) {
        const item = session.staging[idx];
        const tile = el('div', `stage-item ${selectedStagingId === item.frameId ? 'selected' : ''}`);
        tile.tabIndex = 0;
        const thumbWrap = el('div', 'stage-thumb-wrap');
        const imgEl = document.createElement('img');
        imgEl.alt = `Staged frame ${idx + 1}`;
        getThumbUrl(item.frameId).then((url) => {
          if (token === renderToken && url) imgEl.src = url;
        }).catch(() => {});
        thumbWrap.appendChild(imgEl);
        thumbWrap.appendChild(el('span', 'stage-badge', `#${idx + 1}`));
        tile.appendChild(thumbWrap);
        const foot = el('div', 'stage-foot');
        foot.appendChild(el('span', 'muted', formatTime(item.time)));
        const delBtn = el('button', 'btn sm danger stage-del', '×');
        delBtn.type = 'button';
        delBtn.title = 'Remove staged frame';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          pushUndo('delete staged frame', session);
          session.staging = session.staging.filter((x) => x.frameId !== item.frameId);
          if (selectedStagingId === item.frameId) selectedStagingId = '';
          scheduleSave();
          renderActiveTab();
        });
        foot.appendChild(delBtn);
        tile.appendChild(foot);
        imgEl.draggable = false;
        makeDraggable(tile, item.frameId, '');
        tile.addEventListener('click', () => {
          selectedStagingId = selectedStagingId === item.frameId ? '' : item.frameId;
          renderActiveTab();
        });
        tile.addEventListener('keydown', (e) => {
          if (e.target !== tile || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          e.stopPropagation();
          selectedStagingId = selectedStagingId === item.frameId ? '' : item.frameId;
          renderActiveTab();
        });
        strip.appendChild(tile);
      }
      stageCard.appendChild(strip);
      if (selectedStagingId) {
        stageCard.appendChild(el('div', 'muted', 'Now press that member\'s number (1–9) or click "Assign". Esc cancels.'));
      }
    }
    // Dropping a member's picture here sends it back to staging
    makeDropTarget(stageCard, (d) => Boolean(d.fromMember), (d) => unassignMember(d.fromMember));
    sideCol.appendChild(stageCard);

    // Quick controls: display mode, sort, add member
    const orderedMembers = session.order.map((id) => ({ id, ...session.members[id] })).filter((m) => m.name !== undefined);
    const stats = computeSessionRatings(orderedMembers);
    const toolBar = el('div', 'row-between');
    toolBar.appendChild(
      el('div', 'muted', stats.average !== null ? `Avg ${stats.average.toFixed(1)} · MVP: ${stats.mvpNames.join(', ')}` : 'No scores yet')
    );
    const modeRow = el('div', 'row');
    const rateBtn = el('button', 'btn sm primary', 'Rate');
    rateBtn.type = 'button';
    rateBtn.title = 'Rate one member at a time from the keyboard (Alt+Shift+R)';
    rateBtn.addEventListener('click', () => openRate());
    modeRow.appendChild(rateBtn);
    const modeBtn = el('button', 'btn sm', settings.ratingMode === 'score' ? 'Mode: Score' : 'Mode: Tier');
    modeBtn.type = 'button';
    modeBtn.addEventListener('click', () => {
      settings.ratingMode = settings.ratingMode === 'score' ? 'tier' : 'score';
      RosterStore.saveSettings(settings);
      renderActiveTab();
    });
    const sortBtn = el('button', 'btn sm', 'Sort Score');
    sortBtn.type = 'button';
    sortBtn.addEventListener('click', () => {
      session.order.sort((a, b) => (session.members[b]?.score ?? -1) - (session.members[a]?.score ?? -1));
      scheduleSave();
      renderActiveTab();
    });
    const rosterSortBtn = el('button', 'btn sm', 'Roster Order');
    rosterSortBtn.type = 'button';
    rosterSortBtn.addEventListener('click', () => {
      const r = getRosterById(session.groupId);
      if (!r) return;
      const idxMap = new Map(r.members.map((m, i) => [m.name.toLowerCase(), i]));
      session.order.sort((a, b) => {
        const na = session.members[a]?.name?.toLowerCase() || '';
        const nb = session.members[b]?.name?.toLowerCase() || '';
        const ia = idxMap.has(na) ? idxMap.get(na) : 999;
        const ib = idxMap.has(nb) ? idxMap.get(nb) : 999;
        return ia - ib;
      });
      scheduleSave();
      renderActiveTab();
    });
    modeRow.appendChild(modeBtn);
    modeRow.appendChild(sortBtn);
    modeRow.appendChild(rosterSortBtn);
    toolBar.appendChild(modeRow);
    mainCol.appendChild(toolBar);
    const activeMembers = activeSessionMembers(session);
    const photoCount = activeMembers.filter((m) => m.frameId).length;
    const { ratedCount, average: sessAvg } = computeSessionRatings(activeMembers);
    if (activeMembers.length > 0) {
      const progCard = el('div', 'card session-progress');
      const progTop = el('div', 'row-between');
      const statsText = `${photoCount}/${activeMembers.length} photos · ${ratedCount}/${activeMembers.length} rated${sessAvg !== null ? ` · Avg ${sessAvg.toFixed(1)}` : ''}`;
      progTop.appendChild(el('span', 'muted', statsText));
      const firstUnratedId = session.order.find((id) => session.members[id] && normalizeScore(session.members[id].score) === null);
      if (firstUnratedId) {
        const nextBtn = el('button', 'btn sm primary', 'Next unrated →');
        nextBtn.type = 'button';
        nextBtn.addEventListener('click', () => openRate(firstUnratedId));
        progTop.appendChild(nextBtn);
      }
      const track = el('div', 'stat-bar-track');
      const fill = el('div', 'stat-bar-fill');
      const pct = Math.round((ratedCount / activeMembers.length) * 100);
      fill.style.width = `${ratedCount > 0 ? Math.max(4, pct) : 0}%`;
      fill.style.background = pct === 100 ? 'linear-gradient(90deg, #22c55e, #4ade80)' : 'linear-gradient(90deg, #7c3aed, #a78bfa)';
      track.appendChild(fill);
      progCard.append(progTop, track);
      mainCol.appendChild(progCard);
    }
    const memberList = el('div', 'member-list');
    mainCol.appendChild(memberList);

    // Member cards
    for (let i = 0; i < session.order.length; i++) {
      const mid = session.order[i];
      const m = session.members[mid];
      if (!m) continue;
      const tier = scoreToTier(m.score);
      const card = el('div', `member-card ${tier ? `tier-${tier}` : ''}`);

      const top = el('div', 'row');
      top.style.flexWrap = 'nowrap';
      top.style.alignItems = 'flex-start';

      const thumbBox = el('div', 'thumb-box', m.frameId ? '' : 'No img');
      thumbBox.title = m.frameId ? 'Click to crop' : 'Capture a photo first';
      if (m.frameId) {
        const im = document.createElement('img');
        im.alt = m.name;
        getThumbUrl(m.frameId).then((url) => {
          if (token === renderToken && url) im.src = url;
        }).catch(() => {});
        im.draggable = false;
        thumbBox.appendChild(im);
        thumbBox.addEventListener('click', () => {
          cropMemberId = m.frameId ? mid : '';
          renderActiveTab();
        });
      }
      if (m.frameId) makeDraggable(thumbBox, m.frameId, mid);
      makeDropTarget(card, (d) => d.fromMember !== mid, (d) => assignFrame(d.frameId, mid));
      top.appendChild(thumbBox);

      const info = el('div', '');
      info.style.flex = '1';
      info.style.minWidth = '0';
      info.style.display = 'flex';
      info.style.flexDirection = 'column';
      info.style.gap = '4px';

      const nameRow = el('div', 'row-between member-name-row');
      const nameWrap = el('div', 'row');
      nameWrap.style.gap = '6px';
      nameWrap.style.minWidth = '0';
      const slotLabel = i < 9 ? `${i + 1}. ` : '';
      nameWrap.appendChild(el('strong', '', `${slotLabel}${m.name}`));
      if (m.frameId) {
        const tsChip = el('button', 'btn sm', '…');
        tsChip.type = 'button';
        tsChip.style.padding = '1px 6px';
        tsChip.style.fontSize = '11px';
        tsChip.style.display = 'none';
        tsChip.title = 'Jump YouTube video to this frame';
        SessionStore.getFrame(m.frameId).then((rec) => {
          if (token !== renderToken || !rec || !Number.isFinite(rec.time)) return;
          tsChip.textContent = formatTime(rec.time);
          tsChip.style.display = '';
          tsChip.addEventListener('click', () => {
            const video = getVideoElement();
            if (!video) return;
            video.currentTime = Math.max(0, rec.time);
            videoToast(`Jumped to ${formatTime(rec.time)}`);
          });
        }).catch(() => {});
        nameWrap.appendChild(tsChip);
      }
      if (m.originalFrameId) {
        const enhBadge = el('span', 'badge', 'Enhanced');
        enhBadge.style.fontSize = '10px';
        nameWrap.appendChild(enhBadge);
      }
      nameRow.appendChild(nameWrap);

      const metaBtns = el('div', 'member-meta-actions');
      const upBtn = el('button', 'btn sm', '↑');
      upBtn.type = 'button';
      upBtn.title = 'Move member up';
      upBtn.disabled = i === 0;
      upBtn.addEventListener('click', () => {
        if (i === 0) return;
        const tmp = session.order[i - 1];
        session.order[i - 1] = mid;
        session.order[i] = tmp;
        scheduleSave();
        renderActiveTab();
      });
      metaBtns.appendChild(upBtn);

      const dnBtn = el('button', 'btn sm', '↓');
      dnBtn.type = 'button';
      dnBtn.title = 'Move member down';
      dnBtn.disabled = i === session.order.length - 1;
      dnBtn.addEventListener('click', () => {
        if (i >= session.order.length - 1) return;
        const tmp = session.order[i + 1];
        session.order[i + 1] = mid;
        session.order[i] = tmp;
        scheduleSave();
        renderActiveTab();
      });
      metaBtns.appendChild(dnBtn);

      const remMemBtn = el('button', 'btn sm danger', '×');
      remMemBtn.type = 'button';
      remMemBtn.title = 'Remove member slot';
      remMemBtn.addEventListener('click', () => {
        armInlineConfirm(`rem-mem-${mid}`, remMemBtn, '?', async () => {
          const fid = m.frameId;
          const opVid = session ? session.videoId : '';
          let origTime = 0;
          if (fid) {
            try {
              const fRec = await SessionStore.getFrame(fid);
              if (fRec && Number.isFinite(fRec.time)) origTime = fRec.time;
            } catch (_) {
              // Keep 0 fallback
            }
          }
          if (!session || activeVideoId !== opVid || !session.members[mid]) return;
          pushUndo(`remove ${m.name}`, session);
          if (fid) {
            session.staging.unshift({ frameId: fid, time: origTime });
            if (session.staging.length > settings.maxStaging) {
              session.staging.splice(settings.maxStaging);
              logStatus(stagingFullMessage(), 'warn');
            }
          }
          session.order = session.order.filter((x) => x !== mid);
          delete session.members[mid];
          if (cropMemberId === mid) cropMemberId = '';
          scheduleSave();
          renderActiveTab();
        });
      });
      metaBtns.appendChild(remMemBtn);
      nameRow.appendChild(metaBtns);

      const actionBtns = el('div', 'member-actions');
      const primaryGroup = el('div', 'member-action-group');
      if (selectedStagingId) {
        const assignBtn = el('button', 'btn sm primary', 'Assign');
        assignBtn.type = 'button';
        assignBtn.addEventListener('click', () => assignFrame(selectedStagingId, mid));
        primaryGroup.appendChild(assignBtn);
      }

      const camBtn = el('button', 'btn sm', 'Cam');
      camBtn.type = 'button';
      camBtn.title = i < 9 ? `Capture directly (Shift+${i + 1})` : 'Capture directly';
      camBtn.addEventListener('click', () => handleCaptureToMember(mid));
      primaryGroup.appendChild(camBtn);

      if (m.frameId) {
        const cropBtn = el('button', 'btn sm', 'Crop');
        cropBtn.type = 'button';
        cropBtn.addEventListener('click', () => {
          cropMemberId = mid;
          renderActiveTab();
        });
        primaryGroup.appendChild(cropBtn);
      }
      actionBtns.appendChild(primaryGroup);

      if (m.frameId) {
        const secondaryGroup = el('div', 'member-action-group secondary');
        const toStgBtn = el('button', 'btn sm', '→ Stage');
        toStgBtn.type = 'button';
        toStgBtn.title = 'Send photo back to staging';
        toStgBtn.addEventListener('click', () => unassignMember(mid));
        secondaryGroup.appendChild(toStgBtn);

        if (m.originalFrameId) {
          const revOneBtn = el('button', 'btn sm', 'Revert');
          revOneBtn.type = 'button';
          revOneBtn.title = 'Restore original unenhanced photo for this member';
          revOneBtn.addEventListener('click', () => {
            armInlineConfirm(`rev-mem-${mid}`, revOneBtn, 'Revert', () => {
              const cur = session && session.members[mid];
              if (!cur || !cur.originalFrameId) return;
              pushUndo(`revert ${cur.name}`, session);
              cur.frameId = cur.originalFrameId;
              delete cur.originalFrameId;
              scheduleSave();
              showDrawerToast(`Reverted ${cur.name} to original.`, 'info');
              renderActiveTab();
            });
          });
          secondaryGroup.appendChild(revOneBtn);
        }

        const delImgBtn = el('button', 'btn sm danger', 'Del img');
        delImgBtn.type = 'button';
        delImgBtn.title = 'Remove photo from this member card and delete it if unused';
        delImgBtn.addEventListener('click', () => {
          armInlineConfirm(`del-mem-img-${mid}`, delImgBtn, 'Del img', () => deleteMemberPhoto(mid));
        });
        secondaryGroup.appendChild(delImgBtn);
        actionBtns.appendChild(secondaryGroup);
      }
      info.append(nameRow, actionBtns);

      // Score / Tier controls
      const rateRow = el('div', 'row');
      const scoreInput = document.createElement('input');
      scoreInput.type = 'number';
      scoreInput.min = '1';
      scoreInput.max = '10';
      scoreInput.step = '0.5';
      scoreInput.placeholder = '—';
      scoreInput.value = m.score !== null && m.score !== undefined ? String(m.score) : '';
      scoreInput.style.width = '58px';
      scoreInput.addEventListener('change', () => {
        m.score = normalizeScore(scoreInput.value);
        scoreInput.value = m.score !== null ? String(m.score) : '';
        scheduleSave();
        renderActiveTab();
      });
      rateRow.appendChild(scoreInput);

      for (const t of ['S', 'A', 'B', 'C', 'D']) {
        const tb = el('button', `btn sm tier-btn tier-btn-${t} ${tier === t ? 'active' : ''}`, t);
        tb.type = 'button';
        tb.addEventListener('click', () => {
          m.score = tierToDefaultScore(t);
          scheduleSave();
          renderActiveTab();
        });
        rateRow.appendChild(tb);
      }
      const clrScore = el('button', 'btn sm', '×');
      clrScore.type = 'button';
      clrScore.title = 'Clear score';
      clrScore.addEventListener('click', () => {
        m.score = null;
        scheduleSave();
        renderActiveTab();
      });
      rateRow.appendChild(clrScore);
      info.appendChild(rateRow);

      // Note input
      const noteInp = document.createElement('input');
      noteInp.type = 'text';
      noteInp.placeholder = 'Short outfit note…';
      noteInp.value = m.note || '';
      noteInp.addEventListener('input', () => {
        m.note = noteInp.value;
        scheduleSave();
      });
      info.appendChild(noteInp);

      top.appendChild(info);
      card.appendChild(top);

      // Tags dropdown (compact trigger + selected pills + full multi-select menu)
      const tagRow = el('div', 'row');
      tagRow.style.alignItems = 'center';
      const memberTags = Array.isArray(m.tags) ? m.tags : [];
      const presetTags = settings.tags || DEFAULT_TAGS;
      const allTags = [...presetTags, ...memberTags.filter((t) => !presetTags.includes(t))];

      const dd = document.createElement('details');
      dd.className = 'tag-dropdown';
      if (openTagDropdownId === mid) dd.open = true;
      dd.addEventListener('toggle', () => {
        if (dd.open) openTagDropdownId = mid;
        else if (openTagDropdownId === mid) openTagDropdownId = '';
      });
      const summary = el('summary', 'btn sm tag-dropdown-btn', memberTags.length > 0 ? `Tags (${memberTags.length}) ▾` : 'Tags ▾');
      dd.appendChild(summary);

      const menu = el('div', 'tag-dropdown-menu');
      for (const tag of allTags) {
        const active = memberTags.includes(tag);
        const item = el('label', `tag-dropdown-item ${active ? 'selected' : ''}`);
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = active;
        cb.addEventListener('change', () => {
          const cur = Array.isArray(m.tags) ? [...m.tags] : [];
          const idx = cur.indexOf(tag);
          if (cb.checked && idx < 0) cur.push(tag);
          else if (!cb.checked && idx >= 0) cur.splice(idx, 1);
          m.tags = cur;
          scheduleSave();
          openTagDropdownId = mid;
          renderActiveTab();
        });
        item.append(cb, el('span', '', tag));
        menu.appendChild(item);
      }

      const customTagInp = document.createElement('input');
      customTagInp.type = 'text';
      customTagInp.placeholder = '+ custom tag (Enter)';
      customTagInp.className = 'tag-input tag-dropdown-input';
      customTagInp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const val = customTagInp.value.trim();
        if (!val) return;
        const matchPreset = presetTags.find((t) => t.toLowerCase() === val.toLowerCase());
        const canonical = matchPreset || val;
        const cur = Array.isArray(m.tags) ? [...m.tags] : [];
        if (!cur.some((t) => t.toLowerCase() === canonical.toLowerCase())) cur.push(canonical);
        m.tags = cur;
        scheduleSave();
        openTagDropdownId = mid;
        renderActiveTab();
      });
      menu.appendChild(customTagInp);
      dd.appendChild(menu);
      tagRow.appendChild(dd);

      for (const sTag of memberTags) {
        const tp = el('button', 'tag-pill selected', `${sTag} ×`);
        tp.type = 'button';
        tp.title = 'Remove tag';
        tp.addEventListener('click', () => {
          m.tags = (m.tags || []).filter((t) => t !== sTag);
          scheduleSave();
          renderActiveTab();
        });
        tagRow.appendChild(tp);
      }
      card.appendChild(tagRow);
      memberList.appendChild(card);
    }

    // One click adds a group member who isn't in the session
    const group = getRosterById(session.groupId);
    const present = new Set(session.order.map((id) => session.members[id]?.name?.toLowerCase()));
    const absent = group ? group.members.filter((rm) => !present.has(rm.name.toLowerCase())) : [];
    if (absent.length && session.order.length < MAX_MEMBERS) {
      const quickRow = el('div', 'row quick-add');
      quickRow.appendChild(el('span', 'muted', 'Add:'));
      for (const rm of absent) {
        const b = el('button', 'btn sm', `+ ${rm.name}`);
        b.type = 'button';
        b.addEventListener('click', () => {
          if (session.order.length >= MAX_MEMBERS) return;
          const mid = genId('m');
          session.order.push(mid);
          session.members[mid] = { name: rm.name, frameId: '', crop: { fx: 0.5, fy: 0.35, zoom: 1 }, score: null, note: '', tags: [] };
          scheduleSave();
          renderActiveTab();
        });
        quickRow.appendChild(b);
      }
      mainCol.appendChild(quickRow);
    }

    // Add ad-hoc member (up to 16)
    if (session.order.length < MAX_MEMBERS) {
      const addRow = el('div', 'row');
      const addInp = document.createElement('input');
      addInp.type = 'text';
      addInp.placeholder = 'Add member slot…';
      addInp.style.flex = '1';
      const addBtn = el('button', 'btn sm primary', '+ Add');
      addBtn.type = 'button';
      const doAddMember = () => {
        const name = addInp.value.trim();
        if (!name || session.order.length >= MAX_MEMBERS) return;
        const mid = genId('m');
        session.order.push(mid);
        session.members[mid] = { name, frameId: '', crop: { fx: 0.5, fy: 0.35, zoom: 1 }, score: null, note: '', tags: [] };
        scheduleSave();
        renderActiveTab();
      };
      addBtn.addEventListener('click', doAddMember);
      addInp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        doAddMember();
      });
      addRow.appendChild(addInp);
      addRow.appendChild(addBtn);
      mainCol.appendChild(addRow);
    }
  }

  // --- Tab: Members (Roster Manager) ---
  function renderMembersTab() {
    if (!editRosterId || !getRosterById(editRosterId)) editRosterId = rosters[0] ? rosters[0].id : '';

    const picker = el('div', 'card');
    picker.appendChild(el('strong', '', 'Group Rosters'));
    const selRow = el('div', 'row');
    const sel = document.createElement('select');
    sel.style.flex = '1';
    for (const r of rosters) {
      sel.appendChild(new Option(`${r.name} (${r.members.length})`, r.id));
    }
    sel.value = editRosterId;
    sel.addEventListener('change', () => {
      editRosterId = sel.value;
      renderActiveTab();
    });
    selRow.appendChild(sel);

    const newBtn = el('button', 'btn sm primary', '+ New');
    newBtn.type = 'button';
    newBtn.addEventListener('click', () => {
      const nr = { id: genId('g'), name: 'New Group', aliases: ['new group'], members: [{ id: genId('rm'), name: 'Member 1' }] };
      rosters.push(nr);
      editRosterId = nr.id;
      RosterStore.saveRosters(rosters);
      renderActiveTab();
    });
    selRow.appendChild(newBtn);
    picker.appendChild(selRow);

    const cur = getRosterById(editRosterId);
    if (cur) {
      const nameLbl = el('label', 'field', 'Group Name');
      const nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.value = cur.name;
      nameInp.addEventListener('change', () => {
        cur.name = nameInp.value.trim() || cur.name;
        RosterStore.saveRosters(rosters);
        renderActiveTab();
      });
      nameLbl.appendChild(nameInp);
      picker.appendChild(nameLbl);

      const aliasLbl = el('label', 'field', 'Aliases (comma-separated, EN / Hangul)');
      const aliasInp = document.createElement('input');
      aliasInp.type = 'text';
      aliasInp.value = (cur.aliases || []).join(', ');
      aliasInp.addEventListener('change', () => {
        cur.aliases = aliasInp.value.split(',').map((s) => s.trim()).filter(Boolean);
        RosterStore.saveRosters(rosters);
      });
      aliasLbl.appendChild(aliasInp);
      picker.appendChild(aliasLbl);

      const actRow = el('div', 'row');
      const dupBtn = el('button', 'btn sm', 'Duplicate');
      dupBtn.type = 'button';
      dupBtn.addEventListener('click', () => {
        const copy = JSON.parse(JSON.stringify(cur));
        copy.id = genId('g');
        copy.name = `${cur.name} Copy`;
        if (Array.isArray(copy.members)) copy.members = copy.members.map((m) => ({ ...m, id: genId('rm') }));
        rosters.push(copy);
        editRosterId = copy.id;
        RosterStore.saveRosters(rosters);
        renderActiveTab();
      });
      const delBtn = el('button', 'btn sm danger', 'Delete');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        armInlineConfirm('del-roster', delBtn, 'Confirm?', () => {
          rosters = rosters.filter((r) => r.id !== cur.id);
          editRosterId = rosters[0] ? rosters[0].id : '';
          RosterStore.saveRosters(rosters);
          renderActiveTab();
        });
      });
      actRow.appendChild(dupBtn);
      actRow.appendChild(delBtn);
      picker.appendChild(actRow);

      // Members list inside roster
      picker.appendChild(el('div', 'muted', `Members (${cur.members.length}/${MAX_MEMBERS})`));
      for (let i = 0; i < cur.members.length; i++) {
        const rm = cur.members[i];
        const mRow = el('div', 'row');
        const mInp = document.createElement('input');
        mInp.type = 'text';
        mInp.value = rm.name;
        mInp.style.flex = '1';
        mInp.addEventListener('change', () => {
          rm.name = mInp.value.trim() || rm.name;
          mInp.value = rm.name;
          RosterStore.saveRosters(rosters);
        });
        const up = el('button', 'btn sm', '↑');
        up.type = 'button';
        up.disabled = i === 0;
        up.addEventListener('click', () => {
          const tmp = cur.members[i - 1];
          cur.members[i - 1] = rm;
          cur.members[i] = tmp;
          RosterStore.saveRosters(rosters);
          renderActiveTab();
        });
        const dn = el('button', 'btn sm', '↓');
        dn.type = 'button';
        dn.disabled = i === cur.members.length - 1;
        dn.addEventListener('click', () => {
          const tmp = cur.members[i + 1];
          cur.members[i + 1] = rm;
          cur.members[i] = tmp;
          RosterStore.saveRosters(rosters);
          renderActiveTab();
        });
        const del = el('button', 'btn sm danger', '×');
        del.type = 'button';
        del.addEventListener('click', () => {
          cur.members.splice(i, 1);
          RosterStore.saveRosters(rosters);
          renderActiveTab();
        });
        mRow.appendChild(mInp);
        mRow.appendChild(up);
        mRow.appendChild(dn);
        mRow.appendChild(del);
        picker.appendChild(mRow);
      }

      if (cur.members.length < MAX_MEMBERS) {
        const addBtn = el('button', 'btn sm', '+ Add Member');
        addBtn.type = 'button';
        addBtn.addEventListener('click', () => {
          cur.members.push({ id: genId('rm'), name: `Member ${cur.members.length + 1}` });
          RosterStore.saveRosters(rosters);
          renderActiveTab();
        });
        picker.appendChild(addBtn);
      }
    }
    const [pickerCol, ioCol] = addSplit('even');
    pickerCol.appendChild(picker);

    // JSON Import/Export
    const ioCard = el('div', 'card');
    ioCard.appendChild(el('strong', '', 'Rosters JSON'));
    const ioRow = el('div', 'row');
    const expBtn = el('button', 'btn sm', 'Export Rosters');
    expBtn.type = 'button';
    expBtn.addEventListener('click', async () => {
      try {
        const blob = new Blob([JSON.stringify(rosters, null, 2)], { type: 'application/json' });
        const where = await saveFile(await openDestination(), blob, 'kpop-fit-rater-rosters.json');
        logStatus(`Exported rosters to ${where}.`, 'ok');
      } catch (err) {
        logStatus(`Roster export failed: ${err.message}`, 'err');
      }
    });
    const impInp = document.createElement('input');
    impInp.type = 'file';
    impInp.accept = '.json,application/json';
    impInp.style.display = 'none';
    impInp.addEventListener('change', async () => {
      const file = impInp.files && impInp.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!Array.isArray(parsed)) throw new Error('Expected JSON array of rosters.');
        const valid = parsed
          .filter((r) => r && typeof r.name === 'string' && r.name.trim())
          .map((r) => ({
            id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : genId('g'),
            name: r.name.trim(),
            aliases: Array.isArray(r.aliases) ? r.aliases.map((a) => String(a).trim()).filter(Boolean) : [r.name.trim()],
            members: Array.isArray(r.members)
              ? r.members
                  .filter((m) => m && typeof m.name === 'string' && m.name.trim())
                  .slice(0, MAX_MEMBERS)
                  .map((m) => ({
                    id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : genId('rm'),
                    name: m.name.trim(),
                  }))
              : [],
          }));
        if (valid.length === 0) throw new Error('No valid rosters found in JSON.');
        rosters = valid;
        editRosterId = rosters[0] ? rosters[0].id : '';
        RosterStore.saveRosters(rosters);
        logStatus(`Imported ${rosters.length} rosters.`, 'ok');
        renderActiveTab();
      } catch (err) {
        logStatus(`Roster import failed: ${err.message}`, 'err');
      } finally {
        impInp.value = '';
      }
    });
    const impBtn = el('button', 'btn sm', 'Import Rosters');
    impBtn.type = 'button';
    impBtn.addEventListener('click', () => impInp.click());
    const addDefaultsBtn = el('button', 'btn sm', 'Add Missing Defaults');
    addDefaultsBtn.type = 'button';
    addDefaultsBtn.title = 'Add any built-in groups not currently in your roster list without overwriting edits';
    addDefaultsBtn.addEventListener('click', () => {
      const added = RosterStore.addMissingDefaults(rosters);
      if (added.length > 0) {
        if (!editRosterId && rosters[0]) editRosterId = rosters[0].id;
        logStatus(`Added ${added.length} default group${added.length === 1 ? '' : 's'} (${added.join(', ')}).`, 'ok');
        renderActiveTab();
      } else {
        logStatus('All built-in groups are already present.', 'info');
      }
    });
    ioRow.appendChild(expBtn);
    ioRow.appendChild(impBtn);
    ioRow.appendChild(addDefaultsBtn);
    ioRow.appendChild(impInp);
    ioCard.appendChild(ioRow);
    ioCol.appendChild(ioCard);
  }

  // --- Tab: Library (every stored capture) ---
  const LIBRARY_PAGE = 60;
  let libraryScope = 'all'; // 'all' | 'video'
  let libraryLimit = LIBRARY_PAGE;

  async function loadCaptureRows(wanted) {
    const [frames, sessions] = await Promise.all([SessionStore.listCaptures(), SessionStore.listSessions()]);
    const byVideo = new Map(sessions.map((s) => [s.videoId, s]));
    // The open session may have edits that aren't saved yet
    if (session) byVideo.set(session.videoId, session);
    return frames
      .filter(wanted)
      .map((f) => {
        const s = byVideo.get(f.videoId) || null;
        const roster = s ? getRosterById(s.groupId) : null;
        return { size: f.size, createdAt: f.createdAt, details: describeCapture(f, s, roster ? roster.name : '') };
      });
  }

  function inLibraryScope(f) {
    return libraryScope === 'all' || f.videoId === (pageVideoId || activeVideoId);
  }

  function captureFilename(d, blob) {
    const sec = Math.floor(d.time);
    const at = `${Math.floor(sec / 60)}m${String(sec % 60).padStart(2, '0')}s`;
    const date = d.date || 'undated';
    const member = d.member || 'unassigned';
    const parts = {
      date: [date, d.group, d.song, member, at],
      member: [member, d.group, d.song, date, at],
      group: [d.group, member, d.song, date, at],
    }[settings.fileNames];
    const base = parts.filter(Boolean).join('_');
    // The id keeps names unique
    return `${sanitizeFilename(base)}_${d.id}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
  }

  function captureFolder(d) {
    const name = {
      none: '',
      video: [d.date, d.group, d.song, d.videoId].filter(Boolean).join('_'),
      group: d.group || 'No group',
      member: d.member || 'Unassigned',
    }[settings.zipFolders];
    // Windows can't open folders whose names end in a dot or space
    return name ? `images/${sanitizeFilename(name).replace(/[. ]+$/, '')}/` : 'images/';
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  // --- Save folder (Chrome and Edge). The browser keeps a handle to it, not a path. ---
  const DOWNLOADS = "your browser's Downloads folder";
  let askedForFolder = false;

  // The browser only shows its prompts for the window that was just clicked
  function clickedWindow() {
    const active = isPopoutOpen() && popoutWindow.navigator.userActivation && popoutWindow.navigator.userActivation.isActive;
    return active ? popoutWindow : window;
  }

  function folderStore(win, mode, run) {
    return new Promise((resolve, reject) => {
      // Its own database, so older versions of the script can still open the main one
      const open = win.indexedDB.open('kpop-fit-rater-folder', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('handles');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('handles', mode);
        const req = run(tx.objectStore('handles'));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('Could not open the saved folder'));
        };
      };
    });
  }

  function canChooseFolder() {
    return typeof window.showDirectoryPicker === 'function';
  }

  async function loadFolder(win) {
    if (!canChooseFolder()) return null;
    try {
      return (await folderStore(win || window, 'readonly', (st) => st.get('folder'))) || null;
    } catch (_) {
      return null;
    }
  }

  async function chooseFolder() {
    try {
      const win = clickedWindow();
      const folder = await win.showDirectoryPicker({ id: 'kpop-fit-rater', mode: 'readwrite', startIn: 'pictures' });
      await folderStore(win, 'readwrite', (st) => st.put(folder, 'folder'));
      logStatus(`Pictures and exports now save to "${folder.name}".`, 'ok');
    } catch (err) {
      if (err.name === 'AbortError') logStatus('Folder not changed.', 'info');
      else logStatus(`Could not use that folder: ${err.message}`, 'err');
    }
    renderActiveTab();
  }

  async function forgetFolder() {
    try {
      await folderStore(window, 'readwrite', (st) => st.delete('folder'));
      logStatus(`Pictures and exports now go to ${DOWNLOADS}.`, 'ok');
    } catch (err) {
      logStatus(`Could not change the folder: ${err.message}`, 'err');
    }
    renderActiveTab();
  }

  // Returns the chosen folder when it can be written to, or null for Downloads. Call this first
  // in a click handler: the browser only allows its permission prompt shortly after the click.
  async function openDestination(auto) {
    const win = clickedWindow();
    const folder = await loadFolder(win);
    if (!folder) return null;
    try {
      const access = { mode: 'readwrite' };
      if ((await folder.queryPermission(access)) === 'granted') return folder;
      if (!auto || !askedForFolder) {
        askedForFolder = true;
        if ((await folder.requestPermission(access)) === 'granted') return folder;
      }
    } catch (_) {
      // No recent click, so the browser can't ask
    }
    logStatus(`No permission for "${folder.name}" right now, so this goes to ${DOWNLOADS}. Settings > Files can allow it again.`, 'warn');
    return null;
  }

  async function writeToFolder(folder, path, blob, replace) {
    const dirs = path.split('/');
    const name = dirs.pop();
    let dir = folder;
    for (const d of dirs) dir = await dir.getDirectoryHandle(d, { create: true });
    let free = name;
    for (let n = 2; !replace; n++) {
      try {
        await dir.getFileHandle(free);
      } catch (err) {
        if (err.name === 'NotFoundError') break;
        throw err;
      }
      free = name.replace(/(\.[^.]+)?$/, ` (${n})$1`);
    }
    const file = await (await dir.getFileHandle(free, { create: true })).createWritable();
    await file.write(blob);
    await file.close();
  }

  // Saves to the folder, or to Downloads if there is none or it fails. Returns where it went.
  async function saveFile(folder, blob, name) {
    if (folder) {
      try {
        await writeToFolder(folder, name, blob, false);
        return `"${folder.name}"`;
      } catch (err) {
        warnFolderFailed(folder, err);
      }
    }
    downloadBlob(blob, name.split('/').pop());
    return DOWNLOADS;
  }

  function warnFolderFailed(folder, err) {
    logStatus(`Could not save to "${folder.name}" (${err.message}). Using ${DOWNLOADS} instead.`, 'warn');
  }

  function detailsFile(captures) {
    const index = { format: 'kpop-fit-rater-captures', schemaVersion: 1, exportedAt: new Date().toISOString(), captures };
    return new Blob([JSON.stringify(index, null, 2)], { type: 'application/json' });
  }

  // --- Enhance Round-Trip (local folder / ZIP handoff to external enhancer app) ---
  let enhancePendingPreview = null; // { matched: [{ memberId, memberName, file, oldFrameId }], unmatched: [string] }
  let enhanceIncludeStaging = false;

  function fileStem(name) {
    return String(name || '').replace(/\.[^.]+$/, '').toLowerCase().trim();
  }

  function extFromMime(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.includes('png')) return 'png';
    if (m.includes('webp')) return 'webp';
    return 'jpg';
  }

  function buildEnhanceFolderName(sess, groupName) {
    const g = groupName || 'kpop';
    const d = (sess && sess.meta && sess.meta.date) || new Date().toISOString().slice(0, 10);
    return sanitizeFilename(`kfr-enhance-${g}_${d}`);
  }

  function buildEnhanceManifest(sess, groupName, items) {
    const meta = (sess && sess.meta) || {};
    return {
      schema: 'kfr-enhance/1',
      videoId: (sess && sess.videoId) || '',
      group: groupName || '',
      song: meta.song || '',
      date: meta.date || '',
      outputSubdir: 'enhanced',
      exportedAt: new Date().toISOString(),
      items,
    };
  }

  function matchEnhancedFiles(files, sess, manifest) {
    const matched = [];
    const unmatched = [];
    if (!sess) return { matched, unmatched };
    const members = sess.order
      .map((id, idx) => ({ id, idx, m: sess.members[id] }))
      .filter((x) => x.m && x.m.name !== undefined);

    const byStem = new Map();
    const byName = new Map();
    members.forEach(({ id, idx, m }) => {
      const idxStr = String(idx + 1).padStart(2, '0');
      const safeName = sanitizeFilename(m.name).toLowerCase();
      byStem.set(`${idxStr}_${safeName}`, { memberId: id, memberName: m.name, oldFrameId: m.frameId || '' });
      if (!byName.has(safeName)) {
        byName.set(safeName, { memberId: id, memberName: m.name, oldFrameId: m.frameId || '' });
      }
    });

    const manifestByStem = new Map();
    if (manifest && Array.isArray(manifest.items)) {
      for (const item of manifest.items) {
        if (!item || !item.memberId || !sess.members[item.memberId]) continue;
        if (item.file) {
          manifestByStem.set(fileStem(item.file), {
            memberId: item.memberId,
            memberName: sess.members[item.memberId].name,
            oldFrameId: sess.members[item.memberId].frameId || '',
          });
        }
      }
    }

    const usedMembers = new Set();
    for (const file of files) {
      if (!file || !file.name) continue;
      if (file.name.toLowerCase().endsWith('.json')) continue;
      const isImg = (file.type && file.type.startsWith('image/')) || /\.(png|jpe?g|webp)$/i.test(file.name);
      if (!isImg) continue;
      const stem = fileStem(file.name);
      const hit = manifestByStem.get(stem) || byStem.get(stem) || byName.get(stem) || null;
      if (hit && !usedMembers.has(hit.memberId)) {
        usedMembers.add(hit.memberId);
        matched.push({ ...hit, file });
      } else {
        unmatched.push(file.name);
      }
    }
    return { matched, unmatched };
  }

  async function blobToThumbAndDims(blob) {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      try {
        const width = bmp.width;
        const height = bmp.height;
        const scale = Math.min(1, MAX_THUMB_WIDTH / Math.max(1, width));
        const tc = document.createElement('canvas');
        tc.width = Math.max(1, Math.round(width * scale));
        tc.height = Math.max(1, Math.round(height * scale));
        tc.getContext('2d').drawImage(bmp, 0, 0, tc.width, tc.height);
        const thumbBlob = await canvasToBlob(tc, 'image/jpeg', THUMB_QUALITY);
        return { width, height, thumbBlob };
      } finally {
        bmp.close();
      }
    }
    const url = makeObjectUrl(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Could not decode image'));
        i.src = url;
      });
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      const scale = Math.min(1, MAX_THUMB_WIDTH / Math.max(1, width));
      const tc = document.createElement('canvas');
      tc.width = Math.max(1, Math.round(width * scale));
      tc.height = Math.max(1, Math.round(height * scale));
      tc.getContext('2d').drawImage(img, 0, 0, tc.width, tc.height);
      const thumbBlob = await canvasToBlob(tc, 'image/jpeg', THUMB_QUALITY);
      return { width, height, thumbBlob };
    } finally {
      revokeObjectUrl(url);
    }
  }

  async function exportEnhanceBundle(includeStaging) {
    const sess = session;
    if (!sess) return;
    const r = getRosterById(sess.groupId);
    const groupName = r ? r.name : 'kpop';
    const folderName = buildEnhanceFolderName(sess, groupName);
    const items = [];
    const blobs = [];

    for (let idx = 0; idx < sess.order.length; idx++) {
      const mid = sess.order[idx];
      const m = sess.members[mid];
      if (!m || !m.frameId) continue;
      const rec = await SessionStore.getFrame(m.frameId);
      if (!rec || !(rec.blob instanceof Blob)) continue;
      const ext = extFromMime(rec.blob.type);
      const file = `${String(idx + 1).padStart(2, '0')}_${sanitizeFilename(m.name)}.${ext}`;
      const t = Number.isFinite(rec.time) ? Number(rec.time.toFixed(3)) : 0;
      const videoUrlAtTime = sess.videoId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(sess.videoId)}&t=${Math.floor(t)}s`
        : '';
      items.push({
        role: 'member',
        frameId: m.frameId,
        memberId: mid,
        memberName: m.name,
        file,
        time: t,
        timestamp: formatTime(t),
        videoUrlAtTime,
        crop: m.crop || null,
        width: rec.width || 0,
        height: rec.height || 0,
      });
      blobs.push({ name: file, blob: rec.blob });
    }

    if (includeStaging && Array.isArray(sess.staging)) {
      for (let i = 0; i < sess.staging.length; i++) {
        const st = sess.staging[i];
        if (!st || !st.frameId) continue;
        const rec = await SessionStore.getFrame(st.frameId);
        if (!rec || !(rec.blob instanceof Blob)) continue;
        const ext = extFromMime(rec.blob.type);
        const file = `staging_${String(i + 1).padStart(2, '0')}.${ext}`;
        const rawT = Number.isFinite(rec.time) ? rec.time : (Number.isFinite(st.time) ? st.time : 0);
        const t = Number(rawT.toFixed(3));
        const videoUrlAtTime = sess.videoId
          ? `https://www.youtube.com/watch?v=${encodeURIComponent(sess.videoId)}&t=${Math.floor(t)}s`
          : '';
        items.push({
          role: 'staging',
          frameId: st.frameId,
          memberId: '',
          memberName: '',
          file,
          time: t,
          timestamp: formatTime(t),
          videoUrlAtTime,
          width: rec.width || 0,
          height: rec.height || 0,
        });
        blobs.push({ name: file, blob: rec.blob });
      }
    }

    if (blobs.length === 0) {
      showDrawerToast('No photos found to export for enhancement.', 'warn');
      logStatus('No photos found to export for enhancement.', 'warn');
      return;
    }

    const manifest = buildEnhanceManifest(sess, groupName, items);
    const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const folder = await openDestination();

    if (folder) {
      try {
        for (const entry of blobs) {
          await writeToFolder(folder, `${folderName}/${entry.name}`, entry.blob, true);
        }
        // Write manifest.json LAST so a watcher knows all images are finished writing
        await writeToFolder(folder, `${folderName}/manifest.json`, manifestBlob, true);
        showDrawerToast(`Exported ${blobs.length} photos to "${folder.name}/${folderName}".`, 'info');
        logStatus(`Enhance export saved ${blobs.length} photos to "${folder.name}/${folderName}" (write outputs to enhanced/).`, 'ok');
        return;
      } catch (err) {
        warnFolderFailed(folder, err);
      }
    }

    // Fallback: single ZIP download
    const allEntries = [...blobs, { name: 'manifest.json', blob: manifestBlob }];
    const now = new Date();
    const meta = [];
    const parts = [];
    for (const entry of allEntries) {
      const bytes = new Uint8Array(await entry.blob.arrayBuffer());
      meta.push({ name: `${folderName}/${entry.name}`, size: bytes.length, crc: crc32(bytes), date: now });
      parts.push(bytes);
    }
    const { locals, directory } = buildZipHeaders(meta);
    const zipParts = [];
    for (let i = 0; i < parts.length; i++) {
      zipParts.push(locals[i], parts[i]);
    }
    zipParts.push(directory);
    downloadBlob(new Blob(zipParts, { type: 'application/zip' }), `${folderName}.zip`);
    showDrawerToast(`Downloaded ${folderName}.zip (${blobs.length} photos).`, 'info');
    logStatus(`Enhance export downloaded ${folderName}.zip (${blobs.length} photos).`, 'ok');
  }

  async function applyEnhancedMatches(matches) {
    if (!session || !Array.isArray(matches) || matches.length === 0) return;
    const vid = session.videoId;
    pushUndo('apply enhanced photos', session);
    let applied = 0;
    for (const item of matches) {
      const member = session.members[item.memberId];
      if (!member) continue;
      try {
        const { width, height, thumbBlob } = await blobToThumbAndDims(item.file);
        const existingId = member.originalFrameId || member.frameId;
        const prevRec = existingId ? await SessionStore.getFrame(existingId) : null;
        const preservedTime = prevRec && Number.isFinite(prevRec.time) ? prevRec.time : 0;
        const newFrameId = genId('f');
        const info = currentCaptureInfo(member.name);
        info.enhanced = true;
        const frameRecord = {
          id: newFrameId,
          videoId: vid,
          time: preservedTime,
          width,
          height,
          blob: item.file,
          createdAt: Date.now(),
          info,
        };
        await SessionStore.putFrameAndThumb(frameRecord, thumbBlob);
        if (!session || session.videoId !== vid || !session.members[item.memberId]) continue;
        const cur = session.members[item.memberId];
        if (!cur.originalFrameId && cur.frameId) {
          cur.originalFrameId = cur.frameId;
        }
        cur.frameId = newFrameId;
        applied++;
      } catch (err) {
        logStatus(`Could not import ${item.file.name} for ${item.memberName}: ${err.message}`, 'warn');
      }
    }
    enhancePendingPreview = null;
    if (applied > 0) {
      await saveSessionNow(false);
      showDrawerToast(`Applied ${applied} enhanced photo${applied === 1 ? '' : 's'}.`, 'info');
      logStatus(`Applied ${applied} enhanced photo${applied === 1 ? '' : 's'}. Originals kept for Revert.`, 'ok');
    }
    renderActiveTab();
  }

  function revertEnhancedOriginals() {
    if (!session) return;
    const revertible = session.order
      .map((id) => session.members[id])
      .filter((m) => m && m.originalFrameId);
    if (revertible.length === 0) return;
    pushUndo('revert enhanced photos', session);
    for (const m of revertible) {
      m.frameId = m.originalFrameId;
      delete m.originalFrameId;
    }
    scheduleSave();
    showDrawerToast(`Reverted ${revertible.length} photo${revertible.length === 1 ? '' : 's'} to original.`, 'info');
    logStatus(`Reverted ${revertible.length} photo${revertible.length === 1 ? '' : 's'} to original captures.`, 'ok');
    renderActiveTab();
  }

  function renderEnhanceCard() {
    const details = document.createElement('details');
    details.className = 'kfr-details card';
    const revertCount = session
      ? session.order.map((id) => session.members[id]).filter((m) => m && m.originalFrameId).length
      : 0;
    if (enhancePendingPreview || revertCount > 0) details.open = true;
    details.appendChild(el('summary', '', 'Enhance Round-Trip (external app)'));
    const body = el('div', 'kfr-details-body');
    body.appendChild(
      el(
        'div',
        'muted',
        'Exports kfr-enhance-<group>_<date>/ (manifest.json written last). Have your enhancer write outputs into its enhanced/ subfolder with matching filenames.'
      )
    );
    body.appendChild(
      makeCheckbox('Include staging photos in export', enhanceIncludeStaging, (on) => {
        enhanceIncludeStaging = on;
      })
    );

    const row = el('div', 'row');
    const expBtn = el('button', 'btn sm primary', 'Export for Enhance');
    expBtn.type = 'button';
    expBtn.addEventListener('click', () => {
      expBtn.disabled = true;
      exportEnhanceBundle(enhanceIncludeStaging)
        .catch((err) => logStatus(`Enhance export failed: ${err.message}`, 'err'))
        .finally(() => {
          if (expBtn.isConnected) expBtn.disabled = false;
        });
    });
    row.appendChild(expBtn);

    const handlePickedFiles = async (rawFiles) => {
      const files = Array.isArray(rawFiles) ? rawFiles : Array.from(rawFiles || []);
      if (files.length === 0) return;
      let manifest = null;
      const manifestFile = files.find((f) => f.name.toLowerCase() === 'manifest.json');
      if (manifestFile) {
        try {
          manifest = JSON.parse(await manifestFile.text());
        } catch (_) { /* ignore bad manifest */ }
      }
      // If the user picked the parent kfr-enhance-* folder instead of enhanced/, prefer files inside enhanced/
      const inEnhanced = files.filter((f) => {
        const rel = String(f.webkitRelativePath || '').replace(/\\/g, '/').toLowerCase();
        return rel.includes('/enhanced/');
      });
      const imgCandidates = inEnhanced.length > 0 ? inEnhanced : files;
      enhancePendingPreview = matchEnhancedFiles(imgCandidates, session, manifest);
      renderActiveTab();
    };

    const folderInp = document.createElement('input');
    folderInp.type = 'file';
    folderInp.multiple = true;
    folderInp.setAttribute('webkitdirectory', '');
    folderInp.style.display = 'none';
    folderInp.addEventListener('change', () => {
      const picked = Array.from(folderInp.files || []);
      folderInp.value = '';
      handlePickedFiles(picked);
    });

    const filesInp = document.createElement('input');
    filesInp.type = 'file';
    filesInp.multiple = true;
    filesInp.accept = 'image/*,application/json';
    filesInp.style.display = 'none';
    filesInp.addEventListener('change', () => {
      const picked = Array.from(filesInp.files || []);
      filesInp.value = '';
      handlePickedFiles(picked);
    });

    if (canChooseFolder()) {
      const checkBtn = el('button', 'btn sm', 'Check enhanced/');
      checkBtn.type = 'button';
      checkBtn.title = 'Read enhanced/ directly from your saved export folder (Chrome/Edge)';
      checkBtn.addEventListener('click', async () => {
        const sess = session;
        if (!sess) return;
        checkBtn.disabled = true;
        try {
          const folder = await loadFolder();
          if (!folder) {
            showDrawerToast('Choose a folder first, or use Import enhanced/.', 'warn');
            return;
          }
          const perm = await folder.requestPermission({ mode: 'read' });
          if (perm !== 'granted') {
            showDrawerToast('Folder read permission denied.', 'warn');
            return;
          }
          if (!session || session.videoId !== sess.videoId) return;
          const r = getRosterById(sess.groupId);
          const groupName = r ? r.name : 'kpop';
          const folderName = buildEnhanceFolderName(sess, groupName);
          let expDir;
          try {
            expDir = await folder.getDirectoryHandle(folderName);
          } catch (_) {
            showDrawerToast(`No "${folderName}" folder found in "${folder.name}".`, 'warn');
            return;
          }
          let manifest = null;
          try {
            const mh = await expDir.getFileHandle('manifest.json');
            manifest = JSON.parse(await (await mh.getFile()).text());
          } catch (_) { /* optional */ }
          let enhDir;
          try {
            enhDir = await expDir.getDirectoryHandle('enhanced');
          } catch (_) {
            showDrawerToast(`No enhanced/ subfolder inside "${folderName}" yet.`, 'warn');
            return;
          }
          const picked = [];
          for await (const [, handle] of enhDir.entries()) {
            if (handle.kind === 'file') picked.push(await handle.getFile());
          }
          if (!session || session.videoId !== sess.videoId) return;
          enhancePendingPreview = matchEnhancedFiles(picked, sess, manifest);
          renderActiveTab();
        } catch (err) {
          logStatus(`Check enhanced/ failed: ${err.message}`, 'err');
        } finally {
          if (checkBtn.isConnected) checkBtn.disabled = false;
        }
      });
      row.appendChild(checkBtn);
    }

    const impFolderBtn = el('button', 'btn sm', 'Import enhanced/');
    impFolderBtn.type = 'button';
    impFolderBtn.title = 'Pick the enhanced/ folder produced by your enhancer app';
    impFolderBtn.addEventListener('click', () => folderInp.click());
    row.appendChild(impFolderBtn);

    const impFilesBtn = el('button', 'btn sm', 'Pick images…');
    impFilesBtn.type = 'button';
    impFilesBtn.title = 'Pick enhanced image files (and optional manifest.json)';
    impFilesBtn.addEventListener('click', () => filesInp.click());
    row.appendChild(impFilesBtn);

    if (revertCount > 0) {
      const revBtn = el('button', 'btn sm danger', `Revert originals (${revertCount})`);
      revBtn.type = 'button';
      revBtn.addEventListener('click', () => {
        armInlineConfirm('revert-enhanced-all', revBtn, `Revert originals (${revertCount})`, revertEnhancedOriginals);
      });
      row.appendChild(revBtn);
    }

    body.append(row, folderInp, filesInp);

    if (enhancePendingPreview) {
      const prev = el('div', 'card');
      prev.style.padding = '8px';
      const { matched, unmatched } = enhancePendingPreview;
      prev.appendChild(el('strong', '', `Ready to apply: ${matched.length} matched${unmatched.length ? ` · ${unmatched.length} unmatched` : ''}`));
      for (const m of matched) {
        prev.appendChild(el('div', 'muted', `${m.memberName} ← ${m.file.name}`));
      }
      if (unmatched.length > 0) {
        prev.appendChild(el('div', 'muted', `Skipped (unmatched): ${unmatched.join(', ')}`));
      }
      const pRow = el('div', 'row');
      pRow.style.marginTop = '6px';
      const applyBtn = el('button', 'btn sm primary', `Apply ${matched.length} Enhanced`);
      applyBtn.type = 'button';
      applyBtn.disabled = matched.length === 0;
      applyBtn.addEventListener('click', () => {
        applyBtn.disabled = true;
        applyEnhancedMatches(matched).catch((err) => logStatus(`Import failed: ${err.message}`, 'err'));
      });
      const clrBtn = el('button', 'btn sm', 'Clear');
      clrBtn.type = 'button';
      clrBtn.addEventListener('click', () => {
        enhancePendingPreview = null;
        renderActiveTab();
      });
      pRow.append(applyBtn, clrBtn);
      prev.appendChild(pRow);
      body.appendChild(prev);
    }

    details.appendChild(body);
    return details;
  }

  // Shows where files go, with buttons to change it
  function renderFolderRow(token) {
    const wrap = el('div', 'split-col');
    const text = el('div', '', 'Pictures and exports save to ');
    const nameEl = el('span', 'folder-name', DOWNLOADS);
    text.appendChild(nameEl);
    wrap.appendChild(text);
    if (!canChooseFolder()) {
      wrap.appendChild(el('div', 'muted', "This browser can't save to a folder you pick. Chrome and Edge can."));
      return wrap;
    }
    const btns = el('div', 'row');
    const pick = el('button', 'btn sm primary', 'Choose folder…');
    pick.type = 'button';
    pick.addEventListener('click', chooseFolder);
    btns.appendChild(pick);
    wrap.appendChild(btns);
    loadFolder().then(async (folder) => {
      if (!folder || token !== renderToken) return;
      nameEl.textContent = folder.name;
      pick.textContent = 'Change folder…';
      const state = await folder.queryPermission({ mode: 'readwrite' });
      if (token !== renderToken) return;
      if (state !== 'granted') {
        const allow = el('button', 'btn sm gold', 'Allow this folder');
        allow.type = 'button';
        allow.addEventListener('click', async () => {
          try {
            await openDestination();
          } catch (err) {
            logStatus(`Could not access folder: ${err.message}`, 'warn');
          }
          renderActiveTab();
        });
        btns.prepend(allow);
      }
      const reset = el('button', 'btn sm', 'Use Downloads');
      reset.type = 'button';
      reset.addEventListener('click', forgetFolder);
      btns.appendChild(reset);
    }).catch(() => {
      // The Downloads default stays shown
    });
    return wrap;
  }

  // Builds one ZIP and saves it
  async function saveZip(folder, rows, zipName) {
    const files = [];
    const blobs = [];
    const captures = [];
    for (const row of rows) {
      const frame = await SessionStore.getFrame(row.details.id);
      if (!frame || !(frame.blob instanceof Blob)) continue;
      const name = captureFolder(row.details) + captureFilename(row.details, frame.blob);
      const bytes = new Uint8Array(await frame.blob.arrayBuffer());
      files.push({ name, size: bytes.length, crc: crc32(bytes), date: new Date(frame.createdAt || Date.now()) });
      blobs.push(frame.blob);
      captures.push({ file: name, ...row.details });
    }
    if (captures.length === 0) throw new Error('No saved pictures found.');
    if (settings.zipDetails) {
      const bytes = new Uint8Array(await detailsFile(captures).arrayBuffer());
      files.push({ name: 'captures.json', size: bytes.length, crc: crc32(bytes), date: new Date() });
      blobs.push(bytes);
    }
    const { locals, directory } = buildZipHeaders(files);
    const parts = [];
    for (let i = 0; i < files.length; i++) parts.push(locals[i], blobs[i]);
    parts.push(directory);
    const where = await saveFile(folder, new Blob(parts, { type: 'application/zip' }), `${sanitizeFilename(zipName)}.zip`);
    return { count: captures.length, where };
  }

  // Writes each picture into the chosen folder. Saving the same picture again replaces its file.
  async function saveSeparately(folder, rows, name) {
    const captures = [];
    for (const { details } of rows) {
      const frame = await SessionStore.getFrame(details.id);
      if (!frame || !(frame.blob instanceof Blob)) continue;
      const file = captureFolder(details).replace('images/', '') + captureFilename(details, frame.blob);
      await writeToFolder(folder, file, frame.blob, true);
      captures.push({ file, ...details });
    }
    if (captures.length === 0) throw new Error('No saved pictures found.');
    if (settings.zipDetails && captures.length > 1) {
      await writeToFolder(folder, `${sanitizeFilename(name)}.json`, detailsFile(captures), false);
    }
    return { count: captures.length, where: `"${folder.name}"` };
  }

  // Saves separate pictures into the chosen folder. In Downloads, several become one ZIP.
  async function savePictures(loadRows, name, auto) {
    let folder = await openDestination(auto);
    const rows = await loadRows();
    if (folder && (rows.length === 1 || settings.folderPictures === 'files')) {
      try {
        return await saveSeparately(folder, rows, name);
      } catch (err) {
        warnFolderFailed(folder, err);
        folder = null;
      }
    }
    if (rows.length !== 1) return saveZip(folder, rows, name);
    const { details } = rows[0];
    const frame = await SessionStore.getFrame(details.id);
    if (!frame || !(frame.blob instanceof Blob)) throw new Error('The picture is missing from storage.');
    downloadBlob(frame.blob, captureFilename(details, frame.blob));
    return { count: 1, where: DOWNLOADS };
  }

  function savedMessage({ count, where }) {
    return `${count} picture${count === 1 ? '' : 's'} to ${where}`;
  }

  // Runs a save from a button, which stays disabled until it finishes
  async function runSave(btn, save) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      logStatus(`Saved ${savedMessage(await save())}.`, 'ok');
    } catch (err) {
      logStatus(`Save failed: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  let autoDownloading = false;

  // The time of the newest capture already downloaded is shared by every open YouTube tab
  async function maybeAutoDownload() {
    const option = settings.autoDownload;
    if (option === 'off' || autoDownloading || typeof GM_getValue !== 'function') return;
    autoDownloading = true;
    try {
      const doneUntil = Number(GM_getValue(GM_KEY_AUTO_DOWNLOADED, 0)) || 0;
      const rows = await loadCaptureRows((f) => f.createdAt > doneUntil);
      const times = rows.map((x) => x.createdAt);
      if (!isAutoDownloadDue(option, times, Date.now())) return;
      if ((Number(GM_getValue(GM_KEY_AUTO_DOWNLOADED, 0)) || 0) !== doneUntil) return; // Another tab got there first
      GM_setValue(GM_KEY_AUTO_DOWNLOADED, Math.max(...times));
      try {
        const saved = await savePictures(async () => rows, `kpop-fit-auto-${today()}`, true);
        logStatus(`Automatically saved ${savedMessage(saved)}.`, 'ok');
      } catch (err) {
        GM_setValue(GM_KEY_AUTO_DOWNLOADED, doneUntil);
        throw err;
      }
    } catch (err) {
      logStatus(`Automatic save failed: ${err.message}`, 'err');
    } finally {
      autoDownloading = false;
    }
  }

  function setKeepAllCaptures(on) {
    settings.keepAllCaptures = on;
    RosterStore.saveSettings(settings);
    if (!on) {
      logStatus('New captures follow the normal cleanup again. Captures taken while this was on stay here.', 'info');
      return;
    }
    logStatus('Keeping every capture from now on.', 'ok');
    if (!navigator.storage || !navigator.storage.persist) return;
    navigator.storage.persist().then((safe) => {
      if (!safe) logStatus('The browser may still clear storage if your disk runs very low. Export now and then.', 'warn');
    }).catch(() => {
      // Persistence is a bonus; captures are still kept
    });
  }

  function renderLibraryTab(token) {
    const optCard = el('div', 'card');
    const keepLbl = el('label', 'row');
    const keepCb = document.createElement('input');
    keepCb.type = 'checkbox';
    keepCb.checked = settings.keepAllCaptures;
    keepCb.addEventListener('change', () => setKeepAllCaptures(keepCb.checked));
    keepLbl.appendChild(keepCb);
    keepLbl.appendChild(el('strong', '', 'Keep every capture'));
    optCard.appendChild(keepLbl);
    optCard.appendChild(
      el('div', 'muted', 'New captures stay here until you delete them, even after they leave staging or you replace them. Clearing YouTube site data still removes them.')
    );
    bodyEl.appendChild(optCard);

    const libCard = el('div', 'card');
    const head = el('div', 'row-between');
    const countEl = el('strong', '', 'Captures');
    head.appendChild(countEl);
    const scopeBtns = el('div', 'row');
    for (const [id, label] of [['all', 'All videos'], ['video', 'This video']]) {
      const b = el('button', `btn sm ${libraryScope === id ? 'active' : ''}`, label);
      b.type = 'button';
      b.disabled = id === 'video' && !pageVideoId && !activeVideoId;
      b.addEventListener('click', () => {
        libraryScope = id;
        libraryLimit = LIBRARY_PAGE;
        renderActiveTab();
      });
      scopeBtns.appendChild(b);
    }
    head.appendChild(scopeBtns);
    libCard.appendChild(head);

    const statusBar = el('div', 'row');
    for (const [id, label] of [['all', 'All'], ['library', 'Unused'], ['member', 'In session'], ['staging', 'In staging']]) {
      const sb = el('button', `btn sm ${libraryStatusFilter === id ? 'active' : ''}`, label);
      sb.type = 'button';
      sb.addEventListener('click', () => {
        libraryStatusFilter = id;
        libraryLimit = LIBRARY_PAGE;
        renderActiveTab();
      });
      statusBar.appendChild(sb);
    }
    libCard.appendChild(statusBar);

    const actRow = el('div', 'row');
    const zipBtn = el('button', 'btn sm primary', 'Export images');
    zipBtn.type = 'button';
    zipBtn.disabled = true;
    zipBtn.title = 'Full-size images, sorted the way you chose in Settings';
    zipBtn.addEventListener('click', () => runSave(zipBtn, () => {
      const scope = libraryScope === 'video' ? `-${pageVideoId || activeVideoId}` : '';
      return savePictures(() => loadCaptureRows(inLibraryScope), `kpop-fit-captures${scope}-${today()}`);
    }));
    const delVideoSel = document.createElement('select');
    delVideoSel.style.maxWidth = '220px';
    delVideoSel.style.display = 'none';
    delVideoSel.setAttribute('aria-label', 'Choose video to delete unused pictures from');
    const bulkDelBtn = el('button', 'btn sm danger', 'Delete unused');
    bulkDelBtn.type = 'button';
    bulkDelBtn.disabled = true;
    bulkDelBtn.title = 'Delete unlinked Library pictures (keeps photos currently used in sessions or staging)';
    actRow.append(zipBtn, delVideoSel, bulkDelBtn);
    libCard.appendChild(renderFolderRow(token));
    libCard.appendChild(actRow);
    const grid = el('div', 'library-grid');
    libCard.appendChild(grid);
    bodyEl.appendChild(libCard);

    loadCaptureRows(inLibraryScope).then((rows) => {
      if (token !== renderToken) return;
      const total = rows.reduce((n, x) => n + x.size, 0);
      const unlinked = rows.filter((x) => x.details.place === 'library');
      countEl.textContent = `${rows.length} capture${rows.length === 1 ? '' : 's'} (${formatBytes(total)})`;
      zipBtn.disabled = rows.length === 0;

      // Group unlinked captures by video so you can delete a whole video in one click
      const byVideo = new Map();
      for (const r of unlinked) {
        const vid = r.details.videoId || '';
        if (!vid) continue;
        if (!byVideo.has(vid)) {
          byVideo.set(vid, {
            videoId: vid,
            label: r.details.song || r.details.videoTitle || r.details.group || vid,
            ids: [],
          });
        }
        byVideo.get(vid).ids.push(r.details.id);
      }

      const updateBulkBtn = () => {
        const selectedVid = libraryScope === 'video' ? (pageVideoId || activeVideoId || '') : delVideoSel.value;
        const targetIds = libraryScope === 'video'
          ? unlinked.map((x) => x.details.id)
          : (selectedVid && byVideo.has(selectedVid) ? byVideo.get(selectedVid).ids : unlinked.map((x) => x.details.id));
        const usedCount = selectedVid
          ? rows.filter((x) => x.details.place !== 'library' && x.details.videoId === selectedVid).length
          : (rows.length - unlinked.length);
        const label = libraryScope === 'video'
          ? `Delete from video (${targetIds.length})`
          : (selectedVid ? `Delete video (${targetIds.length})` : `Delete all unused (${targetIds.length})`);
        bulkDelBtn.textContent = label;
        bulkDelBtn.disabled = targetIds.length === 0;
        bulkDelBtn.title = usedCount > 0
          ? `Deletes ${targetIds.length} unlinked picture${targetIds.length === 1 ? '' : 's'} (${usedCount} still in use by sessions/staging)`
          : `Deletes ${targetIds.length} unlinked picture${targetIds.length === 1 ? '' : 's'}`;
      };

      if (libraryScope === 'all' && byVideo.size > 0) {
        const labelCounts = new Map();
        for (const info of byVideo.values()) labelCounts.set(info.label, (labelCounts.get(info.label) || 0) + 1);
        delVideoSel.style.display = '';
        delVideoSel.appendChild(new Option(`All videos (${unlinked.length})`, ''));
        for (const info of byVideo.values()) {
          const text = labelCounts.get(info.label) > 1 ? `${info.label} · ${info.videoId.slice(0, 6)}` : info.label;
          delVideoSel.appendChild(new Option(`${text} (${info.ids.length})`, info.videoId));
        }
        delVideoSel.addEventListener('change', () => {
          if (confirmActionKey && confirmActionKey.startsWith('bulk-del-lib-')) {
            confirmActionKey = '';
            confirmActionReset = null;
            if (confirmActionTimer !== null) {
              cancelTimer(confirmActionTimer);
              confirmActionTimer = null;
            }
          }
          updateBulkBtn();
        });
      } else {
        delVideoSel.style.display = 'none';
      }
      updateBulkBtn();

      bulkDelBtn.addEventListener('click', () => {
        const selectedVid = libraryScope === 'video' ? (pageVideoId || activeVideoId || '') : delVideoSel.value;
        const targetIds = libraryScope === 'video'
          ? unlinked.map((x) => x.details.id)
          : (selectedVid && byVideo.has(selectedVid) ? byVideo.get(selectedVid).ids : unlinked.map((x) => x.details.id));
        if (targetIds.length === 0) return;
        const confirmKey = `bulk-del-lib-${selectedVid || 'all'}`;
        armInlineConfirm(confirmKey, bulkDelBtn, `Confirm ${targetIds.length}?`, async () => {
          try {
            await SessionStore.deleteFrames(targetIds);
            revokeThumbIds(targetIds);
            logStatus(`Deleted ${targetIds.length} picture${targetIds.length === 1 ? '' : 's'} from Library.`, 'ok');
          } catch (err) {
            logStatus(`Bulk delete failed: ${err.message}`, 'err');
          }
          renderActiveTab();
        });
      });

      if (rows.length === 0) {
        libCard.appendChild(el('div', 'muted', 'No captures here yet.'));
        return;
      }
      if (unlinked.length === 0) {
        libCard.appendChild(el('div', 'muted', `All ${rows.length} capture${rows.length === 1 ? ' is' : 's are'} still used by saved sessions or staging. Remove them there (or delete the session in History) to unlock deleting them here.`));
      }
      const filteredRows = libraryStatusFilter === 'all'
        ? rows
        : rows.filter((x) => x.details.place === libraryStatusFilter);
      if (filteredRows.length === 0) {
        libCard.appendChild(el('div', 'muted', 'No captures match this filter.'));
        return;
      }
      for (const { details: d } of filteredRows.slice(0, libraryLimit)) grid.appendChild(renderLibraryItem(d, token));
      if (filteredRows.length > libraryLimit) {
        const more = el('button', 'btn sm', `Show more (${filteredRows.length - libraryLimit} left)`);
        more.type = 'button';
        more.addEventListener('click', () => {
          libraryLimit += LIBRARY_PAGE;
          renderActiveTab();
        });
        libCard.appendChild(more);
      }
    }).catch((err) => {
      if (token !== renderToken) return;
      libCard.appendChild(el('div', 'muted', `Could not load captures: ${err.message}`));
    });
  }

  function renderLibraryItem(d, token) {
    const item = el('div', 'library-item');
    const img = document.createElement('img');
    img.alt = d.member || 'Capture';
    getThumbUrl(d.id).then((url) => {
      if (token === renderToken && url) img.src = url;
    }).catch(() => {});
    item.appendChild(img);
    const title = el('div', '', d.member || (d.place === 'staging' ? 'In staging' : 'Unassigned'));
    item.appendChild(title);
    const placeLabel = d.place === 'member' ? 'In session' : d.place === 'staging' ? 'In staging' : 'Unused';
    const sub = el('div', 'muted', [d.group, d.song, formatTime(d.time), placeLabel].filter(Boolean).join(' · '));
    sub.title = d.videoTitle || d.videoId;
    item.appendChild(sub);

    const acts = el('div', 'row');
    if (d.place === 'library' && session && d.videoId === session.videoId) {
      const useBtn = el('button', 'btn sm', '+ Staging');
      useBtn.type = 'button';
      useBtn.title = 'Put this capture back in the staging strip';
      useBtn.addEventListener('click', () => {
        if (!session || session.videoId !== d.videoId) return;
        if (session.staging.some((x) => x.frameId === d.id)) return;
        pushUndo('restore from Library', session);
        session.staging.unshift({ frameId: d.id, time: d.time });
        if (session.staging.length > settings.maxStaging) {
          session.staging.splice(settings.maxStaging);
          logStatus(stagingFullMessage(), 'warn');
        }
        scheduleSave();
        renderActiveTab();
      });
      acts.appendChild(useBtn);
    } else if (d.place !== 'library' && d.videoId) {
      const openSessBtn = el('button', 'btn sm', 'Open');
      openSessBtn.type = 'button';
      openSessBtn.title = 'Open the session using this picture';
      openSessBtn.addEventListener('click', () => openSavedSession(d.videoId));
      acts.appendChild(openSessBtn);
    }
    const del = el('button', 'btn sm danger', '×');
    del.type = 'button';
    del.disabled = d.place !== 'library';
    del.title = del.disabled ? 'In use by a session. Remove it there first.' : 'Delete this capture for good';
    del.addEventListener('click', () => {
      armInlineConfirm(`del-cap-${d.id}`, del, 'Delete?', async () => {
        try {
          await SessionStore.deleteFrames([d.id]);
          revokeThumbIds([d.id]);
        } catch (err) {
          logStatus(`Delete failed: ${err.message}`, 'err');
        }
        renderActiveTab();
      });
    });
    acts.appendChild(del);
    item.appendChild(acts);
    return item;
  }

  // --- Tab: Sessions (find and reopen earlier ones) ---
  const SESSION_PAGE = 30;
  const sessionQuery = { text: '', group: '', member: '', tag: '', minScore: '' };
  let sessionLimit = SESSION_PAGE;

  async function openSavedSession(videoId) {
    activeTab = 'session';
    // Reloading the open session would throw away its Undo history
    if (session && session.videoId === videoId) {
      renderActiveTab();
      return;
    }
    await loadVideoSession(videoId);
    // The bar offers a way back to the video that is playing
    if (pageVideoId && pageVideoId !== videoId) {
      try {
        const playing = await SessionStore.getSession(pageVideoId);
        pageHasSaved = Boolean(playing && !isUntouchedSession(playing));
      } catch (_) {
        // Starting a session reports storage problems
      }
      renderPageBar();
    }
  }

  async function togglePinned(videoId) {
    if (session && session.videoId === videoId) {
      session.pinned = !session.pinned;
      scheduleSave();
      renderActiveTab();
      return;
    }
    try {
      const stored = await SessionStore.getSession(videoId);
      if (!stored) return;
      const res = await SessionStore.saveSessionWithRevision({ ...stored, pinned: !stored.pinned }, stored.revision, false);
      if (res && res.conflict) logStatus('Another tab changed that session. Try again.', 'warn');
    } catch (err) {
      logStatus(`Could not update pin: ${err.message}`, 'err');
    }
    renderActiveTab();
  }

  async function deleteSavedSession(s) {
    const stored = (await SessionStore.getSession(s.videoId)) || s;
    const allIds = await SessionStore.listAllFrameIds();
    const unrelated = new Set(findOrphanFrameIds([stored], allIds));
    const ownIds = allIds.filter((id) => !unrelated.has(id));
    const keptIds = ownIds.filter((id) => settings.keepAllCaptures || isKeptFrameId(id));
    const removeIds = ownIds.filter((id) => !keptIds.includes(id));
    // Kept images stay in the Library, so copy the session's details onto them first
    const roster = getRosterById(stored.groupId);
    for (const id of keptIds) {
      const frame = await SessionStore.getFrame(id);
      if (!frame) continue;
      const { group, song, show, date, videoTitle, member, score, tags, note, crop } =
        describeCapture(frame, stored, roster ? roster.name : '');
      await SessionStore.updateFrameInfo(id, { group, song, show, date, videoTitle, member, score, tags, note, crop });
    }
    await SessionStore.deleteSession(s.videoId);
    await SessionStore.deleteFrames(removeIds);
    revokeThumbIds(removeIds);
    if (keptIds.length > 0) logStatus(`Session deleted. ${keptIds.length} image(s) kept in the Library.`, 'info');
    const isActive = s.videoId === activeVideoId;
    await cleanUpStorage(isActive ? '' : activeVideoId, isActive ? undefined : collectUndoFrameIds());
    if (isActive) await loadVideoSession(pageVideoId, { skipFlush: true });
    else renderActiveTab();
  }

  function renderSessionItem({ session: s, matched }, token) {
    const item = el('div', 'card session-item');
    const roster = getRosterById(s.groupId);
    const meta = s.meta || {};
    const title = [roster ? roster.name : '', meta.song].filter(Boolean).join(' · ') || meta.videoTitle || s.videoId;
    const head = el('div', 'row-between');
    head.appendChild(el('strong', '', title));
    head.appendChild(el('span', 'muted', [s.pinned ? '📌 Pinned' : '', s.status === 'finalized' ? '✓ Finalized' : ''].filter(Boolean).join(' ')));
    item.appendChild(head);

    const members = s.order.map((id) => s.members[id]).filter(Boolean);
    const { average, mvpNames } = computeSessionRatings(members);
    const line = [meta.date, meta.show, average === null ? 'Not rated' : `Avg ${average.toFixed(1)} · MVP ${mvpNames.join(', ')}`];
    item.appendChild(el('div', 'muted', line.filter(Boolean).join(' · ')));

    // With a member, tag or score filter, show who matched
    const shown = (matched.length ? matched : members).filter((m) => m.frameId || matched.length).slice(0, 8);
    if (shown.length) {
      const strip = el('div', 'row');
      for (const m of shown) {
        const tile = el('div', 'session-thumb');
        if (m.frameId) {
          const img = document.createElement('img');
          img.alt = m.name;
          getThumbUrl(m.frameId).then((url) => {
            if (token === renderToken && url) img.src = url;
          }).catch(() => {});
          tile.appendChild(img);
        }
        const score = m.score === null ? '' : ` ${formatRatingDisplay(m.score, settings.ratingMode)}`;
        tile.appendChild(el('div', 'muted', `${m.name}${score}`));
        strip.appendChild(tile);
      }
      item.appendChild(strip);
    }

    const acts = el('div', 'row');
    const open = el('button', 'btn sm primary', s.videoId === activeVideoId ? 'Go to' : 'Open');
    open.type = 'button';
    open.addEventListener('click', () => openSavedSession(s.videoId));
    const watch = document.createElement('a');
    watch.className = 'btn sm';
    watch.textContent = 'Video ↗';
    watch.href = `https://www.youtube.com/watch?v=${encodeURIComponent(s.videoId)}`;
    watch.target = '_blank';
    watch.rel = 'noopener';
    watch.style.textDecoration = 'none';
    const pin = el('button', `btn sm ${s.pinned ? 'gold' : ''}`, s.pinned ? 'Unpin' : 'Pin');
    pin.type = 'button';
    pin.addEventListener('click', () => togglePinned(s.videoId));
    const del = el('button', 'btn sm danger', 'Delete');
    del.type = 'button';
    del.addEventListener('click', () => {
      armInlineConfirm(`del-sess-${s.videoId}`, del, 'Confirm delete?', () => {
        deleteSavedSession(s).catch((err) => logStatus(`Delete failed: ${err.message}`, 'err'));
      });
    });
    acts.append(open, watch, pin, del);
    item.appendChild(acts);
    return item;
  }

  let historySubTab = 'sessions'; // 'sessions' | 'stats' | 'compare'
  let statsGroupFilter = '';
  let statsEraFilter = '';
  let statsSelectedMember = '';
  let compareIds = [];
  let compareMemberFilter = '';

  function renderSessionsTab(token) {
    const subBar = el('div', 'sub-tabs');
    for (const [id, label] of [['sessions', 'Sessions'], ['stats', 'Stats'], ['compare', 'Compare']]) {
      const b = el('button', `sub-tab ${historySubTab === id ? 'active' : ''}`, label);
      b.type = 'button';
      b.addEventListener('click', () => {
        historySubTab = id;
        renderActiveTab();
      });
      subBar.appendChild(b);
    }
    bodyEl.appendChild(subBar);

    const groupNames = Object.fromEntries(rosters.map((r) => [r.id, r.name]));
    const loadingCard = el('div', 'muted', 'Loading…');
    bodyEl.appendChild(loadingCard);

    SessionStore.listSessions().then((all) => {
      if (token !== renderToken) return;
      loadingCard.remove();
      const rows = all.filter((s) => !isUntouchedSession(s));
      if (historySubTab === 'stats') {
        renderHistoryStats(rows, groupNames, token);
      } else if (historySubTab === 'compare') {
        renderHistoryCompare(rows, groupNames, token);
      } else {
        renderHistoryList(rows, groupNames, token);
      }
    }).catch((err) => {
      if (token !== renderToken) return;
      loadingCard.textContent = `Error: ${err.message}`;
    });
  }

  function renderHistoryList(rows, groupNames, token) {
    const filters = el('div', 'card');
    const search = document.createElement('input');
    search.type = 'text';
    search.placeholder = 'Search song, show, date, member, note…';
    search.setAttribute('aria-label', 'Search sessions');
    search.value = sessionQuery.text;
    filters.appendChild(search);
    const grid = el('div', 'filter-grid');
    filters.appendChild(grid);
    const summary = el('div', 'muted', '');
    filters.appendChild(summary);
    bodyEl.appendChild(filters);
    const list = el('div', 'sessions-grid');
    bodyEl.appendChild(list);

    const renderList = () => {
      clearChildren(list);
      const found = searchSessions(rows, sessionQuery, groupNames);
      const limitNote = settings.keepAllCaptures ? '' : ` Only the last ${settings.maxSessions} are kept, plus pinned and finalized ones.`;
      summary.textContent = `${found.length} of ${rows.length} sessions.${limitNote}`;
      for (const row of found.slice(0, sessionLimit)) list.appendChild(renderSessionItem(row, token));
      if (found.length > sessionLimit) {
        const more = el('button', 'btn sm', `Show more (${found.length - sessionLimit} left)`);
        more.type = 'button';
        more.addEventListener('click', () => {
          sessionLimit += SESSION_PAGE;
          renderList();
        });
        list.appendChild(more);
      }
    };
    const changed = () => {
      sessionLimit = SESSION_PAGE;
      renderList();
    };
    search.addEventListener('input', () => {
      sessionQuery.text = search.value;
      changed();
    });

    const addFilter = (key, label, options) => {
      const lbl = el('label', 'field', label);
      const select = document.createElement('select');
      select.appendChild(new Option('Any', ''));
      for (const [value, text] of options) select.appendChild(new Option(text, value));
      if (sessionQuery[key] && !options.some(([value]) => value === sessionQuery[key])) sessionQuery[key] = '';
      select.value = sessionQuery[key];
      select.addEventListener('change', () => {
        sessionQuery[key] = select.value;
        changed();
      });
      lbl.appendChild(select);
      grid.appendChild(lbl);
    };

    const members = rows.flatMap((s) => Object.values(s.members));
    const sorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const groups = sorted(rows.map((s) => s.groupId)).map((id) => [id, groupNames[id] || id]);
    addFilter('group', 'Group', groups);
    addFilter('member', 'Member', sorted(members.map((m) => m.name)).map((n) => [n, n]));
    addFilter('tag', 'Tag', sorted(members.flatMap((m) => m.tags || [])).map((t) => [t, t]));
    addFilter('minScore', 'Score at least', [9.5, 9, 8.5, 8, 7, 6].map((n) => [String(n), String(n)]));
    renderList();
  }

  function makeEmptyState(message, btnLabel, onClick) {
    const card = el('div', 'card empty-state');
    card.appendChild(el('div', 'muted', message));
    if (btnLabel && typeof onClick === 'function') {
      const b = el('button', 'btn sm', btnLabel);
      b.type = 'button';
      b.addEventListener('click', onClick);
      card.appendChild(b);
    }
    return card;
  }

  function renderHistoryStats(rows, groupNames, token) {
    if (rows.length === 0) {
      bodyEl.appendChild(makeEmptyState('Rate a few outfits on the Session tab to unlock member analytics.', 'Go to Session', () => {
        activeTab = 'session';
        renderActiveTab();
      }));
      return;
    }
    const groups = [...new Set(rows.map((s) => s.groupId).filter(Boolean))].sort((a, b) =>
      (groupNames[a] || a).localeCompare(groupNames[b] || b)
    );
    if (statsGroupFilter && !groups.includes(statsGroupFilter)) statsGroupFilter = '';

    const eraStats = computeEraStats(rows, statsGroupFilter);
    const eraNames = eraStats.map((e) => e.era);
    if (statsEraFilter && !eraNames.some((n) => n.toLowerCase() === statsEraFilter.toLowerCase())) {
      statsEraFilter = '';
    }
    const filteredRows = statsEraFilter
      ? rows.filter((s) => s.meta && typeof s.meta.era === 'string' && s.meta.era.trim().toLowerCase() === statsEraFilter.toLowerCase())
      : rows;

    const filterCard = el('div', 'card');
    const stats = computeHistoryStats(filteredRows, statsGroupFilter);
    const groupLabel = [
      statsGroupFilter ? (groupNames[statsGroupFilter] || statsGroupFilter) : 'All groups',
      statsEraFilter || '',
    ].filter(Boolean).join(' · ');
    const filterRow = el('div', 'row');
    const lbl = el('label', 'field', 'Filter by group');
    lbl.style.flex = '1';
    const sel = document.createElement('select');
    sel.appendChild(new Option('All groups', ''));
    for (const gid of groups) sel.appendChild(new Option(groupNames[gid] || gid, gid));
    sel.value = statsGroupFilter;
    sel.addEventListener('change', () => {
      statsGroupFilter = sel.value;
      renderActiveTab();
    });
    lbl.appendChild(sel);
    filterRow.appendChild(lbl);

    if (eraNames.length > 0) {
      const eLbl = el('label', 'field', 'Filter by era');
      eLbl.style.flex = '1';
      const eSel = document.createElement('select');
      eSel.appendChild(new Option('All eras', ''));
      for (const name of eraNames) eSel.appendChild(new Option(name, name));
      eSel.value = statsEraFilter;
      eSel.addEventListener('change', () => {
        statsEraFilter = eSel.value;
        renderActiveTab();
      });
      eLbl.appendChild(eSel);
      filterRow.appendChild(eLbl);
    }

    const fileSuffix = `${statsGroupFilter || 'all'}${statsEraFilter ? `_${statsEraFilter}` : ''}`;
    const exportCsvBtn = el('button', 'btn sm', 'Export CSV');
    exportCsvBtn.type = 'button';
    exportCsvBtn.addEventListener('click', () => {
      const csv = buildStatsCsv(stats, groupLabel);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const fname = `${sanitizeFilename(`kpop_fit_stats_${fileSuffix}`)}.csv`;
      downloadBlob(blob, fname);
      logStatus(`Exported stats CSV (${fname}).`, 'ok');
    });
    const exportJsonBtn = el('button', 'btn sm', 'Export JSON');
    exportJsonBtn.type = 'button';
    exportJsonBtn.addEventListener('click', () => {
      const payload = JSON.stringify({
        exportedAt: new Date().toISOString(),
        groupFilter: statsGroupFilter || null,
        eraFilter: statsEraFilter || null,
        groupLabel,
        ...stats,
      }, null, 2);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const fname = `${sanitizeFilename(`kpop_fit_stats_${fileSuffix}`)}.json`;
      downloadBlob(blob, fname);
      logStatus(`Exported stats JSON (${fname}).`, 'ok');
    });
    const btnWrap = el('div', 'row');
    btnWrap.style.alignSelf = 'flex-end';
    btnWrap.append(exportCsvBtn, exportJsonBtn);
    filterRow.appendChild(btnWrap);
    filterCard.appendChild(filterRow);
    bodyEl.appendChild(filterCard);
    const kpiGrid = el('div', 'kpi-grid');
    const kpis = [
      [String(stats.sessionCount), 'Sessions'],
      [String(stats.ratedCount), 'Rated Fits'],
      [stats.overallAvg !== null ? stats.overallAvg.toFixed(1) : '—', 'Overall Avg'],
      [stats.topTags[0] ? stats.topTags[0].tag : '—', 'Top Tag'],
    ];
    for (const [val, label] of kpis) {
      const k = el('div', 'kpi-card');
      k.append(el('div', 'kpi-val', val), el('div', 'kpi-lbl', label));
      kpiGrid.appendChild(k);
    }
    bodyEl.appendChild(kpiGrid);

    const statsGrid = el('div', 'stats-grid');
    const dist = computeTierDistribution(filteredRows, statsGroupFilter);
    if (dist.total > 0) {
      const distCard = el('div', 'card');
      distCard.appendChild(el('strong', '', 'Tier Distribution'));
      for (const tier of ['S', 'A', 'B', 'C', 'D']) {
        const count = dist[tier];
        const pct = Math.round((count / dist.total) * 100);
        const row = el('div', 'stat-row');
        const head = el('div', 'stat-head');
        head.append(
          el('span', `tier-pill tier-${tier.toLowerCase()}`, tier),
          el('span', 'muted', `${count} (${pct}%)`)
        );
        const track = el('div', 'stat-bar-track');
        const fill = el('div', `stat-bar-fill tier-${tier.toLowerCase()}`);
        fill.style.width = `${count > 0 ? Math.max(4, pct) : 0}%`;
        track.appendChild(fill);
        row.append(head, track);
        distCard.appendChild(row);
      }
      statsGrid.appendChild(distCard);
    }

    if (stats.topTags.length > 0) {
      const tagCard = el('div', 'card');
      tagCard.appendChild(el('strong', '', 'Most-Used Tags'));
      const maxC = stats.topTags[0].count;
      for (const t of stats.topTags.slice(0, 10)) {
        const row = el('div', 'stat-row');
        const head = el('div', 'stat-head');
        head.append(el('span', '', t.tag), el('span', 'muted', `${t.count}`));
        const track = el('div', 'stat-bar-track');
        const fill = el('div', 'stat-bar-fill tag-fill');
        fill.style.width = `${Math.max(8, Math.round((t.count / maxC) * 100))}%`;
        track.appendChild(fill);
        row.append(head, track);
        tagCard.appendChild(row);
      }
      statsGrid.appendChild(tagCard);
    }
    if (statsGrid.children.length > 0) bodyEl.appendChild(statsGrid);

    if (eraStats.length > 0) {
      const eraCard = el('div', 'card');
      eraCard.appendChild(el('strong', '', 'Best Eras (click to filter)'));
      for (const e of eraStats.slice(0, 12)) {
        const active = statsEraFilter.toLowerCase() === e.era.toLowerCase();
        const eBtn = el('button', `stat-row-btn ${active ? 'active' : ''}`);
        eBtn.type = 'button';
        eBtn.addEventListener('click', () => {
          statsEraFilter = active ? '' : e.era;
          renderActiveTab();
        });
        const row = el('div', 'stat-row');
        const head = el('div', 'stat-head');
        const left = el('span', '', `${e.era} (${e.sessionCount} ${e.sessionCount === 1 ? 'stage' : 'stages'})`);
        const tier = e.avg !== null ? scoreToTier(e.avg) : 'D';
        const right = el('span', 'row');
        if (e.avg !== null) {
          right.append(
            el('span', `tier-pill tier-${tier.toLowerCase()}`, tier),
            el('span', 'stat-num', e.avg.toFixed(2))
          );
        } else {
          right.appendChild(el('span', 'muted', 'Unrated'));
        }
        head.append(left, right);
        const track = el('div', 'stat-bar-track');
        const fill = el('div', `stat-bar-fill tier-${tier.toLowerCase()}`);
        fill.style.width = `${e.avg !== null ? clamp(e.avg * 10, 6, 100) : 0}%`;
        track.appendChild(fill);
        row.append(head, track);
        if (e.topMember) row.appendChild(el('div', 'muted', `Top: ${e.topMember}`));
        eBtn.appendChild(row);
        eraCard.appendChild(eBtn);
      }
      bodyEl.appendChild(eraCard);
    }

    const lbCard = el('div', 'card');
    lbCard.appendChild(el('strong', '', 'Member Leaderboard (click for Top 3 fits)'));
    if (statsSelectedMember && !stats.members.some((m) => m.name === statsSelectedMember)) {
      statsSelectedMember = '';
    }
    if (stats.members.length === 0) {
      lbCard.appendChild(el('div', 'muted', 'No scored outfits yet for this filter.'));
    } else {
      for (const m of stats.members.slice(0, 20)) {
        const isSelected = statsSelectedMember === m.name;
        const rowBtn = el('button', `stat-row-btn ${isSelected ? 'active' : ''}`);
        rowBtn.type = 'button';
        rowBtn.addEventListener('click', () => {
          statsSelectedMember = isSelected ? '' : m.name;
          renderActiveTab();
        });
        const row = el('div', 'stat-row');
        const head = el('div', 'stat-head');
        const left = el('span', '', `${isSelected ? '▾ ' : '▸ '}${m.name}${m.mvpCount > 0 ? `  👑${m.mvpCount}` : ''}`);
        const tier = scoreToTier(m.avg);
        const right = el('span', 'row');
        const pill = el('span', `tier-pill tier-${tier.toLowerCase()}`, tier);
        right.append(pill, el('span', 'stat-num', `${m.avg.toFixed(2)} (${m.count})`));
        head.append(left, right);
        const track = el('div', 'stat-bar-track');
        const fill = el('div', `stat-bar-fill tier-${tier.toLowerCase()}`);
        fill.style.width = `${clamp(m.avg * 10, 6, 100)}%`;
        track.appendChild(fill);
        row.append(head, track);
        rowBtn.appendChild(row);
        lbCard.appendChild(rowBtn);

        if (isSelected) {
          const best = getMemberBestFits(filteredRows, m.name, statsGroupFilter, 3);
          if (best.length > 0) {
            const gallery = el('div', 'best-gallery');
            for (const fit of best) {
              const tile = el('div', 'best-tile');
              if (fit.frameId) {
                const im = document.createElement('img');
                im.className = 'best-thumb';
                im.alt = `${m.name} ${fit.song || ''}`;
                getThumbUrl(fit.frameId).then((url) => {
                  if (token === renderToken && url) im.src = url;
                }).catch(() => {});
                tile.appendChild(im);
              } else {
                tile.appendChild(el('div', 'best-thumb cmp-empty', 'No photo'));
              }
              const sHead = el('div', 'stat-head');
              sHead.append(
                el('span', `tier-pill tier-${(fit.tier || 'd').toLowerCase()}`, `${fit.score.toFixed(1)} ${fit.tier || ''}`),
                el('span', 'muted', fit.date || '')
              );
              tile.appendChild(sHead);
              tile.appendChild(el('div', 'muted', fit.song || fit.show || fit.videoId));
              const openFit = el('button', 'btn sm', 'Open');
              openFit.type = 'button';
              openFit.addEventListener('click', (e) => {
                e.stopPropagation();
                openSavedSession(fit.videoId);
              });
              tile.appendChild(openFit);
              gallery.appendChild(tile);
            }
            lbCard.appendChild(gallery);
          }
        }
      }
    }
    bodyEl.appendChild(lbCard);
  }

  function renderHistoryCompare(rows, groupNames, token) {
    if (rows.length < 2) {
      bodyEl.appendChild(makeEmptyState('Save at least 2 sessions to compare outfits side by side.', 'Go to Session', () => {
        activeTab = 'session';
        renderActiveTab();
      }));
      return;
    }
    const validSet = new Set(rows.map((s) => s.videoId));
    compareIds = compareIds.filter((id) => validSet.has(id)).slice(0, 3);
    if (compareIds.length < 2) {
      const sorted = [...rows].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      // Reverse to oldest -> newest so score deltas and Biggest shift point forward in time
      compareIds = sorted.slice(0, 2).reverse().map((s) => s.videoId);
    }

    const pickCard = el('div', 'card');
    pickCard.appendChild(el('strong', '', 'Pick 2–3 sessions to compare'));
    const picker = el('div', 'cmp-picker');
    const byId = new Map(rows.map((s) => [s.videoId, s]));
    for (const s of rows) {
      const label = [(s.meta && s.meta.song) || groupNames[s.groupId] || s.videoId, s.meta && s.meta.date].filter(Boolean).join(' · ');
      const active = compareIds.includes(s.videoId);
      const chip = el('button', `cmp-chip ${active ? 'active' : ''}`, label);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        if (compareIds.includes(s.videoId)) {
          if (compareIds.length <= 1) return;
          compareIds = compareIds.filter((id) => id !== s.videoId);
        } else {
          if (compareIds.length >= 3) compareIds.shift();
          compareIds.push(s.videoId);
        }
        renderActiveTab();
      });
      picker.appendChild(chip);
    }
    pickCard.appendChild(picker);

    const selected = compareIds.map((id) => byId.get(id)).filter(Boolean);
    const memberNames = [...new Set(selected.flatMap((s) => Object.values(s.members).map((m) => m.name)).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b)
    );
    if (compareMemberFilter && !memberNames.includes(compareMemberFilter)) compareMemberFilter = '';

    const ctrlRow = el('div', 'row');
    const mSel = document.createElement('select');
    mSel.style.flex = '1';
    mSel.appendChild(new Option('All members', ''));
    for (const n of memberNames) mSel.appendChild(new Option(n, n));
    mSel.value = compareMemberFilter;
    mSel.addEventListener('change', () => {
      compareMemberFilter = mSel.value;
      renderActiveTab();
    });
    const copyCmp = el('button', 'btn sm', 'Copy Summary');
    copyCmp.type = 'button';
    copyCmp.addEventListener('click', () => {
      const lines = selected.map((s) => {
        const title = [groupNames[s.groupId] || '', (s.meta && s.meta.song) || s.videoId, s.meta && s.meta.show, s.meta && s.meta.date].filter(Boolean).join(' · ');
        const ms = (s.order || []).map((id) => s.members[id]).filter(Boolean)
          .filter((m) => !compareMemberFilter || m.name === compareMemberFilter);
        const body = ms.map((m) => `  - ${m.name}: ${m.score !== null && typeof m.score === 'number' ? `${m.score.toFixed(1)} (${scoreToTier(m.score)})` : '—'}${(m.tags || []).length ? ` [${m.tags.join(', ')}]` : ''}`).join('\n');
        return `### ${title}\n${body}`;
      }).join('\n\n');
      const win = isPopoutOpen() ? popoutWindow : window;
      if (win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
        win.navigator.clipboard.writeText(lines)
          .then(() => logStatus('Copied comparison summary to clipboard.', 'ok'))
          .catch((err) => logStatus(`Copy failed: ${err.message}`, 'err'));
      } else {
        logStatus('Clipboard text API unavailable in this browser.', 'warn');
      }
    });
    const latestTwoBtn = el('button', 'btn sm', 'Latest 2');
    latestTwoBtn.type = 'button';
    latestTwoBtn.title = 'Compare the 2 most recently updated sessions';
    latestTwoBtn.addEventListener('click', () => {
      const sorted = [...rows].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      // Reverse to oldest -> newest so score deltas and Biggest shift point forward in time
      compareIds = sorted.slice(0, 2).reverse().map((s) => s.videoId);
      renderActiveTab();
    });
    const exportCmpPng = el('button', 'btn sm primary', 'Export PNG');
    exportCmpPng.type = 'button';
    exportCmpPng.disabled = selected.length < 2;
    exportCmpPng.title = 'Save side-by-side comparison as a shareable PNG';
    exportCmpPng.addEventListener('click', async () => {
      try {
        const canvas = await renderCompareCard(selected, groupNames, compareMemberFilter, settings);
        const blob = await canvasToBlob(canvas, 'image/png', 1);
        const namePart = compareMemberFilter || selected.map((s) => (s.meta && s.meta.song) || s.videoId).join('_vs_');
        const fname = `${sanitizeFilename(`compare_${namePart}`)}.png`;
        try {
          const folder = await openDestination();
          logStatus(`Saved comparison PNG to ${await saveFile(folder, blob, fname)}.`, 'ok');
        } catch (_) {
          downloadBlob(blob, fname);
          logStatus(`Downloaded comparison PNG (${fname}).`, 'ok');
        }
      } catch (err) {
        logStatus(`Compare PNG failed: ${err.message}`, 'err');
      }
    });

    ctrlRow.append(mSel, latestTwoBtn);
    const lastSame = session ? findLastSameGroupSession(rows, session) : null;
    if (lastSame && rows.some((r) => r.videoId === session.videoId)) {
      const vsLastBtn = el('button', 'btn sm', 'vs Last');
      vsLastBtn.type = 'button';
      vsLastBtn.title = 'Compare current session with the previous saved stage of this group';
      vsLastBtn.addEventListener('click', () => {
        compareIds = [lastSame.videoId, session.videoId];
        renderActiveTab();
      });
      ctrlRow.appendChild(vsLastBtn);
    }
    ctrlRow.append(copyCmp, exportCmpPng);
    pickCard.appendChild(ctrlRow);
    bodyEl.appendChild(pickCard);

    const cmpSummary = summarizeComparison(selected, compareMemberFilter);
    if (cmpSummary) {
      const sumCard = el('div', 'card row');
      sumCard.style.justifyContent = 'space-between';
      const jumpDiff = cmpSummary.biggest.diff;
      const jumpCls = jumpDiff > 0 ? 'up' : jumpDiff < 0 ? 'down' : 'flat';
      const jumpTxt = jumpDiff > 0 ? `+${jumpDiff.toFixed(1)}` : jumpDiff.toFixed(1);
      const left = el('span', 'row');
      left.style.gap = '6px';
      left.append(
        el('span', 'muted', 'Biggest shift:'),
        el('strong', '', cmpSummary.biggest.name),
        el('span', `delta-pill delta-${jumpCls}`, jumpTxt)
      );
      const avgShiftTxt = cmpSummary.avgShift > 0 ? `+${cmpSummary.avgShift.toFixed(2)}` : cmpSummary.avgShift.toFixed(2);
      const avgShiftCls = cmpSummary.avgShift > 0 ? 'up' : cmpSummary.avgShift < 0 ? 'down' : 'flat';
      const right = el('span', 'row');
      right.style.gap = '6px';
      right.append(
        el('span', 'muted', 'Avg shift:'),
        el('span', `delta-pill delta-${avgShiftCls}`, avgShiftTxt)
      );
      sumCard.append(left, right);
      bodyEl.appendChild(sumCard);
    }

    const grid = el('div', 'cmp-grid');
    grid.style.gridTemplateColumns = `repeat(${selected.length}, minmax(0, 1fr))`;
    selected.forEach((s, colIdx) => {
      const prevScores = colIdx > 0
        ? new Map(Object.values(selected[colIdx - 1].members || {}).filter((pm) => pm && pm.name).map((pm) => [pm.name, pm.score]))
        : null;
      const col = el('div', 'cmp-col');
      const hdr = el('div', 'cmp-hdr');
      hdr.appendChild(el('strong', '', (s.meta && s.meta.song) || groupNames[s.groupId] || s.videoId));
      hdr.appendChild(el('div', 'muted', [s.meta && s.meta.show, s.meta && s.meta.date].filter(Boolean).join(' · ') || '—'));
      col.appendChild(hdr);

      const list = (s.order || []).map((id) => s.members[id]).filter(Boolean)
        .filter((m) => !compareMemberFilter || m.name === compareMemberFilter);
      if (list.length === 0) {
        col.appendChild(el('div', 'muted', 'No matching member.'));
      } else {
        for (const m of list) {
          const tile = el('div', 'cmp-tile');
          if (m.frameId) {
            const img = document.createElement('img');
            img.className = 'cmp-thumb';
            img.alt = m.name;
            getThumbUrl(m.frameId).then((url) => {
              if (token !== renderToken || !url) return;
              img.src = url;
            }).catch(() => {});
            tile.appendChild(img);
          } else {
            tile.appendChild(el('div', 'cmp-thumb cmp-empty', 'No photo'));
          }
          const info = el('div', 'cmp-info');
          const top = el('div', 'stat-head');
          top.appendChild(el('span', '', m.name));
          if (m.score !== null && typeof m.score === 'number') {
            const t = scoreToTier(m.score);
            const badges = el('span', 'row');
            badges.style.gap = '2px';
            badges.appendChild(el('span', `tier-pill tier-${t.toLowerCase()}`, `${m.score.toFixed(1)} ${t}`));
            if (prevScores && prevScores.has(m.name)) {
              const delta = formatScoreDelta(prevScores.get(m.name), m.score);
              if (delta) {
                badges.appendChild(el('span', `delta-pill delta-${delta.cls}`, delta.text));
              }
            }
            top.appendChild(badges);
          }
          info.appendChild(top);
          if (Array.isArray(m.tags) && m.tags.length > 0) {
            info.appendChild(el('div', 'muted', m.tags.join(' · ')));
          }
          if (m.note) info.appendChild(el('div', 'muted', m.note));
          tile.appendChild(info);
          col.appendChild(tile);
        }
      }
      grid.appendChild(col);
    });
    bodyEl.appendChild(grid);
  }

  // --- Tab: Export ---
  function renderExportTab(token) {
    if (!session) {
      bodyEl.appendChild(makeEmptyState('Start or open a session on the Session tab to export a card.', 'Go to Session', () => {
        activeTab = 'session';
        renderActiveTab();
      }));
      return;
    }

    const [ctrlCol, previewCol] = addSplit('export-split');
    previewCol.classList.add('sticky');
    const ctrl = el('div', 'card');
    ctrl.appendChild(el('strong', '', 'Card Options'));

    const addSectionLabel = (text) => {
      const lbl = el('div', 'export-sec-label', text);
      ctrl.appendChild(lbl);
    };
    const addDivider = () => {
      ctrl.appendChild(el('div', 'export-divider'));
    };

    addSectionLabel('Layout');
    const layoutRow = el('div', 'row');
    for (const [key, label] of [['grid', 'Grid Card'], ['tierlist', 'Tier List']]) {
      const b = el('button', `btn sm ${settings.cardLayout === key ? 'active' : ''}`, label);
      b.type = 'button';
      b.addEventListener('click', () => {
        patchSettings({ cardLayout: key });
        renderActiveTab();
      });
      layoutRow.appendChild(b);
    }
    ctrl.appendChild(layoutRow);

    const presetRow = el('div', 'row');
    presetRow.appendChild(el('span', 'muted', 'Presets:'));
    const exportPresets = [
      ['Minimal', 'Clean portrait grid with scores only', {
        cardLayout: 'grid', showScores: true, showAverage: false, showMvp: false,
        showRankStrip: false, showNotesOnCard: false, includeMissing: false,
        cardWatermark: false, showVideoUrlOnCard: false,
      }],
      ['Full Stats', 'All ratings, notes, rank strip, MVP, and missing members', {
        cardLayout: 'grid', showScores: true, showAverage: true, showMvp: true,
        showRankStrip: true, showNotesOnCard: true, includeMissing: true,
        cardWatermark: false,
      }],
      ['Social 4:5', 'Portrait 4:5 share card ready for posts', {
        cardLayout: 'grid', cardAspect: '4:5', showScores: true, showAverage: true,
        showMvp: true, showRankStrip: false, showNotesOnCard: true,
        includeMissing: false, cardWatermark: Boolean(settings.handle), showVideoUrlOnCard: false,
      }],
    ];
    for (const [label, tip, patch] of exportPresets) {
      const isPresetActive = Object.entries(patch).every(([k, v]) => settings[k] === v);
      const pb = el('button', `btn sm ${isPresetActive ? 'active' : ''}`, label);
      pb.type = 'button';
      pb.title = tip;
      pb.setAttribute('aria-pressed', isPresetActive ? 'true' : 'false');
      pb.addEventListener('click', () => {
        patchSettings(patch);
        showDrawerToast(`Applied "${label}" preset.`, 'info');
        renderActiveTab();
      });
      presetRow.appendChild(pb);
    }
    const savePresetBtn = el('button', 'btn sm', '+ Save');
    savePresetBtn.type = 'button';
    savePresetBtn.title = 'Save current Card Options as a reusable preset';
    presetRow.appendChild(savePresetBtn);
    ctrl.appendChild(presetRow);

    const customPresetWrap = el('div', 'row');
    customPresetWrap.style.gap = '4px';
    const savedSetups = Array.isArray(settings.setups) ? settings.setups : [];
    for (let sIdx = 0; sIdx < savedSetups.length; sIdx++) {
      const setup = savedSetups[sIdx];
      const vals = pickSetupValues(setup.values);
      const isCustomActive = Object.entries(vals).every(([k, v]) => settings[k] === v);
      const chip = el('span', `preset-chip ${isCustomActive ? 'active' : ''}`);
      const applyBtn = el('button', `btn sm ${isCustomActive ? 'active' : ''}`, setup.name);
      applyBtn.type = 'button';
      applyBtn.title = `Apply saved preset "${setup.name}"`;
      applyBtn.addEventListener('click', () => {
        patchSettings(vals);
        showDrawerToast(`Applied preset "${setup.name}".`, 'info');
        renderActiveTab();
      });
      const delBtn = el('button', 'btn sm danger stage-del', '×');
      delBtn.type = 'button';
      delBtn.title = `Delete saved preset "${setup.name}"`;
      delBtn.addEventListener('click', () => {
        armInlineConfirm(`del-exp-preset-${sIdx}`, delBtn, '?', () => {
          settings.setups = savedSetups.filter((_, i) => i !== sIdx);
          RosterStore.saveSettings(settings);
          showDrawerToast(`Deleted preset "${setup.name}".`, 'info');
          renderActiveTab();
        });
      });
      chip.append(applyBtn, delBtn);
      customPresetWrap.appendChild(chip);
    }
    if (savedSetups.length > 0) ctrl.appendChild(customPresetWrap);

    const savePresetRow = el('div', 'row');
    savePresetRow.style.display = 'none';
    const presetNameInp = document.createElement('input');
    presetNameInp.type = 'text';
    presetNameInp.maxLength = 40;
    presetNameInp.placeholder = 'Preset name…';
    presetNameInp.style.width = '150px';
    const presetDoSave = el('button', 'btn sm primary', 'Save');
    presetDoSave.type = 'button';
    const presetCancel = el('button', 'btn sm', 'Cancel');
    presetCancel.type = 'button';
    const commitPreset = () => {
      const name = presetNameInp.value.trim().slice(0, 40);
      if (!name) return;
      const list = Array.isArray(settings.setups) ? [...settings.setups] : [];
      const existing = list.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
      const entry = { name, values: pickSetupValues(settings) };
      if (existing >= 0) {
        list[existing] = entry;
      } else {
        if (list.length >= MAX_SETUPS) {
          showDrawerToast(`Delete a preset first (${MAX_SETUPS} max).`, 'warn');
          return;
        }
        list.push(entry);
      }
      settings.setups = list;
      RosterStore.saveSettings(settings);
      showDrawerToast(`Saved preset "${name}".`, 'ok');
      renderActiveTab();
    };
    savePresetBtn.addEventListener('click', () => {
      savePresetRow.style.display = savePresetRow.style.display === 'none' ? 'flex' : 'none';
      if (savePresetRow.style.display === 'flex') presetNameInp.focus();
    });
    presetDoSave.addEventListener('click', commitPreset);
    presetCancel.addEventListener('click', () => {
      presetNameInp.value = '';
      savePresetRow.style.display = 'none';
    });
    presetNameInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitPreset();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        presetNameInp.value = '';
        savePresetRow.style.display = 'none';
      }
    });
    savePresetRow.append(presetNameInp, presetDoSave, presetCancel);
    ctrl.appendChild(savePresetRow);

    const row = el('div', 'row');
    if (settings.cardLayout !== 'tierlist') {
      for (const key of ['4:5', '1:1']) {
        const b = el('button', `btn sm ${settings.cardAspect === key ? 'active' : ''}`, key === '4:5' ? '4:5 (1080×1350)' : '1:1 (1080×1080)');
        b.type = 'button';
        b.addEventListener('click', () => {
          settings.cardAspect = key;
          RosterStore.saveSettings(settings);
          renderActiveTab();
        });
        row.appendChild(b);
      }
      ctrl.appendChild(row);
    }

    addDivider();
    addSectionLabel('Toggles');

    const incMissing = el('label', 'row');
    const incCb = document.createElement('input');
    incCb.type = 'checkbox';
    incCb.checked = settings.includeMissing;
    incCb.addEventListener('change', () => {
      settings.includeMissing = incCb.checked;
      RosterStore.saveSettings(settings);
      renderActiveTab();
    });
    incMissing.appendChild(incCb);
    incMissing.appendChild(el('span', 'muted', 'Include members without photos'));
    ctrl.appendChild(incMissing);

    const showNotes = el('label', 'row');
    const noteCb = document.createElement('input');
    noteCb.type = 'checkbox';
    noteCb.checked = settings.showNotesOnCard;
    noteCb.addEventListener('change', () => {
      settings.showNotesOnCard = noteCb.checked;
      RosterStore.saveSettings(settings);
      renderActiveTab();
    });
    showNotes.appendChild(noteCb);
    showNotes.appendChild(el('span', 'muted', 'Show notes/tags on tiles'));
    ctrl.appendChild(showNotes);

    const toggle = (key, label) => makeCheckbox(label, settings[key], (on) => {
      patchSettings({ [key]: on });
      renderActiveTab();
    });
    ctrl.append(
      toggle('showScores', 'Show scores and tier colors'),
      toggle('showAverage', 'Show the average'),
      toggle('showMvp', 'Show the MVP'),
      toggle('showRankStrip', 'Show Top 3 ranking strip')
    );

    addDivider();
    addSectionLabel('Theme');
    ctrl.append(
      makeGrid(makeSelect('cardTheme', 'Color', renderActiveTab), makeSelect('cardColumns', 'Columns', renderActiveTab))
    );

    if (settings.cardTheme === 'custom') {
      const customWrap = el('div', 'field');
      const colorRow = el('div', 'row');
      colorRow.style.gap = '10px';
      colorRow.style.alignItems = 'center';
      let colorTimer = null;
      const makeColorPicker = (key, label, fallback) => {
        const wrap = el('label', 'row');
        wrap.style.gap = '6px';
        const inp = document.createElement('input');
        inp.type = 'color';
        inp.value = normalizeHexColor(settings[key], fallback);
        inp.style.width = '30px';
        inp.style.height = '24px';
        inp.style.padding = '0';
        inp.style.border = '1px solid #3f3f52';
        inp.style.borderRadius = '4px';
        inp.style.background = 'transparent';
        inp.style.cursor = 'pointer';
        const hexTxt = el('span', 'hex-readout', inp.value);
        inp.addEventListener('input', () => {
          const val = normalizeHexColor(inp.value, fallback);
          hexTxt.textContent = val;
          patchSettings({ [key]: val });
          if (colorTimer) cancelTimer(colorTimer);
          colorTimer = trackTimeout(() => {
            colorTimer = null;
            if (token === renderToken) refreshPreview();
          }, 120);
        });
        wrap.append(inp, el('span', 'muted', label), hexTxt);
        return wrap;
      };
      const resetColors = el('button', 'btn sm', 'Reset');
      resetColors.type = 'button';
      resetColors.addEventListener('click', () => {
        if (colorTimer) { cancelTimer(colorTimer); colorTimer = null; }
        patchSettings({ customThemeBg: '#0f0f14', customThemeAccent: '#8b5cf6' });
        renderActiveTab();
      });
      colorRow.append(
        makeColorPicker('customThemeBg', 'Background', '#0f0f14'),
        makeColorPicker('customThemeAccent', 'Accent', '#8b5cf6'),
        resetColors
      );
      const swatchRow = el('div', 'swatch-row');
      swatchRow.appendChild(el('span', 'muted', 'Quick palettes:'));
      for (const [label, bg, accent] of [
        ['Magenta', '#140c14', '#ec4899'],
        ['Ocean', '#09121c', '#38bdf8'],
        ['Purple', '#110e1c', '#a855f7'],
        ['Forest', '#0a1410', '#10b981'],
        ['Cream', '#f7f4ff', '#7c3aed'],
      ]) {
        const sw = el('button', 'swatch-btn');
        sw.type = 'button';
        sw.title = `${label} (${bg} / ${accent})`;
        sw.style.background = `linear-gradient(135deg, ${bg} 50%, ${accent} 50%)`;
        sw.addEventListener('click', () => {
          if (colorTimer) { cancelTimer(colorTimer); colorTimer = null; }
          patchSettings({ customThemeBg: bg, customThemeAccent: accent });
          renderActiveTab();
        });
        swatchRow.appendChild(sw);
      }
      customWrap.append(colorRow, swatchRow);
      ctrl.appendChild(customWrap);
    }

    const extraDetails = document.createElement('details');
    extraDetails.className = 'kfr-details';
    if (settings.cardFooter || settings.cardEraBadge || settings.cardAccentFrame !== 'none' || settings.cardWatermark) {
      extraDetails.open = true;
    }
    extraDetails.appendChild(el('summary', '', 'Style extras (Footer, Era badge, Frame, Watermark)'));
    const extraBody = el('div', 'kfr-details-body');

    const footerLbl = el('label', 'field', 'Footer caption (optional)');
    const footerInp = document.createElement('input');
    footerInp.type = 'text';
    footerInp.maxLength = 80;
    footerInp.placeholder = 'e.g. Best stage of the era · @handle';
    footerInp.value = settings.cardFooter || '';
    let footerTimer = null;
    footerInp.addEventListener('input', () => {
      const val = footerInp.value.slice(0, 80);
      patchSettings({ cardFooter: val });
      if (footerTimer) cancelTimer(footerTimer);
      footerTimer = trackTimeout(() => {
        footerTimer = null;
        if (token === renderToken) refreshPreview();
      }, 220);
    });
    footerLbl.appendChild(footerInp);
    extraBody.appendChild(footerLbl);

    const eraLbl = el('label', 'field', 'Era badge (optional)');
    const eraInp = document.createElement('input');
    eraInp.type = 'text';
    eraInp.maxLength = 24;
    eraInp.placeholder = 'e.g. Comeback, Encore, Tour';
    eraInp.value = settings.cardEraBadge || '';
    let eraTimer = null;
    eraInp.addEventListener('input', () => {
      const val = normalizeEraBadge(eraInp.value);
      patchSettings({ cardEraBadge: val });
      if (eraTimer) cancelTimer(eraTimer);
      eraTimer = trackTimeout(() => {
        eraTimer = null;
        if (token === renderToken) refreshPreview();
      }, 220);
    });
    eraLbl.appendChild(eraInp);
    extraBody.appendChild(eraLbl);

    const frameLbl = el('label', 'field', 'Frame accent');
    const frameSel = document.createElement('select');
    for (const [val, label] of [
      ['none', 'None'],
      ['thin', 'Thin border'],
      ['double', 'Double hairline'],
      ['glow', 'Soft glow'],
    ]) {
      frameSel.appendChild(new Option(label, val));
    }
    frameSel.value = normalizeAccentFrame(settings.cardAccentFrame);
    frameSel.addEventListener('change', () => {
      patchSettings({ cardAccentFrame: frameSel.value });
      if (token === renderToken) refreshPreview();
    });
    frameLbl.appendChild(frameSel);
    extraBody.appendChild(frameLbl);

    const wmLabel = settings.handle
      ? `Subtle @${settings.handle.replace(/^@/, '')} watermark`
      : 'Subtle @handle watermark (set handle in Settings)';
    extraBody.appendChild(toggle('cardWatermark', wmLabel));
    extraBody.appendChild(toggle('showVideoUrlOnCard', 'Show YouTube link on card'));
    extraDetails.appendChild(extraBody);
    ctrl.appendChild(extraDetails);

    // Quick member order strip right beside the live preview
    if (session.order.length > 1) {
      const ordWrap = el('div', 'field');
      ordWrap.appendChild(el('span', 'muted', 'Quick order'));
      const chips = el('div', 'order-chips');
      session.order.forEach((mid, idx) => {
        const m = session.members[mid];
        if (!m) return;
        const chip = el('span', 'order-chip');
        const left = el('button', 'chip-arrow', '←');
        left.type = 'button';
        left.disabled = idx === 0;
        left.title = `Move ${m.name} left`;
        left.addEventListener('click', () => {
          if (idx <= 0) return;
          pushUndo(`Move ${m.name}`, session);
          [session.order[idx - 1], session.order[idx]] = [session.order[idx], session.order[idx - 1]];
          scheduleSave();
          renderActiveTab();
        });
        const right = el('button', 'chip-arrow', '→');
        right.type = 'button';
        right.disabled = idx === session.order.length - 1;
        right.title = `Move ${m.name} right`;
        right.addEventListener('click', () => {
          if (idx >= session.order.length - 1) return;
          pushUndo(`Move ${m.name}`, session);
          [session.order[idx], session.order[idx + 1]] = [session.order[idx + 1], session.order[idx]];
          scheduleSave();
          renderActiveTab();
        });
        chip.append(left, el('span', 'chip-idx', String(idx + 1)), el('span', '', m.name), right);
        chips.appendChild(chip);
      });
      ordWrap.appendChild(chips);
      ctrl.appendChild(ordWrap);
    }

    addDivider();
    addSectionLabel('Actions');

    const actRow = el('div', 'row');
    const copyBtn = el('button', 'btn primary', 'Copy PNG');
    copyBtn.type = 'button';
    const dlBtn = el('button', 'btn', 'Save PNG');
    dlBtn.type = 'button';
    const copyTxtBtn = el('button', 'btn', 'Copy Text');
    copyTxtBtn.type = 'button';
    copyTxtBtn.title = 'Copy a Markdown-formatted text summary of this session';

    const renderActiveCard = () => {
      const r = getRosterById(session.groupId);
      return settings.cardLayout === 'tierlist'
        ? renderTierListCard(session, settings, r ? r.name : '')
        : renderCard(session, settings, r ? r.name : '');
    };

    const getFilename = () => {
      const r = getRosterById(session.groupId);
      const layoutTag = settings.cardLayout === 'tierlist' ? 'tierlist' : settings.cardAspect.replace(':', 'x');
      const base = [r ? r.name : 'kpop', session.meta && session.meta.song, session.meta && session.meta.date, layoutTag].filter(Boolean).join('_');
      return `${sanitizeFilename(base)}.png`;
    };

    dlBtn.addEventListener('click', async () => {
      try {
        const folder = await openDestination();
        const canvas = await renderActiveCard();
        const blob = await canvasToBlob(canvas, 'image/png', 1);
        logStatus(`Saved the card to ${await saveFile(folder, blob, getFilename())}.`, 'ok');
      } catch (err) {
        logStatus(`Save failed: ${err.message}`, 'err');
      }
    });

    copyTxtBtn.addEventListener('click', () => {
      const r = getRosterById(session.groupId);
      const text = buildTextSummary(session, r ? r.name : '', settings);
      const win = isPopoutOpen() ? popoutWindow : window;
      if (win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
        win.navigator.clipboard.writeText(text)
          .then(() => logStatus('Copied text summary to clipboard.', 'ok'))
          .catch((err) => logStatus(`Copy text failed: ${err.message}`, 'err'));
      } else {
        logStatus('Clipboard text API unavailable in this browser.', 'warn');
      }
    });

    copyBtn.addEventListener('click', () => {
      // Pass blob promise synchronously inside click gesture for Safari/Firefox/Chrome compatibility
      const blobPromise = renderActiveCard().then((canvas) =>
        canvasToBlob(canvas, 'image/png', 1)
      );
      // Copying only works from the window that has focus
      const win = isPopoutOpen() ? popoutWindow : window;
      if (win.navigator.clipboard && typeof win.ClipboardItem === 'function') {
        win.navigator.clipboard
          .write([new win.ClipboardItem({ 'image/png': blobPromise })])
          .then(() => logStatus('Copied PNG card to clipboard.', 'ok'))
          .catch(async (err) => {
            logStatus(`Clipboard copy failed (${err.message}); downloading instead.`, 'warn');
            try {
              downloadBlob(await blobPromise, getFilename());
            } catch (e2) {
              logStatus(`Download fallback failed: ${e2.message}`, 'err');
            }
          });
      } else {
        logStatus('ClipboardItem unavailable; downloading instead.', 'warn');
        blobPromise
          .then((b) => downloadBlob(b, getFilename()))
          .catch((e2) => logStatus(`Download failed: ${e2.message}`, 'err'));
      }
    });

    const buildExportJsonBlob = async (sess) => {
      const r = getRosterById(sess.groupId);
      const groupName = r ? r.name : '';
      const members = [];
      for (let idx = 0; idx < sess.order.length; idx++) {
        const mid = sess.order[idx];
        const m = sess.members[mid];
        if (!m) continue;
        const rec = m.frameId ? await SessionStore.getFrame(m.frameId) : null;
        const t = rec && Number.isFinite(rec.time) ? Number(rec.time.toFixed(3)) : null;
        const urlAt = t !== null && sess.videoId
          ? `https://www.youtube.com/watch?v=${encodeURIComponent(sess.videoId)}&t=${Math.floor(t)}s`
          : '';
        members.push({
          index: idx + 1,
          memberId: mid,
          name: m.name,
          score: m.score,
          tier: scoreToTier(m.score),
          tags: Array.isArray(m.tags) ? m.tags : [],
          notes: m.notes || '',
          crop: m.crop || null,
          frameId: m.frameId || '',
          originalFrameId: m.originalFrameId || '',
          enhanced: Boolean(rec && rec.info && rec.info.enhanced),
          time: t,
          timestamp: t !== null ? formatTime(t) : '',
          videoUrlAtTime: urlAt,
        });
      }
      const staging = [];
      for (const st of (Array.isArray(sess.staging) ? sess.staging : [])) {
        if (!st || !st.frameId) continue;
        const rec = await SessionStore.getFrame(st.frameId);
        const rawT = rec && Number.isFinite(rec.time) ? rec.time : (Number.isFinite(st.time) ? st.time : null);
        const t = rawT !== null ? Number(rawT.toFixed(3)) : null;
        staging.push({
          frameId: st.frameId,
          time: t,
          timestamp: t !== null ? formatTime(t) : '',
          videoUrlAtTime: t !== null && sess.videoId
            ? `https://www.youtube.com/watch?v=${encodeURIComponent(sess.videoId)}&t=${Math.floor(t)}s`
            : '',
        });
      }
      const payload = {
        schema: 'kfr-export/1',
        exportedAt: new Date().toISOString(),
        videoId: sess.videoId || '',
        videoUrl: sess.videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(sess.videoId)}` : '',
        group: groupName,
        meta: sess.meta || {},
        members,
        staging,
      };
      const base = [groupName || 'kpop', sess.meta && sess.meta.song, sess.meta && sess.meta.date, 'data'].filter(Boolean).join('_');
      return { blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), filename: `${sanitizeFilename(base)}.json` };
    };

    const saveJsonBtn = el('button', 'btn sm', 'Save JSON');
    saveJsonBtn.type = 'button';
    saveJsonBtn.title = 'Save session data with per-photo video timestamps as JSON';
    saveJsonBtn.addEventListener('click', async () => {
      const sess = session;
      if (!sess) return;
      saveJsonBtn.disabled = true;
      try {
        const folder = await openDestination();
        const { blob, filename } = await buildExportJsonBlob(sess);
        const where = await saveFile(folder, blob, filename);
        logStatus(`Saved timestamp data JSON to ${where}.`, 'ok');
      } catch (err) {
        logStatus(`Save JSON failed: ${err.message}`, 'err');
      } finally {
        if (saveJsonBtn.isConnected) saveJsonBtn.disabled = false;
      }
    });

    const saveBundleBtn = el('button', 'btn sm', 'Save PNG + JSON');
    saveBundleBtn.type = 'button';
    saveBundleBtn.title = 'Save both the PNG card and matching timestamp JSON sidecar in one click';
    saveBundleBtn.addEventListener('click', async () => {
      const sess = session;
      if (!sess) return;
      saveBundleBtn.disabled = true;
      try {
        const folder = await openDestination();
        const pngName = getFilename();
        const jsonName = pngName.replace(/\.png$/i, '_data.json');
        const canvas = await renderActiveCard();
        const pngBlob = await canvasToBlob(canvas, 'image/png', 1);
        const { blob: jsonBlob } = await buildExportJsonBlob(sess);
        const w1 = await saveFile(folder, pngBlob, pngName);
        await saveFile(folder, jsonBlob, jsonName);
        logStatus(`Saved PNG + timestamp JSON to ${w1}.`, 'ok');
        showDrawerToast('Saved PNG + JSON bundle.', 'info');
      } catch (err) {
        logStatus(`Save bundle failed: ${err.message}`, 'err');
      } finally {
        if (saveBundleBtn.isConnected) saveBundleBtn.disabled = false;
      }
    });

    actRow.appendChild(copyBtn);
    actRow.appendChild(dlBtn);
    actRow.appendChild(copyTxtBtn);
    actRow.appendChild(saveJsonBtn);
    actRow.appendChild(saveBundleBtn);
    ctrl.appendChild(actRow);
    ctrl.appendChild(renderFolderRow(token));
    ctrlCol.appendChild(ctrl);
    ctrlCol.appendChild(renderEnhanceCard());

    // Live preview (uses exact same renderer)
    const prevCard = el('div', 'card');
    prevCard.appendChild(el('strong', '', 'Preview'));
    const statusTxt = el('div', 'muted', 'Rendering…');
    prevCard.appendChild(statusTxt);
    const previewActions = el('div', 'row');
    previewActions.style.marginTop = '6px';
    for (const [label, cls, targetBtn] of [
      ['Copy PNG', 'btn sm primary', copyBtn],
      ['Save PNG', 'btn sm', dlBtn],
      ['Copy Text', 'btn sm', copyTxtBtn],
    ]) {
      const mirror = el('button', cls, label);
      mirror.type = 'button';
      mirror.addEventListener('click', () => targetBtn.click());
      previewActions.appendChild(mirror);
    }
    const prevWrap = el('div', 'preview-sticky');
    prevWrap.append(prevCard, previewActions);
    previewCol.appendChild(prevWrap);

    let prevSeq = 0;
    const refreshPreview = () => {
      const seq = ++prevSeq;
      renderActiveCard()
        .then((canvas) => {
          if (token !== renderToken || seq !== prevSeq) return;
          canvas.className = 'preview-canvas';
          clearChildren(prevCard);
          prevCard.appendChild(el('strong', '', `Preview (${canvas.width}×${canvas.height})`));
          prevCard.appendChild(canvas);
        })
        .catch((err) => {
          if (token !== renderToken || seq !== prevSeq) return;
          clearChildren(prevCard);
          prevCard.appendChild(el('strong', '', 'Preview'));
          prevCard.appendChild(el('div', 'muted', `Preview failed: ${err.message}`));
          logStatus(`Preview failed: ${err.message}`, 'err');
        });
    };
    refreshPreview();
  }

  // --- Tab: Settings & Backup ---
  function makeCheckbox(label, checked, onChange) {
    const lbl = el('label', 'row');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked));
    lbl.appendChild(cb);
    lbl.appendChild(el('span', '', label));
    return lbl;
  }

  function makeSelect(key, label, onChange) {
    const lbl = el('label', 'field', label);
    const sel = document.createElement('select');
    for (const [value, text] of SETTING_OPTIONS[key]) sel.appendChild(new Option(text, String(value)));
    sel.value = String(settings[key]);
    sel.addEventListener('change', () => {
      settings[key] = SETTING_OPTIONS[key][sel.selectedIndex][0];
      RosterStore.saveSettings(settings);
      if (onChange) onChange();
    });
    lbl.appendChild(sel);
    return lbl;
  }

  function makeCard(title, ...children) {
    const card = el('div', 'card');
    card.append(el('strong', '', title), ...children);
    return card;
  }

  function makeGrid(...children) {
    const grid = el('div', 'grid-2');
    grid.append(...children);
    return grid;
  }

  function renderFilesCard(token) {
    const selects = [makeSelect('zipFolders', 'Sort pictures into'), makeSelect('fileNames', 'Picture names')];
    if (canChooseFolder()) selects.push(makeSelect('folderPictures', 'Several pictures in my folder'));
    return makeCard(
      'Files',
      renderFolderRow(token),
      makeGrid(...selects),
      makeCheckbox('Add a details file (video link, song, scores) to exports', settings.zipDetails, (on) => {
        settings.zipDetails = on;
        RosterStore.saveSettings(settings);
      })
    );
  }

  function renderSaveCard(limitsGrid) {
    return makeCard(
      'Saving',
      makeCheckbox('Keep every capture until I delete it', settings.keepAllCaptures, setKeepAllCaptures),
      makeGrid(
        makeSelect('captureFormat', 'Picture quality'),
        makeSelect('captureMaxWidth', 'Picture size'),
        makeSelect('autoDownload', 'Save new pictures to my folder', () => {
          if (settings.autoDownload === 'off') return;
          // Start with the next capture, so turning this on doesn't save the whole Library
          if (typeof GM_setValue === 'function') GM_setValue(GM_KEY_AUTO_DOWNLOADED, Date.now());
          logStatus('New captures will be saved by themselves.', 'info');
        }),
        makeSelect('removedKeepHours', 'Keep removed pictures for')
      ),
      limitsGrid,
      el('div', 'muted', 'Captures and edits always save inside this browser right away. Saving to your folder needs an open YouTube tab.')
    );
  }

  function renderWindowCard(token) {
    const card = makeCard(
      'Window',
      makeGrid(
        makeSelect('openAs', 'Open as'),
        makeSelect('popoutPosition', 'Separate window opens'),
        makeSelect('panelWidth', 'Panel width', applyLook),
        makeSelect('textSize', 'Text size', applyLook),
        makeSelect('logLevel', 'Messages at the bottom')
      )
    );
    const askRow = el('div', 'split-col');
    card.appendChild(askRow);
    if (typeof window.getScreenDetails !== 'function' || !window.screen.isExtended) return card;
    navigator.permissions.query({ name: 'window-management' }).then((perm) => {
      if (token !== renderToken || perm.state === 'granted') return;
      askRow.appendChild(el('div', 'muted', 'Your browser keeps the separate window on the YouTube monitor unless you allow other monitors.'));
      if (perm.state === 'denied') {
        askRow.appendChild(el('div', 'muted', 'You blocked this. To change it, open the site settings beside the address bar and allow "Window management".'));
        return;
      }
      const btn = el('button', 'btn sm', 'Allow other monitors');
      btn.type = 'button';
      btn.addEventListener('click', async () => {
        try {
          await clickedWindow().getScreenDetails();
          logStatus('The separate window can now open on any monitor.', 'ok');
        } catch (_) {
          logStatus('Your browser did not allow other monitors.', 'warn');
        }
        renderActiveTab();
      });
      askRow.appendChild(btn);
    }).catch(() => {
      // This browser has no such permission
    });
    return card;
  }

  function renderTagsCard() {
    const tags = settings.tags || DEFAULT_TAGS;
    const save = (next) => {
      settings.tags = next;
      settings = RosterStore.saveSettings(settings);
      renderActiveTab();
    };
    const row = el('div', 'row');
    for (const tag of tags) {
      const pill = el('button', 'tag-pill', `${tag} ×`);
      pill.type = 'button';
      pill.title = 'Remove from the list. Members who have it keep it.';
      pill.addEventListener('click', () => save(tags.filter((t) => t !== tag)));
      row.appendChild(pill);
    }
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'tag-input';
    inp.placeholder = '+ tag';
    inp.addEventListener('keydown', (e) => {
      const nextTag = inp.value.trim();
      if (e.key !== 'Enter' || !nextTag) return;
      e.preventDefault();
      if (tags.some((t) => t.toLowerCase() === nextTag.toLowerCase())) {
        logStatus('That tag is already in the list.', 'info');
        return;
      }
      save([...tags, nextTag]);
    });
    row.appendChild(inp);
    const card = makeCard('Tags', el('div', 'muted', 'The tags offered on every member. Click one to remove it.'), row);
    if (settings.tags) {
      const reset = el('button', 'btn sm', 'Reset to the built-in tags');
      reset.type = 'button';
      reset.addEventListener('click', () => save(null));
      card.appendChild(reset);
    }
    return card;
  }

  function renderRatingCard() {
    const cuts = settings.tierCuts || DEFAULT_TIER_CUTS;
    const grid = el('div', 'grid-2');
    for (const t of ['S', 'A', 'B', 'C']) {
      const lbl = el('label', 'field', `${t} starts at`);
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '1.5';
      inp.max = '10';
      inp.step = '0.5';
      inp.value = String(cuts[t]);
      inp.addEventListener('change', () => {
        patchSettings({ tierCuts: normalizeTierCuts({ ...cuts, [t]: inp.value }) });
        renderActiveTab();
      });
      lbl.appendChild(inp);
      grid.appendChild(lbl);
    }
    const card = makeCard(
      'Rating',
      grid,
      el('div', 'muted', 'Each starts below the one before it. Saved scores stay the same, and their tier letters follow these cutoffs.'),
      makeCheckbox('Start new sessions with the whole group', settings.startWithRoster, (on) => patchSettings({ startWithRoster: on }))
    );
    if (settings.tierCuts) {
      const reset = el('button', 'btn sm', 'Reset the cutoffs');
      reset.type = 'button';
      reset.addEventListener('click', () => {
        patchSettings({ tierCuts: null });
        renderActiveTab();
      });
      card.appendChild(reset);
    }
    return card;
  }

  function renderSetupsCard() {
    const list = el('div', 'split-col');
    const addRow = (setup, custom) => {
      const row = el('div', 'row-between');
      const active = setupMatches(settings, setup.values);
      row.appendChild(el('span', '', `${setup.name}${active ? ' ✓' : ''}`));
      const acts = el('div', 'row');
      const use = el('button', 'btn sm', 'Use');
      use.type = 'button';
      use.setAttribute('aria-label', `Use ${setup.name}`);
      use.addEventListener('click', () => {
        patchSettings({ ...setup.values });
        logStatus(`Using the "${setup.name}" setup.`, 'ok');
        renderActiveTab();
      });
      acts.appendChild(use);
      if (custom) {
        const del = el('button', 'btn sm danger', '×');
        del.type = 'button';
        del.setAttribute('aria-label', `Delete ${setup.name}`);
        del.addEventListener('click', () => {
          armInlineConfirm(`del-setup-${setup.name}`, del, 'Confirm?', () => {
            patchSettings({ setups: settings.setups.filter((x) => x.name !== setup.name) });
            renderActiveTab();
          });
        });
        acts.appendChild(del);
      }
      row.appendChild(acts);
      list.appendChild(row);
    };
    for (const setup of BUILT_IN_SETUPS) addRow(setup, false);
    for (const setup of settings.setups) addRow(setup, true);

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = 'Name these settings, then press Enter';
    inp.setAttribute('aria-label', 'Name a new setup');
    inp.addEventListener('keydown', (e) => {
      const name = inp.value.trim();
      if (e.key !== 'Enter' || !name) return;
      e.preventDefault();
      if (BUILT_IN_SETUPS.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
        logStatus('That name is taken by a built-in setup.', 'warn');
        return;
      }
      const others = settings.setups.filter((x) => x.name.toLowerCase() !== name.toLowerCase());
      if (others.length >= MAX_SETUPS) {
        logStatus(`Delete a setup first. ${MAX_SETUPS} is the most.`, 'warn');
        return;
      }
      patchSettings({ setups: [...others, { name, values: pickSetupValues(settings) }] });
      renderActiveTab();
    });
    return makeCard(
      'Setups',
      el('div', 'muted', 'Switch picture quality, burst and card look in one click.'),
      list,
      inp
    );
  }

  function renderSettingsTab(token) {
    const [leftCol, rightCol] = addSplit('even');
    const sCard = makeCard('Session details and hotkeys');
    sCard.appendChild(makeSelect('dateSource', 'Fill in the date from'));

    const handleLbl = el('label', 'field', 'Footer Handle (blank by default)');
    const handleInp = document.createElement('input');
    handleInp.type = 'text';
    handleInp.value = settings.handle || '';
    handleInp.addEventListener('input', () => {
      settings.handle = handleInp.value.trim();
      RosterStore.saveSettings(settings);
    });
    handleLbl.appendChild(handleInp);
    sCard.appendChild(handleLbl);

    const grid = el('div', 'grid-2');
    const maxSessLbl = el('label', 'field', 'Keep last N sessions');
    const maxSessInp = document.createElement('input');
    maxSessInp.type = 'number';
    maxSessInp.min = '1';
    maxSessInp.max = '100';
    maxSessInp.value = String(settings.maxSessions);
    maxSessInp.addEventListener('change', () => {
      settings.maxSessions = clamp(Number(maxSessInp.value) || 10, 1, 100);
      maxSessInp.value = String(settings.maxSessions);
      RosterStore.saveSettings(settings);
    });
    maxSessLbl.appendChild(maxSessInp);

    const maxStgLbl = el('label', 'field', 'Staging strip limit (picks)');
    const maxStgInp = document.createElement('input');
    maxStgInp.type = 'number';
    maxStgInp.min = '4';
    maxStgInp.max = '200';
    maxStgInp.value = String(settings.maxStaging);
    maxStgInp.addEventListener('change', () => {
      settings.maxStaging = clamp(Number(maxStgInp.value) || 48, 4, 200);
      maxStgInp.value = String(settings.maxStaging);
      RosterStore.saveSettings(settings);
    });
    maxStgLbl.appendChild(maxStgInp);
    grid.appendChild(maxSessLbl);
    grid.appendChild(maxStgLbl);
    const captureCard = makeCard(
      'Capturing',
      makeSelect('burstCount', 'A burst takes'),
      makeSelect('burstSpacing', 'Burst spacing'),
      makeCheckbox('Use burst for member captures (Shift+1–9 / Cam)', settings.burstForMembers, (on) => patchSettings({ burstForMembers: on })),
      makeSelect('frameStepFps', 'A frame step is'),
      makeCheckbox('Show messages on the video', settings.videoMessages, (on) => patchSettings({ videoMessages: on }))
    );
    leftCol.append(renderSetupsCard(), captureCard, renderRatingCard(), renderFilesCard(token), renderSaveCard(grid));
    rightCol.append(renderWindowCard(token), renderTagsCard());

    // Hotkeys (collapsible disclosure to keep Settings compact)
    const hkDetails = document.createElement('details');
    hkDetails.className = 'kfr-details';
    hkDetails.appendChild(el('summary', '', 'Hotkeys (match event.code)'));
    const hkBody = el('div', 'kfr-details-body');
    const mkHkRow = (label, hkObj) => {
      const wrap = el('div', '');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.gap = '4px';
      wrap.style.padding = '3px 0';
      const r = el('div', 'row-between');
      const cbLbl = el('label', 'row');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = hkObj.enabled;
      cb.addEventListener('change', () => {
        hkObj.enabled = cb.checked;
        RosterStore.saveSettings(settings);
      });
      cbLbl.appendChild(cb);
      cbLbl.appendChild(el('span', '', label));
      const codeInp = document.createElement('input');
      codeInp.type = 'text';
      codeInp.value = hkObj.code;
      codeInp.style.width = '110px';
      codeInp.addEventListener('change', () => {
        hkObj.code = codeInp.value.trim() || hkObj.code;
        RosterStore.saveSettings(settings);
      });
      const recBtn = el('button', 'btn sm', 'Record');
      recBtn.type = 'button';
      recBtn.title = 'Click and press any key combo to bind';
      recBtn.addEventListener('click', () => {
        if (activeHotkeyRecord) activeHotkeyRecord();
        recBtn.textContent = 'Press key…';
        recBtn.disabled = true;
        const win = drawer.ownerDocument.defaultView || window;
        const cancel = () => {
          win.removeEventListener('keydown', onKey, true);
          if (activeHotkeyRecord === cancel) activeHotkeyRecord = null;
          if (recBtn.isConnected) {
            recBtn.textContent = 'Record';
            recBtn.disabled = false;
          }
        };
        const onKey = (ev) => {
          if (!recBtn.isConnected) {
            cancel();
            return;
          }
          if (['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'].includes(ev.code)) return;
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
          if (ev.code === 'Escape') return;
          hkObj.code = ev.code;
          hkObj.alt = ev.altKey;
          hkObj.shift = ev.shiftKey;
          hkObj.ctrl = ev.ctrlKey;
          hkObj.enabled = true;
          RosterStore.saveSettings(settings);
          showDrawerToast(`Bound ${label} to ${ev.code}.`, 'info');
          renderActiveTab();
        };
        activeHotkeyRecord = cancel;
        win.addEventListener('keydown', onKey, true);
      });
      r.appendChild(cbLbl);
      r.appendChild(codeInp);
      r.appendChild(recBtn);
      const mods = el('div', 'row');
      for (const mod of [['alt', 'Alt'], ['shift', 'Shift'], ['ctrl', 'Ctrl']]) {
        const ml = el('label', 'row');
        ml.style.gap = '3px';
        const mc = document.createElement('input');
        mc.type = 'checkbox';
        mc.checked = Boolean(hkObj[mod[0]]);
        mc.addEventListener('change', () => {
          hkObj[mod[0]] = mc.checked;
          RosterStore.saveSettings(settings);
        });
        ml.appendChild(mc);
        ml.appendChild(el('span', 'muted', mod[1]));
        mods.appendChild(ml);
      }
      wrap.appendChild(r);
      wrap.appendChild(mods);
      return wrap;
    };
    hkBody.appendChild(mkHkRow('Toggle Drawer', settings.hotkeys.toggleDrawer));
    hkBody.appendChild(mkHkRow('Capture Staging', settings.hotkeys.captureStaging));
    hkBody.appendChild(mkHkRow('Burst', settings.hotkeys.burst));
    hkBody.appendChild(mkHkRow('Rate view', settings.hotkeys.rate));
    hkBody.appendChild(mkHkRow('Back one frame', settings.hotkeys.stepBack));
    hkBody.appendChild(mkHkRow('Forward one frame', settings.hotkeys.stepForward));

    const slotWrap = el('div', '');
    slotWrap.style.display = 'flex';
    slotWrap.style.flexDirection = 'column';
    slotWrap.style.gap = '4px';
    slotWrap.style.padding = '3px 0';
    const slotLbl = el('label', 'row');
    const slotWarn = el('div', 'muted', 'Warning: with no modifier selected, plain 1–9 keys override YouTube seek.');
    slotWarn.style.color = '#fde68a';
    const updateSlotWarn = () => {
      const m = settings.hotkeys.slotModifiers || {};
      const noMod = !m.alt && !m.shift && !m.ctrl;
      slotWarn.style.display = settings.hotkeys.captureSlotsEnabled && noMod ? '' : 'none';
    };
    const slotCb = document.createElement('input');
    slotCb.type = 'checkbox';
    slotCb.checked = settings.hotkeys.captureSlotsEnabled;
    slotCb.addEventListener('change', () => {
      settings.hotkeys.captureSlotsEnabled = slotCb.checked;
      RosterStore.saveSettings(settings);
      updateSlotWarn();
    });
    slotLbl.appendChild(slotCb);
    slotLbl.appendChild(el('span', 'muted', 'Digits 1–9 capture directly to member slots'));
    slotWrap.appendChild(slotLbl);
    const slotMods = el('div', 'row');
    if (!settings.hotkeys.slotModifiers) settings.hotkeys.slotModifiers = { alt: false, shift: true, ctrl: false };
    for (const mod of [['alt', 'Alt'], ['shift', 'Shift'], ['ctrl', 'Ctrl']]) {
      const ml = el('label', 'row');
      ml.style.gap = '3px';
      const mc = document.createElement('input');
      mc.type = 'checkbox';
      mc.checked = Boolean(settings.hotkeys.slotModifiers[mod[0]]);
      mc.addEventListener('change', () => {
        settings.hotkeys.slotModifiers[mod[0]] = mc.checked;
        RosterStore.saveSettings(settings);
        updateSlotWarn();
      });
      ml.appendChild(mc);
      ml.appendChild(el('span', 'muted', mod[1]));
      slotMods.appendChild(ml);
    }
    slotWrap.appendChild(slotMods);
    slotWrap.appendChild(slotWarn);
    updateSlotWarn();
    hkBody.appendChild(slotWrap);
    hkDetails.appendChild(hkBody);
    sCard.appendChild(hkDetails);
    rightCol.appendChild(sCard);

    // Full backup export/import
    const bCard = el('div', 'card');
    bCard.appendChild(el('strong', '', 'Backup (Rosters + Sessions + Images)'));
    bCard.appendChild(el('div', 'muted', 'IndexedDB lives under youtube.com storage. Export a backup before clearing site data.'));
    const quotaEl = el('div', 'muted', '');
    bCard.appendChild(quotaEl);
    checkStorageQuota().then((est) => {
      if (token !== renderToken || !est) return;
      if (est.quota > 0) {
        quotaEl.textContent = `Storage: ${formatBytes(est.usage)} / ${formatBytes(est.quota)} (${est.pct.toFixed(1)}%)`;
        if (est.pct >= 80) quotaEl.style.color = '#fde68a';
      } else {
        quotaEl.textContent = `Storage used: ${formatBytes(est.usage)}`;
      }
    }).catch(() => {});
    const bRow = el('div', 'row');
    const expAll = el('button', 'btn sm primary', 'Export Backup');
    expAll.type = 'button';
    expAll.addEventListener('click', async () => {
      try {
        if (saveTimer !== null) {
          cancelTimer(saveTimer);
          saveTimer = null;
        }
        if (dirtySave && session) await saveSessionNow(false);
        logStatus('Building backup JSON…', 'info');
        const folder = await openDestination();
        const data = await SessionStore.exportBackup(rosters, settings);
        const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
        const where = await saveFile(folder, blob, `kpop-fit-rater-backup-${today()}.json`);
        logStatus(`Backup saved to ${where} (${data.sessions.length} sessions, ${data.frames.length} images).`, 'ok');
      } catch (err) {
        logStatus(`Backup export failed: ${err.message}`, 'err');
      }
    });
    const impAllInp = document.createElement('input');
    impAllInp.type = 'file';
    impAllInp.accept = '.json,application/json';
    impAllInp.style.display = 'none';
    impAllInp.addEventListener('change', async () => {
      const file = impAllInp.files && impAllInp.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const res = await SessionStore.importBackup(parsed);
        rosters = RosterStore.getRosters();
        settings = RosterStore.getSettings();
        clearThumbCache();
        await loadVideoSession(activeVideoId || pageVideoId, { skipFlush: true });
        logStatus(`Backup restored (${res.sessionCount} sessions, ${res.frameCount} images).`, 'ok');
        renderActiveTab();
      } catch (err) {
        logStatus(`Backup import failed: ${err.message}`, 'err');
      } finally {
        impAllInp.value = '';
      }
    });
    const impAll = el('button', 'btn sm', 'Import Backup');
    impAll.type = 'button';
    impAll.addEventListener('click', () => impAllInp.click());
    const expPics = el('button', 'btn sm primary', 'Export All Pictures');
    expPics.type = 'button';
    expPics.title = 'Every saved picture, as full-size image files';
    expPics.addEventListener('click', () => runSave(expPics, () =>
      savePictures(() => loadCaptureRows(() => true), `kpop-fit-captures-${today()}`)
    ));
    bRow.appendChild(expAll);
    bRow.appendChild(expPics);
    bRow.appendChild(impAll);
    bRow.appendChild(impAllInp);
    bCard.appendChild(bRow);
    leftCol.appendChild(bCard);
  }

  function renderActiveTab() {
    if (activeHotkeyRecord) activeHotkeyRecord();
    const token = ++renderToken;
    setTierCuts(settings.tierCuts);
    if (!drawerOpen) return;
    for (const [id, btn] of Object.entries(tabButtons)) {
      btn.classList.toggle('active', id === activeTab);
    }
    applyLook();
    renderStatusBanner();
    renderPageBar();
    let view = activeTab;
    if (activeTab === 'session') view = cropMemberId ? 'session:crop' : isRating() ? 'session:rate' : 'session';
    const oldStrip = bodyEl.querySelector('.staging-strip');
    const stripAt = oldStrip ? [oldStrip.scrollLeft, oldStrip.scrollTop] : [0, 0];
    rememberScroll();
    // The cropper opens at the top, so opening it always starts there
    if (view === 'session:crop' && renderedView !== view) scrollByView.set(view, 0);
    renderedView = view;
    clearChildren(bodyEl);
    if (activeTab === 'session') renderSessionTab(token);
    else if (activeTab === 'sessions') renderSessionsTab(token);
    else if (activeTab === 'members') renderMembersTab();
    else if (activeTab === 'library') renderLibraryTab(token);
    else if (activeTab === 'export') renderExportTab(token);
    else if (activeTab === 'settings') renderSettingsTab(token);
    const strip = bodyEl.querySelector('.staging-strip');
    if (strip) [strip.scrollLeft, strip.scrollTop] = stripAt;
    holdScroll(scrollByView.get(view) || 0);
  }

  // --- Wire UI Events ---
  addListener(pillBtn, 'click', () => toggleDrawer(true));
  addListener(pageBarBtn, 'click', () => loadVideoSession(currentPageVideoId(), { create: !pageHasSaved }));
  addListener(wideBtn, 'click', () => resizePopoutTo('wide'));
  addListener(maxBtn, 'click', () => resizePopoutTo('max'));
  addListener(popoutBtn, 'click', () => {
    if (isPopoutOpen()) {
      patchSettings({ poppedOut: false });
      dockBack();
    } else {
      openPopout();
    }
  });
  addListener(closeBtn, 'click', () => toggleDrawer(false));
  addListener(undoBtn, 'click', () => {
    if (!popUndo()) logStatus('Nothing to undo.', 'info');
  });
  addListener(bannerReloadBtn, 'click', () => loadVideoSession(activeVideoId, { skipFlush: true }));
  addListener(bannerOverwriteBtn, 'click', () => saveSessionNow(true));

  if (typeof GM_registerMenuCommand === 'function') {
    try {
      GM_registerMenuCommand('Toggle K-Pop Fit Rater', () => toggleDrawer());
    } catch (_) {
      // Ignore if unsupported
    }
  }

  // --- Fullscreen Handling ---
  function onFullscreenChange() {
    host.style.display = document.fullscreenElement ? 'none' : '';
    if (!document.fullscreenElement) schedulePillPosition();
  }
  addListener(document, 'fullscreenchange', onFullscreenChange);

  // --- Hotkeys (capture phase, event.code, ignore typing targets via composedPath) ---
  let activeHotkeyRecord = null;

  function isTypingTarget(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    for (const node of path) {
      if (!node || !node.tagName) continue;
      const tag = String(node.tagName).toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (node.isContentEditable) return true;
      if (node.getAttribute && node.getAttribute('role') === 'textbox') return true;
    }
    return false;
  }

  function matchesHotkey(event, hk) {
    return Boolean(hk && hk.enabled && event.code === hk.code &&
      event.altKey === Boolean(hk.alt) &&
      event.shiftKey === Boolean(hk.shift) &&
      event.ctrlKey === Boolean(hk.ctrl) &&
      !event.metaKey);
  }

  function handleGlobalKeydown(event) {
    if (activeHotkeyRecord || isTypingTarget(event)) return;
    // Frame steps repeat while the key is held; nothing else does
    for (const [name, direction] of [['stepBack', -1], ['stepForward', 1]]) {
      if (!matchesHotkey(event, settings.hotkeys[name]) || !currentPageVideoId()) continue;
      event.preventDefault();
      event.stopPropagation();
      if (!burstRunning) stepFrame(direction);
      return;
    }
    if (event.repeat) return;
    if (handleRateKeys(event) || handlePickKeys(event) || handleCropKeys(event)) return;
    if (matchesHotkey(event, settings.hotkeys.rate) && session) {
      event.preventDefault();
      event.stopPropagation();
      if (isRating() && drawerOpen && activeTab === 'session') closeRate();
      else openRate();
      return;
    }

    if (event.code === 'Escape' && drawerOpen) {
      // Yield Escape to higher-z-index modals (e.g. GatKam Control Center)
      if (!isPopoutOpen() && document.querySelector('#gatkam-menu.gatkam-menu-open')) return;
      event.preventDefault();
      event.stopPropagation();
      if (cropMemberId) {
        cropMemberId = '';
        renderActiveTab();
      } else if (openTagDropdownId) {
        openTagDropdownId = '';
        renderActiveTab();
      } else {
        toggleDrawer(false);
      }
      return;
    }

    if (matchesHotkey(event, settings.hotkeys.toggleDrawer)) {
      event.preventDefault();
      event.stopPropagation();
      toggleDrawer();
      return;
    }

    if (matchesHotkey(event, settings.hotkeys.burst)) {
      if (!currentPageVideoId()) return;
      event.preventDefault();
      event.stopPropagation();
      handleBurst();
      return;
    }

    if (matchesHotkey(event, settings.hotkeys.captureStaging)) {
      if (!currentPageVideoId()) return;
      event.preventDefault();
      event.stopPropagation();
      if (!burstRunning) handleCaptureToStaging();
      return;
    }

    const sm = settings.hotkeys.slotModifiers || { alt: false, shift: true, ctrl: false };
    const slotMatch = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    if (
      settings.hotkeys.captureSlotsEnabled &&
      event.altKey === Boolean(sm.alt) &&
      event.shiftKey === Boolean(sm.shift) &&
      event.ctrlKey === Boolean(sm.ctrl) &&
      !event.metaKey &&
      slotMatch
    ) {
      const slotIndex = Number(slotMatch[1]) - 1;
      const vid = currentPageVideoId();
      if (!vid) return;
      const ready = session && session.videoId === vid;
      if (ready && (!session.order[slotIndex] || !session.members[session.order[slotIndex]])) return;
      event.preventDefault();
      event.stopPropagation();
      if (burstRunning) return;
      if (ready) handleCaptureToMember(session.order[slotIndex]);
      else readyToCapture();
    }
  }

  addListener(window, 'keydown', handleGlobalKeydown, true);

  // --- Navigation & Lifecycle Flushing ---
  function schedulePillRetries() {
    schedulePillPosition();
    trackTimeout(schedulePillPosition, 600);
    trackTimeout(schedulePillPosition, 1800);
  }

  // A new video never replaces the open session. The bar offers to switch instead.
  async function openPageVideo(vid) {
    if (vid === pageVideoId) return;
    pageVideoId = vid;
    pageHasSaved = false;
    if (!session) {
      loadVideoSession(vid);
      // The title can arrive after the page does
      for (const ms of [600, 1800]) {
        trackTimeout(() => {
          if (pageVideoId === vid && !session && activeTab === 'session') renderActiveTab();
        }, ms);
      }
      return;
    }
    flushPendingSave();
    renderPageBar();
    if (!vid || vid === session.videoId) return;
    try {
      const existing = await SessionStore.getSession(vid);
      if (pageVideoId === vid) pageHasSaved = Boolean(existing && !isUntouchedSession(existing));
    } catch (_) {
      // Starting a session reports storage problems
    }
    renderPageBar();
    for (const ms of [600, 1800]) trackTimeout(renderPageBar, ms);
  }

  function onNavigate() {
    openPageVideo(currentPageVideoId());
    schedulePillRetries();
  }
  addListener(window, 'scroll', schedulePillPosition, { passive: true });
  addListener(window, 'resize', schedulePillPosition, { passive: true });
  addListener(window, 'yt-navigate-finish', onNavigate);
  addListener(window, 'yt-page-data-updated', onNavigate);
  addListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSave();
  });
  addListener(window, 'pagehide', () => {
    flushPendingSave();
    if (isPopoutOpen()) dockBack({ hideDrawer: true }); // It can't work without this page
  });
  addListener(window, 'beforeunload', flushPendingSave);

  // Init
  onFullscreenChange();
  openPageVideo(currentPageVideoId());
  schedulePillRetries();
  trackInterval(maybeAutoDownload, 60 * 1000);
  logStatus(`K-Pop Fit Rater v${SCRIPT_VERSION} ready.`, 'info');

  function warnOtherCopy() {
    logStatus('Another copy of this script is also installed. Delete the older one in your userscript manager.', 'warn');
  }
  if (otherCopyFound) warnOtherCopy();
  trackTimeout(() => {
    // A copy that starts after this one removes our panel, so put it back
    if (host.isConnected) return;
    const other = document.getElementById(HOST_ID);
    if (other) other.remove();
    document.documentElement.appendChild(host);
    if (!otherCopyFound) warnOtherCopy();
    otherCopyFound = true;
  }, 3000);
})();
