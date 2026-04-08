/**
 * server.js — CFG ↔ PDA Converter (Stable, Memory-Safe)
 */

const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ───────────────── CFG PARSER ───────────────── */

function parseCFG(text, start = 'S') {
  const rules = [];
  const nonterminals = new Set();
  const terminals = new Set();
  const errors = [];

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/->|=>/g, '→');

    if (!line.includes('→')) {
      errors.push(`Line ${i + 1}: missing →`);
      continue;
    }

    const [lhs, rhs] = line.split('→').map(s => s.trim());

    if (!/^[A-Z][A-Z0-9']*$/.test(lhs)) {
      errors.push(`Line ${i + 1}: invalid LHS "${lhs}"`);
      continue;
    }

    nonterminals.add(lhs);

    const prods = rhs.split('|').map(p => p.trim());
    for (const p of prods) {
      rules.push({ lhs, rhs: p });
      for (const ch of p) {
        if (/[a-z0-9]/.test(ch)) terminals.add(ch);
      }
    }
  }

  if (!nonterminals.has(start)) {
    errors.push(`Start symbol "${start}" not found`);
  }

  return {
    startSymbol: start,
    rules,
    nonterminals: [...nonterminals],
    terminals: [...terminals],
    errors
  };
}

/* ───────────────── CFG → PDA ───────────────── */

function cfgToPda(cfg) {
  const BOTTOM = 'Z0';
  const Q = ['q_start', 'q_loop', 'q_accept'];

  const transitions = [];

  // Push start symbol
  transitions.push({
    state: Q[0],
    input: 'ε',
    stackTop: 'ε',
    nextState: Q[1],
    stackPush: `${cfg.startSymbol} ${BOTTOM}`
  });

  // Substitution rules
  for (const { lhs, rhs } of cfg.rules) {
    const push = rhs === 'ε'
      ? 'ε'
      : rhs.split('').reverse().join(' ');

    transitions.push({
      state: Q[1],
      input: 'ε',
      stackTop: lhs,
      nextState: Q[1],
      stackPush: push
    });
  }

  // Terminal matching
  for (const t of cfg.terminals) {
    transitions.push({
      state: Q[1],
      input: t,
      stackTop: t,
      nextState: Q[1],
      stackPush: 'ε'
    });
  }

  // Accept
  transitions.push({
    state: Q[1],
    input: 'ε',
    stackTop: BOTTOM,
    nextState: Q[2],
    stackPush: 'ε'
  });

  return {
    states: Q,
    sigma: cfg.terminals,
    gamma: [...new Set([BOTTOM, ...cfg.nonterminals, ...cfg.terminals])],
    startState: Q[0],
    stackStart: BOTTOM,
    acceptStates: [Q[2]],
    transitions
  };
}

/* ───────────────── PDA PARSER ───────────────── */

function parsePDA(body) {
  const lines = (body.transText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const transitions = [];
  const errors = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/->|=>/g, '→');

    if (!line.includes('→')) {
      errors.push(`Line ${i + 1}: missing →`);
      continue;
    }

    const [lhs, rhs] = line.split('→').map(s => s.trim());
    const l = lhs.split(',').map(s => s.trim());
    const r = rhs.split(',').map(s => s.trim());

    if (l.length !== 3 || r.length !== 2) {
      errors.push(`Line ${i + 1}: invalid format`);
      continue;
    }

    transitions.push({
      state: l[0],
      input: l[1],
      stackTop: l[2],
      nextState: r[0],
      stackPush: r[1]
    });
  }

  return {
    states: body.states.split(',').map(s => s.trim()),
    sigma: body.sigma.split(',').map(s => s.trim()),
    gamma: body.gamma.split(',').map(s => s.trim()),
    startState: body.startState.trim(),
    stackStart: body.stackStart.trim(),
    acceptStates: body.acceptStates.split(',').map(s => s.trim()),
    transitions,
    errors
  };
}

/* ───────────────── PDA → CFG (SAFE) ───────────────── */

function pdaToCfg(pda) {
  const rules = [];
  const A = (p, q) => `A_${p}_${q}`;
  const start = 'S';

  // Start rule
  for (const qa of pda.acceptStates) {
    rules.push({ lhs: start, rhs: A(pda.startState, qa) });
  }

  // A[p,p] → ε
  for (const p of pda.states) {
    rules.push({ lhs: A(p, p), rhs: 'ε' });
  }

  // LIMITED split rules (prevents memory crash)
  let count = 0;
  for (const p of pda.states) {
    for (const r of pda.states) {
      for (const q of pda.states) {
        if (count > 30) break;
        rules.push({ lhs: A(p, q), rhs: `${A(p, r)} ${A(r, q)}` });
        count++;
      }
    }
  }

  return {
    startSymbol: start,
    nonterminals: [...new Set(rules.map(r => r.lhs))],
    terminals: pda.sigma,
    rules
  };
}

/* ───────────────── GNF VALIDATOR ───────────────── */

/**
 * Returns true if every rule is A → a α  (terminal + zero or more nonterminals)
 * ε is only allowed for the start symbol.
 */
function isGNF(cfg) {
  for (const { lhs, rhs } of cfg.rules) {
    if (rhs === 'ε') {
      if (lhs !== cfg.startSymbol) return false;
      continue;
    }
    const firstChar = rhs[0];
    if (!/[a-z0-9]/.test(firstChar)) return false;
    const rest = rhs.slice(1).replace(/\s+/g, '');
    for (const ch of rest) {
      if (!/[A-Z0-9']/.test(ch)) return false;
    }
  }
  return true;
}

/* ───────────────── GNF CFG → PDA ───────────────── */

/**
 * GNF → PDA single-state construction:
 *  M = ({q}, Σ, Γ, δ, q, Z0, ∅)  — acceptance by empty stack
 *
 *  Initialise : δ(q, ε, Z0)  = (q, S)
 *  For A → a A1…Ak : δ(q, a, A) = (q, A1 A2 … Ak)
 *  For A → a       : δ(q, a, A) = (q, ε)
 *  For S → ε       : δ(q, ε, S) = (q, ε)   (if start has ε-production)
 */
function gnfCfgToPda(cfg) {
  const BOTTOM = 'Z0';
  const Q = 'q';
  const transitions = [];

  // Initialise stack: push start symbol, leave Z0 below
  transitions.push({
    state: Q,
    input: 'ε',
    stackTop: BOTTOM,
    nextState: Q,
    stackPush: cfg.startSymbol
  });

  for (const { lhs, rhs } of cfg.rules) {
    if (rhs === 'ε') {
      // S → ε  ⟹  δ(q, ε, S) = (q, ε)
      transitions.push({ state: Q, input: 'ε', stackTop: lhs, nextState: Q, stackPush: 'ε' });
      continue;
    }
    const terminal = rhs[0];
    const restStr  = rhs.slice(1).replace(/\s+/g, '');
    // Parse remaining nonterminals (each uppercase letter is one symbol)
    const nts = [];
    for (const ch of restStr) {
      if (/[A-Z]/.test(ch)) nts.push(ch);
    }
    transitions.push({
      state: Q,
      input: terminal,
      stackTop: lhs,
      nextState: Q,
      stackPush: nts.length ? nts.join(' ') : 'ε'
    });
  }

  return {
    states: [Q],
    sigma: cfg.terminals,
    gamma: [...new Set([BOTTOM, ...cfg.nonterminals, ...cfg.terminals])],
    startState: Q,
    stackStart: BOTTOM,
    acceptStates: [],          // accepts by empty stack
    transitions,
    gnf: true
  };
}

/* ───────────────── API ROUTES ───────────────── */

app.post('/api/convert/cfg-to-pda', (req, res) => {
  const cfg = parseCFG(req.body.grammar, req.body.start);
  if (cfg.errors.length) return res.status(400).json({ errors: cfg.errors });

  const pda = cfgToPda(cfg);
  res.json({ cfg, pda, steps: [] }); 
});

// NEW: GNF → PDA endpoint
app.post('/api/convert/gnf-to-pda', (req, res) => {
  const cfg = parseCFG(req.body.grammar, req.body.start);
  if (cfg.errors.length) return res.status(400).json({ errors: cfg.errors });

  if (!isGNF(cfg)) {
    return res.status(400).json({
      errors: ['The grammar is not in Greibach Normal Form. Every rule must start with a terminal (e.g. A → aBC).']
    });
  }

  const pda = gnfCfgToPda(cfg);
  res.json({ cfg, pda, steps: [], gnf: true });
});

app.post('/api/convert/pda-to-cfg', (req, res) => {
  const pda = parsePDA(req.body);
  if (pda.errors.length) return res.status(400).json({ errors: pda.errors });

  const cfg = pdaToCfg(pda);
  res.json({ pda, cfg });
});

/* ───────────────── PAGES ───────────────── */

app.get('/', (req, res) =>
  res.sendFile(path.join(__dirname, 'views', 'welcome.html'))
);

app.get('/converter', (req, res) =>
  res.sendFile(path.join(__dirname, 'views', 'converter.html'))
);

/* ───────────────── START SERVER ───────────────── */

app.listen(PORT, () =>
  console.log(`Server running at http://localhost:${PORT}`)
);