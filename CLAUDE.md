# CLAUDE.md

Beach volleyball POC: Vite + TypeScript + Canvas 2D, no runtime dependencies. Same conventions as the owner's football game (`ant-man21/footballgame`), which is where `font.ts` and `util.ts` were copied from. The owner tests on a phone and tunes by feel.

## Files (src/)
| File | Role |
|---|---|
| `sim.ts` | The rally, no DOM. Ball physics, touches, blocks, player movement, who's in control (`control`, `active`). Stepped by `update(dt)`. |
| `cpu.ts` | The computer's choices: serve, set, attack. |
| `skill.ts` | Difficulty levels (all the CPU tuning numbers). |
| `game.ts` | Screens, the one-finger input, slow motion (`pace()`), all drawing of a frame. |
| `art.ts` | Pixel art built in code: players (`POSES` skeletons), ball, beach, net, crowd. |
| `match.ts`, `settings.ts`, `config.ts` | Score, saved settings, sizes and colours. |

## Key ideas
- World is 180 x 320 px, 13.5 px a metre on the sand; height `z` is in metres and drawn up the screen at `ZM` px a metre. Canvas is 3x.
- Every touch computes a real launch (gravity 9.8) that lands where it was aimed, plus scatter inside the ring (`spread`). That alone gives about 1.2 s to aim a pass or a set.
- `Game.touchKey()` changes when the finger's job does; `steer()` then restarts the drag from where the finger is. That is the whole player-switch mechanism.
- The block's reach (`BLOCK_WIDE`) also sets how much sand is shaded; small changes swing the balance a lot.
- Long rallies slow everyone (`Sim.pace`), so they end.
- Imports use `.ts` endings so Node can run `sim.ts` directly in `scripts/balance.ts`.

## Checks
- `npm run build && npm run test:smoke`: the last line must be `SMOKE OK`. It also plays 12 matches per level with a bot that drags like a person.
- `scripts/balance.ts` after any gameplay change; run the levels side by side with `LEVEL=`. Rough targets (computer on both sides, pro): 35-50% of spikes kill, 2-3 net crossings, 8-9 s a rally.
