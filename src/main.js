import { HandTracker } from './handTracking.js?v=3';
import { GestureEngine, WORD_MAP } from './gestures.js?v=3';
import { WishScene } from './scene.js?v=3';
import { drawHands, createProjector } from './overlay.js?v=3';

const FINGER_LABEL = {
  index: '拇指 + 食指',
  middle: '拇指 + 中指',
  ring: '拇指 + 无名指',
  pinky: '拇指 + 小拇指',
};
const HAND_LABEL = { Left: '左手', Right: '右手' };
const PICK_RADIUS = 110;
// 瞄准同一根蜡烛并稳定悬停这么久才点亮，避免手指路过就误点亮
const AIM_HOLD = 260;
const WORD_HOLD = 1000;

const video = document.getElementById('camera');
const threeCanvas = document.getElementById('three-canvas');
const handCanvas = document.getElementById('hand-canvas');
const statusEl = document.getElementById('status');
const statusText = document.getElementById('status-text');
const wordEl = document.getElementById('now-word');
const wordHand = document.getElementById('word-hand');
const wordText = document.getElementById('word-text');
const toastEl = document.getElementById('toast');
const toggleBtn = document.getElementById('toggle-camera');
const resetBtn = document.getElementById('reset-cake');
const debugEl = document.getElementById('debug');

const scene = new WishScene(threeCanvas);
const tracker = new HandTracker(video);
const gestures = new GestureEngine();

const rows = { Left: new Map(), Right: new Map() };
const projector = { fn: null };
const aimHold = { index: null, since: 0 };

let lastTs = performance.now();
let lastStatusAt = 0;
let activeKey = '';
let lastWordAt = -Infinity;
let toastTimer = 0;
let booting = false;

buildWordList('Left', document.getElementById('list-left'));
buildWordList('Right', document.getElementById('list-right'));

function buildWordList(side, listEl) {
  for (const finger of ['index', 'middle', 'ring', 'pinky']) {
    const li = document.createElement('li');
    li.className = 'word-row';

    const chip = document.createElement('span');
    chip.className = 'gesture-chip';
    chip.textContent = FINGER_LABEL[finger];

    const word = document.createElement('span');
    word.className = 'word';
    word.textContent = WORD_MAP[side][finger];

    li.append(chip, word);
    listEl.appendChild(li);
    rows[side].set(finger, li);
  }
}

function setStatus(text, variant = '') {
  if (statusText.textContent === text && statusEl.dataset.variant === variant) return;
  statusText.textContent = text;
  statusEl.dataset.variant = variant;
  statusEl.classList.toggle('online', variant === 'online');
  statusEl.classList.toggle('error', variant === 'error');
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function updateWordUI(events, now) {
  const words = events.words;
  const key = words
    .map((w) => `${w.side}:${w.finger}`)
    .sort()
    .join('|');

  if (key !== activeKey) {
    activeKey = key;
    for (const side of ['Left', 'Right']) {
      for (const [finger, row] of rows[side]) {
        row.classList.toggle(
          'active',
          words.some((w) => w.side === side && w.finger === finger)
        );
      }
    }
  }

  if (!words.length) {
    // 松手后让文字多停留一会儿，避免一闪而过
    if (now - lastWordAt > WORD_HOLD) wordEl.classList.remove('show');
    return;
  }
  lastWordAt = now;

  const text = words.map((w) => w.word).join(' · ');
  if (wordText.textContent !== text) wordText.textContent = text;
  const primary = words.find((w) => w.side === 'Right') || words[0];
  wordHand.textContent = words.length > 1 ? '双手' : HAND_LABEL[primary.side];
  wordText.classList.toggle('right', primary.side === 'Right');
  wordEl.classList.add('show');
}

function handlePoint(events, now) {
  if (!events.points.length) {
    aimHold.index = null;
    return null;
  }
  if (!projector.fn) projector.fn = createProjector(video);

  const candles = scene.getCandleScreenPositions();
  let aim = null;
  let best = PICK_RADIUS;

  for (const point of events.points) {
    const px = projector.fn(point.x, point.y);
    candles.forEach((candle, index) => {
      const d = Math.hypot(candle.x - px.x, candle.y - px.y);
      if (d < best) {
        best = d;
        aim = index;
      }
    });
  }

  if (aim !== aimHold.index) {
    aimHold.index = aim;
    aimHold.since = now;
  } else if (aim !== null && now - aimHold.since >= AIM_HOLD) {
    aimHold.since = now;
    if (scene.lightCandle(aim)) toast('蜡烛点亮了');
  }

  return aim;
}

function handleBlow() {
  const total = scene.candles.length;
  const count = scene.blowCandles();
  if (count === 0) {
    toast('蜡烛还没点亮，先用食指指向蜡烛');
  } else if (count === total) {
    toast('呼——蜡烛全灭了，许个愿吧');
  } else {
    toast('蜡烛吹灭了');
  }
}

function handleWish() {
  scene.wishBurst();
  toast(scene.litCount === 0 ? 'Make a Wish · 愿望已许下' : '许个愿吧，再吹灭蜡烛');
}

function updateStatus(hands, now) {
  if (now - lastStatusAt < 320 || booting) return;
  lastStatusAt = now;
  if (!tracker.running) return;
  if (hands.length) {
    setStatus(`识别中 · ${tracker.fps} fps`, 'online');
  } else {
    setStatus('请把手放进画面', '');
  }
}

function updateDebug(events) {
  const lines = events.debug.map(
    (d) =>
      `${d.side.padEnd(5)} pinch=${d.pinch.toFixed(2)}  scale=${d.scale.toFixed(2)}  ` +
      `face=${(d.facing ?? 0).toFixed(2)}  grow=${(d.grow ?? 1).toFixed(2)}  turn=${(
        d.turn ?? 0
      ).toFixed(2)}`
  );
  if (!lines.length) lines.push('no hand');
  lines.push(
    `fps=${tracker.fps}  w=${tracker.detectWidth}  lit=${scene.litCount}/${scene.candles.length}`
  );
  debugEl.textContent = lines.join('\n');
}

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min((now - lastTs) / 1000, 0.05);
  lastTs = now;

  const hands = tracker.detect(now);
  const events = gestures.update(hands, now);

  updateWordUI(events, now);
  const aim = handlePoint(events, now);
  if (events.blow) handleBlow();
  if (events.wish) handleWish();

  scene.setAim(aim);
  scene.update(dt, now / 1000);
  drawHands(handCanvas, hands, video, events);
  updateStatus(hands, now);
  if (!debugEl.hidden) updateDebug(events);
  scene.render();
}

resetBtn.addEventListener('click', () => {
  scene.resetCake();
  toast('蛋糕已重置，重新点蜡烛吧');
});

toggleBtn.addEventListener('click', async () => {
  if (!tracker.ready) return;
  if (tracker.running) {
    tracker.stop();
    toggleBtn.textContent = '开启 Camera';
    setStatus('摄像头已关闭', '');
    return;
  }
  toggleBtn.disabled = true;
  try {
    await tracker.start();
    toggleBtn.textContent = '关闭 Camera';
    setStatus('请把手放进画面', 'online');
  } catch (err) {
    console.error(err);
    setStatus('无法访问摄像头', 'error');
  } finally {
    toggleBtn.disabled = false;
  }
});

window.addEventListener('resize', () => {
  projector.fn = null;
});

if (new URLSearchParams(location.search).get('debug') === '1') {
  debugEl.hidden = false;
}

async function boot() {
  booting = true;
  try {
    setStatus('正在加载手势模型…');
    await tracker.init();
    setStatus('正在打开摄像头…');
    await tracker.start();
    toggleBtn.textContent = '关闭 Camera';
    toggleBtn.disabled = false;
    setStatus('请把手放进画面', 'online');
  } catch (err) {
    console.error(err);
    toggleBtn.disabled = false;
    toggleBtn.textContent = '开启 Camera';
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'NotFoundError');
    setStatus(denied ? '摄像头权限被拒绝' : '初始化失败，请检查模型文件', 'error');
  } finally {
    booting = false;
  }
}

requestAnimationFrame(tick);
boot();
