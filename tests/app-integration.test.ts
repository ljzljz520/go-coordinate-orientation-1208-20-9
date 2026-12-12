// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { startApp } from '../src/app';

function stubCanvasContext() {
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

function mountApp() {
  document.body.innerHTML = `
    <main id="app">
      <header>
        <h1>棋谱收流器</h1>
        <div class="stream-controls">
          <button id="start-stream" type="button">开始收流</button>
          <button id="reset-stream" type="button">重置</button>
        </div>
      </header>
      <section id="dial-host"></section>
      <section class="board-row">
        <canvas id="board" width="760" height="760"></canvas>
        <aside>
          <h2>现场竞猜</h2>
          <div id="poll-host"></div>
          <h2>人工记谱表</h2>
          <div id="scoresheet"></div>
        </aside>
      </section>
      <footer><div id="status">就绪</div><div id="toast"></div></footer>
    </main>`;
  const canvas = document.getElementById('board') as HTMLCanvasElement;
  canvas.getContext = vi.fn(() => stubCanvasContext() as unknown as CanvasRenderingContext2D) as unknown as typeof canvas.getContext;
  startApp(document.getElementById('app')!);
  return {
    start: document.getElementById('start-stream') as HTMLButtonElement,
    panel: document.querySelector('.poll-panel') as HTMLElement,
    toast: document.getElementById('toast') as HTMLElement,
    board: canvas,
  };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('app 端到端：投票 → 封盘 → 揭晓', () => {
  it('收流过程中面板从进行中进入封盘再到揭晓，本桌投票被计入', async () => {
    vi.useFakeTimers();
    const ui = mountApp();
    expect(ui.panel.textContent).toContain('竞猜进行中');

    // 收流前在棋盘中心下一票
    ui.board.dispatchEvent(new MouseEvent('pointerdown', { clientX: 380, clientY: 380, bubbles: true }));
    ui.board.dispatchEvent(new MouseEvent('pointerup', { clientX: 380, clientY: 380, bubbles: true }));
    expect(ui.panel.textContent).toContain('本桌已下注');

    ui.start.click();
    await vi.runAllTimersAsync();

    expect(ui.panel.textContent).toContain('已揭晓');
    expect(ui.panel.textContent).toContain('封盘手号 #15');
    expect(ui.panel.textContent).toContain('封盘朝向 FX');
    expect(ui.panel.textContent).toContain('实战落子');
  });

  it('封盘后再点棋盘，晚票进入单列提示', async () => {
    vi.useFakeTimers();
    const ui = mountApp();
    ui.start.click();
    await vi.runAllTimersAsync();

    const before = ui.panel.textContent!;
    ui.board.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100, bubbles: true }));
    ui.board.dispatchEvent(new MouseEvent('pointerup', { clientX: 100, clientY: 100, bubbles: true }));
    expect(ui.toast.textContent).toContain('晚票');
    expect(ui.panel.textContent).toContain('晚票 1 张');
    expect(ui.panel.textContent).not.toBe(before);
  });
});
