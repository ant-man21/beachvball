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
  const cdp = await ctx.newCDPSession(page), box = await page.locator('#game').boundingBox();
  const at = (x, y) => ({ x: box.x + (x / 180) * box.width, y: box.y + (y / 320) * box.height });
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at(x, y)] });
  const tap = async (x, y) => { await touch('touchStart', x, y); await touch('touchEnd'); };
  const slide = async (x, y, dx, dy, lift = true) => { await touch('touchStart', x, y); for (let i = 1; i <= 6; i++) { await touch('touchMove', x + (dx * i) / 6, y + (dy * i) / 6); await page.waitForTimeout(16); } if (lift) await touch('touchEnd'); };
  const state = () => page.evaluate(() => { const g = window.__game, s = g.sim; return { screen: g.screen, control: s.control, phase: s.phase, t: s.t, aim: s.aim, released: s.released, grade: s.grade, shift: s.shift, lesson: g.lesson, paused: g.paused, jump: s.blocker.jumpAt !== null, coach: g.settings.coach, level: g.settings.level }; });
  const lesson = (k) => page.waitForFunction((q) => window.__game.lesson === q, k, { timeout: 30000, polling: 'raf' });
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };

  await page.waitForTimeout(700);
  check((await state()).screen === 'title', 'title screen');
  await shot('1-title');
  const l0 = (await state()).level; await tap(90, 144); check((await state()).level !== l0, 'tapping OPPONENT changes it'); await tap(90, 144); await tap(90, 144);
  await tap(90, 117);
  check((await state()).screen === 'play', 'PLAY starts a match, with the serve on its own');

  // the coach walks through one rally, with a real finger
  await lesson('pass');
  await page.waitForTimeout(250); await shot('2-pass');
  const t0 = (await state()).t; await page.waitForTimeout(200); check((await state()).t === t0, 'the coach stops the game at the moment to tap');
  await tap(90, 250);
  check((await state()).grade === 'perfect', 'a tap there is a perfect pass');
  await lesson('set'); await page.waitForTimeout(700); await shot('3-set');
  await slide(90, 260, -26, -2, false);
  let s = await state(); check(s.aim?.lane === 0, 'dragging left sets to the left', JSON.stringify(s.aim));
  await shot('4-setting'); await touch('touchEnd');
  await lesson('spike'); await page.waitForTimeout(300); await shot('5-spike');
  await slide(90, 250, 14, -26, false);
  s = await state(); check(s.aim && s.aim.y < 150, 'dragging up aims the spike into their court', JSON.stringify(s.aim));
  await page.waitForTimeout(500); await shot('6-aiming'); await touch('touchEnd');
  check((await state()).released, 'letting go locks it in');

  // blocking: put a fresh rally on their side
  for (let n = 0; n < 8; n++) {
    await page.evaluate(() => { const g = window.__game; g.lessons = { pass: 2, set: 2, spike: 2 }; g.play(); g.sim.start('you', 0); });
    if (await lesson('block').then(() => true, () => false)) break;
  }
  await page.waitForTimeout(400); await shot('7-block');
  await slide(90, 250, 24, 0, false);
  s = await state(); check(s.shift > 4, 'dragging slides your block', s.shift.toFixed(1));
  await page.waitForFunction(() => { const q = window.__game; return q.lesson === 'block' && q.sim.jumpIn < 0.03; }, null, { timeout: 8000, polling: 'raf' });
  await shot('8-jump'); await touch('touchEnd'); check((await state()).jump, 'letting go makes him jump');
  check(await page.evaluate(() => { const g = window.__game; g.settings.coach = 'off'; for (let i = 0; i < 60 * 240 && g.sim.phase !== 'dead'; i++) g.update(1 / 60); return g.sim.phase === 'dead'; }), 'the rally ends even if you stop playing');
  await page.waitForTimeout(600); await shot('9-banner');
  await page.evaluate(() => window.__game.play());
  await tap(166, 33); check((await state()).paused, 'pause'); await shot('10-pause');
  await tap(90, 122); check(!(await state()).paused, 'resume');

  // whole matches, fast: a finger that taps and drags like a person, at each level
  const play = async (level, drag, n) => {
    const { ctx: c, page: p } = await open();
    const o = await p.evaluate(({ level, drag, n }) => {
      const g = window.__game, out = { won: 0, you: 0, cpu: 0, rallies: 0, secs: 0, ends: {}, stuck: 0, perfect: 0, kills: [0, 0] };
      Object.assign(g.settings, { level, drag, coach: 'off', target: '7' });
      const r = (a) => (Math.random() * 2 - 1) * a, sign = drag === 'pull' ? -1 : 1, X = 90, Y = 250;
      const down = () => g.pointerDown({ x: X, y: Y }), to = (dx, dy) => g.pointerMove({ x: X + dx, y: Y + dy }), up = () => { if (g.drag) g.pointerUp(g.drag.cur); };
      for (let i = 0; i < n; i++) {
        g.play();
        let key = '', wait = 0, did = false, off = 0, dead = false, guard = 0;
        while (g.screen === 'play' && guard++ < 60 * 1500) {
          const s = g.sim, k = s.control, a = s.attack, now = k + s.active?.id + s.crossings;
          if (s.phase === 'dead') { if (!dead) { dead = true; out.rallies++; out.secs += s.t; out.ends[s.result.title] = (out.ends[s.result.title] ?? 0) + 1; } } else dead = false;
          if (now !== key) { if (k !== 'set' || did) { up(); } key = now; wait = s.t + 0.25 + Math.random() * 0.25; did = false; off = r(1); }
          if (k === 'pass' && !did && s.due < 0.09 + off * 0.12) { did = true; down(); up(); }
          if (k === 'set' && !did && s.t > wait && s.due < 0.7) { did = true; const b = s.players[2].x, lane = Math.random() < 0.7 ? (b > 90 ? 0 : 2) : 1; down(); to(sign * [-24, 0, 24][lane], sign * [-3, -22, -3][lane]); up(); }
          if (k === 'spike' && a && !did && s.t > wait && a.tc - s.t < 0.7) {
            did = true;
            const d = s.players[3], b = s.blockerOn('you'), far = (q) => Math.hypot(q.x - d.x, q.y - d.y) - (s.intoBlock(a.spot, q, b, 2) ? 60 : 0) + r(12);
            const q = Array.from({ length: 5 }, () => ({ x: 90 + r(44), y: 126 + r(38) })).sort((m, n) => far(n) - far(m))[0];
            down(); to((sign * (q.x - a.spot.x)) / 3.2, (sign * (q.y - a.spot.y)) / 3.2); if (Math.random() < 0.5) up();
          }
          if (k === 'block' && a?.aim && a.held > 0.3 && !did) { did = true; down(); to(((a.aim.x - a.spot.x) * ((s.blocker.y - a.spot.y) / (a.aim.y - a.spot.y)) + off * 3) / 0.3, 0); }
          if (k === 'block' && did && g.drag && s.jumpIn !== null && s.jumpIn < off * 0.12) up();
          g.update(1 / 60);
        }
        if (g.screen !== 'over') { out.stuck++; continue; }
        if (g.match.winner === 'you') out.won++;
        out.you += g.match.score.you; out.cpu += g.match.score.cpu; out.perfect += g.stats.you.perfect; out.kills[0] += g.stats.you.kills; out.kills[1] += g.stats.cpu.kills;
      }
      return out;
    }, { level, drag, n });
    await p.waitForTimeout(200);
    if (shots) await p.screenshot({ path: `${shots}/over-${level}-${drag}.png` });
    await c.close();
    check(o.stuck === 0, `${n} matches on ${level}, drag ${drag}`, `won ${o.won}, points ${o.you}-${o.cpu}, ${(o.secs / o.rallies).toFixed(1)} s a rally, kills ${o.kills.join('-')}, ${JSON.stringify(o.ends)}`);
  };
  await Promise.all([play('rookie', 'swipe', 12), play('pro', 'swipe', 12), play('allpro', 'swipe', 12), play('pro', 'pull', 12)]);
  check(errors.length === 0, 'no errors', errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(fails.length ? `SMOKE FAILED: ${fails.join('; ')}` : 'SMOKE OK');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); console.log('SMOKE FAILED'); process.exit(1); });
