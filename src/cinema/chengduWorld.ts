import * as THREE from 'three';
import { InstancedModelFleet, type LoadedCinemaAssets } from './assetsLoader';
import {
  createAsphaltRoadTexture,
  createBuildingFacadeSet,
  createTwinTowersMediaController,
  getJinjiangRiverX,
} from './textures';

/**
 * Computes crisp architectural box-projection UVs on sculpted Blender meshes
 * so PBR glass curtain wall windows, mullions, and lit offices map razor-sharp onto every vertical facade!
 */
function applyArchitecturalBoxUVs(mesh: THREE.Mesh, repeatU = 1.2, repeatV = 1.4) {
  const geo = mesh.geometry.clone();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  if (!pos || !norm) return;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const sizeX = Math.max(0.001, bb.max.x - bb.min.x);
  const sizeY = Math.max(0.001, bb.max.y - bb.min.y);
  const sizeZ = Math.max(0.001, bb.max.z - bb.min.z);

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    const px = (pos.getX(i) - bb.min.x) / sizeX;
    const py = (pos.getY(i) - bb.min.y) / sizeY;
    const pz = (pos.getZ(i) - bb.min.z) / sizeZ;

    if (ny > 0.72) {
      // Rooftop cap -> sample clean dark architectural cladding corner
      uvs[i * 2] = 0.01;
      uvs[i * 2 + 1] = 0.01;
    } else if (nx > nz) {
      uvs[i * 2] = pz * repeatU;
      uvs[i * 2 + 1] = py * repeatV;
    } else {
      uvs[i * 2] = px * repeatU;
      uvs[i * 2 + 1] = py * repeatV;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  mesh.geometry = geo;
}

function applyCylindricalUVs(mesh: THREE.Mesh, wraps = 2.0) {
  const geo = mesh.geometry.clone();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  if (!pos) return;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const sizeY = Math.max(0.001, bb.max.y - bb.min.y);
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = (Math.atan2(x, z) + Math.PI) / (Math.PI * 2);
    uvs[i * 2] = angle * wraps;
    uvs[i * 2 + 1] = (y - bb.min.y) / sizeY;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  mesh.geometry = geo;
}

export interface ChengduWorldHandle {
  group: THREE.Group;
  iocGlassFront: THREE.Mesh;
  update: (t: number, terrainFactor: number, buildFactor: number, aiOptimizeFactor: number) => void;
  dispose: () => void;
}

interface TowerPlacement {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  dist: number;
}

interface TrafficAgent {
  mode: 'ring' | 'ns' | 'ew';
  radius: number;
  angle: number;
  pos: number;
  laneOffset: number;
  speed: number;
  dir: number;
}

function seededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(v: number) {
  const x = clamp01(v);
  return 1 - Math.pow(1 - x, 3);
}

function enableShadows(obj: THREE.Object3D, cast = true, receive = true) {
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = cast;
      m.receiveShadow = receive;
    }
  });
}

/**
 * Sample real SRTM DEM image pixels smoothly into a Float32Array lookup for vertex displacement
 */
function extractDemSampler(demImg: HTMLImageElement) {
  const w = demImg.width || 512;
  const h = demImg.height || 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(demImg, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;

  // Baseline elevation of Chengdu urban plain (~0.11 normalized in our 452m..1041m DEM)
  const sampleBase = (u: number, v: number) => {
    const px = Math.max(0, Math.min(w - 1, Math.floor(u * (w - 1))));
    const py = Math.max(0, Math.min(h - 1, Math.floor(v * (h - 1))));
    return pixels[(py * w + px) * 4] / 255;
  };
  const centerBase = sampleBase(0.5, 0.5);

  return (u: number, v: number): number => {
    const raw = sampleBase(u, v);
    const rel = Math.max(-0.04, raw - centerBase);
    // Real Chengdu Plain remains level for city roads/buildings; Longquan Mountain Range in SE rises dramatically!
    return rel * 58.0;
  };
}

export function createChengduWorld(assets: LoadedCinemaAssets): ChengduWorldHandle {
  const group = new THREE.Group();
  const rand = seededRandom(510100);
  const MAP_SIZE = 380;
  const HALF_MAP = MAP_SIZE / 2;

  // =========================================================================
  // 1. REAL AERIAL SATELLITE CHENGDU TERRAIN + REAL SRTM DEM ELEVATION MORPH
  // =========================================================================
  const sampleDem = extractDemSampler(assets.chengduDemImg);
  const segs = 128;
  const terrainGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  const targetHeights = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const u = (vx + HALF_MAP) / MAP_SIZE;
    const v = (vz + HALF_MAP) / MAP_SIZE;
    let hVal = sampleDem(u, v);
    // Keep inner Tianfu Square & downtown avenues smoothly graded at 0 so buildings/traffic seat flush!
    const coreDist = Math.hypot(vx, vz);
    const flatBlend = clamp01((coreDist - 78) / 42);
    hVal *= flatBlend;

    // Gentle subtle depression along Jinjiang River channel inside downtown
    const nz = vz / HALF_MAP;
    const riverX = getJinjiangRiverX(nz) * HALF_MAP;
    const dRiv = Math.abs(vx - riverX);
    if (dRiv < 7.0 && coreDist < 130) {
      hVal -= (1 - dRiv / 7.0) * 0.9;
    }

    targetHeights[i] = hVal;
    posAttr.setY(i, 0); // Starts strictly flat 2D satellite plane!
  }

  const terrainMat = new THREE.MeshStandardMaterial({
    map: assets.chengduSat,
    roughness: 0.92,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Seamless infinite Chengdu plain skirt extending to atmospheric horizon (no floating tabletop edge!)
  const horizonSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(2400, 2400),
    new THREE.MeshStandardMaterial({ color: 0x1e2822, roughness: 0.96, metalness: 0.02 })
  );
  horizonSkirt.rotation.x = -Math.PI / 2;
  horizonSkirt.position.y = -0.45;
  group.add(horizonSkirt);

  // Realistic multi-lane textured asphalt expressways (Tianfu Ave, Shudu Ave, 1st & 2nd Ring)
  const asphaltTexNS = createAsphaltRoadTexture();
  asphaltTexNS.repeat.set(1, 18);
  const asphaltTexEW = asphaltTexNS.clone();
  asphaltTexEW.needsUpdate = true;
  asphaltTexEW.repeat.set(1, 16);

  const asphaltMatNS = new THREE.MeshStandardMaterial({
    map: asphaltTexNS,
    roughness: 0.78,
    metalness: 0.08,
  });
  const asphaltMatRing = new THREE.MeshStandardMaterial({
    color: 0x1a2028,
    roughness: 0.8,
    metalness: 0.08,
  });
  const roadGroup = new THREE.Group();
  const tianfuRoad = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 220), asphaltMatNS);
  tianfuRoad.rotation.x = -Math.PI / 2;
  tianfuRoad.position.set(0, 0.06, 8);
  tianfuRoad.receiveShadow = true;
  roadGroup.add(tianfuRoad);

  const shuduRoad = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 210), asphaltMatNS);
  shuduRoad.rotation.x = -Math.PI / 2;
  shuduRoad.rotation.z = Math.PI / 2;
  shuduRoad.position.set(0, 0.055, 0);
  shuduRoad.receiveShadow = true;
  roadGroup.add(shuduRoad);

  [30, 52].forEach((r) => {
    const ringGeo = new THREE.RingGeometry(r - 3.3, r + 3.3, 96);
    const ring = new THREE.Mesh(ringGeo, asphaltMatRing);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    ring.receiveShadow = true;
    roadGroup.add(ring);
  });
  group.add(roadGroup);

  // =========================================================================
  // 2. PHYSICAL NORMAL-MAPPED REFLECTIVE JINJIANG RIVER WATER (waternormals.jpg)
  // =========================================================================
  const riverPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 48; i++) {
    const nz = -0.78 + (i / 48) * 1.56;
    riverPts.push(new THREE.Vector3(getJinjiangRiverX(nz) * HALF_MAP, -0.18, nz * HALF_MAP));
  }
  const riverCurve = new THREE.CatmullRomCurve3(riverPts);
  const rVerts: number[] = [];
  const rUvs: number[] = [];
  const rIdx: number[] = [];
  const rSteps = 72;
  const rHalfW = 4.2;
  for (let i = 0; i <= rSteps; i++) {
    const u = i / rSteps;
    const pt = riverCurve.getPoint(u);
    const tan = riverCurve.getTangent(u);
    const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    rVerts.push(
      pt.x - side.x * rHalfW, pt.y, pt.z - side.z * rHalfW,
      pt.x + side.x * rHalfW, pt.y, pt.z + side.z * rHalfW
    );
    rUvs.push(0, u * 18, 1.5, u * 18);
    if (i < rSteps) {
      const a = i * 2;
      rIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
  riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUvs, 2));
  riverGeo.setIndex(rIdx);
  riverGeo.computeVertexNormals();

  assets.waterNormals.repeat.set(3, 24);
  const riverMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f3b58,
    normalMap: assets.waterNormals,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.95,
    envMapIntensity: 1.65,
  });
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.receiveShadow = true;
  group.add(riverMesh);

  // =========================================================================
  // 3. BLENDER 5.2 SCULPTED CHENGDU HERO LANDMARKS (REAL SHADOWS & PBR!)
  // =========================================================================
  const landmarksGroup = new THREE.Group();
  group.add(landmarksGroup);

  // PBR architectural facade textures for the IOC Tower lower shaft
  const pbrBlue = createBuildingFacadeSet('curtain-blue');
  const pbrGold = createBuildingFacadeSet('curtain-gold');
  const iocShaftMat = new THREE.MeshStandardMaterial({
    map: pbrBlue.map,
    emissiveMap: pbrBlue.emissiveMap,
    emissive: new THREE.Color(0xfff1d6),
    emissiveIntensity: 0.65,
    roughnessMap: pbrBlue.roughnessMap,
    roughness: 0.35,
    metalness: 0.72,
    envMapIntensity: 1.35,
  });
  const iocCrownMat = new THREE.MeshStandardMaterial({
    map: pbrGold.map,
    emissiveMap: pbrGold.emissiveMap,
    emissive: new THREE.Color(0xffe8b5),
    emissiveIntensity: 0.75,
    roughnessMap: pbrGold.roughnessMap,
    roughness: 0.3,
    metalness: 0.82,
    envMapIntensity: 1.45,
  });

  // --- LANDMARK A: 成都市城市运行指挥中心大厦 (IOC Tower housing the real Blender Command Hall at Y=24.2..33.8!) ---
  const iocTowerGroup = new THREE.Group();
  landmarksGroup.add(iocTowerGroup);

  const iocPodium = new THREE.Mesh(
    new THREE.BoxGeometry(25, 4.2, 19),
    new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.55, metalness: 0.35 })
  );
  iocPodium.position.y = 2.1;
  iocPodium.castShadow = true;
  iocPodium.receiveShadow = true;
  iocTowerGroup.add(iocPodium);

  const iocLower = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 15), iocShaftMat);
  iocLower.position.y = 14.1;
  iocLower.castShadow = true;
  iocLower.receiveShadow = true;
  iocTowerGroup.add(iocLower);

  // Structural corner steel columns framing the open panoramic glass Command Hall floor
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x384354, metalness: 0.88, roughness: 0.24 });
  [
    [-9.65, -7.15],
    [9.65, -7.15],
    [-9.65, 7.15],
    [9.65, 7.15],
  ].forEach(([cx, cz]) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9.8, 0.9), steelMat);
    col.position.set(cx, 29.1, cz);
    col.castShadow = true;
    iocTowerGroup.add(col);
  });

  // Front Panoramic Glass Curtain Wall (smoothly becomes transparent as camera glides inside!)
  const iocGlassFront = new THREE.Mesh(
    new THREE.PlaneGeometry(18.6, 9.6),
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      metalness: 0.15,
      roughness: 0.06,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      envMapIntensity: 1.8,
    })
  );
  iocGlassFront.position.set(0, 29.0, 7.45);
  iocTowerGroup.add(iocGlassFront);

  // Sculpted Crown & Helipad Roof above Command Hall
  const iocCrown = new THREE.Mesh(new THREE.BoxGeometry(21.2, 3.2, 16.2), iocCrownMat);
  iocCrown.position.y = 35.6;
  iocCrown.castShadow = true;
  iocTowerGroup.add(iocCrown);

  // --- LANDMARK B: BLENDER SCULPTED 天府双塔 (Tianfu Twin Towers + Live LED Media Curtain!) ---
  const twinMedia = createTwinTowersMediaController();
  const twinLedMat = new THREE.MeshStandardMaterial({
    map: twinMedia.texture,
    emissiveMap: twinMedia.texture,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.95,
    roughness: 0.16,
    metalness: 0.72,
  });

  const twinGroup = new THREE.Group();
  [-10.2, 10.2].forEach((tx) => {
    const clone = assets.twinTower.clone(true);
    clone.position.set(tx, 0, 56);
    enableShadows(clone, true, true);
    const core = clone.getObjectByName('Twin_Core') as THREE.Mesh | undefined;
    if (core) {
      applyCylindricalUVs(core, 2.0);
      core.material = twinLedMat;
    }
    twinGroup.add(clone);
  });
  landmarksGroup.add(twinGroup);

  // --- LANDMARK C: BLENDER SCULPTED 新世纪环球中心 (New Century Global Center) ---
  const gcModel = assets.globalCenter.clone(true);
  gcModel.position.set(-29, 0, 72);
  enableShadows(gcModel, true, true);
  landmarksGroup.add(gcModel);

  // --- LANDMARK D: BLENDER SCULPTED 339 四川广播电视塔 (339 TV Tower) ---
  const tvModel = assets.tower339.clone(true);
  tvModel.position.set(44, 0, -12);
  enableShadows(tvModel, true, true);
  landmarksGroup.add(tvModel);

  // --- LANDMARK E: BLENDER SCULPTED 安顺廊桥 (Anshun Covered Bridge spanning Jinjiang!) ---
  const anshunModel = assets.anshunBridge.clone(true);
  const brNz = 0.15;
  anshunModel.position.set(getJinjiangRiverX(brNz) * HALF_MAP, 0, brNz * HALF_MAP);
  anshunModel.rotation.y = -0.26;
  enableShadows(anshunModel, true, true);
  landmarksGroup.add(anshunModel);

  // =========================================================================
  // 4. 210+ SCULPTED BLENDER SKYSCRAPERS (Multi-Material InstancedModelFleet!)
  // =========================================================================
  // Apply realistic PBR architectural window maps to the glass shafts of TowerArchA/B/C!
  const pbrStone = createBuildingFacadeSet('civic-stone');
  const pbrRes = createBuildingFacadeSet('residential');
  const glassShaftBlue = new THREE.MeshStandardMaterial({
    map: pbrBlue.map,
    emissiveMap: pbrBlue.emissiveMap,
    emissive: new THREE.Color(0xfff4e0),
    emissiveIntensity: 0.5,
    roughnessMap: pbrBlue.roughnessMap,
    roughness: 0.28,
    metalness: 0.78,
    envMapIntensity: 1.5,
  });
  const glassShaftGold = new THREE.MeshStandardMaterial({
    map: pbrGold.map,
    emissiveMap: pbrGold.emissiveMap,
    emissive: new THREE.Color(0xffe6b3),
    emissiveIntensity: 0.55,
    roughnessMap: pbrGold.roughnessMap,
    roughness: 0.26,
    metalness: 0.84,
    envMapIntensity: 1.5,
  });
  const civicFacadeMat = new THREE.MeshStandardMaterial({
    map: pbrRes.map,
    emissiveMap: pbrRes.emissiveMap,
    emissive: new THREE.Color(0xffdca8),
    emissiveIntensity: 0.48,
    roughnessMap: pbrRes.roughnessMap,
    roughness: 0.52,
    metalness: 0.25,
  });

  const archA = assets.towerArchA.clone(true);
  ['TA_Shaft', 'TA_Setback'].forEach((n) => {
    const m = archA.getObjectByName(n) as THREE.Mesh | undefined;
    if (m) {
      applyArchitecturalBoxUVs(m, 1.0, 1.5);
      m.material = glassShaftBlue;
    }
  });
  const archB = assets.towerArchB.clone(true);
  const tbShaft = archB.getObjectByName('TB_Shaft') as THREE.Mesh | undefined;
  if (tbShaft) {
    applyCylindricalUVs(tbShaft, 3.0);
    tbShaft.material = glassShaftGold;
  }
  const archC = assets.towerArchC.clone(true);
  const tcGlass = archC.getObjectByName('TC_GlassCore') as THREE.Mesh | undefined;
  if (tcGlass) {
    applyArchitecturalBoxUVs(tcGlass, 1.0, 1.4);
    tcGlass.material = civicFacadeMat;
  }
  const tcBody = archC.getObjectByName('TC_Body') as THREE.Mesh | undefined;
  if (tcBody) {
    tcBody.material = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.72, metalness: 0.12 });
  }

  const towerPlacements: [TowerPlacement[], TowerPlacement[], TowerPlacement[]] = [[], [], []];
  for (let i = 0; i < 360; i++) {
    const radius = 19 + Math.pow(rand(), 0.82) * 86;
    const angle = rand() * Math.PI * 2;
    const x = Math.cos(angle) * radius * 1.04;
    const z = Math.sin(angle) * radius * 0.96;

    // Respect real Chengdu roads, Jinjiang River, and Hero Landmarks
    if (Math.abs(x) < 7.8 || Math.abs(z) < 7.2) continue;
    if (Math.hypot(x, z) < 22) continue;
    if (Math.hypot(x, z - 56) < 19) continue;
    if (Math.hypot(x + 29, z - 72) < 18) continue;
    if (Math.hypot(x - 44, z + 12) < 12) continue;
    if (Math.abs(radius - 30) < 4.5 || Math.abs(radius - 52) < 4.5) continue; // Keep Ring Roads clear!

    const nz = z / HALF_MAP;
    if (Math.abs(x - getJinjiangRiverX(nz) * HALF_MAP) < 8.5) continue;

    const inSouthCbd = z > 24 && Math.abs(x) < 44;
    const inCore = radius < 45;
    const w = inSouthCbd || inCore ? 4.8 + rand() * 3.8 : 4.2 + rand() * 3.5;
    const d = inSouthCbd || inCore ? 4.8 + rand() * 3.8 : 4.2 + rand() * 3.5;
    const h = inSouthCbd
      ? 16 + rand() * 23
      : inCore
        ? 12 + rand() * 20
        : 6 + rand() * 13;

    const bucketIdx = inSouthCbd ? (rand() > 0.45 ? 1 : 0) : inCore ? (rand() > 0.5 ? 0 : 2) : 2;
    towerPlacements[bucketIdx].push({
      x,
      z,
      w,
      d,
      h,
      rotY: rand() > 0.72 ? Math.PI / 4 : 0,
      dist: radius,
    });
  }

  const towerFleets = [
    new InstancedModelFleet(archA, towerPlacements[0].length, true, true),
    new InstancedModelFleet(archB, towerPlacements[1].length, true, true),
    new InstancedModelFleet(archC, towerPlacements[2].length, true, true),
  ];
  towerFleets.forEach((f) => group.add(f.group));

  // =========================================================================
  // 5. BLENDER ORGANIC TREES (天府绿道) + SMART 5G STREETLIGHTS + SCULPTED VEHICLES!
  // =========================================================================
  const treeCoords: Array<[number, number, number]> = [];
  for (let i = 0; i < 160; i++) {
    let tx = 0;
    let tz = 0;
    if (i < 70) {
      const nz = -0.68 + (i / 70) * 1.36;
      const side = i % 2 === 0 ? 1 : -1;
      tx = getJinjiangRiverX(nz) * HALF_MAP + side * (5.6 + rand() * 3.5);
      tz = nz * HALF_MAP;
    } else if (i < 120) {
      const a = ((i - 70) / 50) * Math.PI * 2;
      const r = 74 + (rand() - 0.5) * 6;
      tx = Math.cos(a) * r;
      tz = Math.sin(a) * r;
    } else {
      tx = i % 2 === 0 ? 5.3 : -5.3;
      tz = -75 + ((i - 120) / 40) * 165;
    }
    if (Math.hypot(tx, tz) < 17) continue;
    treeCoords.push([tx, tz, 0.9 + rand() * 0.65]);
  }
  const realisticTreeClone = assets.realisticTree.clone(true);
  const deepFoliageMat = new THREE.MeshStandardMaterial({
    color: 0x163120,
    roughness: 0.92,
    metalness: 0.02,
  });
  realisticTreeClone.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.isMesh && m.name.includes('Leaf')) m.material = deepFoliageMat;
  });
  const treeFleet = new InstancedModelFleet(realisticTreeClone, treeCoords.length, true, true);
  group.add(treeFleet.group);

  // Smart 5G Streetlamps lining Tianfu Avenue
  const lampCoords: Array<[number, number, number]> = [];
  for (let z = -72; z <= 84; z += 12) {
    if (Math.abs(z) < 15) continue;
    lampCoords.push([-4.7, z, 0]);
    lampCoords.push([4.7, z, Math.PI]);
  }
  const lampFleet = new InstancedModelFleet(assets.smartStreetlamp, lampCoords.length, false, false);
  group.add(lampFleet.group);

  // Sculpted Blender Vehicles (48 Sedans + 16 Electric Buses + 12 Trucks!)
  const makeVehicles = (count: number, seedShift: number): TrafficAgent[] => {
    const list: TrafficAgent[] = [];
    for (let i = 0; i < count; i++) {
      const k = i + seedShift;
      if (i % 3 === 0) {
        const isOuter = i % 2 === 0;
        list.push({
          mode: 'ring',
          radius: isOuter ? 52 : 30,
          angle: (k / count) * Math.PI * 2,
          pos: 0,
          laneOffset: (i % 4 < 2 ? 1.4 : -1.4),
          speed: (isOuter ? 0.14 : 0.21) * (0.85 + rand() * 0.3),
          dir: i % 4 < 2 ? 1 : -1,
        });
      } else if (i % 3 === 1) {
        list.push({
          mode: 'ns',
          radius: 0,
          angle: 0,
          pos: (rand() - 0.5) * 190,
          laneOffset: (i % 2 === 0 ? 1 : -1) * (1.5 + (i % 2) * 1.2),
          speed: 13 + rand() * 9,
          dir: i % 2 === 0 ? 1 : -1,
        });
      } else {
        list.push({
          mode: 'ew',
          radius: 0,
          angle: 0,
          pos: (rand() - 0.5) * 190,
          laneOffset: (i % 2 === 0 ? 1 : -1) * (1.5 + (i % 2) * 1.2),
          speed: 12 + rand() * 9,
          dir: i % 2 === 0 ? 1 : -1,
        });
      }
    }
    return list;
  };

  const sedanAgents = makeVehicles(48, 0);
  const busAgents = makeVehicles(16, 5);
  const truckAgents = makeVehicles(12, 11);

  const sedanFleet = new InstancedModelFleet(assets.carSedan, sedanAgents.length, true, true);
  const busFleet = new InstancedModelFleet(assets.cityBus, busAgents.length, true, true);
  const truckFleet = new InstancedModelFleet(assets.deliveryTruck, truckAgents.length, true, true);
  group.add(sedanFleet.group, busFleet.group, truckFleet.group);

  const dummy = new THREE.Object3D();
  let lastTerrainFactor = -1;
  let lastMediaTick = -1;

  const updateTrafficFleet = (fleet: InstancedModelFleet, agents: TrafficAgent[], t: number, scale: number, speedMult: number) => {
    for (let i = 0; i < agents.length; i++) {
      const v = agents[i];
      let vx = 0;
      let vz = 0;
      let rot = 0;
      if (v.mode === 'ring') {
        const ang = v.angle + t * v.speed * v.dir * speedMult;
        const r = v.radius + v.laneOffset;
        vx = Math.cos(ang) * r;
        vz = Math.sin(ang) * r;
        // Blender +Y car front maps to -Z in Three.js -> align heading cleanly!
        rot = -ang + (v.dir > 0 ? Math.PI : 0);
      } else if (v.mode === 'ns') {
        const span = 200;
        const cur = ((((v.pos + t * v.speed * v.dir * speedMult) + span / 2) % span) + span) % span - span / 2;
        vx = v.laneOffset;
        vz = cur;
        rot = v.dir > 0 ? Math.PI : 0;
      } else {
        const span = 200;
        const cur = ((((v.pos + t * v.speed * v.dir * speedMult) + span / 2) % span) + span) % span - span / 2;
        vx = cur;
        vz = v.laneOffset;
        rot = v.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      }
      dummy.position.set(vx, 0.06, vz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      fleet.setMatrixAt(i, dummy.matrix);
    }
    fleet.commit();
  };

  const update = (t: number, terrainFactor: number, buildFactor: number, aiOptimizeFactor: number) => {
    // 1. Real SRTM DEM Terrain Morph (2D flat Chengdu satellite -> real 3D Longquan Mountain relief!)
    if (Math.abs(terrainFactor - lastTerrainFactor) > 0.002) {
      lastTerrainFactor = terrainFactor;
      const e = easeOutCubic(terrainFactor);
      for (let i = 0; i < posAttr.count; i++) {
        posAttr.setY(i, targetHeights[i] * e);
      }
      posAttr.needsUpdate = true;
      terrainGeo.computeVertexNormals();
    }

    // Animate Jinjiang River physical water normal ripples
    assets.waterNormals.offset.y = -t * 0.08;
    assets.waterNormals.offset.x = Math.sin(t * 0.2) * 0.02;
    riverMesh.visible = terrainFactor > 0.05;
    roadGroup.visible = buildFactor > 0.02;

    // 2. Blender Sculpted Hero Landmarks grow smoothly out of Chengdu ground
    const show3D = buildFactor > 0.005;
    landmarksGroup.visible = show3D;
    if (show3D) {
      iocTowerGroup.scale.set(1, Math.max(0.001, easeOutCubic(buildFactor)), 1);
      twinGroup.scale.set(1, Math.max(0.001, easeOutCubic(clamp01((buildFactor - 0.1) / 0.9))), 1);
      gcModel.scale.set(1, Math.max(0.001, easeOutCubic(clamp01((buildFactor - 0.16) / 0.84))), 1);
      tvModel.scale.set(1, Math.max(0.001, easeOutCubic(clamp01((buildFactor - 0.08) / 0.92))), 1);
      anshunModel.scale.setScalar(Math.max(0.001, easeOutCubic(clamp01((buildFactor - 0.12) / 0.88))));

      if (Math.abs(t - lastMediaTick) > 0.07) {
        lastMediaTick = t;
        twinMedia.update(t, aiOptimizeFactor);
      }
    }

    // 3. 210+ Sculpted Blender Skyscrapers extrude smoothly
    towerFleets.forEach((fleet, fIdx) => {
      fleet.setVisible(show3D);
      if (!show3D) return;
      const list = towerPlacements[fIdx];
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        const delay = clamp01((b.dist - 18) / 96) * 0.42;
        const p = easeOutCubic(clamp01((buildFactor - delay) / (1 - delay)));
        dummy.position.set(b.x, 0, b.z);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.scale.set(b.w, Math.max(0.05, b.h * p), b.d);
        dummy.updateMatrix();
        fleet.setMatrixAt(i, dummy.matrix);
      }
      fleet.commit();
    });

    // Warm interior skyscraper windows brighten naturally as sun sets into golden twilight!
    const duskBoost = 0.45 + aiOptimizeFactor * 0.75;
    glassShaftBlue.emissiveIntensity = duskBoost;
    glassShaftGold.emissiveIntensity = duskBoost * 1.1;
    civicFacadeMat.emissiveIntensity = duskBoost * 0.95;

    // 4. Organic Blender Trees & Smart 5G Streetlights
    const propScale = easeOutCubic(clamp01((buildFactor - 0.15) / 0.85));
    treeFleet.setVisible(propScale > 0.02);
    lampFleet.setVisible(propScale > 0.02);
    if (propScale > 0.02) {
      for (let i = 0; i < treeCoords.length; i++) {
        const [tx, tz, ts] = treeCoords[i];
        dummy.position.set(tx, 0, tz);
        dummy.rotation.set(0, i * 1.3, 0);
        dummy.scale.setScalar(ts * propScale);
        dummy.updateMatrix();
        treeFleet.setMatrixAt(i, dummy.matrix);
      }
      treeFleet.commit();

      for (let i = 0; i < lampCoords.length; i++) {
        const [lx, lz, lr] = lampCoords[i];
        dummy.position.set(lx, 0, lz);
        dummy.rotation.set(0, lr, 0);
        dummy.scale.setScalar(0.85 * propScale);
        dummy.updateMatrix();
        lampFleet.setMatrixAt(i, dummy.matrix);
      }
      lampFleet.commit();
    }

    // 5. Real Sculpted Blender Vehicles cruising Chengdu roads
    const showTraffic = buildFactor > 0.25;
    sedanFleet.setVisible(showTraffic);
    busFleet.setVisible(showTraffic);
    truckFleet.setVisible(showTraffic);
    if (showTraffic) {
      const speedMult = 1 + aiOptimizeFactor * 0.35;
      updateTrafficFleet(sedanFleet, sedanAgents, t, 0.78, speedMult);
      updateTrafficFleet(busFleet, busAgents, t, 0.78, speedMult);
      updateTrafficFleet(truckFleet, truckAgents, t, 0.78, speedMult);
    }
  };

  const dispose = () => {
    twinMedia.texture.dispose();
    asphaltTexNS.dispose();
    asphaltTexEW.dispose();
    [pbrBlue, pbrGold, pbrStone, pbrRes].forEach((set) => {
      set.map.dispose();
      set.emissiveMap.dispose();
      set.roughnessMap.dispose();
    });
  };

  return { group, iocGlassFront, update, dispose };
}
