// The world is 180 x 320 pixels (portrait), like the football game. x runs across the
// court, y down the screen, and height (z) is in metres, drawn as "up the screen".
export const W = 180;
export const H = 320;
/** Canvas pixels per world pixel. */
export const HD = 3;

export const M = 13.5; // world px per metre along the sand: the 8 x 16 m court is 108 x 216 px
export const ZM = 7.6; // world px per metre of height
export const G = 9.8; // gravity, m/s²

export const COURT = { l: 36, r: 144, t: 78, b: 294 };
export const NET = 186; // the net's y
export const MID = 90; // the middle of the court
export const NET_TOP = 2.43; // metres
export const NET_BOTTOM = 1.4;

export const C = {
  white: '#fff1e8', yellow: '#ffec27', red: '#e8265e', blue: '#1b62d6', ink: '#2a1530', dim: '#c9b6cf', plum: '#5d4364', orange: '#ff8a3c',
};
