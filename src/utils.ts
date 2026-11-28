import { useEffect, useState, type CSSProperties } from 'react';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
export const natCmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
export const cleanName = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
export const initial = (n: string) => (n.trim()[0] ?? '?').toUpperCase();
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function fmtSize(b: number) {
  if (!b) return '';
  return b >= 1e9 ? `${(b / 1073741824).toFixed(2)} GB` : `${(b / 1048576).toFixed(0)} MB`;
}

export function fmtTime(sec: number) {
  if (!isFinite(sec)) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + ':' + String(x).padStart(2, '0');
}

export function posterStyle(name: string): CSSProperties {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  h %= 360;
  return { background: `linear-gradient(135deg,hsl(${h} 55% 34%),hsl(${(h + 50) % 360} 60% 16%))` };
}

export function errorText(err: unknown) {
  const e = err as Error;
  return e?.name === 'QuotaExceededError' ? 'not enough storage space on this device.' : e?.message ?? String(err);
}

/* ---------- watch progress (localStorage) ---------- */
interface Pos { t: number; d: number }
export function getPos(fileId: string): Pos | null {
  try { return JSON.parse(localStorage.getItem('pos:' + fileId) ?? 'null'); } catch { return null; }
}
export const setPos = (fileId: string, t: number, d: number) => localStorage.setItem('pos:' + fileId, JSON.stringify({ t, d }));
export const clearPos = (fileId: string) => localStorage.removeItem('pos:' + fileId);
export function progressPct(fileId: string) {
  const p = getPos(fileId);
  return p && p.d ? Math.min(100, (p.t / p.d) * 100) : 0;
}
export const getLastEpisode = (seriesId: string) => Number(localStorage.getItem('last:' + seriesId) ?? -1);
export const setLastEpisode = (seriesId: string, i: number) => localStorage.setItem('last:' + seriesId, String(i));

/* ---------- player settings (localStorage) ---------- */
export const QUALITY_TIERS = [2160, 1440, 1080, 720, 480, 360, 240] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];
export type VideoQuality = 'auto' | QualityTier;
export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export function getQuality(): VideoQuality {
  try {
    const raw = localStorage.getItem('player:quality');
    if (raw === 'auto' || !raw) return 'auto';
    const n = Number(raw);
    if ((QUALITY_TIERS as readonly number[]).includes(n)) return n as QualityTier;
  } catch { /* ignore */ }
  return 'auto';
}

export function setQualityPref(q: VideoQuality) {
  try { localStorage.setItem('player:quality', String(q)); } catch { /* ignore */ }
}

export function getSpeed(): number {
  try {
    const n = Number(localStorage.getItem('player:speed'));
    if ((SPEED_OPTIONS as readonly number[]).includes(n)) return n;
  } catch { /* ignore */ }
  return 1;
}

export function setSpeedPref(s: number) {
  try { localStorage.setItem('player:speed', String(s)); } catch { /* ignore */ }
}

/** Standard resolution tier (e.g. 1080, 720) handling 16:9, cinematic 21:9, 4:3 and portrait videos. */
export function videoTier(w: number, h: number): number {
  if (!w || !h) return 0;
  return w >= h ? Math.max(h, Math.round((w * 9) / 16)) : Math.max(w, Math.round((h * 9) / 16));
}

/** Quality choices to show in the player Settings menu. */
export function qualityOptions(nativeTier: number): VideoQuality[] {
  const tiers: QualityTier[] = [1080, 720, 480, 360, 240];
  if (nativeTier >= 1300) tiers.unshift(1440);
  if (nativeTier >= 1800) tiers.unshift(2160);
  return ['auto', ...tiers];
}

/* ---------- hooks ---------- */
/** Runs an async loader and re-runs it when deps change or reload() is called. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((data) => live && setState({ data, loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
