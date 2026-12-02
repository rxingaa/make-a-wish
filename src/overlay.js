const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const FINGERTIPS = new Set([4, 8, 12, 16, 20]);
const SIDE_COLOR = {
  Left: '255, 168, 196',
  Right: '255, 216, 150',
};

/**
 * 在透明 2D 画布上画 21 点骨骼，坐标与镜像后的摄像头画面 / object-fit: cover 对齐。
 */
export function drawHands(canvas, hands, video, state) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const bw = Math.round(W * dpr);
  const bh = Math.round(H * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!hands.length || !vw || !vh) return;

  const scale = Math.max(W / vw, H / vh);
  const ox = (W - vw * scale) / 2;
  const oy = (H - vh * scale) / 2;
  const toPx = (p) => ({ x: ox + p.x * vw * scale, y: oy + p.y * vh * scale });

  const pointedSides = new Set((state?.points || []).map((p) => p.side));
  const pinched = new Set((state?.words || []).map((w) => `${w.side}:${w.finger}`));

  for (const hand of hands) {
    const color = SIDE_COLOR[hand.side] || SIDE_COLOR.Right;
    const pts = hand.landmarks.map(toPx);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 骨骼连线
    ctx.strokeStyle = `rgba(${color}, 0.9)`;
    ctx.lineWidth = 2;
    ctx.shadowColor = `rgba(${color}, 0.85)`;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 关节
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    for (let i = 0; i < 21; i += 1) {
      if (FINGERTIPS.has(i)) continue;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 指尖
    for (const i of FINGERTIPS) {
      const isThumb = i === 4;
      const fingerName = ['index', 'middle', 'ring', 'pinky'][[8, 12, 16, 20].indexOf(i)];
      const active = !isThumb && pinched.has(`${hand.side}:${fingerName}`);
      ctx.fillStyle = active ? '#fff3c4' : `rgba(${color}, 0.95)`;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, active ? 7 : 4.6, 0, Math.PI * 2);
      ctx.fill();
      if (active) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 指向时的瞄准圈
    if (pointedSides.has(hand.side)) {
      const tip = pts[8];
      ctx.strokeStyle = 'rgba(255, 240, 200, 0.95)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 245, 214, 0.95)';
      ctx.fill();
    }

    // 手别标签
    const wrist = pts[0];
    ctx.font =
      '600 10px -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.textAlign = 'center';
    ctx.fillText(hand.side === 'Left' ? 'LEFT' : 'RIGHT', wrist.x, wrist.y + 24);
  }
}

/** 把归一化的手部坐标映射成屏幕像素，供 3D 蜡烛命中测试使用。 */
export function createProjector(video) {
  return (nx, ny) => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.max(W / vw, H / vh);
    const ox = (W - vw * scale) / 2;
    const oy = (H - vh * scale) / 2;
    return { x: ox + nx * vw * scale, y: oy + ny * vh * scale };
  };
}
