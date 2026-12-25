// The score: rally scoring, win by two, and whoever wins the rally serves next.
import type { Side } from './sim.ts';

export class Match {
  score: Record<Side, number> = { you: 0, cpu: 0 };
  serving: Side = Math.random() < 0.5 ? 'you' : 'cpu';
  private turn: Record<Side, number> = { you: 0, cpu: 0 }; // partners take turns serving
  target: number;
  constructor(target: number) { this.target = target; }

  get server(): number { return this.turn[this.serving] % 2; }
  get winner(): Side | null {
    const { you, cpu } = this.score;
    return Math.max(you, cpu) >= this.target && Math.abs(you - cpu) >= 2 ? (you > cpu ? 'you' : 'cpu') : null;
  }
  /** One more point and this side wins. */
  matchPoint(s: Side): boolean {
    const o = s === 'you' ? 'cpu' : 'you';
    return !this.winner && this.score[s] >= this.target - 1 && this.score[s] > this.score[o];
  }
  point(to: Side): void {
    this.score[to]++;
    if (to !== this.serving) { this.serving = to; this.turn[to]++; }
  }
}
