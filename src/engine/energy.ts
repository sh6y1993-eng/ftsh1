/**
 * Energy bar (الطاقة): max 50, +1 every 2 minutes, every game costs 2.
 * Pure helpers shared by the server (authoritative) and the app (display only).
 */
export const ENERGY_MAX = 50;
export const ENERGY_REGEN_MS = 2 * 60 * 1000;
export const GAME_ENERGY_COST = 2;

export interface EnergyState {
  value: number;
  /** start of the current regeneration tick (ms epoch) */
  at: number;
}

export interface ResolvedEnergy extends EnergyState {
  /** ms until the next +1 (0 when full) */
  nextInMs: number;
}

export function resolveEnergy(state: Partial<EnergyState> | null | undefined, now: number = Date.now()): ResolvedEnergy {
  let value = Number(state?.value);
  let at = Number(state?.at);
  if (!Number.isFinite(value)) value = ENERGY_MAX;
  if (!Number.isFinite(at) || at > now) at = now;
  value = Math.max(0, Math.min(ENERGY_MAX, Math.floor(value)));
  if (value >= ENERGY_MAX) return { value: ENERGY_MAX, at: now, nextInMs: 0 };
  const ticks = Math.floor((now - at) / ENERGY_REGEN_MS);
  if (ticks > 0) {
    value = Math.min(ENERGY_MAX, value + ticks);
    at = value >= ENERGY_MAX ? now : at + ticks * ENERGY_REGEN_MS;
  }
  if (value >= ENERGY_MAX) return { value: ENERGY_MAX, at: now, nextInMs: 0 };
  return { value, at, nextInMs: Math.max(0, ENERGY_REGEN_MS - (now - at)) };
}

/** ms until the balance reaches `cost` (0 when already enough) */
export function msUntilEnergy(resolved: ResolvedEnergy, cost: number = GAME_ENERGY_COST): number {
  if (resolved.value >= cost) return 0;
  const missing = cost - resolved.value;
  return resolved.nextInMs + (missing - 1) * ENERGY_REGEN_MS;
}

export function formatEnergyWait(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s} ث`;
}
