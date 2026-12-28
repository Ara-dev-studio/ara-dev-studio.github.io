import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { selectPreferredVoice, scheduleTone, speakText, cancelSpeech } from './audio.mjs';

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
});
