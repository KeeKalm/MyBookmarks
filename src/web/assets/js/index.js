(function () {
  'use strict';

  /**
   * 导航页（仪表盘）脚本：PAGE-04 / PAGE-05 / SRCH-07 / SRCH-08 / UX-03。
   * - 展示总书签数、标签数、状态标记、最近成功生成时间、最后尝试生成时间；
   * - FATAL 时状态只显示“生成失败”（链接到日志页 FATAL），其余统计与时间保持上次成功值；
   * - 无 FATAL 时展示 ERROR 与 WARN 数量，分别链接到日志页对应级别；
   * - 搜索：回车或按钮触发，跳转书签浏览页并定位根目录，范围“整个”；输入过程不触发搜索。
   */
  var api = window.MyBookmarks || {};
  var meta = api.meta || null;
  var searchInput = document.getElementById('search-input');
  var searchForm = document.getElementById('search-form');
  var clearBtn = document.getElementById('clear-btn');

  function setText(id, text) {
    var node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function formatCount(value) {
    return typeof value === 'number' && isFinite(value) ? String(value) : '—';
  }

  function statusLink(href, className, text) {
    var link = document.createElement('a');
    link.href = href;
    link.className = 'status-link ' + className;
    link.textContent = text;
    return link;
  }

  function applySiteTitle() {
    var title = meta && typeof meta.site_title === 'string' && meta.site_title ? meta.site_title : 'MyBookmarks';
    document.title = title;
    setText('site-title', title);
    setText('brand-link', title);
  }

  function renderMeta() {
    var statusBox = document.getElementById('stat-status');
    if (!statusBox) return;
    statusBox.textContent = '';
    if (!meta) {
      statusBox.appendChild(statusLink('log.html#level=FATAL', 'status-failed', '生成失败'));
      return;
    }
    setText('stat-total', formatCount(meta.total_bookmarks));
    setText('stat-tags', formatCount(meta.tag_count));
    setText('stat-last-success', typeof meta.last_success_time === 'string' && meta.last_success_time ? meta.last_success_time : '—');
    setText('stat-last-attempt', typeof meta.last_attempt_time === 'string' && meta.last_attempt_time ? meta.last_attempt_time : '—');

    var failed = meta.status === 'failed' || (typeof meta.fatal_count === 'number' && meta.fatal_count > 0);
    if (failed) {
      statusBox.appendChild(statusLink('log.html#level=FATAL', 'status-failed', '生成失败'));
      return;
    }
    var errorCount = typeof meta.error_count === 'number' ? meta.error_count : 0;
    var warnCount = typeof meta.warn_count === 'number' ? meta.warn_count : 0;
    statusBox.appendChild(statusLink('log.html#level=ERROR', 'status-error', 'ERROR ' + errorCount));
    statusBox.appendChild(statusLink('log.html#level=WARN', 'status-warn', 'WARN ' + warnCount));
  }

  function isEditable(target) {
    if (!target || !target.tagName) return false;
    var tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
  }

  function isFormControl(target) {
    if (!target || !target.tagName) return false;
    var tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function submitSearch() {
    var q = searchInput ? searchInput.value.trim() : '';
    var hash = 'dir=%2F&scope=all';
    if (q !== '') hash = 'dir=%2F&q=' + encodeURIComponent(q) + '&scope=all';
    window.location.href = 'bookmarks.html#' + hash;
  }

  function clearInput() {
    if (!searchInput) return;
    searchInput.value = '';
    searchInput.focus();
  }

  if (searchForm && searchInput) {
    searchForm.addEventListener('submit', function (event) {
      event.preventDefault();
      submitSearch();
    });
  }
  if (clearBtn) clearBtn.addEventListener('click', clearInput);

  document.addEventListener('keydown', function (event) {
    if (event.key === '/' && !isEditable(event.target)) {
      event.preventDefault();
      if (searchInput) searchInput.focus();
      return;
    }
    if (event.key === 'Escape') {
      if (event.target === searchInput || !isFormControl(event.target)) {
        event.preventDefault();
        clearInput();
      }
    }
  });

  applySiteTitle();
  renderMeta();
  if (searchInput) {
    try { searchInput.focus({ preventScroll: true }); } catch (err) { searchInput.focus(); }
  }
})();
