// Gelora Senja — 5v5 street soccer. Every tunable number lives here so
// balance changes happen in one place. World units: the pitch is 1240 x 600,
// goals sit at x = +/-620 with a 140-wide mouth and 36 units of depth.
export const CONFIG = {
  pitchW: 1240,
  pitchH: 600,
  goalHalf: 70, // half-width of the goal mouth
  goalDepth: 36,
  postR: 6,

  playerR: 15,
  ballR: 10,

  // Movement (world units per second).
  walkSpeed: 255,
  sprintSpeed: 345,
  dribbleSpeed: 235,
  aiSpeed: 245,
  gkSpeed: 265,
  accel: 2400,
  friction: 6.5, // per-second velocity damping for players

  // Stamina: sprint drains, everything else regens.
  staminaMax: 100,
  staminaDrain: 26,
  staminaRegen: 15,
  sprintMin: 12, // need at least this much to start a sprint

  // Ball physics.
  ballFriction: 0.9, // exponential damping per second
  ballMaxSpeed: 980,
  ballBounce: 0.62, // post / crossbar restitution
  captureR: 26, // distance at which a player traps a loose ball
  dribbleOffset: 20, // ball sits this far ahead of its carrier

  // Shooting and passing.
  shotPower: 780,
  shotPowerMax: 980,
  chargeTime: 0.6, // seconds to reach full charge
  passPower: 520,
  passLead: 0.45, // seconds of receiver movement to lead
  tackleR: 30,
  tackleCooldown: 0.9,
  stealChance: 0.55,

  // Match clock: one displayed minute lasts this many real seconds.
  minuteSeconds: 2,
  halfMinutes: 45,
  goalCelebrateSeconds: 2.6,
  halftimeSeconds: 6,

  // Difficulty knobs, multiplied into the away AI.
  difficulty: {
    santai: { aiSpeed: 0.86, aiReact: 0.55, aiShotError: 90, gkReach: 0.8, gkReact: 0.5, stealChance: 0.5, label: 'Santai', hint: 'Lawan santai, pemanasan' },
    pro: { aiSpeed: 1.0, aiReact: 0.8, aiShotError: 55, gkReach: 1.0, gkReact: 0.75, stealChance: 0.55, label: 'Pro', hint: 'Lawan seimbang' },
    legenda: { aiSpeed: 1.12, aiReact: 1.0, aiShotError: 30, gkReach: 1.18, gkReact: 1.0, stealChance: 0.62, label: 'Legenda', hint: 'Tanpa ampun!' },
  },

  // Crowd excitement 0..100; goals and big saves pump it, time decays it.
  crowdDecay: 1.6,
  crowdGoal: 55,
  crowdSave: 22,
  crowdShot: 10,

  // Juice.
  shakeGoal: 9,
  shakeShot: 3.5,
  hitStopGoal: 0.09,
  particleCap: 420,

  bestKey: 'gelora-senja-best-v1',
  settingsKey: 'gelora-senja-settings-v1',
};

// Teams. Home always attacks the right-hand goal; the away side attacks left.
export const HOME = {
  name: 'Garuda Senja',
  short: 'GRD',
  primary: '#f4532a',
  secondary: '#ffb03a',
  dark: '#8f1d0c',
  kit: '#e8442a',
  shorts: '#ffffff',
};

export const AWAY = {
  name: 'Elang Biru',
  short: 'ELG',
  primary: '#2b7de9',
  secondary: '#7cc4ff',
  dark: '#0d2f66',
  kit: '#2b7de9',
  shorts: '#0d2f66',
};

// 5v5 formation anchors, as fractions of the pitch (0..1 across, 0..1 down),
// from the team's own goal. Index 0 is the goalkeeper.
export const FORMATION = [
  { x: 0.03, y: 0.5, role: 'Kiper' },
  { x: 0.26, y: 0.28, role: 'Bek' },
  { x: 0.26, y: 0.72, role: 'Bek' },
  { x: 0.52, y: 0.5, role: 'Gelandang' },
  { x: 0.74, y: 0.5, role: 'Penyerang' },
];

export const HOME_NAMES = ['Bimo', 'Raka', 'Dimas', 'Fajar', 'Arga'];
export const AWAY_NAMES = ['Lukman', 'Yoga', 'Tegar', 'Bara', 'Seno'];

// Commentary lines. Picked at random per event so repeats feel less canned.
export const CHEER_LINES = [
  'GOOOL! {team} membobol gawang!',
  'GOOOL! Stadion Gelora Senja meledak!',
  'GOOOL! {scorer} menuntaskannya dengan dingin!',
  'GOOOL! Tendangan keras tak terbendung!',
];
export const SAVE_LINES = [
  'Penyelamatan gemilang {keeper}!',
  '{keeper} terbang dan menepis bola!',
  'Kiper {keeper} membaca arah bola dengan sempurna!',
];
export const NEAR_LINES = [
  'Hampir saja! Bola membentur tiang!',
  'Tipis sekali! Bola meleset dari gawang!',
  'Peluang emas terbuang!',
];
