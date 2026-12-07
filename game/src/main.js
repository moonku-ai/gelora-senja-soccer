// Gelora Senja — boot and the one loop. Fixed 1/60 s simulation steps with an
// accumulator, rendering once per requestAnimationFrame. Screens: title, play,
// paused, over (full time is a world phase drawn over play).
//
// ?seed=N fixes the match RNG. ?shot=start|play|attack|goal|end (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { CONFIG } from './config.js';
import { createRandom } from './random.js';
import { createWorld, STEP } from './world.js';
import { createRenderer, SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_OVER } from './render.js';
import { createInput, ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, ACTION_MUTE } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const input = createInput(canvas);
const audio = createAudio();

function readJSON(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function writeJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be off (private windows): the game still plays.
  }
}

const settings = readJSON(CONFIG.settingsKey, { difficulty: 'santai', muted: false });
let difficultyKey = ['santai', 'pro', 'legenda'].includes(settings.difficulty) ? settings.difficulty : 'pro';
audio.setMuted(!!settings.muted);

let world = createWorld(seed, difficultyKey);
let screen = SCREEN_TITLE;
let best = readJSON(CONFIG.bestKey, null);

// Mouse position in CSS pixels, for title-screen buttons.
let mouseX = -1;
let mouseY = -1;
let clicked = null;
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouseX = e.clientX - r.left;
  mouseY = e.clientY - r.top;
});
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  clicked = { x: e.clientX - r.left, y: e.clientY - r.top };
  audio.resume();
});
window.addEventListener('keydown', () => audio.resume(), { once: true });

function resize() {
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
}
window.addEventListener('resize', resize);
resize();

// The game input hands the mouse click to the world as a world-space target.
input.screenToWorld = (cx, cy) => {
  const lay = renderer.layout();
  return { x: (cx - lay.ox) / lay.scale, y: (cy - lay.oy) / lay.scale };
};

// Debug handle for automated QA (read-only view of the live state).
window.__gelora = {
  get state() { return world.state; },
  get screen() { return screen; },
  start: () => startMatch(),
};

function bestText() {
  if (!best) return null;
  return `${best.label} · ${best.score} (tingkat ${best.difficulty})`;
}

function recordBest() {
  const st = world.state;
  const [h, a] = st.score;
  const label = st.result === 'win' ? 'Menang' : st.result === 'lose' ? 'Kalah' : 'Seri';
  const score = `${h}-${a}`;
  const rank = st.result === 'win' ? 3 : st.result === 'draw' ? 2 : 1;
  const cand = { label, score, difficulty: world.state.diff.label, rank, diff: h - a };
  if (!best || cand.rank > best.rank || (cand.rank === best.rank && cand.diff > best.diff)) {
    best = cand;
    writeJSON(CONFIG.bestKey, best);
  }
}

function startMatch() {
  world = createWorld(Math.floor(Math.random() * 4294967296), difficultyKey);
  screen = SCREEN_PLAY;
  status.textContent = 'Pertandingan dimulai. Garuda Senja melawan Elang Biru.';
  audio.resume();
  audio.setCrowd(world.state.crowd);
}

function ui() {
  return {
    minute: world.displayedMinute(),
    difficultyLabel: world.state.diff.label,
    difficultyKey,
    best: bestText(),
  };
}

function drainSfx() {
  const q = world.state.sfx;
  for (const name of q) {
    if (name === 'kick') audio.kick(0.6);
    else if (name === 'tackle') audio.tackle();
    else if (name === 'post') audio.post();
    else if (name === 'save') audio.saveCheer();
    else if (name === 'goal') audio.goalCheer();
    else if (name === 'whistle') audio.whistle(false);
    else if (name === 'whistleLong') audio.whistle(true);
  }
  q.length = 0;
  audio.setCrowd(world.state.crowd);
}

// ---- screenshot mode: no loop, just the staged scene -------------------
if (shot) {
  const valid = ['start', 'play', 'attack', 'goal', 'end'];
  const name = valid.includes(shot) ? shot : 'play';
  if (name === 'start') {
    // Title screen over the kickoff pose.
    renderer.draw(world.state, SCREEN_TITLE, ui());
    window.__shotReady = true;
  } else {
    stageShot(name, world, renderer, seed);
  }
} else {
  runGame();
}

function runGame() {
  let last = performance.now();
  let accumulator = 0;
  const MAX_FRAME = 0.25;
  let prevPhase = world.state.phase;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) screen = SCREEN_PAUSED;
  });

  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;

    const actions = input.takeActions();
    const click = clicked;
    clicked = null;

    // ---- screen-level input ----
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_CONFIRM) {
        audio.click();
        startMatch();
      } else if (click) {
        // Buttons are hit-tested against the layout the renderer drew last frame.
        let hit = false;
        if (lastUi.startBox && click.x >= lastUi.startBox.x && click.x <= lastUi.startBox.x + lastUi.startBox.w
          && click.y >= lastUi.startBox.y && click.y <= lastUi.startBox.y + lastUi.startBox.h) {
          audio.click();
          startMatch();
          hit = true;
        }
        // Difficulty cards are drawn fresh each frame; hit-test the last layout.
        if (!hit && lastUi.diffBoxes) {
          for (const b of lastUi.diffBoxes) {
            if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
              difficultyKey = b.key;
              settings.difficulty = difficultyKey;
              writeJSON(CONFIG.settingsKey, settings);
              world = createWorld(seed, difficultyKey);
              audio.click();
              hit = true;
              break;
            }
          }
        }
      }
      // Keys 1/2/3 pick difficulty (handled via keydown state in input? use actions: confirm only).
    } else if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) {
        if (world.state.phase === 'fulltime') { screen = SCREEN_TITLE; world = createWorld(seed, difficultyKey); }
        else { screen = SCREEN_PAUSED; status.textContent = 'Jeda.'; }
      } else if (actions & ACTION_RESTART) {
        if (world.state.phase === 'fulltime') { recordBest(); startMatch(); }
        else startMatch();
      } else if (world.state.phase === 'fulltime') {
        if (actions & ACTION_CONFIRM) { recordBest(); startMatch(); }
      }
    } else if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM) || click) {
        screen = SCREEN_PLAY;
        status.textContent = 'Lanjut bermain.';
      } else if (actions & ACTION_RESTART) startMatch();
    } else if (screen === SCREEN_OVER) {
      if (actions & (ACTION_RESTART | ACTION_CONFIRM)) startMatch();
      else if (actions & ACTION_PAUSE) { screen = SCREEN_TITLE; world = createWorld(seed, difficultyKey); }
    }

    if (actions & ACTION_MUTE) {
      settings.muted = !settings.muted;
      audio.setMuted(settings.muted);
      writeJSON(CONFIG.settingsKey, settings);
      status.textContent = settings.muted ? 'Suara mati.' : 'Suara hidup.';
    }
    // ---- simulation (only while playing) ----
    if (screen === SCREEN_PLAY && world.state.phase !== 'fulltime') {
      accumulator += elapsed;
      const gameInput = {
        direction: () => input.direction(),
        get sprint() { return input.sprint; },
        get shootHeld() { return input.shootHeld; },
        takeClick: () => input.takeClick(),
        takeActions: () => actions,
        screenToWorld: input.screenToWorld,
      };
      let guard = 0;
      while (accumulator >= STEP && guard < 8) {
        world.step(gameInput, STEP);
        accumulator -= STEP;
        guard++;
      }
      if (guard >= 8) accumulator = 0;
    } else if (screen === SCREEN_TITLE) {
      // Gentle idle: the kickoff pose breathes behind the menu.
      accumulator += elapsed;
      let guard = 0;
      while (accumulator >= STEP && guard < 2) {
        world.step(null, STEP);
        accumulator -= STEP;
        guard++;
      }
      if (guard >= 2) accumulator = 0;
    }

    // Phase transitions: announce + record the result once.
    if (world.state.phase !== prevPhase) {
      if (world.state.phase === 'fulltime') {
        recordBest();
        screen = SCREEN_OVER;
        status.textContent = `Pertandingan usai. ${HOME_NAME_SCORE()}.`;
      } else if (world.state.phase === 'halftime') {
        status.textContent = 'Babak pertama usai.';
      }
      prevPhase = world.state.phase;
    }
    drainSfx();

    lastUi = ui();
    renderer.draw(world.state, screen, lastUi);
  }

  let lastUi = ui();
  requestAnimationFrame(frame);
}

function HOME_NAME_SCORE() {
  const st = world.state;
  return `Garuda Senja ${st.score[0]}–${st.score[1]} Elang Biru`;
}
