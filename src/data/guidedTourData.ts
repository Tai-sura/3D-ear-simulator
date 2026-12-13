import type { EarPartId, ViewMode } from './earAnatomy';

export type BalanceAxis = 'none' | 'pitch' | 'yaw' | 'roll';

export interface BalanceAxisMeta {
  id: Exclude<BalanceAxis, 'none'>;
  canalPart: EarPartId;
  title: { zh: string; en: string };
  motionLabel: { zh: string; en: string };
  detail: { zh: string; en: string };
  color: string;
}

export const BALANCE_AXES: BalanceAxisMeta[] = [
  {
    id: 'pitch',
    canalPart: 'Anterior_Semicircular_Canal',
    title: { zh: '點頭（前後俯仰 Pitch）', en: 'Nodding (Pitch Axis)' },
    motionLabel: { zh: '前半規管（上半規管）內淋巴流動', en: 'Anterior Canal Endolymph Flow' },
    detail: {
      zh: '頭部上下點頭時，前半規管內淋巴因慣性滯後流動並刺激感覺毛細胞，訊號經前庭神經（非聽神經）傳至大腦。',
      en: 'Sagittal nodding shifts endolymph inside the anterior semicircular canal, bending crista hair cells to send vestibular (non-hearing) impulses.',
    },
    color: '#38bdf8',
  },
  {
    id: 'yaw',
    canalPart: 'Lateral_Semicircular_Canal',
    title: { zh: '搖頭（左右平轉 Yaw）', en: 'Shaking Head (Yaw Axis)' },
    motionLabel: { zh: '外半規管（水平半規管）內淋巴流動', en: 'Lateral Canal Endolymph Flow' },
    detail: {
      zh: '頭部左右水平轉動時，近水平排列的外半規管探測旋轉方向，只點亮前庭神經支，不會產生聽覺。',
      en: 'Horizontal turning drives endolymph around the lateral semicircular canal, firing the vestibular nerve alone without exciting hearing.',
    },
    color: '#2dd4bf',
  },
  {
    id: 'roll',
    canalPart: 'Posterior_Semicircular_Canal',
    title: { zh: '側傾（左右歪頭 Roll）', en: 'Head Tilt (Roll Axis)' },
    motionLabel: { zh: '後半規管內淋巴流動', en: 'Posterior Canal Endolymph Flow' },
    detail: {
      zh: '頭部向左右肩側傾時，垂直正交的後半規管感應翻滾角加速度，與前庭協同維持身體空間平衡。',
      en: 'Lateral ear-to-shoulder tilting stimulates the orthogonal posterior semicircular canal to track roll direction for spatial balance.',
    },
    color: '#a78bfa',
  },
];

export interface TourStage {
  id:
    | 'overview'
    | 'canalFlythrough'
    | 'ossicles'
    | 'eustachian'
    | 'cochleaCorti'
    | 'balance'
    | 'brainCortex';
  index: number;
  durationSec: number;
  title: { zh: string; en: string };
  badge: { zh: string; en: string };
  subtitle: { zh: string; en: string };
  keywords: { zh: string[]; en: string[] };
  viewMode: ViewMode;
  microView: 'ear' | 'corti';
  spotlightParts: EarPartId[];
  regionGlow?: 'outer' | 'middle' | 'inner' | null;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  splineWaypoints?: [number, number, number][];
  splineTargets?: [number, number, number][];
  audioZh?: string;
  audioEn?: string;
  durationSecEn?: number;
}

export const GUIDED_TOUR_STAGES: TourStage[] = [
  {
    id: 'overview',
    index: 0,
    durationSec: 12,
    durationSecEn: 13,
    audioZh: 'audio/tour_zh/01-overview.mp3',
    audioEn: 'audio/tour_en/01-overview.mp3',
    title: { zh: '三部分構造總覽', en: 'Three Regions of the Ear' },
    badge: { zh: '1/7 · 總覽', en: '1/7 · Overview' },
    subtitle: {
      zh: '人耳分為外耳、中耳與內耳三部分：先收集聲波，經中耳放大壓強，再在內耳轉為電神經脈衝與平衡訊號。',
      en: 'The ear divides into outer, middle, and inner regions — capturing sound waves, amplifying pressure in the middle ear, then turning them into electrical impulses and balance signals in the inner ear.',
    },
    keywords: {
      zh: ['外耳', '中耳', '內耳', '機械振動', '電神經脈衝'],
      en: ['outer', 'middle', 'inner', 'mechanical vibration', 'electrical impulses'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Pinna', 'Malleus', 'Basilar_Membrane'],
    regionGlow: 'outer',
    cameraPos: [-0.82, 0.28, 6.25],
    cameraTarget: [0.35, -0.06, -0.12],
  },
  {
    id: 'canalFlythrough',
    index: 1,
    durationSec: 11,
    durationSecEn: 8,
    audioZh: 'audio/tour_zh/02-canalFlythrough.mp3',
    audioEn: 'audio/tour_en/02-canalFlythrough.mp3',
    title: { zh: '耳道第一身穿梭', en: 'Ear Canal Fly-Through' },
    badge: { zh: '2/7 · 外耳穿梭', en: '2/7 · Fly-Through' },
    subtitle: {
      zh: '耳廓收集空氣中的聲波，沿微 S 形聽道引導至具放射狀膠原纖維的鼓膜，氣壓變化使鼓膜產生機械振動。',
      en: 'The pinna funnels sound waves through the S-curved auditory canal toward the radially fibrous eardrum, vibrating it mechanically.',
    },
    keywords: {
      zh: ['耳廓', '空氣中的聲波', '聽道', '鼓膜', '機械振動'],
      en: ['pinna', 'sound waves', 'auditory canal', 'eardrum', 'mechanically'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Pinna', 'Auditory_Canal', 'Eardrum'],
    regionGlow: null,
    cameraPos: [-0.36, 0.06, 0.96],
    cameraTarget: [0.14, -0.03, -0.14],
    splineWaypoints: [
      [-2.35, 0.14, 1.85],
      [-1.15, 0.10, 1.35],
      [-0.62, 0.08, 1.12],
      [-0.36, 0.06, 0.96],
    ],
    splineTargets: [
      [-0.85, -0.02, -0.10],
      [-0.30, -0.03, -0.12],
      [0.06, -0.03, -0.13],
      [0.14, -0.03, -0.14],
    ],
  },
  {
    id: 'ossicles',
    index: 2,
    durationSec: 13,
    durationSecEn: 12,
    audioZh: 'audio/tour_zh/03-ossicles.mp3',
    audioEn: 'audio/tour_en/03-ossicles.mp3',
    title: { zh: '聽小骨 26× 壓強放大', en: 'Ossicles 26× Amplification' },
    badge: { zh: '3/7 · 中耳槓桿', en: '3/7 · Middle Ear' },
    subtitle: {
      zh: '懸吊於韌帶支點的錘骨、砧骨與鐙骨以 1.3× 槓桿結合 20× 鼓膜與卵圓窗面積比（P = F/A），將液體介面壓強放大 26 倍！',
      en: 'Suspended by ligaments, the malleus, incus, and stapes pair a 1.3× lever with a 20× area ratio (P = F/A) to amplify oval-window pressure 26×.',
    },
    keywords: {
      zh: ['錘骨', '砧骨', '鐙骨', '1.3× 槓桿', '20×', '26 倍'],
      en: ['malleus', 'incus', 'stapes', '1.3× lever', '20× area ratio', '26×'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Eardrum', 'Malleus', 'Incus', 'Stapes', 'Oval_Window'],
    regionGlow: null,
    cameraPos: [0.26, 0.18, 1.12],
    cameraTarget: [0.33, 0.14, -0.12],
  },
  {
    id: 'eustachian',
    index: 3,
    durationSec: 13,
    durationSecEn: 10,
    audioZh: 'audio/tour_zh/04-eustachian.mp3',
    audioEn: 'audio/tour_en/04-eustachian.mp3',
    title: { zh: '耳咽管氣壓平衡動態', en: 'Eustachian Pressure Balance' },
    badge: { zh: '4/7 · 氣壓平衡', en: '4/7 · Pressure' },
    subtitle: {
      zh: '若耳咽管阻塞，中耳與大氣壓差令鼓膜凸出或內陷而難自由振動；吞嚥時耳咽管打開，氣流流通即恢復兩側壓強平衡。',
      en: 'Blocked Eustachian pressure bulges or retracts the eardrum; swallowing briefly opens the tube so airflow equalizes middle-ear and atmospheric pressure.',
    },
    keywords: {
      zh: ['耳咽管阻塞', '鼓膜凸出或內陷', '吞嚥', '壓強平衡'],
      en: ['Blocked Eustachian', 'bulges or retracts', 'swallowing', 'equalizes'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Eardrum', 'Eustachian_Tube'],
    regionGlow: null,
    cameraPos: [0.52, -0.32, 3.05],
    cameraTarget: [0.46, -0.36, -0.16],
  },
  {
    id: 'cochleaCorti',
    index: 4,
    durationSec: 14,
    durationSecEn: 11,
    audioZh: 'audio/tour_zh/05-cochleaCorti.mp3',
    audioEn: 'audio/tour_en/05-cochleaCorti.mp3',
    title: { zh: '耳蝸行波 × 3D 毛細胞微觀', en: 'Cochlea Fluid & 3D Hair Cells' },
    badge: { zh: '5/7 · 內耳轉換', en: '5/7 · Hair Cells' },
    subtitle: {
      zh: '卵圓窗推動耳蝸外淋巴起波（圓窗反相外凸釋壓），基底膜帶動內淋巴推彎 3D 感覺毛細胞纖毛，瞬間激發金色電神經脈衝！',
      en: 'The oval window drives perilymph ripples (relieved by the round window); basilar waves shear 3D stereocilia in endolymph, firing golden nerve impulses!',
    },
    keywords: {
      zh: ['卵圓窗', '外淋巴', '圓窗', '內淋巴', '感覺毛細胞纖毛', '電神經脈衝'],
      en: ['oval window', 'perilymph', 'round window', 'endolymph', 'stereocilia', 'nerve impulses'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Oval_Window', 'Basilar_Membrane', 'Hair_Cells_Organ', 'Round_Window'],
    regionGlow: null,
    cameraPos: [0.74, 0.22, 1.52],
    cameraTarget: [0.74, 0.14, -0.06],
  },
  {
    id: 'balance',
    index: 5,
    durationSec: 12,
    durationSecEn: 11,
    audioZh: 'audio/tour_zh/06-balance.mp3',
    audioEn: 'audio/tour_en/06-balance.mp3',
    title: { zh: '半規管平衡系統（非聽覺）', en: 'Semicircular Canals (Balance)' },
    badge: { zh: '6/7 · 平衡感知', en: '6/7 · Balance' },
    subtitle: {
      zh: '注意 DSE 常考陷阱：三條正交半規管內的內淋巴流動負責探測頭部運動方向，脈衝走前庭神經，並不負責聽覺。',
      en: 'Key DSE distinction: endolymph flow inside the three orthogonal semicircular canals detects head rotation and fires the vestibular nerve—NOT hearing.',
    },
    keywords: {
      zh: ['半規管', '內淋巴', '頭部運動方向', '前庭神經', '並不負責聽覺'],
      en: ['semicircular canals', 'endolymph', 'head rotation', 'vestibular nerve', 'NOT hearing'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Anterior_Semicircular_Canal', 'Lateral_Semicircular_Canal', 'Vestibular_Nerve'],
    regionGlow: null,
    cameraPos: [0.70, 0.42, 1.58],
    cameraTarget: [0.68, 0.28, -0.24],
  },
  {
    id: 'brainCortex',
    index: 6,
    durationSec: 12,
    durationSecEn: 9,
    audioZh: 'audio/tour_zh/07-brainCortex.mp3',
    audioEn: 'audio/tour_en/07-brainCortex.mp3',
    title: { zh: '聽神經上行 → 大腦顳葉聽覺中樞', en: 'Auditory Nerve → Brain Temporal Lobe' },
    badge: { zh: '7/7 · 大腦詮釋', en: '7/7 · Brain' },
    subtitle: {
      zh: '聽神經把電神經脈衝傳送至腦幹並上行至大腦皮層顳葉的聽覺中樞，經大腦詮釋後方真正產生「聽覺」。',
      en: 'The auditory nerve conducts action potentials via the brainstem up to the auditory cortex in the temporal lobe, where the brain interprets sound.',
    },
    keywords: {
      zh: ['聽神經', '電神經脈衝', '大腦皮層顳葉', '聽覺中樞', '詮釋'],
      en: ['auditory nerve', 'action potentials', 'temporal lobe', 'auditory cortex', 'interprets'],
    },
    viewMode: 'cutaway',
    microView: 'ear',
    spotlightParts: ['Auditory_Nerve'],
    regionGlow: null,
    cameraPos: [1.06, 0.34, 4.75],
    cameraTarget: [1.22, 0.22, 0.06],
  },
];
