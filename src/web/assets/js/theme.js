(function () {
  'use strict';

  /**
   * 主题初始化（UX-01）：读取 meta.theme（light / dark / system）。
   * 由各页面 <head> 中紧随 data/meta.js 之后同步加载，避免首屏闪烁。
   * system 时监听 prefers-color-scheme 变化实时切换。
   */
  var root = document.documentElement;
  var meta = (window.MyBookmarks && window.MyBookmarks.meta) || {};
  var configured = meta.theme;
  if (configured !== 'light' && configured !== 'dark' && configured !== 'system') configured = 'system';
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function resolveTheme() {
    if (configured === 'system') return media && media.matches ? 'dark' : 'light';
    return configured;
  }

  function apply() {
    var theme = resolveTheme();
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
  }

  apply();
  if (configured === 'system' && media) {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', apply);
    else if (typeof media.addListener === 'function') media.addListener(apply);
  }

  window.MyBookmarks = window.MyBookmarks || {};
  window.MyBookmarks.theme = { configured: configured, apply: apply };
})();
