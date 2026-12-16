import { Solar } from 'lunar-javascript';
import { STEMS, BRANCHES, SE, BE, BQ, ECLS, ELEM, elemOf, hiddenQi, STEM_HE, LIU_HE, SAN_HE } from './elements.ts';
import type { XiYongResult } from './xiyong.ts';
export { STEMS, BRANCHES, SE, BE, BQ, ELEM, ECLS, elemOf };

export type Pillar = [string, string];
export type Gender = 0 | 1; // 0 女（坤造）1 男（乾造）

export const eCls = (c: string) => ECLS[elemOf(c)];
export const isStem = (c: string) => STEMS.includes(c);

const GODS = [['比肩', '劫财'], ['食神', '伤官'], ['偏财', '正财'], ['七杀', '正官'], ['偏印', '正印']];
/** 十神：me 为日干，other 为天干或地支（地支取本气） */
export function tenGod(me: string, other: string): string {
  const mi = STEMS.indexOf(me);
  let oi = STEMS.indexOf(other);
  if (oi < 0) oi = BQ[BRANCHES.indexOf(other)];
  const r = (SE[oi] - SE[mi] + 5) % 5;
  return GODS[r][oi % 2 === mi % 2 ? 0 : 1];
}

export function charTip(c: string, me: string) {
  const si = STEMS.indexOf(c);
  if (si >= 0) return `${c} · ${si % 2 ? '阴' : '阳'}${ELEM[SE[si]]} · ${tenGod(me, c)}`;
  return `${c} · ${ELEM[BE[BRANCHES.indexOf(c)]]} · 本气${tenGod(me, c)}`;
}

const split = (gz: string): Pillar => [gz[0], gz[1]];

/** 当前时刻四柱（节气精确交接，23 点换日） */
export function pillarsAt(d: Date): Pillar[] {
  const ec = Solar.fromYmdHms(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds())
    .getLunar()
    .getEightChar();
  ec.setSect(1);
  return [ec.getYear(), ec.getMonth(), ec.getDay(), ec.getTime()].map(split);
}

export function lunarLabel(d: Date) {
  const [year, month, day] = baziDateKey(d).split('-').map(Number);
  const l = Solar.fromYmd(year, month, day).getLunar();
  return `${l.getMonth() < 0 ? '闰' : ''}${l.getMonthInChinese()}月${l.getDayInChinese()}`;
}

/** 某日十二时辰的时柱（子时取 0 点早子） */
export function hourPillars(dayStem: string): Pillar[] {
  const ds = STEMS.indexOf(dayStem);
  return [...Array(12)].map((_, k) => [STEMS[(ds * 2 + k) % 10], BRANCHES[k]] as Pillar);
}
export const hourIndex = (h: number) => Math.floor((h + 1) / 2) % 12;

// ---------------- 命盘 ----------------
export type ChartPillar = {
  g: string; z: string; god: string;
  hide: string[]; hideGod: string[];
  nayin: string; dishi: string; zizuo: string; xunkong: string;
};
export type DaYun = { gz: string; sy: number; ey: number; sa: number; ea: number; ln: { y: number; gz: string; a: number }[] };
export type Chart = { pillars: ChartPillar[]; dayun: DaYun[]; qiyun: string; dayMaster: string };

const CS = ['长生', '沐浴', '冠带', '临官', '帝旺', '衰', '病', '死', '墓', '绝', '胎', '养'];
const CS_START: Record<string, number> = { 甲: 11, 丙: 2, 戊: 2, 庚: 5, 壬: 8, 乙: 6, 丁: 9, 己: 9, 辛: 0, 癸: 3 };
export function changSheng(g: string, z: string) {
  const si = STEMS.indexOf(g), st = CS_START[g], zi = BRANCHES.indexOf(z);
  return CS[si % 2 === 0 ? (zi - st + 12) % 12 : (st - zi + 12) % 12];
}

export function buildChart(y: number, m: number, d: number, h: number, mi: number, gender: Gender): Chart {
  const ec = Solar.fromYmdHms(y, m, d, h, mi, 0).getLunar().getEightChar();
  ec.setSect(1);
  const P = ['Year', 'Month', 'Day', 'Time'];
  const pillars: ChartPillar[] = P.map((p, i) => {
    const gz: string = ec['get' + p]();
    return {
      g: gz[0], z: gz[1],
      god: i === 2 ? '日主' : ec['get' + p + 'ShiShenGan'](),
      hide: ec['get' + p + 'HideGan'](),
      hideGod: ec['get' + p + 'ShiShenZhi'](),
      nayin: ec['get' + p + 'NaYin'](),
      dishi: ec['get' + p + 'DiShi'](),
      zizuo: changSheng(gz[0], gz[1]),
      xunkong: ec['get' + p + 'XunKong'](),
    };
  });
  const yun = ec.getYun(gender);
  const dayun: DaYun[] = yun
    .getDaYun(10)
    .filter((x: any) => x.getGanZhi())
    .map((x: any) => ({
      gz: x.getGanZhi(), sy: x.getStartYear(), ey: x.getEndYear(), sa: x.getStartAge(), ea: x.getEndAge(),
      ln: x.getLiuNian().map((l: any) => ({ y: l.getYear(), gz: l.getGanZhi(), a: l.getAge() })),
    }));
  const sd = yun.getStartDay();
  return {
    pillars, dayun, dayMaster: pillars[2].g,
    qiyun: `${yun.getStartYear()}岁${yun.getStartMonth()}个月${sd ? sd + '天' : ''}起运`,
  };
}

// ---------------- 万年历 ----------------
export type DayInfo = {
  key: string; y: number; m: number; d: number; w: number;
  lm: string; ld: string; jq: string;
  yg: string; mg: string; dg: string;
  yi: string[]; ji: string[];
};
const monthCache = new Map<string, DayInfo[]>();
export function monthDays(y: number, m: number): DayInfo[] {
  const ck = `${y}-${m}`;
  const hit = monthCache.get(ck);
  if (hit) return hit;
  const out: DayInfo[] = [];
  let s = Solar.fromYmd(y, m, 1);
  while (s.getMonth() === m) {
    const l = s.getLunar();
    out.push({
      key: s.toYmd(), y, m, d: s.getDay(), w: s.getWeek(),
      lm: (l.getMonth() < 0 ? '闰' : '') + l.getMonthInChinese() + '月', ld: l.getDayInChinese(),
      jq: l.getJieQi() || '',
      yg: l.getYearInGanZhiExact(), mg: l.getMonthInGanZhiExact(), dg: l.getDayInGanZhiExact(),
      yi: l.getDayYi().slice(0, 4), ji: l.getDayJi().slice(0, 4),
    });
    s = s.next(1);
  }
  monthCache.set(ck, out);
  return out;
}
export function dayInfo(key: string): DayInfo {
  const [y, m, d] = key.split('-').map(Number);
  return monthDays(y, m)[d - 1];
}
export const ymdKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 子初换日。选中某一干支日时，晚子时属于它前一个公历日的 23 点。 */
export function baziDateKey(now: Date) {
  const day = new Date(now);
  if (now.getHours() === 23) day.setDate(day.getDate() + 1);
  return ymdKey(day);
}

export function pillarsForDay(key: string, now: Date): Pillar[] {
  const [y, m, d] = key.split('-').map(Number);
  return pillarsAt(new Date(y, m - 1, d - Number(now.getHours() === 23), now.getHours(), now.getMinutes(), now.getSeconds()));
}

// ---------------- 流命关系 ----------------
const CHONG = ['子午', '丑未', '寅申', '卯酉', '辰戌', '巳亥'];
const HAI = ['子未', '丑午', '寅巳', '卯辰', '申亥', '酉戌'];
const XING = ['寅巳申', '丑戌未'];
export type Relation = {
  name: string; type: '合' | '冲' | '刑' | '害';
  sub: '五合' | '六合' | '三合' | '半合' | '六冲' | '三刑' | '相刑' | '自刑' | '相害';
  keys: string[]; day: boolean; element?: number;
};
export type RelResult = { list: Relation[]; dayChong: boolean };
export const chartPairs = (chart: Chart): Pillar[] => chart.pillars.map(p => [p.g, p.z]);

/** 每组只枚举一次。keys 保留所有参与的重复柱位，供流、命两排一起高亮。 */
export function relations(tp: Pillar[], up: Pillar[], dayIdx: number, opts: { ext?: boolean } = {}): RelResult {
  const list: Relation[] = [];
  const columns = [0, 1].map(i => [tp.map(p => p[i]), up.map(p => p[i])]);
  function add(group: string, sub: Relation['sub'], element?: number) {
    const stem = sub === '五合';
    const field = stem ? 'g' : 'z';
    const [t, u] = columns[stem ? 0 : 1];
    if (![...group].every(c => t.includes(c) || u.includes(c))) return false;
    // 一个字须能与对盘的另一个字共同成组，只有自刑允许同字互配。
    const participates = (c: string, other: string[]) => group.includes(c)
      && other.some(d => group.includes(d) && (c !== d || sub === '自刑'));
    const keys: string[] = [];
    t.forEach((c, i) => { if (participates(c, u)) keys.push(`t-${field}-${i}`); });
    if (!keys.length) return false;
    u.forEach((c, i) => { if (participates(c, t)) keys.push(`u-${field}-${i}`); });
    const day = !stem && keys.includes(`t-z-${dayIdx}`) && keys.includes('u-z-2')
      && (sub === '自刑' || t[dayIdx] !== u[2]);
    const type = sub.slice(-1) as Relation['type'];
    const suffix = ['三合', '半合', '三刑', '自刑'].includes(sub) ? sub : type;
    list.push({ name: group + suffix, type, sub, keys, day, element });
    return true;
  }
  for (const [pair, e] of Object.entries(STEM_HE)) add(pair, '五合', e);
  for (const [pair, e] of Object.entries(LIU_HE)) add(pair, '六合', e);
  for (const pair of CHONG) add(pair, '六冲');
  if (opts.ext) {
    for (const [group, e] of Object.entries(SAN_HE)) {
      if (add(group, '三合', e)) continue;
      add(group.slice(0, 2), '半合', e);
      add(group.slice(1), '半合', e);
    }
    for (const group of XING) {
      if (add(group, '三刑')) continue;
      add(group.slice(0, 2), '相刑');
      add(group.slice(1), '相刑');
      // 首尾两支已列六冲。
    }
    add('子卯', '相刑');
    for (const z of '辰午酉亥') add(z + z, '自刑');
    for (const pair of HAI) add(pair, '相害');
  }
  list.sort((a, b) => Number(b.day) - Number(a.day) || Number(b.type === '冲') - Number(a.type === '冲'));
  return { list, dayChong: list.some(r => r.day && r.type === '冲') };
}

export function charRel(rel: RelResult, key: string) {
  const types = rel.list.filter(r => r.keys.includes(key)).map(r => r.type);
  return { he: types.includes('合'), ch: types.includes('冲'), xh: types.includes('刑') || types.includes('害') };
}

// ---------------- 吉 / 平 / 静 ----------------
export type Level = { w: '吉' | '平' | '静'; c: string; tip: string };
export const LEVELS: Level[] = [
  { w: '吉', c: '#2fb36a', tip: '诸事顺遂' },
  { w: '平', c: '#e39b2d', tip: '平稳如常' },
  { w: '静', c: '#6f8cff', tip: '宜静守，缓行事' },
];
export const levelOf = (score: number, hi = 1.2, lo = -1.2) => (score >= hi ? LEVELS[0] : score <= lo ? LEVELS[2] : LEVELS[1]);

export const GOD_SENTENCE: Record<string, string> = {
  比肩: '比肩日，同伴助力，宜合作共事。', 劫财: '劫财日，社交增多，留意开销。',
  食神: '食神日，心情舒展，宜享受与创作。', 伤官: '伤官日，表达欲强，言多须慎。',
  偏财: '偏财日，机会与人缘较多。', 正财: '正财日，宜踏实理财、按部就班。',
  七杀: '七杀日，压力与挑战并存，宜果断。', 正官: '正官日，宜守规矩、办正事。',
  偏印: '偏印日，思虑偏多，宜独处钻研。', 正印: '正印日，易得照拂，宜学习休整。',
};

const affinity = (e: number, xy: XiYongResult) =>
  e === xy.xi[0] ? 2.4 : e === xy.xi[1] ? 1.8 : e === xy.ji[0] ? -2.4 : e === xy.ji[1] ? -1.8 : 0;

/** 只让被评的那一柱参与打分，年、月和当前时辰不会拖动全月日评。 */
function pillarScore([g, z]: Pillar, xy: XiYongResult, rel: RelResult) {
  const stem = affinity(elemOf(g), xy);
  const hidden = hiddenQi(z).reduce((sum, q) => sum + q.share * affinity(q.element, xy), 0);
  const branch = (affinity(elemOf(z), xy) + hidden) / 2;
  const same = elemOf(g) === elemOf(z) ? Math.sign(stem) * 0.4 : 0;
  const primary = stem * 0.45 + branch * 0.55 + same;
  let delta = 0;
  for (const r of rel.list) {
    if (r.type === '合' && r.element !== undefined) {
      const a = affinity(r.element, xy);
      delta += (a > 0 ? 0.8 : a < 0 ? -0.3 : 0.4) * (r.sub === '五合' ? 0.5 : 1);
    } else if (r.type === '冲') {
      const a = affinity(BE[(BRANCHES.indexOf(z) + 6) % 12], xy);
      delta -= (a > 0 ? 1.2 : a < 0 ? 0.3 : 0.8) * (r.day ? 1 : 0.5);
    } else {
      delta -= r.day ? 0.6 : 0.25;
    }
  }
  // 2.8 : 1.2，限制多组关系叠加后盖过本柱喜忌。
  return +(primary + Math.max(-1.2, Math.min(1.2, delta))).toFixed(6);
}

export function ratePillar(p: Pillar, chart: Chart, xy: XiYongResult, ext = false) {
  const rel = relations([p], chartPairs(chart), 0, { ext });
  const score = pillarScore(p, xy, rel);
  const key = rel.list.find(r => r.keys.includes('t-z-0'))?.name ?? rel.list[0]?.name ?? '';
  return { rel, key, score, level: levelOf(score) };
}

export const dayLevel = (day: Pillar, chart: Chart, xy: XiYongResult, ext = false) =>
  ratePillar(day, chart, xy, ext).level;
export const hourLevel = (hour: Pillar, chart: Chart, xy: XiYongResult, ext = false) =>
  ratePillar(hour, chart, xy, ext).level;

export function summarize(tp: Pillar[], chart: Chart, xy: XiYongResult, ext = false) {
  const rel = relations(tp, chartPairs(chart), 2, { ext });
  const { level, key } = ratePillar(tp[2], chart, xy, ext);
  const god = tenGod(chart.dayMaster, tp[2][0]);
  const sentence = level.w === '吉' ? `${god}日，气合喜用，适合推进手边的事。`
    : level.w === '静' ? `${god}日，宜放慢脚步，给自己留些余地。` : GOD_SENTENCE[god];
  return { rel, god, key, level, sentence };
}
