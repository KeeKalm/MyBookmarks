(function () {
  'use strict';

  /**
   * 书签浏览页 SPA 入口（BUILD-01 / BUILD-04 / PAGE-02 / PAGE-07 / PAGE-08 / SRCH-07 ~ SRCH-11 / UX-02 / UX-03 / UX-06）。
   * 路由状态全部写入 URL hash；切换目录、搜索、范围、分页不整页刷新。
   */
  var api = window.MyBookmarks || {};
  var data = api.data || null;
  var meta = api.meta || {};
  var router = api.router;
  var searchApi = api.search;
  var treeApi = api.tree;
  var listApi = api.list;

  var siteTitle = typeof meta.site_title === 'string' && meta.site_title ? meta.site_title : 'MyBookmarks';
  var defaultScope = 'current';
  if (meta.default_search_scope === 'all' || meta.default_search_scope === 'current_only' || meta.default_search_scope === 'current') {
    defaultScope = meta.default_search_scope;
  }
  var pageSize = typeof meta.page_size === 'number' && meta.page_size >= 1 ? Math.floor(meta.page_size) : 20;
  var weights = { title: 3, tag: 2, url: 1 };
  if (meta.search_weights && typeof meta.search_weights === 'object') {
    ['title', 'tag', 'url'].forEach(function (key) {
      var value = meta.search_weights[key];
      if (typeof value === 'number' && isFinite(value) && value >= 0) weights[key] = value;
    });
  }

  var folders = data && data.folders ? data.folders : null;
  var rootId = data && data.root_id && folders && folders[data.root_id] ? data.root_id : '/';
  var expanded = {};
  var currentState = { dir: '/', hasQuery: false, q: '', scope: defaultScope, page: 1 };
  var previousHadQuery = false;

  var searchForm = document.getElementById('search-form');
  var searchInput = document.getElementById('search-input');
  var scopeSelect = document.getElementById('scope-select');
  var clearBtn = document.getElementById('clear-btn');
  var content = document.getElementById('content');
  var treeEl = document.getElementById('tree');
  var treeToggle = document.getElementById('tree-toggle');
  var sidebarClose = document.getElementById('sidebar-close');
  var overlay = document.getElementById('sidebar-overlay');
  var backToTop = document.getElementById('back-to-top');
  var brand = document.getElementById('brand-link');

  function hasValidData() {
    return !!(folders && folders[rootId]);
  }

  function getRoute() {
    var parsed = router.parseHash(window.location.hash);
    var dir = folders && folders[parsed.dir] ? parsed.dir : rootId;
    var scope = parsed.scope && router.SCOPES.indexOf(parsed.scope) !== -1 ? parsed.scope : defaultScope;
    return { dir: dir, hasQuery: parsed.hasQuery, q: parsed.q, scope: scope, page: parsed.page };
  }

  function navigate(next) {
    var hash = router.buildHash({
      dir: next.dir,
      hasQuery: !!next.hasQuery,
      q: next.q || '',
      scope: next.scope || defaultScope,
      page: next.page || 1
    });
    if (window.location.hash === hash) handleRoute();
    else window.location.hash = hash;
  }

  function handleRoute() {
    if (!hasValidData()) return;
    var route = getRoute();
    currentState = route;
    if (scopeSelect) scopeSelect.value = route.scope;
    if (searchInput) {
      if (route.hasQuery) searchInput.value = route.q;
      else if (previousHadQuery) searchInput.value = '';
    }
    previousHadQuery = route.hasQuery;

    // 展开当前目录的祖先链，保证树中可见
    var cursor = route.dir;
    var guard = 0;
    while (cursor && folders[cursor] && guard < 1000) {
      expanded[cursor] = true;
      cursor = folders[cursor].parent_id;
      guard += 1;
    }

    renderAll();
    window.scrollTo(0, 0);
    updateBackToTop();
  }

  function renderAll() {
    var route = currentState;
    var folder = folders[route.dir] || folders[rootId];
    if (treeApi && treeEl) {
      treeApi.render(treeEl, {
        folders: folders,
        rootId: rootId,
        currentId: route.dir,
        expanded: expanded,
        hrefFor: function (id) {
          return router.buildHash({ dir: id, hasQuery: false, scope: route.scope, page: 1 });
        },
        onToggle: function (id) {
          expanded[id] = !expanded[id];
          renderAll();
        }
      });
    }
    if (content) {
      content.textContent = '';
      if (route.hasQuery) renderSearch(route);
      else renderDirectory(route, folder);
    }
    var label = route.hasQuery ? '搜索' : folder.name;
    document.title = label + ' - ' + siteTitle;
    if (content) content.setAttribute('data-rendered-hash', window.location.hash || '#');
  }

  function renderDirectory(route, folder) {
    var head = document.createElement('div');
    head.className = 'content-head';
    var h1 = document.createElement('h1');
    h1.className = 'folder-title';
    h1.textContent = folder.name;
    head.appendChild(h1);
    content.appendChild(head);

    var childIds = Array.isArray(folder.children) ? folder.children : [];
    var bookmarks = Array.isArray(folder.bookmarks) ? folder.bookmarks : [];

    if (childIds.length === 0 && bookmarks.length === 0) {
      content.appendChild(listApi.createEmptyState('这里是空的', '这个文件夹里还没有书签。'));
      return;
    }

    // 先显示子文件夹，后显示书签（PAGE-07）
    if (childIds.length > 0) {
      var foldersSection = document.createElement('section');
      foldersSection.className = 'folders-section';
      foldersSection.setAttribute('aria-label', '子文件夹');
      var grid = document.createElement('div');
      grid.className = 'folder-grid';
      childIds.forEach(function (childId) {
        var child = folders[childId];
        if (!child) return;
        var href = router.buildHash({ dir: child.id, hasQuery: false, scope: route.scope, page: 1 });
        grid.appendChild(listApi.createFolderItem(child, href));
      });
      foldersSection.appendChild(grid);
      content.appendChild(foldersSection);
    }

    if (bookmarks.length > 0) {
      var listSection = document.createElement('section');
      listSection.className = 'bookmarks-list';
      listSection.setAttribute('aria-label', '书签');
      bookmarks.forEach(function (bookmark) {
        listSection.appendChild(listApi.createBookmarkItem(bookmark, {
          needles: [],
          matched: null,
          onTagClick: handleTagClick
        }));
      });
      content.appendChild(listSection);
    }
  }

  function renderSearch(route) {
    var head = document.createElement('div');
    head.className = 'content-head';
    var h1 = document.createElement('h1');
    h1.className = 'folder-title';
    h1.textContent = '搜索';
    head.appendChild(h1);
    content.appendChild(head);

    var parsed = searchApi.parseQuery(route.q);
    if (parsed.empty) {
      content.appendChild(listApi.createEmptyState('开始搜索', '输入关键词后按回车或点击“搜索”。支持 title:、tag:、url: 字段限定，以及 #标签 精确匹配。'));
      return;
    }

    var pool = searchApi.collectInScope(folders, route.dir, route.scope);
    var result = searchApi.search(pool, route.q, weights);
    if (result.results.length === 0) {
      content.appendChild(listApi.createEmptyState('没有匹配的书签', '没有找到匹配的书签，请尝试其他关键词或切换搜索范围。'));
      return;
    }

    var totalPages = Math.max(1, Math.ceil(result.results.length / pageSize));
    var page = Math.min(Math.max(1, route.page), totalPages);
    var start = (page - 1) * pageSize;
    var pageItems = result.results.slice(start, start + pageSize);
    var needles = searchApi.highlightNeedles(result.parsed);

    var listSection = document.createElement('section');
    listSection.className = 'bookmarks-list search-results';
    listSection.setAttribute('aria-label', '搜索结果');
    pageItems.forEach(function (item) {
      listSection.appendChild(listApi.createBookmarkItem(item.bookmark, {
        needles: needles,
        matched: item.matched,
        onTagClick: handleTagClick
      }));
    });
    content.appendChild(listSection);

    if (totalPages > 1) {
      content.appendChild(listApi.createPagination({
        page: page,
        totalPages: totalPages,
        hrefForPage: function (targetPage) {
          return router.buildHash({ dir: route.dir, hasQuery: true, q: route.q, scope: route.scope, page: targetPage });
        }
      }));
    }
  }

  function handleTagClick(tag) {
    navigate({ dir: currentState.dir, hasQuery: true, q: '#' + tag, scope: currentState.scope, page: 1 });
  }

  function onSearchSubmit(event) {
    if (event) event.preventDefault();
    var q = searchInput ? searchInput.value.trim() : '';
    // 空查询也进入搜索模式（hash 中保留空 q），显示空状态而不是全部条目（SRCH-11）
    navigate({
      dir: currentState.dir,
      hasQuery: true,
      q: q,
      scope: scopeSelect ? scopeSelect.value : defaultScope,
      page: 1
    });
  }

  function onScopeChange() {
    if (!scopeSelect) return;
    var scope = scopeSelect.value;
    if (currentState.hasQuery) {
      navigate({ dir: currentState.dir, hasQuery: true, q: currentState.q, scope: scope, page: 1 });
    } else {
      navigate({ dir: currentState.dir, hasQuery: false, q: '', scope: scope, page: 1 });
    }
  }

  function onClear() {
    if (searchInput) searchInput.value = '';
    if (currentState.hasQuery) {
      navigate({
        dir: currentState.dir,
        hasQuery: false,
        q: '',
        scope: scopeSelect ? scopeSelect.value : currentState.scope,
        page: 1
      });
    } else if (searchInput) {
      searchInput.focus();
    }
  }

  function isFormControl(target) {
    if (!target || !target.tagName) return false;
    var tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
  }

  function isTextField(target) {
    if (!target || !target.tagName) return false;
    var tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable === true;
  }

  function openDrawer() {
    document.body.classList.add('sidebar-open');
    if (treeToggle) treeToggle.setAttribute('aria-expanded', 'true');
    if (overlay) overlay.hidden = false;
  }

  function closeDrawer() {
    document.body.classList.remove('sidebar-open');
    if (treeToggle) treeToggle.setAttribute('aria-expanded', 'false');
    if (overlay) overlay.hidden = true;
  }

  function updateBackToTop() {
    if (!backToTop) return;
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    backToTop.hidden = y < 300;
  }

  function init() {
    if (brand) brand.textContent = siteTitle;
    if (!hasValidData()) {
      if (content) {
        content.textContent = '';
        content.appendChild(listApi.createEmptyState('书签数据不可用', '尚未成功生成书签数据，或数据文件缺失。请查看日志页了解详情。'));
        content.setAttribute('data-rendered-hash', window.location.hash || '#');
      }
      return;
    }

    if (scopeSelect) scopeSelect.value = defaultScope;
    if (searchForm) searchForm.addEventListener('submit', onSearchSubmit);
    if (scopeSelect) scopeSelect.addEventListener('change', onScopeChange);
    if (clearBtn) clearBtn.addEventListener('click', onClear);
    if (treeToggle) {
      treeToggle.addEventListener('click', function () {
        if (document.body.classList.contains('sidebar-open')) closeDrawer();
        else openDrawer();
      });
    }
    if (sidebarClose) sidebarClose.addEventListener('click', closeDrawer);
    if (overlay) overlay.addEventListener('click', closeDrawer);
    if (treeEl) {
      treeEl.addEventListener('click', function (event) {
        var target = event.target;
        if (target && target.closest && target.closest('a.tree-label')) closeDrawer();
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === '/' && !isFormControl(event.target)) {
        event.preventDefault();
        if (searchInput) searchInput.focus();
        return;
      }
      if (event.key === 'Escape') {
        if (document.body.classList.contains('sidebar-open') && !isTextField(event.target)) closeDrawer();
        if (event.target === searchInput || !isFormControl(event.target)) {
          event.preventDefault();
          onClear();
        }
      }
    });

    if (backToTop) {
      backToTop.addEventListener('click', function () {
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      });
    }
    window.addEventListener('scroll', updateBackToTop, { passive: true });
    window.addEventListener('hashchange', handleRoute);

    handleRoute();
    if (searchInput) {
      try { searchInput.focus({ preventScroll: true }); } catch (err) { searchInput.focus(); }
    }
  }

  init();
})();
