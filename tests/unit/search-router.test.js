'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const searchApi = require('../../src/web/assets/js/bookmarks/search.js');
const router = require('../../src/web/assets/js/bookmarks/router.js');

const { search, parseQuery, normalizeUrl, compareTitles, collectInScope, highlightNeedles } = searchApi;

function titles(results) {
  return results.results.map((item) => item.bookmark.title);
}

const bookmarks = [
  { title: 'GitHub 开源指南', url: 'https://www.github.com/a', tags: ['开源', '工具'], desc: '含 git 工作流' },
  { title: 'Git 教程', url: 'https://git-scm.com/', tags: ['开源工具'], desc: '版本控制' },
  { title: 'Example', url: 'https://example.com/git', tags: ['Dev'], desc: '仅描述包含 github' },
  { title: '开源', url: 'https://x.example/', tags: [], desc: '标题为开源但无标签' },
  { title: '价格 $git 说明', url: 'https://price.example/', tags: ['其他'], desc: '字面量' }
];

test('normalizeUrl 忽略协议与开头的 www. 并小写化', () => {
  assert.equal(normalizeUrl('https://www.github.com/a'), 'github.com/a');
  assert.equal(normalizeUrl('http://GitHub.com/b'), 'github.com/b');
  assert.equal(normalizeUrl('WWW.Example.com'), 'example.com');
  assert.equal(normalizeUrl('https://wwwx.example.com'), 'wwwx.example.com');
});

test('parseQuery：字段限定、# 整标签、空查询与 $ 字面量', () => {
  assert.equal(parseQuery('   ').empty, true);
  assert.equal(parseQuery('tag:').empty, true);
  const parsed = parseQuery('title:GitHub tag:开源 url:github.com #工具 tag:#Dev $git');
  assert.equal(parsed.empty, false);
  assert.deepEqual(
    parsed.tokens.map((t) => ({ field: t.field, value: t.value, exactTag: t.exactTag })),
    [
      { field: 'title', value: 'GitHub', exactTag: false },
      { field: 'tag', value: '开源', exactTag: false },
      { field: 'url', value: 'github.com', exactTag: false },
      { field: 'tag', value: '工具', exactTag: true },
      { field: 'tag', value: 'Dev', exactTag: true },
      { field: null, value: '$git', exactTag: false }
    ]
  );
});

test('默认三字段子串匹配、不区分大小写，描述不参与命中（SRCH-02/03/04/05）', () => {
  const result = search(bookmarks, 'github', { title: 3, tag: 2, url: 1 });
  assert.deepEqual(titles(result), ['GitHub 开源指南']);
  assert.deepEqual(result.results[0].matched, { title: true, tag: false, url: true });
  assert.equal(result.results[0].score, 4);
  assert.equal(search(bookmarks, 'GITHUB').results.length, 1);
});

test('相关度排序与多字段累加权重（SRCH-09）', () => {
  const result = search(bookmarks, 'git');
  assert.deepEqual(new Set(titles(result)), new Set(['GitHub 开源指南', 'Git 教程', 'Example', '价格 $git 说明']));
  assert.deepEqual(result.results.map((r) => r.score), [4, 4, 3, 1]);
  const topTwo = ['Git 教程', 'GitHub 开源指南'].sort(compareTitles);
  assert.deepEqual(titles(result).slice(0, 2), topTwo);
  assert.equal(titles(result).indexOf('价格 $git 说明'), 2);
  assert.equal(titles(result).indexOf('Example'), 3);
});

test('字段限定只匹配对应字段（SRCH-04）', () => {
  assert.deepEqual(new Set(titles(search(bookmarks, 'tag:开源'))), new Set(['GitHub 开源指南', 'Git 教程']));
  assert.deepEqual(titles(search(bookmarks, 'title:GitHub')), ['GitHub 开源指南']);
  assert.deepEqual(new Set(titles(search(bookmarks, 'title:开源'))), new Set(['GitHub 开源指南', '开源']));
  assert.deepEqual(titles(search(bookmarks, 'url:github')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, 'url:github.com')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, 'url:https://www.github.com')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, 'github.com')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, 'url:git-scm.com')), ['Git 教程']);
  assert.deepEqual(titles(search(bookmarks, 'url:https://www.git-scm.com')), ['Git 教程']);
});

test('#tag 为整标签精确匹配，不出现在非 tag 字段（SRCH-05 / SRCH-12）', () => {
  assert.deepEqual(titles(search(bookmarks, '#开源')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, '#开源工具')), ['Git 教程']);
  assert.deepEqual(titles(search(bookmarks, 'tag:#开源')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, '#DEV')), ['Example']);
  // 标题为“开源”但没有标签的条目不命中 #开源
  assert.ok(!titles(search(bookmarks, '#开源')).includes('开源'));
});

test('多关键词按 AND 组合，可跨字段命中（SRCH-06）', () => {
  assert.deepEqual(titles(search(bookmarks, 'tag:开源 github')), ['GitHub 开源指南']);
  assert.deepEqual(new Set(titles(search(bookmarks, 'tag:开源 git'))), new Set(['GitHub 开源指南', 'Git 教程']));
  assert.deepEqual(titles(search(bookmarks, '开源 github')), ['GitHub 开源指南']);
  assert.deepEqual(titles(search(bookmarks, '开源 github 不存在的词')), []);
});

test('不使用 $ 语法：$ 按字面量匹配', () => {
  assert.deepEqual(titles(search(bookmarks, '$git')), ['价格 $git 说明']);
  assert.equal(search(bookmarks, '$').results.length, 1);
});

test('权重可配置，多字段命中累加（SRCH-09）', () => {
  const items = [
    { title: 'A1 alpha', url: 'https://alpha.example/', tags: ['alpha'] },
    { title: 'A2 alpha', url: 'https://x.example/', tags: ['alpha'] },
    { title: 'A3 alpha', url: 'https://y.example/', tags: ['beta'] },
    { title: 'A4', url: 'https://z.example/', tags: ['alpha'] },
    { title: 'A5', url: 'https://alpha2.example/', tags: ['beta'] },
    { title: 'A6', url: 'https://w.example/', tags: ['beta'], desc: 'alpha' }
  ];
  const byDefault = search(items, 'alpha', { title: 3, tag: 2, url: 1 });
  assert.deepEqual(titles(byDefault), ['A1 alpha', 'A2 alpha', 'A3 alpha', 'A4', 'A5']);
  assert.deepEqual(byDefault.results.map((r) => r.score), [6, 5, 3, 2, 1]);

  const custom = search(items, 'alpha', { title: 1, tag: 5, url: 2 });
  assert.deepEqual(titles(custom), ['A1 alpha', 'A2 alpha', 'A4', 'A5', 'A3 alpha']);
  assert.deepEqual(custom.results.map((r) => r.score), [8, 6, 5, 2, 1]);
});

test('同分按标题升序，中文按拼音（SRCH-13）', () => {
  const chinese = [
    { title: '中文网', url: 'https://1.example/', tags: ['same'] },
    { title: '阿里云', url: 'https://2.example/', tags: ['same'] }
  ];
  assert.deepEqual(titles(search(chinese, 'same')), ['阿里云', '中文网']);

  const ascii = [
    { title: 'banana', url: 'https://1.example/', tags: ['same'] },
    { title: 'Apple', url: 'https://2.example/', tags: ['same'] }
  ];
  assert.deepEqual(titles(search(ascii, 'same')), ['Apple', 'banana']);
});

test('空查询返回空结果', () => {
  assert.equal(search(bookmarks, '').empty, true);
  assert.equal(search(bookmarks, '   ').results.length, 0);
});

test('collectInScope：current 含后代、current_only 仅自身、all 全库（SRCH-07）', () => {
  const folders = {
    '/': { id: '/', children: ['/A', '/B'], bookmarks: [{ title: 'root' }] },
    '/A': { id: '/A', children: ['/A/A1'], bookmarks: [{ title: 'A' }] },
    '/A/A1': { id: '/A/A1', children: [], bookmarks: [{ title: 'A1' }] },
    '/B': { id: '/B', children: [], bookmarks: [{ title: 'B' }] }
  };
  assert.deepEqual(collectInScope(folders, '/A', 'current').map((b) => b.title), ['A', 'A1']);
  assert.deepEqual(collectInScope(folders, '/A', 'current_only').map((b) => b.title), ['A']);
  assert.deepEqual(collectInScope(folders, '/A', 'all').map((b) => b.title), ['root', 'A', 'A1', 'B']);
  assert.deepEqual(collectInScope(folders, '/missing', 'current'), []);
});

test('highlightNeedles 去除字段前缀与 # 并去重', () => {
  assert.deepEqual(highlightNeedles(parseQuery('title:GitHub #开源 开源 git')), ['GitHub', '开源', 'git']);
});

test('router：hash 构建与解析往返，非法值回退默认', () => {
  const hash = router.buildHash({ dir: '/Game Assets/中文 & 100%', hasQuery: true, q: 'tag:开源 github', scope: 'current_only', page: 3 });
  const parsed = router.parseHash(hash);
  assert.deepEqual(parsed, { dir: '/Game Assets/中文 & 100%', hasQuery: true, q: 'tag:开源 github', scope: 'current_only', page: 3 });

  assert.deepEqual(router.parseHash(''), { dir: '/', hasQuery: false, q: '', scope: null, page: 1 });
  assert.equal(router.buildHash({ dir: '/', hasQuery: false, scope: 'current', page: 1 }), '#dir=%2F&scope=current');

  const empty = router.parseHash('#dir=%2F&q=&scope=current_only&page=2');
  assert.equal(empty.hasQuery, true);
  assert.equal(empty.q, '');
  assert.equal(empty.page, 2);

  assert.equal(router.parseHash('#dir=relative&scope=bad&page=0').dir, '/');
  assert.equal(router.parseHash('#dir=relative&scope=bad&page=0').scope, null);
  assert.equal(router.parseHash('#dir=relative&scope=bad&page=0').page, 1);
  assert.equal(router.parseHash('#dir=%2F&page=abc').page, 1);
});
