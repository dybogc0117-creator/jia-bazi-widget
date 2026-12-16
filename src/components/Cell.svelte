<script lang="ts">
  import Glyph from './Glyph.svelte';
  import { eCls, charTip, charRel, type RelResult } from '../lib/bazi';
  import { tr } from '../lib/i18n';
  import { springTo } from '../lib/actions';

  let {
    c, k, rel, me, lit = false, tags = true, size = 38, delay = 0, trad = false, glow = false,
  }: {
    c: string; k: string; rel: RelResult | null; me: string; lit?: boolean; tags?: boolean;
    size?: number; delay?: number; trad?: boolean; glow?: boolean;
  } = $props();

  const r = $derived(rel ? charRel(rel, k) : { he: false, ch: false, xh: false });
  const on = $derived(r.he || r.ch || r.xh);
  const tag = $derived(r.ch ? '冲' : r.he ? '合' : rel?.list.find(x => x.keys.includes(k))?.type ?? '');
  const muted = $derived(lit && !on);
</script>

<span class="cell" use:springTo={{ opacity: muted ? 0.32 : 1, scale: 1 }}>
  <Glyph {c} {size} {delay} cls="{eCls(c)} {glow ? 'glow' : ''} {muted ? 'muted' : ''}" title={tr(charTip(c, me), trad)} />
  {#if lit && tags && on}
    <span class="tag" class:ch={r.ch} class:xh={!r.ch && !r.he && r.xh}>{tr(tag, trad)}</span>
  {/if}
</span>

<style>
  .cell { position: relative; display: inline-flex; justify-content: center; }
  :global(.muted) { color: var(--sub) !important; text-shadow: none !important; }
  .tag {
    position: absolute; top: -2px; right: -13px;
    font: 700 12px var(--ui-font); color: var(--he);
  }
  .tag.ch { color: var(--ch); }
  .tag.xh { color: var(--xh); }
</style>
