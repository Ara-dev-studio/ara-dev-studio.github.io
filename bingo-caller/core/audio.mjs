/**
 * Synthesized Web Audio API chimes & Web Speech API voice callout helpers.
 * Zero external audio files; degrades gracefully when audio/speech is unavailable.
 */

let sharedCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(freq, startOffset, duration, { type = 'sine', gain = 0.14 } = {}) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(gain, now + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore audio context errors on restricted devices.
  }
}

export function playDrawChime(enabled = true) {
  if (!enabled) return;
  playTone(587.33, 0, 0.14, { type: 'triangle', gain: 0.15 });
  playTone(880, 0.08, 0.22, { type: 'sine', gain: 0.16 });
}

export function playUndoTick(enabled = true) {
  if (!enabled) return;
  playTone(440, 0, 0.09, { type: 'sine', gain: 0.1 });
  playTone(329.63, 0.06, 0.12, { type: 'sine', gain: 0.1 });
}

export function playWinFanfare(enabled = true) {
  if (!enabled) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    playTone(freq, idx * 0.1, idx === notes.length - 1 ? 0.45 : 0.16, {
      type: 'triangle',
      gain: 0.18,
    });
  });
}

export function playBogeyTone(enabled = true) {
  if (!enabled) return;
  playTone(220, 0, 0.18, { type: 'sawtooth', gain: 0.08 });
  playTone(185, 0.14, 0.25, { type: 'sawtooth', gain: 0.08 });
}

/**
 * Returns sorted English voices (en-GB preferred, then en-US, then others).
 */
export function getAvailableVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  const voices = window.speechSynthesis.getVoices() || [];
  const score = (v) => {
    const lang = (v.lang || '').toLowerCase();
    if (lang.startsWith('en-gb')) return 0;
    if (lang.startsWith('en-us')) return 1;
    if (lang.startsWith('en')) return 2;
    return 3;
  };
  return voices.slice().sort((a, b) => score(a) - score(b));
}

export function cancelSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Speaks callout text using Web Speech API.
 * @param {string} text
 * @param {{ enabled?: boolean, voiceURI?: string, rate?: number }} [opts]
 */
export function speakText(text, { enabled = true, voiceURI = '', rate = 0.98 } = {}) {
  if (!enabled || !text) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = getAvailableVoices();
    if (voiceURI) {
      const match = voices.find((v) => v.voiceURI === voiceURI);
      if (match) utter.voice = match;
    } else if (voices.length > 0) {
      utter.voice = voices[0];
    }
    utter.rate = Math.max(0.65, Math.min(1.4, Number(rate) || 0.98));
    utter.pitch = 1.02;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis failures.
  }
}
