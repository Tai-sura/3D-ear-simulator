import React, { useState } from 'react';
import { ChevronRight, ChevronLeft, Crosshair, Eye, EyeOff, Layers, Maximize2, RotateCcw, ShieldAlert } from 'lucide-react';
import { EAR_PARTS, EarPartId, EarRegion, Language, PART_ORDER } from '../data/earAnatomy';

interface InspectorPanelProps {
  lang: Language;
  selectedId: EarPartId | null;
  hoveredId: EarPartId | null;
  hiddenParts: Set<EarPartId>;
  isolatedPart: EarPartId | null;
  collapsed?: boolean;
  onToggleCollapse?: (collapsed: boolean) => void;
  onSelectPart: (id: EarPartId | null, focus?: boolean) => void;
  onToggleHidePart: (id: EarPartId) => void;
  onToggleRegion: (region: EarRegion) => void;
  onToggleIsolate: (id: EarPartId) => void;
  onShowAllParts: () => void;
}

const REGION_LABELS: Record<EarRegion, { zh: string; en: string; color: string }> = {
  outer: { zh: '外耳 Outer Ear', en: 'Outer Ear', color: '#f59e0b' },
  middle: { zh: '中耳 Middle Ear', en: 'Middle Ear', color: '#38bdf8' },
  inner: { zh: '內耳 Inner Ear', en: 'Inner Ear', color: '#2dd4bf' },
  housing: { zh: '顱骨與蓋層 Housing', en: 'Bone & Cutaway Caps', color: '#94a3b8' },
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  lang,
  selectedId,
  hoveredId,
  hiddenParts,
  isolatedPart,
  collapsed: controlledCollapsed,
  onToggleCollapse,
  onSelectPart,
  onToggleHidePart,
  onToggleRegion,
  onToggleIsolate,
  onShowAllParts,
}) => {
  const [localCollapsed, setLocalCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  const collapsed = controlledCollapsed ?? localCollapsed;
  const [tagFilter, setTagFilter] = useState<'all' | 'Both' | 'Bio'>('all');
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
          color: '#e2e8f0',
          fontSize: '12px',
          cursor: 'pointer',
        }}
      >
        <ChevronLeft size={15} color="#38bdf8" />
        <span>{lang === 'zh' ? '解剖目錄' : 'Anatomy'}</span>
      </button>
    );
  }

  const activeId = selectedId ?? hoveredId;
  const activeMeta = activeId ? EAR_PARTS[activeId] : null;
  const regions: EarRegion[] = ['outer', 'middle', 'inner', 'housing'];

  return (
    <aside
      className="glass-panel"
      style={{
        position: 'absolute',
        top: '10px',
        right: '14px',
        bottom: '84px',
        width: 'min(308px, calc(100vw - 28px))',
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
          padding: '10px 14px',
          borderBottom: '1px solid var(--border-hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Layers size={15} color="#38bdf8" />
          <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.04em' }}>
            {lang === 'zh' ? '3D 解剖構造檢測儀' : 'ANATOMICAL INSPECTOR'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {(hiddenParts.size > 0 || isolatedPart !== null) && (
            <button
              onClick={onShowAllParts}
              title={lang === 'zh' ? '顯示全部構造' : 'Show All Parts'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '3px',
                padding: '2px 7px',
                borderRadius: '4px',
                fontSize: '10.5px',
                cursor: 'pointer',
                color: '#5eead4',
                background: 'rgba(13, 148, 136, 0.25)',
                border: '1px solid rgba(45, 212, 191, 0.45)',
              }}
            >
              <RotateCcw size={10} />
              <span>{lang === 'zh' ? '顯示全部' : 'Show All'}</span>
            </button>
          )}
          <button
            onClick={() => setCollapsed(true)}
            title={lang === 'zh' ? '收合面板' : 'Collapse'}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              display: 'flex',
              padding: '2px',
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Selected / Hovered Structure Detail Card */}
      <div
        style={{
          padding: '12px 14px',
          borderBottom: '1px solid var(--border-hairline)',
          background: activeMeta ? 'rgba(14, 116, 144, 0.14)' : 'rgba(15, 23, 42, 0.35)',
          minHeight: '148px',
        }}
      >
        {activeMeta ? (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                marginBottom: '4px',
              }}
            >
              <span
                className="mono"
                style={{
                  fontSize: '10px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  background: 'rgba(56, 189, 248, 0.15)',
                  color: '#7dd3fc',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                }}
              >
                HKDSE ·{' '}
                {lang === 'zh'
                  ? activeMeta.dseTag === 'Both'
                    ? '跨科（物＋生）'
                    : '生物'
                  : activeMeta.dseTag === 'Both'
                    ? 'Both (Phy+Bio)'
                    : 'Bio'}
              </span>
              {selectedId && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <button
                    onClick={() => onToggleIsolate(selectedId)}
                    title={lang === 'zh' ? '單獨檢視此構造（孤立模式）' : 'Isolate / Solo this structure'}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      padding: '2px 7px',
                      borderRadius: '4px',
                      background:
                        isolatedPart === selectedId
                          ? 'rgba(245, 158, 11, 0.28)'
                          : 'rgba(15, 23, 42, 0.65)',
                      color: isolatedPart === selectedId ? '#fde68a' : '#cbd5e1',
                      border: `1px solid ${
                        isolatedPart === selectedId
                          ? 'rgba(251, 191, 36, 0.65)'
                          : 'rgba(148, 163, 184, 0.35)'
                      }`,
                      cursor: 'pointer',
                    }}
                  >
                    <Maximize2 size={11} />
                    <span>
                      {isolatedPart === selectedId
                        ? lang === 'zh'
                          ? '取消孤立'
                          : 'Exit Solo'
                        : lang === 'zh'
                        ? '孤立'
                        : 'Solo'}
                    </span>
                  </button>
                  <button
                    onClick={() => onSelectPart(selectedId, true)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'rgba(56, 189, 248, 0.18)',
                      color: '#e0f2fe',
                      border: '1px solid rgba(56, 189, 248, 0.45)',
                      cursor: 'pointer',
                    }}
                  >
                    <Crosshair size={12} />
                    <span>{lang === 'zh' ? '聚焦' : 'Focus'}</span>
                  </button>
                </div>
              )}
            </div>
            <h3 style={{ fontSize: '15px', fontWeight: 600, color: '#f8fafc', marginBottom: '2px' }}>
              {activeMeta.name[lang]}
            </h3>
            <div style={{ fontSize: '11px', color: '#38bdf8', marginBottom: '6px' }}>
              {activeMeta.subtitle[lang]}
            </div>
            <p style={{ fontSize: '12px', lineHeight: 1.55, color: '#cbd5e1' }}>
              {activeMeta.description[lang]}
            </p>
          </>
        ) : (
          <div style={{ color: '#94a3b8', fontSize: '12px', lineHeight: 1.6, paddingTop: '12px' }}>
            {lang === 'zh'
              ? '點擊或懸停 3D 人耳任何構造（耳廓、鼓膜、三塊聽小骨、耳蝸基底膜、半規管等），即可查看 HKDSE 結構與功能解析。'
              : 'Click or hover any anatomical structure on the 3D ear to inspect HKDSE structure-function details and focus the camera.'}
          </div>
        )}
      </div>

      {/* DSE Subject Filter Pills */}
      <div
        role="group"
        aria-label={lang === 'zh' ? 'DSE 科目篩選' : 'DSE Subject Filter'}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '8px 12px 6px',
          borderBottom: '1px solid var(--border-hairline)',
          background: 'rgba(6, 10, 18, 0.38)',
        }}
      >
        {(
          [
            { id: 'all' as const, zh: '全部 (23)', en: 'All (23)' },
            { id: 'Both' as const, zh: '跨科（物＋生）', en: 'Both (Phy+Bio)' },
            { id: 'Bio' as const, zh: '生物', en: 'Bio' },
          ] as const
        ).map((pill) => {
          const active = tagFilter === pill.id;
          return (
            <button
              key={pill.id}
              onClick={() => setTagFilter(pill.id)}
              aria-pressed={active}
              style={{
                flex: pill.id === 'Both' ? 1.35 : 1,
                minHeight: '30px',
                padding: '4px 6px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
                color: active ? '#e0f2fe' : '#94a3b8',
                background: active ? 'rgba(14, 116, 144, 0.45)' : 'rgba(15, 23, 42, 0.55)',
                border: `1px solid ${active ? 'rgba(56, 189, 248, 0.65)' : 'rgba(148, 163, 184, 0.16)'}`,
                whiteSpace: 'nowrap',
              }}
            >
              {pill[lang]}
            </button>
          );
        })}
      </div>

      {/* Grouped Anatomical List */}
      <div className="med-scroll" style={{ flex: 1, overflowY: 'auto', padding: '10px 12px' }}>
        {regions.map((reg) => {
          const items = PART_ORDER.map((id) => EAR_PARTS[id]).filter(
            (p) => p.region === reg && !p.isDisplayCapOnly && (tagFilter === 'all' || p.dseTag === tagFilter)
          );
          if (items.length === 0) return null;
          const rMeta = REGION_LABELS[reg];
          const allRegHidden = items.length > 0 && items.every((it) => hiddenParts.has(it.id));
          return (
            <div key={reg} style={{ marginBottom: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '5px',
                  paddingLeft: '4px',
                  paddingRight: '2px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '10px',
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: allRegHidden ? '#64748b' : '#94a3b8',
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: rMeta.color,
                      opacity: allRegHidden ? 0.35 : 1,
                    }}
                  />
                  <span>{rMeta[lang]}</span>
                </div>
                <button
                  onClick={() => onToggleRegion(reg)}
                  title={
                    allRegHidden
                      ? lang === 'zh'
                        ? '顯示此分區'
                        : 'Show Region'
                      : lang === 'zh'
                      ? '隱藏此分區'
                      : 'Hide Region'
                  }
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: allRegHidden ? '#64748b' : '#94a3b8',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '2px 4px',
                    borderRadius: '4px',
                  }}
                >
                  {allRegHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {items.map((item) => {
                  const isSel = item.id === selectedId;
                  const isHidden = hiddenParts.has(item.id) || (isolatedPart !== null && isolatedPart !== item.id);
                  const isSolo = isolatedPart === item.id;
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        borderRadius: '6px',
                        background: isSolo
                          ? 'rgba(217, 119, 6, 0.25)'
                          : isSel
                          ? 'rgba(14, 116, 144, 0.45)'
                          : 'rgba(15, 23, 42, 0.4)',
                        border: `1px solid ${
                          isSolo
                            ? 'rgba(251, 191, 36, 0.65)'
                            : isSel
                            ? 'rgba(56, 189, 248, 0.65)'
                            : 'rgba(148, 163, 184, 0.1)'
                        }`,
                        opacity: isHidden && !isSel ? 0.5 : 1,
                      }}
                    >
                      <button
                        onClick={() => onSelectPart(item.id, true)}
                        style={{
                          flex: 1,
                          minHeight: '36px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                          textAlign: 'left',
                          padding: '7px 6px 7px 9px',
                          background: 'transparent',
                          border: 'none',
                          fontSize: '12px',
                          cursor: 'pointer',
                          color: isSel ? '#f0f9ff' : isHidden ? '#64748b' : '#cbd5e1',
                          textDecoration: hiddenParts.has(item.id) ? 'line-through' : 'none',
                        }}
                      >
                        <span>{item.name[lang]}</span>
                        <span
                          className="mono"
                          style={{
                            fontSize: '10.5px',
                            color: item.dseTag === 'Both' ? '#38bdf8' : '#34d399',
                            flexShrink: 0,
                          }}
                        >
                          {lang === 'zh' ? (item.dseTag === 'Both' ? '跨科' : '生物') : item.dseTag}
                        </span>
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleHidePart(item.id);
                        }}
                        title={
                          hiddenParts.has(item.id)
                            ? lang === 'zh'
                              ? '顯示此部位'
                              : 'Show part'
                            : lang === 'zh'
                            ? '隱藏此部位'
                            : 'Hide part'
                        }
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '5px 7px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          color: hiddenParts.has(item.id) ? '#475569' : '#94a3b8',
                        }}
                      >
                        {hiddenParts.has(item.id) ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Phase 1 Gate Banner */}
      <div
        style={{
          padding: '8px 12px',
          borderTop: '1px solid var(--border-hairline)',
          background: 'rgba(245, 158, 11, 0.08)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '7px',
          fontSize: '11px',
          lineHeight: 1.45,
          color: '#fde68a',
        }}
      >
        <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
        <span>
          {lang === 'zh'
            ? 'HKDSE 跨科版：支援 26 件獨立拆解、26× 壓強、dB/等響曲線、頻率分辨與自測。'
            : 'HKDSE Cross-Disciplinary Suite: 26-part 3D, 26× pressure, dB/ISO 226, pitch map & quiz.'}
        </span>
      </div>
    </aside>
  );
};
