import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Lightbulb, Check } from 'lucide-react';
import { PlayerProfile, ScreenState } from '../types/game';
import {
  LetterTile,
  MAX_STRIP_SLOTS,
  STRIP_HALF_HEIGHT,
  STRIP_Y,
  evaluateSelection,
  layoutLetterTiles,
  pickHint,
  splitAnswer,
  tilePosition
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
  letterPicked: '#166534', // picked letter inside the white strip (dark green)
  letterHint: '#fbbf24',
  strip: '#f2f2f2'
};

const FLY_MS = 450;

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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [solved, setSolved] = useState<boolean[]>([]);
  const [solvedTileIds, setSolvedTileIds] = useState<string[]>([]);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [hintTileId, setHintTileId] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [locked, setLocked] = useState(false);
  const [rewardXp, setRewardXp] = useState(0);
  const startedStageRef = useRef<number | null>(null);
  const timers = useRef<number[]>([]);

  const tiles: LetterTile[] = useMemo(() => (stage ? layoutLetterTiles(stage) : []), [stage]);

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
  };
  useEffect(() => () => timers.current.forEach(t => window.clearTimeout(t)), []);

  const resetStageState = useCallback((s: NonNullable<typeof stage>) => {
    setSelectedIds([]);
    setSolved(s.clues.map(() => false));
    setSolvedTileIds([]);
    setRevealed(s.clues.map(() => 0));
    setHintTileId(null);
    setShake(false);
    setLocked(false);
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

  const tileById = useMemo(() => new Map(tiles.map(t => [t.id, t])), [tiles]);

  const unsolvedIndexes = stage ? stage.clues.map((_, i) => i).filter(i => !solved[i]) : [];

  const onTileTap = (tile: LetterTile) => {
    if (!stage || phase !== 'playing' || locked) return;
    if (solvedTileIds.includes(tile.id)) return;

    // tapping a picked letter sends it back home
    if (selectedIds.includes(tile.id)) {
      sounds.playTap();
      setSelectedIds(ids => ids.filter(id => id !== tile.id));
      return;
    }
    if (selectedIds.length >= MAX_STRIP_SLOTS) return;

    sounds.playTap();
    const next = [...selectedIds, tile.id];
    setSelectedIds(next);
    if (hintTileId === tile.id) setHintTileId(null);

    const chars = next.map(id => tileById.get(id)?.char || '');
    const result = evaluateSelection(chars, unsolvedIndexes.map(i => stage.clues[i].answer));

    if (result.status === 'match') {
      const clueIndex = unsolvedIndexes[result.clueIndex];
      setLocked(true);
      const nextSolved = solved.map((v, i) => (i === clueIndex ? true : v));
      later(() => {
        sounds.playWordFound?.();
        setSolved(nextSolved);
        setSolvedTileIds(prev => [...prev, ...next]);
        // letters rest in the strip (green) for a moment, then settle home in solved-green
        later(() => {
          setSelectedIds([]);
          if (nextSolved.every(Boolean)) {
            later(() => completeStage(), FLY_MS + 150);
          } else {
            setLocked(false);
          }
        }, 650);
      }, FLY_MS);
    } else if (result.status === 'wrong') {
      setLocked(true);
      later(() => {
        sounds.playError();
        setShake(true);
        later(() => {
          setShake(false);
          setSelectedIds([]); // letters glide back to their original places
          later(() => setLocked(false), FLY_MS);
        }, 450);
      }, FLY_MS);
    }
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
    if (!stage || phase !== 'playing' || locked) return;
    const hint = pickHint(stage, solved, revealed, tiles, [...solvedTileIds, ...selectedIds]);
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
      setRevealed(r => r.map((v, i) => (i === hint.clueIndex ? Math.max(v, hint.letterIndex + 1) : v)));
      setHintTileId(hint.tileId);
      later(() => setHintTileId(null), 4000);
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
              const shown = revealed[i] || 0;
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
                  ) : shown > 0 ? (
                    <span
                      className="px-4 py-1 rounded-full text-base font-black tracking-widest border border-dashed"
                      style={{ color: THEME.letterHint, borderColor: THEME.letterHint }}
                    >
                      {letters.map((l, k) => (k < shown ? l : '•')).join(' ')}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* stage 1 tutorial hint, like the reference */}
          {stageNumber === 1 && phase === 'playing' && !solved.some(Boolean) && (
            <div className="w-full py-2.5 text-center font-black text-white/90 bg-white/10 text-lg" data-testid="word-reveal-tutorial">
              إكتب كلمة «{stage.clues[0].answer}»
            </div>
          )}

          {/* letters area */}
          <div data-testid="word-reveal-area" className="relative flex-1 w-full min-h-[22rem]">
            {/* the white strip, full width, in the middle of the area */}
            <div
              data-testid="word-reveal-strip"
              className={`absolute inset-x-0 ${shake ? 'wr-shake' : ''}`}
              style={{
                top: `${STRIP_Y - STRIP_HALF_HEIGHT}%`,
                height: `${STRIP_HALF_HEIGHT * 2}%`,
                background: THEME.strip,
                boxShadow: '0 2px 10px rgba(0,0,0,0.25)'
              }}
            />
            {tiles.map(tile => {
              const pos = tilePosition(tile, selectedIds);
              const isSolvedTile = solvedTileIds.includes(tile.id);
              const color = pos.inStrip ? THEME.letterPicked : isSolvedTile ? THEME.letterSolved : tile.id === hintTileId ? THEME.letterHint : THEME.letter;
              return (
                <button
                  key={tile.id}
                  type="button"
                  data-testid="word-reveal-tile"
                  data-letter={tile.char}
                  data-in-strip={pos.inStrip ? '1' : '0'}
                  data-solved={isSolvedTile ? '1' : '0'}
                  onClick={() => onTileTap(tile)}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 flex items-center justify-center font-black cursor-pointer bg-transparent border-0 p-0"
                  style={{
                    left: `${pos.x}%`,
                    top: `${pos.y}%`,
                    color,
                    fontSize: 'clamp(2.1rem, 9vw, 2.9rem)',
                    lineHeight: 1,
                    zIndex: pos.inStrip ? 3 : 2,
                    transition: `left ${FLY_MS}ms cubic-bezier(0.22, 0.85, 0.3, 1), top ${FLY_MS}ms cubic-bezier(0.22, 0.85, 0.3, 1), color 0.3s ease, transform 0.3s ease`,
                    textShadow: pos.inStrip ? 'none' : '0 2px 6px rgba(0,0,0,0.45)',
                    animation: tile.id === hintTileId ? 'wr-pulse 0.9s ease-in-out infinite' : undefined
                  }}
                >
                  {tile.char}
                </button>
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
        @keyframes wr-shake { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-10px)} 40%{transform:translateX(10px)} 60%{transform:translateX(-7px)} 80%{transform:translateX(7px)} }
        .wr-shake { animation: wr-shake 0.45s ease-in-out; background: #fecaca !important; }
        @keyframes wr-pulse { 0%,100%{transform:translate(-50%,-50%) scale(1)} 50%{transform:translate(-50%,-50%) scale(1.25)} }
      `}</style>
    </div>
  );
};
