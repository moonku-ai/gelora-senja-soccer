// Gelora Senja — renderer: everything the player sees is drawn on one canvas.
// The pitch is a night match under floodlights: striped grass, a ring of crowd
// dots in the stands, bold HUD. All text is canvas-drawn so screenshots carry
// the whole game state (score, clock, stats, commentary).
import { CONFIG, HOME, AWAY } from './config.js';
import { clamp, lerp } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const INK = '#f4f1e8';
const MUTED = '#b8c4d4';
const PANEL = 'rgba(10, 18, 34, 0.92)';
const LINE = 'rgba(255,255,255,0.85)';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let dpr = 1;

  function resize(cssW, cssH, devicePixelRatio) {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = cssW;
    H = cssH;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  // Layout: top HUD bar, bottom ticker bar, pitch area between them.
  function layout() {
    const topH = clamp(H * 0.14, 64, 84);
    const botH = clamp(H * 0.085, 38, 56);
    const area = { x: 0, y: topH, w: W, h: H - topH - botH };
    const margin = 54; // world units around the pitch for goals + stands
    const scale = Math.min(area.w / (CONFIG.pitchW + margin * 2), area.h / (CONFIG.pitchH + margin * 2));
    const ox = area.x + area.w / 2;
    const oy = area.y + area.h / 2;
    return { topH, botH, area, scale, ox, oy };
  }

  function toScreen(lay, x, y) {
    return { x: lay.ox + x * lay.scale, y: lay.oy + y * lay.scale };
  }

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function text(str, x, y, size, color, weight, align, font) {
    ctx.fillStyle = color;
    ctx.font = `${weight || 700} ${size}px ${font || 'system-ui, sans-serif'}`;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  // ---- pitch ------------------------------------------------------------
  function drawStands(lay) {
    // A dark bowl around the pitch, dotted with crowd specks.
    const m = 30 * lay.scale;
    ctx.fillStyle = '#131c2e';
    ctx.fillRect(lay.area.x, lay.area.y, lay.area.w, lay.area.h);
    // Crowd dots: deterministic pseudo-random from a fixed grid.
    const dotColors = ['#ffd94a', '#f4532a', '#7cc4ff', '#e8e4d8', '#37d67a', '#ff8ad8'];
    const step = 13;
    let i = 0;
    for (let y = lay.area.y + 4; y < lay.area.y + lay.area.h; y += step) {
      for (let x = lay.area.x + 4; x < lay.area.x + lay.area.w; x += step) {
        const px = x + ((i * 37) % 5) - 2;
        const py = y + ((i * 53) % 5) - 2;
        // Skip the rectangle the pitch occupies.
        const wx = (px - lay.ox) / lay.scale;
        const wy = (py - lay.oy) / lay.scale;
        if (Math.abs(wx) < CONFIG.pitchW / 2 + 26 && Math.abs(wy) < CONFIG.pitchH / 2 + 26) { i++; continue; }
        ctx.fillStyle = dotColors[i % dotColors.length];
        ctx.globalAlpha = 0.35 + ((i * 29) % 40) / 100;
        ctx.fillRect(px, py, 2.4, 2.4);
        i++;
      }
    }
    ctx.globalAlpha = 1;
    void m;
  }

  function drawPitch(lay) {
    const s = lay.scale;
    const pw = CONFIG.pitchW * s;
    const ph = CONFIG.pitchH * s;
    const x0 = lay.ox - pw / 2;
    const y0 = lay.oy - ph / 2;
    // Mowed stripes.
    const stripes = 12;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#2f9e4f' : '#2a8a45';
      ctx.fillRect(x0 + (pw / stripes) * i, y0, pw / stripes + 1, ph);
    }
    // Floodlight glow: soft radial light over the middle.
    const glow = ctx.createRadialGradient(lay.ox, lay.oy, 10, lay.ox, lay.oy, Math.max(pw, ph) * 0.62);
    glow.addColorStop(0, 'rgba(255, 246, 200, 0.14)');
    glow.addColorStop(1, 'rgba(255, 246, 200, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x0, y0, pw, ph);

    ctx.strokeStyle = LINE;
    ctx.lineWidth = Math.max(1.5, 2 * s);
    ctx.strokeRect(x0, y0, pw, ph);
    // Halfway line + centre circle + spot.
    ctx.beginPath();
    ctx.moveTo(lay.ox, y0);
    ctx.lineTo(lay.ox, y0 + ph);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lay.ox, lay.oy, 78 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = LINE;
    ctx.beginPath();
    ctx.arc(lay.ox, lay.oy, 3 * s, 0, Math.PI * 2);
    ctx.fill();

    // Penalty boxes, six-yard boxes, penalty spots, corner arcs.
    for (const side of [-1, 1]) {
      const bx = side < 0 ? x0 : x0 + pw - 150 * s;
      ctx.strokeRect(bx, lay.oy - 150 * s, 150 * s, 300 * s);
      const sx = side < 0 ? x0 : x0 + pw - 62 * s;
      ctx.strokeRect(sx, lay.oy - 95 * s, 62 * s, 190 * s);
      ctx.beginPath();
      ctx.arc(lay.ox + side * 105 * s, lay.oy, 3 * s, 0, Math.PI * 2);
      ctx.fill();
      // Corner arcs.
      for (const cy of [y0, y0 + ph]) {
        ctx.beginPath();
        ctx.arc(side < 0 ? x0 : x0 + pw, cy, 12 * s, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawGoals(lay) {
    const s = lay.scale;
    const gh = CONFIG.goalHalf * 2 * s;
    const gd = CONFIG.goalDepth * s;
    for (const side of [-1, 1]) {
      const gx = side < 0 ? lay.ox - (CONFIG.pitchW / 2) * s : lay.ox + (CONFIG.pitchW / 2) * s;
      const gy = lay.oy - (CONFIG.goalHalf * s);
      const nx = side < 0 ? gx - gd : gx;
      // Net: white grid on dark.
      ctx.fillStyle = 'rgba(8, 12, 22, 0.85)';
      ctx.fillRect(nx, gy, gd, gh);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(nx + (gd / 5) * i, gy);
        ctx.lineTo(nx + (gd / 5) * i, gy + gh);
        ctx.stroke();
      }
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(nx, gy + (gh / 4) * i);
        ctx.lineTo(nx + gd, gy + (gh / 4) * i);
        ctx.stroke();
      }
      // Frame + posts.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx, gy + gh);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      for (const py of [gy, gy + gh]) {
        ctx.beginPath();
        ctx.arc(gx, py, Math.max(3, CONFIG.postR * s), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // ---- entities -----------------------------------------------------------
  function drawShadow(lay, x, y, r) {
    const p = toScreen(lay, x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.55, r * 1.05, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlayer(lay, st, p, controlled) {
    const s = lay.scale;
    const r = Math.max(7, CONFIG.playerR * s);
    const pos = toScreen(lay, p.x, p.y);
    const team = p.team === 0 ? HOME : AWAY;
    drawShadow(lay, p.x, p.y, r);
    // Controlled ring + marker.
    if (controlled) {
      ctx.strokeStyle = '#ffd94a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffd94a';
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - r - 14);
      ctx.lineTo(pos.x - 6, pos.y - r - 24);
      ctx.lineTo(pos.x + 6, pos.y - r - 24);
      ctx.closePath();
      ctx.fill();
      // Stamina arc under the player.
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.stamina / 100));
      ctx.strokeStyle = p.stamina > 30 ? '#37d67a' : '#ff5a3c';
      ctx.stroke();
    }
    // Body: kit circle, darker rim, number, facing nose.
    const isGK = p.idx === 0;
    const body = isGK ? (p.team === 0 ? '#ffd94a' : '#ff8ad8') : team.kit;
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Facing tick.
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(pos.x + Math.cos(p.face) * r, pos.y + Math.sin(p.face) * r);
    ctx.stroke();
    // Kick flash.
    if (p.kickFlash > 0) {
      ctx.strokeStyle = `rgba(255,255,255,${p.kickFlash / 0.18})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 4 + (0.18 - p.kickFlash) * 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    text(String(p.number), pos.x, pos.y + 0.5, Math.max(9, r * 0.95), '#ffffff', 800);
    // Name tag for the ball carrier.
    if (st.ball.carrier === p) {
      text(p.name.toUpperCase(), pos.x, pos.y - r - 30, 10, '#ffffff', 800);
    }
  }

  function drawBall(lay, st) {
    const s = lay.scale;
    const r = Math.max(5, CONFIG.ballR * s);
    const b = st.ball;
    drawShadow(lay, b.x, b.y, r);
    const pos = toScreen(lay, b.x, b.y);
    // Motion trail.
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 260) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = r * 0.7;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(pos.x - (b.vx / speed) * r * 3.2, pos.y - (b.vy / speed) * r * 3.2);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1c2733';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Pentagon dots.
    ctx.fillStyle = '#1c2733';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      ctx.beginPath();
      ctx.arc(pos.x + Math.cos(a) * r * 0.68, pos.y + Math.sin(a) * r * 0.68, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawParticles(lay, st) {
    for (const pt of st.particles) {
      const pos = toScreen(lay, pt.x, pt.y);
      ctx.globalAlpha = Math.max(0, 1 - pt.t / pt.life);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pos.x - pt.size / 2, pos.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawFloats(lay, st) {
    for (const f of st.floats) {
      const pos = toScreen(lay, f.x, f.y - f.t * 34);
      ctx.globalAlpha = Math.max(0, 1 - f.t / f.life);
      text(f.text, pos.x, pos.y, 22, f.color, 900);
      ctx.globalAlpha = 1;
    }
  }

  // ---- HUD ------------------------------------------------------------------
  function drawTopBar(lay, st, ui) {
    const topH = lay.topH;
    ctx.fillStyle = '#0d1526';
    ctx.fillRect(0, 0, W, topH);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, topH - 2, W, 2);

    const row1 = topH * 0.30;
    const row2 = topH * 0.74;
    // Live indicator, top-left corner.
    ctx.fillStyle = st.phase === 'play' ? '#ff5a3c' : '#5a6b80';
    ctx.beginPath();
    ctx.arc(24, row1, 4, 0, Math.PI * 2);
    ctx.fill();
    text(st.phase === 'play' ? 'LIVE' : st.phase === 'goal' ? 'GOL!' : st.phase.toUpperCase(), 34, row1, 11, MUTED, 700, 'left');
    // Difficulty, top-right corner.
    text(ui.difficultyLabel.toUpperCase(), W - 18, row1, 11, '#ffd94a', 800, 'right');
    // Team names flank the score.
    text(HOME.name.toUpperCase(), W / 2 - 100, row1, 17, HOME.secondary, 800, 'right');
    text(AWAY.name.toUpperCase(), W / 2 + 100, row1, 17, AWAY.secondary, 800, 'left');
    const scoreSize = Math.min(30, topH * 0.42);
    text(`${st.score[0]}`, W / 2 - 30, row1, scoreSize, '#ffffff', 900);
    text(':', W / 2, row1, scoreSize, MUTED, 900);
    text(`${st.score[1]}`, W / 2 + 30, row1, scoreSize, '#ffffff', 900);
    // Clock sits under the score.
    text(`${ui.minute}' · ${st.half === 1 ? 'BABAK 1' : 'BABAK 2'}`, W / 2, row1 + 21, 11, '#ffd94a', 800);

    // Stats strip: shots, possession bar, crowd.
    const possTotal = Math.max(1, st.stats.possSec[0] + st.stats.possSec[1]);
    const possH = Math.round((st.stats.possSec[0] / possTotal) * 100);
    const barW = Math.min(240, W * 0.2);
    const bx = W / 2 - barW / 2;
    text(`Tembakan ${st.stats.shots[0]}–${st.stats.shots[1]}`, bx - 10, row2, 11, MUTED, 700, 'right');
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    rr(bx, row2 - 3.5, barW, 7, 3.5);
    ctx.fill();
    ctx.fillStyle = HOME.primary;
    rr(bx, row2 - 3.5, (barW * possH) / 100, 7, 3.5);
    ctx.fill();
    text(`Penguasaan ${possH}%–${100 - possH}%`, bx + barW + 10, row2, 11, MUTED, 700, 'left');
    text(`Sorakan ${Math.round(st.crowd)}%`, W - 18, row2, 11, MUTED, 700, 'right');
  }

  function drawBottomBar(lay, st, ui) {
    const y0 = H - lay.botH;
    ctx.fillStyle = '#0d1526';
    ctx.fillRect(0, y0, W, lay.botH);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, y0, W, 2);
    const latest = st.commentary[0];
    text(latest ? `“${latest.text}”` : 'Selamat datang di Stadion Gelora Senja — senja hari, lampu menyala, bola bergulir.', 18, y0 + lay.botH / 2, 13, INK, 600, 'left');
    text('WASD gerak · Shift sprint · Spasi tembak (tahan = keras) · X oper · Klik tembak ke kursor · P jeda · M suara', W - 18, y0 + lay.botH / 2, 11, MUTED, 600, 'right');
    // Shot charge bar.
    if (st.charging) {
      const bw = 220;
      const bx = W / 2 - bw / 2;
      const by = y0 - 26;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      rr(bx - 6, by - 6, bw + 12, 18, 9);
      ctx.fill();
      ctx.fillStyle = st.charge > 0.75 ? '#ff5a3c' : '#ffd94a';
      rr(bx, by, bw * st.charge, 6, 3);
      ctx.fill();
      text('TEMBAKAN', W / 2, by - 14, 10, '#ffd94a', 800);
    }
    void ui;
  }

  // ---- overlays -------------------------------------------------------------
  function dim(alpha) {
    ctx.fillStyle = `rgba(6, 10, 20, ${alpha})`;
    ctx.fillRect(0, 0, W, H);
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = PANEL;
    rr(x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function drawTitle(lay, st, ui) {
    dim(0.55);
    const pw = Math.min(680, W * 0.62);
    const ph = Math.min(400, H * 0.86);
    const px = (W - pw) / 2;
    const py = (H - ph) / 2;
    panel(px, py, pw, ph);
    text('STADION GELORA SENJA', W / 2, py + 34, 12, '#ffd94a', 800);
    text('GELORA SENJA', W / 2, py + 72, 44, '#ffffff', 900);
    text('5 v 5 Street Soccer — senja hari, lampu menyala', W / 2, py + 102, 14, MUTED, 600);
    // Difficulty cards.
    const keys = ['santai', 'pro', 'legenda'];
    const cw = (pw - 64) / 3;
    ui.diffBoxes = [];
    keys.forEach((k, i) => {
      const bx = px + 32 + i * (cw + 0);
      const by = py + 128;
      const bh = 78;
      const sel = ui.difficultyKey === k;
      ctx.fillStyle = sel ? 'rgba(255, 217, 74, 0.16)' : 'rgba(255,255,255,0.05)';
      rr(bx + 2, by, cw - 4, bh, 10);
      ctx.fill();
      ctx.strokeStyle = sel ? '#ffd94a' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.stroke();
      const d = CONFIG.difficulty[k];
      text(`${i + 1} · ${d.label.toUpperCase()}`, W / 2 + (i - 1) * cw, by + 18, 15, sel ? '#ffd94a' : INK, 800);
      text(d.hint, W / 2 + (i - 1) * cw, by + 44, 11, MUTED, 600);
      ui.diffBoxes.push({ x: bx, y: by, w: cw - 4, h: bh, key: k });
    });
    text('WASD / panah — gerak    Shift — sprint    Spasi — tembak (tahan untuk keras)', W / 2, py + 240, 13, INK, 600);
    text('X — oper    Klik mouse — tembak ke arah kursor    P — jeda    M — suara', W / 2, py + 262, 13, INK, 600);
    text('Menangkan pertandingan 2 × 45 menit. Gol terbanyak saat peluit panjang menang.', W / 2, py + 288, 12, MUTED, 600);
    if (ui.best) {
      text(`Rekor terbaik: ${ui.best}`, W / 2, py + 312, 12, '#37d67a', 700);
    }
    // Start button.
    const bw = 300;
    const bh = 46;
    const bx = W / 2 - bw / 2;
    const by = py + ph - 62;
    ctx.fillStyle = '#f4532a';
    rr(bx, by, bw, bh, 12);
    ctx.fill();
    text('MULAI PERTANDINGAN', W / 2, by + bh / 2 + 1, 17, '#ffffff', 900);
    ui.startBox = { x: bx, y: by, w: bw, h: bh };
    text('atau tekan Enter', W / 2, by + bh + 16, 11, MUTED, 600);
  }

  function drawPaused(lay, st, ui) {
    dim(0.6);
    const pw = 460;
    const ph = 220;
    panel((W - pw) / 2, (H - ph) / 2, pw, ph);
    text('JEDA', W / 2, H / 2 - 62, 34, '#ffffff', 900);
    text('P / Esc — lanjut    R — mulai ulang    M — suara', W / 2, H / 2 - 12, 14, INK, 600);
    text('Klik di mana saja untuk lanjut', W / 2, H / 2 + 22, 12, MUTED, 600);
    void lay; void st; void ui;
  }

  function drawHalftime(lay, st) {
    dim(0.45);
    const pw = 520;
    const ph = 200;
    panel((W - pw) / 2, (H - ph) / 2, pw, ph);
    text('BABAK PERTAMA USAI', W / 2, H / 2 - 58, 26, '#ffffff', 900);
    text(`${HOME.short} ${st.score[0]} – ${st.score[1]} ${AWAY.short}`, W / 2, H / 2 - 14, 22, '#ffd94a', 900);
    text('Istirahat sejenak — babak kedua segera dimulai', W / 2, H / 2 + 26, 13, MUTED, 600);
    void lay;
  }

  function drawFulltime(lay, st, ui) {
    dim(0.62);
    const pw = Math.min(620, W * 0.66);
    const ph = Math.min(380, H - lay.topH - lay.botH - 16);
    const px = (W - pw) / 2;
    const py = Math.max(lay.topH + 8, (H - ph) / 2);
    panel(px, py, pw, ph);
    const res = st.result;
    text(res === 'win' ? 'KEMENANGAN!' : res === 'lose' ? 'KEKALAHAN' : 'IMBANG', W / 2, py + 40, 34, res === 'win' ? '#37d67a' : res === 'lose' ? '#ff5a3c' : '#ffd94a', 900);
    text(`${HOME.name} ${st.score[0]} – ${st.score[1]} ${AWAY.name}`, W / 2, py + 78, 20, '#ffffff', 800);
    text(res === 'win' ? 'Garuda Senja juara di Gelora Senja!' : res === 'lose' ? 'Elang Biru mencuri kemenangan malam ini.' : 'Tidak ada yang kalah malam ini — duel ulang?', W / 2, py + 104, 13, MUTED, 600);
    // Stats table.
    const rows = [
      ['Tembakan', st.stats.shots[0], st.stats.shots[1]],
      ['Tembakan tepat sasaran', st.stats.onTarget[0], st.stats.onTarget[1]],
      ['Penyelamatan kiper', st.stats.saves[0], st.stats.saves[1]],
      ['Tendangan sudut', st.stats.corners[0], st.stats.corners[1]],
      ['Tackle berhasil', st.stats.tackles[0], st.stats.tackles[1]],
      ['Penguasaan bola', `${possPct(st, 0)}%`, `${possPct(st, 1)}%`],
    ];
    const ty = py + 132;
    rows.forEach((r, i) => {
      const y = ty + i * 24;
      text(r[0], W / 2, y, 13, MUTED, 600);
      text(String(r[1]), W / 2 - 120, y, 13, HOME.secondary, 800);
      text(String(r[2]), W / 2 + 120, y, 13, AWAY.secondary, 800);
    });
    if (ui.best) text(`Rekor terbaik: ${ui.best}`, W / 2, ty + rows.length * 24 + 8, 12, '#37d67a', 700);
    text('R — main lagi      Esc — kembali ke menu', W / 2, py + ph - 26, 13, INK, 700);
    void lay;
  }

  function possPct(st, team) {
    const total = Math.max(1, st.stats.possSec[0] + st.stats.possSec[1]);
    return Math.round((st.stats.possSec[team] / total) * 100);
  }

  function drawGoalBanner(lay, st) {
    const t = st.phaseT;
    const pop = t < 0.25 ? 0.6 + (t / 0.25) * 0.4 : 1;
    const size = 64 * pop;
    ctx.save();
    ctx.globalAlpha = Math.min(1, t * 4);
    text('GOOOL!', W / 2, H * 0.32, size, '#ffd94a', 900);
    const scorer = st.goalScorer;
    text(scorer ? `${scorer.name} — ${HOME.name} ${st.score[0]} : ${st.score[1]} ${AWAY.name}` : `${HOME.name} ${st.score[0]} : ${st.score[1]} ${AWAY.name}`, W / 2, H * 0.32 + 52, 18, '#ffffff', 800);
    ctx.restore();
    void lay;
  }

  function drawKickoff(lay, st) {
    text('SIAP…', W / 2, H * 0.3, 30, '#ffffff', 900);
    text(st.half === 1 ? 'Babak pertama segera dimulai' : 'Babak kedua segera dimulai', W / 2, H * 0.3 + 34, 14, MUTED, 600);
    void lay; void st;
  }

  function drawDeadBall(lay, st) {
    const db = st.deadBall;
    if (!db) return;
    const label = db.type === 'corner' ? 'TENDANGAN SUDUT' : db.type === 'throw' ? 'LEMPARAN KE DALAM' : 'TENDANGAN GAWANG';
    const team = db.team === 0 ? HOME.name : AWAY.name;
    text(`${label} — ${team}`, W / 2, H * 0.3, 20, '#ffd94a', 800);
    void lay;
  }

  // ---- main draw ------------------------------------------------------------
  function draw(st, screen, ui) {
    const lay = layout();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // Night sky backdrop.
    ctx.fillStyle = '#0a1120';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (st.shake > 0.2) {
      const mag = st.shake * 0.6;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }
    drawStands(lay);
    drawPitch(lay);
    drawGoals(lay);
    drawParticles(lay, st);
    // Players sorted by y so lower ones overlap upper ones.
    const sorted = [...st.players].sort((a, b) => a.y - b.y);
    for (const p of sorted) drawPlayer(lay, st, p, screen === SCREEN_PLAY && st.players[st.controlled] === p);
    drawBall(lay, st);
    drawFloats(lay, st);
    ctx.restore();

    drawTopBar(lay, st, ui);
    drawBottomBar(lay, st, ui);

    if (st.phase === 'goal') drawGoalBanner(lay, st);
    if (st.phase === 'kickoff' && screen === SCREEN_PLAY) drawKickoff(lay, st);
    if (st.phase === 'deadball' && screen === SCREEN_PLAY) drawDeadBall(lay, st);

    if (screen === SCREEN_TITLE) drawTitle(lay, st, ui);
    else if (screen === SCREEN_PAUSED) drawPaused(lay, st, ui);
    else if (st.phase === 'halftime' && screen === SCREEN_PLAY) drawHalftime(lay, st);
    else if (st.phase === 'fulltime' && screen === SCREEN_PLAY) drawFulltime(lay, st, ui);
    else if (screen === SCREEN_OVER) drawFulltime(lay, st, ui);
  }

  return { resize, draw, layout, toScreen };
}
