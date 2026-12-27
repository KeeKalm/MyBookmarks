(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.MyBookmarks = root.MyBookmarks || {};
    root.MyBookmarks.router = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * 书签浏览页 hash 路由（BUILD-04）。
   * 参数：dir（目录 id，默认 /）、q（存在即进入搜索模式，可为空）、scope（current / all / current_only）、page（页码，默认 1）。
   * 例：#dir=%2FCMake&q=tag%3A%E5%BC%80%E6%BA%90&scope=all&page=2
   */
  var DEFAULT_DIR = '/';
  var SCOPES = ['current', 'all', 'current_only'];

  function parseHash(hash) {
    var raw = String(hash || '').replace(/^#/, '');
    var params = new URLSearchParams(raw);
    var dir = params.get('dir') || DEFAULT_DIR;
    if (dir.charAt(0) !== '/') dir = DEFAULT_DIR;
    var hasQuery = params.has('q');
    var q = hasQuery ? (params.get('q') || '') : '';
    var scopeRaw = params.get('scope');
    var scope = SCOPES.indexOf(scopeRaw) !== -1 ? scopeRaw : null;
    var pageRaw = parseInt(params.get('page') || '1', 10);
    var page = isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    return { dir: dir, hasQuery: hasQuery, q: q, scope: scope, page: page };
  }

  function buildHash(state) {
    var parts = [];
    var dir = state && state.dir ? state.dir : DEFAULT_DIR;
    parts.push('dir=' + encodeURIComponent(dir));
    if (state && state.hasQuery) parts.push('q=' + encodeURIComponent(state.q == null ? '' : String(state.q)));
    if (state && state.scope) parts.push('scope=' + encodeURIComponent(state.scope));
    if (state && state.page && state.page > 1) parts.push('page=' + encodeURIComponent(String(state.page)));
    return '#' + parts.join('&');
  }

  return { parseHash: parseHash, buildHash: buildHash, DEFAULT_DIR: DEFAULT_DIR, SCOPES: SCOPES };
});
