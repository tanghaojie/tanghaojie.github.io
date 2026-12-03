<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { useLang } from '../i18n/useLang';
import { loadAllCinemaAssets, type LoadedCinemaAssets } from '../cinema/assetsLoader';
import { createChengduWorld, type ChengduWorldHandle } from '../cinema/chengduWorld';
import { createCommandHall, type CommandHallHandle } from '../cinema/commandHall';
import { createAgentsAndEarth, type AgentsAndEarthHandle } from '../cinema/aiAgentsAndEarth';
import { createSoftGlowTexture } from '../cinema/textures';
import { EvolutionFilmScore } from '../cinema/score';

const props = withDefaults(
  defineProps<{
    autoStart?: boolean;
  }>(),
  {
    autoStart: true,
  }
);

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const { isZh } = useLang();

const canvasHostRef = ref<HTMLElement | null>(null);
const isLoading = ref(true);
const loadError = ref<string | null>(null);
const isPlaying = ref(false);
const isMuted = ref(false);
const audioBlocked = ref(false);
const hasStarted = ref(false);
const currentTime = ref(0);
const isFinished = ref(false);
const isScrubbing = ref(false);

const DURATION = 30.0;

const progressPercent = computed(() => Math.min(100, (currentTime.value / DURATION) * 100));
const formattedTime = computed(() => {
  const s = Math.floor(currentTime.value);
  return `00:${String(s).padStart(2, '0')}`;
});

// =========================================================================
// CONTINUOUS ONE-TAKE DIRECTOR CAMERA KEYFRAMES (Chengdu 2D -> 3D -> Hall -> Agents -> Earth)
// =========================================================================
interface CamKeyframe {
  t: number;
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

const CAM_KEYFRAMES: CamKeyframe[] = [
  // 0.0s..3.4s: Real 2D Chengdu Satellite Map top-down aerial view
  { t: 0.0, pos: [0, 232, 4], target: [0, 0, 0], fov: 44 },
  { t: 3.4, pos: [0, 178, 22], target: [0, 0, 10], fov: 44 },
  // 3.4s..7.8s: Tilt smoothly into golden-hour 3D Chengdu (SRTM Longquan Mts + Blender Landmarks + Traffic)
  { t: 6.4, pos: [48, 52, 108], target: [0, 16, 26], fov: 45 },
  // Smooth glide straight into IOC Tower panoramic upper glass curtain wall (Z=+7.45, Y=29.2)
  { t: 8.1, pos: [2.4, 29.5, 20.0], target: [0, 29.2, -5.6], fov: 48 },
  // 9.5s..11.4s: Inside Blender IOC Command Hall framing full 32:9 Curved LED Cockpit & reflective marble floor!
  { t: 9.5, pos: [0.0, 29.3, 6.2], target: [0, 29.1, -5.6], fov: 60 },
  { t: 11.4, pos: [-2.8, 29.0, 5.8], target: [0.2, 29.0, -5.4], fov: 58 },
  // 13.0s..15.1s: Elevated 35° look-down around the Blender VR Holographic Sandbox Table (cars, buses, people, pipes!)
  { t: 13.0, pos: [3.6, 28.5, 4.1], target: [0, 25.8, 0.5], fov: 48 },
  { t: 15.1, pos: [-2.8, 28.6, 4.7], target: [0, 26.0, 0.5], fov: 48 },
  // 16.9s: Glide cleanly BACK OUT through the panoramic glass facade above Chengdu's 3D skyline
  { t: 16.9, pos: [10, 44, 38], target: [0, 44, 18], fov: 46 },
  // 19.6s..22.3s: Above Chengdu's dusk skyline -> 5 Blender AI Agent Drones analyzing & commanding the city
  { t: 19.6, pos: [-46, 79, 98], target: [4, 48, 24], fov: 46 },
  { t: 22.3, pos: [42, 96, 102], target: [0, 42, 18], fov: 46 },
  // 24.6s: Ascending through sunlit volumetric cloud layers into deep orbital space
  { t: 24.6, pos: [16, 174, 154], target: [0, 224, -85], fov: 45 },
  // 27.2s..30.0s: Real NASA 2K Planet Earth + Atmospheric Rayleigh Scattering + Blender Aerospace Satellites!
  { t: 27.2, pos: [14, 268, 212], target: [0, 260, -140], fov: 44 },
  { t: 30.0, pos: [-28, 280, 234], target: [0, 260, -140], fov: 44 },
];

// =========================================================================
// THREE.JS PHYSICAL RENDERING PIPELINE (Sky + PMREM + PCFSoftShadows + Bloom)
// =========================================================================
let renderer: THREE.WebGLRenderer | null = null;
let composer: EffectComposer | null = null;
let bloomPass: UnrealBloomPass | null = null;
let pmrem: THREE.PMREMGenerator | null = null;
let envRT: THREE.WebGLRenderTarget | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let skyDome: THREE.Mesh | null = null;
let skyMat: THREE.ShaderMaterial | null = null;

let loadedAssets: LoadedCinemaAssets | null = null;
let chengduWorld: ChengduWorldHandle | null = null;
let commandHall: CommandHallHandle | null = null;
let agentsAndEarth: AgentsAndEarthHandle | null = null;
let spaceStars: THREE.Points | null = null;
let starGlowTex: THREE.CanvasTexture | null = null;

let sunKeyLight: THREE.DirectionalLight | null = null;
let hemiLight: THREE.HemisphereLight | null = null;
let fillLight: THREE.DirectionalLight | null = null;

const score = new EvolutionFilmScore();

let rafId = 0;
let lastTimestamp = 0;
let isDisposed = false;
const mouseNorm = { x: 0, y: 0 };
const smoothMouse = { x: 0, y: 0 };

const dayZenith = new THREE.Color(0x112b54);
const dayHorizon = new THREE.Color(0xc8956c);
const duskZenith = new THREE.Color(0x061024);
const duskHorizon = new THREE.Color(0x283e61);
const spaceBgColor = new THREE.Color(0x02040a);
const tmpZenith = new THREE.Color();
const tmpHorizon = new THREE.Color();
const tmpPosA = new THREE.Vector3();
const tmpPosB = new THREE.Vector3();
const tmpTgtA = new THREE.Vector3();
const tmpTgtB = new THREE.Vector3();

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function createCalibratedPhysicalSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: dayZenith.clone() },
      uHorizon: { value: dayHorizon.clone() },
      uSunDir: { value: new THREE.Vector3(0.65, 0.24, 0.72).normalize() },
      uSunColor: { value: new THREE.Color(0xffd296) },
      uSunStrength: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunStrength;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        // Smooth physical Rayleigh sky vertical gradient (horizon haze -> deep azure zenith)
        vec3 sky = mix(uHorizon, uZenith, pow(h, 0.48));
        // Subtle Mie solar scatter glow + soft sun disc near horizon
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float mieHalo = pow(sunDot, 12.0) * 0.42 * uSunStrength;
        float sunCore = pow(sunDot, 220.0) * 1.15 * uSunStrength;
        sky += uSunColor * (mieHalo + sunCore);
        // Subtle natural high-altitude wispy cloud banding
        float band = sin(dir.x * 11.0 + dir.z * 7.0) * sin(dir.x * 5.0 - dir.z * 9.0);
        float cloudMask = smoothstep(0.05, 0.35, h) * (1.0 - smoothstep(0.35, 0.78, h)) * smoothstep(0.25, 0.85, band);
        sky = mix(sky, mix(uHorizon, uSunColor, 0.35) * 1.08, cloudMask * 0.14 * uSunStrength);
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1650, 48, 32), mat);
  return { mesh, mat };
}

async function initPhysicalCinema() {
  const host = canvasHostRef.value;
  if (!host) return;

  try {
    loadedAssets = await loadAllCinemaAssets();
    if (isDisposed) return;
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Failed to load 3D physical assets';
    isLoading.value = false;
    return;
  }

  const w = Math.max(320, host.clientWidth);
  const h = Math.max(200, host.clientHeight);

  scene = new THREE.Scene();
  scene.background = dayHorizon.clone();
  scene.fog = new THREE.FogExp2(0x4b5c78, 0.0022);

  camera = new THREE.PerspectiveCamera(44, w / h, 0.25, 2400);
  camera.position.set(0, 232, 4);
  camera.lookAt(0, 0, 0);

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.innerHTML = '';
  host.appendChild(renderer.domElement);

  // CALIBRATED GOLDEN-BLUE PHYSICAL SKY DOME + REALISTIC STUDIO PMREM REFLECTIONS
  const skyBuilt = createCalibratedPhysicalSky();
  skyDome = skyBuilt.mesh;
  skyMat = skyBuilt.mat;
  scene.add(skyDome);

  pmrem = new THREE.PMREMGenerator(renderer);
  envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.42; // Crisp dark-glass & titanium reflections WITHOUT white washout!

  // Post-Processing: Crisp RenderPass + Subtle Physical Glare Bloom + ACES OutputPass
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.24, 0.44, 0.88);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  // Dramatic Golden-Hour Physical Sun (High contrast 10:1 key-to-fill ratio -> CRISP LONG REAL SHADOWS!)
  hemiLight = new THREE.HemisphereLight(0x6b9bd2, 0x161d29, 0.36);
  scene.add(hemiLight);

  sunKeyLight = new THREE.DirectionalLight(0xffd29d, 3.35);
  sunKeyLight.position.set(145, 76, 110);
  sunKeyLight.castShadow = true;
  sunKeyLight.shadow.mapSize.set(2048, 2048);
  sunKeyLight.shadow.camera.near = 20;
  sunKeyLight.shadow.camera.far = 420;
  sunKeyLight.shadow.camera.left = -125;
  sunKeyLight.shadow.camera.right = 125;
  sunKeyLight.shadow.camera.top = 125;
  sunKeyLight.shadow.camera.bottom = -125;
  sunKeyLight.shadow.bias = -0.0005;
  scene.add(sunKeyLight);

  fillLight = new THREE.DirectionalLight(0x4b7bb8, 0.32);
  fillLight.position.set(-110, 65, -100);
  scene.add(fillLight);

  // Orbital Deep-Space Starfield
  starGlowTex = createSoftGlowTexture();
  const starCount = 1400;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 460 + ((i * 79) % 380);
    const theta = (i * 2.3999) % (Math.PI * 2);
    const phi = Math.acos(1 - 2 * ((i + 0.5) / starCount));
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = 240 + r * Math.cos(phi);
    starPos[i * 3 + 2] = -120 + r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  spaceStars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      color: 0xe2e8f0,
      size: 2.2,
      map: starGlowTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  scene.add(spaceStars);

  // Mount All 3 Photorealistic Blender + Real-GIS World Modules
  chengduWorld = createChengduWorld(loadedAssets);
  scene.add(chengduWorld.group);

  commandHall = createCommandHall(loadedAssets);
  scene.add(commandHall.group);

  agentsAndEarth = createAgentsAndEarth(loadedAssets);
  scene.add(agentsAndEarth.agentsGroup);
  scene.add(agentsAndEarth.cloudsGroup);
  scene.add(agentsAndEarth.earthGroup);

  isLoading.value = false;
  if (props.autoStart) {
    startCinema();
  }
  rafId = requestAnimationFrame(renderLoop);
}

function evaluateCamera(t: number) {
  if (!camera) return;
  let idx = 0;
  for (let i = 0; i < CAM_KEYFRAMES.length - 1; i++) {
    if (t >= CAM_KEYFRAMES[i].t) idx = i;
  }
  const k0 = CAM_KEYFRAMES[idx];
  const k1 = CAM_KEYFRAMES[Math.min(CAM_KEYFRAMES.length - 1, idx + 1)];
  const rawU = clamp01((t - k0.t) / Math.max(0.001, k1.t - k0.t));
  const u = rawU * rawU * (3 - 2 * rawU);

  tmpPosA.set(...k0.pos).lerp(tmpPosB.set(...k1.pos), u);
  tmpTgtA.set(...k0.target).lerp(tmpTgtB.set(...k1.target), u);

  smoothMouse.x += (mouseNorm.x - smoothMouse.x) * 0.04;
  smoothMouse.y += (mouseNorm.y - smoothMouse.y) * 0.04;
  const inDoorway = (t > 7.4 && t < 9.4) || (t > 15.0 && t < 17.0);
  const pStrength = inDoorway ? 0 : t < 3.4 ? 1.2 : t < 15.2 ? 0.28 : 3.2;

  camera.position.set(
    tmpPosA.x + smoothMouse.x * pStrength,
    tmpPosA.y + smoothMouse.y * pStrength * 0.55,
    tmpPosA.z
  );
  camera.lookAt(tmpTgtA);

  const nextFov = THREE.MathUtils.lerp(k0.fov, k1.fov, u);
  if (Math.abs(camera.fov - nextFov) > 0.04) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
}

function updateSceneAtTime(t: number) {
  if (!scene || !camera || !renderer) return;

  evaluateCamera(t);

  // Continuous Physical World Evolution Curves (Zero cuts!)
  const terrainFactor = smoothstep(2.4, 6.2, t);
  const buildFactor = smoothstep(3.1, 7.6, t);
  const enterInterior = smoothstep(7.6, 8.9, t);
  const exitInterior = 1 - smoothstep(15.2, 16.9, t);
  const interiorActivity = enterInterior * exitInterior;
  const vrFactor = smoothstep(10.8, 12.6, t) * exitInterior;
  const agentFactor = smoothstep(16.2, 18.6, t) * (1 - smoothstep(22.6, 24.4, t));
  const aiEvolveFactor = smoothstep(19.6, 22.8, t) * (1 - smoothstep(23.8, 25.4, t));
  const cloudFactor = smoothstep(22.5, 24.1, t) * (1 - smoothstep(25.0, 26.5, t));
  const earthFactor = smoothstep(23.1, 26.2, t);

  // Calibrated Golden-Hour Afternoon -> Rich Blue-Hour Twilight -> Cosmic Deep Space
  const duskBlend = smoothstep(14.0, 19.5, t);
  const spaceBlend = smoothstep(22.4, 25.5, t);

  tmpZenith.copy(dayZenith).lerp(duskZenith, duskBlend).lerp(spaceBgColor, spaceBlend);
  tmpHorizon.copy(dayHorizon).lerp(duskHorizon, duskBlend).lerp(spaceBgColor, spaceBlend);

  if (skyDome && skyMat) {
    skyDome.visible = spaceBlend < 0.96;
    if (skyDome.visible) {
      skyMat.uniforms.uZenith.value.copy(tmpZenith);
      skyMat.uniforms.uHorizon.value.copy(tmpHorizon);
      skyMat.uniforms.uSunStrength.value = (1 - duskBlend * 0.65) * (1 - spaceBlend);
    }
  }

  (scene.background as THREE.Color).copy(tmpHorizon);
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.copy(tmpHorizon);
    // Atmospheric horizon depth blends Longquan Mountains seamlessly into sky; zero fog inside Hall & in Space!
    scene.fog.density = (0.0024 - duskBlend * 0.0005) * (1 - interiorActivity * 0.96) * (1 - spaceBlend);
  }

  // Real-world Eye Auto-Exposure Adaptation
  renderer.toneMappingExposure =
    0.96 + interiorActivity * 0.24 + duskBlend * 0.08 - spaceBlend * 0.04;

  // Dramatic Golden Sun (strong shadows outdoors) -> Dimmed inside Hall -> Orbital Sun in Space
  if (sunKeyLight && hemiLight && fillLight) {
    const sunElevRad = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(20, 7, duskBlend));
    sunKeyLight.position.set(
      Math.cos(sunElevRad) * 165,
      Math.sin(sunElevRad) * 165 + 16,
      115
    );
    sunKeyLight.intensity = (3.35 - duskBlend * 1.45) * (1 - interiorActivity * 0.8) * (1 - spaceBlend);
    sunKeyLight.color.setHex(duskBlend > 0.45 ? 0xffa860 : 0xffd29d);
    hemiLight.intensity = (0.36 - duskBlend * 0.1) * (1 - interiorActivity * 0.55) * (1 - spaceBlend * 0.7);
    fillLight.intensity = 0.32 * (1 - interiorActivity * 0.5) * (1 - spaceBlend * 0.6);
  }

  // Dissolve IOC Front Panoramic Glass smoothly as camera glides in & out
  if (chengduWorld) {
    const glassMat = chengduWorld.iocGlassFront.material as THREE.MeshPhysicalMaterial;
    glassMat.opacity = 0.45 * (1 - interiorActivity * 0.96);
    chengduWorld.iocGlassFront.visible = glassMat.opacity > 0.03;

    chengduWorld.group.visible = earthFactor < 0.92;
    chengduWorld.update(t, terrainFactor, buildFactor, smoothstep(17.0, 22.5, t));
  }

  if (commandHall) {
    commandHall.update(t, interiorActivity, vrFactor);
  }

  if (agentsAndEarth) {
    agentsAndEarth.update(t, camera, agentFactor, aiEvolveFactor, cloudFactor, earthFactor);
  }

  if (spaceStars) {
    (spaceStars.material as THREE.PointsMaterial).opacity = smoothstep(22.6, 25.8, t) * 0.88;
    spaceStars.rotation.y = t * 0.008;
  }

  // Selective physical bloom (very subtle so scene feels photorealistic, NOT cartoonish neon!)
  if (bloomPass) {
    bloomPass.strength = 0.20 - interiorActivity * 0.08 + earthFactor * 0.06;
  }
}

function renderLoop(now: number) {
  rafId = requestAnimationFrame(renderLoop);
  if (lastTimestamp === 0) lastTimestamp = now;
  const dt = Math.min(0.05, (now - lastTimestamp) * 0.001);
  lastTimestamp = now;

  if (isPlaying.value && !isScrubbing.value) {
    currentTime.value += dt;
    if (currentTime.value >= DURATION) {
      currentTime.value = DURATION;
      isPlaying.value = false;
      isFinished.value = true;
    }
    score.update(currentTime.value, true);
  }

  updateSceneAtTime(currentTime.value);

  if (composer) {
    composer.render();
  } else if (renderer && scene && camera) {
    renderer.render(scene, camera);
  }
}

function handleResize() {
  const host = canvasHostRef.value;
  if (!host || !renderer || !camera) return;
  const w = Math.max(320, host.clientWidth);
  const h = Math.max(200, host.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer?.setSize(w, h);
  bloomPass?.resolution.set(w, h);
}

function onPointerMove(e: PointerEvent) {
  mouseNorm.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNorm.y = -(e.clientY / window.innerHeight) * 2 + 1;
}

function startCinema() {
  score.ensureUnlocked();
  audioBlocked.value = score.isBlocked();
  hasStarted.value = true;
  isPlaying.value = true;
  isFinished.value = false;
  currentTime.value = 0;
  score.resetTracking();
}

function unlockAudioNow() {
  score.ensureUnlocked();
  audioBlocked.value = score.isBlocked();
  score.resetTracking();
}

function togglePlayPause() {
  if (isLoading.value) return;
  if (!hasStarted.value) {
    startCinema();
    return;
  }
  if (isFinished.value) {
    restartCinema();
    return;
  }
  if (audioBlocked.value && !isMuted.value) {
    unlockAudioNow();
    return;
  }
  isPlaying.value = !isPlaying.value;
  if (isPlaying.value) {
    score.ensureUnlocked();
    audioBlocked.value = score.isBlocked();
  }
}

function restartCinema() {
  score.ensureUnlocked();
  audioBlocked.value = score.isBlocked();
  currentTime.value = 0;
  score.resetTracking();
  isFinished.value = false;
  isPlaying.value = true;
  hasStarted.value = true;
}

function toggleMute() {
  score.ensureUnlocked();
  audioBlocked.value = score.isBlocked();
  isMuted.value = !isMuted.value;
  score.setMuted(isMuted.value);
}

function scrubToClientX(barEl: HTMLElement, clientX: number) {
  const rect = barEl.getBoundingClientRect();
  const ratio = clamp01((clientX - rect.left) / rect.width);
  score.ensureUnlocked();
  audioBlocked.value = score.isBlocked();
  currentTime.value = ratio * DURATION;
  score.resetTracking();
  isFinished.value = false;
}

function onScrubPointerDown(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  isScrubbing.value = true;
  el.setPointerCapture(e.pointerId);
  scrubToClientX(el, e.clientX);
}

function onScrubPointerMove(e: PointerEvent) {
  if (!isScrubbing.value) return;
  scrubToClientX(e.currentTarget as HTMLElement, e.clientX);
}

function onScrubPointerUp(e: PointerEvent) {
  if (!isScrubbing.value) return;
  isScrubbing.value = false;
  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
}

function closeCinema() {
  isPlaying.value = false;
  score.suspend();
  emit('close');
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    closeCinema();
  } else if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    currentTime.value = Math.min(DURATION, currentTime.value + 3);
    score.resetTracking();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    currentTime.value = Math.max(0, currentTime.value - 3);
    score.resetTracking();
  } else if (e.key.toLowerCase() === 'm') {
    toggleMute();
  }
}

onMounted(() => {
  isDisposed = false;
  window.addEventListener('resize', handleResize);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  initPhysicalCinema();
});

onUnmounted(() => {
  isDisposed = true;
  cancelAnimationFrame(rafId);
  window.removeEventListener('resize', handleResize);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('pointermove', onPointerMove);

  chengduWorld?.dispose();
  commandHall?.dispose();
  agentsAndEarth?.dispose();
  loadedAssets?.dispose();
  starGlowTex?.dispose();
  envRT?.dispose();
  pmrem?.dispose();

  if (scene) {
    scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material.dispose();
      }
    });
  }
  composer?.dispose();
  renderer?.dispose();
  score.dispose();

  renderer = null;
  composer = null;
  scene = null;
  camera = null;
});
</script>

<template>
  <div
    class="fixed inset-0 z-[100] bg-black overflow-hidden select-none"
    role="dialog"
    aria-modal="true"
    :aria-label="isZh ? '三维物理演进影片' : '3D Physical Evolution Film'"
  >
    <!-- 100% Pure Full-Bleed Physical 3D Viewport (ZERO Stage Cards, ZERO Clutter!) -->
    <div
      ref="canvasHostRef"
      class="absolute inset-0 w-full h-full cursor-pointer"
      @click="togglePlayPause"
    ></div>

    <!-- Subtle Minimal Loading Indicator (only visible ~0.3s while Blender GLBs & NASA textures mount) -->
    <div
      v-if="isLoading"
      class="absolute inset-0 z-40 bg-[#04070e] flex flex-col items-center justify-center gap-3"
    >
      <div class="w-9 h-9 rounded-full border-2 border-[#e5b66a]/25 border-t-[#f2c97e] animate-spin"></div>
      <span class="font-mono-tech text-xs tracking-widest text-[#cbd5e1]/80">
        {{ isZh ? '正在加载实景三维与物理渲染场景...' : 'Loading 3D Physical Scene...' }}
      </span>
    </div>

    <div
      v-else-if="loadError"
      class="absolute inset-0 z-40 bg-[#04070e] flex flex-col items-center justify-center gap-4 p-6 text-center"
    >
      <p class="font-mono-tech text-sm text-rose-300">{{ loadError }}</p>
      <button
        type="button"
        @click="closeCinema"
        class="px-4 py-2 rounded-xl bg-[#e5b66a] text-[#07090d] font-mono-tech text-xs font-bold cursor-pointer"
      >
        {{ isZh ? '返回首页' : 'Back' }}
      </button>
    </div>

    <!-- Discreet Top-Right Exit Button -->
    <button
      type="button"
      @click="closeCinema"
      class="fixed top-5 right-5 z-30 w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 hover:border-[#f2c97e]/60 text-white/80 hover:text-white backdrop-blur-md flex items-center justify-center transition-all cursor-pointer"
      :title="isZh ? '退出放映 (ESC)' : 'Exit (ESC)'"
    >
      ✕
    </button>

    <!-- Discreet Audio Unlock Pill if triggered via scroll wheel -->
    <button
      v-if="!isLoading && audioBlocked && isPlaying && !isMuted"
      type="button"
      @click.stop="unlockAudioNow"
      class="fixed top-5 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-[#f2c97e]/50 text-[#f2c97e] font-mono-tech text-xs backdrop-blur-md transition-all cursor-pointer flex items-center gap-2"
    >
      <span>🔊</span>
      <span>{{ isZh ? '点击开启配乐' : 'Enable Audio' }}</span>
    </button>

    <!-- Ultra-Clean Minimalist Cinema Progress Bar ONLY (No Stage Cards, No Chapter Buttons) -->
    <div
      v-if="!isLoading && !loadError"
      class="fixed bottom-5 inset-x-0 z-30 flex justify-center px-4 sm:px-8 pointer-events-none"
    >
      <div
        class="pointer-events-auto w-full max-w-4xl flex items-center gap-3.5 px-4 py-2.5 rounded-full bg-black/52 hover:bg-black/72 border border-white/12 backdrop-blur-xl shadow-[0_8px_32px_rgba(0,0,0,0.45)] transition-colors"
      >
        <!-- Play / Pause -->
        <button
          type="button"
          @click="togglePlayPause"
          class="w-7 h-7 rounded-full bg-white/10 hover:bg-[#e5b66a] text-white hover:text-[#07090d] flex items-center justify-center text-xs transition-colors cursor-pointer shrink-0"
          :title="isPlaying ? (isZh ? '暂停 (Space)' : 'Pause') : (isZh ? '播放 (Space)' : 'Play')"
        >
          {{ isPlaying ? '⏸' : '▶' }}
        </button>

        <!-- Current Time -->
        <span class="font-mono-tech text-[11px] text-white/85 tabular-nums shrink-0">
          {{ formattedTime }}
        </span>

        <!-- Smooth Draggable / Clickable Scrubber Track -->
        <div
          class="relative flex-1 h-5 flex items-center cursor-pointer touch-none group"
          @pointerdown="onScrubPointerDown"
          @pointermove="onScrubPointerMove"
          @pointerup="onScrubPointerUp"
        >
          <div class="w-full h-1 group-hover:h-1.5 rounded-full bg-white/20 overflow-hidden transition-all">
            <div
              class="h-full bg-gradient-to-r from-[#38bdf8] via-[#e5b66a] to-[#f2c97e] rounded-full"
              :style="{ width: `${progressPercent}%` }"
            ></div>
          </div>
          <!-- Scrub Handle Dot -->
          <div
            class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-[0_0_10px_rgba(242,201,126,0.9)] scale-0 group-hover:scale-100 transition-transform"
            :style="{ left: `${progressPercent}%` }"
          ></div>
        </div>

        <!-- Total Duration -->
        <span class="font-mono-tech text-[11px] text-white/50 tabular-nums shrink-0">
          00:30
        </span>

        <!-- Replay -->
        <button
          type="button"
          @click="restartCinema"
          class="w-7 h-7 rounded-full hover:bg-white/12 text-white/75 hover:text-white flex items-center justify-center text-sm transition-colors cursor-pointer shrink-0"
          :title="isZh ? '重播' : 'Replay'"
        >
          ⟳
        </button>

        <!-- Audio Mute / Unmute -->
        <button
          type="button"
          @click="toggleMute"
          class="w-7 h-7 rounded-full hover:bg-white/12 text-white/75 hover:text-white flex items-center justify-center text-xs transition-colors cursor-pointer shrink-0"
          :title="isMuted ? (isZh ? '开启配乐 (M)' : 'Unmute') : (isZh ? '静音 (M)' : 'Mute')"
        >
          {{ isMuted ? '🔇' : '🔊' }}
        </button>
      </div>
    </div>

    <!-- Subtle Minimal End-of-Film Action Pill (Doesn't obscure Earth!) -->
    <transition
      enter-active-class="transition duration-500 ease-out"
      enter-from-class="opacity-0 translate-y-3"
      enter-to-class="opacity-100 translate-y-0"
    >
      <div
        v-if="isFinished"
        class="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-4 py-2 rounded-full bg-black/68 border border-[#e5b66a]/45 backdrop-blur-xl shadow-2xl"
      >
        <button
          type="button"
          @click="restartCinema"
          class="px-3.5 py-1.5 rounded-full bg-[#e5b66a] hover:bg-[#f2c97e] text-[#07090d] font-mono-tech text-xs font-bold cursor-pointer transition-colors"
        >
          ⟳ {{ isZh ? '重播' : 'Replay' }}
        </button>
        <a
          href="/resume"
          class="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-mono-tech text-xs font-semibold transition-colors"
        >
          {{ isZh ? '在线履历 →' : 'Resume →' }}
        </a>
        <a
          href="/works"
          class="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-mono-tech text-xs font-semibold transition-colors"
        >
          {{ isZh ? '开源作品 →' : 'Works →' }}
        </a>
      </div>
    </transition>
  </div>
</template>
