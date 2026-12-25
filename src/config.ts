// Seen from the side and a little above. x runs along the court in metres with the net at 0
// (you're on the left, x < 0), y across it (far side negative), z is height. The canvas is W art pixels wide; its height follows
// the phone (see Game.resize).
export const W = 432;
export const PX = 40; // art pixels per metre

export const G = 9.8; // gravity, m/s²
export const HALF = 7; // each side of the court, m (a little short of the real 8)
export const WIDE = 3.6; // from the middle to each sideline, m (real: 4)
export const NET_TOP = 2.3;
export const BALL_R = 0.2;

export const C = {
  white: '#fff6e9', yellow: '#ffe14a', red: '#e8365e', ink: '#241432', plum: '#4a3560', dim: '#cbbfe0', orange: '#ff8a3c', green: '#7dffa0', hot: '#ff6b6b', sky: '#7fd4ff',
};
