# beachvball

Two-on-two beach volleyball for a phone held upright: pixel art, one finger, played in the browser. A first playable test (POC) of the feel, reusing ideas and code from the football game.

## How it plays
One finger does everything, and what it does follows the ball:

- **They have it:** drag anywhere to move your defender. The dark patch is what your blocker covers, so stand in the open sand. The orange arrow is where their hitter is looking (usually where it's going).
- **It's coming to you:** drag to aim the next touch while the ball is still in the air. It's used when the ball gets there, whether or not you've let go.
- **Pass, set, spike:** control jumps to whoever plays the ball next (yellow arrow), and the aim starts fresh from wherever your finger is.
  - Set: sideways picks the spot along the net, down (or up, when pointing) picks the height.
  - Spike: time slows at the top of the jump. Aim at open sand and let go when the ring flashes for a PERFECT hit. Aim into the dark patch and it loops over the block instead.
- **Don't touch anything** and your team still plays the ball, just less accurately.

Players run to the ball on their own. Rally scoring, win by two.

Two ways to aim (menu or pause): **PULL BACK** (slingshot, like the football game) and **POINT AT IT** (the target sits just above your finger).

## Develop
```sh
npm install
npm run dev                            # http://localhost:5173, also on your LAN for a phone
npm run build                          # type-check, then one self-contained file: dist/index.html
npm run test:smoke                     # plays dist/ on an emulated phone with real touches (needs Playwright)
LEVEL=pro node scripts/balance.ts 800  # auto-plays rallies with no screen and reports how they end
```
