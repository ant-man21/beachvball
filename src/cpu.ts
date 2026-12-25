// What the computer decides: where to serve, set and hit.
import { COURT, M, MID, NET, NET_TOP } from './config.ts';
import { type Aim, type Athlete, type Attack, type Sim, back, offNet, other } from './sim.ts';
import { type Vec, clamp, dist, rand } from './util.ts';

export function chooseServe(sim: Sim): Vec {
  const s = other(sim.serving), [a, b] = sim.team(s);
  // at the seam between them, or the open side
  const x = Math.random() < 0.4 ? (a.x + b.x) / 2 + rand(-10, 10) : rand(COURT.l + 16, COURT.r - 16);
  return { x, y: offNet(s, rand(56, 90)) };
}

export function chooseSet(sim: Sim, p: Athlete): Aim {
  const hitter = sim.mate(p), wide = hitter.x < MID ? 50 : 130;
  return { x: Math.random() < 0.75 ? wide + rand(-6, 8) : clamp(hitter.x, 60, 120) + rand(-8, 8), y: offNet(p.side, 13), lift: rand(0.35, 0.85) };
}

export interface AttackChoice { to: Vec; kind: 'hard' | 'over'; /** where he's looking: usually, not always, where it goes */ look: Vec }

/** Tries shots all over the far court and picks one the defender has furthest to go for. */
export function chooseAttack(sim: Sim, a: Attack): AttackChoice {
  const side = a.hitter.side, far = other(side), me = sim.skill[side], they = sim.skill[far];
  const digger = sim.team(far).find((p) => p.role === 'dig')!, options: { to: Vec; score: number; kind: 'hard' | 'over' }[] = [];
  for (const d of [30, 48, 66, 84, 98]) for (const x of [44, 58, 74, 90, 106, 122, 136]) {
    const to = { x: x + rand(-4, 4), y: NET + back(far) * (d + rand(-5, 5)) };
    const block = sim.blockerOn(side), hard = !sim.intoBlock(a.spot, to, block);
    const { T } = sim.shot(a.spot, to, hard ? 16.5 : 9, NET_TOP + 0.15, hard ? null : block!.y);
    const edge = Math.min(to.x - COURT.l, COURT.r - to.x, to.y - COURT.t, COURT.b - to.y); // too near a line is a risk
    const clip = hard && sim.intoBlock(a.spot, to, block, 4) ? 9 : 0;
    options.push({ to, kind: hard ? 'hard' : 'over', score: dist(digger, to) - they.speed * M * Math.max(0, T - they.react) - Math.max(0, 11 - edge) * 2.5 - clip });
  }
  options.sort((p, q) => q.score - p.score);
  const { to, kind } = options[Math.floor(Math.random() * me.pick)];
  const look = Math.random() < 0.8 ? to : { x: MID + (MID - to.x), y: to.y };
  return { to, kind, look };
}
