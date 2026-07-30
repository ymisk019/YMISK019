/**
 * نظام الصوت: موسيقى + محرك + Boost + اصطدام + هدف
 * كله مولّد عبر Web Audio API (بدون أي ملفات mp3/wav خارجية)
 * حتى تعمل اللعبة بدون اتصال إنترنت وبدون أي مكتبات.
 */
const AudioSys = (() => {
  let ctx = null;
  let musicGain, sfxGain, engineGain;
  let musicNodes = [];
  let engineOsc = null, engineFilter = null;
  let enabled = false;
  let musicVol = 0.6, sfxVol = 0.8;

  function ensureCtx() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    musicGain = ctx.createGain(); musicGain.gain.value = musicVol * 0.35;
    musicGain.connect(ctx.destination);
    sfxGain = ctx.createGain(); sfxGain.gain.value = sfxVol;
    sfxGain.connect(ctx.destination);
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineGain.connect(ctx.destination);
  }

  function unlock() {
    ensureCtx();
    if (ctx.state === 'suspended') ctx.resume();
    if (!enabled) { enabled = true; startMusic(); startEngineNode(); }
  }

  function setVolumes(m, s) {
    musicVol = m; sfxVol = s;
    if (musicGain) musicGain.gain.value = musicVol * 0.35;
    if (sfxGain) sfxGain.gain.value = sfxVol;
  }

  // ---------------- موسيقى خلفية توليدية (arpeggio بسيط) ----------------
  let musicTimer = null;
  function startMusic() {
    if (musicTimer) return;
    const scale = [220, 261.6, 293.6, 349.2, 392.0, 440.0]; // A minor pentatonic-ish
    let step = 0;
    musicTimer = setInterval(() => {
      if (!ctx) return;
      const freq = scale[step % scale.length] * (step % 8 < 4 ? 1 : 0.5);
      step++;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      g.gain.value = 0;
      o.connect(g); g.connect(musicGain);
      const t = ctx.currentTime;
      g.gain.linearRampToValueAtTime(0.5, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.start(t); o.stop(t + 0.45);
    }, 260);
  }
  function stopMusic() { if (musicTimer) { clearInterval(musicTimer); musicTimer = null; } }

  // ---------------- صوت المحرك المستمر ----------------
  function startEngineNode() {
    if (engineOsc || !ctx) return;
    engineOsc = ctx.createOscillator();
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 300;
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 60;
    engineOsc.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineOsc.start();
  }
  function updateEngine(throttle01, boosting) {
    if (!engineOsc || !ctx) return;
    const base = 55 + throttle01 * 140 + (boosting ? 90 : 0);
    engineOsc.frequency.setTargetAtTime(base, ctx.currentTime, 0.05);
    engineFilter.frequency.setTargetAtTime(200 + throttle01 * 900, ctx.currentTime, 0.05);
    engineGain.gain.setTargetAtTime(enabled ? (0.03 + throttle01 * 0.05) : 0, ctx.currentTime, 0.1);
  }

  // ---------------- مؤثرات صوتية قصيرة ----------------
  function blip({ freq = 440, dur = 0.15, type = 'square', gain = 0.4, slideTo = null }) {
    if (!ctx || !enabled) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g); g.connect(sfxGain);
    const t = ctx.currentTime;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noiseBurst(dur = 0.2, gain = 0.5) {
    if (!ctx || !enabled) return;
    const bufferSize = ctx.sampleRate * dur;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(sfxGain);
    src.start();
  }

  return {
    unlock,
    setVolumes,
    updateEngine,
    jump: () => blip({ freq: 500, slideTo: 800, dur: 0.12, type: 'square', gain: 0.35 }),
    doubleJump: () => blip({ freq: 700, slideTo: 1100, dur: 0.15, type: 'square', gain: 0.4 }),
    boostStart: () => blip({ freq: 200, slideTo: 900, dur: 0.35, type: 'sawtooth', gain: 0.3 }),
    collide: () => noiseBurst(0.12, 0.5),
    ballHit: () => blip({ freq: 220, slideTo: 90, dur: 0.1, type: 'triangle', gain: 0.5 }),
    goal: () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => blip({ freq: f, dur: 0.3, type: 'triangle', gain: 0.45 }), i * 90);
      });
      setTimeout(() => noiseBurst(0.4, 0.4), 120);
    },
    countdown: () => blip({ freq: 440, dur: 0.15, type: 'sine', gain: 0.4 }),
    whistleEnd: () => blip({ freq: 900, slideTo: 300, dur: 0.6, type: 'sine', gain: 0.4 }),
    click: () => blip({ freq: 600, dur: 0.06, type: 'square', gain: 0.25 }),
  };
})();
/**
 * قاعدة بيانات السيارات — أكثر من 20 سيارة.
 * كل سيارة = هيكل مرسوم متجهيًا (canvas) + إحصائيات تلعب فرقًا حقيقيًا + لون افتراضي.
 * لا صور خارجية — كل شيء يُرسم بالكود لضمان عدم النسخ من أي مصدر.
 */
const CAR_BODIES = ['sport', 'muscle', 'buggy', 'wedge', 'van']; // 5 أشكال هيكل أساسية

const CARS = (() => {
  const names = [
    'صاعقة', 'نيترو', 'الصقر', 'العاصفة', 'المارد', 'برق', 'الثعبان', 'المذنب',
    'الوحش', 'زئبق', 'الشبح', 'الفهد', 'الإعصار', 'الكوبرا', 'المدفع', 'النار',
    'الظل', 'التنين', 'الصاروخ', 'النمر', 'كهرباء', 'الفارس', 'القمر', 'الرعد'
  ];
  const list = [];
  for (let i = 0; i < names.length; i++) {
    const body = CAR_BODIES[i % CAR_BODIES.length];
    // إحصائيات متفاوتة بلطف حسب الهيكل لإعطاء تنوع حقيقي باللعب
    const base = {
      sport:  { speed: 1.08, accel: 1.05, jump: 1.0,  handling: 1.1 },
      muscle: { speed: 1.0,  accel: 0.95, jump: 0.95, handling: 0.9 },
      buggy:  { speed: 0.95, accel: 1.1,  jump: 1.15, handling: 1.15 },
      wedge:  { speed: 1.12, accel: 1.0,  jump: 0.9,  handling: 1.0 },
      van:    { speed: 0.9,  accel: 0.9,  jump: 1.0,  handling: 0.85 },
    }[body];
    list.push({
      id: i,
      name: names[i],
      body,
      stats: base,
      price: i < 4 ? 0 : 200 + i * 120, // أول 4 سيارات مجانية
      unlockLevel: i < 4 ? 1 : Math.min(30, 2 + i),
      defaultColor: ['#4fc3f7', '#ff7043', '#c6ff4b', '#8a6bff', '#ff5470', '#ffd166'][i % 6]
    });
  }
  return list;
})();

const CAR_COLORS = ['#4fc3f7', '#ff7043', '#c6ff4b', '#8a6bff', '#ff5470', '#ffd166', '#ffffff', '#2b2f45'];

const WHEEL_STYLES = ['classic', 'sport', 'offroad'];

/**
 * يرسم سيارة عند (x,y) بزاوية angle (راديان)، بعرض/ارتفاع محددين.
 * منظور جانبي (side-view) يشبه ألعاب الفيزياء ثنائية الأبعاد.
 */
function drawCar(ctx, car, color, x, y, angle, w, h, opts = {}) {
  const { boosting = false, wheelSpin = 0, drifting = false } = opts;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const hw = w / 2, hh = h / 2;

  // ظل توهج خفيف عند البوست
  if (boosting) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    const grad = ctx.createRadialGradient(-hw - 10, 0, 2, -hw - 10, 0, 30);
    grad.addColorStop(0, '#ffcf5c');
    grad.addColorStop(1, 'rgba(255,140,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(-hw - 10, 0, 30, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // جسم السيارة حسب النمط
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  switch (car.body) {
    case 'sport':
      ctx.moveTo(-hw, hh * 0.5);
      ctx.lineTo(-hw * 0.6, -hh * 0.2);
      ctx.lineTo(-hw * 0.2, -hh);
      ctx.lineTo(hw * 0.4, -hh);
      ctx.lineTo(hw * 0.9, -hh * 0.1);
      ctx.lineTo(hw, hh * 0.5);
      ctx.closePath();
      break;
    case 'muscle':
      ctx.moveTo(-hw, hh * 0.6);
      ctx.lineTo(-hw * 0.8, -hh * 0.1);
      ctx.lineTo(-hw * 0.3, -hh * 0.75);
      ctx.lineTo(hw * 0.5, -hh * 0.75);
      ctx.lineTo(hw, -hh * 0.05);
      ctx.lineTo(hw, hh * 0.6);
      ctx.closePath();
      break;
    case 'buggy':
      ctx.moveTo(-hw * 0.9, hh * 0.4);
      ctx.lineTo(-hw * 0.7, -hh * 0.5);
      ctx.lineTo(0, -hh * 0.9);
      ctx.lineTo(hw * 0.7, -hh * 0.5);
      ctx.lineTo(hw * 0.9, hh * 0.4);
      ctx.closePath();
      break;
    case 'wedge':
      ctx.moveTo(-hw, hh * 0.5);
      ctx.lineTo(-hw * 0.2, -hh * 0.85);
      ctx.lineTo(hw * 0.9, -hh * 0.5);
      ctx.lineTo(hw, hh * 0.5);
      ctx.closePath();
      break;
    case 'van':
      ctx.moveTo(-hw, hh * 0.6);
      ctx.lineTo(-hw, -hh * 0.7);
      ctx.lineTo(hw * 0.6, -hh * 0.7);
      ctx.lineTo(hw, -hh * 0.1);
      ctx.lineTo(hw, hh * 0.6);
      ctx.closePath();
      break;
  }
  ctx.fill(); ctx.stroke();

  // نافذة زجاجية
  ctx.fillStyle = 'rgba(20,25,45,0.55)';
  ctx.beginPath();
  ctx.moveTo(-hw * 0.15, -hh * 0.25);
  ctx.lineTo(hw * 0.1, -hh * (car.body === 'buggy' ? 0.6 : 0.5));
  ctx.lineTo(hw * 0.45, -hh * 0.25);
  ctx.lineTo(hw * 0.1, hh * 0.05);
  ctx.closePath();
  ctx.fill();

  // خط نيون جانبي
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-hw * 0.7, hh * 0.15);
  ctx.lineTo(hw * 0.7, hh * 0.15);
  ctx.stroke();

  // العجلات
  const wheelR = h * 0.26;
  drawWheel(ctx, -hw * 0.55, hh * 0.55, wheelR, wheelSpin);
  drawWheel(ctx, hw * 0.55, hh * 0.55, wheelR, wheelSpin);

  // أثر Drift
  if (drifting) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.ellipse(-hw * 0.55, hh * 0.55, wheelR * 1.6, wheelR * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(hw * 0.55, hh * 0.55, wheelR * 1.6, wheelR * 0.7, 0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}

function drawWheel(ctx, x, y, r, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.fillStyle = '#0d0f1a';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#555b7a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#8891b8';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
/**
 * الملاعب: عشبي، صحراوي، جليدي، ليلي، نيون
 * كل ملعب = دالة رسم خلفية + ألوان أرضية/سماء مميزة.
 */
const ARENAS = [
  {
    id: 'grass', name: 'الملعب العشبي',
    sky: ['#3a6ea5', '#8ec9e8'], ground: '#2e7d32', groundLine: '#4caf50',
    thumb: 'linear-gradient(180deg,#8ec9e8,#3a6ea5 60%,#2e7d32 60%)',
    ambient: (ctx, w, h, t) => {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = 0; i < 4; i++) {
        const x = ((t * 20 + i * 260) % (w + 200)) - 100;
        cloud(ctx, x, 60 + i * 30, 50);
      }
    }
  },
  {
    id: 'desert', name: 'الملعب الصحراوي',
    sky: ['#e08a3a', '#f7cf7a'], ground: '#c98b3f', groundLine: '#e0aa5f',
    thumb: 'linear-gradient(180deg,#f7cf7a,#e08a3a 60%,#c98b3f 60%)',
    ambient: (ctx, w, h, t) => {
      ctx.fillStyle = 'rgba(255,200,120,0.15)';
      ctx.fillRect(0, h * 0.55, w, h * 0.1);
    }
  },
  {
    id: 'ice', name: 'الملعب الجليدي',
    sky: ['#274472', '#a6d8f0'], ground: '#cfe9f7', groundLine: '#ffffff',
    thumb: 'linear-gradient(180deg,#a6d8f0,#274472 60%,#cfe9f7 60%)',
    ambient: (ctx, w, h, t) => {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      for (let i = 0; i < 30; i++) {
        const x = (i * 137 + t * 15) % w;
        const y = (i * 71 + t * 40) % h;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  },
  {
    id: 'night', name: 'الملعب الليلي',
    sky: ['#0a0e2a', '#1c2454'], ground: '#151a33', groundLine: '#3a4270',
    thumb: 'linear-gradient(180deg,#1c2454,#0a0e2a 60%,#151a33 60%)',
    ambient: (ctx, w, h, t) => {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      for (let i = 0; i < 60; i++) {
        const x = (i * 97) % w;
        const y = (i * 53) % (h * 0.5);
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 2 + i));
        ctx.globalAlpha = tw;
        ctx.fillRect(x, y, 2, 2);
      }
      ctx.globalAlpha = 1;
    }
  },
  {
    id: 'neon', name: 'الملعب النيون',
    sky: ['#160a2e', '#3a0f5c'], ground: '#120a24', groundLine: '#ff2fd1',
    thumb: 'linear-gradient(180deg,#3a0f5c,#160a2e 60%,#120a24 60%)',
    ambient: (ctx, w, h, t) => {
      ctx.strokeStyle = 'rgba(255,47,209,0.25)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        const x = (i * 200 + (t * 30) % 200);
        ctx.beginPath(); ctx.moveTo(x % w, 0); ctx.lineTo(x % w, h * 0.6); ctx.stroke();
      }
    },
    neonGrid: true
  }
];

function cloud(ctx, x, y, s) {
  ctx.beginPath();
  ctx.arc(x, y, s * 0.5, 0, Math.PI * 2);
  ctx.arc(x + s * 0.4, y - s * 0.1, s * 0.4, 0, Math.PI * 2);
  ctx.arc(x - s * 0.4, y + s * 0.05, s * 0.35, 0, Math.PI * 2);
  ctx.fill();
}
/**
 * نظام التقدم المحلي (localStorage) — بديل مبسّط لقاعدة بيانات حسابات كاملة.
 * يخزّن: الاسم، المستوى/XP، العملات، السيارات/الألوان المملوكة، السيارة/الملعب المختار،
 * الإحصائيات، المهام اليومية، الإنجازات، الإعدادات.
 */
const Progress = (() => {
  const KEY = 'turboclash_profile_v1';
  let data = null;

  function xpForLevel(lv) { return Math.round(100 * Math.pow(lv, 1.35)); }

  function defaultData() {
    return {
      name: '',
      level: 1,
      xp: 0,
      coins: 300,
      ownedCars: [0, 1, 2, 3],
      ownedColors: ['#4fc3f7', '#ff7043'],
      selectedCar: 0,
      selectedColor: '#4fc3f7',
      selectedArena: 'grass',
      stats: { goals: 0, wins: 0, matches: 0 },
      dailyDate: null,
      dailyMissions: [],
      achievements: {
        firstGoal: false, tenGoals: false, firstWin: false, boostMaster: false, hattrick: false
      },
      settings: { musicVol: 60, sfxVol: 80, cameraShake: true, joySensitivity: 100 }
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      data = raw ? Object.assign(defaultData(), JSON.parse(raw)) : defaultData();
    } catch (e) { data = defaultData(); }
    ensureDaily();
    return data;
  }

  function save() { localStorage.setItem(KEY, JSON.stringify(data)); }

  function ensureDaily() {
    const today = new Date().toDateString();
    if (data.dailyDate !== today) {
      data.dailyDate = today;
      data.dailyMissions = generateDailyMissions();
      save();
    }
  }

  function generateDailyMissions() {
    return [
      { id: 'play3', label: 'العب 3 مباريات', target: 3, progress: 0, reward: 80, done: false },
      { id: 'score5', label: 'سجّل 5 أهداف', target: 5, progress: 0, reward: 100, done: false },
      { id: 'boost10', label: 'استخدم البوست 10 مرات', target: 10, progress: 0, reward: 60, done: false },
    ];
  }

  function addMissionProgress(id, amount) {
    const m = data.dailyMissions.find(m => m.id === id);
    if (!m || m.done) return;
    m.progress = Math.min(m.target, m.progress + amount);
    if (m.progress >= m.target) { m.done = true; addCoins(m.reward); }
    save();
  }

  function addXp(amount) {
    data.xp += amount;
    let leveled = false;
    while (data.xp >= xpForLevel(data.level)) {
      data.xp -= xpForLevel(data.level);
      data.level++;
      leveled = true;
    }
    save();
    return leveled;
  }

  function addCoins(amount) { data.coins += amount; save(); }

  function unlockCar(id, price) {
    if (data.coins < price) return false;
    data.coins -= price;
    data.ownedCars.push(id);
    save();
    return true;
  }

  function unlockColor(hex, price) {
    if (data.coins < price) return false;
    data.coins -= price;
    data.ownedColors.push(hex);
    save();
    return true;
  }

  function recordMatch({ won, goals }) {
    data.stats.matches++;
    if (won) data.stats.wins++;
    data.stats.goals += goals;
    addMissionProgress('play3', 1);
    if (goals > 0) addMissionProgress('score5', goals);
    if (!data.achievements.firstGoal && data.stats.goals >= 1) data.achievements.firstGoal = true;
    if (!data.achievements.tenGoals && data.stats.goals >= 10) data.achievements.tenGoals = true;
    if (!data.achievements.firstWin && won) data.achievements.firstWin = true;
    if (!data.achievements.hattrick && goals >= 3) data.achievements.hattrick = true;
    save();
  }

  function recordBoostUse() {
    addMissionProgress('boost10', 1);
    if (!data.achievements.boostMaster) {
      data._boostCount = (data._boostCount || 0) + 1;
      if (data._boostCount >= 50) data.achievements.boostMaster = true;
    }
    save();
  }

  function reset() { data = defaultData(); save(); }

  return {
    load, save, get: () => data, xpForLevel,
    addXp, addCoins, unlockCar, unlockColor, recordMatch, recordBoostUse, reset, addMissionProgress
  };
})();
/**
 * محرك الفيزياء الأساسي — منظور جانبي 2D (car-soccer عبر الأرض والهواء).
 * كل الوحدات: بكسل/ثانية. dt بالثواني.
 */
const Phys = (() => {
  const ARENA_W = 1600, ARENA_H = 900;
  const GROUND_Y = 760;
  const CEILING_Y = 60;
  const WALL_MARGIN = 20;

  const GRAVITY = 1500;
  const CAR_W = 58, CAR_H = 30;
  const BALL_R = 22;

  const MAX_SPEED = 560;
  const BOOST_MAX_SPEED = 900;
  const ACCEL = 1500;
  const AIR_ACCEL = 600;
  const BRAKE = 2000;
  const GROUND_FRICTION = 900;
  const AIR_DRAG = 40;
  const JUMP_VELOCITY = -620;
  const DOUBLE_JUMP_VELOCITY = -560;
  const BOOST_ACCEL = 2600;
  const BOOST_DRAIN = 34; // لكل ثانية
  const BOOST_REGEN = 6;  // شحن بطيء تلقائي
  const DRIFT_TURN_MULT = 2.4;
  const AIR_ROTATE_SPEED = 6.0; // راديان/ثانية أثناء التدوير الهوائي
  const GOAL_TOP = GROUND_Y - 220;
  const GOAL_DEPTH = 46;

  function createCar(x, team, carDef, color) {
    return {
      x, y: GROUND_Y - CAR_H / 2, vx: 0, vy: 0,
      angle: 0, angularVel: 0,
      onGround: true, canDoubleJump: true, jumpHeld: false,
      boost: 100, boosting: false, drifting: false,
      team, carDef, color,
      wheelSpin: 0,
      w: CAR_W * (carDef?.body === 'muscle' || carDef?.body === 'van' ? 1.08 : 1),
      h: CAR_H,
      stats: carDef?.stats || { speed: 1, accel: 1, jump: 1, handling: 1 },
      lastTouch: 0,
      grounded_since: 0,
      squashT: 0
    };
  }

  function createBall() {
    return { x: ARENA_W / 2, y: ARENA_H / 2 - 100, vx: 0, vy: 0, r: BALL_R, angle: 0, spin: 0 };
  }

  /**
   * input = { steer:-1..1, jumpPressed:bool(edge), jumpHeld:bool, boost:bool, drift:bool }
   */
  function updateCar(car, input, dt) {
    const stats = car.stats;
    const maxSpeed = (car.boosting ? BOOST_MAX_SPEED : MAX_SPEED) * stats.speed;

    if (car.onGround) {
      car.drifting = !!input.drift && Math.abs(input.steer) > 0.2 && Math.abs(car.vx) > 80;
      const turnMult = car.drifting ? DRIFT_TURN_MULT : 1;

      if (Math.abs(input.steer) > 0.02) {
        const accel = ACCEL * stats.accel * turnMult;
        car.vx += input.steer * accel * dt;
      } else {
        // احتكاك عند عدم الدوس
        const fr = GROUND_FRICTION * dt;
        if (Math.abs(car.vx) <= fr) car.vx = 0;
        else car.vx -= Math.sign(car.vx) * fr;
      }

      // Boost أرضي
      if (input.boost && car.boost > 0) {
        car.vx += Math.sign(car.vx || input.steer || 1) * BOOST_ACCEL * dt;
        car.boosting = true;
        car.boost = Math.max(0, car.boost - BOOST_DRAIN * dt);
      } else {
        car.boosting = false;
      }

      car.vx = clamp(car.vx, -maxSpeed, maxSpeed);
      car.wheelSpin += (car.vx / 20) * dt * 20;

      // زاوية السيارة تعود تدريجيًا للمستوي الأرضي، مع ميل بسيط أثناء الدرifت
      const targetAngle = car.drifting ? -input.steer * 0.18 : 0;
      car.angle += (targetAngle - car.angle) * Math.min(1, dt * 10);
      car.angularVel = 0;

      // قفزة
      if (input.jumpPressed) {
        car.vy = JUMP_VELOCITY * stats.jump;
        car.onGround = false;
        car.canDoubleJump = true;
        if (window.AudioSys) AudioSys.jump();
      }
    } else {
      // تحكم هوائي محدود بالسرعة الأفقية + دوران هوائي (فليب)
      car.vx += input.steer * AIR_ACCEL * dt;
      car.vx = clamp(car.vx, -maxSpeed, maxSpeed);
      car.vx -= Math.sign(car.vx) * Math.min(Math.abs(car.vx), AIR_DRAG * dt);

      // Boost هوائي: يدفع باتجاه اتجاه السيارة الحالي (كأنه محرك صاروخي)
      if (input.boost && car.boost > 0) {
        car.vx += Math.cos(car.angle) * BOOST_ACCEL * 0.6 * dt;
        car.vy += Math.sin(car.angle) * BOOST_ACCEL * 0.6 * dt - GRAVITY * 0.35 * dt;
        car.boosting = true;
        car.boost = Math.max(0, car.boost - BOOST_DRAIN * dt);
        if (window.AudioSys && !car._boostSoundPlayed) { AudioSys.boostStart(); car._boostSoundPlayed = true; }
      } else {
        car.boosting = false;
        car._boostSoundPlayed = false;
      }

      // دوران هوائي حر بالاتجاه الأفقي/العمودي المدخل (محاكاة مبسطة لفليبات RL)
      if (Math.abs(input.steer) > 0.05) {
        car.angularVel = input.steer * AIR_ROTATE_SPEED;
      } else {
        car.angularVel *= 0.9;
      }
      car.angle += car.angularVel * dt;

      // قفزة مزدوجة
      if (input.jumpPressed && car.canDoubleJump) {
        car.vy = DOUBLE_JUMP_VELOCITY * stats.jump;
        car.canDoubleJump = false;
        car.angularVel += (input.steer || 1) * 8; // لفة إضافية عند القفزة المزدوجة
        if (window.AudioSys) AudioSys.doubleJump();
      }
    }

    if (!input.boost) car.boost = Math.min(100, car.boost + BOOST_REGEN * dt);

    // جاذبية
    car.vy += GRAVITY * dt;
    car.vy = clamp(car.vy, -1400, 1400);

    car.x += car.vx * dt;
    car.y += car.vy * dt;

    // اصطدام بالأرض
    const groundLevel = GROUND_Y - car.h / 2;
    if (car.y >= groundLevel) {
      const wasAirborne = !car.onGround;
      car.y = groundLevel;
      if (car.vy > 250 && wasAirborne) car.squashT = 0.15;
      car.vy = 0;
      car.onGround = true;
      car.canDoubleJump = true;
      car.angle *= 0.5;
      car.angularVel = 0;
    } else {
      car.onGround = false;
    }

    // سقف
    if (car.y - car.h / 2 < CEILING_Y) { car.y = CEILING_Y + car.h / 2; car.vy = Math.max(0, car.vy) * 0.3; }

    // جدران جانبية (باستثناء منطقة المرمى المفتوحة سنتعامل معها بمنطق الهدف في game.js)
    const minX = WALL_MARGIN + car.w / 2;
    const maxX = ARENA_W - WALL_MARGIN - car.w / 2;
    if (car.x < minX) { car.x = minX; car.vx = Math.abs(car.vx) * 0.3; }
    if (car.x > maxX) { car.x = maxX; car.vx = -Math.abs(car.vx) * 0.3; }

    if (car.squashT > 0) car.squashT -= dt;
  }

  function updateBall(ball, dt, arena) {
    ball.vy += GRAVITY * 0.62 * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // احتكاك هواء خفيف
    ball.vx *= (1 - 0.06 * dt);
    ball.spin *= (1 - 0.2 * dt);
    ball.angle += ball.spin * dt + (ball.vx / 200) * dt;

    const restitution = 0.72;

    // أرضية
    if (ball.y + ball.r > GROUND_Y) {
      ball.y = GROUND_Y - ball.r;
      if (ball.vy > 0) ball.vy = -ball.vy * restitution;
      ball.vx *= 0.985;
      if (Math.abs(ball.vy) < 40) ball.vy = 0;
    }
    // سقف
    if (ball.y - ball.r < CEILING_Y) {
      ball.y = CEILING_Y + ball.r;
      ball.vy = -ball.vy * restitution;
    }

    // جدران جانبية — إلا داخل منطقة المرمى (تسمح بدخول الكرة للشبكة قليلاً قبل أن يُعاد ضبطها بعد الهدف)
    const inGoalYRange = ball.y > GOAL_TOP && ball.y + ball.r < GROUND_Y;
    if (!inGoalYRange) {
      if (ball.x - ball.r < WALL_MARGIN) { ball.x = WALL_MARGIN + ball.r; ball.vx = -ball.vx * restitution; }
      if (ball.x + ball.r > ARENA_W - WALL_MARGIN) { ball.x = ARENA_W - WALL_MARGIN - ball.r; ball.vx = -ball.vx * restitution; }
    } else {
      // خلف خط المرمى تمامًا -> جدار الشبكة الخلفي
      if (ball.x - ball.r < -GOAL_DEPTH) { ball.x = -GOAL_DEPTH + ball.r; ball.vx = -ball.vx * 0.5; }
      if (ball.x + ball.r > ARENA_W + GOAL_DEPTH) { ball.x = ARENA_W + GOAL_DEPTH - ball.r; ball.vx = -ball.vx * 0.5; }
    }
  }

  /** تصادم دائرة (الكرة) مع مستطيل مائل ممثَّل تقريبيًا كدائرة تحيط بالسيارة (أسلوب أركيدي بسيط وسريع) */
  function resolveCarBallCollision(car, ball) {
    const carRadius = Math.max(car.w, car.h) * 0.42;
    const dx = ball.x - car.x, dy = ball.y - car.y;
    const dist = Math.hypot(dx, dy);
    const minDist = carRadius + ball.r;
    if (dist < minDist && dist > 0.001) {
      const nx = dx / dist, ny = dy / dist;
      const overlap = minDist - dist;
      ball.x += nx * overlap; ball.y += ny * overlap;

      const relVX = car.vx - ball.vx, relVY = car.vy - ball.vy;
      const impactSpeed = Math.hypot(car.vx, car.vy);
      const power = 0.55 + Math.min(1, impactSpeed / 700) * 0.9 + (car.boosting ? 0.4 : 0);

      ball.vx = nx * (impactSpeed * 0.9 + 260) * power + car.vx * 0.25;
      ball.vy = ny * (impactSpeed * 0.9 + 260) * power + car.vy * 0.25 - 60;
      ball.spin += (car.vx > 0 ? 1 : -1) * 4;

      car.lastTouch = Date.now();
      car.squashT = 0.1;
      return true;
    }
    return false;
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  return {
    ARENA_W, ARENA_H, GROUND_Y, CEILING_Y, WALL_MARGIN, GOAL_TOP, GOAL_DEPTH, BALL_R, CAR_W, CAR_H,
    createCar, createBall, updateCar, updateBall, resolveCarBallCollision, clamp
  };
})();
/**
 * ذكاء اصطناعي بسيط قائم على القواعد (rule-based) — لا حاجة لمكتبات خارجية.
 * سلوك: يلاحق الكرة دائمًا، يتحول لوضع هجوم عندما الكرة قريبة من مرمى الخصم،
 * ويتحول لوضع دفاع عندما الكرة قريبة من مرماه.
 */
function createAI(difficulty = 'medium') {
  const profiles = {
    easy:   { reaction: 0.35, accuracy: 0.5, boostUse: 0.25, jumpSkill: 0.3, maxErr: 90 },
    medium: { reaction: 0.16, accuracy: 0.75, boostUse: 0.5, jumpSkill: 0.6, maxErr: 45 },
    hard:   { reaction: 0.06, accuracy: 0.95, boostUse: 0.8, jumpSkill: 0.9, maxErr: 15 },
  };
  const profile = profiles[difficulty] || profiles.medium;
  return {
    difficulty, profile,
    _timer: 0, _err: 0, _jumpCooldown: 0,
    _lastJumpState: false,
  };
}

function updateAI(ai, car, ball, own_goal_x, enemy_goal_x, dt) {
  const p = ai.profile;
  ai._timer += dt;
  ai._jumpCooldown -= dt;

  // خطأ تصويب عشوائي يتغير كل فترة لمحاكاة "بشرية" حسب الصعوبة
  if (ai._timer > 0.4) {
    ai._timer = 0;
    ai._err = (Math.random() * 2 - 1) * p.maxErr * (1 - p.accuracy + 0.15);
  }

  const distToBall = Math.hypot(ball.x - car.x, ball.y - car.y);
  const ballGoingToOwnSide = Math.sign(enemy_goal_x - own_goal_x) === Math.sign(ball.x - car.x) ? false : true;

  // تحديد الوضع: دفاع إذا الكرة قريبة من مرمانا وتتجه نحوه، هجوم إذا قريبة من مرمى الخصم
  const distBallToOwnGoal = Math.abs(ball.x - own_goal_x);
  const distBallToEnemyGoal = Math.abs(ball.x - enemy_goal_x);
  let mode = 'chase';
  if (distBallToOwnGoal < 380 && ball.vx !== 0 && Math.sign(ball.vx) === Math.sign(own_goal_x - ball.x)) mode = 'defend';
  else if (distBallToEnemyGoal < 500) mode = 'attack';

  const targetX = ball.x + ai._err * 0.3;
  let steer = 0;

  if (mode === 'defend') {
    // يتمركز بين الكرة والمرمى
    const blockX = own_goal_x + (ball.x - own_goal_x) * 0.35;
    steer = Math.sign(blockX - car.x);
    if (Math.abs(blockX - car.x) < 20) steer = 0;
  } else {
    steer = Math.sign(targetX - car.x);
    if (Math.abs(targetX - car.x) < 15) steer = (Math.random() - 0.5) * 0.4;
  }

  // القفز لضرب الكرة عندما تكون فوق السيارة وقريبة
  let jumpPressed = false;
  const ballAbove = ball.y < car.y - 20 && Math.abs(ball.x - car.x) < 70;
  if (ballAbove && car.onGround && ai._jumpCooldown <= 0 && Math.random() < p.jumpSkill) {
    jumpPressed = true;
    ai._jumpCooldown = 0.8;
  }
  // قفزة مزدوجة هوائية لملاحقة كرة عالية
  if (!car.onGround && ball.y < car.y - 30 && car.canDoubleJump && Math.random() < p.jumpSkill * 0.5 && ai._jumpCooldown <= 0) {
    jumpPressed = true;
    ai._jumpCooldown = 0.6;
  }

  const boost = distToBall > 150 && Math.random() < p.boostUse && car.boost > 15;
  const drift = mode !== 'defend' && Math.abs(steer) > 0.5 && distToBall < 200 && Math.random() < 0.3;

  return { steer, jumpPressed, jumpHeld: false, boost, drift };
}
/**
 * تحكم موحّد: كيبورد (WASD + Space + Shift + Ctrl) للاعب 1،
 * أسهم + Enter/Shift يمين + / للاعب 2 محلي،
 * ولمس (عصا تحكم افتراضية + أزرار) على الجوال — يُستخدم دومًا للاعب 1.
 */
const Controls = (() => {
  const keys = new Set();
  let joyVec = { x: 0 };
  let touchJump = false, touchBoost = false, touchDrift = false;
  let prevTouchJump = false;
  let prevKeyJumpP1 = false, prevKeyJumpP2 = false;
  let isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  function setupTouch() {
    const zone = document.getElementById('joystickZone');
    const stick = document.getElementById('joystickStick');
    const base = zone.querySelector('.joystick-base');
    let dragging = false, originX = 0, maxR = 45;

    function start(e) {
      dragging = true;
      const rect = base.getBoundingClientRect();
      originX = rect.left + rect.width / 2;
      move(e);
    }
    function move(e) {
      if (!dragging) return;
      const t = e.touches ? e.touches[0] : e;
      let dx = t.clientX - originX;
      dx = Math.max(-maxR, Math.min(maxR, dx));
      stick.style.transform = `translate(calc(-50% + ${dx}px), -50%)`;
      joyVec.x = dx / maxR;
    }
    function end() {
      dragging = false;
      stick.style.transform = 'translate(-50%, -50%)';
      joyVec.x = 0;
    }
    zone.addEventListener('touchstart', start, { passive: true });
    zone.addEventListener('touchmove', move, { passive: true });
    zone.addEventListener('touchend', end);
    zone.addEventListener('mousedown', start);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);

    bindHold('btnJump', (v) => touchJump = v);
    bindHold('btnBoost', (v) => touchBoost = v);
    bindHold('btnDrift', (v) => touchDrift = v);
  }

  function bindHold(id, setter) {
    const el = document.getElementById(id);
    if (!el) return;
    const on = (e) => { e.preventDefault(); setter(true); el.classList.add('active'); };
    const off = (e) => { setter(false); el.classList.remove('active'); };
    el.addEventListener('touchstart', on, { passive: false });
    el.addEventListener('touchend', off);
    el.addEventListener('touchcancel', off);
    el.addEventListener('mousedown', on);
    el.addEventListener('mouseup', off);
    el.addEventListener('mouseleave', off);
  }

  function showMobileControls(show) {
    document.querySelector('.mobile-controls').classList.toggle('enabled', show || isTouchDevice);
  }

  /** مدخلات اللاعب 1 (كيبورد WASD + لمس) */
  function getInputP1() {
    let steer = joyVec.x;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) steer = -1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) steer = 1;

    const jumpHeld = keys.has('Space') || touchJump;
    const jumpPressed = jumpHeld && !prevKeyJumpP1;
    prevKeyJumpP1 = jumpHeld;

    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchBoost;
    const drift = keys.has('ControlLeft') || keys.has('ControlRight') || touchDrift;

    return { steer, jumpPressed, jumpHeld, boost, drift };
  }

  /** مدخلات اللاعب 2 المحلي (نفس الجهاز): الأسهم + Enter قفز + / بوست + . درifت */
  function getInputP2() {
    let steer = 0;
    if (keys.has('ArrowLeft')) steer = -1;
    if (keys.has('ArrowRight')) steer = 1;
    const jumpHeld = keys.has('Enter') || keys.has('NumpadEnter');
    const jumpPressed = jumpHeld && !prevKeyJumpP2;
    prevKeyJumpP2 = jumpHeld;
    const boost = keys.has('Slash') || keys.has('ShiftRight');
    const drift = keys.has('Period') || keys.has('ControlRight');
    return { steer, jumpPressed, jumpHeld, boost, drift };
  }

  function unlockAudioOnFirstInput() {
    const unlock = () => { AudioSys.unlock(); };
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('touchstart', unlock, { once: true });
    window.addEventListener('mousedown', unlock, { once: true });
  }

  return { setupTouch, showMobileControls, getInputP1, getInputP2, unlockAudioOnFirstInput, isTouchDevice: () => isTouchDevice };
})();
/**
 * طبقة الشبكة — تغلّف Socket.io بواجهة بسيطة للعبة.
 * تدعم: إنشاء غرفة، انضمام برمز، مزامنة حركة اللاعبين/الكرة، قياس Ping،
 * إعادة الاتصال التلقائية عبر sessionId محفوظ محليًا.
 */
const Net = (() => {
  let socket = null;
  let roomState = null;
  let mySessionId = null;
  let listeners = {};
  let pingMs = 0;

  function on(event, cb) { (listeners[event] = listeners[event] || []).push(cb); }
  function emit(event, payload) { (listeners[event] || []).forEach(cb => cb(payload)); }

  function connect() {
    if (socket) return;
    socket = io({ reconnection: true, reconnectionDelay: 500, reconnectionAttempts: Infinity });

    socket.on('connect', () => {
      emit('connected');
      const saved = sessionStorage.getItem('tc_session_id');
      if (saved) socket.emit('resume_session', { sessionId: saved });
      startPingLoop();
    });

    socket.on('disconnect', () => emit('disconnected'));
    socket.on('resumed', ({ room, sessionId }) => {
      roomState = room; mySessionId = sessionId;
      sessionStorage.setItem('tc_session_id', sessionId);
      emit('room_update', room);
    });
    socket.on('resume_failed', () => sessionStorage.removeItem('tc_session_id'));

    socket.on('room_update', (room) => { roomState = room; emit('room_update', room); });
    socket.on('match_starting', (d) => emit('match_starting', d));
    socket.on('match_ended', (d) => emit('match_ended', d));
    socket.on('score_update', (s) => emit('score_update', s));
    socket.on('opponent_state', (s) => emit('opponent_state', s));
    socket.on('ball_sync', (b) => emit('ball_sync', b));
    socket.on('chat_message', (m) => emit('chat_message', m));
  }

  function startPingLoop() {
    setInterval(() => {
      if (!socket || !socket.connected) return;
      const t0 = Date.now();
      socket.emit('ping_check', t0, (t0Echo) => { pingMs = Date.now() - t0Echo; emit('ping', pingMs); });
    }, 2000);
  }

  function createRoom({ name, mode, car, color }) {
    return new Promise((resolve) => {
      socket.emit('create_room', { name, mode, car, color }, (res) => {
        if (res.ok) { roomState = res.room; mySessionId = res.sessionId; sessionStorage.setItem('tc_session_id', res.sessionId); }
        resolve(res);
      });
    });
  }

  function joinRoom({ code, name, car, color }) {
    return new Promise((resolve) => {
      socket.emit('join_room', { code, name, car, color }, (res) => {
        if (res.ok) { roomState = res.room; mySessionId = res.sessionId; sessionStorage.setItem('tc_session_id', res.sessionId); }
        resolve(res);
      });
    });
  }

  function sendPlayerState(state) { socket && socket.emit('player_state', state); }
  function sendBallState(state) { socket && socket.emit('ball_state', state); }
  function sendGoal(team) { socket && socket.emit('goal_scored', { team }); }
  function leaveRoom() { socket && socket.emit('leave_room'); roomState = null; }
  function getPing() { return pingMs; }
  function myId() { return socket ? socket.id : null; }

  return {
    connect, on, createRoom, joinRoom, sendPlayerState, sendBallState, sendGoal,
    leaveRoom, getPing, myId, getRoomState: () => roomState
  };
})();
/**
 * محرك اللعبة: حلقة التحديث/الرسم بمعدل 60 FPS، الكاميرا، الجسيمات،
 * كشف الأهداف، المؤقت، ولوحة النتائج، ودمج الفيزياء + التحكم + AI + الشبكة.
 */
const Game = (() => {
  let canvas, ctx, fxCanvas, fxCtx;
  let width = 0, height = 0, scale = 1, offsetX = 0, offsetY = 0;
  let raf = null;
  let lastTime = 0;
  let running = false, paused = false;

  let mode = 'training'; // training | ai | local2p | online
  let aiDifficulty = 'medium';
  let onlineInfo = null;

  let cars = [];      // {..carState, isLocal, controllerType: 'p1'|'p2'|'ai'|'remote', team}
  let ball = null;
  let arena = ARENAS[0];
  let score = { blue: 0, orange: 0 };
  let timeLeft = 180;
  let matchEnded = false;
  let unlimitedTime = false;

  let particles = [];
  let shakeT = 0, shakeMag = 0;
  let goalFreeze = 0;

  let statsThisMatch = { goals: 0, boostUses: 0 };
  let onMatchEndCallback = null;

  function init() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    fxCanvas = document.getElementById('fxCanvas');
    fxCtx = fxCanvas.getContext('2d');
    window.addEventListener('resize', resize);
    resize();
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth; height = window.innerHeight;
    canvas.width = width * dpr; canvas.height = height * dpr;
    canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const arenaAspect = Phys.ARENA_W / Phys.ARENA_H;
    const screenAspect = width / height;
    if (screenAspect > arenaAspect) {
      scale = height / Phys.ARENA_H;
      offsetX = (width - Phys.ARENA_W * scale) / 2;
      offsetY = 0;
    } else {
      scale = width / Phys.ARENA_W;
      offsetX = 0;
      offsetY = (height - Phys.ARENA_H * scale) / 2;
    }
  }

  function worldToScreen(x, y) { return [offsetX + x * scale, offsetY + y * scale]; }

  // -------------------- بدء مباراة --------------------
  function start(opts) {
    mode = opts.mode;
    aiDifficulty = opts.aiDifficulty || 'medium';
    onlineInfo = opts.onlineInfo || null;
    unlimitedTime = mode === 'training';
    timeLeft = unlimitedTime ? 999999 : 180;
    score = { blue: 0, orange: 0 };
    matchEnded = false;
    statsThisMatch = { goals: 0, boostUses: 0 };
    particles = [];
    goalFreeze = 0;
    onMatchEndCallback = opts.onMatchEnd || null;

    const p = Progress.get();
    const arenaId = p.selectedArena || 'grass';
    arena = ARENAS.find(a => a.id === arenaId) || ARENAS[0];

    const myCar = CARS[p.selectedCar] || CARS[0];
    const myColor = p.selectedColor || '#4fc3f7';

    cars = [];
    ball = Phys.createBall();

    if (mode === 'training') {
      const c1 = Phys.createCar(300, 'blue', myCar, myColor);
      c1.controllerType = 'p1'; c1.name = p.name || 'أنت';
      cars.push(c1);
    } else if (mode === 'ai') {
      const c1 = Phys.createCar(300, 'blue', myCar, myColor);
      c1.controllerType = 'p1'; c1.name = p.name || 'أنت';
      const aiCarDef = CARS[(p.selectedCar + 5) % CARS.length];
      const c2 = Phys.createCar(Phys.ARENA_W - 300, 'orange', aiCarDef, '#ff7043');
      c2.controllerType = 'ai'; c2.ai = createAI(aiDifficulty); c2.name = 'AI';
      cars.push(c1, c2);
    } else if (mode === 'local2p') {
      const c1 = Phys.createCar(300, 'blue', myCar, myColor);
      c1.controllerType = 'p1'; c1.name = 'لاعب 1';
      const c2def = CARS[(p.selectedCar + 3) % CARS.length];
      const c2 = Phys.createCar(Phys.ARENA_W - 300, 'orange', c2def, '#ff7043');
      c2.controllerType = 'p2'; c2.name = 'لاعب 2';
      cars.push(c1, c2);
    } else if (mode === 'online') {
      const room = onlineInfo.room;
      const myId = Net.myId();
      room.players.forEach(pl => {
        const carDef = CARS[pl.car] || CARS[0];
        const startX = pl.team === 'blue' ? 300 : Phys.ARENA_W - 300;
        const c = Phys.createCar(startX, pl.team, carDef, pl.color);
        c.controllerType = (pl.id === myId) ? 'p1' : 'remote';
        c.remoteId = pl.id;
        c.name = pl.name;
        cars.push(c);
      });
      timeLeft = room.timeLeft || 180;
      score = room.score || { blue: 0, orange: 0 };

      Net.on('opponent_state', (s) => {
        const c = cars.find(c => c.remoteId === s.id);
        if (c) Object.assign(c, { x: s.x, y: s.y, angle: s.angle, vx: s.vx, vy: s.vy, onGround: s.onGround, boosting: s.boosting });
      });
      Net.on('ball_sync', (b) => {
        if (b.owner !== Net.myId()) Object.assign(ball, { x: b.x, y: b.y, vx: b.vx, vy: b.vy });
      });
      Net.on('score_update', (s) => { score = s; updateHudScore(); });
      Net.on('match_ended', () => endMatch());
    }

    updateHudScore();
    Controls.showMobileControls(true);
    running = true; paused = false;
    lastTime = performance.now();
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    fxCanvas.style.display = 'none';
  }

  function setPaused(p) { paused = p; }

  // -------------------- الحلقة الرئيسية --------------------
  function loop(now) {
    if (!running) return;
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    dt = Math.min(dt, 1 / 30); // تفادي قفزات كبيرة عند تجميد التبويب

    if (!paused) update(dt);
    render();
    raf = requestAnimationFrame(loop);
  }

  function update(dt) {
    if (goalFreeze > 0) { goalFreeze -= dt; updateParticles(dt); return; }
    if (!unlimitedTime && !matchEnded && mode !== 'online') {
      timeLeft -= dt;
      updateHudTimer();
      if (timeLeft <= 0) { timeLeft = 0; endMatch(); return; }
    } else if (mode === 'online') {
      updateHudTimer();
    }

    // تحديث السيارات حسب نوع المتحكم
    for (const car of cars) {
      let input = { steer: 0, jumpPressed: false, jumpHeld: false, boost: false, drift: false };
      if (car.controllerType === 'p1') input = Controls.getInputP1();
      else if (car.controllerType === 'p2') input = Controls.getInputP2();
      else if (car.controllerType === 'ai') {
        const enemy = cars.find(c => c !== car);
        input = updateAI(car.ai, car, ball, car.x < Phys.ARENA_W / 2 ? 0 : Phys.ARENA_W, car.x < Phys.ARENA_W / 2 ? Phys.ARENA_W : 0, dt);
      } else if (car.controllerType === 'remote') {
        continue; // موقعه يأتي من الشبكة مباشرة
      }

      const wasBoosting = car.boosting;
      Phys.updateCar(car, input, dt);
      if (car.boosting && !wasBoosting) { statsThisMatch.boostUses++; if (car.controllerType === 'p1') Progress.recordBoostUse(); }
      if (car.controllerType === 'p1') AudioSys.updateEngine(Math.min(1, Math.abs(car.vx) / 500), car.boosting);
      if (car.boosting) spawnBoostParticles(car);
      if (car.squashT > 0.08 && Math.random() < 0.3) spawnLandDust(car);

      if (car.controllerType === 'p1' && mode === 'online') {
        Net.sendPlayerState({ x: car.x, y: car.y, angle: car.angle, vx: car.vx, vy: car.vy, onGround: car.onGround, boosting: car.boosting });
      }
    }

    // فيزياء الكرة (كل عميل يحاكيها محليًا لسلاسة الحركة)
    Phys.updateBall(ball, dt, arena);

    // تصادم الكرة مع كل سيارة محلية الأهمية (لا نُصادم مع remote التي هي أساسًا نسخة من عميل آخر لتفادي ازدواجية القوة)
    for (const car of cars) {
      if (mode === 'online' && car.controllerType === 'remote') continue;
      const hit = Phys.resolveCarBallCollision(car, ball);
      if (hit) {
        AudioSys.ballHit();
        spawnHitSpark(ball);
        if (mode === 'online' && car.controllerType === 'p1') Net.sendBallState({ x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy });
      }
    }
    if (mode === 'online') Net.sendBallState({ x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy });

    checkGoal();
    updateParticles(dt);
    if (shakeT > 0) shakeT -= dt;
  }

  function checkGoal() {
    if (mode === 'training') return; // لا أهداف تُحتسب في التدريب، فقط فيزياء حرة
    const r = Phys.BALL_R;
    if (ball.x - r < 0 && ball.y > Phys.GOAL_TOP && ball.y < Phys.GROUND_Y) {
      onGoal('orange'); // سجل الفريق البرتقالي (المرمى الأيسر يخص الأزرق)
    } else if (ball.x + r > Phys.ARENA_W && ball.y > Phys.GOAL_TOP && ball.y < Phys.GROUND_Y) {
      onGoal('blue');
    }
  }

  function onGoal(scoringTeam) {
    if (goalFreeze > 0) return;
    score[scoringTeam]++;
    statsThisMatch.goals += (cars.find(c => c.controllerType === 'p1')?.team === scoringTeam) ? 1 : 0;
    updateHudScore();
    AudioSys.goal();
    triggerShake(18);
    spawnExplosion(ball.x, ball.y);
    showGoalBanner();
    goalFreeze = 1.6;

    if (mode === 'online') Net.sendGoal(scoringTeam);

    setTimeout(() => {
      ball.x = Phys.ARENA_W / 2; ball.y = Phys.ARENA_H / 2 - 100; ball.vx = 0; ball.vy = 0;
      cars.forEach((c, i) => {
        c.x = c.team === 'blue' ? 300 : Phys.ARENA_W - 300;
        c.y = Phys.GROUND_Y - c.h / 2; c.vx = 0; c.vy = 0; c.angle = 0; c.onGround = true;
      });
    }, 900);
  }

  function showGoalBanner() {
    const el = document.getElementById('goalBanner');
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  function endMatch() {
    if (matchEnded) return;
    matchEnded = true;
    AudioSys.whistleEnd();
    const myCar = cars.find(c => c.controllerType === 'p1');
    const won = myCar ? score[myCar.team] > score[myCar.team === 'blue' ? 'orange' : 'blue'] : false;
    if (mode !== 'training') Progress.recordMatch({ won, goals: statsThisMatch.goals });
    onMatchEndCallback && onMatchEndCallback({ score, won, statsThisMatch });
  }

  function restart() { start({ mode, aiDifficulty, onlineInfo, onMatchEnd: onMatchEndCallback }); }

  // -------------------- تأثيرات --------------------
  function triggerShake(mag) { shakeMag = mag; shakeT = 0.35; }

  function spawnBoostParticles(car) {
    if (Math.random() > 0.6) return;
    const dir = car.onGround ? -1 : -Math.cos(car.angle);
    particles.push({
      x: car.x - Math.cos(car.angle) * car.w * 0.5, y: car.y + Math.sin(car.angle) * car.w * 0.3,
      vx: dir * 120 + (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60,
      life: 0.4, maxLife: 0.4, color: Math.random() > 0.5 ? '#ffcf5c' : '#ff7043', size: 6 + Math.random() * 4
    });
  }
  function spawnLandDust(car) {
    for (let i = 0; i < 6; i++) {
      particles.push({
        x: car.x + (Math.random() - 0.5) * car.w, y: Phys.GROUND_Y,
        vx: (Math.random() - 0.5) * 140, vy: -Math.random() * 80,
        life: 0.5, maxLife: 0.5, color: 'rgba(255,255,255,0.6)', size: 4 + Math.random() * 3
      });
    }
  }
  function spawnHitSpark(ball) {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      particles.push({
        x: ball.x, y: ball.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200,
        life: 0.3, maxLife: 0.3, color: '#ffffff', size: 3 + Math.random() * 2
      });
    }
  }
  function spawnExplosion(x, y) {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 150 + Math.random() * 350;
      particles.push({
        x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        life: 0.8, maxLife: 0.8,
        color: [ '#ffcf5c', '#ff7043', '#c6ff4b', '#4fc3f7', '#ffffff'][i % 5],
        size: 4 + Math.random() * 8
      });
    }
  }
  function updateParticles(dt) {
    for (const p of particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 400 * dt;
      p.life -= dt;
    }
    particles = particles.filter(p => p.life > 0);
  }

  // -------------------- الرسم --------------------
  function render() {
    ctx.clearRect(0, 0, width, height);

    let sx = 0, sy = 0;
    if (shakeT > 0) {
      const f = shakeT / 0.35;
      sx = (Math.random() - 0.5) * shakeMag * f;
      sy = (Math.random() - 0.5) * shakeMag * f;
    }

    ctx.save();
    ctx.translate(offsetX + sx, offsetY + sy);
    ctx.scale(scale, scale);

    drawBackground();
    drawArenaLines();
    drawGoals();

    // ترتيب الرسم حسب y (عمق بسيط)
    const drawables = [...cars, { isBall: true }];
    drawables.sort((a, b) => (a.y || 0) - (b.y || 0));
    for (const d of drawables) {
      if (d.isBall) drawBall(); else drawCarEntity(d);
    }

    drawParticles();
    drawBoostBar();
    ctx.restore();
  }

  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, Phys.ARENA_H);
    grad.addColorStop(0, arena.sky[0]);
    grad.addColorStop(1, arena.sky[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, Phys.ARENA_W, Phys.ARENA_H);
    if (arena.ambient) arena.ambient(ctx, Phys.ARENA_W, Phys.ARENA_H, performance.now() / 1000);

    // أرضية
    ctx.fillStyle = arena.ground;
    ctx.fillRect(0, Phys.GROUND_Y, Phys.ARENA_W, Phys.ARENA_H - Phys.GROUND_Y);
    ctx.strokeStyle = arena.groundLine;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, Phys.GROUND_Y); ctx.lineTo(Phys.ARENA_W, Phys.GROUND_Y); ctx.stroke();

    if (arena.neonGrid) {
      ctx.strokeStyle = 'rgba(255,47,209,0.35)';
      ctx.lineWidth = 1;
      for (let x = 0; x < Phys.ARENA_W; x += 60) {
        ctx.beginPath(); ctx.moveTo(x, Phys.GROUND_Y); ctx.lineTo(x, Phys.ARENA_H); ctx.stroke();
      }
    }

    // خط المنتصف
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.setLineDash([10, 10]);
    ctx.beginPath(); ctx.moveTo(Phys.ARENA_W / 2, Phys.CEILING_Y); ctx.lineTo(Phys.ARENA_W / 2, Phys.GROUND_Y); ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawArenaLines() {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 4;
    ctx.strokeRect(Phys.WALL_MARGIN, Phys.CEILING_Y, Phys.ARENA_W - Phys.WALL_MARGIN * 2, Phys.GROUND_Y - Phys.CEILING_Y);
  }

  function drawGoals() {
    // مرمى أيسر (أزرق يدافع عنه)
    drawGoalPost(0, -1);
    drawGoalPost(Phys.ARENA_W, 1);
  }
  function drawGoalPost(xEdge, dir) {
    const top = Phys.GOAL_TOP, bottom = Phys.GROUND_Y, depth = Phys.GOAL_DEPTH;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(dir > 0 ? xEdge : xEdge - depth, top, depth, bottom - top);
    ctx.strokeStyle = dir > 0 ? '#ff7043' : '#4fc3f7';
    ctx.lineWidth = 5;
    ctx.strokeRect(dir > 0 ? xEdge : xEdge - depth, top, depth, bottom - top);
    // شبكة
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const yy = top + (i / 4) * (bottom - top);
      ctx.beginPath(); ctx.moveTo(dir > 0 ? xEdge : xEdge - depth, yy); ctx.lineTo((dir > 0 ? xEdge : xEdge - depth) + depth, yy); ctx.stroke();
    }
  }

  function drawCarEntity(car) {
    const squash = car.squashT > 0 ? 1 - Math.min(0.25, car.squashT) : 1;
    drawCar(ctx, car.carDef, car.color, car.x, car.y, car.angle, car.w * (2 - squash), car.h * squash, {
      boosting: car.boosting, wheelSpin: car.wheelSpin, drifting: car.drifting
    });
    // اسم اللاعب
    ctx.save();
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3;
    const label = car.name || '';
    ctx.strokeText(label, car.x, car.y - car.h - 12);
    ctx.fillText(label, car.x, car.y - car.h - 12);
    ctx.restore();
  }

  function drawBall() {
    ctx.save();
    ctx.translate(ball.x, ball.y);
    ctx.rotate(ball.angle);
    const grad = ctx.createRadialGradient(-6, -6, 2, 0, 0, ball.r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#cfd6e6');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, ball.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-ball.r, 0); ctx.lineTo(ball.r, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -ball.r); ctx.lineTo(0, ball.r); ctx.stroke();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawBoostBar() {
    const myCar = cars.find(c => c.controllerType === 'p1');
    if (!myCar) return;
    const bw = 160, bh = 12, x = Phys.ARENA_W / 2 - bw / 2, y = Phys.ARENA_H - 34;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(x, y, bw, bh);
    ctx.fillStyle = myCar.boost > 20 ? '#c6ff4b' : '#ff5470';
    ctx.fillRect(x, y, bw * (myCar.boost / 100), bh);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.strokeRect(x, y, bw, bh);
  }

  // -------------------- HUD --------------------
  function updateHudScore() {
    document.getElementById('hudScoreBlue').textContent = score.blue;
    document.getElementById('hudScoreOrange').textContent = score.orange;
  }
  function updateHudTimer() {
    const t = Math.max(0, Math.ceil(timeLeft));
    const m = Math.floor(t / 60), s = t % 60;
    document.getElementById('hudTimer').textContent = unlimitedTime ? '∞' : `${m}:${String(s).padStart(2, '0')}`;
  }

  return { init, start, stop, setPaused, restart, get running() { return running; } };
})();
/**
 * إدارة الواجهة: التنقل بين الشاشات وربط كل العناصر التفاعلية بالمنطق.
 */
const UI = (() => {
  let currentOnlineMode = '1v1';
  let previewAngle = 0, previewRAF = null;

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById('screen-' + id);
    if (el) el.classList.add('active');
    if (id === 'menu') refreshMenuHeader();
    if (id === 'carselect') renderCarSelect();
    if (id === 'shop') renderShop();
    if (id === 'profile') renderProfile();
  }

  function bindNav() {
    document.querySelectorAll('[data-go]').forEach(btn => {
      btn.addEventListener('click', () => { AudioSys.click(); showScreen(btn.dataset.go); });
    });
    document.querySelectorAll('[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => startQuickMatch(btn.dataset.mode));
    });
  }

  // -------------------- تسجيل الدخول --------------------
  function bindAuth() {
    document.getElementById('btnLogin').addEventListener('click', () => {
      const name = document.getElementById('loginName').value.trim();
      if (!name) { document.getElementById('loginName').focus(); return; }
      const p = Progress.get();
      p.name = name.slice(0, 16);
      Progress.save();
      AudioSys.unlock();
      showScreen('menu');
    });
  }

  function refreshMenuHeader() {
    const p = Progress.get();
    document.getElementById('menuPlayerName').textContent = p.name || 'لاعب';
    document.getElementById('menuCoins').textContent = p.coins;
    document.getElementById('menuLevel').textContent = 'Lv.' + p.level;
    const need = Progress.xpForLevel(p.level);
    document.getElementById('menuXpFill').style.width = Math.min(100, (p.xp / need) * 100) + '%';
    document.getElementById('shopCoins').textContent = p.coins;
  }

  // -------------------- اختيار السيارة / الملعب --------------------
  function renderCarSelect() {
    const p = Progress.get();
    const carousel = document.getElementById('carCarousel');
    carousel.innerHTML = '';
    CARS.forEach(car => {
      const owned = p.ownedCars.includes(car.id);
      const chip = document.createElement('div');
      chip.className = 'car-chip' + (car.id === p.selectedCar ? ' selected' : '') + (!owned ? ' locked' : '');
      chip.innerHTML = `🚗${!owned ? `<span class="lock-badge">🔒</span>` : ''}`;
      chip.title = car.name;
      chip.addEventListener('click', () => {
        if (!owned) { showScreen('shop'); return; }
        p.selectedCar = car.id; Progress.save();
        AudioSys.click();
        renderCarSelect();
      });
      carousel.appendChild(chip);
    });

    const colorRow = document.getElementById('colorRow');
    colorRow.innerHTML = '';
    CAR_COLORS.forEach(hex => {
      const owned = p.ownedColors.includes(hex);
      const dot = document.createElement('div');
      dot.className = 'color-dot' + (hex === p.selectedColor ? ' selected' : '');
      dot.style.background = hex;
      dot.style.opacity = owned ? 1 : 0.35;
      dot.addEventListener('click', () => {
        if (!owned) { showScreen('shop'); return; }
        p.selectedColor = hex; Progress.save();
        renderCarSelect();
      });
      colorRow.appendChild(dot);
    });

    const arenaRow = document.getElementById('arenaRow');
    arenaRow.innerHTML = '';
    ARENAS.forEach(a => {
      const chip = document.createElement('div');
      chip.className = 'arena-chip' + (a.id === p.selectedArena ? ' selected' : '');
      chip.style.background = a.thumb;
      chip.innerHTML = `<span>${a.name}</span>`;
      chip.addEventListener('click', () => { p.selectedArena = a.id; Progress.save(); renderCarSelect(); AudioSys.click(); });
      arenaRow.appendChild(chip);
    });

    startPreview();
  }

  function startPreview() {
    const p = Progress.get();
    const canvas = document.getElementById('carPreviewCanvas');
    const c = canvas.getContext('2d');
    const car = CARS[p.selectedCar];
    if (previewRAF) cancelAnimationFrame(previewRAF);
    function loop() {
      c.clearRect(0, 0, canvas.width, canvas.height);
      previewAngle += 0.01;
      drawCar(c, car, p.selectedColor, canvas.width / 2, canvas.height / 2 + 10, 0, 120, 60, {
        boosting: true, wheelSpin: previewAngle * 10, drifting: false
      });
      previewRAF = requestAnimationFrame(loop);
    }
    loop();
  }

  // -------------------- المتجر --------------------
  function renderShop() {
    const p = Progress.get();
    const grid = document.getElementById('shopGrid');
    grid.innerHTML = '';

    CARS.forEach(car => {
      const owned = p.ownedCars.includes(car.id);
      const item = document.createElement('div');
      item.className = 'shop-item';
      item.innerHTML = `
        <div class="icon">🚗</div>
        <div class="name">${car.name}</div>
        <div class="price">${owned ? '✔ مملوكة' : '🪙 ' + car.price}</div>
        <button ${owned ? 'disabled class="owned"' : ''}>${owned ? 'مفعّلة' : 'شراء'}</button>
      `;
      if (!owned) {
        item.querySelector('button').addEventListener('click', () => {
          if (Progress.unlockCar(car.id, car.price)) { AudioSys.goal(); renderShop(); refreshMenuHeader(); }
          else { flashInsufficientFunds(item); }
        });
      }
      grid.appendChild(item);
    });

    CAR_COLORS.forEach(hex => {
      const owned = p.ownedColors.includes(hex);
      const price = 90;
      const item = document.createElement('div');
      item.className = 'shop-item';
      item.innerHTML = `
        <div class="icon" style="color:${hex}">●</div>
        <div class="name">لون</div>
        <div class="price">${owned ? '✔ مملوك' : '🪙 ' + price}</div>
        <button ${owned ? 'disabled class="owned"' : ''}>${owned ? 'مفعّل' : 'شراء'}</button>
      `;
      if (!owned) {
        item.querySelector('button').addEventListener('click', () => {
          if (Progress.unlockColor(hex, price)) { AudioSys.goal(); renderShop(); refreshMenuHeader(); }
          else { flashInsufficientFunds(item); }
        });
      }
      grid.appendChild(item);
    });
  }
  function flashInsufficientFunds(el) {
    el.style.borderColor = 'var(--danger)';
    setTimeout(() => el.style.borderColor = '', 400);
  }

  // -------------------- الملف الشخصي --------------------
  function renderProfile() {
    const p = Progress.get();
    document.getElementById('profileName').textContent = p.name || 'لاعب';
    document.getElementById('statLevel').textContent = p.level;
    document.getElementById('statGoals').textContent = p.stats.goals;
    document.getElementById('statWins').textContent = p.stats.wins;
    document.getElementById('statMatches').textContent = p.stats.matches;

    const missionsEl = document.getElementById('dailyMissions');
    missionsEl.innerHTML = '';
    p.dailyMissions.forEach(m => {
      const row = document.createElement('div');
      row.className = 'mission-item' + (m.done ? ' done' : '');
      row.innerHTML = `<span>${m.label}</span><span class="m-progress">${m.progress}/${m.target} 🪙${m.reward}</span>`;
      missionsEl.appendChild(row);
    });

    const achEl = document.getElementById('achievementsList');
    achEl.innerHTML = '';
    const achLabels = {
      firstGoal: 'أول هدف', tenGoals: '10 أهداف', firstWin: 'أول انتصار',
      boostMaster: 'خبير البوست', hattrick: 'هاتريك (3 أهداف بمباراة)'
    };
    Object.entries(achLabels).forEach(([key, label]) => {
      const unlocked = p.achievements[key];
      const row = document.createElement('div');
      row.className = 'achievement-item' + (unlocked ? ' unlocked' : '');
      row.innerHTML = `<span>${unlocked ? '🏆' : '🔒'} ${label}</span>`;
      achEl.appendChild(row);
    });
  }

  // -------------------- الإعدادات --------------------
  function bindSettings() {
    const p = Progress.get();
    const volMusic = document.getElementById('volMusic');
    const volSfx = document.getElementById('volSfx');
    const shakeToggle = document.getElementById('toggleShake');
    const joySens = document.getElementById('joySensitivity');

    volMusic.value = p.settings.musicVol; volSfx.value = p.settings.sfxVol;
    shakeToggle.checked = p.settings.cameraShake; joySens.value = p.settings.joySensitivity;

    volMusic.addEventListener('input', () => {
      p.settings.musicVol = +volMusic.value; Progress.save();
      AudioSys.setVolumes(p.settings.musicVol / 100, p.settings.sfxVol / 100);
    });
    volSfx.addEventListener('input', () => {
      p.settings.sfxVol = +volSfx.value; Progress.save();
      AudioSys.setVolumes(p.settings.musicVol / 100, p.settings.sfxVol / 100);
    });
    shakeToggle.addEventListener('change', () => { p.settings.cameraShake = shakeToggle.checked; Progress.save(); });
    joySens.addEventListener('input', () => { p.settings.joySensitivity = +joySens.value; Progress.save(); });

    document.getElementById('btnResetProgress').addEventListener('click', () => {
      if (confirm('سيتم حذف كل تقدمك المحفوظ محليًا. متابعة؟')) { Progress.reset(); location.reload(); }
    });
  }

  // -------------------- بدء المباريات --------------------
  function startQuickMatch(kind) {
    if (kind === 'training') {
      launchGame({ mode: 'training' });
    } else if (kind === 'ai') {
      askDifficultyThenStart();
    }
  }

  function askDifficultyThenStart() {
    // شاشة اختيار صعوبة بسيطة عبر confirm/بدائل أزرار سريعة
    showDifficultyPicker((diff) => launchGame({ mode: 'ai', aiDifficulty: diff }));
  }

  function showDifficultyPicker(cb) {
    const overlay = document.createElement('div');
    overlay.className = 'overlay show';
    overlay.innerHTML = `
      <div class="panel" style="text-align:center">
        <h2>اختر مستوى الصعوبة</h2>
        <button class="btn btn-primary" data-d="easy">سهل</button>
        <button class="btn btn-secondary" data-d="medium">متوسط</button>
        <button class="btn btn-danger" data-d="hard">صعب</button>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => { document.body.removeChild(overlay); cb(b.dataset.d); });
    });
  }

  function launchGame(opts) {
    document.getElementById('goalBanner').classList.remove('show');
    showScreen('game');
    Game.start(Object.assign({}, opts, { onMatchEnd: onMatchEnd }));
  }

  function onMatchEnd({ score, won, statsThisMatch }) {
    document.getElementById('resScoreBlue').textContent = score.blue;
    document.getElementById('resScoreOrange').textContent = score.orange;
    document.getElementById('resultsTitle').textContent = won ? '🏆 فزت بالمباراة!' : (score.blue === score.orange ? 'تعادل' : 'خسرت المباراة');
    const p = Progress.get();
    const xpGain = 40 + statsThisMatch.goals * 20 + (won ? 60 : 0);
    const coinGain = 30 + statsThisMatch.goals * 10 + (won ? 40 : 0);
    Progress.addXp(xpGain);
    Progress.addCoins(coinGain);
    document.getElementById('resultsRewards').textContent = `+${xpGain} XP  •  +${coinGain} 🪙`;
    document.getElementById('overlay-results').classList.add('show');
  }

  // -------------------- الإيقاف المؤقت --------------------
  function bindGameOverlays() {
    document.getElementById('btnPause').addEventListener('click', () => {
      Game.setPaused(true);
      document.getElementById('overlay-pause').classList.add('show');
    });
    document.getElementById('btnResume').addEventListener('click', () => {
      document.getElementById('overlay-pause').classList.remove('show');
      Game.setPaused(false);
    });
    document.getElementById('btnRestartMatch').addEventListener('click', () => {
      document.getElementById('overlay-pause').classList.remove('show');
      Game.restart();
    });
    document.getElementById('btnQuitMatch').addEventListener('click', () => {
      document.getElementById('overlay-pause').classList.remove('show');
      Game.stop();
      Net.leaveRoom && Net.leaveRoom();
      showScreen('menu');
    });
    document.getElementById('btnRematch').addEventListener('click', () => {
      document.getElementById('overlay-results').classList.remove('show');
      Game.restart();
    });
    document.getElementById('btnBackToMenu').addEventListener('click', () => {
      document.getElementById('overlay-results').classList.remove('show');
      Game.stop();
      showScreen('menu');
    });
  }

  // -------------------- الأونلاين --------------------
  function bindOnline() {
    document.getElementById('onlineModeSelect').addEventListener('change', (e) => currentOnlineMode = e.target.value);

    document.getElementById('btnCreateRoom').addEventListener('click', async () => {
      const status = document.getElementById('onlineStatus');
      status.textContent = 'جاري إنشاء الغرفة...';
      const p = Progress.get();
      const res = await Net.createRoom({ name: p.name, mode: currentOnlineMode, car: p.selectedCar, color: p.selectedColor });
      if (!res.ok) { status.textContent = 'تعذر إنشاء الغرفة'; return; }
      enterLobby(res.code);
    });

    document.getElementById('btnJoinRoom').addEventListener('click', async () => {
      const status = document.getElementById('onlineStatus');
      const code = document.getElementById('joinCodeInput').value.toUpperCase().trim();
      if (code.length < 4) { status.textContent = 'أدخل رمزًا صحيحًا'; return; }
      status.textContent = 'جاري الانضمام...';
      const p = Progress.get();
      const res = await Net.joinRoom({ code, name: p.name, car: p.selectedCar, color: p.selectedColor });
      if (!res.ok) { status.textContent = res.error || 'تعذر الانضمام'; return; }
      enterLobby(res.code);
    });

    document.getElementById('btnLeaveLobby').addEventListener('click', () => {
      Net.leaveRoom();
      showScreen('online-menu');
    });

    Net.on('room_update', (room) => renderLobby(room));
    Net.on('match_starting', () => {
      const room = Net.getRoomState();
      launchGame({ mode: 'online', onlineInfo: { room } });
    });
  }

  function enterLobby(code) {
    showScreen('lobby');
    document.getElementById('lobbyCode').textContent = code;
    renderLobby(Net.getRoomState());
  }

  function renderLobby(room) {
    if (!room) return;
    const el = document.getElementById('lobbyPlayers');
    el.innerHTML = '';
    room.players.forEach(pl => {
      const row = document.createElement('div');
      row.className = 'lobby-player-row';
      row.innerHTML = `<span>${pl.name}</span><span>${pl.team === 'blue' ? '🔵 أزرق' : '🟠 برتقالي'}</span>`;
      el.appendChild(row);
    });
    const need = room.mode === '2v2' ? 4 : 2;
    document.getElementById('lobbyMsg').textContent = room.players.length >= need
      ? 'اكتمل العدد — بدء المباراة قريبًا...'
      : `بانتظار لاعبين (${room.players.length}/${need})...`;
  }

  function init() {
    bindNav();
    bindAuth();
    bindSettings();
    bindGameOverlays();
    bindOnline();
  }

  return { init, showScreen };
})();
/**
 * Bootstrap: شاشة تحميل تجميلية ثم تهيئة كل الأنظمة والانتقال لتسجيل الدخول أو القائمة.
 */
(function () {
  const tips = [
    'استخدم القفزة المزدوجة للوصول للكرات العالية!',
    'الـ Drift يمنحك انعطافًا أسرع عند السرعات العالية.',
    'وفّر البوست لحظة الهجوم الحاسمة.',
    'الدوران في الهواء يساعدك على ضرب الكرة بزاوية أفضل.',
    'الدفاع الجيد يبدأ بالتمركز بين الكرة ومرماك.'
  ];

  function boot() {
    document.getElementById('loadingTip').textContent = tips[Math.floor(Math.random() * tips.length)];
    const bar = document.getElementById('loadingBar');
    let p = 0;
    const timer = setInterval(() => {
      p += 8 + Math.random() * 12;
      bar.style.width = Math.min(100, p) + '%';
      if (p >= 100) {
        clearInterval(timer);
        setTimeout(finishLoading, 250);
      }
    }, 90);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  function finishLoading() {
    registerServiceWorker();
    Progress.load();
    Game.init();
    Controls.setupTouch();
    Controls.showMobileControls(false);
    Controls.unlockAudioOnFirstInput();
    Net.connect();
    UI.init();

    const p = Progress.get();
    AudioSys.setVolumes(p.settings.musicVol / 100, p.settings.sfxVol / 100);

    if (p.name) {
      UI.showScreen('menu');
    } else {
      UI.showScreen('login');
    }
  }

  window.addEventListener('DOMContentLoaded', boot);
})();
