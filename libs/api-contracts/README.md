# @unmasqued/api-contracts

The shapes of the Unmasqued API: Zod schemas for request bodies, which the
API validates against, and TypeScript types for responses, which the web app
uses.

The package is TypeScript source with no build step. The API's compiled
JavaScript loads it through Node's type stripping, so:

- keep it to erasable syntax (no enums, namespaces or parameter properties;
  `erasableSyntaxOnly` enforces this), and
- keep it in one file, `src/index.ts`, until it needs more. Relative imports
  between files would need `.ts` suffixes, which the API's compiler rejects.

The web app should use `import type` for anything other than schemas it
actually runs, so Zod stays out of its bundle.
