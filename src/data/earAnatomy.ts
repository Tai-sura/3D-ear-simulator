export type Language = 'zh' | 'en';
export type ViewMode = 'cutaway' | 'exterior' | 'xray';
export type QualityTier = 'high' | 'balanced' | 'fast';
export type EarRegion = 'outer' | 'middle' | 'inner' | 'housing';
export type DseTag = 'Bio' | 'Phy' | 'Both';

export type EarPartId =
  | 'Pinna'
  | 'Auditory_Canal'
  | 'Auditory_Canal_Front'
  | 'Eardrum'
  | 'Malleus'
  | 'Incus'
  | 'Stapes'
  | 'Oval_Window'
  | 'Round_Window'
  | 'Eustachian_Tube'
  | 'Eustachian_Tube_Front'
  | 'Vestibule'
  | 'Anterior_Semicircular_Canal'
  | 'Posterior_Semicircular_Canal'
  | 'Lateral_Semicircular_Canal'
  | 'Cochlea_Shell_Back'
  | 'Cochlea_Shell_Front'
  | 'Basilar_Membrane'
  | 'Hair_Cells_Organ'
  | 'Auditory_Nerve'
  | 'Vestibular_Nerve'
  | 'Temporal_Bone_Back'
  | 'Soft_Tissue_Cutaway'
  | 'Subcutaneous_Fat'
  | 'Inferior_Muscle'
  | 'Tympanic_Cavity_Lining';

export type CameraPresetId =
  | 'coronalCutaway'
  | 'heroThreeQuarter'
  | 'ossiclesMacro'
  | 'cochleaMacro'
  | 'pinnaLateral';

export interface CameraPreset {
  id: CameraPresetId;
  label: { zh: string; en: string };
  position: [number, number, number];
  target: [number, number, number];
}

export interface EarPartMeta {
  id: EarPartId;
  region: EarRegion;
  dseTag: DseTag;
  name: { zh: string; en: string };
  shortLabel?: { zh: string; en: string };
  subtitle: { zh: string; en: string };
  description: { zh: string; en: string };
  explodeStage: 0 | 1 | 2;
  explodeOffset: [number, number, number];
  focusPos: [number, number, number];
  focusTarget: [number, number, number];
  showLabelByDefault?: boolean;
  isFrontCap?: boolean;
  isCutawayOnly?: boolean;
  isDisplayCapOnly?: boolean;
  isTranslucentShellInXray?: boolean;
  isHousingTissue?: boolean;
}

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'coronalCutaway',
    label: { zh: '正剖面全覽', en: 'Coronal Cutaway' },
    position: [-0.82, 0.28, 6.25],
    target: [0.35, -0.06, -0.12],
  },
  {
    id: 'heroThreeQuarter',
    label: { zh: '3/4 立體視角', en: '3/4 Perspective' },
    position: [-3.1, 0.85, 4.6],
    target: [0.22, -0.04, -0.10],
  },
  {
    id: 'ossiclesMacro',
    label: { zh: '聽小骨特寫', en: 'Ossicles Macro' },
    position: [0.28, 0.18, 1.15],
    target: [0.32, 0.14, -0.14],
  },
  {
    id: 'cochleaMacro',
    label: { zh: '耳蝸與半規管', en: 'Cochlea & Canals' },
    position: [0.74, 0.22, 1.52],
    target: [0.74, 0.14, -0.06],
  },
  {
    id: 'pinnaLateral',
    label: { zh: '外耳廓側面', en: 'Pinna Lateral' },
    position: [-4.2, 0.22, 1.85],
    target: [-0.95, -0.02, -0.12],
  },
];

export const EAR_PARTS: Record<EarPartId, EarPartMeta> = {
  Pinna: {
    id: 'Pinna',
    region: 'outer',
    dseTag: 'Both',
    name: { zh: '耳廓', en: 'Pinna' },
    shortLabel: { zh: '耳廓', en: 'Pinna' },
    subtitle: { zh: '外耳漏斗 · 收集聲波', en: 'Collects Sound Waves in the Air' },
    description: {
      zh: '由彈性軟骨構成的外耳漏斗（包括耳輪、對耳輪及耳甲腔），負責收集空氣中的聲波並沿聽道引導至鼓膜，同時協助辨別聲音方位。',
      en: 'Elastic cartilage funnel that collects sound waves in the air and directs them along the auditory canal to the eardrum, aiding directional hearing.',
    },
    explodeStage: 1,
    explodeOffset: [-1.15, 0.0, 0.0],
    focusPos: [-4.2, 0.22, 1.85],
    focusTarget: [-0.95, -0.02, -0.12],
    showLabelByDefault: true,
  },
  Auditory_Canal: {
    id: 'Auditory_Canal',
    region: 'outer',
    dseTag: 'Both',
    name: { zh: '聽道（外耳道）', en: 'Auditory Canal' },
    shortLabel: { zh: '聽道', en: 'Auditory Canal' },
    subtitle: { zh: '約 25 mm 氣柱 · 引導聲波至鼓膜', en: 'Directs Sound Waves to Eardrum' },
    description: {
      zh: '長約 2.5 cm 的微 S 形通道，把空氣聲波引導至鼓膜。物理上猶如一端閉合氣柱（基頻共振 f₁ = v/(4L) ≈ 3.43 kHz），令人耳對 3–4 kHz 頻段最靈敏。',
      en: 'S-curved ~25 mm channel that directs sound waves to the eardrum; acts as a closed-open air resonator (f1 = v/(4L) ≈ 3.43 kHz), boosting ~3–4 kHz sensitivity.',
    },
    explodeStage: 1,
    explodeOffset: [-0.55, 0.0, -0.15],
    focusPos: [-0.15, 0.16, 2.05],
    focusTarget: [-0.08, -0.06, -0.26],
    showLabelByDefault: true,
    isCutawayOnly: true,
  },
  Auditory_Canal_Front: {
    id: 'Auditory_Canal_Front',
    region: 'housing',
    dseTag: 'Both',
    name: { zh: '聽道（完整 360° 管狀外觀）', en: 'Auditory Canal (Full 360° Tube)' },
    shortLabel: { zh: '聽道', en: 'Auditory Canal' },
    subtitle: { zh: '外耳道完整管腔 · 外觀與 X-Ray 模式顯示', en: 'Intact 360° External Acoustic Meatus' },
    description: {
      zh: '長約 2.5 cm 的完整管狀外耳道，將空氣聲波無縫引導至鼓膜；於「外觀模式」顯示完整實心管道，「X-Ray」呈半透明透視，於「剖視模式」則以剖開腔壁展示聲波進入。',
      en: 'Intact 360° S-curved external auditory canal directing sound waves to the eardrum; solid closed tube in Exterior mode, translucent in X-Ray, hidden in Cutaway.',
    },
    explodeStage: 0,
    explodeOffset: [-0.55, 0.0, 1.15],
    focusPos: [-0.15, 0.20, 2.15],
    focusTarget: [-0.08, -0.06, -0.04],
    showLabelByDefault: true,
    isFrontCap: true,
    isDisplayCapOnly: true,
    isTranslucentShellInXray: true,
  },
  Eardrum: {
    id: 'Eardrum',
    region: 'middle',
    dseTag: 'Both',
    name: { zh: '鼓膜', en: 'Eardrum' },
    shortLabel: { zh: '鼓膜', en: 'Eardrum' },
    subtitle: { zh: '面積約為卵圓窗 20 倍 · 聲波轉機械振動', en: 'Tympanic Membrane (~20× Oval Window) · Sound Waves to Vibrations' },
    description: {
      zh: '半透明圓錐狀薄膜（HKDSE 物理基準面積約為卵圓窗 20 倍），將空氣聲波的壓強變化轉化為機械振動，帶動相連的聽小骨擺動。',
      en: 'Conical translucent membrane (HKDSE Physics benchmark ~20× oval window area) that converts sound waves in air into mechanical vibrations, driving the ear bones.',
    },
    explodeStage: 2,
    explodeOffset: [-0.30, -0.08, 0.25],
    focusPos: [-0.22, 0.08, 1.32],
    focusTarget: [0.12, -0.05, -0.12],
    showLabelByDefault: true,
  },
  Malleus: {
    id: 'Malleus',
    region: 'middle',
    dseTag: 'Both',
    name: { zh: '聽小骨：錘骨', en: 'Ear Bones · Malleus' },
    shortLabel: { zh: '錘骨（聽小骨）', en: 'Ear Bones (Malleus)' },
    subtitle: { zh: '聽小骨鏈首節 · 傳遞振動並放大壓強', en: 'Transmits Vibrations & Amplifies Pressure' },
    description: {
      zh: '三塊聽小骨的第一塊：錘骨柄緊貼鼓膜，與砧骨、鐙骨組成槓桿系統（力臂比約 1.3×），配合鼓膜與卵圓窗面積比（20×），共將壓強放大 26 倍傳至卵圓窗（留意位移幅度反而略減）。',
      en: 'First of the three ear bones attached to the eardrum; acts with the incus and stapes as a lever (~1.3× force gain) plus 20× area ratio to amplify pressure 26× onto the oval window (while displacement amplitude slightly decreases).',
    },
    explodeStage: 2,
    explodeOffset: [-0.18, 0.44, 0.22],
    focusPos: [0.14, 0.26, 1.12],
    focusTarget: [0.12, 0.23, -0.09],
    showLabelByDefault: true,
  },
  Incus: {
    id: 'Incus',
    region: 'middle',
    dseTag: 'Both',
    name: { zh: '聽小骨：砧骨', en: 'Ear Bones · Incus' },
    shortLabel: { zh: '砧骨', en: 'Incus' },
    subtitle: { zh: '聽小骨鏈中節 · 槓桿 1.3× 放大', en: '2nd Ear Bone · ~1.3× Lever Multiplier' },
    description: {
      zh: '三塊聽小骨的中間橋樑：依支點力矩 F_drum·d_drum = F_oval·d_oval（d_drum = 1.3 d_oval）把推力放大 1.3 倍；配合面積比 20 倍（A_oval = 0.05 A_drum），共達 26 倍壓強放大。',
      en: 'Second ear bone linking malleus and stapes; lever moment (d_drum = 1.3 d_oval) multiplies force by 1.3×, combining with the 20× area ratio for 26× pressure amplification.',
    },
    explodeStage: 2,
    explodeOffset: [0.02, 0.62, 0.22],
    focusPos: [0.22, 0.30, 1.12],
    focusTarget: [0.19, 0.27, -0.31],
    showLabelByDefault: true,
  },
  Stapes: {
    id: 'Stapes',
    region: 'middle',
    dseTag: 'Both',
    name: { zh: '聽小骨：鐙骨', en: 'Ear Bones · Stapes' },
    shortLabel: { zh: '鐙骨', en: 'Stapes' },
    subtitle: { zh: '人體最小骨骼 · 卵圓窗活塞', en: '3rd Ear Bone · Transmits to Oval Window' },
    description: {
      zh: '人體最小骨骼，也是聽小骨鏈最後一環：其足板把經放大的機械振動直接傳遞至卵圓窗，令內耳耳蝸上管的外淋巴產生振動。',
      en: 'Smallest human bone and final link of the ear bones; transmits amplified vibrations directly onto the oval window to set the cochlear perilymph vibrating.',
    },
    explodeStage: 2,
    explodeOffset: [0.16, 0.34, 0.28],
    focusPos: [0.46, 0.20, 1.05],
    focusTarget: [0.46, 0.16, -0.12],
    showLabelByDefault: true,
  },
  Oval_Window: {
    id: 'Oval_Window',
    region: 'middle',
    dseTag: 'Both',
    name: { zh: '卵圓窗', en: 'Oval Window' },
    shortLabel: { zh: '卵圓窗', en: 'Oval Window' },
    subtitle: { zh: 'A_oval = 0.05 A_drum · 26× 壓強放大出口', en: 'A_oval = 0.05 A_drum · 26× Pressure Gain Interface' },
    description: {
      zh: '將聽小骨的振動傳入內耳，推動耳蝸上管的外淋巴振動；面積僅鼓膜 0.05 倍，依 P = F/A 與槓桿共達 26 倍壓強放大（P_oval = 26 P_drum）。',
      en: 'Membrane (A_oval = 0.05 A_drum) transmitting vibrations from the ear bones to cochlear perilymph; area reduction and 1.3× lever achieve P_oval = 26 P_drum.',
    },
    explodeStage: 2,
    explodeOffset: [0.20, 0.10, 0.15],
    focusPos: [0.61, 0.20, 1.05],
    focusTarget: [0.61, 0.16, -0.12],
  },
  Round_Window: {
    id: 'Round_Window',
    region: 'middle',
    dseTag: 'Both',
    name: { zh: '圓窗', en: 'Round Window' },
    shortLabel: { zh: '圓窗', en: 'Round Window' },
    subtitle: { zh: '向中耳外凸以釋放液體壓強', en: 'Bulges Outwards to Release Fluid Pressure' },
    description: {
      zh: '外淋巴的振動傳至圓窗時，圓窗會向中耳空氣側反相外凸以釋放液體壓強，讓不可壓縮的耳蝸液體得以流動振動。',
      en: 'Vibrations in the perilymph reach the round window, which bulges outwards into the middle ear to release fluid pressure to the air in the middle ear.',
    },
    explodeStage: 2,
    explodeOffset: [0.22, -0.28, 0.35],
    focusPos: [0.68, 0.08, 1.25],
    focusTarget: [0.66, 0.06, 0.28],
    showLabelByDefault: true,
  },
  Eustachian_Tube: {
    id: 'Eustachian_Tube',
    region: 'middle',
    dseTag: 'Bio',
    name: { zh: '耳咽管', en: 'Eustachian Tube' },
    shortLabel: { zh: '耳咽管', en: 'Eustachian Tube' },
    subtitle: { zh: '平衡中耳與大氣氣壓 · DSE 常考考點', en: 'Equalizes Middle Ear & Atmospheric Pressure' },
    description: {
      zh: '連接中耳與鼻咽以平衡中耳與大氣氣壓。當耳咽管阻塞時，氣壓無法平衡導致鼓膜變形凸出或內陷、振動受阻，刺激較少感覺毛細胞，傳往大腦的神經脈衝減少，造成聽覺受阻。',
      en: 'Equalizes gas pressure between the middle ear and the atmosphere. When blocked, un-equalized pressure deforms/bulges the eardrum so it vibrates less freely; fewer sensory hair cells are stimulated and fewer nerve impulses reach the brain, causing blocked hearing.',
    },
    explodeStage: 1,
    explodeOffset: [0.05, -0.80, 0.22],
    focusPos: [0.85, -0.70, 2.25],
    focusTarget: [0.78, -0.83, -0.24],
    showLabelByDefault: true,
    isCutawayOnly: true,
  },
  Eustachian_Tube_Front: {
    id: 'Eustachian_Tube_Front',
    region: 'housing',
    dseTag: 'Bio',
    name: { zh: '耳咽管（完整 360° 管狀外觀）', en: 'Eustachian Tube (Full 360°)' },
    shortLabel: { zh: '耳咽管', en: 'Eustachian Tube' },
    subtitle: { zh: '平衡中耳與大氣氣壓 · 外觀完整管道', en: 'Intact 360° Pressure-Equalizing Tube' },
    description: {
      zh: '連接中耳鼓室與鼻咽的完整閉合管腔，負責平衡中耳與大氣氣壓；於「外觀模式」顯示為完整實心管道，於「剖視模式」則呈剖開狀態以便觀察內部通道。',
      en: 'Intact 360° closed Eustachian tube linking the tympanic cavity to the nasopharynx in Exterior mode and translucent in X-Ray.',
    },
    explodeStage: 1,
    explodeOffset: [0.30, -0.58, -0.08],
    focusPos: [0.85, -0.70, 2.25],
    focusTarget: [0.78, -0.83, -0.24],
    showLabelByDefault: true,
    isFrontCap: true,
    isDisplayCapOnly: true,
    isTranslucentShellInXray: true,
  },
  Vestibule: {
    id: 'Vestibule',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '前庭（內耳骨迷路核心）', en: 'Vestibule' },
    subtitle: { zh: '連接卵圓窗與半規管 · 平衡感受器（前庭囊）', en: 'Equilibrium Receptor Chamber (Not Hearing)' },
    description: {
      zh: '位於耳蝸與三條半規管之間的中央骨性腔室（屬平衡系統，非聽覺器官），外側嵌有卵圓窗，內部卵圓囊與球囊負責感知重力與直線加速運動。',
      en: 'Central bony chamber between the cochlea and semicircular canals (balance system, not hearing), framing the oval window and housing utricle/saccule.',
    },
    explodeStage: 2,
    explodeOffset: [0.42, 0.24, -0.15],
    focusPos: [0.695, 0.27, 1.05],
    focusTarget: [0.695, 0.23, -0.269],
  },
  Anterior_Semicircular_Canal: {
    id: 'Anterior_Semicircular_Canal',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '前半規管（上半規管）', en: 'Anterior Semicircular Canal' },
    shortLabel: { zh: '半規管（前）', en: 'Semicircular Canals' },
    subtitle: { zh: '半規管 · 探測頭部運動方向（平衡，非聽覺）', en: 'Detects Direction of Head Movement (Balance)' },
    description: {
      zh: '三條正交半規管的上方垂直弓管，負責探測頭部運動方向（主要感應點頭俯仰旋轉）。注意：半規管負責平衡而非聽覺。',
      en: 'Superior vertical arch of the semicircular canals; detects the direction of head movement (nodding / sagittal tilt) for balance — NOT hearing.',
    },
    explodeStage: 2,
    explodeOffset: [0.36, 0.96, -0.18],
    focusPos: [0.72, 0.62, 0.95],
    focusTarget: [0.747, 0.554, -0.243],
    showLabelByDefault: true,
  },
  Posterior_Semicircular_Canal: {
    id: 'Posterior_Semicircular_Canal',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '後半規管', en: 'Posterior Semicircular Canal' },
    subtitle: { zh: '半規管 · 探測頭部運動方向（側傾翻滾）', en: 'Detects Direction of Head Movement (Roll Axis)' },
    description: {
      zh: '三條正交半規管的後方垂直弓管，與前半規管成直角並匯於總腳，探測頭部側傾翻滾運動方向。',
      en: 'Posterior vertical arch orthogonal to the anterior canal; detects the direction of head movement (roll/tilt axis) for spatial balance.',
    },
    explodeStage: 2,
    explodeOffset: [0.64, 0.64, -0.52],
    focusPos: [0.84, 0.20, 0.85],
    focusTarget: [0.791, 0.119, -0.495],
  },
  Lateral_Semicircular_Canal: {
    id: 'Lateral_Semicircular_Canal',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '外半規管（水平半規管）', en: 'Lateral Semicircular Canal' },
    subtitle: { zh: '半規管 · 探測頭部運動方向（水平轉頭）', en: 'Detects Direction of Head Movement (Yaw Axis)' },
    description: {
      zh: '三條半規管中最外側、近乎水平的弓管，負責探測頭部左右水平轉動方向。',
      en: 'Horizontal lateral arch of the semicircular canals; detects the direction of head movement (yaw/left-right turning).',
    },
    explodeStage: 2,
    explodeOffset: [0.10, 0.62, -0.40],
    focusPos: [0.35, 0.52, 0.92],
    focusTarget: [0.452, 0.297, -0.378],
  },
  Cochlea_Shell_Back: {
    id: 'Cochlea_Shell_Back',
    region: 'inner',
    dseTag: 'Both',
    name: { zh: '耳蝸（上／中／下管剖面）', en: 'Cochlea (Cutaway)' },
    subtitle: { zh: '內含外淋巴（上／下管）與內淋巴（中管）', en: 'Perilymph (Upper/Lower) & Endolymph (Central Canal)' },
    description: {
      zh: '內部設有上管與下管（充滿外淋巴）及中管（充滿內淋巴）。卵圓窗振動推動上管外淋巴 → 傳至中管內淋巴並刺激感覺毛細胞 → 同時外淋巴振動傳至圓窗外凸釋壓。',
      en: 'Spiral-shaped bony cochlea containing perilymph (upper & lower canals) and endolymph (central canal). Vibrations pass from oval window → perilymph → endolymph → sensory hair cells, and exit via the round window.',
    },
    explodeStage: 2,
    explodeOffset: [0.76, -0.14, -0.15],
    focusPos: [0.80, 0.16, 1.48],
    focusTarget: [0.82, 0.11, 0.14],
    isCutawayOnly: true,
    isTranslucentShellInXray: true,
  },
  Cochlea_Shell_Front: {
    id: 'Cochlea_Shell_Front',
    region: 'inner',
    dseTag: 'Both',
    name: { zh: '耳蝸（完整蝸牛螺旋外殼）', en: 'Cochlea (Full 360° Spiral Shell)' },
    shortLabel: { zh: '耳蝸', en: 'Cochlea' },
    subtitle: { zh: '2.45 圈骨迷路外殼 · 外觀與 X-Ray 透視', en: 'Intact 360° Bony Cochlear Labyrinth' },
    description: {
      zh: '完整閉合的 2.45 圈耳蝸骨迷路螺旋外殼，與前庭無縫相連；於「外觀模式」顯示完整實心螺旋外觀，於「X-Ray 模式」呈半透明玻璃殼以透視基底膜與毛細胞。',
      en: 'Complete 360° spiral bony cochlea smoothly joining the vestibule in Exterior mode, translucent glass shell in X-Ray mode to reveal the basilar membrane and sensory hair cells.',
    },
    explodeStage: 2,
    explodeOffset: [0.76, -0.14, 0.55],
    focusPos: [0.72, 0.18, 1.65],
    focusTarget: [0.69, 0.10, 0.17],
    showLabelByDefault: true,
    isFrontCap: true,
    isDisplayCapOnly: true,
    isTranslucentShellInXray: true,
  },
  Basilar_Membrane: {
    id: 'Basilar_Membrane',
    region: 'inner',
    dseTag: 'Both',
    name: { zh: '基底膜（耳蝸中管底部）', en: 'Basilar Membrane' },
    shortLabel: { zh: '基底膜 · 耳蝸', en: 'Basilar Membrane (Cochlea)' },
    subtitle: { zh: '分隔中管內淋巴與下管外淋巴 · 音調定位', en: 'Central/Lower Canal Partition · Tonotopic Resonance' },
    description: {
      zh: '構成耳蝸中管底壁的螺旋薄膜，受外淋巴與內淋巴振動帶動產生行波並彎曲感覺毛細胞的纖毛。基部窄硬感應高頻、頂部寬柔感應低頻。',
      en: 'Spiral partition forming the floor of the central canal; perilymph/endolymph vibrations resonate along its base-to-apex gradient, bending the sensory hair cells above.',
    },
    explodeStage: 2,
    explodeOffset: [0.86, -0.10, 0.35],
    focusPos: [0.84, 0.18, 1.42],
    focusTarget: [0.83, 0.13, 0.19],
    showLabelByDefault: true,
  },
  Hair_Cells_Organ: {
    id: 'Hair_Cells_Organ',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '感覺毛細胞（耳蝸中管）', en: 'Sensory Hair Cells' },
    shortLabel: { zh: '感覺毛細胞', en: 'Sensory Hair Cells' },
    subtitle: { zh: '耳蝸中管內的感覺受體 · 支援頭骨振動傳導', en: 'Central Canal Receptors · Sensitive to Skull Vibrations' },
    description: {
      zh: '位於耳蝸中管（含內淋巴）：當感覺毛細胞的纖毛被彎曲時，毛細胞受刺激並發出神經脈衝傳往聽神經。同時因對振動敏感，頭骨振動（骨傳導）亦可直接誘發神經脈衝產生聽覺（受損後不可再生）。',
      en: 'Located in the central canal of the cochlea: hairs of sensory hair cells are bent by endolymph vibrations, become stimulated, and send out nerve impulses to the brain. Also sensitive to skull vibrations (bone conduction).',
    },
    explodeStage: 2,
    explodeOffset: [0.94, -0.05, 0.55],
    focusPos: [0.84, 0.18, 1.40],
    focusTarget: [0.84, 0.13, 0.19],
  },
  Auditory_Nerve: {
    id: 'Auditory_Nerve',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '聽神經（耳蝸神經支）', en: 'Auditory Nerve' },
    shortLabel: { zh: '聽神經', en: 'Auditory Nerve' },
    subtitle: { zh: '傳遞神經脈衝至大腦聽覺中樞', en: 'Transmits Nerve Impulses from Cochlea to Brain' },
    description: {
      zh: '把耳蝸感覺毛細胞發出的神經脈衝傳送至大腦皮層的聽覺中樞，經詮釋後產生聽覺。',
      en: 'Cochlear branch of CN VIII that transmits nerve impulses from the cochlea to the auditory centre in the cerebrum (brain), where nerve impulses are interpreted to produce hearing.',
    },
    explodeStage: 2,
    explodeOffset: [1.32, -0.16, 0.14],
    focusPos: [1.16, 0.16, 1.75],
    focusTarget: [1.095, 0.079, 0.174],
    showLabelByDefault: true,
  },
  Vestibular_Nerve: {
    id: 'Vestibular_Nerve',
    region: 'inner',
    dseTag: 'Bio',
    name: { zh: '前庭神經支（平衡神經）', en: 'Vestibular Nerve (Balance)' },
    subtitle: { zh: '連接前庭與半規管至腦幹', en: 'Balance Fibers from Vestibule & Canals' },
    description: {
      zh: '與聽神經（耳蝸支）同屬第八對腦神經（前庭蝸神經 CN VIII），專門傳導來自半規管與前庭的頭部運動與重力平衡神經脈衝至大腦（非聽覺通道）。',
      en: 'Vestibular division of CN VIII carrying head-movement and equilibrium nerve impulses from the semicircular canals and vestibule to the brain (balance pathway, distinct from hearing).',
    },
    explodeStage: 2,
    explodeOffset: [1.26, 0.34, -0.24],
    focusPos: [1.16, 0.25, 1.65],
    focusTarget: [1.095, 0.169, -0.042],
  },
  Temporal_Bone_Back: {
    id: 'Temporal_Bone_Back',
    region: 'housing',
    dseTag: 'Bio',
    name: { zh: '顳骨岩部（密質骨＋海綿狀骨松質）', en: 'Temporal Bone (Cortical & Trabecular)' },
    subtitle: { zh: '保護中耳與內耳的顱骨', en: 'Protective Cranial Bone Housing' },
    description: {
      zh: '頭顱最堅硬的骨骼之一：外圍為光滑致密的密質骨（Cortical bone），切面內部為富含骨髓小樑的海綿狀骨松質（Trabecular diploë），精密包裹聽小骨與迷路。',
      en: 'Petrous temporal bone showing a dense ivory cortical plate enclosing porous cancellous trabecular bone around the middle and inner ear chambers.',
    },
    explodeStage: 1,
    explodeOffset: [0.0, 0.0, -1.05],
    focusPos: [-0.82, 0.28, 6.25],
    focusTarget: [0.35, -0.06, -0.12],
    isCutawayOnly: true,
    isTranslucentShellInXray: true,
    isHousingTissue: true,
  },
  Soft_Tissue_Cutaway: {
    id: 'Soft_Tissue_Cutaway',
    region: 'housing',
    dseTag: 'Bio',
    name: { zh: '表皮真皮與耳道軟骨層', en: 'Skin & Fibrocartilage Cutaway' },
    subtitle: { zh: '外耳廓銜接顱側皮膚與軟骨', en: 'Epidermis, Dermis & Canal Cartilage' },
    description: {
      zh: '由耳廓延展至外耳道外側三分一的皮膚與彈性纖維軟骨基座，剖面可見表皮外緣、真皮層及包繞外耳道開口的軟骨環。',
      en: 'Layered scalp skin and lateral fibrocartilage surrounding the external auditory meatus, seamlessly anchoring the pinna to the temporal bone.',
    },
    explodeStage: 0,
    explodeOffset: [-0.95, 0.0, -0.55],
    focusPos: [-1.45, 0.25, 3.25],
    focusTarget: [-0.51, 0.15, -0.57],
    isCutawayOnly: true,
    isTranslucentShellInXray: true,
    isHousingTissue: true,
  },
  Subcutaneous_Fat: {
    id: 'Subcutaneous_Fat',
    region: 'housing',
    dseTag: 'Bio',
    name: { zh: '皮下脂肪墊（脂肪小葉）', en: 'Subcutaneous Adipose Tissue' },
    subtitle: { zh: '外耳道上下緩衝脂肪層', en: 'Superior & Parotid Fat Lobules' },
    description: {
      zh: '位於表皮下與顳骨、耳蝸之間，呈金黃色蜂巢小葉狀的脂肪組織，為軟骨部與腮腺區提供緩衝與絕緣保護。',
      en: 'Golden-ochre lobulated adipose tissue pads nestled between the dermis, canal cartilage, and temporal bone.',
    },
    explodeStage: 0,
    explodeOffset: [-0.82, 0.15, 0.35],
    focusPos: [-1.10, 0.10, 2.40],
    focusTarget: [-0.57, -0.08, -0.29],
    isCutawayOnly: true,
    isTranslucentShellInXray: true,
    isHousingTissue: true,
  },
  Inferior_Muscle: {
    id: 'Inferior_Muscle',
    region: 'housing',
    dseTag: 'Bio',
    name: { zh: '咽鼓管旁橫紋肌群', en: 'Inferior Striated Muscle & Fascia' },
    subtitle: { zh: '腭帆張肌與頸側肌群', en: 'Tensor Veli Palatini & Cervical Muscle' },
    description: {
      zh: '沿耳咽管下方及顱底走行的橫紋肌束，負責牽拉並短暫開啟耳咽管軟骨部，協助吞嚥時平衡中耳氣壓。',
      en: 'Striated muscle bellies running inferior to the temporal bone and Eustachian tube, assisting tubal dilation during swallowing.',
    },
    explodeStage: 0,
    explodeOffset: [0.0, -0.95, -0.35],
    focusPos: [0.40, -0.65, 2.65],
    focusTarget: [0.37, -0.69, -0.55],
    isCutawayOnly: true,
    isTranslucentShellInXray: true,
    isHousingTissue: true,
  },
  Tympanic_Cavity_Lining: {
    id: 'Tympanic_Cavity_Lining',
    region: 'housing',
    dseTag: 'Bio',
    name: { zh: '中耳鼓室黏膜腔壁', en: 'Tympanic Cavity Mucosa' },
    subtitle: { zh: '襯托聽小骨的濕潤深色黏膜腔', en: 'Middle Ear Mucosal Lining' },
    description: {
      zh: '覆蓋顳骨鼓室腔內壁的濕潤黏膜上皮（深暗紅色微血管床），與耳咽管及乳突氣房相連，維持中耳腔濕度與氣壓平衡。',
      en: 'Moist, vascular dark-maroon mucosal lining backing the middle-ear tympanic cavity behind the ossicles.',
    },
    explodeStage: 1,
    explodeOffset: [0.15, 0.0, -0.68],
    focusPos: [0.27, 0.12, 1.35],
    focusTarget: [0.27, 0.04, -0.41],
    isCutawayOnly: true,
    isHousingTissue: true,
  },
};

export const PART_ORDER: EarPartId[] = [
  'Pinna',
  'Auditory_Canal',
  'Eardrum',
  'Malleus',
  'Incus',
  'Stapes',
  'Oval_Window',
  'Round_Window',
  'Eustachian_Tube',
  'Cochlea_Shell_Back',
  'Basilar_Membrane',
  'Hair_Cells_Organ',
  'Vestibule',
  'Anterior_Semicircular_Canal',
  'Posterior_Semicircular_Canal',
  'Lateral_Semicircular_Canal',
  'Auditory_Nerve',
  'Vestibular_Nerve',
  'Temporal_Bone_Back',
  'Soft_Tissue_Cutaway',
  'Subcutaneous_Fat',
  'Inferior_Muscle',
  'Tympanic_Cavity_Lining',
  'Auditory_Canal_Front',
  'Eustachian_Tube_Front',
  'Cochlea_Shell_Front',
];
