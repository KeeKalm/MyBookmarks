'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO_ROOT, makeTempDir, removeDir, writeFiles } = require('../helpers');

const SCRIPT = path.join(REPO_ROOT, '.github', 'scripts', 'publish.sh');

function hasBash() {
  const res = spawnSync('bash', ['--version'], { encoding: 'utf8' });
  return res.status === 0;
}

function git(cwd, args) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (res.status !== 0) throw new Error('git ' + args.join(' ') + ' 失败：' + (res.stderr || res.stdout));
  return res.stdout.trim();
}

function setupPublishRepo() {
  const root = makeTempDir('mybookmarks-publish-');
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  fs.mkdirSync(origin);
  fs.mkdirSync(work);
  git(origin, ['init', '--bare', '--initial-branch=main']);
  git(work, ['init', '--initial-branch=main']);
  git(work, ['config', 'user.name', 'Test Bot']);
  git(work, ['config', 'user.email', 'test@example.com']);
  writeFiles(work, {
    'dist/index.html': '<h1>v1</h1>',
    'dist/bookmarks.html': '<h1>bookmarks v1</h1>',
    'dist/data/meta.js': 'meta-v1',
    'dist/data/logs.js': 'logs-v1',
    'dist/data/bookmarks.js': 'bookmarks-v1',
    'dist/assets/app.css': 'css-v1'
  });
  git(work, ['add', '-A']);
  git(work, ['commit', '-m', 'init']);
  git(work, ['remote', 'add', 'origin', origin]);
  git(work, ['push', '-u', 'origin', 'main']);
  return { root, origin, work, cleanup: () => removeDir(root) };
}

function runPublish(work, status) {
  return spawnSync('bash', [SCRIPT, String(status)], {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, MAIN_BRANCH: 'main', GH_BRANCH: 'gh-pages', REMOTE: 'origin' }
  });
}

function treeOf(cwd, ref) {
  return git(cwd, ['ls-tree', '-r', '--name-only', ref]).split(/\r?\n/).filter(Boolean).sort();
}

function showFile(cwd, ref, rel) {
  return git(cwd, ['show', ref + ':' + rel]);
}

const COMMIT_MESSAGES = {
  mainSuccess: 'chore(MyBookmarks.dist): 更新生成的站点产物 [skip ci]',
  mainFatal: 'chore(MyBookmarks.dist): 记录 FATAL 生成尝试 [skip ci]',
  ghSuccess: 'chore(MyBookmarks.publish): 全量同步站点到 gh-pages [skip ci]',
  ghFirstFatal: 'chore(MyBookmarks.publish): 初始化 gh-pages 失败状态 [skip ci]',
  ghFatal: 'chore(MyBookmarks.publish): 更新 gh-pages 失败状态数据 [skip ci]'
};

function subjectOf(cwd, ref) {
  return git(cwd, ['log', '-1', '--format=%s', ref]);
}

/** 校验提交信息遵循 specs/git-commit.spec.md：type 英文、project 为 MyBookmarks、subject 中文、≤72 字符、无句号结尾。 */
function assertCommitMessage(subject, expected) {
  assert.equal(subject, expected);
  assert.ok(subject.length <= 72, `提交标题应不超过 72 字符（实际 ${subject.length}）：${subject}`);
  assert.match(subject, /^chore\(MyBookmarks\.[a-z]+\): [^。]+ \[skip ci\]$/);
  assert.ok(!/[。.]$/.test(subject));
}

test('发布脚本：首次 FATAL 初始化 gh-pages、成功全量同步、非首次 FATAL 仅更新 meta/logs、幂等', { skip: !hasBash() }, () => {
  const env = setupPublishRepo();
  try {
    const { origin, work } = env;
    const hashOf = (ref) => git(origin, ['rev-parse', ref]);

    // 1) 首次 FATAL（远端无 gh-pages）：主分支只更新 meta/logs；gh-pages 用当前 dist 初始化
    fs.writeFileSync(path.join(work, 'dist', 'data', 'meta.js'), 'meta-fail-1');
    fs.writeFileSync(path.join(work, 'dist', 'data', 'logs.js'), 'logs-fail-1');
    const firstFail = runPublish(work, 1);
    assert.equal(firstFail.status, 0, firstFail.stderr + firstFail.stdout);
    assert.equal(showFile(origin, 'main', 'dist/data/meta.js'), 'meta-fail-1');
    assert.equal(showFile(origin, 'main', 'dist/data/logs.js'), 'logs-fail-1');
    assert.equal(showFile(origin, 'main', 'dist/index.html'), '<h1>v1</h1>');
    const initialGhTree = treeOf(origin, 'gh-pages');
    assert.deepEqual(initialGhTree, ['bookmarks.html', 'data/bookmarks.js', 'data/logs.js', 'data/meta.js', 'assets/app.css', 'index.html'].sort());
    assert.equal(showFile(origin, 'gh-pages', 'data/meta.js'), 'meta-fail-1');
    assert.equal(showFile(origin, 'gh-pages', 'index.html'), '<h1>v1</h1>');
    assertCommitMessage(subjectOf(origin, 'main'), COMMIT_MESSAGES.mainFatal);
    assertCommitMessage(subjectOf(origin, 'gh-pages'), COMMIT_MESSAGES.ghFirstFatal);
    const mainAfterFirst = hashOf('main');
    const ghAfterFirst = hashOf('gh-pages');

    // 2) 成功：主分支提交 dist 全部变化；gh-pages 根目录与最新 dist 完全一致
    writeFiles(work, {
      'dist/index.html': '<h1>v2</h1>',
      'dist/bookmarks.html': '<h1>bookmarks v2</h1>',
      'dist/data/meta.js': 'meta-v2',
      'dist/data/logs.js': 'logs-v2',
      'dist/data/bookmarks.js': 'bookmarks-v2',
      'dist/assets/app.css': 'css-v2',
      'dist/assets/new.js': 'new-file'
    });
    const success = runPublish(work, 0);
    assert.equal(success.status, 0, success.stderr + success.stdout);
    assert.equal(showFile(origin, 'main', 'dist/index.html'), '<h1>v2</h1>');
    assert.equal(showFile(origin, 'main', 'dist/data/meta.js'), 'meta-v2');
    const successGhTree = treeOf(origin, 'gh-pages');
    assert.deepEqual(successGhTree, treeOf(work, 'HEAD').filter((p) => p.startsWith('dist/')).map((p) => p.slice(5)).sort());
    assert.ok(successGhTree.includes('assets/new.js'));
    assert.equal(showFile(origin, 'gh-pages', 'index.html'), '<h1>v2</h1>');
    assert.equal(showFile(origin, 'gh-pages', 'data/bookmarks.js'), 'bookmarks-v2');
    assertCommitMessage(subjectOf(origin, 'main'), COMMIT_MESSAGES.mainSuccess);
    assertCommitMessage(subjectOf(origin, 'gh-pages'), COMMIT_MESSAGES.ghSuccess);
    assert.notEqual(hashOf('main'), mainAfterFirst);
    assert.notEqual(hashOf('gh-pages'), ghAfterFirst);
    const ghAfterSuccess = hashOf('gh-pages');

    // 3) 非首次 FATAL：工作区只有 meta/logs 变化（且 dist 中缺少 assets/new.js），两分支都只更新 meta/logs
    fs.rmSync(path.join(work, 'dist', 'assets', 'new.js'));
    fs.writeFileSync(path.join(work, 'dist', 'data', 'meta.js'), 'meta-fail-2');
    fs.writeFileSync(path.join(work, 'dist', 'data', 'logs.js'), 'logs-fail-2');
    const failAgain = runPublish(work, 1);
    assert.equal(failAgain.status, 0, failAgain.stderr + failAgain.stdout);
    assert.equal(showFile(origin, 'main', 'dist/data/meta.js'), 'meta-fail-2');
    assert.equal(showFile(origin, 'main', 'dist/data/logs.js'), 'logs-fail-2');
    assert.equal(showFile(origin, 'main', 'dist/index.html'), '<h1>v2</h1>');
    assert.ok(treeOf(origin, 'main').includes('dist/assets/new.js'), 'FATAL 不应提交其他路径的删除');
    assert.equal(showFile(origin, 'gh-pages', 'data/meta.js'), 'meta-fail-2');
    assert.equal(showFile(origin, 'gh-pages', 'data/logs.js'), 'logs-fail-2');
    assert.equal(showFile(origin, 'gh-pages', 'index.html'), '<h1>v2</h1>');
    assert.ok(treeOf(origin, 'gh-pages').includes('assets/new.js'), 'FATAL 时 gh-pages 其他文件保持不变');
    assertCommitMessage(subjectOf(origin, 'main'), COMMIT_MESSAGES.mainFatal);
    assertCommitMessage(subjectOf(origin, 'gh-pages'), COMMIT_MESSAGES.ghFatal);
    assert.notEqual(hashOf('gh-pages'), ghAfterSuccess);

    // 4) 幂等：内容未变化时再次运行，不产生新提交
    const mainBeforeIdem = hashOf('main');
    const ghBeforeIdem = hashOf('gh-pages');
    const idem = runPublish(work, 1);
    assert.equal(idem.status, 0, idem.stderr + idem.stdout);
    assert.equal(hashOf('main'), mainBeforeIdem);
    assert.equal(hashOf('gh-pages'), ghBeforeIdem);

    // 5) 再次成功：主分支与 gh-pages 均清除上次成功遗留的 assets/new.js，gh-pages 与 dist 一致
    writeFiles(work, { 'dist/data/meta.js': 'meta-v3', 'dist/data/logs.js': 'logs-v3', 'dist/data/bookmarks.js': 'bookmarks-v3' });
    const successAgain = runPublish(work, 0);
    assert.equal(successAgain.status, 0, successAgain.stderr + successAgain.stdout);
    assert.ok(!treeOf(origin, 'main').includes('dist/assets/new.js'));
    assert.deepEqual(treeOf(origin, 'gh-pages'), ['bookmarks.html', 'data/bookmarks.js', 'data/logs.js', 'data/meta.js', 'assets/app.css', 'index.html'].sort());
    assert.equal(showFile(origin, 'gh-pages', 'data/meta.js'), 'meta-v3');
    assert.equal(showFile(origin, 'main', 'dist/data/bookmarks.js'), 'bookmarks-v3');
    assertCommitMessage(subjectOf(origin, 'main'), COMMIT_MESSAGES.mainSuccess);
    assertCommitMessage(subjectOf(origin, 'gh-pages'), COMMIT_MESSAGES.ghSuccess);
  } finally {
    env.cleanup();
  }
});

test('发布脚本：非法退出码参数报用法错误', { skip: !hasBash() }, () => {
  const res = spawnSync('bash', [SCRIPT, '2'], { encoding: 'utf8' });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /用法/);
});
