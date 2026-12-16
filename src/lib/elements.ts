import { LunarUtil } from 'lunar-javascript';

export const STEMS = '甲乙丙丁戊己庚辛壬癸';
export const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
export const ELEM = ['木', '火', '土', '金', '水'];
export const ECLS = ['e-mu', 'e-huo', 'e-tu', 'e-jin', 'e-shui'];
export const SE = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
export const BE = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
export const BQ = [9, 5, 0, 1, 4, 2, 3, 5, 6, 7, 4, 8];

export const elemOf = (c: string) => {
  const i = STEMS.indexOf(c);
  return i >= 0 ? SE[i] : BE[BRANCHES.indexOf(c)];
};

// 按木火土金水的下标记录合化五行，合盘与原局共用。
export const STEM_HE: Record<string, number> = { 甲己: 2, 乙庚: 3, 丙辛: 4, 丁壬: 0, 戊癸: 1 };
export const LIU_HE: Record<string, number> = { 子丑: 2, 寅亥: 0, 卯戌: 1, 辰酉: 3, 巳申: 4, 午未: 2 };
export const SAN_HE: Record<string, number> = { 申子辰: 4, 寅午戌: 1, 巳酉丑: 3, 亥卯未: 0 };

/** 本、中、余气按 6:3:1 分配，独藏和双藏按实际藏干归一。 */
export function hiddenQi(z: string, hide: string[] = LunarUtil.ZHI_HIDE_GAN[z]) {
  const weights = [6, 3, 1];
  const total = weights.slice(0, hide.length).reduce((a, b) => a + b, 0);
  return hide.map((g, i) => ({ element: elemOf(g), share: weights[i] / total }));
}
