// All sound is synthesised at runtime with the Web Audio API — no audio
// files, no network. The context is created lazily on the first user gesture
// (browsers block autoplay) and every sound is a short enveloped voice.
export function createAudio() {
  let ctx = null;
  let master = null;
  let sfxBus = null;
  let crowdGain = null;
  let crowdSrc = null;
  let muted = false;
  let voices = 0;
  const MAX_VOICES = 12;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.9;
      sfxBus.connect(master);
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0.0;
      crowdGain.connect(master);
      // Looping filtered noise = crowd bed. Its gain follows the crowd meter.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 500;
      filt.Q.value = 0.6;
      crowdSrc = ctx.createBufferSource();
      crowdSrc.buffer = buf;
      crowdSrc.loop = true;
      crowdSrc.connect(filt);
      filt.connect(crowdGain);
      crowdSrc.start();
    } catch {
      return false;
    }
    return true;
  }

  function resume() {
    if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  // One enveloped oscillator voice. Returns false when the voice budget is spent.
  function tone({ type = 'sine', from = 440, to = null, dur = 0.15, vol = 0.3, delay = 0 }) {
    if (!ensure() || muted || voices >= MAX_VOICES) return false;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, from), t0);
    if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(sfxBus);
    voices++;
    osc.onended = () => { voices--; };
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    return true;
  }

  // Filtered noise burst (kicks, whistles, cheers).
  function noise({ dur = 0.2, vol = 0.3, freq = 1200, q = 1, type = 'bandpass', delay = 0 }) {
    if (!ensure() || muted || voices >= MAX_VOICES) return false;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.value = freq;
    filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(sfxBus);
    voices++;
    src.onended = () => { voices--; };
    src.start(t0);
    return true;
  }

  return {
    resume,
    get muted() { return muted; },
    setMuted(v) {
      muted = !!v;
      if (master) master.gain.value = muted ? 0 : 0.5;
    },
    // Crowd bed follows the match excitement 0..100.
    setCrowd(level) {
      if (!ensure()) return;
      const target = muted ? 0 : 0.02 + (level / 100) * 0.075;
      crowdGain.gain.setTargetAtTime(target, ctx.currentTime, 0.4);
    },
    click() { tone({ type: 'square', from: 660, to: 520, dur: 0.06, vol: 0.16 }); },
    kick(power = 0.5) {
      tone({ type: 'sine', from: 160 + power * 60, to: 55, dur: 0.12, vol: 0.4 + power * 0.25 });
      noise({ dur: 0.08, vol: 0.2 + power * 0.2, freq: 900, q: 0.8 });
    },
    bounce() { tone({ type: 'sine', from: 220, to: 90, dur: 0.07, vol: 0.16 }); },
    post() {
      tone({ type: 'triangle', from: 880, to: 620, dur: 0.28, vol: 0.3 });
      noise({ dur: 0.12, vol: 0.25, freq: 2400, q: 2 });
    },
    tackle() { noise({ dur: 0.1, vol: 0.25, freq: 500, q: 0.7 }); },
    whistle(long = false) {
      const d = long ? 0.55 : 0.22;
      tone({ type: 'square', from: 2350, dur: d, vol: 0.12 });
      tone({ type: 'square', from: 2480, dur: d, vol: 0.08 });
      if (long) {
        tone({ type: 'square', from: 2350, dur: 0.4, vol: 0.12, delay: 0.65 });
        tone({ type: 'square', from: 2480, dur: 0.4, vol: 0.08, delay: 0.65 });
      }
    },
    goalCheer() {
      // Rising crowd swell + a little three-note horn.
      noise({ dur: 1.4, vol: 0.5, freq: 700, q: 0.4 });
      tone({ type: 'sawtooth', from: 392, dur: 0.35, vol: 0.12, delay: 0.05 });
      tone({ type: 'sawtooth', from: 523, dur: 0.35, vol: 0.12, delay: 0.22 });
      tone({ type: 'sawtooth', from: 659, dur: 0.6, vol: 0.14, delay: 0.4 });
    },
    saveCheer() {
      noise({ dur: 0.7, vol: 0.3, freq: 800, q: 0.5 });
      tone({ type: 'sine', from: 520, to: 780, dur: 0.18, vol: 0.2 });
    },
    halfWhistle() { this.whistle(false); this.whistle(false); },
  };
}
