import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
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

/** Artwork of the mode (public/assets/word-reveal, cut from the supplied design sheet) */
const ART = {
  bg: '/assets/word-reveal/bg.webp',
  board: '/assets/word-reveal/board.webp',
  back: '/assets/word-reveal/back.webp',
  settings: '/assets/word-reveal/settings.webp',
  hint: '/assets/word-reveal/hint.webp'
};

/** Colours of the mode in ONE place */
const THEME = {
  base: '#02223e', // water colour that continues the artwork on tall screens
  ink: '#0b1f3a', // text on the parchment board
  lime: '#a3e635',
  limeDark: '#4d7c0f',
  tileText: '#ffffff',
  tileTextOnLime: '#0b2236',
  cyan: '#22d3ee'
};

/** blue glass tile / lime tile / used (solved) tile, drawn in CSS like the design sheet */
const TILE_STYLE = {
  free: {
    background: 'linear-gradient(180deg, #0f4a7d 0%, #0a3159 55%, #072543 100%)',
    border: '2.5px solid #29b6f6',
    boxShadow: '0 0 12px rgba(41,182,246,0.45), inset 0 2px 0 rgba(255,255,255,0.28), inset 0 -4px 6px rgba(0,0,0,0.35)'
  },
  strip: {
    background: 'linear-gradient(180deg, #d4fb6a 0%, #a3e635 50%, #7cc417 100%)',
    border: '2.5px solid #ecfccb',
    boxShadow: '0 3px 0 #4d7c0f, 0 0 14px rgba(163,230,53,0.55), inset 0 2px 0 rgba(255,255,255,0.6)'
  },
  used: {
    background: 'linear-gradient(180deg, #14532d 0%, #0f3d22 60%, #0a2c18 100%)',
    border: '2.5px solid #4ade80',
    boxShadow: '0 0 10px rgba(74,222,128,0.4), inset 0 2px 0 rgba(255,255,255,0.2)'
  },
  usedStrip: {
    background: 'linear-gradient(180deg, #86efac 0%, #4ade80 55%, #22c55e 100%)',
    border: '2.5px solid #dcfce7',
    boxShadow: '0 3px 0 #166534, 0 0 14px rgba(74,222,128,0.6), inset 0 2px 0 rgba(255,255,255,0.6)'
  }
} as const;

/** rows of the parchment board (centre of each row, % of the board height) */
const BOARD_ROWS_Y = [34.0, 50.4, 66.7, 83.0];

const SNAP_MS = 320;

interface WordRevealScreenProps {
  user: PlayerProfile | null;
  onUpdateUser?: (user: PlayerProfile) => void;
  onNavigate: (screen: ScreenState) => void;
}

type Phase = 'loading' | 'playing' | 'complete' | 'all_done' | 'energy' | 'error';

export const WordRevealScreen: React.FC<WordRevealScreenProps> = ({ user, onUpdateUser, onNavigate }) => {
  const username = user?.username || '';
  // the mode only exists for accounts that redeemed its code
  const locked = !user || !user.unlockedOnlineModes?.includes('WORD_REVEAL');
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
    if (locked) return;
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
  const colCount = columns.length || 3;
  const colWidth = Math.min(14, 86 / colCount);
  const stripWidth = Math.min(94, colCount * colWidth + 22);

  useEffect(() => {
    if (locked) onNavigate('HOME');
  }, [locked, onNavigate]);
  if (locked) return null;

  return (
    <div
      data-testid="word-reveal-screen"
      className="safe-screen fixed inset-0 w-full h-dvh overflow-hidden flex flex-col select-none"
      style={{ background: THEME.base, minHeight: 0, height: '100dvh', overscrollBehavior: 'none', touchAction: 'none' }}
      dir="rtl"
    >
      {/* artwork: sky + city is anchored to the top, water + coffee set to the bottom, the water colour fills the gap on tall screens */}
      <div
        aria-hidden
        className="absolute top-0 inset-x-0 pointer-events-none"
        style={{
          aspectRatio: '1080 / 760',
          backgroundImage: `url(${ART.bg})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: '100% auto',
          backgroundPosition: 'top center',
          WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 78%, transparent 100%)',
          maskImage: 'linear-gradient(to bottom, #000 0%, #000 78%, transparent 100%)'
        }}
      />
      <div
        aria-hidden
        className="absolute bottom-0 inset-x-0 pointer-events-none"
        style={{
          aspectRatio: '1080 / 640',
          backgroundImage: `url(${ART.bg})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: '100% auto',
          backgroundPosition: 'bottom center',
          WebkitMaskImage: 'linear-gradient(to top, #000 0%, #000 75%, transparent 100%)',
          maskImage: 'linear-gradient(to top, #000 0%, #000 75%, transparent 100%)'
        }}
      />

      {/* top bar: back • lamp • stage • settings */}
      <div dir="ltr" className="relative z-10 flex items-center justify-between px-3 pt-2 pb-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="رجوع"
            data-testid="word-reveal-back"
            onClick={() => {
              sounds.playTap();
              onNavigate('HOME');
            }}
            className="cursor-pointer active:scale-95 transition-transform"
            style={{ width: 'clamp(44px, 12vw, 58px)' }}
          >
            <img src={ART.back} alt="" draggable={false} className="w-full h-auto" />
          </button>
          <button
            type="button"
            aria-label="مساعدة"
            data-testid="word-reveal-lamp"
            onClick={onLamp}
            className="relative cursor-pointer active:scale-95 transition-transform"
            style={{ width: 'clamp(38px, 10.5vw, 50px)' }}
          >
            <img src={ART.hint} alt="" draggable={false} className="w-full h-auto" />
            <span
              data-testid="word-reveal-hint-count"
              className="absolute font-black leading-none text-[#0b1f3a]"
              style={{ left: '27.9%', top: '68.3%', transform: 'translate(-50%, -50%)', fontSize: 'clamp(11px, 3.2vw, 15px)' }}
            >
              {hints}
            </span>
          </button>
        </div>

        <div
          data-testid="word-reveal-stage"
          className="px-6 py-1.5 rounded-full flex items-center gap-2 font-black"
          style={{
            background: 'linear-gradient(180deg, #0f4a7d 0%, #072543 100%)',
            border: '3px solid #29b6f6',
            boxShadow: '0 0 14px rgba(41,182,246,0.5), inset 0 2px 0 rgba(255,255,255,0.25)',
            fontSize: 'clamp(1.05rem, 4.8vw, 1.5rem)'
          }}
        >
          <span className="text-white">المرحلة</span>
          <span style={{ color: THEME.lime }}>{stageNumber}</span>
        </div>

        <button
          type="button"
          aria-label="الإعدادات"
          data-testid="word-reveal-settings"
          onClick={() => {
            sounds.playTap();
            onNavigate('SETTINGS');
          }}
          className="cursor-pointer active:scale-95 transition-transform"
          style={{ width: 'clamp(44px, 12vw, 58px)' }}
        >
          <img src={ART.settings} alt="" draggable={false} className="w-full h-auto" />
        </button>
      </div>

      {stage && (
        <>
          {/* clues: parchment board with a check box beside every clue */}
          <div className="relative z-10 flex justify-center px-3 mt-5">
            <div
              data-testid="word-reveal-clues"
              className="relative w-full"
              style={{
                maxWidth: 'min(94vw, 560px)',
                aspectRatio: '1374 / 918',
                backgroundImage: `url(${ART.board})`,
                backgroundSize: '100% 100%'
              }}
            >
              {stage.clues.map((c, i) => {
                const letters = splitAnswer(c.answer);
                const isSolved = Boolean(solved[i]);
                const shownCols = hinted[i] || [];
                return (
                  <div
                    key={i}
                    data-testid={`clue-${i}`}
                    className="absolute flex items-center"
                    style={{ top: `${BOARD_ROWS_Y[i] ?? 75}%`, transform: 'translateY(-50%)', right: '23%', left: '8%', justifyContent: 'space-between' }}
                  >
                    <span
                      className="font-black truncate"
                      style={{ color: THEME.ink, opacity: isSolved ? 0.55 : 1, fontSize: 'clamp(14px, 4.6vw, 25px)', textDecoration: isSolved ? 'line-through' : 'none' }}
                    >
                      {c.clue}
                    </span>
                    {isSolved ? (
                      <span
                        data-testid={`answer-${i}`}
                        className="px-4 rounded-full font-black shrink-0 mr-2"
                        style={{
                          background: 'linear-gradient(180deg, #d4fb6a 0%, #8ed11c 100%)',
                          color: THEME.tileTextOnLime,
                          border: '2px solid #ecfccb',
                          fontSize: 'clamp(14px, 4.3vw, 22px)'
                        }}
                      >
                        {c.answer}
                      </span>
                    ) : shownCols.length > 0 ? (
                      <span
                        className="px-3 rounded-full font-black tracking-widest border border-dashed shrink-0 mr-2"
                        style={{ color: '#92400e', borderColor: '#92400e', fontSize: 'clamp(12px, 3.8vw, 18px)' }}
                      >
                        {letters.map((l, k) => (shownCols.includes(k) ? l : '•')).join(' ')}
                      </span>
                    ) : null}
                  </div>
                );
              })}
              {/* check boxes */}
              {stage.clues.map((_, i) => (
                <span
                  key={`cb${i}`}
                  className="absolute flex items-center justify-center rounded-lg"
                  style={{
                    top: `${BOARD_ROWS_Y[i] ?? 75}%`,
                    right: '12.4%',
                    width: '8.7%',
                    aspectRatio: '1 / 1',
                    transform: 'translateY(-50%)',
                    border: `3px solid ${THEME.ink}`,
                    background: solved[i] ? THEME.ink : 'transparent'
                  }}
                >
                  {solved[i] && <Check className="w-4/5 h-4/5 text-white" strokeWidth={4} />}
                </span>
              ))}
            </div>
          </div>

          {/* stage 1 tutorial hint */}
          {stageNumber === 1 && playing && !solved.some(Boolean) && (
            <div
              className="relative z-10 mx-auto mt-2 px-5 py-1.5 rounded-full text-center font-black text-lg"
              data-testid="word-reveal-tutorial"
              style={{ background: 'rgba(2,32,62,0.85)', border: '2px solid #29b6f6', color: '#fde68a' }}
            >
              إكتب كلمة «{stage.clues[0].answer}»
            </div>
          )}

          {/* letters area: columns side by side, each one scrolls up/down under the finger */}
          <div ref={areaRef} data-testid="word-reveal-area" className="relative z-10 flex-1 w-full min-h-0 overflow-hidden mt-1">
            {/* soft round plate behind the letters */}
            <div
              aria-hidden
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
              style={{
                width: 'min(92%, 520px)',
                aspectRatio: '1 / 1',
                background: 'radial-gradient(circle, rgba(3,36,66,0.78) 0%, rgba(3,30,58,0.6) 70%, rgba(3,30,58,0.0) 72%)',
                border: '2px solid rgba(34,211,238,0.28)',
                boxShadow: '0 0 30px rgba(34,211,238,0.15)'
              }}
            />
            {/* glowing capsule = the strip */}
            <div
              data-testid="word-reveal-strip"
              className="absolute left-1/2 -translate-x-1/2 rounded-full"
              style={{
                top: `${STRIP_Y - STRIP_HALF_HEIGHT - 0.6}%`,
                height: `${STRIP_HALF_HEIGHT * 2 + 1.2}%`,
                width: `${stripWidth}%`,
                background: 'linear-gradient(180deg, rgba(4,42,76,0.95), rgba(2,26,48,0.95))',
                border: '3px solid #67e8f9',
                boxShadow: '0 0 18px rgba(34,211,238,0.8), 0 0 40px rgba(34,211,238,0.35), inset 0 0 14px rgba(34,211,238,0.4)'
              }}
            />
            {/* little spark marks at both ends of the capsule */}
            {[-1, 1].map(side => (
              <div
                key={side}
                aria-hidden
                className="absolute pointer-events-none"
                style={{ top: `${STRIP_Y}%`, left: `${50 + side * (stripWidth / 2 + 2.5)}%`, transform: 'translate(-50%, -50%)' }}
              >
                {[-26, 0, 26].map(deg => (
                  <span
                    key={deg}
                    className="absolute block rounded-full"
                    style={{ width: 16, height: 4, background: THEME.lime, boxShadow: `0 0 8px ${THEME.lime}`, transform: `translate(-50%, -50%) rotate(${side * deg}deg) translateX(${side * 10}px)` }}
                  />
                ))}
              </div>
            ))}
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
                    left: `${columnX(c, colCount)}%`,
                    width: `${colWidth}%`,
                    transform: 'translateX(-50%)',
                    touchAction: 'none',
                    zIndex: 2
                  }}
                >
                  {col.map((letter, i) => {
                    const y = letterY(i, idx, drag);
                    const atStrip = Math.abs(y - STRIP_Y) < ROW_PITCH / 2;
                    const isSolvedCell = isCellSolved(stage, solved, c, letter);
                    const look = isSolvedCell ? (atStrip ? TILE_STYLE.usedStrip : TILE_STYLE.used) : atStrip ? TILE_STYLE.strip : TILE_STYLE.free;
                    return (
                      <div
                        key={`${c}_${i}`}
                        data-testid="word-reveal-tile"
                        data-letter={letter}
                        data-letter-index={i}
                        data-column={c}
                        data-in-strip={i === idx ? '1' : '0'}
                        data-solved={isSolvedCell ? '1' : '0'}
                        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center font-black rounded-2xl"
                        style={{
                          top: `${y}%`,
                          width: '94%',
                          height: `${ROW_PITCH - 1.8}%`,
                          color: atStrip && !isSolvedCell ? THEME.tileTextOnLime : atStrip ? '#052e16' : THEME.tileText,
                          fontSize: 'clamp(1.7rem, 8vw, 2.5rem)',
                          lineHeight: 1,
                          opacity: y < -6 || y > 106 ? 0 : 1,
                          transition: dragging
                            ? 'background 0.25s ease, color 0.25s ease'
                            : `top ${SNAP_MS}ms cubic-bezier(0.22, 0.85, 0.3, 1), background 0.3s ease, color 0.3s ease, opacity 0.2s ease`,
                          zIndex: atStrip ? 3 : 2,
                          ...look,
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

      {message && playing && (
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
        @keyframes wr-pulse { 0%,100%{transform:scale(1)} 50%{transform:scale(1.22)} }
      `}</style>
    </div>
  );
};
