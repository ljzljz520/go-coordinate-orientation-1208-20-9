import { Game } from './core/game';
import { applyOrientation, type OrientationCode, type Point } from './core/orientation';
import { KifuParser, type ParseEvent } from './core/parser';
import { PollRoom, type PollResult } from './core/poll';
import { createBoard, type Board, type Ctx2D, type Hit } from './ui/board';
import { createDial } from './ui/dial';
import { createPollPanel, type PollPanelState } from './ui/poll-panel';
import { renderScoreSheet } from './ui/scoresheet';
import fixtureText from './fixtures/poll-round.kifu?raw';

const CHUNK_SIZE = 41;
const CORRECTION_HOLD_MS = 900;
const TICK_MS = 90;
const TABLE_ID = 'desk-demo';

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

  let poll = new PollRoom({ size: game.size });
  let result: PollResult | null = null;
  let myPick: Point | null = null;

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
    onTap(hit: Hit) {
      castVote(hit);
    },
  });

  const panel = createPollPanel(game.size);
  const panelHost = root.querySelector<HTMLElement>('#poll-host')!;
  panelHost.appendChild(panel.element);

  function renderPanel(): void {
    const phase = result ? 'revealed' : poll.sealed ? 'sealed' : 'open';
    const state: PollPanelState = {
      phase,
      sealedMoveNumber: poll.sealedMoveNumber,
      sealOrientation: game.seals.find((s) => s.moveNumber === poll.sealedMoveNumber)?.orientation ?? null,
      myPick,
      result,
      lateRejected: poll.lateCount,
    };
    panel.render(state);
  }

  function castVote(hit: Hit): void {
    const ticket = poll.cast({
      tableId: TABLE_ID,
      view: board.viewOrientation,
      screen: applyOrientation(board.viewOrientation, hit.real, game.size),
      arrivalOffset: parser.bytesConsumed,
    });
    if (!ticket) {
      toast('封盘已生效，晚票单列，不计入本手成绩');
    } else {
      myPick = ticket.real;
      toast(`已下注实盘交点 ${hit.realLabel}（视向 ${board.viewOrientation}）`);
    }
    renderPanel();
  }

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
  function handleEvent(ev: ParseEvent): void {
    game.apply(ev);
    if (ev.type === 'size') {
      poll = new PollRoom({ size: game.size });
      result = null;
      myPick = null;
    }
    if (ev.type === 'seal') {
      poll.markSeal(game.pendingSealMoveNumber ?? game.moveCount + 1, ev.offset);
      toast(`主持人封盘 · 第 ${poll.sealedMoveNumber} 手竞猜截止`);
      renderPanel();
    } else if (ev.type === 'move' && poll.sealed && result === null) {
      const sealedNumber = poll.sealedMoveNumber!;
      if (game.moveCount === sealedNumber) {
        const seal = game.seals.find((s) => s.moveNumber === sealedNumber)!;
        result = poll.settle(seal.orientation, ev.coord ? game.lastMove!.real : null);
        toast(`第 ${sealedNumber} 手揭晓 · 成绩已汇出`);
        renderPanel();
      }
    }
  }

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
      for (const ev of parser.feed(piece)) handleEvent(ev);
      board.render();
      sheet();
      renderPanel();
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
    renderPanel();
    say(`收流完成 · 共 ${game.moveCount} 手 · 当前朝向 ${game.currentOrientation}`);
  }

  startBtn.addEventListener('click', () => {
    void stream();
  });
  resetBtn.addEventListener('click', () => location.reload());

  board.render();
  sheet();
  renderPanel();
}
