// Is there counterplay? Plays YOUR side with one tactic at a time against each level,
// and reports how each does. No tactic should win everything, and each skill (timing,
// setting away from the blocker, hiding your shot, blocking) should be worth something.
//   node scripts/tactics.ts 400            all levels      LEVEL=pro for one
import { LEVELS, type Level } from '../src/skill.ts';
import { type Aim, type Attack, LANES, type Lane, Sim } from '../src/sim.ts';

type Hit = 'none' | 'quick' | 'hold' | 'fake' | 'same';
interface Tactic { tap: number; set: 'away' | 'random' | 'same' | 'into' | 'none'; hit: Hit; block: 'none' | 'read' | 'random' }
const NORMAL: Tactic = { tap: 0.16, set: 'random', hit: 'hold', block: 'read' };
const TACTICS: Record<string, Tactic> = {
  'never touches it': { tap: 9, set: 'none', hit: 'none', block: 'none' },
  'normal person': NORMAL,
  '+ sets away': { ...NORMAL, set: 'away' },
  '+ sets into block': { ...NORMAL, set: 'into' },
  '+ always same set': { ...NORMAL, set: 'same' },
  '+ quick shots': { ...NORMAL, hit: 'quick' },
  '+ fakes': { ...NORMAL, hit: 'fake' },
  '+ same corner': { ...NORMAL, hit: 'same' },
  '+ no block': { ...NORMAL, block: 'none' },
  '+ random block': { ...NORMAL, block: 'random' },
  '+ great timing': { ...NORMAL, tap: 0.05 },
  '+ bad timing': { ...NORMAL, tap: 0.6 },
  'good at all': { tap: 0.07, set: 'away', hit: 'fake', block: 'read' },
};
const N = Number(process.argv[2] ?? 400), rnd = (a: number) => (Math.random() * 2 - 1) * a;
const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;

/** The most open sand he spots among a few places he looks, sometimes misjudged. */
function spot(s: Sim, a: Attack, from: { x: number; y: number }): Aim {
  const b = s.blockerOn('you'), all = Array.from({ length: 6 }, () => ({ x: 90 + rnd(44), y: 126 + rnd(38), lane: 1 as Lane }));
  const far = (q: Aim) => Math.hypot(q.x - from.x, q.y - from.y) - (s.intoBlock(a.spot, q, b, 2) ? 60 : 0) + rnd(10);
  return all.sort((p, q) => far(q) - far(p))[0];
}

for (const level of (process.env.LEVEL ? [process.env.LEVEL] : ['rookie', 'pro', 'allpro']) as Level[]) {
  console.log(`\n${level.padEnd(20)} points won | your hits: kill dug blocked out/net | their hits: kill blocked | s a rally`);
  for (const [name, w] of Object.entries(TACTICS)) {
    const s = new Sim(), n = { won: 0, hits: 0, kill: 0, dug: 0, blk: 0, err: 0, theirs: 0, tkill: 0, tblk: 0, secs: 0 };
    s.skill.cpu = LEVELS[level];
    let serve: 'you' | 'cpu' = 'cpu';
    for (let i = 0; i < N; i++) {
      s.start(serve, i);
      let key = '', tapAt = 0, plan: Aim | null = null, wait = 0, err = 0, side = 0, last = '';
      for (let g = 0; g < 60 * 90 && s.result === null; g++) {
        const k = s.control, now = `${k}${s.active?.id}${s.crossings}`, a = s.attack;
        if (now !== key) { key = now; plan = null; wait = s.t + 0.3 + rnd(0.1); side = rnd(12); if (k === 'pass') { err = bell() * w.tap; tapAt = 0; } }
        if (k === 'pass' && !tapAt && w.tap < 5) { if (err > 0.03) { if (s.due <= err) { tapAt = -1; s.tap(); } } else if (s.due < 0.05) tapAt = s.t + 0.03 - err; }
        if (tapAt > 0 && s.t >= tapAt) { tapAt = -1; s.tap(); } // on the dot, or a little late
        if (k === 'set' && !plan && s.t > wait && s.due < 0.5 && w.set !== 'none') {
          const b = s.players[2].x, by = ([0, 1, 2] as Lane[]).sort((p, q) => Math.abs(LANES[q] - b) - Math.abs(LANES[p] - b));
          plan = s.aim = s.setAim('you', w.set === 'away' ? by[0] : w.set === 'into' ? by[2] : w.set === 'same' ? 0 : (Math.floor(Math.random() * 3) as Lane));
          s.released = true;
        }
        if (k === 'spike' && a && w.hit !== 'none' && s.t > wait) {
          const left = a.tc - s.t, d = s.players[3];
          if (w.hit === 'quick' && !plan && left < 0.3) { plan = s.aim = spot(s, a, d); s.released = true; }
          if ((w.hit === 'hold' || w.hit === 'fake') && !plan && left < 0.95) plan = s.aim = spot(s, a, d);
          if (w.hit === 'same' && !plan && left < 0.95) plan = s.aim = { x: 58 + rnd(4), y: 98 + rnd(4), lane: 1 };
          if (w.hit === 'fake' && plan && !s.released && left < 0.24) { s.aim = spot(s, a, d); s.released = true; }
        }
        if (k === 'block' && a && w.block !== 'none' && a.held > 0.28) { // slides the patch over their ring, a bit off
          const want = w.block === 'random' ? side : (a.aim!.x - a.spot.x) * ((s.blocker.y - a.spot.y) / (a.aim!.y - a.spot.y)) + side * 0.25;
          s.shift = Math.max(-14, Math.min(14, want));
          if (s.jumpIn !== null && s.jumpIn < side / 100) s.jumpBlock();
        }
        s.update(1 / 60);
        for (const e of s.events) {
          if (e.type === 'spike') { last = e.side; if (last === 'you') n.hits++; else n.theirs++; }
          if (e.type === 'block') { if (last === 'you') n.blk++; else n.tblk++; }
          if (e.type === 'touch' && e.kind === 'pass') { if (last === 'you' && e.side === 'cpu') n.dug++; last = ''; }
        }
        s.events = [];
      }
      n.secs += s.t;
      const res = s.result as { winner: 'you' | 'cpu'; title: string } | null;
      if (!res) continue;
      if (res.winner === 'you') n.won++;
      if (res.title === 'KILL!') { if (res.winner === 'you') n.kill++; else n.tkill++; }
      if (last === 'you' && (res.title === 'OUT!' || res.title === 'NET!')) n.err++;
      serve = res.winner;
    }
    const pc = (a: number, b: number) => `${Math.round((100 * a) / (b || 1))}%`.padStart(4);
    console.log(`${name.padEnd(20)} ${pc(n.won, N)}       |           ${pc(n.kill, n.hits)} ${pc(n.dug, n.hits)}  ${pc(n.blk, n.hits)}   ${pc(n.err, n.hits)}   |            ${pc(n.tkill, n.theirs)}  ${pc(n.tblk, n.theirs)}   | ${(n.secs / N).toFixed(1)}`);
  }
}
