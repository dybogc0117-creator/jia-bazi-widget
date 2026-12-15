<script lang="ts">
  import { springCurve, T } from '../lib/spring';

  let { c, size = 38, cls = '', delay = 0, title = '' }: { c: string; size?: number; cls?: string; delay?: number; title?: string } = $props();

  const curve = springCurve(T.roll);

  /** 新字：从下方带弹簧滑入（机械翻牌感） */
  function rollIn(_n: Element, p: { delay: number }) {
    return {
      delay: p.delay,
      duration: curve.duration,
      css: (t: number) => {
        const e = curve.easing(t);
        return `transform:translateY(${(1 - e) * 62}%) scale(${0.9 + 0.1 * e});opacity:${Math.min(1, t * 2.4)}`;
      },
    };
  }
  /** 旧字：向上滑出淡出 */
  function rollOut(_n: Element, p: { delay: number }) {
    return {
      delay: p.delay,
      duration: 240,
      css: (t: number, u: number) => `transform:translateY(${-u * 55}%) scale(${1 - 0.08 * u});opacity:${t * t}`,
    };
  }
</script>

<span class="glyph" style="font-size:{size}px" {title}>
  {#key c}
    <span class="g hz {cls}" in:rollIn={{ delay }} out:rollOut={{ delay: delay * 0.5 }}>{c}</span>
  {/key}
</span>

<style>
  .glyph {
    position: relative;
    display: inline-grid;
    line-height: 1.18;
  }
  .g {
    grid-area: 1 / 1;
    display: inline-block;
  }
</style>
