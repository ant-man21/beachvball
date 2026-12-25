// Plays the built game (dist/) on an emulated phone. Prints SMOKE OK as its last line.
//   npm run build && npm run test:smoke          SHOTS=dir saves screenshots
const { chromium, devices } = require('playwright');
const path = require('path');
const shots = process.env.SHOTS, fails = [];
const check = (ok, what, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
  await page.waitForFunction(() => window.__game);
  const cdp = await ctx.newCDPSession(page), box = await page.locator('#game').boundingBox();
  const at = (x, y) => ({ x: box.x + (x / 180) * box.width, y: box.y + (y / 320) * box.height });
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at(x, y)] });
  const tap = async (x, y) => { await touch('touchStart', x, y); await touch('touchEnd'); };
  const state = () => page.evaluate(() => { const g = window.__game, s = g.sim; return { screen: g.screen, control: s.control, phase: s.phase, t: s.t, aim: s.aim, released: s.released, x: s.defender.x, y: s.defender.y, drag: g.drag, score: g.match.score, active: s.active?.id }; });
  const until = (c, ms = 9000) => page.waitForFunction((k) => window.__game.sim.control === k, c, { timeout: ms, polling: 'raf' });
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };

  await page.waitForTimeout(1500);
  check((await state()).screen === 'title', 'title screen');
  await shot('1-title');
  const lvl = () => page.evaluate(() => window.__game.settings.level);
  const l0 = await lvl(); await tap(90, 146); check((await lvl()) !== l0, 'tapping OPPONENT changes it'); await tap(90, 146); await tap(90, 146);
  await tap(90, 117);
  check((await state()).screen === 'play', 'PLAY starts a match');

  // one rally with a real finger: a pass, a set and a spike, never lifting between the pass and the set
  await until('pass');
  await touch('touchStart', 90, 240);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', 90 + i, 240 + i * 4); await page.waitForTimeout(25); }
  let s = await state();
  check(s.aim && s.aim.y < 240, 'dragging aims the pass while the ball is in the air', JSON.stringify(s.aim));
  await shot('2-pass');
  const want = s.aim;
  await until('set');
  const land = await page.evaluate(() => { const g = window.__game.sim, t = g.timeTo(2.35); return g.at(t); });
  check(Math.hypot(land.x - want.x, land.y - want.y) < 34, 'the pass goes where it was aimed', `${Math.hypot(land.x - want.x, land.y - want.y).toFixed(1)} px off`);
  s = await state();
  check(s.active === 'a1' || s.active === 'a2', 'control moves to the partner', s.active);
  check(!s.aim, 'the drag starts fresh for the set');
  for (let i = 1; i <= 6; i++) { await touch('touchMove', 96 + i * 2, 264 + i * 4); await page.waitForTimeout(20); }
  await shot('3-set');
  check((await state()).aim?.lift > 0.3, 'pulling down lifts the set');
  await until('spike');
  await touch('touchEnd');
  await touch('touchStart', 90, 220);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', 90 + i, 220 + i * 5); await page.waitForTimeout(20); }
  await page.waitForFunction(() => { const q = window.__game.sim; return !q.attack || q.t > q.attack.tc - 0.05; }, null, { polling: 'raf', timeout: 6000 });
  await shot('4-spike');
  await touch('touchEnd');
  await page.waitForTimeout(120);
  await shot('5-hit');
  s = await page.evaluate(() => window.__game.stats.you.perfect);
  console.log(`     (perfect hits so far: ${s})`);

  // steering the defender
  await page.evaluate(() => { const g = window.__game; g.play(); g.sim.serve({ x: 90, y: 230 }); g.sim.start('you', 0); g.sim.serve({ x: 90, y: 110 }); });
  await until('move');
  await page.waitForTimeout(300);
  const d0 = await state();
  await touch('touchStart', 90, 240);
  for (let i = 1; i <= 5; i++) await touch('touchMove', 90 + i * 5, 240);
  await page.waitForTimeout(450);
  const d1 = await state();
  check(d1.control !== 'move' || d1.x > d0.x + 8, 'dragging moves the defender', `${d0.x.toFixed(0)} -> ${d1.x.toFixed(0)}`);
  await page.waitForFunction(() => window.__game.sim.attack?.jumped || window.__game.sim.phase === 'dead', null, { polling: 'raf', timeout: 9000 });
  await shot('6-defend');
  await touch('touchEnd');
  check(await page.evaluate(() => { const g = window.__game; for (let i = 0; i < 60 * 240 && g.sim.phase !== 'dead'; i++) g.update(1 / 60); return g.sim.phase === 'dead'; }), 'the rally ends even if you stop playing');
  await page.waitForTimeout(700);
  await shot('7-banner');

  // pause
  await page.evaluate(() => window.__game.play());
  await tap(166, 33); check(await page.evaluate(() => window.__game.paused), 'pause'); await shot('8-pause');
  const t0 = (await state()).t; await page.waitForTimeout(200); check((await state()).t === t0, 'time stops while paused');
  await tap(90, 128); check(!(await page.evaluate(() => window.__game.paused)), 'resume');

  // whole matches, fast: a thumb that drags like a person (late, a bit off) at each level and in both aim modes
  const play = (level, aim, n) => page.evaluate(({ level, aim, n }) => {
    const g = window.__game, out = { won: 0, you: 0, cpu: 0, rallies: 0, secs: 0, ends: {}, stuck: 0, kills: [0, 0], perfect: 0, spikes: 0 };
    g.settings.level = level; g.settings.aim = aim; g.settings.target = '7';
    const r = (a) => (Math.random() * 2 - 1) * a;
    // like a person: looks at a few spots, skips the shaded ones, takes the one furthest from their defender
    const openSand = (s, m, dig) => {
      const b = s.blockerOn('you'), spots = Array.from({ length: 7 }, () => ({ x: 90 + r(44), y: 126 + r(38) }));
      const far = (q) => Math.hypot(q.x - dig.x, q.y - dig.y) - (s.intoBlock(m, q, b, 1) ? 40 : 0);
      return spots.sort((p, q) => far(q) - far(p))[0];
    };
    for (let i = 0; i < n; i++) {
      g.play();
      let key = '', wait = 0, plan = null, guard = 0, dead = false;
      while (g.screen === 'play' && guard++ < 60 * 1500) {
        const s = g.sim, k = s.control;
        if (s.phase === 'dead') { if (!dead) { dead = true; out.rallies++; out.secs += s.t; out.ends[s.result.title] = (out.ends[s.result.title] ?? 0) + 1; } } else dead = false;
        const now = k + s.active?.id + s.crossings;
        if (now !== key) { key = now; wait = 0.22 + Math.random() * 0.2; plan = null; if (g.drag) g.pointerUp(g.drag.cur); }
        wait -= 1 / 60;
        if (wait <= 0 && k !== 'none' && !plan) {
          const m = s.meet(), dig = s.players.find((p) => p.side === 'cpu' && p.role === 'dig');
          const to = k === 'serve' ? { x: 90 + r(38), y: 105 + r(18) } : k === 'pass' ? { x: 90 + r(16), y: 212 + r(8) } : k === 'set' ? { x: s.mate(s.active).x + r(12), y: 199, lift: 0.4 + r(0.3) } : openSand(s, m, dig);
          plan = { to, up: k === 'spike' ? r(0.09) : 0 };
          const pull = { serve: 3.4, pass: 2.2, set: 2.4, spike: 2.6 }[k];
          if (k === 'move') { if (Math.random() < 0.4) { g.pointerDown({ x: 90, y: 240 }); g.pointerMove({ x: 90 + r(8), y: 240 + r(6) }); } }
          else if (aim === 'pull') { g.pointerDown({ x: 90, y: 240 }); g.pointerMove({ x: 90 - (to.x - m.x) / pull, y: k === 'set' ? 240 + to.lift * 34 : 240 - (to.y - m.y) / pull }); }
          else { g.pointerDown({ x: 90, y: 240 }); g.pointerMove({ x: to.x, y: (k === 'set' ? 199 - (3.7 + to.lift * 2.5) * 7.6 : to.y) + 14 }); }
        }
        if (g.drag && k !== 'move' && (k !== 'spike' || !s.attack || s.t >= s.attack.tc + plan.up)) { if (k === 'spike') out.spikes++; g.pointerUp(g.drag.cur); }
        g.update(1 / 60);
      }
      if (g.screen !== 'over') { out.stuck++; continue; }
      if (g.match.winner === 'you') out.won++;
      out.you += g.match.score.you; out.cpu += g.match.score.cpu; out.perfect += g.stats.you.perfect; out.kills[0] += g.stats.you.kills; out.kills[1] += g.stats.cpu.kills;
    }
    return out;
  }, { level, aim, n });
  for (const [level, aim] of [['rookie', 'pull'], ['pro', 'pull'], ['allpro', 'pull'], ['pro', 'aim']]) {
    const o = await play(level, aim, 12);
    check(o.stuck === 0, `12 matches on ${level}, ${aim} aim`, `won ${o.won}, points ${o.you}-${o.cpu}, ${(o.secs / o.rallies).toFixed(1)} s a rally, your spikes ${o.spikes}: ${o.perfect} perfect, ${o.kills[0]} kills (theirs ${o.kills[1]}), ${JSON.stringify(o.ends)}`);
  }
  await page.waitForTimeout(300);
  await shot('9-over');
  await page.waitForTimeout(900); await tap(90, 210); check((await state()).screen === 'play', 'PLAY AGAIN');
  check(errors.length === 0, 'no errors', errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(fails.length ? `SMOKE FAILED: ${fails.join('; ')}` : 'SMOKE OK');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); console.log('SMOKE FAILED'); process.exit(1); });
