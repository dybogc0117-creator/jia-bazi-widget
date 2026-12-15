import { Solar } from 'lunar-javascript';

export const STEMS = '甲乙丙丁戊己庚辛壬癸';
export const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
/** 天干五行 / 地支五行 / 地支本气（天干下标） */
export const SE = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
export const BE = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
export const BQ = [9, 5, 0, 1, 4, 2, 3, 5, 6, 7, 4, 8];
export const ELEM = ['木', '火', '土', '金', '水'];
export const ECLS = ['e-mu', 'e-huo', 'e-tu', 'e-jin', 'e-shui'];

export type Pillar = [string, string];
export type Gender = 0 | 1; // 0 女（坤造）1 男（乾造）

export const elemOf = (c: string) => {
  const i = STEMS.indexOf(c);
  return i >= 0 ? SE[i] : BE[BRANCHES.indexOf(c)];
};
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
  const l = Solar.fromYmd(d.getFullYear(), d.getMonth() + 1, d.getDate()).getLunar();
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

// ---------------- 合冲关系 ----------------
const SH = ['甲己', '乙庚', '丙辛', '丁壬', '戊癸'];
const LH = ['子丑', '寅亥', '卯戌', '辰酉', '巳申', '午未'];
const LC = ['子午', '丑未', '寅申', '卯酉', '辰戌', '巳亥'];
const pair = (l: string[], a: string, b: string) => l.some((p) => p === a + b || p === b + a);
const sortBy = (ref: string) => (a: string, b: string) => [a, b].sort((x, y) => ref.indexOf(x) - ref.indexOf(y)).join('');
const sortB = sortBy(BRANCHES), sortS = sortBy(STEMS);

export type Relation = { name: string; type: '合' | '冲'; keys: string[]; day: boolean };
export type RelResult = { list: Relation[]; score: number; dayChong: boolean };

/**
 * 流（今日）若干柱 与 命盘四柱 的合冲
 * key 形如 t-g-0 / u-z-2（t=流，u=命；g=干，z=支；数字=柱位）
 * dayIdx：流柱中日柱的下标（-1 表示没有日柱）
 */
export function relations(tp: Pillar[], up: Pillar[], dayIdx: number): RelResult {
  const m = new Map<string, { name: string; type: '合' | '冲'; keys: Set<string>; day: boolean }>();
  const add = (name: string, type: '合' | '冲', tk: string, uk: string, day: boolean) => {
    let r = m.get(name);
    if (!r) m.set(name, (r = { name, type, keys: new Set(), day: false }));
    r.keys.add(tk); r.keys.add(uk);
    if (day) r.day = true;
  };
  tp.forEach(([g, z], i) =>
    up.forEach(([ug, uz], j) => {
      if (pair(SH, g, ug)) add(sortS(g, ug) + '合', '合', `t-g-${i}`, `u-g-${j}`, false);
      if (pair(LH, z, uz)) add(sortB(z, uz) + '合', '合', `t-z-${i}`, `u-z-${j}`, j === 2 && i === dayIdx);
      if (pair(LC, z, uz)) add(sortB(z, uz) + '冲', '冲', `t-z-${i}`, `u-z-${j}`, j === 2 && i === dayIdx);
    }),
  );
  const list = [...m.values()]
    .map((r) => ({ ...r, keys: [...r.keys] }))
    .sort((a, b) => Number(b.day) - Number(a.day) || (a.type === '冲' ? -1 : 1));
  const he = new Set<string>(), ch = new Set<string>();
  list.forEach((r) => r.keys.filter((k) => k[0] === 't').forEach((k) => (r.type === '合' ? he : ch).add(k)));
  const dayChong = dayIdx >= 0 && pair(LC, tp[dayIdx][1], up[2][1]);
  return { list, score: he.size - ch.size * 1.5 - (dayChong ? 1 : 0), dayChong };
}

/** 某个流字与命盘是否有合 / 冲 */
export function charRel(rel: RelResult, key: string) {
  let he = false, ch = false;
  for (const r of rel.list) if (r.keys.includes(key)) r.type === '合' ? (he = true) : (ch = true);
  return { he, ch };
}

// ---------------- 吉 / 平 / 静（示意算法，后续替换为旺衰喜用） ----------------
export type Level = { w: '吉' | '平' | '静'; c: string; tip: string };
export const LEVELS: Level[] = [
  { w: '吉', c: '#2fb36a', tip: '诸事顺遂' },
  { w: '平', c: '#e39b2d', tip: '平稳如常' },
  { w: '静', c: '#6f8cff', tip: '宜静守，缓行事' },
];
export const levelOf = (score: number, hi = 2, lo = -2) => (score >= hi ? LEVELS[0] : score <= lo ? LEVELS[2] : LEVELS[1]);

export const GOD_SENTENCE: Record<string, string> = {
  比肩: '比肩日，同伴助力，宜合作共事。', 劫财: '劫财日，社交增多，留意开销。',
  食神: '食神日，心情舒展，宜享受与创作。', 伤官: '伤官日，表达欲强，言多须慎。',
  偏财: '偏财日，机会与人缘较多。', 正财: '正财日，宜踏实理财、按部就班。',
  七杀: '七杀日，压力与挑战并存，宜果断。', 正官: '正官日，宜守规矩、办正事。',
  偏印: '偏印日，思虑偏多，宜独处钻研。', 正印: '正印日，易得照拂，宜学习休整。',
};

/** 小卡片 / 合盘页用的今日概要（吉平静只看日柱，全天稳定，与万年历一致） */
export function summarize(tp: Pillar[], up: Pillar[], me: string) {
  const rel = relations(tp, up, 2);
  const level = dayLevel(tp[2], up);
  const god = tenGod(me, tp[2][0]);
  let key = '';
  if (rel.dayChong) key = sortB(tp[2][1], up[2][1]) + '冲';
  else {
    const r = rel.list.find((x) => x.keys.includes('t-z-2'));
    if (r) key = r.name;
  }
  const dayHe = rel.list.find((r) => r.day && r.type === '合');
  const sentence =
    GOD_SENTENCE[god] +
    (rel.dayChong ? `${sortB(tp[2][1], up[2][1])}冲动日支，情绪与家宅宜稳。` : dayHe ? '日支逢合，人际和顺。' : '');
  return { rel, god, key, level, sentence };
}

/**
 * 某日吉 / 平 / 静：只用当日日柱与命盘的合冲打分
 * （年、月柱整月不变，计入会让整个月的日子同时偏吉或偏静，失去区分度）
 */
export function dayLevel(day: Pillar, up: Pillar[]) {
  return levelOf(relations([day], up, 0).score);
}
