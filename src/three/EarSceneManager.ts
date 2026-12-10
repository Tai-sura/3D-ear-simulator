import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  CAMERA_PRESETS,
  CameraPresetId,
  EAR_PARTS,
  EarPartId,
  QualityTier,
  ViewMode,
} from '../data/earAnatomy';
import {
  PATHOLOGIES,
  PathologyId,
  freqToBasilarNorm,
} from '../data/phase2Data';

export interface ProjectedLabel {
  id: EarPartId;
  x: number;
  y: number;
  visible: boolean;
}

export interface SceneStats {
  meshes: number;
  triangles: number;
  loaded: boolean;
  qualityTier: QualityTier;
}

export interface PerfInfo {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  qualityTier: QualityTier;
}

interface PartRuntime {
  id: EarPartId;
  mesh: THREE.Mesh;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
  worldCenterLocal: THREE.Vector3;
  origMaterial: THREE.MeshPhysicalMaterial;
  xrayMaterial: THREE.MeshPhysicalMaterial;
}

interface BasilarUniforms {
  uPeakU: { value: number };
  uPeakU2: { value: number };
  uPhase: { value: number };
  uActive: { value: number };
  uDualActive: { value: number };
  uNihl: { value: number };
}

interface EardrumUniforms {
  uPhase: { value: number };
  uAmp: { value: number };
  uBulge: { value: number };
}

class MedicalGTAOPass extends GTAOPass {
  private noAOList: THREE.Object3D[] = [];

  override overrideVisibility(): void {
    super.overrideVisibility();
    this.noAOList.length = 0;
    this.scene.traverse((obj) => {
      if (obj.visible && obj.userData?.noAO) {
        obj.visible = false;
        this.noAOList.push(obj);
      }
    });
  }

  override restoreVisibility(): void {
    for (let i = 0; i < this.noAOList.length; i++) {
      this.noAOList[i].visible = true;
    }
    this.noAOList.length = 0;
    super.restoreVisibility();
  }
}

let rectAreaLibInited = false;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

declare global {
  interface Window {
    __ready?: boolean;
    __app?: {
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      setPreset: (id: CameraPresetId) => void;
      setViewMode: (mode: ViewMode) => void;
      setExplode: (val: number) => void;
      setBoneVisible: (show: boolean) => void;
      setLabelsVisible: (show: boolean) => void;
      setMotion: (enabled: boolean) => void;
      setFrequency: (hz: number) => void;
      setQualityTier: (tier: QualityTier) => void;
      setHiddenParts: (ids: EarPartId[]) => void;
      setIsolatedPart: (id: EarPartId | null) => void;
      setHighlightedParts: (ids: EarPartId[]) => void;
      setPathology: (mode: PathologyId) => void;
      setEardrumBulgeOverride: (val: number | null) => void;
      setSecondFrequency: (hz: number | null) => void;
      setPressureGainFactor: (factor: number) => void;
      setSoundDb: (db: number) => void;
      getPerfInfo: () => PerfInfo;
    };
  }
}

export class EarSceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  private container: HTMLElement;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;
  private composer: EffectComposer;
  private gtaoPass: MedicalGTAOPass;
  private bloomPass: UnrealBloomPass;
  private keyLight!: THREE.DirectionalLight;

  private parts = new Map<EarPartId, PartRuntime>();
  private meshToId = new Map<THREE.Object3D, EarPartId>();
  private pinnaThicknessTex: THREE.Texture | null = null;

  private viewMode: ViewMode = 'cutaway';
  private boneVisible = true;
  private explodeAmount = 0;
  private selectedId: EarPartId | null = null;
  private hoveredId: EarPartId | null = null;

  private qualityTier: QualityTier;
  private reducedMotion: boolean;
  private motionEnabled = true;
  private motionSpeed = 0.25;
  private frequencyHz = 1000;
  private secondFrequencyHz: number | null = null;
  private soundDb = 65;
  private pressureGainFactor = 1.0;
  private pathology: PathologyId = 'normal';
  private eardrumBulgeOverride: number | null = null;
  private highlightedParts = new Set<EarPartId>();
  private neuralVisible = true;
  private labelsVisible = true;

  private timer = new THREE.Timer();
  private simTime = 0;
  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2(-99, -99);
  private isPointerDown = false;
  private pointerDownPos = { x: 0, y: 0 };
  private tmpLabelVec = new THREE.Vector3();

  private cameraAnim: {
    active: boolean;
    t: number;
    duration: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
  } | null = null;

  private waveRings: THREE.Mesh[] = [];
  private waveGroup = new THREE.Group();
  private neuralPulses: THREE.Mesh[] = [];
  private neuralGroup = new THREE.Group();
  private boneConductionRings: THREE.Mesh[] = [];
  private boneConductionGroup = new THREE.Group();
  private dustMotes: THREE.Points | null = null;
  private basilarUniforms: BasilarUniforms = {
    uPeakU: { value: 0.42 },
    uPeakU2: { value: 0.72 },
    uPhase: { value: 0.0 },
    uActive: { value: 1.0 },
    uDualActive: { value: 0.0 },
    uNihl: { value: 0.0 },
  };
  private eardrumUniforms: EardrumUniforms = {
    uPhase: { value: 0.0 },
    uAmp: { value: 1.0 },
    uBulge: { value: 0.0 },
  };
  private pinnaSSSuniforms: { uThicknessMap: { value: THREE.Texture | null }; uHasMap: { value: number } } = {
    uThicknessMap: { value: null },
    uHasMap: { value: 0.0 },
  };

  private lastStats: { meshes: number; triangles: number; loaded: boolean } = {
    meshes: 0,
    triangles: 0,
    loaded: false,
  };

  private onSelectCallback?: (id: EarPartId | null) => void;
  private onHoverCallback?: (id: EarPartId | null) => void;
  private onStatsCallback?: (stats: SceneStats) => void;
  private onLabelsCallback?: (labels: ProjectedLabel[]) => void;

  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(
    container: HTMLElement,
    callbacks: {
      onSelect?: (id: EarPartId | null) => void;
      onHover?: (id: EarPartId | null) => void;
      onStats?: (stats: SceneStats) => void;
      onLabels?: (labels: ProjectedLabel[]) => void;
      initialQuality?: QualityTier;
      initialMotion?: boolean;
    }
  ) {
    this.container = container;
    this.onSelectCallback = callbacks.onSelect;
    this.onHoverCallback = callbacks.onHover;
    this.onStatsCallback = callbacks.onStats;
    this.onLabelsCallback = callbacks.onLabels;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (callbacks.initialMotion !== undefined) {
      this.motionEnabled = callbacks.initialMotion;
    } else if (this.reducedMotion) {
      this.motionEnabled = false;
    }
    this.qualityTier =
      callbacks.initialQuality ??
      (width >= 900 ? 'high' : width >= 640 ? 'balanced' : 'fast');

    const dpr = this.getTargetDpr();

    // Renderer antialias stays false because EffectComposer uses an MSAA HalfFloat target
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070d14);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.createMedicalSoftboxEnv();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.62;

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 60);
    const initial = CAMERA_PRESETS[0];
    this.camera.position.set(...initial.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 0.45;
    this.controls.maxDistance = 15.0;
    const initTargetX = width < 860 ? -0.18 : initial.target[0];
    this.controls.target.set(initTargetX, initial.target[1], initial.target[2]);
    if (width < 860) {
      this.camera.position.x = -0.35;
    }
    this.updateCameraFov(width, height);
    this.controls.update();

    const rtSamples = this.qualityTier === 'high' ? 4 : this.qualityTier === 'balanced' ? 2 : 0;
    const rt = new THREE.WebGLRenderTarget(width * dpr, height * dpr, {
      type: THREE.HalfFloatType,
      samples: rtSamples,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.gtaoPass = new MedicalGTAOPass(this.scene, this.camera, width, height);
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.22,
      distanceExponent: 1.4,
      thickness: 0.34,
      distanceFallOff: 1.0,
      scale: 1.0,
      samples: 12,
    });
    this.gtaoPass.blendIntensity = 0.52;
    this.gtaoPass.enabled = this.qualityTier === 'high';
    this.composer.addPass(this.gtaoPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.13, 0.35, 0.90);
    this.bloomPass.enabled = this.qualityTier !== 'fast';
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.setupLighting();
    this.setupBackdropDustMotes();
    this.setupAcousticWaveRings();
    this.setupNeuralImpulses();
    this.setupBoneConductionRings();
    this.timer.connect(document);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.bindEvents();
    this.loadEarGLB();
    this.exposeDebugHandle();

    this.renderer.setAnimationLoop(() => this.animate());
  }

  private getTargetDpr(): number {
    const dev = window.devicePixelRatio || 1;
    if (this.qualityTier === 'high') return Math.min(dev, 2);
    if (this.qualityTier === 'balanced') return Math.min(dev, 1.5);
    return 1.0;
  }

  private updateCameraFov(w: number, h: number): void {
    const aspect = w / Math.max(h, 1);
    this.camera.aspect = aspect;
    if (aspect < 1.0) {
      // Fit full horizontal span on narrow phones/tablets without cropping the Pinna helix
      const baseTan = Math.tan(THREE.MathUtils.degToRad(40 * 0.5)) * 1.58;
      const vFovRad = 2 * Math.atan(baseTan / Math.max(aspect, 0.42));
      this.camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vFovRad), 44, 74);
    } else {
      this.camera.fov = 40;
    }
    this.camera.updateProjectionMatrix();
  }

  /** Build a dark-room medical softbox studio HDR environment for crisp bone & tissue reflections. */
  private createMedicalSoftboxEnv(): THREE.WebGLRenderTarget {
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x04070e);

    const addPanel = (
      pos: [number, number, number],
      size: [number, number],
      color: number,
      intensity: number
    ) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(size[0], size[1]),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(intensity),
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(...pos);
      mesh.lookAt(0, 0, 0);
      studio.add(mesh);
    };

    addPanel([0, 7, 2], [9, 6], 0xf0f7ff, 2.0);
    addPanel([-7, 2, 5], [6, 5], 0xffe8d6, 1.8);
    addPanel([7, -1, 4], [5, 5], 0xbfe0ff, 1.3);
    addPanel([-2, 2, -7], [7, 5], 0xff9a62, 1.75);
    addPanel([0, -7, 0], [10, 10], 0x1a2742, 0.55);

    const rt = this.pmrem.fromScene(studio, 0.04);
    studio.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    return rt;
  }

  private setupLighting(): void {
    if (!rectAreaLibInited) {
      RectAreaLightUniformsLib.init();
      rectAreaLibInited = true;
    }

    // Surgical softbox strip lights (elongated wet reflections on frosted eardrum, canal, labyrinth)
    const surgicalSoftbox = new THREE.RectAreaLight(0xf4f9ff, 2.8, 3.2, 1.8);
    surgicalSoftbox.position.set(-2.4, 3.8, 4.4);
    surgicalSoftbox.lookAt(0.15, 0.0, -0.1);
    this.scene.add(surgicalSoftbox);

    const skinFillStrip = new THREE.RectAreaLight(0xffe4cf, 2.0, 2.6, 2.2);
    skinFillStrip.position.set(-4.6, 0.6, 3.4);
    skinFillStrip.lookAt(-0.4, 0.0, -0.1);
    this.scene.add(skinFillStrip);

    // Shadow-casting key directional light with tight fitted frustum
    const key = new THREE.DirectionalLight(0xfff5ea, 1.65);
    key.position.set(-3.8, 4.8, 5.2);
    key.castShadow = true;
    const shadowRes = this.qualityTier === 'high' ? 2048 : 1024;
    key.shadow.mapSize.set(shadowRes, shadowRes);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 16;
    key.shadow.camera.left = -2.6;
    key.shadow.camera.right = 2.4;
    key.shadow.camera.top = 2.1;
    key.shadow.camera.bottom = -2.0;
    key.shadow.normalBias = 0.018;
    key.shadow.bias = -0.0002;
    key.shadow.radius = 3;
    key.shadow.intensity = 0.72;
    this.scene.add(key);
    this.keyLight = key;

    const fill = new THREE.DirectionalLight(0x9ec5fe, 0.58);
    fill.position.set(5.2, -1.8, 4.2);
    this.scene.add(fill);

    // Warm-amber rear backlight driving thickness-modulated Pinna backlit translucency
    const sssBackLight = new THREE.DirectionalLight(0xff8c5a, 1.85);
    sssBackLight.position.set(-2.2, 0.8, -3.5);
    this.scene.add(sssBackLight);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimCyan.position.set(1.2, 4.2, -5.2);
    this.scene.add(rimCyan);

    const macroSpot = new THREE.PointLight(0xfff4e6, 0.55, 5.5, 1.6);
    macroSpot.position.set(0.4, 0.35, 1.35);
    this.scene.add(macroSpot);

    this.scene.add(new THREE.HemisphereLight(0xdbeafe, 0x090e1a, 0.24));
  }

  private setupBackdropDustMotes(): void {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.sin(i * 12.9898) * 43758.5453;
      const b = Math.sin(i * 78.233 + 1.7) * 28461.231;
      const c = Math.sin(i * 45.164 + 3.1) * 19582.713;
      const fx = a - Math.floor(a);
      const fy = b - Math.floor(b);
      const fz = c - Math.floor(c);
      positions[i * 3] = (fx - 0.5) * 10.5;
      positions[i * 3 + 1] = (fy - 0.5) * 6.5;
      positions[i * 3 + 2] = -2.0 - fz * 4.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.032,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.dustMotes = new THREE.Points(geo, mat);
    this.dustMotes.userData.noAO = true;
    this.dustMotes.matrixAutoUpdate = false;
    this.dustMotes.updateMatrix();
    this.scene.add(this.dustMotes);
  }

  private setupAcousticWaveRings(): void {
    const ringGeo = new THREE.TorusGeometry(0.084, 0.0045, 10, 36);
    ringGeo.rotateY(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.position.set(-0.68 + i * 0.21, -0.055, -0.14);
      ring.userData.noAO = true;
      this.waveGroup.add(ring);
      this.waveRings.push(ring);
    }
    this.waveGroup.userData.noAO = true;
    this.waveGroup.visible = this.motionEnabled;
    this.scene.add(this.waveGroup);
  }

  private setupNeuralImpulses(): void {
    const geo = new THREE.SphereGeometry(0.017, 10, 10);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x38bdf8 : 0xfde047,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const orb = new THREE.Mesh(geo, mat);
      orb.position.set(0.8 + i * 0.12, 0.08, 0.16);
      orb.userData.noAO = true;
      this.neuralGroup.add(orb);
      this.neuralPulses.push(orb);
    }
    this.neuralGroup.userData.noAO = true;
    this.neuralGroup.visible = this.motionEnabled && this.neuralVisible;
    this.scene.add(this.neuralGroup);
  }

  private setupBoneConductionRings(): void {
    const geo = new THREE.TorusGeometry(0.14, 0.006, 8, 40);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xa78bfa,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.position.set(0.45, 0.14, -0.35);
      ring.userData.noAO = true;
      this.boneConductionGroup.add(ring);
      this.boneConductionRings.push(ring);
    }
    this.boneConductionGroup.userData.noAO = true;
    this.boneConductionGroup.visible = false;
    this.scene.add(this.boneConductionGroup);
  }

  private buildPhysicalMaterial(id: EarPartId, src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
    const mat = new THREE.MeshPhysicalMaterial({
      color: src.color.clone(),
      map: src.map,
      normalMap: src.normalMap,
      normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: src.roughnessMap,
      roughness: src.roughness,
      metalness: 0.02,
      emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: src.emissiveIntensity ?? 0,
      side: THREE.DoubleSide,
      envMapIntensity: 1.0,
    });

    if (id === 'Pinna') {
      mat.sheen = 0.48;
      mat.sheenRoughness = 0.62;
      mat.sheenColor = new THREE.Color(0xffd5c0);
      mat.clearcoat = 0.06;
      mat.clearcoatRoughness = 0.42;
      this.injectPinnaSSSShader(mat);
    } else if (id === 'Soft_Tissue_Cutaway') {
      mat.sheen = 0.35;
      mat.sheenRoughness = 0.65;
      mat.sheenColor = new THREE.Color(0xffd5c0);
      mat.clearcoat = 0.08;
      mat.clearcoatRoughness = 0.40;
    } else if (id === 'Subcutaneous_Fat') {
      mat.clearcoat = 0.28;
      mat.clearcoatRoughness = 0.32;
      mat.normalScale.set(1.28, 1.28);
    } else if (id === 'Inferior_Muscle') {
      mat.clearcoat = 0.55;
      mat.clearcoatRoughness = 0.20;
      mat.normalScale.set(1.22, 1.22);
    } else if (id === 'Tympanic_Cavity_Lining') {
      mat.clearcoat = 0.68;
      mat.clearcoatRoughness = 0.16;
      mat.envMapIntensity = 0.52;
    } else if (id === 'Temporal_Bone_Back' || id === 'Temporal_Bone_Front') {
      mat.normalScale.set(1.45, 1.45);
      mat.envMapIntensity = 0.78;
    } else if (id === 'Malleus' || id === 'Incus' || id === 'Stapes') {
      mat.clearcoat = 0.46;
      mat.clearcoatRoughness = 0.16;
      mat.envMapIntensity = 1.32;
    } else if (
      id === 'Vestibule' ||
      id === 'Anterior_Semicircular_Canal' ||
      id === 'Posterior_Semicircular_Canal' ||
      id === 'Lateral_Semicircular_Canal' ||
      id === 'Cochlea_Shell_Back' ||
      id === 'Cochlea_Shell_Front'
    ) {
      mat.clearcoat = 0.60;
      mat.clearcoatRoughness = 0.14;
      mat.envMapIntensity = 1.26;
    } else if (id === 'Eardrum' || id === 'Oval_Window' || id === 'Round_Window') {
      mat.clearcoat = id === 'Eardrum' ? 0.92 : 0.80;
      mat.clearcoatRoughness = 0.06;
      mat.transparent = true;
      mat.opacity = id === 'Eardrum' ? 0.74 : 0.86;
      mat.envMapIntensity = 1.48;
      if (id === 'Eardrum') {
        mat.iridescence = 0.22;
        mat.iridescenceIOR = 1.35;
        mat.iridescenceThicknessRange = [120, 380];
        this.injectEardrumFlexShader(mat);
      }
    } else if (id === 'Auditory_Canal' || id === 'Auditory_Canal_Front' || id === 'Eustachian_Tube') {
      mat.clearcoat = 0.64;
      mat.clearcoatRoughness = 0.18;
    } else if (id === 'Basilar_Membrane') {
      this.injectBasilarWaveShader(mat);
    }

    return mat;
  }

  /** Inverted-normal thickness-map driven GDC-2011 backlit SSS for realistic Pinna glow. */
  private injectPinnaSSSShader(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uThicknessMap = this.pinnaSSSuniforms.uThicknessMap;
      shader.uniforms.uHasMap = this.pinnaSSSuniforms.uHasMap;

      shader.fragmentShader =
        `uniform sampler2D uThicknessMap;\nuniform float uHasMap;\n` +
        shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           vec3 sssBackDir = normalize((viewMatrix * vec4(-2.2, 0.8, -3.5, 1.0)).xyz + vViewPosition);
           vec3 sssViewDir = normalize(vViewPosition);
           vec3 sssH = normalize(sssBackDir + normal * 0.45);
           float sssVdotH = pow(clamp(dot(sssViewDir, -sssH), 0.0, 1.0), 2.8);
           float sssRim = pow(1.0 - clamp(dot(normal, sssViewDir), 0.0, 1.0), 2.2);
           float thickFactor = 0.65;
           #ifdef USE_MAP
           if (uHasMap > 0.5) {
             thickFactor = mix(0.18, 1.15, texture2D(uThicknessMap, vMapUv).r);
           }
           #endif
           reflectedLight.directDiffuse += vec3(0.95, 0.24, 0.09) * thickFactor * (sssVdotH * 0.72 + sssRim * 0.16);`
        );
    };
    mat.customProgramCacheKey = () => 'pinna_sss_thickness_v2';
  }

  /** Umbo-centered radial bell membrane displacement keeping outer fibrocartilage annulus pinned. */
  private injectEardrumFlexShader(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPhase = this.eardrumUniforms.uPhase;
      shader.uniforms.uAmp = this.eardrumUniforms.uAmp;
      shader.uniforms.uBulge = this.eardrumUniforms.uBulge;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uPhase;
           uniform float uAmp;
           uniform float uBulge;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float drumR2 = dot(position.yz, position.yz);
           float drumEnv = exp(-drumR2 / 0.042) * smoothstep(0.11, 0.015, drumR2);
           float drumFlex = (uBulge + sin(uPhase) * uAmp * 0.014) * drumEnv;
           transformed.x += drumFlex;`
        );
    };
    mat.customProgramCacheKey = () => 'eardrum_radial_flex_v2';
  }

  private async loadEarGLB(): Promise<void> {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    const texLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader().setDRACOLoader(dracoLoader);

    try {
      const [gltf, thicknessTex] = await Promise.all([
        gltfLoader.loadAsync(`${import.meta.env.BASE_URL}assets/human_ear.glb`),
        texLoader.loadAsync(`${import.meta.env.BASE_URL}assets/pinna_thickness.png`).catch(() => null),
      ]);

      if (this.disposed) {
        thicknessTex?.dispose();
        dracoLoader.dispose();
        return;
      }

      if (thicknessTex) {
        thicknessTex.flipY = false;
        thicknessTex.colorSpace = THREE.NoColorSpace;
        thicknessTex.needsUpdate = true;
        this.pinnaThicknessTex = thicknessTex;
        this.pinnaSSSuniforms.uThicknessMap.value = thicknessTex;
        this.pinnaSSSuniforms.uHasMap.value = 1.0;
      }

      let totalTris = 0;
      let meshCount = 0;
      const NO_CAST_SHADOW = new Set<EarPartId>([
        'Basilar_Membrane',
        'Hair_Cells_Organ',
        'Oval_Window',
        'Round_Window',
      ]);
      const NO_AO_PARTS = new Set<EarPartId>(['Eardrum', 'Oval_Window', 'Round_Window']);

      gltf.scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const id = obj.name as EarPartId;
        if (!(id in EAR_PARTS)) return;

        obj.castShadow = !NO_CAST_SHADOW.has(id);
        obj.receiveShadow = true;
        if (NO_AO_PARTS.has(id)) {
          obj.userData.noAO = true;
        }

        const srcMat = obj.material as THREE.MeshStandardMaterial;
        const physMat = this.buildPhysicalMaterial(id, srcMat);
        obj.material = physMat;

        const meta = EAR_PARTS[id];
        const xrayMat = new THREE.MeshPhysicalMaterial({
          color: physMat.color.clone().lerp(new THREE.Color(0x7dd3fc), 0.25),
          roughness: 0.20,
          metalness: 0.04,
          transparent: true,
          opacity: meta.isFrontCap ? 0.16 : 0.26,
          depthWrite: false,
          side: THREE.DoubleSide,
        });

        obj.geometry.computeBoundingBox();
        const boxCenter = new THREE.Vector3();
        obj.geometry.boundingBox?.getCenter(boxCenter);

        this.parts.set(id, {
          id,
          mesh: obj,
          basePosition: obj.position.clone(),
          baseRotation: obj.rotation.clone(),
          baseScale: obj.scale.clone(),
          worldCenterLocal: boxCenter,
          origMaterial: physMat,
          xrayMaterial: xrayMat,
        });
        this.meshToId.set(obj, id);

        meshCount += 1;
        totalTris += obj.geometry.index
          ? obj.geometry.index.count / 3
          : obj.geometry.attributes.position.count / 3;
      });

      this.scene.add(gltf.scene);
      this.applyVisibilityAndMaterials();
      this.applyExplode(this.explodeAmount);

      this.lastStats = {
        meshes: meshCount,
        triangles: Math.round(totalTris),
        loaded: true,
      };
      this.onStatsCallback?.({ ...this.lastStats, qualityTier: this.qualityTier });

      await this.renderer.compileAsync(this.scene, this.camera);
      this.renderFrame();
      window.__ready = true;
    } catch (err) {
      console.error('Failed to load human_ear.glb:', err);
    } finally {
      dracoLoader.dispose();
    }
  }

  private injectBasilarWaveShader(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPeakU = this.basilarUniforms.uPeakU;
      shader.uniforms.uPeakU2 = this.basilarUniforms.uPeakU2;
      shader.uniforms.uPhase = this.basilarUniforms.uPhase;
      shader.uniforms.uActive = this.basilarUniforms.uActive;
      shader.uniforms.uDualActive = this.basilarUniforms.uDualActive;
      shader.uniforms.uNihl = this.basilarUniforms.uNihl;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vEarUv;
           uniform float uPeakU;
           uniform float uPeakU2;
           uniform float uPhase;
           uniform float uActive;
           uniform float uDualActive;
           uniform float uNihl;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vEarUv = uv;
           float basalMask = mix(1.0, smoothstep(0.24, 0.44, uv.x), uNihl);
           float env = exp(-pow((uv.x - uPeakU) / 0.14, 2.0));
           float ripple = sin(uv.x * 42.0 - uPhase) * env;
           float env2 = exp(-pow((uv.x - uPeakU2) / 0.14, 2.0));
           float ripple2 = sin(uv.x * 24.0 - uPhase * 0.72) * env2 * uDualActive;
           transformed.y += (ripple + ripple2) * 0.012 * uActive * basalMask;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vEarUv;
           uniform float uPeakU;
           uniform float uPeakU2;
           uniform float uPhase;
           uniform float uActive;
           uniform float uDualActive;
           uniform float uNihl;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float fMask = mix(1.0, smoothstep(0.24, 0.44, vEarUv.x), uNihl);
           float peakEnv = exp(-pow((vEarUv.x - uPeakU) / 0.12, 2.0));
           float pulseWave = 0.65 + 0.35 * sin(vEarUv.x * 36.0 - uPhase);
           vec3 peakGlow = mix(vec3(0.05, 0.85, 0.95), vec3(0.25, 1.0, 0.72), vEarUv.x);
           float peakEnv2 = exp(-pow((vEarUv.x - uPeakU2) / 0.12, 2.0)) * uDualActive;
           vec3 peakGlow2 = vec3(0.98, 0.74, 0.18);
           float nihlZone = (1.0 - smoothstep(0.18, 0.38, vEarUv.x)) * uNihl;
           totalEmissiveRadiance += peakGlow * peakEnv * fMask * (0.65 + 0.95 * pulseWave * uActive);
           totalEmissiveRadiance += peakGlow2 * peakEnv2 * fMask * (0.65 + 0.95 * uActive);
           totalEmissiveRadiance += vec3(0.55, 0.09, 0.11) * nihlZone * 0.65;`
        );
    };
    mat.customProgramCacheKey = () => 'basilar_wave_v2';
  }

  public setQualityTier(tier: QualityTier): void {
    if (this.qualityTier === tier) return;
    this.qualityTier = tier;
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    const dpr = this.getTargetDpr();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.gtaoPass.enabled = tier === 'high';
    this.bloomPass.enabled = tier !== 'fast';
    const res = tier === 'high' ? 2048 : 1024;
    if (this.keyLight.shadow.mapSize.x !== res) {
      this.keyLight.shadow.mapSize.set(res, res);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
    this.onStatsCallback?.({ ...this.lastStats, qualityTier: this.qualityTier });
  }

  private hiddenParts = new Set<EarPartId>();
  private isolatedPart: EarPartId | null = null;

  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.applyVisibilityAndMaterials();
  }

  public setBoneVisible(visible: boolean): void {
    this.boneVisible = visible;
    this.applyVisibilityAndMaterials();
  }

  public setHiddenParts(hidden: Set<EarPartId>): void {
    this.hiddenParts = new Set(hidden);
    this.applyVisibilityAndMaterials();
  }

  public setIsolatedPart(id: EarPartId | null): void {
    this.isolatedPart = id;
    this.applyVisibilityAndMaterials();
  }

  private applyVisibilityAndMaterials(): void {
    for (const [id, part] of this.parts) {
      const meta = EAR_PARTS[id];
      const isHousing = Boolean(meta.isHousingTissue);

      if (this.isolatedPart !== null) {
        part.mesh.visible = id === this.isolatedPart;
        part.mesh.material = part.origMaterial;
        continue;
      }

      if (this.hiddenParts.has(id)) {
        part.mesh.visible = false;
        continue;
      }

      if (isHousing && !this.boneVisible) {
        part.mesh.visible = false;
        continue;
      }

      if (this.viewMode === 'cutaway') {
        part.mesh.visible = !meta.isFrontCap;
        part.mesh.material = part.origMaterial;
      } else if (this.viewMode === 'exterior') {
        part.mesh.visible = !meta.isCutawayOnly;
        part.mesh.material = part.origMaterial;
      } else {
        part.mesh.visible = !meta.isCutawayOnly;
        part.mesh.material = meta.isTranslucentShellInXray ? part.xrayMaterial : part.origMaterial;
      }
    }
    this.updateSelectionVisuals();
  }

  public setExplode(amount01: number): void {
    this.explodeAmount = THREE.MathUtils.clamp(amount01, 0, 1);
    this.applyExplode(this.explodeAmount);
  }

  private getStageProgress(stage: 0 | 1 | 2, globalAmount: number): number {
    if (stage === 0) return smoothstep(0.0, 0.45, globalAmount);
    if (stage === 1) return smoothstep(0.24, 0.76, globalAmount);
    return smoothstep(0.50, 1.0, globalAmount);
  }

  private applyExplode(amount: number): void {
    for (const [id, part] of this.parts) {
      const meta = EAR_PARTS[id];
      const t = this.getStageProgress(meta.explodeStage, amount);
      const [dx, dy, dz] = meta.explodeOffset;
      part.mesh.position.set(
        part.basePosition.x + dx * t,
        part.basePosition.y + dy * t,
        part.basePosition.z + dz * t
      );
    }
  }

  public setPreset(presetId: CameraPresetId): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.flyTo(new THREE.Vector3(...preset.position), new THREE.Vector3(...preset.target));
  }

  public selectPart(id: EarPartId | null, focusCamera = false): void {
    this.selectedId = id;
    this.updateSelectionVisuals();
    this.onSelectCallback?.(id);
    if (id && focusCamera) {
      const meta = EAR_PARTS[id];
      this.flyTo(new THREE.Vector3(...meta.focusPos), new THREE.Vector3(...meta.focusTarget));
    }
  }

  private getPathologyProfile() {
    const base = PATHOLOGIES.find((p) => p.id === this.pathology) ?? PATHOLOGIES[0];
    if (this.pathology === 'blockedEustachian' && this.eardrumBulgeOverride !== null) {
      const isEqualized = Math.abs(this.eardrumBulgeOverride) < 0.001;
      return {
        ...base,
        eardrumBulge: this.eardrumBulgeOverride,
        eardrumAmpScale: isEqualized ? 1.0 : base.eardrumAmpScale,
        ossicleAmpScale: isEqualized ? 1.0 : base.ossicleAmpScale,
        cochleaDriveScale: isEqualized ? 1.0 : base.cochleaDriveScale,
        neuralRate: isEqualized ? 1.0 : base.neuralRate,
      };
    }
    return base;
  }

  private syncPhase2Uniforms(): void {
    const prof = this.getPathologyProfile();
    const dbAmp = 0.45 + 0.75 * Math.max(0, Math.min(1, (this.soundDb - 20) / 90));
    const active = this.motionEnabled ? 1.0 : 0.0;
    this.eardrumUniforms.uBulge.value = prof.eardrumBulge;
    this.eardrumUniforms.uAmp.value = active * prof.eardrumAmpScale * dbAmp;
    this.basilarUniforms.uNihl.value = prof.highFreqLoss ? 1.0 : 0.0;
    this.basilarUniforms.uActive.value = active * prof.cochleaDriveScale * dbAmp;
    this.waveGroup.visible = this.motionEnabled && !prof.bypassOuterMiddle;
    this.boneConductionGroup.visible = this.motionEnabled && prof.bypassOuterMiddle;
    this.neuralGroup.visible = this.motionEnabled && this.neuralVisible;
  }

  public setEardrumBulgeOverride(val: number | null): void {
    this.eardrumBulgeOverride = val;
    this.syncPhase2Uniforms();
  }

  public setMotion(enabled: boolean, speed?: number): void {
    this.motionEnabled = enabled;
    if (speed !== undefined) this.motionSpeed = speed;
    this.syncPhase2Uniforms();
    if (!enabled) {
      for (const part of this.parts.values()) {
        part.mesh.rotation.copy(part.baseRotation);
        part.mesh.scale.copy(part.baseScale);
      }
      this.applyExplode(this.explodeAmount);
    }
  }

  public setFrequency(hz: number): void {
    this.frequencyHz = THREE.MathUtils.clamp(hz, 100, 8000);
    this.basilarUniforms.uPeakU.value = freqToBasilarNorm(this.frequencyHz);
  }

  public setSecondFrequency(hz: number | null): void {
    this.secondFrequencyHz = hz === null ? null : THREE.MathUtils.clamp(hz, 100, 8000);
    if (this.secondFrequencyHz !== null) {
      this.basilarUniforms.uPeakU2.value = freqToBasilarNorm(this.secondFrequencyHz);
      this.basilarUniforms.uDualActive.value = 1.0;
    } else {
      this.basilarUniforms.uDualActive.value = 0.0;
    }
  }

  public setSoundDb(db: number): void {
    this.soundDb = THREE.MathUtils.clamp(db, 0, 130);
    this.syncPhase2Uniforms();
  }

  public setPressureGainFactor(factor: number): void {
    this.pressureGainFactor = THREE.MathUtils.clamp(factor, 0.04, 2.0);
  }

  public setPathology(mode: PathologyId): void {
    this.pathology = mode;
    this.syncPhase2Uniforms();
  }

  public setNeuralVisible(visible: boolean): void {
    this.neuralVisible = visible;
    this.neuralGroup.visible = this.motionEnabled && visible;
  }

  public setHighlightedParts(ids: EarPartId[]): void {
    this.highlightedParts = new Set(ids);
    this.updateSelectionVisuals();
  }

  public setLabelsVisible(visible: boolean): void {
    this.labelsVisible = visible;
    if (!visible) {
      this.onLabelsCallback?.([]);
    }
  }

  private flyTo(toPos: THREE.Vector3, toTarget: THREE.Vector3): void {
    if (this.reducedMotion) {
      this.camera.position.copy(toPos);
      this.controls.target.copy(toTarget);
      this.controls.update();
      this.cameraAnim = null;
      return;
    }
    this.cameraAnim = {
      active: true,
      t: 0,
      duration: 0.65,
      fromPos: this.camera.position.clone(),
      toPos,
      fromTarget: this.controls.target.clone(),
      toTarget,
    };
  }

  private updateSelectionVisuals(): void {
    for (const [id, part] of this.parts) {
      const mat = part.mesh.material;
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (id === this.selectedId) {
        mat.emissive.setHex(0x0ea5e9);
        mat.emissiveIntensity = 0.55;
      } else if (this.highlightedParts.has(id)) {
        mat.emissive.setHex(0xf59e0b);
        mat.emissiveIntensity = 0.45;
      } else if (id === this.hoveredId) {
        mat.emissive.setHex(0x38bdf8);
        mat.emissiveIntensity = 0.30;
      } else {
        if (id === 'Basilar_Membrane' || id === 'Hair_Cells_Organ') {
          mat.emissive.setHex(0x0f5c58);
          mat.emissiveIntensity = 0.16;
        } else {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0.0;
        }
      }
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const onMove = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (!this.isPointerDown) {
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const visibleMeshes = Array.from(this.parts.values())
          .filter((p) => p.mesh.visible)
          .map((p) => p.mesh);
        const hits = this.raycaster.intersectObjects(visibleMeshes, false);
        const hitId = hits.length > 0 ? (this.meshToId.get(hits[0].object) ?? null) : null;
        if (hitId !== this.hoveredId) {
          this.hoveredId = hitId;
          dom.style.cursor = hitId ? 'pointer' : 'grab';
          this.updateSelectionVisuals();
          this.onHoverCallback?.(hitId);
        }
      }
    };

    const onDown = (e: PointerEvent) => {
      this.isPointerDown = true;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onUp = (e: PointerEvent) => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist < 5) {
        const rect = dom.getBoundingClientRect();
        this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const visibleMeshes = Array.from(this.parts.values())
          .filter((p) => p.mesh.visible)
          .map((p) => p.mesh);
        const hits = this.raycaster.intersectObjects(visibleMeshes, false);
        const hitId = hits.length > 0 ? (this.meshToId.get(hits[0].object) ?? null) : null;
        this.selectPart(hitId, false);
      }
    };

    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointerup', onUp);
  }

  private handleResize(): void {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.updateCameraFov(w, h);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.gtaoPass.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  private renderFrame(): void {
    if (this.qualityTier === 'fast') {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
  }

  private animate(): void {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);

    if (this.cameraAnim?.active) {
      this.cameraAnim.t += dt / Math.max(this.cameraAnim.duration, 0.001);
      const u = Math.min(1, this.cameraAnim.t);
      const ease = 1 - Math.pow(1 - u, 3);
      this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, ease);
      this.controls.target.lerpVectors(this.cameraAnim.fromTarget, this.cameraAnim.toTarget, ease);
      if (u >= 1) this.cameraAnim.active = false;
    }

    if (this.motionEnabled) {
      const prof = this.getPathologyProfile();
      const dbAmp = 0.45 + 0.75 * Math.max(0, Math.min(1, (this.soundDb - 20) / 90));
      const freqFactor = 0.8 + 1.4 * ((Math.log10(this.frequencyHz) - 2.0) / 1.9);
      this.simTime += dt * this.motionSpeed * 12.0 * freqFactor;
      const s = Math.sin(this.simTime);

      if (!prof.bypassOuterMiddle) {
        for (let i = 0; i < this.waveRings.length; i++) {
          const phase = (this.simTime * 0.22 + i / this.waveRings.length) % 1.0;
          const ring = this.waveRings[i];
          ring.position.x = THREE.MathUtils.lerp(-0.74, 0.08, phase);
          ring.position.y = -0.055 + Math.sin(phase * Math.PI) * 0.038;
          ring.position.z = THREE.MathUtils.lerp(-0.255, -0.14, phase);
          const mat = ring.material as THREE.MeshBasicMaterial;
          mat.opacity = Math.sin(phase * Math.PI) * 0.50 * Math.min(1.2, dbAmp);
        }
      } else {
        for (let i = 0; i < this.boneConductionRings.length; i++) {
          const phase = (this.simTime * 0.18 + i / this.boneConductionRings.length) % 1.0;
          const ring = this.boneConductionRings[i];
          const sc = 0.7 + phase * 3.8;
          ring.scale.set(sc, sc, sc);
          (ring.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.52;
        }
      }

      this.eardrumUniforms.uPhase.value = this.simTime;

      const ossGain = prof.ossicleAmpScale * this.pressureGainFactor * dbAmp;
      const malleus = this.parts.get('Malleus');
      if (malleus) {
        malleus.mesh.rotation.z = s * 0.048 * prof.eardrumAmpScale * dbAmp;
      }
      const incus = this.parts.get('Incus');
      if (incus) {
        incus.mesh.rotation.z = s * 0.038 * ossGain;
      }

      const stapes = this.parts.get('Stapes');
      if (stapes) {
        const t = this.getStageProgress(EAR_PARTS.Stapes.explodeStage, this.explodeAmount);
        const [sx, sy, sz] = EAR_PARTS.Stapes.explodeOffset;
        stapes.mesh.position.set(
          stapes.basePosition.x + sx * t + s * 0.010 * ossGain,
          stapes.basePosition.y + sy * t,
          stapes.basePosition.z + sz * t
        );
      }

      const cochDrive = prof.cochleaDriveScale * Math.max(0.22, ossGain);
      const effectiveOval = prof.bypassOuterMiddle ? 0.002 : 0.009 * ossGain;
      const effectiveRound = prof.bypassOuterMiddle ? 0.010 * dbAmp : 0.013 * Math.min(1.4, cochDrive);

      const ovalWin = this.parts.get('Oval_Window');
      if (ovalWin) {
        const t = this.getStageProgress(EAR_PARTS.Oval_Window.explodeStage, this.explodeAmount);
        const [ox] = EAR_PARTS.Oval_Window.explodeOffset;
        ovalWin.mesh.position.x = ovalWin.basePosition.x + ox * t + s * effectiveOval;
      }
      const roundWin = this.parts.get('Round_Window');
      if (roundWin) {
        const t = this.getStageProgress(EAR_PARTS.Round_Window.explodeStage, this.explodeAmount);
        const [rx, ry, rz] = EAR_PARTS.Round_Window.explodeOffset;
        roundWin.mesh.position.set(
          roundWin.basePosition.x + rx * t - s * effectiveRound,
          roundWin.basePosition.y + ry * t - s * 0.004 * prof.cochleaDriveScale,
          roundWin.basePosition.z + rz * t + s * 0.005 * prof.cochleaDriveScale
        );
      }

      // Neural impulses along Auditory_Nerve (basePosition + dynamic offset)
      const nihlDrop = prof.highFreqLoss && this.frequencyHz > 2500 ? 0.16 : 1.0;
      const pulseStrength = prof.neuralRate * nihlDrop * Math.max(0.3, dbAmp);
      const audNervePart = this.parts.get('Auditory_Nerve');
      const nerveShiftX = audNervePart ? audNervePart.mesh.position.x - audNervePart.basePosition.x : 0;
      const nerveShiftY = audNervePart ? audNervePart.mesh.position.y - audNervePart.basePosition.y : 0;
      const nerveShiftZ = audNervePart ? audNervePart.mesh.position.z - audNervePart.basePosition.z : 0;
      for (let i = 0; i < this.neuralPulses.length; i++) {
        const orb = this.neuralPulses[i];
        const phase = (this.simTime * (0.28 + 0.16 * pulseStrength) + i / this.neuralPulses.length) % 1.0;
        orb.position.set(
          THREE.MathUtils.lerp(0.72, 1.54, phase) + nerveShiftX,
          THREE.MathUtils.lerp(0.09, 0.075, phase) + nerveShiftY,
          THREE.MathUtils.lerp(0.18, 0.14, phase) + nerveShiftZ
        );
        const mat = orb.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(phase * Math.PI) * Math.min(1.0, pulseStrength);
      }

      this.basilarUniforms.uPhase.value = this.simTime * 1.4;
    }

    this.controls.update();
    this.renderFrame();

    if (this.labelsVisible && this.onLabelsCallback) {
      this.emitProjectedLabels();
    }
  }

  private emitProjectedLabels(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const projected: ProjectedLabel[] = [];
    const tmp = this.tmpLabelVec;

    for (const [id, part] of this.parts) {
      const meta = EAR_PARTS[id];
      const shouldShow =
        part.mesh.visible && (id === this.selectedId || (!this.selectedId && meta.showLabelByDefault));
      if (!shouldShow && !(meta.showLabelByDefault && part.mesh.visible)) continue;

      tmp.copy(part.worldCenterLocal);
      part.mesh.localToWorld(tmp);
      tmp.project(this.camera);

      const inFront = tmp.z >= -1 && tmp.z <= 1;
      const sx = (tmp.x * 0.5 + 0.5) * w;
      const sy = (-tmp.y * 0.5 + 0.5) * h;
      const inside = sx > 40 && sx < w - 40 && sy > 36 && sy < h - 36;

      projected.push({
        id,
        x: sx,
        y: sy,
        visible: inFront && inside,
      });
    }
    this.onLabelsCallback?.(projected);
  }

  public getPerfInfo(): PerfInfo {
    const info = this.renderer.info;
    info.autoReset = false;
    info.reset();
    this.renderFrame();
    const out: PerfInfo = {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: (info.programs || []).length,
      qualityTier: this.qualityTier,
    };
    info.autoReset = true;
    return out;
  }

  private exposeDebugHandle(): void {
    window.__app = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      setPreset: (id) => this.setPreset(id),
      setViewMode: (mode) => this.setViewMode(mode),
      setExplode: (val) => this.setExplode(val),
      setBoneVisible: (show) => this.setBoneVisible(show),
      setLabelsVisible: (show) => this.setLabelsVisible(show),
      setMotion: (enabled) => this.setMotion(enabled),
      setFrequency: (hz) => this.setFrequency(hz),
      setQualityTier: (tier) => this.setQualityTier(tier),
      setHiddenParts: (ids) => this.setHiddenParts(new Set(ids)),
      setIsolatedPart: (id) => this.setIsolatedPart(id),
      setHighlightedParts: (ids) => this.setHighlightedParts(ids),
      setPathology: (mode) => this.setPathology(mode),
      setEardrumBulgeOverride: (val) => this.setEardrumBulgeOverride(val),
      setSecondFrequency: (hz) => this.setSecondFrequency(hz),
      setPressureGainFactor: (factor) => this.setPressureGainFactor(factor),
      setSoundDb: (db) => this.setSoundDb(db),
      getPerfInfo: () => this.getPerfInfo(),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.gtaoPass.dispose();
    this.composer.dispose();
    this.pinnaThicknessTex?.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          for (const val of Object.values(m)) {
            if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
              (val as THREE.Texture).dispose();
            }
          }
          m.dispose();
        }
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
