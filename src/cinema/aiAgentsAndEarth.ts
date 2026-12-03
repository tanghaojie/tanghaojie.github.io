import * as THREE from 'three';
import type { LoadedCinemaAssets } from './assetsLoader';
import {
  createAgentHudTexture,
  createCloudPuffTexture,
} from './textures';

export interface AgentsAndEarthHandle {
  agentsGroup: THREE.Group;
  cloudsGroup: THREE.Group;
  earthGroup: THREE.Group;
  update: (
    t: number,
    camera: THREE.PerspectiveCamera,
    agentFactor: number,
    aiEvolveFactor: number,
    cloudFactor: number,
    earthFactor: number
  ) => void;
  dispose: () => void;
}

interface AgentActor {
  root: THREE.Group;
  body: THREE.Object3D;
  gyroRing: THREE.Object3D | null;
  beam: THREE.Mesh;
  hudSprite: THREE.Sprite;
  homePos: THREE.Vector3;
  phase: number;
  commandCurve: THREE.CatmullRomCurve3;
  commandLine: THREE.Line;
  commandOrb: THREE.Mesh;
}

interface SatelliteActor {
  root: THREE.Object3D;
  orbitRadius: number;
  speed: number;
  phase: number;
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(v: number) {
  const x = clamp01(v);
  return 1 - Math.pow(1 - x, 3);
}

/**
 * Convert geographic (lat, lon) in degrees to 3D Cartesian coordinate on Three.js SphereGeometry
 */
function latLonToVec3(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

export function createAgentsAndEarth(assets: LoadedCinemaAssets): AgentsAndEarthHandle {
  const cloudPuffTex = createCloudPuffTexture();
  const disposableTextures: THREE.Texture[] = [cloudPuffTex];

  // =========================================================================
  // 1. BLENDER SCULPTED INDUSTRIAL-DESIGN AI AGENT DRONE SWARM OVER CHENGDU
  // =========================================================================
  const agentsGroup = new THREE.Group();
  const agentActors: AgentActor[] = [];

  const agentSpecs = [
    {
      code: 'TRAFFIC_AGENT',
      title: '交通调度智能体',
      cmd: '天府大道绿波配时优化 +18%',
      accent: '#38bdf8',
      accentHex: 0x38bdf8,
      home: new THREE.Vector3(-24, 58, 12),
      target: new THREE.Vector3(0, 1.5, 42),
    },
    {
      code: 'CITY_TWIN_AI',
      title: '金融城孪生智能体',
      cmd: '双塔楼宇集群能耗调控 -11%',
      accent: '#f2c97e',
      accentHex: 0xf2c97e,
      home: new THREE.Vector3(24, 62, 42),
      target: new THREE.Vector3(10.2, 40, 56),
    },
    {
      code: 'IOT_DATA_AGENT',
      title: '时空感知智能体',
      cmd: 'IoTDB 124.8万终端实时解析',
      accent: '#63cfa1',
      accentHex: 0x63cfa1,
      home: new THREE.Vector3(38, 56, -4),
      target: new THREE.Vector3(44, 34, -12),
    },
    {
      code: 'DISPATCH_AGENT',
      title: '一网统管指挥体',
      cmd: '秒级事件研判 · 自动工单闭环',
      accent: '#a78bfa',
      accentHex: 0xa78bfa,
      home: new THREE.Vector3(-14, 55, 52),
      target: new THREE.Vector3(-29, 10, 72),
    },
    {
      code: 'CYBER_AI_FORGE',
      title: 'CoAIForge 协同中枢',
      cmd: '多智能体工具调用与全域决策',
      accent: '#f59e0b',
      accentHex: 0xf59e0b,
      home: new THREE.Vector3(6, 72, 16),
      target: new THREE.Vector3(0, 36, 0),
    },
  ];

  agentSpecs.forEach((spec, idx) => {
    const root = new THREE.Group();
    root.position.copy(spec.home);

    // Clone our sculpted Blender 5.2 ceramic/titanium AI Agent Drone!
    const body = assets.aiAgentDrone.clone(true);
    body.scale.setScalar(1.35);
    // Tint its glowing belt & eye ring to match each Agent's domain role
    const roleGlow = new THREE.MeshStandardMaterial({
      color: spec.accentHex,
      emissive: spec.accentHex,
      emissiveIntensity: 3.2,
      roughness: 0.15,
    });
    body.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        if (m.name.includes('Glow') || m.name.includes('EyeRing') || m.name.includes('Gyro_Node')) {
          m.material = roleGlow;
        }
      }
    });
    root.add(body);

    const gyroRing = body.getObjectByName('GyroRingOuter') ?? null;

    // Delicate physical downward optical scan cone
    const beamGeo = new THREE.ConeGeometry(6.8, 34, 28, 1, true);
    beamGeo.translate(0, -17, 0);
    const beam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        color: spec.accentHex,
        transparent: true,
        opacity: 0.085,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    root.add(beam);

    // Crisp translucent Holographic Command Status Card above the drone
    const hudTex = createAgentHudTexture(spec.code, spec.title, spec.cmd, spec.accent);
    disposableTextures.push(hudTex);
    const hudSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: hudTex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      })
    );
    hudSprite.position.set(0, 6.6, 0);
    hudSprite.scale.set(16.8, 6.3, 1);
    root.add(hudSprite);

    agentsGroup.add(root);

    // Command Dispatch Light Arc firing from Agent down to Chengdu Landmark
    const mid = new THREE.Vector3().addVectors(spec.home, spec.target).multiplyScalar(0.5);
    mid.y += 10;
    const commandCurve = new THREE.CatmullRomCurve3([spec.home.clone(), mid, spec.target.clone()]);
    const commandLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(commandCurve.getPoints(42)),
      new THREE.LineBasicMaterial({
        color: spec.accentHex,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
      })
    );
    agentsGroup.add(commandLine);

    const commandOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    agentsGroup.add(commandOrb);

    agentActors.push({
      root,
      body,
      gyroRing,
      beam,
      hudSprite,
      homePos: spec.home.clone(),
      phase: idx * 1.25,
      commandCurve,
      commandLine,
      commandOrb,
    });
  });

  // Inter-Agent Collaborative Neural Mesh Lines
  const meshVerts = new Float32Array(agentActors.length * (agentActors.length - 1) * 3);
  const interAgentGeo = new THREE.BufferGeometry();
  interAgentGeo.setAttribute('position', new THREE.BufferAttribute(meshVerts, 3));
  const interAgentLines = new THREE.LineSegments(
    interAgentGeo,
    new THREE.LineBasicMaterial({
      color: 0xf2c97e,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
    })
  );
  agentsGroup.add(interAgentLines);

  // Subtle Expanding City Neural Canopy Lattice during AI Evolution climax
  const cityCanopy = new THREE.Mesh(
    new THREE.SphereGeometry(96, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    })
  );
  cityCanopy.position.set(0, 2, 16);
  agentsGroup.add(cityCanopy);

  // =========================================================================
  // 2. VOLUMETRIC ALTITUDE CLOUD VEIL (Chengdu Atmosphere -> Orbital Space)
  // =========================================================================
  const cloudsGroup = new THREE.Group();
  const cloudSprites: Array<{ sprite: THREE.Sprite; baseX: number; speed: number }> = [];
  for (let i = 0; i < 40; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudPuffTex,
        color: 0xeef6ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const angle = (i / 40) * Math.PI * 2;
    const rad = 14 + (i % 7) * 26;
    const bx = Math.cos(angle) * rad;
    const by = 114 + (i % 5) * 18;
    const bz = Math.sin(angle) * rad + 28;
    sp.position.set(bx, by, bz);
    const sc = 46 + (i % 4) * 20;
    sp.scale.set(sc * 1.5, sc * 0.82, 1);
    cloudsGroup.add(sp);
    cloudSprites.push({ sprite: sp, baseX: bx, speed: 1.2 + (i % 3) });
  }

  // =========================================================================
  // 3. REAL PHOTOGRAPHIC NASA 2K PLANET EARTH + RAYLEIGH ATMOSPHERE + BLENDER SATELLITES
  // =========================================================================
  const earthGroup = new THREE.Group();
  earthGroup.position.set(0, 260, -140);

  const EARTH_R = 112;
  const planetSpinGroup = new THREE.Group();
  // Orient Planet Earth so China & Chengdu (104.06°E, 30.67°N) face majestically toward the ascending camera!
  planetSpinGroup.rotation.y = -(104.06 + 90) * (Math.PI / 180);
  planetSpinGroup.rotation.x = 0.28;
  earthGroup.add(planetSpinGroup);

  // REAL NASA Blue Marble + Topographic Normal Relief + Ocean Specular Sun Glint + Black Marble City Lights!
  const earthSphere = new THREE.Mesh(
    new THREE.SphereGeometry(EARTH_R, 96, 64),
    new THREE.MeshPhongMaterial({
      map: assets.earthDay,
      normalMap: assets.earthNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      specularMap: assets.earthSpecular,
      specular: new THREE.Color(0x4b749f),
      shininess: 26,
      emissiveMap: assets.earthLights,
      emissive: new THREE.Color(0xffd27d),
      emissiveIntensity: 1.45,
    })
  );
  planetSpinGroup.add(earthSphere);

  // REAL NASA Global Weather Cloud Layer
  const earthClouds = new THREE.Mesh(
    new THREE.SphereGeometry(EARTH_R + 1.4, 72, 48),
    new THREE.MeshStandardMaterial({
      map: assets.earthClouds,
      transparent: true,
      opacity: 0.72,
      roughness: 0.92,
      depthWrite: false,
    })
  );
  planetSpinGroup.add(earthClouds);

  // Two-layer photorealistic Rayleigh Fresnel Blue Atmospheric Scattering
  const innerAtmosMat = new THREE.ShaderMaterial({
    uniforms: {
      uGlowColor: { value: new THREE.Color(0x52b6ff) },
      uIntensity: { value: 0.68 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uGlowColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(dot(vNormal, vViewDir), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 3.6);
        gl_FragColor = vec4(uGlowColor, fresnel * uIntensity);
      }
    `,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  earthGroup.add(new THREE.Mesh(new THREE.SphereGeometry(EARTH_R + 2.1, 64, 48), innerAtmosMat));

  const atmosMat = new THREE.ShaderMaterial({
    uniforms: {
      uGlowColor: { value: new THREE.Color(0x3ba6ff) },
      uIntensity: { value: 0.9 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uGlowColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float facing = clamp(dot(-vNormal, vViewDir), 0.0, 1.0);
        float glow = pow(facing, 4.8) * smoothstep(0.0, 0.45, facing) * 2.1;
        gl_FragColor = vec4(uGlowColor, clamp(glow * uIntensity, 0.0, 0.68));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  earthGroup.add(new THREE.Mesh(new THREE.SphereGeometry(EARTH_R + 14.5, 64, 48), atmosMat));

  // Global Geodesic Intelligence Arcs radiating from Chengdu (104.06°E, 30.67°N) across Earth!
  const chengduPt = latLonToVec3(30.67, 104.06, EARTH_R + 0.9);
  const chengduBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(1.85, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
  );
  chengduBeacon.position.copy(chengduPt);
  planetSpinGroup.add(chengduBeacon);

  const worldHubs: Array<[number, number]> = [
    [39.9, 116.4],   // Beijing
    [31.2, 121.5],   // Shanghai
    [35.7, 139.7],   // Tokyo
    [1.35, 103.8],   // Singapore
    [25.2, 55.3],    // Dubai
    [51.5, -0.1],    // London
    [48.8, 2.3],     // Paris
    [55.7, 37.6],    // Moscow
    [-33.8, 151.2],  // Sydney
    [37.7, -122.4],  // Silicon Valley
    [40.7, -74.0],   // New York
    [28.6, 77.2],    // Delhi
  ];

  const globalArcs: Array<{ curve: THREE.QuadraticBezierCurve3; orb: THREE.Mesh; speed: number; offset: number }> = [];
  worldHubs.forEach(([lat, lon], idx) => {
    const endPt = latLonToVec3(lat, lon, EARTH_R + 0.9);
    const mid = new THREE.Vector3().addVectors(chengduPt, endPt).multiplyScalar(0.5);
    const dist = chengduPt.distanceTo(endPt);
    mid.normalize().multiplyScalar(EARTH_R + 13 + dist * 0.23);

    const curve = new THREE.QuadraticBezierCurve3(chengduPt, mid, endPt);
    planetSpinGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)),
        new THREE.LineBasicMaterial({
          color: idx % 2 === 0 ? 0xf2c97e : 0x38bdf8,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
        })
      )
    );

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    planetSpinGroup.add(orb);
    globalArcs.push({ curve, orb, speed: 0.28 + (idx % 4) * 0.07, offset: idx * 0.13 });
  });

  // 4 BLENDER SCULPTED AEROSPACE SATELLITES (Gold Kapton Bus + Segmented Solar Wings + Parabolic Dish!)
  const satellites: SatelliteActor[] = [];
  const satConfigs = [
    { r: EARTH_R + 28, inc: 0.42, asc: 0.2, speed: 0.34, phase: 0.3 },
    { r: EARTH_R + 36, inc: -0.58, asc: 1.4, speed: 0.28, phase: 2.1 },
    { r: EARTH_R + 32, inc: 0.92, asc: -0.8, speed: 0.31, phase: 4.0 },
    { r: EARTH_R + 42, inc: 0.18, asc: 2.4, speed: 0.23, phase: 5.2 },
  ];

  satConfigs.forEach((sc) => {
    const trackGroup = new THREE.Group();
    trackGroup.rotation.y = sc.asc;
    trackGroup.rotation.x = sc.inc;

    const trackRing = new THREE.Mesh(
      new THREE.TorusGeometry(sc.r, 0.18, 8, 128),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
      })
    );
    trackRing.rotation.x = Math.PI / 2;
    trackGroup.add(trackRing);
    earthGroup.add(trackGroup);

    const satModel = assets.orbitalSatellite.clone(true);
    satModel.scale.setScalar(1.18);
    trackGroup.add(satModel);

    satellites.push({
      root: satModel,
      orbitRadius: sc.r,
      speed: sc.speed,
      phase: sc.phase,
    });
  });

  // Realistic Orbital Solar Keylight + Subtle Space Earthshine Rim
  const orbitalSun = new THREE.DirectionalLight(0xfff6e5, 0);
  orbitalSun.position.set(240, 290, 260);
  earthGroup.add(orbitalSun);

  const update = (
    t: number,
    _camera: THREE.PerspectiveCamera,
    agentFactor: number,
    aiEvolveFactor: number,
    cloudFactor: number,
    earthFactor: number
  ) => {
    // 1. Update Blender AI Agent Drones over Chengdu
    agentsGroup.visible = agentFactor > 0.01;
    if (agentsGroup.visible) {
      const deploy = easeOutCubic(agentFactor);
      const posAttr = interAgentLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;

      agentActors.forEach((ag, idx) => {
        const hoverY = Math.sin(t * 1.7 + ag.phase) * 1.6;
        const hoverX = Math.cos(t * 0.72 + ag.phase) * 2.0;
        ag.root.position.set(
          ag.homePos.x + hoverX,
          ag.homePos.y + hoverY + (1 - deploy) * 28,
          ag.homePos.z
        );
        ag.root.scale.setScalar(Math.max(0.01, deploy));
        ag.body.rotation.y = Math.sin(t * 0.65 + idx) * 0.45;
        if (ag.gyroRing) {
          ag.gyroRing.rotation.y = t * 1.5 + idx;
          ag.gyroRing.rotation.x = Math.sin(t * 0.9 + idx) * 0.35;
        }

        (ag.beam.material as THREE.MeshBasicMaterial).opacity =
          deploy * (0.075 + Math.sin(t * 2.2 + idx) * 0.025);
        ag.hudSprite.material.opacity = deploy * 0.95;

        (ag.commandLine.material as THREE.LineBasicMaterial).opacity = deploy * 0.5;
        const uCmd = (t * 0.52 + idx * 0.19) % 1;
        ag.commandCurve.getPoint(uCmd, ag.commandOrb.position);
        ag.commandOrb.visible = deploy > 0.25;
      });

      let vIdx = 0;
      for (let i = 0; i < agentActors.length; i++) {
        for (let j = i + 1; j < agentActors.length; j++) {
          const pA = agentActors[i].root.position;
          const pB = agentActors[j].root.position;
          arr[vIdx++] = pA.x;
          arr[vIdx++] = pA.y;
          arr[vIdx++] = pA.z;
          arr[vIdx++] = pB.x;
          arr[vIdx++] = pB.y;
          arr[vIdx++] = pB.z;
        }
      }
      posAttr.needsUpdate = true;
      (interAgentLines.material as THREE.LineBasicMaterial).opacity = deploy * 0.4;

      (cityCanopy.material as THREE.MeshBasicMaterial).opacity = aiEvolveFactor * 0.14;
      cityCanopy.rotation.y = t * 0.08;
      cityCanopy.scale.setScalar(0.76 + aiEvolveFactor * 0.32);
    }

    // 2. Update Volumetric Cloud Transition Veil
    cloudsGroup.visible = cloudFactor > 0.01;
    if (cloudsGroup.visible) {
      cloudSprites.forEach((c) => {
        c.sprite.position.x = c.baseX + Math.sin(t * 0.22 + c.speed) * 9;
        c.sprite.material.opacity = cloudFactor * 0.54;
      });
    }

    // 3. Update Photorealistic NASA 2K Planet Earth & Blender Aerospace Satellites
    earthGroup.visible = earthFactor > 0.005;
    if (earthGroup.visible) {
      const ef = easeOutCubic(earthFactor);
      earthGroup.scale.setScalar(0.46 + ef * 0.54);
      orbitalSun.intensity = ef * 3.1;

      planetSpinGroup.rotation.y = -(104.06 + 90) * (Math.PI / 180) + (t - 23.0) * 0.048;
      earthClouds.rotation.y = t * 0.022;
      atmosMat.uniforms.uIntensity.value = ef * 0.9;
      innerAtmosMat.uniforms.uIntensity.value = ef * 0.68;

      chengduBeacon.scale.setScalar(0.9 + Math.sin(t * 4) * 0.24);
      globalArcs.forEach((ga) => {
        const u = (t * ga.speed + ga.offset) % 1;
        ga.curve.getPoint(u, ga.orb.position);
      });

      satellites.forEach((sat) => {
        const ang = sat.phase + t * sat.speed;
        sat.root.position.set(
          Math.cos(ang) * sat.orbitRadius,
          0,
          Math.sin(ang) * sat.orbitRadius
        );
        // Point parabolic antenna dish straight down toward Earth center!
        sat.root.lookAt(0, 0, 0);
        sat.root.rotateX(Math.PI / 2);
      });
    }
  };

  const dispose = () => {
    disposableTextures.forEach((tx) => tx.dispose());
  };

  return { agentsGroup, cloudsGroup, earthGroup, update, dispose };
}
