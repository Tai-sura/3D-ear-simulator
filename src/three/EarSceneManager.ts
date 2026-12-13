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
  AppTabId,
  EustachianPressureMode,
  PATHOLOGIES,
  PathologyId,
  freqToBasilarNorm,
} from '../data/phase2Data';
import type { BalanceAxis } from '../data/guidedTourData';
import {
  BalanceFluidModule,
  BrainCortexModule,
  type BrainNerveDockInfo,
  CochleaFluidModule,
  type CortiCameraPreset,
  type CortiLabelId,
  CortiMicroStage,
  type CortiPhaseMode,
  MiddleEarDynamicsModule,
} from './EarMicroModules';

export type { CortiCameraPreset, CortiLabelId, CortiPhaseMode };

export type PulseStage = 'acoustic' | 'mechanical' | 'fluid' | 'electrical';

export interface ProjectedCortiLabel {
  id: CortiLabelId;
  x: number;
  y: number;
  visible: boolean;
}

export interface CochleaAnchor {
  id: 'base' | 'apex';
  x: number;
  y: number;
  visible: boolean;
}

export interface SinglePulseState {
  active: boolean;
  progress: number;
  stage: PulseStage | null;
}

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
  uBulgeNorm: { value: number };
  uEqFlash: { value: number };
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
      setActiveTab: (tab: AppTabId) => void;
      setShowPhysicsOverlay: (show: boolean) => void;
      setCrystalCochlea: (enabled: boolean) => void;
      setMicroView: (mode: 'ear' | 'corti') => void;
      setCortiPhaseMode: (mode: CortiPhaseMode) => void;
      setCortiCameraPreset: (preset: CortiCameraPreset) => void;
      setBalanceAxis: (axis: BalanceAxis) => void;
      setEustachianMode: (mode: EustachianPressureMode) => void;
      setSpotlightParts: (ids: EarPartId[] | null) => void;
      setRegionGlow: (region: 'outer' | 'middle' | 'inner' | null) => void;
      setBrainVisible: (show: boolean) => void;
      flyAlongSpline: (
        waypoints: [number, number, number][],
        targetWaypoints: [number, number, number][],
        durationSec: number
      ) => void;
      triggerSinglePulse: () => void;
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
  private activeTab: AppTabId = 'anatomy';

  private qualityTier: QualityTier;
  private reducedMotion: boolean;
  private motionEnabled = true;
  private motionSpeed = 0.25;
  private frequencyHz = 1000;
  private secondFrequencyHz: number | null = null;
  private soundDb = 65;
  private areaRatio = 20;
  private leverRatio = 1.3;
  private pressureGainFactor = 1.0;
  private pathology: PathologyId = 'normal';
  private eardrumBulgeOverride: number | null = null;
  private highlightedParts = new Set<EarPartId>();
  private neuralVisible = true;
  private labelsVisible = true;
  private showPhysicsOverlay = true;
  private crystalCochlea = true;
  private exaggeratedMotion = true;
  private singlePulseActive = false;
  private singlePulseProgress = 0;
  private lastPulseStage: PulseStage | null = null;
  private lastPulseEmitAt = 0;

  private microView: 'ear' | 'corti' = 'ear';
  private cortiPhaseMode: CortiPhaseMode = 'auto';
  private sssBackLight: THREE.DirectionalLight | null = null;
  private balanceAxis: BalanceAxis = 'none';
  private eustachianMode: EustachianPressureMode = 'ascentOutward';
  private prevEustachianMode: EustachianPressureMode = 'ascentOutward';
  private currentEardrumBulge = 0;
  private currentEardrumBulgeNorm = 0;
  private eardrumEqFlash = 0;
  private spotlightParts: Set<EarPartId> | null = null;
  private regionGlow: 'outer' | 'middle' | 'inner' | null = null;
  private brainOverlayForced = false;
  private earModelGroup: THREE.Object3D | null = null;
  private brainModelScene: THREE.Group | null = null;
  private brainLoaded = false;
  private brainLoading = false;
  private savedNerveDock?: BrainNerveDockInfo;
  private ovalCenterBaseW = new THREE.Vector3();
  private spiralCurvePts: { pos: THREE.Vector3; u: number }[] = [];
  private savedEarCamera: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  private cochleaFluid = new CochleaFluidModule();
  private balanceFluid = new BalanceFluidModule();
  private cortiStage = new CortiMicroStage();
  private brainCortex = new BrainCortexModule();
  private middleEarDynamics = new MiddleEarDynamicsModule();

  private splineAnim: {
    active: boolean;
    t: number;
    duration: number;
    posCurve: THREE.CatmullRomCurve3;
    targetCurve: THREE.CatmullRomCurve3;
  } | null = null;
  private onUserCameraInterrupt?: () => void;

  private timer = new THREE.Timer();
  private simTime = 0;
  private pulseTime = 0;
  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2(-99, -99);
  private isPointerDown = false;
  private pointerDownPos = { x: 0, y: 0 };
  private tmpLabelVec = new THREE.Vector3();
  private tmpColor = new THREE.Color();
  private tmpColorRare = new THREE.Color(0x1d4ed8);
  private tmpColorComp = new THREE.Color(0x7dd3fc);
  private tmpColorHot = new THREE.Color(0xfef08a);
  private tmpObj = new THREE.Object3D();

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
  private airParticles: THREE.InstancedMesh | null = null;
  private airParticleBase: { x: number; y: number; z: number; u: number }[] = [];
  private waveGroup = new THREE.Group();
  private neuralPulses: THREE.Mesh[] = [];
  private neuralGroup = new THREE.Group();
  private cortexNodeGroup = new THREE.Group();
  private cortexCoreMesh: THREE.Mesh | null = null;
  private cortexHaloMesh: THREE.Mesh | null = null;
  private audNerveStartW = new THREE.Vector3(0.68, 0.08, 0.14);
  private audNerveEndW = new THREE.Vector3(1.52, 0.08, 0.14);
  private audNerveCurve: THREE.CatmullRomCurve3 | null = null;
  private audNerveFrontCurve: THREE.CatmullRomCurve3 | null = null;
  private audNerveSliceCenters: THREE.Vector3[] = [];
  private audNerveSliceFrontZ: number[] = [];
  private audNerveSliceHalfH: number[] = [];
  private vestNerveCurve: THREE.CatmullRomCurve3 | null = null;
  private cochleaLeadLine1: THREE.Mesh | null = null;
  private cochleaLeadLine2: THREE.Mesh | null = null;
  private cochleaLeadBuiltKey1 = '';
  private cochleaLeadBuiltKey2 = '';
  private cochleaPeakNode1: THREE.Group | null = null;
  private cochleaPeakNode2: THREE.Group | null = null;
  private cachedPathKey1 = '';
  private cachedPath1: THREE.CatmullRomCurve3 | null = null;
  private cachedPathKey2 = '';
  private cachedPath2: THREE.CatmullRomCurve3 | null = null;
  private tmpPulsePt = new THREE.Vector3();
  private tmpLookAhead = new THREE.Vector3();
  private tmpNerveShift = new THREE.Vector3();
  private windowArrowsGroup = new THREE.Group();
  private ovalArrow: THREE.Group | null = null;
  private roundArrow: THREE.Group | null = null;
  private ovalBasePos = new THREE.Vector3();
  private roundBasePos = new THREE.Vector3();
  private pressureOverlayGroup = new THREE.Group();
  private pivotSphere: THREE.Mesh | null = null;
  private leverDrumLine: THREE.Line | null = null;
  private leverOvalLine: THREE.Line | null = null;
  private fDrumArrow: THREE.Group | null = null;
  private fOvalArrow: THREE.Group | null = null;
  private drumBasePos = new THREE.Vector3();
  private pivotBasePos = new THREE.Vector3();
  private cochleaBaseAnchorLocal = new THREE.Vector3(0.60, 0.12, 0.14);
  private cochleaApexAnchorLocal = new THREE.Vector3(0.84, 0.12, 0.19);
  private crystalCochleaMat: THREE.MeshPhysicalMaterial | null = null;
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
    uBulgeNorm: { value: 0.0 },
    uEqFlash: { value: 0.0 },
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
  private onCortiLabelsCallback?: (labels: ProjectedCortiLabel[]) => void;
  private onCochleaAnchorsCallback?: (anchors: CochleaAnchor[]) => void;
  private onPulseUpdateCallback?: (state: SinglePulseState) => void;
  private onLoadProgressCallback?: (pct: number) => void;
  private onViewModeChangeCallback?: (mode: ViewMode) => void;
  private onBoneVisibleChangeCallback?: (show: boolean) => void;

  private lastLabelsSig = '';
  private lastCortiLabelsSig = '';
  private lastCochleaAnchorsSig = '';

  private resizeObserver: ResizeObserver;
  private resizeTimer: number | null = null;
  private disposed = false;

  constructor(
    container: HTMLElement,
    callbacks: {
      onSelect?: (id: EarPartId | null) => void;
      onHover?: (id: EarPartId | null) => void;
      onStats?: (stats: SceneStats) => void;
      onLabels?: (labels: ProjectedLabel[]) => void;
      onCortiLabels?: (labels: ProjectedCortiLabel[]) => void;
      onCochleaAnchors?: (anchors: CochleaAnchor[]) => void;
      onPulseUpdate?: (state: SinglePulseState) => void;
      onLoadProgress?: (pct: number) => void;
      onViewModeChange?: (mode: ViewMode) => void;
      onBoneVisibleChange?: (show: boolean) => void;
      onUserCameraInterrupt?: () => void;
      initialQuality?: QualityTier;
      initialMotion?: boolean;
    }
  ) {
    this.container = container;
    this.onSelectCallback = callbacks.onSelect;
    this.onHoverCallback = callbacks.onHover;
    this.onStatsCallback = callbacks.onStats;
    this.onLabelsCallback = callbacks.onLabels;
    this.onCortiLabelsCallback = callbacks.onCortiLabels;
    this.onCochleaAnchorsCallback = callbacks.onCochleaAnchors;
    this.onPulseUpdateCallback = callbacks.onPulseUpdate;
    this.onLoadProgressCallback = callbacks.onLoadProgress;
    this.onViewModeChangeCallback = callbacks.onViewModeChange;
    this.onBoneVisibleChangeCallback = callbacks.onBoneVisibleChange;
    this.onUserCameraInterrupt = callbacks.onUserCameraInterrupt;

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

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.025, 60);
    const initial = CAMERA_PRESETS[0];
    this.camera.position.set(...initial.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 0.24;
    this.controls.maxDistance = 15.0;
    this.controls.addEventListener('start', () => {
      if (this.cameraAnim?.active || this.splineAnim?.active) {
        this.cameraAnim = null;
        this.splineAnim = null;
        this.onUserCameraInterrupt?.();
      }
    });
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

    this.resizeObserver = new ResizeObserver(() => {
      if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => {
        this.resizeTimer = null;
        this.handleResize();
      }, 80);
    });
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
    this.sssBackLight = new THREE.DirectionalLight(0xff8c5a, 1.85);
    this.sssBackLight.position.set(-2.2, 0.8, -3.5);
    this.scene.add(this.sssBackLight);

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
    // 1. Longitudinal compression-rarefaction air particles inside auditory canal (InstancedMesh)
    const nSlices = 12;
    const perSlice = 9;
    const totalCount = nSlices * perSlice;
    const pGeo = new THREE.SphereGeometry(0.0068, 8, 8);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      transparent: true,
      opacity: 0.90,
    });
    const inst = new THREE.InstancedMesh(pGeo, pMat, totalCount);
    inst.userData.noAO = true;
    inst.castShadow = false;
    inst.receiveShadow = false;

    this.airParticleBase = [];
    let idx = 0;
    for (let ix = 0; ix < nSlices; ix++) {
      const u = ix / (nSlices - 1);
      const x0 = THREE.MathUtils.lerp(-0.82, 0.02, u);
      const cy = -0.062 + Math.sin(u * Math.PI) * 0.036;
      const cz = THREE.MathUtils.lerp(-0.22, -0.145, u);
      for (let k = 0; k < perSlice; k++) {
        const ringLayer = k === 0 ? 0 : k <= 4 ? 0.024 : 0.048;
        const ang = k === 0 ? 0 : ((k - 1) * Math.PI * 2) / (k <= 4 ? 4 : 4) + ix * 0.35;
        const y0 = cy + Math.sin(ang) * ringLayer;
        const z0 = cz + Math.cos(ang) * ringLayer * 0.86;
        this.airParticleBase.push({ x: x0, y: y0, z: z0, u });
        this.tmpObj.position.set(x0, y0, z0);
        this.tmpObj.scale.setScalar(1);
        this.tmpObj.updateMatrix();
        inst.setMatrixAt(idx, this.tmpObj.matrix);
        inst.setColorAt(idx, this.tmpColorComp);
        idx++;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.airParticles = inst;
    this.waveGroup.add(inst);

    // 2. Outer pinna funnel wave rings guiding energy into the lateral meatus
    const funnelRadii = [0.132, 0.108, 0.086];
    for (let i = 0; i < funnelRadii.length; i++) {
      const ringGeo = new THREE.TorusGeometry(funnelRadii[i], 0.0038, 8, 32);
      ringGeo.rotateY(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.position.set(-1.02 + i * 0.12, -0.065, -0.22);
      ring.userData.noAO = true;
      this.waveGroup.add(ring);
      this.waveRings.push(ring);
    }
    this.waveGroup.userData.noAO = true;
    this.waveGroup.visible = this.motionEnabled;
    this.scene.add(this.waveGroup);
  }

  private setupNeuralImpulses(): void {
    const geo = new THREE.SphereGeometry(0.014, 12, 10);
    geo.scale(0.76, 0.76, 2.35);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xfde047 : 0xc084fc,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      });
      const orb = new THREE.Mesh(geo, mat);
      orb.name = `Auditory_Nerve_Pulse_${i}`;
      orb.position.set(0.75 + i * 0.09, 0.08, 0.14);
      orb.renderOrder = 10;
      orb.userData.noAO = true;
      this.neuralGroup.add(orb);
      this.neuralPulses.push(orb);
    }

    const mkLeadTube = (hex: number) => {
      const dummyCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.5, 0, 0),
        new THREE.Vector3(1.5, 0, 0),
      ]);
      const tGeo = new THREE.TubeGeometry(dummyCurve, 20, 0.0048, 6, false);
      const tMat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(tGeo, tMat);
      mesh.renderOrder = 9;
      mesh.visible = false;
      mesh.userData.noAO = true;
      return mesh;
    };
    this.cochleaLeadLine1 = mkLeadTube(0x38bdf8);
    this.cochleaLeadLine2 = mkLeadTube(0xfbbf24);
    this.neuralGroup.add(this.cochleaLeadLine1, this.cochleaLeadLine2);

    const mkPeakNode = (hex: number) => {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 14, 14),
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.78,
          depthTest: false,
          depthWrite: false,
        })
      );
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.013, 12, 12),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.98,
          depthTest: false,
          depthWrite: false,
        })
      );
      outer.renderOrder = 12;
      core.renderOrder = 13;
      g.add(outer, core);
      g.visible = false;
      g.userData.noAO = true;
      return g;
    };
    this.cochleaPeakNode1 = mkPeakNode(0x38bdf8);
    this.cochleaPeakNode2 = mkPeakNode(0xfbbf24);
    this.neuralGroup.add(this.cochleaPeakNode1, this.cochleaPeakNode2);

    this.neuralGroup.userData.noAO = true;
    this.neuralGroup.visible = this.motionEnabled && this.neuralVisible;
    this.scene.add(this.neuralGroup);

    // Auditory cortex terminal node at medial exit of CN VIII
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.cortexCoreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.044, 16, 16), coreMat);
    this.cortexCoreMesh.userData.noAO = true;
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.cortexHaloMesh = new THREE.Mesh(new THREE.SphereGeometry(0.092, 16, 16), haloMat);
    this.cortexHaloMesh.userData.noAO = true;
    this.cortexNodeGroup.add(this.cortexCoreMesh);
    this.cortexNodeGroup.add(this.cortexHaloMesh);
    this.cortexNodeGroup.position.set(1.64, 0.08, 0.14);
    this.cortexNodeGroup.userData.noAO = true;
    this.cortexNodeGroup.visible = false;
    this.scene.add(this.cortexNodeGroup);
  }

  private createVectorArrow(colorHex: number, shaftLen: number, radius = 0.011): THREE.Group {
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, shaftLen, 12), mat);
    shaft.rotation.z = -Math.PI / 2;
    shaft.position.x = shaftLen * 0.5;
    shaft.userData.noAO = true;
    const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.4, radius * 5.2, 14), mat);
    head.rotation.z = -Math.PI / 2;
    head.position.x = shaftLen + radius * 2.3;
    head.userData.noAO = true;
    grp.add(shaft);
    grp.add(head);
    grp.userData.noAO = true;
    return grp;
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
    } else if (id === 'Temporal_Bone_Back') {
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
        mat.normalScale.set(2.4, 2.4);
        mat.roughness = 0.22;
        mat.clearcoat = 0.68;
        mat.opacity = 0.78;
        mat.iridescence = 0.22;
        mat.iridescenceIOR = 1.35;
        mat.iridescenceThicknessRange = [120, 380];
        this.injectEardrumFlexShader(mat);
      }
    } else if (
      id === 'Auditory_Canal' ||
      id === 'Auditory_Canal_Front' ||
      id === 'Eustachian_Tube' ||
      id === 'Eustachian_Tube_Front'
    ) {
      mat.clearcoat = 0.64;
      mat.clearcoatRoughness = 0.18;
    } else if (id === 'Basilar_Membrane') {
      this.injectBasilarWaveShader(mat);
    } else if (id === 'Hair_Cells_Organ') {
      this.injectHairCellsShader(mat);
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

  /** Umbo-centered radial dome displacement keeping outer fibrocartilage annulus pinned, plus strain heatmap. */
  private injectEardrumFlexShader(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPhase = this.eardrumUniforms.uPhase;
      shader.uniforms.uAmp = this.eardrumUniforms.uAmp;
      shader.uniforms.uBulge = this.eardrumUniforms.uBulge;
      shader.uniforms.uBulgeNorm = this.eardrumUniforms.uBulgeNorm;
      shader.uniforms.uEqFlash = this.eardrumUniforms.uEqFlash;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uPhase;
           uniform float uAmp;
           uniform float uBulge;
           uniform float uBulgeNorm;
           varying float vDrumEnv;
           varying float vDrumR;`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
           vec3 drumNIn = vec3(0.861, 0.509, 0.0);
           vec3 drumTanU = vec3(-0.509, 0.861, 0.0);
           float uPlane = dot(position, drumTanU) / 0.315;
           float vPlane = position.z / 0.335;
           float rNorm = length(vec2(uPlane, vPlane));
           float rimPin = smoothstep(0.95, 0.14, rNorm);
           float drumEnv = rimPin * rimPin;
           float slopeScale = clamp(uBulge * 3.8, -0.55, 0.55) * rimPin * smoothstep(0.02, 0.25, rNorm);
           vec3 radialTan = normalize(drumTanU * uPlane + vec3(0.0, 0.0, vPlane) + vec3(0.0001));
           objectNormal = normalize(objectNormal + radialTan * slopeScale);`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vDrumEnv = drumEnv;
           vDrumR = rNorm;
           float drumFlex = (uBulge + sin(uPhase) * uAmp * 0.016) * drumEnv;
           transformed += drumNIn * drumFlex;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uPhase;
           uniform float uBulgeNorm;
           uniform float uEqFlash;
           varying float vDrumEnv;
           varying float vDrumR;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float bulgeMag = clamp(abs(uBulgeNorm), 0.0, 1.0);
           if (bulgeMag > 0.01) {
             vec3 outwardCol = vec3(1.0, 0.38, 0.12);
             vec3 inwardCol  = vec3(0.20, 0.56, 1.0);
             vec3 strainCol = uBulgeNorm < 0.0 ? outwardCol : inwardCol;
             float dirSign = uBulgeNorm < 0.0 ? 1.0 : -1.0;
             float contour = 0.5 + 0.5 * sin(vDrumR * 22.0 - dirSign * uPhase * 0.75);
             float strainMask = vDrumEnv * bulgeMag;
             diffuseColor.rgb = mix(diffuseColor.rgb, strainCol, strainMask * 0.45);
             totalEmissiveRadiance += strainCol * strainMask * (0.58 + 0.28 * contour);
           }
           if (uEqFlash > 0.01) {
             float ringWave = smoothstep(0.32, 0.0, abs(vDrumR - (1.0 - uEqFlash) * 0.95));
             totalEmissiveRadiance += vec3(0.18, 0.90, 0.78) * uEqFlash * (vDrumEnv * 0.45 + ringWave * 0.65);
           }`
        );
    };
    mat.customProgramCacheKey = () => 'eardrum_radial_flex_v3';
  }

  private async loadEarGLB(): Promise<void> {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    const texLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader().setDRACOLoader(dracoLoader);

    try {
      const [gltf, thicknessTex] = await Promise.all([
        gltfLoader.loadAsync(`${import.meta.env.BASE_URL}assets/human_ear.glb`, (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            this.onLoadProgressCallback?.(Math.min(96, Math.round((ev.loaded / ev.total) * 96)));
          }
        }),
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

      this.earModelGroup = gltf.scene;
      this.scene.add(gltf.scene);

      this.crystalCochleaMat = new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        roughness: 0.08,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      this.buildSpiralLookupAndAnchors();
      this.buildMechanicOverlays();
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
      this.onLoadProgressCallback?.(100);
      window.__ready = true;
    } catch (err) {
      console.error('Failed to load human_ear.glb:', err);
    } finally {
      dracoLoader.dispose();
    }
  }

  private buildSpiralLookupAndAnchors(): void {
    const basilar = this.parts.get('Basilar_Membrane');
    const hairCells = this.parts.get('Hair_Cells_Organ');
    const bins = 32;
    const sumPts = Array.from({ length: bins }, () => new THREE.Vector3());
    const counts = new Int32Array(bins);

    if (basilar) {
      const pos = basilar.mesh.geometry.getAttribute('position');
      const uv = basilar.mesh.geometry.getAttribute('uv');
      if (pos && uv) {
        for (let i = 0; i < pos.count; i++) {
          const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1);
          const b = Math.min(bins - 1, Math.floor(u * bins));
          sumPts[b].x += pos.getX(i);
          sumPts[b].y += pos.getY(i);
          sumPts[b].z += pos.getZ(i);
          counts[b] += 1;
        }
      }
    }

    const curvePts: { pos: THREE.Vector3; u: number }[] = [];
    for (let b = 0; b < bins; b++) {
      if (counts[b] > 0) {
        curvePts.push({
          pos: sumPts[b].clone().divideScalar(counts[b]),
          u: (b + 0.5) / bins,
        });
      }
    }

    if (curvePts.length >= 2) {
      this.cochleaBaseAnchorLocal.copy(curvePts[0].pos);
      this.cochleaApexAnchorLocal.copy(curvePts[curvePts.length - 1].pos);
    }
    this.spiralCurvePts = curvePts;

    if (hairCells) {
      const hPos = hairCells.mesh.geometry.getAttribute('position');
      if (hPos) {
        const spiralArr = new Float32Array(hPos.count);
        const v = new THREE.Vector3();
        for (let i = 0; i < hPos.count; i++) {
          v.set(hPos.getX(i), hPos.getY(i), hPos.getZ(i));
          let bestU = 0.5;
          let bestDist = Infinity;
          for (let j = 0; j < curvePts.length; j++) {
            const d2 = v.distanceToSquared(curvePts[j].pos);
            if (d2 < bestDist) {
              bestDist = d2;
              bestU = curvePts[j].u;
            }
          }
          spiralArr[i] = bestU;
        }
        hairCells.mesh.geometry.setAttribute('aSpiralU', new THREE.BufferAttribute(spiralArr, 1));
      }
    }
  }

  private buildMechanicOverlays(): void {
    const getWorldBox = (id: EarPartId): THREE.Box3 | null => {
      const p = this.parts.get(id);
      if (!p) return null;
      return new THREE.Box3().setFromObject(p.mesh);
    };
    const boxCenter = (b: THREE.Box3): THREE.Vector3 => b.getCenter(new THREE.Vector3());

    this.scene.updateMatrixWorld(true);

    const ovalBox = getWorldBox('Oval_Window');
    const roundBox = getWorldBox('Round_Window');
    const drumBox = getWorldBox('Eardrum');
    const malleusBox = getWorldBox('Malleus');
    const incusBox = getWorldBox('Incus');
    const audNerveBox = getWorldBox('Auditory_Nerve');

    const sampleNerveSlice = (mesh: THREE.Mesh, fracX: number, halfWidthFrac = 0.03) => {
      const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
      }
      const span = Math.max(maxX - minX, 0.05);
      const targetX = minX + span * fracX;
      const halfW = Math.max(0.014, span * halfWidthFrac);
      let sMinX = Infinity;
      let sMaxX = -Infinity;
      let sMinY = Infinity;
      let sMaxY = -Infinity;
      let sMinZ = Infinity;
      let sMaxZ = -Infinity;
      const slicePts: THREE.Vector3[] = [];
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        if (Math.abs(v.x - targetX) <= halfW) {
          slicePts.push(v.clone());
          if (v.x < sMinX) sMinX = v.x;
          if (v.x > sMaxX) sMaxX = v.x;
          if (v.y < sMinY) sMinY = v.y;
          if (v.y > sMaxY) sMaxY = v.y;
          if (v.z < sMinZ) sMinZ = v.z;
          if (v.z > sMaxZ) sMaxZ = v.z;
        }
      }
      const fallback = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
      const center =
        slicePts.length > 0
          ? new THREE.Vector3(
              fracX > 0.9 ? sMaxX - 0.004 : (sMinX + sMaxX) * 0.5,
              (sMinY + sMaxY) * 0.5,
              (sMinZ + sMaxZ) * 0.5
            )
          : fallback;

      // Sample 24-bin exact radial silhouette around (center.y, center.z) so bridges match rotated D-shaped stumps
      const nBins = 24;
      const profile = new Array<number>(nBins).fill(0);
      for (const p of slicePts) {
        const dy = p.y - center.y;
        const dz = p.z - center.z;
        let ang = Math.atan2(dy, dz);
        if (ang < 0) ang += Math.PI * 2;
        const bin = Math.floor((ang / (Math.PI * 2)) * nBins) % nBins;
        const r = Math.hypot(dy, dz);
        if (r > profile[bin]) profile[bin] = r;
      }
      const validVals = profile.filter((r) => r > 0);
      const meanR = validVals.length > 0 ? validVals.reduce((a, b) => a + b, 0) / validVals.length : 0.055;
      for (let b = 0; b < nBins; b++) {
        if (profile[b] <= 0) {
          let sum = 0;
          let cnt = 0;
          for (let off = 1; off <= 3; off++) {
            const pR = profile[(b - off + nBins) % nBins];
            const nR = profile[(b + off) % nBins];
            if (pR > 0) {
              sum += pR;
              cnt++;
            }
            if (nR > 0) {
              sum += nR;
              cnt++;
            }
          }
          profile[b] = cnt > 0 ? sum / cnt : meanR;
        }
      }
      const smoothed = profile.map((_, b) => {
        const prev = profile[(b - 1 + nBins) % nBins];
        const curr = profile[b];
        const next = profile[(b + 1) % nBins];
        return THREE.MathUtils.clamp(prev * 0.25 + curr * 0.5 + next * 0.25, 0.018, 0.092);
      });
      return {
        center,
        frontZ: slicePts.length > 0 ? sMaxZ : center.z + 0.06,
        halfH: slicePts.length > 0 ? Math.max(0.02, (sMaxY - sMinY) * 0.5) : 0.055,
        profile: smoothed,
      };
    };

    const audNervePart = this.parts.get('Auditory_Nerve');
    const vestNervePart = this.parts.get('Vestibular_Nerve');
    let nerveDock: BrainNerveDockInfo | undefined;

    if (audNerveBox && audNervePart) {
      const audSlices = [0.08, 0.30, 0.55, 0.78, 0.985].map((f) => sampleNerveSlice(audNervePart.mesh, f));
      const audStart = audSlices[0];
      const audStump = audSlices[audSlices.length - 1];
      const vestSlices = vestNervePart
        ? [0.08, 0.30, 0.55, 0.78, 0.96].map((f) => sampleNerveSlice(vestNervePart.mesh, f))
        : null;
      const vestStump = vestSlices ? vestSlices[vestSlices.length - 1] : null;
      this.vestNerveCurve = vestSlices
        ? new THREE.CatmullRomCurve3(
            vestSlices.map((s) => new THREE.Vector3(s.center.x, s.center.y, s.frontZ - 0.015))
          )
        : null;
      this.audNerveSliceCenters = audSlices.map((s) => s.center.clone());
      this.audNerveSliceFrontZ = audSlices.map((s) => s.frontZ);
      this.audNerveSliceHalfH = audSlices.map((s) => s.halfH);
      this.audNerveStartW.copy(audStart.center);
      this.audNerveEndW.copy(audStump.center);
      this.audNerveCurve = new THREE.CatmullRomCurve3(audSlices.map((s) => s.center));
      this.audNerveFrontCurve = new THREE.CatmullRomCurve3(
        audSlices.map((s) => new THREE.Vector3(s.center.x, s.center.y, s.frontZ + 0.014))
      );
      this.cortexNodeGroup.position.set(audStump.center.x + 0.05, audStump.center.y, audStump.center.z);
      nerveDock = {
        audProfile: audStump.profile,
        audCenterlineLocal: audSlices.slice(0, -1).map((s) => s.center.clone().sub(this.audNerveEndW)),
        vestStumpLocal: vestStump ? vestStump.center.clone().sub(this.audNerveEndW) : null,
        vestProfile: vestStump ? vestStump.profile : null,
      };
    }

    // Oval / Round anti-phase pressure-release arrows (world space)
    if (ovalBox && roundBox) {
      this.ovalBasePos.copy(boxCenter(ovalBox)).add(new THREE.Vector3(-0.17, 0.0, 0.0));
      this.roundBasePos.copy(boxCenter(roundBox)).add(new THREE.Vector3(0.02, 0.0, 0.0));

      this.ovalArrow = this.createVectorArrow(0x5eead4, 0.14, 0.011);
      this.ovalArrow.position.copy(this.ovalBasePos);
      this.windowArrowsGroup.add(this.ovalArrow);

      this.roundArrow = this.createVectorArrow(0xfbbf24, 0.13, 0.010);
      this.roundArrow.rotation.y = Math.PI;
      this.roundArrow.position.copy(this.roundBasePos);
      this.windowArrowsGroup.add(this.roundArrow);

      this.windowArrowsGroup.userData.noAO = true;
      this.windowArrowsGroup.visible = false;
      this.scene.add(this.windowArrowsGroup);
    }

    // Middle-ear lever pivot, arm lines & 3D force vector arrows (world space, depthTest: false so never occluded)
    if (drumBox && ovalBox && malleusBox && incusBox) {
      this.drumBasePos.copy(boxCenter(drumBox));
      const ovalCenterW = boxCenter(ovalBox);
      this.ovalCenterBaseW.copy(ovalCenterW);
      const malHeadW = boxCenter(malleusBox);
      malHeadW.y = malleusBox.max.y - 0.06;
      const incHeadW = boxCenter(incusBox);
      incHeadW.y = incusBox.max.y - 0.06;
      this.pivotBasePos.copy(malHeadW).lerp(incHeadW, 0.5);

      this.pivotSphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 16, 16),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.96,
          depthTest: false,
          depthWrite: false,
        })
      );
      this.pivotSphere.position.copy(this.pivotBasePos);
      this.pivotSphere.renderOrder = 14;
      this.pivotSphere.userData.noAO = true;
      this.pressureOverlayGroup.add(this.pivotSphere);

      const drumArmGeo = new THREE.BufferGeometry().setFromPoints([this.pivotBasePos, this.drumBasePos]);
      this.leverDrumLine = new THREE.Line(
        drumArmGeo,
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95, depthTest: false })
      );
      this.leverDrumLine.renderOrder = 13;
      this.leverDrumLine.userData.noAO = true;
      this.pressureOverlayGroup.add(this.leverDrumLine);

      const ovalArmGeo = new THREE.BufferGeometry().setFromPoints([this.pivotBasePos, ovalCenterW]);
      this.leverOvalLine = new THREE.Line(
        ovalArmGeo,
        new THREE.LineBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.95, depthTest: false })
      );
      this.leverOvalLine.renderOrder = 13;
      this.leverOvalLine.userData.noAO = true;
      this.pressureOverlayGroup.add(this.leverOvalLine);

      this.fDrumArrow = this.createVectorArrow(0x38bdf8, 0.18, 0.013);
      this.fDrumArrow.position.copy(this.drumBasePos).add(new THREE.Vector3(-0.26, 0.0, 0.0));
      this.fDrumArrow.traverse((c) => {
        c.renderOrder = 14;
        if (c instanceof THREE.Mesh && c.material instanceof THREE.Material) c.material.depthTest = false;
      });
      this.pressureOverlayGroup.add(this.fDrumArrow);

      this.fOvalArrow = this.createVectorArrow(0xfbbf24, 0.20, 0.014);
      this.fOvalArrow.position.copy(ovalCenterW).add(new THREE.Vector3(-0.22, 0.0, 0.0));
      this.fOvalArrow.traverse((c) => {
        c.renderOrder = 14;
        if (c instanceof THREE.Mesh && c.material instanceof THREE.Material) c.material.depthTest = false;
      });
      this.pressureOverlayGroup.add(this.fOvalArrow);

      this.pressureOverlayGroup.userData.noAO = true;
      this.pressureOverlayGroup.visible = false;
      this.scene.add(this.pressureOverlayGroup);
    }

    // Build all 5 precision & dynamic 3D sub-modules
    this.cochleaFluid.build(this.spiralCurvePts);
    this.scene.add(this.cochleaFluid.group);

    this.balanceFluid.build(
      {
        pitch: this.parts.get('Anterior_Semicircular_Canal')?.mesh,
        yaw: this.parts.get('Lateral_Semicircular_Canal')?.mesh,
        roll: this.parts.get('Posterior_Semicircular_Canal')?.mesh,
      },
      this.parts.get('Vestibular_Nerve')?.mesh,
      this.vestNerveCurve
    );
    this.scene.add(this.balanceFluid.group);
    for (const cid of [
      'Anterior_Semicircular_Canal',
      'Lateral_Semicircular_Canal',
      'Posterior_Semicircular_Canal',
    ] as const) {
      const part = this.parts.get(cid);
      const anchor = this.balanceFluid.getCanalAnchorWorld(cid);
      if (part && anchor) {
        part.worldCenterLocal.copy(part.mesh.worldToLocal(anchor.clone()));
      }
    }

    this.cortiStage.build();
    this.scene.add(this.cortiStage.group);

    this.savedNerveDock = nerveDock;
    this.scene.add(this.brainCortex.group);

    const eustBox = getWorldBox('Eustachian_Tube');
    const eustMesh = this.parts.get('Eustachian_Tube')?.mesh ?? null;
    this.middleEarDynamics.build(malleusBox, incusBox, drumBox, eustBox, eustMesh);
    this.scene.add(this.middleEarDynamics.ligamentGroup);
    this.scene.add(this.middleEarDynamics.eustachianGroup);
  }

  private injectBasilarWaveShader(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPeakU = this.basilarUniforms.uPeakU;
      shader.uniforms.uPeakU2 = this.basilarUniforms.uPeakU2;
      shader.uniforms.uPhase = this.basilarUniforms.uPhase;
      shader.uniforms.uActive = this.basilarUniforms.uActive;
      shader.uniforms.uDualActive = this.basilarUniforms.uDualActive;
      shader.uniforms.uNihl = this.basilarUniforms.uNihl;

      const bekFn = `
        float bekEnv(float u, float pk) {
          float d = u - pk;
          return d <= 0.0 ? exp(-pow(d / 0.18, 2.0)) : exp(-pow(d / 0.055, 2.0));
        }
      `;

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
           uniform float uNihl;
           ${bekFn}`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vEarUv = uv;
           float basalMask = mix(1.0, smoothstep(0.24, 0.44, uv.x), uNihl);
           float env = bekEnv(uv.x, uPeakU);
           float ripple = sin(uv.x * 44.0 - uPhase) * env;
           float env2 = bekEnv(uv.x, uPeakU2);
           float ripple2 = sin(uv.x * 24.0 - uPhase * 0.72) * env2 * uDualActive;
           transformed.y += (ripple + ripple2) * 0.022 * uActive * basalMask;`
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
           uniform float uNihl;
           ${bekFn}`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float fMask = mix(1.0, smoothstep(0.24, 0.44, vEarUv.x), uNihl);
           vec3 spectrum = mix(
             vec3(0.26, 0.22, 0.82),
             mix(
               vec3(0.14, 0.82, 0.42),
               mix(vec3(0.96, 0.76, 0.14), vec3(0.94, 0.26, 0.16), smoothstep(0.75, 1.0, vEarUv.x)),
               smoothstep(0.42, 0.78, vEarUv.x)
             ),
             smoothstep(0.0, 0.52, vEarUv.x)
           );
           float peakEnv = bekEnv(vEarUv.x, uPeakU);
           float pulseWave = 0.65 + 0.35 * sin(vEarUv.x * 38.0 - uPhase);
           vec3 peakGlow = vec3(0.16, 0.94, 1.0);
           float peakEnv2 = bekEnv(vEarUv.x, uPeakU2) * uDualActive;
           vec3 peakGlow2 = vec3(1.0, 0.72, 0.16);
           float nihlZone = (1.0 - smoothstep(0.18, 0.38, vEarUv.x)) * uNihl;
           totalEmissiveRadiance += spectrum * 0.12;
           totalEmissiveRadiance += peakGlow * peakEnv * fMask * (0.85 + 1.25 * pulseWave * uActive);
           totalEmissiveRadiance += peakGlow2 * peakEnv2 * fMask * (0.85 + 1.25 * uActive);
           totalEmissiveRadiance += vec3(0.62, 0.10, 0.12) * nihlZone * 0.72;`
        );
    };
    mat.customProgramCacheKey = () => 'basilar_wave_v3';
  }

  private injectHairCellsShader(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPeakU = this.basilarUniforms.uPeakU;
      shader.uniforms.uPeakU2 = this.basilarUniforms.uPeakU2;
      shader.uniforms.uPhase = this.basilarUniforms.uPhase;
      shader.uniforms.uActive = this.basilarUniforms.uActive;
      shader.uniforms.uDualActive = this.basilarUniforms.uDualActive;
      shader.uniforms.uNihl = this.basilarUniforms.uNihl;

      const bekFn = `
        float bekHairEnv(float u, float pk) {
          float d = u - pk;
          return d <= 0.0 ? exp(-pow(d / 0.15, 2.0)) : exp(-pow(d / 0.055, 2.0));
        }
      `;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aSpiralU;
           varying float vSpiralU;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vSpiralU = aSpiralU;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying float vSpiralU;
           uniform float uPeakU;
           uniform float uPeakU2;
           uniform float uPhase;
           uniform float uActive;
           uniform float uDualActive;
           uniform float uNihl;
           ${bekFn}`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float hMask = mix(1.0, smoothstep(0.24, 0.44, vSpiralU), uNihl);
           float h1 = bekHairEnv(vSpiralU, uPeakU);
           float h2 = bekHairEnv(vSpiralU, uPeakU2) * uDualActive;
           float fire = 0.65 + 0.35 * sin(vSpiralU * 38.0 - uPhase);
           float nihlDead = (1.0 - smoothstep(0.18, 0.38, vSpiralU)) * uNihl;
           totalEmissiveRadiance += vec3(0.20, 0.95, 1.0) * h1 * hMask * (0.7 + 1.15 * fire * uActive);
           totalEmissiveRadiance += vec3(1.0, 0.76, 0.22) * h2 * hMask * (0.7 + 1.15 * fire * uActive);
           totalEmissiveRadiance += vec3(0.55, 0.08, 0.10) * nihlDead * 0.70;`
        );
    };
    mat.customProgramCacheKey = () => 'hair_cells_wave_v1';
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
  private static readonly CUTAWAY_PAIR_MAP: Partial<Record<EarPartId, EarPartId>> = {
    Auditory_Canal: 'Auditory_Canal_Front',
    Auditory_Canal_Front: 'Auditory_Canal',
    Eustachian_Tube: 'Eustachian_Tube_Front',
    Eustachian_Tube_Front: 'Eustachian_Tube',
    Cochlea_Shell_Back: 'Cochlea_Shell_Front',
    Cochlea_Shell_Front: 'Cochlea_Shell_Back',
  };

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

      const pairedId = EarSceneManager.CUTAWAY_PAIR_MAP[id];
      if (this.hiddenParts.has(id) || (pairedId !== undefined && this.hiddenParts.has(pairedId))) {
        part.mesh.visible = false;
        continue;
      }

      if (isHousing && !this.boneVisible) {
        part.mesh.visible = false;
        continue;
      }

      if (this.viewMode === 'cutaway') {
        part.mesh.visible = !meta.isFrontCap;
        const isCanal =
          id === 'Anterior_Semicircular_Canal' ||
          id === 'Lateral_Semicircular_Canal' ||
          id === 'Posterior_Semicircular_Canal';
        if (
          id === 'Cochlea_Shell_Back' &&
          this.activeTab === 'cochlea' &&
          this.crystalCochlea &&
          this.crystalCochleaMat
        ) {
          part.mesh.material = this.crystalCochleaMat;
        } else if (isCanal && this.balanceAxis !== 'none') {
          part.mesh.material = part.xrayMaterial;
        } else {
          part.mesh.material = part.origMaterial;
        }
      } else if (this.viewMode === 'exterior') {
        part.mesh.visible = !meta.isCutawayOnly && id !== 'Basilar_Membrane' && id !== 'Hair_Cells_Organ';
        const isCanal =
          id === 'Anterior_Semicircular_Canal' ||
          id === 'Lateral_Semicircular_Canal' ||
          id === 'Posterior_Semicircular_Canal';
        part.mesh.material = isCanal && this.balanceAxis !== 'none' ? part.xrayMaterial : part.origMaterial;
      } else {
        part.mesh.visible = !meta.isCutawayOnly;
        part.mesh.material = meta.isTranslucentShellInXray ? part.xrayMaterial : part.origMaterial;
      }
    }
    this.syncOverlayVisibility();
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

  private ensureBrainLoaded(): void {
    if (this.brainLoaded || this.brainLoading || this.disposed) return;
    this.brainLoading = true;
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    const gltfLoader = new GLTFLoader().setDRACOLoader(dracoLoader);
    gltfLoader
      .loadAsync(`${import.meta.env.BASE_URL}assets/brain_cortex.glb`)
      .then((brainGltf) => {
        if (this.disposed) return;
        this.brainModelScene = brainGltf?.scene ?? null;
        this.brainCortex.build(this.audNerveEndW, this.brainModelScene, this.savedNerveDock);
        this.brainLoaded = true;
        this.syncOverlayVisibility();
      })
      .catch(() => {
        if (this.disposed) return;
        this.brainCortex.build(this.audNerveEndW, null, this.savedNerveDock);
        this.brainLoaded = true;
        this.syncOverlayVisibility();
      })
      .finally(() => {
        this.brainLoading = false;
        dracoLoader.dispose();
      });
  }

  public selectPart(id: EarPartId | null, focusCamera = false): void {
    if (id) {
      const part = this.parts.get(id);
      const pairedId = EarSceneManager.CUTAWAY_PAIR_MAP[id];
      const pairedPart = pairedId ? this.parts.get(pairedId) : undefined;
      if (part) {
        let changedVis = false;
        if (this.isolatedPart !== null && this.isolatedPart !== id) {
          this.isolatedPart = null;
          changedVis = true;
        }
        if (this.hiddenParts.has(id)) {
          this.hiddenParts.delete(id);
          changedVis = true;
        }
        if (EAR_PARTS[id].isHousingTissue && !this.boneVisible) {
          this.boneVisible = true;
          this.onBoneVisibleChangeCallback?.(true);
          changedVis = true;
        }
        if (changedVis) this.applyVisibilityAndMaterials();

        const isAnyVisible = part.mesh.visible || Boolean(pairedPart?.mesh.visible);
        if (!isAnyVisible) {
          const targetMode: ViewMode = EAR_PARTS[id].isFrontCap ? 'exterior' : 'cutaway';
          if (this.viewMode !== targetMode) {
            this.viewMode = targetMode;
            this.onViewModeChangeCallback?.(targetMode);
            this.applyVisibilityAndMaterials();
          }
        }
      }
    }
    this.selectedId = id;
    this.updateSelectionVisuals();
    this.onSelectCallback?.(id);
    if (id && focusCamera) {
      const meta = EAR_PARTS[id];
      this.flyTo(new THREE.Vector3(...meta.focusPos), new THREE.Vector3(...meta.focusTarget));
    }
  }

  private getTargetEardrumBulge(): { bulge: number; norm: number } {
    if (this.pathology === 'blockedEustachian') {
      if (this.eustachianMode === 'ascentOutward') return { bulge: -0.115, norm: -1.0 };
      if (this.eustachianMode === 'fluDescentInward') return { bulge: 0.105, norm: 1.0 };
      return { bulge: 0.0, norm: 0.0 };
    }
    if (this.eardrumBulgeOverride !== null) {
      const norm = THREE.MathUtils.clamp(this.eardrumBulgeOverride / 0.105, -1, 1);
      return { bulge: this.eardrumBulgeOverride, norm };
    }
    return { bulge: 0.0, norm: 0.0 };
  }

  private getPathologyProfile() {
    const base = PATHOLOGIES.find((p) => p.id === this.pathology) ?? PATHOLOGIES[0];
    if (this.pathology === 'blockedEustachian') {
      const target = this.getTargetEardrumBulge();
      const isEqualized =
        this.eustachianMode === 'equalized' ||
        (this.eardrumBulgeOverride !== null && Math.abs(this.eardrumBulgeOverride) < 0.001);
      return {
        ...base,
        eardrumBulge: target.bulge,
        eardrumAmpScale: isEqualized ? 1.0 : 0.22,
        ossicleAmpScale: isEqualized ? 1.0 : 0.28,
        cochleaDriveScale: isEqualized ? 1.0 : 0.35,
        neuralRate: isEqualized ? 1.0 : 0.42,
      };
    }
    return base;
  }

  private syncOverlayVisibility(): void {
    const prof = this.getPathologyProfile();
    const isEar = this.microView === 'ear';
    if (this.sssBackLight) {
      this.sssBackLight.intensity = isEar ? 1.85 : 0.08;
    }
    if (this.earModelGroup) this.earModelGroup.visible = isEar;
    this.cortiStage.group.visible = !isEar;

    this.waveGroup.visible = isEar && this.motionEnabled && !prof.bypassOuterMiddle;
    this.boneConductionGroup.visible = isEar && this.motionEnabled && prof.bypassOuterMiddle;
    const brainShowing =
      isEar &&
      this.neuralVisible &&
      (this.brainOverlayForced || this.activeTab === 'transduction' || this.singlePulseActive);
    if (brainShowing) {
      this.ensureBrainLoaded();
    }
    this.brainCortex.group.visible = brainShowing && this.brainLoaded;
    this.neuralGroup.visible =
      isEar &&
      this.motionEnabled &&
      this.neuralVisible &&
      this.activeTab !== 'pressure' &&
      (this.activeTab === 'cochlea' || this.balanceAxis === 'none') &&
      !brainShowing;
    this.cortexNodeGroup.visible =
      isEar &&
      this.motionEnabled &&
      this.neuralVisible &&
      (this.activeTab === 'transduction' || this.singlePulseActive) &&
      !this.brainOverlayForced &&
      !this.brainCortex.group.visible;
    this.windowArrowsGroup.visible =
      isEar &&
      this.motionEnabled &&
      !prof.bypassOuterMiddle &&
      this.explodeAmount < 0.12 &&
      (this.activeTab === 'transduction' || this.activeTab === 'cochlea' || this.brainOverlayForced);
    this.pressureOverlayGroup.visible =
      isEar &&
      this.activeTab === 'pressure' &&
      this.showPhysicsOverlay &&
      this.explodeAmount < 0.12 &&
      this.isolatedPart === null;
    this.cochleaFluid.group.visible =
      isEar &&
      this.viewMode !== 'exterior' &&
      this.explodeAmount < 0.12 &&
      this.isolatedPart === null;
    this.balanceFluid.group.visible =
      isEar &&
      this.activeTab !== 'cochlea' &&
      (this.viewMode !== 'exterior' || this.balanceAxis !== 'none') &&
      this.explodeAmount < 0.12;
    this.middleEarDynamics.ligamentGroup.visible =
      isEar && this.boneVisible && this.explodeAmount < 0.08 && this.isolatedPart === null;
    this.middleEarDynamics.eustachianGroup.visible =
      isEar &&
      this.explodeAmount < 0.12 &&
      this.isolatedPart === null &&
      (this.pathology === 'blockedEustachian' || this.spotlightParts?.has('Eustachian_Tube') === true);
  }

  private syncPhase2Uniforms(): void {
    const prof = this.getPathologyProfile();
    const dbAmp = 0.45 + 0.75 * Math.max(0, Math.min(1, (this.soundDb - 20) / 90));
    const active = this.motionEnabled ? 1.0 : 0.0;
    const teachBoost =
      this.exaggeratedMotion && (this.activeTab === 'transduction' || this.activeTab === 'pressure') ? 2.15 : 1.0;
    if (this.reducedMotion) {
      const target = this.getTargetEardrumBulge();
      this.currentEardrumBulge = target.bulge;
      this.currentEardrumBulgeNorm = target.norm;
      this.eardrumUniforms.uBulge.value = target.bulge;
      this.eardrumUniforms.uBulgeNorm.value = target.norm;
    }
    this.eardrumUniforms.uAmp.value = active * prof.eardrumAmpScale * dbAmp * teachBoost;
    this.basilarUniforms.uNihl.value = prof.highFreqLoss ? 1.0 : 0.0;
    this.basilarUniforms.uActive.value = active * prof.cochleaDriveScale * dbAmp;
    this.syncOverlayVisibility();
  }

  public setActiveTab(tab: AppTabId): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    if (tab !== 'transduction' && this.singlePulseActive) {
      this.singlePulseActive = false;
      this.onPulseUpdateCallback?.({ active: false, progress: 0, stage: null });
    }
    this.applyVisibilityAndMaterials();
    this.syncPhase2Uniforms();
    if (tab !== 'cochlea') {
      this.onCochleaAnchorsCallback?.([]);
    }
  }

  public setMechanicsParams(areaRatio: number, leverRatio: number): void {
    this.areaRatio = THREE.MathUtils.clamp(areaRatio, 1, 30);
    this.leverRatio = THREE.MathUtils.clamp(leverRatio, 0.8, 2.2);
    this.setPressureGainFactor((this.areaRatio * this.leverRatio) / 26);
    this.updateSelectionVisuals();
  }

  public setShowPhysicsOverlay(show: boolean): void {
    this.showPhysicsOverlay = show;
    this.syncOverlayVisibility();
    this.updateSelectionVisuals();
  }

  public setCrystalCochlea(enabled: boolean): void {
    this.crystalCochlea = enabled;
    this.applyVisibilityAndMaterials();
  }

  public setExaggeratedMotion(enabled: boolean): void {
    this.exaggeratedMotion = enabled;
    this.syncPhase2Uniforms();
  }

  public setMicroView(mode: 'ear' | 'corti'): void {
    if (this.microView === mode) return;
    this.microView = mode;
    if (mode === 'corti') {
      this.savedEarCamera = {
        pos: this.camera.position.clone(),
        target: this.controls.target.clone(),
      };
      this.flyTo(new THREE.Vector3(-2.28, 0.82, -2.64), new THREE.Vector3(-0.36, -0.10, 0.02));
    } else if (this.savedEarCamera) {
      this.flyTo(this.savedEarCamera.pos.clone(), this.savedEarCamera.target.clone());
      this.savedEarCamera = null;
    }
    this.syncOverlayVisibility();
    if (mode === 'corti') {
      this.lastLabelsSig = '';
      this.lastCochleaAnchorsSig = '';
      this.onLabelsCallback?.([]);
      this.onCochleaAnchorsCallback?.([]);
    } else {
      this.lastCortiLabelsSig = '';
      this.onCortiLabelsCallback?.([]);
    }
  }

  public setCortiPhaseMode(mode: CortiPhaseMode): void {
    this.cortiPhaseMode = mode;
  }

  public setCortiCameraPreset(preset: CortiCameraPreset): void {
    if (this.microView !== 'corti') return;
    if (preset === 'top') {
      this.flyTo(new THREE.Vector3(-0.24, 2.28, 0.62), new THREE.Vector3(-0.24, 0.02, 0.02));
    } else if (preset === 'bottomNerve') {
      this.flyTo(new THREE.Vector3(-1.38, -1.25, -1.30), new THREE.Vector3(-0.36, -0.26, -0.22));
    } else {
      this.flyTo(new THREE.Vector3(-2.28, 0.82, -2.64), new THREE.Vector3(-0.36, -0.10, 0.02));
    }
  }

  public setBalanceAxis(axis: BalanceAxis): void {
    this.balanceAxis = axis;
    this.applyVisibilityAndMaterials();
  }

  public setEustachianMode(mode: EustachianPressureMode): void {
    if (mode === 'equalized' && this.prevEustachianMode !== 'equalized' && this.pathology === 'blockedEustachian') {
      this.eardrumEqFlash = 1.0;
    }
    this.prevEustachianMode = mode;
    this.eustachianMode = mode;
    this.syncPhase2Uniforms();
  }

  public setSpotlightParts(ids: EarPartId[] | null): void {
    this.spotlightParts = ids && ids.length > 0 ? new Set(ids) : null;
    this.syncOverlayVisibility();
    this.updateSelectionVisuals();
  }

  public setRegionGlow(region: 'outer' | 'middle' | 'inner' | null): void {
    this.regionGlow = region;
    this.updateSelectionVisuals();
  }

  public setBrainVisible(show: boolean): void {
    this.brainOverlayForced = show;
    this.syncOverlayVisibility();
  }

  public flyAlongSpline(
    waypoints: [number, number, number][],
    targetWaypoints: [number, number, number][],
    durationSec: number
  ): void {
    if (waypoints.length < 2 || targetWaypoints.length < 2) return;
    const posPts = waypoints.map((p) => new THREE.Vector3(...p));
    const tgtPts = targetWaypoints.map((p) => new THREE.Vector3(...p));
    if (this.reducedMotion) {
      this.camera.position.copy(posPts[posPts.length - 1]);
      this.controls.target.copy(tgtPts[tgtPts.length - 1]);
      this.controls.update();
      this.splineAnim = null;
      return;
    }
    this.cameraAnim = null;
    this.splineAnim = {
      active: true,
      t: 0,
      duration: Math.max(0.5, durationSec),
      posCurve: new THREE.CatmullRomCurve3(posPts),
      targetCurve: new THREE.CatmullRomCurve3(tgtPts),
    };
  }

  public triggerSinglePulse(): void {
    if (!this.motionEnabled) {
      this.setMotion(true);
    }
    this.singlePulseActive = true;
    this.singlePulseProgress = 0;
    this.lastPulseStage = 'acoustic';
    this.lastPulseEmitAt = performance.now();
    this.syncOverlayVisibility();
    this.onPulseUpdateCallback?.({ active: true, progress: 0, stage: 'acoustic' });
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
      const malleus = this.parts.get('Malleus');
      if (malleus) {
        malleus.mesh.rotation.z = malleus.baseRotation.z + this.currentEardrumBulgeNorm * 0.13;
        malleus.mesh.position.x += this.currentEardrumBulge * 0.26;
      }
      const incus = this.parts.get('Incus');
      if (incus) {
        incus.mesh.rotation.z = incus.baseRotation.z + this.currentEardrumBulgeNorm * 0.055;
      }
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
    this.updateSelectionVisuals();
  }

  public setPathology(mode: PathologyId): void {
    this.pathology = mode;
    this.syncPhase2Uniforms();
  }

  public setNeuralVisible(visible: boolean): void {
    this.neuralVisible = visible;
    this.syncOverlayVisibility();
  }

  public setHighlightedParts(ids: EarPartId[]): void {
    this.highlightedParts = new Set(ids);
    this.updateSelectionVisuals();
  }

  public setLabelsVisible(visible: boolean): void {
    this.labelsVisible = visible;
    this.lastLabelsSig = '';
    this.lastCortiLabelsSig = '';
    if (!visible) {
      this.onLabelsCallback?.([]);
      this.onCortiLabelsCallback?.([]);
    }
  }

  private flyTo(toPos: THREE.Vector3, toTarget: THREE.Vector3): void {
    this.splineAnim = null;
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

  private getPulseStage(p: number): PulseStage {
    if (p < 0.28) return 'acoustic';
    if (p < 0.56) return 'mechanical';
    if (p < 0.78) return 'fluid';
    return 'electrical';
  }

  private getHeatColor(gainFactor: number): THREE.Color {
    const t = THREE.MathUtils.clamp((gainFactor - 0.05) / 1.15, 0, 1);
    if (t < 0.5) {
      return this.tmpColor.setHex(0x0284c7).lerp(new THREE.Color(0xf59e0b), t * 2);
    }
    return this.tmpColor.setHex(0xf59e0b).lerp(new THREE.Color(0xef4444), (t - 0.5) * 2);
  }

  private updateSelectionVisuals(): void {
    const pulseStage = this.singlePulseActive ? this.getPulseStage(this.singlePulseProgress) : null;
    const selectedPairId = this.selectedId ? EarSceneManager.CUTAWAY_PAIR_MAP[this.selectedId] : undefined;
    for (const [id, part] of this.parts) {
      const mat = part.mesh.material;
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (id === this.selectedId || (selectedPairId !== undefined && id === selectedPairId)) {
        mat.emissive.setHex(0x0ea5e9);
        mat.emissiveIntensity = 0.55;
      } else if (this.regionGlow) {
        const reg = EAR_PARTS[id].region;
        if (reg === this.regionGlow) {
          if (id === 'Pinna' && this.regionGlow === 'outer') {
            mat.emissive.setHex(0xd97757);
            mat.emissiveIntensity = 0.08;
          } else {
            mat.emissive.setHex(
              this.regionGlow === 'outer' ? 0xf59e0b : this.regionGlow === 'middle' ? 0x38bdf8 : 0x2dd4bf
            );
            mat.emissiveIntensity = 0.42;
          }
        } else {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0.0;
        }
      } else if (this.balanceAxis !== 'none') {
        const activeCanal =
          this.balanceAxis === 'pitch'
            ? 'Anterior_Semicircular_Canal'
            : this.balanceAxis === 'yaw'
            ? 'Lateral_Semicircular_Canal'
            : 'Posterior_Semicircular_Canal';
        if (id === activeCanal || id === 'Vestibular_Nerve') {
          mat.emissive.setHex(
            this.balanceAxis === 'pitch' ? 0x38bdf8 : this.balanceAxis === 'yaw' ? 0x2dd4bf : 0xa78bfa
          );
          mat.emissiveIntensity = id === 'Vestibular_Nerve' ? 0.42 : 0.14;
        } else {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0.0;
        }
      } else if (pulseStage) {
        let matched = false;
        let pulseColor = 0x38bdf8;
        if (pulseStage === 'acoustic' && (id === 'Pinna' || id === 'Auditory_Canal' || id === 'Auditory_Canal_Front')) {
          matched = true;
          pulseColor = 0x38bdf8;
        } else if (
          pulseStage === 'mechanical' &&
          (id === 'Eardrum' || id === 'Malleus' || id === 'Incus' || id === 'Stapes')
        ) {
          matched = true;
          pulseColor = 0xfbbf24;
        } else if (
          pulseStage === 'fluid' &&
          (id === 'Oval_Window' || id === 'Round_Window' || id === 'Basilar_Membrane')
        ) {
          matched = true;
          pulseColor = 0x2dd4bf;
        } else if (pulseStage === 'electrical' && (id === 'Hair_Cells_Organ' || id === 'Auditory_Nerve')) {
          matched = true;
          pulseColor = 0xfde047;
        }
        if (matched) {
          mat.emissive.setHex(pulseColor);
          mat.emissiveIntensity = 0.72;
        } else {
          mat.emissive.setHex(id === 'Basilar_Membrane' || id === 'Hair_Cells_Organ' ? 0x0f5c58 : 0x000000);
          mat.emissiveIntensity = id === 'Basilar_Membrane' || id === 'Hair_Cells_Organ' ? 0.16 : 0.0;
        }
      } else if (this.activeTab === 'pressure' && this.showPhysicsOverlay && (id === 'Eardrum' || id === 'Stapes' || id === 'Oval_Window')) {
        if (id === 'Eardrum') {
          mat.emissive.setHex(0x0284c7);
          mat.emissiveIntensity = 0.40;
        } else {
          mat.emissive.copy(this.getHeatColor(this.pressureGainFactor));
          mat.emissiveIntensity = 0.25 + 0.65 * Math.min(1.2, this.pressureGainFactor);
        }
      } else if (this.highlightedParts.has(id)) {
        if (id === 'Pinna') {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0.0;
        } else {
          mat.emissive.setHex(0xf59e0b);
          mat.emissiveIntensity = 0.45;
        }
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

    if (this.splineAnim?.active) {
      this.splineAnim.t += dt / Math.max(this.splineAnim.duration, 0.001);
      const u = Math.min(1, this.splineAnim.t);
      const ease = u * u * (3 - 2 * u);
      this.splineAnim.posCurve.getPoint(ease, this.camera.position);
      this.splineAnim.targetCurve.getPoint(ease, this.controls.target);
      if (u >= 1) this.splineAnim.active = false;
    } else if (this.cameraAnim?.active) {
      this.cameraAnim.t += dt / Math.max(this.cameraAnim.duration, 0.001);
      const u = Math.min(1, this.cameraAnim.t);
      const ease = 1 - Math.pow(1 - u, 3);
      this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, ease);
      this.controls.target.lerpVectors(this.cameraAnim.fromTarget, this.cameraAnim.toTarget, ease);
      if (u >= 1) this.cameraAnim.active = false;
    }

    const targetBulge = this.getTargetEardrumBulge();
    const bulgeDamp = this.reducedMotion ? 1.0 : 1 - Math.exp(-dt * 7.5);
    this.currentEardrumBulge = THREE.MathUtils.lerp(this.currentEardrumBulge, targetBulge.bulge, bulgeDamp);
    this.currentEardrumBulgeNorm = THREE.MathUtils.lerp(this.currentEardrumBulgeNorm, targetBulge.norm, bulgeDamp);
    if (this.eardrumEqFlash > 0) {
      this.eardrumEqFlash = Math.max(0, this.eardrumEqFlash - dt * 0.9);
    }
    this.eardrumUniforms.uBulge.value = this.currentEardrumBulge;
    this.eardrumUniforms.uBulgeNorm.value = this.currentEardrumBulgeNorm;
    this.eardrumUniforms.uEqFlash.value = this.eardrumEqFlash;

    const malleusBulgeRot = this.currentEardrumBulgeNorm * 0.13;
    const malleusBulgeShiftX = this.currentEardrumBulge * 0.26;
    const incusBulgeRot = this.currentEardrumBulgeNorm * 0.055;

    const prof = this.getPathologyProfile();
    const dbAmp = 0.45 + 0.75 * Math.max(0, Math.min(1, (this.soundDb - 20) / 90));

    if (this.motionEnabled) {
      const freqFactor = 0.8 + 1.4 * ((Math.log10(this.frequencyHz) - 2.0) / 1.9);
      const teachBoost =
        this.exaggeratedMotion && (this.activeTab === 'transduction' || this.activeTab === 'pressure') ? 2.15 : 1.0;

      if (this.singlePulseActive) {
        this.singlePulseProgress += dt / 4.8;
        if (this.singlePulseProgress >= 1.0) {
          this.singlePulseActive = false;
          this.singlePulseProgress = 0;
          this.lastPulseStage = null;
          this.syncOverlayVisibility();
          this.updateSelectionVisuals();
          this.onPulseUpdateCallback?.({ active: false, progress: 0, stage: null });
        } else {
          const st = this.getPulseStage(this.singlePulseProgress);
          const nowTs = performance.now();
          if (st !== this.lastPulseStage) {
            this.lastPulseStage = st;
            this.updateSelectionVisuals();
          }
          if (nowTs - this.lastPulseEmitAt > 65 || st !== this.lastPulseStage) {
            this.lastPulseEmitAt = nowTs;
            this.onPulseUpdateCallback?.({ active: true, progress: this.singlePulseProgress, stage: st });
          }
        }
      }

      this.simTime += dt * this.motionSpeed * 12.0 * freqFactor;
      this.pulseTime += dt * THREE.MathUtils.clamp(0.45 + this.motionSpeed * 0.95, 0.45, 1.4);
      const s = Math.sin(this.simTime);

      if (!prof.bypassOuterMiddle) {
        // Funnel rings in concha bowl
        for (let i = 0; i < this.waveRings.length; i++) {
          const phase = (this.simTime * 0.20 + i / this.waveRings.length) % 1.0;
          const ring = this.waveRings[i];
          ring.position.x = THREE.MathUtils.lerp(-1.08, -0.74, phase);
          ring.position.y = -0.065;
          ring.position.z = THREE.MathUtils.lerp(-0.24, -0.21, phase);
          const mat = ring.material as THREE.MeshBasicMaterial;
          mat.opacity = Math.sin(phase * Math.PI) * 0.44 * Math.min(1.2, dbAmp);
        }

        // Longitudinal compression-rarefaction air particles in auditory canal
        if (this.airParticles && this.airParticleBase.length > 0) {
          const pActive = this.singlePulseActive && this.singlePulseProgress < 0.34;
          const uPulse = this.singlePulseProgress / 0.32;
          const pDispAmp = 0.024 * Math.min(1.25, dbAmp) * (this.exaggeratedMotion ? 1.25 : 0.85);
          for (let i = 0; i < this.airParticleBase.length; i++) {
            const b = this.airParticleBase[i];
            const kPhase = b.u * 13.0 - this.simTime;
            const disp = Math.sin(kPhase) * pDispAmp;
            let comp = Math.max(0, Math.min(1, Math.cos(kPhase) * 0.5 + 0.5));
            let pulseBoost = 0;
            if (pActive) {
              pulseBoost = Math.exp(-Math.pow((b.u - uPulse) / 0.12, 2));
              comp = Math.max(comp, pulseBoost);
            }
            this.tmpObj.position.set(b.x + disp, b.y, b.z);
            this.tmpObj.scale.setScalar(0.68 + 0.72 * comp + 0.35 * pulseBoost);
            this.tmpObj.updateMatrix();
            this.airParticles.setMatrixAt(i, this.tmpObj.matrix);
            this.tmpColor.copy(this.tmpColorRare).lerp(this.tmpColorComp, comp);
            if (pulseBoost > 0.1) {
              this.tmpColor.lerp(this.tmpColorHot, pulseBoost * 0.65);
            }
            this.airParticles.setColorAt(i, this.tmpColor);
          }
          this.airParticles.instanceMatrix.needsUpdate = true;
          if (this.airParticles.instanceColor) this.airParticles.instanceColor.needsUpdate = true;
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

      const ossGain = prof.ossicleAmpScale * this.pressureGainFactor * dbAmp * teachBoost;
      const malleus = this.parts.get('Malleus');
      if (malleus) {
        const mt = this.getStageProgress(EAR_PARTS.Malleus.explodeStage, this.explodeAmount);
        const [mx, my, mz] = EAR_PARTS.Malleus.explodeOffset;
        malleus.mesh.rotation.z =
          malleus.baseRotation.z + malleusBulgeRot + s * 0.048 * prof.eardrumAmpScale * dbAmp * teachBoost;
        malleus.mesh.position.set(
          malleus.basePosition.x + mx * mt + malleusBulgeShiftX,
          malleus.basePosition.y + my * mt,
          malleus.basePosition.z + mz * mt
        );
      }
      const incus = this.parts.get('Incus');
      if (incus) {
        incus.mesh.rotation.z = incus.baseRotation.z + incusBulgeRot + s * 0.038 * ossGain;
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
      const effectiveRound = prof.bypassOuterMiddle ? 0.010 * dbAmp : 0.013 * Math.min(1.5, cochDrive);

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

      // Sync Oval / Round anti-phase pressure-release arrows
      if (this.windowArrowsGroup.visible && this.ovalArrow && this.roundArrow) {
        const oShift = s * effectiveOval * 2.2;
        this.ovalArrow.position.x = this.ovalBasePos.x + oShift;
        this.ovalArrow.scale.setScalar(0.85 + 0.35 * Math.abs(s));
        this.roundArrow.position.x = this.roundBasePos.x - oShift;
        this.roundArrow.scale.setScalar(0.85 + 0.35 * Math.abs(s));
      }

      // Sync middle-ear lever geometry & force vector arrows (Tab 2)
      if (this.pressureOverlayGroup.visible && this.fDrumArrow && this.fOvalArrow) {
        const drumDisp = s * 0.022 * prof.eardrumAmpScale * dbAmp;
        const ovalDisp = s * 0.016 * ossGain;
        this.fDrumArrow.scale.set(0.8 + 0.3 * (0.5 + 0.5 * s), 1, 1);
        this.fOvalArrow.scale.set((0.65 + 0.55 * this.leverRatio) * (0.85 + 0.28 * (0.5 + 0.5 * s)), 1, 1);
        if (this.leverDrumLine && this.leverOvalLine && ovalWin) {
          const pDrum = this.leverDrumLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          pDrum.setXYZ(1, this.drumBasePos.x + drumDisp, this.drumBasePos.y, this.drumBasePos.z);
          pDrum.needsUpdate = true;
          const pOval = this.leverOvalLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          const ox = this.ovalCenterBaseW.x + (ovalWin.mesh.position.x - ovalWin.basePosition.x);
          const oy = this.ovalCenterBaseW.y + (ovalWin.mesh.position.y - ovalWin.basePosition.y);
          const oz = this.ovalCenterBaseW.z + (ovalWin.mesh.position.z - ovalWin.basePosition.z);
          pOval.setXYZ(1, ox + ovalDisp, oy, oz);
          pOval.needsUpdate = true;
        }
      }

      // Neural action-potential streaks along Auditory_Nerve + cochlear tonotopic origin routing
      const nihlDrop = prof.highFreqLoss && this.frequencyHz > 2500 ? 0.16 : 1.0;
      const pulseStrength = prof.neuralRate * nihlDrop * Math.max(0.3, dbAmp);
      const audNervePart = this.parts.get('Auditory_Nerve');
      const nerveShiftX = audNervePart ? audNervePart.mesh.position.x - audNervePart.basePosition.x : 0;
      const nerveShiftY = audNervePart ? audNervePart.mesh.position.y - audNervePart.basePosition.y : 0;
      const nerveShiftZ = audNervePart ? audNervePart.mesh.position.z - audNervePart.basePosition.z : 0;
      this.tmpNerveShift.set(nerveShiftX, nerveShiftY, nerveShiftZ);

      const dualActive = this.secondFrequencyHz !== null;
      const isCochleaTab =
        this.activeTab === 'cochlea' &&
        this.explodeAmount < 0.12 &&
        this.spiralCurvePts.length >= 2 &&
        this.audNerveSliceCenters.length >= 2;

      if (isCochleaTab) {
        const u1 = this.basilarUniforms.uPeakU.value;
        const path1 = this.getCachedTonotopicPath(1, u1, this.tmpNerveShift);
        const col1 = dualActive ? 0x38bdf8 : this.getTonotopicHex(u1);

        if (this.cochleaLeadLine1 && path1) {
          this.cochleaLeadLine1.visible = true;
          if (this.cochleaLeadBuiltKey1 !== this.cachedPathKey1) {
            this.cochleaLeadLine1.geometry.dispose();
            this.cochleaLeadLine1.geometry = new THREE.TubeGeometry(path1, 36, 0.0048, 6, false);
            this.cochleaLeadBuiltKey1 = this.cachedPathKey1;
          }
          (this.cochleaLeadLine1.material as THREE.MeshBasicMaterial).color.setHex(col1);
        }
        if (this.cochleaPeakNode1) {
          if (this.sampleBasilarWorldAtU(u1, this.tmpPulsePt)) {
            this.cochleaPeakNode1.visible = true;
            this.cochleaPeakNode1.position.copy(this.tmpPulsePt);
            this.cochleaPeakNode1.position.z += 0.028;
            this.cochleaPeakNode1.scale.setScalar(0.88 + 0.25 * Math.sin(this.simTime * 3.0));
            const outerMesh = this.cochleaPeakNode1.children[0] as THREE.Mesh | undefined;
            if (outerMesh) (outerMesh.material as THREE.MeshBasicMaterial).color.setHex(col1);
          } else {
            this.cochleaPeakNode1.visible = false;
          }
        }

        let path2: THREE.CatmullRomCurve3 | null = null;
        if (dualActive) {
          const u2 = this.basilarUniforms.uPeakU2.value;
          path2 = this.getCachedTonotopicPath(2, u2, this.tmpNerveShift);
          if (this.cochleaLeadLine2 && path2) {
            this.cochleaLeadLine2.visible = true;
            if (this.cochleaLeadBuiltKey2 !== this.cachedPathKey2) {
              this.cochleaLeadLine2.geometry.dispose();
              this.cochleaLeadLine2.geometry = new THREE.TubeGeometry(path2, 36, 0.0048, 6, false);
              this.cochleaLeadBuiltKey2 = this.cachedPathKey2;
            }
            (this.cochleaLeadLine2.material as THREE.MeshBasicMaterial).color.setHex(0xfbbf24);
          }
          if (this.cochleaPeakNode2) {
            if (this.sampleBasilarWorldAtU(u2, this.tmpPulsePt)) {
              this.cochleaPeakNode2.visible = true;
              this.cochleaPeakNode2.position.copy(this.tmpPulsePt);
              this.cochleaPeakNode2.position.z += 0.028;
              this.cochleaPeakNode2.scale.setScalar(0.88 + 0.25 * Math.cos(this.simTime * 3.0));
            } else {
              this.cochleaPeakNode2.visible = false;
            }
          }
        } else {
          if (this.cochleaLeadLine2) this.cochleaLeadLine2.visible = false;
          if (this.cochleaPeakNode2) this.cochleaPeakNode2.visible = false;
        }

        const nihlDrop1 = prof.highFreqLoss && this.frequencyHz > 2500 ? 0.16 : 1.0;
        const nihlDrop2 = prof.highFreqLoss && (this.secondFrequencyHz ?? 0) > 2500 ? 0.16 : 1.0;

        for (let i = 0; i < this.neuralPulses.length; i++) {
          const orb = this.neuralPulses[i];
          const useSecond = dualActive && i % 2 === 1 && path2 !== null;
          const activeCurve = useSecond ? path2! : path1;
          const streamDrop = useSecond ? nihlDrop2 : nihlDrop1;
          const streamStrength = prof.neuralRate * streamDrop * Math.max(0.35, dbAmp);

          const slotCount = dualActive ? Math.ceil(this.neuralPulses.length / 2) : this.neuralPulses.length;
          const slotIdx = dualActive ? Math.floor(i / 2) : i;
          const phase = (this.pulseTime * (0.34 + 0.14 * streamStrength) + slotIdx / slotCount) % 1.0;

          if (activeCurve) {
            activeCurve.getPoint(phase, this.tmpPulsePt);
            activeCurve.getPoint(Math.min(1, phase + 0.025), this.tmpLookAhead);
            orb.position.copy(this.tmpPulsePt);
            orb.lookAt(this.tmpLookAhead);
          }
          orb.scale.setScalar(streamDrop < 0.5 ? 0.55 : 1.0);
          const mat = orb.material as THREE.MeshBasicMaterial;
          mat.color.setHex(useSecond ? 0xfbbf24 : col1);
          mat.opacity = (0.35 + 0.65 * Math.sin(phase * Math.PI)) * Math.min(1.0, streamStrength * 1.15);
        }
      } else {
        if (this.cochleaLeadLine1) this.cochleaLeadLine1.visible = false;
        if (this.cochleaLeadLine2) this.cochleaLeadLine2.visible = false;
        if (this.cochleaPeakNode1) this.cochleaPeakNode1.visible = false;
        if (this.cochleaPeakNode2) this.cochleaPeakNode2.visible = false;

        const baseCurve = this.audNerveFrontCurve ?? this.audNerveCurve;
        for (let i = 0; i < this.neuralPulses.length; i++) {
          const orb = this.neuralPulses[i];
          const fiberIdx = i % 3;
          const phase = (this.pulseTime * (0.34 + 0.14 * pulseStrength) + i / this.neuralPulses.length) % 1.0;
          if (baseCurve) {
            baseCurve.getPoint(phase, this.tmpPulsePt);
            baseCurve.getPoint(Math.min(1, phase + 0.025), this.tmpLookAhead);
          } else {
            this.tmpPulsePt.lerpVectors(this.audNerveStartW, this.audNerveEndW, phase);
            this.tmpLookAhead.copy(this.audNerveEndW);
          }
          const extraZ = this.audNerveFrontCurve ? 0 : THREE.MathUtils.lerp(0.064, 0.056, phase);
          orb.position.set(
            this.tmpPulsePt.x + nerveShiftX,
            this.tmpPulsePt.y + (fiberIdx - 1) * 0.011 + nerveShiftY,
            this.tmpPulsePt.z + extraZ + nerveShiftZ
          );
          orb.lookAt(
            this.tmpLookAhead.x + nerveShiftX,
            this.tmpLookAhead.y + (fiberIdx - 1) * 0.011 + nerveShiftY,
            this.tmpLookAhead.z + extraZ + nerveShiftZ
          );
          orb.scale.setScalar(1.0);
          const mat = orb.material as THREE.MeshBasicMaterial;
          if (dualActive) {
            mat.color.setHex(i % 2 === 0 ? 0x38bdf8 : 0xfbbf24);
          } else {
            mat.color.setHex(i % 2 === 0 ? 0xfde047 : 0xc084fc);
          }
          const singleBoost =
            this.singlePulseActive && this.singlePulseProgress >= 0.72 ? 1.4 : 1.0;
          mat.opacity = Math.sin(phase * Math.PI) * Math.min(1.0, pulseStrength * singleBoost);
        }
      }

      if (this.cortexNodeGroup.visible && this.cortexCoreMesh && this.cortexHaloMesh) {
        this.cortexNodeGroup.position.set(
          this.audNerveEndW.x + 0.08 + nerveShiftX,
          this.audNerveEndW.y + nerveShiftY,
          this.audNerveEndW.z + nerveShiftZ
        );
        const flashStage =
          this.singlePulseActive && this.singlePulseProgress >= 0.74
            ? 1.45
            : 1.0 + 0.16 * Math.sin(this.simTime * 0.85) * pulseStrength;
        this.cortexCoreMesh.scale.setScalar(flashStage);
        this.cortexHaloMesh.scale.setScalar(flashStage * (1.0 + 0.25 * Math.abs(Math.sin(this.simTime * 0.6))));
        (this.cortexCoreMesh.material as THREE.MeshBasicMaterial).opacity =
          Math.min(1.0, 0.55 + 0.42 * pulseStrength);
      }

      this.basilarUniforms.uPhase.value = this.simTime * 1.4;
      this.cochleaFluid.update(
        this.simTime * 1.4,
        this.basilarUniforms.uPeakU.value,
        this.secondFrequencyHz !== null ? this.basilarUniforms.uPeakU2.value : null,
        this.basilarUniforms.uActive.value,
        prof.highFreqLoss
      );
      this.balanceFluid.update(this.simTime, this.pulseTime, this.balanceAxis, true);
      this.cortiStage.update(
        this.simTime,
        this.frequencyHz,
        dbAmp,
        prof.cochleaDriveScale,
        prof.highFreqLoss,
        true,
        this.cortiPhaseMode
      );
      this.brainCortex.update(
        this.pulseTime,
        pulseStrength,
        this.singlePulseActive && this.singlePulseProgress >= 0.72,
        true
      );
      this.middleEarDynamics.update(this.simTime, this.eustachianMode, true);
    } else {
      const malleus = this.parts.get('Malleus');
      if (malleus) {
        const mt = this.getStageProgress(EAR_PARTS.Malleus.explodeStage, this.explodeAmount);
        const [mx, my, mz] = EAR_PARTS.Malleus.explodeOffset;
        malleus.mesh.rotation.z = malleus.baseRotation.z + malleusBulgeRot;
        malleus.mesh.position.set(
          malleus.basePosition.x + mx * mt + malleusBulgeShiftX,
          malleus.basePosition.y + my * mt,
          malleus.basePosition.z + mz * mt
        );
      }
      const incus = this.parts.get('Incus');
      if (incus) {
        incus.mesh.rotation.z = incus.baseRotation.z + incusBulgeRot;
      }
      this.balanceFluid.update(this.simTime, this.pulseTime, this.balanceAxis, false);
      this.cortiStage.update(
        this.simTime,
        this.frequencyHz,
        dbAmp,
        prof.cochleaDriveScale,
        prof.highFreqLoss,
        false,
        this.cortiPhaseMode
      );
      this.brainCortex.update(this.pulseTime, 0.5, false, false);
      this.middleEarDynamics.update(this.simTime, this.eustachianMode, false);
    }

    this.controls.update();
    this.renderFrame();

    if (this.microView === 'ear' && (this.labelsVisible || this.spotlightParts !== null) && this.onLabelsCallback) {
      this.emitProjectedLabels();
    }
    if (this.microView === 'corti' && this.labelsVisible && this.onCortiLabelsCallback) {
      this.emitCortiLabels();
    }
    if (this.activeTab === 'cochlea' && this.microView === 'ear' && this.onCochleaAnchorsCallback) {
      this.emitCochleaAnchors();
    }
  }

  private getTonotopicHex(u: number): number {
    if (u < 0.34) return 0x38bdf8; // Base high frequency (cyan-blue)
    if (u < 0.65) return 0x2dd4bf; // Mid cochlea (teal)
    return 0xfbbf24; // Apex low frequency (amber-gold)
  }

  private sampleBasilarWorldAtU(u: number, out: THREE.Vector3): boolean {
    const basilar = this.parts.get('Basilar_Membrane');
    if (!basilar || this.spiralCurvePts.length < 2) return false;
    const clamped = THREE.MathUtils.clamp(u, 0, 1);
    const pts = this.spiralCurvePts;
    if (clamped <= pts[0].u) {
      out.copy(pts[0].pos);
    } else if (clamped >= pts[pts.length - 1].u) {
      out.copy(pts[pts.length - 1].pos);
    } else {
      let lo = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        if (clamped >= pts[i].u && clamped <= pts[i + 1].u) {
          lo = i;
          break;
        }
      }
      const span = Math.max(1e-5, pts[lo + 1].u - pts[lo].u);
      const t = (clamped - pts[lo].u) / span;
      out.lerpVectors(pts[lo].pos, pts[lo + 1].pos, t);
    }
    basilar.mesh.localToWorld(out);
    return true;
  }

  private getCachedTonotopicPath(
    slot: 1 | 2,
    uPeak: number,
    nerveShift: THREE.Vector3
  ): THREE.CatmullRomCurve3 | null {
    if (this.audNerveSliceCenters.length < 2) return null;
    const key = `${uPeak.toFixed(3)}|${nerveShift.x.toFixed(3)}|${nerveShift.y.toFixed(3)}|${nerveShift.z.toFixed(3)}`;
    if (slot === 1 && key === this.cachedPathKey1 && this.cachedPath1) return this.cachedPath1;
    if (slot === 2 && key === this.cachedPathKey2 && this.cachedPath2) return this.cachedPath2;

    const peakW = new THREE.Vector3();
    if (!this.sampleBasilarWorldAtU(uPeak, peakW)) return null;
    peakW.z += 0.025;

    const norm = THREE.MathUtils.clamp((uPeak - 0.08) / 0.84, 0, 1);
    const firstSlice = this.audNerveSliceCenters[0];
    const firstFrontZ = this.audNerveSliceFrontZ[0] ?? firstSlice.z + 0.065;
    const firstHalfH = this.audNerveSliceHalfH[0] ?? 0.055;
    const firstLaneY = THREE.MathUtils.lerp(-firstHalfH * 0.45, firstHalfH * 0.45, norm);
    const funnelMid = new THREE.Vector3(
      THREE.MathUtils.lerp(peakW.x, firstSlice.x + nerveShift.x, 0.55),
      THREE.MathUtils.lerp(peakW.y, firstSlice.y + nerveShift.y + firstLaneY, 0.55),
      Math.max(peakW.z, firstFrontZ + nerveShift.z) + 0.018
    );

    const pts: THREE.Vector3[] = [peakW, funnelMid];
    for (let i = 0; i < this.audNerveSliceCenters.length; i++) {
      const c = this.audNerveSliceCenters[i];
      const fz = this.audNerveSliceFrontZ[i] ?? c.z + 0.065;
      const hh = this.audNerveSliceHalfH[i] ?? 0.055;
      const laneY = THREE.MathUtils.lerp(-hh * 0.46, hh * 0.46, norm);
      pts.push(new THREE.Vector3(c.x + nerveShift.x, c.y + nerveShift.y + laneY, fz + nerveShift.z + 0.014));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    if (slot === 1) {
      this.cachedPathKey1 = key;
      this.cachedPath1 = curve;
    } else {
      this.cachedPathKey2 = key;
      this.cachedPath2 = curve;
    }
    return curve;
  }

  private emitCochleaAnchors(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const basilar = this.parts.get('Basilar_Membrane');
    if (!basilar) return;

    const projectLocal = (id: 'base' | 'apex', localPos: THREE.Vector3): CochleaAnchor => {
      this.tmpLabelVec.copy(localPos);
      basilar.mesh.localToWorld(this.tmpLabelVec);
      this.tmpLabelVec.project(this.camera);
      const inFront = this.tmpLabelVec.z >= -1 && this.tmpLabelVec.z <= 1;
      const sx = (this.tmpLabelVec.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpLabelVec.y * 0.5 + 0.5) * h;
      const inside = sx > 32 && sx < w - 32 && sy > 32 && sy < h - 32;
      return { id, x: sx, y: sy, visible: inFront && inside };
    };

    const out = [
      projectLocal('base', this.cochleaBaseAnchorLocal),
      projectLocal('apex', this.cochleaApexAnchorLocal),
    ];
    const sig = out.map((a) => `${a.id}:${a.visible ? 1 : 0}:${Math.round(a.x)}:${Math.round(a.y)}`).join('|');
    if (sig !== this.lastCochleaAnchorsSig) {
      this.lastCochleaAnchorsSig = sig;
      this.onCochleaAnchorsCallback?.(out);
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
      const inSpotlight = this.spotlightParts ? this.spotlightParts.has(id) : false;
      const shouldShow =
        part.mesh.visible &&
        (this.spotlightParts
          ? inSpotlight
          : id === this.selectedId || (!this.selectedId && meta.showLabelByDefault) || Boolean(meta.showLabelByDefault));
      if (!shouldShow) continue;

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
    const sig = projected.map((l) => `${l.id}:${l.visible ? 1 : 0}:${Math.round(l.x)}:${Math.round(l.y)}`).join('|');
    if (sig !== this.lastLabelsSig) {
      this.lastLabelsSig = sig;
      this.onLabelsCallback?.(projected);
    }
  }

  private emitCortiLabels(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const anchors = this.cortiStage.getLabelAnchorsWorld();
    const projected: ProjectedCortiLabel[] = [];
    const tmp = this.tmpLabelVec;

    for (const a of anchors) {
      tmp.copy(a.pos).project(this.camera);
      const inFront = tmp.z >= -1 && tmp.z <= 1;
      const sx = (tmp.x * 0.5 + 0.5) * w;
      const sy = (-tmp.y * 0.5 + 0.5) * h;
      const inside = sx > 36 && sx < w - 36 && sy > 36 && sy < h - 36;
      projected.push({
        id: a.id,
        x: sx,
        y: sy,
        visible: inFront && inside,
      });
    }
    const sig = projected.map((l) => `${l.id}:${l.visible ? 1 : 0}:${Math.round(l.x)}:${Math.round(l.y)}`).join('|');
    if (sig !== this.lastCortiLabelsSig) {
      this.lastCortiLabelsSig = sig;
      this.onCortiLabelsCallback?.(projected);
    }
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
      setActiveTab: (tab) => this.setActiveTab(tab),
      setShowPhysicsOverlay: (show) => this.setShowPhysicsOverlay(show),
      setCrystalCochlea: (enabled) => this.setCrystalCochlea(enabled),
      setMicroView: (mode) => this.setMicroView(mode),
      setCortiPhaseMode: (mode) => this.setCortiPhaseMode(mode),
      setCortiCameraPreset: (preset) => this.setCortiCameraPreset(preset),
      setBalanceAxis: (axis) => this.setBalanceAxis(axis),
      setEustachianMode: (mode) => this.setEustachianMode(mode),
      setSpotlightParts: (ids) => this.setSpotlightParts(ids),
      setRegionGlow: (region) => this.setRegionGlow(region),
      setBrainVisible: (show) => this.setBrainVisible(show),
      flyAlongSpline: (waypoints, targetWaypoints, durationSec) =>
        this.flyAlongSpline(waypoints, targetWaypoints, durationSec),
      triggerSinglePulse: () => this.triggerSinglePulse(),
      getPerfInfo: () => this.getPerfInfo(),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.cochleaFluid.dispose();
    this.balanceFluid.dispose();
    this.cortiStage.dispose();
    this.brainCortex.dispose();
    this.middleEarDynamics.dispose();
    this.gtaoPass.dispose();
    this.composer.dispose();
    this.pinnaThicknessTex?.dispose();
    this.crystalCochleaMat?.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line || obj instanceof THREE.InstancedMesh) {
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
