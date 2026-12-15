import '../styles/base.css';
import { mount } from 'svelte';
import { initSettings } from '../lib/settings.svelte';
import Menu from './Menu.svelte';

initSettings().then(() => {
  mount(Menu, { target: document.getElementById('app')! });
});
