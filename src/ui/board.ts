import type { Game } from '../core/game';
import { kgsLabel, kifuToken } from '../core/labels';
import { invertOrientation, applyOrientation, type OrientationCode, type Point } from '../core/orientation';
import { cellOf, realToScreen, screenToReal, type BoardGeometry } from './view';

/** CanvasRenderingContext2D 的最小子集，测试里用桩实现。 */
export interface Ctx2D {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  arc(x: number, y: number, r: number, a1: number, a2: number): void;
  fill(): void;
}

export interface Hit {
  /** 实盘交点。 */
  real: Point;
  /** 按当时谱面语义（当前朝向声明）换算出的记录坐标——复制出去的就是它。 */
  record: Point;
  realLabel: string;
  recordLabel: string;
  recordToken: string;
}

export interface BoardOptions {
  game: Game;
  ctx: Ctx2D;
  cssSize?: number;
  padding?: number;
  view?: OrientationCode;
  onCopy?: (hit: Hit) => void;
  /** 普通点按（非拖拽）命中交点时触发，供观众竞猜投票；与复制回调并存。 */
  onTap?: (hit: Hit) => void;
}

export interface Board {
  readonly geometry: BoardGeometry;
  readonly viewOrientation: OrientationCode;
  render(): void;
  setViewOrientation(code: OrientationCode): void;
  hitTest(sx: number, sy: number): Hit | null;
  pointerDown(x: number, y: number): void;
  pointerMove(x: number, y: number): void;
  pointerUp(x: number, y: number): Hit | null;
}

const DRAG_THRESHOLD = 4;

export function createBoard(opts: BoardOptions): Board {
  const game = opts.game;
  const ctx = opts.ctx;
  const geometry: BoardGeometry = {
    size: game.size,
    cssSize: opts.cssSize ?? 760,
    padding: opts.padding ?? 30,
  };
  let view: OrientationCode = opts.view ?? 'N';
  let down: { x: number; y: number; moved: boolean } | null = null;

  function render(): void {
    const n = geometry.size;
    const c = cellOf(geometry);
    const last = geometry.cssSize - geometry.padding;
    ctx.clearRect(0, 0, geometry.cssSize, geometry.cssSize);
    ctx.fillStyle = '#e8c47a';
    ctx.fillRect(0, 0, geometry.cssSize, geometry.cssSize);
    ctx.strokeStyle = '#5b4632';
    ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      const p = geometry.padding + i * c;
      ctx.beginPath();
      ctx.moveTo(geometry.padding, p);
      ctx.lineTo(last, p);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p, geometry.padding);
      ctx.lineTo(p, last);
      ctx.stroke();
    }
    if (n >= 13 && n % 2 === 1) {
      const stars = [3, (n - 1) / 2, n - 4];
      ctx.fillStyle = '#5b4632';
      for (const sx of stars) {
        for (const sy of stars) {
          const sp = realToScreen({ x: sx, y: sy }, view, geometry);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, Math.max(2, c * 0.09), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    const r = c * 0.46;
    for (const m of game.moves) {
      if (!m.real) continue;
      const sp = realToScreen(m.real, view, geometry);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fillStyle = m.color === 'B' ? '#1c1c1c' : '#f5f5f5';
      ctx.fill();
      ctx.strokeStyle = m.color === 'B' ? '#000000' : '#888888';
      ctx.stroke();
    }
    const lastMove = game.lastMove;
    if (lastMove?.real) {
      const sp = realToScreen(lastMove.real, view, geometry);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r * 0.45, 0, Math.PI * 2);
      ctx.strokeStyle = '#d23c2a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  function hitTest(sx: number, sy: number): Hit | null {
    const real = screenToReal({ x: sx, y: sy }, view, geometry);
    if (!real) return null;
    // 复制永远按当时谱面语义：实盘坐标经当前朝向声明的逆变换回到记录坐标，
    // 视向旋转不参与换算。
    const record = applyOrientation(invertOrientation(game.currentOrientation), real, game.size);
    return {
      real,
      record,
      realLabel: kgsLabel(real, game.size),
      recordLabel: kgsLabel(record, game.size),
      recordToken: kifuToken(record),
    };
  }

  const board: Board = {
    get geometry() {
      return geometry;
    },
    get viewOrientation() {
      return view;
    },
    render,
    setViewOrientation(code: OrientationCode) {
      view = code;
      render();
    },
    hitTest,
    pointerDown(x: number, y: number) {
      down = { x, y, moved: false };
    },
    pointerMove(x: number, y: number) {
      if (down && Math.hypot(x - down.x, y - down.y) > DRAG_THRESHOLD) down.moved = true;
    },
    pointerUp(x: number, y: number) {
      const was = down;
      down = null;
      if (!was || was.moved) return null;
      const hit = hitTest(x, y);
      if (hit) {
        opts.onCopy?.(hit);
        opts.onTap?.(hit);
      }
      return hit;
    },
  };
  return board;
}
