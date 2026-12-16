import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LunarUtil } from 'lunar-javascript';
import {
  buildChart, pillarsAt, pillarsForDay, baziDateKey, dayInfo, relations, charRel, LEVELS,
  dayLevel, hourLevel, summarize, STEMS, BRANCHES, ELEM,
} from '../src/lib/bazi.ts';
import { analyzeXiYong } from '../src/lib/xiyong.ts';

const pairs = s => s.split(' ').map(p => [...p]);
function chart(s) {
  const pillars = pairs(s).map(([g, z]) => ({ g, z, hide: LunarUtil.ZHI_HIDE_GAN[z] }));
  return { pillars, dayMaster: pillars[2].g };
}
const weak = buildChart(1953, 12, 12, 8, 0, 1);
const strong = buildChart(1990, 3, 11, 8, 0, 0);
const neutral = buildChart(1990, 3, 20, 8, 0, 0);
const elements = list => list.map(i => ELEM[i]).join('');

test('真实命例由公历排盘，月令、根气和透干独立计分', () => {
  assert.equal(weak.pillars.map(p => p.g + p.z).join(' '), '癸巳 甲子 丁酉 甲辰');
  const r = analyzeXiYong(weak);
  assert.equal(r.strength, '偏弱');
  assert.equal(r.pattern, '扶抑');
  assert.equal(r.score, 29);
  assert.deepEqual(r.parts, { ling: 0, di: 6.6, shi: 22, adjustment: 0 });
  assert.equal(elements(r.xi), '火木');
  assert.match(r.reason, /冬.*火/);
  assert.equal(dayLevel(['丙', '午'], weak, r).w, '吉');
  assert.equal(dayLevel(['癸', '亥'], weak, r).w, '静');
});

test('扶抑、通关、从旺、从弱和极端分数的从格限制', () => {
  const strongXi = analyzeXiYong(strong);
  assert.equal(dayLevel(['庚', '申'], strong, strongXi).w, '吉');
  assert.equal(dayLevel(['甲', '寅'], strong, strongXi).w, '静');
  for (const [c, strength, pattern] of [
    [strong, '偏强', '扶抑'], [neutral, '中和', '调候通关'],
    [chart('壬子 癸卯 甲寅 乙亥'), '极旺', '从旺'],
    [chart('庚戌 辛酉 甲戌 戊午'), '极弱', '从弱'],
    [chart('庚申 乙卯 甲子 壬子'), '偏强', '扶抑'],
    [chart('庚申 戊午 甲寅 辛酉'), '偏弱', '扶抑'],
  ]) {
    const r = analyzeXiYong(c);
    assert.equal(r.strength, strength, JSON.stringify(r));
    assert.equal(r.pattern, pattern);
    assert.ok(r.score >= 0 && r.score <= 100);
    assert.deepEqual([...r.xi, ...r.xian, ...r.ji].sort(), [0, 1, 2, 3, 4]);
    assert.equal(r.xi.length, 2);
    if (strength === '偏强' || strength === '极弱') assert.match(elements(r.xi), /^[火土金]+$/);
    if (strength === '极旺') assert.match(elements(r.xi), /^[木水火]+$/);
  }
});

test('调候按季节加权，原局合化须得令且修正不超过六分', () => {
  const summer = analyzeXiYong(chart('甲寅 丙午 丙午 戊戌'));
  assert.equal(elements(summer.xi)[0], '水');
  assert.match(summer.reason, /夏.*水/);
  assert.equal(summer.parts.adjustment, 6);
  assert.equal(analyzeXiYong(chart('甲寅 丙午 甲午 戊戌')).parts.adjustment, -6);
  assert.equal(analyzeXiYong(chart('甲寅 壬子 甲午 戊戌')).parts.adjustment, 0);
  assert.equal(analyzeXiYong(chart('甲辰 辛酉 甲午 戊子')).parts.adjustment, -3);
});

test('手动喜用按顺序生效，喜闲忌无重叠，恢复自动无残留', () => {
  const auto = analyzeXiYong(weak);
  const manual = analyzeXiYong(weak, [4, 4, 9, 3]);
  assert.deepEqual(manual.xi, [4, 3]);
  assert.deepEqual([...manual.xi, ...manual.xian, ...manual.ji].sort(), [0, 1, 2, 3, 4]);
  assert.equal(manual.score, auto.score);
  assert.equal(dayLevel(['癸', '亥'], weak, manual).w, '吉');
  assert.deepEqual(analyzeXiYong(weak, null), auto);
});

const cross = (t, u, ext = true) => relations([...t].map(z => ['甲', z]), [...u].map(z => ['甲', z]), 2, { ext });
const names = result => result.list.map(r => r.name);
test('四组三合必须跨盘，含中神才成半合，成局后不列半合，重复柱位全高亮', () => {
  for (const group of ['申子辰', '寅午戌', '巳酉丑', '亥卯未']) {
    const [a, b, c] = group;
    assert.deepEqual(names(cross(a, b)), [a + b + '半合']);
    assert.deepEqual(names(cross(c, b)), [b + c + '半合']);
    assert.ok(!names(cross(a, c)).some(n => n.endsWith('半合')));
    assert.deepEqual(names(cross(a, b + c)), [group + '三合']);
    assert.deepEqual(names(cross(c + b, a)), [group + '三合']);
    assert.ok(!names(cross(a, b + c, false)).includes(group + '三合'));
  }
  assert.ok(!names(cross('午', '申子辰')).includes('申子辰三合'));
  const r = cross('申申子', '辰辰辰').list.find(r => r.sub === '三合');
  assert.deepEqual(r.keys.sort(), ['t-z-0', 't-z-1', 't-z-2', 'u-z-0', 'u-z-1', 'u-z-2']);
  assert.equal(r.day, true);
});
test('完整三刑合并，冲不重复列刑，自刑仅跨盘，六害双向有效', () => {
  for (const group of ['寅巳申', '丑戌未']) {
    const [a, b, c] = group;
    assert.deepEqual(cross(a, b + c).list.filter(r => r.type === '刑').map(r => r.name), [group + '三刑']);
    assert.deepEqual(names(cross(a, c)), [a + c + '冲']);
    assert.ok(names(cross(a, b)).includes(a + b + '刑'));
    assert.ok(names(cross(c, b)).includes(b + c + '刑'));
  }
  for (const z of '辰午酉亥') {
    assert.deepEqual(names(cross(z, z)), [z + z + '自刑']);
    assert.ok(!names(cross('子', z + z)).includes(z + z + '自刑'));
  }
  assert.deepEqual(names(cross('子', '卯')), ['子卯刑']);
  for (const [a, b] of ['子未', '丑午', '寅巳', '卯辰', '申亥', '酉戌']) {
    const r = cross(b, a);
    assert.ok(names(r).includes(a + b + '害'));
    assert.equal(charRel(r, 't-z-0').xh, true);
    assert.equal(charRel(cross(a, b, false), 't-z-0').xh, false);
  }
});

test('同字不跨盘配对时不借用另一柱的合冲或高亮', () => {
  const tp = pairs('丙午 庚子 甲子 乙丑');
  const xy = analyzeXiYong(weak);
  const base = summarize(tp, weak, xy);
  assert.equal(base.key, '');
  assert.deepEqual(base.rel.list.find(r => r.name === '子午冲').keys, ['t-z-0', 'u-z-1']);
  assert.equal(charRel(base.rel, 't-z-2').ch, false);
  const ext = summarize(tp, weak, xy, true);
  assert.equal(ext.key, '子辰半合');
  assert.deepEqual(ext.rel.list.find(r => r.name === '子辰半合').keys, ['t-z-1', 't-z-2', 'u-z-3']);
  assert.deepEqual(cross('申子辰', '申').list.find(r => r.sub === '三合').keys, ['t-z-1', 't-z-2', 'u-z-0']);
  assert.deepEqual(cross('午午', '午午').list[0].keys, ['t-z-0', 't-z-1', 'u-z-0', 'u-z-1']);
});

test('整轮六十甲子的所有连续 30 天均有三档，日时及概要同源', () => {
  for (const c of [strong, weak, neutral]) {
    const xy = analyzeXiYong(c);
    for (const ext of [false, true]) {
      const levels = Array.from({ length: 60 }, (_, i) => {
        const p = [STEMS[i % 10], BRANCHES[i % 12]];
        const lv = dayLevel(p, c, xy, ext);
        assert.equal(hourLevel(p, c, xy, ext), lv);
        assert.equal(summarize([['丙','午'], ['庚','寅'], p, ['丁','酉']], c, xy, ext).level, lv);
        return lv;
      });
      for (let start = 0; start < 60; start++) {
        const month = levels.concat(levels).slice(start, start + 30);
        const counts = LEVELS.map(level => month.filter(l => level === l).length);
        if (!start) console.log(xy.strength, ext ? '扩展' : '基础', '吉平静', counts);
        assert.ok(counts.every(n => n > 0 && n <= 25), JSON.stringify({ xy, counts, start, ext }));
      }
    }
  }
});
test('23 点交子跨月、跨年，万年历选中日期与合盘、主卡一致', () => {
  for (const hour of [0, 22, 23]) {
    const d = new Date(2026, 11, 31, hour, 15);
    const key = baziDateKey(d);
    assert.equal(key, hour === 23 ? '2027-01-01' : '2026-12-31');
    assert.deepEqual(pillarsForDay(key, d), pillarsAt(d));
    for (const date of [key, '2026-03-01', '2024-02-29']) {
      assert.equal(pillarsForDay(date, d)[2].join(''), dayInfo(date).dg);
    }
  }
});

test('450 个公历命例的 54,000 个滚动区间不出现整月单一档位', () => {
  const cycle = Array.from({ length: 60 }, (_, i) => [STEMS[i % 10], BRANCHES[i % 12]]);
  for (let n = 0; n < 450; n++) {
    const c = buildChart(1930 + (n * 17) % 92, n % 12 + 1, 1 + (n * 11) % 28, (n * 7) % 24, 0, 0);
    const xy = analyzeXiYong(c);
    for (const ext of [false, true]) {
      const days = cycle.map(p => dayLevel(p, c, xy, ext));
      const twoCycles = days.concat(days);
      for (let i = 0; i < 60; i++) {
        assert.ok(new Set(twoCycles.slice(i, i + 30)).size >= 2, `命例 ${n}，起点 ${i}，扩展 ${ext}`);
      }
    }
  }
});
