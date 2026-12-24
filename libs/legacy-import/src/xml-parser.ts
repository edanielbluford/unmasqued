/**
 * A small XML parser for the subset Grapevine writes: elements, attributes,
 * text, CDATA sections and comments. It runs in browsers and Node without a
 * DOM and is lenient in the same ways as Grapevine's own XMLReaderClass:
 *
 *  - attribute names are case-insensitive (VB6 Collection keys), and the
 *    first of any duplicate attributes wins;
 *  - only the five predefined entities and numeric character references are
 *    decoded; anything else is left as written;
 *  - a mismatched closing tag closes the innermost matching open element.
 */

import { GrapevineFormatError } from './binary-reader.ts';

export interface XmlElement {
  /** Lower-cased element name. */
  name: string;
  /** Attribute values keyed by lower-cased attribute name. */
  attributes: ReadonlyMap<string, string>;
  children: XmlNode[];
}

export interface XmlText {
  text: string;
  cdata: boolean;
}

export type XmlNode = XmlElement | XmlText;

export const isElement = (node: XmlNode): node is XmlElement => 'name' in node;

const ENTITY = /&(#x[0-9a-f]+|#[0-9]+|quot|apos|lt|gt|amp);/gi;

function decodeEntities(text: string): string {
  return text.replace(ENTITY, (whole, ref: string) => {
    const lower = ref.toLowerCase();
    if (lower.startsWith('#x')) return safeCodePoint(Number.parseInt(lower.slice(2), 16), whole);
    if (lower.startsWith('#')) return safeCodePoint(Number.parseInt(lower.slice(1), 10), whole);
    return { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }[lower] ?? whole;
  });
}

function safeCodePoint(code: number, fallback: string): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

const NAME = /[^\s/>=]+/y;
const SPACE = /\s*/y;

/** Parse an XML document and return its root element. */
export function parseXml(source: string): XmlElement {
  const root: XmlElement = { name: '#document', attributes: new Map(), children: [] };
  const stack: XmlElement[] = [root];
  let i = 0;

  const fail = (message: string): never => {
    const line = source.slice(0, i).split('\n').length;
    throw new GrapevineFormatError(`Malformed XML on line ${line}: ${message}`);
  };

  const current = () => stack[stack.length - 1]!;

  while (i < source.length) {
    const lt = source.indexOf('<', i);
    const textEnd = lt === -1 ? source.length : lt;
    if (textEnd > i) {
      const text = source.slice(i, textEnd);
      if (text.trim()) {
        current().children.push({ text: decodeEntities(text), cdata: false });
      }
      i = textEnd;
      if (lt === -1) break;
    }

    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      if (end === -1) fail('unterminated comment');
      i = end + 3;
    } else if (source.startsWith('<![CDATA[', i)) {
      const end = source.indexOf(']]>', i + 9);
      if (end === -1) fail('unterminated CDATA section');
      current().children.push({ text: source.slice(i + 9, end), cdata: true });
      i = end + 3;
    } else if (source.startsWith('<?', i) || source.startsWith('<!', i)) {
      // XML declaration, processing instruction or DOCTYPE: skip.
      const end = source.indexOf('>', i);
      if (end === -1) fail('unterminated declaration');
      i = end + 1;
    } else if (source.startsWith('</', i)) {
      const end = source.indexOf('>', i);
      if (end === -1) fail('unterminated closing tag');
      const name = source.slice(i + 2, end).trim().toLowerCase();
      const index = stack.map((e) => e.name).lastIndexOf(name);
      if (index > 0) {
        stack.length = index;
      }
      i = end + 1;
    } else {
      i += 1;
      NAME.lastIndex = i;
      const nameMatch = NAME.exec(source);
      if (!nameMatch) fail('expected an element name after "<"');
      const element: XmlElement = {
        name: nameMatch![0].toLowerCase(),
        attributes: new Map(),
        children: [],
      };
      const attributes = element.attributes as Map<string, string>;
      i = NAME.lastIndex;

      let selfClosing = false;
      for (;;) {
        SPACE.lastIndex = i;
        SPACE.exec(source);
        i = SPACE.lastIndex;
        if (i >= source.length) fail(`unterminated <${element.name}> tag`);
        if (source[i] === '>') {
          i += 1;
          break;
        }
        if (source.startsWith('/>', i)) {
          selfClosing = true;
          i += 2;
          break;
        }
        NAME.lastIndex = i;
        const attrMatch = NAME.exec(source);
        if (!attrMatch) fail(`malformed attribute in <${element.name}>`);
        const attrName = attrMatch![0].toLowerCase();
        i = NAME.lastIndex;
        SPACE.lastIndex = i;
        SPACE.exec(source);
        i = SPACE.lastIndex;
        if (source[i] !== '=') {
          // Attribute without a value; treat as empty.
          if (!attributes.has(attrName)) attributes.set(attrName, '');
          continue;
        }
        i += 1;
        SPACE.lastIndex = i;
        SPACE.exec(source);
        i = SPACE.lastIndex;
        const quote = source[i];
        if (quote !== '"' && quote !== "'") {
          fail(`the '${attrName}' attribute of <${element.name}> is not quoted`);
        }
        const close = source.indexOf(quote!, i + 1);
        if (close === -1) fail(`the '${attrName}' attribute of <${element.name}> is not closed`);
        if (!attributes.has(attrName)) {
          attributes.set(attrName, decodeEntities(source.slice(i + 1, close)));
        }
        i = close + 1;
      }

      current().children.push(element);
      if (!selfClosing) {
        stack.push(element);
      }
    }
  }

  const rootElement = root.children.find(isElement);
  if (!rootElement) {
    throw new GrapevineFormatError('The XML file has no root element.');
  }
  return rootElement;
}

/**
 * The text of an element, as Grapevine's GetTagText reads it: ordinary text
 * is trimmed with line breaks collapsed to single spaces; CDATA is verbatim
 * apart from normalising Windows line endings.
 */
export function elementText(element: XmlElement): string {
  let result = '';
  for (const child of element.children) {
    if (isElement(child)) continue;
    if (child.cdata) {
      result += child.text.replace(/\r\n?/g, '\n');
    } else {
      result += child.text.trim().replace(/\s*[\r\n]+\s*/g, ' ').replace(/ {2,}/g, ' ');
    }
  }
  return result;
}

export const childElements = (element: XmlElement, name?: string): XmlElement[] =>
  element.children.filter(
    (child): child is XmlElement => isElement(child) && (name === undefined || child.name === name),
  );
