import {
  MODES,
  formatSpokenCall,
} from './core/calls.mjs';
import {
  drawNextBall,
  undoLastBall,
  verifyClaim,
  recordWinner,
  setStage,
  setCallStyle,
  resetGameState,
} from './core/game.mjs';
import { generateCardForMode } from './core/cards.mjs';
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
  resolveShortcutAction,
  loadSettingsFromStorage,
  saveSettingsToStorage,
  loadGameFromStorage,
  saveGameToStorage,
  loadCardFromStorage,
  saveCardToStorage,
} from './core/persistence.mjs';
import {
  launchConfetti,
  renderMasterBoard,
  renderWinnersList,
  renderStageSelectors,
  renderCallerStage,
  renderSettingsPanel,
  populateVoiceOptions,
  renderClaimResult,
  renderPrintSheet,
  renderPlayerCardPanel,
  openNewGameDialog,
  createWakeLockController,
  setAutoUiState,
} from './ui/render.mjs';

export function initBingoApp() {
  const saveSettings = () => saveSettingsToStorage(settings);
  const saveGame = () => saveGameToStorage(state);
  const saveCard = () => saveCardToStorage(playerCard, dabbedSet);

  let state = loadGameFromStorage();
  let settings = loadSettingsFromStorage();
  let voicePack = null;
  const initialCard = loadCardFromStorage(state.mode);
  let playerCard = initialCard.card;
  let dabbedSet = initialCard.dabbedSet;
  let lastVerifiedNumbers = [];
  let pendingResetMode = null;
  let announceGen = 0;
  let autoTimer = null;
  let autoElapsedMs = 0;

  const el = (id) => document.getElementById(id);
  const wakeLock = createWakeLockController({ badge: el('wake-badge') });
  function setAudioStatus(message) {
    const statusEl = el('audio-status');
    if (statusEl) statusEl.textContent = message;
  }
  function clearClaimUi() {
    lastVerifiedNumbers = [];
    el('claim-result').hidden = true;
    el('winner-form').hidden = true;
  }

async function announceBall(ball) {
  if (!ball) return;
  const gen = ++announceGen;
  playDrawChime(settings.soundEnabled);
  if (!settings.voiceEnabled) return;
  const clip = settings.useVoicePack && voicePack?.clips?.[ball];
  if (clip) {
    const status = await playRecordedClip(buildClipDataUrl(clip), {
      enabled: true,
      onStatus: ({ message }) => setAudioStatus(message),
    });
    if (status === 'played' || status === 'aborted' || gen !== announceGen || !settings.voiceEnabled) {
      return;
    }
  }
  const customLine = settings.useVoicePack && voicePack?.customLines?.[ball];
  const phrase = customLine || formatSpokenCall(ball, state.mode, state.callStyle);
  speakText(phrase, {
    enabled: settings.voiceEnabled,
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
  setAutoUiState({ btn: el('auto-toggle-btn'), progressWrap: el('auto-progress-wrap'), progressBar: el('auto-progress-bar'), running: false });
}

function startAutoCall() {
  if (!state.remaining.length) return;
  stopAutoCall();
  setAutoUiState({ btn: el('auto-toggle-btn'), progressWrap: el('auto-progress-wrap'), progressBar: el('auto-progress-bar'), running: true });
  const intervalMs = Math.max(2000, Number(settings.autoPaceSec || 6) * 1000);
  const tickMs = 100;
  autoTimer = setInterval(() => {
    autoElapsedMs += tickMs;
    el('auto-progress-bar').style.width = `${Math.min(100, (autoElapsedMs / intervalMs) * 100)}%`;
    if (autoElapsedMs >= intervalMs) {
      autoElapsedMs = 0;
      handleCallNext();
      if (!state.remaining.length) stopAutoCall();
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
  announceGen += 1;
  const res = undoLastBall(state);
  if (res.undone === null) return;
  state = res.state;
  clearClaimUi();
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
  announceGen += 1;
  stopRecordedClip();
  cancelSpeech();
  state = resetGameState(state, nextMode);
  playerCard = generateCardForMode(state.mode);
  dabbedSet = new Set();
  clearClaimUi();
  saveCard();
  saveGame();
  renderAll(false);
}

function requestNewGame(nextMode = state.mode) {
  if (state.called.length === 0) {
    resetGame(nextMode);
    return;
  }
  pendingResetMode = nextMode;
  openNewGameDialog({
    dialog: el('new-game-dialog'),
    titleEl: el('new-game-dialog-title'),
    msgEl: el('new-game-dialog-msg'),
    targetMode: nextMode,
    currentMode: state.mode,
  });
}

const syncWakeLock = () => wakeLock.sync(settings.wakeLockEnabled);

function renderPlayerCard() {
  renderPlayerCardPanel({
    wrap: el('player-card-wrap'),
    progressEl: el('card-progress-text'),
    playerCard,
    dabbedSet,
    onToggle: (val) => {
      if (dabbedSet.has(val)) dabbedSet.delete(val);
      else dabbedSet.add(val);
      saveCard();
      renderPlayerCard();
    },
  });
}

const renderSettings = () => renderSettingsPanel({ el, state, settings, voicePack });
const populateVoices = () => populateVoiceOptions({ sel: el('setting-voice-uri'), voices: getAvailableVoices(), selectedURI: settings.voiceURI });
const renderWinners = () => renderWinnersList({ countEl: el('winners-count'), listEl: el('winners-list'), clearBtn: el('clear-winners-btn'), winners: state.winners });

function renderAll(animateBall = false) {
  const customLines = settings.useVoicePack ? voicePack?.customLines : null;
  renderStageSelectors({ stageSel: el('stage-select'), prizeSel: el('winner-prize-select'), state });
  renderCallerStage({ el, state, animateBall, customLines });
  renderMasterBoard({ board: el('master-board'), hintEl: el('board-hint'), state, customLines });
  renderWinners();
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
    requestNewGame(next);
  });

  el('voice-toggle-btn').addEventListener('click', () => {
    settings.voiceEnabled = !settings.voiceEnabled;
    if (!settings.voiceEnabled) {
      announceGen += 1;
      stopRecordedClip();
      cancelSpeech();
    }
    saveSettings();
    renderSettings();
  });

  el('sound-toggle-btn').addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings();
    renderSettings();
  });

  el('new-game-btn').addEventListener('click', () => requestNewGame(state.mode));
  el('cancel-new-game-btn').addEventListener('click', () => {
    pendingResetMode = null;
    el('setting-mode').value = state.mode;
    el('new-game-dialog').close();
  });
  el('new-game-dialog').addEventListener('cancel', () => {
    pendingResetMode = null;
    el('setting-mode').value = state.mode;
  });
  el('confirm-new-game-btn').addEventListener('click', () => {
    const target = pendingResetMode || state.mode;
    pendingResetMode = null;
    el('new-game-dialog').close();
    resetGame(target);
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
    clearClaimUi();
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
    renderWinners();
    launchConfetti(el('confetti-canvas'));
    playWinFanfare(settings.soundEnabled);
  });

  el('clear-winners-btn').addEventListener('click', () => {
    state = { ...state, winners: [] };
    saveGame();
    renderWinners();
  });

  el('new-card-btn').addEventListener('click', () => {
    playerCard = generateCardForMode(state.mode);
    dabbedSet = new Set();
    saveCard();
    renderPlayerCard();
  });

  el('clear-dabs-btn').addEventListener('click', () => {
    dabbedSet = new Set();
    saveCard();
    renderPlayerCard();
  });

  el('print-cards-btn').addEventListener('click', () => {
    renderPrintSheet({ sheet: el('print-sheet'), mode: state.mode });
    window.print();
  });

  el('setting-mode').addEventListener('change', (e) => requestNewGame(e.target.value));
  el('setting-call-style').addEventListener('change', (e) => {
    state = setCallStyle(state, e.target.value);
    saveGame();
  });
  el('setting-voice-enabled').addEventListener('change', (e) => {
    settings.voiceEnabled = e.target.checked;
    if (!settings.voiceEnabled) {
      announceGen += 1;
      stopRecordedClip();
      cancelSpeech();
    }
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

  const onKeyDown = (e) => {
    const action = resolveShortcutAction({
      code: e.code,
      key: e.key,
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      repeat: e.repeat,
      dialogOpen: el('new-game-dialog').open,
      callerViewHidden: el('view-caller').hidden,
      activeTagName: document.activeElement?.tagName,
    });
    if (action === 'call-next') {
      e.preventDefault();
      handleCallNext();
    } else if (action === 'repeat') {
      handleRepeat();
    } else if (action === 'undo') {
      handleUndo();
    }
  };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', syncWakeLock);
  return () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', syncWakeLock);
  };
}

populateVoices();
if (typeof speechSynthesis !== 'undefined' && 'onvoiceschanged' in speechSynthesis) {
  speechSynthesis.onvoiceschanged = populateVoices;
}
const unwireEvents = wireEvents();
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

return {
  destroy() {
    stopAutoCall();
    stopRecordedClip();
    cancelSpeech();
    unwireEvents();
  },
};
}

if (typeof document !== 'undefined' && document.getElementById('call-next-btn')) {
  initBingoApp();
}
