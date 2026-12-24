import { GrapevineFormatError } from './binary-reader.ts';
import type { GrapevineFile, GrapevineFileKind } from './model.ts';
import { readBinaryFile } from './read-binary.ts';
import { readXmlFile } from './read-xml.ts';

export type GrapevineFormat =
  | { kind: GrapevineFileKind; encoding: 'binary' }
  | { kind: GrapevineFileKind | 'unknown'; encoding: 'xml' }
  | { kind: 'menu'; encoding: 'binary' }
  | { kind: 'legacyText' | 'unknown'; encoding: 'text' };

const BINARY_HEADERS: Record<string, 'game' | 'exchange' | 'menu'> = {
  GVBG: 'game',
  GVBE: 'exchange',
  GVBM: 'menu',
};

const UTF8_BOM = [0xef, 0xbb, 0xbf];

/**
 * Grapevine wrote XML in the Windows ANSI code page (almost always
 * Windows-1252) without declaring it, but a file edited or re-saved by other
 * tools may be UTF-8. Text that is valid UTF-8 is read as UTF-8: plain ASCII
 * reads the same either way, and Windows-1252 text with accented letters is
 * almost never valid UTF-8.
 */
function decodeText(bytes: Uint8Array): string {
  if (UTF8_BOM.every((byte, index) => bytes[index] === byte)) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Identify a Grapevine file from its first bytes, the same way
 * Root.DetectFileFormat does, without parsing it.
 */
export function detectGrapevineFormat(bytes: Uint8Array): GrapevineFormat {
  if (bytes.byteLength >= 6 && bytes[0] === 4 && bytes[1] === 0) {
    const header = String.fromCharCode(...bytes.subarray(2, 6));
    const kind = BINARY_HEADERS[header];
    if (kind) return { kind, encoding: 'binary' };
  }
  const start = decodeText(bytes.subarray(0, 512)).trimStart();
  if (start.startsWith('<?xml')) {
    return { kind: 'unknown', encoding: 'xml' };
  }
  if (start.startsWith('<-Grapevine') || start.startsWith('<-Exchange File')) {
    return { kind: 'legacyText', encoding: 'text' };
  }
  return { kind: 'unknown', encoding: 'text' };
}

export interface ReadOptions {
  /**
   * Allow bytes after the last record of a binary file. Grapevine never
   * writes any, so by default they are treated as a sign the file was misread.
   */
  allowTrailingData?: boolean;
  /**
   * Whether an XML file is a game or an exchange file. Both share the same
   * root element; by default this is inferred from the game-only settings.
   */
  xmlKind?: GrapevineFileKind;
}

/**
 * Parse a Grapevine game (`.gv3`) or exchange (`.gex`) file, in either the
 * binary or the XML format Grapevine 3 can save.
 *
 * @throws GrapevineFormatError if the file is not a supported Grapevine
 *   game or exchange file, or its contents cannot be read.
 */
export function readGrapevineFile(
  data: Uint8Array | ArrayBuffer,
  options: ReadOptions = {},
): GrapevineFile {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const format = detectGrapevineFormat(bytes);

  if (format.encoding === 'xml') {
    return readXmlFile(decodeText(bytes), options.xmlKind);
  }

  switch (format.kind) {
    case 'game':
    case 'exchange': {
      const { file, reader } = readBinaryFile(bytes, format.kind);
      if (!reader.atEnd && !options.allowTrailingData) {
        throw new GrapevineFormatError(
          `The file has ${reader.remaining} unexpected bytes after the last record; it may be damaged or from an unsupported Grapevine version.`,
          reader.offset,
        );
      }
      return file;
    }
    case 'menu':
      throw new GrapevineFormatError(
        'This is a Grapevine menu file (.gvm), not a game or exchange file.',
      );
    case 'legacyText':
      throw new GrapevineFormatError(
        'This file is from Grapevine 2.3 or earlier, which is not supported. Open and save it in Grapevine 3 first.',
      );
    default:
      throw new GrapevineFormatError('This is not a Grapevine game or exchange file.');
  }
}
