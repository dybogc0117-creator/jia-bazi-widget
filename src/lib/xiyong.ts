import type { Chart } from './bazi.ts';
import { ELEM, elemOf, hiddenQi, LIU_HE, SAN_HE } from './elements.ts';

export type XiYongResult = {
  strength: '极旺' | '偏强' | '中和' | '偏弱' | '极弱';
  score: number;
  parts: { ling: number; di: number; shi: number; adjustment: number };
  pattern: '从旺' | '扶抑' | '调候通关' | '从弱';
  xi: number[];
  xian: number[];
  ji: number[];
  reason: string;
};

const BRANCH_POINTS = [6, 40, 14, 10];
const STEM_POINTS = [8, 12, 0, 10];
// 日主相对月令的旺、相、休、囚、死。仅折算月支实际存在的生扶气。
const SEASON_FACTOR = [1, 0.95, 0.9, 0.85, 0.8];

function adjustment(branches: string[], season: number) {
  const formed = (table: Record<string, number>) => Object.entries(table)
    .some(([group, e]) => e === season && [...group].every(z => branches.includes(z)));
  // 同一月令成多局只取最强一局。
  return formed(SAN_HE) ? 6 : formed(LIU_HE) ? 3 : 0;
}

/** 对立两行中较弱一方的分量越高，越需要其间的通关五行。 */
function bridge(power: number[]) {
  const tension = power.map((p, i) => Math.min(p, power[(i + 2) % 5]));
  return (tension.indexOf(Math.max(...tension)) + 1) % 5;
}

export function analyzeXiYong(chart: Chart, overrideXi?: number[] | null): XiYongResult {
  const { pillars } = chart;
  const me = elemOf(chart.dayMaster);
  const output = (me + 1) % 5, wealth = (me + 2) % 5, officer = (me + 3) % 5, seal = (me + 4) % 5;
  const supports = (e: number) => e === me || e === seal;
  const branches = pillars.map(p => p.z);
  const month = branches[1], season = elemOf(month);
  const factor = SEASON_FACTOR[[me, seal, output, wealth, officer].indexOf(season)];
  const stems = pillars.filter((_, i) => i !== 2).map(p => elemOf(p.g));
  const power = ELEM.map(() => 0);
  const parts = { ling: 0, di: 0, shi: 0, adjustment: 0 };
  let rooted = false, opposed = false;
  pillars.forEach(({ g, z, hide }, i) => {
    const stem = elemOf(g);
    power[stem] += STEM_POINTS[i];
    if (supports(stem)) parts.shi += STEM_POINTS[i];
    for (const { element, share } of hiddenQi(z, hide)) {
      const pts = BRANCH_POINTS[i] * share;
      power[element] += pts;
      if (supports(element)) {
        rooted = true;
        if (i === 1) parts.ling += pts * factor;
        else parts.di += pts;
      } else if (share >= 0.6 || (share >= 0.3 && stems.includes(element))) {
        // 克泄耗占本气，或中气透干，不能顺势从旺。
        opposed = true;
      }
    }
  });
  parts.adjustment = adjustment(branches, season) * (supports(season) ? 1 : -1) || 0;
  parts.ling = +parts.ling.toFixed(1);
  parts.di = +parts.di.toFixed(1);
  const score = Math.min(100, Math.max(0, Math.round(parts.ling + parts.di + parts.shi + parts.adjustment)));

  let strength: XiYongResult['strength'], pattern: XiYongResult['pattern'], reason: string;
  // 各五行先按格局排序，再考虑寒暖。分值只用于排序，不回写旺衰。
  const rank = ELEM.map(() => 0);
  if (score >= 78 && !opposed) {
    strength = '极旺';
    pattern = '从旺';
    rank[me] = 5; rank[seal] = 4; rank[output] = 3; rank[officer] = -2;
    reason = '印比成势，顺势取印比，亦可用食伤泄秀。';
  } else if (score <= 22 && !rooted && !stems.includes(seal)) {
    strength = '极弱';
    pattern = '从弱';
    for (const e of [output, wealth, officer]) rank[e] = 4 + power[e] / 10;
    rank[seal] = -1;
    reason = '日主无根印，顺取原局较旺的食伤、财星或官杀。';
  } else if (score >= 56) {
    strength = '偏强';
    pattern = '扶抑';
    const sealHeavy = power[seal] >= power[me];
    rank[wealth] = sealHeavy || power[output] > power[officer] ? 5 : 3;
    rank[officer] = sealHeavy ? 3 : 5;
    rank[output] = 4;
    rank[sealHeavy ? seal : me] = -1;
    reason = sealHeavy ? '印星较重，宜取财星平衡印星。' : '比劫较旺，宜用官杀制衡或食伤泄秀。';
  } else if (score <= 44) {
    strength = '偏弱';
    pattern = '扶抑';
    const wealthHeavy = power[wealth] > Math.max(power[officer], power[output]);
    rank[me] = wealthHeavy ? 5 : 4;
    rank[seal] = wealthHeavy ? 4 : 5;
    for (const e of [output, wealth, officer]) rank[e] = -power[e] / 20;
    reason = wealthHeavy ? '财星较旺，宜取比劫分担、印星生扶。' : '日主宜得生扶，取印星与比劫相助。';
  } else {
    strength = '中和';
    pattern = '调候通关';
    for (const e of power.keys()) rank[e] = (supports(e) === (score < 50) ? 1 : 0) - power[e] / 40;
    rank[bridge(power)] += 2;
    reason = '五行生扶与克泄相近，取通关之气调和。';
  }

  const winter = '亥子丑'.includes(month), summer = '巳午未'.includes(month);
  if (winter || summer) {
    rank[winter ? 1 : 4] += 3;
    rank[winter ? 0 : 3] += 1;
    reason += winter ? '冬月偏寒，兼顾火暖。' : '夏月偏燥，兼顾水润。';
  }
  const order = [...rank.keys()].sort((a, b) => rank[b] - rank[a]);
  const manual = [...new Set(overrideXi ?? [])].filter(i => order.includes(i)).slice(0, 2);
  const xi = manual.length ? manual : order.slice(0, 2);
  const rest = order.filter(i => !xi.includes(i));
  const ji = rest.slice(-2).reverse();
  const xian = rest.slice(0, -2);
  if (manual.length) reason = '喜用已手动指定，旺衰分值沿用自动推算。';
  return { strength, score, parts, pattern, xi, xian, ji, reason };
}
