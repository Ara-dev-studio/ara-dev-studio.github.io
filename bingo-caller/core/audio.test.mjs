import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { selectPreferredVoice, scheduleTone, speakText, cancelSpeech, playRecordedClip, stopRecordedClip } from './audio.mjs';

describe('audio.mjs', () => {
  const origWindow = globalThis.window;
  const origUtterance = globalThis.SpeechSynthesisUtterance;

  beforeEach(() => {
    cancelSpeech();
  });

  afterEach(() => {
    cancelSpeech();
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    if (origUtterance === undefined) delete globalThis.SpeechSynthesisUtterance;
    else globalThis.SpeechSynthesisUtterance = origUtterance;
  });

  it('prefers natural local en-GB voice over novelty and remote voices, and honors voiceURI', () => {
    const voices = [
      { name: 'Eddy (English (United Kingdom))', lang: 'en-GB', localService: true, voiceURI: 'eddy-gb' },
      { name: 'Google UK English Female', lang: 'en-GB', localService: false, voiceURI: 'google-gb' },
      { name: 'Samantha', lang: 'en-US', localService: true, voiceURI: 'samantha-us' },
      { name: 'Daniel', lang: 'en-GB', localService: true, voiceURI: 'daniel-gb' },
    ];

    assert.equal(selectPreferredVoice(voices)?.voiceURI, 'daniel-gb');
    assert.equal(selectPreferredVoice(voices, 'samantha-us')?.voiceURI, 'samantha-us');
    assert.equal(selectPreferredVoice([]), null);
  });

  it('awaits ctx.resume() before scheduling oscillator start when suspended', async () => {
    const events = [];
    const mockCtx = {
      state: 'suspended',
      currentTime: 10,
      destination: {},
      async resume() {
        events.push('resume');
        this.state = 'running';
        this.currentTime = 10.5;
      },
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: () => {} },
          connect: () => {},
          start: (t) => events.push(`start:${t}`),
          stop: (t) => events.push(`stop:${t}`),
        };
      },
      createGain() {
        return {
          gain: {
            setValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          connect: () => {},
        };
      },
    };

    await scheduleTone(mockCtx, 440, 0, 0.1);
    assert.equal(events[0], 'resume');
    assert.equal(events[1], 'start:10.5');
  });

  it('speaks immediately when idle and defers after cancel when busy without overlapping', async () => {
    const calls = [];
    const mockSynth = {
      speaking: false,
      pending: false,
      getVoices: () => [{ name: 'Daniel', lang: 'en-GB', localService: true, voiceURI: 'daniel-gb' }],
      cancel: () => calls.push('cancel'),
      resume: () => calls.push('resume'),
      speak: (u) => calls.push(`speak:${u.text}`),
    };

    globalThis.window = { speechSynthesis: mockSynth };
    globalThis.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };

    // Idle: speaks immediately without cancel()
    speakText('Legs Eleven, number 11');
    assert.deepEqual(calls, ['resume', 'speak:Legs Eleven, number 11']);

    // Busy: cancels and defers; rapid second call supersedes first
    calls.length = 0;
    mockSynth.speaking = true;
    speakText('First ball');
    speakText('Two Fat Ladies, number 88');
    assert.deepEqual(calls, ['cancel', 'cancel']);

    await new Promise((r) => setTimeout(r, 70));
    assert.deepEqual(calls, ['cancel', 'cancel', 'resume', 'speak:Two Fat Ladies, number 88']);
  });

  it('plays recorded Voice Studio clips, distinguishes aborted from failed, and falls back cleanly', async () => {
    const origAudio = globalThis.Audio;
    const events = [];
    globalThis.Audio = class {
      constructor(src) {
        this.src = src;
      }
      async play() {
        events.push(`play:${this.src}`);
      }
      pause() {
        events.push('pause');
      }
    };

    try {
      const ok = await playRecordedClip('data:audio/webm;base64,QUJD');
      assert.equal(ok, 'played');
      assert.deepEqual(events, ['play:data:audio/webm;base64,QUJD']);

      // Interrupted mid-play returns 'aborted' so caller does not trigger zombie TTS
      globalThis.Audio = class {
        async play() {
          stopRecordedClip();
          throw new Error('AbortError');
        }
        pause() {}
      };
      const aborted = await playRecordedClip('data:audio/webm;base64,QUJD');
      assert.equal(aborted, 'aborted');

      // Real playback failure returns 'failed' so caller can fall back to TTS
      globalThis.Audio = class {
        async play() {
          throw new Error('NotSupportedError');
        }
      };
      const fail = await playRecordedClip('data:audio/webm;base64,QUJD');
      assert.equal(fail, 'failed');
    } finally {
      if (origAudio === undefined) delete globalThis.Audio;
      else globalThis.Audio = origAudio;
    }
  });
});
