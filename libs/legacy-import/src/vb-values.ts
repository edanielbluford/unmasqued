/**
 * Parsing of numbers and dates that VB6 wrote as text with `CStr`, whose
 * format follows the Windows locale of the computer that saved the file.
 */

import { oleDateToIso } from './binary-reader.ts';

/**
 * Parse a number written by VB6 `CStr`, which uses the Windows locale's
 * decimal separator. Accepts "2.5" and "2,5".
 */
export function parseVbNumber(text: string): number | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const normalised = trimmed.includes('.') ? trimmed : trimmed.replace(',', '.');
  const value = Number(normalised);
  return Number.isFinite(value) ? value : undefined;
}

const DATE_PATTERN =
  /^(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?)?$/i;
const TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i;

function hours24(hour: number, meridiem: string | undefined): number {
  if (!meridiem) return hour;
  const pm = meridiem.toLowerCase().startsWith('p');
  if (hour === 12) return pm ? 12 : 0;
  return pm ? hour + 12 : hour;
}

/** Two-digit years follow the VB6 / OLE window: 00-29 is 20xx, 30-99 is 19xx. */
function fullYear(year: string): number {
  const value = Number(year);
  if (year.length > 2) return value;
  return value < 30 ? 2000 + value : 1900 + value;
}

/**
 * Parse a date written by VB6 `CStr(Date)`. The format depends on the
 * Windows locale of the computer that saved the file, so this accepts
 * month-first (US), day-first and year-first dates. A date like 03/04/2005
 * that fits both orders is read month-first, as Grapevine was a US program,
 * unless it uses dots, which only day-first locales write.
 */
export function parseVbDate(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const time = TIME_PATTERN.exec(trimmed);
  if (time) {
    // CStr omits the date part when it is the OLE zero date.
    const fraction =
      (hours24(Number(time[1]), time[4]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) /
      86_400;
    return fraction === 0 ? null : oleDateToIso(fraction);
  }

  const match = DATE_PATTERN.exec(trimmed);
  if (match) {
    const [, a, separator, b, c, hh, mm, ss, meridiem] = match;
    let year: number, month: number, day: number;
    if (a!.length === 4) {
      [year, month, day] = [Number(a), Number(b), Number(c)];
    } else {
      const first = Number(a);
      const second = Number(b);
      year = fullYear(c!);
      const dayFirst = first > 12 || (second <= 12 && separator === '.');
      [month, day] = dayFirst ? [second, first] : [first, second];
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const ms = Date.UTC(
      year,
      month - 1,
      day,
      hh ? hours24(Number(hh), meridiem) : 0,
      mm ? Number(mm) : 0,
      ss ? Number(ss) : 0,
    );
    const date = new Date(ms);
    // Reject dates such as 31 February that Date.UTC silently rolls over.
    if (date.getUTCDate() !== day) return null;
    return date.toISOString();
  }

  // Free text such as "March 14, 1999". Date.parse reads it as local time;
  // keep the wall-clock values and express them in UTC like every other date.
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  const local = new Date(parsed);
  return new Date(
    Date.UTC(
      local.getFullYear(),
      local.getMonth(),
      local.getDate(),
      local.getHours(),
      local.getMinutes(),
      local.getSeconds(),
    ),
  ).toISOString();
}
