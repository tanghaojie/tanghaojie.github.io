import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { InstancedModelFleet, type LoadedCinemaAssets } from './assetsLoader';
import {
  createCommandScreenController,
  createDeskMonitorTexture,
  createSoftGlowTexture,
} from './textures';

export interface CommandHallHandle {
  group: THREE.Group;
  update: (t: number, interiorActivity: number, vrFactor: number) => void;
  dispose: () => void;
}

interface HoloVehicleSpec {
  axis: 'x' | 'z';
  lane: number;
  dir: number;
  speed: number;
  offset: number;
}

interface HoloPedSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  speed: number;
  phase: number;
}

function enableHallShadows(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
}

function applyHologramLook(obj: THREE.Object3D, colorHex: number, opacity = 0.42) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.55,
    roughness: 0.16,
    metalness: 0.25,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.isMesh) {
      m.material = mat;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });
}

export function createCommandHall(assets: LoadedCinemaAssets): CommandHallHandle {
  const group = new THREE.Group();
  // Positioned directly inside the panoramic upper floor of the Chengdu IOC Tower (Y = 24.2 .. 33.8)
  group.position.set(0, 24.2, 0);

  const glowTex = createSoftGlowTexture();

  // =========================================================================
  // 1. BLENDER 5.2 SCULPTED ARCHITECTURAL INTERIOR (Desks, 5-Star Chairs, Ceiling, Louvers, VR Pedestal)
  // =========================================================================
  const deskMonTex = createDeskMonitorTexture();
  const deskMonMat = new THREE.MeshStandardMaterial({
    map: deskMonTex,
    emissiveMap: deskMonTex,
    emissive: new THREE.Color(0x93c5fd),
    emissiveIntensity: 0.72,
    roughness: 0.18,
    metalness: 0.1,
  });
  const softLensMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    roughness: 0.15,
    metalness: 0.4,
  });

  const hallModel = assets.iocHall.clone(true);
  enableHallShadows(hallModel);
  hallModel.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name.includes('Mon_Screen')) {
      m.material = deskMonMat;
    } else if (m.name.includes('Ped_Lens') || m.name.includes('Ped_GlowRing')) {
      m.material = softLensMat;
    }
  });
  group.add(hallModel);

  // =========================================================================
  // 2. REAL PHYSICAL PLANAR MIRROR-REFLECTION DARK MARBLE FLOOR (Reflector.js!)
  // =========================================================================
  const reflectorGeo = new THREE.PlaneGeometry(19.0, 14.2);
  const mirrorFloor = new Reflector(reflectorGeo, {
    clipBias: 0.003,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x3b495e, // Subtle realistic dark-marble reflection attenuation
  });
  mirrorFloor.rotation.x = -Math.PI / 2;
  mirrorFloor.position.y = 0.005;
  group.add(mirrorFloor);

  // Translucent dark terrazzo glaze over mirror so reflections look like polished real stone, not a bathroom mirror!
  const stoneGlaze = new THREE.Mesh(
    new THREE.PlaneGeometry(19.0, 14.2),
    new THREE.MeshStandardMaterial({
      color: 0x090e17,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
      opacity: 0.72,
    })
  );
  stoneGlaze.rotation.x = -Math.PI / 2;
  stoneGlaze.position.y = 0.015;
  stoneGlaze.receiveShadow = true;
  group.add(stoneGlaze);

  // Studio Interior Architectural Spot/Point Lights (with real interior shadows!)
  const hallKeySpot = new THREE.SpotLight(0xfff1dc, 0, 28, Math.PI * 0.45, 0.6, 1.2);
  hallKeySpot.position.set(0, 8.9, 1.5);
  hallKeySpot.target.position.set(0, 0, 0.2);
  hallKeySpot.castShadow = true;
  hallKeySpot.shadow.mapSize.set(1024, 1024);
  hallKeySpot.shadow.bias = -0.0005;
  group.add(hallKeySpot, hallKeySpot.target);

  const screenFillLight = new THREE.PointLight(0x38bdf8, 0, 22);
  screenFillLight.position.set(0, 5.0, -3.2);
  group.add(screenFillLight);

  const holoGlowLight = new THREE.PointLight(0x63cfa1, 0, 12);
  holoGlowLight.position.set(0, 2.6, 0.5);
  group.add(holoGlowLight);

  // =========================================================================
  // 3. CURVED 32:9 ULTRA-WIDE MICRO-LED LEADERSHIP COCKPIT WALL (100% UN-MIRRORED)
  // =========================================================================
  const screenCtrl = createCommandScreenController();
  const arcRadius = 22;
  const arcTheta = 0.60; // Width 13.20, Height 3.7125 => EXACT 32:9 ratio!
  const screenH = (arcRadius * arcTheta * 9) / 32;
  const screenCenterY = 5.15;

  const screenGeo = new THREE.CylinderGeometry(
    arcRadius,
    arcRadius,
    screenH,
    48,
    1,
    true,
    Math.PI - arcTheta / 2,
    arcTheta
  );
  // Single X-inversion makes concave inner face read cleanly left-to-right (u=0 on -X left, u=1 on +X right)
  screenGeo.scale(-1, 1, 1);

  const screenMesh = new THREE.Mesh(
    screenGeo,
    new THREE.MeshBasicMaterial({
      map: screenCtrl.texture,
      side: THREE.DoubleSide,
    })
  );
  screenMesh.position.set(0, screenCenterY, 16.4); // Curve apex cleanly at Z ≈ -5.6
  group.add(screenMesh);

  // Brushed champagne-gold architectural bezel trim top & bottom
  const bezelGeo = new THREE.CylinderGeometry(
    arcRadius + 0.06,
    arcRadius + 0.06,
    0.09,
    48,
    1,
    true,
    Math.PI - arcTheta / 2 - 0.008,
    arcTheta + 0.016
  );
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0xd4a95e,
    metalness: 0.92,
    roughness: 0.2,
    side: THREE.DoubleSide,
  });
  const bezelTop = new THREE.Mesh(bezelGeo, bezelMat);
  bezelTop.position.set(0, screenCenterY + screenH / 2 + 0.045, 16.4);
  const bezelBot = new THREE.Mesh(bezelGeo, bezelMat);
  bezelBot.position.set(0, screenCenterY - screenH / 2 - 0.045, 16.4);
  group.add(bezelTop, bezelBot);

  // =========================================================================
  // 4. HOLOGRAPHIC VR CITY SANDBOX PROJECTION (BUILT WITH SCULPTED BLENDER PROPS!)
  // =========================================================================
  const holoVolume = new THREE.Group();
  holoVolume.position.set(0, 1.08, 0.5);
  group.add(holoVolume);

  // Soft volumetric upward optical projection cone
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.07,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const projCone = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 2.95, 2.25, 48, 1, true), coneMat);
  projCone.position.y = 1.12;
  holoVolume.add(projCone);

  // Translucent street intersection deck
  const streetDeck = new THREE.Mesh(
    new THREE.CircleGeometry(2.92, 48),
    new THREE.MeshBasicMaterial({
      color: 0x0b2540,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    })
  );
  streetDeck.rotation.x = -Math.PI / 2;
  streetDeck.position.y = 0.26;
  holoVolume.add(streetDeck);

  const roadMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
  });
  const roadX = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 1.2), roadMat);
  roadX.rotation.x = -Math.PI / 2;
  roadX.position.y = 0.275;
  const roadZ = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 5.5), roadMat);
  roadZ.rotation.x = -Math.PI / 2;
  roadZ.position.y = 0.28;
  holoVolume.add(roadX, roadZ);

  // Underground Municipal Lifeline Pipelines (Water = Blue, Gas = Amber, Power = Violet)
  const pipeDefs = [
    { y: 0.08, off: -0.22, col: 0x38bdf8 },
    { y: 0.13, off: 0.0, col: 0xf59e0b },
    { y: 0.08, off: 0.22, col: 0xa78bfa },
  ];
  pipeDefs.forEach((p) => {
    const pm = new THREE.MeshBasicMaterial({ color: p.col, transparent: true, opacity: 0.85 });
    const pNS = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 5.1, 8), pm);
    pNS.rotation.x = Math.PI / 2;
    pNS.position.set(p.off, p.y, 0);
    const pEW = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 5.1, 8), pm);
    pEW.rotation.z = Math.PI / 2;
    pEW.position.set(0, p.y, p.off);
    holoVolume.add(pNS, pEW);
  });

  // Miniature Holographic Sculpted Chengdu Landmarks inside VR Sandbox!
  const miniTwin1 = assets.twinTower.clone(true);
  miniTwin1.scale.setScalar(0.036);
  miniTwin1.position.set(1.32, 0.28, -1.35);
  applyHologramLook(miniTwin1, 0x38bdf8, 0.45);
  holoVolume.add(miniTwin1);

  const miniTwin2 = assets.twinTower.clone(true);
  miniTwin2.scale.setScalar(0.036);
  miniTwin2.position.set(1.92, 0.28, -1.35);
  applyHologramLook(miniTwin2, 0x38bdf8, 0.45);
  holoVolume.add(miniTwin2);

  const miniGC = assets.globalCenter.clone(true);
  miniGC.scale.setScalar(0.048);
  miniGC.position.set(-1.55, 0.28, 1.48);
  applyHologramLook(miniGC, 0x63cfa1, 0.42);
  holoVolume.add(miniGC);

  const mini339 = assets.tower339.clone(true);
  mini339.scale.setScalar(0.034);
  mini339.position.set(-1.45, 0.28, -1.45);
  applyHologramLook(mini339, 0xf2c97e, 0.48);
  holoVolume.add(mini339);

  const miniArch = assets.towerArchA.clone(true);
  miniArch.scale.set(0.65, 1.25, 0.65);
  miniArch.position.set(1.48, 0.28, 1.45);
  applyHologramLook(miniArch, 0x38bdf8, 0.38);
  holoVolume.add(miniArch);

  // Miniature Sculpted Blender Smart 5G Streetlights lining the VR intersection!
  const lampPts: Array<[number, number, number]> = [
    [-0.78, -0.78, 0], [0.78, -0.78, Math.PI], [-0.78, 0.78, 0], [0.78, 0.78, Math.PI],
    [-1.95, -0.76, 0], [1.95, 0.76, Math.PI],
  ];
  const miniLampFleet = new InstancedModelFleet(assets.smartStreetlamp, lampPts.length, false, false);
  const dummy = new THREE.Object3D();
  lampPts.forEach(([lx, lz, rot], idx) => {
    dummy.position.set(lx, 0.28, lz);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(0.13);
    dummy.updateMatrix();
    miniLampFleet.setMatrixAt(idx, dummy.matrix);
  });
  miniLampFleet.commit();
  holoVolume.add(miniLampFleet.group);

  // Real Sculpted Blender Miniature Sedans, Buses & Trucks cruising the VR Sandbox!
  const vrSedans: HoloVehicleSpec[] = [
    { axis: 'x', lane: 0.24, dir: 1, speed: 0.95, offset: -1.6 },
    { axis: 'x', lane: -0.24, dir: -1, speed: 1.05, offset: 1.4 },
    { axis: 'z', lane: 0.24, dir: 1, speed: 0.92, offset: -1.8 },
    { axis: 'z', lane: -0.24, dir: -1, speed: 1.12, offset: 1.7 },
    { axis: 'x', lane: 0.42, dir: 1, speed: 1.18, offset: 0.5 },
    { axis: 'z', lane: -0.42, dir: -1, speed: 1.15, offset: -0.4 },
  ];
  const vrBuses: HoloVehicleSpec[] = [
    { axis: 'x', lane: 0.24, dir: 1, speed: 0.72, offset: 0.6 },
    { axis: 'z', lane: 0.24, dir: 1, speed: 0.68, offset: 0.7 },
  ];
  const vrTrucks: HoloVehicleSpec[] = [
    { axis: 'x', lane: -0.24, dir: -1, speed: 0.78, offset: -0.9 },
    { axis: 'z', lane: -0.24, dir: -1, speed: 0.82, offset: -0.7 },
  ];

  const vrSedanFleet = new InstancedModelFleet(assets.carSedan, vrSedans.length, false, false);
  const vrBusFleet = new InstancedModelFleet(assets.cityBus, vrBuses.length, false, false);
  const vrTruckFleet = new InstancedModelFleet(assets.deliveryTruck, vrTrucks.length, false, false);
  holoVolume.add(vrSedanFleet.group, vrBusFleet.group, vrTruckFleet.group);

  // Real Sculpted Blender Articulated Humanoid Pedestrians strictly on sidewalks & crosswalks!
  const vrPeds: HoloPedSpec[] = [];
  const pedRoutes: Array<[number, number, number, number]> = [
    [-2.25, 0.72, 2.25, 0.72],
    [2.25, -0.72, -2.25, -0.72],
    [0.72, -2.25, 0.72, 2.25],
    [-0.72, 2.25, -0.72, -2.25],
    [-0.74, 0.74, 0.74, 0.74],
    [0.74, -0.74, -0.74, -0.74],
  ];
  for (let i = 0; i < 24; i++) {
    const [x0, z0, x1, z1] = pedRoutes[i % pedRoutes.length];
    const jitter = ((i % 3) - 1) * 0.04;
    vrPeds.push({
      x0: x0 + jitter,
      z0: z0 + jitter,
      x1: x1 + jitter,
      z1: z1 + jitter,
      speed: 0.14 + (i % 4) * 0.03,
      phase: (i * 0.39) % 1,
    });
  }
  const vrPedFleet = new InstancedModelFleet(assets.humanFigure, vrPeds.length, false, false);
  holoVolume.add(vrPedFleet.group);

  // Rising IoT Big Data Telemetry Particles above VR Sandbox
  const dataCount = 200;
  const dataPos = new Float32Array(dataCount * 3);
  const dataSeeds = new Float32Array(dataCount * 3);
  for (let i = 0; i < dataCount; i++) {
    const a = (i * 2.3999) % (Math.PI * 2);
    const r = Math.sqrt((i % 73) / 73) * 2.6;
    dataSeeds[i * 3] = Math.cos(a) * r;
    dataSeeds[i * 3 + 1] = (i % 19) / 19;
    dataSeeds[i * 3 + 2] = Math.sin(a) * r;
  }
  const dataGeo = new THREE.BufferGeometry();
  dataGeo.setAttribute('position', new THREE.BufferAttribute(dataPos, 3));
  const holoDataPoints = new THREE.Points(
    dataGeo,
    new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.095,
      map: glowTex,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  holoVolume.add(holoDataPoints);

  let lastScreenTick = -1;

  const animateVRVehicles = (fleet: InstancedModelFleet, specs: HoloVehicleSpec[], t: number, scale: number) => {
    for (let i = 0; i < specs.length; i++) {
      const v = specs[i];
      const span = 4.8;
      const cur = ((((v.offset + t * v.speed * v.dir) + span / 2) % span) + span) % span - span / 2;
      if (v.axis === 'x') {
        dummy.position.set(cur, 0.285, v.lane);
        dummy.rotation.set(0, v.dir > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      } else {
        dummy.position.set(v.lane, 0.285, cur);
        dummy.rotation.set(0, v.dir > 0 ? Math.PI : 0, 0);
      }
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      fleet.setMatrixAt(i, dummy.matrix);
    }
    fleet.commit();
  };

  const update = (t: number, interiorActivity: number, vrFactor: number) => {
    const visible = interiorActivity > 0.01;
    group.visible = visible;
    if (!visible) return;

    // Smooth physical interior illumination
    hallKeySpot.intensity = interiorActivity * 75;
    screenFillLight.intensity = interiorActivity * 20;
    holoGlowLight.intensity = interiorActivity * vrFactor * 16;

    // Update live 32:9 IOC Cockpit Screen
    if (Math.abs(t - lastScreenTick) > 0.07) {
      lastScreenTick = t;
      screenCtrl.update(t);
    }

    const vf = Math.max(0.01, vrFactor);
    holoVolume.scale.set(1, vf, 1);
    coneMat.opacity = 0.075 * vf;

    // Animate Blender miniature vehicles & articulated pedestrians
    animateVRVehicles(vrSedanFleet, vrSedans, t, 0.11);
    animateVRVehicles(vrBusFleet, vrBuses, t, 0.105);
    animateVRVehicles(vrTruckFleet, vrTrucks, t, 0.105);

    for (let i = 0; i < vrPeds.length; i++) {
      const p = vrPeds[i];
      const cycle = (p.phase + t * p.speed) % 2;
      const u = cycle <= 1 ? cycle : 2 - cycle;
      const px = p.x0 + (p.x1 - p.x0) * u;
      const pz = p.z0 + (p.z1 - p.z0) * u;
      const dx = (p.x1 - p.x0) * (cycle <= 1 ? 1 : -1);
      const dz = (p.z1 - p.z0) * (cycle <= 1 ? 1 : -1);
      const bob = Math.abs(Math.sin(t * 7.5 + p.phase * 10)) * 0.014;
      dummy.position.set(px, 0.28 + bob, pz);
      dummy.rotation.set(0, Math.atan2(dx, dz), 0);
      dummy.scale.setScalar(0.115);
      dummy.updateMatrix();
      vrPedFleet.setMatrixAt(i, dummy.matrix);
    }
    vrPedFleet.commit();

    // Rising Big Data telemetry streams
    const attr = holoDataPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < dataCount; i++) {
      const sx = dataSeeds[i * 3];
      const sp = dataSeeds[i * 3 + 1];
      const sz = dataSeeds[i * 3 + 2];
      const rise = (sp + t * 0.3) % 1;
      arr[i * 3] = sx * (1 - rise * 0.25);
      arr[i * 3 + 1] = 0.3 + rise * 2.1;
      arr[i * 3 + 2] = sz * (1 - rise * 0.25);
    }
    attr.needsUpdate = true;
  };

  const dispose = () => {
    screenCtrl.texture.dispose();
    deskMonTex.dispose();
    glowTex.dispose();
    mirrorFloor.dispose();
  };

  return { group, update, dispose };
}
