import '../styles/base.css';
import { mount } from 'svelte';
import { initSettings } from '../lib/settings.svelte';
import Widget from './Widget.svelte';

initSettings().then(() => {
  mount(Widget, { target: document.getElementById('app')!, intro: true });
});
