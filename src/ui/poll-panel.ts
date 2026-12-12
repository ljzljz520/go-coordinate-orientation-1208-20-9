import { kgsLabel } from '../core/labels';
import type { OrientationCode, Point } from '../core/orientation';
import type { PollResult } from '../core/poll';

export type PollPhase = 'open' | 'sealed' | 'revealed';

export interface PollPanelState {
  phase: PollPhase;
  sealedMoveNumber: number | null;
  sealOrientation: OrientationCode | null;
  /** 当前桌最近一次已投出的真实交点。 */
  myPick: Point | null;
  result: PollResult | null;
  /** 入口拒收的晚票计数（票册之外，单列展示）。 */
  lateRejected: number;
}

export interface PollPanel {
  readonly element: HTMLElement;
  render(state: PollPanelState): void;
}

const PHASE_TEXT: Record<PollPhase, string> = {
  open: '竞猜进行中 · 点击棋盘交点下注',
  sealed: '已封盘 · 等待实战落子揭晓',
  revealed: '已揭晓 · 本手成绩',
};

/** 现场观众竞猜面板：阶段、封盘事实、交点排行与判中结果。 */
export function createPollPanel(size: number): PollPanel {
  const element = document.createElement('div');
  element.className = 'poll-panel';

  function render(state: PollPanelState): void {
    element.textContent = '';

    const head = document.createElement('div');
    head.className = 'poll-head';
    const phase = document.createElement('strong');
    phase.textContent = PHASE_TEXT[state.phase];
    head.appendChild(phase);
    if (state.sealedMoveNumber !== null) {
      const meta = document.createElement('span');
      meta.className = 'poll-meta';
      meta.textContent =
        `封盘手号 #${state.sealedMoveNumber}` +
        (state.sealOrientation ? ` · 封盘朝向 ${state.sealOrientation}` : '');
      head.appendChild(meta);
    }
    element.appendChild(head);

    const mine = document.createElement('div');
    mine.className = 'poll-mine';
    mine.textContent = state.myPick
      ? `本桌已下注实盘交点 ${kgsLabel(state.myPick, size)}`
      : '本桌尚未下注';
    element.appendChild(mine);

    if (state.lateRejected > 0) {
      const late = document.createElement('div');
      late.className = 'poll-late';
      late.textContent = `封盘后晚票 ${state.lateRejected} 张，已单列、不参与本手判中`;
      element.appendChild(late);
    }

    const result = state.result;
    if (!result) return;

    const verdict = document.createElement('div');
    verdict.className = result.hit ? 'poll-hit' : 'poll-miss';
    verdict.textContent = result.answer
      ? `实战落子 ${kgsLabel(result.answer, size)} · 猜中 ${result.hitCount} 桌` +
        (result.hit ? ' · 众数点命中' : ' · 众数点未命中')
      : `实战停一手 · 无人判中（有效 ${result.validCount} 桌）`;
    element.appendChild(verdict);

    const summary = document.createElement('div');
    summary.className = 'poll-summary';
    summary.textContent =
      `有效 ${result.validCount} · 被替代旧票 ${result.supersededCount} · 晚票 ${result.lateCount}` +
      ` · 覆盖交点 ${result.uniquePoints}`;
    element.appendChild(summary);

    const list = document.createElement('ol');
    list.className = 'poll-tally';
    for (const row of result.tally.slice(0, 10)) {
      const li = document.createElement('li');
      const isAnswer =
        result.answer !== null && row.point.x === result.answer.x && row.point.y === result.answer.y;
      li.textContent = `${kgsLabel(row.point, size)} · ${row.count} 票`;
      if (isAnswer) li.classList.add('poll-answer');
      list.appendChild(li);
    }
    element.appendChild(list);
  }

  return { element, render };
}
