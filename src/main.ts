// The canvas, the finger and the frame loop.
import { H, HD, W } from './config.ts';
import { Game } from './game.ts';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
canvas.width = W * HD;
canvas.height = H * HD;

const game = new Game();
(window as unknown as { __game: Game }).__game = game; // a handle for tests

function fit(): void {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${Math.floor(W * s)}px`;
  canvas.style.height = `${Math.floor(H * s)}px`;
}
fit();
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 100));

const world = (e: PointerEvent) => {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
};
// The whole page is the touch pad, so a thumb can rest off the edge of the picture.
let finger: number | null = null;
window.addEventListener('pointerdown', (e) => {
  if (finger !== null) return; // extra fingers do nothing
  finger = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  game.pointerDown(world(e));
  e.preventDefault();
});
window.addEventListener('pointermove', (e) => { if (e.pointerId === finger) game.pointerMove(world(e)); });
window.addEventListener('pointerup', (e) => { if (e.pointerId === finger) { finger = null; game.pointerUp(world(e)); } });
window.addEventListener('pointercancel', (e) => { if (e.pointerId === finger) { finger = null; game.pointerLost(); } });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('visibilitychange', () => { if (document.hidden && game.screen === 'play') game.paused = true; });

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  game.update(dt);
  game.render(ctx);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
