<script lang="ts">
  import Segmented from '../components/Segmented.svelte';
  import Glyph from '../components/Glyph.svelte';
  import WheelPicker from '../components/WheelPicker.svelte';
  import { press } from '../lib/actions';
  import { springCurve, T } from '../lib/spring';
  import { PROVINCES, BY_PROVINCE, findProvince } from '../lib/cities';
  import { toTrueSolar, fmtTime, type YMDHM } from '../lib/solar';
  import { buildChart, eCls, hourIndex, BRANCHES, type Gender } from '../lib/bazi';
  import type { Profile } from '../lib/settings.svelte';

  let { onfinish, oncancel, initial = null }: { onfinish: (p: Profile) => void; oncancel?: () => void; initial?: Profile | null } = $props();

  const init = () => initial;
  const i0 = init()?.input;
  const initCity = init()?.city;
  const initProv = findProvince(initCity?.n);

  let step = $state(0);
  let dir = $state(1);
  let gender = $state<string>(String(init()?.gender ?? 1));

  // 日期 / 时间（用物理阻尼滚轮，不用丑陋的浏览器原生弹窗）
  let year = $state(i0?.y ?? 1995);
  let month = $state(i0?.m ?? 1);
  let day = $state(i0?.d ?? 1);
  let hour = $state(i0?.h ?? 12);
  let minute = $state(i0?.mi ?? 0);
  let isTrue = $state(init()?.inputIsTrueSolar ?? false);

  const YEARS = Array.from({ length: 120 }, (_, i) => ({ value: 1920 + i, label: String(1920 + i) }));
  const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1).padStart(2, '0') }));
  const HOURS = Array.from({ length: 24 }, (_, i) => ({ value: i, label: String(i).padStart(2, '0') }));
  const MINS = Array.from({ length: 60 }, (_, i) => ({ value: i, label: String(i).padStart(2, '0') }));

  const maxDay = $derived(new Date(year, month, 0).getDate());
  const DAYS = $derived(Array.from({ length: maxDay }, (_, i) => ({ value: i + 1, label: String(i + 1).padStart(2, '0') })));
  $effect(() => {
    if (day > maxDay) day = maxDay;
  });

  const shichen = $derived(BRANCHES[hourIndex(hour)] + '时');

  // 出生地：省份 + 城市两列物理滚轮
  let prov = $state(initProv);
  const provItems = PROVINCES.map((p) => ({ value: p, label: p }));
  const provCities = $derived(BY_PROVINCE[prov] ?? BY_PROVINCE['北京']);
  const cityItems = $derived(provCities.map((c) => ({ value: c.n, label: c.n })));
  let cityName = $state(initCity?.n && BY_PROVINCE[initProv]?.some((c) => c.n === initCity.n) ? initCity.n : BY_PROVINCE[initProv][0].n);
  let manualMode = $state(false);
  let manualLng = $state(initCity && !BY_PROVINCE[initProv]?.some((c) => c.n === initCity.n) ? String(initCity.lng) : '');

  function onProvChange(p: string) {
    prov = p;
    const list = BY_PROVINCE[p] ?? [];
    if (list.length) cityName = list[0].n;
  }

  const city = $derived.by((): { n: string; lng: number } | null => {
    if (manualMode) {
      const v = parseFloat(manualLng);
      if (Number.isFinite(v) && v >= -180 && v <= 180) {
        return { n: `${v >= 0 ? '东经' : '西经'}${Math.abs(v)}°`, lng: v };
      }
      return null;
    }
    const found = provCities.find((c) => c.n === cityName) ?? provCities[0];
    return found ? { n: found.n, lng: found.lng } : null;
  });

  const input = $derived<YMDHM>({ y: year, m: month, d: Math.min(day, maxDay), h: hour, mi: minute });
  const conv = $derived(!isTrue && city ? toTrueSolar(input, city.lng) : null);
  const solar = $derived(isTrue ? input : conv?.time ?? null);
  const chart = $derived(solar ? buildChart(solar.y, solar.m, solar.d, solar.h, solar.mi, +gender as Gender) : null);

  const steps = $derived(isTrue ? [0, 1, 3] : [0, 1, 2, 3]);
  const canNext = $derived(step === 2 ? !!city : true);

  function go(d: number) {
    const i = steps.indexOf(step) + d;
    if (i < 0 || i >= steps.length) return;
    dir = d;
    step = steps[i];
  }
  function finish() {
    if (!solar) return;
    onfinish({ gender: +gender as Gender, input, inputIsTrueSolar: isTrue, city: isTrue ? undefined : city ?? undefined, solar });
  }

  const c = springCurve(T.layout);
  function stepIn(_n: Element, p: { dir: number }) {
    return { duration: c.duration, css: (t: number) => { const e = c.easing(t); return `opacity:${Math.min(1, t * 1.8)};transform:translateX(${(1 - e) * 32 * p.dir}px)`; } };
  }
  function stepOut(_n: Element, p: { dir: number }) {
    return { duration: 180, css: (t: number, u: number) => `opacity:${t * t};transform:translateX(${-u * 24 * p.dir}px)` };
  }
  const fmtOff = (m: number) => `${m >= 0 ? '+' : '−'}${Math.abs(m).toFixed(1)} 分钟`;
</script>

<div class="ob">
  {#if oncancel}
    <button class="close" use:press={{ depth: 0.9 }} onclick={oncancel} title="取消并返回（或点击卡片外部）">×</button>
  {/if}
  <div class="stage">
    {#key step}
      <div class="page" in:stepIn={{ dir }} out:stepOut={{ dir }}>
        {#if step === 0}
          <div class="title">你好</div>
          <div class="desc sub">记下你的生辰，之后每天都和它对照。</div>
          <div class="row"><span class="lab sub">性别</span>
            <Segmented options={[['1', '乾造 · 男'], ['0', '坤造 · 女']]} value={gender} onchange={(v) => (gender = v)} /></div>
        {:else if step === 1}
          <div class="title">出生时间</div>
          <div class="desc sub">公历北京时间 · 滚轮或拖动选择</div>

          <div class="sec">
            <div class="sech"><span class="sub">日期</span><span class="badge">{year}.{String(month).padStart(2, '0')}.{String(day).padStart(2, '0')}</span></div>
            <div class="drum">
              <div class="band"></div>
              <WheelPicker items={YEARS} value={year} onchange={(v) => (year = v)} unit="年" flex={1.3} />
              <WheelPicker items={MONTHS} value={month} onchange={(v) => (month = v)} unit="月" />
              <WheelPicker items={DAYS} value={day} onchange={(v) => (day = v)} unit="日" />
            </div>
          </div>

          <div class="sec">
            <div class="sech"><span class="sub">时间</span><span class="badge hz">{shichen}</span></div>
            <div class="drum">
              <div class="band"></div>
              <WheelPicker items={HOURS} value={hour} onchange={(v) => (hour = v)} unit="时" />
              <span class="colon sub">:</span>
              <WheelPicker items={MINS} value={minute} onchange={(v) => (minute = v)} unit="分" />
            </div>
          </div>

          <label class="check"><input type="checkbox" bind:checked={isTrue} /><span>这已经是真太阳时（跳过出生地）</span></label>
        {:else if step === 2}
          <div class="title">出生地</div>
          <div class="desc sub">滚轮选择省市，自动按经度换算真太阳时。</div>
          {#if !manualMode}
            <div class="sec">
              <div class="drum drum5">
                <div class="band"></div>
                <WheelPicker rows={5} items={provItems} value={prov} onchange={onProvChange} />
                <div class="vsep"></div>
                <WheelPicker rows={5} items={cityItems} value={cityName} onchange={(v) => (cityName = v)} />
              </div>
            </div>
            {#if city}
              <div class="hint sub">{prov} · {city.n}（{city.lng}°E）· 修正 {fmtOff((city.lng - 120) * 4)}</div>
            {/if}
          {:else}
            <div class="row">
              <span class="lab sub">经度</span>
              <input class="field sel" type="number" step="0.1" min="-180" max="180" placeholder="如 113.3（东经正、西经负）" bind:value={manualLng} />
            </div>
          {/if}
          <button class="link" onclick={() => (manualMode = !manualMode)}>
            {manualMode ? '← 返回省市滚轮' : '海外或找不到？手动输入经度'}
          </button>
        {:else}
          <div class="title">确认生辰</div>
          {#if solar}
            <div class="desc sub">
              {#if isTrue}真太阳时 {fmtTime(solar)}
              {:else if conv}
                北京时间 {fmtTime(input)}<br />
                真太阳时 <b style="color:var(--ink)">{fmtTime(solar)}</b>
                <span class="tiny">（经度 {fmtOff(conv.lngFix)}，均时差 {fmtOff(conv.eot)}{conv.dst ? '，夏令时 −60 分钟' : ''}）</span>
              {/if}
            </div>
          {/if}
          {#if chart}
            <div class="pillars">
              {#each chart.pillars as p, i}
                <div class="pc">
                  <Glyph c={p.g} size={30} cls={eCls(p.g)} delay={120 + i * 70} />
                  <Glyph c={p.z} size={30} cls={eCls(p.z)} delay={160 + i * 70} />
                </div>
              {/each}
            </div>
            <div class="desc sub center">{chart.dayMaster}日主 · {chart.qiyun}</div>
          {/if}
        {/if}
      </div>
    {/key}
  </div>
  <div class="nav">
    {#if steps.indexOf(step) > 0}
      <button class="btn ghost" use:press onclick={() => go(-1)}>上一步</button>
    {:else if oncancel}
      <button class="btn ghost" use:press onclick={oncancel}>取消</button>
    {:else}<span></span>{/if}
    {#if step === 3}
      <button class="btn" use:press onclick={finish} disabled={!solar}>完成</button>
    {:else}
      <button class="btn" use:press onclick={() => go(1)} disabled={!canNext}>下一步</button>
    {/if}
  </div>
</div>

<style>
  .ob { position: relative; width: 312px; padding: 20px 22px 16px; }
  .close {
    position: absolute; top: 14px; right: 14px; z-index: 2; width: 28px; height: 28px; border-radius: 50%;
    display: inline-flex; align-items: center; justify-content: center; font-size: 17px; line-height: 1;
    color: var(--sub); background: transparent;
  }
  .close:hover { background: var(--tint); color: var(--ink); }
  .stage { display: grid; }
  .page { grid-area: 1 / 1; }
  .title { font-size: 17px; font-weight: 600; }
  .desc { font-size: 12px; margin-top: 4px; line-height: 1.6; }
  .desc.center { text-align: center; margin-top: 8px; }
  .tiny { display: block; font-size: 12px; opacity: .88; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 13px; }
  .lab { font-size: 12px; flex-shrink: 0; }

  .sec { margin-top: 12px; }
  .sech { display: flex; justify-content: space-between; align-items: center; font-size: 12px; margin-bottom: 6px; padding: 0 2px; }
  .badge { font-size: 12px; font-variant-numeric: tabular-nums; padding: 1px 8px; border-radius: 999px; background: var(--tint); color: var(--ink); }
  .drum {
    position: relative; display: flex; align-items: center; padding: 2px 6px;
    border-radius: 14px; background: var(--wheel-bg); border: 1px solid var(--wheel-bd);
  }
  .band {
    position: absolute; left: 6px; right: 6px; top: 50%; height: 32px; transform: translateY(-50%);
    border-radius: 9px; background: var(--wheel-hi); border: 1px solid var(--wheel-bd);
    box-shadow: 0 1px 4px rgba(0, 0, 0, .06); pointer-events: none;
  }
  .colon { position: relative; z-index: 1; font-weight: 600; padding: 0 2px; }
  .vsep { width: 1px; height: 64%; background: var(--line); flex-shrink: 0; opacity: .7; }

  .field {
    background: var(--field-bg); border: 1px solid var(--field-bd); border-radius: 10px; padding: 6px 10px; outline: none;
    font-size: 13px; color: var(--ink); user-select: text; -webkit-user-select: text;
  }
  .field:focus { border-color: var(--acc); box-shadow: 0 0 0 2px color-mix(in srgb, var(--acc) 22%, transparent); }
  .sel { flex: 1; min-width: 0; }
  .hint { font-size: 12px; margin-top: 9px; text-align: center; }
  .link { font-size: 12px; color: var(--acc); margin-top: 8px; display: inline-block; }
  .link:hover { text-decoration: underline; }
  .check { display: flex; align-items: center; gap: 6px; margin-top: 12px; font-size: 12px; color: var(--sub); cursor: pointer; }
  .check input { accent-color: var(--acc); }
  .pillars { display: flex; justify-content: center; gap: 22px; margin-top: 14px; }
  .pc { display: flex; flex-direction: column; align-items: center; }
  .nav { display: flex; justify-content: space-between; margin-top: 16px; }
  .btn {
    padding: 7px 18px; border-radius: 999px; font-size: 13px; font-weight: 500;
    background: var(--acc); color: #fff; box-shadow: 0 4px 14px color-mix(in srgb, var(--acc) 35%, transparent);
  }
  .btn:disabled { opacity: .4; pointer-events: none; }
  .btn.ghost { background: var(--tint); color: var(--ink); box-shadow: none; }
</style>
