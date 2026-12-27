'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const YAML = require('yaml');

const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(REPO_ROOT, 'src', 'web');
const FIXED_NOW = Date.UTC(2026, 11, 27, 12, 30, 45); // UTC+8 => 2026-12-27 20:30:45
const FIXED_TIME = '2026-12-27 20:30:45';

const DEFAULT_CONFIG = {
  input_dir: 'bookmarks',
  output_dir: 'dist',
  site_title: 'MyBookmarks',
  default_search_scope: 'current',
  tag_prefix: 'BM',
  search_weights: { title: 3, tag: 2, url: 1 },
  page_size: 20,
  theme: 'system'
};

function makeTempDir(prefix = 'mybookmarks-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeDir(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

function writeFiles(rootDir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(rootDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

function copyWebDir(dest) {
  fs.cpSync(WEB_DIR, dest, { recursive: true });
}

function configYaml(overrides = {}) {
  return YAML.stringify({ ...DEFAULT_CONFIG, ...overrides });
}

/** 创建临时项目：config/config.yaml + 书签树；返回 { repoRoot, cleanup }。 */
function createProject({ config, configText, bookmarks = {}, extraFiles = {} } = {}) {
  const repoRoot = makeTempDir();
  const text = configText !== undefined ? configText : configYaml(config || {});
  writeFiles(repoRoot, {
    'config/config.yaml': text,
    'config/config.default.yaml': configYaml(),
    ...extraFiles
  });
  for (const [rel, content] of Object.entries(bookmarks)) {
    writeFiles(path.join(repoRoot, 'bookmarks'), { [rel]: content });
  }
  if (Object.keys(bookmarks).length > 0) fs.mkdirSync(path.join(repoRoot, 'bookmarks'), { recursive: true });
  else fs.mkdirSync(path.join(repoRoot, 'bookmarks'), { recursive: true });
  return { repoRoot, cleanup: () => removeDir(repoRoot) };
}

/** 在 vm 沙箱中加载 dist/data/*.js，返回 window.MyBookmarks。 */
function loadGeneratedData(outputDir) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  for (const name of ['meta.js', 'logs.js', 'bookmarks.js']) {
    const file = path.join(outputDir, 'data', name);
    if (!fs.existsSync(file)) continue;
    vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: name });
  }
  // 经 JSON 往返转为主 realm 的普通对象，避免跨 vm realm 原型差异影响 deepStrictEqual
  return JSON.parse(JSON.stringify(sandbox.window.MyBookmarks || {}));
}

function readFileMaybe(file) {
  try {
    return fs.readFileSync(file);
  } catch (err) {
    return null;
  }
}

module.exports = {
  REPO_ROOT,
  WEB_DIR,
  FIXED_NOW,
  FIXED_TIME,
  DEFAULT_CONFIG,
  makeTempDir,
  removeDir,
  writeFiles,
  copyWebDir,
  configYaml,
  createProject,
  loadGeneratedData,
  readFileMaybe
};
