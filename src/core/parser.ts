import { isOrientationCode, type OrientationCode } from './orientation';

export interface Point {
  x: number;
  y: number;
}

export type Color = 'B' | 'W';

export type ParseEvent =
  | { type: 'header' }
  | { type: 'size'; size: number }
  | { type: 'orientation'; code: OrientationCode; correction: boolean }
  | { type: 'move'; color: Color; coord: Point | null }
  | { type: 'comment'; text: string }
  | { type: 'seal'; offset: number };

export class KifuParseError extends Error {
  readonly offset: number;
  constructor(message: string, offset: number) {
    super(`${message} (at offset ${offset})`);
    this.name = 'KifuParseError';
    this.offset = offset;
  }
}

const HEADER = 'KIFU/1';
const INCOMPLETE = Symbol('incomplete');

interface Token {
  event: ParseEvent;
  length: number;
}

const isDigit = (c: number) => c >= 48 && c <= 57;
const isUpper = (c: number) => c >= 65 && c <= 90;
const isLower = (c: number) => c >= 97 && c <= 122;
/**
 * 增量式棋谱流解析器。令牌可以落在任意字节边界上被切开：
 * 没收齐的令牌（尤其是朝向声明 / 朝向更正）只进缓冲、不出事件，
 * 直到闭合字节到达才一次性生效。
 */
export class KifuParser {
  private buffer = '';
  private pos = 0;
  /** 累计喂入的字节总数。 */
  private received = 0;
  private started = false;

  feed(chunk: string): ParseEvent[] {
    this.buffer += chunk;
    this.received += chunk.length;
    const events: ParseEvent[] = [];
    for (;;) {
      this.skipWhitespace();
      if (this.pos >= this.buffer.length) break;
      const token = this.readToken();
      if (token === INCOMPLETE) break;
      this.pos += token.length;
      if (token.event.type === 'seal') token.event.offset = this.offsetAt(this.pos);
      events.push(token.event);
    }
    if (this.pos >= 65536) {
      this.buffer = this.buffer.slice(this.pos);
      this.pos = 0;
    }
    return events;
  }

  /** 缓冲下标对应的流绝对偏移（含已压缩丢弃的前缀）。 */
  private offsetAt(bufferIndex: number): number {
    return this.received - this.buffer.length + bufferIndex;
  }

  end(): void {
    this.skipWhitespace();
    if (this.pos < this.buffer.length) {
      throw new KifuParseError('stream ended mid-token', this.bytesConsumed);
    }
  }

  /** 缓冲里还有没收齐的令牌（朝向声明更正等到齐前都视为接收中）。 */
  get pending(): boolean {
    return this.pos < this.buffer.length;
  }

  get pendingText(): string {
    return this.buffer.slice(this.pos);
  }

  /**
   * 已完整消费到的流绝对字节偏移 = 累计喂入 - 仍在缓冲的尾部（空白或半截令牌）。
   * 与切块方式、缓冲压缩次数均无关，封盘判定逐桌续读与整谱读取据此对齐。
   */
  get bytesConsumed(): number {
    return this.received - (this.buffer.length - this.pos);
  }

  private error(message: string): KifuParseError {
    return new KifuParseError(message, this.bytesConsumed);
  }

  private skipWhitespace(): void {
    const s = this.buffer;
    let i = this.pos;
    while (i < s.length) {
      const c = s.charCodeAt(i);
      if (c === 32 || c === 10 || c === 9 || c === 13) i++;
      else break;
    }
    this.pos = i;
  }

  private readToken(): Token | typeof INCOMPLETE {
    const s = this.buffer;
    const i = this.pos;
    if (!this.started) {
      if (s.length - i < HEADER.length) {
        if (HEADER.startsWith(s.slice(i))) return INCOMPLETE;
        throw this.error(`expected header '${HEADER}'`);
      }
      if (!s.startsWith(HEADER, i)) throw this.error(`expected header '${HEADER}'`);
      this.started = true;
      return { event: { type: 'header' }, length: HEADER.length };
    }
    switch (s[i]) {
      case 'S':
        if (i + 1 >= s.length) return INCOMPLETE;
        return s[i + 1] === 'Z' ? this.readSize(s, i) : this.readSeal(s, i);
      case 'O':
        return this.readOrientation(s, i);
      case ';':
        return this.readMove(s, i);
      case 'C':
        return this.readComment(s, i);
      default:
        throw this.error(`unexpected character '${s[i]}'`);
    }
  }

  private expectPrefix(s: string, i: number, prefix: string): typeof INCOMPLETE | undefined {
    for (let k = 0; k < prefix.length; k++) {
      if (i + k >= s.length) return INCOMPLETE;
      if (s[i + k] !== prefix[k]) throw this.error(`expected '${prefix}'`);
    }
    return undefined;
  }

  private readSize(s: string, i: number): Token | typeof INCOMPLETE {
    const bad = this.expectPrefix(s, i, 'SZ[');
    if (bad) return bad;
    let j = i + 3;
    while (j < s.length && isDigit(s.charCodeAt(j))) j++;
    if (j === s.length) return INCOMPLETE;
    if (s[j] !== ']') throw this.error(`expected ']' in SZ`);
    if (j === i + 3) throw this.error('SZ requires a board size');
    const size = Number(s.slice(i + 3, j));
    if (size < 2 || size > 52) throw this.error(`unsupported board size ${size}`);
    return { event: { type: 'size', size }, length: j - i + 1 };
  }

  private readOrientation(s: string, i: number): Token | typeof INCOMPLETE {
    const bad = this.expectPrefix(s, i, 'OR');
    if (bad) return bad;
    let j = i + 2;
    if (j >= s.length) return INCOMPLETE;
    let correction = false;
    if (s[j] === '!') {
      correction = true;
      j++;
      if (j >= s.length) return INCOMPLETE;
    }
    if (s[j] !== '[') throw this.error(`expected '[' after OR`);
    j++;
    const start = j;
    while (j < s.length && isUpper(s.charCodeAt(j))) j++;
    if (j === s.length) return INCOMPLETE;
    if (s[j] !== ']') throw this.error(`expected ']' in OR`);
    const code = s.slice(start, j);
    if (!isOrientationCode(code)) throw this.error(`unknown orientation '${code}'`);
    return { event: { type: 'orientation', code, correction }, length: j - i + 1 };
  }

  private readMove(s: string, i: number): Token | typeof INCOMPLETE {
    let j = i + 1;
    if (j >= s.length) return INCOMPLETE;
    const color = s[j];
    if (color !== 'B' && color !== 'W') throw this.error(`expected 'B' or 'W' after ';'`);
    j++;
    if (j >= s.length) return INCOMPLETE;
    if (s[j] !== '[') throw this.error(`expected '[' after ';${color}'`);
    j++;
    const start = j;
    while (j < s.length && isLower(s.charCodeAt(j))) j++;
    if (j === s.length) return INCOMPLETE;
    if (s[j] !== ']') throw this.error(`expected ']' in move`);
    const n = j - start;
    if (n === 0) return { event: { type: 'move', color, coord: null }, length: j - i + 1 };
    if (n !== 2) throw this.error('move coordinate must be exactly two letters');
    return {
      event: {
        type: 'move',
        color,
        coord: { x: s.charCodeAt(start) - 97, y: s.charCodeAt(start + 1) - 97 },
      },
      length: j - i + 1,
    };
  }

  private readComment(s: string, i: number): Token | typeof INCOMPLETE {
    const bad = this.expectPrefix(s, i, 'C[');
    if (bad) return bad;
    let j = i + 2;
    while (j < s.length && s[j] !== ']') j++;
    if (j === s.length) return INCOMPLETE;
    return { event: { type: 'comment', text: s.slice(i + 2, j) }, length: j - i + 1 };
  }

  /** 封盘令牌：裸字 SEAL，与其它令牌一样可落在任意字节边界被切开；偏移在闭合时回填。 */
  private readSeal(s: string, i: number): Token | typeof INCOMPLETE {
    const bad = this.expectPrefix(s, i, 'SEAL');
    if (bad) return bad;
    return { event: { type: 'seal', offset: -1 }, length: 4 };
  }
}
