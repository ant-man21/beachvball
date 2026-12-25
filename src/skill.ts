// How good a team is. The difficulty levels change the CPU's.
export interface Skill {
  speed: number; // running, m/s
  react: number; // seconds before a defender breaks on a hit
  spread: number; // scales how far off every touch can land
  pick: number; // attacks: chooses among this many of its best shots (1 = always the best)
  power: number; // scales how hard they hit
  reads: number; // defense: how far the defender moves toward an aim he's been shown (0..1)
  sees: number; // attacks: how often he notices your block moving in front of his shot, and changes it
  fakes: number; // attacks: how often the hitter changes his mind at the last moment
  smart: number; // sets: how often it goes away from the blocker
  block: number; // seconds late the blocker is reading the set
  jumps: number; // how often the blocker goes up
}
export type Level = 'rookie' | 'pro' | 'allpro';
export const LEVELS: Record<Level, Skill> = {
  rookie: { speed: 4.7, react: 0.21, spread: 1.15, pick: 14, power: 0.9, reads: 0.42, sees: 0.45, fakes: 0, smart: 0.2, block: 0.4, jumps: 0.75 },
  pro: { speed: 5.5, react: 0.15, spread: 0.95, pick: 9, power: 1.04, reads: 0.36, sees: 0.65, fakes: 0.15, smart: 0.6, block: 0.22, jumps: 0.95 },
  allpro: { speed: 5.8, react: 0.13, spread: 0.8, pick: 6, power: 1.1, reads: 0.4, sees: 0.85, fakes: 0.3, smart: 0.9, block: 0.15, jumps: 1 },
};
/** Your own team: the same whoever you play. */
export const YOU: Skill = { ...LEVELS.pro, speed: 5.2, react: 0.18, spread: 1, power: 1 };
