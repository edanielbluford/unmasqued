import type { GrapevineFile } from '@unmasqued/legacy-import';

/** What parse-worker sends back. */
export type ParseResult =
  | { readonly ok: true; readonly file: GrapevineFile; readonly encoding: 'binary' | 'xml' }
  | { readonly ok: false; readonly reason: 'unreadable' | 'crashed'; readonly message: string };
