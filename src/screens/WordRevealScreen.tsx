import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Lightbulb, Check } from 'lucide-react';
import { PlayerProfile, ScreenState } from '../types/game';
import {
  ROW_PITCH,
  STRIP_HALF_HEIGHT,
  STRIP_Y,
  buildColumns,
  clampDragRows,
  clampIndex,
  columnX,
  indexAfterDrag,
  initialIndexes,
  isCellSolved,
  letterY,
  matchWord,
  pickHint,
  splitAnswer,
  wordAtStrip
} from '../engine/wordReveal';
import { WORD_REVEAL_TOTAL_STAGES, getWordRevealStage } from '../data/wordRevealStages';
import { sounds } from '../utils/audio';
import { apiFetch as fetch } from '../services/supabaseClient';

/**
 * Colours of the mode in ONE place (keeps فتّشها's navy identity; swap here to restyle the whole mode).
 */
const THEME = {
  page: 'radial-gradient(circle at 50% 18%, #0b2d48 0%, #051626 55%, #020b14 100%)',
  cluePanel: '#0d3a5c',
  clueText: '#ffffff',
  clueTextDone: '#9fc3dc',
  capsuleBg: '#f2f2f2',
  capsuleText: '#2f6b4f',
  letter: '#e8d9b5', // free letter
  letterSolved: '#4ade80', // solved letter (resting at home)
  letterStrip: '#8b6f6f', // free letter sitting on the white strip
  letterSolvedStrip: '#166534', // solved letter on the white strip (dark green)
  letterHint: '#fbbf24',
  strip: '#f2f2f2'
};

const SNAP_MS = 320;

interface WordRevealScreenProps {
  user: PlayerProfile | null;
  onUpdateUser?: (user: PlayerProfile) => void;
  onNavigate: (screen: ScreenState) => void;
}

type Phase = 'loading' | 'playing' | 'complete' | 'all_done' | 'energy' | 'error';

export const WordRevealScreen: React.FC<WordRevealScreenProps> = ({ user, onUpdateUser, onNavigate }) => {
  const username = user?.username || '';
  const [stageNumber, setStageNumber] = useState<number>(() => (user?.wordRevealStage || 0) + 1);
  const stage = getWordRevealStage(stageNumber);

  const [phase, setPhase] = useState<Phase>('loading');
  const [message, setMessage] = useState('');
  const [indexes, setIndexes] = useState<number[]>([]);
  const [dragRows, setDragRows] = useState<number[]>([]);
  const [draggingCol, setDraggingCol] = useState<number | null>(null);
  const [solved, setSolved] = useState<boolean[]>([]);
  const [hinted, setHinted] = useState<Record<number, number[]>>({});
  const [pulseCol, setPulseCol] = useState<number | null>(null);
  const [rewardXp, setRewardXp] = useState(0);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const dragInfo = useRef<{ col: number; startY: number; lastY: number; lastT: number; vel: number; moved: boolean } | null>(null);
  const startedStageRef = useRef<number | null>(null);
  const timers = useRef<number[]>([]);

  const columns: string[][] = useMemo(() => (stage ? buildColumns(stage) : []), [stage]);

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
  };
  useEffect(() => () => timers.current.forEach(t => window.clearTimeout(t)), []);

  const resetStageState = useCallback((st: NonNullable<typeof stage>) => {
    const cols = buildColumns(st);
    setIndexes(initialIndexes(st, cols));
    setDragRows(cols.map(() => 0));
    setDraggingCol(null);
    setSolved(st.clues.map(() => false));
    setHinted({});
    setPulseCol(null);
    setRewardXp(0);
  }, []);

  // Start a stage: the server charges the energy (2 ⚡ per game) and checks the stage is unlocked
  useEffect(() => {
    if (!stage) {
      setPhase('all_done');
      return;
    }
    if (startedStageRef.current === stageNumber) return;
    startedStageRef.current = stageNumber;
    resetStageState(stage);
    setPhase('loading');
    (async () => {
      try {
        const res = await fetch('/api/word-reveal/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, stage: stageNumber })
        });
        const data = await res.json().catch(() => null);
        if (data?.user && onUpdateUser) onUpdateUser(data.user);
        if (res.ok && data?.success) {
          setPhase('playing');
          return;
        }
        if (data?.code === 'INSUFFICIENT_ENERGY') {
          setMessage(data.error || 'الطاقة خلصت ⚡ انتظر شوي وتتعبّى');
          setPhase('energy');
          return;
        }
        setMessage(data?.error || 'تعذر بدء المرحلة، حاول مرة ثانية');
        setPhase('error');
      } catch {
        setMessage('تعذر الاتصال بالخادم');
        setPhase('error');
      }
    })();
  }, [stage, stageNumber, username, onUpdateUser, resetStageState]);

  const unsolvedIndexes = stage ? stage.clues.map((_, i) => i).filter(i => !solved[i]) : [];
  const playing = phase === 'playing';

  // A word is accepted the moment the letters on the strip (read right → left) spell an unsolved answer
  useEffect(() => {
    if (!stage || !playing || indexes.length !== columns.length || draggingCol !== null) return;
    const word = wordAtStrip(columns, indexes);
    const m = matchWord(word, unsolvedIndexes.map(i => stage.clues[i].answer));
    if (m === -1) return;
    const clueIndex = unsolvedIndexes[m];
    const nextSolved = solved.map((v, i) => (i === clueIndex ? true : v));
    sounds.playWordFound?.();
    setSolved(nextSolved);
    if (nextSolved.every(Boolean)) {
      later(() => completeStage(), 900);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexes, draggingCol]);

  const pitchPx = () => ((areaRef.current?.clientHeight || 400) * ROW_PITCH) / 100;

  const onColumnPointerDown = (col: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!playing) return;
    (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
    dragInfo.current = { col, startY: e.clientY, lastY: e.clientY, lastT: performance.now(), vel: 0, moved: false };
    setDraggingCol(col);
  };

  const onColumnPointerMove = (col: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragInfo.current;
    if (!d || d.col !== col) return;
    const dy = e.clientY - d.startY;
    if (Math.abs(dy) > 6) d.moved = true;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.vel = ((e.clientY - d.lastY) / pitchPx()) / (dt / 1000);
    d.lastY = e.clientY;
    d.lastT = now;
    const len = columns[col].length;
    const rows = clampDragRows(indexes[col] ?? 0, dy / pitchPx(), len);
    setDragRows(r => r.map((v, i) => (i === col ? rows : v)));
  };

  const finishDrag = (col: number, e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = dragInfo.current;
    if (!d || d.col !== col) return;
    dragInfo.current = null;
    const len = columns[col].length;
    const current = indexes[col] ?? 0;
    let target = current;
    if (!cancelled) {
      if (d.moved) {
        const rows = clampDragRows(current, (e.clientY - d.startY) / pitchPx(), len);
        target = indexAfterDrag(current, rows, d.vel, len);
      } else {
        // a tap on a letter scrolls that letter onto the strip
        const rect = areaRef.current?.getBoundingClientRect();
        if (rect && rect.height > 0) {
          const yPct = ((e.clientY - rect.top) / rect.height) * 100;
          target = clampIndex(current + Math.round((yPct - STRIP_Y) / ROW_PITCH), len);
        }
      }
    }
    if (target !== current) sounds.playTap();
    setDraggingCol(null);
    setDragRows(r => r.map((v, i) => (i === col ? 0 : v)));
    setIndexes(ix => ix.map((v, i) => (i === col ? target : v)));
  };

  const completeStage = async () => {
    if (!stage) return;
    sounds.playVictory();
    setPhase('complete');
    try {
      const res = await fetch('/api/word-reveal/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, stage: stageNumber })
      });
      const data = await res.json().catch(() => null);
      if (data?.user && onUpdateUser) onUpdateUser(data.user);
      if (data?.rewarded) setRewardXp(Number(data.rewardXP) || 0);
    } catch {
      /* progress is retried implicitly: the stage stays unlocked on the server until completed */
    }
  };

  const goNext = () => {
    sounds.playTap();
    const next = stageNumber + 1;
    startedStageRef.current = null;
    setStageNumber(next);
    if (!getWordRevealStage(next)) setPhase('all_done');
  };

  const onLamp = async () => {
    if (!stage || !playing) return;
    const hint = pickHint(stage, columns, indexes, solved);
    if (!hint) return;
    try {
      const res = await fetch('/api/word-reveal/hint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username })
      });
      const data = await res.json().catch(() => null);
      if (data?.user && onUpdateUser) onUpdateUser(data.user);
      if (!res.ok || !data?.success) {
        sounds.playError();
        setMessage(data?.error || 'ما عندك تلميحات');
        later(() => setMessage(''), 2500);
        return;
      }
      sounds.playHint?.();
      // the column scrolls by itself to the right letter and the clue shows it
      setIndexes(ix => ix.map((v, i) => (i === hint.column ? hint.targetIndex : v)));
      setHinted(h => ({ ...h, [hint.clueIndex]: Array.from(new Set([...(h[hint.clueIndex] || []), hint.column])) }));
      setPulseCol(hint.column);
      later(() => setPulseCol(null), 1200);
    } catch {
      setMessage('تعذر الاتصال بالخادم');
      later(() => setMessage(''), 2500);
    }
  };

  const hints = user?.hintsRemaining ?? 0;

  // ───────────────────────── render ─────────────────────────
  return (
    <div
      data-testid="word-reveal-screen"
      className="safe-screen min-h-dvh w-full relative overflow-hidden flex flex-col select-none"
      style={{ background: THEME.page }}
      dir="rtl"
    >
      {/* top bar: back • stage number • lamp */}
      <div className="flex items-center justify-between px-5 pt-3 pb-2">
        <button
          type="button"
          aria-label="رجوع"
          data-testid="word-reveal-back"
          onClick={() => {
            sounds.playTap();
            onNavigate('HOME');
          }}
          className="w-11 h-11 flex items-center justify-center text-white/90 cursor-pointer active:scale-95"
        >
          <ArrowRight className="w-8 h-8 stroke-[3]" />
        </button>
        <div data-testid="word-reveal-stage" className="text-3xl font-black text-white/90 tracking-widest">
          - {stageNumber} -
        </div>
        <button
          type="button"
          aria-label="مساعدة"
          data-testid="word-reveal-lamp"
          onClick={onLamp}
          className="relative w-11 h-11 flex items-center justify-center cursor-pointer active:scale-95"
          style={{ color: '#f3d9a4' }}
        >
          <Lightbulb className="w-9 h-9" fill="currentColor" />
          <span className="absolute -bottom-0.5 -left-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-slate-900 text-[10px] font-black flex items-center justify-center">
            {hints}
          </span>
        </button>
      </div>

      {stage && (
        <>
          {/* clues: vertical list, checkbox beside each clue, solved answer in a white capsule */}
          <div data-testid="word-reveal-clues" className="w-full py-3 px-5 space-y-3" style={{ background: THEME.cluePanel }}>
            {stage.clues.map((c, i) => {
              const letters = splitAnswer(c.answer);
              const isSolved = Boolean(solved[i]);
              const shownCols = hinted[i] || [];
              return (
                <div key={i} className="flex items-center justify-between gap-3 min-h-[2.75rem]" data-testid={`clue-${i}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0"
                      style={{ borderColor: isSolved ? THEME.clueTextDone : '#fff' }}
                    >
                      {isSolved && <Check className="w-5 h-5" style={{ color: THEME.clueTextDone }} strokeWidth={4} />}
                    </span>
                    <span
                      className="text-lg sm:text-xl font-extrabold truncate"
                      style={{ color: isSolved ? THEME.clueTextDone : THEME.clueText }}
                    >
                      {c.clue}
                    </span>
                  </div>
                  {isSolved ? (
                    <span
                      data-testid={`answer-${i}`}
                      className="px-5 py-1.5 rounded-full text-lg font-black"
                      style={{ background: THEME.capsuleBg, color: THEME.capsuleText }}
                    >
                      {c.answer}
                    </span>
                  ) : shownCols.length > 0 ? (
                    <span
                      className="px-4 py-1 rounded-full text-base font-black tracking-widest border border-dashed"
                      style={{ color: THEME.letterHint, borderColor: THEME.letterHint }}
                    >
                      {letters.map((l, k) => (shownCols.includes(k) ? l : '•')).join(' ')}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* stage 1 tutorial hint, like the reference */}
          {stageNumber === 1 && playing && !solved.some(Boolean) && (
            <div className="w-full py-2.5 text-center font-black text-white/90 bg-white/10 text-lg" data-testid="word-reveal-tutorial">
              إكتب كلمة «{stage.clues[0].answer}»
            </div>
          )}

          {/* letters area: columns side by side, each one scrolls up/down under the finger */}
          <div ref={areaRef} data-testid="word-reveal-area" className="relative flex-1 w-full min-h-[22rem] overflow-hidden">
            <div
              data-testid="word-reveal-strip"
              className="absolute inset-x-0"
              style={{
                top: `${STRIP_Y - STRIP_HALF_HEIGHT}%`,
                height: `${STRIP_HALF_HEIGHT * 2}%`,
                background: THEME.strip,
                boxShadow: '0 2px 10px rgba(0,0,0,0.25)'
              }}
            />
            {columns.map((col, c) => {
              const idx = indexes[c] ?? 0;
              const drag = dragRows[c] ?? 0;
              const dragging = draggingCol === c;
              return (
                <div
                  key={c}
                  data-testid="word-reveal-column"
                  data-column={c}
                  onPointerDown={onColumnPointerDown(c)}
                  onPointerMove={onColumnPointerMove(c)}
                  onPointerUp={e => finishDrag(c, e)}
                  onPointerCancel={e => finishDrag(c, e, true)}
                  className="absolute top-0 bottom-0 cursor-grab"
                  style={{
                    left: `${columnX(c, columns.length)}%`,
                    width: `${Math.min(14, 86 / columns.length)}%`,
                    transform: 'translateX(-50%)',
                    touchAction: 'none',
                    zIndex: 2
                  }}
                >
                  {col.map((letter, i) => {
                    const y = letterY(i, idx, drag);
                    const atStrip = Math.abs(y - STRIP_Y) < ROW_PITCH / 2;
                    const isSolvedCell = isCellSolved(stage, solved, c, letter);
                    const color = isSolvedCell
                      ? atStrip ? THEME.letterSolvedStrip : THEME.letterSolved
                      : atStrip ? THEME.letterStrip : THEME.letter;
                    return (
                      <div
                        key={`${c}_${i}`}
                        data-testid="word-reveal-tile"
                        data-letter={letter}
                        data-letter-index={i}
                        data-column={c}
                        data-in-strip={i === idx ? '1' : '0'}
                        data-solved={isSolvedCell ? '1' : '0'}
                        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 flex items-center justify-center font-black"
                        style={{
                          top: `${y}%`,
                          color,
                          fontSize: 'clamp(2.1rem, 9vw, 2.9rem)',
                          lineHeight: 1,
                          opacity: y < -6 || y > 106 ? 0 : 1,
                          transition: dragging
                            ? 'color 0.25s ease'
                            : `top ${SNAP_MS}ms cubic-bezier(0.22, 0.85, 0.3, 1), color 0.3s ease, opacity 0.2s ease`,
                          textShadow: atStrip ? 'none' : '0 2px 6px rgba(0,0,0,0.45)',
                          animation: pulseCol === c && i === idx ? 'wr-pulse 0.6s ease-in-out 2' : undefined
                        }}
                      >
                        {letter}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </>
      )}

      {message && phase === 'playing' && (
        <div className="absolute bottom-6 inset-x-0 flex justify-center z-30 px-6">
          <div className="px-4 py-2 rounded-full bg-black/70 text-white text-sm font-bold">{message}</div>
        </div>
      )}

      {/* overlays */}
      {phase === 'loading' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/40 text-white font-black text-lg">جاري التجهيز…</div>
      )}

      {(phase === 'energy' || phase === 'error') && (
        <div data-testid="word-reveal-blocked" className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 p-6">
          <div className="max-w-sm w-full rounded-3xl border-2 border-yellow-400/60 bg-[#0b2d48] p-6 text-center shadow-2xl">
            <div className="text-5xl mb-2">{phase === 'energy' ? '⚡' : '⚠️'}</div>
            <p className="text-white font-black text-lg leading-relaxed mb-5">{message}</p>
            <button
              type="button"
              onClick={() => onNavigate('HOME')}
              className="w-full py-3 rounded-2xl bg-yellow-400 text-slate-950 font-black text-base cursor-pointer"
            >
              رجوع
            </button>
          </div>
        </div>
      )}

      {phase === 'complete' && (
        <div data-testid="word-reveal-complete" className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-6">
          <div className="max-w-sm w-full rounded-3xl border-2 border-emerald-400/60 bg-[#0b2d48] p-6 text-center shadow-2xl">
            <div className="text-5xl mb-2">🎉</div>
            <h3 className="text-2xl font-black text-white mb-1">أحسنت! خلصت المرحلة {stageNumber}</h3>
            {rewardXp > 0 && <p className="text-emerald-300 font-black mb-4">+{rewardXp} XP</p>}
            <button
              type="button"
              data-testid="word-reveal-next"
              onClick={goNext}
              className="w-full mt-2 py-3 rounded-2xl bg-emerald-400 text-slate-950 font-black text-base cursor-pointer"
            >
              المرحلة التالية
            </button>
            <button
              type="button"
              onClick={() => onNavigate('HOME')}
              className="w-full mt-2 py-2.5 rounded-2xl bg-white/10 text-white font-bold text-sm cursor-pointer"
            >
              الرئيسية
            </button>
          </div>
        </div>
      )}

      {phase === 'all_done' && (
        <div data-testid="word-reveal-all-done" className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-6">
          <div className="max-w-sm w-full rounded-3xl border-2 border-sky-400/60 bg-[#0b2d48] p-6 text-center shadow-2xl">
            <div className="text-5xl mb-2">🏆</div>
            <h3 className="text-xl font-black text-white mb-2">خلصت كل المراحل ({WORD_REVEAL_TOTAL_STAGES})</h3>
            <p className="text-sky-200 text-sm mb-4">مراحل جديدة قريباً!</p>
            <button
              type="button"
              onClick={() => onNavigate('HOME')}
              className="w-full py-3 rounded-2xl bg-sky-400 text-slate-950 font-black text-base cursor-pointer"
            >
              الرئيسية
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes wr-pulse { 0%,100%{transform:translate(-50%,-50%) scale(1)} 50%{transform:translate(-50%,-50%) scale(1.3)} }
      `}</style>
    </div>
  );
};
