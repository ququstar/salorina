# Third-party notices

This plugin bundles:

- **JSXGraph 1.14.3** — <https://jsxgraph.org> — MIT License.
  Vendored as `src/vendor/jsxgraph.js` (the official `distrib/jsxgraphcore.js`
  build). It is vendored rather than fetched from a CDN because this
  application is offline-first: a construction that needs the network is a
  construction that breaks on a train.

Everything else in `src/` is original work, licensed AGPL-3.0-only with the
application.
