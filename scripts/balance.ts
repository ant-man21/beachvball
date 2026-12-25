// Auto-plays rallies with no screen and reports how they end.
//   node scripts/balance.ts 3000            the computer on both sides, at each level
//   node scripts/balance.ts 3000 idle       you never touch the screen
//   LEVEL=pro node scripts/balance.ts       one level only (run the three side by side)
import { LEVELS, type Level } from '../src/skill.ts';
import { Sim, type Side } from '../src/sim.ts';

const N = Number(process.argv[2] ?? 2000), idle = process.argv[3] === 'idle';
for (const level of (process.env.LEVEL ? [process.env.LEVEL] : ['rookie', 'pro', 'allpro']) as Level[]) {
  const sim = new Sim(), ends: Record<string, number> = {}, wins = { you: 0, cpu: 0 };
  sim.skill.cpu = LEVELS[level];
  sim.brain.you = !idle;
  let secs = 0, cross = 0, sideOut = 0, spikes = 0, kills = 0, hung = 0, attacks = 0, dug = 0, serve: Side = 'you';
  const flights: number[] = [];
  for (let i = 0; i < N; i++) {
    sim.start(serve, i);
    let guard = 0, lastSpike: Side | null = null, touchT = 0;
    while (sim.phase !== 'dead' && guard++ < 60 * 90) {
      if (idle && sim.phase === 'serve' && serve === 'you' && sim.t > 0.5) sim.serve({ x: 90, y: 110 });
      sim.update(1 / 60);
      for (const e of sim.events) {
        if (e.type === 'spike') { spikes++; lastSpike = e.side; }
        if (e.type === 'touch' && e.kind === 'pass' && lastSpike && lastSpike !== e.side) { dug++; lastSpike = null; }
        if (e.type === 'touch' || e.type === 'spike') { if (e.type === 'touch' && (e.kind === 'set' || e.kind === 'pass') && touchT) flights.push(sim.t - touchT); touchT = sim.t; }
      }
      if (sim.attack) attacks++;
      sim.events = [];
    }
    if (!sim.result) { hung++; continue; }
    secs += sim.t; cross += sim.crossings;
    const key = `${sim.result.title} ${sim.result.title === 'OUT!' || sim.result.title === 'DROPPED!' || sim.result.title === 'NET!' ? sim.result.detail : ''}`.trim();
    ends[key] = (ends[key] ?? 0) + 1;
    if (sim.result.title === 'KILL!') kills++;
    wins[sim.result.winner]++;
    if (sim.result.winner !== serve) sideOut++;
    serve = sim.result.winner;
  }
  const pct = (n: number, d = N) => `${((100 * n) / d).toFixed(0)}%`;
  flights.sort((a, b) => a - b);
  console.log(`\n${level}${idle ? ' (you idle)' : ''}: you win ${pct(wins.you)} of rallies, receiving side wins ${pct(sideOut)}, ${(secs / N).toFixed(1)} s and ${(cross / N).toFixed(1)} net crossings a rally, hung ${hung}`);
  console.log(`  spikes: ${pct(kills, spikes)} kills, ${pct(dug, spikes)} dug; time to aim a pass or set: median ${flights[flights.length >> 1]?.toFixed(2)} s, shortest tenth ${flights[Math.floor(flights.length / 10)]?.toFixed(2)} s`);
  console.log('  ' + Object.entries(ends).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v)}`).join(', '));
}
