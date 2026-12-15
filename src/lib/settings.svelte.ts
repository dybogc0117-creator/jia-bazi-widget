import { load, type Store } from '@tauri-apps/plugin-store';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Gender } from './bazi';
import type { YMDHM } from './solar';

export type Layout = 'card' | 'capsule' | 'mini';
export type Profile = {
  gender: Gender;
  /** 用户输入的出生时间（北京时间，或已是真太阳时） */
  input: YMDHM;
  /** 输入是否已经是真太阳时 */
  inputIsTrueSolar: boolean;
  city?: { n: string; lng: number };
  /** 实际用于排盘的真太阳时 */
  solar: YMDHM;
};
export type ThemeMode = 'light' | 'dark' | 'auto' | 'adaptive';
export type Settings = {
  layout: Layout;
  theme: ThemeMode;
  trad: boolean;
  line: boolean;
  lit: boolean;
  level: 'desktop' | 'top' | 'normal';
  scale: number;
  pos: { x: number; y: number } | null;
  profile: Profile | null;
};

export const DEFAULTS: Settings = {
  layout: 'card',
  theme: 'auto',
  trad: false,
  line: true,
  lit: false,
  level: 'desktop',
  scale: 1,
  pos: null,
  profile: null,
};

export const settings = $state<Settings>(structuredClone(DEFAULTS));
export const ready = $state({ v: false });

let store: Store | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const me = getCurrentWindow().label;

export async function initSettings() {
  store = await load('settings.json', { autoSave: 200, defaults: {} as Record<string, unknown> });
  const saved = (await store.get<Partial<Settings>>('settings')) ?? {};
  Object.assign(settings, { ...DEFAULTS, ...saved });
  await listen<{ from: string; s: Settings }>('settings-changed', (e) => {
    if (e.payload.from !== me) Object.assign(settings, e.payload.s);
  });
  ready.v = true;
}

/** 修改设置：立即广播给其他窗口，磁盘持久化防抖（避免滑块快速拖动阻塞 IPC） */
export async function update(patch: Partial<Settings>) {
  Object.assign(settings, patch);
  const snap = $state.snapshot(settings) as Settings;
  await emit('settings-changed', { from: me, s: snap });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    store?.set('settings', $state.snapshot(settings) as Settings).catch(() => {});
  }, 180);
}

/** 是否处于深色（auto：22:00–07:00；adaptive：随背后真实亮度自适应） */
export function isDark(now = new Date(), bgLuma: number | null = null) {
  if (settings.theme === 'light') return false;
  if (settings.theme === 'dark') return true;
  if (settings.theme === 'adaptive' && bgLuma !== null) return bgLuma < 0.38;
  const h = now.getHours();
  return h >= 22 || h < 7;
}
