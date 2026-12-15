<script lang="ts">
  import Cell from '../components/Cell.svelte';
  import Glyph from '../components/Glyph.svelte';
  import { tr } from '../lib/i18n';
  import type { Pillar, RelResult, Level } from '../lib/bazi';

  let { tp, rel, me, level, god, lit, trad, dark }: {
    tp: Pillar[]; rel: RelResult | null; me: string; level: Level; god: string; lit: boolean; trad: boolean; dark: boolean;
  } = $props();
</script>

<div class="mini">
  <div class="day">
    <Cell c={tp[2][0]} k="t-g-2" {rel} {me} {lit} {trad} size={54} glow={dark} />
    <Cell c={tp[2][1]} k="t-z-2" {rel} {me} {lit} {trad} size={54} glow={dark} delay={40} />
  </div>
  <div class="foot sub">
    <span class="hr"><Glyph c={tp[3][1]} size={12} cls="sub" /></span>{tr('时', trad)} · {tr(god, trad)} ·
    <span class="hz" style="color:{level.c}">{tr(level.w, trad)}</span>
  </div>
</div>

<style>
  .mini { width: 134px; padding: 16px 0 12px; display: flex; flex-direction: column; align-items: center; white-space: nowrap; }
  .day { display: flex; flex-direction: column; align-items: center; line-height: 1.1; }
  .foot { font-size: 12px; margin-top: 8px; display: flex; align-items: center; gap: 4px; }
  .hr :global(.glyph) { line-height: 1; font-weight: 400; }
  .hr :global(.g) { font-family: var(--ui-font); font-weight: 400; }
</style>
