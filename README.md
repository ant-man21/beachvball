# beachvball

Two-on-two beach volleyball for a phone held upright: side view with a court that has depth, pixel art, one finger, played in the browser. A playable test (POC) of the feel.

## How it plays
Your players run to the ball. **You make every hit.** It's one move throughout: press, drag to aim, let go at the right moment.

| Touch | Your finger |
|---|---|
| **Serve** | Pick FLOAT or JUMP. Press to toss, drag to aim, let go to hit |
| **Pass** | Hold, let go as the ball arrives. Drag to steer it. Hold and they'll dive for one that's out of reach |
| **Set** | The same. Drag up or down to slide it along the net, back for a high set, forward for a quick one |
| **Spike** | Press to jump. Time slows while you hang: drag to aim, let go to swing |
| **Their ball** | Pick your block: **1 LINE** or **2 CROSS**. Your digger covers the rest; slide any way to move them |
| **Their spike** | Tap to jump and block |

- The court has depth. Drag right for deep, left for short, up for the far side, down for the near side. Pull well back for a soft shot over the block.
- **Timing** decides how clean the hit is: perfect goes where you aimed and punches through a block, early or late sprays. A spike hit at the top of the jump is the hardest.
- Mistimed passes and sets go wrong. Too soon and a pass shoots at the net, a set drifts tight or over it. Too late and they hang back and wander. A bad pass makes a bad set.
- **Blocking is a guessing game.** They see your blocker and hit the other way, and learn what you like to call, so mix it up or switch late. They do the same to you: read their blocker before you swing. Only a square, well-timed block stuffs the ball; otherwise it's a touch your digger can chase.
- A quick set beats their block up but gives your hitter less time. A high one gives everyone time.
- **Aim** decides whether it scores. Look before you swing: hit round the blocker or over them, and away from the digger. Keep hitting the same spot and the digger waits there.
- A **float** serve wobbles, so it's hard to pass. A **jump** serve is fast and harder to time.
- Nobody saves you. Miss the ball and it drops.
- The **timing rings**, and the shading that shows what a block covers, are on ROOKIE only. TIMING RINGS on the menu turns both on or off everywhere.

**Spike practice** on the menu tosses you one set after another. You serve first. Rally scoring, win by two.

## Develop
```sh
npm install
npm run dev                         # http://localhost:5173, also on your LAN for a phone
npm run build                       # type-check, then one self-contained file: dist/index.html
npm run test:smoke                  # plays dist/ on an emulated phone with real touches (needs Playwright)
LEVEL=pro node scripts/feel.ts 300  # plays rallies with different habits and compares them
```

## Deploy
Every push to `main` builds the game and puts it on GitHub Pages (`.github/workflows/deploy.yml`): https://ant-man21.github.io/beachvball/
