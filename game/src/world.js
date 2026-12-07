// Gelora Senja — world: physics, AI, match flow. One fixed-step update
// (1/60 s) drives everything; rendering only reads this state.
//
// Sides: HOME attacks the right goal (+x), AWAY attacks the left (-x).
// A match is two 45-minute halves; one displayed minute is CONFIG.minuteSeconds
// real seconds, so a full match lasts about three real minutes.
import { CONFIG, HOME, AWAY, FORMATION, HOME_NAMES, AWAY_NAMES, CHEER_LINES, SAVE_LINES, NEAR_LINES } from './config.js';
import { createRandom, pick, range, clamp, lerp, dist2, angleTo } from './random.js';

export const STEP = 1 / 60;

function makePlayer(team, idx, rng) {
  const f = FORMATION[idx];
  const names = team === 0 ? HOME_NAMES : AWAY_NAMES;
  return {
    team, idx,
    role: f.role,
    name: names[idx],
    number: team === 0 ? [1, 4, 3, 8, 9][idx] : [1, 2, 5, 6, 10][idx],
    x: 0, y: 0, vx: 0, vy: 0,
    face: team === 0 ? 0 : Math.PI,
    stamina: CONFIG.staminaMax,
    tackleCd: 0,
    think: 0,
    tx: 0, ty: 0, // current AI target
    mode: 'anchor',
    dive: 0, // goalkeeper dive timer
    sprinting: false,
    kickFlash: 0,
  };
}

export function createWorld(seed, difficultyKey) {
  const rng = createRandom(seed >>> 0 || 1);
  const diff = CONFIG.difficulty[difficultyKey] || CONFIG.difficulty.pro;
  const W = CONFIG.pitchW;
  const H = CONFIG.pitchH;

  const state = {
    rng, diff, difficultyKey,
    phase: 'kickoff', // kickoff | play | goal | halftime | fulltime | deadball
    phaseT: 0,
    half: 1,
    clockSec: 0, // real seconds of play elapsed in this half
    score: [0, 0],
    stats: {
      shots: [0, 0], onTarget: [0, 0], saves: [0, 0],
      possSec: [0, 0], corners: [0, 0], tackles: [0, 0],
    },
    players: [],
    ball: { x: 0, y: 0, vx: 0, vy: 0, carrier: null, lastTouch: 0, coolPlayer: null, coolT: 0 },
    controlled: 4, // index into players[] of the home player the human drives
    crowd: 35,
    commentary: [],
    particles: [],
    floats: [],
    shake: 0,
    hitStop: 0,
    charge: 0, // shot charge 0..1 while Space is held
    charging: false,
    deadBall: null, // { type, team, x, y, timer }
    goalScorer: null,
    kickoffTeam: 0,
    result: null, // 'win' | 'lose' | 'draw' once full time
    events: [], // { type, team, text, minute } for the dossier/stats
    sfx: [], // sound names queued this step; main.js drains and plays them
  };

  for (let t = 0; t < 2; t++) {
    for (let i = 0; i < 5; i++) state.players.push(makePlayer(t, i, rng));
  }

  function anchorOf(p) {
    const f = FORMATION[p.idx];
    const ax = p.team === 0 ? (f.x - 0.5) * W : (0.5 - f.x) * W;
    const ay = (f.y - 0.5) * H;
    return { x: ax, y: ay };
  }

  function placeKickoff(team) {
    for (const p of state.players) {
      const a = anchorOf(p);
      p.x = a.x; p.y = a.y; p.vx = 0; p.vy = 0;
      p.face = p.team === 0 ? 0 : Math.PI;
      p.tackleCd = 0; p.dive = 0;
    }
    // Kickoff team's striker stands on the ball.
    const fw = state.players.find((p) => p.team === team && p.idx === 4);
    fw.x = team === 0 ? -24 : 24;
    fw.y = 0;
    const mf = state.players.find((p) => p.team === team && p.idx === 3);
    mf.x = team === 0 ? -70 : 70;
    mf.y = 30;
    state.ball.x = 0; state.ball.y = 0; state.ball.vx = 0; state.ball.vy = 0;
    state.ball.carrier = fw;
    state.ball.lastTouch = team;
    state.kickoffTeam = team;
  }

  function say(text) {
    state.commentary.unshift({ text, t: 0 });
    if (state.commentary.length > 3) state.commentary.length = 3;
  }

  function sfx(name) {
    state.sfx.push(name);
  }

  function addFloat(x, y, text, color) {
    state.floats.push({ x, y, text, color: color || '#ffffff', t: 0, life: 1.4 });
    if (state.floats.length > 12) state.floats.shift();
  }

  function burst(x, y, n, colors, speed, life, size, grav) {
    for (let i = 0; i < n; i++) {
      if (state.particles.length >= CONFIG.particleCap) return;
      const a = rng() * Math.PI * 2;
      const s = range(rng, speed * 0.3, speed);
      state.particles.push({
        x, y,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.25,
        life: range(rng, life * 0.6, life), t: 0,
        color: pick(rng, colors), size: range(rng, size * 0.6, size * 1.4),
        grav: grav || 0,
      });
    }
  }

  function goalX(team) { return team === 0 ? W / 2 : -W / 2; } // goal the team attacks
  function ownGoalX(team) { return team === 0 ? -W / 2 : W / 2; }

  function distToGoal(x, y, team) {
    return Math.hypot(goalX(team) - x, y);
  }

  function isControlled(p) {
    return state.players[state.controlled] === p;
  }

  // ---- ball handling -------------------------------------------------
  function releaseBall(p, vx, vy, power) {
    state.ball.carrier = null;
    state.ball.vx = vx;
    state.ball.vy = vy;
    state.ball.lastTouch = p.team;
    // The passer cannot instantly re-trap their own release.
    state.ball.coolPlayer = p;
    state.ball.coolT = 0.12;
    p.kickFlash = 0.18;
    burst(p.x, p.y, 4, ['#ffffff', '#e8e4d8'], 90, 0.35, 3, 0);
  }

  function shoot(p, tx, ty, power) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const sp = lerp(CONFIG.shotPower, CONFIG.shotPowerMax, clamp(power, 0, 1));
    state.stats.shots[p.team]++;
    // On-target if the shot line crosses the goal line inside the mouth.
    const gx = goalX(p.team);
    const t = (gx - p.x) / dx;
    const yAtGoal = p.y + dy * t;
    const onTarget = t > 0 && Math.abs(yAtGoal) < CONFIG.goalHalf - 4;
    if (onTarget) state.stats.onTarget[p.team]++;
    releaseBall(p, (dx / len) * sp, (dy / len) * sp, power);
    sfx('kick');
    state.shake = Math.max(state.shake, CONFIG.shakeShot);
    return onTarget;
  }

  function passTo(p, target) {
    const leadX = target.x + target.vx * CONFIG.passLead;
    const leadY = target.y + target.vy * CONFIG.passLead;
    const dx = leadX - p.x;
    const dy = leadY - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const sp = Math.min(CONFIG.passPower + len * 0.55, 780);
    releaseBall(p, (dx / len) * sp, (dy / len) * sp, 0.4);
    sfx('kick');
  }

  function bestPassTarget(p) {
    let best = null;
    let bestScore = -Infinity;
    for (const q of state.players) {
      if (q.team !== p.team || q === p) continue;
      const fwd = (q.x - p.x) * (p.team === 0 ? 1 : -1);
      let nearestOpp = Infinity;
      for (const o of state.players) {
        if (o.team === p.team) continue;
        nearestOpp = Math.min(nearestOpp, Math.hypot(o.x - q.x, o.y - q.y));
      }
      const score = fwd * 1.2 + nearestOpp * 0.9 - Math.hypot(q.x - p.x, q.y - p.y) * 0.25 + (q.idx === 4 ? 30 : 0);
      if (score > bestScore) { bestScore = score; best = q; }
    }
    return best;
  }

  // ---- restarts -------------------------------------------------------
  function startDeadBall(type, team, x, y) {
    state.phase = 'deadball';
    state.phaseT = 0;
    state.deadBall = { type, team, x, y, timer: 1.1 };
    if (type === 'corner') state.stats.corners[team]++;
    if (type === 'throw') say(`Lemparan ke dalam untuk ${team === 0 ? HOME.name : AWAY.name}.`);
    if (type === 'corner') say(`Tendangan sudut untuk ${team === 0 ? HOME.name : AWAY.name}!`);
    if (type === 'goalkick') say(`Tendangan gawang untuk ${team === 0 ? HOME.name : AWAY.name}.`);
    // Nearest player of the possessing team takes the restart.
    let best = null;
    let bd = Infinity;
    for (const p of state.players) {
      if (p.team !== team) continue;
      const d = dist2(p.x, p.y, x, y);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) {
      best.x = clamp(x + (team === 0 ? -26 : 26), -W / 2 + 20, W / 2 - 20);
      best.y = clamp(y, -H / 2 + 20, H / 2 - 20);
      best.vx = 0; best.vy = 0;
      state.ball.x = x; state.ball.y = y; state.ball.vx = 0; state.ball.vy = 0;
      state.ball.carrier = null;
      state.deadBall.taker = best;
    }
  }

  function resumeFromDeadBall() {
    const db = state.deadBall;
    state.deadBall = null;
    state.phase = 'play';
    if (db.type === 'goalkick') {
      // Goalkeeper boots it long upfield.
      const gk = state.players.find((p) => p.team === db.team && p.idx === 0);
      state.ball.carrier = gk;
      const target = bestPassTarget(gk) || state.players.find((p) => p.team === db.team && p.idx === 3);
      if (target) passTo(gk, target);
    } else if (db.taker) {
      state.ball.carrier = db.taker;
    }
  }

  // ---- goals / clock --------------------------------------------------
  function onGoal(team) {
    state.score[team]++;
    state.phase = 'goal';
    state.phaseT = 0;
    const scorer = state.ball.lastTouch === team
      ? state.players.find((p) => p.team === team && p.idx === 4)
      : null;
    state.goalScorer = scorer;
    state.crowd = Math.min(100, state.crowd + CONFIG.crowdGoal);
    state.shake = CONFIG.shakeGoal;
    state.hitStop = CONFIG.hitStopGoal;
    const line = pick(rng, CHEER_LINES)
      .replace('{team}', team === 0 ? HOME.name : AWAY.name)
      .replace('{scorer}', scorer ? scorer.name : 'sang penyerang');
    say(line);
    state.events.push({ type: 'goal', team, minute: displayedMinute() });
    sfx('goal');
    addFloat(0, 150, 'GOOOL!', '#ffd94a');
    const gx = goalX(team);
    burst(gx, 0, 90, ['#ffd94a', '#f4532a', '#ffffff', '#7cc4ff', '#37d67a'], 320, 1.6, 5, 320);
    burst(gx, -60, 40, ['#ffd94a', '#ffffff'], 260, 1.3, 4, 300);
    burst(gx, 60, 40, ['#f4532a', '#ffffff'], 260, 1.3, 4, 300);
  }

  function displayedMinute() {
    const base = state.half === 1 ? 0 : 45;
    return Math.min(90, base + Math.floor(state.clockSec / CONFIG.minuteSeconds) + 1);
  }

  function endHalf() {
    if (state.half === 1) {
      state.half = 2;
      state.clockSec = 0;
      state.phase = 'halftime';
      state.phaseT = 0;
      say('Babak pertama usai. Istirahat sejenak.');
      sfx('whistle');
      state.events.push({ type: 'halftime', minute: 45 });
    } else {
      state.phase = 'fulltime';
      state.phaseT = 0;
      const [h, a] = state.score;
      state.result = h > a ? 'win' : h < a ? 'lose' : 'draw';
      sfx('whistleLong');
      say(h > a ? 'Peluit panjang! Garuda Senja menang!' : h < a ? 'Peluit panjang! Elang Biru menang.' : 'Peluit panjang! Pertandingan berakhir imbang.');
      state.events.push({ type: 'fulltime', minute: 90 });
    }
  }

  // ---- AI --------------------------------------------------------------
  function aiThink(p, dt) {
    p.think -= dt;
    if (p.think > 0) return;
    p.think = 0.16 / state.diff.aiReact;
    const ball = state.ball;
    const carrier = ball.carrier;
    const myGoal = ownGoalX(p.team);
    const oppGoal = goalX(p.team);
    const anchor = anchorOf(p);

    // Support shift: the whole shape leans toward the ball.
    const sx = clamp(anchor.x + (ball.x - anchor.x) * 0.22, -W / 2 + 30, W / 2 - 30);
    const sy = clamp(anchor.y + (ball.y - anchor.y) * 0.18, -H / 2 + 30, H / 2 - 30);

    // A goalkeeper WITH the ball falls through to the carrier logic below
    // (clear it upfield) instead of standing on his line holding it.
    if (p.idx === 0 && carrier !== p) {
      // Goalkeeper: hold the line, track the ball, rush loose balls nearby —
      // and rush an opposing carrier who dribbles into the box.
      const danger = Math.abs(ball.x - myGoal) < 260 && (!carrier || carrier.team !== p.team);
      if (carrier && carrier.team !== p.team && Math.abs(carrier.x - myGoal) < 260) {
        p.tx = carrier.x; p.ty = carrier.y; p.mode = 'rush';
      } else if (!carrier && Math.abs(ball.x - myGoal) < 200) {
        p.tx = ball.x; p.ty = ball.y; p.mode = 'chase';
      } else if (danger) {
        p.tx = myGoal + (p.team === 0 ? 26 : -26);
        p.ty = clamp(ball.y * 0.42, -CONFIG.goalHalf + 10, CONFIG.goalHalf - 10);
        p.mode = 'gk';
      } else {
        p.tx = myGoal + (p.team === 0 ? 26 : -26);
        p.ty = clamp(ball.y * 0.3, -50, 50);
        p.mode = 'gk';
      }
      return;
    }

    if (carrier === p) {
      // I have the ball. Defenders and the keeper clear it at once from their
      // own third instead of dribbling into pressure — a won ball that stays
      // in the box gets tackled back within a second.
      const ownThird = Math.abs(p.x - ownGoalX(p.team)) < 380;
      if ((p.idx === 0 || p.idx === 1 || p.idx === 2) && ownThird) {
        const target = bestPassTarget(p);
        if (target) { passTo(p, target); p.mode = 'clear'; return; }
      }
      // Dribble at goal, pass if pressed, shoot in range.
      const dGoal = distToGoal(p.x, p.y, p.team);
      let presser = null;
      let pd = Infinity;
      for (const o of state.players) {
        if (o.team === p.team) continue;
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        if (d < pd) { pd = d; presser = o; }
      }
      if (dGoal < 330 && Math.abs(p.y) < 190) {
        // Shoot, with difficulty-scaled error.
        const err = range(rng, -state.diff.aiShotError, state.diff.aiShotError);
        shoot(p, oppGoal, clamp(err, -CONFIG.goalHalf + 8, CONFIG.goalHalf - 8), 0.75);
        p.mode = 'shoot';
        return;
      }
      if (presser && pd < 64) {
        const target = bestPassTarget(p);
        if (target) { passTo(p, target); p.mode = 'pass'; return; }
      }
      // Dribble: toward goal, steering around the nearest opponent.
      let dx = oppGoal - p.x;
      let dy = -p.y * 0.6;
      if (presser && pd < 110) {
        const away = angleTo(presser.x, presser.y, p.x, p.y);
        dx += Math.cos(away) * 160;
        dy += Math.sin(away) * 160;
      }
      const len = Math.hypot(dx, dy) || 1;
      p.tx = p.x + (dx / len) * 120;
      p.ty = p.y + (dy / len) * 120;
      p.mode = 'dribble';
      return;
    }

    if (!carrier) {
      // Loose ball: the nearest outfielder chases it.
      let nearest = null;
      let nd = Infinity;
      for (const q of state.players) {
        if (q.team !== p.team || q.idx === 0) continue;
        const d = Math.hypot(q.x - ball.x, q.y - ball.y);
        if (d < nd) { nd = d; nearest = q; }
      }
      if (nearest === p) { p.tx = ball.x; p.ty = ball.y; p.mode = 'chase'; }
      else { p.tx = sx; p.ty = sy; p.mode = 'anchor'; }
      return;
    }

    if (carrier.team === p.team) {
      // Teammate has it: support — one ahead, one wide, the rest hold shape.
      if (p.idx === 4) {
        p.tx = clamp(carrier.x + (p.team === 0 ? 130 : -130), -W / 2 + 40, W / 2 - 40);
        p.ty = clamp(carrier.y * 0.4, -H / 2 + 40, H / 2 - 40);
        p.mode = 'support';
      } else if (p.idx === 3) {
        p.tx = clamp(carrier.x - (p.team === 0 ? 90 : -90), -W / 2 + 40, W / 2 - 40);
        p.ty = clamp(carrier.y + (carrier.y > 0 ? -90 : 90), -H / 2 + 40, H / 2 - 40);
        p.mode = 'support';
      } else {
        p.tx = sx; p.ty = sy; p.mode = 'anchor';
      }
      return;
    }

    // Opponent has it: nearest presses, second cuts the lane, rest fall back.
    let press = null;
    let second = null;
    let d1 = Infinity;
    let d2 = Infinity;
    for (const q of state.players) {
      if (q.team !== p.team || q.idx === 0) continue;
      const d = Math.hypot(q.x - carrier.x, q.y - carrier.y);
      if (d < d1) { d2 = d1; second = press; d1 = d; press = q; }
      else if (d < d2) { d2 = d; second = q; }
    }
    if (press === p) {
      // Chase the carrier itself, not a point far ahead of it: a lead longer
      // than tackle range makes the presser ride ahead of the carrier forever
      // and never get close enough to tackle.
      p.tx = carrier.x + carrier.vx * 0.06;
      p.ty = carrier.y + carrier.vy * 0.06;
      p.mode = 'press';
    } else if (second === p) {
      // In the final third the second defender presses too; further out it
      // cuts the passing lane toward the goal instead.
      if (Math.abs(carrier.x - oppGoal) < 380) {
        p.tx = carrier.x + carrier.vx * 0.06;
        p.ty = carrier.y + carrier.vy * 0.06;
        p.mode = 'press';
      } else {
        p.tx = (carrier.x + oppGoal) / 2;
        p.ty = clamp(carrier.y * 0.7, -H / 2 + 40, H / 2 - 40);
        p.mode = 'lane';
      }
    } else {
      p.tx = sx; p.ty = sy; p.mode = 'anchor';
    }
  }

  function steerPlayer(p, dt, tx, ty, maxSpeed, chase) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 4) {
      p.vx *= Math.max(0, 1 - CONFIG.friction * dt);
      p.vy *= Math.max(0, 1 - CONFIG.friction * dt);
      return;
    }
    // Chasers run at full speed: arrival damping would make them hover just
    // outside tackle range while the carrier runs away from them.
    const sp = chase ? maxSpeed : Math.min(maxSpeed, d * 4);
    p.vx += ((dx / d) * sp - p.vx) * Math.min(1, CONFIG.accel * dt / Math.max(1, sp));
    p.vy += ((dy / d) * sp - p.vy) * Math.min(1, CONFIG.accel * dt / Math.max(1, sp));
    p.face = Math.atan2(dy, dx);
  }

  function tryTackle(def, carrier) {
    if (def.tackleCd > 0) return;
    if (carrier.protectT > 0) return;
    const d = Math.hypot(def.x - carrier.x, def.y - carrier.y);
    if (d > CONFIG.tackleR) return;
    def.tackleCd = CONFIG.tackleCooldown;
    state.stats.tackles[def.team]++;
    sfx('tackle');
    const chance = state.diff.stealChance * (isControlled(def) ? 1.25 : 1) * (def.idx === 0 ? 1.3 : 1);
    if (rng() < chance) {
      // Clean tackle: the tackler takes the ball at once, and cannot be
      // tackled back for a beat, so a tackle genuinely changes possession.
      state.ball.carrier = def;
      state.ball.lastTouch = def.team;
      state.ball.vx = def.vx;
      state.ball.vy = def.vy;
      def.protectT = 0.4;
      burst(carrier.x, carrier.y, 6, ['#ffffff', '#cfd6dd'], 120, 0.4, 3, 0);
    }
  }

  // ---- main update ------------------------------------------------------
  function step(input, dt) {
    // Particles, floats, commentary and shake always age.
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.t += dt;
      if (pt.t >= pt.life) { state.particles.splice(i, 1); continue; }
      pt.vy += pt.grav * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.max(0, 1 - 1.4 * dt);
    }
    for (let i = state.floats.length - 1; i >= 0; i--) {
      const f = state.floats[i];
      f.t += dt;
      if (f.t >= f.life) state.floats.splice(i, 1);
    }
    for (const c of state.commentary) c.t += dt;
    state.commentary = state.commentary.filter((c) => c.t < 4.5);
    state.shake = Math.max(0, state.shake - dt * 26);
    state.crowd = Math.max(18, state.crowd - CONFIG.crowdDecay * dt);

    if (state.hitStop > 0) {
      state.hitStop -= dt;
      return;
    }

    if (state.phase === 'kickoff') {
      state.phaseT += dt;
      if (state.phaseT >= 1.0) { state.phase = 'play'; state.phaseT = 0; sfx('whistle'); }
      return;
    }
    if (state.phase === 'goal') {
      state.phaseT += dt;
      if (state.phaseT >= CONFIG.goalCelebrateSeconds) {
        // The conceding team kicks off: lastTouch is the scoring team.
        placeKickoff(1 - state.ball.lastTouch);
        state.phase = 'kickoff';
        state.phaseT = 0;
      }
      return;
    }
    if (state.phase === 'halftime') {
      state.phaseT += dt;
      if (state.phaseT >= CONFIG.halftimeSeconds) {
        placeKickoff(1); // away kicks off the second half
        state.phase = 'kickoff';
        state.phaseT = 0;
      }
      return;
    }
    if (state.phase === 'fulltime') {
      state.phaseT += dt;
      return;
    }
    if (state.phase === 'deadball') {
      state.phaseT += dt;
      const db = state.deadBall;
      if (db) {
        db.timer -= dt;
        // Everyone drifts back toward shape during the stoppage.
        for (const p of state.players) {
          if (p === db.taker) continue;
          const a = anchorOf(p);
          p.x = lerp(p.x, a.x, dt * 1.2);
          p.y = lerp(p.y, a.y, dt * 1.2);
        }
        if (db.timer <= 0) resumeFromDeadBall();
      }
      return;
    }

    // ---- phase 'play' ----
    state.clockSec += dt;
    if (state.ball.coolT > 0) {
      state.ball.coolT -= dt;
      if (state.ball.coolT <= 0) state.ball.coolPlayer = null;
    }
    if (state.clockSec >= CONFIG.halfMinutes * CONFIG.minuteSeconds) endHalf();
    if (state.phase !== 'play') return;

    const ball = state.ball;
    const carrier = ball.carrier;

    // Possession clock.
    if (carrier) state.stats.possSec[carrier.team] += dt;

    // Auto-switch control to the home outfielder nearest the ball.
    if (!carrier || carrier.team === 1) {
      let best = null;
      let bd = Infinity;
      for (const p of state.players) {
        if (p.team !== 0 || p.idx === 0) continue;
        const d = dist2(p.x, p.y, ball.x, ball.y);
        if (d < bd) { bd = d; best = p; }
      }
      if (best) state.controlled = state.players.indexOf(best);
    } else if (carrier.team === 0) {
      state.controlled = state.players.indexOf(carrier);
    }

    // ---- controlled player ----
    const ctrl = state.players[state.controlled];
    const dir = input ? input.direction() : { x: 0, y: 0, mag: 0 };
    const wantSprint = input ? input.sprint : false;
    const sprinting = wantSprint && ctrl.stamina > CONFIG.sprintMin && dir.mag > 0;
    ctrl.sprinting = sprinting;
    if (sprinting) ctrl.stamina = Math.max(0, ctrl.stamina - CONFIG.staminaDrain * dt);
    else ctrl.stamina = Math.min(CONFIG.staminaMax, ctrl.stamina + CONFIG.staminaRegen * dt);
    const maxSp = carrier === ctrl
      ? CONFIG.dribbleSpeed
      : sprinting ? CONFIG.sprintSpeed : CONFIG.walkSpeed;
    if (dir.mag > 0) {
      const sp = maxSp * dir.mag;
      ctrl.vx += (dir.x * sp - ctrl.vx) * Math.min(1, 12 * dt);
      ctrl.vy += (dir.y * sp - ctrl.vy) * Math.min(1, 12 * dt);
      ctrl.face = Math.atan2(dir.y, dir.x);
    } else {
      ctrl.vx *= Math.max(0, 1 - CONFIG.friction * dt);
      ctrl.vy *= Math.max(0, 1 - CONFIG.friction * dt);
    }

    // Shooting (keyboard hold-to-charge, or mouse click toward the point).
    if (carrier === ctrl) {
      if (input && input.shootHeld) {
        state.charging = true;
        state.charge = Math.min(1, state.charge + dt / CONFIG.chargeTime);
      } else if (state.charging) {
        shoot(ctrl, goalX(0), clamp(ctrl.y * 0.2 + range(rng, -30, 30), -CONFIG.goalHalf + 10, CONFIG.goalHalf - 10), 0.35 + state.charge * 0.65);
        state.charging = false;
        state.charge = 0;
      }
      const click = input ? input.takeClick() : null;
      if (click && input.screenToWorld) {
        const w = input.screenToWorld(click.x, click.y);
        if (w) shoot(ctrl, w.x, w.y, 0.8);
      }
      if (input) {
        const acts = input.takeActions();
        if (acts & 8) { // pass
          const target = bestPassTarget(ctrl);
          if (target) passTo(ctrl, target);
        }
      }
    } else {
      state.charging = false;
      state.charge = 0;
      if (input) input.takeClick();
    }

    // ---- AI for everyone else ----
    for (const p of state.players) {
      if (p === ctrl) continue;
      p.tackleCd = Math.max(0, p.tackleCd - dt);
      p.protectT = Math.max(0, (p.protectT || 0) - dt);
      p.kickFlash = Math.max(0, p.kickFlash - dt);
      aiThink(p, dt);
      // Chasers track a live target every step. The think timer (0.2 s) would
      // otherwise leave them chasing a point ~50 units behind the carrier,
      // arriving and slowing down in a loop while the carrier runs away.
      if (p.mode === 'press' && ball.carrier) {
        p.tx = ball.carrier.x + ball.carrier.vx * 0.06;
        p.ty = ball.carrier.y + ball.carrier.vy * 0.06;
      } else if (p.mode === 'chase') {
        p.tx = ball.x;
        p.ty = ball.y;
      } else if (p.mode === 'rush' && ball.carrier) {
        p.tx = ball.carrier.x;
        p.ty = ball.carrier.y;
      }
      let spd = p.idx === 0
        ? CONFIG.gkSpeed * (p.team === 1 ? state.diff.gkReact : 1)
        : CONFIG.aiSpeed * (p.team === 1 ? state.diff.aiSpeed : 1);
      if (p.mode === 'press') spd *= 1.12;
      if (p.mode === 'rush') spd = CONFIG.gkSpeed * 1.7;
      if (p.dive > 0) {
        p.dive -= dt;
        // Diving keeper keeps its burst velocity; no steering.
      } else {
        const chase = p.mode === 'press' || p.mode === 'chase' || p.mode === 'rush';
        steerPlayer(p, dt, p.tx, p.ty, spd, chase);
      }
      if (p.idx !== 0) {
        p.stamina = Math.min(CONFIG.staminaMax, p.stamina + CONFIG.staminaRegen * dt);
      }
    }
    ctrl.tackleCd = Math.max(0, ctrl.tackleCd - dt);
    ctrl.protectT = Math.max(0, (ctrl.protectT || 0) - dt);
    ctrl.kickFlash = Math.max(0, ctrl.kickFlash - dt);

    // ---- integrate players ----
    for (const p of state.players) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      // Keep players on the pitch (keepers may step a little into the goal).
      p.x = clamp(p.x, -W / 2 - 20, W / 2 + 20);
      p.y = clamp(p.y, -H / 2 - 6, H / 2 + 6);
      // Soft separation so players never stack.
      for (const q of state.players) {
        if (q === p) continue;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d2 = dx * dx + dy * dy;
        const min = CONFIG.playerR * 2 - 2;
        if (d2 > 0.01 && d2 < min * min) {
          const d = Math.sqrt(d2);
          const push = (min - d) / 2;
          p.x += (dx / d) * push;
          p.y += (dy / d) * push;
        }
      }
    }

    // ---- tackling ----
    if (carrier) {
      for (const p of state.players) {
        if (p.team === carrier.team) continue;
        tryTackle(p, carrier);
        if (!ball.carrier) break;
      }
    }

    // ---- ball ----
    if (ball.carrier) {
      const c = ball.carrier;
      ball.x = c.x + Math.cos(c.face) * CONFIG.dribbleOffset;
      ball.y = c.y + Math.sin(c.face) * CONFIG.dribbleOffset;
      ball.vx = c.vx;
      ball.vy = c.vy;
      // A carried ball over the line counts, just like a shot.
      if (ball.x > W / 2 && Math.abs(ball.y) < CONFIG.goalHalf) { onGoal(0); return; }
      if (ball.x < -W / 2 && Math.abs(ball.y) < CONFIG.goalHalf) { onGoal(1); return; }
    } else {
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      const damp = Math.exp(-CONFIG.ballFriction * dt);
      ball.vx *= damp;
      ball.vy *= damp;
      if (Math.hypot(ball.vx, ball.vy) < 8) { ball.vx = 0; ball.vy = 0; }

      // Posts.
      for (const gx of [-W / 2, W / 2]) {
        for (const gy of [-CONFIG.goalHalf, CONFIG.goalHalf]) {
          const dx = ball.x - gx;
          const dy = ball.y - gy;
          const d = Math.hypot(dx, dy);
          const min = CONFIG.ballR + CONFIG.postR;
          if (d > 0.01 && d < min) {
            const nx = dx / d;
            const ny = dy / d;
            ball.x = gx + nx * min;
            ball.y = gy + ny * min;
            const dot = ball.vx * nx + ball.vy * ny;
            if (dot < 0) {
              ball.vx -= (1 + CONFIG.ballBounce) * dot * nx;
              ball.vy -= (1 + CONFIG.ballBounce) * dot * ny;
              if (Math.hypot(ball.vx, ball.vy) > 200) {
                say(pick(rng, NEAR_LINES));
                sfx('post');
              }
            }
          }
        }
      }

      // Goal?
      if (ball.x > W / 2 && Math.abs(ball.y) < CONFIG.goalHalf) { onGoal(0); return; }
      if (ball.x < -W / 2 && Math.abs(ball.y) < CONFIG.goalHalf) { onGoal(1); return; }

      // Out of bounds.
      if (ball.x > W / 2 + 30 || ball.x < -W / 2 - 30) {
        const attacking = ball.x > 0 ? 0 : 1; // team attacking that end
        if (ball.lastTouch === attacking) {
          startDeadBall('goalkick', 1 - attacking, attacking === 0 ? W / 2 - 130 : -W / 2 + 130, 0);
        } else {
          startDeadBall('corner', attacking, ball.x > 0 ? W / 2 - 12 : -W / 2 + 12, ball.y > 0 ? H / 2 - 12 : -H / 2 + 12);
        }
        return;
      }
      if (Math.abs(ball.y) > H / 2 + 14) {
        const team = ball.lastTouch === 0 ? 1 : 0;
        startDeadBall('throw', team, clamp(ball.x, -W / 2 + 20, W / 2 - 20), ball.y > 0 ? H / 2 : -H / 2);
        return;
      }

      // Capture: nearest player traps a slow-enough loose ball.
      const speed = Math.hypot(ball.vx, ball.vy);
      if (speed < 620) {
        let best = null;
        let bd = Infinity;
        for (const p of state.players) {
          if (p === ball.coolPlayer) continue;
          const d = Math.hypot(p.x - ball.x, p.y - ball.y);
          if (d < bd) { bd = d; best = p; }
        }
        if (best && bd < CONFIG.captureR) {
          // A diving keeper smothers shots instead of trapping them cleanly.
          if (best.idx === 0 && speed > 380) {
            state.stats.saves[best.team]++;
            state.crowd = Math.min(100, state.crowd + CONFIG.crowdSave);
            say(pick(rng, SAVE_LINES).replace('{keeper}', best.name));
            addFloat(best.x, best.y - 24, 'SAVE!', '#7cc4ff');
            sfx('save');
            burst(ball.x, ball.y, 10, ['#ffffff', '#7cc4ff'], 160, 0.5, 3, 0);
            const a = angleTo(goalX(best.team), 0, best.x, best.y) + range(rng, -0.7, 0.7);
            ball.vx = Math.cos(a) * 420;
            ball.vy = Math.sin(a) * 420;
            ball.lastTouch = best.team;
            best.dive = 0.4;
          } else {
            ball.carrier = best;
            ball.lastTouch = best.team;
          }
        }
      }

      // Goalkeeper dive: a shot heading at the goal triggers a burst toward
      // the intercept point while it is still in flight.
      for (const gk of state.players) {
        if (gk.idx !== 0 || gk.dive > 0) continue;
        const gx = ownGoalX(gk.team);
        const towardGoal = (gk.team === 0 && ball.vx < -240) || (gk.team === 1 && ball.vx > 240);
        if (!towardGoal) continue;
        const t = (gx - ball.x) / ball.vx;
        if (t <= 0 || t > 0.9) continue;
        const yAt = ball.y + ball.vy * t;
        if (Math.abs(yAt) > CONFIG.goalHalf + 6) continue;
        const reach = 300 * state.diff.gkReach * (gk.team === 1 ? 1 : 1.05);
        const dist = Math.hypot(gx - gk.x, yAt - gk.y);
        if (dist < reach * t + 40) {
          gk.dive = 0.5;
          const d = Math.max(1, dist);
          gk.vx = ((gx - gk.x) / d) * 560;
          gk.vy = ((yAt - gk.y) / d) * 560;
        }
      }

      // Loose-ball player contact: nudge the ball so it never sticks inside a player.
      for (const p of state.players) {
        const dx = ball.x - p.x;
        const dy = ball.y - p.y;
        const d = Math.hypot(dx, dy);
        const min = CONFIG.playerR + CONFIG.ballR - 2;
        if (d > 0.01 && d < min) {
          ball.x = p.x + (dx / d) * min;
          ball.y = p.y + (dy / d) * min;
          if (speed < 120) {
            ball.vx += (dx / d) * 60;
            ball.vy += (dy / d) * 60;
          }
        }
      }
    }
  }

  // ---- staging for screenshots (deterministic given a seed) ------------
  // Runs the world forward with AI driving both teams so a screenshot shows
  // a natural mid-action moment instead of the opening kickoff.
  function simulate(seconds) {
    const ghost = {
      direction: () => ({ x: 0, y: 0, mag: 0 }),
      sprint: false,
      shootHeld: false,
      takeClick: () => null,
      takeActions: () => 0,
      screenToWorld: null,
    };
    const n = Math.floor(seconds / STEP);
    for (let i = 0; i < n; i++) step(ghost, STEP);
  }

  function stageShot(name, seedOverride) {
    const s = seedOverride >>> 0 || 1;
    state.rng = createRandom(s);
    if (name === 'play') {
      state.score = [1, 0];
      state.half = 2;
      state.clockSec = 21 * CONFIG.minuteSeconds; // 66'
      state.stats.shots = [7, 4];
      state.stats.onTarget = [4, 2];
      state.stats.possSec = [96, 74];
      placeKickoff(0);
      state.phase = 'play';
      simulate(2.4);
    } else if (name === 'attack') {
      state.score = [1, 1];
      state.half = 2;
      state.clockSec = 33 * CONFIG.minuteSeconds; // 78'
      state.stats.shots = [9, 8];
      state.stats.onTarget = [5, 4];
      state.stats.possSec = [110, 96];
      placeKickoff(0);
      state.phase = 'play';
      // Put the home striker on the ball, driving at goal.
      const fw = state.players.find((p) => p.team === 0 && p.idx === 4);
      fw.x = 380; fw.y = 40; fw.vx = 200; fw.vy = -30; fw.face = 0;
      state.ball.carrier = fw;
      state.ball.x = fw.x + 20; state.ball.y = fw.y;
      const gk = state.players.find((p) => p.team === 1 && p.idx === 0);
      gk.x = 596; gk.y = 10;
      simulate(0.9);
    } else if (name === 'goal') {
      state.score = [2, 0];
      state.half = 2;
      state.clockSec = 27 * CONFIG.minuteSeconds; // 72'
      state.stats.shots = [8, 3];
      state.stats.onTarget = [5, 1];
      state.stats.possSec = [104, 68];
      placeKickoff(0);
      state.phase = 'play';
      // A shot is already flying at the away goal; the keeper is beaten.
      state.ball.carrier = null;
      state.ball.x = 430; state.ball.y = -18;
      state.ball.vx = 880; state.ball.vy = 40;
      state.ball.lastTouch = 0;
      simulate(0.55);
      // Force the celebration state so the frame shows the goal moment,
      // whatever the simulated shot did (scored, saved or missed).
      state.score = [2, 0];
      state.phase = 'goal';
      state.phaseT = 0.9;
      state.goalScorer = state.players.find((p) => p.team === 0 && p.idx === 4);
      state.crowd = 92;
      state.ball.x = 640; state.ball.y = -10; state.ball.vx = 0; state.ball.vy = 0;
      burst(620, 0, 70, ['#ffd94a', '#f4532a', '#ffffff', '#37d67a'], 320, 1.6, 5, 320);
    } else if (name === 'end') {
      state.score = [2, 1];
      state.half = 2;
      state.clockSec = 45 * CONFIG.minuteSeconds;
      state.stats.shots = [11, 9];
      state.stats.onTarget = [6, 4];
      state.stats.saves = [3, 4];
      state.stats.possSec = [118, 92];
      state.stats.corners = [4, 2];
      state.stats.tackles = [14, 11];
      placeKickoff(0);
      state.phase = 'fulltime';
      state.phaseT = 0;
      state.result = 'win';
      state.crowd = 88;
    }
    return state;
  }

  placeKickoff(0);

  return {
    state,
    step,
    placeKickoff,
    say,
    displayedMinute,
    stageShot,
    simulate,
    anchorOf,
  };
}
