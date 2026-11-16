// Scientific expression engine. Public surface is intentionally limited to
// CalculatorError, evaluate and formatResult; parsing builds a tree and
// evaluateTree walks it separately, so no expression text is ever executed.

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

// Parsing and evaluation recurse, so input size is capped before either runs.
// MAX_EXPRESSION_LENGTH also bounds the tokenizer's per-character slicing; the
// worst accepted input (3999 tokens) measures ~13ms on node v26.
// Measured envelope: operator chains work up to 1999 operators (3999 tokens), so
// the token ceiling covers that shape, but paren nesting overflows the stack
// around 1751-1999 levels (3503-3999 tokens), i.e. inside this budget, and the
// exact overflow point shifts with ambient stack usage. The ceilings are
// therefore a deterministic pre-filter for pathological input, not a depth
// promise; the RangeError normalization in evaluate() is what guarantees a
// controlled error for deep input that slips under them.
const MAX_EXPRESSION_LENGTH = 10000;
const MAX_TOKEN_COUNT = 4000;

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
      // `1e+2` would otherwise lex as 1*e+2 and silently return a wrong number,
      // and formatResult() can emit this shape for very large results.
      if (/^[eE][+-]?\d/.test(rest.slice(number[0].length))) fail('Scientific notation is not supported');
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

function factorial(value) {
  if (!Number.isInteger(value) || value < 0) fail('Factorial needs a non-negative integer', 'MATH_DOMAIN');
  let result = 1;
  // The loop runs to `value`, which is only bounded by the integer check, so it
  // must stop as soon as the accumulator overflows: otherwise the work grows
  // linearly with the argument (1000000000! blocked the thread for ~3.5s) and a
  // 25-digit argument would hang the page. Overflow is monotonic under
  // multiplication by growing positive integers, so this cannot reject a value
  // that would otherwise have come back finite (170! stays finite).
  for (let n = 2; n <= value; n += 1) {
    result *= n;
    if (!Number.isFinite(result)) fail('Result is not finite', 'NON_FINITE');
  }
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

export function evaluate(expression, options = {}) {
  // Validate the options value before destructuring: destructuring null throws
  // TypeError, and primitives/strings silently select DEG.
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    fail('Options must be an object');
  }
  const { angleUnit = 'deg' } = options;
  if (angleUnit !== 'deg' && angleUnit !== 'rad') fail('Invalid angle unit', 'INVALID_ANGLE_UNIT');
  if (typeof expression !== 'string') fail('Expression must be text');
  if (expression.length > MAX_EXPRESSION_LENGTH) fail('Expression is too complex');
  let result;
  // The only error boundary: anything the recursive parser or evaluator throws
  // that is not already a controlled CalculatorError becomes a readable one.
  try {
    const tokens = tokenize(expression);
    if (tokens.length > MAX_TOKEN_COUNT) fail('Expression is too complex');
    const tree = new Parser(tokens).parse();
    result = evaluateTree(tree, angleUnit);
  } catch (error) {
    if (error instanceof CalculatorError) throw error;
    if (error instanceof RangeError || error?.name === 'InternalError') fail('Expression is too complex');
    fail('Expression could not be evaluated');
  }
  if (!Number.isFinite(result)) fail('Result is not finite', 'NON_FINITE');
  return result;
}

export function formatResult(value) {
  if (!Number.isFinite(value)) fail('Result is not finite', 'NON_FINITE');
  if (Object.is(value, -0)) return '0';
  return String(Number.parseFloat(value.toPrecision(12)));
}
