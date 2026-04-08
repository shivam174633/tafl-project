/**
 * converter.js  — fully self-contained, no backend required.
 */

/* ═══════════════════════════════════════════════════════════════════
   STATE
   ═══════════════════════════════════════════════════════════════════ */
let currentMode   = 'cfg-to-pda';
let stepsOpen     = false;
let currentSteps  = [];
let currentOutput = '';
let currentView   = 'both';
let currentCFG    = null;
let currentPDA    = null;

const $ = id => document.getElementById(id);

/* ═══════════════════════════════════════════════════════════════════
   INIT
   ═══════════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  $('tab-cfg').addEventListener('click', () => setMode('cfg-to-pda'));
  $('tab-pda').addEventListener('click', () => setMode('pda-to-cfg'));

  $('cvt-btn').addEventListener('click', runUnifiedCFGtoPDA);
  $('cvt-pda-btn').addEventListener('click', runPDAtoCFG);
  $('viz-string-btn').addEventListener('click', openStringVisualizer);
  $('run-simulation-btn').addEventListener('click', runStringSimulation);
  $('simulation-input').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runStringSimulation();
    }
  });

  $('steps-toggle').addEventListener('click', toggleSteps);

  document.querySelectorAll('.viz-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.viz-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      ['viz-source', 'viz-target'].forEach(id => {
        $(id).querySelectorAll('.diagram-hidden').forEach(el => el.classList.remove('diagram-hidden'));
      });
      applyVizView();
    });
  });

  $('copy-btn').addEventListener('click', () => {
    navigator.clipboard.writeText(currentOutput)
      .then(() => toast('Copied!', 'ok'))
      .catch(() => toast('Copy failed', 'err'));
  });

  document.querySelectorAll('[data-ex]').forEach(btn =>
    btn.addEventListener('click', () => loadCFGExample(btn.dataset.ex))
  );
  document.querySelectorAll('[data-pda-ex]').forEach(btn =>
    btn.addEventListener('click', () => loadPDAExample(btn.getAttribute('data-pda-ex')))
  );

  // Live grammar validation
  $('cfg-input').addEventListener('input', () => {
    clearGrammarErrors();
    resetResult();
  });
  $('cfg-start').addEventListener('input', () => {
    clearGrammarErrors();
    resetResult();
  });
});

/* ═══════════════════════════════════════════════════════════════════
   MODE SWITCH
   ═══════════════════════════════════════════════════════════════════ */
function setMode(mode) {
  currentMode = mode;
  const isCFG = mode === 'cfg-to-pda';
  $('tab-cfg').classList.toggle('active', isCFG);
  $('tab-pda').classList.toggle('active', !isCFG);
  $('cfg-form').classList.toggle('hidden', !isCFG);
  $('pda-form').classList.toggle('hidden', isCFG);
  $('left-title').textContent = isCFG ? 'Context-Free Grammar' : 'Pushdown Automaton';
  resetResult();
}

/* ═══════════════════════════════════════════════════════════════════
   EXAMPLES
   ═══════════════════════════════════════════════════════════════════ */
const CFG_EXAMPLES = {
  anbn:       { grammar: 'S → aSb | ε',                              start: 'S' },
  palindrome: { grammar: 'S → aSa | bSb | a | b | ε',               start: 'S' },
  anb2n:      { grammar: 'S → aSbb | ε',                             start: 'S' },
  anbncmdm:   { grammar: 'S → AB\nA → aAb | ε\nB → cBd | ε',        start: 'S' },
  gnf_simple: { grammar: 'S → aBS | aB\nB → b',                     start: 'S' },
};

function loadCFGExample(key) {
  const ex = CFG_EXAMPLES[key];
  if (!ex) return;
  $('cfg-input').value = ex.grammar;
  $('cfg-start').value = ex.start;
  resetResult();
}

function loadPDAExample(key) {
  if (key === 'anbn') {
    $('pda-states').value = 'q0, q1, q2';
    $('pda-sigma').value  = 'a, b';
    $('pda-gamma').value  = 'Z, A';
    $('pda-start').value  = 'q0';
    $('pda-stack').value  = 'Z';
    $('pda-accept').value = 'q2';
    $('pda-trans').value  =
      'q0, a, Z → q0, AZ\n' +
      'q0, a, A → q0, AA\n' +
      'q0, b, A → q1, ε\n' +
      'q1, b, A → q1, ε\n' +
      'q1, ε, Z → q2, Z';
  }
  resetResult();
}

/* ═══════════════════════════════════════════════════════════════════
   CFG PARSER
   ═══════════════════════════════════════════════════════════════════ */
function parseCFG(text, start) {
  start = (start || 'S').trim();
  const errors = [], rules = [];
  const nonterminals = new Set(), terminals = new Set();

  const normArrow = s => s.replace(/->/g, '→').replace(/=>/g, '→');
  const normEps   = s => s.replace(/\\epsilon|epsilon|lambda|λ|\^?e(?!\w)/gi, 'ε').trim();

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = normArrow(lines[i].trim());
    if (!raw) continue;
    if (raw.startsWith('//') || raw.startsWith('#')) continue;
    if (!raw.includes('→')) {
      errors.push(`Line ${i+1}: missing '→' in "${raw}"`);
      continue;
    }
    const arrowIdx = raw.indexOf('→');
    const lhs      = raw.slice(0, arrowIdx).trim();
    const rhsRaw   = raw.slice(arrowIdx + 1);

    if (!lhs || !/^[A-Z][A-Z0-9'_]*$/.test(lhs)) {
      errors.push(`Line ${i+1}: LHS must be an uppercase nonterminal, got "${lhs}"`);
      continue;
    }
    nonterminals.add(lhs);

    for (const prod of rhsRaw.split('|')) {
      const rhs = normEps(prod.trim());
      if (rhs) rules.push({ lhs, rhs });
    }
  }

  for (const { rhs } of rules) {
    if (rhs === 'ε') continue;
    for (const ch of rhs) {
      if (/[a-z0-9+\-*/()[\]{}<>!@#$%^&=|,.:;?`~]/.test(ch)) terminals.add(ch);
    }
  }

  if (!nonterminals.has(start))
    errors.push(`Start symbol '${start}' not found. Available: ${[...nonterminals].join(', ')}`);

  return { startSymbol: start, nonterminals: [...nonterminals], terminals: [...terminals], rules, errors };
}

function tokenizeRHS(rhs, nonterminals) {
  const ntSet = new Set(nonterminals);
  const tokens = [];
  let i = 0;
  while (i < rhs.length) {
    if (/[A-Z]/.test(rhs[i])) {
      let matched = '';
      for (let len = rhs.length - i; len >= 1; len--) {
        const candidate = rhs.slice(i, i + len);
        if (ntSet.has(candidate)) { matched = candidate; break; }
      }
      if (matched) { tokens.push(matched); i += matched.length; }
      else { tokens.push(rhs[i]); i++; }
    } else {
      tokens.push(rhs[i]);
      i++;
    }
  }
  return tokens;
}

/* ═══════════════════════════════════════════════════════════════════
   CFG → PDA
   ═══════════════════════════════════════════════════════════════════ */
function cfgToPDA(cfg) {
  const BOTTOM = 'Z';
  const Q0 = 'q0';
  const Q1 = 'q1';
  const QF = 'qf';

  const transitions = [], steps = [];

  steps.push({
    tag: 'init',
    title: 'Step 1 — Create 3-State NPDA Skeleton',
    desc: `Standard CFG→NPDA uses 3 states. Start symbol: '${cfg.startSymbol}', terminals Σ = {${cfg.terminals.join(', ')}}, nonterminals: {${cfg.nonterminals.join(', ')}}.`,
    code: `States : {${Q0}, ${Q1}, ${QF}}\nStart  : ${Q0}\nAccept : ${QF}\nStack bottom marker: ${BOTTOM}`,
  });

  transitions.push({ state: Q0, input: 'ε', stackTop: BOTTOM, nextState: Q1, stackPush: `${cfg.startSymbol} ${BOTTOM}`, displayPush: `${cfg.startSymbol} ${BOTTOM}` });
  steps.push({
    tag: 'init',
    title: `Step 2 — Push Start Symbol '${cfg.startSymbol}' onto Stack`,
    desc: `On ε-move from ${Q0}, push start symbol '${cfg.startSymbol}' and keep bottom marker '${BOTTOM}' below it. Stack is now ready for derivation.`,
    code: `δ(${Q0}, ε, ${BOTTOM}) = (${Q1}, ${cfg.startSymbol} ${BOTTOM})`,
  });

  steps.push({
    tag: 'rule',
    title: `Step 3 — Substitution Transitions (${cfg.rules.length} rules)`,
    desc: `For each production A → α, add an ε-move in ${Q1}: pop nonterminal A, push α reversed so leftmost symbol is on top.`,
    code: `Pattern: δ(${Q1}, ε, A) = (${Q1}, reverse(α))`,
  });

  for (const { lhs, rhs } of cfg.rules) {
    const syms = rhs === 'ε' ? [] : tokenizeRHS(rhs, cfg.nonterminals);
    const push = rhs === 'ε' ? 'ε' : [...syms].reverse().join(' ');
    transitions.push({ state: Q1, input: 'ε', stackTop: lhs, nextState: Q1, stackPush: push, displayPush: rhs });
    steps.push({
      tag: 'rule',
      title: `  Rule: ${lhs} → ${rhs}`,
      desc: rhs === 'ε'
        ? `ε-production: pop '${lhs}', push nothing. Erases '${lhs}' from stack without reading input.`
        : `Pop '${lhs}', push [${push}] (reversed '${rhs}') so leftmost of '${rhs}' is on stack top.`,
      code: `δ(${Q1}, ε, ${lhs}) = (${Q1}, ${push})`,
    });
  }

  steps.push({
    tag: 'trans',
    title: `Step 4 — Terminal Match Transitions (${cfg.terminals.length} terminals)`,
    desc: `For each terminal a ∈ Σ = {${cfg.terminals.join(', ')}}: read 'a' from input AND pop 'a' from stack.`,
    code: `Pattern: δ(${Q1}, a, a) = (${Q1}, ε)`,
  });

  for (const t of cfg.terminals) {
    transitions.push({ state: Q1, input: t, stackTop: t, nextState: Q1, stackPush: 'ε', displayPush: 'ε' });
    steps.push({
      tag: 'trans',
      title: `  Match terminal '${t}'`,
      desc: `Read '${t}' from input AND pop '${t}' from stack simultaneously.`,
      code: `δ(${Q1}, ${t}, ${t}) = (${Q1}, ε)`,
    });
  }

  transitions.push({ state: Q1, input: 'ε', stackTop: BOTTOM, nextState: QF, stackPush: BOTTOM, displayPush: BOTTOM });
  steps.push({
    tag: 'final',
    title: `Step 5 — Accept Transition`,
    desc: `When the stack bottom marker '${BOTTOM}' is on top (all input consumed, all nonterminals expanded), move to accept state '${QF}'.`,
    code: `δ(${Q1}, ε, ${BOTTOM}) = (${QF}, ${BOTTOM})`,
  });

  const pda = {
    states: [Q0, Q1, QF],
    sigma: cfg.terminals,
    gamma: [...new Set([BOTTOM, ...cfg.nonterminals, ...cfg.terminals])],
    transitions,
    startState: Q0,
    stackStart: BOTTOM,
    acceptStates: [QF],
  };

  const ruleLines = cfg.rules.map(r => `  ${r.lhs} → ${r.rhs}`).join('\n');
  steps.push({
    tag: 'result',
    title: '✓ Conversion Complete',
    desc: `Grammar with ${cfg.rules.length} production(s) → NPDA with ${transitions.length} transition(s).`,
    code: `Grammar:\n${ruleLines}\n\nPDA summary:\n  States: ${pda.states.join(', ')}\n  Σ: {${pda.sigma.join(', ')}}\n  Γ: {${pda.gamma.join(', ')}}\n  |δ|: ${transitions.length} transitions`,
  });

  return { pda, steps };
}

function openStringVisualizer() {
  if (!currentCFG || !currentPDA || currentMode !== 'cfg-to-pda') {
    toast('Convert a grammar to PDA first.', 'err');
    return;
  }
  $('simulation-block').classList.remove('hidden');
  $('simulation-input').focus();
  $('simulation-block').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function runStringSimulation() {
  if (!currentCFG || !currentPDA || currentMode !== 'cfg-to-pda') {
    toast('Convert a grammar to PDA first.', 'err');
    return;
  }

  const input = $('simulation-input').value ?? '';
  const result = simulateGNFStringOnPDA(currentCFG, input);
  renderSimulationResult(input, result);
  $('simulation-block').classList.remove('hidden');
  toast(result.accepted ? `String accepted by the PDA.` : `String rejected by the PDA.`, result.accepted ? 'ok' : 'err');
}

function simulateStringOnGeneratedPDA(cfg, input) {
  const bottom = 'Z';
  const initialStack = [cfg.startSymbol, bottom];
  const maxNodes = 2500;
  const maxDepth = Math.max(12, input.length * 4 + cfg.rules.length * 3 + 8);
  const maxStackSize = Math.max(18, input.length * 2 + cfg.nonterminals.length + 6);

  const startPath = [
    { state: 'q0', action: 'Initialize stack with the bottom marker.', remainingInput: input || 'ε', stack: [bottom], note: `Start in q0 with stack bottom marker ${bottom}.` },
    { state: 'q1', action: `ε-move: push start symbol ${cfg.startSymbol}.`, remainingInput: input || 'ε', stack: initialStack, note: `The PDA enters the loop state ready to simulate the grammar from ${cfg.startSymbol}.` }
  ];

  const queue = [{ inputIndex: 0, stack: initialStack, path: startPath }];
  const visited = new Set();
  const grammarByLhs = new Map();
  let processed = 0;
  let bestReject = queue[0];

  for (const rule of cfg.rules) {
    if (!grammarByLhs.has(rule.lhs)) grammarByLhs.set(rule.lhs, []);
    grammarByLhs.get(rule.lhs).push(rule.rhs);
  }

  while (queue.length && processed < maxNodes) {
    const node = queue.shift();
    processed += 1;

    const key = `${node.inputIndex}|${node.stack.join(' ')}`;
    if (visited.has(key)) continue;
    visited.add(key);

    if (node.inputIndex > bestReject.inputIndex || (node.inputIndex === bestReject.inputIndex && node.stack.length < bestReject.stack.length)) {
      bestReject = node;
    }

    if (node.path.length > maxDepth || node.stack.length > maxStackSize) continue;

    if (node.inputIndex === input.length && node.stack.length === 1 && node.stack[0] === bottom) {
      const acceptedPath = node.path.concat({
        state: 'qf', action: 'ε-move: accept.', remainingInput: 'ε', stack: [bottom], note: 'Input is fully consumed and only the bottom marker remains, so the string is accepted.'
      });
      return { accepted: true, steps: acceptedPath };
    }

    const top = node.stack[0];
    const rest = node.stack.slice(1);

    if (!top) continue;

    if (grammarByLhs.has(top)) {
      for (const rhs of grammarByLhs.get(top)) {
        const rhsTokens = rhs === 'ε' ? [] : tokenizeRHS(rhs, cfg.nonterminals);
        const newStack = rhs === 'ε' ? rest : rhsTokens.concat(rest);
        queue.push({
          inputIndex: node.inputIndex,
          stack: newStack,
          path: node.path.concat({
            state: 'q1', action: rhs === 'ε' ? `Apply ${top} → ε.` : `Apply ${top} → ${rhs}.`, remainingInput: input.slice(node.inputIndex) || 'ε', stack: newStack,
            note: rhs === 'ε' ? `The nonterminal ${top} is removed from the stack without consuming input.` : `Replace ${top} on the stack with ${rhsTokens.join(' ')} so the leftmost symbol is on top.`
          })
        });
      }
      continue;
    }

    if (node.inputIndex < input.length && top === input[node.inputIndex]) {
      const symbol = input[node.inputIndex];
      queue.push({
        inputIndex: node.inputIndex + 1,
        stack: rest,
        path: node.path.concat({
          state: 'q1', action: `Read terminal ${symbol}.`, remainingInput: input.slice(node.inputIndex + 1) || 'ε', stack: rest, note: `The top of the stack matches the next input symbol ${symbol}, so both are consumed together.`
        })
      });
    }
  }

  return { accepted: false, steps: bestReject.path.concat({ state: 'q1', action: 'No valid move remains.', remainingInput: input.slice(bestReject.inputIndex) || 'ε', stack: bestReject.stack, note: buildRejectReason(bestReject, input) }) };
}

function buildRejectReason(node, input) {
  const nextInput = node.inputIndex < input.length ? input[node.inputIndex] : 'ε';
  const top = node.stack[0] ?? 'empty';
  if (node.stack.length === 1 && node.stack[0] === 'Z' && node.inputIndex < input.length) return `The stack is back at the bottom marker but input ${input.slice(node.inputIndex)} is still unread, so the PDA rejects.`;
  if (node.inputIndex >= input.length && node.stack.some(symbol => symbol !== 'Z')) return `The input is exhausted, but the stack still contains ${node.stack.join(' ')}, so the PDA cannot reach acceptance.`;
  return `The next required stack symbol is ${top}, but the remaining input starts with ${nextInput}, so no transition can continue the computation.`;
}

function resetSimulationPane() {
  $('simulation-block').classList.add('hidden');
  $('simulation-input').value = '';
  $('simulation-summary').className = 'simulation-summary hidden';
  $('simulation-summary').textContent = '';
  $('simulation-empty').classList.remove('hidden');
  $('simulation-steps').innerHTML = '';
}

/**
 * renderSimulationResult  — animated stack visualisation
 *
 * Drop-in replacement for the old text-card version in converter.js.
 * Called as: renderSimulationResult(input, result)
 *   result = { accepted: bool, steps: [{state, action, remainingInput, stack, note}] }
 *
 * KEY FIX: tube uses flex-direction:column, so we append cells in DOM order
 *   [top-of-stack, ..., bottom-of-stack] to get them rendering top→bottom visually.
 *   stack[0] = top, stack[last] = bottom (matches simulator output).
 */
function renderSimulationResult(input, result) {
  const summary   = $('simulation-summary');
  const emptyEl   = $('simulation-empty');
  const stepsWrap = $('simulation-steps');
  const visInput  = input === '' ? 'ε' : input;

  /* ── Banner ── */
  summary.classList.remove('hidden', 'accepted', 'rejected');
  summary.className = 'simulation-summary ' + (result.accepted ? 'accepted' : 'rejected');
  summary.textContent = result.accepted
    ? `✓ Accepted — PDA reaches qf for input "${visInput}"`
    : `✗ Rejected — PDA cannot reach qf for input "${visInput}"`;

  emptyEl.classList.add('hidden');
  stepsWrap.innerHTML = '';

  const steps = result.steps || [];
  if (!steps.length) return;

  /* ─────────────────────────────────────────────────────────
     CLASSIFY action type for each step
     ───────────────────────────────────────────────────────── */
  function classify(step, prev) {
    if (!prev) return 'init';
    const isLast = step === steps[steps.length - 1];
    if (isLast && result.accepted) return 'accept';
    if (isLast && !result.accepted) return 'reject';
    const pLen = prev.stack ? prev.stack.length : 0;
    const cLen = step.stack ? step.stack.length : 0;
    if (cLen > pLen) return 'push';
    if (cLen < pLen) return 'pop';
    const a = (step.action || '').toLowerCase();
    if (/read|match|terminal/.test(a)) return 'match';
    return 'eps';
  }
  function badgeLabel(cls) {
    return { push:'PUSH', pop:'POP', match:'MATCH', eps:'ε-MOVE',
             init:'INIT', accept:'ACCEPT', reject:'REJECT' }[cls] || cls.toUpperCase();
  }

  /* ─────────────────────────────────────────────────────────
     BUILD STACK TIMELINE
     ───────────────────────────────────────────────────────── */

  /* Horizontal scroll wrapper */
  const outerDiv = document.createElement('div');
  outerDiv.className = 'stack-timeline-outer';

  /* Inner row */
  const row = document.createElement('div');
  row.className = 'stack-timeline';

  steps.forEach((step, idx) => {
    const prev  = idx > 0 ? steps[idx - 1] : null;
    const cls   = classify(step, prev);
    const stack = step.stack || [];   // stack[0] = top, stack[last] = bottom

    /* Arrow before every column except first */
    if (idx > 0) {
      const arr = document.createElement('div');
      arr.className = 'stack-arrow';
      arr.textContent = '→';
      row.appendChild(arr);
    }

    /* Column wrapper */
    const col = document.createElement('div');
    col.className = 'stack-col';
    col.dataset.idx = idx;

    /* Step number badge */
    const badge = document.createElement('div');
    badge.className = 'stack-col-step' + (idx === steps.length - 1 ? ' is-final' : '');
    badge.textContent = `#${idx + 1}`;
    col.appendChild(badge);

    /* TOP → pointer (only when stack has items) */
    const topRow = document.createElement('div');
    topRow.className = 'stack-top-row';
    if (stack.length > 0) {
      topRow.innerHTML =
        '<span class="stack-top-lbl">TOP</span>' +
        '<span class="stack-top-arr">→</span>';
    }
    col.appendChild(topRow);

    /* Tube */
    const tube = document.createElement('div');
    tube.className = 'stack-tube';

    if (stack.length === 0) {
      /* Empty tube */
      const emp = document.createElement('div');
      emp.className = 'stack-tube-empty';
      emp.textContent = 'empty';
      tube.appendChild(emp);
    } else {
      /*
       * flex-direction: column → first appended child appears at the TOP visually.
       * stack[0]      = top of stack  → append first  → renders at top  ✓
       * stack[last]   = bottom marker → append last   → renders at bottom ✓
       */
      stack.forEach((sym, si) => {
        const cell = document.createElement('div');
        const isTop    = si === 0;
        const isBot    = si === stack.length - 1;

        cell.className = 'stack-cell' +
          (isTop ? ' cell-top'    : '') +
          (isBot ? ' cell-bottom' : '');
        cell.textContent = sym;
        cell.title = sym;
        tube.appendChild(cell);
      });
    }
    col.appendChild(tube);

    /* Action label */
    const actDiv = document.createElement('div');
    actDiv.className = `stack-col-action act-${cls}`;
    actDiv.textContent = badgeLabel(cls);
    col.appendChild(actDiv);

    /* State chip */
    const stateDiv = document.createElement('div');
    let stClass = '';
    if (cls === 'accept') stClass = ' st-accept';
    else if (cls === 'reject') stClass = ' st-reject';
    stateDiv.className = 'stack-col-state' + stClass;
    stateDiv.textContent = step.state || '';
    col.appendChild(stateDiv);

    row.appendChild(col);
  });

  outerDiv.appendChild(row);

  /* Drag-to-scroll */
  let dragging = false, startX = 0, scrollL = 0;
  outerDiv.addEventListener('mousedown', e => {
    dragging = true; startX = e.pageX - outerDiv.offsetLeft;
    scrollL = outerDiv.scrollLeft; outerDiv.style.cursor = 'grabbing';
  });
  ['mouseleave','mouseup'].forEach(ev =>
    outerDiv.addEventListener(ev, () => { dragging = false; outerDiv.style.cursor = 'grab'; }));
  outerDiv.addEventListener('mousemove', e => {
    if (!dragging) return; e.preventDefault();
    outerDiv.scrollLeft = scrollL - (e.pageX - outerDiv.offsetLeft - startX);
  });

  /* Remaining input row (syncs scroll) */
  const inputScroll = document.createElement('div');
  inputScroll.style.cssText = 'overflow-x:hidden;';
  const inputRow = document.createElement('div');
  inputRow.className = 'stack-input-row';
  steps.forEach((step, idx) => {
    if (idx > 0) {
      const g = document.createElement('div');
      g.className = 'stack-input-gap';
      inputRow.appendChild(g);
    }
    const ic = document.createElement('div');
    ic.className = 'stack-input-cell';
    ic.textContent = step.remainingInput || 'ε';
    inputRow.appendChild(ic);
  });
  inputScroll.appendChild(inputRow);
  outerDiv.addEventListener('scroll', () => { inputScroll.scrollLeft = outerDiv.scrollLeft; });

  /* Legend */
  const legend = document.createElement('div');
  legend.className = 'stack-legend';
  legend.innerHTML = `
    <div class="stack-legend-item"><div class="sleg sleg-top"></div>Stack top</div>
    <div class="stack-legend-item"><div class="sleg sleg-normal"></div>Stack item</div>
    <div class="stack-legend-item"><div class="sleg sleg-bottom"></div>Bottom marker</div>
  `;

  /* Assemble timeline section */
  const tlSection = document.createElement('div');
  tlSection.style.cssText = 'display:flex;flex-direction:column;gap:3px';

  const tlLbl = document.createElement('div');
  tlLbl.className = 'stack-section-label';
  tlLbl.textContent = 'Stack Evolution  ←  scroll  →';
  tlSection.appendChild(tlLbl);
  tlSection.appendChild(outerDiv);

  const riLbl = document.createElement('div');
  riLbl.style.cssText = 'font-size:9px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--ink3);margin-top:5px;padding-left:4px';
  riLbl.textContent = 'Remaining input';
  tlSection.appendChild(riLbl);
  tlSection.appendChild(inputScroll);
  tlSection.appendChild(legend);

  stepsWrap.appendChild(tlSection);

  /* ─────────────────────────────────────────────────────────
     EXPANDABLE DETAIL CARDS
     ───────────────────────────────────────────────────────── */
  const detSection = document.createElement('div');
  detSection.style.cssText = 'display:flex;flex-direction:column;gap:4px';

  const detLbl = document.createElement('div');
  detLbl.className = 'stack-section-label';
  detLbl.textContent = 'Step Details  (tap to expand)';
  detSection.appendChild(detLbl);

  const detList = document.createElement('div');
  detList.className = 'det-list';

  steps.forEach((step, idx) => {
    const prev = idx > 0 ? steps[idx - 1] : null;
    const cls  = classify(step, prev);

    const card = document.createElement('div');
    card.className = 'det-card';

    const header = document.createElement('div');
    header.className = 'det-header';
    header.innerHTML = `
      <div class="det-num">${idx + 1}</div>
      <div class="det-action">${esc(step.action || '—')}</div>
      <div class="det-badge ${cls}">${badgeLabel(cls)}</div>
    `;

    const body = document.createElement('div');
    body.className = 'det-body';
    body.innerHTML = `
      <div class="det-metric">
        <span class="det-metric-lbl">State</span>
        <div class="det-metric-val">${esc(step.state || '—')}</div>
      </div>
      <div class="det-metric">
        <span class="det-metric-lbl">Remaining Input</span>
        <div class="det-metric-val">${esc(step.remainingInput || 'ε')}</div>
      </div>
      <div class="det-metric">
        <span class="det-metric-lbl">Stack (top→bottom)</span>
        <div class="det-metric-val">${esc(formatStack(step.stack))}</div>
      </div>
      <div class="det-note">${esc(step.note || '')}</div>
    `;

    header.addEventListener('click', () => {
      const wasOpen = card.classList.contains('det-open');
      /* Close all, then open clicked if it was closed */
      detList.querySelectorAll('.det-card').forEach(c => c.classList.remove('det-open'));
      if (!wasOpen) {
        card.classList.add('det-open');
        /* Highlight corresponding column */
        row.querySelectorAll('.stack-col').forEach(c => c.style.outline = 'none');
        const targetCol = row.querySelector(`.stack-col[data-idx="${idx}"]`);
        if (targetCol) {
          targetCol.style.outline = '2px solid var(--teal)';
          targetCol.style.borderRadius = '6px';
          const halfW = outerDiv.clientWidth / 2;
          outerDiv.scrollTo({ left: targetCol.offsetLeft - halfW + 36, behavior: 'smooth' });
        }
      } else {
        row.querySelectorAll('.stack-col').forEach(c => c.style.outline = 'none');
      }
    });

    card.appendChild(header);
    card.appendChild(body);
    detList.appendChild(card);
  });

  detSection.appendChild(detList);
  stepsWrap.appendChild(detSection);

  /* Scroll timeline to last step */
  requestAnimationFrame(() => {
    outerDiv.scrollTo({ left: outerDiv.scrollWidth, behavior: 'smooth' });
  });
}

function formatStack(stack) { return stack.length ? stack.join(' ') : 'empty'; }

/* ═══════════════════════════════════════════════════════════════════
   PDA PARSER
   ═══════════════════════════════════════════════════════════════════ */
function parsePDA_fromForm() {
  const normEps   = s => s.replace(/\\epsilon|epsilon|lambda|λ/gi, 'ε').trim();
  const normArrow = s => s.replace(/->/g, '→').replace(/=>/g, '→');

  const stateList  = $('pda-states').value.split(',').map(s => s.trim()).filter(Boolean);
  const sigmaList  = $('pda-sigma').value.split(',').map(s => s.trim()).filter(Boolean);
  const gammaList  = $('pda-gamma').value.split(',').map(s => s.trim()).filter(Boolean);
  const startState = $('pda-start').value.trim();
  const stackStart = $('pda-stack').value.trim();
  const acceptList = $('pda-accept').value.split(',').map(s => s.trim()).filter(Boolean);
  const transText  = $('pda-trans').value;

  const transitions = [], errors = [];
  for (let i = 0; i < transText.split('\n').length; i++) {
    const raw = normArrow(normEps(transText.split('\n')[i].trim()));
    if (!raw) continue;
    if (!raw.includes('→')) { errors.push(`Line ${i+1}: missing '→'`); continue; }
    const arrowIdx = raw.indexOf('→');
    const lp = raw.slice(0, arrowIdx).trim().split(',').map(s => s.trim());
    const rp = raw.slice(arrowIdx + 1).trim().split(',').map(s => s.trim());
    if (lp.length !== 3 || rp.length !== 2) { errors.push(`Line ${i+1}: expected "state, input, stackTop → nextState, stackPush"`); continue; }
    const rawPush = normEps(rp[1]);
    const normPush = (rawPush === 'ε' || rawPush.includes(' ')) ? rawPush : [...rawPush].join(' ');
    transitions.push({ state: lp[0], input: normEps(lp[1]), stackTop: normEps(lp[2]), nextState: rp[0], stackPush: normPush });
  }

  return { states: stateList, sigma: sigmaList, gamma: gammaList, transitions, startState, stackStart, acceptStates: acceptList, errors };
}

/* ═══════════════════════════════════════════════════════════════════
   PDA → CFG
   ═══════════════════════════════════════════════════════════════════ */
function pdaToCFG(pda) {
  const steps = [];
  const allStates = pda.states;

  steps.push({
    tag: 'init',
    title: 'Step 1 — Analyse PDA',
    desc: `${pda.states.length} states {${pda.states.join(', ')}}, start '${pda.startState}', accept: {${pda.acceptStates.join(', ')}}, ${pda.transitions.length} transitions.`,
    code: `States: {${pda.states.join(', ')}}\nAccept: {${pda.acceptStates.join(', ')}}\nΣ: {${pda.sigma.join(', ')}}\nΓ: {${pda.gamma.join(', ')}}`,
  });

  // ── Step 1: Normalise — ensure every push is at most 1 symbol ──────
  // The standard A[p,q] theorem requires single-symbol pushes.
  // Multi-symbol pushes δ(p, a, A) = (q, B₁B₂…Bₙ) are split by
  // introducing intermediate states p_i.
  const normTrans = [];
  let auxCount = 0;
  const auxStates = new Set(allStates);

  for (const t of pda.transitions) {
    const pushed = (!t.stackPush || t.stackPush === 'ε') ? [] : t.stackPush.split(/\s+/).filter(Boolean);
    if (pushed.length <= 1) {
      normTrans.push({ ...t, stackPush: pushed[0] || 'ε' });
      continue;
    }
    // Split δ(p, a, A) = (q, B₁B₂…Bₙ) into n transitions via aux states
    // Each transition pops A and pushes exactly one symbol at a time.
    // We model this by decomposing the push chain:
    //   p --a,A/B₁--> aux1 --ε,B₂/B₂B₃--> ... this is complex.
    // Simpler standard approach: treat the full push string directly in
    // the A[p,q] construction for pushes of length 2 (see below).
    // For length > 2 we split with aux states.
    if (pushed.length === 2) {
      normTrans.push({ ...t, stackPush: pushed[0] + ' ' + pushed[1] }); // kept as-is, handled below
    } else {
      // Chain: p -a,A/B1-> aux1 -ε,ε/B2-> aux2 ... -ε,ε/Bk-> q
      let cur = t.state;
      const input0 = t.input;
      const top0   = t.stackTop;
      for (let i = 0; i < pushed.length; i++) {
        const nxt = i === pushed.length - 1 ? t.nextState : `_ax${++auxCount}`;
        if (i > 0 && !auxStates.has(nxt) && nxt !== t.nextState) auxStates.add(nxt);
        normTrans.push({
          state: cur,
          input: i === 0 ? input0 : 'ε',
          stackTop: i === 0 ? top0 : 'ε',
          nextState: nxt,
          stackPush: pushed[i],
        });
        cur = nxt;
      }
    }
  }

  const normStates = [...auxStates, ...[...auxStates].filter(s => !allStates.includes(s))];
  const effectiveStates = [...new Set([...allStates, ...normTrans.map(t => t.state), ...normTrans.map(t => t.nextState)])];

  steps.push({
    tag: 'rule',
    title: 'Step 2 — Formal A[p,q] Variable Construction',
    desc: 'For every pair of states (p, q), create a variable A[p,q] representing: "starting in state p with an empty stack segment, read a string that leaves us in state q with the same empty stack."',
    code: effectiveStates.flatMap(p => effectiveStates.map(q => `A[${p},${q}]`)).join('  '),
  });

  // ── Step 2: Build raw rules from the 3 rule templates ───────────────
  // Template 1: S → A[q0, qf]  for each accept state qf
  // Template 2: A[p,p] → ε    for each state p
  // Template 3a: if δ(p, a, A) = (q, ε):   A[p,r] → a A[q,r]  (or just a if r=q... handled by T2+T3)
  //              more precisely: A[p,r] → a  when q=r, else A[p,r] → a A[q,r]
  //              Actually standard form: A[p,r] → a·A[q,r] for every r
  //              (when q=r this gives a·A[r,r] → a·ε = a, covered after substitution)
  // Template 3b: if δ(p, a, A) = (q, B):   A[p,r] → a A[q,r]  for every r   (push B, pop A — net 0 for A; B tracked)
  //              Wait — the standard construction pops A and pushes B, net stack for A segment is −1+1=0 only if B=A.
  //              The CORRECT standard templates are:
  //
  //   For δ(p, a, A) = (r, ε)  [pop A, push nothing]:
  //     A[p,q] → a A[r,q]   ∀ q     (we still need r to reach q)
  //     — but this is for "net pop of A", so A[p,q] must represent popping down to A.
  //
  // The correct textbook A[p,q] construction (Sipser / Hopcroft):
  //   Variables: A[p,q] for all p,q ∈ Q
  //   Start: S → A[q0,qa] for each qa ∈ F
  //   Rules:
  //     (i)  A[p,p] → ε                         for all p
  //     (ii) A[p,q] → A[p,r] A[r,q]             for all p,q,r  (transitivity)
  //     (iii) If δ(p, a, ε) ∋ (r, t):
  //             A[p,q] → a A[r,q]  when t pushed; A[p,r] → a when nothing pushed
  //
  // Using the cleaner Hopcroft/Ullman formulation:
  //   For each transition δ(p, a, A) = (q, w):
  //     if w = ε (pop A, push nothing):
  //       A[p,q] → a                           (net: consumed A from stack, moved p→q)
  //     if w = B (pop A, push B):
  //       A[p,r] → a A[q,r]  ∀ r              (B will be consumed by A[q,r])
  //     if w = BC (pop A, push BC):
  //       A[p,r] → a A[q,s] A[s,r]  ∀ r,s    (B consumed by A[q,s], C consumed by A[s,r])
  //   Plus: A[p,p] → ε  ∀ p
  //   Plus: S → A[q0, qa]  ∀ qa ∈ F

  const Av = (p, q) => `A[${p},${q}]`;
  const rawRules = [];
  const addRule = (lhs, rhs) => rawRules.push({ lhs, rhs });

  // Template 1: start rules
  for (const qa of pda.acceptStates) {
    addRule('S', Av(pda.startState, qa));
  }

  // Template 2: reflexive ε rules
  for (const p of effectiveStates) {
    addRule(Av(p, p), 'ε');
  }

  // Template 3: transition rules
  for (const t of normTrans) {
    const a = t.input !== 'ε' ? t.input : '';
    const pushed = (!t.stackPush || t.stackPush === 'ε') ? [] : t.stackPush.split(/\s+/).filter(Boolean);

    if (pushed.length === 0) {
      // δ(p, a, A) = (q, ε): A[p,q] → a
      const rhs = a || 'ε';
      addRule(Av(t.state, t.nextState), rhs);
    } else if (pushed.length === 1) {
      // δ(p, a, A) = (q, B): A[p,r] → a A[q,r]  ∀r
      for (const r of effectiveStates) {
        const rhs = [a, Av(t.nextState, r)].filter(Boolean).join(' ');
        addRule(Av(t.state, r), rhs);
      }
    } else if (pushed.length === 2) {
      // δ(p, a, A) = (q, BC): A[p,r] → a A[q,s] A[s,r]  ∀r,s
      for (const r of effectiveStates) {
        for (const s of effectiveStates) {
          const rhs = [a, Av(t.nextState, s), Av(s, r)].filter(Boolean).join(' ');
          addRule(Av(t.state, r), rhs);
        }
      }
    }
  }

  const rawLines = rawRules.map(r => `${r.lhs} → ${r.rhs}`);
  steps.push({
    tag: 'rule',
    title: `Step 3 — Generated ${rawRules.length} Raw Productions`,
    desc: 'Three templates applied: (1) S → A[q₀,qf] for each accept state, (2) A[p,p] → ε for each state, (3) one rule per transition × state combinations.',
    code: rawLines.join('\n'),
  });

  // ── Step 3: Prune — remove unreachable and unproductive variables ───
  const cfg = pruneTripleCFG(rawRules, 'S', effectiveStates);

  steps.push({
    tag: 'result',
    title: `✓ After Pruning: ${cfg.rules.length} Productions`,
    desc: `Removed unreachable variables and unproductive rules. Variables kept in A[p,q] triple notation — this is the standard formal output.`,
    code: formatCFGText(cfg),
  });

  return { cfg, steps };
}

/* ═══════════════════════════════════════════════════════════════════
   PRUNE TRIPLE CFG — keeps A[p,q] variable names intact
   Only removes: unreachable variables, unproductive variables, duplicates
   ═══════════════════════════════════════════════════════════════════ */
function pruneTripleCFG(rawRules, startSym, states) {
  // Parse rhs into parts
  const tokenise = rhs => rhs === 'ε' ? ['ε'] : rhs.split(/\s+/).filter(Boolean);
  const isNT = tok => tok === startSym || /^A\[/.test(tok);

  // ── Productivity: a variable is productive if it can derive a terminal string ──
  const productive = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const { lhs, rhs } of rawRules) {
      if (productive.has(lhs)) continue;
      const parts = tokenise(rhs);
      if (parts.every(p => p === 'ε' || !isNT(p) || productive.has(p))) {
        productive.add(lhs); changed = true;
      }
    }
  }

  // ── Reachability from S ──
  const reachable = new Set([startSym]);
  changed = true;
  while (changed) {
    changed = false;
    for (const { lhs, rhs } of rawRules) {
      if (!reachable.has(lhs)) continue;
      for (const tok of tokenise(rhs)) {
        if (isNT(tok) && !reachable.has(tok)) { reachable.add(tok); changed = true; }
      }
    }
  }

  // ── Filter ──
  const seen = new Set();
  const kept = rawRules.filter(({ lhs, rhs }) => {
    if (!reachable.has(lhs) || !productive.has(lhs)) return false;
    const parts = tokenise(rhs);
    if (!parts.every(p => p === 'ε' || !isNT(p) || (reachable.has(p) && productive.has(p)))) return false;
    const k = lhs + '→' + rhs;
    return seen.has(k) ? false : (seen.add(k), true);
  });

  const nts = [...new Set(kept.map(r => r.lhs))];
  const ts  = [...new Set(kept.flatMap(r => tokenise(r.rhs).filter(p => p !== 'ε' && !isNT(p))))];
  return { startSymbol: startSym, nonterminals: nts, terminals: ts, rules: kept };
}

function simplifyCFG(rawRules, startSym) {
  const extractNTs = rhs => (rhs.match(/Apq_\S+/g) || []);
  let rules = rawRules.map(({lhs, rhs}) => ({lhs, parts: rhs.split(/\s+/).filter(Boolean)}));

  const nullable = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const {lhs, parts} of rules) {
      if (!nullable.has(lhs) && parts.every(p => p === 'ε' || nullable.has(p))) { nullable.add(lhs); changed = true; }
    }
  }

  const allKeys = new Set(), expanded = [];
  for (const {lhs, parts} of rules) {
    const nullPos = parts.map((p,i) => nullable.has(p) ? i : -1).filter(i => i >= 0);
    const total = 1 << nullPos.length;
    for (let mask = 0; mask < total; mask++) {
      const toRemove = new Set(nullPos.filter((_,bit) => (mask >> bit) & 1));
      const newParts = parts.filter((_,i) => !toRemove.has(i));
      if (newParts.length === 0) newParts.push('ε');
      const key = lhs + '\u2192' + newParts.join('\u00b7');
      if (!allKeys.has(key)) { allKeys.add(key); expanded.push({lhs, parts: newParts}); }
    }
  }
  rules = expanded;

  changed = true; let iter = 0;
  while (changed && iter++ < 30) {
    changed = false;
    const newRules = []; const newKeys = new Set(allKeys);
    for (const {lhs, parts} of rules) {
      newRules.push({lhs, parts});
      if (parts.length === 1 && /^Apq_/.test(parts[0]) && parts[0] !== lhs) {
        for (const r2 of rules) {
          if (r2.lhs === parts[0]) {
            const key = lhs + '\u2192' + r2.parts.join('\u00b7');
            if (!newKeys.has(key)) { newKeys.add(key); newRules.push({lhs, parts:[...r2.parts]}); changed = true; }
          }
        }
      }
    }
    rules = newRules;
  }
  rules = rules.filter(({parts}) => !(parts.length === 1 && /^Apq_/.test(parts[0])));

  const strRules = rules.map(({lhs, parts}) => ({lhs, rhs: parts.join(' ')}));
  const reachable = new Set([startSym]);
  changed = true;
  while (changed) {
    changed = false;
    for (const {lhs, rhs} of strRules) {
      if (!reachable.has(lhs)) continue;
      for (const m of extractNTs(rhs)) if (!reachable.has(m)) { reachable.add(m); changed = true; }
    }
  }

  const productive = new Set();
  changed = true;
  while (changed) {
    changed = false;
    for (const {lhs, rhs} of strRules) {
      if (productive.has(lhs)) continue;
      if (rhs === 'ε' || extractNTs(rhs).every(nt => productive.has(nt))) { productive.add(lhs); changed = true; }
    }
  }

  const seen = new Set();
  const kept = strRules.filter(({lhs, rhs}) => {
    if (!reachable.has(lhs) || !productive.has(lhs)) return false;
    if (!extractNTs(rhs).every(nt => reachable.has(nt) && productive.has(nt))) return false;
    const k = lhs + '\u2192' + rhs; return seen.has(k) ? false : (seen.add(k), true);
  });

  const alwaysEps = new Set([...new Set(kept.map(r=>r.lhs))].filter(v => kept.filter(r=>r.lhs===v).every(r=>r.rhs==='ε')));
  const cleaned = [], cleanedKeys = new Set();
  for (const {lhs, rhs} of kept) {
    if (alwaysEps.has(lhs)) continue;
    const parts = rhs.split(/\s+/).filter(p => !alwaysEps.has(p));
    const newRhs = parts.length ? parts.join(' ') : 'ε';
    const k = lhs + '\u2192' + newRhs;
    if (!cleanedKeys.has(k)) { cleanedKeys.add(k); cleaned.push({lhs, rhs: newRhs}); }
  }

  const usedNTs = [...new Set(cleaned.map(r => r.lhs))];
  const nameMap = { [startSym]: 'S' };
  const letters = 'ABCDEFGHIJKLMNOPQRTUVWXY';
  let li = 0;
  for (const nt of usedNTs) {
    if (nt === startSym) continue;
    nameMap[nt] = letters[li % letters.length] + (li >= letters.length ? String(Math.floor(li/letters.length)) : '');
    li++;
  }
  const renameStr = str => str.replace(/Apq_\S+/g, m => nameMap[m] || m);
  const renamed = cleaned.map(({lhs, rhs}) => ({ lhs: nameMap[lhs]||lhs, rhs: renameStr(rhs) }));

  const seen2 = new Set();
  const final = renamed.map(({lhs, rhs}) => {
    if (rhs === 'ε') return {lhs, rhs};
    const parts = rhs.split(/\s+/).filter(Boolean);
    if (parts.length > 1 && parts.every(p => /^[a-z0-9]$|^[A-Z]\d*$/.test(p))) return {lhs, rhs: parts.join('')};
    return {lhs, rhs};
  }).filter(({lhs, rhs}) => {
    const k = lhs + '\u2192' + rhs;
    return seen2.has(k) ? false : (seen2.add(k), true);
  });

  const byLHS = {};
  for (const {lhs, rhs} of final) { if (!byLHS[lhs]) byLHS[lhs]=new Set(); byLHS[lhs].add(rhs); }
  const canonical = nt => [...byLHS[nt]||[]].sort().join('|');
  const groups = {};
  for (const nt of Object.keys(byLHS)) {
    const c = canonical(nt);
    if (!groups[c]) groups[c] = [];
    groups[c].push(nt);
  }
  const mergeMap = {};
  for (const group of Object.values(groups)) {
    const pref = group.includes('S') ? 'S' : group[0];
    for (const nt of group) if (nt !== pref) mergeMap[nt] = pref;
  }
  const mergeStr = str => Object.keys(mergeMap).reduce((s,k) => s.replaceAll(k, mergeMap[k]), str);
  const merged = [];
  const seen3 = new Set();
  for (const {lhs, rhs} of final) {
    if (mergeMap[lhs]) continue;
    const newRhs = mergeStr(rhs);
    const k = lhs + '\u2192' + newRhs;
    if (!seen3.has(k)) { seen3.add(k); merged.push({lhs, rhs: newRhs}); }
  }

  const nts = [...new Set(merged.map(r => r.lhs))];
  const ts  = [...new Set(merged.flatMap(r => [...r.rhs].filter(x => x && x !== 'ε' && /^[a-z0-9]$/.test(x))))];
  return { startSymbol: 'S', nonterminals: nts, terminals: ts, rules: merged };
}

/* ═══════════════════════════════════════════════════════════════════
   GNF → PDA CONVERSION (3-STATE)
   ═══════════════════════════════════════════════════════════════════ */
function gnfCfgToPDA(cfg) {
  const BOTTOM = 'Z0';
  const Q0 = 'q0'; // Initial state
  const Q1 = 'q1'; // Loop state
  const QF = 'qf'; // Final state
  const transitions = [], steps = [];

  steps.push({
    tag: 'init',
    title: 'Step 1 — 3-State GNF PDA Construction',
    desc: `We use a standard 3-state model for GNF: q0 (initial), q1 (derivation/loop), and qf (accept).`,
    code: `States : {${Q0}, ${Q1}, ${QF}}\nStart  : ${Q0}\nAccept : {${QF}}\nStack bottom: ${BOTTOM}`,
  });

  transitions.push({
    state: Q0, input: 'ε', stackTop: BOTTOM,
    nextState: Q1, stackPush: `${cfg.startSymbol} ${BOTTOM}`,
    displayPush: `${cfg.startSymbol} ${BOTTOM}`
  });
  steps.push({
    tag: 'init',
    title: `Step 2 — Push Start Symbol`,
    desc: `On an ε-transition, move to the loop state '${Q1}' and push the start symbol '${cfg.startSymbol}' above the bottom marker.`,
    code: `δ(${Q0}, ε, ${BOTTOM}) = (${Q1}, ${cfg.startSymbol} ${BOTTOM})`,
  });

  steps.push({
    tag: 'rule',
    title: `Step 3 — Main Transition Rules (${cfg.rules.length} productions)`,
    desc: `For each GNF rule A → a A₁A₂…Aₖ: read terminal 'a', pop A, and push A₁ A₂ … Aₖ. This simultaneously consumes input AND expands the stack in the loop state '${Q1}'.`,
    code: `Pattern: δ(${Q1}, a, A) = (${Q1}, A₁ A₂ … Aₖ)`,
  });

  for (const { lhs, rhs } of cfg.rules) {
    if (rhs === 'ε') {
      transitions.push({ state: Q1, input: 'ε', stackTop: lhs, nextState: Q1, stackPush: 'ε', displayPush: 'ε' });
      steps.push({
        tag: 'rule',
        title: `  Rule: ${lhs} → ε`,
        desc: `ε-production: pop '${lhs}' from stack without reading any input.`,
        code: `δ(${Q1}, ε, ${lhs}) = (${Q1}, ε)`,
      });
      continue;
    }
    // Use NT-aware tokenizer so multi-char NTs like Pta, S0 are parsed correctly
    const ntSet = new Set(cfg.nonterminals);
    const allToks = tokenizeRHS_simple(rhs, ntSet);
    const terminal = allToks[0]; // first token must be a terminal (guaranteed by GNF)
    const nts = allToks.slice(1).filter(t => isNonterminal(t));
    const pushStr = nts.length ? nts.join(' ') : 'ε';
    transitions.push({
      state: Q1, input: terminal, stackTop: lhs,
      nextState: Q1, stackPush: pushStr, displayPush: pushStr
    });
    steps.push({
      tag: 'rule',
      title: `  Rule: ${lhs} → ${rhs}`,
      desc: nts.length
        ? `Read '${terminal}', pop '${lhs}', push [${nts.join(', ')}].`
        : `Read '${terminal}', pop '${lhs}', push nothing (ε). Terminal-only rule.`,
      code: `δ(${Q1}, ${terminal}, ${lhs}) = (${Q1}, ${pushStr})`,
    });
  }

  transitions.push({
    state: Q1, input: 'ε', stackTop: BOTTOM,
    nextState: QF, stackPush: BOTTOM,
    displayPush: BOTTOM
  });
  steps.push({
    tag: 'final',
    title: 'Step 4 — Accept Transition',
    desc: `When the input is fully consumed and only the bottom marker Z0 remains, transition via ε to the final state '${QF}'.`,
    code: `δ(${Q1}, ε, ${BOTTOM}) = (${QF}, ${BOTTOM})`,
  });

  const ruleLines = cfg.rules.map(r => `  ${r.lhs} → ${r.rhs}`).join('\n');
  steps.push({
    tag: 'result',
    title: '✓ GNF Conversion Complete',
    desc: `Grammar with ${cfg.rules.length} GNF production(s) → 3-state PDA with ${transitions.length} transition(s).`,
    code: `Grammar:\n${ruleLines}\n\nPDA summary:\n  States: {${Q0}, ${Q1}, ${QF}}\n  Σ: {${cfg.terminals.join(', ')}}\n  Γ: {${[BOTTOM,...cfg.nonterminals,...cfg.terminals].join(', ')}}\n  Accept: {${QF}}`,
  });

  return {
    pda: {
      states: [Q0, Q1, QF],
      sigma: cfg.terminals,
      gamma: [...new Set([BOTTOM, ...cfg.nonterminals, ...cfg.terminals])],
      transitions,
      startState: Q0,
      stackStart: BOTTOM,
      acceptStates: [QF],
      gnf: true
    },
    steps
  };
}

function formatGNFPDAText(cfg, pda) {
  return [
    `GNF Grammar Start: ${cfg.startSymbol}`,
    ``,
    `PDA (3-State Form):`,
    `States:       {${pda.states.join(', ')}}`,
    `Σ (Input):    {${pda.sigma.join(', ')}}`,
    `Γ (Stack):    {${pda.gamma.join(', ')}}`,
    `Start:        ${pda.startState}`,
    `Stack Start:  ${pda.stackStart}`,
    `Accept:       {${pda.acceptStates.join(', ')}}`,
    ``,
    `Transition function δ:`,
    ...pda.transitions.map(t => `  δ(${t.state}, ${t.input}, ${t.stackTop}) = (${t.nextState}, ${t.displayPush ?? t.stackPush})`),
  ].join('\n');
}

/* 3-State GNF String Simulation */
function simulateGNFStringOnPDA(cfg, input) {
  const bottom = 'Z0';
  const initialStack = [bottom];
  const maxNodes = 2500;

  const startPath = [
    {
      state: 'q0',
      action: `Initialise stack.`,
      remainingInput: input || 'ε',
      stack: initialStack,
      note: `PDA starts in q0 with stack [Z0].`
    },
    {
      state: 'q1',
      action: `ε-move: push ${cfg.startSymbol}.`,
      remainingInput: input || 'ε',
      stack: [cfg.startSymbol, bottom],
      note: `Move to loop state q1, push start symbol '${cfg.startSymbol}'.`
    }
  ];

  const queue = [{ inputIndex: 0, stack: [cfg.startSymbol, bottom], path: startPath }];
  const visited = new Set();
  let processed = 0;
  let bestReject = queue[0];

  const ruleMap = new Map();
  const ntSet = new Set(cfg.nonterminals);
  for (const { lhs, rhs } of cfg.rules) {
    if (!ruleMap.has(lhs)) ruleMap.set(lhs, []);
    if (rhs === 'ε') {
      ruleMap.get(lhs).push({ terminal: 'ε', nts: [] });
    } else {
      const allToks = tokenizeRHS_simple(rhs, ntSet);
      const terminal = allToks[0];
      const nts = allToks.slice(1).filter(t => isNonterminal(t));
      ruleMap.get(lhs).push({ terminal, nts });
    }
  }

  while (queue.length && processed < maxNodes) {
    const node = queue.shift();
    processed++;

    const key = `${node.inputIndex}|${node.stack.join(' ')}`;
    if (visited.has(key)) continue;
    visited.add(key);

    if (node.inputIndex >= bestReject.inputIndex) bestReject = node;

    if (node.inputIndex === input.length && node.stack.length === 1 && node.stack[0] === bottom) {
      return { accepted: true, steps: node.path.concat({
        state: 'qf', action: 'ε-move: accept.', remainingInput: 'ε', stack: [bottom],
        note: 'Input fully consumed and only Z0 remains. Transition to accept state qf.'
      })};
    }

    if (node.stack.length === 0) continue;
    const top = node.stack[0];
    const rest = node.stack.slice(1);

    if (top === bottom) continue; 

    const rules = ruleMap.get(top) || [];
    for (const { terminal, nts } of rules) {
      if (terminal === 'ε') {
        const newStack = [...rest];
        queue.push({
          inputIndex: node.inputIndex,
          stack: newStack,
          path: node.path.concat({
            state: 'q1', action: `Apply ${top} → ε.`, remainingInput: input.slice(node.inputIndex) || 'ε', stack: newStack, note: `Popped '${top}' via ε-production.`
          })
        });
      } else if (node.inputIndex < input.length && input[node.inputIndex] === terminal) {
        const newStack = [...nts, ...rest];
        queue.push({
          inputIndex: node.inputIndex + 1,
          stack: newStack,
          path: node.path.concat({
            state: 'q1', action: `Apply ${top} → ${terminal}${nts.join('')}.`, remainingInput: input.slice(node.inputIndex + 1) || 'ε', stack: newStack,
            note: `Read '${terminal}' from input, replaced '${top}' with [${nts.join(' ') || 'nothing'}] on stack.`
          })
        });
      }
    }
  }

  return {
    accepted: false,
    steps: bestReject.path.concat({
      state: 'q1', action: 'No valid move — rejected.', remainingInput: input.slice(bestReject.inputIndex) || 'ε', stack: bestReject.stack,
      note: 'No applicable GNF rule matches the current stack top and next input symbol.'
    })
  };
}

/* ═══════════════════════════════════════════════════════════════════
   GRAMMAR VALIDATION (RICH)
   ═══════════════════════════════════════════════════════════════════ */
function validateGrammarRich(cfg) {
  const errors = [];

  // Check each rule deeply
  for (const { lhs, rhs } of cfg.rules) {
    if (rhs === 'ε') continue;

    // Detect terminal at the end that is NOT followed by nonterminals — fine for non-GNF
    // But flag completely invalid characters
    for (const ch of rhs) {
      if (!/[a-zA-Z0-9'εε\s]/.test(ch)) {
        errors.push(`Rule "${lhs} → ${rhs}": invalid character '${ch}'. Use lowercase letters for terminals, uppercase for nonterminals.`);
      }
    }

    // Detect lowercase nonterminal-looking patterns: lowercase letter followed by uppercase (terminal then NT) is fine for non-GNF
    // Flag: rule starts with uppercase (non-terminal on RHS start without terminal) AND has lowercase in middle
    // We just flag clearly wrong things
    const tokens = tokenizeRHS(rhs, cfg.nonterminals);
    for (const tok of tokens) {
      if (tok.length > 1 && /^[a-z]/.test(tok)) {
        errors.push(`Rule "${lhs} → ${rhs}": "${tok}" looks like a multi-character terminal — use single characters or define it as a nonterminal (uppercase).`);
      }
    }
  }

  // Check for undefined nonterminals on RHS
  const ntSet = new Set(cfg.nonterminals);
  for (const { lhs, rhs } of cfg.rules) {
    if (rhs === 'ε') continue;
    const tokens = tokenizeRHS(rhs, cfg.nonterminals);
    for (const tok of tokens) {
      if (/^[A-Z]/.test(tok) && !ntSet.has(tok)) {
        errors.push(`Rule "${lhs} → ${rhs}": nonterminal '${tok}' used but never defined on a left-hand side.`);
      }
    }
  }

  // Check reachability from start symbol
  const reachable = new Set([cfg.startSymbol]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const { lhs, rhs } of cfg.rules) {
      if (!reachable.has(lhs)) continue;
      if (rhs === 'ε') continue;
      const tokens = tokenizeRHS(rhs, cfg.nonterminals);
      for (const tok of tokens) {
        if (/^[A-Z]/.test(tok) && !reachable.has(tok)) { reachable.add(tok); changed = true; }
      }
    }
  }
  for (const nt of cfg.nonterminals) {
    if (!reachable.has(nt)) {
      errors.push(`Nonterminal '${nt}' is defined but unreachable from start symbol '${cfg.startSymbol}'.`);
    }
  }

  // Check productivity — nonterminals that can never derive a terminal string
  const productive = new Set();
  changed = true;
  while (changed) {
    changed = false;
    for (const { lhs, rhs } of cfg.rules) {
      if (productive.has(lhs)) continue;
      if (rhs === 'ε') { productive.add(lhs); changed = true; continue; }
      const tokens = tokenizeRHS(rhs, cfg.nonterminals);
      if (tokens.every(t => /^[a-z0-9]$/.test(t) || productive.has(t))) {
        productive.add(lhs); changed = true;
      }
    }
  }
  for (const nt of cfg.nonterminals) {
    if (reachable.has(nt) && !productive.has(nt)) {
      errors.push(`Nonterminal '${nt}' can never derive a terminal string (no productive rule).`);
    }
  }

  return errors;
}

function showGrammarErrors(errors) {
  const box = $('grammar-errors');
  box.innerHTML = errors.map(e => `<div class="grammar-error-item">⚠ ${esc(e)}</div>`).join('');
  box.classList.remove('hidden');
}

function clearGrammarErrors() {
  const box = $('grammar-errors');
  if (box) { box.innerHTML = ''; box.classList.add('hidden'); }
}

/* ═══════════════════════════════════════════════════════════════════
   CFG → GNF CONVERSION  (correct standard algorithm)
   ═══════════════════════════════════════════════════════════════════

   Rules of thumb for the standard GNF algorithm:
   ─────────────────────────────────────────────────────────────────
   • S0 (new start) is introduced ONLY when S is nullable (has ε),
     so S0 → S | ε. Never needed just because S appears on an RHS.
   • Terminal proxies are introduced ONLY for terminals that appear
     in a position other than the first position of a length-≥2 RHS
     (i.e. a terminal is "buried" inside the body). A rule that
     already starts with a terminal never needs its first symbol proxied.
   • Left-recursion elimination uses the standard Hopcroft-Ullman
     ordered-substitution technique.
   • Final GNF substitution propagates only to rules whose first
     symbol is still a nonterminal.
   ═══════════════════════════════════════════════════════════════════ */

/* ── SHARED UTILITIES ── */

/**
 * Tokenize an RHS string into an array of symbols, correctly
 * recognising multi-char nonterminals (S0, Ptb, A', …).
 * Pass the current NT set for longest-match greedy parsing.
 */
function tokenizeRHS_simple(rhs, knownNTs) {
  if (!rhs || rhs === 'ε') return [];
  const tokens = [];
  const ntArr = knownNTs ? [...knownNTs].sort((a, b) => b.length - a.length) : [];
  let i = 0;
  while (i < rhs.length) {
    if (rhs[i] === ' ') { i++; continue; }
    if (rhs[i] === 'ε') { i++; continue; }
    // Longest-match against known NTs first
    let matched = false;
    for (const nt of ntArr) {
      if (rhs.startsWith(nt, i)) {
        tokens.push(nt); i += nt.length; matched = true; break;
      }
    }
    if (matched) continue;
    // Fall back: uppercase run = nonterminal
    if (/[A-Z]/.test(rhs[i])) {
      let nt = rhs[i++];
      while (i < rhs.length && /[A-Z0-9']/.test(rhs[i])) nt += rhs[i++];
      tokens.push(nt);
    } else if (/[a-z0-9]/.test(rhs[i])) {
      tokens.push(rhs[i++]);
    } else {
      i++;
    }
  }
  return tokens;
}

function isTerminal(sym)    { return typeof sym === 'string' && /^[a-z0-9]$/.test(sym); }
function isNonterminal(sym) { return typeof sym === 'string' && /^[A-Z]/.test(sym); }

function dedupRules(rules) {
  const seen = new Set();
  return rules.filter(({ lhs, rhs }) => {
    const k = lhs + '\u2192' + rhs;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

function rulesToText(rules) { return rules.map(r => `${r.lhs} → ${r.rhs}`); }
function currentNTSet(rules) { return new Set(rules.map(r => r.lhs)); }
function tokensToRhs(toks)   { return toks.length === 0 ? 'ε' : toks.join(''); }

/* ── NULLABLE COMPUTATION ── */
function computeNullable(rules) {
  const nullable = new Set();
  const ntSet = currentNTSet(rules);
  let changed = true;
  while (changed) {
    changed = false;
    for (const { lhs, rhs } of rules) {
      if (nullable.has(lhs)) continue;
      if (rhs === 'ε') { nullable.add(lhs); changed = true; continue; }
      const toks = tokenizeRHS_simple(rhs, ntSet);
      if (toks.length > 0 && toks.every(t => nullable.has(t))) {
        nullable.add(lhs); changed = true;
      }
    }
  }
  return nullable;
}

/* ── ε-ELIMINATION ──
   Removes all ε-productions except possibly startSymbol → ε.
   For every rule A → α containing nullable symbols, adds all
   combinations with those symbols optionally omitted.
*/
function eliminateEpsilon(rules, startSymbol, nullable) {
  const ntSet = currentNTSet(rules);
  const result = [];
  for (const { lhs, rhs } of rules) {
    if (rhs === 'ε') continue; // we'll re-add start's ε below if needed
    const toks = tokenizeRHS_simple(rhs, ntSet);
    const nullPos = toks.map((t, i) => nullable.has(t) ? i : -1).filter(i => i >= 0);
    const combos = 1 << nullPos.length;
    for (let mask = 0; mask < combos; mask++) {
      const toRemove = new Set(nullPos.filter((_, bit) => (mask >> bit) & 1));
      const newToks = toks.filter((_, i) => !toRemove.has(i));
      if (newToks.length === 0) continue;
      result.push({ lhs, rhs: tokensToRhs(newToks) });
    }
  }
  if (nullable.has(startSymbol)) result.push({ lhs: startSymbol, rhs: 'ε' });
  return dedupRules(result);
}

/* ── UNIT-PRODUCTION ELIMINATION ──
   Computes the unit-pair closure: (A,B) means A →* B by unit steps.
   Then replaces each unit pair (A,B) with A → α for every non-unit
   rule B → α.
*/
function eliminateUnitProductions(rules) {
  const ntSet = currentNTSet(rules);

  // Collect direct unit pairs
  const unitPairs = new Set(); // stored as "A|B"
  for (const { lhs, rhs } of rules) {
    const toks = tokenizeRHS_simple(rhs, ntSet);
    if (toks.length === 1 && isNonterminal(toks[0])) {
      unitPairs.add(lhs + '|' + toks[0]);
    }
  }
  // Transitive closure
  let changed = true;
  while (changed) {
    changed = false;
    for (const pair of [...unitPairs]) {
      const [A, B] = pair.split('|');
      for (const { lhs, rhs } of rules) {
        if (lhs !== B) continue;
        const toks = tokenizeRHS_simple(rhs, ntSet);
        if (toks.length === 1 && isNonterminal(toks[0])) {
          const newPair = A + '|' + toks[0];
          if (!unitPairs.has(newPair)) { unitPairs.add(newPair); changed = true; }
        }
      }
    }
  }

  const result = [];
  for (const { lhs, rhs } of rules) {
    const toks = tokenizeRHS_simple(rhs, ntSet);
    if (toks.length === 1 && isNonterminal(toks[0])) continue; // skip unit rules
    result.push({ lhs, rhs });
    for (const pair of unitPairs) {
      const [A, B] = pair.split('|');
      if (B === lhs && A !== lhs) result.push({ lhs: A, rhs });
    }
  }
  return dedupRules(result);
}

/* ── TERMINAL PROXY INTRODUCTION ──
   KEY RULE: a terminal t in position > 0 (or any position in a
   length-≥2 body where we need pure NT tails) gets a proxy Pt<T>.
   A rule like  A → a B c  becomes  A → a B Ptc   +  Ptc → c.
   A rule like  A → a  (length 1) stays as-is — it already starts
   with a terminal and has no tail, so it's fine for GNF.

   We do NOT proxy terminals that are the SOLE symbol (length-1 rule).
   We DO proxy terminals at positions ≥ 1 in length-≥2 rules.
   We also proxy terminals at position 0 in rules whose ENTIRE body
   is purely terminals (e.g. A → ab) — those need A → a Ptb.

   Proxy names: Pt + uppercase of terminal.  If that clashes with
   an existing NT, append a numeric suffix.
*/
function introduceTerminalProxies(rules) {
  const ntSet = currentNTSet(rules);
  const proxyMap = {}; // terminal char → proxy NT name

  function freshProxy(t) {
    if (proxyMap[t]) return proxyMap[t];
    let base = 'Pt' + t.toUpperCase();
    let name = base, n = 2;
    while (ntSet.has(name)) { name = base + n++; }
    proxyMap[t] = name;
    ntSet.add(name);
    return name;
  }

  const newRules = [];
  for (const { lhs, rhs } of rules) {
    if (rhs === 'ε') { newRules.push({ lhs, rhs }); continue; }
    const toks = tokenizeRHS_simple(rhs, ntSet);
    if (toks.length <= 1) { newRules.push({ lhs, rhs }); continue; }
    // Length ≥ 2: replace terminals at position ≥ 1 with proxies.
    // Position 0 terminal is kept as-is (it's the GNF head terminal).
    // But if position 0 is a terminal and any later position is also
    // a terminal, those later ones need proxies.
    const replaced = toks.map((tok, idx) => {
      if (isTerminal(tok) && idx > 0) return freshProxy(tok);
      return tok;
    });
    newRules.push({ lhs, rhs: replaced.join('') });
  }
  for (const [t, nt] of Object.entries(proxyMap)) {
    newRules.push({ lhs: nt, rhs: t });
  }
  return { rules: dedupRules(newRules), proxyMap };
}

/* ── LEFT-RECURSION ELIMINATION (Hopcroft-Ullman) ──
   Processes NTs in the given order A1, A2, …, An.
   For each Ai:
     1. Substitute every rule  Ai → Aj α  (j < i)  by replacing Aj
        with all of Aj's current productions.
     2. Eliminate immediate left recursion for Ai:
        Direct recursion  Ai → Ai α  is replaced by
          Ai  → β | β Ai'    (for each non-recursive β)
          Ai' → α | α Ai'   (for each recursive α suffix)
*/
function eliminateLeftRecursion(rules, orderedNTs) {
  let R = rules.map(r => ({ ...r }));

  for (let i = 0; i < orderedNTs.length; i++) {
    const Ai = orderedNTs[i];

    // ── Phase 1: substitute earlier NTs ──
    for (let j = 0; j < i; j++) {
      const Aj = orderedNTs[j];
      const ntSet = currentNTSet(R);
      const newR = [];
      for (const { lhs, rhs } of R) {
        if (lhs !== Ai) { newR.push({ lhs, rhs }); continue; }
        const toks = tokenizeRHS_simple(rhs, ntSet);
        if (!toks.length || toks[0] !== Aj) { newR.push({ lhs, rhs }); continue; }
        const rest = toks.slice(1);
        for (const { rhs: ajRhs } of R.filter(r => r.lhs === Aj)) {
          const ajToks = tokenizeRHS_simple(ajRhs, ntSet);
          newR.push({ lhs: Ai, rhs: tokensToRhs([...ajToks, ...rest]) });
        }
      }
      R = dedupRules(newR);
    }

    // ── Phase 2: remove immediate left recursion for Ai ──
    const ntSetNow = currentNTSet(R);
    const aiRules  = R.filter(r => r.lhs === Ai);
    const recur    = aiRules.filter(r => {
      const t = tokenizeRHS_simple(r.rhs, ntSetNow);
      return t.length > 0 && t[0] === Ai;
    });
    const nonRec   = aiRules.filter(r => {
      const t = tokenizeRHS_simple(r.rhs, ntSetNow);
      return !t.length || t[0] !== Ai;
    });

    if (recur.length === 0) continue; // no left recursion here

    // fresh name for Ai'
    let Ai1 = Ai + "'";
    while (ntSetNow.has(Ai1)) Ai1 += "'";

    const newR2 = R.filter(r => r.lhs !== Ai);
    for (const { rhs: beta } of nonRec) {
      const bToks = tokenizeRHS_simple(beta, ntSetNow);
      newR2.push({ lhs: Ai,  rhs: tokensToRhs(bToks) });
      newR2.push({ lhs: Ai,  rhs: tokensToRhs([...bToks, Ai1]) });
    }
    for (const { rhs } of recur) {
      const toks = tokenizeRHS_simple(rhs, ntSetNow).slice(1); // drop leading Ai
      if (!toks.length) continue;
      newR2.push({ lhs: Ai1, rhs: tokensToRhs(toks) });
      newR2.push({ lhs: Ai1, rhs: tokensToRhs([...toks, Ai1]) });
    }
    R = dedupRules(newR2);
  }
  return R;
}

/* ── GNF SUBSTITUTION ──
   For every rule  A → B α  where B is a nonterminal,
   replace with  A → β α  for every production  B → β.
   Repeat until all rules start with a terminal (or ε for start).
   Hard-caps at 2000 rules to prevent combinatorial explosion.
*/
function applyGNFSubstitution(rules) {
  const RULE_LIMIT = 2000;
  let R = rules.map(r => ({ ...r }));

  for (let iter = 0; iter < 80; iter++) {
    const ntSet = currentNTSet(R);
    // Build production index
    const idx = {};
    for (const { lhs, rhs } of R) {
      if (!idx[lhs]) idx[lhs] = [];
      idx[lhs].push(rhs);
    }

    let anyChanged = false;
    const newR = [];
    const seen = new Set();

    function push(lhs, rhs) {
      const k = lhs + '\u2192' + rhs;
      if (!seen.has(k)) { seen.add(k); newR.push({ lhs, rhs }); }
    }

    for (const { lhs, rhs } of R) {
      if (rhs === 'ε') { push(lhs, 'ε'); continue; }
      const toks = tokenizeRHS_simple(rhs, ntSet);
      if (!toks.length) continue;
      const first = toks[0];

      if (isTerminal(first)) {
        push(lhs, rhs); // already GNF-valid
      } else if (isNonterminal(first)) {
        const prods = idx[first];
        if (!prods || prods.length === 0) { push(lhs, rhs); continue; }
        const rest = toks.slice(1);
        for (const fp of prods) {
          if (fp === 'ε') {
            push(lhs, rest.length ? tokensToRhs(rest) : 'ε');
          } else {
            const fpToks = tokenizeRHS_simple(fp, ntSet);
            push(lhs, tokensToRhs([...fpToks, ...rest]));
          }
        }
        anyChanged = true;
      }
    }

    R = newR;
    if (R.length > RULE_LIMIT) {
      // Emergency trim: keep only rules that already start with a terminal
      const ntSet2 = currentNTSet(R);
      R = R.filter(r => r.rhs === 'ε' || isTerminal((tokenizeRHS_simple(r.rhs, ntSet2)[0] || '')));
      break;
    }
    if (!anyChanged) break;
  }
  return dedupRules(R);
}

/* ── GNF CHECK ── */
function isGNF_check(rules, startSymbol) {
  const ntSet = currentNTSet(rules);
  for (const { lhs, rhs } of rules) {
    if (rhs === 'ε') {
      if (lhs !== startSymbol) return false;
      continue;
    }
    const toks = tokenizeRHS_simple(rhs, ntSet);
    if (!toks.length || !isTerminal(toks[0])) return false;
    for (let i = 1; i < toks.length; i++) {
      if (!isNonterminal(toks[i])) return false;
    }
  }
  return true;
}

/* ── getOrderedNTs ── */
function getOrderedNTs(rules, startSymbol) {
  const ntSet = currentNTSet(rules);
  const order = [], visited = new Set();
  function visit(nt) {
    if (visited.has(nt)) return;
    visited.add(nt); order.push(nt);
    for (const { lhs, rhs } of rules) {
      if (lhs !== nt || rhs === 'ε') continue;
      for (const tok of tokenizeRHS_simple(rhs, ntSet))
        if (isNonterminal(tok) && !visited.has(tok)) visit(tok);
    }
  }
  visit(startSymbol);
  for (const nt of ntSet) visit(nt);
  return order;
}

/* ── MAIN cfgToGNF ──
   Correct order of steps:
   1.  (Conditionally) introduce new start S0 only if S is nullable
       — this is so S0 → S | ε handles the ε case cleanly.
   2.  Eliminate ε-productions.
   3.  Eliminate unit productions.
   4.  Introduce terminal proxies for "buried" terminals
       (positions ≥ 1 in length-≥2 bodies).
   5.  Eliminate left recursion (Hopcroft-Ullman).
   6.  GNF substitution pass.
*/
function cfgToGNF(cfg) {
  const steps = [];
  let rules = cfg.rules.map(r => ({ lhs: r.lhs, rhs: r.rhs }));
  const originalStart = cfg.startSymbol;

  steps.push({
    phase: 'input',
    title: 'Input Grammar',
    desc: `${rules.length} rule(s). Checking for Greibach Normal Form...`,
    rules: rulesToText(rules)
  });

  // Fast path — already GNF
  if (isGNF_check(rules, originalStart)) {
    steps.push({ phase: 'gnf', title: '✓ Already in GNF', desc: 'Every rule starts with a terminal followed by zero or more nonterminals.', rules: [] });
    return { rules, gnfSteps: steps, alreadyGNF: true, startSymbol: originalStart };
  }

  let workStart = originalStart; // tracks the current "effective start symbol"

  /* ── Step 1: ε-elimination  (+ optional S0 introduction) ── */
  const nullable = computeNullable(rules);
  if (nullable.size > 0) {
    // Only introduce S0 when the START symbol itself is nullable
    // so we can keep S0 → ε as the sole ε-production.
    if (nullable.has(workStart)) {
      let S0 = workStart + '0';
      while (rules.some(r => r.lhs === S0)) S0 += '0';
      rules = [{ lhs: S0, rhs: workStart }, { lhs: S0, rhs: 'ε' }, ...rules];
      steps.push({
        phase: 'step',
        title: 'Step 1a — Introduce New Start Symbol (nullable start)',
        desc: `Start symbol '${workStart}' can derive ε. Introduced '${S0}' so that ε is handled cleanly.`,
        rules: rulesToText(rules)
      });
      workStart = S0;
    }
    // Now eliminate all ε-productions (keeping workStart → ε if it was nullable)
    rules = eliminateEpsilon(rules, workStart, computeNullable(rules));
    steps.push({
      phase: 'step',
      title: 'Step 1b — Eliminate ε-Productions',
      desc: `Nullable: {${[...nullable].join(', ')}}. Removed ε-rules; kept ${workStart} → ε only if start was nullable.`,
      rules: rulesToText(rules)
    });
  }

  /* ── Step 2: Unit-production elimination ── */
  const before2 = rules.length;
  rules = eliminateUnitProductions(rules);
  if (rules.length !== before2) {
    steps.push({
      phase: 'step',
      title: 'Step 2 — Eliminate Unit Productions (A → B)',
      desc: `Removed all single-nonterminal rules. ${before2} → ${rules.length} rules.`,
      rules: rulesToText(rules)
    });
  }

  /* ── Step 3: Introduce terminal proxies for buried terminals ── */
  const { rules: proxied, proxyMap } = introduceTerminalProxies(rules);
  rules = proxied;
  if (Object.keys(proxyMap).length > 0) {
    const plist = Object.entries(proxyMap).map(([t, nt]) => `${nt} → ${t}`).join(', ');
    steps.push({
      phase: 'step',
      title: 'Step 3 — Replace Buried Terminals with Proxy Nonterminals',
      desc: `Terminals at non-first positions in length-≥2 rules replaced with proxies: ${plist}`,
      rules: rulesToText(rules)
    });
  }

  /* ── Step 4: Eliminate left recursion ── */
  const orderedNTs = getOrderedNTs(rules, workStart);
  const hasLeftRec = rules.some(r => {
    const toks = tokenizeRHS_simple(r.rhs, currentNTSet(rules));
    return toks.length > 0 && toks[0] === r.lhs;
  });
  rules = eliminateLeftRecursion(rules, orderedNTs);
  if (hasLeftRec) {
    steps.push({
      phase: 'step',
      title: 'Step 4 — Eliminate Left Recursion',
      desc: 'Applied Hopcroft-Ullman substitution to remove direct and indirect left recursion.',
      rules: rulesToText(rules)
    });
  }

  /* ── Step 5: GNF substitution ── */
  rules = applyGNFSubstitution(rules);
  rules = dedupRules(rules);
  steps.push({
    phase: 'step',
    title: 'Step 5 — GNF Substitution',
    desc: 'Substituted leading nonterminals until every rule starts with a terminal.',
    rules: rulesToText(rules)
  });

  steps.push({
    phase: 'gnf',
    title: '✓ GNF Conversion Complete',
    desc: `${rules.length} rules in Greibach Normal Form. Every rule starts with a terminal.`,
    rules: rulesToText(rules)
  });

  return { rules, gnfSteps: steps, alreadyGNF: false, startSymbol: workStart };
}

/* ═══════════════════════════════════════════════════════════════════
   UNIFIED CFG → PDA ENTRY POINT
   ═══════════════════════════════════════════════════════════════════ */
function runUnifiedCFGtoPDA() {
  clearGrammarErrors();
  const grammar = $('cfg-input').value.trim();
  const start   = $('cfg-start').value.trim() || 'S';

  if (!grammar) {
    showGrammarErrors(['Please enter a grammar. Example: S → aSb | ε']);
    toast('Please enter a grammar.', 'err');
    return;
  }

  const cfg = parseCFG(grammar, start);

  // Collect parse errors
  if (cfg.errors.length) {
    showGrammarErrors(cfg.errors);
    toast(cfg.errors[0], 'err');
    return;
  }

  // Deep semantic validation
  const semanticErrors = validateGrammarRich(cfg);
  if (semanticErrors.length) {
    showGrammarErrors(semanticErrors);
    toast(semanticErrors[0], 'err');
    return;
  }

  // Convert to GNF (or detect it's already GNF)
  let gnfResult;
  try {
    gnfResult = cfgToGNF(cfg);
  } catch(e) {
    showGrammarErrors([`GNF conversion error: ${e.message}`]);
    toast('GNF conversion failed.', 'err');
    return;
  }

  const gnfStartSymbol = gnfResult.startSymbol || start;
  const gnfNTSet = new Set(gnfResult.rules.map(r => r.lhs));
  const gnfCfg = {
    startSymbol: gnfStartSymbol,
    nonterminals: [...gnfNTSet],
    terminals: [...new Set(gnfResult.rules.flatMap(r => {
      if (r.rhs === 'ε') return [];
      return tokenizeRHS_simple(r.rhs, gnfNTSet).filter(t => isTerminal(t));
    }))],
    rules: gnfResult.rules,
  };

  // Validate GNF result
  const gnfErrors = [];
  for (const { lhs, rhs } of gnfCfg.rules) {
    if (rhs === 'ε') {
      if (lhs !== gnfCfg.startSymbol) gnfErrors.push(`GNF error after conversion: ε-production in '${lhs}' (only allowed for start symbol).`);
      continue;
    }
    const firstTok = tokenizeRHS_simple(rhs, gnfNTSet)[0];
    if (!firstTok || !isTerminal(firstTok)) gnfErrors.push(`GNF error after conversion: rule "${lhs} → ${rhs}" does not start with a terminal.`);
  }
  if (gnfErrors.length) {
    showGrammarErrors(gnfErrors);
    toast('GNF conversion produced invalid result.', 'err');
    return;
  }

  const { pda, steps: gnfPDASteps } = gnfCfgToPDA(gnfCfg);

  // Combine steps: GNF-conversion steps + PDA-build steps
  const convSteps = gnfResult.gnfSteps.map(s => ({
    tag: s.phase === 'gnf' ? 'result' : s.phase === 'input' ? 'init' : 'rule',
    title: s.title,
    desc: s.desc,
    code: s.rules && s.rules.length ? s.rules.join('\n') : ''
  }));
  const allSteps = [...convSteps, ...gnfPDASteps];

  renderResult_UnifiedCFGtoPDA(cfg, gnfCfg, pda, allSteps, gnfResult);
}

/* ═══════════════════════════════════════════════════════════════════
   DPDA vs NPDA ANALYSIS
   ═══════════════════════════════════════════════════════════════════

   A PDA M is DETERMINISTIC iff for every (state, stackTop):
     1. There is at most one transition for each specific input symbol.
     2. If any ε-transition exists on (state, stackTop), then NO
        transition on any real input symbol exists on (state, stackTop).
        (i.e. no "ε vs terminal" conflict)
     3. No two transitions share the exact same (state, input, stackTop).
        (no duplicate key)

   Returns { isDPDA, conflicts[] }
   Each conflict: { type, state, input, stackTop, transitions[] }
═══════════════════════════════════════════════════════════════════ */
function analyzePDA(pda) {
  const conflicts = [];

  // Group transitions by (state, input, stackTop)
  const byKey = {};
  for (const t of pda.transitions) {
    const key = `${t.state}||${t.input}||${t.stackTop}`;
    if (!byKey[key]) byKey[key] = [];
    byKey[key].push(t);
  }

  // Rule 1: duplicate (state, input, stackTop) → multiple choices
  for (const [key, ts] of Object.entries(byKey)) {
    if (ts.length > 1) {
      const [state, input, stackTop] = key.split('||');
      conflicts.push({
        type: 'duplicate',
        state, input, stackTop,
        transitions: ts,
        reason: `δ(${state}, ${input}, ${stackTop}) has ${ts.length} choices → nondeterministic`
      });
    }
  }

  // Rule 2: for the same (state, stackTop), if ε-transition exists
  // alongside any real-input transition → conflict
  // Group by (state, stackTop)
  const byStateStack = {};
  for (const t of pda.transitions) {
    const key = `${t.state}||${t.stackTop}`;
    if (!byStateStack[key]) byStateStack[key] = [];
    byStateStack[key].push(t);
  }

  for (const [key, ts] of Object.entries(byStateStack)) {
    const [state, stackTop] = key.split('||');
    const hasEps      = ts.some(t => t.input === 'ε');
    const hasNonEps   = ts.some(t => t.input !== 'ε');
    if (hasEps && hasNonEps) {
      // Only report if not already caught by rule 1
      const alreadyCaught = conflicts.some(
        c => c.type === 'eps-conflict' && c.state === state && c.stackTop === stackTop
      );
      if (!alreadyCaught) {
        conflicts.push({
          type: 'eps-conflict',
          state, stackTop,
          transitions: ts,
          reason: `State ${state}, stack top ${stackTop}: ε-move coexists with real-input move → nondeterministic`
        });
      }
    }
  }

  return {
    isDPDA: conflicts.length === 0,
    conflicts
  };
}

/* ═══════════════════════════════════════════════════════════════════
   RENDER THE DPDA / NPDA INFO PANEL
   ═══════════════════════════════════════════════════════════════════ */
function renderAutomatonTypeInfo(pda, container) {
  const { isDPDA, conflicts } = analyzePDA(pda);

  const box = document.createElement('div');
  box.className = 'automaton-type-box ' + (isDPDA ? 'type-dpda' : 'type-npda');

  // ── Header row ──
  const header = document.createElement('div');
  header.className = 'atype-header';

  const icon = document.createElement('span');
  icon.className = 'atype-icon';
  icon.textContent = isDPDA ? '🔒' : '🔀';

  const title = document.createElement('span');
  title.className = 'atype-title';
  title.textContent = isDPDA ? 'Deterministic PDA (DPDA)' : 'Nondeterministic PDA (NPDA)';

  const pill = document.createElement('span');
  pill.className = 'atype-pill ' + (isDPDA ? 'pill-dpda' : 'pill-npda');
  pill.textContent = isDPDA ? 'DPDA' : 'NPDA';

  header.appendChild(icon);
  header.appendChild(title);
  header.appendChild(pill);
  box.appendChild(header);

  // ── Explanation ──
  const desc = document.createElement('div');
  desc.className = 'atype-desc';

  if (isDPDA) {
    desc.innerHTML =
      'Every <code>(state, input, stackTop)</code> triple maps to <strong>at most one</strong> ' +
      'transition, and no ε-move coexists with a real-input move on the same ' +
      '<code>(state, stackTop)</code>. This automaton is fully deterministic.';
  } else {
    desc.innerHTML =
      `Found <strong>${conflicts.length} nondeterminism source${conflicts.length > 1 ? 's' : ''}</strong>. ` +
      'At least one <code>(state, input, stackTop)</code> has multiple choices, or an ε-move ' +
      'coexists with a real-input move. A machine must guess the right path — that\'s nondeterminism.';
  }
  box.appendChild(desc);

  // ── Conflict list (NPDA only) ──
  if (!isDPDA && conflicts.length > 0) {
    const MAX_SHOW = 4;
    const shown = conflicts.slice(0, MAX_SHOW);

    const cList = document.createElement('div');
    cList.className = 'atype-conflict-list';

    shown.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'atype-conflict-row';

      const num = document.createElement('span');
      num.className = 'atype-conflict-num';
      num.textContent = i + 1;

      const txt = document.createElement('span');
      txt.className = 'atype-conflict-txt';
      txt.textContent = c.reason;

      row.appendChild(num);
      row.appendChild(txt);
      cList.appendChild(row);
    });

    if (conflicts.length > MAX_SHOW) {
      const more = document.createElement('div');
      more.className = 'atype-conflict-more';
      more.textContent = `… and ${conflicts.length - MAX_SHOW} more conflict(s)`;
      cList.appendChild(more);
    }

    box.appendChild(cList);
  }

  // ── Theory note ──
  const note = document.createElement('div');
  note.className = 'atype-note';
  note.textContent = isDPDA
    ? 'Every DCFL is recognised by some DPDA. DPDAs are strictly less powerful than NPDAs.'
    : 'NPDAs recognise all CFLs. Most CFLs (e.g. palindromes) require an NPDA.';
  box.appendChild(note);

  container.appendChild(box);
}

function renderResult_UnifiedCFGtoPDA(originalCfg, gnfCfg, pda, steps, gnfResult) {
  currentCFG = gnfCfg;
  currentPDA = pda;

  const src = $('viz-source');
  src.innerHTML = '';

  // Show original grammar
  appendLabel('Input: Original Grammar', src);
  renderCFGTable(originalCfg, src);

  // If conversion happened, also show GNF intermediate
  if (!gnfResult.alreadyGNF) {
    const gnfBadge = document.createElement('div');
    gnfBadge.className = 'gnf-mode-badge gnf-converted-badge';
    gnfBadge.innerHTML = '🔄 Converted to Greibach Normal Form';
    src.appendChild(gnfBadge);
    appendLabel('After GNF Conversion', src);
    renderCFGTable(gnfCfg, src);
  } else {
    const gnfBadge = document.createElement('div');
    gnfBadge.className = 'gnf-mode-badge';
    gnfBadge.innerHTML = '✅ Already in GNF — No Conversion Needed';
    src.appendChild(gnfBadge);
  }

  const tgt = $('viz-target');
  tgt.innerHTML = '';
  appendLabel('Output: 3-State PDA (from GNF)', tgt);
  renderAutomatonTypeInfo(pda, tgt);
  renderPDADiagram(pda, tgt);
  renderLegend(tgt);
  appendLabel('Transition Function δ', tgt);
  renderTransitionTable(pda.transitions, tgt);

  currentOutput = formatGNFPDAText(gnfCfg, pda);
  $('output-text').textContent = currentOutput;
  $('output-label').textContent = 'Generated GNF PDA';
  $('output-block').classList.remove('hidden');
  $('viz-string-btn').disabled = false;
  currentSteps = steps;
  setupStepsToggle(steps.length);
  resetSimulationPane();
  showViz();
  applyVizView();

  const msg = gnfResult.alreadyGNF
    ? 'Grammar was already in GNF → PDA built! ✓'
    : 'Converted to GNF → PDA built! ✓';
  toast(msg, 'ok');
}

function runPDAtoCFG() {
  const pda = parsePDA_fromForm();
  if (pda.errors.length) { toast(pda.errors[0], 'err'); return; }
  if (!pda.states.length) { toast('Please define at least one state.', 'err'); return; }
  const { cfg, steps } = pdaToCFG(pda);
  renderResult_PDAtoCFG(pda, cfg, steps);
}

/* ═══════════════════════════════════════════════════════════════════
   RENDER RESULTS
   ═══════════════════════════════════════════════════════════════════ */
function renderResult_CFGtoPDA(cfg, pda, steps) {
  currentCFG = cfg;
  currentPDA = pda;
  const src = $('viz-source');
  src.innerHTML = '';
  appendLabel('Input: Context-Free Grammar', src);
  renderCFGTable(cfg, src);

  const tgt = $('viz-target');
  tgt.innerHTML = '';
  appendLabel('Output: Pushdown Automaton', tgt);
  renderPDADiagram(pda, tgt);
  renderLegend(tgt);
  appendLabel('Transition Function δ', tgt);
  renderTransitionTable(pda.transitions, tgt);

  currentOutput = formatPDAText(pda);
  $('output-text').textContent = currentOutput;
  $('output-label').textContent = 'Generated PDA';
  $('output-block').classList.remove('hidden');
  $('viz-string-btn').disabled = false;
  currentSteps = steps;
  setupStepsToggle(steps.length);
  resetSimulationPane();
  showViz();
  applyVizView();
  toast('Conversion complete! ✓', 'ok');
}

function renderResult_PDAtoCFG(pda, cfg, steps) {
  currentCFG = null;
  currentPDA = null;
  const src = $('viz-source');
  src.innerHTML = '';
  appendLabel('Input: Pushdown Automaton', src);
  renderPDADiagram(pda, src);
  renderLegend(src);
  appendLabel('Transition Function δ', src);
  renderTransitionTable(pda.transitions, src);

  const tgt = $('viz-target');
  tgt.innerHTML = '';
  appendLabel('Output: Context-Free Grammar', tgt);
  renderCFGTable(cfg, tgt);

  currentOutput = formatCFGText(cfg);
  $('output-text').textContent = currentOutput;
  $('output-label').textContent = 'Generated CFG';
  $('output-block').classList.remove('hidden');
  $('viz-string-btn').disabled = true;
  currentSteps = steps;
  setupStepsToggle(steps.length);
  resetSimulationPane();
  showViz();
  applyVizView();
  toast('Conversion complete! ✓', 'ok');
}

/* ═══════════════════════════════════════════════════════════════════
   VIZ HELPERS
   ═══════════════════════════════════════════════════════════════════ */
function showViz() {
  $('viz-placeholder').classList.add('hidden');
  $('viz-content').classList.remove('hidden');
}

function resetResult() {
  currentCFG = null;
  currentPDA = null;
  $('viz-placeholder').classList.remove('hidden');
  $('viz-content').classList.add('hidden');
  $('output-block').classList.add('hidden');
  $('viz-string-btn').disabled = true;
  $('steps-body').classList.add('hidden');
  $('steps-toggle').disabled = true;
  $('steps-toggle').classList.remove('open');
  const countEl = $('steps-count');
  if (countEl) countEl.classList.add('hidden');
  $('steps-list').innerHTML = '';
  stepsOpen = false;
  resetSimulationPane();
}

function applyVizView() {
  const src = $('viz-source');
  const tgt = $('viz-target');
  src.classList.remove('hidden', 'solo');
  tgt.classList.remove('hidden', 'solo');
  src.querySelectorAll('.diagram-hidden').forEach(el => el.classList.remove('diagram-hidden'));
  tgt.querySelectorAll('.diagram-hidden').forEach(el => el.classList.remove('diagram-hidden'));

  if (currentView === 'diagram') {
    const srcHas = !!src.querySelector('.automaton-svg');
    const tgtHas = !!tgt.querySelector('.automaton-svg');
    if (srcHas && !tgtHas) { src.classList.add('solo'); tgt.classList.add('hidden'); }
    else if (tgtHas && !srcHas) { tgt.classList.add('solo'); src.classList.add('hidden'); }
    else {
      src.querySelectorAll('.trans-table-wrap,.cfg-table-wrap').forEach(el => el.classList.add('diagram-hidden'));
      tgt.querySelectorAll('.trans-table-wrap,.cfg-table-wrap').forEach(el => el.classList.add('diagram-hidden'));
    }
  } else if (currentView === 'table') {
    src.querySelectorAll('.automaton-svg,.viz-legend').forEach(el => el.classList.add('diagram-hidden'));
    tgt.querySelectorAll('.automaton-svg,.viz-legend').forEach(el => el.classList.add('diagram-hidden'));
  }
}

function appendLabel(text, container) {
  const lbl = document.createElement('div');
  lbl.className = 'viz-section-label';
  lbl.textContent = text;
  container.appendChild(lbl);
}

/* ═══════════════════════════════════════════════════════════════════
   STEPS TOGGLE
   ═══════════════════════════════════════════════════════════════════ */
function setupStepsToggle(count) {
  const btn     = $('steps-toggle');
  const countEl = $('steps-count');
  btn.disabled  = false;
  if (countEl) { countEl.textContent = count; countEl.classList.remove('hidden'); }
  stepsOpen = false;
  btn.classList.remove('open');
  $('steps-body').classList.add('hidden');
  $('steps-list').innerHTML = '';
}

function toggleSteps() {
  stepsOpen = !stepsOpen;
  $('steps-toggle').classList.toggle('open', stepsOpen);
  $('steps-body').classList.toggle('hidden', !stepsOpen);
  if (stepsOpen && $('steps-list').children.length === 0) renderSteps(currentSteps);
}

function renderSteps(steps) {
  $('steps-ph').style.display = 'none';
  const list = $('steps-list');
  list.innerHTML = '';
  const tagLabels = { init:'Setup', rule:'Rule', trans:'Transition', final:'Final', result:'Result' };

  steps.forEach((step, i) => {
    const item = document.createElement('div');
    item.className = 'step-item' + (step.tag === 'result' ? ' step-result' : '');
    item.style.animationDelay = `${i * 30}ms`;
    const numEl = document.createElement('div');
    numEl.className = 'step-num';
    numEl.textContent = i + 1;
    const body = document.createElement('div');
    body.className = 'step-body';
    if (step.tag) {
      const tag = document.createElement('div');
      tag.className = `step-tag ${step.tag}`;
      tag.textContent = tagLabels[step.tag] || step.tag;
      body.appendChild(tag);
    }
    const title = document.createElement('div');
    title.className = 'step-title';
    title.textContent = step.title;
    body.appendChild(title);
    const desc = document.createElement('div');
    desc.className = 'step-desc';
    desc.textContent = step.desc;
    body.appendChild(desc);
    if (step.code) {
      const code = document.createElement('pre');
      code.className = 'step-code';
      code.textContent = step.code;
      body.appendChild(code);
    }
    item.appendChild(numEl);
    item.appendChild(body);
    list.appendChild(item);
  });
}

/* ═══════════════════════════════════════════════════════════════════
   TABLE RENDERERS
   ═══════════════════════════════════════════════════════════════════ */
function renderCFGTable(cfg, container) {
  const grouped = {};
  for (const { lhs, rhs } of cfg.rules) {
    if (!grouped[lhs]) grouped[lhs] = [];
    grouped[lhs].push(rhs);
  }
  const wrap = document.createElement('div');
  wrap.className = 'cfg-table-wrap';
  const table = document.createElement('table');
  table.className = 'cfg-table';
  table.innerHTML = `<thead><tr><th>Nonterminal</th><th>→</th><th>Productions</th></tr></thead>`;
  const tbody  = document.createElement('tbody');
  const ordered = [cfg.startSymbol, ...Object.keys(grouped).filter(k => k !== cfg.startSymbol)];
  for (const lhs of ordered) {
    if (!grouped[lhs]) continue;
    const tr = document.createElement('tr');
    const prods = grouped[lhs]
      .map(p => p === 'ε' ? `<span class="eps">ε</span>` : esc(p))
      .join(' <span style="color:var(--ink3)">|</span> ');
    tr.innerHTML = `<td><span class="nt">${esc(lhs)}</span></td><td class="arr">→</td><td>${prods}</td>`;
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

function renderTransitionTable(transitions, container) {
  const wrap = document.createElement('div');
  wrap.className = 'trans-table-wrap';
  const table = document.createElement('table');
  table.className = 'trans-table';
  table.innerHTML = `<thead><tr><th>State</th><th>Input</th><th>Stack Top</th><th>Next State</th><th>Stack Push</th></tr></thead>`;
  const tbody = document.createElement('tbody');
  for (const t of transitions) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="state-col">${esc(t.state)}</td><td>${esc(t.input)}</td><td>${esc(t.stackTop)}</td><td class="result-col">${esc(t.nextState)}</td><td class="result-col">${esc(t.displayPush ?? t.stackPush)}</td>`;
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

/* ═══════════════════════════════════════════════════════════════════
   PDA SVG DIAGRAM - LAYERED ARCHITECTURE
   ═══════════════════════════════════════════════════════════════════ */
function renderPDADiagram(pda, container) {
  const states = pda.states;
  const n = states.length;
  const R = 30;
  const W = n <= 4 ? 580 : n <= 5 ? 660 : Math.max(660, n * 120);

  const edgeMapPre = {};
  for (const t of pda.transitions) {
    const key = `${t.state}|||${t.nextState}`;
    if (!edgeMapPre[key]) edgeMapPre[key] = [];
    edgeMapPre[key].push(t);
  }
  const maxSelfLabels = Math.max(0, ...Object.entries(edgeMapPre)
    .filter(([k]) => { const [a,b] = k.split('|||'); return a === b; })
    .map(([,ts]) => ts.length));
  
  const LABEL_H = 16;
  const LABEL_PAD = 20;
  // Extra top space needed for self-loop labels that draw above the node
  const selfLabelOverflow = maxSelfLabels > 0 ? maxSelfLabels * LABEL_H + LABEL_PAD : 0;
  const minH = n <= 4 ? 300 : n <= 6 ? 340 : 410;
  const H = Math.max(minH, maxSelfLabels * LABEL_H + 180);
  // viewBox starts at -topPad so labels drawn at negative y are visible
  const topPad = selfLabelOverflow;
  const totalH = H + topPad;

  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const [k,v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text !== undefined) e.textContent = text;
    return e;
  };

  const svg = mk('svg', { viewBox: `0 ${-topPad} ${W} ${totalH}`, class: 'automaton-svg', role: 'img', 'aria-label': 'PDA diagram' });

  const defs = mk('defs');
  const mkArrow = (id, color) => {
    // refX bumped to 10 so arrow heads sit exactly on the radius line and don't get covered
    const m = mk('marker', { id, markerWidth:'12', markerHeight:'8', refX:'10', refY:'4', orient:'auto' });
    m.appendChild(mk('polygon', { points:'0 0, 12 4, 0 8', fill: color }));
    return m;
  };
  defs.appendChild(mkArrow('arr-default', 'var(--border2)'));
  defs.appendChild(mkArrow('arr-plum',    'var(--plum)'));
  svg.appendChild(defs);

  // Layout logic 
  const pos = computeLayout(states, W, H);

  // Grouping for Z-Index layering
  const gEdges = mk('g', { class: 'layer-edges' });
  const gNodes = mk('g', { class: 'layer-nodes' });
  const gLabels = mk('g', { class: 'layer-labels' });

  // Draw Edges & Prepare Labels
  const edgeMap = {};
  for (const t of pda.transitions) {
    const key = `${t.state}|||${t.nextState}`;
    if (!edgeMap[key]) edgeMap[key] = [];
    edgeMap[key].push(t);
  }

  for (const [key, ts] of Object.entries(edgeMap)) {
    const [from, to] = key.split('|||');
    const p1 = pos[from], p2 = pos[to];
    if (!p1 || !p2) continue;

    const isSelf  = from === to;
    const hasBidi = !isSelf && !!edgeMap[`${to}|||${from}`];
    const curve   = hasBidi ? 0.5 : 0;
    const hasEps  = ts.some(t => t.input === 'ε');
    const pathD   = isSelf ? selfLoopPath(p1.x, p1.y, R) : curvedPath(p1.x, p1.y, p2.x, p2.y, curve, R);

    // Draw Line
    const edgeGroup = mk('g', { class: 'edge' + (hasEps ? ' epsilon' : '') });
    edgeGroup.appendChild(mk('path', { d: pathD, 'marker-end': 'url(#arr-default)' }));
    gEdges.appendChild(edgeGroup);

    // Draw Labels on top layer
    const labels = ts.map(t => `${t.input}, ${t.stackTop} / ${t.displayPush ?? t.stackPush}`);

    if (isSelf) {
      const lx      = p1.x;
      const STEP    = 16;
      const BLOCK_H = labels.length * STEP;
      const blockBottom = p1.y - R * 3.2;
      const blockTop    = blockBottom - BLOCK_H;
      labels.forEach((lbl, i) => {
        const ty = blockTop + i * STEP + STEP * 0.75;
        const rw = lbl.length * 5.8 + 10;
        
        const labelGroup = mk('g', { class: 'edge-label-group' });
        labelGroup.appendChild(mk('rect', { x: lx - rw/2, y: ty - STEP * 0.75, width: rw, height: STEP - 1, fill: 'var(--bg2)', rx: '2', opacity: '0.92' }));
        labelGroup.appendChild(mk('text', { class: 'edge-label', x: lx, y: ty }, lbl));
        gLabels.appendChild(labelGroup);
      });
    } else {
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const len = Math.sqrt(dx*dx + dy*dy) || 1;
      const lx = hasBidi ? (p1.x+p2.x)/2 - (dy/len)*(curve*60) : (p1.x+p2.x)/2;
      const ly = hasBidi ? (p1.y+p2.y)/2 + (dx/len)*(curve*60) - 8 : (p1.y+p2.y)/2 - 16;
      labels.forEach((lbl, i) => {
        const rw = lbl.length * 5.8 + 6;
        const ry = ly + i*14 - 11;

        const labelGroup = mk('g', { class: 'edge-label-group' });
        labelGroup.appendChild(mk('rect', { x: lx-rw/2, y: ry, width: rw, height: 14, fill: 'var(--bg2)', rx: '2', opacity: '0.9' }));
        labelGroup.appendChild(mk('text', { class: 'edge-label', x: lx, y: ly + i*14 }, lbl));
        gLabels.appendChild(labelGroup);
      });
    }
  }

  // Draw Nodes
  for (const state of states) {
    const p = pos[state];
    if (!p) continue;
    const isStart  = state === pda.startState;
    const isAccept = pda.acceptStates.includes(state);
    const cls = ['state-node', isStart && 'start-state', isAccept && 'accept-state'].filter(Boolean).join(' ');
    
    const g = mk('g', { class: cls, transform: `translate(${p.x},${p.y})` });
    g.appendChild(mk('circle', { r: R, fill: 'var(--card)', stroke: isAccept ? 'var(--teal)' : isStart ? 'var(--plum)' : 'var(--border2)', 'stroke-width': isStart||isAccept ? '2.5' : '1.5' }));
    
    if (isAccept) g.appendChild(mk('circle', { r: R-5, fill: 'none', stroke: 'var(--teal)', 'stroke-width': '1.5', class: 'inner-ring' }));
    
    g.appendChild(mk('text', { class: 'state-label', x: '0', y: '0' }, state));
    gNodes.appendChild(g);
    
    if (isStart) gEdges.appendChild(mk('line', { x1: p.x-R-35, y1: p.y, x2: p.x-R-2, y2: p.y, stroke: 'var(--plum)', 'stroke-width': '2', 'marker-end': 'url(#arr-plum)' }));
  }

  // Append in exact z-index order
  svg.appendChild(gEdges);
  svg.appendChild(gNodes);
  svg.appendChild(gLabels);

  // Wrap in scrollable container so overflow labels are reachable
  const wrap = document.createElement('div');
  wrap.className = 'automaton-svg-wrap';
  wrap.appendChild(svg);

  // Drag-to-scroll
  let isDragging = false, dragStartX = 0, dragStartY = 0, scrollStartX = 0, scrollStartY = 0;
  wrap.addEventListener('mousedown', e => {
    isDragging = true;
    dragStartX = e.clientX; dragStartY = e.clientY;
    scrollStartX = wrap.scrollLeft; scrollStartY = wrap.scrollTop;
    wrap.style.cursor = 'grabbing';
  });
  window.addEventListener('mousemove', e => {
    if (!isDragging) return;
    wrap.scrollLeft = scrollStartX - (e.clientX - dragStartX);
    wrap.scrollTop  = scrollStartY - (e.clientY - dragStartY);
  });
  window.addEventListener('mouseup', () => { isDragging = false; wrap.style.cursor = 'grab'; });

  container.appendChild(wrap);
}

function computeLayout(states, W, H) {
  const pos = {}, n = states.length, R = 30;
  const cx = W/2;
  if (n <= 5) {
    const yPos = H * 0.70; // Set to 70% to leave plenty of vertical room for loops
    const usableW = W - 140; // 70px generous margin on each side to spread them
    const sp = n === 1 ? 0 : usableW / (n - 1);
    states.forEach((s, i) => { pos[s] = { x: 70 + i * sp, y: yPos }; });
    return pos;
  }
  if (n <= 8) {
    const half = Math.ceil(n / 2);
    const top  = states.slice(0, half);
    const bot  = states.slice(half);
    const rowH = H * 0.26;
    const cy   = H / 2;
    top.forEach((s, i) => { pos[s] = { x: W/(top.length+1)*(i+1), y: cy-rowH }; });
    bot.forEach((s, i) => { pos[s] = { x: W/(bot.length+1)*(i+1), y: cy+rowH }; });
    return pos;
  }
  const r = Math.min(cx, H/2) - 54;
  const cy = H / 2;
  states.forEach((s, i) => {
    const angle = (2*Math.PI*i/n) - Math.PI/2;
    pos[s] = { x: cx + r*Math.cos(angle), y: cy + r*Math.sin(angle) };
  });
  return pos;
}

function selfLoopPath(x, y, r) { return `M ${x-r*0.5} ${y-r} C ${x-r*1.8} ${y-r*3.3}, ${x+r*1.8} ${y-r*3.3}, ${x+r*0.5} ${y-r}`; }
function curvedPath(x1, y1, x2, y2, curve, r) {
  const dx = x2-x1, dy = y2-y1, len = Math.sqrt(dx*dx+dy*dy)||1;
  const mx = (x1+x2)/2, my = (y1+y2)/2;
  const cpx = mx-(dy/len)*(curve*65), cpy = my+(dx/len)*(curve*65);
  const a1  = Math.atan2(cpy-y1, cpx-x1), a2 = Math.atan2(y2-cpy, x2-cpx);
  return `M ${x1+Math.cos(a1)*r} ${y1+Math.sin(a1)*r} Q ${cpx} ${cpy} ${x2-Math.cos(a2)*r} ${y2-Math.sin(a2)*r}`;
}

function renderLegend(container) {
  const leg = document.createElement('div');
  leg.className = 'viz-legend';
  leg.innerHTML = `
    <div class="legend-item"><div class="legend-dot start"></div> Start state</div>
    <div class="legend-item"><div class="legend-dot accept"></div> Accept state</div>
    <div class="legend-item"><div class="legend-dot normal"></div> Normal state</div>`;
  container.appendChild(leg);
}

/* ═══════════════════════════════════════════════════════════════════
   TEXT FORMATTERS
   ═══════════════════════════════════════════════════════════════════ */
function formatPDAText(pda) {
  return [
    `States:       ${pda.states.join(', ')}`,
    `Σ (Input):    ${pda.sigma.join(', ')}`,
    `Γ (Stack):    ${pda.gamma.join(', ')}`,
    `Start:        ${pda.startState}`,
    `Stack Start:  ${pda.stackStart}`,
    `Accept:       ${pda.acceptStates.join(', ')}`,
    ``,
    `Transition function δ:`,
    ...pda.transitions.map(t => `  δ(${t.state}, ${t.input}, ${t.stackTop}) = (${t.nextState}, ${t.displayPush ?? t.stackPush})`),
  ].join('\n');
}

function formatCFGText(cfg) {
  const grouped = {};
  for (const { lhs, rhs } of cfg.rules) {
    if (!grouped[lhs]) grouped[lhs] = [];
    grouped[lhs].push(rhs);
  }
  const lines   = [`Start: ${cfg.startSymbol}`, ``];
  const ordered = [cfg.startSymbol, ...Object.keys(grouped).filter(k => k !== cfg.startSymbol)];
  for (const nt of ordered) {
    if (grouped[nt]) lines.push(`${nt} → ${grouped[nt].join(' | ')}`);
  }
  return lines.join('\n');
}

/* ═══════════════════════════════════════════════════════════════════
   UTILITIES
   ═══════════════════════════════════════════════════════════════════ */
function toast(msg, type = '') {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(el._tid);
  el._tid = setTimeout(() => el.classList.remove('show'), 3200);
}

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}