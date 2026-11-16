import { CalculatorError, evaluate, formatResult } from './calculator.js';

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

const accessibleNames = {
  'AC': 'Clear all',
  '⌫': 'Backspace',
  '÷': 'Divide',
  '×': 'Multiply',
  '−': 'Minus',
  '+': 'Plus',
  '=': 'Equals',
  'sin': 'Sine',
  'cos': 'Cosine',
  'tan': 'Tangent',
  'ln': 'Natural logarithm',
  'log': 'Logarithm base 10',
  '√': 'Square root',
  'x²': 'Square',
  'xʸ': 'Power',
  'x!': 'Factorial',
  '%': 'Percent',
  '±': 'Toggle sign',
  'π': 'Pi',
  'e': "Euler's number"
};

const expressionNode = document.querySelector('#expression');
const resultNode = document.querySelector('#result');
const errorNode = document.querySelector('#error');
const angleModeNode = document.querySelector('#angle-mode');

let expression = '';
let angleUnit = 'deg';

function render() {
  expressionNode.textContent = expression || 'Enter an expression';
  errorNode.textContent = '';
}

function resetOutput() {
  resultNode.textContent = '0';
  errorNode.textContent = '';
}

const binaryOperators = new Set(['+', '-', '*', '/', '^']);

function appendValue(value) {
  const previous = expression.at(-1);

  if (binaryOperators.has(value) && binaryOperators.has(previous)) {
    // A minus after an operator that accepts a signed operand is unary;
    // every other trailing operator is replaced by the latest key press.
    const unaryMinus = value === '-' && ['*', '/', '^'].includes(previous);
    if (!unaryMinus) {
      expression = `${expression.slice(0, -1)}${value}`;
      return;
    }
  }

  // A constant e directly after a value reads as exponent notation to the
  // engine. Make the intended implicit multiplication explicit for button input.
  if (value === 'e' && /(?:[0-9πe)!%²]|\.)$/.test(expression)) {
    expression += '*e';
    return;
  }
  expression += value;
}

function edit(action, value = '') {
  if (action === 'clear') {
    expression = '';
  } else if (action === 'backspace') {
    expression = expression.slice(0, -1);
  } else if (action === 'sign') {
    if (!expression) {
      expression = '-';
    } else if (expression.startsWith('-(') && expression.endsWith(')')) {
      expression = expression.slice(2, -1);
    } else {
      expression = `-(${expression})`;
    }
  } else {
    appendValue(value);
  }
  resetOutput();
  render();
}

function calculate() {
  if (!expression) {
    resultNode.textContent = '0';
    errorNode.textContent = '';
    return;
  }
  try {
    resultNode.textContent = formatResult(evaluate(expression, { angleUnit }));
    errorNode.textContent = '';
  } catch (error) {
    if (error instanceof CalculatorError) {
      if (error.message === 'Expression is too complex' || error.message === 'Expression could not be evaluated') {
        console.warn(`Calculator recovered from ${error.code}: ${error.message}`);
      }
      resultNode.textContent = '—';
      errorNode.textContent = error.message;
      return;
    }
    console.error('Unexpected calculator failure', error);
    resultNode.textContent = '—';
    errorNode.textContent = 'Unexpected calculation error.';
  }
}

function renderKeys(containerId, keys) {
  const container = document.querySelector(containerId);
  for (const [label, value, action = 'insert', variant = ''] of keys) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.action = action;
    if (value !== null) button.dataset.insert = value;
    const classes = ['key'];
    if (variant) classes.push(`key--${variant}`);
    if (label === '0') classes.push('key--zero');
    button.className = classes.join(' ');
    button.setAttribute('aria-label', accessibleNames[label] ?? label);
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

angleModeNode.addEventListener('click', (event) => {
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
