// Plays rallies with a simulated thumb (press, drag, let go) and checks that timing and
// aim decide points. Every line changes one habit of the same average player.
//   node scripts/feel.ts 300            all levels      LEVEL=pro for one, ONLY='block|line' for some habits
import { type Call, LEVELS, type Level, type ServeStyle, type Side, Sim, JUMP_UP } from '../src/sim.ts';

interface Thumb { off: number; aim: 'open' | 'same' | 'none' | 'random'; block: boolean; soft: boolean; serve: ServeStyle; call?: Call; set?: number; dig?: { x: number; y: number } }
const AVERAGE: Thumb = { off: 0.085, aim: 'random', block: true, soft: false, serve: 'float' };
const THUMBS: Record<string, Thumb | null> = {
  'never touches it': null,
  average: AVERAGE,
  'great timing': { ...AVERAGE, off: 0.025 },
  'poor timing': { ...AVERAGE, off: 0.15 },
  'aims at open sand': { ...AVERAGE, aim: 'open' },
  'always the same spot': { ...AVERAGE, aim: 'same' },
  'only taps': { ...AVERAGE, aim: 'none' },
  'never blocks': { ...AVERAGE, block: false },
  'always blocks line': { ...AVERAGE, call: 'line' },
  'always blocks cross': { ...AVERAGE, call: 'cross' },
  'quick sets': { ...AVERAGE, set: 32 },
  'high sets': { ...AVERAGE, set: -50 },
  'digger left in a corner': { ...AVERAGE, dig: { x: 2.4, y: 2.5 } },
  'jump serves': { ...AVERAGE, serve: 'jump' },
  'soft over the block': { ...AVERAGE, aim: 'open', soft: true },
  'good at all of it': { off: 0.035, aim: 'open', block: true, soft: true, serve: 'jump' },
};
const N = Number(process.argv[2] ?? 300), bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15, rand = (a: number, b: number) => a + Math.random() * (b - a);
/** The drag that aims a spike at a spot (see shotFor). */
const dragTo = (x: number, y: number, y0: number) => ({ dx: x > 4.6 ? (x - 4.6) / 0.04 : Math.max(-23, (x - 4.6) / 0.083), dy: (y0 * 0.4 - y) / 0.06 });

for (const level of (process.env.LEVEL ? [process.env.LEVEL] : ['rookie', 'pro', 'allpro']) as Level[]) {
  console.log(`\n${level.padEnd(24)} points won | your spikes: kill dug blocked net/out | theirs: kill blocked | serves: yours ace fault, theirs ace fault | your points from stuffs | s a rally`);
  for (const [name, w] of Object.entries(THUMBS).filter(([k]) => !process.env.ONLY || new RegExp(process.env.ONLY).test(k))) {
    const s = new Sim(), n = { won: 0, hits: 0, kill: 0, dug: 0, blk: 0, err: 0, th: 0, tk: 0, tb: 0, secs: 0, hung: 0, sv: 0, ace: 0, fault: 0, csv: 0, cace: 0, cfault: 0, stuff: 0 };
    s.skill.cpu = LEVELS[level];
    let serve: Side = 'cpu';
    for (let i = 0; i < N; i++) {
      s.style = w?.serve ?? 'float';
      s.start(serve, i);
      if (w?.dig) s.digger.home = { ...w.dig };
      s.call.you = w?.call ?? (Math.random() < 0.5 ? 'line' : 'cross');
      let key = '', down = false, rel = 0, jump = 0, last = '', lastTouch = '', goal = { x: 5, y: 0 }, gotAim = false;
      for (let g = 0; g < 60 * 60 && !s.result; g++) {
        const p = s.plan, m = s.mode, now = p ? `${p.who.id}${p.used}${s.crossings}${p.kind}` : '';
        if (now !== key && p?.kind !== 'serve') { if (down) { s.holding = false; down = false; } }
        if (w?.dig) { s.digger.home = { ...w.dig }; s.placed = true; }
        if (now !== key) { key = now; rel = w ? bell() * w.off : 0; jump = w ? bell() * w.off : 0; gotAim = false; }
        if (m === 'serve') { if (!w) break; if (s.t > 0.5) { s.press(); down = true; } }
        else if (w && p) {
          const left = p.t - s.t;
          if (m === 'hit') {
            if (!down && left < 0.4 && s.t > p.who.reactAt) { s.press(); down = true; }
            if (down && p.kind === 'serve') s.move(20, w.aim === 'open' ? 40 : 10);
            if (down && p.kind === 'set' && w.aim !== 'none') s.move(w.set ?? 0, i % 2 ? 28 : -28);
            if (down && left <= rel) { s.release(); down = false; }
          } else if (m === 'spike') {
            if (!down && !p.who.air && left < JUMP_UP + 0.04 + jump) { s.press(); down = true; }
            if (down && p.who.air) {
              const d = s.players[3], wall = s.players[2];
              if (!gotAim || left > 0.2) { // decides once, from what can be seen
                gotAim = true;
                if (w.aim === 'open') { const spots = [[6.3, -2.8], [6.3, 2.8], [3.2, -2.8], [3.2, 2.8], [6.4, 0]].map(([x, y]) => ({ x, y, v: Math.hypot(x - d.x, y - d.y) - (wall.air && Math.abs(p.y + (y - p.y) * 0.17 - wall.y) < 0.55 ? 1.5 : 0) })); goal = spots.sort((a, b) => b.v - a.v)[0]; }
                else if (left > 0.36 || !gotAim) goal = w.aim === 'same' ? { x: 6.3, y: 2.6 } : { x: rand(3, 6.6), y: rand(-3, 3) };
              }
              const t = dragTo(goal.x, goal.y, p.y);
              if (w.aim !== 'none') s.move(t.dx, t.dy);
              if (w.soft && wall.air && Math.abs(wall.y - p.y) < 0.6 && left < 0.2) s.move(Math.abs(d.x) > 4.2 ? -28 : -95, t.dy * 0.8);
              if (left <= rel * 0.7) { s.release(); down = false; }
            }
          } else if (m === 'block' && w.block && !down && p.who.air && left < 0.22 + jump) { s.press(); s.holding = false; }
        }
        s.update(1 / 60);
        for (const e of s.events) {
          if (e.type === 'serve') { if (e.side === 'you') n.sv++; else n.csv++; }
          if (e.type === 'spike') { last = e.side; if (last === 'you') n.hits++; else n.th++; }
          if (e.type === 'stuff' || e.type === 'touchblock') { if (last === 'you') n.blk++; else n.tb++; }
          if (e.type === 'pass') { if (last === 'you' && e.side === 'cpu') n.dug++; last = ''; }
          if (e.type !== 'land' && e.type !== 'jump' && e.type !== 'wobble' && e.type !== 'toss') lastTouch = e.side + e.type;
        }
        s.events = [];
      }
      const r = s.result as { winner: Side; title: string } | null;
      n.secs += s.t;
      if (!r) { if (w) n.hung++; serve = 'cpu'; continue; }
      if (r.winner === 'you') n.won++;
      if (r.title === 'STUFFED!' && r.winner === 'you') n.stuff++;
      if (r.title === 'ACE!') { if (r.winner === 'you') n.ace++; else n.cace++; }
      if (r.title.startsWith('SERVE')) { if (r.winner === 'you') n.cfault++; else n.fault++; }
      const kill = ['KILL!', 'CRUSHED!', 'OVER THE TOP!', 'OFF THE BLOCK!'].includes(r.title);
      if (kill && r.winner === 'you') n.kill++; else if (kill) n.tk++;
      if ((lastTouch === 'youspike' || lastTouch === 'younet') && (r.title === 'NET!' || r.title === 'OUT!')) n.err++;
      serve = r.winner;
    }
    const pc = (a: number, b: number) => `${Math.round((100 * a) / (b || 1))}%`.padStart(4);
    console.log(`${name.padEnd(24)} ${pc(n.won, N)}       |              ${pc(n.kill, n.hits)} ${pc(n.dug, n.hits)}  ${pc(n.blk, n.hits)}   ${pc(n.err, n.hits)}   |        ${pc(n.tk, n.th)}  ${pc(n.tb, n.th)}   |        ${pc(n.ace, n.sv)} ${pc(n.fault, n.sv)}          ${pc(n.cace, n.csv)} ${pc(n.cfault, n.csv)}     | ${pc(n.stuff, n.won)}                    | ${(n.secs / N).toFixed(1)}${n.hung ? ` OVER 60s: ${n.hung}` : ''}`);
  }
}
