import * as THREE from '../vendor/three.module.js';

const CANDLE_RADIUS = 0.52;
const CANDLE_ANGLES = [90, 210, 330];
const CONFETTI_COUNT = 260;
const SPARK_COUNT = 200;
const SMOKE_COUNT = 30;

const PASTELS = [0xffb3c6, 0xffd9a0, 0xb8e6cf, 0xd8c8ff, 0xfff3e2, 0xffc2a8];

function makeRadialTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 5;
  ctx.shadowColor = 'rgba(255,235,190,0.9)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 16, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShadowTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(40,20,30,0.55)');
  g.addColorStop(0.55, 'rgba(40,20,30,0.22)');
  g.addColorStop(1, 'rgba(40,20,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 4 阶色阶，让 MeshToonMaterial 呈现漫画式的块面光影 */
function makeToonGradient() {
  const tex = new THREE.DataTexture(new Uint8Array([70, 135, 195, 255]), 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: 0x45303a,
  side: THREE.BackSide,
});

/** 反向壳描边：沿轮廓加一圈漫画黑边 */
function addOutline(mesh, scale = 1.03) {
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  outline.scale.setScalar(scale);
  mesh.add(outline);
  return mesh;
}

/** 挤出的爱心，用作蛋糕侧面的卡通糖片装饰 */
function makeHeartGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.32);
  shape.bezierCurveTo(0.02, 0.62, 0.5, 0.62, 0.5, 0.24);
  shape.bezierCurveTo(0.5, -0.04, 0.16, -0.16, 0, -0.42);
  shape.bezierCurveTo(-0.16, -0.16, -0.5, -0.04, -0.5, 0.24);
  shape.bezierCurveTo(-0.5, 0.62, -0.02, 0.62, 0, 0.32);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.025,
    bevelSegments: 2,
    curveSegments: 14,
  });
}


export class WishScene {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.camera.position.set(0, 0, 6);
    this.camera.lookAt(0, 0, 0);

    this.textures = {
      glow: makeRadialTexture(128),
      dot: makeRadialTexture(64),
      smoke: makeRadialTexture(128),
      ring: makeRingTexture(128),
      shadow: makeShadowTexture(256),
    };

    this.visibleHeight = 5.6;
    this.candles = [];
    this.smoke = [];
    this.sparks = null;
    this.confetti = null;

    this._buildLights();
    this._buildCake();
    this._buildAim();
    this._buildSparks();
    this._buildSmoke();
    this._buildConfetti();

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /* ---------------- 场景搭建 ---------------- */

  _buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xfff6ea, 0x584451, 0.95));

    const key = new THREE.DirectionalLight(0xfff0d8, 1.2);
    key.position.set(3.2, 5, 4);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xffd6e4, 0.5);
    fill.position.set(-4, 2.5, 3);
    this.scene.add(fill);
  }

  _buildCake() {
    const group = new THREE.Group();
    this.cakeGroup = group;
    this.scene.add(group);

    const gradient = makeToonGradient();
    const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap: gradient });
    const MAT = {
      plate: toon(0xfff7ec),
      plateRim: toon(0xffe2c4),
      sponge: toon(0xf7c68c),
      cream: toon(0xfffaf2),
      jam: toon(0xff6b80),
      frosting: toon(0xff8db0),
      frostingDark: toon(0xf8739a),
      candlePink: toon(0xff8fae),
      candleWhite: toon(0xfff7ee),
      cherry: toon(0xf43b52),
      stem: toon(0x4f7a37),
      wick: new THREE.MeshBasicMaterial({ color: 0x3a2a2e }),
    };
    const sprinkleMats = PASTELS.map(
      (color) => new THREE.MeshBasicMaterial({ color })
    );

    // 盘子
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.4, 0.12, 48), MAT.plate);
    plate.position.y = 0.06;
    addOutline(plate, 1.03);
    group.add(plate);

    const plateRim = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.055, 10, 48), MAT.plateRim);
    plateRim.rotation.x = -Math.PI / 2;
    plateRim.position.y = 0.115;
    group.add(plateRim);

    // 蛋糕主体（海绵层）
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 1.01, 0.54, 48), MAT.sponge);
    body.position.y = 0.42;
    addOutline(body, 1.026);
    group.add(body);

    // 中间奶油夹层 + 果酱条纹
    const filling = new THREE.Mesh(new THREE.CylinderGeometry(0.995, 0.995, 0.1, 48), MAT.cream);
    filling.position.y = 0.42;
    group.add(filling);

    const jam = new THREE.Mesh(new THREE.CylinderGeometry(1.014, 1.014, 0.032, 48), MAT.jam);
    jam.position.y = 0.42;
    group.add(jam);

    // 底部奶油裙边
    const skirt = new THREE.Mesh(new THREE.TorusGeometry(0.99, 0.065, 10, 48), MAT.cream);
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = 0.16;
    group.add(skirt);

    // 顶部粉色糖霜
    const frosting = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.01, 0.24, 48), MAT.frosting);
    frosting.position.y = 0.79;
    addOutline(frosting, 1.024);
    group.add(frosting);

    const frostingTop = new THREE.Mesh(new THREE.CylinderGeometry(0.99, 0.99, 0.04, 48), MAT.frosting);
    frostingTop.position.y = 0.925;
    group.add(frostingTop);

    // 顶部挤花边：小圆球排成一圈，比纯圆环更有手绘奶油感
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), MAT.cream);
      puff.position.set(Math.cos(a) * 0.97, 0.94, Math.sin(a) * 0.97);
      puff.scale.y = 0.85;
      group.add(puff);
    }

    // 奶油滴落
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      const drip = new THREE.Mesh(
        new THREE.SphereGeometry(0.05 + (i % 3) * 0.012, 12, 12),
        MAT.cream
      );
      drip.position.set(Math.cos(a) * 1.03, 0.66 - (i % 2) * 0.03, Math.sin(a) * 1.03);
      drip.scale.y = 1.55;
      group.add(drip);
    }

    // 顶部奶油小花
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const rosette = new THREE.Group();
      rosette.position.set(Math.cos(a) * 0.78, 0.95, Math.sin(a) * 0.78);
      [0.075, 0.056, 0.036].forEach((size, k) => {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 12), MAT.cream);
        puff.position.set(Math.sin(k * 1.8) * 0.012, k * 0.052, Math.cos(k * 1.8) * 0.012);
        rosette.add(puff);
      });
      group.add(rosette);
    }

    // 彩色糖针
    const sprinkleGeo = new THREE.BoxGeometry(0.1, 0.024, 0.032);
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2 + 0.15;
      const r = 0.34 + (i % 4) * 0.15;
      const sprinkle = new THREE.Mesh(sprinkleGeo, sprinkleMats[i % sprinkleMats.length]);
      sprinkle.position.set(Math.cos(a) * r, 0.952, Math.sin(a) * r);
      sprinkle.rotation.set((i % 5) * 0.06, (i * 0.9) % Math.PI, (i % 7) * 0.05);
      group.add(sprinkle);
    }

    // 侧面糖片爱心
    const heartGeo = makeHeartGeometry();
    const heartMats = [toon(0xff7fa6), toon(0xfff4ea), toon(0xffcf6b)];
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + 0.35;
      const heart = new THREE.Mesh(heartGeo, heartMats[i % heartMats.length]);
      heart.position.set(Math.cos(a) * 0.985, 0.45, Math.sin(a) * 0.985);
      heart.rotation.y = Math.PI / 2 - a;
      heart.scale.setScalar(0.3);
      addOutline(heart, 1.07);
      group.add(heart);
    }

    // 樱桃
    const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 20), MAT.cherry);
    cherry.position.set(0, 1.045, 0);
    addOutline(cherry, 1.08);
    group.add(cherry);

    const shine = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    shine.position.set(-0.04, 1.09, 0.085);
    group.add(shine);

    const stem = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.013, 6, 14, Math.PI * 0.9), MAT.stem);
    stem.position.set(0.02, 1.155, 0);
    stem.rotation.z = -0.4;
    group.add(stem);

    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 10), MAT.stem);
    leaf.scale.set(1.55, 0.42, 0.8);
    leaf.position.set(0.115, 1.165, 0);
    leaf.rotation.z = -0.55;
    group.add(leaf);

    // 软阴影
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.4),
      new THREE.MeshBasicMaterial({
        map: this.textures.shadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.005;
    group.add(shadow);

    // 蜡烛：条纹柱身 + 漫画轮廓 + 圆润火苗
    const flameGeo = new THREE.SphereGeometry(0.062, 14, 14);
    flameGeo.scale(1, 1.7, 1);
    flameGeo.translate(0, 0.105, 0);
    const coreGeo = new THREE.SphereGeometry(0.032, 12, 12);
    coreGeo.scale(1, 1.6, 1);
    coreGeo.translate(0, 0.05, 0);
    const segGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.115, 14);

    CANDLE_ANGLES.forEach((deg, index) => {
      const a = (deg * Math.PI) / 180;
      const g = new THREE.Group();
      g.position.set(Math.cos(a) * CANDLE_RADIUS, 0, Math.sin(a) * CANDLE_RADIUS);
      group.add(g);

      // 整根蜡烛的描边
      const silhouette = new THREE.Mesh(
        new THREE.CylinderGeometry(0.053, 0.053, 0.49, 14),
        OUTLINE_MAT
      );
      silhouette.position.y = 1.163;
      g.add(silhouette);

      for (let k = 0; k < 4; k += 1) {
        const seg = new THREE.Mesh(segGeo, k % 2 ? MAT.candleWhite : MAT.candlePink);
        seg.position.y = 0.99 + k * 0.115;
        g.add(seg);
      }

      const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.05, 6), MAT.wick);
      wick.position.y = 1.418;
      g.add(wick);

      const flame = new THREE.Mesh(
        flameGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffa23f,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
        })
      );
      flame.position.y = 1.43;
      flame.visible = false;
      g.add(flame);

      const core = new THREE.Mesh(
        coreGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfff4c6,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
        })
      );
      core.position.y = 1.43;
      core.visible = false;
      g.add(core);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.textures.glow,
          color: 0xffa14d,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          opacity: 0,
        })
      );
      glow.position.y = 1.54;
      glow.scale.setScalar(0.85);
      g.add(glow);

      const light = new THREE.PointLight(0xffa45c, 0, 4.5, 2);
      light.position.y = 1.52;
      g.add(light);

      this.candles.push({
        index,
        group: g,
        flame,
        core,
        glow,
        light,
        lit: false,
        t: 0,
        seed: index * 2.37 + 1.1,
        cooldownUntil: 0,
      });
    });
  }

  _buildAim() {
    this.aim = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.ring,
        color: 0xffdfae,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.85,
      })
    );
    this.aim.scale.setScalar(0.42);
    this.aim.visible = false;
    this.scene.add(this.aim);
    this._aimIndex = null;
  }

  _buildSparks() {
    const positions = new Float32Array(SPARK_COUNT * 3).fill(-999);
    const colors = new Float32Array(SPARK_COUNT * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.055,
      map: this.textures.dot,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.scene.add(points);

    this.sparks = {
      points,
      positions,
      colors,
      life: new Float32Array(SPARK_COUNT),
      maxLife: new Float32Array(SPARK_COUNT),
      vel: Array.from({ length: SPARK_COUNT }, () => new THREE.Vector3()),
      cursor: 0,
    };
  }

  _buildSmoke() {
    for (let i = 0; i < SMOKE_COUNT; i += 1) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.textures.smoke,
          color: 0xd8cfc9,
          transparent: true,
          depthWrite: false,
          opacity: 0,
        })
      );
      sprite.visible = false;
      this.scene.add(sprite);
      this.smoke.push({
        sprite,
        life: 0,
        maxLife: 1,
        vel: new THREE.Vector3(),
        cursor: i,
      });
    }
    this._smokeCursor = 0;
  }

  _buildConfetti() {
    const geo = new THREE.PlaneGeometry(0.075, 0.11);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, CONFETTI_COUNT);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < CONFETTI_COUNT; i += 1) mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(0, new THREE.Color(0xffffff));
    mesh.instanceColor.needsUpdate = true;

    this.scene.add(mesh);

    this.confetti = {
      mesh,
      dummy,
      particles: Array.from({ length: CONFETTI_COUNT }, () => ({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        spin: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
      })),
    };
  }

  /* ---------------- 对外 API ---------------- */

  lightCandle(index, now = performance.now()) {
    const candle = this.candles[index];
    if (!candle || candle.lit || now < candle.cooldownUntil) return false;
    candle.lit = true;
    candle.cooldownUntil = now + 1000;
    this._spawnSparks(candle);
    return true;
  }

  blowCandles(now = performance.now()) {
    let count = 0;
    for (const candle of this.candles) {
      if (!candle.lit) continue;
      candle.lit = false;
      candle.cooldownUntil = now + 600;
      this._spawnSmoke(candle);
      count += 1;
    }
    return count;
  }

  resetCake() {
    for (const candle of this.candles) {
      candle.lit = false;
      candle.cooldownUntil = 0;
      candle.t = 0;
    }
  }

  wishBurst() {
    const origin = new THREE.Vector3();
    this.cakeGroup.updateMatrixWorld(true);
    this.cakeGroup.localToWorld(origin.set(0, 1.1, 0.1));

    const { particles, mesh } = this.confetti;
    const color = new THREE.Color();
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      p.pos.set(
        origin.x + (Math.random() - 0.5) * 0.5,
        origin.y + Math.random() * 0.15,
        origin.z + (Math.random() - 0.5) * 0.3
      );
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.4 + Math.random() * 2.6;
      p.vel.set(Math.cos(angle) * speed * 0.55, 2.2 + Math.random() * 2.4, Math.sin(angle) * speed * 0.4);
      p.rot.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      p.spin.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9
      );
      p.maxLife = 2.2 + Math.random() * 0.9;
      p.life = p.maxLife;
      color.setHex(PASTELS[Math.floor(Math.random() * PASTELS.length)]);
      mesh.setColorAt(i, color);
    }
    mesh.instanceColor.needsUpdate = true;
  }

  setAim(index) {
    this._aimIndex = index;
    if (index === null || index === undefined) {
      this.aim.visible = false;
      return;
    }
    const candle = this.candles[index];
    if (!candle) {
      this.aim.visible = false;
      return;
    }
    this.cakeGroup.updateMatrixWorld(true);
    const v = new THREE.Vector3(0, 1.55, 0);
    candle.group.localToWorld(v);
    this.aim.position.copy(v);
    this.aim.visible = true;
  }

  getCandleScreenPositions() {
    this.cakeGroup.updateMatrixWorld(true);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const v = new THREE.Vector3();
    const out = [];
    for (const candle of this.candles) {
      candle.group.localToWorld(v.set(0, 1.53, 0));
      v.project(this.camera);
      out.push({ x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H });
    }
    return out;
  }

  get litCount() {
    return this.candles.filter((c) => c.lit).length;
  }

  /* ---------------- 运行时 ---------------- */

  resize() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / Math.max(H, 1);
    this.camera.updateProjectionMatrix();

    const vh = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.position.z;
    this.visibleHeight = vh;
    // 竖屏时按可用宽度限制蛋糕尺寸，避免左右被裁切
    const fitWidth = (vh * this.camera.aspect * 0.52) / 3.0;
    const s = Math.min(vh / 5.6, 1, fitWidth) * 0.72;
    this.cakeGroup.scale.setScalar(s);
    // 让蛋糕底部留在底部操作区之上，避免遮挡提示文字与按钮
    this.cakeGroup.position.set(0, -vh / 2 + 1.04, 0);
  }

  update(dt, time) {
    for (const candle of this.candles) {
      const target = candle.lit ? 1 : 0;
      candle.t += (target - candle.t) * Math.min(1, dt * 9);
      const t = candle.t;
      const flicker =
        0.86 + 0.13 * Math.sin(time * 11 + candle.seed * 7) + 0.04 * Math.sin(time * 23 + candle.seed);

      candle.flame.visible = t > 0.03;
      candle.core.visible = t > 0.03;
      if (t > 0.03) {
        candle.flame.scale.set(0.85 + 0.12 * flicker, t * (0.9 + 0.2 * flicker), 0.85 + 0.12 * flicker);
        candle.core.scale.set(0.8, t * (0.9 + 0.18 * flicker), 0.8);
        const sway = Math.sin(time * 5.2 + candle.seed) * 0.01;
        candle.flame.position.x = sway;
        candle.core.position.x = sway;
      }
      candle.glow.material.opacity = t * (0.5 + 0.28 * flicker);
      candle.glow.scale.setScalar((0.7 + 0.14 * flicker) * (0.55 + 0.45 * t));
      candle.light.intensity = t * (1.5 * flicker + 0.9);
    }

    if (this.aim.visible) {
      const pulse = 1 + Math.sin(time * 6) * 0.08;
      this.aim.scale.setScalar(0.42 * pulse);
      this.aim.material.opacity = 0.7 + Math.sin(time * 6) * 0.15;
    }

    this._updateSparks(dt);
    this._updateSmoke(dt);
    this._updateConfetti(dt);
  }

  _spawnSparks(candle) {
    const { positions, colors, life, maxLife, vel } = this.sparks;
    const origin = new THREE.Vector3(0, 1.5, 0);
    this.cakeGroup.updateMatrixWorld(true);
    candle.group.localToWorld(origin);

    for (let n = 0; n < 22; n += 1) {
      const i = this.sparks.cursor;
      this.sparks.cursor = (this.sparks.cursor + 1) % SPARK_COUNT;
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y;
      positions[i * 3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2;
      const r = 0.5 + Math.random() * 1.1;
      vel[i].set(Math.cos(a) * r, 0.7 + Math.random() * 1.4, Math.sin(a) * r);
      life[i] = 0.55 + Math.random() * 0.5;
      maxLife[i] = life[i];
      colors[i * 3] = 1;
      colors[i * 3 + 1] = 0.85;
      colors[i * 3 + 2] = 0.55;
    }
    this.sparks.points.geometry.attributes.position.needsUpdate = true;
    this.sparks.points.geometry.attributes.color.needsUpdate = true;
  }

  _updateSparks(dt) {
    const { positions, colors, life, maxLife, vel, points } = this.sparks;
    let dirty = false;
    for (let i = 0; i < SPARK_COUNT; i += 1) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        positions[i * 3 + 1] = -999;
        dirty = true;
        continue;
      }
      positions[i * 3] += vel[i].x * dt;
      positions[i * 3 + 1] += vel[i].y * dt;
      positions[i * 3 + 2] += vel[i].z * dt;
      vel[i].y -= 1.2 * dt;
      const fade = Math.max(life[i] / maxLife[i], 0);
      colors[i * 3] = fade;
      colors[i * 3 + 1] = 0.85 * fade;
      colors[i * 3 + 2] = 0.55 * fade;
      dirty = true;
    }
    if (dirty) {
      points.geometry.attributes.position.needsUpdate = true;
      points.geometry.attributes.color.needsUpdate = true;
    }
  }

  _spawnSmoke(candle) {
    const origin = new THREE.Vector3(0, 1.5, 0);
    this.cakeGroup.updateMatrixWorld(true);
    candle.group.localToWorld(origin);

    for (let n = 0; n < 7; n += 1) {
      const p = this.smoke[this._smokeCursor];
      this._smokeCursor = (this._smokeCursor + 1) % SMOKE_COUNT;
      p.sprite.position.set(
        origin.x + (Math.random() - 0.5) * 0.06,
        origin.y + Math.random() * 0.08,
        origin.z + (Math.random() - 0.5) * 0.06
      );
      p.sprite.visible = true;
      p.sprite.scale.setScalar(0.12 + Math.random() * 0.08);
      p.sprite.material.opacity = 0.5;
      p.maxLife = 1.1 + Math.random() * 0.7;
      p.life = p.maxLife;
      p.vel.set((Math.random() - 0.5) * 0.12, 0.32 + Math.random() * 0.22, (Math.random() - 0.5) * 0.08);
    }
  }

  _updateSmoke(dt) {
    for (const p of this.smoke) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      const k = p.life / p.maxLife;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar((1 - k) * 0.5 + 0.12);
      p.sprite.material.opacity = 0.45 * k;
    }
  }

  _updateConfetti(dt) {
    const { particles, mesh, dummy } = this.confetti;
    let dirty = false;
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        dirty = true;
        continue;
      }
      p.vel.y -= 3.4 * dt;
      p.vel.multiplyScalar(1 - 0.6 * dt);
      p.pos.addScaledVector(p.vel, dt);
      p.rot.x += p.spin.x * dt;
      p.rot.y += p.spin.y * dt;
      p.rot.z += p.spin.z * dt;

      const k = Math.min(1, p.life / 0.6);
      dummy.position.copy(p.pos);
      dummy.rotation.copy(p.rot);
      dummy.scale.setScalar(k);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      dirty = true;
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
