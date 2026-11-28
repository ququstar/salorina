# Third-party notices

This plugin bundles:

- **three.js r158** — <https://threejs.org> — MIT License.
  Vendored as `src/vendor/three.cjs` (the official `build/three.min.js` UMD
  build, renamed only so the bundler treats it as CommonJS). r158 is pinned
  because three.js dropped UMD builds after that generation, and a classic
  script is the only form that works inside this app's plugin packaging.

The appearance of the stage (`src/look.ts`) and everything else in `src/` is
original work, licensed AGPL-3.0-only with the application.
