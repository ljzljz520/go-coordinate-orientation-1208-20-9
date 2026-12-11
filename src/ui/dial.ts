import { ORIENTATIONS, orientationName, type OrientationCode } from '../core/orientation';

export interface Dial {
  readonly element: HTMLElement;
  readonly value: OrientationCode;
  select(code: OrientationCode): void;
}

/** 视向转盘：8 个朝向任选，切换立即生效并回调。 */
export function createDial(onSwitch: (code: OrientationCode) => void): Dial {
  const element = document.createElement('div');
  element.className = 'dial';
  let current: OrientationCode = 'N';
  const buttons = new Map<OrientationCode, HTMLButtonElement>();
  for (const code of ORIENTATIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${code} ${orientationName(code)}`;
    b.dataset.orientation = code;
    b.addEventListener('click', () => dial.select(code));
    element.appendChild(b);
    buttons.set(code, b);
  }
  function mark(): void {
    for (const [code, b] of buttons) {
      b.classList.toggle('active', code === current);
      b.setAttribute('aria-pressed', String(code === current));
    }
  }
  const dial: Dial = {
    element,
    get value() {
      return current;
    },
    select(code: OrientationCode) {
      if (code === current) {
        mark();
        return;
      }
      current = code;
      mark();
      onSwitch(code);
    },
  };
  mark();
  return dial;
}
