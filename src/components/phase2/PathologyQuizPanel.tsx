import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Eye, HelpCircle, Headphones, RotateCcw, Stethoscope, XCircle } from 'lucide-react';
import { Language } from '../../data/earAnatomy';
import {
  AUDIOGRAM_CURVES,
  AUDIOGRAM_FREQS,
  EustachianPressureMode,
  HEARING_DEVICE_PATHWAYS,
  PATHOLOGIES,
  PathologyId,
  QUIZ_QUESTIONS,
} from '../../data/phase2Data';

interface PathologyQuizPanelProps {
  lang: Language;
  pathology: PathologyId;
  eustachianMode: EustachianPressureMode;
  teachMode?: boolean;
  onChangePathology: (id: PathologyId) => void;
  onChangeEustachianMode: (m: EustachianPressureMode) => void;
}

export const PathologyQuizPanel: React.FC<PathologyQuizPanelProps> = ({
  lang,
  pathology,
  eustachianMode,
  teachMode = false,
  onChangePathology,
  onChangeEustachianMode,
}) => {
  const [subTab, setSubTab] = useState<'pathology' | 'quiz'>('pathology');
  const [subjectFilter, setSubjectFilter] = useState<'all' | 'physics' | 'biology'>('all');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [revealedQuiz, setRevealedQuiz] = useState<Record<string, boolean>>({});

  const activePathology = PATHOLOGIES.find((p) => p.id === pathology) ?? PATHOLOGIES[0];
  const filteredQuestions = useMemo(
    () =>
      QUIZ_QUESTIONS.filter((q) =>
        subjectFilter === 'all' ? true : q.subject === subjectFilter
      ),
    [subjectFilter]
  );

  const answeredCount = filteredQuestions.filter((q) => answers[q.id] !== undefined).length;
  const correctCount = filteredQuestions.filter(
    (q) => answers[q.id] === q.answerIndex
  ).length;

  // Clinical Audiogram SVG layout
  const agW = 420;
  const agH = 164;
  const padL = 40;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = agW - padL - padR;
  const plotH = agH - padT - padB;
  const agFreqToX = (hz: number) => {
    const t = (Math.log10(hz) - Math.log10(250)) / (Math.log10(8000) - Math.log10(250));
    return padL + t * plotW;
  };
  const agHlToY = (hl: number) => padT + (hl / 80) * plotH;
  const activeAudiogram = AUDIOGRAM_CURVES[pathology];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {subTab === 'pathology' ? <Stethoscope size={16} color="#a78bfa" /> : <HelpCircle size={16} color="#38bdf8" />}
          <h2 style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
            {subTab === 'pathology'
              ? lang === 'zh'
                ? '5 種聽覺狀態與臨床聽力圖'
                : '5 Auditory Conditions & Audiogram'
              : lang === 'zh'
              ? 'HKDSE 物理 × 生物跨科自測'
              : 'HKDSE Physics × Biology Quiz'}
          </h2>
        </div>

        <div
          style={{
            display: 'flex',
            background: 'rgba(15, 23, 42, 0.85)',
            borderRadius: '6px',
            padding: '2px',
            border: '1px solid rgba(148, 163, 184, 0.2)',
          }}
        >
          {(['pathology', 'quiz'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setSubTab(t)}
              style={{
                padding: '3px 10px',
                borderRadius: '4px',
                fontSize: '11px',
                cursor: 'pointer',
                border: 'none',
                fontWeight: subTab === t ? 600 : 400,
                color: subTab === t ? '#060a12' : '#cbd5e1',
                background: subTab === t ? '#a78bfa' : 'transparent',
              }}
            >
              {t === 'pathology'
                ? lang === 'zh'
                  ? '聽覺病理 (5)'
                  : 'Pathologies (5)'
                : lang === 'zh'
                ? 'DSE 自測 (12)'
                : 'DSE Quiz (12)'}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'pathology' ? (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {PATHOLOGIES.map((p) => {
              const active = p.id === pathology;
              return (
                <button
                  key={p.id}
                  onClick={() => onChangePathology(p.id)}
                  aria-pressed={active}
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    background: active ? 'rgba(30, 41, 59, 0.92)' : 'rgba(15, 23, 42, 0.55)',
                    border: `1px solid ${active ? p.color : 'rgba(148, 163, 184, 0.18)'}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '2px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#f8fafc' }}>{p.name[lang]}</span>
                    <span
                      className="mono"
                      style={{
                        fontSize: '9.5px',
                        padding: '1.5px 6px',
                        borderRadius: '4px',
                        color: p.color,
                        background: 'rgba(15, 23, 42, 0.85)',
                        border: `1px solid ${p.color}55`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.tag[lang]}
                    </span>
                  </div>
                  <div style={{ fontSize: '11.2px', lineHeight: 1.48, color: '#cbd5e1' }}>{p.summary[lang]}</div>
                </button>
              );
            })}
          </div>

          {/* Interactive Eustachian Tube Pressure Direction + Swallow Equalization Control */}
          {pathology === 'blockedEustachian' && (
            <div
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                background: 'rgba(217, 119, 6, 0.14)',
                border: '1px solid rgba(251, 191, 36, 0.45)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#fde68a' }}>
                {lang === 'zh' ? '氣壓方向實驗：切換鼓膜受力狀態' : 'Pressure Direction Demo: Eardrum State'}
              </div>
              <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                {(
                  [
                    {
                      id: 'ascentOutward' as const,
                      zh: '飛機上升（外凸 Outward）',
                      en: 'Ascent (Bulge Outward)',
                    },
                    {
                      id: 'fluDescentInward' as const,
                      zh: '傷風／飛機下降（內陷 Inward）',
                      en: 'Flu / Descent (Retract Inward)',
                    },
                    {
                      id: 'equalized' as const,
                      zh: '吞口水／打呵欠（打開回復）',
                      en: 'Swallow / Yawn (Equalize)',
                    },
                  ] as const
                ).map((opt) => {
                  const sel = eustachianMode === opt.id;
                  const accent =
                    opt.id === 'ascentOutward' ? '#fb923c' : opt.id === 'fluDescentInward' ? '#60a5fa' : '#2dd4bf';
                  return (
                    <button
                      key={opt.id}
                      onClick={() => onChangeEustachianMode(opt.id)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '5px',
                        fontSize: '10.8px',
                        cursor: 'pointer',
                        color: sel ? '#060a12' : '#e2e8f0',
                        fontWeight: sel ? 700 : 500,
                        background: sel ? accent : 'rgba(15, 23, 42, 0.72)',
                        border: `1px solid ${sel ? accent : `${accent}77`}`,
                      }}
                    >
                      {opt[lang]}
                    </button>
                  );
                })}
              </div>
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '6px',
                  fontSize: '10px',
                  paddingTop: '2px',
                  color: '#e2e8f0',
                }}
              >
                <span>
                  {lang === 'zh'
                    ? `外耳道氣壓：${eustachianMode === 'ascentOutward' ? '低壓稀疏' : eustachianMode === 'fluDescentInward' ? '高壓密閉' : '已平衡'}`
                    : `Canal Air: ${eustachianMode === 'ascentOutward' ? 'Low P' : eustachianMode === 'fluDescentInward' ? 'High P' : 'Equalized'}`}
                </span>
                <span style={{ color: eustachianMode === 'equalized' ? '#5eead4' : '#fda4af' }}>
                  {lang === 'zh'
                    ? `耳咽管通道：${eustachianMode === 'equalized' ? '打開流通' : '阻塞受阻'}`
                    : `Tube Valve: ${eustachianMode === 'equalized' ? 'Open Flow' : 'Blocked'}`}
                </span>
                <span>
                  {lang === 'zh'
                    ? `中耳腔氣壓：${eustachianMode === 'ascentOutward' ? '較高壓（外凸）' : eustachianMode === 'fluDescentInward' ? '負壓（內陷）' : '與大氣相同'}`
                    : `Middle Ear: ${eustachianMode === 'ascentOutward' ? 'Higher (Out)' : eustachianMode === 'fluDescentInward' ? 'Lower (In)' : 'Balanced'}`}
                </span>
              </div>
            </div>
          )}

          {/* Active Condition Deep Explanation */}
          <div
            style={{
              padding: '9px 11px',
              borderRadius: '8px',
              background: 'rgba(15, 23, 42, 0.78)',
              border: `1px solid ${activePathology.color}66`,
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: activePathology.color }}>
              {lang === 'zh' ? '3D 即時變化與力學機制' : '3D Simulation Mechanism'}
            </div>
            <p style={{ fontSize: '11.2px', lineHeight: 1.5, color: '#e2e8f0' }}>
              {activePathology.mechanism[lang]}
            </p>
            <div
              style={{
                padding: '6px 8px',
                borderRadius: '6px',
                background: 'rgba(245, 158, 11, 0.10)',
                border: '1px solid rgba(251, 191, 36, 0.3)',
                fontSize: '10.8px',
                lineHeight: 1.48,
                color: '#fde68a',
              }}
            >
              {activePathology.examTip[lang]}
            </div>
          </div>

          {/* Clinical Hearing Threshold Audiogram (with 4 kHz NIHL Notch) */}
          <div
            style={{
              padding: '8px',
              borderRadius: '8px',
              background: '#070d18',
              border: '1px solid rgba(56, 189, 248, 0.22)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <span style={{ fontSize: '11.2px', fontWeight: 600, color: '#e2e8f0' }}>
                {lang === 'zh' ? '臨床聽力圖示意（dB HL 聽閾，向下代表聽損；與聲強 dB SPL 基準不同）' : 'Clinical Audiogram (dB HL Hearing Threshold Loss; distinct from physical dB SPL)'}
              </span>
              {pathology === 'nihl' && (
                <span className="mono" style={{ fontSize: '10px', color: '#f87171', fontWeight: 700 }}>
                  4 kHz Notch → Basal Hair Cells
                </span>
              )}
            </div>
            <svg
              viewBox={`0 0 ${agW} ${agH}`}
              role="img"
              aria-label={
                lang === 'zh'
                  ? `臨床聽力圖：顯示「${activePathology.name.zh}」在 250 至 8000 赫茲的聽力損失分貝曲線`
                  : `Clinical audiogram showing dB HL thresholds for ${activePathology.name.en}`
              }
              style={{ width: '100%', height: 'auto', display: 'block' }}
            >
              <title>{lang === 'zh' ? '臨床聽力圖與 4 kHz NIHL 切跡' : 'Clinical Audiogram & 4 kHz Notch'}</title>
              <defs>
                <linearGradient id="agAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor={activePathology.color} stopOpacity="0.06" />
                  <stop offset="100%" stopColor={activePathology.color} stopOpacity="0.34" />
                </linearGradient>
              </defs>
              {/* Normal hearing band 0..20 dB HL */}
              <rect x={padL} y={padT} width={plotW} height={agHlToY(20) - padT} fill="rgba(45, 212, 191, 0.10)" />
              <text x={agW - padR - 4} y={agHlToY(20) - 4} textAnchor="end" fill="rgba(94, 234, 212, 0.78)" fontSize="8">
                {lang === 'zh' ? '正常聽閾 ≤20 dB HL' : 'Normal ≤20 dB HL'}
              </text>

              {[0, 20, 40, 60, 80].map((hl) => (
                <g key={hl}>
                  <line x1={padL} y1={agHlToY(hl)} x2={agW - padR} y2={agHlToY(hl)} stroke="rgba(148,163,184,0.14)" />
                  <text x={padL - 5} y={agHlToY(hl) + 3} textAnchor="end" fill="#64748b" fontSize="8.5">
                    {hl}
                  </text>
                </g>
              ))}

              {AUDIOGRAM_FREQS.map((f) => (
                <g key={f}>
                  <line x1={agFreqToX(f)} y1={padT} x2={agFreqToX(f)} y2={agH - padB} stroke="rgba(148,163,184,0.12)" />
                  <text x={agFreqToX(f)} y={agH - 7} textAnchor="middle" fill="#64748b" fontSize="8.5">
                    {f >= 1000 ? `${f / 1000}k` : f}
                  </text>
                </g>
              ))}

              {/* Shaded Loss Envelope Area */}
              <polygon
                points={`${agFreqToX(AUDIOGRAM_FREQS[0]).toFixed(1)},${agHlToY(0).toFixed(1)} ${AUDIOGRAM_FREQS.map((f, i) => `${agFreqToX(f).toFixed(1)},${agHlToY(activeAudiogram[i]).toFixed(1)}`).join(' ')} ${agFreqToX(AUDIOGRAM_FREQS[AUDIOGRAM_FREQS.length - 1]).toFixed(1)},${agHlToY(0).toFixed(1)}`}
                fill="url(#agAreaGrad)"
              />

              {/* Active Pathology Threshold Polyline */}
              <polyline
                points={AUDIOGRAM_FREQS.map((f, i) => `${agFreqToX(f).toFixed(1)},${agHlToY(activeAudiogram[i]).toFixed(1)}`).join(' ')}
                fill="none"
                stroke={activePathology.color}
                strokeWidth="2.4"
              />
              {AUDIOGRAM_FREQS.map((f, i) => (
                <circle
                  key={f}
                  cx={agFreqToX(f)}
                  cy={agHlToY(activeAudiogram[i])}
                  r={f === 4000 && pathology === 'nihl' ? 5 : 3.5}
                  fill={activePathology.color}
                  stroke="#060a12"
                  strokeWidth="1.2"
                />
              ))}

              {pathology === 'nihl' && (
                <>
                  <line
                    x1={agFreqToX(4000)}
                    y1={agHlToY(20)}
                    x2={agFreqToX(4000)}
                    y2={agHlToY(58)}
                    stroke="#f87171"
                    strokeWidth="1.2"
                    strokeDasharray="3 2"
                    opacity="0.7"
                  />
                  <text x={agFreqToX(4000) - 6} y={agHlToY(58) + 15} textAnchor="middle" fill="#fca5a5" fontSize="8.8" fontWeight="700">
                    {lang === 'zh' ? '4 kHz 切跡（基底膜基部）' : '4 kHz Notch (Cochlea Base)'}
                  </text>
                </>
              )}
            </svg>
            <div
              role="note"
              style={{
                marginTop: '6px',
                padding: '6px 8px',
                borderRadius: '6px',
                fontSize: '11px',
                lineHeight: 1.45,
                color: '#cbd5e1',
                background: 'rgba(15, 23, 42, 0.78)',
                border: '1px solid rgba(148, 163, 184, 0.28)',
              }}
            >
              <strong style={{ color: '#fbbf24' }}>
                {lang === 'zh' ? '教學免責聲明：' : 'Educational Disclaimer: '}
              </strong>
              {lang === 'zh'
                ? '以上聽力圖（dB HL）與病理模擬僅供 HKDSE 物理／生物課程學習示意，絕不構成臨床聽力檢查或醫療診斷依據；如有聽力不適，請諮詢註冊醫生或聽力學家。'
                : 'This audiogram (dB HL) and pathology simulation are for HKDSE educational illustration only and do not constitute clinical audiometry or medical diagnosis.'}
            </div>
          </div>

          {/* 3-Pathway Everyday Hearing Devices Comparison Table */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(167, 139, 250, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, color: '#ddd6fe' }}>
              <Headphones size={13} color="#a78bfa" />
              <span>{lang === 'zh' ? '三條日常傳聲路徑比較（連結骨傳導）' : '3 Everyday Sound-Transmission Pathways'}</span>
            </div>
            {HEARING_DEVICE_PATHWAYS.map((item) => (
              <div
                key={item.id}
                style={{
                  fontSize: '10.6px',
                  lineHeight: 1.45,
                  padding: '5px 7px',
                  borderRadius: '5px',
                  background: 'rgba(7, 12, 22, 0.65)',
                  borderLeft: `3px solid ${item.color}`,
                }}
              >
                <div style={{ fontWeight: 700, color: item.color }}>{item.name[lang]}</div>
                <div style={{ color: '#cbd5e1' }}>{item.route[lang]}</div>
                <div style={{ color: '#94a3b8' }}>
                  {lang === 'zh' ? '傳導性失聰表現：' : 'Conductive loss: '}
                  {item.conductiveResult[lang]}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'rgba(15, 23, 42, 0.72)',
              border: '1px solid rgba(56, 189, 248, 0.22)',
            }}
          >
            <div style={{ display: 'flex', gap: '4px' }}>
              {(['all', 'physics', 'biology'] as const).map((sub) => (
                <button
                  key={sub}
                  onClick={() => setSubjectFilter(sub)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    cursor: 'pointer',
                    color: subjectFilter === sub ? '#060a12' : '#cbd5e1',
                    fontWeight: subjectFilter === sub ? 600 : 400,
                    background: subjectFilter === sub ? '#38bdf8' : 'rgba(15, 23, 42, 0.85)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                  }}
                >
                  {sub === 'all'
                    ? lang === 'zh'
                      ? '全部 (12)'
                      : 'All (12)'
                    : sub === 'physics'
                    ? 'Physics (6)'
                    : 'Biology (6)'}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono" style={{ fontSize: '11.5px', color: '#5eead4', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Award size={13} color="#fbbf24" />
                {correctCount} / {answeredCount} ({filteredQuestions.length})
              </span>
              {(Object.keys(answers).length > 0 || Object.keys(revealedQuiz).length > 0) && (
                <button
                  onClick={() => {
                    setAnswers({});
                    setRevealedQuiz({});
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    fontSize: '10.5px',
                    cursor: 'pointer',
                    color: '#cbd5e1',
                    background: 'rgba(15, 23, 42, 0.85)',
                    border: '1px solid rgba(148, 163, 184, 0.3)',
                  }}
                >
                  <RotateCcw size={10} />
                  <span>{lang === 'zh' ? '重答' : 'Retry'}</span>
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredQuestions.map((q, qi) => {
              const picked = answers[q.id];
              const isAnswered = picked !== undefined;
              const isCorrect = picked === q.answerIndex;
              const isRevealed = !teachMode || Boolean(revealedQuiz[q.id]);

              return (
                <div
                  key={q.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: 'rgba(15, 23, 42, 0.62)',
                    border: `1px solid ${
                      !isAnswered || !isRevealed
                        ? 'rgba(148, 163, 184, 0.18)'
                        : isCorrect
                        ? 'rgba(45, 212, 191, 0.55)'
                        : 'rgba(248, 113, 113, 0.55)'
                    }`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                    <span
                      className="mono"
                      style={{
                        fontSize: '9.5px',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        color: q.subject === 'physics' ? '#fbbf24' : '#5eead4',
                        background: q.subject === 'physics' ? 'rgba(251, 191, 36, 0.14)' : 'rgba(45, 212, 191, 0.14)',
                      }}
                    >
                      Q{qi + 1} · {q.subject === 'physics' ? 'HKDSE Physics' : 'HKDSE Biology'}
                    </span>
                    {isAnswered && isRevealed && (
                      <span style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', color: isCorrect ? '#2dd4bf' : '#f87171' }}>
                        {isCorrect ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                        {isCorrect ? (lang === 'zh' ? '正確' : 'Correct') : lang === 'zh' ? '再檢查' : 'Incorrect'}
                      </span>
                    )}
                  </div>

                  <p style={{ fontSize: '12px', fontWeight: 600, color: '#f8fafc', lineHeight: 1.5, marginBottom: '8px' }}>
                    {q.question[lang]}
                  </p>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {q.options.map((opt, oi) => {
                      const chosen = picked === oi;
                      const rightOpt = q.answerIndex === oi;
                      let bg = chosen ? 'rgba(56, 189, 248, 0.20)' : 'rgba(7, 12, 22, 0.72)';
                      let br = chosen ? 'rgba(56, 189, 248, 0.55)' : 'rgba(148, 163, 184, 0.18)';
                      let col = '#cbd5e1';
                      if (isAnswered && isRevealed) {
                        if (rightOpt) {
                          bg = 'rgba(13, 148, 136, 0.28)';
                          br = 'rgba(45, 212, 191, 0.65)';
                          col = '#ecfeff';
                        } else if (chosen) {
                          bg = 'rgba(127, 29, 29, 0.35)';
                          br = 'rgba(248, 113, 113, 0.65)';
                          col = '#fecaca';
                        }
                      }
                      return (
                        <button
                          key={oi}
                          aria-pressed={chosen}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                          style={{
                            textAlign: 'left',
                            padding: '6px 9px',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            lineHeight: 1.45,
                            cursor: 'pointer',
                            background: bg,
                            border: `1px solid ${br}`,
                            color: col,
                          }}
                        >
                          <span className="mono" style={{ marginRight: '6px', opacity: 0.75 }}>
                            {String.fromCharCode(65 + oi)}.
                          </span>
                          {opt[lang]}
                        </button>
                      );
                    })}
                  </div>

                  {teachMode && !isRevealed && (
                    <button
                      onClick={() => setRevealedQuiz((prev) => ({ ...prev, [q.id]: true }))}
                      style={{
                        marginTop: '7px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 9px',
                        borderRadius: '5px',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        color: '#060a12',
                        background: '#fbbf24',
                        border: 'none',
                      }}
                    >
                      <Eye size={12} />
                      <span>{lang === 'zh' ? '揭曉答案與解釋' : 'Reveal Answer'}</span>
                    </button>
                  )}

                  {isAnswered && isRevealed && (
                    <div
                      style={{
                        marginTop: '7px',
                        padding: '6px 8px',
                        borderRadius: '5px',
                        background: 'rgba(14, 116, 144, 0.16)',
                        fontSize: '11px',
                        lineHeight: 1.5,
                        color: '#bae6fd',
                      }}
                    >
                      {q.explanation[lang]}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
