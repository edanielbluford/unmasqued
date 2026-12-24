# @unmasqued/legacy-import

Reads data files from Grapevine, the VB6 LARP administration program
(version 3.01 source in `gv-source-code/`), into typed TypeScript objects.
The library has no runtime dependencies and runs in browsers and in Node.

## What it reads

| Format | Extensions | Notes |
| --- | --- | --- |
| Binary game file (`GVBG`) | `.gv3` | Chronicle settings, calendar, XP awards, templates, action/plot/rumor settings and all entities |
| Binary exchange file (`GVBE`) | `.gex` | The subset of entities a Grapevine user chose to export |
| XML game or exchange file | `.gv3`, `.gex` | Same data; game files are recognized by their chronicle settings |

Entities: players, characters of all 12 types (Vampire, Werewolf, Mortal,
Changeling, Wraith, Mage, Fera, Various, Mummy, Kuei-jin, Hunter, Demon),
queries, items, rotes, locations, actions, plots and rumors.

The importer doesn't read the following. Each one raises a `GrapevineFormatError`
with a message suitable for end users:

- Menu files (`.gvm`).
- Grapevine 2.3 and older text formats. Open and save these in Grapevine 3 first.
- Files from a data version newer than 3.

## Usage

```ts
import { readGrapevineFile, GrapevineFormatError } from '@unmasqued/legacy-import';

const file = readGrapevineFile(new Uint8Array(await blob.arrayBuffer()));
for (const character of file.characters) {
  if (character.race === 'vampire') {
    console.log(character.name, character.clan, character.blood.temporary);
  }
}
```

The model is in [`src/model.ts`](./src/model.ts). Dates are ISO-8601 strings
in UTC, or `null` where Grapevine stored no date. Grapevine dates have no
time zone, so the UTC value is the wall-clock time Grapevine showed.

## Writing code in this package

The package is TypeScript source with no build step. The web app bundles it,
and the API loads it in Node (in a worker thread, to parse uploads) through
Node's type stripping. So:

- relative imports end in `.ts` (`from './binary-reader.ts'`), which Node
  needs; the API and web app compile with `rewriteRelativeImportExtensions`
  so their own builds accept this;
- only erasable syntax: no enums, namespaces or constructor parameter
  properties (`erasableSyntaxOnly` enforces this);
- type-only imports say `import type` (`verbatimModuleSyntax` enforces this).

## How it relates to the VB6 source

- `src/read-binary.ts` ports each class's `InputFromBinary` routine in the
  same field order, including every `Version >=` branch. The binary format
  has no lengths or markers, so one misread field corrupts the rest of the
  file. Keep these functions in lockstep with the VB6 code.
- `src/read-xml.ts` ports each `InputFromFile(XML)` routine. Grapevine leaves
  out attributes that hold their default value, so each accessor carries the
  VB6 default.
- VB6 wrote XML dates and numbers with `CStr`, which follows the Windows
  locale. `src/vb-values.ts` accepts month-first, day-first and ISO dates, and
  decimal commas. An ambiguous date such as `03/04/2005` is read month-first.

## Tests

```powershell
npm ci
npm test
npm run typecheck
```

The tests read real Grapevine files from `tests/fixtures/grapevine/`: the
sample exchange files shipped with Grapevine 3.01, and `Luther.gex` from the
iGrapevine project. They also build a synthetic file for every character type
from the field order of the VB6 `OutputToBinary` routines, so the reader is
checked against Grapevine's writer, not against itself.
