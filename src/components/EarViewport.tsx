import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EAR_PARTS, EarPartId, Language, ViewMode, CameraPresetId } from '../data/earAnatomy';
import { PathologyId } from '../data/phase2Data';
import { EarSceneManager, ProjectedLabel, SceneStats } from '../three/EarSceneManager';

interface EarViewportProps {
  lang: Language;
  viewMode: ViewMode;
  boneVisible: boolean;
  explode: number;
  motionEnabled: boolean;
  motionSpeed: number;
  frequencyHz: number;
  secondFrequencyHz?: number | null;
  soundDb?: number;
  pressureGainFactor?: number;
  pathology?: PathologyId;
  eardrumBulgeOverride?: number | null;
  highlightedParts?: EarPartId[];
  neuralVisible?: boolean;
  labelsVisible: boolean;
  hiddenParts?: Set<EarPartId>;
  isolatedPart?: EarPartId | null;
  selectedId: EarPartId | null;
  activePreset: CameraPresetId;
  initialQuality?: import('../data/earAnatomy').QualityTier;
  initialMotion?: boolean;
  inspectorCollapsed?: boolean;
  onSelectPart: (id: EarPartId | null) => void;
  onHoverPart: (id: EarPartId | null) => void;
  onStats: (stats: SceneStats) => void;
  sceneRef: React.MutableRefObject<EarSceneManager | null>;
}

interface PositionedLabel extends ProjectedLabel {
  labelX: number;
  labelY: number;
  elbowX: number;
  elbowY: number;
}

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

function spreadRowHorizontally(
  items: PositionedLabel[],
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
    const ly = isTop ? Math.max(76, only.y - 54) : Math.min(height - 98, only.y + 54);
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
  spreadRowHorizontally(topItems, minX, maxX, 94, 78, height - 106, true);
  spreadRowHorizontally(botItems, minX, maxX, 102, 78, height - 104, false);

  return [...topItems, ...botItems];
}

export const EarViewport: React.FC<EarViewportProps> = ({
  lang,
  viewMode,
  boneVisible,
  explode,
  motionEnabled,
  motionSpeed,
  frequencyHz,
  secondFrequencyHz = null,
  soundDb = 65,
  pressureGainFactor = 1.0,
  pathology = 'normal',
  eardrumBulgeOverride = null,
  highlightedParts = [],
  neuralVisible = true,
  labelsVisible,
  hiddenParts,
  isolatedPart = null,
  selectedId,
  activePreset,
  initialQuality,
  initialMotion,
  inspectorCollapsed = false,
  onSelectPart,
  onHoverPart,
  onStats,
  sceneRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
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
      onLabels: (proj) => setLabels(proj),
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

  const placedLabels = useMemo(
    () => (labelsVisible ? deconflictLabels(labels, dims.w, dims.h, inspectorCollapsed) : []),
    [labels, labelsVisible, dims.w, dims.h, inspectorCollapsed]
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
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* 3D Leader-Line SVG + Interactive Callout Pills */}
      {labelsVisible && placedLabels.length > 0 && (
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

      {labelsVisible &&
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
