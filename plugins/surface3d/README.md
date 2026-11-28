# Surface 3D

A rotatable surface from a function of two variables — for the cases where the
third dimension *is* the point: gradients and tangent planes, saddle points,
polar surfaces, what "steepest ascent" means.

````
```surface3d
{
  "title": "鞍点",
  "surface": { "fn": "x^2 - y^2", "x": [-2, 2], "y": [-2, 2], "resolution": 48 },
  "colorBy": "height"
}
```
````

Drag to turn, scroll to zoom.

## Why a fence

The teacher hands over a **function and its bounds**. The stage — camera,
lights, background, grid, material, colour ramp, resize, disposal — belongs to
the host (`stage.ts`), and its **appearance belongs to `look.ts`** and to
nobody else. A scene written per lesson is a different scene every lesson.

## Fields

| Field | Meaning |
| --- | --- |
| `title` | optional caption above the canvas |
| `surface.fn` | expression of `x`, `y` and `r` — numbers, `+ - * / ^`, parentheses, `sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt abs floor ceil round sign`, constants `pi e tau` |
| `surface.x`, `surface.y` | `[min, max]` bounds of the parameter rectangle |
| `surface.resolution` | grid per axis, 12–64 (default 48) |
| `colorBy` | `"height"` (ramp) or `"none"` (single colour) |
| `view.from` | optional starting camera position, e.g. `[1.6, 1.1, 1.8]` |

Everything that looks like code or markup is refused with a sentence the model
can act on; so is a function that is never finite on the rectangle.

## Constraints on the look

`look.ts` may change freely, but must keep: no external assets, a single render
pass (no bloom/DOF/SSAO), support for both themes, at most four lights, and
60 fps at a 48×48 grid on integrated graphics.

## License

AGPL-3.0-only. Bundles **three.js r158** (MIT) — see `THIRD-PARTY.md`.
