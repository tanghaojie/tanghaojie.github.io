import * as THREE from 'three';

// Deterministic pseudo-random & 2D value noise for realistic terrain/clouds/facades
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function noise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm2D(x: number, y: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2D(x * freq, y * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

/**
 * Jinjiang / Funan River centerline X coordinate in normalized map space [-1, 1]
 * Flows NW -> downtown -> SE through Chengdu
 */
export function getJinjiangRiverX(nz: number): number {
  return (
    0.04 +
    nz * 0.28 +
    Math.sin(nz * 4.2 + 0.5) * 0.085 +
    Math.cos(nz * 8.5) * 0.024
  );
}

/**
 * Authentic Chengdu Basin DEM elevation in world units for normalized coords nx, nz in [-1, 1]
 * - Central Chengdu Plain: flat urban basin
 * - Jinjiang River channel: softly carved
 * - East (nx > 0.45): Longquan Mountain Range (龙泉山脉)
 * - West (nx < -0.48): Western Sichuan / Longmen Foothills (西岭雪山/龙门山余脉)
 */
export function getChengduElevation(nx: number, nz: number): number {
  const riverX = getJinjiangRiverX(nz);
  const distRiver = Math.abs(nx - riverX);
  const riverCarve = distRiver < 0.055 ? -1.4 * Math.cos((distRiver / 0.055) * (Math.PI / 2)) : 0;

  // East Longquan Mountain ridge
  const eastFactor = Math.max(0, (nx - 0.44) / 0.56);
  const eastMountain =
    eastFactor > 0
      ? Math.pow(eastFactor, 1.75) * (16 + fbm2D(nx * 5.5 + 3.1, nz * 5.5 + 1.7, 4) * 18)
      : 0;

  // West Longmen foothills
  const westFactor = Math.max(0, (-nx - 0.48) / 0.52);
  const westMountain =
    westFactor > 0
      ? Math.pow(westFactor, 1.65) * (20 + fbm2D(nx * 4.8 + 9.2, nz * 4.8 + 4.4, 4) * 24)
      : 0;

  // Subtle North/South rolling plain undulation outside downtown core
  const rDist = Math.hypot(nx, nz);
  const outerUndulation =
    rDist > 0.42 ? (rDist - 0.42) * fbm2D(nx * 6 + 2, nz * 6 + 5, 3) * 3.5 : 0;

  return riverCarve + eastMountain + westMountain + outerUndulation;
}

export function createSoftGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCloudPuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const blobs = [
    [128, 128, 92, 0.36],
    [92, 118, 68, 0.28],
    [164, 122, 72, 0.28],
    [120, 96, 62, 0.24],
    [138, 152, 64, 0.24],
  ];
  blobs.forEach(([bx, by, br, ba]) => {
    const g = ctx.createRadialGradient(bx, by, 4, bx, by, br);
    g.addColorStop(0, `rgba(235, 245, 255, ${ba})`);
    g.addColorStop(0.55, `rgba(195, 218, 242, ${ba * 0.45})`);
    g.addColorStop(1, 'rgba(180, 210, 240, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Realistic Chengdu 2D Satellite & Vector Cartography Base Texture (1024x1024)
 */
export function createChengduMapTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  // Pixel-level realistic satellite landcover & elevation shading
  for (let py = 0; py < size; py++) {
    const nz = (py / size) * 2 - 1;
    for (let px = 0; px < size; px++) {
      const nx = (px / size) * 2 - 1;
      const r = Math.hypot(nx, nz);
      const elev = getChengduElevation(nx, nz);
      const n1 = fbm2D(nx * 14 + 5.2, nz * 14 + 2.8, 3);
      const n2 = fbm2D(nx * 36 + 1.1, nz * 36 + 7.4, 2);

      // Base Chengdu fertile plain (deep twilight urban green/slate)
      let cr = 24 + n1 * 18;
      let cg = 42 + n1 * 26;
      let cb = 36 + n1 * 16;

      // Urban built-up core (concentric metropolitan fabric)
      const urbanWeight = Math.max(0, Math.min(1, 1.15 - r * 1.65 + (n1 - 0.5) * 0.25));
      if (urbanWeight > 0) {
        const ur = 36 + n2 * 24;
        const ug = 43 + n2 * 22;
        const ub = 55 + n2 * 24;
        cr = cr * (1 - urbanWeight) + ur * urbanWeight;
        cg = cg * (1 - urbanWeight) + ug * urbanWeight;
        cb = cb * (1 - urbanWeight) + ub * urbanWeight;
      }

      // Park City greenbelts (天府绿道 ring around r ~ 0.42)
      const greenBelt = Math.exp(-Math.pow((r - 0.43) / 0.045, 2));
      cr = cr * (1 - greenBelt * 0.55) + 22 * greenBelt * 0.55;
      cg = cg * (1 - greenBelt * 0.55) + 64 * greenBelt * 0.55;
      cb = cb * (1 - greenBelt * 0.55) + 42 * greenBelt * 0.55;

      // Mountain ranges (Longquan east, Longmen west with high-elevation snow dust)
      if (elev > 1.2) {
        const m = Math.min(1, elev / 22);
        const shade = 0.72 + fbm2D(nx * 24, nz * 24, 3) * 0.55;
        let mr = (28 + m * 38) * shade;
        let mg = (52 + m * 30) * shade;
        let mb = (42 + m * 36) * shade;
        // High western alpine ridges get subtle snow-cap tint
        if (nx < -0.65 && elev > 14) {
          const snow = Math.min(0.8, (elev - 14) / 14);
          mr = mr * (1 - snow) + 180 * snow;
          mg = mg * (1 - snow) + 196 * snow;
          mb = mb * (1 - snow) + 214 * snow;
        }
        cr = cr * (1 - m * 0.85) + mr * m * 0.85;
        cg = cg * (1 - m * 0.85) + mg * m * 0.85;
        cb = cb * (1 - m * 0.85) + mb * m * 0.85;
      }

      // Jinjiang River channel
      const riverX = getJinjiangRiverX(nz);
      const distRiv = Math.abs(nx - riverX);
      if (distRiv < 0.028) {
        const wFactor = Math.max(0, 1 - distRiv / 0.028);
        cr = cr * (1 - wFactor) + 14 * wFactor;
        cg = cg * (1 - wFactor) + 54 * wFactor;
        cb = cb * (1 - wFactor) + 86 * wFactor;
      }

      const idx = (py * size + px) * 4;
      data[idx] = Math.min(255, Math.max(0, cr));
      data[idx + 1] = Math.min(255, Math.max(0, cg));
      data[idx + 2] = Math.min(255, Math.max(0, cb));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const cx = size / 2;
  const cy = size / 2;

  // Fine urban street parcel micro-grid inside Chengdu core
  ctx.strokeStyle = 'rgba(130, 175, 220, 0.16)';
  ctx.lineWidth = 1;
  for (let i = -14; i <= 14; i++) {
    const off = i * 24;
    ctx.beginPath();
    ctx.moveTo(cx + off, cy - 310);
    ctx.lineTo(cx + off, cy + 310);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 310, cy + off);
    ctx.lineTo(cx + 310, cy + off);
    ctx.stroke();
  }

  // Authentic Chengdu Concentric Ring Roads (一环、二环、三环、绕城)
  const rings = [
    { r: 88, w: 4.5, col: 'rgba(242, 201, 126, 0.65)' },
    { r: 150, w: 5.5, col: 'rgba(242, 201, 126, 0.72)' },
    { r: 222, w: 6.5, col: 'rgba(229, 182, 106, 0.78)' },
    { r: 300, w: 4.5, col: 'rgba(99, 207, 161, 0.55)' }, // 绕城生态绿道
  ];
  rings.forEach((ring) => {
    ctx.strokeStyle = '#182230';
    ctx.lineWidth = ring.w + 4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, ring.r * 1.04, ring.r * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = ring.col;
    ctx.lineWidth = ring.w * 0.55;
    ctx.beginPath();
    ctx.ellipse(cx, cy, ring.r * 1.04, ring.r * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Main Axial Arteries: 天府大道 (N-S) & 蜀都大道 (E-W) + Radial Expressways
  const drawRoad = (x1: number, y1: number, x2: number, y2: number, width: number, glow: string) => {
    ctx.strokeStyle = '#151f2d';
    ctx.lineWidth = width + 5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = glow;
    ctx.lineWidth = width * 0.48;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  drawRoad(cx, cy - 360, cx, cy + 420, 9, 'rgba(248, 215, 148, 0.85)'); // 天府大道
  drawRoad(cx - 380, cy, cx + 380, cy, 8, 'rgba(248, 215, 148, 0.78)'); // 蜀都大道
  // 8 Radial avenues
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + Math.PI / 8;
    drawRoad(
      cx + Math.cos(a) * 48,
      cy + Math.sin(a) * 48,
      cx + Math.cos(a) * 335,
      cy + Math.sin(a) * 335,
      4.5,
      'rgba(125, 211, 252, 0.45)'
    );
  }

  // Tianfu Square circular centerpiece
  ctx.fillStyle = '#16253b';
  ctx.strokeStyle = '#f2c97e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crisp WGS84 GIS Graticule & Cartographic Labels (for Act I 2D GIS readability)
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 6]);
  for (let i = 1; i < 8; i++) {
    const pos = (i * size) / 8;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Cartographic map annotations
  ctx.font = '700 16px "JetBrains Mono", "Noto Sans SC", monospace';
  ctx.fillStyle = 'rgba(186, 230, 253, 0.78)';
  ctx.textAlign = 'center';
  ctx.fillText('CHENGDU · 成都市  104.06°E  30.67°N', cx, cy - 255);
  ctx.font = '600 13px "Noto Sans SC", sans-serif';
  ctx.fillStyle = 'rgba(242, 201, 126, 0.88)';
  ctx.fillText('天府广场 · 城市运行中心', cx, cy - 30);
  ctx.fillText('金融城 · 天府双塔', cx + 10, cy + 178);
  ctx.fillText('339 电视塔', cx + 135, cy - 26);
  ctx.fillStyle = 'rgba(125, 211, 252, 0.8)';
  ctx.fillText('锦江 / 府南河', cx + 82, cy + 88);
  ctx.fillStyle = 'rgba(134, 239, 172, 0.75)';
  ctx.fillText('龙泉山脉 · LONGQUAN MTS', cx + 355, cy - 70);
  ctx.fillText('西岭 / 龙门山余脉', cx - 355, cy - 110);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export interface FacadePBRSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates realistic architectural skyscraper facade PBR maps (diffuse + lit interior windows + roughness)
 */
export function createBuildingFacadeSet(
  style: 'curtain-blue' | 'curtain-gold' | 'civic-stone' | 'residential'
): FacadePBRSet {
  const w = 256;
  const h = 512;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const colCtx = colCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const emCtx = emCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = w;
  rghCanvas.height = h;
  const rghCtx = rghCanvas.getContext('2d')!;

  // Base structural cladding colors
  const baseCol =
    style === 'curtain-blue'
      ? '#162538'
      : style === 'curtain-gold'
        ? '#26211c'
        : style === 'civic-stone'
          ? '#262d38'
          : '#232833';

  colCtx.fillStyle = baseCol;
  colCtx.fillRect(0, 0, w, h);
  emCtx.fillStyle = '#000000';
  emCtx.fillRect(0, 0, w, h);
  rghCtx.fillStyle = style.startsWith('curtain') ? '#383838' : '#a8a8a8';
  rghCtx.fillRect(0, 0, w, h);

  const cols = style === 'residential' ? 6 : 8;
  const rows = style === 'residential' ? 22 : 28;
  const cellW = w / cols;
  const cellH = h / rows;

  const seedOffset =
    style === 'curtain-blue' ? 11 : style === 'curtain-gold' ? 37 : style === 'civic-stone' ? 71 : 103;

  for (let r = 0; r < rows; r++) {
    // Mechanical refuge floor every ~10 floors on skyscrapers
    const isMechFloor = style.startsWith('curtain') && (r === 10 || r === 20);
    const floorLitBias = hash2(r + seedOffset, 3.7);

    for (let c = 0; c < cols; c++) {
      const rnd = hash2(c * 1.7 + seedOffset, r * 2.3 + seedOffset);
      const padX = style === 'residential' ? 5 : 2.5;
      const padY = isMechFloor ? 5 : style === 'residential' ? 4.5 : 3;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      if (isMechFloor) {
        colCtx.fillStyle = '#0f1622';
        colCtx.fillRect(wx, wy, ww, wh);
        rghCtx.fillStyle = '#c8c8c8';
        rghCtx.fillRect(wx, wy, ww, wh);
        continue;
      }

      // Window glass reflection gradient
      const glassGrad = colCtx.createLinearGradient(wx, wy, wx, wy + wh);
      if (style === 'curtain-blue') {
        glassGrad.addColorStop(0, '#2a4d75');
        glassGrad.addColorStop(1, '#12263f');
      } else if (style === 'curtain-gold') {
        glassGrad.addColorStop(0, '#574632');
        glassGrad.addColorStop(1, '#261f18');
      } else {
        glassGrad.addColorStop(0, '#2c3d55');
        glassGrad.addColorStop(1, '#17202e');
      }
      colCtx.fillStyle = glassGrad;
      colCtx.fillRect(wx, wy, ww, wh);

      // Smooth reflective glass roughness
      rghCtx.fillStyle = '#222222';
      rghCtx.fillRect(wx, wy, ww, wh);

      // Realistic twilight/night interior office & apartment lighting
      const litChance = style === 'residential' ? 0.34 : 0.44;
      const isLit = rnd < litChance * (0.55 + floorLitBias * 0.9);
      if (isLit) {
        const tone = hash2(c * 5.1, r * 7.3 + seedOffset);
        let lightColor = '#ffe4b5'; // warm office
        if (style === 'curtain-blue' && tone > 0.45) {
          lightColor = tone > 0.78 ? '#bae6fd' : '#e0f2fe'; // cool daylight office
        } else if (style === 'curtain-gold') {
          lightColor = tone > 0.5 ? '#fde68a' : '#fed7aa'; // champagne gold
        } else if (style === 'residential') {
          lightColor = tone > 0.3 ? '#fdba74' : '#fef3c7'; // warm home amber
        }
        const alpha = 0.45 + tone * 0.55;
        emCtx.globalAlpha = alpha;
        emCtx.fillStyle = lightColor;
        emCtx.fillRect(wx + 0.5, wy + 0.5, ww - 1, wh - 1);
        // Subtle interior ceiling band variation
        emCtx.fillStyle = '#ffffff';
        emCtx.globalAlpha = alpha * 0.38;
        emCtx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(1.5, wh * 0.28));
        emCtx.globalAlpha = 1;
      }
    }

    // Horizontal architectural spandrel mullion beam
    colCtx.fillStyle = style === 'curtain-gold' ? '#4a3d2d' : '#1b2636';
    colCtx.fillRect(0, r * cellH, w, 2);
  }

  // Crown LED architectural accent strip at very top of texture
  emCtx.fillStyle = style === 'curtain-gold' ? '#f2c97e' : '#7dd3fc';
  emCtx.fillRect(0, 0, w, 5);

  const makeTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  return {
    map: makeTex(colCanvas, true),
    emissiveMap: makeTex(emCanvas, true),
    roughnessMap: makeTex(rghCanvas, false),
  };
}

/**
 * Animated LED Media Facade for Chengdu Tianfu Twin Towers (金融城天府双塔)
 */
export function createTwinTowersMediaController() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const update = (t: number, aiLevel: number) => {
    // Deep architectural glass backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#0a162b');
    bg.addColorStop(0.5, '#0f223d');
    bg.addColorStop(1, '#121a2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 512);

    // Flowing golden & cyan LED light show waves (iconic Tianfu Twin Towers media facade!)
    for (let i = 0; i < 6; i++) {
      const yBase = ((t * 68 + i * 95) % 620) - 55;
      const grad = ctx.createLinearGradient(0, yBase - 35, 0, yBase + 35);
      const isGold = i % 2 === 0;
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, isGold ? 'rgba(245, 198, 108, 0.85)' : 'rgba(56, 189, 248, 0.78)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, yBase - 25);
      for (let x = 0; x <= 256; x += 32) {
        ctx.lineTo(x, yBase + Math.sin(x * 0.03 + t * 2.5 + i) * 18);
      }
      ctx.lineTo(256, yBase + 35);
      ctx.lineTo(0, yBase + 35);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp horizontal LED louver scanlines
    ctx.fillStyle = 'rgba(5, 10, 20, 0.42)';
    for (let y = 0; y < 512; y += 6) {
      ctx.fillRect(0, y, 256, 2);
    }

    // Glowing city slogan on upper facade
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff7e0';
    ctx.shadowColor = '#f2c97e';
    ctx.shadowBlur = 12;
    ctx.font = '900 22px "Noto Sans SC", sans-serif';
    ctx.fillText(aiLevel > 0.5 ? '智 慧 蓉 城' : '成 都 · 2026', 128, 140);
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(aiLevel > 0.5 ? 'AI CITY TWIN' : 'CHENGDU CBD', 128, 168);
    ctx.restore();

    texture.needsUpdate = true;
  };

  update(0, 0);
  return { texture, update };
}

/**
 * LIVE 32:9 Ultra-Wide Chengdu Smart City IOC Command Cockpit Screen (2048 x 576)
 */
export function createCommandScreenController() {
  const w = 1536;
  const h = 432; // Exact 32:9 aspect ratio!
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const drawPanel = (x: number, y: number, pw: number, ph: number, title: string, accent = '#38bdf8') => {
    ctx.fillStyle = 'rgba(8, 18, 34, 0.88)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeRect(x, y, pw, ph);
    // Corner brackets
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, 4, 22);
    ctx.fillRect(x, y, 22, 3);
    ctx.font = '700 14px "Noto Sans SC", "JetBrains Mono", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText(title, x + 12, y + 20);
  };

  const update = (t: number) => {
    // Deep architectural IOC dashboard backdrop
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#040b18');
    bg.addColorStop(0.5, '#071428');
    bg.addColorStop(1, '#040b18');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle micro grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // TOP HEADER BAR
    ctx.fillStyle = 'rgba(10, 24, 46, 0.95)';
    ctx.fillRect(0, 0, w, 50);
    ctx.strokeStyle = 'rgba(242, 201, 126, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 50);
    ctx.lineTo(w, 50);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '900 22px "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('智慧蓉城 · 成都市城市运行管理中心 (IOC) 领导驾驶舱', w / 2, 33);

    ctx.textAlign = 'left';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('CHENGDU IOC // 104.06°E 30.67°N', 22, 31);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f2c97e';
    const liveNodes = Math.floor(1248690 + Math.sin(t * 3) * 142);
    ctx.fillText(`IOTDB: 128.4K/S · SENSORS: ${liveNodes.toLocaleString()}`, w - 22, 31);

    // LEFT COLUMN (x: 16..420) — Macro Vital Signs & Transit
    drawPanel(16, 62, 410, 170, '城市运行体征指数 · URBAN VITALS', '#f2c97e');
    const kpis = [
      { label: '综合运行指数', val: '98.6', unit: '优', col: '#63cfa1' },
      { label: '轨道日客流', val: '582.4', unit: '万人次', col: '#38bdf8' },
      { label: '一网统管办结', val: '99.4%', unit: '闭环', col: '#f2c97e' },
    ];
    kpis.forEach((k, idx) => {
      const kx = 32 + idx * 130;
      ctx.fillStyle = 'rgba(15, 34, 62, 0.72)';
      ctx.fillRect(kx, 96, 118, 62);
      ctx.font = '900 22px "JetBrains Mono", monospace';
      ctx.fillStyle = k.col;
      ctx.textAlign = 'left';
      ctx.fillText(k.val, kx + 10, 126);
      ctx.font = '600 11px "Noto Sans SC", sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`${k.label} (${k.unit})`, kx + 10, 148);
    });
    // Live bar chart inside Left Top panel
    for (let i = 0; i < 18; i++) {
      const bh = 16 + Math.abs(Math.sin(t * 2.1 + i * 0.55)) * 38;
      ctx.fillStyle = i % 3 === 0 ? '#f2c97e' : '#38bdf8';
      ctx.fillRect(34 + i * 21, 218 - bh, 13, bh);
    }

    drawPanel(16, 244, 410, 174, '全域交通路网与运力监控 · MOBILITY', '#63cfa1');
    const corridors = [
      { name: '天府大道南段', speed: '64 km/h', pct: 0.84, col: '#63cfa1' },
      { name: '二环高架快速路', speed: '58 km/h', pct: 0.76, col: '#38bdf8' },
      { name: '绕城高速 (G4202)', speed: '86 km/h', pct: 0.91, col: '#63cfa1' },
      { name: '金融城核心路网', speed: '44 km/h', pct: 0.62, col: '#f2c97e' },
    ];
    corridors.forEach((cItem, idx) => {
      const cy = 282 + idx * 32;
      ctx.font = '600 12px "Noto Sans SC", sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left';
      ctx.fillText(cItem.name, 30, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = cItem.col;
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(cItem.speed, 410, cy);

      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(30, cy + 7, 380, 7);
      const dynPct = Math.min(0.98, cItem.pct + Math.sin(t * 1.8 + idx) * 0.04);
      ctx.fillStyle = cItem.col;
      ctx.fillRect(30, cy + 7, 380 * dynPct, 7);
    });

    // CENTER PANEL (x: 440..1096) — Real-Time Chengdu Digital Twin Radar & Big Data Waveform
    drawPanel(440, 62, 656, 356, '实景三维成都 · 全域数字孪生态势一张图', '#38bdf8');
    const mapCx = 768;
    const mapCy = 232;
    // Chengdu concentric rings on screen
    [42, 78, 114, 146].forEach((r, idx) => {
      ctx.strokeStyle = idx === 3 ? 'rgba(99, 207, 161, 0.5)' : 'rgba(242, 201, 126, 0.5)';
      ctx.lineWidth = idx === 1 ? 2 : 1.2;
      ctx.beginPath();
      ctx.ellipse(mapCx, mapCy, r * 1.45, r * 0.85, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
    // Tianfu Avenue & Shudu Avenue cross
    ctx.strokeStyle = 'rgba(242, 201, 126, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mapCx, mapCy - 125);
    ctx.lineTo(mapCx, mapCy + 125);
    ctx.moveTo(mapCx - 210, mapCy);
    ctx.lineTo(mapCx + 210, mapCy);
    ctx.stroke();

    // Sweeping Radar & Live Moving Vehicle / IoT Nodes on Screen
    const sw = t * 1.4;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mapCx, mapCy);
    ctx.lineTo(mapCx + Math.cos(sw) * 205, mapCy + Math.sin(sw) * 120);
    ctx.stroke();

    for (let i = 0; i < 24; i++) {
      const a = i * 0.72 + t * (0.25 + (i % 3) * 0.12);
      const rad = 35 + ((i * 29) % 105);
      const vx = mapCx + Math.cos(a) * rad * 1.45;
      const vy = mapCy + Math.sin(a) * rad * 0.85;
      ctx.fillStyle = i % 4 === 0 ? '#f2c97e' : i % 2 === 0 ? '#63cfa1' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(vx, vy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bottom IoTDB Real-time Waveform inside Center Panel
    ctx.strokeStyle = '#63cfa1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 460; x <= 1076; x += 8) {
      const wy = 382 + Math.sin(x * 0.03 + t * 5.2) * 14 + Math.cos(x * 0.07 - t * 3.1) * 7;
      if (x === 460) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('APACHE IOTDB TELEMETRY PIPELINE // 车辆 · 人流 · 管网 · 电力 毫秒级汇聚', 462, 360);

    // RIGHT COLUMN (x: 1110..1520) — Municipal Lifelines & AI Dispatch Stream
    drawPanel(1110, 62, 410, 170, '城市生命线与市政设施 · LIFELINES', '#a78bfa');
    const utils = [
      { name: '智慧路灯/灯杆', pct: '99.8%', col: '#f2c97e' },
      { name: '供水/燃气管网', pct: '100%', col: '#38bdf8' },
      { name: '新能源充电桩', pct: '97.6%', col: '#63cfa1' },
      { name: '安防感知视频', pct: '99.2%', col: '#a78bfa' },
    ];
    utils.forEach((u, idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const ux = 1126 + colIdx * 194;
      const uy = 98 + rowIdx * 64;
      ctx.fillStyle = 'rgba(15, 30, 56, 0.8)';
      ctx.fillRect(ux, uy, 182, 52);
      ctx.fillStyle = u.col;
      ctx.fillRect(ux, uy, 4, 52);
      ctx.font = '800 18px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(u.pct, ux + 14, uy + 24);
      ctx.font = '600 11px "Noto Sans SC", sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(u.name, ux + 14, uy + 43);
    });

    drawPanel(1110, 244, 410, 174, 'AI 智能体实时研判与一网统管事件流', '#f59e0b');
    const alerts = [
      { tag: 'TRAFFIC', msg: '天府大道早高峰潮汐信号灯 AI 自动配时完成', col: '#63cfa1' },
      { tag: 'IOTDB', msg: '锦江安顺桥水位 486.2m · 桥梁沉降 0.02mm 正常', col: '#38bdf8' },
      { tag: 'AGENT', msg: '高新南区危化运输车偏航识别 · 工单已秒级派发', col: '#f2c97e' },
      { tag: 'ENERGY', msg: '金融城楼宇群空调负荷削峰填谷 -11.4% 生效', col: '#a78bfa' },
    ];
    alerts.forEach((al, idx) => {
      const ay = 282 + idx * 33;
      const pulse = Math.floor(t * 2) % alerts.length === idx;
      ctx.fillStyle = pulse ? 'rgba(242, 201, 126, 0.14)' : 'rgba(15, 28, 50, 0.55)';
      ctx.fillRect(1124, ay - 16, 382, 26);
      ctx.fillStyle = al.col;
      ctx.font = '800 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`[${al.tag}]`, 1132, ay + 1);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '500 11.5px "Noto Sans SC", sans-serif';
      ctx.fillText(al.msg, 1196, ay + 1);
    });

    texture.needsUpdate = true;
  };

  update(0);
  return { texture, update };
}

/**
 * Floating Translucent Glass Holographic Card for Each Airborne AI Agent Over Chengdu
 */
export function createAgentHudTexture(
  code: string,
  titleZh: string,
  commandZh: string,
  accentHex: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 192);
  // Glass panel background
  ctx.fillStyle = 'rgba(6, 13, 26, 0.84)';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 176, 18);
  ctx.fill();
  ctx.stroke();

  // Accent header strip
  ctx.fillStyle = accentHex;
  ctx.fillRect(24, 28, 8, 44);

  ctx.textAlign = 'left';
  ctx.font = '800 18px "JetBrains Mono", monospace';
  ctx.fillStyle = accentHex;
  ctx.fillText(`● ${code}`, 46, 46);

  ctx.font = '900 30px "Noto Sans SC", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(titleZh, 46, 86);

  ctx.font = '600 20px "Noto Sans SC", "JetBrains Mono", sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`▸ ${commandZh}`, 46, 142);

  // Subtle status bars on right
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < 3 ? accentHex : 'rgba(255,255,255,0.2)';
    ctx.fillRect(438 + i * 14, 34, 8, 18);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Photorealistic Procedural Planet Earth Texture Set (Day/Night Land, Specular Ocean, Clouds)
 * Accurate equirectangular projection with China & Chengdu (104.06°E, 30.67°N) accurately placed!
 */
export function createEarthTextureSet() {
  const w = 1024;
  const h = 512;

  const dayCanvas = document.createElement('canvas');
  dayCanvas.width = w;
  dayCanvas.height = h;
  const dCtx = dayCanvas.getContext('2d')!;

  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = w;
  nightCanvas.height = h;
  const nCtx = nightCanvas.getContext('2d')!;

  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = w;
  cloudCanvas.height = h;
  const cCtx = cloudCanvas.getContext('2d')!;

  // Helper: lon (-180..180), lat (-90..90) -> equirectangular canvas px
  const toXY = (lon: number, lat: number): [number, number] => [
    ((lon + 180) / 360) * w,
    ((90 - lat) / 180) * h,
  ];

  // Deep photorealistic ocean gradient
  const oceanGrad = dCtx.createLinearGradient(0, 0, 0, h);
  oceanGrad.addColorStop(0, '#102846');
  oceanGrad.addColorStop(0.15, '#0b2242');
  oceanGrad.addColorStop(0.5, '#081b38');
  oceanGrad.addColorStop(0.85, '#0b2242');
  oceanGrad.addColorStop(1, '#102846');
  dCtx.fillStyle = oceanGrad;
  dCtx.fillRect(0, 0, w, h);

  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, w, h);

  // Accurate simplified geographic continent polygons (lon, lat)
  const continents: Array<{ pts: Array<[number, number]>; fill: string }> = [
    // Eurasia (including Europe, Russia, China, India, SE Asia)
    {
      fill: '#233b35',
      pts: [
        [-10, 36], [-9, 43], [2, 51], [10, 58], [28, 70], [65, 72], [110, 74],
        [150, 68], [175, 65], [162, 56], [140, 52], [132, 42], [122, 38], [121, 31],
        [114, 22], [108, 16], [104, 2], [98, 16], [88, 22], [78, 8], [68, 24],
        [56, 25], [44, 13], [35, 30], [27, 37], [15, 38], [5, 43], [-5, 36],
      ],
    },
    // Japan
    {
      fill: '#29453c',
      pts: [[130, 31], [136, 34], [141, 38], [145, 44], [141, 44], [135, 36], [129, 33]],
    },
    // Indonesia & Maritime SE Asia
    {
      fill: '#224436',
      pts: [[96, 5], [105, -6], [120, -8], [135, -5], [148, -8], [130, -1], [116, 4], [103, 2]],
    },
    // Africa
    {
      fill: '#383b2e',
      pts: [
        [-17, 15], [-10, 32], [10, 37], [32, 31], [43, 12], [51, 11],
        [40, -10], [33, -26], [20, -35], [14, -22], [9, 3], [-8, 5],
      ],
    },
    // Australia
    {
      fill: '#473c2e',
      pts: [[114, -22], [130, -12], [144, -14], [153, -27], [148, -38], [135, -35], [115, -34]],
    },
    // North America
    {
      fill: '#284038',
      pts: [
        [-165, 65], [-140, 70], [-95, 70], [-65, 58], [-55, 47], [-75, 35],
        [-81, 25], [-97, 25], [-88, 15], [-79, 9], [-105, 19], [-117, 32],
        [-125, 48], [-145, 60],
      ],
    },
    // Greenland
    {
      fill: '#9ab2c8',
      pts: [[-52, 60], [-42, 60], [-20, 72], [-25, 82], [-58, 80], [-56, 68]],
    },
    // South America
    {
      fill: '#224533',
      pts: [
        [-78, 9], [-62, 10], [-35, -6], [-40, -22], [-54, -34],
        [-68, -55], [-75, -45], [-72, -18], [-81, -4],
      ],
    },
    // Antarctica ice rim
    {
      fill: '#9cb5cc',
      pts: [[-180, -70], [-90, -72], [0, -70], [90, -69], [180, -70], [180, -90], [-180, -90]],
    },
  ];

  // Build a blurred continental landmask, then perturb every coastline organically via fBm noise!
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mCtx = maskCanvas.getContext('2d')!;
  mCtx.fillStyle = '#000000';
  mCtx.fillRect(0, 0, w, h);
  mCtx.filter = 'blur(8px)';
  mCtx.fillStyle = '#ffffff';
  continents.forEach((cont) => {
    mCtx.beginPath();
    cont.pts.forEach(([lon, lat], idx) => {
      const [x, y] = toXY(lon, lat);
      if (idx === 0) mCtx.moveTo(x, y);
      else mCtx.lineTo(x, y);
    });
    mCtx.closePath();
    mCtx.fill();
  });
  mCtx.filter = 'none';
  const maskData = mCtx.getImageData(0, 0, w, h).data;
  const dayImg = dCtx.createImageData(w, h);
  const dArr = dayImg.data;

  for (let py = 0; py < h; py++) {
    const v = py / h;
    const latDeg = 90 - v * 180;
    const absLat = Math.abs(latDeg);
    for (let px = 0; px < w; px++) {
      const u = px / w;
      const idx = (py * w + px) * 4;
      const baseMask = maskData[idx] / 255;
      const coastNoise = fbm2D(u * 24 + 1.3, v * 12 + 2.7, 4);
      const detailNoise = fbm2D(u * 62 + 5.1, v * 31 + 0.9, 3);
      const landSignal = baseMask + (coastNoise - 0.5) * 0.42;

      let r = 8;
      let g = 24;
      let b = 52;

      if (landSignal > 0.48) {
        // Organic continent terrain & biome palette
        const inland = Math.min(1, (landSignal - 0.48) * 3.2);
        const aridity = Math.exp(-Math.pow((absLat - 25) / 14, 2)) * (0.45 + detailNoise * 0.7);
        const polarSnow = Math.max(0, Math.min(1, (absLat - 64 + coastNoise * 8) / 14));

        // Base temperate/tropical lush forest green
        r = 28 + detailNoise * 26 + inland * 14;
        g = 62 + detailNoise * 32 - inland * 6;
        b = 42 + detailNoise * 16;

        // Warm ochre desert/steppe belt
        r = r * (1 - aridity * 0.65) + (136 + detailNoise * 34) * (aridity * 0.65);
        g = g * (1 - aridity * 0.65) + (116 + detailNoise * 24) * (aridity * 0.65);
        b = b * (1 - aridity * 0.65) + (78 + detailNoise * 16) * (aridity * 0.65);

        // Polar ice & alpine snow
        if (polarSnow > 0) {
          r = r * (1 - polarSnow) + 195 * polarSnow;
          g = g * (1 - polarSnow) + 210 * polarSnow;
          b = b * (1 - polarSnow) + 225 * polarSnow;
        }
      } else {
        // Realistic ocean bathymetry with glowing shallow continental shelves
        const shelf = Math.max(0, Math.min(1, (landSignal - 0.3) / 0.18));
        r = 6 + shelf * 14 + detailNoise * 4;
        g = 22 + shelf * 42 + detailNoise * 7;
        b = 50 + shelf * 46 + detailNoise * 10;
      }

      dArr[idx] = Math.min(255, Math.max(0, r));
      dArr[idx + 1] = Math.min(255, Math.max(0, g));
      dArr[idx + 2] = Math.min(255, Math.max(0, b));
      dArr[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dayImg, 0, 0);

  // Subtle Tibetan Plateau & Himalayan alpine snow relief
  const [himX, himY] = toXY(87, 31);
  const himG = dCtx.createRadialGradient(himX, himY, 3, himX, himY, 44);
  himG.addColorStop(0, 'rgba(205, 220, 236, 0.58)');
  himG.addColorStop(1, 'rgba(0,0,0,0)');
  dCtx.fillStyle = himG;
  dCtx.beginPath();
  dCtx.arc(himX, himY, 44, 0, Math.PI * 2);
  dCtx.fill();

  // Glowing Global Smart City Light Clusters (Night Emissive Map)
  const majorHubs: Array<[number, number, number, boolean?]> = [
    [104.06, 30.67, 24, true], // CHENGDU — Primary radiant golden anchor!
    [116.4, 39.9, 18],   // Beijing
    [121.5, 31.2, 20],   // Shanghai
    [114.1, 22.3, 18],   // Shenzhen / HK
    [139.7, 35.7, 18],   // Tokyo
    [127.0, 37.5, 14],   // Seoul
    [103.8, 1.35, 13],   // Singapore
    [77.2, 28.6, 16],    // Delhi
    [72.8, 19.1, 14],    // Mumbai
    [55.3, 25.2, 13],    // Dubai
    [37.6, 55.7, 15],    // Moscow
    [13.4, 52.5, 16],    // Central Europe
    [2.3, 48.8, 16],     // Paris
    [-0.1, 51.5, 16],    // London
    [-74.0, 40.7, 20],   // New York
    [-87.6, 41.8, 15],   // Chicago
    [-118.2, 34.0, 17],  // Los Angeles
    [-122.4, 37.7, 15],  // Silicon Valley
    [-46.6, -23.5, 15],  // Sao Paulo
    [151.2, -33.8, 13],  // Sydney
    [31.2, 30.0, 14],    // Cairo
  ];
  majorHubs.forEach(([lon, lat, rad, isChengdu]) => {
    const [hx, hy] = toXY(lon, lat);
    const g = nCtx.createRadialGradient(hx, hy, 0, hx, hy, rad);
    g.addColorStop(0, isChengdu ? 'rgba(255, 248, 220, 1)' : 'rgba(255, 220, 145, 0.92)');
    g.addColorStop(0.35, isChengdu ? 'rgba(242, 201, 126, 0.85)' : 'rgba(245, 180, 88, 0.48)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    nCtx.fillStyle = g;
    nCtx.beginPath();
    nCtx.arc(hx, hy, rad, 0, Math.PI * 2);
    nCtx.fill();

    // Scattered micro-city dots around each hub
    for (let k = 0; k < 18; k++) {
      const a = hash2(lon + k * 1.9, lat + k * 2.7) * Math.PI * 2;
      const dist = hash2(lat + k * 3.3, lon + k * 1.1) * rad * 1.2;
      nCtx.fillStyle = 'rgba(255, 214, 132, 0.72)';
      nCtx.fillRect(hx + Math.cos(a) * dist, hy + Math.sin(a) * dist, 1.5, 1.5);
    }
  });

  // Procedural Atmospheric Clouds Texture
  const cImg = cCtx.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    const v = py / h;
    for (let px = 0; px < w; px++) {
      const u = px / w;
      const swirl = Math.sin(v * Math.PI * 4) * 0.12;
      const n = fbm2D((u + swirl) * 8.5, v * 5.2, 4);
      const density = Math.max(0, (n - 0.53) * 2.7);
      const idx = (py * w + px) * 4;
      cImg.data[idx] = 235;
      cImg.data[idx + 1] = 245;
      cImg.data[idx + 2] = 255;
      cImg.data[idx + 3] = Math.min(215, Math.floor(density * 235));
    }
  }
  cCtx.putImageData(cImg, 0, 0);

  const dayMap = new THREE.CanvasTexture(dayCanvas);
  dayMap.colorSpace = THREE.SRGBColorSpace;
  dayMap.anisotropy = 8;

  const nightMap = new THREE.CanvasTexture(nightCanvas);
  nightMap.colorSpace = THREE.SRGBColorSpace;

  const cloudMap = new THREE.CanvasTexture(cloudCanvas);
  cloudMap.colorSpace = THREE.SRGBColorSpace;

  return { dayMap, nightMap, cloudMap };
}

/**
 * Photorealistic Multi-Lane Urban Asphalt Road Texture (with subtle grain, yellow median & dashed lanes)
 */
export function createAsphaltRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b2028';
  ctx.fillRect(0, 0, 256, 512);

  // Fine asphalt grain
  for (let i = 0; i < 6000; i++) {
    const x = hash2(i, 1.3) * 256;
    const y = hash2(i, 4.7) * 512;
    const v = 22 + Math.floor(hash2(i, 9.1) * 26);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dark tire wear lanes
  ctx.fillStyle = 'rgba(8, 10, 14, 0.32)';
  [44, 92, 164, 212].forEach((lx) => ctx.fillRect(lx - 10, 0, 20, 512));

  // Curb shoulders
  ctx.fillStyle = '#333b48';
  ctx.fillRect(0, 0, 10, 512);
  ctx.fillRect(246, 0, 10, 512);

  // Double amber center median line
  ctx.fillStyle = '#d4a34a';
  ctx.fillRect(123, 0, 3, 512);
  ctx.fillRect(130, 0, 3, 512);

  // Dashed white lane dividers
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  for (let y = 16; y < 512; y += 64) {
    ctx.fillRect(66, y, 3, 30);
    ctx.fillRect(187, y, 3, 30);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Crisp Dark-UI Telemetry Monitor Texture for Command Hall Operator Desks (no white blowout!)
 */
export function createDeskMonitorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#061121';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 120);

  // Mini header & KPI bars
  ctx.fillStyle = '#0f294a';
  ctx.fillRect(8, 8, 240, 16);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(14, 13, 64, 6);
  ctx.fillStyle = '#e5b66a';
  ctx.fillRect(190, 13, 48, 6);

  // Left chart bars
  for (let i = 0; i < 8; i++) {
    const bh = 18 + (i * 17) % 44;
    ctx.fillStyle = i % 3 === 0 ? '#63cfa1' : '#38bdf8';
    ctx.fillRect(14 + i * 11, 108 - bh, 7, bh);
  }
  // Right map grid & dot
  ctx.strokeStyle = 'rgba(56,189,248,0.35)';
  ctx.strokeRect(120, 32, 122, 82);
  ctx.beginPath();
  ctx.arc(180, 72, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f2c97e';
  ctx.beginPath();
  ctx.arc(180, 72, 4, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
