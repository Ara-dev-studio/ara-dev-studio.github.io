import { MODES, getLetterFor75, getBallCallout, formatBallLabel } from '../core/calls.mjs';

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

export function renderMasterBoard({ board, hintEl, state }) {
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
    btn.title = `${formatBallLabel(num, state.mode)} — ${getBallCallout(num, state.mode)}`;
    btn.addEventListener('click', () => {
      const status = calledSet.has(num) ? 'Called' : 'Not called yet';
      hintEl.textContent = `${formatBallLabel(num, state.mode)}: ${getBallCallout(num, state.mode)} (${status})`;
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

export function renderWinnersList({ countEl, listEl, winners }) {
  countEl.textContent = String(winners.length);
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

export function renderCallerStage({ el, state, animateBall }) {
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
    calloutEl.textContent = getBallCallout(latest, state.mode);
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
