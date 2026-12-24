/**
 * Sequential little-endian reader for files written by Visual Basic 6's
 * `Put #FileNum` statement in Binary mode, which is how Grapevine 2.395+
 * stores its `.gv3`, `.gex` and `.gvm` files.
 *
 * VB6 binary sizes:
 *   Integer, Boolean      2 bytes (Boolean True is -1, False is 0)
 *   Long, Enum            4 bytes
 *   Single                4 bytes (IEEE 754)
 *   Double, Date          8 bytes (Date is an OLE Automation date)
 *   String (via GetStrB)  Integer length prefix, then ANSI bytes
 */

export class GrapevineFormatError extends Error {
  readonly offset?: number;

  constructor(message: string, offset?: number) {
    super(offset === undefined ? message : `${message} (at byte ${offset})`);
    this.name = 'GrapevineFormatError';
    this.offset = offset;
  }
}

/** Milliseconds from the OLE Automation epoch (1899-12-30) to the Unix epoch. */
const OLE_EPOCH_OFFSET_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

/**
 * Convert an OLE Automation date (days since 1899-12-30, fractional part is
 * the time of day) to an ISO-8601 string. Grapevine's "no date" value is 0.
 * VB6 dates have no time zone, so the result is expressed as UTC wall time.
 */
export function oleDateToIso(value: number): string | null {
  if (value === 0 || !Number.isFinite(value)) {
    return null;
  }
  // Negative OLE dates count whole days backwards but the time forwards.
  const days = Math.trunc(value);
  const timeFraction = Math.abs(value - days);
  const ms = OLE_EPOCH_OFFSET_MS + days * MS_PER_DAY + Math.round(timeFraction * MS_PER_DAY);
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export class BinaryReader {
  private readonly view: DataView;
  private readonly decoder: TextDecoder;
  private position = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // VB6 writes strings in the system ANSI code page. Grapevine was used
    // almost entirely on Western-European Windows, i.e. Windows-1252.
    this.decoder = new TextDecoder('windows-1252');
  }

  get offset(): number {
    return this.position;
  }

  get remaining(): number {
    return this.bytes.byteLength - this.position;
  }

  get atEnd(): boolean {
    return this.remaining === 0;
  }

  private require(count: number, what: string): void {
    if (this.remaining < count) {
      throw new GrapevineFormatError(
        `Unexpected end of file while reading ${what}`,
        this.position,
      );
    }
  }

  /** VB6 Integer: signed 16-bit. */
  int16(): number {
    this.require(2, 'an Integer');
    const value = this.view.getInt16(this.position, true);
    this.position += 2;
    return value;
  }

  /** VB6 Long or Enum: signed 32-bit. */
  int32(): number {
    this.require(4, 'a Long');
    const value = this.view.getInt32(this.position, true);
    this.position += 4;
    return value;
  }

  /** VB6 Single: 32-bit float, rounded to drop float32 noise (e.g. 0.1). */
  single(): number {
    this.require(4, 'a Single');
    const value = this.view.getFloat32(this.position, true);
    this.position += 4;
    return Number.isInteger(value) ? value : Number(value.toPrecision(7));
  }

  /** VB6 Double: 64-bit float. */
  double(): number {
    this.require(8, 'a Double');
    const value = this.view.getFloat64(this.position, true);
    this.position += 8;
    return value;
  }

  /** VB6 Boolean: 16-bit, any non-zero value is True. */
  bool(): boolean {
    return this.int16() !== 0;
  }

  /** VB6 Date: an OLE Automation date stored as a Double. */
  date(): string | null {
    return oleDateToIso(this.double());
  }

  /**
   * A string written with Grapevine's PutStrB: Integer length, then bytes.
   * Windows line endings are normalised to "\n".
   */
  string(): string {
    const start = this.position;
    const length = this.int16();
    if (length < 0) {
      throw new GrapevineFormatError(`Invalid string length ${length}`, start);
    }
    this.require(length, `a ${length}-byte string`);
    const value = this.decoder.decode(this.bytes.subarray(this.position, this.position + length));
    this.position += length;
    return value.replace(/\r\n?/g, '\n');
  }

  /** A list count stored as an Integer. Grapevine loops `Do Until I = 0`. */
  count(what: string): number {
    const start = this.position;
    const value = this.int16();
    if (value < 0) {
      throw new GrapevineFormatError(`Invalid ${what} count ${value}`, start);
    }
    return value;
  }
}
