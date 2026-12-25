// Plays the built game (dist/) on an emulated phone. Prints SMOKE OK as its last line.
//   npm run build && npm run test:smoke          SHOTS=dir saves screenshots
const { chromium, devices } = require('playwright');
const path = require('path');
const shots = process.env.SHOTS, fails = [];
const check = (ok, what, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch(), errors = [];
  const open = async () => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] }), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
    await page.waitForFunction(() => window.__game);
    return { ctx, page };
  };
  const { ctx, page } = await open();
  const cdp = await ctx.newCDPSession(page), box = await page.locator('#game').boundingBox(), k = box.width / 432;
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + x * k, y: box.y + y * k }] });
  const tap = async (id) => { const b = await page.evaluate((q) => { const r = window.__game.buttons().find((n) => n.id === q); return [r.x + r.w / 2, r.y + r.h / 2]; }, id); await touch('touchStart', ...b); await touch('touchEnd'); };
  const state = () => page.evaluate(() => { const g = window.__game, s = g.sim; return { screen: g.screen, mode: s.mode, phase: s.phase, style: s.style, air: !!s.plan?.who.air, drag: s.drag, touches: s.touches, last: s.last?.id, home: { ...s.digger.home }, call: s.call.you, up: s.blocker.air, paused: g.paused, t: s.t, level: g.settings.level, hits: g.tally.hits }; });
  // waits for a moment in the rally, to the frame
  const when = (f, arg) => page.waitForFunction(f, arg, { timeout: 15000, polling: 'raf' });
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };

  await page.waitForTimeout(500);
  check((await state()).screen === 'title', 'title screen');
  await shot('1-title');
  const l0 = (await state()).level; await tap('level'); check((await state()).level !== l0, 'tapping OPPONENT changes it'); await tap('level'); await tap('level');

  const ready = (kind) => when((q) => { const s = window.__game.sim, p = s.plan; return s.phase === 'dead' || (p && s.mode === (q === 'spike' ? 'spike' : 'hit') && p.kind === q && p.t - s.t < (q === 'spike' ? 0.42 : 0.4)); }, kind);
  const now = (n) => when((q) => { const s = window.__game.sim, p = s.plan; return !p || p.t - s.t <= q; }, n);
  let s;
  await tap('play');
  check((await state()).mode === 'serve', 'PLAY starts a match on your serve');
  await tap('jump'); check((await state()).style === 'jump', 'JUMP picks the jump serve'); await tap('float'); check((await state()).style === 'float', 'FLOAT picks the float');
  await page.waitForTimeout(300); await shot('2-serve');
  await touch('touchStart', 200, 640); check((await state()).phase === 'toss', 'pressing tosses it up');
  await touch('touchMove', 215, 620); await now(0.03); await shot('3-toss'); await touch('touchEnd'); await page.waitForTimeout(50);
  s = await state(); check(s.phase === 'rally' && s.last === 'a1', 'letting go hits the serve');

  // one rally with a real finger: pass, drag the set, jump, aim, swing. Their serve can miss, so it gets a few goes
  let got = {};
  for (let go = 0; go < 5 && !got.swing; go++) {
    got = {};
    await page.evaluate(() => { const g = window.__game; g.match.serving = 'cpu'; g.rally(); });
    await ready('pass'); await touch('touchStart', 200, 640); await now(0.05); await touch('touchEnd'); await page.waitForTimeout(60);
    s = await state(); got.pass = s.touches === 1 && s.last?.[0] === 'a'; if (!got.pass) continue;
    await ready('set'); await touch('touchStart', 200, 640); await touch('touchMove', 200, 612); await now(0.05); await shot('4-set'); await touch('touchEnd'); await page.waitForTimeout(60);
    s = await state(); got.set = s.touches === 2 && s.last?.[0] === 'a'; if (!got.set) continue;
    await ready('spike'); await touch('touchStart', 200, 640); await page.waitForTimeout(90); got.jump = (await state()).air;
    await touch('touchMove', 240, 670); s = await state(); got.aim = s.drag.dx > 35 && s.drag.dy < -25;
    await now(0.03); await shot('5-spike'); await touch('touchEnd');
    got.swing = await when(() => window.__game.sim.touches === 3 || window.__game.sim.phase === 'dead').then(() => page.evaluate(() => window.__game.sim.last?.side === 'you'), () => false);
  }
  check(got.pass, 'letting go in time passes it'); check(got.set, 'letting go in time sets it'); check(got.jump, 'pressing makes the hitter jump'); check(got.aim, 'dragging aims the spike'); check(got.swing, 'letting go swings');
  // their ball: pick a block, slide the digger both ways, tap to block
  let blocked = false, moved = null, calls = '';
  for (let go = 0; go < 9 && !(blocked && moved); go++) {
    await page.evaluate(() => { const g = window.__game; g.sim.brain.you = true; g.match.serving = 'you'; g.rally(); g.sim.startAt = 0.1; });
    await when(() => window.__game.sim.phase === 'rally'); await page.evaluate(() => { window.__game.sim.brain.you = false; });
    if (!(await when(() => { const s = window.__game.sim; return s.phase === 'dead' || (s.mode === 'wait' && s.plan?.kind === 'set'); }).then(() => page.evaluate(() => window.__game.sim.phase === 'rally')))) continue;
    if (!moved) { const h0 = (await state()).home; await touch('touchStart', 200, 640); await touch('touchMove', 230, 610); s = await state(); moved = [h0, s.home]; await touch('touchEnd');
      for (const c of ['cross', 'line']) { await tap(c); calls += (await state()).call + ' '; } await shot('6-call'); }
    if (!(await when(() => { const s = window.__game.sim; return s.phase === 'dead' || (s.mode === 'block' && s.plan.t - s.t < 0.3); }).then(() => page.evaluate(() => window.__game.sim.mode === 'block')))) continue;
    await touch('touchStart', 200, 640); await page.waitForTimeout(50); blocked = (await state()).up; await shot('7-block'); await touch('touchEnd');
  }
  check(moved && moved[1].x < moved[0].x - 0.6 && moved[1].y < moved[0].y - 0.8, 'sliding moves your digger, both ways', JSON.stringify(moved));
  check(calls === 'cross line ', 'the buttons pick your block', calls);
  check(blocked, 'tapping makes your blocker jump');
  await tap('pause'); s = await state(); await page.waitForTimeout(200); check(s.paused && (await state()).t === s.t, 'pause stops the game');
  await tap('menu'); check((await state()).screen === 'title', 'QUIT goes back to the menu');
  await tap('practice'); await ready('spike'); check((await state()).mode === 'spike', 'practice tosses you a set'); await touch('touchStart', 200, 640); await now(0.03); await touch('touchEnd');
  await when(() => window.__game.tally.hits > 0); check(true, 'practice counts your hits');
  await ctx.close();

  // whole matches through the real screens, stepped fast, with an average thumb on it
  const res = await Promise.all(['rookie', 'pro', 'allpro'].map(async (level) => {
    const { ctx, page } = await open();
    const r = await page.evaluate((lv) => {
      const g = window.__game, step = g.update.bind(g), draw = document.createElement('canvas').getContext('2d'), bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
      g.update = () => {}; g.render = () => {};
      g.settings.level = lv; g.settings.sound = 'off'; draw.canvas.width = 432; draw.canvas.height = g.view.h;
      const out = { won: 0, of: 12, points: 0, yours: 0, secs: 0, stuck: 0 };
      for (let m = 0; m < 12; m++) {
        g.play(); let key = '', rel = 0, jump = 0, f = 0;
        const at = { x: 200, y: 640 };
        for (; f < 60 * 60 * 12 && g.screen === 'play'; f++) {
          const s = g.sim, p = s.plan, id = p && `${p.who.id}${p.used}${s.crossings}${p.kind}${g.match.score.you + g.match.score.cpu}`;
          if (id !== key) { key = id; rel = bell() * 0.085; jump = bell() * 0.085; }
          if (s.mode === 'serve' && s.t > 0.5 && !s.holding) { s.pickServe(m % 2 ? 'jump' : 'float'); g.pointerDown(at); }
          else if (p && s.phase !== 'dead') {
            const left = p.t - s.t;
            if (f % 400 === 0) g.to = { x: 200 + (Math.random() * 80 - 20), y: 640 + (Math.random() * 100 - 50) };
            if (s.mode === 'hit') { if (!s.holding && left < 0.4 && left > rel) g.pointerDown(at); else if (s.holding && left <= rel) g.pointerUp(at); }
            else if (s.mode === 'spike') { if (!p.who.air && !s.holding && left < 0.42 + jump) g.pointerDown(at); else if (s.holding && p.who.air) { const to = g.to ?? at; g.pointerMove(to); if (left <= rel * 0.7) g.pointerUp(to); } }
            else if (s.mode === 'block' && p.who.air && !s.blocker.air && left < 0.22 + jump) { g.pointerDown(at); g.pointerUp(at); }
          }
          step(1 / 60);
          if (f % 97 === 0) Object.getPrototypeOf(g).render.call(g, draw); // and draw some of it
        }
        if (g.screen !== 'over') out.stuck++;
        out.secs += f / 60; out.points += g.match.score.you + g.match.score.cpu; out.yours += g.match.score.you;
        if (g.match.winner === 'you') out.won++;
      }
      return out;
    }, level);
    await ctx.close();
    return [level, r];
  }));
  for (const [level, r] of res) check(!r.stuck, `12 ${level} matches finish`, `won ${r.won}/${r.of}, ${Math.round((100 * r.yours) / r.points)}% of points, ${(r.secs / r.points).toFixed(1)} s a point`);
  check(!errors.length, 'no errors on the page', errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(fails.length ? `SMOKE FAILED: ${fails.join('; ')}` : 'SMOKE OK');
  process.exit(fails.length ? 1 : 0);
})();
