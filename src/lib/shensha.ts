import { STEMS, BRANCHES, type Pillar } from './bazi';

/**
 * 常用神煞（逐柱标注）
 * 以日干 / 年干查贵人类，以年支 / 日支查三合类。
 * 未实现：童子等需结合季节纳音的复杂神煞。
 */
const B = (s: string) => s.split('');
const tri = (z: string) => ['申子辰', '寅午戌', '巳酉丑', '亥卯未'].findIndex((g) => g.includes(z));

const byStem: Record<string, Record<string, string[]>> = {
  天乙贵人: { 甲: B('丑未'), 戊: B('丑未'), 庚: B('丑未'), 乙: B('子申'), 己: B('子申'), 丙: B('亥酉'), 丁: B('亥酉'), 壬: B('卯巳'), 癸: B('卯巳'), 辛: B('寅午') },
  太极贵人: { 甲: B('子午'), 乙: B('子午'), 丙: B('卯酉'), 丁: B('卯酉'), 戊: B('辰戌丑未'), 己: B('辰戌丑未'), 庚: B('寅亥'), 辛: B('寅亥'), 壬: B('巳申'), 癸: B('巳申') },
  国印贵人: { 甲: ['戌'], 乙: ['亥'], 丙: ['丑'], 丁: ['寅'], 戊: ['丑'], 己: ['寅'], 庚: ['辰'], 辛: ['巳'], 壬: ['未'], 癸: ['申'] },
  文昌贵人: { 甲: ['巳'], 乙: ['午'], 丙: ['申'], 丁: ['酉'], 戊: ['申'], 己: ['酉'], 庚: ['亥'], 辛: ['子'], 壬: ['寅'], 癸: ['卯'] },
  金舆: { 甲: ['辰'], 乙: ['巳'], 丙: ['未'], 丁: ['申'], 戊: ['未'], 己: ['申'], 庚: ['戌'], 辛: ['亥'], 壬: ['丑'], 癸: ['寅'] },
};
const dayStemOnly: Record<string, Record<string, string[]>> = {
  禄神: { 甲: ['寅'], 乙: ['卯'], 丙: ['巳'], 丁: ['午'], 戊: ['巳'], 己: ['午'], 庚: ['申'], 辛: ['酉'], 壬: ['亥'], 癸: ['子'] },
  羊刃: { 甲: ['卯'], 乙: ['寅'], 丙: ['午'], 丁: ['巳'], 戊: ['午'], 己: ['巳'], 庚: ['酉'], 辛: ['申'], 壬: ['子'], 癸: ['亥'] },
};
// 三合类：按 申子辰 / 寅午戌 / 巳酉丑 / 亥卯未 顺序
const byTri: Record<string, string[]> = {
  华盖: B('辰戌丑未'),
  驿马: B('寅申亥巳'),
  桃花: B('酉卯午子'),
  将星: B('子午酉卯'),
  劫煞: B('巳亥寅申'),
  亡神: B('亥巳申寅'),
};
const yearBranch: Record<string, (yz: string, z: string) => boolean> = {
  红鸾: (yz, z) => z === BRANCHES[(15 - BRANCHES.indexOf(yz)) % 12],
  天喜: (yz, z) => z === BRANCHES[(21 - BRANCHES.indexOf(yz)) % 12],
  孤辰: (yz, z) => z === ['寅', '巳', '申', '亥'][Math.floor(((BRANCHES.indexOf(yz) + 1) % 12) / 3)],
  寡宿: (yz, z) => z === ['戌', '丑', '辰', '未'][Math.floor(((BRANCHES.indexOf(yz) + 1) % 12) / 3)],
  勾绞: (yz, z) => {
    const d = (BRANCHES.indexOf(z) - BRANCHES.indexOf(yz) + 12) % 12;
    return d === 3 || d === 9;
  },
};
const monthBranch: Record<string, Record<string, string>> = {
  天德贵人: { 寅: '丁', 卯: '申', 辰: '壬', 巳: '辛', 午: '亥', 未: '甲', 申: '癸', 酉: '寅', 戌: '丙', 亥: '乙', 子: '巳', 丑: '庚' },
  月德贵人: { 寅: '丙', 午: '丙', 戌: '丙', 申: '壬', 子: '壬', 辰: '壬', 亥: '甲', 卯: '甲', 未: '甲', 巳: '庚', 酉: '庚', 丑: '庚' },
};
const pillarSets: Record<string, string[]> = {
  金神: ['乙丑', '己巳', '癸酉'],
  魁罡: ['庚辰', '庚戌', '壬辰', '戊戌'],
  阴差阳错: ['丙子', '丙午', '丁丑', '丁未', '戊寅', '戊申', '辛卯', '辛酉', '壬辰', '壬戌', '癸巳', '癸亥'],
  十恶大败: ['甲辰', '乙巳', '丙申', '丁亥', '戊戌', '己丑', '庚辰', '辛巳', '壬申', '癸亥'],
};

export function shensha(p: Pillar[]): string[][] {
  const [yg, yz] = p[0], dg = p[2][0], dz = p[2][1], mz = p[1][1];
  return p.map(([g, z], i) => {
    const out: string[] = [];
    for (const [name, t] of Object.entries(byStem)) if (t[dg]?.includes(z) || t[yg]?.includes(z)) out.push(name);
    for (const [name, t] of Object.entries(dayStemOnly)) if (t[dg]?.includes(z)) out.push(name);
    for (const [name, t] of Object.entries(byTri)) {
      const hit = [yz, dz].some((ref) => tri(ref) >= 0 && t[tri(ref)] === z);
      if (hit) out.push(name);
    }
    for (const [name, f] of Object.entries(yearBranch)) if (i !== 0 && f(yz, z)) out.push(name);
    for (const [name, t] of Object.entries(monthBranch)) {
      const v = t[mz];
      if (v && (v === g || v === z)) out.push(name);
    }
    if (i === 2 || i === 3) for (const [name, set] of Object.entries(pillarSets)) {
      if ((name === '金神' || i === 2) && set.includes(g + z)) out.push(name);
    }
    if ('辰巳'.includes(z)) out.push('地网');
    if ('戌亥'.includes(z)) out.push('天罗');
    return [...new Set(out)];
  });
}
export { STEMS };
