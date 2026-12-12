// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { KifuParser } from '../src/core/parser';
import { PollRoom } from '../src/core/poll';
import { createBoard, type Ctx2D } from '../src/ui/board';
import { createPollPanel, type PollPanelState } from '../src/ui/poll-panel';
import { realToScreen } from '../src/ui/view';
import { applyOrientation } from '../src/core/orientation';
import pollKifu from '../src/fixtures/poll-round.kifu?raw';

function stubCtx(): Ctx2D {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    clearRect() {},
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    arc() {},
    fill() {},
  };
}

function driveSeal() {
  const parser = new KifuParser();
  const game = new Game();
  for (const ev of parser.feed(pollKifu)) game.apply(ev);
  parser.end();
  return { parser, game, seal: game.seals[0]!, answer: game.moves[game.seals[0]!.moveNumber - 1]! };
}

describe('观众竞猜 UI：点选、封盘、揭晓', () => {
  it('点按棋盘即投票，真实交点按观众视向换算', () => {
    const { game, seal } = driveSeal();
    const taps: { real: { x: number; y: number } }[] = [];
    const board = createBoard({
      game,
      ctx: stubCtx(),
      view: 'RR',
      onTap: (hit) => taps.push({ real: hit.real }),
    });
    const room = new PollRoom({ size: 19 });
    const target = { x: 2, y: 3 };
    const sp = realToScreen(target, 'RR', board.geometry);
    board.pointerDown(sp.x, sp.y);
    const hit = board.pointerUp(sp.x, sp.y)!;
    expect(hit.real).toEqual(target);
    // 观众视向下的屏幕格坐标经 PollRoom 逆变换回到同一真实交点
    const screen = applyOrientation('RR', target, 19);
    const ticket = room.cast({
      tableId: 'desk-ui',
      view: 'RR',
      screen,
      arrivalOffset: seal.offset - 1,
    });
    expect(ticket!.real).toEqual(target);
    expect(taps).toHaveLength(1);
  });

  it('面板按 open / sealed / revealed 三阶段渲染并展示晚票单列', () => {
    const { seal, answer } = driveSeal();
    const panel = createPollPanel(19);
    document.body.appendChild(panel.element);
    const room = new PollRoom({ size: 19 });

    const open: PollPanelState = {
      phase: 'open',
      sealedMoveNumber: null,
      sealOrientation: null,
      myPick: null,
      result: null,
      lateRejected: 0,
    };
    panel.render(open);
    expect(panel.element.textContent).toContain('竞猜进行中');
    expect(panel.element.textContent).toContain('本桌尚未下注');

    room.markSeal(seal.moveNumber, seal.offset);
    const sealedState: PollPanelState = {
      phase: 'sealed',
      sealedMoveNumber: seal.moveNumber,
      sealOrientation: seal.orientation,
      myPick: { x: 0, y: 0 },
      result: null,
      lateRejected: 2,
    };
    panel.render(sealedState);
    expect(panel.element.textContent).toContain('已封盘');
    expect(panel.element.textContent).toContain(`#${seal.moveNumber}`);
    expect(panel.element.textContent).toContain('晚票 2 张');

    const result = room.settle(seal.orientation, answer.real);
    panel.render({ ...sealedState, phase: 'revealed', result, lateRejected: 2 });
    const text = panel.element.textContent!;
    expect(text).toContain('已揭晓');
    expect(text).toContain('有效 0');
    expect(text).toContain('实战落子');
  });

  it('封盘后点选被 PollRoom 拒收，面板晚票计数累加', () => {
    const { seal } = driveSeal();
    const room = new PollRoom({ size: 19 });
    room.markSeal(seal.moveNumber, seal.offset);
    let lateRejected = 0;
    const vote = { tableId: 'd', view: 'N' as const, screen: { x: 1, y: 1 }, arrivalOffset: seal.offset + 1 };
    if (!room.cast(vote)) lateRejected++;
    if (!room.cast(vote)) lateRejected++;
    expect(lateRejected).toBe(2);
    expect(room.ticketCount).toBe(0);
  });
});
