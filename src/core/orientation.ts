export interface Point {
  x: number;
  y: number;
}

export const ORIENTATIONS = ['N', 'R', 'RR', 'RRR', 'FX', 'FY', 'FD', 'FA'] as const;
export type OrientationCode = (typeof ORIENTATIONS)[number];

export function isOrientationCode(s: string): s is OrientationCode {
  return (ORIENTATIONS as readonly string[]).includes(s);
}

// 每个朝向是一个带符号置换矩阵 [a,b,c,d]：x' = a·x + b·y，y' = c·x + d·y，
// 系数为负时再加 n-1（n 为棋盘边长）。矩阵行列式 ±1，覆盖二面体群 D4 全部 8 个元素。
const MATRICES: Record<OrientationCode, readonly [number, number, number, number]> = {
  N: [1, 0, 0, 1],
  R: [0, -1, 1, 0],
  RR: [-1, 0, 0, -1],
  RRR: [0, 1, -1, 0],
  FX: [-1, 0, 0, 1],
  FY: [1, 0, 0, -1],
  FD: [0, 1, 1, 0],
  FA: [0, -1, -1, 0],
};

const CODE_BY_MATRIX = new Map<string, OrientationCode>(
  (Object.entries(MATRICES) as [OrientationCode, readonly number[]][]).map(([code, m]) => [
    m.join(','),
    code,
  ]),
);

export function applyOrientation(code: OrientationCode, p: Point, n: number): Point {
  const [a, b, c, d] = MATRICES[code];
  return {
    x: a * p.x + b * p.y + (a < 0 || b < 0 ? n - 1 : 0),
    y: c * p.x + d * p.y + (c < 0 || d < 0 ? n - 1 : 0),
  };
}

// 带符号置换矩阵的逆即其转置。
export function invertOrientation(code: OrientationCode): OrientationCode {
  const [a, b, c, d] = MATRICES[code];
  const code2 = CODE_BY_MATRIX.get([a, c, b, d].join(','));
  if (!code2) throw new Error(`no inverse for ${code}`);
  return code2;
}

const NAMES: Record<OrientationCode, string> = {
  N: '正置',
  R: '顺时针90°',
  RR: '旋转180°',
  RRR: '逆时针90°',
  FX: '左右翻转',
  FY: '上下翻转',
  FD: '主对角翻转',
  FA: '副对角翻转',
};

export function orientationName(code: OrientationCode): string {
  return NAMES[code];
}
