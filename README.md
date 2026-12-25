# beachvball

Two-on-two beach volleyball for a phone held upright: pixel art, one finger, played in the browser. A playable test (POC) of the feel, reusing ideas and code from the football game.

## How it plays
Serves happen by themselves. After that there's one job at a time, and the bar along the bottom says which:

| Job | Your finger | The choice |
|---|---|---|
| **Pass** | Tap as the ring closes on the ball | Better timing gives a higher, harder attack and makes their blocker guess |
| **Set** | Drag left, up or right | Three spots along the net. Red is where their blocker is heading, so go somewhere else |
| **Spike** | Drag to aim, let go to lock it in | Let go fast: wild, but a surprise. Hold: accurate, but their defender reads it and goes there |
| **Block** (they have it) | Drag the dark patch, let go to jump | The orange ring is where they're aiming. Your defender covers the sand your blocker doesn't |

- Aim a spike into their dark patch and it loops over the block instead: safe, but slower.
- Hitting the same spot over and over makes their defender lean that way.
- Miss a job and your team still plays the ball, just worse.
- The **coach** stops the game the first two times each job comes up and shows you. Turn it off, or start it over, in the menu.
- **DRAG** in the menu switches between dragging toward the target and pulling back like the football game.

Rally scoring, win by two.

## Develop
```sh
npm install
npm run dev                            # http://localhost:5173, also on your LAN for a phone
npm run build                          # type-check, then one self-contained file: dist/index.html
npm run test:smoke                     # plays dist/ on an emulated phone with real touches (needs Playwright)
LEVEL=pro node scripts/tactics.ts 400  # plays thousands of rallies with different tactics and compares them
```
