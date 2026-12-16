import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRANCHES, STEMS, buildChart, chartPairs } from '../src/lib/bazi.ts';
import { shensha, SHENSHA_TIP } from '../src/lib/shensha.ts';
import { toTrad } from '../src/lib/i18n.ts';

const chart = (s, e = '水') => ({ pillars: s.split(' ').map(([g, z]) => ({ g, z, nayin: '长流' + e })) });
const hit = (s, name, e) => shensha(chart(s, e)).flatMap((list, i) => list.includes(name) ? [i] : []);
test('童子按全部月令及五种年命纳音查日时，不标年月', () => {
  for (const m of BRANCHES) {
    const seasonal = '寅卯辰申酉戌'.includes(m) ? '寅子' : '卯未辰';
    for (const [e, extra] of Object.entries({ 金: '午卯', 木: '午卯', 水: '酉戌', 火: '酉戌', 土: '辰巳' })) {
      for (const z of BRANCHES) {
        assert.deepEqual(hit(`甲${z} 甲${m} 甲${z} 甲${z}`, '童子煞', e), (seasonal + extra).includes(z) ? [2, 3] : []);
      }
    }
  }
  const c = buildChart(1953, 12, 12, 8, 0, 1);
  assert.deepEqual(shensha(c), shensha(chartPairs(c)));
  assert.deepEqual(shensha(c).map(v => v.includes('童子煞')), [false, false, true, true]);
});
test('四季天赦只查完整日柱', () => {
  for (const [months, gz] of Object.entries({ 寅卯辰: '戊寅', 巳午未: '甲午', 申酉戌: '戊申', 亥子丑: '甲子' })) {
    for (const m of months) {
      assert.deepEqual(hit(`${gz} 甲${m} ${gz} ${gz}`, '天赦'), [2]);
      assert.deepEqual(hit(`${gz} 甲${m} 庚${gz[1]} ${gz}`, '天赦'), []);
    }
  }
});
test('三奇顺逆仅标连续三干，隔位与乱序不算', () => {
  for (const g of ['甲戊庚', '乙丙丁', '壬癸辛']) {
    const [a, b, c] = g;
    assert.deepEqual(hit(`${a}子 ${b}寅 ${c}辰 己卯`, '三奇贵人'), [0, 1, 2]);
    assert.deepEqual(hit(`己卯 ${c}子 ${b}寅 ${a}辰`, '三奇贵人'), [1, 2, 3]);
    assert.deepEqual(hit(`${a}子 己卯 ${b}寅 ${c}辰`, '三奇贵人'), []);
    assert.deepEqual(hit(`${a}子 ${c}辰 ${b}寅 己卯`, '三奇贵人'), []);
  }
});
test('学堂、词馆按年命核对完整干支', () => {
  for (const [e, a, b] of [['金','己巳','壬申'], ['木','己亥','庚寅'], ['水','甲申','癸亥'], ['土','戊申','丁巳'], ['火','丙寅','乙巳']]) {
    const p = `甲子 ${a} ${b} 辛${a[1]}`;
    assert.deepEqual(hit(p, '学堂', e), [1]);
    assert.deepEqual(hit(p, '词馆', e), [2]);
  }
});
test('德秀按月支三合局查透干，天医按月支逆推一位，子月回绕', () => {
  for (const [group, stems] of Object.entries({ 寅午戌: '丙丁戊癸', 申子辰: '壬癸戊己丙辛甲', 巳酉丑: '庚辛乙', 亥卯未: '甲乙丁壬' })) {
    for (const z of group) {
      for (const g of STEMS) assert.equal(hit(`甲子 乙${z} 戊寅 ${g}子`, '德秀贵人').includes(3), stems.includes(g));
      const prev = BRANCHES[(BRANCHES.indexOf(z) + 11) % 12];
      assert.deepEqual(hit(`甲${prev} 丙${z} 乙${prev} 庚${z}`, '天医'), [0, 2]);
    }
  }
});
test('红艳只查日干，福星可查年干或日干，灾煞可查年支或日支', () => {
  const fu = ['寅子','卯丑','寅子','亥','申','未','午','巳','辰','卯丑'];
  for (const [i, g] of [...STEMS].entries()) for (const z of BRANCHES) {
    assert.equal(hit(`甲子 甲寅 ${g}辰 乙${z}`, '红艳煞').includes(3), '午午寅未辰辰戌酉子申'[i] === z);
    assert.equal(hit(`${g}子 甲寅 ${g}辰 乙${z}`, '福星贵人').includes(3), fu[i].includes(z));
  }
  assert.deepEqual(hit('辛巳 乙巳 甲辰 甲寅', '福星贵人'), [0, 1, 3]);
  assert.deepEqual(hit('甲寅 乙酉 乙卯 丙子', '灾煞'), [1, 3]);
  assert.deepEqual(hit('甲申 癸卯 乙丑 甲午', '灾煞'), [1, 3]);
});
test('新旧神煞均有温和释义和繁体词条', () => {
  const names = '天乙贵人 太极贵人 国印贵人 文昌贵人 金舆 禄神 羊刃 华盖 驿马 桃花 将星 劫煞 亡神 红鸾 天喜 孤辰 寡宿 勾绞 天德贵人 月德贵人 金神 魁罡 阴差阳错 十恶大败 地网 天罗 童子煞 天赦 三奇贵人 学堂 词馆 德秀贵人 红艳煞 天医 福星贵人 灾煞'.split(' ');
  for (const name of names) {
    assert.ok(SHENSHA_TIP[name]?.length > 5, name);
    assert.doesNotMatch(SHENSHA_TIP[name], /凶|灾祸/);
  }
  assert.equal(toTrad('三奇贵人 学堂 词馆 红艳煞 天医 灾煞 偏强 从弱 调候通关 恢复自动'), '三奇貴人 學堂 詞館 紅豔煞 天醫 災煞 偏強 從弱 調候通關 恢復自動');
});
