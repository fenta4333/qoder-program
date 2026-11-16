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

test('scientific notation is rejected instead of miscomputed', () => {
  for (const expression of ['1e+2', '1e-2']) {
    assert.throws(() => evaluate(expression), { code: 'INVALID_EXPRESSION' });
  }
  const displayed = formatResult(evaluate('170!'));
  assert.match(displayed, /e[+-]\d+$/, `formatter did not emit exponent notation: ${displayed}`);
  assert.throws(() => evaluate(displayed), { code: 'INVALID_EXPRESSION' });
});

test('pathologically deep expressions return a controlled error', () => {
  const deep = '('.repeat(20000) + '1' + ')'.repeat(20000);
  assert.throws(() => evaluate(deep), (error) => {
    assert.ok(error instanceof CalculatorError, `leaked ${error.name}: ${error.message}`);
    assert.equal(error.code, 'INVALID_EXPRESSION');
    return true;
  });
});

test('options must be an object', () => {
  for (const options of [null, false, 0, 'deg', []]) {
    assert.throws(() => evaluate('1', options), { code: 'INVALID_EXPRESSION' });
  }
  assert.equal(evaluate('1'), 1);
  assert.equal(evaluate('1', undefined), 1);
  closeTo(evaluate('cos(0)', { angleUnit: 'deg' }), 1);
  closeTo(evaluate('cos(0)', { angleUnit: 'rad' }), 1);
  assert.throws(() => evaluate('1', { angleUnit: 'grad' }), { code: 'INVALID_ANGLE_UNIT' });
});

// node:test cannot interrupt a synchronous test body, so the timeout option is
// only a hint; the real guard is the elapsed bound below. The magnitude is
// deliberately 1e9 rather than something unbounded: with a broken (unguarded)
// implementation the assertion itself must still finish so CI cannot wedge.
test('oversized factorial is bounded instead of blocking the thread', { timeout: 250 }, () => {
  const start = process.hrtime.bigint();
  assert.throws(() => evaluate('1000000000!'), { code: 'NON_FINITE' });
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(
    elapsedMs < 250,
    `1000000000! took ${elapsedMs.toFixed(0)}ms; the overflow guard must stop the loop after ~171 iterations`,
  );
  assert.ok(Number.isFinite(evaluate('170!')), '170! must stay finite');
});
