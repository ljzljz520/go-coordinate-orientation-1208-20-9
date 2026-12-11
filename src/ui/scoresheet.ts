import type { Game } from '../core/game';
import { kgsLabel, kifuToken } from '../core/labels';
import { orientationName } from '../core/orientation';

/**
 * 人工记谱表：按朝向声明分段列出可确认区间，每手同时给出
 * 谱面坐标（原始记录）和实盘坐标（翻转后的位置）。
 */
export function renderScoreSheet(
  container: HTMLElement,
  game: Game,
  pendingText: string | null = null,
): void {
  container.textContent = '';
  if (pendingText && pendingText.trim().length > 0) {
    const hint = document.createElement('div');
    hint.className = 'pending-hint';
    hint.textContent = `朝向更正接收中「${pendingText.trim()}」… 旧朝向 ${game.currentOrientation} 保持，棋盘不翻`;
    container.appendChild(hint);
  }
  for (const iv of game.confirmableIntervals()) {
    const head = document.createElement('div');
    head.className = 'interval';
    head.textContent =
      `可确认区间 · 手数 ${iv.from}–${iv.to} · 朝向 ${iv.code}（${orientationName(iv.code)}）` +
      (iv.corrected ? ' · 更正已到齐' : '');
    container.appendChild(head);
    for (const m of game.moves) {
      if (m.index < iv.from || m.index > iv.to) continue;
      const row = document.createElement('div');
      row.className = 'move-row';
      row.textContent = m.record
        ? `#${m.index} ${m.color === 'B' ? '黑' : '白'} 谱面 ${kifuToken(m.record)}（${kgsLabel(m.record, game.size)}） → 实盘 ${kgsLabel(m.real!, game.size)}`
        : `#${m.index} ${m.color === 'B' ? '黑' : '白'} 停一手`;
      container.appendChild(row);
    }
  }
}
