<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Spring, T } from '../lib/spring';

  /** 分段控件：滑块用弹簧移动，移动途中按速度横向拉伸（果冻感） */
  let { options, value, onchange, small = false }: {
    options: [string, string][]; value: string; onchange: (v: string) => void; small?: boolean;
  } = $props();

  let root: HTMLDivElement;
  let thumb: HTMLDivElement;
  const x = new Spring(0, T.layout);
  const w = new Spring(0, T.layout);
  let inited = false;

  function place() {
    if (!root) return;
    const i = options.findIndex((o) => o[0] === value);
    const btn = root.querySelectorAll('button')[i] as HTMLElement | undefined;
    if (!btn) return;
    if (!inited) {
      x.set(btn.offsetLeft);
      w.set(btn.offsetWidth);
      inited = true;
    } else {
      x.to(btn.offsetLeft, T.layout);
      w.to(btn.offsetWidth, T.layout);
    }
  }

  $effect(() => {
    value; options;
    queueMicrotask(place);
  });

  const offs = [
    x.on(() => apply()),
    w.on(() => apply()),
  ];
  function apply() {
    if (!thumb) return;
    const stretch = Math.min(0.12, Math.abs(x.velocity) / 9000);
    thumb.style.width = `${w.value}px`;
    thumb.style.transform = `translateX(${x.value}px) scaleX(${1 + stretch})`;
  }
  onDestroy(() => offs.forEach((o) => o()));
</script>

<div class="seg" bind:this={root} style={small ? 'font-size:12px' : ''}>
  <div class="thumb" bind:this={thumb}></div>
  {#each options as [k, t]}
    <button class:on={k === value} style={small ? 'padding:3px 10px' : ''} onclick={() => onchange(k)}>{t}</button>
  {/each}
</div>
