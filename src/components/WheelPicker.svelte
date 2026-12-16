<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { Spring, T, clamp, rubber } from '../lib/spring';

  export type WheelItem = { value: string | number; label: string };

  let {
    items,
    value,
    onchange,
    rows = 3,
    unit = '',
    flex = 1,
  }: {
    items: WheelItem[];
    value: string | number;
    onchange: (v: any) => void;
    rows?: 3 | 5;
    unit?: string;
    flex?: number;
  } = $props();

  const ROW_H = 32;
  const height = $derived(rows * ROW_H);
  const mid = $derived((rows - 1) / 2);

  const idxOf = (v: string | number) => Math.max(0, items.findIndex((x) => x.value === v));

  const pos = new Spring(untrack(() => idxOf(value)), { stiffness: 320, damping: 32, restDelta: 0.002, restSpeed: 0.01 });
  let cur = $state(pos.value);
  const off = pos.on((v) => (cur = v));
  onDestroy(off);

  let dragging = false;
  let downY = 0;
  let startPos = 0;
  let lastY = 0;
  let lastT = 0;
  let vel = 0;
  let moved = false;

  // 外部 value / items 变更时同步滚轮位置
  $effect(() => {
    const max = Math.max(0, items.length - 1);
    const target = clamp(idxOf(value), 0, max);
    if (!dragging && Math.abs(pos.target - target) > 0.001) {
      if (pos.value > max || Math.abs(pos.value - target) > 12) pos.set(target);
      else pos.to(target, T.layout);
    }
  });

  function commit(idx: number, velocity = 0) {
    const max = Math.max(0, items.length - 1);
    const next = clamp(Math.round(idx), 0, max);
    pos.to(next, { stiffness: 320, damping: 30, restDelta: 0.002 }, velocity);
    const item = items[next];
    if (item && item.value !== value) onchange(item.value);
  }

  let wheelAcc = 0;
  let wheelBounceT: ReturnType<typeof setTimeout> | undefined;
  function onWheel(e: WheelEvent) {
    e.preventDefault();
    e.stopPropagation();
    const max = Math.max(0, items.length - 1);
    // 兼容普通鼠标滚轮（每格 ~100px）与触控板精细滚动
    wheelAcc += e.deltaY;
    const step = Math.trunc(wheelAcc / 42);
    if (step === 0) return;
    wheelAcc -= step * 42;
    const raw = Math.round(pos.target) + step;
    if (raw < 0 || raw > max) {
      // 边界轻度橡皮筋回弹
      pos.to(rubber(raw, 0, max, 0.35, 0.55), T.press);
      clearTimeout(wheelBounceT);
      wheelBounceT = setTimeout(() => commit(clamp(raw, 0, max)), 110);
    } else {
      commit(raw);
    }
  }

  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
    moved = false;
    downY = lastY = e.clientY;
    lastT = performance.now();
    startPos = pos.value;
    vel = 0;
  }
  function onMove(e: PointerEvent) {
    if (!dragging) return;
    const dy = e.clientY - downY;
    if (Math.abs(dy) > 3) moved = true;
    const max = Math.max(0, items.length - 1);
    const rowH = (e.currentTarget as HTMLElement).getBoundingClientRect().height / rows || ROW_H;
    const raw = startPos - dy / rowH;
    const next = rubber(raw, 0, max, 0.45, 1.4);
    const t = performance.now();
    const dt = Math.max(8, t - lastT) / 1000;
    const instV = -((e.clientY - lastY) / rowH) / dt;
    vel = vel * 0.55 + instV * 0.45;
    lastY = e.clientY;
    lastT = t;
    pos.set(next);
  }
  function onUp(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    if (!moved) {
      // 点击滚轮上下行直接滚到该项
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const rowH = rect.height / rows || ROW_H;
      const clickedRow = Math.floor((e.clientY - rect.top) / rowH);
      commit(Math.round(pos.value) + (clickedRow - mid));
    } else {
      // 惯性滑行后落入最近刻度
      const projected = pos.value + clamp(vel * 0.16, -15, 15);
      commit(projected, clamp(vel * 0.35, -20, 20));
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowUp') { e.preventDefault(); commit(Math.round(pos.target) - 1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); commit(Math.round(pos.target) + 1); }
    else if (e.key === 'PageUp') { e.preventDefault(); commit(Math.round(pos.target) - 5); }
    else if (e.key === 'PageDown') { e.preventDefault(); commit(Math.round(pos.target) + 5); }
  }

  // 只渲染当前中心上下 4 条，保证百余年列表也满帧流畅
  const visible = $derived.by(() => {
    const center = Math.round(cur);
    const lo = Math.max(0, center - (mid + 2));
    const hi = Math.min(items.length - 1, center + (mid + 2));
    const out: { idx: number; item: WheelItem }[] = [];
    for (let i = lo; i <= hi; i++) out.push({ idx: i, item: items[i] });
    return out;
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="wheel"
  style="height:{height}px;flex:{flex}"
  tabindex="0"
  onwheel={onWheel}
  onpointerdown={onDown}
  onpointermove={onMove}
  onpointerup={onUp}
  onpointercancel={onUp}
  onkeydown={onKey}
>
  <div class="list">
    {#each visible as { idx, item } (item.value)}
      {@const d = idx - cur}
      {@const y = Math.round((mid + d) * ROW_H)}
      {@const ad = Math.abs(d)}
      <div
        class="item"
        class:active={ad < 0.35}
        style="transform:translateY({y}px);opacity:{clamp(1 - ad * 0.38, 0.16, 1)}"
      >
        <span class="lbl">{item.label}</span>
        {#if unit && ad < 0.5}<span class="unit sub">{unit}</span>{/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .wheel {
    position: relative;
    overflow: hidden;
    touch-action: none;
    cursor: ns-resize;
    outline: none;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 28%, #000 72%, transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0%, #000 28%, #000 72%, transparent 100%);
  }
  .list { position: relative; width: 100%; height: 100%; }
  .item {
    position: absolute; left: 0; right: 0; top: 0; height: 32px;
    display: flex; align-items: center; justify-content: center; gap: 2px;
    font-size: 13px; color: var(--sub); font-variant-numeric: tabular-nums;
    white-space: nowrap; transition: none;
  }
  .item.active {
    font-size: 14px; font-weight: 600; color: var(--ink);
  }
  .unit { font-size: 11px; font-weight: 400; margin-top: 1px; }
</style>
