# @unmasqued/api-contracts

The shapes of the Unmasqued API: Zod schemas for request bodies, which the
API validates against, and TypeScript types for responses, which the web app
uses.

The package is TypeScript source with no build step. The API's compiled
JavaScript loads it through Node's type stripping, so:

- keep it to erasable syntax (no enums, namespaces or parameter properties;
  `erasableSyntaxOnly` enforces this), and
- if it grows past one file, end relative imports in `.ts`, as
  `libs/legacy-import` does.

The web app should use `import type` for anything other than schemas it
actually runs, so Zod stays out of its bundle.
