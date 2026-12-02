import { FilesetResolver, HandLandmarker } from '../vendor/tasks-vision/vision_bundle.js';

const LOCAL_WASM_PATH = new URL('../vendor/tasks-vision/wasm', import.meta.url).href;
const LOCAL_MODEL_PATH = new URL('../models/hand_landmarker.task', import.meta.url).href;

// 本机打开时用仓库里的离线资源；分享给外部设备时改走 CDN，
// 避免 17MB 的 wasm + 模型都从本机上行，首次加载会非常慢。
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0', '']);
const USE_LOCAL_ASSETS = LOCAL_HOSTS.has(location.hostname) || location.protocol === 'file:';

const WASM_PATH = USE_LOCAL_ASSETS
  ? LOCAL_WASM_PATH
  : 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_PATH = USE_LOCAL_ASSETS
  ? LOCAL_MODEL_PATH
  : 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** 关键点 EMA 平滑系数（越大越跟手，越小越稳） */
const EMA_ALPHA = 0.5;
/** 某只手消失超过这个时间后清空平滑缓存，避免再次出现时"拖影" */
const STATE_RESET_MS = 320;
/** 送进模型的画面宽度，640 足够识别且更省性能 */
const DETECT_WIDTH = 640;

export class HandTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.ready = false;
    this.fps = 0;

    this._smooth = { Left: null, Right: null };
    this._frame = document.createElement('canvas');
    this._frameCtx = this._frame.getContext('2d', { willReadFrequently: false });
    this._frames = 0;
    this._fpsAt = 0;
  }

  async init() {
    const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
    const base = {
      modelAssetPath: MODEL_PATH,
      delegate: 'GPU',
    };
    const options = {
      baseOptions: base,
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };

    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, options);
    } catch (err) {
      // 部分设备 GPU delegate 不可用，退回 CPU
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { ...base, delegate: 'CPU' },
      });
    }
    this.ready = true;
  }

  async start() {
    if (!this.ready) throw new Error('模型尚未加载完成');
    if (this.running) return;

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.running = true;
  }

  stop() {
    this.running = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
    this._smooth.Left = null;
    this._smooth.Right = null;
  }

  /**
   * 每帧调用：把镜像后的画面送进模型，返回滤波后的双手数据。
   * 镜像输入让 handedness 与用户看到的镜像画面一致。
   */
  detect(now) {
    if (!this.running || !this.ready) return [];
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh) return [];

    const fw = DETECT_WIDTH;
    const fh = Math.round((DETECT_WIDTH * vh) / vw);
    if (this._frame.width !== fw || this._frame.height !== fh) {
      this._frame.width = fw;
      this._frame.height = fh;
    }

    const ctx = this._frameCtx;
    ctx.save();
    ctx.translate(fw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, 0, 0, fw, fh);
    ctx.restore();

    let result;
    try {
      result = this.landmarker.detectForVideo(this._frame, now);
    } catch (err) {
      return [];
    }

    this._countFps(now);
    return this._smoothResult(result, now);
  }

  _countFps(now) {
    this._frames += 1;
    if (now - this._fpsAt > 500) {
      this.fps = Math.round((this._frames * 1000) / (now - this._fpsAt));
      this._frames = 0;
      this._fpsAt = now;
    }
  }

  _smoothResult(result, now) {
    const hands = [];
    const used = new Set();

    (result.landmarks || []).forEach((landmarks, index) => {
      const category = result.handedness?.[index]?.[0];
      // 镜面预览下 MediaPipe 的左右标签与用户实际的手相反，这里交换一次
      let side = category?.categoryName === 'Left' ? 'Right' : 'Left';
      // 极少数情况下两只手被标成同一侧：另一只手占用空槽位
      if (used.has(side)) side = side === 'Left' ? 'Right' : 'Left';
      used.add(side);

      const prev = this._smooth[side];
      const fresh = !prev || now - prev.updatedAt > STATE_RESET_MS;
      const points = new Array(21);

      for (let i = 0; i < 21; i += 1) {
        const p = landmarks[i];
        if (fresh || !prev) {
          points[i] = { x: p.x, y: p.y, z: p.z };
        } else {
          const q = prev.points[i];
          points[i] = {
            x: EMA_ALPHA * p.x + (1 - EMA_ALPHA) * q.x,
            y: EMA_ALPHA * p.y + (1 - EMA_ALPHA) * q.y,
            z: EMA_ALPHA * p.z + (1 - EMA_ALPHA) * q.z,
          };
        }
      }

      this._smooth[side] = { points, updatedAt: now };
      hands.push({
        side,
        score: category?.score ?? 0,
        landmarks: points,
      });
    });

    for (const side of ['Left', 'Right']) {
      const state = this._smooth[side];
      if (state && now - state.updatedAt > STATE_RESET_MS) {
        this._smooth[side] = null;
      }
    }

    return hands;
  }
}
