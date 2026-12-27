// Every sound is made here; there are no audio files to load.
// The voices are soft on purpose: sine and triangle waves with a quick fade in and a long fade out, like a small
// wooden xylophone, all of it behind a low-pass filter so nothing is sharp. Notes sit in the middle of the keyboard.
//
//   sound.play('right')      one of the named effects below
//   sound.note(step)         one note of a scale (step 0 to 10), for things that climb
//   sound.setLevel(0 to 1)   how loud everything is; kept in this browser (`bibleguessr-volume`), on or off is `enabled`
let ctx = null;
let master = null;
let noiseBuf = null;
let noiseOut = null;
let bright = null;   // round the filter: only the bell uses it
let level = null;    // how loud the player wants it; then a limiter, so that many sounds at once never crackle
let waking = 0;      // when the sound was last asked to start or start again, while it has not yet
const lastOf = new Map();      // when each effect was last made: the same one again at once is one sound, not two
let lastBlip = -1;   // when the last small blip was made (ms, the page's clock: the sound's own clock stands still at 0 until it has started)
let vmul = 1;   // how loud the effect being scheduled right now is, 0 to 1
// A key sounds the moment it is pressed down, not when the finger or the button comes up (2026-12-18: the user heard
// every sound late). The page tells this module of a press (press()); the key's own click a moment later then asks
// for its little key sound (move, select, back) again, and that second one is not made. Which of the three a kind of
// key makes is learned from its first click, so the press sounds as the key always did.
const KEY_SOUNDS = new Set(['move', 'select', 'back']);
const learned = new Map();      // a kind of key (its class) -> the key sound its click asks for
let pressed = null;             // { kind } from the press until just after its click

const stored = (() => { try { return localStorage.getItem('clack-sound'); } catch { return null; } })();
const LEVEL_KEY = 'bibleguessr-volume';
const storedLevel = (() => { try { const n = Number(localStorage.getItem(LEVEL_KEY)); return Number.isFinite(n) && n > 0 && n <= 1 ? n : 1; } catch { return 1; } })();
const TRIM = 0.7;      // the limiter turns everything up a little by itself: this takes it back
// The browser may stop the sound (another app, a call, a page put away: 'suspended', or 'interrupted' on an iPhone).
// Ask for it back. What is asked for while it stays stopped is not kept: it would all be heard at once later.
function awake() {
  if (ctx.state === 'running') { waking = 0; return true; }
  const now = performance.now();
  if (!waking) waking = now;
  const p = ctx.resume && ctx.resume();
  if (p && p.catch) p.catch(() => {});
  return now - waking < 500;
}
// C major pentatonic from C4
const SCALE = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const N = { G3: 196, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, C6: 1046.5 };

// One voice: a wave that starts at f0 and may slide to f1. It fades in over a few thousandths of a second (no click),
// then dies away over `dur` seconds the way a struck bar does.
function tone(type, f0, f1, dur, vol, at = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  vol *= vmul;
  const rise = Math.min(0.004, dur * 0.3);      // struck at once: a slow rise is heard as late
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + rise);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.03);
}
// a struck bar: the note, and a quiet one an octave under it for warmth
function bar(f, dur, vol, at = 0) {
  tone('triangle', f, 0, dur, vol, at);
  tone('sine', f / 2, 0, dur * 1.2, vol * 0.45, at);
}
// a breath of noise, muffled: a soft whoosh or thump, never a hiss
function hiss(dur, vol, at = 0, rate = 1) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = noiseBuf;
  src.playbackRate.value = rate;
  vol *= vmul;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(g).connect(noiseOut);
  src.start(t, Math.random() * 0.5, dur + 0.03);
}
// A struck bell. What makes metal sound like metal: its partials are not in tune with one another, each dies at its
// own pace (the high ones first), and two pairs sit a hair apart, so the ring shimmers. These are the proportions of
// Risset's bell: [pitch against f, how loud, how long it lasts against dur]. A click of the hammer starts it.
// It does not go through the soft filter the other voices share: a bell with its top taken off is a xylophone.
const BELL = [[0.56, 1, 1], [0.563, 0.67, 0.9], [0.92, 1, 0.65], [0.923, 1.8, 0.55], [1.19, 2.67, 0.325], [1.7, 1.67, 0.35], [2, 1.46, 0.25], [2.74, 1.33, 0.2], [3, 1.33, 0.15], [3.76, 1, 0.1], [4.07, 1.33, 0.075]];
const BELL_SUM = BELL.reduce((sum, p) => sum + p[1], 0);
function bell(f, dur, vol, at = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  vol *= vmul;
  for (const [ratio, amp, life] of BELL) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f * ratio;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime((vol * amp) / BELL_SUM, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * life);
    o.connect(g).connect(bright);
    o.start(t);
    o.stop(t + dur * life + 0.05);
  }
  // the hammer on the rim: a few thousandths of a second of noise, high up
  const src = ctx.createBufferSource();
  const band = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuf;
  band.type = 'bandpass';
  band.frequency.value = Math.min(6000, f * 3.2);
  band.Q.value = 1.2;
  g.gain.setValueAtTime(vol * 0.5, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  src.connect(band).connect(g).connect(bright);
  src.start(t, Math.random() * 0.5, 0.05);
}
// a run of notes, one after another
const run = (notes, each, vol, gap = each * 0.6) => notes.forEach((f, k) => bar(f, each, vol, k * gap));

const FX = {
  // moving the cursor, pressing a small key
  move: () => tone('sine', 392, 0, 0.06, 0.09),
  // choosing something
  select: () => { bar(N.E4, 0.12, 0.11); bar(N.A4, 0.2, 0.11, 0.04); },
  back: () => { bar(N.E4, 0.12, 0.1); bar(N.C4, 0.2, 0.1, 0.04); },
  // a slider looks closer at what is under its thumb, or steps back from it (BibleGuessr's rod)
  zoomIn: () => { tone('triangle', N.E4, N.E5, 0.17, 0.1); tone('sine', N.A5, 0, 0.1, 0.07, 0.13); },
  zoomOut: () => { tone('triangle', N.E5, N.E4, 0.17, 0.1); tone('sine', N.A3, 0, 0.12, 0.08, 0.13); },
  // a game starts, a page opens
  start: () => run([N.C4, N.E4, N.G4, N.C5], 0.26, 0.11, 0.09),
  // one letter of text being typed out
  type: () => tone('sine', 330, 0, 0.03, 0.045),
  right: () => { run([N.G4, N.C5, N.E5], 0.3, 0.12, 0.085); tone('sine', N.C4, 0, 0.5, 0.08); },
  wrong: () => { tone('sine', N.A3, N.G3, 0.22, 0.16); tone('sine', 165, 147, 0.3, 0.14, 0.16); },
  // points arriving
  coin: () => { bar(N.E5, 0.14, 0.1); bar(N.A5, 0.34, 0.1, 0.045); },
  // losing health
  hurt: () => { hiss(0.16, 0.5, 0, 0.5); tone('sine', 170, 70, 0.26, 0.26); },
  // BibleGuessr's brawl, a punch by how well its thrower guessed (hurt, above, is the plain hit): one that meets only
  // air, one that brushes past, a heavy one, and the perfect one, which rings
  swing: () => { hiss(0.2, 0.34, 0, 1.7); tone('sine', 300, 150, 0.16, 0.05); },
  hitLight: () => { hiss(0.07, 0.3, 0, 0.8); tone('sine', 230, 130, 0.11, 0.15); },
  hitHeavy: () => { hiss(0.13, 0.6, 0, 0.4); tone('sine', 135, 44, 0.36, 0.34); tone('triangle', 250, 90, 0.1, 0.12); },
  hitPerfect: () => { hiss(0.13, 0.6, 0, 0.4); tone('sine', 135, 40, 0.42, 0.34); bell(1568, 1.1, 0.2, 0.03); run([N.G5, N.C6], 0.3, 0.07, 0.09); },
  // an ability can be used again; one of a rival's has caught me
  ready: () => { bar(N.G5, 0.14, 0.045); bar(N.C6, 0.24, 0.045, 0.06); },
  snared: () => { tone('triangle', 392, 174, 0.3, 0.15); tone('sine', 98, 0, 0.3, 0.16, 0.04); },
  // the trays: a book's key goes down with a click, a chapter's or a verse's with a lighter one, and the arrows step
  pickBook: () => { hiss(0.03, 0.5, 0, 2.4); tone('triangle', 560, 400, 0.06, 0.13); tone('sine', N.A4, 0, 0.16, 0.07, 0.035); },
  pickNum: () => { hiss(0.02, 0.35, 0, 2.8); tone('triangle', 740, 600, 0.05, 0.1); },
  step: () => tone('sine', 494, 0, 0.035, 0.05),
  heal: () => run([N.G4, N.C5, N.G5], 0.3, 0.1, 0.09),
  tick: () => tone('sine', 523, 0, 0.045, 0.07),
  // the last seconds
  warn: () => { tone('sine', N.A3, 0, 0.14, 0.2); tone('sine', N.A3, 0, 0.14, 0.2, 0.2); },
  warnLast: () => { tone('sine', N.D4, 0, 0.14, 0.22); tone('sine', N.D4, 0, 0.14, 0.22, 0.16); },      // the very last ones
  // something heavy coming down
  land: () => { hiss(0.09, 0.45, 0, 0.35); tone('sine', 130, 55, 0.2, 0.36); },
  drop: () => tone('sine', 440, 110, 0.34, 0.14),
  join: () => { bar(N.G4, 0.14, 0.1); bar(N.C5, 0.26, 0.1, 0.045); },
  turn: () => { bar(N.D5, 0.14, 0.1); bar(N.G5, 0.3, 0.1, 0.05); },
  win: () => { run([N.C4, N.E4, N.G4, N.C5, N.E5, N.G5], 0.4, 0.11, 0.11); tone('sine', N.C4 / 2, 0, 1.1, 0.14, 0.44); },
  lose: () => run([N.G4, N.E4, N.D4, N.C4], 0.42, 0.11, 0.2),
  // one screen wiping into the next
  wipe: () => hiss(0.22, 0.22, 0, 0.8),
  // a bar filling up
  mana: () => tone('sine', N.G4, N.D5, 0.16, 0.12),
  // turning into something bigger
  evolve: () => { run([N.C4, N.G4, N.C5, N.E5, N.G5, N.C6], 0.5, 0.1, 0.075); tone('sine', N.C4 / 2, 0, 0.9, 0.14); },
  // bubbles let go, one after another
  attack: () => [300, 380, 470, 360, 520].forEach((f, k) => tone('sine', f, f * 1.9, 0.09, 0.14, k * 0.07)),
  // out for now
  faint: () => { tone('sine', N.G4, N.G3, 0.4, 0.16); hiss(0.2, 0.25, 0.1, 0.4); },
  // the bell at the ringside: one stroke to start a bout, three quick ones when it is over (each cuts the one before
  // short, the last rings out)
  bell: () => bell(1040, 1.9, 0.34),
  bell3: () => { bell(1040, 0.5, 0.3); bell(1040, 0.5, 0.3, 0.2); bell(1040, 2.1, 0.34, 0.4); },
  // BibleGuessr's brawl, the round's summary: the nearest guess lands on the post and it rings, a small high bell
  // (nothing like the ringside one); twice, the second higher, when the nearest was mine
  near: () => bell(1760, 0.5, 0.16),
  nearMe: () => { bell(1760, 0.32, 0.18); bell(2349, 0.9, 0.2, 0.11); },
  // BibleGuessr's brawl, a skill being used. First the mana is drawn in, the same for all four...
  charge: () => { tone('sine', 300, 760, 0.2, 0.1); tone('triangle', 600, 1500, 0.18, 0.05, 0.03); },
  // ...then each has a voice of its own. The book is named: three bright notes and a high one ringing over them
  skillBook: () => { run([N.E5, N.A5, N.C6], 0.3, 0.1, 0.07); tone('sine', N.C6 * 1.5, 0, 0.5, 0.05, 0.2); },
  // the Iron Fist is cocked: a low thump, and iron ringing over it
  skillFist: () => { tone('triangle', 150, 52, 0.22, 0.24); tone('sine', 96, 40, 0.3, 0.18, 0.02); bar(N.E5, 0.3, 0.07, 0.05); bar(N.A5, 0.4, 0.05, 0.09); },
  // the Compass: the needle ticks round, slowing, and settles on a note
  skillCompass: () => { [0, 0.045, 0.095, 0.155, 0.225].forEach((at) => tone('square', 1900, 0, 0.018, 0.035, at)); bar(N.A5, 0.14, 0.08, 0.3); bar(N.E5 * 2, 0.4, 0.09, 0.4); },
  // Babel, the words turn round: three notes up, and the same three back down
  skillBabel: () => { [N.C5, N.E5, N.G5, N.G5, N.E5, N.C5].forEach((f, k) => bar(f, 0.13, 0.09, k * 0.07 + (k > 2 ? 0.05 : 0))); hiss(0.2, 0.2, 0.2, 1.3); },
  // the marks are rubbed off the slider: a long stroke that falls away
  skillBlank: () => { hiss(0.34, 0.42, 0, 1.4); tone('triangle', 880, 190, 0.34, 0.1); tone('sine', 190, 0, 0.14, 0.08, 0.3); },
  // the power goes: the hum runs down, and the breaker drops
  skillDark: () => { tone('triangle', 240, 36, 0.62, 0.2); tone('sine', 120, 30, 0.62, 0.16); hiss(0.07, 0.5, 0.05, 0.3); tone('sine', 92, 44, 0.24, 0.3, 0.05); },
};

export const sound = {
  enabled: stored !== 'off',
  level: storedLevel,

  unlock() {
    if (ctx) { waking = 0; awake(); return; }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      // everything goes through one low-pass filter: it takes the edge off whatever is left
      const soften = ctx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = 3400;
      soften.Q.value = 0.4;
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -8;
      limit.knee.value = 4;
      limit.ratio.value = 14;
      limit.attack.value = 0.002;
      limit.release.value = 0.12;
      limit.connect(ctx.destination);
      level = ctx.createGain();
      level.gain.value = this.level * TRIM;
      level.connect(limit);
      soften.connect(level);
      master = ctx.createGain();
      master.gain.value = 0.75;
      master.connect(soften);
      bright = ctx.createGain();
      bright.gain.value = 0.75;
      bright.connect(level);
      // noise gets a second, lower filter of its own
      noiseOut = ctx.createBiquadFilter();
      noiseOut.type = 'lowpass';
      noiseOut.frequency.value = 900;
      noiseOut.Q.value = 0.3;
      noiseOut.connect(master);
      const len = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch { ctx = null; }
  },

  setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem('clack-sound', on ? 'on' : 'off'); } catch { /* private mode */ }
  },

  // how loud, 0 to 1: heard at once, and kept
  setLevel(n) {
    this.level = Math.max(0.05, Math.min(1, Number(n) || 0));
    if (level) level.gain.setTargetAtTime(this.level * TRIM, ctx.currentTime, 0.01);
    try { localStorage.setItem(LEVEL_KEY, String(Math.round(this.level * 100) / 100)); } catch { /* private mode */ }
  },

  play(name, v = 1) {
    if (!ctx || !this.enabled || !FX[name]) return;
    if (pressed && KEY_SOUNDS.has(name)) { learned.set(pressed.kind, name); pressed = null; return; }      // already heard at the press
    if (!awake()) return;
    const now = performance.now();
    if (now - (lastOf.get(name) ?? -1e4) < (name === 'step' ? 70 : name === 'type' ? 0 : 35)) return;
    lastOf.set(name, now);
    if (name === 'type' || name === 'move' || name === 'tick') {
      if (lastBlip >= 0 && now - lastBlip < 25) return;   // a burst stays a rattle
      lastBlip = now;
    }
    vmul = Math.max(0, Math.min(1.5, v));
    FX[name]();
    vmul = 1;
  },

  // a key of this kind was pressed down just now: its sound is made now (the one its click asked for last time, or
  // `guess`), and the same sound asked for by its click is then skipped
  press(kind, guess) {
    pressed = null;
    if (!ctx || !this.enabled) return;
    this.play(learned.get(kind) || guess);
    pressed = { kind };
  },
  // the click that followed the press has been answered (or there was none): nothing more is skipped
  unpress() { pressed = null; },

  // one note of the scale
  note(step, v = 1) {
    if (!ctx || !this.enabled || !awake()) return;
    bar(SCALE[Math.max(0, Math.min(SCALE.length - 1, Math.round(step)))], 0.22, 0.1 * v);
  },
};

// back to the page: the sound may have been stopped while it was away
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) { waking = 0; awake(); } });

// A short buzz on phones that have one. `kind`: 'tap', 'ok', 'bad'.
export function haptic(kind = 'tap') {
  if (!navigator.vibrate) return;
  // a browser refuses to buzz before the first tap, and says so in the console: wait for one
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate(kind === 'bad' ? [30, 40, 30] : kind === 'ok' ? [12, 30, 24] : 10); } catch { /* not allowed */ }
}
