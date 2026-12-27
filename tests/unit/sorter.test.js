'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compareNames, compareTitles } = require('../../src/generator/sorter');

test('文件夹名称自然排序：数字按数值、忽略大小写', () => {
  const names = ['Folder 10', 'folder 2', 'Folder 1', 'Alpha', 'alpha 2', 'alpha 10', 'Beta'];
  const sorted = names.slice().sort(compareNames);
  assert.deepEqual(sorted, ['Alpha', 'alpha 2', 'alpha 10', 'Beta', 'Folder 1', 'folder 2', 'Folder 10']);
});

test('中文名称按拼音顺序，不按 Unicode 码位', () => {
  // “阿” U+963F 码位大于“中” U+4E2D，但拼音 a < z
  assert.ok(compareNames('阿里', '中文') < 0);
  assert.ok(compareTitles('阿里云', '中文网') < 0);
  assert.ok('阿' > '中', '前提校验：码位顺序与拼音顺序相反');
});

test('完全相等时返回 0，仅大小写不同时回退码位保证确定性', () => {
  assert.equal(compareNames('Alpha', 'Alpha'), 0);
  assert.ok(compareNames('A', 'a') < 0);
  assert.ok(compareTitles('ABC', 'abc') < 0);
});

test('同分标题排序结果稳定且可重复', () => {
  const titles = ['中文网', '阿里云', 'Beta', 'alpha', 'Beta'];
  const first = titles.slice().sort(compareTitles);
  const second = titles.slice().sort(compareTitles);
  assert.deepEqual(first, second);
  assert.ok(first.indexOf('阿里云') < first.indexOf('中文网'));
});
