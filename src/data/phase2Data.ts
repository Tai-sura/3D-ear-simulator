import { CameraPresetId, EarPartId } from './earAnatomy';

export type AppTabId = 'anatomy' | 'transduction' | 'pressure' | 'cochlea' | 'pathology';

export type PathologyId =
  | 'normal'
  | 'blockedEustachian'
  | 'conductiveLoss'
  | 'nihl'
  | 'boneConduction';

export type EustachianPressureMode = 'ascentOutward' | 'fluDescentInward' | 'equalized';

export type TransductionStageType = 'acoustic' | 'mechanical' | 'fluid' | 'electrical';

export interface TransductionStep {
  id: string;
  index: number;
  stageType: TransductionStageType;
  title: { zh: string; en: string };
  detail: { zh: string; en: string };
  energyTag: { zh: string; en: string };
  highlightParts: EarPartId[];
  cameraPreset: CameraPresetId;
}

export const PHYSICS_TRANSDUCTION_STEPS: TransductionStep[] = [
  {
    id: 'phy-1',
    index: 1,
    stageType: 'acoustic',
    title: { zh: '1. 耳廓收集並引導聲波', en: '1. Pinna Collects Sound Waves' },
    detail: {
      zh: '耳廓收集空氣中的縱波聲波，經外耳道集中導向鼓膜（~3–4 kHz 易產生共振放大）。',
      en: 'The pinna collects incoming sound waves and funnels them through the ear canal towards the eardrum.',
    },
    energyTag: { zh: '聲波能量（空氣壓強變化）', en: 'Acoustic Wave (Air Pressure)' },
    highlightParts: ['Pinna', 'Auditory_Canal'],
    cameraPreset: 'heroThreeQuarter',
  },
  {
    id: 'phy-2',
    index: 2,
    stageType: 'mechanical',
    title: { zh: '2. 聲波壓強差令鼓膜振動', en: '2. Eardrum Converts Waves to Vibrations' },
    detail: {
      zh: '聲波對鼓膜施加交替變化的空氣壓強，使鼓膜產生同頻率的機械振動。',
      en: 'The sound waves exert a changing air pressure on the eardrum and vibrate it.',
    },
    energyTag: { zh: '聲波 → 機械振動', en: 'Acoustic → Mechanical' },
    highlightParts: ['Eardrum'],
    cameraPreset: 'ossiclesMacro',
  },
  {
    id: 'phy-3',
    index: 3,
    stageType: 'mechanical',
    title: { zh: '3. 聽小骨放大並傳遞振動至卵圓窗', en: '3. Ear Bones Amplify & Pass to Oval Window' },
    detail: {
      zh: '與鼓膜相連的聽小骨（錘骨、砧骨、鐙骨）藉槓桿效應（1.3×）與面積差（20×）將壓強放大 26 倍後傳給卵圓窗。',
      en: 'The ear bones (ossicles) connected to the eardrum amplify (26× pressure gain) and pass the vibration to the oval window.',
    },
    energyTag: { zh: '機械槓桿壓強放大（26×）', en: 'Mechanical Amplification (26×)' },
    highlightParts: ['Malleus', 'Incus', 'Stapes', 'Oval_Window'],
    cameraPreset: 'ossiclesMacro',
  },
  {
    id: 'phy-4',
    index: 4,
    stageType: 'fluid',
    title: { zh: '4. 卵圓窗推動耳蝸液體（圓窗同步釋壓）', en: '4. Oval Window Vibrates Cochlear Fluid' },
    detail: {
      zh: '卵圓窗振動把機械能傳入充滿液體的耳蝸，沿基底膜引發與頻率對應的行波振動，圓窗同步外凸釋放液壓。',
      en: 'The oval window vibrates the fluid in the cochlea, exciting the basilar membrane while the round window relieves pressure concurrently.',
    },
    energyTag: { zh: '機械 → 液體波動', en: 'Mechanical → Fluid Wave' },
    highlightParts: ['Oval_Window', 'Cochlea_Shell_Back', 'Basilar_Membrane', 'Round_Window'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'phy-5',
    index: 5,
    stageType: 'electrical',
    title: { zh: '5. 毛細胞把振動轉為電訊號', en: '5. Hair Cells Convert Vibration to Electrical Signals' },
    detail: {
      zh: '耳蝸內相應共振位置的感覺毛細胞偵測基底膜振動，將機械振動轉化為電訊號（神經脈衝）。',
      en: 'The sensory hair cells in the cochlea detect and convert the vibrations into electrical signals.',
    },
    energyTag: { zh: '機械 → 電訊號（換能）', en: 'Mechanical → Electrical Signal' },
    highlightParts: ['Hair_Cells_Organ', 'Basilar_Membrane'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'phy-6',
    index: 6,
    stageType: 'electrical',
    title: { zh: '6. 聽神經傳送電訊號至大腦詮釋', en: '6. Auditory Nerve Carries Signal to Brain' },
    detail: {
      zh: '聽神經把電訊號傳送往大腦（大腦聽覺中樞）進行詮釋，最終形成聽覺。',
      en: 'The auditory nerve carries the electrical signal to the brain for interpretation, forming the sense of hearing.',
    },
    energyTag: { zh: '電訊號 → 大腦詮釋聽覺', en: 'Electrical Signal → Brain' },
    highlightParts: ['Auditory_Nerve'],
    cameraPreset: 'coronalCutaway',
  },
];

export const BIOLOGY_TRANSDUCTION_STEPS: TransductionStep[] = [
  {
    id: 'bio-1',
    index: 1,
    stageType: 'acoustic',
    title: { zh: '1. 耳廓收集聲波並沿聽道引導', en: '1. Pinna Collects & Directs Sound Waves' },
    detail: {
      zh: '外耳的耳廓收集空氣聲波，並沿聽道把聲波直接引導至鼓膜。',
      en: 'The pinna collects and directs sound waves along the auditory canal to the eardrum.',
    },
    energyTag: { zh: '外耳收集', en: 'Outer Ear' },
    highlightParts: ['Pinna', 'Auditory_Canal'],
    cameraPreset: 'heroThreeQuarter',
  },
  {
    id: 'bio-2',
    index: 2,
    stageType: 'mechanical',
    title: { zh: '2. 聲波使鼓膜產生振動', en: '2. Sound Waves Cause Eardrum to Vibrate' },
    detail: {
      zh: '聲波撞擊鼓膜，令鼓膜隨聲波頻率與振幅產生機械振動。',
      en: 'Sound waves cause the eardrum to vibrate.',
    },
    energyTag: { zh: '聲波 → 振動', en: 'Eardrum Vibration' },
    highlightParts: ['Eardrum'],
    cameraPreset: 'ossiclesMacro',
  },
  {
    id: 'bio-3',
    index: 3,
    stageType: 'mechanical',
    title: { zh: '3. 聽小骨放大並傳遞振動至卵圓窗', en: '3. Ear Bones Amplify & Transmit to Oval Window' },
    detail: {
      zh: '中耳三塊聽小骨將來自鼓膜的振動放大並傳遞至卵圓窗。',
      en: 'The ear bones amplify and transmit vibrations from the eardrum to the oval window.',
    },
    energyTag: { zh: '中耳放大傳導', en: 'Ossicular Gain' },
    highlightParts: ['Malleus', 'Incus', 'Stapes', 'Oval_Window'],
    cameraPreset: 'ossiclesMacro',
  },
  {
    id: 'bio-4',
    index: 4,
    stageType: 'fluid',
    title: { zh: '4. 卵圓窗振動上管的外淋巴', en: '4. Oval Window Vibrates Perilymph (Upper Canal)' },
    detail: {
      zh: '卵圓窗的振動傳入內耳耳蝸，令耳蝸上管的外淋巴產生振動。',
      en: 'The oval window vibrates, making the perilymph in the upper canal of the cochlea vibrate.',
    },
    energyTag: { zh: '外淋巴振動', en: 'Perilymph' },
    highlightParts: ['Oval_Window', 'Cochlea_Shell_Back'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'bio-5',
    index: 5,
    stageType: 'fluid',
    title: { zh: '5. 振動由外淋巴傳至中管的內淋巴', en: '5. Vibrations Transmitted to Endolymph (Central Canal)' },
    detail: {
      zh: '外淋巴的振動穿過分隔膜傳遞至耳蝸中管的內淋巴。',
      en: 'Vibrations in the perilymph are transmitted to the endolymph of the central canal.',
    },
    energyTag: { zh: '內淋巴振動', en: 'Endolymph' },
    highlightParts: ['Cochlea_Shell_Back', 'Basilar_Membrane'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'bio-6',
    index: 6,
    stageType: 'fluid',
    title: { zh: '6. 同步：外淋巴振動由圓窗外凸釋放液壓', en: '6. Concurrent: Round Window Bulges to Release Pressure' },
    detail: {
      zh: '由於耳蝸液體不可壓縮，外淋巴的振動同時傳至下管末端的圓窗，使其向中耳外凸以釋放液體壓強。',
      en: 'Concurrently, vibrations in the perilymph are transmitted to the round window, which bulges outwards into the middle ear to release fluid pressure.',
    },
    energyTag: { zh: '圓窗同步釋壓', en: 'Concurrent Pressure Relief' },
    highlightParts: ['Round_Window'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'bio-7',
    index: 7,
    stageType: 'mechanical',
    title: { zh: '7. 中管感覺毛細胞的纖毛被彎曲', en: '7. Hairs of Sensory Hair Cells Are Bent' },
    detail: {
      zh: '隨內淋巴與基底膜振動，位於耳蝸中管內的感覺毛細胞纖毛發生機械彎曲。',
      en: 'Hairs of sensory hair cells in the central canal are bent.',
    },
    energyTag: { zh: '纖毛彎曲', en: 'Hairs Bent' },
    highlightParts: ['Basilar_Membrane', 'Hair_Cells_Organ'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'bio-8',
    index: 8,
    stageType: 'electrical',
    title: { zh: '8. 感覺毛細胞受刺激並發出神經脈衝', en: '8. Sensory Hair Cells Stimulated & Send Impulses' },
    detail: {
      zh: '感覺毛細胞受到刺激後，發出神經脈衝交予聽神經。',
      en: 'The sensory hair cells become stimulated, and send out nerve impulses.',
    },
    energyTag: { zh: '神經脈衝產生', en: 'Nerve Impulses' },
    highlightParts: ['Hair_Cells_Organ'],
    cameraPreset: 'cochleaMacro',
  },
  {
    id: 'bio-9',
    index: 9,
    stageType: 'electrical',
    title: { zh: '9. 神經脈衝沿聽神經傳往大腦聽覺中樞', en: '9. Travel Along Auditory Nerve to Cerebrum' },
    detail: {
      zh: '神經脈衝沿聽神經傳遞至大腦皮層的聽覺中樞，經詮釋後產生聽覺。',
      en: 'Nerve impulses travel along the auditory nerve to the auditory centre in the cerebrum, where they are interpreted to produce the sensation of hearing.',
    },
    energyTag: { zh: '聽神經 → 大腦聽覺中樞', en: 'Auditory Centre' },
    highlightParts: ['Auditory_Nerve'],
    cameraPreset: 'coronalCutaway',
  },
];

export const I0_REF = 1e-12;
export const SPEED_OF_SOUND = 343; // m/s at 20 deg C in air
export const EAR_CANAL_LENGTH_M = 0.025; // ~25 mm

export function calcPressureGain(areaRatio: number, leverRatio: number) {
  const forceRatio = leverRatio;
  const pressureGain = areaRatio * leverRatio;
  const dbGain = 20 * Math.log10(Math.max(pressureGain, 1e-6));
  return {
    areaRatio,
    forceRatio,
    pressureGain,
    dbGain,
  };
}

export function calcIntensityFromDb(db: number): number {
  return I0_REF * Math.pow(10, db / 10);
}

export function calcDbFromIntensity(intensity: number): number {
  return 10 * Math.log10(Math.max(intensity, 1e-18) / I0_REF);
}

export function calcMultiSourceDb(singleDb: number, nSources: number): number {
  return singleDb + 10 * Math.log10(Math.max(1, nSources));
}

export function calcDistanceDbDrop(distanceRatio: number): number {
  // Inverse-square point source: I proportional to 1 / r^2 -> dL = -20 log10(r / r0)
  return -20 * Math.log10(Math.max(0.1, distanceRatio));
}

export function calcWavelengthM(hz: number): number {
  return SPEED_OF_SOUND / Math.max(20, hz);
}

export function calcCanalFundamentalHz(): number {
  // Closed-open tube f1 = v / (4L)
  return SPEED_OF_SOUND / (4 * EAR_CANAL_LENGTH_M);
}

/** Human Greenwood cochlear frequency-place map: 0.04 = base (20 kHz), 0.96 = apex (20 Hz), 4 kHz ~ 0.33. */
export function freqToBasilarNorm(hz: number): number {
  const clamped = Math.max(20, Math.min(20000, hz));
  const xFromApex = Math.log10(clamped / 165.4 + 0.88) / 2.1;
  const uFromBase = 1 - xFromApex;
  return Math.max(0.04, Math.min(0.96, uFromBase));
}

export interface EverydayDbPreset {
  id: string;
  db: number;
  zh: string;
  en: string;
}

export const EVERYDAY_DB_PRESETS: EverydayDbPreset[] = [
  { id: 'whisper', db: 25, zh: '耳語 25', en: 'Whisper 25' },
  { id: 'classroom', db: 50, zh: '安靜課室 50', en: 'Classroom 50' },
  { id: 'talk', db: 60, zh: '正常交談 60', en: 'Speech 60' },
  { id: 'street', db: 75, zh: '繁忙街道 75', en: 'Street 75' },
  { id: 'earbuds', db: 85, zh: '入耳耳機 85', en: 'Earbuds 85' },
  { id: 'concert', db: 105, zh: '演唱會 105', en: 'Concert 105' },
  { id: 'jet', db: 120, zh: '痛閾 120', en: 'Pain 120' },
];

export interface EverydayCochleaSound {
  id: string;
  hz: number;
  zh: string;
  en: string;
}

export const EVERYDAY_COCHLEA_SOUNDS: EverydayCochleaSound[] = [
  { id: 'male', hz: 130, zh: '男聲基頻 130 Hz', en: 'Male Voice 130 Hz' },
  { id: 'female', hz: 250, zh: '女聲基頻 250 Hz', en: 'Female Voice 250 Hz' },
  { id: 'vowel', hz: 1000, zh: '語音母音 1000 Hz', en: 'Vowels 1000 Hz' },
  { id: 'ring', hz: 3500, zh: '電話鈴／子音 3500 Hz', en: 'Ring / Consonants 3500 Hz' },
  { id: 'bird', hz: 6000, zh: '雀鳥叫 6000 Hz', en: 'Birdsong 6000 Hz' },
];

export interface HearingDevicePathway {
  id: string;
  name: { zh: string; en: string };
  route: { zh: string; en: string };
  conductiveResult: { zh: string; en: string };
  color: string;
}

export const HEARING_DEVICE_PATHWAYS: HearingDevicePathway[] = [
  {
    id: 'earphones',
    name: { zh: '普通耳機', en: 'Regular Earphones' },
    route: { zh: '空氣聲波 → 外耳道 → 鼓膜 → 聽小骨 → 耳蝸', en: 'Air → Canal → Eardrum → Ossicles → Cochlea' },
    conductiveResult: { zh: '受阻（遇中耳傳導障礙效果弱）', en: 'Reduced (blocked by middle-ear fault)' },
    color: '#38bdf8',
  },
  {
    id: 'hearing-aid',
    name: { zh: '傳統助聽器', en: 'Conventional Hearing Aid' },
    route: { zh: '放大空氣聲強 → 仍經鼓膜與聽小骨 → 耳蝸', en: 'Amplified Air → Still via Eardrum & Ossicles → Cochlea' },
    conductiveResult: { zh: '視殘餘傳導而定，全斷時無效', en: 'Needs intact ossicle chain' },
    color: '#fbbf24',
  },
  {
    id: 'bone-conduction',
    name: { zh: '骨傳導耳機／植入器', en: 'Bone Conduction / BAHA' },
    route: { zh: '頭骨振動 → 繞過外中耳 → 直接入耳蝸毛細胞', en: 'Skull Vibration → Bypasses Outer/Middle → Cochlea' },
    conductiveResult: { zh: '有效聽見（繞過外耳與中耳障礙）', en: 'Effective (bypasses outer & middle ear)' },
    color: '#a78bfa',
  },
];

export const AUDIOGRAM_FREQS = [250, 500, 1000, 2000, 4000, 6000, 8000] as const;

/** Clinical audiogram hearing threshold loss (dB HL, plotted top-down 0 = normal, larger = poorer). */
export const AUDIOGRAM_CURVES: Record<PathologyId, number[]> = {
  normal: [5, 5, 5, 5, 5, 5, 5],
  blockedEustachian: [28, 25, 22, 18, 16, 18, 20],
  conductiveLoss: [38, 36, 34, 30, 28, 30, 32],
  nihl: [8, 10, 14, 24, 58, 46, 32],
  boneConduction: [10, 10, 8, 8, 10, 12, 14],
};

export const ISO226_FREQS = [
  20, 31.5, 63, 125, 250, 500, 1000, 2000, 3150, 4000, 6300, 8000, 12500, 16000,
] as const;

export interface IsoContourCurve {
  phon: number;
  color: string;
  dbValues: number[];
}

/** Approximate ISO 226 equal-loudness contours (dB SPL across 20 Hz - 16 kHz) for teaching reference. */
export const ISO226_CONTOURS: IsoContourCurve[] = [
  {
    phon: 0,
    color: '#64748b',
    dbValues: [78.5, 59.5, 37.5, 22.1, 11.4, 4.4, 2.4, -1.3, -6.2, -5.8, 3.0, 12.6, 12.3, 40.0],
  },
  {
    phon: 40,
    color: '#38bdf8',
    dbValues: [99.8, 84.1, 66.4, 52.8, 44.1, 39.2, 40.0, 37.2, 33.1, 33.8, 41.2, 49.0, 46.8, 68.5],
  },
  {
    phon: 60,
    color: '#2dd4bf',
    dbValues: [109.5, 96.3, 81.2, 69.8, 62.6, 58.9, 60.0, 57.5, 53.7, 54.4, 61.1, 68.1, 65.4, 83.8],
  },
  {
    phon: 80,
    color: '#a78bfa',
    dbValues: [119.2, 108.5, 96.2, 87.1, 81.4, 78.6, 80.0, 77.9, 74.4, 75.0, 81.1, 87.3, 84.2, 99.6],
  },
  {
    phon: 100,
    color: '#fbbf24',
    dbValues: [129.0, 120.7, 111.2, 104.5, 100.3, 98.4, 100.0, 98.2, 95.1, 95.7, 101.2, 106.5, 103.3, 115.6],
  },
  {
    phon: 120,
    color: '#f87171',
    dbValues: [138.8, 132.9, 126.2, 122.0, 119.2, 118.3, 120.0, 118.6, 115.9, 116.5, 121.3, 125.8, 122.5, 132.0],
  },
];

export interface PathologyProfile {
  id: PathologyId;
  name: { zh: string; en: string };
  tag: { zh: string; en: string };
  color: string;
  summary: { zh: string; en: string };
  mechanism: { zh: string; en: string };
  examTip: { zh: string; en: string };
  eardrumBulge: number;
  eardrumAmpScale: number;
  ossicleAmpScale: number;
  cochleaDriveScale: number;
  highFreqLoss: boolean;
  bypassOuterMiddle: boolean;
  neuralRate: number;
}

export const PATHOLOGIES: PathologyProfile[] = [
  {
    id: 'normal',
    name: { zh: '正常聽覺', en: 'Normal Hearing' },
    tag: { zh: '基準狀態 · 26× 壓強放大', en: 'Baseline · 26× Gain' },
    color: '#2dd4bf',
    summary: {
      zh: '耳咽管維持中耳氣壓平衡，鼓膜自由振動，聽小骨發揮 26× 壓強放大，基底膜與毛細胞靈敏反應。',
      en: 'Balanced middle-ear pressure, free eardrum oscillation, full 26× ossicular pressure gain, and intact hair cells.',
    },
    mechanism: {
      zh: '聲波 → 鼓膜正常微幅內外擺動 → 聽小骨正常槓桿推進卵圓窗 → 耳蝸基底膜完整行波 → 聽神經脈衝頻密穩定。',
      en: 'Sound waves vibrate eardrum freely → ear bones amplify 26× onto oval window → full cochlear wave & brisk nerve impulses.',
    },
    examTip: {
      zh: 'DSE 必備對照：正常時鼓膜內外氣壓相等，不凸出亦不內陷，振動幅度最大。',
      en: 'Exam baseline: equal pressure across the eardrum ensures maximum freedom of vibration.',
    },
    eardrumBulge: 0.0,
    eardrumAmpScale: 1.0,
    ossicleAmpScale: 1.0,
    cochleaDriveScale: 1.0,
    highFreqLoss: false,
    bypassOuterMiddle: false,
    neuralRate: 1.0,
  },
  {
    id: 'blockedEustachian',
    name: { zh: '耳咽管阻塞（飛機升降／傷風耳塞）', en: 'Blocked Eustachian Tube (Blocked Hearing)' },
    tag: { zh: 'DSE 生物常考重點', en: 'DSE Bio Key Exam Point' },
    color: '#fbbf24',
    summary: {
      zh: '傷風感冒或飛機升降令耳咽管無法平衡中耳與大氣氣壓：起飛上升時鼓膜傾向外凸，傷風或降落時鼓膜傾向內陷；兩者皆令鼓膜難自由振動。',
      en: 'Blocked Eustachian tube prevents equalizing middle-ear & atmospheric pressure (ascent: bulges outward; flu/descent: retracts inward), causing blocked hearing.',
    },
    mechanism: {
      zh: '下方可切換「飛機上升（外凸）」、「傷風／下降（內陷）」與「吞口水／打呵欠」開啟耳咽管回復正常：壓差變形會大幅削弱鼓膜自由振動 → 較少感覺毛細胞受刺激 → 聽神經脈衝減少。',
      en: 'Switch between Ascent (outward), Flu/Descent (inward), and Swallow/Yawn equalization: deformed eardrum vibrates less freely → fewer sensory hair cells stimulated → fewer nerve impulses.',
    },
    examTip: {
      zh: 'HKDSE 課程常見答法：壓力無法平衡 → 鼓膜凸出變形 → 較難自由振動 → 刺激較少感覺毛細胞 → 較少神經脈衝傳往大腦。（可按下「吞口水／打呵欠」觀察鼓膜回彈復原。）',
      en: 'Standard DSE mark scheme: pressure cannot be equalized → bulging of eardrum → vibrates less freely → fewer sensory hair cells stimulated → fewer nerve impulses to the brain.',
    },
    eardrumBulge: -0.026,
    eardrumAmpScale: 0.24,
    ossicleAmpScale: 0.24,
    cochleaDriveScale: 0.30,
    highFreqLoss: false,
    bypassOuterMiddle: false,
    neuralRate: 0.32,
  },
  {
    id: 'conductiveLoss',
    name: { zh: '傳導性失聰（聽小骨硬化／中耳傳導障礙）', en: 'Conductive Hearing Loss (Ossicle Failure)' },
    tag: { zh: 'DSE 物理 · 失去 26× 壓強放大', en: 'DSE Physics · Loss of 26× Gain' },
    color: '#38bdf8',
    summary: {
      zh: '聽小骨鏈硬化或脫節，失去「20× 面積比 × 1.3× 槓桿 = 26× 壓強放大」，空氣聲波難以推動高阻抗的耳蝸液體。',
      en: 'Fixated or disrupted ear bones eliminate the 26× pressure gain needed to drive high-impedance cochlear fluid.',
    },
    mechanism: {
      zh: '注意 3D 模型：外耳道聲波仍可推振鼓膜，但因聽小骨傳導斷裂或硬化，機械能量在鼓膜與聽小骨間受阻反射，幾乎無法推動卵圓窗進入耳蝸（聽力損失 ~30 dB）。',
      en: 'Air pressure still vibrates the eardrum, but energy stalls/reflects at the decoupled ear bones instead of driving the oval window (~30 dB conductive loss).',
    },
    examTip: {
      zh: 'DSE 物理常見問答：沒有聽小骨時，因空氣與內耳液體聲阻抗差距極大，大部份聲能於介面反射；改用骨傳導耳機可繞過中耳重新聽到聲音。',
      en: 'Without functional ear bones, acoustic energy reflects at the air-fluid boundary due to impedance mismatch; bone conduction bypasses this defect.',
    },
    eardrumBulge: 0.0,
    eardrumAmpScale: 0.95,
    ossicleAmpScale: 0.10,
    cochleaDriveScale: 0.18,
    highFreqLoss: false,
    bypassOuterMiddle: false,
    neuralRate: 0.22,
  },
  {
    id: 'nihl',
    name: { zh: '噪音性高頻聽損（基部毛細胞永久受損）', en: 'Noise-Induced High-Frequency Loss (NIHL)' },
    tag: { zh: '感音神經性 · >85 dB 不可逆損害', en: 'Sensorineural · Irreversible >85 dB' },
    color: '#f87171',
    summary: {
      zh: '長期暴露於 >85 dB 強噪音會永久破壞耳蝸基部感應高頻（約 3–6 kHz）的感覺毛細胞，受損後不可再生，常先令說話子音變得模糊。',
      en: 'Prolonged >85 dB noise permanently destroys basal high-frequency sensory hair cells near the oval window (irreversible), blurring speech consonants.',
    },
    mechanism: {
      zh: '3D 耳蝸基部亮紅警示且臨床聽力圖在 4 kHz 出現明顯凹陷（臨床常見於 3000–6000 Hz，本模擬器於 >2.5 kHz 觸發神經脈衝大幅衰減），低頻（<500 Hz）則大致保留。',
      en: 'Basal cochlea shows warning tint and clinical audiogram drops sharply at 4 kHz (typical 3–6 kHz notch; simulator attenuates impulses >2.5 kHz), while <500 Hz remains largely intact.',
    },
    examTip: {
      zh: '生物與醫學物理跨科考點：外耳道於 ~3.4 kHz 駐波共振令該頻段最敏感，亦因此最易在強噪音下率先出現臨床「4 kHz 聽力切跡（Notch）」。',
      en: 'Ear-canal ~3.4 kHz resonance increases sensitivity and makes basal hair cells around 4 kHz the earliest site of noise trauma.',
    },
    eardrumBulge: 0.0,
    eardrumAmpScale: 1.0,
    ossicleAmpScale: 1.0,
    cochleaDriveScale: 1.0,
    highFreqLoss: true,
    bypassOuterMiddle: false,
    neuralRate: 1.0,
  },
  {
    id: 'boneConduction',
    name: { zh: '頭骨振動傳導（骨傳導模式）', en: 'Skull Vibration (Bone Conduction)' },
    tag: { zh: 'DSE 生物 · 繞過外耳與中耳', en: 'DSE Bio · Bypasses Outer/Middle Ear' },
    color: '#a78bfa',
    summary: {
      zh: '耳蝸感覺毛細胞對機械振動敏感，即使不經外耳道、鼓膜與聽小骨，頭顱顳骨的振動也能直接引起耳蝸振動並誘發神經脈衝。',
      en: 'Sensory hair cells of the cochlea are sensitive to vibrations, so skull vibration directly induces nerve impulses for hearing.',
    },
    mechanism: {
      zh: '3D 模型中空氣聲波與聽小骨靜止，紫青色骨傳導波直接穿過顳骨岩部激發耳蝸基底膜與聽神經（下方表列比較普通耳機、助聽器與骨傳導耳機差異）。',
      en: 'Air waves and ossicles stay still while purple skull-vibration waves pass through the temporal bone to excite cochlear hair cells directly.',
    },
    examTip: {
      zh: '為何自己聽錄音與平時聽自己說話不同？因說話時聲音同時經「空氣傳導」與「頭骨振動（骨傳導）」傳至耳蝸；骨傳導亦能助傳導性失聰患者聽聲。',
      en: 'Explains why your own recorded voice sounds different and why bone-conduction headphones work even with plugged ear canals or ossicle loss.',
    },
    eardrumBulge: 0.0,
    eardrumAmpScale: 0.05,
    ossicleAmpScale: 0.05,
    cochleaDriveScale: 0.92,
    highFreqLoss: false,
    bypassOuterMiddle: true,
    neuralRate: 0.95,
  },
];

export interface QuizQuestion {
  id: string;
  subject: 'physics' | 'biology';
  question: { zh: string; en: string };
  options: { zh: string; en: string }[];
  answerIndex: number;
  explanation: { zh: string; en: string };
}

export const QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: 'phy-q1',
    subject: 'physics',
    question: {
      zh: '若鼓膜面積為卵圓窗的 20 倍（A_oval = 0.05 A_drum），而聽小骨槓桿力臂比例為 d_drum = 1.3 d_oval，中耳把壓強放大多少倍？',
      en: 'If A_drum / A_oval = 20 (A_oval = 0.05 A_drum) and d_drum = 1.3 d_oval, what is the total pressure amplification at the oval window?',
    },
    options: [
      { zh: '15.4 倍', en: '15.4×' },
      { zh: '20 倍', en: '20×' },
      { zh: '21.3 倍', en: '21.3×' },
      { zh: '26 倍', en: '26×' },
    ],
    answerIndex: 3,
    explanation: {
      zh: '對支點取力矩得 F_oval = 1.3 F_drum；又 P = F/A，故 P_oval = (1.3 F_drum) / (0.05 A_drum) = 26 P_drum。',
      en: 'Taking moments about pivot gives F_oval = 1.3 F_drum. Then P_oval = (1.3 F_drum)/(0.05 A_drum) = 26 P_drum.',
    },
  },
  {
    id: 'phy-q2',
    subject: 'physics',
    question: {
      zh: '耳蝸如何分辨高頻與低頻聲音？',
      en: 'How does the cochlea distinguish between high-frequency and low-frequency sounds?',
    },
    options: [
      { zh: '基底膜整條以相同幅度振動，只靠聽小骨快慢分辨', en: 'The whole basilar membrane vibrates uniformly; frequency comes from ossicle speed only' },
      { zh: '基底膜剛度由基部向頂部遞減：高頻於基部共振、低頻於頂部共振，只刺激該處感覺毛細胞', en: 'Stiffness decreases from base to apex; high frequencies resonate near the base and low frequencies near the apex, stimulating only specific hair cells' },
      { zh: '半規管負責感應高音，前庭負責感應低音', en: 'Semicircular canals detect high frequencies while the vestibule detects low frequencies' },
      { zh: '圓窗只讓高頻聲音通過，卵圓窗只讓低頻通過', en: 'Round window transmits high frequency while oval window transmits low frequency' },
    ],
    answerIndex: 1,
    explanation: {
      zh: '基底膜剛度從基部（接近卵圓窗，窄硬）向頂部（寬柔）遞減。不同頻率在對應位置共振，只刺激該區毛細胞並向大腦傳送不同訊號。',
      en: 'Stiffness of the basilar membrane decreases from base (high f) to apex (low f), stimulating only local sensory hair cells.',
    },
  },
  {
    id: 'phy-q3',
    subject: 'physics',
    question: {
      zh: '若一部冷氣機發出 60 dB 的聲強級，兩部完全相同且互不相干的冷氣機同時運作時，總聲強級約為多少？',
      en: 'If one machine produces a sound intensity level of 60 dB, what is the total level when two identical incoherent machines operate together?',
    },
    options: [
      { zh: '120 dB', en: '120 dB' },
      { zh: '62 dB', en: '62 dB' },
      { zh: '63 dB', en: '63 dB' },
      { zh: '70 dB', en: '70 dB' },
    ],
    answerIndex: 2,
    explanation: {
      zh: '聲強 I 加倍為 2I，代入 L = 10 log10(I/I0)：ΔL = 10 log10(2) ≈ +3.01 dB，故總聲強級約 63 dB（切勿把 dB 直接相加成 120 dB）。',
      en: 'Intensity doubles (2I), so L_total = 60 + 10 log10(2) ≈ 63 dB.',
    },
  },
  {
    id: 'phy-q4',
    subject: 'physics',
    question: {
      zh: '距離一個戶外點聲源由 r₀ 走遠至兩倍距離 2r₀ 時（不計反射），所測得的聲強級大約會下降多少？',
      en: 'When moving from distance r₀ to 2r₀ away from an outdoor point sound source, how does the sound intensity level change?',
    },
    options: [
      { zh: '下降約 3 dB', en: 'Drops by ~3 dB' },
      { zh: '下降約 6 dB', en: 'Drops by ~6 dB' },
      { zh: '減半（例如由 80 dB 變 40 dB）', en: 'Halves (e.g. 80 dB to 40 dB)' },
      { zh: '下降約 20 dB', en: 'Drops by ~20 dB' },
    ],
    answerIndex: 1,
    explanation: {
      zh: '點聲源符合平方反比定律 I ∝ 1/r²，距離加倍令聲強變為 1/4：ΔL = 10 log10(1/4) ≈ -6.02 dB。',
      en: 'By inverse-square law I ∝ 1/r², doubling distance cuts intensity to 1/4, giving ΔL = 10 log10(1/4) ≈ -6.02 dB.',
    },
  },
  {
    id: 'phy-q5',
    subject: 'physics',
    question: {
      zh: '依據等響曲線與聽道氣柱共振（L ≈ 0.025 m，v ≈ 343 m s⁻¹），人耳在 20 Hz–20 kHz 範圍內對哪個頻段最敏感？',
      en: 'Based on equal-loudness curves and ear-canal resonance (L ≈ 0.025 m, v ≈ 343 m s⁻¹), in which frequency band is the human ear most sensitive?',
    },
    options: [
      { zh: '約 50–100 Hz', en: '~50–100 Hz' },
      { zh: '約 500–800 Hz', en: '~500–800 Hz' },
      { zh: '約 3–4 kHz（基頻共振 f₁ = v/(4L) ≈ 3.4 kHz）', en: '~3–4 kHz (fundamental f₁ = v/(4L) ≈ 3.4 kHz)' },
      { zh: '約 14–18 kHz', en: '~14–18 kHz' },
    ],
    answerIndex: 2,
    explanation: {
      zh: '約 2.5 cm 長的外耳道相當於一端閉合氣柱，基頻駐波共振 f₁ = 343 / (4 × 0.025) ≈ 3430 Hz，令等響曲線在 ~3–4 kHz 出現最低波谷（最靈敏）。',
      en: 'The ~2.5 cm auditory canal resonates like a closed-open air pipe near ~3.43 kHz, yielding maximum sensitivity around 3–4 kHz.',
    },
  },
  {
    id: 'phy-q6',
    subject: 'physics',
    question: {
      zh: '下列哪項正確描述聽覺產生過程中的能量／訊號轉換順序？',
      en: 'Which sequence correctly describes the energy/signal conversion pathway of hearing?',
    },
    options: [
      { zh: '聲波 → 鼓膜與聽小骨機械振動 → 耳蝸液體波動 → 毛細胞轉化為電訊號 → 聽神經傳至大腦', en: 'Sound waves → mechanical vibration of eardrum & ear bones → cochlear fluid vibration → electrical signals by hair cells → auditory nerve to brain' },
      { zh: '電訊號 → 聲波 → 機械振動 → 大腦', en: 'Electrical signals → sound waves → mechanical vibrations → brain' },
      { zh: '聲波 → 半規管機械振動 → 耳咽管釋放電訊號', en: 'Sound waves → semicircular canal vibration → Eustachian tube signals' },
      { zh: '聲波直接進入聽神經並由耳廓放大為電訊號', en: 'Sound waves directly enter auditory nerve and are amplified by pinna' },
    ],
    answerIndex: 0,
    explanation: {
      zh: '對應物理步驟：空氣聲波壓強變化 → 鼓膜與聽小骨機械振動（26×）→ 卵圓窗推動耳蝸液體 → 毛細胞換能成電訊號 → 聽神經送往大腦詮釋。',
      en: 'Follows the 6 physics transduction steps: sound waves → mechanical vibration (26×) → cochlear fluid → electrical signals by hair cells → brain.',
    },
  },
  {
    id: 'bio-q1',
    subject: 'biology',
    question: {
      zh: '傷風感冒或飛機升降時若耳咽管阻塞，為什麼會導致聽覺變得模糊沉悶（「blocked hearing」）？',
      en: 'Why does a blocked Eustachian tube (e.g. in flu) cause "blocked hearing"?',
    },
    options: [
      { zh: '耳咽管內的聽小骨會溶解並停止傳遞振動', en: 'The ear bones inside the Eustachian tube dissolve' },
      { zh: '中耳與大氣氣壓無法平衡，導致鼓膜凸出或內陷而較難自由振動，刺激較少感覺毛細胞，傳至大腦的神經脈衝減少', en: 'Gas pressure between middle ear and atmosphere cannot be equalized → bulging of eardrum → vibrates less freely → fewer sensory hair cells stimulated → fewer nerve impulses to brain' },
      { zh: '耳咽管阻塞會令耳蝸的外淋巴全部流進鼻咽', en: 'Perilymph leaks out of the cochlea into the nasopharynx' },
      { zh: '半規管會暫停把神經脈衝傳送到小腦', en: 'Semicircular canals stop sending impulses to the cerebellum' },
    ],
    answerIndex: 1,
    explanation: {
      zh: 'HKDSE 生物常見答法：耳咽管阻塞 → 中耳與大氣氣壓不能平衡 → 鼓膜凸出（或因負壓內陷）→ 鼓膜較難自由振動 → 較少感覺毛細胞受刺激 → 傳往大腦神經脈衝減少。',
      en: 'Blocked Eustachian tube prevents pressure equalization across the eardrum, deforming it so it vibrates less freely and fewer sensory hair cells are stimulated.',
    },
  },
  {
    id: 'bio-q2',
    subject: 'biology',
    question: {
      zh: '在耳蝸中，以下哪項正確配對各管腔與其內部液體？',
      en: 'Which of the following correctly matches the canals of the cochlea with their fluids?',
    },
    options: [
      { zh: '上管與下管：內淋巴（Endolymph）；中管：外淋巴（Perilymph）', en: 'Upper & lower canals: endolymph; central canal: perilymph' },
      { zh: '上管與下管：外淋巴（Perilymph）；中管（含感覺毛細胞）：內淋巴（Endolymph）', en: 'Upper & lower canals: perilymph; central canal (with sensory hair cells): endolymph' },
      { zh: '三條管腔內全部充滿空氣以降低阻力', en: 'All three canals are air-filled to minimize resistance' },
      { zh: '只有上管有液體，中管與下管為實心軟骨', en: 'Only the upper canal contains fluid; central and lower are solid cartilage' },
    ],
    answerIndex: 1,
    explanation: {
      zh: '卵圓窗振動推動上管（及下管）的外淋巴（Perilymph），再將振動傳至中管的內淋巴（Endolymph），使中管內感覺毛細胞的纖毛彎曲。',
      en: 'Oval window vibrates perilymph in the upper canal → transmitted to endolymph in the central canal where sensory hair cells sit.',
    },
  },
  {
    id: 'bio-q3',
    subject: 'biology',
    question: {
      zh: '圓窗（Round window）在聽覺傳導路徑中的主要生理功能是什麼？',
      en: 'What is the main physiological role of the round window in the pathway of hearing?',
    },
    options: [
      { zh: '把空氣聲波直接放大 26 倍傳入耳蝸', en: 'Amplifies sound waves in air by 26×' },
      { zh: '當外淋巴振動傳至圓窗時，向中耳外凸以釋放液體壓強', en: 'Bulges outwards into the middle ear to release fluid pressure from perilymph vibrations' },
      { zh: '分泌內淋巴液並把廢物排入聽道', en: 'Secretes endolymph into the auditory canal' },
      { zh: '偵測頭部旋轉方向以維持身體平衡', en: 'Detects rotational head movement for balance' },
    ],
    answerIndex: 1,
    explanation: {
      zh: '耳蝸液體幾乎不可壓縮；當卵圓窗被鐙骨推入時，圓窗會向中耳空氣腔外凸釋放液壓（bulges outwards into middle ear to release fluid pressure）。',
      en: 'Because cochlear fluid is nearly incompressible, the round window bulges outward into the middle ear to relieve fluid pressure.',
    },
  },
  {
    id: 'bio-q4',
    subject: 'biology',
    question: {
      zh: '關於半規管（Semicircular canals）的敘述，哪項符合 HKDSE 生物課程指引？',
      en: 'Which statement about the semicircular canals matches the HKDSE Biology syllabus?',
    },
    options: [
      { zh: '半規管負責偵測頭部運動方向（平衡感覺），不直接負責產生聽覺', en: 'Semicircular canals detect the direction of head movement (balance) and are NOT responsible for hearing' },
      { zh: '半規管專門負責分辨 4000 Hz 以上的高音', en: 'Semicircular canals specifically detect high frequencies above 4000 Hz' },
      { zh: '半規管透過耳咽管把平衡訊息傳往鼻子', en: 'Semicircular canals transmit signals via the Eustachian tube' },
      { zh: '三條半規管位於外耳道與鼓膜之間', en: 'They sit between the auditory canal and eardrum' },
    ],
    answerIndex: 0,
    explanation: {
      zh: 'HKDSE 常考陷阱：半規管位於內耳並呈三組正交平面排列，負責偵測頭部運動方向（平衡感覺），產生聽覺的是耳蝸的感覺毛細胞。',
      en: 'Common exam trap: semicircular canals detect head movement direction for balance, NOT hearing.',
    },
  },
  {
    id: 'bio-q5',
    subject: 'biology',
    question: {
      zh: '為什麼把正在振動的音叉底部輕觸頭骨（如乳突骨），即使塞住雙耳聽道仍能聽到聲音？',
      en: 'Why can a person still hear a vibrating tuning fork pressed against the skull even when both auditory canals are plugged?',
    },
    options: [
      { zh: '聲音繞過頭骨並由耳咽管進入鼻腔產生共鳴', en: 'Sound travels through the Eustachian tube to the nose' },
      { zh: '耳蝸的感覺毛細胞對振動敏感，頭骨振動可直接引起耳蝸液體振動並誘發聽覺神經脈衝（骨傳導）', en: 'Sensory hair cells of the cochlea are sensitive to vibrations, so skull vibration can directly induce nerve impulses for hearing' },
      { zh: '頭骨本身具有大腦聽覺中樞可以直接發聲', en: 'The skull itself houses the auditory centre' },
      { zh: '聽神經可直接感受空氣壓強而無需任何毛細胞', en: 'The auditory nerve senses air pressure without hair cells' },
    ],
    answerIndex: 1,
    explanation: {
      zh: '課程重點：耳蝸感覺毛細胞對機械振動敏感，頭骨振動（骨傳導）能繞過外耳與中耳直接刺激耳蝸毛細胞發出神經脈衝，亦解釋為何骨傳導耳機可助傳導性失聰者聽聲。',
      en: 'Direct skull vibration reaches the cochlea and stimulates sensory hair cells directly (bone conduction).',
    },
  },
  {
    id: 'bio-q6',
    subject: 'biology',
    question: {
      zh: '神經脈衝最終傳往哪個腦部結構進行詮釋，從而形成「聽覺」？',
      en: 'Which region of the brain interprets nerve impulses from the auditory nerve to produce the sensation of hearing?',
    },
    options: [
      { zh: '小腦（Cerebellum）', en: 'Cerebellum' },
      { zh: '延腦（Medulla oblongata）', en: 'Medulla oblongata' },
      { zh: '大腦的聽覺中樞（Auditory centre in the cerebrum）', en: 'Auditory centre in the cerebrum' },
      { zh: '視網膜（Retina）', en: 'Retina' },
    ],
    answerIndex: 2,
    explanation: {
      zh: '標準路徑句式：神經脈衝沿聽神經傳遞至大腦的聽覺中樞（auditory centre in the cerebrum），經詮釋後產生聽覺。',
      en: 'Nerve impulses travel along the auditory nerve to the auditory centre in the cerebrum for interpretation.',
    },
  },
];
