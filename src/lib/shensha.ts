import { LunarUtil } from 'lunar-javascript';
import { STEMS, BRANCHES, chartPairs, type Pillar, type Chart } from './bazi.ts';

/**
 * 常用神煞（逐柱标注）
 * 以日干 / 年干查贵人类，以年支 / 日支查三合类。
 */
const B = (s: string) => s.split('');
const tri = (z: string) => ['申子辰', '寅午戌', '巳酉丑', '亥卯未'].findIndex((g) => g.includes(z));

const byStem: Record<string, Record<string, string[]>> = {
  福星贵人: { 甲: B('寅子'), 乙: B('卯丑'), 丙: B('寅子'), 丁: ['亥'], 戊: ['申'], 己: ['未'], 庚: ['午'], 辛: ['巳'], 壬: ['辰'], 癸: B('卯丑') },
  天乙贵人: { 甲: B('丑未'), 戊: B('丑未'), 庚: B('丑未'), 乙: B('子申'), 己: B('子申'), 丙: B('亥酉'), 丁: B('亥酉'), 壬: B('卯巳'), 癸: B('卯巳'), 辛: B('寅午') },
  太极贵人: { 甲: B('子午'), 乙: B('子午'), 丙: B('卯酉'), 丁: B('卯酉'), 戊: B('辰戌丑未'), 己: B('辰戌丑未'), 庚: B('寅亥'), 辛: B('寅亥'), 壬: B('巳申'), 癸: B('巳申') },
  国印贵人: { 甲: ['戌'], 乙: ['亥'], 丙: ['丑'], 丁: ['寅'], 戊: ['丑'], 己: ['寅'], 庚: ['辰'], 辛: ['巳'], 壬: ['未'], 癸: ['申'] },
  文昌贵人: { 甲: ['巳'], 乙: ['午'], 丙: ['申'], 丁: ['酉'], 戊: ['申'], 己: ['酉'], 庚: ['亥'], 辛: ['子'], 壬: ['寅'], 癸: ['卯'] },
  金舆: { 甲: ['辰'], 乙: ['巳'], 丙: ['未'], 丁: ['申'], 戊: ['未'], 己: ['申'], 庚: ['戌'], 辛: ['亥'], 壬: ['丑'], 癸: ['寅'] },
};
const dayStemOnly: Record<string, Record<string, string[]>> = {
  红艳煞: { 甲: ['午'], 乙: ['午'], 丙: ['寅'], 丁: ['未'], 戊: ['辰'], 己: ['辰'], 庚: ['戌'], 辛: ['酉'], 壬: ['子'], 癸: ['申'] },
  禄神: { 甲: ['寅'], 乙: ['卯'], 丙: ['巳'], 丁: ['午'], 戊: ['巳'], 己: ['午'], 庚: ['申'], 辛: ['酉'], 壬: ['亥'], 癸: ['子'] },
  羊刃: { 甲: ['卯'], 乙: ['寅'], 丙: ['午'], 丁: ['巳'], 戊: ['午'], 己: ['巳'], 庚: ['酉'], 辛: ['申'], 壬: ['子'], 癸: ['亥'] },
};
// 三合类：按 申子辰 / 寅午戌 / 巳酉丑 / 亥卯未 顺序
const byTri: Record<string, string[]> = {
  华盖: B('辰戌丑未'),
  驿马: B('寅申亥巳'),
  桃花: B('酉卯午子'),
  将星: B('子午酉卯'),
  灾煞: B('午子卯酉'),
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

// 依次为年命纳音对应的童子支、学堂柱、词馆柱。
const byNayin: Record<string, [string, string, string]> = {
  金: ['午卯', '己巳', '壬申'], 木: ['午卯', '己亥', '庚寅'],
  水: ['酉戌', '甲申', '癸亥'], 火: ['酉戌', '丙寅', '乙巳'], 土: ['辰巳', '戊申', '丁巳'],
};
const sanqi = ['甲戊庚', '乙丙丁', '壬癸辛'].flatMap(s => [s, [...s].reverse().join('')]);
const dexiu = ['壬癸戊己丙辛甲', '丙丁戊癸', '庚辛乙', '甲乙丁壬'];

export function shensha(input: Chart | Pillar[]): string[][] {
  const p = Array.isArray(input) ? input : chartPairs(input);
  const [yg, yz] = p[0], dg = p[2][0], dz = p[2][1], mz = p[1][1];
  const nayin = Array.isArray(input) ? LunarUtil.NAYIN[yg + yz] : input.pillars[0].nayin;
  const [child, school, hall] = byNayin[nayin?.slice(-1)] ?? ['', '', ''];
  const month = BRANCHES.indexOf(mz);
  const season = Math.floor(((month + 10) % 12) / 3); // 从寅起春
  const seasonal = season % 2 ? '卯未辰' : '寅子';
  const stems = p.map(([g]) => g).join('');
  const starts = [0, 1].filter(k => sanqi.includes(stems.slice(k, k + 3)));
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
    if (i >= 2 && (seasonal + child).includes(z)) out.push('童子煞');
    if (i === 2 && g + z === ['戊寅', '甲午', '戊申', '甲子'][season]) out.push('天赦');
    if (starts.some(k => i >= k && i < k + 3)) out.push('三奇贵人');
    if (g + z === school) out.push('学堂');
    if (g + z === hall) out.push('词馆');
    if (dexiu[tri(mz)]?.includes(g)) out.push('德秀贵人');
    if (i !== 1 && z === BRANCHES[(month + 11) % 12]) out.push('天医');
    return [...new Set(out)];
  });
}

export const SHENSHA_TIP: Record<string, string> = {
  天乙贵人: '遇到难题时，不妨请身边的人帮忙。',
  太极贵人: '喜欢追问事物的来龙去脉。',
  国印贵人: '重承诺，适合承担需要细心的事务。',
  文昌贵人: '读书有心得，也善于用文字表达。',
  金舆: '重视生活品质，懂得照顾日常起居。',
  禄神: '善用一技之长，慢慢积累成果。',
  羊刃: '行动有力，遇到分歧时可放慢一点。',
  华盖: '享受独处，容易沉浸在艺术或思考里。',
  驿马: '喜欢走动，在变化中容易找到新方向。',
  桃花: '待人亲切，容易与人熟络起来。',
  将星: '愿意带头，也能协调大家的步调。',
  劫煞: '遇事反应快，做决定前可多想一步。',
  亡神: '心思敏锐，专注时也记得照顾日常。',
  红鸾: '乐于结识新朋友，珍惜彼此的情意。',
  天喜: '善于发现生活里的小欢喜。',
  孤辰: '有自己的节奏，独处有助于整理思绪。',
  寡宿: '重视内心感受，适合留些安静的时间。',
  勾绞: '人情往来中，把话说明白更轻松。',
  天德贵人: '待人宽厚，遇到分歧常能找到转机。',
  月德贵人: '善解人意，容易得到他人的体谅。',
  金神: '做事有决心，适合专心打磨一门技艺。',
  魁罡: '有主见，也不妨多听听不同的看法。',
  阴差阳错: '重要约定多确认一遍，能减少误会。',
  十恶大败: '处理收支时，留一份备用更从容。',
  地网: '事情繁多时，分清先后会更省力。',
  天罗: '思绪繁杂时，换个角度看看。',
  童子煞: '心思细腻，对身边的情绪变化很敏感。',
  天赦: '遇到难处时，常能找到新的转机。',
  三奇贵人: '想法新颖，善于把不同的思路连起来。',
  学堂: '乐于深钻，适合沉下心来学习。',
  词馆: '擅长写作，能把想法说得生动清楚。',
  德秀贵人: '待人温和有礼，善于化解分歧。',
  红艳煞: '感情丰富，懂得欣赏和表达美好。',
  天医: '关注日常起居，也乐于照料身边的人。',
  福星贵人: '懂得珍惜日常，也愿意与人分享。',
  灾煞: '行事留些余地，临时调整也更从容。',
};
export { STEMS };
