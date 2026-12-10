import React from 'react';

export interface MysteryClue {
  index: number;
  total: number;
  text: string;
  token?: string;
}

interface MysteryCluePanelProps {
  clue: MysteryClue | null;
  /** Letters in the current answer (only shown after the "letter count" hint was used). */
  answerLength?: number | null;
  /** The answer just found + its short explanation, shown briefly before the next clue. */
  lastFound?: { word: string; explanation?: string } | null;
  allDone?: boolean;
}

/** The big clue card of the «المجهول» mode: one clue at a time, never the answer. */
export const MysteryCluePanel: React.FC<MysteryCluePanelProps> = ({ clue, answerLength, lastFound, allDone }) => {
  const total = clue?.total ?? 0;
  const current = clue?.index ?? 0;

  return (
    <div
      data-testid="mystery-clue-panel"
      className="w-full rounded-3xl p-3.5 sm:p-5 text-right"
      style={{
        background: 'linear-gradient(180deg, rgba(8, 47, 73, 0.95) 0%, rgba(3, 20, 34, 0.98) 100%)',
        border: '1.5px solid rgba(34, 211, 238, 0.55)',
        boxShadow: '0 0 22px rgba(34, 211, 238, 0.18), inset 0 1px 0 rgba(255,255,255,0.08)'
      }}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="px-2.5 py-1 rounded-full bg-lime-400/15 border border-lime-300/50 text-lime-300 text-[11px] font-black">
          🧩 {allDone ? 'اكتملت الألغاز' : `اللغز ${current + 1} من ${total}`}
        </span>
        <div className="flex items-center gap-1" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={`h-2 rounded-full transition-all ${
                i < current || allDone ? 'w-5 bg-lime-400' : i === current ? 'w-5 bg-cyan-300 animate-pulse' : 'w-2 bg-slate-600'
              }`}
            />
          ))}
        </div>
      </div>

      {lastFound && (
        <div
          data-testid="mystery-last-found"
          className="mb-2 px-3 py-2 rounded-2xl bg-lime-400/15 border border-lime-300/60 text-lime-200 text-xs sm:text-sm font-black"
        >
          ✅ الإجابة: {lastFound.word}
          {lastFound.explanation ? <span className="block text-[11px] font-bold text-lime-100/80 mt-0.5">{lastFound.explanation}</span> : null}
        </div>
      )}

      {clue && !allDone && (
        <p
          data-testid="mystery-clue-text"
          className="text-base sm:text-xl font-black text-white leading-relaxed"
        >
          {clue.text}
        </p>
      )}

      {typeof answerLength === 'number' && answerLength > 0 && !allDone && (
        <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-400/15 border border-cyan-300/50 text-cyan-200 text-[11px] font-black">
          <span>عدد حروف الإجابة:</span>
          <span className="tabular-nums">{answerLength}</span>
        </div>
      )}
    </div>
  );
};
