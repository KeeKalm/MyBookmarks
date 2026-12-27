'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const YAML = require('yaml');
const { REPO_ROOT, makeTempDir, removeDir, writeFiles, configYaml, DEFAULT_CONFIG } = require('../helpers');
const { loadConfig, ConfigError } = require('../../src/generator/config');

function setup(configText, extra = {}) {
  const root = makeTempDir();
  writeFiles(root, { 'config/config.yaml': configText, ...extra });
  return root;
}

function expectConfigError(root, options, pattern) {
  assert.throws(
    () => loadConfig({ repoRoot: root, ...options }),
    (err) => {
      assert.ok(err instanceof ConfigError, '应抛出 ConfigError');
      assert.match(err.message, /配置错误/);
      if (pattern) assert.match(err.message, pattern);
      return true;
    }
  );
}

test('读取默认 config/config.yaml 并返回规范化配置', () => {
  const root = setup(configYaml({ site_title: '  我的书签  ' }));
  try {
    const loaded = loadConfig({ repoRoot: root });
    assert.equal(loaded.displayFile, 'config/config.yaml');
    assert.equal(loaded.config.site_title, '我的书签');
    assert.equal(loaded.config.input_dir, 'bookmarks');
    assert.equal(loaded.config.output_dir, 'dist');
    assert.equal(loaded.config.default_search_scope, 'current');
    assert.equal(loaded.config.tag_prefix, 'BM');
    assert.deepEqual(loaded.config.search_weights, { title: 3, tag: 2, url: 1 });
    assert.equal(loaded.config.page_size, 20);
    assert.equal(loaded.config.theme, 'system');
  } finally {
    removeDir(root);
  }
});

test('tag_prefix 显式 null 或空字符串表示未启用前缀', () => {
  for (const value of [null, '']) {
    const root = setup(configYaml({ tag_prefix: value }));
    try {
      const loaded = loadConfig({ repoRoot: root });
      assert.equal(loaded.config.tag_prefix, '');
    } finally {
      removeDir(root);
    }
  }
});

test('默认 config.yaml 缺失时不回退到 config.default.yaml（MNT-03）', () => {
  const root = makeTempDir();
  try {
    writeFiles(root, { 'config/config.default.yaml': configYaml() });
    expectConfigError(root, {}, /config\.yaml/);
    expectConfigError(root, {}, /文件不存在/);
  } finally {
    removeDir(root);
  }
});

test('未指定配置文件时只读 config.yaml；显式指定时只读该文件且不受 config.yaml 损坏影响', () => {
  const root = setup('theme: [unclosed', { 'config/alt.yaml': configYaml({ site_title: 'Alt 站点', theme: 'dark' }) });
  try {
    expectConfigError(root, {}, /YAML 格式错误/);
    const loaded = loadConfig({ repoRoot: root, configPath: 'config/alt.yaml', cwd: root });
    assert.equal(loaded.displayFile, 'config/alt.yaml');
    assert.equal(loaded.config.site_title, 'Alt 站点');
    assert.equal(loaded.config.theme, 'dark');
    const absolute = loadConfig({ repoRoot: root, configPath: path.join(root, 'config', 'alt.yaml') });
    assert.equal(absolute.config.site_title, 'Alt 站点');
  } finally {
    removeDir(root);
  }
});

test('所选配置缺字段时直接报错，不合并 config.default.yaml（MNT-03 / MNT-04）', () => {
  const partial = { ...DEFAULT_CONFIG };
  delete partial.site_title;
  const root = setup(configYaml(), { 'config/partial.yaml': configYaml().replace(/^site_title:.*\n/m, '') });
  try {
    expectConfigError(root, { configPath: path.join(root, 'config', 'partial.yaml') }, /缺少必填配置项 site_title/);
    assert.ok(partial.site_title === undefined);
  } finally {
    removeDir(root);
  }
});

test('YAML 格式错误、顶层非映射、空文件、重复键均按配置错误处理', () => {
  const cases = [
    ['theme: [unclosed', /YAML 格式错误/],
    ['- a\n- b\n', /顶层必须是映射/],
    ['', /顶层必须是映射/],
    ['page_size: 20\npage_size: 30\n', /配置错误/]
  ];
  for (const [text, pattern] of cases) {
    const root = setup(text);
    try {
      expectConfigError(root, {}, pattern);
    } finally {
      removeDir(root);
    }
  }
});

test('字段缺失、类型非法、取值非法、未知键均触发配置错误', () => {
  const cases = [
    [{ site_title: '' }, /site_title/],
    [{ input_dir: '   ' }, /input_dir/],
    [{ output_dir: 5 }, /output_dir/],
    [{ default_search_scope: 'global' }, /default_search_scope/],
    [{ tag_prefix: 'BM/x' }, /tag_prefix/],
    [{ tag_prefix: 'B M' }, /tag_prefix/],
    [{ tag_prefix: 3 }, /tag_prefix/],
    [{ search_weights: { title: 3, tag: 2 } }, /search_weights 缺少 url/],
    [{ search_weights: { title: 3, tag: 2, url: 1, extra: 4 } }, /search_weights 含未知键 extra/],
    [{ search_weights: { title: -1, tag: 2, url: 1 } }, /search_weights.title/],
    [{ search_weights: { title: '3', tag: 2, url: 1 } }, /search_weights.title/],
    [{ page_size: 0 }, /page_size/],
    [{ page_size: 2.5 }, /page_size/],
    [{ page_size: '20' }, /page_size/],
    [{ theme: 'blue' }, /theme/],
    [{ unknown_key: true }, /未知配置项 unknown_key/]
  ];
  for (const [overrides, pattern] of cases) {
    const root = setup(configYaml(overrides));
    try {
      expectConfigError(root, {}, pattern);
    } finally {
      removeDir(root);
    }
  }
});

test('缺少必填项（通过删除键）触发配置错误', () => {
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    const raw = { ...DEFAULT_CONFIG };
    delete raw[key];
    const root = setup(YAML.stringify(raw));
    try {
      expectConfigError(root, {}, new RegExp(`缺少必填配置项 ${key}`));
    } finally {
      removeDir(root);
    }
  }
});

test('配置路径是文件夹时触发配置错误', () => {
  const root = setup(configYaml());
  try {
    expectConfigError(root, { configPath: path.join(root, 'config') }, /不是文件/);
  } finally {
    removeDir(root);
  }
});

test('仓库内 config.yaml 与 config.default.yaml 均可通过严格校验且键完整（MNT-02 / MNT-04）', () => {
  const main = loadConfig({ repoRoot: REPO_ROOT });
  assert.equal(main.displayFile, 'config/config.yaml');
  assert.deepEqual(Object.keys(main.config).sort(), Object.keys(DEFAULT_CONFIG).sort());
  const def = loadConfig({ repoRoot: REPO_ROOT, configPath: 'config/config.default.yaml', cwd: REPO_ROOT });
  assert.equal(def.displayFile, 'config/config.default.yaml');
  assert.deepEqual(Object.keys(def.config).sort(), Object.keys(DEFAULT_CONFIG).sort());
  assert.deepEqual(Object.keys(def.config.search_weights).sort(), ['tag', 'title', 'url']);
});

test('显式选定 config.default.yaml 时与其他配置文件同等对待（MNT-04）', () => {
  const root = makeTempDir();
  try {
    writeFiles(root, { 'config/config.default.yaml': configYaml({ site_title: '选定的默认文件' }) });
    expectConfigError(root, {}, /config\.yaml/);
    const loaded = loadConfig({ repoRoot: root, configPath: 'config/config.default.yaml', cwd: root });
    assert.equal(loaded.config.site_title, '选定的默认文件');
  } finally {
    removeDir(root);
  }
});
