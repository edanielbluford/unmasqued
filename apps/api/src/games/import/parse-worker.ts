// Runs in a worker thread, so parsing a large or hostile file can't block the
// API's event loop, and the parser can be stopped when it takes too long.
//
// Node runs this file directly in tests (as .ts) and compiled in production
// (as .js), so it keeps to syntax Node can strip types from and imports
// nothing from the API.
import { parentPort, workerData } from 'node:worker_threads';
import { detectGrapevineFormat, GrapevineFormatError, readGrapevineFile } from '@unmasqued/legacy-import';
import type { ParseResult } from './parse-result.ts';

const bytes = new Uint8Array(workerData as ArrayBuffer);
let result: ParseResult;
try {
  const encoding = detectGrapevineFormat(bytes).encoding === 'xml' ? 'xml' : 'binary';
  result = { ok: true, file: readGrapevineFile(bytes), encoding };
} catch (error) {
  result =
    error instanceof GrapevineFormatError
      ? { ok: false, reason: 'unreadable', message: error.message }
      : { ok: false, reason: 'crashed', message: error instanceof Error ? error.message : String(error) };
}
parentPort!.postMessage(result);
