import { MODES, getLetterFor75, getBallCallout, formatBallLabel } from '../core/calls.mjs';
import { generateCardForMode, evaluateCardProgress } from '../core/cards.mjs';

export function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function launchConfetti(canvas) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#00f0ff', '#ffb84d', '#3be8b0', '#ffffff', '#ff5c7a'];
  const pieces = Array.from({ length: 90 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * canvas.height * 0.4,
    vx: (Math.random() - 0.5) * 4,
    vy: 3 + Math.random() * 4.5,
    size: 6 + Math.random() * 6,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI * 2,
  }));

  let frames = 0;
  function step() {
    frames += 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += 0.08;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    if (frames < 120) {
      requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(step);
}

export function renderMasterBoard({ board, hintEl, state, customLines = null }) {
  const modeCfg = MODES[state.mode];
  const calledSet = new Set(state.called);
  const latest = state.called[state.called.length - 1] ?? null;

  board.className = `master-board mode-${state.mode}`;
  board.innerHTML = '';

  const makeCell = (num) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'board-cell';
    if (calledSet.has(num)) btn.classList.add('called');
    if (num === latest) btn.classList.add('latest');
    btn.textContent = String(num);
    const callout = (customLines && customLines[num]) || getBallCallout(num, state.mode);
    btn.title = `${formatBallLabel(num, state.mode)} — ${callout}`;
    btn.addEventListener('click', () => {
      const status = calledSet.has(num) ? 'Called' : 'Not called yet';
      hintEl.textContent = `${formatBallLabel(num, state.mode)}: ${callout} (${status})`;
    });
    return btn;
  };

  if (state.mode === '75') {
    const letters = modeCfg.columns;
    for (let row = 0; row < 5; row += 1) {
      const label = document.createElement('div');
      label.className = 'board-row-label';
      label.textContent = letters[row];
      board.appendChild(label);
      const start = row * 15 + 1;
      for (let n = start; n < start + 15; n += 1) {
        board.appendChild(makeCell(n));
      }
    }
  } else {
    for (let n = modeCfg.min; n <= modeCfg.max; n += 1) {
      board.appendChild(makeCell(n));
    }
  }
}

export function buildCardTable(card, { interactive = false, dabbedSet = null, onToggle = null } = {}) {
  const table = document.createElement('table');
  table.className = 'bingo-card';

  if (card.mode === '75') {
    const thead = document.createElement('thead');
    const tr = document.createElement('tr');
    for (const letter of MODES['75'].columns) {
      const th = document.createElement('th');
      th.textContent = letter;
      tr.appendChild(th);
    }
    thead.appendChild(tr);
    table.appendChild(thead);
  }

  const tbody = document.createElement('tbody');
  for (const row of card.grid) {
    const tr = document.createElement('tr');
    for (const val of row) {
      const td = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-cell-btn';

      if (val === null) {
        btn.classList.add('blank');
        btn.disabled = true;
      } else if (val === 'FREE') {
        btn.textContent = 'FREE';
        btn.classList.add('dabbed');
        btn.disabled = true;
      } else {
        btn.textContent = String(val);
        if (interactive && dabbedSet?.has(val)) {
          btn.classList.add('dabbed');
        }
        if (interactive && onToggle) {
          btn.addEventListener('click', () => onToggle(val));
        }
      }
      td.appendChild(btn);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

export function renderWinnersList({ countEl, listEl, clearBtn = null, winners }) {
  countEl.textContent = String(winners.length);
  if (clearBtn) clearBtn.hidden = winners.length === 0;
  listEl.innerHTML = '';

  if (!winners.length) {
    const li = document.createElement('li');
    li.className = 'muted-hint';
    li.textContent = 'No winners recorded yet this session.';
    listEl.appendChild(li);
    return;
  }

  for (const w of winners) {
    const li = document.createElement('li');
    li.className = 'winner-item';
    const time = new Date(w.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.innerHTML = `
      <div>
        <strong>${escapeHtml(w.player)}</strong> · <span>${escapeHtml(w.prize)}</span>
        <div class="muted-hint">${w.calledCount} balls called · ${time}</div>
      </div>
      <span class="badge">${escapeHtml(MODES[w.mode]?.shortLabel || w.mode)}</span>
    `;
    listEl.appendChild(li);
  }
}

export function renderStageSelectors({ stageSel, prizeSel, state }) {
  const modeCfg = MODES[state.mode];
  stageSel.innerHTML = '';
  prizeSel.innerHTML = '';

  for (const s of modeCfg.stages) {
    const opt1 = document.createElement('option');
    opt1.value = s;
    opt1.textContent = s;
    opt1.selected = s === state.stage;
    stageSel.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = s;
    opt2.textContent = s;
    opt2.selected = s === state.stage;
    prizeSel.appendChild(opt2);
  }
}

export function renderCallerStage({ el, state, animateBall, customLines = null }) {
  const modeCfg = MODES[state.mode];
  const total = modeCfg.max - modeCfg.min + 1;
  const latest = state.called[state.called.length - 1] ?? null;

  el('mode-pill').textContent = modeCfg.label;
  el('stat-called').textContent = `${state.called.length} / ${total}`;
  el('stat-remaining').textContent = String(state.remaining.length);
  el('call-next-btn').disabled = state.remaining.length === 0;
  el('undo-btn').disabled = state.called.length === 0;
  el('repeat-btn').disabled = latest === null;

  const ballEl = el('current-ball');
  const letterEl = el('current-ball-letter');
  const numEl = el('current-ball-number');
  const calloutEl = el('current-callout');

  ballEl.classList.remove('pop', 'empty');
  if (latest === null) {
    ballEl.classList.add('empty');
    letterEl.textContent = '';
    numEl.textContent = '—';
    calloutEl.textContent = 'Tap Call Next Ball to start!';
  } else {
    letterEl.textContent = state.mode === '75' ? getLetterFor75(latest) : '';
    numEl.textContent = String(latest);
    calloutEl.textContent = (customLines && customLines[latest]) || getBallCallout(latest, state.mode);
    if (animateBall) {
      void ballEl.offsetWidth;
      ballEl.classList.add('pop');
    }
  }

  const recentWrap = el('recent-balls');
  recentWrap.innerHTML = '';
  const recent = state.called.slice(-6, -1).reverse();
  if (!recent.length) {
    const span = document.createElement('span');
    span.className = 'muted-hint';
    span.textContent = 'None yet';
    recentWrap.appendChild(span);
  } else {
    for (const n of recent) {
      const chip = document.createElement('span');
      chip.className = 'mini-ball';
      chip.textContent = formatBallLabel(n, state.mode);
      recentWrap.appendChild(chip);
    }
  }
}

export function renderVoicePackStatus({ statusEl, clearBtn, toggleEl, voicePack, useVoicePack }) {
  if (toggleEl) toggleEl.checked = Boolean(useVoicePack);
  if (!statusEl) return;
  if (voicePack) {
    statusEl.textContent = `Loaded: ${voicePack.clipCount} recorded voice clip(s), ${voicePack.lineCount} custom line(s).`;
    if (clearBtn) clearBtn.hidden = false;
  } else {
    statusEl.innerHTML = 'Record in ARAssistant → ARA Voice Studio, download <code>bingo-caller-takes.json</code>, and import here.';
    if (clearBtn) clearBtn.hidden = true;
  }
}

export function renderSettingsPanel({ el, state, settings, voicePack }) {
  el('setting-mode').value = state.mode;
  el('setting-call-style').value = state.callStyle;
  el('setting-voice-enabled').checked = settings.voiceEnabled;
  el('setting-sound-enabled').checked = settings.soundEnabled;
  el('setting-wake-lock').checked = settings.wakeLockEnabled;
  el('setting-voice-rate').value = String(settings.voiceRate);
  el('auto-pace-select').value = String(settings.autoPaceSec);

  el('voice-toggle-btn').setAttribute('aria-pressed', String(settings.voiceEnabled));
  el('sound-toggle-btn').setAttribute('aria-pressed', String(settings.soundEnabled));
  renderVoicePackStatus({
    statusEl: el('voice-pack-status'),
    clearBtn: el('clear-voice-pack-btn'),
    toggleEl: el('setting-use-voice-pack'),
    voicePack,
    useVoicePack: settings.useVoicePack,
  });
}

export function populateVoiceOptions({ sel, voices, selectedURI }) {
  sel.innerHTML = '';
  const def = document.createElement('option');
  def.value = '';
  def.textContent = voices.length ? 'Auto (Best English Voice)' : 'Default System Voice';
  sel.appendChild(def);

  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    opt.selected = v.voiceURI === selectedURI;
    sel.appendChild(opt);
  }
}

export function renderClaimResult({ box, winnerForm, res }) {
  box.hidden = false;
  box.className = `claim-result ${res.valid ? 'valid' : 'invalid'}`;
  if (res.valid) {
    box.innerHTML = `<strong>✅ VALID BINGO!</strong> All ${res.matched.length} numbers have been called (${res.matched.join(', ')}).`;
    winnerForm.hidden = false;
    return res.uniqueNumbers;
  }
  winnerForm.hidden = true;
  const reasons = [];
  if (!res.uniqueNumbers.length && !res.invalidTokens.length) reasons.push('Enter at least one number.');
  if (res.missing.length) reasons.push(`Not called yet: ${res.missing.join(', ')}`);
  if (res.outOfRange.length) reasons.push(`Out of range: ${res.outOfRange.join(', ')}`);
  if (res.invalidTokens.length) reasons.push(`Invalid entries: ${res.invalidTokens.join(', ')}`);
  box.innerHTML = `<strong>❌ NOT VALID YET</strong><br>${escapeHtml(reasons.join(' · '))}`;
  return [];
}

export function renderPrintSheet({ sheet, mode }) {
  sheet.innerHTML = '';
  for (let i = 1; i <= 4; i += 1) {
    const box = document.createElement('div');
    box.className = 'print-card-box';
    const title = document.createElement('h3');
    title.textContent = `ARA Bingo — ${MODES[mode].label} · Card #${i}`;
    box.appendChild(title);
    box.appendChild(buildCardTable(generateCardForMode(mode), { interactive: false }));
    sheet.appendChild(box);
  }
}

export function renderPlayerCardPanel({ wrap, progressEl, playerCard, dabbedSet, onToggle }) {
  wrap.innerHTML = '';
  wrap.appendChild(buildCardTable(playerCard, { interactive: true, dabbedSet, onToggle }));

  const progress = evaluateCardProgress(playerCard, dabbedSet);
  const parts = [`${progress.dabbedCount}/${progress.totalNumbers} dabbed`];
  if (progress.isFullHouse) {
    parts.push('🏆 FULL HOUSE!');
  } else if (progress.completedLines > 0) {
    parts.push(`✨ ${progress.completedLines} Line${progress.completedLines > 1 ? 's' : ''} complete`);
  }
  if (progress.hasFourCorners && !progress.isFullHouse) parts.push('✨ Four Corners');
  if (progress.hasXPattern && !progress.isFullHouse) parts.push('✨ X Pattern');
  progressEl.textContent = parts.join(' · ');
}

export function openNewGameDialog({ dialog, titleEl, msgEl, targetMode, currentMode }) {
  const isModeChange = targetMode !== currentMode;
  titleEl.textContent = isModeChange ? `Switch to ${MODES[targetMode].label}?` : 'Start a New Bingo Game?';
  msgEl.textContent = isModeChange
    ? 'Switching modes resets the current board. Session winners stay saved with their mode badge unless you remove them with Clear in Check & Winners.'
    : 'This clears the current called numbers and resets the board. Session winners stay saved unless you remove them with Clear in Check & Winners.';
  dialog.showModal();
}

export async function updateWakeLock({
  enabled,
  badge,
  currentSentinel,
  onRelease = null,
  isStale = null,
  nav = globalThis.navigator,
  doc = globalThis.document,
}) {
  if (!nav || !('wakeLock' in nav) || !nav.wakeLock) {
    badge.hidden = true;
    return null;
  }
  const isVisible = !doc || doc.visibilityState === 'visible';
  if (enabled && isVisible) {
    try {
      const sentinel =
        currentSentinel && !currentSentinel.released
          ? currentSentinel
          : await nav.wakeLock.request('screen');
      if (isStale?.()) {
        if (sentinel !== currentSentinel && !sentinel.released) {
          await sentinel.release().catch(() => {});
        }
        return null;
      }
      if (sentinel !== currentSentinel && typeof sentinel.addEventListener === 'function') {
        sentinel.addEventListener(
          'release',
          () => {
            const shouldHide = onRelease ? onRelease(sentinel) !== false : true;
            if (shouldHide) badge.hidden = true;
          },
          { once: true }
        );
      }
      if (sentinel.released) {
        badge.hidden = true;
        if (onRelease) onRelease(sentinel);
        return null;
      }
      badge.hidden = false;
      return sentinel;
    } catch {
      if (!isStale?.()) badge.hidden = true;
      return null;
    }
  }
  if (currentSentinel && !currentSentinel.released) {
    await currentSentinel.release().catch(() => {});
  }
  if (!isStale?.()) badge.hidden = true;
  return null;
}

export function createWakeLockController({ badge, nav = globalThis.navigator, doc = globalThis.document }) {
  let currentSentinel = null;
  let generation = 0;

  return {
    getSentinel: () => currentSentinel,
    async sync(enabled) {
      const gen = ++generation;
      const next = await updateWakeLock({
        enabled,
        badge,
        currentSentinel,
        nav,
        doc,
        isStale: () => gen !== generation,
        onRelease: (released) => {
          if (currentSentinel === released) {
            currentSentinel = null;
            return true;
          }
          return false;
        },
      });
      if (gen !== generation) return currentSentinel;
      currentSentinel = next;
      return currentSentinel;
    },
  };
}

export function setAutoUiState({ btn, progressWrap, progressBar, running, pct = 0 }) {
  btn.setAttribute('aria-pressed', String(running));
  btn.textContent = running ? '⏸ Pause' : '▶ Auto';
  progressWrap.hidden = !running;
  progressBar.style.width = `${pct}%`;
}
