(function (root) {
  'use strict';

  /**
   * 列表渲染（PAGE-03 / PAGE-08 / SRCH-10 / SRCH-11 / UX-06）：
   * - 书签条目：首行 [图标] [TITLE 超链接]，下方 [TAGS]、[DESC]；不显示 URL；
   * - TITLE 新标签页打开（target=_blank + rel=noopener noreferrer）；
   * - 图标缺失或加载失败使用默认图标；描述为空时不渲染描述节点；
   * - 高亮匹配文本；仅 URL 命中时高亮整个 TITLE；所有文本均通过 DOM API 写入，避免 XSS；
   * - 分页导航只使用链接（hash 路由），不显示结果总数（结果数量显示不在本期范围）。
   */
  var FALLBACK_ICON = 'assets/img/defaultfavicon.png';
  var FOLDER_SVG = '<svg class="folder-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.5 6.5A2 2 0 0 1 5.5 4.5h4.06c.53 0 1.04.21 1.42.59l1.09 1.09h6.43a2 2 0 0 1 2 2v9.32a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6.5z"/></svg>';

  function findRanges(text, needles) {
    var source = String(text == null ? '' : text);
    var lower = source.toLowerCase();
    var ranges = [];
    (needles || []).forEach(function (needle) {
      var value = String(needle == null ? '' : needle);
      if (!value) return;
      var needleLower = value.toLowerCase();
      if (!needleLower) return;
      var from = 0;
      while (from <= lower.length - needleLower.length) {
        var index = lower.indexOf(needleLower, from);
        if (index === -1) break;
        ranges.push([index, index + needleLower.length]);
        from = index + needleLower.length;
      }
    });
    if (ranges.length === 0) return ranges;
    ranges.sort(function (a, b) {
      if (a[0] !== b[0]) return a[0] - b[0];
      return a[1] - b[1];
    });
    var merged = [];
    ranges.forEach(function (range) {
      var last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) {
        if (range[1] > last[1]) last[1] = range[1];
      } else {
        merged.push([range[0], range[1]]);
      }
    });
    return merged;
  }

  function appendHighlighted(parent, text, needles, whole) {
    var source = String(text == null ? '' : text);
    if (!source) return;
    if (whole) {
      var markAll = document.createElement('mark');
      markAll.className = 'hl hl-all';
      markAll.textContent = source;
      parent.appendChild(markAll);
      return;
    }
    var ranges = findRanges(source, needles);
    if (ranges.length === 0) {
      parent.appendChild(document.createTextNode(source));
      return;
    }
    var position = 0;
    ranges.forEach(function (range) {
      if (range[0] > position) parent.appendChild(document.createTextNode(source.slice(position, range[0])));
      var mark = document.createElement('mark');
      mark.className = 'hl';
      mark.textContent = source.slice(range[0], range[1]);
      parent.appendChild(mark);
      position = range[1];
    });
    if (position < source.length) parent.appendChild(document.createTextNode(source.slice(position)));
  }

  function createBookmarkItem(bookmark, options) {
    var opts = options || {};
    var needles = opts.needles || [];
    var matched = opts.matched || null;

    var article = document.createElement('article');
    article.className = 'bookmark';

    var head = document.createElement('div');
    head.className = 'bookmark-head';

    var icon = document.createElement('img');
    icon.className = 'bookmark-icon';
    icon.alt = '';
    icon.width = 16;
    icon.height = 16;
    icon.loading = 'lazy';
    icon.src = typeof bookmark.icon === 'string' && bookmark.icon ? bookmark.icon : FALLBACK_ICON;
    icon.addEventListener('error', function () {
      if (icon.getAttribute('src') !== FALLBACK_ICON) icon.src = FALLBACK_ICON;
    });
    head.appendChild(icon);

    var title = document.createElement('a');
    title.className = 'bookmark-title';
    title.href = typeof bookmark.url === 'string' && /^https?:\/\//i.test(bookmark.url) ? bookmark.url : '#';
    title.target = '_blank';
    title.rel = 'noopener noreferrer';
    // 仅 URL 命中时高亮整个 TITLE（SRCH-10）
    var onlyUrlMatched = !!(matched && matched.url && !matched.title && !matched.tag);
    appendHighlighted(title, bookmark.title || '', needles, onlyUrlMatched);
    head.appendChild(title);

    article.appendChild(head);

    var tags = Array.isArray(bookmark.tags) ? bookmark.tags : [];
    if (tags.length > 0) {
      var tagsBox = document.createElement('div');
      tagsBox.className = 'bookmark-tags';
      tags.forEach(function (tag) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'tag';
        button.setAttribute('data-tag', tag);
        button.setAttribute('aria-label', '搜索标签 #' + tag);
        appendHighlighted(button, '#' + tag, needles, false);
        button.addEventListener('click', function () {
          if (typeof opts.onTagClick === 'function') opts.onTagClick(tag);
        });
        tagsBox.appendChild(button);
      });
      article.appendChild(tagsBox);
    }

    if (typeof bookmark.desc === 'string' && bookmark.desc.length > 0) {
      var desc = document.createElement('p');
      desc.className = 'bookmark-desc';
      appendHighlighted(desc, bookmark.desc, needles, false);
      article.appendChild(desc);
    }

    return article;
  }

  function createFolderItem(folder, href) {
    var link = document.createElement('a');
    link.className = 'folder-card';
    link.href = href;
    var icon = document.createElement('span');
    icon.className = 'folder-icon';
    icon.innerHTML = FOLDER_SVG; // 静态常量 SVG，无外部数据
    link.appendChild(icon);
    var name = document.createElement('span');
    name.className = 'folder-name';
    name.textContent = folder.name;
    link.appendChild(name);
    return link;
  }

  function createEmptyState(title, hint) {
    var box = document.createElement('div');
    box.className = 'empty-state';
    var h = document.createElement('h2');
    h.textContent = title;
    box.appendChild(h);
    if (hint) {
      var p = document.createElement('p');
      p.textContent = hint;
      box.appendChild(p);
    }
    return box;
  }

  function createPagination(options) {
    var nav = document.createElement('nav');
    nav.className = 'pagination';
    nav.setAttribute('aria-label', '搜索结果分页');
    var page = options.page;
    var total = options.totalPages;

    function addLink(label, targetPage, ariaLabel) {
      var link = document.createElement('a');
      link.className = 'page-link';
      link.href = options.hrefForPage(targetPage);
      link.textContent = label;
      if (ariaLabel) link.setAttribute('aria-label', ariaLabel);
      nav.appendChild(link);
    }
    function addDisabled(label) {
      var span = document.createElement('span');
      span.className = 'page-link page-disabled';
      span.textContent = label;
      span.setAttribute('aria-disabled', 'true');
      nav.appendChild(span);
    }

    if (page > 1) addLink('上一页', page - 1, '上一页');
    else addDisabled('上一页');

    var items = [];
    if (total <= 7) {
      for (var i = 1; i <= total; i += 1) items.push(i);
    } else {
      items.push(1);
      var start = Math.max(2, page - 1);
      var end = Math.min(total - 1, page + 1);
      if (start > 2) items.push('gap');
      for (var j = start; j <= end; j += 1) items.push(j);
      if (end < total - 1) items.push('gap');
      items.push(total);
    }

    items.forEach(function (item) {
      if (item === 'gap') {
        var gap = document.createElement('span');
        gap.className = 'page-gap';
        gap.textContent = '…';
        nav.appendChild(gap);
        return;
      }
      if (item === page) {
        var current = document.createElement('span');
        current.className = 'page-current';
        current.textContent = String(item);
        current.setAttribute('aria-current', 'page');
        nav.appendChild(current);
        return;
      }
      addLink(String(item), item, '第 ' + item + ' 页');
    });

    if (page < total) addLink('下一页', page + 1, '下一页');
    else addDisabled('下一页');

    return nav;
  }

  root.MyBookmarks = root.MyBookmarks || {};
  root.MyBookmarks.list = {
    findRanges: findRanges,
    appendHighlighted: appendHighlighted,
    createBookmarkItem: createBookmarkItem,
    createFolderItem: createFolderItem,
    createEmptyState: createEmptyState,
    createPagination: createPagination
  };
})(window);
