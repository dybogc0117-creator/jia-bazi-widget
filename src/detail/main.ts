import '../styles/base.css';
import { mount } from 'svelte';
import { initSettings } from '../lib/settings.svelte';
import Detail from './Detail.svelte';

initSettings().then(() => {
  mount(Detail, { target: document.getElementById('app')! });
});
