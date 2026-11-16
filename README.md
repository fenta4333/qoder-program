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
