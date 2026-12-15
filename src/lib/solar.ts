/**
 * 真太阳时换算
 * 真太阳时 = 北京时间 − 夏令时(1986–1991) + (经度 − 120°) × 4 分钟 + 均时差
 */

/** 中国 1986–1991 夏令时（当地时间 2:00 开始 / 结束） */
const CN_DST: [string, string][] = [
  ['1986-05-04', '1986-09-14'],
  ['1987-04-12', '1987-09-13'],
  ['1988-04-17', '1988-09-11'],
  ['1989-04-16', '1989-09-17'],
  ['1990-04-15', '1990-09-16'],
  ['1991-04-14', '1991-09-15'],
];

export function inChinaDST(y: number, m: number, d: number, h: number) {
  const k = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return CN_DST.some(([a, b]) => (k > a || (k === a && h >= 2)) && (k < b || (k === b && h < 2)));
}

/** 均时差（分钟），NOAA 近似公式 */
export function equationOfTime(y: number, m: number, d: number, h: number) {
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5) + 1;
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (h - 12) / 24);
  return 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
}

export type YMDHM = { y: number; m: number; d: number; h: number; mi: number };

export function toTrueSolar(t: YMDHM, lng: number) {
  const dst = inChinaDST(t.y, t.m, t.d, t.h) ? -60 : 0;
  const lngFix = (lng - 120) * 4;
  const eot = equationOfTime(t.y, t.m, t.d, t.h);
  const offset = dst + lngFix + eot;
  const base = Date.UTC(t.y, t.m - 1, t.d, t.h, t.mi);
  const r = new Date(base + Math.round(offset * 60) * 1000);
  return {
    time: { y: r.getUTCFullYear(), m: r.getUTCMonth() + 1, d: r.getUTCDate(), h: r.getUTCHours(), mi: r.getUTCMinutes() } as YMDHM,
    offset, dst, lngFix, eot,
  };
}

export const fmtTime = (t: YMDHM) =>
  `${t.y}.${String(t.m).padStart(2, '0')}.${String(t.d).padStart(2, '0')} ${String(t.h).padStart(2, '0')}:${String(t.mi).padStart(2, '0')}`;
