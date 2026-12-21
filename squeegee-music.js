// Squeegee Dreams — its sound, played live with Web Audio. The squeegee is
// heard as it drags: the painting tells, frame by frame, how fast the blade
// goes, how much paint it moves and where it is, and the rubber rasps and
// the wet paint sucks and slaps under it, from there. It has a switch of its own.
// The music is after Steve Reich, who wrote his Reich/Richter (2019) for a
// film made from Richter's paintings: a steady pulse, and on it two marimbas
// playing one short cell of twelve pulses, the second now and then pulling
// ahead of the first by one pulse, slowly, so their notes smear into each
// other as the paint does under the blade, and lock again; chords pulsed
// by soft winds and voices in breaths, each swelling and dying away as long
// as a breath lasts; and a low bass under each breath. The chords go round a
// cycle, a section on each, as long as 1/f noise lets it last.
// Needs pollock.js (mulberry32).
const SqueegeeMusic = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const AHEAD = 2; // seconds scheduled ahead
  const LEVEL = 0.7; // master gain (as loud, about, as the other paintings' music)
  const PULSE = 0.2; // s, an eighth
  const CELL = 12; // pulses
  const mtof = m => 440 * 2 ** ((m - 69) / 12);

  // a cycle of chords, D major and B minor: [bass, ...the pitches above it]
  const CHORDS = [
    [38, 62, 66, 69, 73, 76],
    [35, 62, 66, 69, 71, 73],
    [43, 59, 62, 66, 69, 71],
    [40, 59, 62, 64, 67, 71],
    [45, 61, 64, 66, 69, 71],
    [42, 61, 64, 66, 69, 73],
    [43, 62, 64, 67, 69, 71],
    [45, 59, 64, 66, 69, 76],
  ];

  function graph(ac, seed, dest) {
    const rng = PollockDreams.mulberry32(seed);
    const t0 = ac.currentTime + 0.1; // music time 0
    const at = t => t0 + t;

    // Voss–McCartney 1/f sequence, spread to roughly uniform [0, 1].
    function voss(rows = 8) {
      const r = Array.from({ length: rows }, rng);
      let n = 0;
      return () => {
        n++;
        let k = 0;
        while (k < rows - 1 && !((n >> k) & 1)) k++;
        r[k] = rng();
        const z = (r.reduce((s, v) => s + v, 0) / rows - 0.5) / Math.sqrt(1 / (12 * rows));
        return 1 / (1 + Math.exp(-1.7 * z));
      };
    }

    // ---- buses: dry and a room, into a master ----
    const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const filter = (type, f, Q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q; if (to) b.connect(to); return b; };
    const panner = (pan, to) => { const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(to); return p; };
    const hp = filter('highpass', 30, 0.5, dest);
    const air = filter('lowpass', 11000, 0.5, hp);
    const send = gain(1);
    const verb = ac.createConvolver();
    verb.buffer = impulse(2.2);
    send.connect(verb);
    verb.connect(gain(0.55, air));
    // the music's own level, so it can fall silent while the squeegee goes on
    const band = gain(0, air), bandSend = gain(0, send);
    const musicOut = gain(1);
    let playing = false; // (no notes made while the music is off)
    musicOut.connect(band); musicOut.connect(bandSend);
    function music(on, fade = 1.5) {
      playing = on;
      const now = ac.currentTime;
      for (const [g, v] of [[band, 1], [bandSend, 0.5]]) {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(on ? v : 0, now + Math.max(0.01, fade));
      }
    }

    // a hall, from decaying noise, the highs dying sooner
    function impulse(len) {
      const n = Math.round(ac.sampleRate * len), b = ac.createBuffer(2, n, ac.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < n; i++) {
          const x = i / n, k = 0.15 + 0.8 * x; // duller as it dies
          lp += (rng() * 2 - 1 - lp) * (1 - k);
          d[i] = lp * Math.pow(1 - x, 3) * (i < 200 ? i / 200 : 1);
        }
      }
      return b;
    }

    // ---- the squeegee ----
    // Noise looped, two ways: the rubber's rasp, a band that rises with the
    // blade's speed, and the paint under it, low and thick, as loud as the
    // paint it moves. Both follow the blade across.
    const noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rng() * 2 - 1; }
    const src = ac.createBufferSource();
    src.buffer = noise; src.loop = true;
    const pan = panner(0, air), wetPan = gain(0.25, send);
    pan.connect(wetPan);
    const rasp = filter('bandpass', 900, 1.4), raspG = gain(0, pan);
    const paint = filter('lowpass', 320, 0.9), paintG = gain(0, pan);
    const slap = filter('bandpass', 180, 2.5), slapG = gain(0, pan);
    rasp.connect(raspG); paint.connect(paintG); slap.connect(slapG);
    src.connect(rasp); src.connect(paint); src.connect(slap);
    src.start(t0);
    let last = -1;
    // what the blade did over its last frame, heard at music time t
    function hear(t, s) {
      if (t < last) return;
      last = t;
      const T = at(t), mv = clamp(s.moving, 0, 2), rub = clamp(s.rub, 0, 2.5), grit = 0.75 + 0.5 * rng();
      raspG.gain.setTargetAtTime((0.09 * mv + 0.22 * rub) * grit, T, 0.05);
      rasp.frequency.setTargetAtTime(500 + 700 * mv + 250 * rng(), T, 0.08);
      paintG.gain.setTargetAtTime(0.9 * rub * (0.8 + 0.4 * rng()), T, 0.06);
      slapG.gain.setTargetAtTime(0.6 * Math.sqrt(rub) * mv * grit, T, 0.03);
      pan.pan.setTargetAtTime(clamp(s.pan, -1, 1) * 0.8, T, 0.1);
    }

    // ---- the music ----
    const MAR = gain(0.5, musicOut), WIND = gain(0.16, musicOut), BASS = gain(0.4, musicOut);
    const marL = panner(-0.45, MAR), marR = panner(0.45, MAR);

    // a marimba note: the bar's fundamental and its first overtone, near four
    // times as high, which dies far sooner; a soft knock of the mallet
    function marimba(t, m, vel, out) {
      if (!playing) return;
      const f = mtof(m), T = at(t), life = 0.25 + 60 / f;
      const g = gain(0, out), o = ac.createOscillator(), o2 = ac.createOscillator(), g2 = gain(0, out);
      o.frequency.value = f; o2.frequency.value = f * 3.93;
      g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(vel, T + 0.004);
      g.gain.setTargetAtTime(0, T + 0.004, life / 3.5);
      g2.gain.setValueAtTime(0, T); g2.gain.linearRampToValueAtTime(vel * 0.3, T + 0.002);
      g2.gain.setTargetAtTime(0, T + 0.002, 0.03);
      o.connect(g); o2.connect(g2);
      o.start(T); o2.start(T); o.stop(T + life + 0.1); o2.stop(T + 0.3);
    }
    // a wind's pulse: a reed's triangle and a voice's sine an octave up, soft
    function windPulse(t, m, vel, pan) {
      if (!playing) return;
      const f = mtof(m), T = at(t), p = panner(pan, WIND);
      const lp = filter('lowpass', 1400 + 1200 * vel, 0.6, p), g = gain(0, lp);
      const o = ac.createOscillator(), o2 = ac.createOscillator(), g2 = gain(0.35, g);
      o.type = 'triangle'; o.frequency.value = f * (1 + (rng() - 0.5) * 0.002);
      o2.frequency.value = f * 2;
      o.connect(g); o2.connect(g2);
      g.gain.setValueAtTime(0, T);
      g.gain.linearRampToValueAtTime(vel, T + 0.02);
      g.gain.setTargetAtTime(0, T + 0.06, 0.05);
      o.start(T); o2.start(T); o.stop(T + 0.4); o2.stop(T + 0.4);
    }
    function bassNote(t, m, len, vel) {
      if (!playing) return;
      const f = mtof(m), T = at(t);
      const lp = filter('lowpass', 500, 0.7, BASS), g = gain(0, lp);
      const o = ac.createOscillator(), o2 = ac.createOscillator(), g2 = gain(0.25, g);
      o.frequency.value = f; o2.type = 'triangle'; o2.frequency.value = f * 2;
      o.connect(g); o2.connect(g2);
      g.gain.setValueAtTime(0, T);
      g.gain.linearRampToValueAtTime(vel, T + len * 0.45);
      g.gain.linearRampToValueAtTime(0, T + len);
      o.start(T); o2.start(T); o.stop(T + len + 0.1); o2.stop(T + len + 0.1);
    }

    // The cell: twelve pulses, mostly notes and a few rests, each an index
    // into the chord's pitches, wandering by steps, so one contour is heard
    // through every chord. Accents on its strong pulses.
    const cell = [];
    { let j = 2;
      for (let i = 0; i < CELL; i++) {
        if (i > 0 && rng() < 0.22) { cell.push(-1); continue; }
        j = clamp(j + Math.round((rng() - 0.5) * 3.2), 0, 4);
        cell.push(j);
      } }
    const accent = i => (i % 3 === 0 ? 1 : 0.72) * (i === 0 ? 1.1 : 1);
    const sectionLen = voss(6), holdLen = voss(6), breathLen = voss(6);

    let chord = rng() * CHORDS.length | 0, sectionEnd = 0;
    const pitch = (i, octave = 0) => CHORDS[chord][1 + cell[i]] + 12 * octave;
    // the first marimba on the grid; the second on its own clock, ahead by
    // phase pulses, pulling one pulse further ahead over a glide, then held
    let n1 = 0, t2 = 0, m2 = 0, phase = 0, glideEnd = -1, holdEnd = 12 + 20 * holdLen(), glideLen = 10;
    let breathAt = 2, breathStart = 0, breathEnd = 0, breathOn = false, breathNotes = [];

    function schedule(until) {
      const tEnd = until - t0;
      // the first marimba, the pulse, and the section's turns on its bar lines
      for (let t; (t = n1 * PULSE) < tEnd; n1++) {
        const i = n1 % CELL;
        if (i === 0 && t >= sectionEnd) {
          if (sectionEnd > 0) chord = (chord + 1) % CHORDS.length;
          sectionEnd = t + 20 + 30 * sectionLen();
        }
        if (cell[i] >= 0) marimba(t, pitch(i), 0.22 * accent(i) * (0.9 + 0.2 * rng()), marL);
        // the breaths: pulsed chords swelling and dying away
        if (t >= breathAt && !breathOn) {
          breathOn = true;
          const len = 4 + 5 * breathLen();
          breathStart = t; breathEnd = t + len;
          const pool = CHORDS[chord].slice(1);
          breathNotes = pool.filter(() => rng() < 0.6).slice(0, 4);
          if (breathNotes.length < 2) breathNotes = pool.slice(0, 3);
          bassNote(t, CHORDS[chord][0], len + 0.5, 0.5);
        }
        if (breathOn) {
          const x = (t - breathStart) / (breathEnd - breathStart);
          const env = Math.sin(Math.PI * clamp(x, 0, 1)) ** 1.5;
          breathNotes.forEach((m, k) => windPulse(t + 0.005 * k, m, 0.22 * env * (i % 2 ? 0.8 : 1), (k / 3) * 1.2 - 0.6));
          if (t >= breathEnd) { breathOn = false; breathAt = t + 0.8 + 2.5 * rng(); }
        }
      }
      // the second marimba
      while (t2 < tEnd) {
        const i = m2 % CELL;
        if (cell[i] >= 0) marimba(t2 + 0.004, pitch(i), 0.2 * accent(i) * (0.9 + 0.2 * rng()), marR);
        m2++;
        if (t2 >= glideEnd && glideEnd > 0) { // the glide done: one pulse ahead, back on the grid
          t2 = Math.round(t2 / PULSE) * PULSE;
          phase = (phase + 1) % CELL;
          glideEnd = -1;
          holdEnd = t2 + 12 + 28 * holdLen();
        }
        if (glideEnd < 0 && t2 >= holdEnd) { glideLen = 8 + 10 * rng(); glideEnd = t2 + glideLen; }
        // pulling ahead: one pulse more over the glide
        t2 += glideEnd > 0 ? PULSE * glideLen / (glideLen + PULSE) : PULSE;
      }
    }

    const time = () => ac.currentTime - t0;
    return { schedule, hear, time, music };
  }

  // The player: a context made on the first play() (it has to come from a
  // click or a key press), faded in and out, suspended while off. It plays
  // the squeegee, with the music (play(true)) or without it (play(false)).
  // hear(s) is what the blade did over its last frame: heard straight away,
  // just far enough ahead to be scheduled cleanly, and not at all while the
  // sound is off.
  const NOW = 0.03;
  function player(seed) {
    let ac, master, sound, timer, off;
    const on = () => !!timer;
    function play(withMusic = true) {
      if (ac) sound.music(withMusic, master.gain.value < 1e-3 ? 0 : withMusic ? 1.5 : 0.5);
      if (on()) return;
      if (!ac) {
        ac = new AudioContext({ latencyHint: 'playback' });
        const limit = ac.createDynamicsCompressor(); // only a safety net
        limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20;
        limit.attack.value = 0.003; limit.release.value = 0.25;
        limit.connect(ac.destination);
        master = ac.createGain();
        master.gain.value = 0;
        master.connect(limit);
        sound = graph(ac, seed, master);
        sound.music(withMusic, 0);
      }
      clearTimeout(off);
      ac.resume();
      const tick = () => sound.schedule(ac.currentTime + AHEAD);
      tick();
      timer = setInterval(tick, 250);
      const g = master.gain, now = ac.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(LEVEL, now + 1.5);
    }
    function stop() {
      if (!on()) return;
      clearInterval(timer); timer = null;
      const g = master.gain, now = ac.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.5);
      off = setTimeout(() => ac.suspend(), 600);
    }
    const hear = s => { if (on()) sound.hear(sound.time() + NOW, s); };
    return { play, stop, on, hear };
  }

  return { graph, player };
})();
