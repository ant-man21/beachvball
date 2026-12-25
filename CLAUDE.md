# CLAUDE.md

Beach volleyball POC: Vite + TypeScript + Canvas 2D, no runtime dependencies. Same conventions as the owner's football game (`ant-man21/footballgame`), which is where `font.ts` and `util.ts` were copied from. The owner tests on a phone and tunes by feel.

## Files (src/)
| File | Role |
|---|---|
| `sim.ts` | The rally, no DOM. Ball physics, touches, blocks, player movement, who's in control (`control`, `active`). Stepped by `update(dt)`. |
| `cpu.ts` | The computer's choices: serve, set, attack. |
| `skill.ts` | Difficulty levels (all the CPU tuning numbers) and your own team (`YOU`). |
| `game.ts` | Screens, the one-finger input, the coach (`lesson`), all drawing of a frame. |
| `art.ts` | Pixel art built in code: players (`POSES` skeletons), ball, beach, net, crowd. |
| `match.ts`, `settings.ts`, `config.ts` | Score, saved settings, sizes and colours. |

## Controls (what the owner asked for)
Pass = a timing tap. Set and spike = drags. No serving. Block = drag the covered sand, let go to jump; the defender places himself (`Sim.cover`). One job at a time, always named on screen.

## Key ideas
- World is 180 x 320 px, 13.5 px a metre on the sand; height `z` is in metres and drawn up the screen at `ZM` px a metre. Canvas is 3x.
- Every touch computes a real launch (gravity 9.8) that lands where it was aimed, plus scatter inside the ring (`spread`).
- `Sim.flow` (0..1) is how good the pass was. It sets hit height, power and ring size. Height matters most: from 3.0 m a hit has to loop to clear the tape, so extra power does nothing.
- `Attack.held` is how long an aim has been shown. It tightens the ring (`hitRing`) and lets the defender read it (`readOn`). Moving the aim more than `NEW_AIM` starts it over, which is how a fake works.
- `Sim.lean` is where their blocker heads after your pass; the set targets are coloured from it.
- A ball that would only drop into the net still belongs to the side that hit it (`clearsNet`). Judging by where it lands handed 1 set in 10 to the other team.
- `Game.touchKey()` changes when the finger's job does. `steer()` then restarts the drag from where the finger is, except a drag begun early (`drag.next`), which counts for the next job.
- Long rallies slow everyone (`Sim.pace`), so they end.
- Imports use `.ts` endings so Node can run `sim.ts` directly.

## Checks
- `npm run build && npm run test:smoke`: the last line must be `SMOKE OK`. It uses the coach with real touches, then plays 12 matches per level with a bot that taps and drags.
- `scripts/tactics.ts` after any gameplay change; run the levels side by side with `LEVEL=`. What to look for: every tactic matters and none wins everything. "Sets away" beats "sets into block", "great timing" beats "bad timing", "same corner" and "no block" cost points, "never touches it" wins about nothing. A normal person should win roughly 70 / 55 / 42% of points (rookie / pro / all-pro), at 7-10 s a rally.
- Test bots must decide like a person. Two that tapped only before contact, and picked a set before the blocker moved, made good rules look broken.
