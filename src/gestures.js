/**
 * 手势 → 文字 / 动作 引擎。
 * 所有判定都带 EMA（在 HandTracker 里）+ 进入/退出双阈值 + 保持时间 + 冷却，
 * 避免摄像头抖动造成误触。
 */

export const WORD_MAP = {
  Left: { index: 'I', middle: 'love 🩷', ring: 'you', pinky: 'so much' },
  Right: { index: 'Happy', middle: 'Birthday', ring: 'to', pinky: 'you' },
};

const TIPS = { index: 8, middle: 12, ring: 16, pinky: 20 };
const PIPS = { index: 6, middle: 10, ring: 14, pinky: 18 };
const FINGERS = ['index', 'middle', 'ring', 'pinky'];

export const GESTURE_CONFIG = {
  pinchEnter: 0.45,
  pinchExit: 0.7,
  pinchDwell: 120,
  // 最佳手指必须明显比第二近的手指更近，避免两指糊在一起时认错
  pinchMargin: 0.05,
  // 两指尖几乎贴上（<0.28）属于刻意捏紧，即使姿势像指向也优先认定为捏合
  pinchStrong: 0.28,
  // 已激活捏合后，另一根手指比当前手指近这么多就允许切换（如 happy -> birthday）
  pinchSwitchMargin: 0.08,

  pointDwell: 220,
  pointCooldown: 1000,

  pushDwell: 100,
  pushCooldown: 1500,
  pushScaleGain: 1.14,
  pushWindow: 280,
  pushFacing: 0.5,

  circleCooldown: 2600,
  circleMinTurn: 1.75 * Math.PI,
  circleWindow: 1400,
  circleMinRadius: 0.06,
  // 手掌轨迹的横向/纵向跨度，抖动达不到这个范围
  circleMinSpan: 0.16,
};

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// 带 z 的指尖距离：捏合时两指前后基本齐平，能减少侧向重叠造成的误判
const dist3n = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.7);

class HandState {
  constructor(side) {
    this.side = side;
    this.lastSeen = 0;

    this.pinch = null;
    this.pinchCandidate = null;
    this.pinchSince = 0;

    this.pointSince = 0;
    this.pointStable = false;

    this.pushSince = 0;
    this.pushReady = false;
    this.pushCooldownUntil = 0;
    this.scaleSamples = [];

    this.circlePoints = [];
    this.circleCooldownUntil = 0;

    this.debug = { pinch: 9, scale: 0, turn: 0 };
  }
}

export class GestureEngine {
  constructor() {
    this.states = {
      Left: new HandState('Left'),
      Right: new HandState('Right'),
    };
  }

  /**
   * @param {Array} hands HandTracker 输出的双手（含 EMA 后的 21 点）
   * @param {number} now performance.now()
   */
  update(hands, now) {
    const events = { words: [], points: [], blow: false, wish: false, debug: [] };
    const seen = new Set();

    for (const hand of hands) {
      const side = hand.side === 'Left' ? 'Left' : 'Right';
      seen.add(side);
      const state = this.states[side];
      state.lastSeen = now;

      const lm = hand.landmarks;
      const scale = Math.max(dist2(lm[0], lm[9]), 1e-5);

      this._updatePinch(state, lm, scale, now, events);
      this._updatePoint(state, lm, now, events);
      this._updatePush(state, lm, scale, now, events);
      this._updateCircle(state, lm, now, events);

      events.debug.push({ side, ...state.debug });
    }

    // 手离开画面后复位，防止"残留手势"
    for (const side of ['Left', 'Right']) {
      const state = this.states[side];
      if (!seen.has(side) && now - state.lastSeen > 250) {
        state.pinch = null;
        state.pinchCandidate = null;
        state.pointStable = false;
        state.pushReady = false;
        state.scaleSamples = [];
        state.circlePoints = [];
      }
    }

    return events;
  }

  _updatePinch(state, lm, scale, now, events) {
    const thumb = lm[4];

    const ratios = {};
    let bestFinger = null;
    let bestRatio = Infinity;
    let secondRatio = Infinity;
    for (const finger of FINGERS) {
      const ratio = dist3n(thumb, lm[TIPS[finger]]) / scale;
      ratios[finger] = ratio;
      if (ratio < bestRatio) {
        secondRatio = bestRatio;
        bestRatio = ratio;
        bestFinger = finger;
      } else if (ratio < secondRatio) {
        secondRatio = ratio;
      }
    }
    state.debug.pinch = bestRatio;
    const unambiguous = secondRatio - bestRatio > GESTURE_CONFIG.pinchMargin;

    // 指向姿势（食指伸直、其余三指收拢）下，收拢的手指天然贴着拇指，
    // 不能把这种姿势误判成捏合，否则指向蜡烛时会不断冒出文字。
    const pointingPosture =
      extRatio(lm, 0, 8, 6) > 1.16 &&
      extRatio(lm, 0, 12, 10) < 1.1 &&
      extRatio(lm, 0, 16, 14) < 1.1 &&
      extRatio(lm, 0, 20, 18) < 1.1;

    // 指向姿势只抑制"贴得松"的收拢手指（拇指自然搭在上面）；
    // 刻意捏紧时不抑制，否则食指伸直的捏中指（birthday）会被误屏蔽。
    const blockedByPointing = (finger, ratio) =>
      pointingPosture && finger !== 'index' && ratio >= GESTURE_CONFIG.pinchStrong;

    if (state.pinch) {
      const activeRatio = ratios[state.pinch];
      // 松开（超过退出阈值）或变成松搭着的指向姿势时取消（迟滞）
      if (
        activeRatio > GESTURE_CONFIG.pinchExit ||
        blockedByPointing(state.pinch, activeRatio)
      ) {
        state.pinch = null;
        state.pinchCandidate = null;
        state.pinchSince = 0;
      } else if (
        bestFinger !== state.pinch &&
        bestRatio < GESTURE_CONFIG.pinchEnter &&
        activeRatio - bestRatio > GESTURE_CONFIG.pinchSwitchMargin &&
        unambiguous &&
        !blockedByPointing(bestFinger, bestRatio)
      ) {
        // 当前手指没完全松开，但另一根手指明显捏得更紧：保持一段时间后直接切换
        if (state.pinchCandidate === bestFinger) {
          if (now - state.pinchSince >= GESTURE_CONFIG.pinchDwell) {
            state.pinch = bestFinger;
            state.pinchCandidate = null;
            state.pinchSince = 0;
          }
        } else {
          state.pinchCandidate = bestFinger;
          state.pinchSince = now;
        }
      } else {
        state.pinchCandidate = null;
        state.pinchSince = 0;
      }
    } else if (
      bestRatio < GESTURE_CONFIG.pinchEnter &&
      unambiguous &&
      !blockedByPointing(bestFinger, bestRatio)
    ) {
      if (state.pinchCandidate === bestFinger) {
        if (now - state.pinchSince >= GESTURE_CONFIG.pinchDwell) {
          state.pinch = bestFinger;
        }
      } else {
        state.pinchCandidate = bestFinger;
        state.pinchSince = now;
      }
    } else {
      state.pinchCandidate = null;
      state.pinchSince = 0;
    }

    if (state.pinch) {
      events.words.push({
        side: state.side,
        finger: state.pinch,
        word: WORD_MAP[state.side][state.pinch],
      });
      // 捏合期间不参与指向判定
      state.pointStable = false;
      state.pointSince = 0;
    }
  }

  _updatePoint(state, lm, now, events) {
    if (state.pinch) return;

    const wrist = lm[0];
    const ext = (tip, pip) => dist2(wrist, lm[tip]) / Math.max(dist2(wrist, lm[pip]), 1e-5);

    const indexExtended = ext(8, 6) > 1.16;
    const othersFolded = ext(12, 10) < 1.1 && ext(16, 14) < 1.1 && ext(20, 18) < 1.1;

    if (indexExtended && othersFolded) {
      if (!state.pointStable) {
        if (!state.pointSince) state.pointSince = now;
        if (now - state.pointSince >= GESTURE_CONFIG.pointDwell) {
          state.pointStable = true;
        }
      }
      if (state.pointStable) {
        events.points.push({ side: state.side, x: lm[8].x, y: lm[8].y });
      }
    } else {
      state.pointStable = false;
      state.pointSince = 0;
    }
  }

  _updatePush(state, lm, scale, now, events) {
    state.scaleSamples.push({ t: now, v: scale });
    while (state.scaleSamples.length && now - state.scaleSamples[0].t > GESTURE_CONFIG.pushWindow) {
      state.scaleSamples.shift();
    }

    const palmOpen =
      extRatio(lm, 0, 8, 6) > 1.15 &&
      extRatio(lm, 0, 12, 10) > 1.15 &&
      extRatio(lm, 0, 16, 14) > 1.15 &&
      extRatio(lm, 0, 20, 18) > 1.15 &&
      dist2(lm[4], lm[17]) / scale > 0.95;

    // 用 3D 手掌法线的 z 分量判断掌心是否朝向镜头
    const v1 = sub3(lm[5], lm[0]);
    const v2 = sub3(lm[17], lm[0]);
    const n = cross3(v1, v2);
    const len = Math.hypot(n.x, n.y, n.z) || 1e-5;
    const facing = Math.abs(n.z) / len;

    const first = state.scaleSamples[0];
    const growing = first ? scale / Math.max(first.v, 1e-5) : 1;
    const pushing = palmOpen && facing > GESTURE_CONFIG.pushFacing && growing > GESTURE_CONFIG.pushScaleGain;

    state.debug.scale = scale;
    state.debug.facing = facing;
    state.debug.grow = growing;

    if (pushing) {
      if (!state.pushSince) state.pushSince = now;
      if (
        !state.pushReady &&
        now - state.pushSince >= GESTURE_CONFIG.pushDwell &&
        now > state.pushCooldownUntil
      ) {
        state.pushReady = true;
        state.pushCooldownUntil = now + GESTURE_CONFIG.pushCooldown;
        events.blow = true;
      }
    } else {
      state.pushSince = 0;
      if (state.pushReady && now > state.pushCooldownUntil - GESTURE_CONFIG.pushCooldown + 250) {
        state.pushReady = false;
      }
    }
  }

  _updateCircle(state, lm, now, events) {
    // 捏合/指向时手掌会跟着小幅晃动，不参与画圈判定，避免误触许愿
    if (state.pinch || state.pointStable) {
      state.circlePoints = [];
      state.debug.turn = 0;
      return;
    }

    const palm = {
      x: (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5,
      y: (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5,
    };
    state.circlePoints.push({ x: palm.x, y: palm.y, t: now });
    while (state.circlePoints.length && now - state.circlePoints[0].t > GESTURE_CONFIG.circleWindow) {
      state.circlePoints.shift();
    }

    if (state.circlePoints.length < 14 || now < state.circleCooldownUntil) {
      state.debug.turn = 0;
      return;
    }

    const pts = state.circlePoints;
    let cx = 0;
    let cy = 0;
    for (const p of pts) {
      cx += p.x;
      cy += p.y;
    }
    cx /= pts.length;
    cy /= pts.length;

    let turn = 0;
    let radius = 0;
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
      radius = Math.max(radius, Math.hypot(p.x - cx, p.y - cy));
      if (i === 0) continue;
      const prev = pts[i - 1];
      // 屏幕 y 轴向下，取负后逆时针为正
      const a0 = Math.atan2(-(prev.y - cy), prev.x - cx);
      const a1 = Math.atan2(-(p.y - cy), p.x - cx);
      let d = a1 - a0;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      turn += d;
    }
    state.debug.turn = turn;

    // 真正的画圈：范围够大 + 轨迹能闭合，排除手抖累积出的假转角
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const closed = Math.hypot(last.x - first.x, last.y - first.y) < Math.max(radius * 1.2, 0.06);

    if (
      turn > GESTURE_CONFIG.circleMinTurn &&
      radius > GESTURE_CONFIG.circleMinRadius &&
      spanX > GESTURE_CONFIG.circleMinSpan &&
      spanY > GESTURE_CONFIG.circleMinSpan &&
      closed
    ) {
      state.circlePoints = [];
      state.circleCooldownUntil = now + GESTURE_CONFIG.circleCooldown;
      events.wish = true;
    }
  }
}

function extRatio(lm, wristIdx, tipIdx, pipIdx) {
  return dist2(lm[wristIdx], lm[tipIdx]) / Math.max(dist2(lm[wristIdx], lm[pipIdx]), 1e-5);
}

function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
