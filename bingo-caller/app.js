import { formatSpokenCall } from './core/calls.mjs';
import {
  drawNextBall, undoLastBall, verifyClaim, recordWinner, setStage, setCallStyle, resetGameState,
} from './core/game.mjs';
import { generateCardForMode } from './core/cards.mjs';
import {
  playDrawChime, playUndoTick, playWinFanfare, playBogeyTone, getAvailableVoices, speakText,
  cancelSpeech, unlockAudio, getAudioDiagnostics, playRecordedClip, stopRecordedClip,
} from './core/audio.mjs';
import {
  parseStudioTakesPack, buildClipDataUrl, saveVoicePackToDb, loadVoicePackFromDb, clearVoicePackFromDb,
} from './core/voicePack.mjs';
import {
  resolveShortcutAction, loadSettingsFromStorage, saveSettingsToStorage,
  loadGameFromStorage, saveGameToStorage, loadCardFromStorage, saveCardToStorage,
} from './core/persistence.mjs';
import {
  launchConfetti, renderMasterBoard, renderWinnersList, renderStageSelectors, renderCallerStage,
  renderSettingsPanel, populateVoiceOptions, renderClaimResult, renderPrintSheet,
  renderPlayerCardPanel, openNewGameDialog, createWakeLockController, setAutoUiState,
} from './ui/render.mjs';

const activeApps = new WeakMap();
const registeredServiceWorkers = new WeakSet();

export function initBingoApp() {
  const doc = typeof document !== 'undefined' ? document : null;
  if (doc) activeApps.get(doc)?.destroy();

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
  let voicePackGen = 0;
  let destroyed = false;
  let autoTimer = null;
  let autoElapsedMs = 0;
  const cleanups = [];
  const on = (target, type, fn) => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  const el = (id) => document.getElementById(id);
  const wakeBadge = el('wake-badge');
  const wakeLock = createWakeLockController({
    badge: {
      get hidden() { return Boolean(wakeBadge?.hidden); },
      set hidden(v) { if (!destroyed && wakeBadge) wakeBadge.hidden = v; },
    },
  });
  function stopAudio() {
    announceGen += 1;
    stopRecordedClip();
    cancelSpeech();
  }
  function setAudioStatus(message) {
    if (destroyed) return;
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
    if (destroyed || status === 'played' || status === 'aborted' || gen !== announceGen || !settings.voiceEnabled) {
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
  const res = undoLastBall(state);
  if (res.undone === null) return;
  state = res.state;
  clearClaimUi();
  saveGame();
  playUndoTick(settings.soundEnabled);
  stopAudio();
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
  stopAudio();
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
const populateVoices = () => { if (!destroyed) populateVoiceOptions({ sel: el('setting-voice-uri'), voices: getAvailableVoices(), selectedURI: settings.voiceURI }); };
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
    on(btn, 'click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.view').forEach((v) => {
        const isMatch = v.id === `view-${target}`;
        v.hidden = !isMatch;
        v.classList.toggle('active', isMatch);
      });
    });
  });

  on(el('call-next-btn'), 'click', handleCallNext);
  on(el('undo-btn'), 'click', handleUndo);
  on(el('repeat-btn'), 'click', handleRepeat);
  on(el('auto-toggle-btn'), 'click', () => {
    void unlockAudio();
    if (autoTimer) stopAutoCall();
    else startAutoCall();
  });
  on(el('auto-pace-select'), 'change', (e) => {
    settings.autoPaceSec = Number(e.target.value);
    saveSettings();
    if (autoTimer) startAutoCall();
  });
  on(el('stage-select'), 'change', (e) => {
    state = setStage(state, e.target.value);
    saveGame();
    renderStageSelectors({ stageSel: el('stage-select'), prizeSel: el('winner-prize-select'), state });
  });
  on(el('mode-pill'), 'click', () => {
    const order = ['90', '75', '30'];
    const next = order[(order.indexOf(state.mode) + 1) % order.length];
    requestNewGame(next);
  });
  on(el('voice-toggle-btn'), 'click', () => {
    settings.voiceEnabled = !settings.voiceEnabled;
    if (!settings.voiceEnabled) stopAudio();
    saveSettings();
    renderSettings();
  });
  on(el('sound-toggle-btn'), 'click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings();
    renderSettings();
  });
  on(el('new-game-btn'), 'click', () => requestNewGame(state.mode));
  on(el('cancel-new-game-btn'), 'click', () => {
    pendingResetMode = null;
    el('setting-mode').value = state.mode;
    el('new-game-dialog').close();
  });
  on(el('new-game-dialog'), 'cancel', () => {
    pendingResetMode = null;
    el('setting-mode').value = state.mode;
  });
  on(el('confirm-new-game-btn'), 'click', () => {
    const target = pendingResetMode || state.mode;
    pendingResetMode = null;
    el('new-game-dialog').close();
    resetGame(target);
  });
  on(el('verify-claim-btn'), 'click', () => {
    void unlockAudio();
    const res = verifyClaim(state, el('claim-numbers-input').value);
    lastVerifiedNumbers = renderClaimResult({ box: el('claim-result'), winnerForm: el('winner-form'), res });
    if (res.valid) playWinFanfare(settings.soundEnabled);
    else playBogeyTone(settings.soundEnabled);
  });
  on(el('clear-claim-btn'), 'click', () => {
    el('claim-numbers-input').value = '';
    clearClaimUi();
  });
  on(el('winner-form'), 'submit', (e) => {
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
  on(el('clear-winners-btn'), 'click', () => {
    state = { ...state, winners: [] };
    saveGame();
    renderWinners();
  });
  on(el('new-card-btn'), 'click', () => {
    playerCard = generateCardForMode(state.mode);
    dabbedSet = new Set();
    saveCard();
    renderPlayerCard();
  });
  on(el('clear-dabs-btn'), 'click', () => {
    dabbedSet = new Set();
    saveCard();
    renderPlayerCard();
  });
  on(el('print-cards-btn'), 'click', () => {
    renderPrintSheet({ sheet: el('print-sheet'), mode: state.mode });
    window.print();
  });
  on(el('setting-mode'), 'change', (e) => requestNewGame(e.target.value));
  on(el('setting-call-style'), 'change', (e) => {
    state = setCallStyle(state, e.target.value);
    saveGame();
  });
  on(el('setting-voice-enabled'), 'change', (e) => {
    settings.voiceEnabled = e.target.checked;
    if (!settings.voiceEnabled) stopAudio();
    saveSettings();
    renderSettings();
  });
  on(el('setting-sound-enabled'), 'change', (e) => {
    settings.soundEnabled = e.target.checked;
    saveSettings();
    renderSettings();
  });
  on(el('setting-wake-lock'), 'change', (e) => {
    settings.wakeLockEnabled = e.target.checked;
    saveSettings();
    syncWakeLock();
  });
  on(el('setting-voice-uri'), 'change', (e) => {
    settings.voiceURI = e.target.value;
    saveSettings();
  });
  on(el('setting-voice-rate'), 'input', (e) => {
    settings.voiceRate = Number(e.target.value);
    saveSettings();
  });
  on(el('test-voice-btn'), 'click', () => {
    void unlockAudio();
    speakText(formatSpokenCall(88, state.mode, state.callStyle), {
      enabled: true,
      voiceURI: settings.voiceURI,
      rate: settings.voiceRate,
      onStatus: ({ message }) => setAudioStatus(message),
    });
  });
  on(el('test-chime-btn'), 'click', async () => {
    const ctxState = await unlockAudio();
    if (destroyed) return;
    playDrawChime(true);
    const diag = getAudioDiagnostics();
    setAudioStatus(`Chime played (AudioContext: ${ctxState}, voices: ${diag.voiceCount}, default: ${diag.selectedVoiceName})`);
  });
  on(el('setting-use-voice-pack'), 'change', (e) => {
    settings.useVoicePack = e.target.checked;
    saveSettings();
    renderAll(false);
  });
  on(el('import-voice-pack-btn'), 'click', () => el('voice-pack-file').click());
  on(el('voice-pack-file'), 'change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const gen = ++voicePackGen;
    try {
      const parsed = parseStudioTakesPack(await file.text());
      if (destroyed || gen !== voicePackGen) return;
      voicePack = parsed;
      await saveVoicePackToDb(parsed);
      if (destroyed || gen !== voicePackGen) return;
      renderAll(false);
      setAudioStatus(`Imported ${parsed.clipCount} voice clip(s) & ${parsed.lineCount} custom line(s).`);
    } catch (err) {
      if (!destroyed && gen === voicePackGen) {
        setAudioStatus(err instanceof Error ? err.message : 'Failed to import Voice Studio pack.');
      }
    } finally {
      if (!destroyed && gen === voicePackGen) e.target.value = '';
    }
  });
  on(el('clear-voice-pack-btn'), 'click', async () => {
    const gen = ++voicePackGen;
    voicePack = null;
    await clearVoicePackFromDb();
    if (destroyed || gen !== voicePackGen) return;
    renderAll(false);
    setAudioStatus('Cleared custom Voice Studio pack.');
  });
  on(document, 'keydown', (e) => {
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
  });
  on(document, 'visibilitychange', syncWakeLock);
}

populateVoices();
const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
if (synth && typeof synth.addEventListener === 'function' && typeof synth.removeEventListener === 'function') {
  synth.addEventListener('voiceschanged', populateVoices);
  cleanups.push(() => synth.removeEventListener('voiceschanged', populateVoices));
} else if (synth && 'onvoiceschanged' in synth) {
  const prevVoicesHandler = synth.onvoiceschanged;
  synth.onvoiceschanged = populateVoices;
  cleanups.push(() => { if (synth.onvoiceschanged === populateVoices) synth.onvoiceschanged = prevVoicesHandler ?? null; });
}
wireEvents();
renderAll(false);
syncWakeLock();

const initialPackGen = ++voicePackGen;
loadVoicePackFromDb().then((saved) => {
  if (!destroyed && initialPackGen === voicePackGen && saved) {
    voicePack = saved;
    renderAll(false);
  }
});

const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
if (sw && !registeredServiceWorkers.has(sw)) {
  registeredServiceWorkers.add(sw);
  Promise.resolve(sw.register('./sw.js')).catch(() => {
    registeredServiceWorkers.delete(sw);
  });
}

const api = {
  destroy() {
    if (destroyed) return;
    destroyed = true;
    voicePackGen += 1;
    stopAutoCall();
    stopAudio();
    while (cleanups.length) cleanups.pop()();
    void wakeLock.sync(false);
    if (doc && activeApps.get(doc) === api) activeApps.delete(doc);
  },
};
if (doc) activeApps.set(doc, api);
return api;
}
