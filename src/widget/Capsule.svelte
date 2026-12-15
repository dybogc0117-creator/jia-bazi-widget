<script lang="ts">
  import Cell from '../components/Cell.svelte';
  import { tr } from '../lib/i18n';
  import type { Pillar, RelResult, Level } from '../lib/bazi';

  let { tp, rel, me, level, lit, trad, dark }: {
    tp: Pillar[]; rel: RelResult | null; me: string; level: Level; lit: boolean; trad: boolean; dark: boolean;
  } = $props();
</script>

<div class="cap">
  <div class="pairs">
    {#each tp as p, i}
      <span class="pair">
        <Cell c={p[0]} k={'t-g-' + i} {rel} {me} {lit} {trad} tags={false} size={23} glow={dark} delay={i * 45} />
        <Cell c={p[1]} k={'t-z-' + i} {rel} {me} {lit} {trad} tags={false} size={23} glow={dark} delay={i * 45 + 25} />
      </span>
    {/each}
  </div>
  <span class="lvl" title={tr(level.tip, trad)}
    style="width:30px;height:30px;font-size:15px;background:color-mix(in srgb,{level.c} 18%,transparent);color:{level.c}">{tr(level.w, trad)}</span>
</div>

<style>
  .cap { display: flex; align-items: center; gap: 16px; padding: 7px 8px 7px 22px; white-space: nowrap; }
  .pairs { display: flex; gap: 15px; align-items: center; }
  .pair { display: inline-flex; }
</style>
