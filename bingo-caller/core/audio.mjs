/**
 * Synthesized Web Audio API chimes & Web Speech API voice callout helpers.
 * Zero external audio files; degrades gracefully when audio/speech is unavailable.
 */

const NOVELTY_VOICES = new Set([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'eddy',
  'flo',
  'good news',
  'grandma',
  'grandpa',
  'jester',
  'organ',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
]);

let sharedCtx = null;
let activeClipAudio = null;
let clipGeneration = 0;
const activeUtterances = new Set();
let speechGeneration = 0;
let pendingSpeakTimer = null;

function isNoveltyVoice(voice) {
  const baseName = String(voice?.name || '')
    .split('(')[0]
    .trim()
    .toLowerCase();
  return NOVELTY_VOICES.has(baseName);
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  return sharedCtx;
}

/**
 * Unlocks/resumes the shared AudioContext inside a user gesture.
 * @returns {Promise<'running'|'suspended'|'unavailable'>}
 */
export async function unlockAudio() {
  const ctx = getAudioContext();
  if (!ctx) return 'unavailable';
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Ignore resume errors on restricted devices.
    }
  }
  return ctx.state || 'running';
}

/**
 * Schedules a synthesized tone after ensuring `ctx` is running.
 * @param {AudioContext} ctx
 * @param {number} freq
 * @param {number} startOffset
 * @param {number} duration
 * @param {{ type?: OscillatorType, gain?: number }} [opts]
 */
export async function scheduleTone(ctx, freq, startOffset, duration, { type = 'sine', gain = 0.24 } = {}) {
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume();
    }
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

function playTone(freq, startOffset, duration, opts) {
  const ctx = getAudioContext();
  if (!ctx) return;
  void scheduleTone(ctx, freq, startOffset, duration, opts);
}

export function playDrawChime(enabled = true) {
  if (!enabled) return;
  playTone(587.33, 0, 0.15, { type: 'triangle', gain: 0.22 });
  playTone(880, 0.08, 0.24, { type: 'sine', gain: 0.24 });
}

export function playUndoTick(enabled = true) {
  if (!enabled) return;
  playTone(440, 0, 0.09, { type: 'sine', gain: 0.16 });
  playTone(329.63, 0.06, 0.12, { type: 'sine', gain: 0.16 });
}

export function playWinFanfare(enabled = true) {
  if (!enabled) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    playTone(freq, idx * 0.1, idx === notes.length - 1 ? 0.45 : 0.16, {
      type: 'triangle',
      gain: 0.24,
    });
  });
}

export function playBogeyTone(enabled = true) {
  if (!enabled) return;
  playTone(220, 0, 0.18, { type: 'sawtooth', gain: 0.14 });
  playTone(185, 0.14, 0.25, { type: 'sawtooth', gain: 0.14 });
}

function voiceRank(v) {
  const lang = String(v?.lang || '').toLowerCase();
  const langScore = lang.startsWith('en-gb') ? 0 : lang.startsWith('en-us') ? 1 : lang.startsWith('en') ? 2 : 3;
  const localScore = v?.localService ? 0 : 1;
  const noveltyScore = isNoveltyVoice(v) ? 1 : 0;
  return [langScore, localScore, noveltyScore];
}

function compareVoices(a, b) {
  const ra = voiceRank(a);
  const rb = voiceRank(b);
  for (let i = 0; i < ra.length; i += 1) {
    if (ra[i] !== rb[i]) return ra[i] - rb[i];
  }
  return String(a?.name || '').localeCompare(String(b?.name || ''));
}

/**
 * Selects the best matching voice from `voices`, honoring `voiceURI` when present.
 * @param {SpeechSynthesisVoice[]} voices
 * @param {string} [voiceURI]
 */
export function selectPreferredVoice(voices, voiceURI = '') {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  if (voiceURI) {
    const match = voices.find((v) => v.voiceURI === voiceURI);
    if (match) return match;
  }
  return voices.slice().sort(compareVoices)[0] || null;
}

/**
 * Returns sorted English voices (en-GB natural local preferred, then en-US, then others).
 */
export function getAvailableVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  const voices = window.speechSynthesis.getVoices() || [];
  return voices.slice().sort(compareVoices);
}

export function cancelSpeech() {
  speechGeneration += 1;
  if (pendingSpeakTimer !== null) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  activeUtterances.clear();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Speaks callout text using Web Speech API without the Chromium cancel-before-speak drop bug.
 * @param {string} text
 * @param {{ enabled?: boolean, voiceURI?: string, rate?: number, onStatus?: (s: { state: string, message: string }) => void }} [opts]
 */
export function speakText(text, { enabled = true, voiceURI = '', rate = 0.98, onStatus } = {}) {
  if (!enabled || !text) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    onStatus?.({ state: 'unavailable', message: 'Speech synthesis not supported in this browser.' });
    return;
  }

  stopRecordedClip();
  const synth = window.speechSynthesis;
  const gen = ++speechGeneration;
  if (pendingSpeakTimer !== null) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }

  const enqueueUtterance = () => {
    if (gen !== speechGeneration) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      const voice = selectPreferredVoice(getAvailableVoices(), voiceURI);
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang || 'en-GB';
      } else {
        utter.lang = 'en-GB';
      }
      utter.volume = 1;
      utter.rate = Math.max(0.65, Math.min(1.4, Number(rate) || 0.98));
      utter.pitch = 1.0;

      activeUtterances.add(utter);
      utter.onstart = () => {
        onStatus?.({ state: 'speaking', message: `Speaking: ${text}` });
      };
      utter.onend = () => {
        activeUtterances.delete(utter);
        onStatus?.({ state: 'ended', message: `Spoke: ${text}` });
      };
      utter.onerror = (err) => {
        activeUtterances.delete(utter);
        const reason = err?.error || 'unknown';
        if (reason !== 'canceled' && reason !== 'interrupted') {
          onStatus?.({ state: 'error', message: `Speech error (${reason}). Try opening in Safari/Chrome.` });
        }
      };

      if (typeof synth.resume === 'function') {
        synth.resume();
      }
      synth.speak(utter);
    } catch {
      onStatus?.({ state: 'error', message: 'Speech synthesis failed to start.' });
    }
  };

  if (synth.speaking || synth.pending) {
    synth.cancel();
    pendingSpeakTimer = setTimeout(() => {
      pendingSpeakTimer = null;
      enqueueUtterance();
    }, 40);
  } else {
    enqueueUtterance();
  }
}

export function stopRecordedClip() {
  clipGeneration += 1;
  if (activeClipAudio) {
    try {
      activeClipAudio.pause();
      activeClipAudio.currentTime = 0;
    } catch {
      // Ignore cleanup errors.
    }
    activeClipAudio = null;
  }
}

/**
 * Plays a recorded Voice Studio clip data URL.
 * Returns `'played'` when started, `'aborted'` if superseded/stopped, or `'failed'` to fall back to TTS.
 * @param {string} dataUrl
 * @param {{ enabled?: boolean, onStatus?: (s: { state: string, message: string }) => void }} [opts]
 * @returns {Promise<'played'|'aborted'|'failed'>}
 */
export async function playRecordedClip(dataUrl, { enabled = true, onStatus } = {}) {
  if (!enabled || !dataUrl || typeof Audio === 'undefined') return 'failed';
  stopRecordedClip();
  cancelSpeech();
  const gen = ++clipGeneration;
  let audio = null;
  try {
    audio = new Audio(dataUrl);
    activeClipAudio = audio;
    audio.onended = () => {
      if (activeClipAudio === audio) activeClipAudio = null;
      if (gen === clipGeneration) {
        onStatus?.({ state: 'ended', message: 'Played custom Voice Studio clip' });
      }
    };
    audio.onerror = () => {
      if (activeClipAudio === audio) activeClipAudio = null;
    };
    await audio.play();
    if (gen !== clipGeneration) {
      if (activeClipAudio === audio) activeClipAudio = null;
      try { audio.pause(); } catch { /* ignore */ }
      return 'aborted';
    }
    onStatus?.({ state: 'speaking', message: 'Playing custom Voice Studio clip' });
    return 'played';
  } catch {
    if (audio && activeClipAudio === audio) activeClipAudio = null;
    return gen !== clipGeneration ? 'aborted' : 'failed';
  }
}

export function getAudioDiagnostics() {
  const speechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  const voices = speechSupported ? getAvailableVoices() : [];
  const preferred = selectPreferredVoice(voices);
  return {
    audioContextState: sharedCtx ? sharedCtx.state : 'uninitialized',
    speechSupported,
    voiceCount: voices.length,
    selectedVoiceName: preferred ? `${preferred.name} (${preferred.lang})` : 'None',
  };
}
