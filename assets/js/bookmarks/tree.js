(function (root) {
  'use strict';

  /**
   * 左侧目录树渲染（PAGE-02 / UX-05 / UX-02）：
   * - 可展开/收起（仅影响树展示）；节点显示文件夹名与直属书签数（仅统计该文件夹自身书签，0 也显示）；
   * - 当前目录高亮；链接使用 hash 路由，支持刷新与复制 URL 恢复状态。
   */
  function renderNode(folder, depth, options) {
    var li = document.createElement('li');
    li.className = 'tree-item';
    li.setAttribute('role', 'treeitem');

    var hasChildren = Array.isArray(folder.children) && folder.children.length > 0;
    var expanded = !!(options.expanded && options.expanded[folder.id]);
    if (hasChildren) li.setAttribute('aria-expanded', expanded ? 'true' : 'false');

    var row = document.createElement('div');
    row.className = 'tree-row' + (folder.id === options.currentId ? ' is-selected' : '');
    row.style.setProperty('--depth', String(depth));

    if (hasChildren) {
      var caret = document.createElement('button');
      caret.type = 'button';
      caret.className = 'tree-caret';
      caret.setAttribute('aria-label', (expanded ? '折叠 ' : '展开 ') + folder.name);
      if (expanded) caret.classList.add('is-expanded');
      caret.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof options.onToggle === 'function') options.onToggle(folder.id);
      });
      row.appendChild(caret);
    } else {
      var spacer = document.createElement('span');
      spacer.className = 'tree-caret-spacer';
      row.appendChild(spacer);
    }

    var link = document.createElement('a');
    link.className = 'tree-label';
    link.href = options.hrefFor(folder.id);
    if (folder.id === options.currentId) link.setAttribute('aria-current', 'location');

    var name = document.createElement('span');
    name.className = 'tree-name';
    name.textContent = folder.name;
    link.appendChild(name);

    var count = document.createElement('span');
    count.className = 'tree-count';
    count.textContent = String(Array.isArray(folder.bookmarks) ? folder.bookmarks.length : 0);
    count.title = '直属书签数';
    count.setAttribute('aria-label', '直属书签 ' + count.textContent + ' 个');
    link.appendChild(count);

    row.appendChild(link);
    li.appendChild(row);

    if (hasChildren && expanded) {
      var group = document.createElement('ul');
      group.className = 'tree-children';
      group.setAttribute('role', 'group');
      folder.children.forEach(function (childId) {
        var child = options.folders[childId];
        if (child) group.appendChild(renderNode(child, depth + 1, options));
      });
      li.appendChild(group);
    }
    return li;
  }

  function render(container, options) {
    if (!container) return;
    container.textContent = '';
    var rootFolder = options.folders && options.folders[options.rootId];
    if (!rootFolder) return;
    var rootList = document.createElement('ul');
    rootList.className = 'tree-list tree-root';
    rootList.setAttribute('role', 'tree');
    rootList.appendChild(renderNode(rootFolder, 0, options));
    container.appendChild(rootList);
  }

  root.MyBookmarks = root.MyBookmarks || {};
  root.MyBookmarks.tree = { render: render };
})(window);
