import {
  MODES,
  formatSpokenCall,
} from './core/calls.mjs';
import {
  createGame,
  drawNextBall,
  undoLastBall,
  verifyClaim,
  recordWinner,
  setStage,
  setCallStyle,
  serializeState,
  deserializeState,
} from './core/game.mjs';
import { generateCardForMode, evaluateCardProgress } from './core/cards.mjs';
import {
  playDrawChime,
  playUndoTick,
  playWinFanfare,
  playBogeyTone,
  getAvailableVoices,
  speakText,
  cancelSpeech,
  unlockAudio,
  getAudioDiagnostics,
  playRecordedClip,
  stopRecordedClip,
} from './core/audio.mjs';
import {
  parseStudioTakesPack,
  buildClipDataUrl,
  saveVoicePackToDb,
  loadVoicePackFromDb,
  clearVoicePackFromDb,
} from './core/voicePack.mjs';
import {
  launchConfetti,
  renderMasterBoard,
  buildCardTable,
  renderWinnersList,
  renderStageSelectors,
  renderCallerStage,
  renderSettingsPanel,
  populateVoiceOptions,
  renderClaimResult,
  renderPrintSheet,
} from './ui/render.mjs';

const STORAGE_KEY = 'ara-bingo-caller-v1';
const SETTINGS_KEY = 'ara-bingo-settings-v1';

const defaultSettings = {
  voiceEnabled: true,
  soundEnabled: true,
  wakeLockEnabled: true,
  useVoicePack: true,
  voiceURI: '',
  voiceRate: 0.98,
  autoPaceSec: 6,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...defaultSettings };
    return { ...defaultSettings, ...JSON.parse(raw) };
  } catch {
    return { ...defaultSettings };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors.
  }
}

function loadGame() {
  try {
    return deserializeState(localStorage.getItem(STORAGE_KEY)) || createGame({ mode: '90' });
  } catch {
    return createGame({ mode: '90' });
  }
}

function saveGame() {
  try {
    localStorage.setItem(STORAGE_KEY, serializeState(state));
  } catch {
    // Ignore storage quota errors.
  }
}

let state = loadGame();
let settings = loadSettings();
let voicePack = null;
let playerCard = generateCardForMode(state.mode);
let dabbedSet = new Set();
let lastVerifiedNumbers = [];
let autoTimer = null;
let autoElapsedMs = 0;
let wakeLockSentinel = null;

const el = (id) => document.getElementById(id);
function setAudioStatus(message) {
  const statusEl = el('audio-status');
  if (statusEl) statusEl.textContent = message;
}

async function announceBall(ball) {
  if (!ball) return;
  playDrawChime(settings.soundEnabled);
  if (!settings.voiceEnabled) return;
  const clip = settings.useVoicePack && voicePack?.clips?.[ball];
  if (clip) {
    const played = await playRecordedClip(buildClipDataUrl(clip), {
      enabled: true,
      onStatus: ({ message }) => setAudioStatus(message),
    });
    if (played) return;
  }
  const customLine = settings.useVoicePack && voicePack?.customLines?.[ball];
  const phrase = customLine || formatSpokenCall(ball, state.mode, state.callStyle);
  speakText(phrase, {
    enabled: true,
    voiceURI: settings.voiceURI,
    rate: settings.voiceRate,
    onStatus: ({ message }) => setAudioStatus(message),
  });
}

function stopAutoCall() {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  autoElapsedMs = 0;
  el('auto-toggle-btn').setAttribute('aria-pressed', 'false');
  el('auto-toggle-btn').textContent = '▶ Auto';
  el('auto-progress-wrap').hidden = true;
  el('auto-progress-bar').style.width = '0%';
}

function startAutoCall() {
  if (!state.remaining.length) return;
  stopAutoCall();
  el('auto-toggle-btn').setAttribute('aria-pressed', 'true');
  el('auto-toggle-btn').textContent = '⏸ Pause';
  el('auto-progress-wrap').hidden = false;

  const intervalMs = Math.max(2000, Number(settings.autoPaceSec || 6) * 1000);
  const tickMs = 100;
  autoTimer = setInterval(() => {
    autoElapsedMs += tickMs;
    const pct = Math.min(100, (autoElapsedMs / intervalMs) * 100);
    el('auto-progress-bar').style.width = `${pct}%`;
    if (autoElapsedMs >= intervalMs) {
      autoElapsedMs = 0;
      handleCallNext();
      if (!state.remaining.length) {
        stopAutoCall();
      }
    }
  }, tickMs);
}

function handleCallNext() {
  void unlockAudio();
  const res = drawNextBall(state);
  if (!res.ball) {
    stopAutoCall();
    return;
  }
  state = res.state;
  saveGame();
  renderAll(true);
  announceBall(res.ball);
}

function handleUndo() {
  stopAutoCall();
  const res = undoLastBall(state);
  if (res.undone === null) return;
  state = res.state;
  saveGame();
  playUndoTick(settings.soundEnabled);
  stopRecordedClip();
  cancelSpeech();
  renderAll(false);
}

function handleRepeat() {
  void unlockAudio();
  const latest = state.called[state.called.length - 1];
  if (!latest) return;
  announceBall(latest);
}

function resetGame(nextMode = state.mode) {
  stopAutoCall();
  stopRecordedClip();
  cancelSpeech();
  const prevWinners = nextMode === state.mode ? state.winners : [];
  state = createGame({ mode: nextMode, callStyle: state.callStyle });
  state.winners = prevWinners;
  playerCard = generateCardForMode(state.mode);
  dabbedSet = new Set();
  lastVerifiedNumbers = [];
  el('claim-result').hidden = true;
  el('winner-form').hidden = true;
  saveGame();
  renderAll(false);
}

async function syncWakeLock() {
  const badge = el('wake-badge');
  if (!('wakeLock' in navigator)) {
    badge.hidden = true;
    return;
  }
  if (settings.wakeLockEnabled && document.visibilityState === 'visible') {
    try {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
          badge.hidden = true;
        });
      }
      badge.hidden = false;
    } catch {
      badge.hidden = true;
    }
  } else if (wakeLockSentinel) {
    await wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
    badge.hidden = true;
  }
}

function renderPlayerCard() {
  const wrap = el('player-card-wrap');
  wrap.innerHTML = '';
  wrap.appendChild(
    buildCardTable(playerCard, {
      interactive: true,
      dabbedSet,
      onToggle: (val) => {
        if (dabbedSet.has(val)) dabbedSet.delete(val);
        else dabbedSet.add(val);
        renderPlayerCard();
      },
    })
  );

  const progress = evaluateCardProgress(playerCard, dabbedSet);
  const parts = [`${progress.dabbedCount}/${progress.totalNumbers} dabbed`];
  if (progress.isFullHouse) {
    parts.push('🏆 FULL HOUSE!');
  } else if (progress.completedLines > 0) {
    parts.push(`✨ ${progress.completedLines} Line${progress.completedLines > 1 ? 's' : ''} complete`);
  }
  el('card-progress-text').textContent = parts.join(' · ');
}

function renderSettings() {
  renderSettingsPanel({ el, state, settings, voicePack });
}

function populateVoices() {
  populateVoiceOptions({ sel: el('setting-voice-uri'), voices: getAvailableVoices(), selectedURI: settings.voiceURI });
}

function renderAll(animateBall = false) {
  renderStageSelectors({ stageSel: el('stage-select'), prizeSel: el('winner-prize-select'), state });
  renderCallerStage({ el, state, animateBall, customLines: settings.useVoicePack ? voicePack?.customLines : null });
  renderMasterBoard({ board: el('master-board'), hintEl: el('board-hint'), state });
  renderWinnersList({ countEl: el('winners-count'), listEl: el('winners-list'), winners: state.winners });
  renderPlayerCard();
  renderSettings();
}

function wireEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.view').forEach((v) => {
        const isMatch = v.id === `view-${target}`;
        v.hidden = !isMatch;
        v.classList.toggle('active', isMatch);
      });
    });
  });

  el('call-next-btn').addEventListener('click', handleCallNext);
  el('undo-btn').addEventListener('click', handleUndo);
  el('repeat-btn').addEventListener('click', handleRepeat);

  el('auto-toggle-btn').addEventListener('click', () => {
    void unlockAudio();
    if (autoTimer) stopAutoCall();
    else startAutoCall();
  });

  el('auto-pace-select').addEventListener('change', (e) => {
    settings.autoPaceSec = Number(e.target.value);
    saveSettings();
    if (autoTimer) startAutoCall();
  });

  el('stage-select').addEventListener('change', (e) => {
    state = setStage(state, e.target.value);
    saveGame();
    renderStageSelectors({ stageSel: el('stage-select'), prizeSel: el('winner-prize-select'), state });
  });

  el('mode-pill').addEventListener('click', () => {
    const order = ['90', '75', '30'];
    const next = order[(order.indexOf(state.mode) + 1) % order.length];
    resetGame(next);
  });

  el('voice-toggle-btn').addEventListener('click', () => {
    settings.voiceEnabled = !settings.voiceEnabled;
    if (!settings.voiceEnabled) cancelSpeech();
    saveSettings();
    renderSettings();
  });

  el('sound-toggle-btn').addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings();
    renderSettings();
  });

  el('new-game-btn').addEventListener('click', () => el('new-game-dialog').showModal());
  el('cancel-new-game-btn').addEventListener('click', () => el('new-game-dialog').close());
  el('confirm-new-game-btn').addEventListener('click', () => {
    el('new-game-dialog').close();
    resetGame(state.mode);
  });

  el('verify-claim-btn').addEventListener('click', () => {
    void unlockAudio();
    const res = verifyClaim(state, el('claim-numbers-input').value);
    lastVerifiedNumbers = renderClaimResult({ box: el('claim-result'), winnerForm: el('winner-form'), res });
    if (res.valid) playWinFanfare(settings.soundEnabled);
    else playBogeyTone(settings.soundEnabled);
  });

  el('clear-claim-btn').addEventListener('click', () => {
    el('claim-numbers-input').value = '';
    el('claim-result').hidden = true;
    el('winner-form').hidden = true;
  });

  el('winner-form').addEventListener('submit', (e) => {
    e.preventDefault();
    void unlockAudio();
    const player = el('winner-name-input').value;
    const prize = el('winner-prize-select').value;
    state = recordWinner(state, { player, prize, numbers: lastVerifiedNumbers });
    saveGame();
    el('winner-name-input').value = '';
    el('winner-form').hidden = true;
    renderWinnersList({ countEl: el('winners-count'), listEl: el('winners-list'), winners: state.winners });
    launchConfetti(el('confetti-canvas'));
    playWinFanfare(settings.soundEnabled);
  });

  el('new-card-btn').addEventListener('click', () => {
    playerCard = generateCardForMode(state.mode);
    dabbedSet = new Set();
    renderPlayerCard();
  });

  el('clear-dabs-btn').addEventListener('click', () => {
    dabbedSet = new Set();
    renderPlayerCard();
  });

  el('print-cards-btn').addEventListener('click', () => {
    renderPrintSheet({ sheet: el('print-sheet'), mode: state.mode });
    window.print();
  });

  el('setting-mode').addEventListener('change', (e) => resetGame(e.target.value));
  el('setting-call-style').addEventListener('change', (e) => {
    state = setCallStyle(state, e.target.value);
    saveGame();
  });
  el('setting-voice-enabled').addEventListener('change', (e) => {
    settings.voiceEnabled = e.target.checked;
    saveSettings();
    renderSettings();
  });
  el('setting-sound-enabled').addEventListener('change', (e) => {
    settings.soundEnabled = e.target.checked;
    saveSettings();
    renderSettings();
  });
  el('setting-wake-lock').addEventListener('change', (e) => {
    settings.wakeLockEnabled = e.target.checked;
    saveSettings();
    syncWakeLock();
  });
  el('setting-voice-uri').addEventListener('change', (e) => {
    settings.voiceURI = e.target.value;
    saveSettings();
  });
  el('setting-voice-rate').addEventListener('input', (e) => {
    settings.voiceRate = Number(e.target.value);
    saveSettings();
  });
  el('test-voice-btn').addEventListener('click', () => {
    void unlockAudio();
    speakText(formatSpokenCall(88, state.mode, state.callStyle), {
      enabled: true,
      voiceURI: settings.voiceURI,
      rate: settings.voiceRate,
      onStatus: ({ message }) => setAudioStatus(message),
    });
  });

  el('test-chime-btn').addEventListener('click', async () => {
    const ctxState = await unlockAudio();
    playDrawChime(true);
    const diag = getAudioDiagnostics();
    setAudioStatus(`Chime played (AudioContext: ${ctxState}, voices: ${diag.voiceCount}, default: ${diag.selectedVoiceName})`);
  });

  el('setting-use-voice-pack').addEventListener('change', (e) => {
    settings.useVoicePack = e.target.checked;
    saveSettings();
    renderAll(false);
  });

  el('import-voice-pack-btn').addEventListener('click', () => el('voice-pack-file').click());
  el('voice-pack-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      voicePack = parseStudioTakesPack(await file.text());
      await saveVoicePackToDb(voicePack);
      renderAll(false);
      setAudioStatus(`Imported ${voicePack.clipCount} voice clip(s) & ${voicePack.lineCount} custom line(s).`);
    } catch (err) {
      setAudioStatus(err instanceof Error ? err.message : 'Failed to import Voice Studio pack.');
    } finally {
      e.target.value = '';
    }
  });

  el('clear-voice-pack-btn').addEventListener('click', async () => {
    voicePack = null;
    await clearVoicePackFromDb();
    renderAll(false);
    setAudioStatus('Cleared custom Voice Studio pack.');
  });

  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      if (!el('view-caller').hidden) {
        e.preventDefault();
        handleCallNext();
      }
    } else if (e.key === 'r' || e.key === 'R') {
      handleRepeat();
    } else if (e.key === 'z' || e.key === 'Z') {
      handleUndo();
    }
  });

  document.addEventListener('visibilitychange', syncWakeLock);
}

populateVoices();
if (typeof speechSynthesis !== 'undefined' && 'onvoiceschanged' in speechSynthesis) {
  speechSynthesis.onvoiceschanged = populateVoices;
}
wireEvents();
renderAll(false);
syncWakeLock();

loadVoicePackFromDb().then((saved) => {
  if (saved) {
    voicePack = saved;
    renderAll(false);
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
