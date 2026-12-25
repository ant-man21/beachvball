// Player settings, remembered on this device.
import type { Beach } from './art.ts';
import type { Level } from './skill.ts';

export interface Settings { level: Level; drag: 'swipe' | 'pull'; coach: 'on' | 'off'; speed: 'slow' | 'normal' | 'fast'; target: '7' | '11' | '21'; beach: Beach }
type Options = { [K in keyof Settings]: { label: string; values: [Settings[K], string][] } };
export const OPTIONS: Options = {
  level: { label: 'OPPONENT', values: [['rookie', 'ROOKIE'], ['pro', 'PRO'], ['allpro', 'ALL-PRO']] },
  drag: { label: 'DRAG', values: [['swipe', 'TOWARD IT'], ['pull', 'PULL BACK']] },
  coach: { label: 'COACH', values: [['on', 'ON'], ['off', 'OFF']] },
  speed: { label: 'SPEED', values: [['slow', 'SLOW'], ['normal', 'NORMAL'], ['fast', 'FAST']] },
  target: { label: 'PLAY TO', values: [['7', '7'], ['11', '11'], ['21', '21']] },
  beach: { label: 'BEACH', values: [['noon', 'NOON'], ['sunset', 'SUNSET'], ['night', 'NIGHT']] },
};
export const SPEED: Record<Settings['speed'], number> = { slow: 0.75, normal: 0.92, fast: 1.12 };
const KEY = 'beachvball.settings.2';
const DEFAULTS: Settings = { level: 'rookie', drag: 'swipe', coach: 'on', speed: 'normal', target: '7', beach: 'noon' };

export function loadSettings(): Settings {
  const s = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    for (const k of Object.keys(OPTIONS) as (keyof Settings)[]) {
      if (OPTIONS[k].values.some(([id]) => id === raw[k])) Object.assign(s, { [k]: raw[k] });
    }
  } catch { /* private mode, or an old save */ }
  return s;
}
export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
/** The next value of one setting, wrapping round. */
export function cycle(s: Settings, k: keyof Settings): void {
  const v = OPTIONS[k].values as [string, string][], i = v.findIndex(([id]) => id === s[k]);
  Object.assign(s, { [k]: v[(i + 1) % v.length][0] });
}
export const valueName = (s: Settings, k: keyof Settings): string => (OPTIONS[k].values as [string, string][]).find(([id]) => id === s[k])![1];

/** How many times the coach has walked you through each job (he stops after two). */
export type Lesson = 'pass' | 'set' | 'spike' | 'block';
const LESSONS = 'beachvball.lessons.2';
export function loadLessons(): Partial<Record<Lesson, number>> {
  try { return JSON.parse(localStorage.getItem(LESSONS) ?? '{}') as Partial<Record<Lesson, number>>; } catch { return {}; }
}
export function saveLessons(l: Partial<Record<Lesson, number>>): void {
  try { localStorage.setItem(LESSONS, JSON.stringify(l)); } catch { /* ignore */ }
}
