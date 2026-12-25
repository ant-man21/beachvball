# beachvball

Two-on-two beach volleyball for a phone held upright: side view, pixel art, one finger, played in the browser. A playable test (POC) of the feel.

## How it plays
Your players run to the ball. **You make every hit.** It's one move throughout: press, drag to aim, let go at the right moment.

| Touch | Your finger |
|---|---|
| **Pass** | Hold, let go as the ring closes on the ball. Drag to steer it |
| **Set** | The same. Drag up for a higher set, forward or back to move it |
| **Spike** | Press to jump. Time slows while you hang: drag to aim, let go to swing |
| **Their ball** | Slide to move your digger |
| **Their spike** | Tap to jump and block |

- **Timing** decides how clean the hit is: perfect goes where you aimed, early or late sprays. A spike hit at the top of the jump is the hardest.
- **Aim** decides whether it scores. Down is steep, sideways is deep, up is a soft roll over the block.
- Look before you swing: if their blocker is up, go over; if their digger is deep, hit it short. Keep hitting the same spot and the digger waits there.
- Nobody saves you. Miss the ball and it drops.

**Spike practice** on the menu tosses you one set after another. Serves happen by themselves. Rally scoring, win by two.

## Develop
```sh
npm install
npm run dev                         # http://localhost:5173, also on your LAN for a phone
npm run build                       # type-check, then one self-contained file: dist/index.html
npm run test:smoke                  # plays dist/ on an emulated phone with real touches (needs Playwright)
LEVEL=pro node scripts/feel.ts 300  # plays rallies with different habits and compares them
```
