import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EAR_PARTS, EarPartId, Language, ViewMode, CameraPresetId } from '../data/earAnatomy';
import type { BalanceAxis } from '../data/guidedTourData';
import { AppTabId, EustachianPressureMode, PathologyId } from '../data/phase2Data';
import {
  CochleaAnchor,
  type CortiCameraPreset,
  type CortiLabelId,
  type CortiPhaseMode,
  EarSceneManager,
  type ProjectedCortiLabel,
  ProjectedLabel,
  SceneStats,
  SinglePulseState,
} from '../three/EarSceneManager';

interface EarViewportProps {
  lang: Language;
  activeTab?: AppTabId;
  viewMode: ViewMode;
  boneVisible: boolean;
  explode: number;
  motionEnabled: boolean;
  motionSpeed: number;
  frequencyHz: number;
  secondFrequencyHz?: number | null;
  soundDb?: number;
  areaRatio?: number;
  leverRatio?: number;
  pressureGainFactor?: number;
  pathology?: PathologyId;
  eardrumBulgeOverride?: number | null;
  highlightedParts?: EarPartId[];
  neuralVisible?: boolean;
  showPhysicsOverlay?: boolean;
  crystalCochlea?: boolean;
  exaggeratedMotion?: boolean;
  microView?: 'ear' | 'corti';
  cortiPhaseMode?: CortiPhaseMode;
  cortiCameraPreset?: CortiCameraPreset;
  selectedCortiPart?: CortiLabelId | null;
  balanceAxis?: BalanceAxis;
  eustachianMode?: EustachianPressureMode;
  spotlightParts?: EarPartId[] | null;
  regionGlow?: 'outer' | 'middle' | 'inner' | null;
  brainOverlayForced?: boolean;
  labelsVisible: boolean;
  hiddenParts?: Set<EarPartId>;
  isolatedPart?: EarPartId | null;
  selectedId: EarPartId | null;
  activePreset: CameraPresetId;
  initialQuality?: import('../data/earAnatomy').QualityTier;
  initialMotion?: boolean;
  inspectorCollapsed?: boolean;
  onSelectPart: (id: EarPartId | null) => void;
  onSelectCortiPart?: (id: CortiLabelId) => void;
  onHoverPart: (id: EarPartId | null) => void;
  onStats: (stats: SceneStats) => void;
  onLoadProgress?: (pct: number) => void;
  onViewModeChange?: (mode: ViewMode) => void;
  onBoneVisibleChange?: (visible: boolean) => void;
  onPulseUpdate?: (state: SinglePulseState) => void;
  onBackToFullEar?: () => void;
  onUserCameraInterrupt?: () => void;
  sceneRef: React.MutableRefObject<EarSceneManager | null>;
}

interface PositionedLabel extends ProjectedLabel {
  labelX: number;
  labelY: number;
  elbowX: number;
  elbowY: number;
}

interface PositionedCortiLabel extends ProjectedCortiLabel {
  labelX: number;
  labelY: number;
  elbowX: number;
  elbowY: number;
}

const CORTI_LABELS: Record<CortiLabelId, { zh: string; en: string; topArc: boolean }> = {
  tectorial: { zh: '蓋膜', en: 'Tectorial Membrane', topArc: true },
  stereocilia: { zh: '靜纖毛', en: 'Stereocilia', topArc: true },
  ihc: { zh: '內毛細胞 (IHC)', en: 'Inner Hair Cell', topArc: true },
  ohc: { zh: '外毛細胞 (OHC)', en: 'Outer Hair Cells', topArc: true },
  tunnel: { zh: '柯蒂氏隧道', en: 'Tunnel of Corti', topArc: false },
  deiters: { zh: '支持細胞', en: 'Supporting Cells', topArc: false },
  basilar: { zh: '基底膜', en: 'Basilar Membrane', topArc: false },
  nerve: { zh: '耳蝸神經纖維', en: 'Cochlear Nerve Fibres', topArc: false },
};

const TOP_ARC_IDS = new Set<EarPartId>([
  'Pinna',
  'Malleus',
  'Incus',
  'Anterior_Semicircular_Canal',
  'Posterior_Semicircular_Canal',
  'Lateral_Semicircular_Canal',
  'Vestibule',
  'Auditory_Nerve',
  'Vestibular_Nerve',
  'Soft_Tissue_Cutaway',
  'Subcutaneous_Fat',
  'Temporal_Bone_Back',
]);

function spreadRowHorizontally<
  T extends { x: number; labelX: number; labelY: number; elbowX: number; elbowY: number }
>(
  items: T[],
  minX: number,
  maxX: number,
  minGap: number,
  yHigh: number,
  yLow: number,
  isTop: boolean
): void {
  if (items.length === 0) return;
  items.sort((a, b) => a.x - b.x);

  // Initial target X tracks anchor X clamped to safe bounds
  for (let i = 0; i < items.length; i++) {
    items[i].labelX = Math.min(Math.max(items[i].x, minX), maxX);
  }
  // Forward + backward horizontal spacing passes so labels never overlap or cross lines
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < items.length; i++) {
      if (items[i].labelX - items[i - 1].labelX < minGap) {
        items[i].labelX = items[i - 1].labelX + minGap;
      }
    }
    if (items[items.length - 1].labelX > maxX) {
      items[items.length - 1].labelX = maxX;
      for (let i = items.length - 2; i >= 0; i--) {
        if (items[i + 1].labelX - items[i].labelX < minGap) {
          items[i].labelX = items[i + 1].labelX - minGap;
        }
      }
    }
    if (items[0].labelX < minX) {
      items[0].labelX = minX;
    }
  }

  // Assign staggered surgical arc Y strictly in perimeter band (never over middle/inner ear)
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const staggered = items.length > 3 && i % 2 === 1;
    it.labelY = isTop ? (staggered ? yHigh + 24 : yHigh) : staggered ? yLow - 26 : yLow;
    it.elbowX = it.x;
    it.elbowY = it.labelY + (isTop ? 16 : -16);
  }
}

function deconflictLabels(
  raw: ProjectedLabel[],
  width: number,
  height: number,
  inspectorCollapsed = false
): PositionedLabel[] {
  if (width < 900) return [];
  const rightSafeMargin = width > 900 && !inspectorCollapsed ? 388 : 84;
  const visible = raw.filter((l) => l.visible && l.x < width - rightSafeMargin + 36);
  if (visible.length === 0) return [];

  if (visible.length === 1) {
    const only = visible[0];
    const isTop = TOP_ARC_IDS.has(only.id) || only.y < height * 0.45;
    const lx = Math.min(Math.max(only.x + (only.x < width * 0.4 ? -48 : 48), 80), width - rightSafeMargin);
    const ly = isTop ? Math.max(76, only.y - 54) : Math.min(height - 122, only.y + 54);
    return [{ ...only, labelX: lx, labelY: ly, elbowX: only.x, elbowY: ly }];
  }

  const topItems: PositionedLabel[] = [];
  const botItems: PositionedLabel[] = [];
  for (const l of visible) {
    const base: PositionedLabel = { ...l, labelX: l.x, labelY: l.y, elbowX: l.x, elbowY: l.y };
    if (TOP_ARC_IDS.has(l.id)) {
      topItems.push(base);
    } else {
      botItems.push(base);
    }
  }

  const minX = 72;
  const maxX = Math.max(minX + 120, width - rightSafeMargin - 12);
  spreadRowHorizontally(topItems, minX, maxX, 94, 78, height - 124, true);
  spreadRowHorizontally(botItems, minX, maxX, 102, 78, height - 126, false);

  return [...topItems, ...botItems];
}

function deconflictCortiLabels(
  raw: ProjectedCortiLabel[],
  width: number,
  height: number,
  inspectorCollapsed = false,
  isSplitMode = false
): PositionedCortiLabel[] {
  if (width < 480) return [];
  const rightSafeMargin = !isSplitMode && width > 900 && !inspectorCollapsed ? 392 : 76;
  const visible = raw.filter((l) => l.visible && (isSplitMode || l.x < width - rightSafeMargin + 24));
  if (visible.length === 0) return [];

  const topItems: PositionedCortiLabel[] = [];
  const botItems: PositionedCortiLabel[] = [];
  for (const l of visible) {
    const base: PositionedCortiLabel = { ...l, labelX: l.x, labelY: l.y, elbowX: l.x, elbowY: l.y };
    if (CORTI_LABELS[l.id].topArc) topItems.push(base);
    else botItems.push(base);
  }
  const minX = 76;
  const maxX = Math.max(minX + 120, width - rightSafeMargin - 16);
  const gap = width < 720 ? 84 : 110;
  const yLow = isSplitMode ? height - 74 : height - 122;
  spreadRowHorizontally(topItems, minX, maxX, gap, 72, yLow, true);
  spreadRowHorizontally(botItems, minX, maxX, gap, 72, yLow, false);
  return [...topItems, ...botItems];
}

export const EarViewport: React.FC<EarViewportProps> = ({
  lang,
  activeTab = 'anatomy',
  viewMode,
  boneVisible,
  explode,
  motionEnabled,
  motionSpeed,
  frequencyHz,
  secondFrequencyHz = null,
  soundDb = 65,
  areaRatio = 20,
  leverRatio = 1.3,
  pressureGainFactor = 1.0,
  pathology = 'normal',
  eardrumBulgeOverride = null,
  highlightedParts = [],
  neuralVisible = true,
  showPhysicsOverlay = true,
  crystalCochlea = true,
  exaggeratedMotion = true,
  microView = 'ear',
  cortiPhaseMode = 'auto',
  cortiCameraPreset = 'crossSection',
  selectedCortiPart = null,
  balanceAxis = 'none',
  eustachianMode = 'ascentOutward',
  spotlightParts = null,
  regionGlow = null,
  brainOverlayForced = false,
  labelsVisible,
  hiddenParts,
  isolatedPart = null,
  selectedId,
  activePreset,
  initialQuality,
  initialMotion,
  inspectorCollapsed = false,
  onSelectPart,
  onSelectCortiPart,
  onHoverPart,
  onStats,
  onLoadProgress,
  onViewModeChange,
  onBoneVisibleChange,
  onPulseUpdate,
  onBackToFullEar,
  onUserCameraInterrupt,
  sceneRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onPulseRef = useRef(onPulseUpdate);
  onPulseRef.current = onPulseUpdate;
  const onInterruptRef = useRef(onUserCameraInterrupt);
  onInterruptRef.current = onUserCameraInterrupt;
  const onLoadProgressRef = useRef(onLoadProgress);
  onLoadProgressRef.current = onLoadProgress;
  const onViewModeChangeRef = useRef(onViewModeChange);
  onViewModeChangeRef.current = onViewModeChange;
  const onBoneVisibleChangeRef = useRef(onBoneVisibleChange);
  onBoneVisibleChangeRef.current = onBoneVisibleChange;
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [cortiLabels, setCortiLabels] = useState<ProjectedCortiLabel[]>([]);
  const [cochleaAnchors, setCochleaAnchors] = useState<CochleaAnchor[]>([]);
  const [dims, setDims] = useState({ w: 1200, h: 800 });

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    setDims({ w: el.clientWidth, h: el.clientHeight });

    const ro = new ResizeObserver(() => {
      setDims({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);

    const mgr = new EarSceneManager(el, {
      onSelect: onSelectPart,
      onHover: onHoverPart,
      onStats,
      onLoadProgress: (pct) => onLoadProgressRef.current?.(pct),
      onViewModeChange: (mode) => onViewModeChangeRef.current?.(mode),
      onBoneVisibleChange: (vis) => onBoneVisibleChangeRef.current?.(vis),
      onLabels: (proj) => setLabels(proj),
      onCortiLabels: (proj) => setCortiLabels(proj),
      onCochleaAnchors: (anchors) => setCochleaAnchors(anchors),
      onPulseUpdate: (st) => onPulseRef.current?.(st),
      onUserCameraInterrupt: () => onInterruptRef.current?.(),
      initialQuality,
      initialMotion,
    });
    if (activePreset !== 'coronalCutaway') {
      mgr.setPreset(activePreset);
    }
    sceneRef.current = mgr;

    return () => {
      ro.disconnect();
      mgr.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setViewMode(viewMode);
  }, [viewMode]);

  useEffect(() => {
    sceneRef.current?.setBoneVisible(boneVisible);
  }, [boneVisible]);

  useEffect(() => {
    sceneRef.current?.setExplode(explode);
  }, [explode]);

  useEffect(() => {
    sceneRef.current?.setMotion(motionEnabled, motionSpeed);
  }, [motionEnabled, motionSpeed]);

  useEffect(() => {
    sceneRef.current?.setFrequency(frequencyHz);
  }, [frequencyHz]);

  useEffect(() => {
    sceneRef.current?.setSecondFrequency(secondFrequencyHz);
  }, [secondFrequencyHz]);

  useEffect(() => {
    sceneRef.current?.setSoundDb(soundDb);
  }, [soundDb]);

  useEffect(() => {
    sceneRef.current?.setPressureGainFactor(pressureGainFactor);
  }, [pressureGainFactor]);

  useEffect(() => {
    sceneRef.current?.setPathology(pathology);
  }, [pathology]);

  useEffect(() => {
    sceneRef.current?.setEardrumBulgeOverride(eardrumBulgeOverride);
  }, [eardrumBulgeOverride]);

  useEffect(() => {
    sceneRef.current?.setHighlightedParts(highlightedParts);
  }, [highlightedParts]);

  useEffect(() => {
    sceneRef.current?.setNeuralVisible(neuralVisible);
  }, [neuralVisible]);

  useEffect(() => {
    sceneRef.current?.setLabelsVisible(labelsVisible);
  }, [labelsVisible]);

  useEffect(() => {
    sceneRef.current?.setHiddenParts(hiddenParts ?? new Set());
  }, [hiddenParts]);

  useEffect(() => {
    sceneRef.current?.setIsolatedPart(isolatedPart ?? null);
  }, [isolatedPart]);

  useEffect(() => {
    sceneRef.current?.setActiveTab(activeTab);
  }, [activeTab]);

  useEffect(() => {
    sceneRef.current?.setMechanicsParams(areaRatio, leverRatio);
  }, [areaRatio, leverRatio]);

  useEffect(() => {
    sceneRef.current?.setShowPhysicsOverlay(showPhysicsOverlay);
  }, [showPhysicsOverlay]);

  useEffect(() => {
    sceneRef.current?.setCrystalCochlea(crystalCochlea);
  }, [crystalCochlea]);

  useEffect(() => {
    sceneRef.current?.setExaggeratedMotion(exaggeratedMotion);
  }, [exaggeratedMotion]);

  useEffect(() => {
    sceneRef.current?.setMicroView(microView);
  }, [microView]);

  useEffect(() => {
    sceneRef.current?.setCortiPhaseMode(cortiPhaseMode);
  }, [cortiPhaseMode]);

  useEffect(() => {
    sceneRef.current?.setCortiCameraPreset(cortiCameraPreset);
  }, [cortiCameraPreset]);

  useEffect(() => {
    sceneRef.current?.setBalanceAxis(balanceAxis);
  }, [balanceAxis]);

  useEffect(() => {
    sceneRef.current?.setEustachianMode(eustachianMode);
  }, [eustachianMode]);

  useEffect(() => {
    sceneRef.current?.setSpotlightParts(spotlightParts);
  }, [spotlightParts]);

  useEffect(() => {
    sceneRef.current?.setRegionGlow(regionGlow);
  }, [regionGlow]);

  useEffect(() => {
    sceneRef.current?.setBrainVisible(brainOverlayForced);
  }, [brainOverlayForced]);

  const showLabels = labelsVisible || (spotlightParts !== null && spotlightParts.length > 0);
  const placedLabels = useMemo(
    () => (showLabels && microView === 'ear' ? deconflictLabels(labels, dims.w, dims.h, inspectorCollapsed) : []),
    [labels, showLabels, microView, dims.w, dims.h, inspectorCollapsed]
  );
  const isSplitView = activeTab !== 'anatomy';
  const placedCortiLabels = useMemo(
    () =>
      labelsVisible && microView === 'corti'
        ? deconflictCortiLabels(cortiLabels, dims.w, dims.h, inspectorCollapsed, isSplitView)
        : [],
    [cortiLabels, labelsVisible, microView, dims.w, dims.h, inspectorCollapsed, isSplitView]
  );
  const compactCaptionMeta = dims.w < 900 && selectedId ? EAR_PARTS[selectedId] : null;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Radial dark medical instrument vignette backdrop */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          background:
            'radial-gradient(circle at 46% 48%, rgba(14, 165, 233, 0.06) 0%, rgba(6, 10, 18, 0) 62%)',
          zIndex: 1,
        }}
      />

      {/* Three.js Canvas Mount */}
      <div
        ref={mountRef}
        role="img"
        aria-label={
          lang === 'zh'
            ? '互動式 3D 人耳解剖與聽覺力學模型視窗'
            : 'Interactive 3D Human Ear Anatomy and Auditory Mechanics Viewport'
        }
        style={{ width: '100%', height: '100%' }}
      />

      {/* 3D Leader-Line SVG + Interactive Callout Pills */}
      {showLabels && placedLabels.length > 0 && (
        <svg
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: 4,
          }}
        >
          {placedLabels.map((l) => {
            const isSel = l.id === selectedId;
            return (
              <g key={l.id}>
                <polyline
                  points={`${l.x},${l.y} ${l.elbowX},${l.elbowY} ${l.labelX},${l.labelY}`}
                  fill="none"
                  stroke={isSel ? 'rgba(56, 189, 248, 0.92)' : 'rgba(186, 210, 232, 0.48)'}
                  strokeWidth={isSel ? 1.5 : 1}
                />
                <circle
                  cx={l.x}
                  cy={l.y}
                  r={isSel ? 3.5 : 2.2}
                  fill={isSel ? '#38bdf8' : '#e2e8f0'}
                />
              </g>
            );
          })}
        </svg>
      )}

      {showLabels &&
        placedLabels.map((l) => {
          const meta = EAR_PARTS[l.id];
          const isSel = l.id === selectedId;
          return (
            <button
              key={l.id}
              onClick={() => sceneRef.current?.selectPart(l.id, false)}
              style={{
                position: 'absolute',
                left: `${l.labelX}px`,
                top: `${l.labelY}px`,
                transform: 'translate(-50%, -50%)',
                zIndex: isSel ? 8 : 5,
                padding: '3px 8px',
                borderRadius: '4px',
                fontSize: '11px',
                fontWeight: isSel ? 600 : 500,
                letterSpacing: '0.01em',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                color: isSel ? '#e0f2fe' : '#cbd5e1',
                background: isSel ? 'rgba(14, 116, 144, 0.85)' : 'rgba(10, 18, 32, 0.82)',
                border: `1px solid ${
                  isSel ? 'rgba(56, 189, 248, 0.85)' : 'rgba(148, 163, 184, 0.25)'
                }`,
                backdropFilter: 'blur(6px)',
                boxShadow: isSel ? '0 0 12px rgba(56, 189, 248, 0.35)' : 'none',
              }}
            >
              {meta.shortLabel ? meta.shortLabel[lang] : meta.name[lang]}
            </button>
          );
        })}

      {/* 3D Cochlea Base/Apex Anchors in Pitch Map Tab */}
      {activeTab === 'cochlea' && microView === 'ear' && cochleaAnchors.some((a) => a.visible) && dims.w >= 480 && (
        <>
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              zIndex: 6,
            }}
          >
            {cochleaAnchors
              .filter((a) => a.visible)
              .map((a) => {
                const dx = a.id === 'base' ? -68 : 66;
                const dy = a.id === 'base' ? 54 : -58;
                const lx = Math.min(Math.max(a.x + dx, 74), dims.w - 74);
                const ly = Math.min(Math.max(a.y + dy, 42), dims.h - 68);
                const col = a.id === 'base' ? '#38bdf8' : '#fbbf24';
                return (
                  <g key={a.id}>
                    <line x1={a.x} y1={a.y} x2={lx} y2={ly} stroke={col} strokeWidth="1.4" strokeDasharray="3 2" opacity="0.88" />
                    <circle cx={a.x} cy={a.y} r="4" fill={col} stroke="#060a12" strokeWidth="1.2" />
                  </g>
                );
              })}
          </svg>
          {cochleaAnchors
            .filter((a) => a.visible)
            .map((a) => {
              const dx = a.id === 'base' ? -68 : 66;
              const dy = a.id === 'base' ? 54 : -58;
              const lx = Math.min(Math.max(a.x + dx, 74), dims.w - 74);
              const ly = Math.min(Math.max(a.y + dy, 42), dims.h - 68);
              const isBase = a.id === 'base';
              return (
                <div
                  key={a.id}
                  className="mono"
                  style={{
                    position: 'absolute',
                    left: `${lx}px`,
                    top: `${ly}px`,
                    transform: 'translate(-50%, -50%)',
                    zIndex: 7,
                    pointerEvents: 'none',
                    padding: '3px 7px',
                    borderRadius: '5px',
                    fontSize: '10px',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    color: isBase ? '#e0f2fe' : '#fef3c7',
                    background: isBase ? 'rgba(14, 116, 144, 0.88)' : 'rgba(146, 64, 14, 0.88)',
                    border: `1px solid ${isBase ? 'rgba(56, 189, 248, 0.8)' : 'rgba(251, 191, 36, 0.8)'}`,
                    backdropFilter: 'blur(4px)',
                  }}
                >
                  {isBase
                    ? lang === 'zh'
                      ? 'Base 基部 · 高頻'
                      : 'Base · High f'
                    : lang === 'zh'
                    ? 'Apex 頂部 · 低頻'
                    : 'Apex · Low f'}
                </div>
              );
            })}
        </>
      )}

      {/* 3D Organ of Corti Micro-Scene Floating Header & Labels */}
      {microView === 'corti' && labelsVisible && placedCortiLabels.length > 0 && (
        <>
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              zIndex: 4,
            }}
          >
            {placedCortiLabels.map((l) => {
              const isSel = l.id === selectedCortiPart;
              return (
                <g key={l.id}>
                  <polyline
                    points={`${l.x},${l.y} ${l.elbowX},${l.elbowY} ${l.labelX},${l.labelY}`}
                    fill="none"
                    stroke={isSel ? 'rgba(45, 212, 191, 0.95)' : 'rgba(186, 210, 232, 0.52)'}
                    strokeWidth={isSel ? 1.6 : 1}
                  />
                  <circle cx={l.x} cy={l.y} r={isSel ? 3.5 : 2.3} fill={isSel ? '#2dd4bf' : '#e2e8f0'} />
                </g>
              );
            })}
          </svg>
          {placedCortiLabels.map((l) => {
            const meta = CORTI_LABELS[l.id];
            const isSel = l.id === selectedCortiPart;
            return (
              <button
                key={l.id}
                onClick={() => onSelectCortiPart?.(l.id)}
                style={{
                  position: 'absolute',
                  left: `${l.labelX}px`,
                  top: `${l.labelY}px`,
                  transform: 'translate(-50%, -50%)',
                  zIndex: isSel ? 8 : 5,
                  padding: '3px 8px',
                  borderRadius: '4px',
                  fontSize: '10.5px',
                  fontWeight: isSel ? 700 : 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  color: isSel ? '#ecfeff' : '#cbd5e1',
                  background: isSel ? 'rgba(13, 148, 136, 0.9)' : 'rgba(10, 18, 32, 0.84)',
                  border: `1px solid ${isSel ? 'rgba(45, 212, 191, 0.9)' : 'rgba(148, 163, 184, 0.28)'}`,
                  backdropFilter: 'blur(6px)',
                }}
              >
                {meta[lang]}
              </button>
            );
          })}
        </>
      )}

      {microView === 'corti' && (
        <div
          style={{
            position: 'absolute',
            top: '12px',
            left: '12px',
            right: activeTab !== 'anatomy' ? '12px' : inspectorCollapsed ? '148px' : dims.w >= 900 ? '342px' : '12px',
            zIndex: 22,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            pointerEvents: 'none',
          }}
        >
          <div
            className="glass-panel mono"
            style={{
              pointerEvents: 'auto',
              padding: '5px 10px',
              borderRadius: '6px',
              fontSize: '11px',
              color: '#5eead4',
              background: 'rgba(6, 12, 24, 0.85)',
              border: '1px solid rgba(45, 212, 191, 0.48)',
            }}
          >
            {cortiPhaseMode === 'peak'
              ? lang === 'zh'
                ? '3D 微觀特寫 · 【興奮峰 +Z】基底膜上抬 → 蓋膜向 +Z 徑向剪切 → 內毛細胞釋放脈衝'
                : '3D Micro-View · [Peak +Z] BM Lift → Radial Shear (+Z) → IHC Synaptic Impulses'
              : cortiPhaseMode === 'trough'
              ? lang === 'zh'
                ? '3D 微觀特寫 · 【抑制谷 -Z】基底膜下壓 → 纖毛向 -Z 矮側傾（抑制）→ 突觸靜息無脈衝'
                : '3D Micro-View · [Inhibition -Z] BM Down → Stereocilia Tilt -Z → Synapses Quiet'
              : lang === 'zh'
              ? '3D 微觀特寫：柯蒂氏器 · 徑向剪切（+Z 興奮／-Z 抑制）→ 內毛細胞突觸脈衝'
              : '3D Micro-View: Organ of Corti · Radial Shear (+Z Excite / -Z Inhibit) → IHC Impulses'}
          </div>
          {onBackToFullEar && (
            <button
              onClick={onBackToFullEar}
              className="glass-panel"
              style={{
                pointerEvents: 'auto',
                padding: '5px 11px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
                color: '#e0f2fe',
                background: 'rgba(14, 116, 144, 0.85)',
                border: '1px solid rgba(56, 189, 248, 0.72)',
              }}
            >
              {lang === 'zh' ? '← 返回全耳 3D' : '← Back to Full Ear'}
            </button>
          )}
        </div>
      )}

      {/* Narrow-viewport single-pill caption fallback */}
      {compactCaptionMeta && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            top: '28px',
            left: '14px',
            zIndex: 12,
            padding: '6px 11px',
            borderRadius: '6px',
            fontSize: '12px',
            color: '#e0f2fe',
            maxWidth: 'calc(100vw - 120px)',
          }}
        >
          <strong>{compactCaptionMeta.name[lang]}</strong>
        </div>
      )}
    </div>
  );
};
