# Charts

One fence, spec in, picture out. The teacher writes:

````
```chart
{
  "title": "x³ − 3x",
  "x": { "min": -3, "max": 3, "label": "x" },
  "series": [{ "fn": "x^3 - 3*x", "label": "f(x)", "color": "accent" }],
  "annotations": [{ "at": [1, -2], "text": "local minimum" }]
}
```
````

The host draws axes, a 1/2/5 tick ladder, curves sampled from the expression,
points, bars and annotations — in the app's own theme colors.

## Why a fence and not a code editor

A fence body is a **JSON spec, never code**: there is no field for a script,
and the only expression language is the whitelisted one (`x`, numbers,
`+ - * / ^`, parentheses, `sin cos tan asin acos atan sinh cosh tanh exp ln log
sqrt abs floor ceil round sign`, `pi e tau`). A model that wants to hand-roll an
axis has nowhere to put it; anything that looks like code or markup is refused
with a sentence it can act on. That is the whole design: **you cannot hand-roll
what you cannot express.**

Everything outside this grammar — a genuine simulation, a parameter sweep, an
instrument the learner operates — belongs to the `demo` tool, which builds a
real document and tests it headlessly.

## Bounds

| What | Cap |
| --- | --- |
| series | 4 |
| points / bars per series | 400 |
| annotations | 12 |
| expression | 200 characters |

## Fields

- `title`, `x.label`, `y.label` — plain text
- `x` / `y` — `{ min, max }`; omitted bounds are inferred from the data
- `grid` — `false` draws the frame only
- `series[]` — exactly one of `fn` / `points: [[x,y], …]` / `bars: [[x,height], …]`, plus optional `label`, `color` (`accent muted warm cool ink`), `dashed`
- `annotations[]` — `{ "at": [x, y], "text": "…" }`
- `reveal` — `true` (house timing) or `{ "duration": seconds, "stagger": seconds }`: the picture appears in **reading order** — frame, grid, each series, then the marks that name what landed. Off by default, and skipped entirely for a learner whose system asks for reduced motion. Use it when the *order* is the lesson (a construction being built); leave it off for a picture the learner is looking up.

## License

AGPL-3.0-only, same as the application.
