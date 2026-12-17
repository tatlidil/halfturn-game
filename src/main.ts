import './style.css';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { loadProfile, STORE_KEYS } from './meta/profile.ts';
import { Store } from './services/storage.ts';
import { startApp } from './ui/app.ts';
import { setLanguage } from './ui/i18n.ts';
import { registerLanguages } from './ui/languages.ts';
import { isDark } from './ui/theme.ts';

async function boot() {
  await Store.init(STORE_KEYS);
  loadProfile();
  registerLanguages();
  setLanguage(navigator.languages?.length ? navigator.languages : [navigator.language || 'en']);
  if (Capacitor.isNativePlatform()) {
    const sync = () => void StatusBar.setStyle({ style: isDark() ? Style.Dark : Style.Light }).catch(() => {});
    sync();
    new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  startApp(document.getElementById('app')!);
}

void boot();
