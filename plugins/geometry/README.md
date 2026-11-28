# Geometry

A fence that builds a **live construction**, not a picture.

````
```geometry
{
  "title": "垂心：三条高交于一点",
  "view": { "x": [-6, 6], "y": [-5, 5] },
  "elements": [
    { "type": "point", "name": "A", "at": [-4, -2] },
    { "type": "point", "name": "B", "at": [4, -2] },
    { "type": "point", "name": "C", "at": [1, 4] },
    { "type": "polygon", "points": ["A", "B", "C"] },
    { "type": "perpendicular", "from": "C", "to": "AB", "name": "h_c" },
    { "type": "segment", "from": "A", "to": "B" }
  ]
}
```
````

Drag `A`, `B` or `C` and every construct follows. That is the whole point: a
construction that stops being true when a point moves was a drawing.

## Why a fence and not a code editor

The body is a **JSON spec, never code** — a closed vocabulary of element kinds
and fields, references resolved in order (you cannot intersect two things that
do not exist yet), names unique, counts capped. Anything that looks like code
or markup is refused with a sentence the model can act on.

## Element kinds

| Kind | Fields | Notes |
| --- | --- | --- |
| `point` | `name`, `at: [x,y]`, `fixed?`, `color?` | free and draggable — use it only for what nothing depends on |
| `glider` | `name`, `on` (line/segment/circle), `at: [x,y]` | a point BOUND to the curve: drag it and it stays on it. This is how almost every construction starts |
| `segment` | `from`, `to`, `color?`, `dashed?` | between two points |
| `line` | `from`, `to` | the infinite line through them |
| `circle` | `center`, `through` *or* `radius`, `color?`, `dashed?` | |
| `polygon` | `points: [3+]`, `color?` | filled outline |
| `midpoint` | `of: [a, b]`, `name` | |
| `intersection` | `of: [a, b]`, `name`, `index?` | `index` picks which crossing |
| `perpendicular` | `from` (point), `to` (line/segment), `name?` | |
| `parallel` | `from` (point), `to` (line/segment), `name?` | |
| `angle` | `points: [arm, vertex, arm]`, `name?` | drawn arc + label |
| `text` | `at: [x,y]`, `text` | plain label |

Optional top level: `title`, `view: { "x": [min,max], "y": [min,max] }`.

## Bounds

60 elements per board, 12-character names, coordinates within ±10 000.

## License

AGPL-3.0-only. Bundles **JSXGraph 1.14.3** (MIT) — see `THIRD-PARTY.md`.
