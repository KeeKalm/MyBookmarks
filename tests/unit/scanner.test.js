'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempDir, removeDir, writeFiles } = require('../helpers');
const { scanBookmarks } = require('../../src/generator/scanner');

test('递归扫描：直属 BM.md、自然排序、空目录与缺 BM.md 标记', () => {
  const root = makeTempDir();
  try {
    writeFiles(root, {
      'BM.md': '# Root',
      'Sub 10/BM.md': '',
      'Sub 2/BM.md': '',
      'Sub 2/Nested/BM.md': '',
      'Sub 2/Nested/Deep/BM.md': '',
      'NoBm/Child/BM.md': '',
      'Empty/.keep': '',
      'OnlyBm/BM.md': '',
      'notes.txt': 'ignored',
      'Sub 2/other.md': 'ignored'
    });
    fs.rmSync(path.join(root, 'Empty', '.keep'));
    const tree = scanBookmarks(root);
    assert.equal(tree.name, '/');
    assert.equal(tree.relPath, '');
    assert.equal(tree.hasBm, true);
    assert.deepEqual(tree.children.map((c) => c.name), ['Empty', 'NoBm', 'OnlyBm', 'Sub 2', 'Sub 10']);
    const sub2 = tree.children.find((c) => c.name === 'Sub 2');
    assert.equal(sub2.hasBm, true);
    assert.equal(sub2.relPath, 'Sub 2');
    assert.deepEqual(sub2.children.map((c) => c.name), ['Nested']);
    assert.equal(sub2.children[0].children[0].relPath, 'Sub 2/Nested/Deep');
    const noBm = tree.children.find((c) => c.name === 'NoBm');
    assert.equal(noBm.hasBm, false);
    assert.equal(noBm.children.length, 1);
    assert.equal(noBm.children[0].relPath, 'NoBm/Child');
    const empty = tree.children.find((c) => c.name === 'Empty');
    assert.equal(empty.hasBm, false);
    assert.equal(empty.children.length, 0);
  } finally {
    removeDir(root);
  }
});

test('每个文件夹只识别直属 BM.md，不把子文件夹的 BM.md 当作自身', () => {
  const root = makeTempDir();
  try {
    writeFiles(root, { 'A/BM.md': '', 'A/B/BM.md': '' });
    const tree = scanBookmarks(root);
    assert.equal(tree.hasBm, false);
    assert.equal(tree.children[0].hasBm, true);
    assert.equal(tree.children[0].children[0].hasBm, true);
    assert.equal(tree.bmPath, null);
    assert.ok(tree.children[0].children[0].bmPath.endsWith(path.join('B', 'BM.md')));
  } finally {
    removeDir(root);
  }
});

test('根目录不存在或不是文件夹时抛出错误', () => {
  const root = makeTempDir();
  try {
    const missing = path.join(root, 'nope');
    assert.throws(() => scanBookmarks(missing), /书签根目录不存在或不可读/);
    writeFiles(root, { 'file.txt': 'x' });
    assert.throws(() => scanBookmarks(path.join(root, 'file.txt')), /书签根目录不是文件夹/);
  } finally {
    removeDir(root);
  }
});

 test('空根目录可扫描（无 BM.md、无子文件夹，不报错）', () => {
  const root = makeTempDir();
  try {
    const tree = scanBookmarks(root);
    assert.equal(tree.hasBm, false);
    assert.equal(tree.children.length, 0);
  } finally {
    removeDir(root);
  }
});
