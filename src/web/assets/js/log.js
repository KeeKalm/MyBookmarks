(function () {
  'use strict';

  /**
   * 日志页脚本（META-11 / PAGE-05 / META-13）：
   * - 展示最近一次尝试的全部级别日志（logs.js 仅包含本次尝试的级别，FATAL 时只有 FATAL）；
   * - 每条展示六项字段：级别、来源文件、条目、消息、行号、时间；
   * - 支持按级别筛选（hash 参数 level）与按级别/按文件分组（hash 参数 group）；
   * - 支持导航页通过 log.html#level=ERROR|WARN|FATAL 定位对应级别。
   */
  var api = window.MyBookmarks || {};
  var meta = api.meta || {};
  var logs = api.logs || null;
  var LEVELS = ['FATAL', 'ERROR', 'WARN', 'INFO'];
  var records = logs && Array.isArray(logs.records)
    ? logs.records.filter(function (record) { return record && LEVELS.indexOf(record.level) !== -1; })
    : [];

  var contentEl = document.getElementById('log-content');
  var backToTop = document.getElementById('back-to-top');
  var state = { level: '', group: 'level' };

  function siteTitle() {
    return typeof meta.site_title === 'string' && meta.site_title ? meta.site_title : 'MyBookmarks';
  }

  function readHash() {
    var params = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
    var level = (params.get('level') || '').toUpperCase();
    if (LEVELS.indexOf(level) === -1) level = '';
    state.level = level;
    state.group = params.get('group') === 'file' ? 'file' : 'level';
  }

  function buildHash() {
    var parts = [];
    if (state.level) parts.push('level=' + encodeURIComponent(state.level));
    parts.push('group=' + encodeURIComponent(state.group));
    return '#' + parts.join('&');
  }

  function updateHash() {
    var next = buildHash();
    if (window.location.hash !== next) window.location.hash = next;
  }

  function updateControls() {
    var levelButtons = document.querySelectorAll('#level-filter .chip');
    for (var i = 0; i < levelButtons.length; i += 1) {
      var btn = levelButtons[i];
      var active = (btn.getAttribute('data-level') || '') === state.level;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    var groupButtons = document.querySelectorAll('#group-switch .chip');
    for (var j = 0; j < groupButtons.length; j += 1) {
      var gbtn = groupButtons[j];
      var gActive = (gbtn.getAttribute('data-group') || '') === state.group;
      gbtn.classList.toggle('is-active', gActive);
      gbtn.setAttribute('aria-pressed', gActive ? 'true' : 'false');
    }
  }

  function createBadge(level) {
    var badge = document.createElement('span');
    badge.className = 'badge badge-' + level.toLowerCase();
    badge.textContent = level;
    return badge;
  }

  function createEntry(record) {
    var li = document.createElement('li');
    li.className = 'log-entry log-level-' + record.level;

    var head = document.createElement('div');
    head.className = 'log-entry-head';
    head.appendChild(createBadge(record.level));
    var message = document.createElement('span');
    message.className = 'log-message';
    message.textContent = record.message || '（无消息）';
    head.appendChild(message);
    li.appendChild(head);

    var metaList = document.createElement('dl');
    metaList.className = 'log-meta';
    function addMeta(label, value) {
      var wrap = document.createElement('div');
      var dt = document.createElement('dt');
      dt.textContent = label;
      var dd = document.createElement('dd');
      dd.textContent = value === '' || value === null || value === undefined ? '—' : String(value);
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      metaList.appendChild(wrap);
    }
    addMeta('级别', record.level);
    addMeta('来源文件', record.file || '—');
    addMeta('条目', record.item || '—');
    addMeta('行号', typeof record.line === 'number' && record.line > 0 ? String(record.line) : '—');
    addMeta('时间', record.time || '—');
    li.appendChild(metaList);

    return li;
  }

  function createEmpty(title, hint) {
    var box = document.createElement('div');
    box.className = 'empty-state';
    var h = document.createElement('h2');
    h.textContent = title;
    box.appendChild(h);
    var p = document.createElement('p');
    p.textContent = hint;
    box.appendChild(p);
    return box;
  }

  function createGroup(labelNode, groupKey, list, showFileTitle) {
    var section = document.createElement('section');
    section.className = 'log-group';
    section.setAttribute('data-group', groupKey);

    var title = document.createElement('h2');
    title.className = 'log-group-title';
    title.appendChild(labelNode);
    var count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = list.length + ' 条';
    title.appendChild(count);
    section.appendChild(title);

    var ul = document.createElement('ul');
    ul.className = 'log-list';
    list.forEach(function (record) { ul.appendChild(createEntry(record)); });
    section.appendChild(ul);
    return section;
  }

  function render() {
    if (!contentEl) return;
    contentEl.textContent = '';

    var filtered = records.filter(function (record) { return !state.level || record.level === state.level; });
    var subtitle = document.getElementById('log-subtitle');
    if (subtitle) {
      var attempt = logs && typeof logs.attempt_time === 'string' && logs.attempt_time ? logs.attempt_time : (meta.last_attempt_time || '—');
      subtitle.textContent = '最近一次尝试生成时间：' + attempt + ' · 显示 ' + filtered.length + ' 条日志' + (state.level ? '（' + state.level + '）' : '（全部级别）');
    }

    updateControls();

    if (records.length === 0) {
      contentEl.appendChild(createEmpty('没有日志记录', '最近一次尝试没有可显示的日志。'));
      return;
    }
    if (filtered.length === 0) {
      contentEl.appendChild(createEmpty('该级别下没有日志', '请切换其他级别或查看全部日志。'));
      return;
    }

    if (state.group === 'level') {
      LEVELS.forEach(function (level) {
        var list = filtered.filter(function (record) { return record.level === level; });
        if (list.length === 0) return;
        contentEl.appendChild(createGroup(createBadge(level), level, list, false));
      });
    } else {
      var order = [];
      var groups = {};
      filtered.forEach(function (record) {
        var file = record.file || '（未知来源）';
        if (!groups[file]) {
          groups[file] = [];
          order.push(file);
        }
        groups[file].push(record);
      });
      order.forEach(function (file) {
        var name = document.createElement('span');
        name.className = 'group-name';
        name.textContent = file;
        contentEl.appendChild(createGroup(name, file, groups[file], true));
      });
    }
  }

  function updateBackToTop() {
    if (!backToTop) return;
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    backToTop.hidden = y < 300;
  }

  function init() {
    var title = siteTitle();
    document.title = '日志 - ' + title;
    var brand = document.getElementById('brand-link');
    if (brand) brand.textContent = title;

    var levelGroup = document.getElementById('level-filter');
    if (levelGroup) {
      levelGroup.addEventListener('click', function (event) {
        var btn = event.target && event.target.closest ? event.target.closest('button[data-level]') : null;
        if (!btn) return;
        state.level = btn.getAttribute('data-level') || '';
        updateHash();
        render();
      });
    }
    var groupSwitch = document.getElementById('group-switch');
    if (groupSwitch) {
      groupSwitch.addEventListener('click', function (event) {
        var btn = event.target && event.target.closest ? event.target.closest('button[data-group]') : null;
        if (!btn) return;
        state.group = btn.getAttribute('data-group') === 'file' ? 'file' : 'level';
        updateHash();
        render();
      });
    }

    window.addEventListener('hashchange', function () {
      readHash();
      render();
    });
    window.addEventListener('scroll', updateBackToTop, { passive: true });
    if (backToTop) {
      backToTop.addEventListener('click', function () {
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      });
    }

    readHash();
    render();
    updateBackToTop();
  }

  init();
})();
