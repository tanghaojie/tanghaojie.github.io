import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Turns any multi-part sculpted Blender GLB node into a set of synchronized InstancedMeshes
 * so hundreds of beveled, multi-material Blender models render in just a handful of draw calls at 60fps!
 */
export class InstancedModelFleet {
  public readonly group = new THREE.Group();
  private readonly layers: Array<{
    mesh: THREE.InstancedMesh;
    localMatrix: THREE.Matrix4;
  }> = [];
  private readonly tmpMat = new THREE.Matrix4();

  constructor(sourceNode: THREE.Object3D, count: number, castShadow = true, receiveShadow = true) {
    sourceNode.updateMatrixWorld(true);
    const invRoot = sourceNode.matrixWorld.clone().invert();

    sourceNode.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      const localMat = new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld);
      const im = new THREE.InstancedMesh(m.geometry, m.material, count);
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      im.frustumCulled = false;
      this.group.add(im);
      this.layers.push({ mesh: im, localMatrix: localMat });
    });
  }

  public setMatrixAt(index: number, worldMatrix: THREE.Matrix4) {
    for (let i = 0; i < this.layers.length; i++) {
      this.tmpMat.multiplyMatrices(worldMatrix, this.layers[i].localMatrix);
      this.layers[i].mesh.setMatrixAt(index, this.tmpMat);
    }
  }

  public commit() {
    for (let i = 0; i < this.layers.length; i++) {
      this.layers[i].mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public setVisible(v: boolean) {
    this.group.visible = v;
  }
}

export interface LoadedCinemaAssets {
  // Blender 5.2 Sculpted PBR Models
  twinTower: THREE.Object3D;
  globalCenter: THREE.Object3D;
  tower339: THREE.Object3D;
  anshunBridge: THREE.Object3D;
  towerArchA: THREE.Object3D;
  towerArchB: THREE.Object3D;
  towerArchC: THREE.Object3D;
  iocHall: THREE.Object3D;
  carSedan: THREE.Object3D;
  cityBus: THREE.Object3D;
  deliveryTruck: THREE.Object3D;
  smartStreetlamp: THREE.Object3D;
  realisticTree: THREE.Object3D;
  humanFigure: THREE.Object3D;
  aiAgentDrone: THREE.Object3D;
  orbitalSatellite: THREE.Object3D;

  // Real Satellite / NASA / Physical Water PBR Textures
  chengduSat: THREE.Texture;
  chengduDemImg: HTMLImageElement;
  waterNormals: THREE.Texture;
  earthDay: THREE.Texture;
  earthNormal: THREE.Texture;
  earthSpecular: THREE.Texture;
  earthClouds: THREE.Texture;
  earthLights: THREE.Texture;

  dispose: () => void;
}

function findNode(root: THREE.Object3D, name: string): THREE.Object3D {
  const found = root.getObjectByName(name);
  if (!found) {
    throw new Error(`Missing Blender asset node: ${name}`);
  }
  return found;
}

function loadTex(
  loader: THREE.TextureLoader,
  url: string,
  isColor: boolean,
  repeat = false
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
        if (repeat) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
        }
        tex.anisotropy = 8;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

export async function loadAllCinemaAssets(): Promise<LoadedCinemaAssets> {
  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();

  const [
    landmarksGltf,
    iocGltf,
    propsGltf,
    droneGltf,
    satGltf,
    chengduSat,
    chengduDemImg,
    waterNormals,
    earthDay,
    earthNormal,
    earthSpecular,
    earthClouds,
    earthLights,
  ] = await Promise.all([
    gltfLoader.loadAsync('/models/chengdu_landmarks.glb'),
    gltfLoader.loadAsync('/models/ioc_command_hall.glb'),
    gltfLoader.loadAsync('/models/vehicles_props.glb'),
    gltfLoader.loadAsync('/models/ai_agent_drone.glb'),
    gltfLoader.loadAsync('/models/orbital_satellite.glb'),
    loadTex(texLoader, '/textures/chengdu_sat.jpg', true),
    loadImage('/textures/chengdu_dem.png'),
    loadTex(texLoader, '/textures/waternormals.jpg', false, true),
    loadTex(texLoader, '/textures/earth_atmos_2048.jpg', true),
    loadTex(texLoader, '/textures/earth_normal_2048.jpg', false),
    loadTex(texLoader, '/textures/earth_specular_2048.jpg', false),
    loadTex(texLoader, '/textures/earth_clouds_1024.png', true),
    loadTex(texLoader, '/textures/earth_lights_2048.png', true),
  ]);

  const dispose = () => {
    [
      chengduSat,
      waterNormals,
      earthDay,
      earthNormal,
      earthSpecular,
      earthClouds,
      earthLights,
    ].forEach((t) => t.dispose());
  };

  return {
    twinTower: findNode(landmarksGltf.scene, 'TianfuTwinTower'),
    globalCenter: findNode(landmarksGltf.scene, 'GlobalCenter'),
    tower339: findNode(landmarksGltf.scene, 'Tower339'),
    anshunBridge: findNode(landmarksGltf.scene, 'AnshunBridge'),
    towerArchA: findNode(landmarksGltf.scene, 'TowerArchA'),
    towerArchB: findNode(landmarksGltf.scene, 'TowerArchB'),
    towerArchC: findNode(landmarksGltf.scene, 'TowerArchC'),
    iocHall: findNode(iocGltf.scene, 'IOCHallRoot'),
    carSedan: findNode(propsGltf.scene, 'CarSedan'),
    cityBus: findNode(propsGltf.scene, 'CityBus'),
    deliveryTruck: findNode(propsGltf.scene, 'DeliveryTruck'),
    smartStreetlamp: findNode(propsGltf.scene, 'SmartStreetlamp'),
    realisticTree: findNode(propsGltf.scene, 'RealisticTree'),
    humanFigure: findNode(propsGltf.scene, 'HumanFigure'),
    aiAgentDrone: findNode(droneGltf.scene, 'AIAgentDrone'),
    orbitalSatellite: findNode(satGltf.scene, 'OrbitalSatellite'),
    chengduSat,
    chengduDemImg,
    waterNormals,
    earthDay,
    earthNormal,
    earthSpecular,
    earthClouds,
    earthLights,
    dispose,
  };
}
