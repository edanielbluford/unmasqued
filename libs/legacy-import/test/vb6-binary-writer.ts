/**
 * Test helper: writes values the way VB6 `Put #FileNum` does in Binary mode,
 * so tests can build Grapevine files that exercise every branch of the reader.
 */
export class Vb6BinaryWriter {
  private readonly chunks: number[] = [];

  private push(bytes: ArrayBuffer): this {
    this.chunks.push(...new Uint8Array(bytes));
    return this;
  }

  int16(value: number): this {
    const buffer = new ArrayBuffer(2);
    new DataView(buffer).setInt16(0, value, true);
    return this.push(buffer);
  }

  int32(value: number): this {
    const buffer = new ArrayBuffer(4);
    new DataView(buffer).setInt32(0, value, true);
    return this.push(buffer);
  }

  single(value: number): this {
    const buffer = new ArrayBuffer(4);
    new DataView(buffer).setFloat32(0, value, true);
    return this.push(buffer);
  }

  double(value: number): this {
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0, value, true);
    return this.push(buffer);
  }

  /** VB6 Boolean: True is -1. */
  bool(value: boolean): this {
    return this.int16(value ? -1 : 0);
  }

  /** An OLE Automation date for a UTC calendar date. */
  date(year: number, month: number, day: number): this {
    return this.double((Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000);
  }

  /** Grapevine's PutStrB: Integer length then Windows-1252 bytes (ASCII + a few extras here). */
  string(value: string): this {
    const bytes = [...value].map((char) => WINDOWS_1252_EXTRAS[char] ?? char.charCodeAt(0));
    this.int16(bytes.length);
    this.chunks.push(...bytes);
    return this;
  }

  traitList(name: string, traits: [string, string, string][] = [], negative = false): this {
    this.string(name).bool(true).bool(false).bool(negative).int32(1).int16(traits.length);
    for (const [traitName, value, note] of traits) {
      this.string(traitName).string(value).string(note);
    }
    return this;
  }

  /** Experience with no history. */
  experience(unspent: number, earned: number): this {
    return this.single(unspent).single(earned).int16(0);
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.chunks);
  }
}

const WINDOWS_1252_EXTRAS: Record<string, number> = { '’': 0x92, '€': 0x80, é: 0xe9 };

/** Start a binary exchange file at the given data version. */
export function exchangeHeader(version: number): Vb6BinaryWriter {
  const writer = new Vb6BinaryWriter().string('GVBE').double(version);
  if (version >= 2.395) writer.int16(0); // no calendar
  if (version >= 2.397) writer.int16(0).int16(0).int16(0); // no APR settings, awards, templates
  return writer;
}

/** Write the empty entity lists from queries to rumors. */
export function emptyTail(writer: Vb6BinaryWriter): Vb6BinaryWriter {
  for (let i = 0; i < 7; i++) writer.int16(0);
  return writer;
}
