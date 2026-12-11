import { applyOrientation, type OrientationCode, type Point } from './orientation';
import type { Color, ParseEvent } from './parser';

export interface Move {
  /** 原编号：从 1 起，只随落子递增，任何视图旋转 / 朝向更正都不改变。 */
  index: number;
  color: Color;
  /** 谱面（记录）坐标，null 表示停一手。 */
  record: Point | null;
  /** 落子时生效的朝向声明。 */
  orientation: OrientationCode;
  /** 实盘坐标：record 经当时朝向映射后的真实交点。 */
  real: Point | null;
}

export interface Segment {
  fromMove: number;
  code: OrientationCode;
  corrected: boolean;
}

export interface ConfirmableInterval {
  from: number;
  to: number;
  code: OrientationCode;
  corrected: boolean;
}

export class Game {
  size = 19;
  readonly moves: Move[] = [];
  readonly comments: { atMove: number; text: string }[] = [];
  private segments: Segment[] = [{ fromMove: 1, code: 'N', corrected: false }];

  get currentOrientation(): OrientationCode {
    return this.segments[this.segments.length - 1]!.code;
  }

  get moveCount(): number {
    return this.moves.length;
  }

  get lastMove(): Move | undefined {
    return this.moves[this.moves.length - 1];
  }

  apply(event: ParseEvent): void {
    switch (event.type) {
      case 'header':
        break;
      case 'size':
        if (this.moves.length > 0) throw new Error('SZ must arrive before any move');
        this.size = event.size;
        break;
      case 'orientation':
        if (event.correction) {
          const last = this.segments[this.segments.length - 1]!;
          last.code = event.code;
          last.corrected = true;
          this.recomputeSegment(last);
        } else {
          this.segments.push({ fromMove: this.moves.length + 1, code: event.code, corrected: false });
        }
        break;
      case 'move': {
        const code = this.currentOrientation;
        if (event.coord) this.checkBounds(event.coord);
        this.moves.push({
          index: this.moves.length + 1,
          color: event.color,
          record: event.coord,
          orientation: code,
          real: event.coord ? applyOrientation(code, event.coord, this.size) : null,
        });
        break;
      }
      case 'comment':
        this.comments.push({ atMove: this.moves.length, text: event.text });
        break;
    }
  }

  /** 人工记谱表用的可确认区间：每段朝向声明覆盖的手数范围。 */
  confirmableIntervals(): ConfirmableInterval[] {
    const out: ConfirmableInterval[] = [];
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i]!;
      const to = i + 1 < this.segments.length ? this.segments[i + 1]!.fromMove - 1 : this.moves.length;
      if (seg.fromMove <= to) {
        out.push({ from: seg.fromMove, to, code: seg.code, corrected: seg.corrected });
      }
    }
    return out;
  }

  orientationSegments(): readonly Segment[] {
    return this.segments;
  }

  private recomputeSegment(seg: Segment): void {
    for (const m of this.moves) {
      if (m.index >= seg.fromMove && m.record) {
        m.orientation = seg.code;
        m.real = applyOrientation(seg.code, m.record, this.size);
      }
    }
  }

  private checkBounds(p: Point): void {
    if (p.x < 0 || p.y < 0 || p.x >= this.size || p.y >= this.size) {
      throw new Error(`coordinate out of bounds: (${p.x},${p.y}) for size ${this.size}`);
    }
  }
}
