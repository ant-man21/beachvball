# CLAUDE.md

Beach volleyball POC: Vite + TypeScript + Canvas 2D, no runtime dependencies. Same conventions as the owner's football game (`ant-man21/footballgame`), which is where `font.ts` and `util.ts` were copied from. The owner tests on a phone and tunes by feel.

## Why it is the way it is
Two top-down versions were rejected on feel ("doesn't feel like beach volleyball, lack of timing or aiming"). In both, players jumped and swung by themselves and the finger only gave hints. So:
- **Side view.** Volleyball is about height; you have to see the ball drop, the jump and the net.
- **Nothing is hit unless the player hits it.** Never add an automatic touch for their team.
- One gesture for everything (press, drag, let go). No coach that stops the game, no per-touch modes to learn.
- The third version (side view, you make every hit) is the one they liked: "play feels volleyball", "timing and play feels good". Protect that. They then asked for depth, jump and float serves, and timing rings only in easy mode; and after that for a calm background, passes and sets that go wrong when mistimed ("chaotic like a normal game"), visible dives, and blocks you pick (1 line, 2 cross) so blocking is a chess match and not the way to score.
- Gen 1 art is a stand-in; they want far more detail later.

## Files (src/)
| File | Role |
|---|---|
| `sim.ts` | The rally, no DOM: ball flight, serves, contacts, blocks, the CPU, levels. Stepped by `update(dt)`. |
| `game.ts` | Screens, input, camera, slow motion, hit-stop, particles, cues, hints. |
| `body.ts` | Players: skeleton poses (`POSES`) that ease into each other, drawn every frame. |
| `scene.ts` | The camera (`sx`, `sy`, `near`), beach layers, sand and lines in perspective, net, ball, shadows. |
| `px.ts` | Pixel buffer: shaded limbs, ovals, dithering, outlines. |
| `sound.ts` | Synthesised sounds, no files. |
| `match.ts`, `settings.ts`, `config.ts` | Score, saved settings, sizes and colours. |

## Key ideas
- Units: `x` in metres along the court (net at 0, you at x < 0), `y` across it (far side negative, near side positive), `z` height in metres, `PX` art pixels a metre. The canvas is `W` wide; its height follows the phone.
- `Sim.plan` is who plays the ball next, how, and the best moment (`t`, `x`, `z`). The rings are drawn from it, `mode` says what the finger does, and `assign()` makes a new one after every contact.
- Drags: right/left is deeper/shorter, up/down is far/near side, pulling back past `SOFT` is a soft shot. For a set, back is higher and forward is quicker (`HIGH`, `QUICK`). All in `shotFor`.
- Serve: press tosses, let go hits, a toss you leave is caught. A float darts in the air (`dart`), a jump serve is hit as hard as still clears the net.
- Pass, set and serve are graded on time (`PERFECT`, `GOOD`, seconds). A spike is graded on where the ball is relative to the hitting hand, so a bad jump costs you too.
- `CONTACT` (sim) and `POSES` (body) must agree, or hands miss the ball on screen.
- `stray()` is the chaos: it pushes a mistimed pass or set the way the mistake would (early: at the net; late: short and wide), and adds more for a setter on the run, a low ball or a long set. Perfect goes where it was aimed.
- A dive (`lunge`) starts before the contact, only while you're holding, and the hands meet the ball in the air. It never hits the ball for you.
- `call` is each side's block: `wallY` puts the blocker on the ball's way to the line or across court, `cover` puts the digger behind the rest. Both sides learn the other's habits (`tells`), and good CPUs show one and take the other (`ai.fake`). Keep LINE and CROSS close in `feel.ts`, or the choice dies.
- A block is geometry: hands above the ball's path as it crosses the net. It covers `BLOCK_WIDE` either side, so you can hit round it. Only square and at the top of the jump is a stuff; the rest are touches that stay in play. Your perfect spikes (`crisp`) get through fingertips; without that, timing stops mattering on the harder levels.
- `Sim.habit` is where you've been hitting; their digger cheats that way.
- `Game.tempo()` slows time while your hitter hangs, on hard digs, and while their hitter is up.
- The camera hardly moves on purpose: one slow lean a side, a fixed zoom in the rally, and only the court shakes. The owner called the old one "crazy moving".
- Draw order: far to near within a side, and the net goes behind whichever side the camera is on.
- Rings, jump arrows and block shading are help (`Game.rings`): ROOKIE only unless the menu says otherwise. The aim line, its post and the mark on the sand always show.
- Each player is redrawn every frame into one of two canvases in turn, and `main.ts` cancels `touchstart`: the owner saw blue glitches on their phone. Nothing in the drawing reproduced it; the likely cause is the browser's long-press selection. Keep both.
- Long rallies tire legs (`legs`), so they end.
- Imports use `.ts` endings so Node can run `sim.ts` directly.

## Checks
- `npm run build && npm run test:smoke`: the last line must be `SMOKE OK`.
- `scripts/feel.ts` after any gameplay change; run the levels side by side with `LEVEL=`. Look for: "great timing" beats "poor timing", "aims at open sand" gets more kills than "always the same spot", "never blocks" and "digger left in a corner" cost points (blocking matters little on rookie), "always blocks line" and "cross" stay within about 10 of each other, stuffs are roughly a tenth of your points, "never touches it" wins nothing. Average should win roughly 70 / 58 / 42% of points (rookie / pro / all-pro).
- These measure balance, not feel. Only the owner's thumb settles feel: don't claim it feels good because the numbers do.
