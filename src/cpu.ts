// What the computer decides: where to serve, set and hit.
import { COURT, M, NET, NET_TOP } from './config.ts';
import { type Athlete, type Attack, type Lane, LANES, type Sim, back, offNet, other } from './sim.ts';
import { type Vec, dist, rand } from './util.ts';

export function chooseServe(sim: Sim): Vec {
  const s = other(sim.serving), [a, b] = sim.team(s);
  // at the seam between them, or the open side
  const x = Math.random() < 0.4 ? (a.x + b.x) / 2 + rand(-10, 10) : rand(COURT.l + 16, COURT.r - 16);
  return { x, y: offNet(s, rand(56, 90)) };
}

/** Away from the blocker if it's paying attention, otherwise anywhere. */
export function chooseSet(sim: Sim, p: Athlete): Lane {
  const b = sim.team(other(p.side)).find((q) => q.role === 'block')!, lanes: Lane[] = [0, 1, 2];
  if (Math.random() < sim.skill[p.side].smart) return lanes.sort((i, j) => Math.abs(LANES[j] - b.x) - Math.abs(LANES[i] - b.x))[0];
  return lanes[Math.floor(Math.random() * 3)];
}

export interface AttackChoice { to: Vec; kind: 'hard' | 'over' }

/** Tries shots all over the far court and picks one the defender has a long way to go for. */
export function chooseAttack(sim: Sim, a: Attack): AttackChoice {
  const side = a.hitter.side, far = other(side), me = sim.skill[side], they = sim.skill[far];
  const digger = sim.team(far).find((p) => p.role === 'dig')!, options: (AttackChoice & { score: number })[] = [];
  for (const d of [34, 50, 66, 82, 94]) for (const x of [48, 62, 76, 90, 104, 118, 132]) {
    const to = { x: x + rand(-4, 4), y: NET + back(far) * (d + rand(-5, 5)) };
    const block = sim.blockerOn(side), hard = !sim.intoBlock(a.spot, to, block);
    const { T } = sim.shot(a.spot, to, hard ? 15 : 9, NET_TOP + 0.15, hard ? null : block!.y);
    const edge = Math.min(to.x - COURT.l, COURT.r - to.x, to.y - COURT.t, COURT.b - to.y); // too near a line is a risk
    options.push({ to, kind: hard ? 'hard' : 'over', score: dist(digger, to) - they.speed * M * Math.max(0, T - they.react) - Math.max(0, 14 - edge) * 2.5 });
  }
  options.sort((p, q) => q.score - p.score);
  return options[Math.floor(Math.random() * me.pick)];
}
