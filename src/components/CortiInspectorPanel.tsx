import React, { useState } from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react';
import type { Language } from '../data/earAnatomy';
import { freqToBasilarNorm } from '../data/phase2Data';
import type { CortiCameraPreset, CortiLabelId, CortiPhaseMode } from '../three/EarSceneManager';

interface CortiInspectorPanelProps {
  lang: Language;
  frequencyHz: number;
  soundDb: number;
  cortiPhaseMode: CortiPhaseMode;
  cortiCameraPreset: CortiCameraPreset;
  selectedCortiPart: CortiLabelId | null;
  collapsed?: boolean;
  onToggleCollapse?: (collapsed: boolean) => void;
  onChangePhaseMode: (mode: CortiPhaseMode) => void;
  onChangeCameraPreset: (preset: CortiCameraPreset) => void;
  onSelectCortiPart: (id: CortiLabelId) => void;
  onChangeFrequency: (hz: number) => void;
  onBackToFullEar: () => void;
}

interface CortiPartInfo {
  id: CortiLabelId;
  color: string;
  zh: string;
  en: string;
  zhNote: string;
  enNote: string;
}

const CORTI_STRUCTURES: CortiPartInfo[] = [
  {
    id: 'ihc',
    color: '#38bdf8',
    zh: '內毛細胞 (IHC · 1 行梨形 · 約 3,500 個)',
    en: 'Inner Hair Cell (IHC · 1 Row · ~3,500 cells)',
    zhNote: '人耳僅約 3,500 個，卻是主要感覺受器（佔約 95% 傳入螺旋神經節／耳蝸神經纖維）；直線排列靜纖毛不插入蓋膜，靠內淋巴流動徑向推彎，興奮半週期在底部突觸釋放脈衝。',
    enNote: 'Only ~3,500 cells in humans yet supply ~95% of afferent fibres via the spiral ganglion. Linear stereocilia sit free below the TM in endolymph; only +Z deflection triggers basal synaptic impulses.',
  },
  {
    id: 'ohc',
    color: '#a78bfa',
    zh: '外毛細胞 (OHC · 3 行圓柱形 · 約 12,000 個)',
    en: 'Outer Hair Cells (OHC · 3 Rows · ~12,000 cells)',
    zhNote: '數量達約 12,000 個，V 形靜纖毛最長頂端直接嵌入蓋膜底面；透過輕微主動伸縮作機械放大器，增強靈敏度與頻率分辨，而非主要傳送聽覺訊號。',
    enNote: '~12,000 cells whose tallest V-shaped stereocilia embed into the tectorial membrane underside. Subtle active length modulation provides cochlear mechanical amplification rather than primary afferent output.',
  },
  {
    id: 'stereocilia',
    color: '#2dd4bf',
    zh: '靜纖毛 (徑向 +Z 階梯排布)',
    en: 'Stereocilia (Radial +Z Staircase)',
    zhNote: '沿徑向由短排到高（-Z → +Z）。只有向較高一側（+Z）徑向彎曲才引起興奮；向相反側（-Z）傾則為抑制。',
    enNote: 'Graded short-to-tall radially (-Z → +Z). Deflection toward the tallest rank (+Z) is excitatory; deflection toward -Z is inhibitory.',
  },
  {
    id: 'tectorial',
    color: '#7dd3fc',
    zh: '蓋膜 (徑向剪切)',
    en: 'Tectorial Membrane (Radial Shear)',
    zhNote: '內側固定於螺旋緣，當基底膜上抬時相對網狀板產生徑向滑移剪切，直接拉動外毛細胞纖毛並以液流推動內毛細胞纖毛。',
    enNote: 'Anchored medially; upward basilar deflection creates radial shear relative to the reticular lamina, shearing OHC tips directly and driving endolymph past IHC stereocilia.',
  },
  {
    id: 'tunnel',
    color: '#cbd5e1',
    zh: '柯蒂氏隧道與內外柱細胞',
    en: 'Tunnel of Corti & Pillar Cells',
    zhNote: '內柱細胞與外柱細胞斜向拱成三角形剛性隧道，穩固分隔內毛細胞（內側）與外毛細胞（外側）。',
    enNote: 'Inner and outer pillar cells arch from the basilar membrane to form a rigid triangular tunnel separating IHCs medially from OHCs laterally.',
  },
  {
    id: 'deiters',
    color: '#94a3b8',
    zh: 'Deiters 支持細胞與網狀板',
    en: "Deiters' Supporting Cells & Reticular Lamina",
    zhNote: '杯狀支持細胞坐落於基底膜上並托住外毛細胞底部，頂端突起連成網狀板，令毛細胞受力更集中於靜纖毛。',
    enNote: "Cup-shaped Deiters' cells seat OHC bases onto the basilar membrane and extend up to the reticular lamina so hair cells do not float.",
  },
  {
    id: 'basilar',
    color: '#14b8a6',
    zh: '基底膜 (局部同相上下振動)',
    en: 'Basilar Membrane (Local In-Phase Oscillation)',
    zhNote: '此微觀切片僅展示耳蝸局部小段，故鄰近細胞接近同相升降；剛度由基部（高頻）向頂部（低頻）遞減。',
    enNote: 'This microscopic patch represents a small cochlear segment oscillating nearly in phase; stiffness grades from stiff Base (high f) to compliant Apex (low f).',
  },
  {
    id: 'nerve',
    color: '#fde047',
    zh: '耳蝸神經纖維 (經螺旋神經節)',
    en: 'Cochlear Nerve Fibres (Spiral Ganglion)',
    zhNote: '金色傳入纖維經螺旋神經節源自內毛細胞底部突觸；僅在興奮半週期放出一連串動作電位脈衝，脈衝密度隨分貝音量提高而增加。',
    enNote: 'Golden afferent fibres arising from IHC basal synapses via the spiral ganglion, firing action-potential bursts only during excitatory half-cycles with density scaling with dB.',
  },
];

export const CortiInspectorPanel: React.FC<CortiInspectorPanelProps> = ({
  lang,
  frequencyHz,
  soundDb,
  cortiPhaseMode,
  cortiCameraPreset,
  selectedCortiPart,
  collapsed: controlledCollapsed,
  onToggleCollapse,
  onChangePhaseMode,
  onChangeCameraPreset,
  onSelectCortiPart,
  onChangeFrequency,
  onBackToFullEar,
}) => {
  const [localCollapsed, setLocalCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  const [advOpen, setAdvOpen] = useState(false);

  const collapsed = controlledCollapsed ?? localCollapsed;
  const setCollapsed = (val: boolean) => {
    setLocalCollapsed(val);
    onToggleCollapse?.(val);
  };

  if (collapsed) {
    return (
      <button
        onClick={() => setCollapsed(false)}
        className="glass-panel"
        style={{
          position: 'absolute',
          top: '12px',
          right: '14px',
          zIndex: 20,
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '8px 12px',
          borderRadius: '8px',
          color: '#5eead4',
          fontSize: '12px',
          cursor: 'pointer',
        }}
      >
        <ChevronLeft size={15} color="#2dd4bf" />
        <span>{lang === 'zh' ? '柯蒂氏器目錄' : 'Corti Controls'}</span>
      </button>
    );
  }

  // norm: 0.08 = Base (high f), 0.92 = Apex (low f)
  const tonotopicU = freqToBasilarNorm(frequencyHz);
  const tonotopicPct = Math.round(Math.max(4, Math.min(96, ((tonotopicU - 0.08) / (0.92 - 0.08)) * 92 + 4)));
  const zoneLabel =
    frequencyHz >= 2500
      ? lang === 'zh'
        ? '基部 Base · 高頻區'
        : 'Base · High-Freq Zone'
      : frequencyHz >= 700
      ? lang === 'zh'
        ? '中段 Middle · 中頻區'
        : 'Middle · Mid-Freq Zone'
      : lang === 'zh'
      ? '頂部 Apex · 低頻區'
      : 'Apex · Low-Freq Zone';

  const activeStructure = CORTI_STRUCTURES.find((s) => s.id === (selectedCortiPart ?? 'ihc')) ?? CORTI_STRUCTURES[0];

  return (
    <aside
      className="glass-panel"
      style={{
        position: 'absolute',
        top: '10px',
        right: '14px',
        bottom: '84px',
        width: 'min(316px, calc(100vw - 28px))',
        zIndex: 20,
        borderRadius: '10px',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '9px 12px',
          borderBottom: '1px solid var(--border-hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <Layers size={15} color="#2dd4bf" />
          <span style={{ fontSize: '12.5px', fontWeight: 600, letterSpacing: '0.02em', color: '#ecfeff' }}>
            {lang === 'zh' ? '柯蒂氏器微觀控制' : 'Organ of Corti Controls'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <button
            onClick={onBackToFullEar}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '3px',
              padding: '3px 7px',
              borderRadius: '4px',
              fontSize: '10.5px',
              color: '#7dd3fc',
              background: 'rgba(14, 116, 144, 0.35)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={11} />
            <span>{lang === 'zh' ? '全耳' : 'Ear'}</span>
          </button>
          <button
            onClick={() => setCollapsed(true)}
            title={lang === 'zh' ? '收合面板' : 'Collapse Panel'}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '3px',
              display: 'flex',
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {/* Camera Angle Presets */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10.5px', color: '#94a3b8', marginBottom: '5px' }}>
            <Camera size={12} color="#38bdf8" />
            <span>{lang === 'zh' ? '微觀觀察角度' : 'Micro Camera Angle'}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px' }}>
            {(
              [
                { id: 'crossSection', zh: '橫切特寫', en: 'Section' },
                { id: 'top', zh: '頂視排列', en: 'Top Row' },
                { id: 'bottomNerve', zh: '底視神經', en: 'Nerve Base' },
              ] as const
            ).map((cam) => {
              const active = cortiCameraPreset === cam.id;
              return (
                <button
                  key={cam.id}
                  onClick={() => onChangeCameraPreset(cam.id)}
                  style={{
                    padding: '5px 4px',
                    borderRadius: '5px',
                    fontSize: '11px',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    color: active ? '#060a12' : '#cbd5e1',
                    background: active ? '#38bdf8' : 'rgba(15, 23, 42, 0.72)',
                    border: `1px solid ${active ? '#38bdf8' : 'rgba(148, 163, 184, 0.22)'}`,
                  }}
                >
                  {lang === 'zh' ? cam.zh : cam.en}
                </button>
              );
            })}
          </div>
        </div>

        {/* Directional Excitation & Freeze Controls */}
        <div
          style={{
            padding: '8px 9px',
            borderRadius: '7px',
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(45, 212, 191, 0.25)',
          }}
        >
          <div style={{ fontSize: '10.5px', color: '#5eead4', fontWeight: 600, marginBottom: '5px' }}>
            {lang === 'zh' ? '徑向剪切方向定格（講解用）' : 'Shear Phase Freeze (Teaching)'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginBottom: '6px' }}>
            <button
              onClick={() => onChangePhaseMode('auto')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '3px',
                padding: '5px 4px',
                borderRadius: '4px',
                fontSize: '10.5px',
                fontWeight: cortiPhaseMode === 'auto' ? 700 : 500,
                cursor: 'pointer',
                color: cortiPhaseMode === 'auto' ? '#060a12' : '#cbd5e1',
                background: cortiPhaseMode === 'auto' ? '#2dd4bf' : 'rgba(30, 41, 59, 0.7)',
                border: '1px solid rgba(45, 212, 191, 0.35)',
              }}
            >
              {cortiPhaseMode === 'auto' ? <Play size={10} /> : <Pause size={10} />}
              <span>{lang === 'zh' ? '動態' : 'Live'}</span>
            </button>
            <button
              onClick={() => onChangePhaseMode('peak')}
              style={{
                padding: '5px 4px',
                borderRadius: '4px',
                fontSize: '10.5px',
                fontWeight: cortiPhaseMode === 'peak' ? 700 : 500,
                cursor: 'pointer',
                color: cortiPhaseMode === 'peak' ? '#060a12' : '#fef08a',
                background: cortiPhaseMode === 'peak' ? '#facc15' : 'rgba(15, 23, 42, 0.72)',
                border: `1px solid ${cortiPhaseMode === 'peak' ? '#facc15' : 'rgba(148, 163, 184, 0.25)'}`,
              }}
            >
              {lang === 'zh' ? '定格興奮峰' : 'Peak (+Z)'}
            </button>
            <button
              onClick={() => onChangePhaseMode('trough')}
              style={{
                padding: '5px 4px',
                borderRadius: '4px',
                fontSize: '10.5px',
                fontWeight: cortiPhaseMode === 'trough' ? 700 : 500,
                cursor: 'pointer',
                color: cortiPhaseMode === 'trough' ? '#060a12' : '#cbd5e1',
                background: cortiPhaseMode === 'trough' ? '#38bdf8' : 'rgba(15, 23, 42, 0.72)',
                border: `1px solid ${cortiPhaseMode === 'trough' ? '#38bdf8' : 'rgba(148, 163, 184, 0.25)'}`,
              }}
            >
              {lang === 'zh' ? '定格抑制谷' : 'Inhibit (-Z)'}
            </button>
          </div>
          <div style={{ fontSize: '10.5px', lineHeight: 1.45, color: cortiPhaseMode === 'trough' ? '#94a3b8' : '#e2e8f0' }}>
            {cortiPhaseMode === 'trough'
              ? lang === 'zh'
                ? '基底膜下壓 → 蓋膜與纖毛向 -Z 矮側傾（抑制）→ 內毛細胞突觸靜息，無脈衝發出。'
                : 'BM moves down → stereocilia tilt -Z toward shorter side (inhibition) → IHC synapses quiet, no impulses.'
              : lang === 'zh'
              ? `基底膜上抬 → 蓋膜向 +Z 徑向剪切 → 纖毛向高側傾（興奮）→ IHC 底部釋放金色脈衝（${soundDb} dB）。`
              : `BM lifts up → TM shears +Z radially → stereocilia bend toward tallest edge (excitation) → IHC fires impulses (${soundDb} dB).`}
          </div>
        </div>

        {/* Tonotopic Location Indicator */}
        <div
          style={{
            padding: '8px 9px',
            borderRadius: '7px',
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <span style={{ fontSize: '10.5px', color: '#7dd3fc', fontWeight: 600 }}>
              {lang === 'zh' ? '耳蝸音調定位位置' : 'Cochlear Tonotopic Position'}
            </span>
            <span className="mono" style={{ fontSize: '10.5px', color: '#5eead4' }}>
              {frequencyHz} Hz
            </span>
          </div>
          <div
            style={{
              position: 'relative',
              height: '10px',
              borderRadius: '999px',
              background: 'linear-gradient(90deg, #38bdf8 0%, #2dd4bf 50%, #fbbf24 100%)',
              marginBottom: '4px',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: `${tonotopicPct}%`,
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: '13px',
                height: '13px',
                borderRadius: '50%',
                background: '#ffffff',
                border: '2px solid #060a12',
                boxShadow: '0 0 8px rgba(255,255,255,0.85)',
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', color: '#94a3b8', marginBottom: '5px' }}>
            <span>{lang === 'zh' ? '基部 Base (高頻・窄硬)' : 'Base (High f · Stiff)'}</span>
            <span style={{ color: '#e2e8f0', fontWeight: 600 }}>{zoneLabel}</span>
            <span>{lang === 'zh' ? '頂部 Apex (低頻)' : 'Apex (Low f)'}</span>
          </div>
          <div style={{ display: 'flex', gap: '4px' }}>
            {[250, 1000, 4000].map((hz) => (
              <button
                key={hz}
                onClick={() => onChangeFrequency(hz)}
                className="mono"
                style={{
                  flex: 1,
                  padding: '3px 4px',
                  borderRadius: '4px',
                  fontSize: '10px',
                  cursor: 'pointer',
                  color: Math.abs(frequencyHz - hz) < 40 ? '#060a12' : '#cbd5e1',
                  background: Math.abs(frequencyHz - hz) < 40 ? '#5eead4' : 'rgba(30, 41, 59, 0.75)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                }}
              >
                {hz} Hz
              </button>
            ))}
          </div>
        </div>

        {/* Selected Structure Detail */}
        <div
          style={{
            padding: '8px 9px',
            borderRadius: '7px',
            background: 'rgba(14, 116, 144, 0.16)',
            border: `1px solid ${activeStructure.color}55`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: activeStructure.color }} />
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#f8fafc' }}>
              {lang === 'zh' ? activeStructure.zh : activeStructure.en}
            </span>
          </div>
          <div style={{ fontSize: '11px', lineHeight: 1.5, color: '#cbd5e1' }}>
            {lang === 'zh' ? activeStructure.zhNote : activeStructure.enNote}
          </div>
        </div>

        {/* Corti Structure List (replaces Full-Ear 26-part list in Micro-View) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>
            {lang === 'zh' ? '微觀構造清單（點選同步高亮標註）' : 'Corti Micro-Structures (Click to Highlight)'}
          </div>
          {CORTI_STRUCTURES.map((item) => {
            const isSel = item.id === activeStructure.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectCortiPart(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  width: '100%',
                  textAlign: 'left',
                  padding: '5px 8px',
                  borderRadius: '5px',
                  cursor: 'pointer',
                  fontSize: '11px',
                  color: isSel ? '#f8fafc' : '#cbd5e1',
                  background: isSel ? 'rgba(56, 189, 248, 0.20)' : 'rgba(15, 23, 42, 0.55)',
                  border: `1px solid ${isSel ? item.color : 'rgba(148, 163, 184, 0.16)'}`,
                }}
              >
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: item.color, flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{lang === 'zh' ? item.zh : item.en}</span>
              </button>
            );
          })}
        </div>

        {/* Collapsible Advanced Transduction Steps (Collapsed by default; HKDSE boundary explicit) */}
        <div
          style={{
            borderRadius: '7px',
            border: '1px solid rgba(167, 139, 250, 0.28)',
            background: 'rgba(30, 27, 75, 0.28)',
            overflow: 'hidden',
          }}
        >
          <button
            onClick={() => setAdvOpen((o) => !o)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '7px 9px',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#ddd6fe',
              fontSize: '11px',
              fontWeight: 600,
              textAlign: 'left',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <Sparkles size={12} color="#c4b5fd" />
              <span>
                {lang === 'zh'
                  ? '進階延伸（大學程度）：離子通道與去極化'
                  : 'Extension (Univ. Level): Ion Channels'}
              </span>
            </span>
            {advOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          {advOpen && (
            <div style={{ padding: '0 9px 9px', fontSize: '10.5px', lineHeight: 1.5, color: '#cbd5e1' }}>
              <div
                style={{
                  marginBottom: '6px',
                  padding: '4px 6px',
                  borderRadius: '4px',
                  background: 'rgba(14, 116, 144, 0.28)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  color: '#7dd3fc',
                  fontSize: '10px',
                }}
              >
                {lang === 'zh'
                  ? 'HKDSE 課程只需作答：「靜纖毛彎曲 → 毛細胞受刺激 → 產生神經脈衝沿聽神經傳至大腦」。以下為延伸閱讀：'
                  : 'HKDSE core requirement: Stereocilia bend → hair cells stimulated → nerve impulses sent along auditory nerve. Extension details:'}
              </div>
              <ol style={{ margin: 0, paddingLeft: '16px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <li>{lang === 'zh' ? '纖毛向 +Z 高側（興奮方向）徑向偏轉' : 'Stereocilia deflect radially toward +Z tallest rank'}</li>
                <li>{lang === 'zh' ? '纖毛頂端連接絲（Tip links）被拉緊' : 'Tip links between adjacent stereocilia pull taut'}</li>
                <li>{lang === 'zh' ? '機械電換能（MET）離子通道被拉開' : 'Mechano-electrical transduction (MET) channels open'}</li>
                <li>{lang === 'zh' ? '高鉀內淋巴的 K⁺ 順電化學梯度流入毛細胞' : 'Endolymph K⁺ flows into the hair cell'}</li>
                <li>{lang === 'zh' ? '毛細胞膜去極化並打開底部 Ca²⁺ 通道' : 'Hair cell depolarizes, opening basal Ca²⁺ channels'}</li>
                <li>{lang === 'zh' ? '內毛細胞底部突觸釋放神經遞質（Glutamate）' : 'IHC basal synapse releases neurotransmitter'}</li>
                <li>{lang === 'zh' ? '耳蝸傳入神經纖維觸發動作電位脈衝上行' : 'Afferent cochlear nerve fires action potentials'}</li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
