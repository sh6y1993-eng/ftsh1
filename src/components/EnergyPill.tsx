import React, { useEffect, useRef, useState } from 'react';
import { formatEnergyWait } from '../engine/energy';
import type { PlayerProfile } from '../types/game';

/** Live view of the energy bar: the server sends the balance + time to the next +1, the app ticks it locally. */
export function useLiveEnergy(user: PlayerProfile | null | undefined) {
  const info = user?.energy;
  const receivedAt = useRef<number>(Date.now());
  const lastInfo = useRef<unknown>(null);
  if (lastInfo.current !== info) {
    lastInfo.current = info;
    receivedAt.current = Date.now();
  }
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick(t => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const max = info?.max ?? 50;
  const regen = info?.regenMs ?? 120000;
  const base = Math.max(0, Math.min(max, info?.value ?? max));
  if (base >= max) return { value: max, max, nextInMs: 0 };
  const elapsed = Date.now() - receivedAt.current;
  const first = info?.nextInMs ?? regen;
  let value = base;
  let nextInMs = first - elapsed;
  if (elapsed >= first) {
    value = Math.min(max, base + 1 + Math.floor((elapsed - first) / regen));
    nextInMs = regen - ((elapsed - first) % regen);
  }
  if (value >= max) return { value: max, max, nextInMs: 0 };
  return { value, max, nextInMs: Math.max(0, nextInMs) };
}

interface EnergyPillProps {
  user: PlayerProfile | null | undefined;
  className?: string;
}

export const EnergyPill: React.FC<EnergyPillProps> = ({ user, className = '' }) => {
  const { value, max, nextInMs } = useLiveEnergy(user);
  const pct = Math.round((value / max) * 100);
  return (
    <div
      data-testid="energy-pill"
      className={`flex items-center gap-1.5 sm:gap-2 bg-[#072232]/95 border border-[#234e67] rounded-full px-2 py-1 shadow-md ${className}`}
      title="الطاقة: تتعبّى 1 كل دقيقتين، وكل لعبة بـ 2"
    >
      <span className="w-7 h-7 rounded-full bg-gradient-to-b from-[#ffe45c] to-[#f59e0b] border-2 border-[#fff1a8] flex items-center justify-center text-base leading-none shrink-0">⚡</span>
      <div className="flex flex-col min-w-[3.6rem]">
        <span className="font-extrabold text-[#ffd524] text-sm sm:text-base tabular-nums leading-tight">
          {value}/{max}
        </span>
        <div className="h-1.5 w-full rounded-full bg-slate-700/80 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-l from-amber-300 to-yellow-400 transition-all" style={{ width: `${pct}%` }} />
        </div>
        {value < max && (
          <span className="text-[9px] text-sky-200 tabular-nums leading-tight mt-0.5">+1 بعد {formatEnergyWait(nextInMs)}</span>
        )}
      </div>
    </div>
  );
};
