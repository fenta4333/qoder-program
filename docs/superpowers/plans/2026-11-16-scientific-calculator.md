# Scientific Calculator Web Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deliver a dependency-free scientific calculator web page with verified arithmetic, scientific functions, accessible responsive UI, and browser interactions.

**Architecture:** A pure ES-module tokenizer/parser/evaluator is isolated from DOM code. The browser UI owns expression state and calls `evaluate` only on equals, while Node's built-in test runner verifies the engine and Chromium verifies real interactions.

**Tech Stack:** HTML5, CSS3, JavaScript ES modules, Node.js `node:test`, Python `http.server`, Chromium; no third-party dependencies or build step.

**Spec:** `docs/superpowers/specs/2026-11-16-scientific-calculator-design.md`

## Global Constraints

- Do not use `eval`, `new Function`, third-party runtime libraries, persistence, calculation history, or arbitrary-precision claims.
- Export exactly `CalculatorError`, `evaluate(expression, { angleUnit = 'deg' })`, and `formatResult(value)` from `assets/calculator.js`.
- `angleUnit` is exactly `deg` or `rad`; all evaluation results must be finite numbers.
- Use `textContent`, never expression HTML injection; use real `<button>` elements and visible focus states.
- Support `-2^2 = -4`, right-associative powers, implicit `2π` and `2(3+4)`, postfix `%`, `!`, and `²`.
- Verify desktop and mobile layouts, pointer and keyboard input, both angle units, and recoverable errors.
- Do not enable GitHub Pages, modify `master`, force-push, or claim CI passed.

## File Structure

- `assets/calculator.js`: pure calculation engine and error contract.
- `assets/app.js`: key definitions, DOM creation, expression editing, keyboard events, and rendering.
- `assets/styles.css`: visual system, keypad grids, responsive behavior, focus and error states.
- `index.html`: metadata, display live regions, angle control, and keypad containers.
- `tests/calculator.test.js`: all engine behavior and error-category tests.
- `package.json`: ESM and test command, with no dependencies.
- `README.md`: launch and test instructions.

---

### Task 1: Pure Scientific Calculation Engine

**Files:**
- Create: `package.json`
- Create: `assets/calculator.js`
- Create: `tests/calculator.test.js`

**Interfaces:**
- Consumes: no existing project interfaces.
- Produces: `CalculatorError extends Error` with `code`; `evaluate(expression, { angleUnit = 'deg' }) -> number`; `formatResult(value) -> string`.

- [ ] **Step 1: Add the dependency-free test setup and failing tests**

Create `package.json`:

```json
{
  "name": "qoder-scientific-calculator",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test tests/calculator.test.js"
  }
}
```

Create `tests/calculator.test.js` with these concrete cases:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { CalculatorError, evaluate, formatResult } from '../assets/calculator.js';

const closeTo = (actual, expected, epsilon = 1e-10) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
};

test('arithmetic precedence and parentheses', () => {
  assert.equal(evaluate('2+3*4'), 14);
  assert.equal(evaluate('(2+3)*4'), 20);
  assert.equal(evaluate('20/4/5'), 1);
});

test('unary signs and right-associative powers', () => {
  assert.equal(evaluate('-2^2'), -4);
  assert.equal(evaluate('2^3^2'), 512);
  assert.equal(evaluate('2^-2'), 0.25);
  assert.equal(evaluate('3²'), 9);
});

test('constants, implicit multiplication, and postfix operators', () => {
  closeTo(evaluate('2π'), 2 * Math.PI);
  assert.equal(evaluate('2(3+4)'), 14);
  assert.equal(evaluate('50%'), 0.5);
  assert.equal(evaluate('0!'), 1);
  assert.equal(evaluate('5!'), 120);
});

test('roots, logarithms, and trigonometric angle units', () => {
  assert.equal(evaluate('sqrt(81)'), 9);
  closeTo(evaluate('ln(e)'), 1);
  closeTo(evaluate('log(1000)'), 3);
  closeTo(evaluate('sin(30)', { angleUnit: 'deg' }), 0.5);
  closeTo(evaluate('cos(π)', { angleUnit: 'rad' }), -1);
  closeTo(evaluate('tan(45)', { angleUnit: 'deg' }), 1);
});

test('formatting removes common floating-point tails', () => {
  assert.equal(formatResult(evaluate('0.1+0.2')), '0.3');
  assert.equal(formatResult(-0), '0');
});

test('controlled errors expose stable codes', () => {
  assert.throws(() => evaluate('1/0'), { code: 'DIVISION_BY_ZERO' });
  for (const expression of ['', '2+', '2..3', '(2+3', '2+unknown(3)']) {
    assert.throws(() => evaluate(expression), { code: 'INVALID_EXPRESSION' });
  }
  for (const expression of ['sqrt(-1)', 'ln(0)', 'log(-2)', '(-1)!', '1.5!']) {
    assert.throws(() => evaluate(expression), { code: 'MATH_DOMAIN' });
  }
  assert.throws(() => evaluate('171!'), { code: 'NON_FINITE' });
  assert.throws(() => evaluate('1', { angleUnit: 'grad' }), { code: 'INVALID_ANGLE_UNIT' });
  assert.ok(new CalculatorError('bad', 'INVALID_EXPRESSION') instanceof Error);
});
```

- [ ] **Step 2: Run the tests and confirm the expected failure**

Run: `npm test`
Expected: FAIL because `assets/calculator.js` does not exist.

- [ ] **Step 3: Implement the tokenizer and public error contract**

Create `assets/calculator.js`. Start with this exact public surface and scanner behavior:

```js
export class CalculatorError extends Error {
  constructor(message, code = 'INVALID_EXPRESSION') {
    super(message);
    this.name = 'CalculatorError';
    this.code = code;
  }
}

const fail = (message, code = 'INVALID_EXPRESSION') => {
  throw new CalculatorError(message, code);
};

function tokenize(input) {
  if (typeof input !== 'string') fail('Expression must be text');
  const tokens = [];
  let index = 0;
  while (index < input.length) {
    const rest = input.slice(index);
    const space = rest.match(/^\s+/);
    if (space) { index += space[0].length; continue; }
    const number = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
    if (number) {
      tokens.push({ type: 'number', value: Number(number[0]) });
      index += number[0].length;
      continue;
    }
    const name = rest.match(/^[a-z]+/);
    if (name) {
      tokens.push({ type: 'name', value: name[0] });
      index += name[0].length;
      continue;
    }
    const char = input[index];
    if ('+-*/^()%!²π'.includes(char)) {
      tokens.push({ type: char === 'π' ? 'name' : 'operator', value: char });
      index += 1;
      continue;
    }
    fail(`Invalid character: ${char}`);
  }
  return tokens;
}
```

- [ ] **Step 4: Implement recursive-descent parsing and evaluation**

Use this grammar and evaluation structure; every branch below is required:

```js
class Parser {
  constructor(tokens) { this.tokens = tokens; this.index = 0; }
  peek() { return this.tokens[this.index]; }
  match(value) {
    if (this.peek()?.value !== value) return false;
    this.index += 1;
    return true;
  }
  expect(value) { if (!this.match(value)) fail(`Expected ${value}`); }
  parse() {
    if (!this.peek()) fail('Expression is empty');
    const tree = this.additive();
    if (this.peek()) fail(`Unexpected token: ${this.peek().value}`);
    return tree;
  }
  additive() {
    let left = this.multiplicative();
    while (this.peek()?.value === '+' || this.peek()?.value === '-') {
      const operator = this.tokens[this.index++].value;
      left = { kind: 'binary', operator, left, right: this.multiplicative() };
    }
    return left;
  }
  multiplicative() {
    let left = this.unary();
    for (;;) {
      let operator;
      if (this.match('*')) operator = '*';
      else if (this.match('/')) operator = '/';
      else if (this.peek()?.type === 'name' || this.peek()?.value === '(') operator = '*';
      else return left;
      left = { kind: 'binary', operator, left, right: this.unary() };
    }
  }
  unary() {
    if (this.match('+')) return { kind: 'unary', operator: '+', argument: this.unary() };
    if (this.match('-')) return { kind: 'unary', operator: '-', argument: this.unary() };
    return this.power();
  }
  power() {
    const left = this.postfix();
    return this.match('^')
      ? { kind: 'binary', operator: '^', left, right: this.unary() }
      : left;
  }
  postfix() {
    let argument = this.primary();
    for (;;) {
      if (this.match('%')) argument = { kind: 'postfix', operator: '%', argument };
      else if (this.match('!')) argument = { kind: 'postfix', operator: '!', argument };
      else if (this.match('²')) argument = { kind: 'postfix', operator: '²', argument };
      else return argument;
    }
  }
  primary() {
    const token = this.peek();
    if (!token) fail('Incomplete expression');
    if (token.type === 'number') { this.index += 1; return { kind: 'number', value: token.value }; }
    if (this.match('(')) { const tree = this.additive(); this.expect(')'); return tree; }
    if (token.type === 'name') {
      this.index += 1;
      if (token.value === 'π') return { kind: 'number', value: Math.PI };
      if (token.value === 'e') return { kind: 'number', value: Math.E };
      this.expect('(');
      const argument = this.additive();
      this.expect(')');
      return { kind: 'call', name: token.value, argument };
    }
    fail(`Unexpected token: ${token.value}`);
  }
}

function evaluateTree(node, angleUnit) {
  switch (node.kind) {
    case 'number': return node.value;
    case 'unary': {
      const value = evaluateTree(node.argument, angleUnit);
      return node.operator === '-' ? -value : value;
    }
    case 'binary': {
      const left = evaluateTree(node.left, angleUnit);
      const right = evaluateTree(node.right, angleUnit);
      if (node.operator === '+') return left + right;
      if (node.operator === '-') return left - right;
      if (node.operator === '*') return left * right;
      if (node.operator === '^') return left ** right;
      if (right === 0) fail('Cannot divide by zero', 'DIVISION_BY_ZERO');
      return left / right;
    }
    case 'postfix': {
      const value = evaluateTree(node.argument, angleUnit);
      if (node.operator === '%') return value / 100;
      if (node.operator === '!') return factorial(value);
      return value ** 2;
    }
    case 'call': return applyFunction(node.name, evaluateTree(node.argument, angleUnit), angleUnit);
    default: fail('Invalid expression tree');
  }
}
```

Add the complete math helpers and exports:

```js
function factorial(value) {
  if (!Number.isInteger(value) || value < 0) fail('Factorial needs a non-negative integer', 'MATH_DOMAIN');
  let result = 1;
  for (let n = 2; n <= value; n += 1) result *= n;
  return result;
}

function applyFunction(name, value, angleUnit) {
  const angle = angleUnit === 'deg' ? value * Math.PI / 180 : value;
  switch (name) {
    case 'sqrt':
      if (value < 0) fail('Square root needs a non-negative value', 'MATH_DOMAIN');
      return Math.sqrt(value);
    case 'sin': return Math.sin(angle);
    case 'cos': return Math.cos(angle);
    case 'tan': return Math.tan(angle);
    case 'ln':
      if (value <= 0) fail('ln needs a positive value', 'MATH_DOMAIN');
      return Math.log(value);
    case 'log':
      if (value <= 0) fail('log needs a positive value', 'MATH_DOMAIN');
      return Math.log10(value);
    default: fail(`Unknown function: ${name}`);
  }
}

export function evaluate(expression, { angleUnit = 'deg' } = {}) {
  if (angleUnit !== 'deg' && angleUnit !== 'rad') fail('Invalid angle unit', 'INVALID_ANGLE_UNIT');
  const tree = new Parser(tokenize(expression)).parse();
  const result = evaluateTree(tree, angleUnit);
  if (!Number.isFinite(result)) fail('Result is not finite', 'NON_FINITE');
  return result;
}

export function formatResult(value) {
  if (!Number.isFinite(value)) fail('Result is not finite', 'NON_FINITE');
  if (Object.is(value, -0)) return '0';
  return String(Number.parseFloat(value.toPrecision(12)));
}
```

- [ ] **Step 5: Run the complete engine suite**

Run: `npm test`
Expected: all tests PASS. If implicit multiplication accepts malformed decimals, keep number tokens out of implicit-start detection as shown above and fix the parser rather than weakening the tests.

- [ ] **Step 6: Commit the tested engine**

```bash
git add package.json assets/calculator.js tests/calculator.test.js
git commit -m "Add scientific expression engine"
```

---

### Task 2: Responsive Accessible Calculator UI

**Files:**
- Create: `index.html`
- Create: `assets/styles.css`
- Create: `assets/app.js`

**Interfaces:**
- Consumes: `CalculatorError`, `evaluate`, and `formatResult` from Task 1.
- Produces: `#expression`, `#result`, `#error`, `#angle-mode`, `#scientific-keys`, `#basic-keys`; buttons use `data-insert` or `data-action`.

- [ ] **Step 1: Create the semantic page shell**

Use this exact DOM contract in `index.html`, linking `assets/styles.css` and loading `assets/app.js` as a module:

```html
<main class="calculator" aria-labelledby="calculator-title">
  <header class="calculator__header">
    <p class="eyebrow">SCIENTIFIC</p>
    <h1 id="calculator-title">Calculator</h1>
    <button id="angle-mode" type="button" aria-label="Toggle angle unit">DEG</button>
  </header>
  <section class="display" aria-label="Calculator display">
    <div id="expression" aria-label="Current expression"></div>
    <output id="result" aria-live="polite">0</output>
    <p id="error" role="alert"></p>
  </section>
  <div class="keypads">
    <section id="scientific-keys" class="keypad keypad--scientific" aria-label="Scientific functions"></section>
    <section id="basic-keys" class="keypad keypad--basic" aria-label="Basic calculator"></section>
  </div>
</main>
```

- [ ] **Step 2: Implement all calculator controls and state transitions**

Define these exact key arrays in `assets/app.js` and create real buttons from them without `innerHTML`:

```js
const scientificKeys = [
  ['sin', 'sin('], ['cos', 'cos('], ['tan', 'tan('], ['π', 'π'], ['e', 'e'],
  ['ln', 'ln('], ['log', 'log('], ['√', 'sqrt('], ['x²', '²'], ['xʸ', '^'],
  ['(', '('], [')', ')'], ['x!', '!'], ['%', '%'], ['±', null, 'sign']
];
const basicKeys = [
  ['AC', null, 'clear', 'utility'], ['⌫', null, 'backspace', 'utility'], ['÷', '/', 'insert', 'operator'], ['×', '*', 'insert', 'operator'],
  ['7', '7'], ['8', '8'], ['9', '9'], ['−', '-', 'insert', 'operator'],
  ['4', '4'], ['5', '5'], ['6', '6'], ['+', '+', 'insert', 'operator'],
  ['1', '1'], ['2', '2'], ['3', '3'], ['=', null, 'equals', 'equals'],
  ['0', '0'], ['.', '.']
];
```

Give every button an accessible name. Layout the basic grid as four columns; place the zero and decimal buttons without leaving an inaccessible unnamed cell. Use these exact state handlers:

```js
import { CalculatorError, evaluate, formatResult } from './calculator.js';

let expression = '';
let angleUnit = 'deg';

function render() {
  document.querySelector('#expression').textContent = expression || 'Enter an expression';
  document.querySelector('#error').textContent = '';
}
function edit(action, value = '') {
  if (action === 'clear') expression = '';
  else if (action === 'backspace') expression = expression.slice(0, -1);
  else if (action === 'sign') {
    if (!expression) expression = '-';
    else if (expression.startsWith('-(') && expression.endsWith(')')) expression = expression.slice(2, -1);
    else expression = `-(${expression})`;
  } else expression += value;
  document.querySelector('#result').textContent = '0';
  render();
}
function calculate() {
  try {
    document.querySelector('#result').textContent = formatResult(evaluate(expression, { angleUnit }));
    document.querySelector('#error').textContent = '';
  } catch (error) {
    if (!(error instanceof CalculatorError)) throw error;
    document.querySelector('#result').textContent = '—';
    document.querySelector('#error').textContent = error.message;
  }
}
```

Use this exact rendering and event wiring after the state handlers:

```js
function renderKeys(containerId, keys) {
  const container = document.querySelector(containerId);
  for (const [label, value, action = 'insert', variant = ''] of keys) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.action = action;
    if (value !== null) button.dataset.insert = value;
    button.className = variant ? `key key--${variant}` : 'key';
    button.setAttribute('aria-label', label === '⌫' ? 'Backspace' : label === 'AC' ? 'Clear all' : label);
    container.append(button);
  }
}
renderKeys('#scientific-keys', scientificKeys);
renderKeys('#basic-keys', basicKeys);

for (const container of document.querySelectorAll('.keypad')) {
  container.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.action === 'equals') calculate();
    else edit(button.dataset.action, button.dataset.insert ?? '');
  });
}

document.querySelector('#angle-mode').addEventListener('click', (event) => {
  angleUnit = angleUnit === 'deg' ? 'rad' : 'deg';
  event.currentTarget.textContent = angleUnit.toUpperCase();
  event.currentTarget.setAttribute('aria-label', `Angle unit ${angleUnit.toUpperCase()}; activate to toggle`);
});

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (/^[0-9.]$/.test(event.key) || ['+', '-', '*', '/', '^', '(', ')', '%', '!'].includes(event.key)) {
    edit('insert', event.key);
  } else if (event.key === 'Enter' || event.key === '=') {
    event.preventDefault();
    calculate();
  } else if (event.key === 'Backspace') {
    event.preventDefault();
    edit('backspace');
  } else if (event.key === 'Escape') {
    event.preventDefault();
    edit('clear');
  }
});
render();
```

The angle control toggles between `deg` and `rad`, updates its label, and leaves the expression editable. Modified shortcuts such as Ctrl/Cmd+R remain untouched.

- [ ] **Step 3: Implement the visual system and responsive layouts**

Create `assets/styles.css` with this concrete visual system and responsive behavior:

```css
:root {
  color-scheme: dark;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  background: #07111f;
  color: #e5f4ff;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-width: 320px;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem 1rem;
  background: radial-gradient(circle at 20% 10%, #12345a 0, transparent 40%), #07111f;
}
button { font: inherit; cursor: pointer; }
button:focus-visible { outline: 3px solid #67e8f9; outline-offset: 3px; }
.calculator {
  width: min(100%, 860px);
  padding: clamp(1rem, 3vw, 2rem);
  border: 1px solid #24425f;
  border-radius: 28px;
  background: rgb(11 27 45 / 96%);
  box-shadow: 0 24px 80px rgb(0 0 0 / 45%);
}
.calculator__header { display: flex; align-items: center; gap: 0.75rem; }
.calculator__header h1 { margin: 0; font-size: clamp(1.5rem, 4vw, 2rem); }
.eyebrow { margin: 0 auto 0 0; color: #67e8f9; font-size: 0.75rem; letter-spacing: 0.18em; }
#angle-mode { border: 1px solid #315c79; border-radius: 999px; padding: 0.5rem 0.85rem; color: #67e8f9; background: #102a42; }
.display {
  margin: 1.5rem 0;
  padding: 1.25rem;
  border-radius: 18px;
  background: #06101d;
  text-align: right;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
#expression { min-height: 1.5em; color: #8fa9bd; }
#result { display: block; margin-top: 0.4rem; font-size: clamp(2rem, 7vw, 3.5rem); font-weight: 650; }
#error { min-height: 1.25em; margin: 0.4rem 0 0; color: #fda4af; font-size: 0.85rem; }
.keypads { display: grid; grid-template-columns: 1.15fr 1fr; gap: 1rem; }
.keypad { display: grid; gap: 0.65rem; align-content: start; }
.keypad--scientific { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.keypad--basic { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.key {
  min-width: 0;
  min-height: 3.25rem;
  border: 1px solid #29465f;
  border-radius: 14px;
  background: #132a40;
  color: #e5f4ff;
  transition: transform 120ms ease, background 120ms ease;
}
.key:hover { background: #1b3a55; }
.key:active { transform: translateY(1px); }
.key--operator { color: #67e8f9; background: #10344a; }
.key--utility { color: #fda4af; }
.key--equals { color: #04131c; background: #22d3ee; font-weight: 750; }
@media (max-width: 700px) { .keypads { grid-template-columns: 1fr; } }
@media (max-width: 390px) {
  body { padding: 0; }
  .calculator { min-height: 100vh; border-radius: 0; padding: 0.85rem; }
  .keypad { gap: 0.4rem; }
  .key { min-height: 2.85rem; border-radius: 10px; font-size: 0.85rem; }
}
@media (prefers-reduced-motion: reduce) { .key { transition: none; } }
```

- [ ] **Step 4: Run logic tests and render the page**

Run: `npm test`
Expected: all engine tests PASS.

Run: `python3 -m http.server 8000`
Open: `http://127.0.0.1:8000/`
Expected: both keypads render, no console errors, no horizontal page overflow at 320px or 1440px, and keyboard focus is visible.

- [ ] **Step 5: Commit the UI**

```bash
git add index.html assets/styles.css assets/app.js
git commit -m "Add responsive scientific calculator UI"
```

---

### Task 3: Browser Acceptance, Documentation, and Delivery

**Files:**
- Modify: `README.md`
- Verify: all files from Tasks 1–2 and the approved spec.

**Interfaces:**
- Consumes: public UI selectors and calculation API from Tasks 1–2.
- Produces: documented launch/test commands and verified browser behavior; no new runtime interface.

- [ ] **Step 1: Re-run all automated logic checks**

Run: `npm test`
Expected: all tests PASS with zero failures.

- [ ] **Step 2: Perform real browser acceptance**

With the Python server running, use Chromium or the connected browser tools to perform and record these exact checks:

1. Click `2`, `+`, `3`, `×`, `4`, `=`; result is `14`.
2. Press Escape; type `2^3^2` and Enter; result is `512`.
3. Set DEG and click `sin`, `3`, `0`, `)`, `=`; result is `0.5`.
4. Set RAD and evaluate `cos(π)`; result is `-1`.
5. Evaluate `1/0`; a readable error appears and the expression remains. Press Backspace, edit to a valid expression, and verify recovery.
6. Click `5`, `±`; expression becomes `-(5)`; click `±` again; expression returns to `5`.
7. Evaluate `sqrt(-1)` and `(-1)!`; both show controlled domain errors without console exceptions.
8. Inspect 1440px desktop and 375px mobile layouts, take screenshots, verify visible focus and no clipped/unnamed controls.

Expected: every check passes. Any failure returns to the affected implementation task; do not document unverified behavior as passing.

- [ ] **Step 3: Write concise usage documentation**

Replace the one-line `README.md` with:

````markdown
# qoder-program

A dependency-free scientific calculator built with HTML, CSS, and JavaScript.

## Run locally

```sh
python3 -m http.server 8000
```

Open `http://127.0.0.1:8000/` in a modern browser. ES modules require serving the page over HTTP rather than opening `index.html` through `file://`.

## Test

```sh
npm test
```

The calculator supports arithmetic, parentheses, powers, roots, logarithms, trigonometry in DEG/RAD modes, factorials, percentages, constants, and keyboard input.
````

- [ ] **Step 4: Inspect the final change set and commit documentation**

Run `git status --short`, `git diff`, and `git diff --cached`. Confirm there are no credentials, screenshots, temporary server files, or unrelated changes. Then run:

```bash
git add README.md docs/superpowers/plans/2026-11-16-scientific-calculator.md
git commit -m "Document scientific calculator usage"
```

- [ ] **Step 5: Independently review and push**

Review the complete `origin/main...main` diff against the spec, including parser security, error paths, accessibility, and all test evidence. After any findings are resolved and retested, push with `git push origin main` (never force). Verify the remote `main` SHA equals local `main`; if authentication or transport fails, report the exact blocker and retain the local commits.
