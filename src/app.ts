import { Game } from './core/game';
import type { OrientationCode } from './core/orientation';
import { KifuParser } from './core/parser';
import { createBoard, type Board, type Ctx2D, type Hit } from './ui/board';
import { createDial } from './ui/dial';
import { renderScoreSheet } from './ui/scoresheet';
import fixtureText from './fixtures/corner-fights.kifu?raw';

const CHUNK_SIZE = 41;
const CORRECTION_HOLD_MS = 900;
const TICK_MS = 90;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function startApp(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('#board')!;
  const statusEl = root.querySelector<HTMLElement>('#status')!;
  const toastEl = root.querySelector<HTMLElement>('#toast')!;
  const sheetEl = root.querySelector<HTMLElement>('#scoresheet')!;
  const dialHost = root.querySelector<HTMLElement>('#dial-host')!;
  const startBtn = root.querySelector<HTMLButtonElement>('#start-stream')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('#reset-stream')!;

  const parser = new KifuParser();
  const game = new Game();
  const ctx = canvas.getContext('2d') as Ctx2D | null;
  if (!ctx) throw new Error('canvas 2d context unavailable');

  const say = (text: string) => {
    statusEl.textContent = text;
  };
  const toast = (text: string) => {
    toastEl.textContent = text;
  };

  const board: Board = createBoard({
    game,
    ctx,
    cssSize: 760,
    padding: 30,
    view: 'N',
    onCopy(hit: Hit) {
      const text = `${hit.recordToken}（谱面 ${hit.recordLabel} · 实盘 ${hit.realLabel}）`;
      void navigator.clipboard?.writeText(text).catch(() => undefined);
      toast(`已复制交点 ${text}`);
    },
  });

  const dial = createDial((code: OrientationCode) => {
    const t0 = performance.now();
    board.setViewOrientation(code);
    const dt = performance.now() - t0;
    say(`视向切换为 ${code} · 转盘到棋盘可交互 ${dt.toFixed(1)} ms（预算 70 ms）`);
  });
  dialHost.appendChild(dial.element);

  const sheet = () =>
    renderScoreSheet(sheetEl, game, parser.pending ? parser.pendingText : null);

  canvas.addEventListener('pointerdown', (e) => board.pointerDown(e.offsetX, e.offsetY));
  canvas.addEventListener('pointermove', (e) => {
    board.pointerMove(e.offsetX, e.offsetY);
    const hit = board.hitTest(e.offsetX, e.offsetY);
    if (hit) {
      say(
        `光标：谱面 ${hit.recordToken}（${hit.recordLabel}） · 实盘 ${hit.realLabel}` +
          ` · 当前朝向 ${game.currentOrientation} · 视向 ${board.viewOrientation}`,
      );
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    board.pointerUp(e.offsetX, e.offsetY);
  });

  let streaming = false;
  async function stream(): Promise<void> {
    if (streaming) return;
    streaming = true;
    startBtn.disabled = true;
    const text = fixtureText;
    const cut = text.lastIndexOf('OR!');
    const head = text.slice(0, cut);
    const tail = text.slice(cut);
    const pieces: string[] = [];
    for (let i = 0; i < head.length; i += CHUNK_SIZE) pieces.push(head.slice(i, i + CHUNK_SIZE));
    // 末尾的朝向更正故意拆成两半，演示“没收齐不翻”。
    pieces.push(tail.slice(0, 5));
    pieces.push(tail.slice(5));
    let received = 0;
    for (const piece of pieces) {
      received += piece.length;
      for (const ev of parser.feed(piece)) game.apply(ev);
      board.render();
      sheet();
      const holding = parser.pending && parser.pendingText.trimStart().startsWith('OR');
      say(
        parser.pending
          ? `已收 ${received}/${text.length} 字符 · 声明接收中「${parser.pendingText.trim()}」· 旧朝向 ${game.currentOrientation} 保持`
          : `已收 ${received}/${text.length} 字符 · 当前朝向 ${game.currentOrientation}`,
      );
      await sleep(holding ? CORRECTION_HOLD_MS : TICK_MS);
    }
    parser.end();
    sheet();
    say(`收流完成 · 共 ${game.moveCount} 手 · 当前朝向 ${game.currentOrientation}`);
  }

  startBtn.addEventListener('click', () => {
    void stream();
  });
  resetBtn.addEventListener('click', () => location.reload());

  board.render();
  sheet();
}
