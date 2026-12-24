import { Inject, Injectable, Logger } from '@nestjs/common';
import type { GrapevineFile } from '@unmasqued/legacy-import';
import { Worker } from 'node:worker_threads';
import type { ParseResult } from './parse-result.js';

/** Injection token for {@link ParserSettings}; tests replace it. */
export const PARSER_SETTINGS = Symbol('PARSER_SETTINGS');

export interface ParserSettings {
  /** How long one file may take before the worker is stopped. */
  readonly timeoutMs: number;
  /** Files parsed at once; more are turned away rather than queued. */
  readonly maxConcurrent: number;
  /** Heap limit for each worker. */
  readonly maxHeapMb: number;
}

export const DEFAULT_PARSER_SETTINGS: ParserSettings = {
  timeoutMs: 20_000,
  maxConcurrent: 2,
  maxHeapMb: 1024,
};

export type ParseFailure =
  | { readonly failure: 'unreadable'; readonly message: string }
  | { readonly failure: 'timedOut' }
  | { readonly failure: 'busy' };

export interface ParsedFile {
  readonly file: GrapevineFile;
  readonly encoding: 'binary' | 'xml';
}

// Tests run the TypeScript source; the built API runs the compiled worker.
const WORKER_URL = new URL(
  import.meta.url.endsWith('.ts') ? './parse-worker.ts' : './parse-worker.js',
  import.meta.url,
);

/** Parses Grapevine files in worker threads, with a time limit. */
@Injectable()
export class GrapevineParser {
  private readonly logger = new Logger(GrapevineParser.name);
  private running = 0;

  constructor(@Inject(PARSER_SETTINGS) private readonly settings: ParserSettings) {}

  async parse(bytes: Uint8Array): Promise<ParsedFile | ParseFailure> {
    if (this.running >= this.settings.maxConcurrent) return { failure: 'busy' };
    this.running += 1;
    try {
      return await this.runWorker(bytes);
    } finally {
      this.running -= 1;
    }
  }

  private runWorker(bytes: Uint8Array): Promise<ParsedFile | ParseFailure> {
    // The worker gets its own copy, so the caller can still hash the upload.
    // (Buffer#slice would share Node's buffer pool, which can't be transferred.)
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Promise((resolve) => {
      const worker = new Worker(WORKER_URL, {
        workerData: copy.buffer,
        transferList: [copy.buffer],
        resourceLimits: { maxOldGenerationSizeMb: this.settings.maxHeapMb },
      });
      let settled = false;
      const finish = (result: ParsedFile | ParseFailure) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        resolve(result);
      };
      const timer = setTimeout(() => {
        this.logger.warn(`Stopped parsing a file after ${this.settings.timeoutMs} ms`);
        finish({ failure: 'timedOut' });
      }, this.settings.timeoutMs);

      worker.once('message', (result: ParseResult) => {
        if (result.ok) {
          finish({ file: result.file, encoding: result.encoding });
        } else {
          if (result.reason === 'crashed') this.logger.error(`The Grapevine parser failed: ${result.message}`);
          finish({
            failure: 'unreadable',
            message: result.reason === 'unreadable' ? result.message : "The file couldn't be read.",
          });
        }
      });
      // Running out of memory, for example. The message never includes file contents.
      worker.once('error', (error: Error) => {
        this.logger.error(`The Grapevine parser stopped: ${error.message}`);
        finish({ failure: 'unreadable', message: "The file couldn't be read." });
      });
      worker.once('exit', () => finish({ failure: 'unreadable', message: "The file couldn't be read." }));
    });
  }
}
