// Player settings, remembered on this device.
import type { Beach } from './scene.ts';
import type { Level } from './sim.ts';

export interface Settings { level: Level; target: '7' | '11' | '15'; speed: 'slow' | 'normal' | 'fast'; beach: Beach; rings: 'easy' | 'on' | 'off'; sound: 'on' | 'off' }
type Options = { [K in keyof Settings]: { label: string; values: [Settings[K], string][] } };
export const OPTIONS: Options = {
  level: { label: 'OPPONENT', values: [['rookie', 'ROOKIE'], ['pro', 'PRO'], ['allpro', 'ALL-PRO']] },
  target: { label: 'PLAY TO', values: [['7', '7'], ['11', '11'], ['15', '15']] },
  speed: { label: 'SPEED', values: [['slow', 'SLOW'], ['normal', 'NORMAL'], ['fast', 'FAST']] },
  beach: { label: 'BEACH', values: [['noon', 'NOON'], ['sunset', 'SUNSET'], ['night', 'NIGHT']] },
  rings: { label: 'TIMING RINGS', values: [['easy', 'ROOKIE ONLY'], ['on', 'ALWAYS'], ['off', 'NEVER']] },
  sound: { label: 'SOUND', values: [['on', 'ON'], ['off', 'OFF']] },
};
export const SPEED: Record<Settings['speed'], number> = { slow: 0.78, normal: 0.95, fast: 1.12 };
const KEY = 'beachvball.settings.3', SEEN = 'beachvball.seen.5';
const DEFAULTS: Settings = { level: 'rookie', target: '7', speed: 'normal', beach: 'noon', rings: 'easy', sound: 'on' };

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

/** How often you've done each thing: its hint goes away once you've got it. */
export type Move = 'serve' | 'call' | 'soft' | 'pass' | 'set' | 'jump' | 'spike' | 'slide' | 'block';
export type Seen = Partial<Record<Move, number>>;
export function loadSeen(): Seen { try { return JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Seen; } catch { return {}; } }
export function saveSeen(s: Seen): void { try { localStorage.setItem(SEEN, JSON.stringify(s)); } catch { /* ignore */ } }
