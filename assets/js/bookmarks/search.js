(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.MyBookmarks = root.MyBookmarks || {};
    root.MyBookmarks.search = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /**
   * 搜索算法（SRCH-01 ~ SRCH-06 / SRCH-09 / SRCH-12 / SRCH-13）。
   * - 搜索字段仅 title / tag / url（描述不参与匹配）；
   * - 默认子串、不区分大小写；#tag 为整标签精确匹配（不区分大小写）；
   * - 支持 title: / tag: / url: 字段限定；多个关键词按空格分隔、AND 组合；
   * - URL 匹配忽略协议与开头的 www.；不使用 $ 语法；
   * - 评分：title / tag / url 权重（默认 3/2/1），多字段命中累加；
   * - 同分按标题升序（中文按拼音）。
   */
  var DEFAULT_WEIGHTS = { title: 3, tag: 2, url: 1 };
  var FIELD_PREFIXES = ['title:', 'tag:', 'url:'];
  var collator = null;
  try {
    collator = new Intl.Collator('zh-CN', { sensitivity: 'base' });
  } catch (err) {
    collator = null;
  }

  function normalizeUrl(value) {
    return String(value == null ? '' : value)
      .trim()
      .toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .replace(/^www\./, '');
  }

  function normalizeWeights(weights) {
    var result = { title: DEFAULT_WEIGHTS.title, tag: DEFAULT_WEIGHTS.tag, url: DEFAULT_WEIGHTS.url };
    if (weights && typeof weights === 'object') {
      ['title', 'tag', 'url'].forEach(function (key) {
        var value = weights[key];
        if (typeof value === 'number' && isFinite(value) && value >= 0) result[key] = value;
      });
    }
    return result;
  }

  function compareTitles(a, b) {
    var sa = String(a == null ? '' : a);
    var sb = String(b == null ? '' : b);
    var c = collator ? collator.compare(sa, sb) : 0;
    if (c !== 0) return c;
    if (sa < sb) return -1;
    if (sa > sb) return 1;
    return 0;
  }

  function parseQuery(query) {
    var raw = String(query == null ? '' : query).trim();
    if (!raw) return { tokens: [], empty: true };
    var pieces = raw.split(/\s+/);
    var tokens = [];
    for (var i = 0; i < pieces.length; i += 1) {
      var piece = pieces[i];
      var field = null;
      var value = piece;
      for (var p = 0; p < FIELD_PREFIXES.length; p += 1) {
        var prefix = FIELD_PREFIXES[p];
        if (piece.indexOf(prefix) === 0) {
          field = prefix.slice(0, -1);
          value = piece.slice(prefix.length);
          break;
        }
      }
      if (!value) continue;
      var exactTag = false;
      if ((field === null || field === 'tag') && value.charAt(0) === '#') {
        exactTag = true;
        value = value.slice(1);
        if (!value) continue;
        field = 'tag';
      }
      tokens.push({
        field: field,
        value: value,
        lower: value.toLowerCase(),
        exactTag: exactTag,
        urlValue: normalizeUrl(value)
      });
    }
    return { tokens: tokens, empty: tokens.length === 0 };
  }

  function matchBookmark(bookmark, token, weights) {
    var matched = { title: false, tag: false, url: false };
    var title = String(bookmark.title || '').toLowerCase();
    var tags = Array.isArray(bookmark.tags) ? bookmark.tags.map(function (tag) { return String(tag).toLowerCase(); }) : [];
    var url = normalizeUrl(bookmark.url || '');

    if (token.field === null) {
      if (title.indexOf(token.lower) !== -1) matched.title = true;
      for (var i = 0; i < tags.length; i += 1) {
        if (tags[i].indexOf(token.lower) !== -1) {
          matched.tag = true;
          break;
        }
      }
      if (token.urlValue && url.indexOf(token.urlValue) !== -1) matched.url = true;
    } else if (token.field === 'title') {
      if (title.indexOf(token.lower) !== -1) matched.title = true;
    } else if (token.field === 'tag') {
      if (token.exactTag) {
        for (var j = 0; j < tags.length; j += 1) {
          if (tags[j] === token.lower) {
            matched.tag = true;
            break;
          }
        }
      } else {
        for (var k = 0; k < tags.length; k += 1) {
          if (tags[k].indexOf(token.lower) !== -1) {
            matched.tag = true;
            break;
          }
        }
      }
    } else if (token.field === 'url') {
      if (token.urlValue && url.indexOf(token.urlValue) !== -1) matched.url = true;
    }

    if (!matched.title && !matched.tag && !matched.url) return null;
    var score = 0;
    if (matched.title) score += weights.title;
    if (matched.tag) score += weights.tag;
    if (matched.url) score += weights.url;
    return { score: score, matched: matched };
  }

  /**
   * @param {Array} bookmarks 待搜索书签集合（已按范围筛选）
   * @param {string} query 搜索输入
   * @param {{title:number, tag:number, url:number}} [weights]
   * @returns {{ parsed: object, results: Array<{bookmark: object, score: number, matched: object, order: number}>, empty: boolean }}
   */
  function search(bookmarks, query, weights) {
    var w = normalizeWeights(weights);
    var parsed = parseQuery(query);
    if (parsed.empty) return { parsed: parsed, results: [], empty: true };

    var list = Array.isArray(bookmarks) ? bookmarks : [];
    var results = [];
    for (var i = 0; i < list.length; i += 1) {
      var bookmark = list[i];
      var total = 0;
      var any = { title: false, tag: false, url: false };
      var ok = true;
      for (var t = 0; t < parsed.tokens.length; t += 1) {
        var matched = matchBookmark(bookmark, parsed.tokens[t], w);
        if (!matched) {
          ok = false;
          break;
        }
        total += matched.score;
        any.title = any.title || matched.matched.title;
        any.tag = any.tag || matched.matched.tag;
        any.url = any.url || matched.matched.url;
      }
      if (!ok) continue;
      results.push({ bookmark: bookmark, score: total, matched: any, order: i });
    }

    results.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      var c = compareTitles(a.bookmark.title, b.bookmark.title);
      if (c !== 0) return c;
      return a.order - b.order;
    });

    return { parsed: parsed, results: results, empty: false };
  }

  /** 按范围收集候选书签（SRCH-07）：all=全库；current=当前目录及后代；current_only=仅当前目录。 */
  function collectInScope(folders, dirId, scope) {
    var out = [];
    if (!folders) return out;
    function collectSingle(folder) {
      var list = Array.isArray(folder.bookmarks) ? folder.bookmarks : [];
      for (var i = 0; i < list.length; i += 1) out.push(list[i]);
    }
    function collectTree(folder) {
      collectSingle(folder);
      var children = Array.isArray(folder.children) ? folder.children : [];
      for (var i = 0; i < children.length; i += 1) {
        var child = folders[children[i]];
        if (child) collectTree(child);
      }
    }
    if (scope === 'all') {
      if (folders['/']) collectTree(folders['/']);
      return out;
    }
    var start = folders[dirId];
    if (!start) return out;
    if (scope === 'current_only') collectSingle(start);
    else collectTree(start);
    return out;
  }

  /** 高亮用的字面量关键词（去掉字段前缀与 #），保持输入顺序去重。 */
  function highlightNeedles(parsed) {
    var needles = [];
    if (!parsed || !Array.isArray(parsed.tokens)) return needles;
    parsed.tokens.forEach(function (token) {
      if (token.value && needles.indexOf(token.value) === -1) needles.push(token.value);
    });
    return needles;
  }

  return {
    DEFAULT_WEIGHTS: DEFAULT_WEIGHTS,
    normalizeUrl: normalizeUrl,
    normalizeWeights: normalizeWeights,
    compareTitles: compareTitles,
    parseQuery: parseQuery,
    search: search,
    collectInScope: collectInScope,
    highlightNeedles: highlightNeedles
  };
});
