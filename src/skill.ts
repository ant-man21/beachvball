// How good a team is. The difficulty levels change the CPU's.
export interface Skill {
  speed: number; // running, m/s
  react: number; // seconds before a defender breaks on a hit
  spread: number; // scales how far off every touch can land
  pick: number; // attacks: chooses among this many of its best shots (1 = always the best)
  block: number; // seconds late the blocker is reading the set
  jumps: number; // how often the blocker goes up
  power: number; // scales how hard they hit
}
export type Level = 'rookie' | 'pro' | 'allpro';
export const LEVELS: Record<Level, Skill> = {
  rookie: { speed: 4.2, react: 0.36, spread: 1.4, pick: 20, block: 0.5, jumps: 0.55, power: 0.76 },
  pro: { speed: 5.3, react: 0.18, spread: 1, pick: 9, block: 0.25, jumps: 0.9, power: 1 },
  allpro: { speed: 5.7, react: 0.14, spread: 0.8, pick: 5, block: 0.12, jumps: 1, power: 1.06 },
};
