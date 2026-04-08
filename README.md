# CFG ↔ PDA Converter

A full-stack web application for converting Context-Free Grammars (CFG) to
Pushdown Automata (PDA) and vice versa, with visual diagrams, transition tables,
and step-by-step conversion explanations.

---

## Directory Structure

```
cfg-pda-app/
├── server.js              ← Express backend (API + routing)
├── package.json           ← npm config
│
├── views/                 ← HTML pages (served by Express)
│   ├── welcome.html       ← Landing / home page
│   └── converter.html     ← Main conversion tool page
│
└── public/                ← Static assets (served at /css, /js, etc.)
    ├── css/
    │   └── converter.css  ← All styles for the converter page
    └── js/
        └── converter.js   ← All frontend logic (API calls, SVG, tables, steps)
```

---

## Setup & Run

```bash
# 1. Install dependencies
npm install

# 2. Start the server
npm start
# or: node server.js

# 3. Open in browser
# → http://localhost:3000
```

---

## Pages

| Route        | Description                    |
|--------------|--------------------------------|
| `/`          | Welcome / landing page         |
| `/converter` | Main CFG ↔ PDA conversion tool |

---

## API Endpoints

### `POST /api/convert/cfg-to-pda`
**Body:** `{ grammar: string, start: string }`  
**Response:** `{ cfg, pda, steps }`

Converts a CFG (given as text rules) to the equivalent 3-state PDA using the
standard Sipser construction.

### `POST /api/convert/pda-to-cfg`
**Body:** `{ states, sigma, gamma, transText, startState, stackStart, acceptStates }`  
**Response:** `{ pda, cfg, steps }`

Converts a PDA (given as state/transition definitions) to an equivalent CFG
using the triple-state construction.

---

## Features

- **Two conversion modes**: CFG → PDA and PDA → CFG
- **Visual state diagrams**: SVG diagrams that support any number of states
  (horizontal layout for ≤4, two-row for 5–6, circular for 7+)
- **Transition tables**: Full δ-function table for every conversion
- **Step-by-step explanation**: Press "Show Conversion Steps" to expand
  a numbered walkthrough of the entire construction
- **Built-in examples**: aⁿbⁿ, Palindrome, Balanced (), Arithmetic expressions
- **Copy output**: One-click copy of the generated PDA or CFG as text
- **Warm beige UI**: Cream/parchment colour palette with rust, teal, and gold accents

---

## Grammar Input Format

```
S → aSb | ε
A → aA | a
B → bB | b
```

- Use `→` or `->` for production arrows
- Use `|` to separate alternatives on the same line
- Nonterminals must be uppercase (A–Z, optionally followed by digits/apostrophes)
- Use `ε`, `epsilon`, or `e` for the empty string

## PDA Transition Format

```
state, input, stackTop → nextState, stackPush
```

- Use `ε` for epsilon input or stack operations
- Example: `q0, ε, ε → q1, SZ₀`

---

## Construction Used

**CFG → PDA**: Standard 3-state construction (Sipser §2.2 / Hopcroft–Ullman).
States: q_start, q_loop, q_accept.

**PDA → CFG**: Triple-state construction producing nonterminals A[p,q] for each
pair of states, with rules capturing all paths through the automaton.
