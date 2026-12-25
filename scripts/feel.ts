// Plays rallies with a simulated thumb (press, drag, let go) and checks that timing and
// aim decide points. Every line changes one habit of the same average player.
//   node scripts/feel.ts 400            all levels      LEVEL=pro for one
import { LEVELS, type Level, type Side, Sim, JUMP_UP } from '../src/sim.ts';

interface Thumb { off: number; aim: 'open' | 'same' | 'none' | 'random'; block: boolean; roll: boolean; dig?: number }
const AVERAGE: Thumb = { off: 0.085, aim: 'random', block: true, roll: false };
const THUMBS: Record<string, Thumb | null> = {
  'never touches it': null,
  average: AVERAGE,
  'great timing': { ...AVERAGE, off: 0.025 },
  'poor timing': { ...AVERAGE, off: 0.15 },
  'aims at open sand': { ...AVERAGE, aim: 'open' },
  'always the same spot': { ...AVERAGE, aim: 'same' },
  'only taps': { ...AVERAGE, aim: 'none' },
  'never blocks': { ...AVERAGE, block: false },
  'digger left too short': { ...AVERAGE, dig: 2.4 },
  'goes over the block': { ...AVERAGE, aim: 'open', roll: true },
  'good at all of it': { off: 0.035, aim: 'open', block: true, roll: true },
};
const N = Number(process.argv[2] ?? 300), bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;

for (const level of (process.env.LEVEL ? [process.env.LEVEL] : ['rookie', 'pro', 'allpro']) as Level[]) {
  console.log(`\n${level.padEnd(21)} points won | your spikes: kill dug blocked net/out | theirs: kill blocked | touches lost | s a rally`);
  for (const [name, w] of Object.entries(THUMBS)) {
    const s = new Sim(), n = { won: 0, hits: 0, kill: 0, dug: 0, blk: 0, err: 0, th: 0, tk: 0, tb: 0, drop: 0, secs: 0, hung: 0 };
    s.skill.cpu = LEVELS[level];
    let serve: Side = 'cpu';
    for (let i = 0; i < N; i++) {
      s.start(serve, i);
      if (w?.dig) s.digger.home = w.dig;
      let key = '', down = false, rel = 0, jump = 0, last = '', lastTouch = '';
      for (let g = 0; g < 60 * 60 && !s.result; g++) {
        const p = s.plan, m = s.mode, now = p ? `${p.who.id}${p.used}${s.crossings}${p.kind}` : '';
        if (now !== key) { key = now; if (down) { s.holding = false; down = false; } rel = w ? bell() * w.off : 0; jump = w ? bell() * w.off : 0; }
        if (w && p) {
          const left = p.t - s.t;
          if (m === 'hit') {
            if (!down && left < 0.4 && s.t > p.who.reactAt) { s.press(); down = true; }
            if (down && left <= rel) { s.release(); down = false; }
          } else if (m === 'spike') {
            if (!down && !p.who.air && left < JUMP_UP + 0.04 + jump) { s.press(); down = true; }
            if (down) {
              const d = Math.abs(s.players[3].x), wall = s.players[2];
              const deep = w.aim === 'same' ? true : w.aim === 'random' ? i % 3 !== 0 : d < 4.7;
              s.drag = w.aim === 'none' ? { dx: 0, dy: 0 } : deep ? { dx: 60, dy: -6 } : { dx: 12, dy: -60 };
              if (w.roll && wall.air && wall.z > 0.35 && left < 0.2) s.drag = { dx: d > 4.2 ? 8 : 85, dy: 50 };
              if (left <= rel * 0.7) { s.release(); down = false; }
            }
          } else if (m === 'block' && w.block && !down && p.who.air && left < 0.22 + jump) { s.press(); s.holding = false; }
        }
        s.update(1 / 60);
        for (const e of s.events) {
          if (e.type === 'spike') { last = e.side; if (last === 'you') n.hits++; else n.th++; }
          if (e.type === 'stuff' || e.type === 'touchblock') { if (last === 'you') n.blk++; else n.tb++; }
          if (e.type === 'pass') { if (last === 'you' && e.side === 'cpu') n.dug++; last = ''; }
          if ('side' in e && e.type !== 'land' && e.type !== 'jump') lastTouch = e.side + e.type;
        }
        s.events = [];
      }
      const r = s.result as { winner: Side; title: string } | null;
      n.secs += s.t;
      if (!r) { n.hung++; continue; }
      if (r.winner === 'you') n.won++;
      const kill = r.title === 'KILL!' || r.title === 'CRUSHED!' || r.title === 'OVER THE TOP!' || r.title === 'OFF THE BLOCK!';
      if (kill && r.winner === 'you') n.kill++; else if (kill) n.tk++;
      if (lastTouch === 'youspike' || lastTouch === 'younet') if (r.title === 'NET!' || r.title === 'OUT!') n.err++;
      if (r.winner === 'cpu' && (r.title === 'DROPPED!' || r.title === 'OUT!' || r.title === 'NET!') && last !== 'you') n.drop++;
      serve = r.winner;
    }
    const pc = (a: number, b: number) => `${Math.round((100 * a) / (b || 1))}%`.padStart(4);
    console.log(`${name.padEnd(21)} ${pc(n.won, N)}       |              ${pc(n.kill, n.hits)} ${pc(n.dug, n.hits)}  ${pc(n.blk, n.hits)}   ${pc(n.err, n.hits)}   |        ${pc(n.tk, n.th)}  ${pc(n.tb, n.th)}   |    ${pc(n.drop, N)}      | ${(n.secs / N).toFixed(1)}${n.hung ? ` HUNG ${n.hung}` : ''}`);
  }
}
