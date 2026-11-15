# Scientific Calculator Web Page Design

Date: 2026-11-16
Status: Approved in conversation; pending written-spec review

## Goal

Add a polished scientific calculator web page to the currently empty static-site repository, verify its calculation logic and real browser interactions, and deliver it on the `main` branch.

## Non-goals

- No backend, accounts, persistence, calculation history, or arbitrary-precision math.
- No `eval`, `new Function`, third-party runtime libraries, or build step.
- No GitHub Pages enablement or public URL in this task.
- No changes to the existing `master` branch.

## User experience and visual design

The page uses a dark technical visual style with cyan-blue accents, a large expression/result display, rounded controls, and visible keyboard focus. Real `<button>` elements and accessible names are used throughout; the result and error message are announced through a live region.

On desktop, scientific and basic keypad sections sit side by side. On narrow screens, they collapse into a compact grid without horizontal page overflow. The interface supports pointer input and keyboard input.

Supported operations:

- Decimal numbers, sign toggle, addition, subtraction, multiplication, and division.
- Parentheses and implicit multiplication such as `2π` and `2(3+4)`.
- Postfix percent, factorial, and square; explicit exponentiation with `^`.
- `sqrt`, `sin`, `cos`, `tan`, `ln`, and `log` functions.
- Constants `π` and `e`.
- `DEG`/`RAD` mode for trigonometric functions.
- `AC`, backspace, and equals controls.

The display shows the current expression and evaluation result. Invalid input produces a readable error without clearing the expression or crashing the page.

## Architecture and data flow

The expression engine is a pure ES module, independent of the DOM. It exports `evaluate(expression, { angleUnit = 'deg' })`, which returns a finite number, and `formatResult(value)`, which returns the display string. `angleUnit` is either `deg` or `rad`. Evaluation failures throw a controlled `CalculatorError` with a stable error code and readable message. The UI module translates button and keyboard events into expression edits, invokes the engine only when evaluation is requested, catches `CalculatorError`, and renders output using `textContent`.

The engine has three internal stages:

1. Tokenize numbers, identifiers, operators, parentheses, and postfix tokens.
2. Parse with recursive descent into an expression tree.
3. Evaluate the tree using the selected angle unit.

Operator rules:

- Addition and subtraction have the lowest precedence.
- Multiplication, division, and implicit multiplication follow.
- Unary signs bind less tightly than exponentiation, so `-2^2 = -4`.
- Exponentiation is right associative, so `2^3^2 = 512`, and negative exponents are supported.
- Postfix percent, factorial, and square bind to the preceding primary expression.
- Percent means division by 100; it does not use context-dependent basic-calculator percentage rules.

Factorial accepts non-negative integers only and defines `0! = 1`. Trigonometric inputs are interpreted in the selected angle unit. Evaluation uses JavaScript double-precision numbers. Display formatting removes common floating-point tails with a documented significant-digit limit; it does not claim arbitrary precision.

## Error handling

The engine rejects illegal characters, incomplete expressions, unexpected tokens, mismatched parentheses, division by zero, negative square roots, logarithms of non-positive values, invalid factorial operands, and all non-finite results. It throws `CalculatorError` for these failures; the UI catches that error type and shows its short user-readable message. The UI never injects expression text as HTML.

## Files

- `index.html`: semantic page structure and calculator controls.
- `assets/styles.css`: theme, responsive layout, focus, and error states.
- `assets/calculator.js`: tokenizer, parser, evaluator, and result formatting.
- `assets/app.js`: DOM events, expression state, keyboard support, and rendering.
- `tests/calculator.test.js`: dependency-free Node test suite.
- `package.json`: ESM declaration and `npm test` script; no dependencies.
- `README.md`: local-server and test instructions.

## Verification

Unit tests cover arithmetic precedence, right-associative powers, unary signs, implicit multiplication, every scientific function, both angle units, constants, postfix operators, formatting, and every documented error category.

Browser acceptance uses a local static server and Chromium. It verifies real pointer clicks and keyboard input, display updates, `DEG`/`RAD` behavior, clear/backspace, recoverable errors, accessible controls, console cleanliness, and desktop/mobile layouts. A screenshot is inspected for visual defects. There is no repository CI, so no CI-pass claim is made.

## Delivery and acceptance

After verification, inspect the final diff, create a concise implementation commit, push only to `main`, and verify the remote branch SHA. The page is accepted when its documented operations work in a real browser, the unit and interaction checks pass, no unrelated files are changed, and the remote `main` branch contains the delivered commit. Push credentials or network failures are reported as delivery blockers rather than described as success.
