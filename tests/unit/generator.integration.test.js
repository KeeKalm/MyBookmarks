'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  REPO_ROOT, WEB_DIR, FIXED_NOW, FIXED_TIME, makeTempDir, removeDir, writeFiles, copyWebDir, configYaml, loadGeneratedData, readFileMaybe
} = require('../helpers');
const { runGenerate } = require('../../src/generator/index');
const { wrapScript } = require('../../src/generator/builder');

const LATER_NOW = FIXED_NOW + 3600 * 1000;
const LATER_TIME = '2026-12-27 21:30:45';

const FIXTURE_BOOKMARKS = {
  'BM.md': '## Root One\n<https://root.example/>\n#BM/Root #BM/Common\n\n根书签\n',
  'A/BM.md': '## First A\n<https://a1.example/>\n#BM/Common #BM/A\n\n第一\n\n## Second A\n<https://a2.example/>\n#BM/A\n\n第二\n',
  'A/Child/BM.md': '## Child One\n<https://child.example/>\n#BM/Child\n\n子\n',
  'NoBm/Child/BM.md': '## Kid One\n<https://kid.example/>\n#BM/Kid\n\n孤儿父目录下的子\n',
  'EmptyBm/BM.md': '# 空目录\n',
  'EmptyDir/placeholder-delete-me.txt': 'x',
  'OnlyFile/notes.txt': '非 BM.md 文件，应被忽略'
};

function makeFixtureProject({ config = {}, configText, webDir = WEB_DIR, mutate } = {}) {
  const repoRoot = makeTempDir();
  writeFiles(repoRoot, {
    'config/config.yaml': configText !== undefined ? configText : configYaml({ site_title: '集成测试站', ...config }),
    'config/config.default.yaml': configYaml()
  });
  for (const [rel, content] of Object.entries(FIXTURE_BOOKMARKS)) {
    writeFiles(path.join(repoRoot, 'bookmarks'), { [rel]: content });
  }
  fs.mkdirSync(path.join(repoRoot, 'bookmarks', 'EmptyDir'), { recursive: true });
  if (mutate) mutate(repoRoot);
  return { repoRoot, webDir, cleanup: () => removeDir(repoRoot) };
}

function captureIo() {
  const out = [];
  const err = [];
  return {
    io: { out: { write: (s) => out.push(s) }, err: { write: (s) => err.push(s) } },
    outText: () => out.join(''),
    errText: () => err.join('')
  };
}

function setPastMtime(file, iso = '2020-01-01T00:00:00.000Z') {
  const t = new Date(iso);
  fs.utimesSync(file, t, t);
}

test('wrapScript 生成独立 JS 包装并转义行分隔符', () => {
  const text = wrapScript('meta', { a: 'x\u2028y\u2029z' });
  assert.match(text, /window\.MyBookmarks = window\.MyBookmarks \|\| \{\};/);
  assert.match(text, /window\.MyBookmarks\.meta = /);
  assert.ok(text.includes('\\u2028'));
  assert.ok(text.includes('\\u2029'));
  const sandbox = {}; sandbox.window = {};
  require('node:vm').runInNewContext(text, sandbox);
  assert.equal(sandbox.window.MyBookmarks.meta.a, 'x\u2028y\u2029z');
});

test('成功生成：产物、元数据、日志、目录树与统计口径（SRC-01/02/05/08、META-05/09/14、BUILD-03/05）', () => {
  const project = makeFixtureProject();
  try {
    const result = runGenerate({ repoRoot: project.repoRoot, webDir: WEB_DIR, now: FIXED_NOW });
    assert.equal(result.exitCode, 0);
    assert.equal(result.status, 'success');
    const out = path.join(project.repoRoot, 'dist');
    for (const rel of ['index.html', 'log.html', 'bookmarks.html', 'assets/css/base.css', 'assets/css/index.css', 'assets/css/log.css', 'assets/css/bookmarks.css', 'assets/js/theme.js', 'assets/js/index.js', 'assets/js/log.js', 'assets/js/bookmarks/app.js', 'assets/js/bookmarks/router.js', 'assets/js/bookmarks/search.js', 'assets/js/bookmarks/tree.js', 'assets/js/bookmarks/list.js', 'assets/img/defaultfavicon.png', 'data/bookmarks.js', 'data/meta.js', 'data/logs.js']) {
      assert.ok(fs.existsSync(path.join(out, ...rel.split('/'))), `缺少产物 ${rel}`);
    }

    const generated = loadGeneratedData(out);
    const meta = generated.meta;
    for (const key of ['status', 'fatal_count', 'error_count', 'warn_count', 'info_count', 'total_bookmarks', 'tag_count', 'last_success_time', 'last_attempt_time']) {
      assert.ok(Object.prototype.hasOwnProperty.call(meta, key), `meta 缺少字段 ${key}`);
    }
    assert.equal(meta.status, 'success');
    assert.equal(meta.fatal_count, 0);
    assert.equal(meta.error_count, 1);
    assert.equal(meta.warn_count, 0);
    assert.equal(meta.info_count, 5);
    assert.equal(meta.total_bookmarks, 5);
    assert.equal(meta.tag_count, 5);
    assert.equal(meta.last_success_time, FIXED_TIME);
    assert.equal(meta.last_attempt_time, FIXED_TIME);
    assert.equal(meta.site_title, '集成测试站');
    assert.equal(meta.theme, 'system');
    assert.equal(meta.default_search_scope, 'current');
    assert.equal(meta.page_size, 20);
    assert.deepEqual(meta.search_weights, { title: 3, tag: 2, url: 1 });

    const data = generated.data;
    assert.equal(data.root_id, '/');
    assert.deepEqual(Object.keys(data.folders), ['/', '/A', '/A/Child', '/EmptyBm', '/NoBm/Child']);
    assert.deepEqual(data.folders['/'].children, ['/A', '/EmptyBm', '/NoBm/Child']);
    assert.equal(data.folders['/'].name, '/');
    assert.equal(data.folders['/'].parent_id, null);
    assert.equal(data.folders['/'].bookmarks.length, 1);
    assert.equal(data.folders['/'].bookmarks[0].title, 'Root One');
    assert.equal(data.folders['/'].bookmarks[0].id, 'b1');
    assert.deepEqual(data.folders['/A'].children, ['/A/Child']);
    assert.equal(data.folders['/A'].parent_id, '/');
    assert.deepEqual(data.folders['/A'].bookmarks.map((b) => b.title), ['First A', 'Second A']);
    assert.deepEqual(data.folders['/A'].bookmarks[0].tags, ['Common', 'A']);
    assert.equal(data.folders['/A'].bookmarks[0].desc, '第一');
    // NoBm 缺少 BM.md 被跳过，其子文件夹挂到最近的有效上级 /
    assert.ok(!data.folders['/NoBm']);
    assert.equal(data.folders['/NoBm/Child'].parent_id, '/');
    assert.equal(data.folders['/NoBm/Child'].name, 'Child');
    assert.equal(data.folders['/NoBm/Child'].bookmarks[0].title, 'Kid One');
    assert.equal(data.folders['/EmptyBm'].bookmarks.length, 0);

    const logs = generated.logs.records;
    assert.equal(logs.length, 6);
    for (const record of logs) {
      assert.deepEqual(Object.keys(record).sort(), ['file', 'item', 'level', 'line', 'message', 'time'].sort());
      assert.equal(record.time, FIXED_TIME);
    }
    const info = logs.filter((r) => r.level === 'INFO');
    assert.equal(info.length, 5);
    assert.deepEqual(info.map((r) => r.message), [
      '目录 / 有 1 个书签',
      '目录 A 有 2 个书签',
      '目录 Child 有 1 个书签',
      '目录 EmptyBm 有 0 个书签',
      '目录 Child 有 1 个书签'
    ]);
    const errors = logs.filter((r) => r.level === 'ERROR');
    assert.equal(errors.length, 1);
    assert.equal(errors[0].file, 'NoBm/BM.md');
    assert.match(errors[0].message, /缺少 BM\.md/);
    assert.equal(errors[0].line, 0);
    assert.ok(!logs.some((r) => /EmptyDir|OnlyFile|notes\.txt/.test(r.file + r.message)));
    assert.equal(result.meta.total_bookmarks, 5);
  } finally {
    project.cleanup();
  }
});

test('重复运行：未变化的常驻页面/资源不改写；书签浏览页与数据文件更新；模板变化时增量同步（BUILD-03、META-12/13）', async () => {
  const tempWeb = makeTempDir('mybookmarks-web-');
  copyWebDir(tempWeb);
  const project = makeFixtureProject({ webDir: tempWeb });
  try {
    const out = path.join(project.repoRoot, 'dist');
    const first = await new Promise((resolve) => setImmediate(() => resolve(runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: FIXED_NOW }))));
    assert.equal(first.exitCode, 0);
    const resident = ['index.html', 'log.html', 'assets/css/base.css', 'assets/js/bookmarks/app.js'];
    for (const rel of resident) setPastMtime(path.join(out, ...rel.split('/')));
    const bookmarksHtmlBefore = fs.readFileSync(path.join(out, 'bookmarks.html'), 'utf8');
    const bookmarksJsBefore = fs.readFileSync(path.join(out, 'data', 'bookmarks.js'), 'utf8');

    const second = runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: LATER_NOW });
    assert.equal(second.exitCode, 0);
    for (const rel of resident) {
      const mtime = fs.statSync(path.join(out, ...rel.split('/'))).mtimeMs;
      assert.equal(new Date(mtime).toISOString(), '2020-01-01T00:00:00.000Z', `常驻文件不应被重写：${rel}`);
    }
    assert.equal(fs.readFileSync(path.join(out, 'bookmarks.html'), 'utf8'), bookmarksHtmlBefore);
    const meta2 = loadGeneratedData(out).meta;
    assert.equal(meta2.last_success_time, LATER_TIME);
    assert.equal(meta2.last_attempt_time, LATER_TIME);
    const logs2 = loadGeneratedData(out).logs;
    assert.equal(logs2.attempt_time, LATER_TIME);
    assert.ok(logs2.records.every((r) => r.time === LATER_TIME));

    // 修改模板 index.html → 仅该文件同步到输出；数据每次更新
    fs.writeFileSync(path.join(tempWeb, 'index.html'), fs.readFileSync(path.join(tempWeb, 'index.html'), 'utf8').replace('</body>', '<!-- template-changed --></body>'));
    const third = runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: LATER_NOW + 60000 });
    assert.equal(third.exitCode, 0);
    assert.ok(fs.readFileSync(path.join(out, 'index.html'), 'utf8').includes('template-changed'));
    assert.notEqual(new Date(fs.statSync(path.join(out, 'index.html')).mtimeMs).toISOString(), '2020-01-01T00:00:00.000Z');
    assert.equal(new Date(fs.statSync(path.join(out, 'assets', 'css', 'base.css')).mtimeMs).toISOString(), '2020-01-01T00:00:00.000Z');
    assert.equal(loadGeneratedData(out).data.generated_at, '2026-12-27 21:31:45');
    assert.ok(bookmarksJsBefore.includes('Root One'));
    assert.ok(fs.readFileSync(path.join(out, 'data', 'bookmarks.js'), 'utf8').includes('generated_at'));
  } finally {
    project.cleanup();
    removeDir(tempWeb);
  }
});

test('成功后再遇 FATAL：保留旧页面与书签数据，仅更新 meta.js / logs.js，字段符合 META-09 / META-10（PAGE-06）', () => {
  const tempWeb = makeTempDir('mybookmarks-web-');
  copyWebDir(tempWeb);
  const project = makeFixtureProject({ webDir: tempWeb });
  try {
    const out = path.join(project.repoRoot, 'dist');
    assert.equal(runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: FIXED_NOW }).exitCode, 0);
    const preserved = ['index.html', 'log.html', 'bookmarks.html', 'data/bookmarks.js', 'assets/css/base.css'];
    const before = {};
    for (const rel of preserved) {
      const file = path.join(out, ...rel.split('/'));
      before[rel] = fs.readFileSync(file);
      setPastMtime(file);
    }

    fs.writeFileSync(path.join(project.repoRoot, 'config', 'config.yaml'), 'theme: [bad');
    const failed = runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: LATER_NOW });
    assert.equal(failed.exitCode, 1);
    assert.equal(failed.status, 'failed');

    for (const rel of preserved) {
      const file = path.join(out, ...rel.split('/'));
      assert.ok(fs.readFileSync(file).equals(before[rel]), `FATAL 不应修改 ${rel}`);
      assert.equal(new Date(fs.statSync(file).mtimeMs).toISOString(), '2020-01-01T00:00:00.000Z', `FATAL 不应重写 ${rel}`);
    }

    const generated = loadGeneratedData(out);
    const meta = generated.meta;
    assert.equal(meta.status, 'failed');
    assert.equal(meta.fatal_count, 1);
    assert.equal(meta.error_count, 0);
    assert.equal(meta.warn_count, 0);
    assert.equal(meta.info_count, 0);
    assert.equal(meta.total_bookmarks, 5);
    assert.equal(meta.tag_count, 5);
    assert.equal(meta.last_success_time, FIXED_TIME);
    assert.equal(meta.last_attempt_time, LATER_TIME);
    assert.equal(meta.site_title, '集成测试站');
    assert.equal(meta.theme, 'system');
    assert.equal(meta.default_search_scope, 'current');
    assert.equal(meta.page_size, 20);
    assert.deepEqual(meta.search_weights, { title: 3, tag: 2, url: 1 });

    const logs = generated.logs;
    assert.equal(logs.attempt_time, LATER_TIME);
    assert.equal(logs.records.length, 1);
    assert.equal(logs.records[0].level, 'FATAL');
    assert.equal(logs.records[0].file, 'config/config.yaml');
    assert.match(logs.records[0].message, /配置错误/);
    assert.equal(logs.records[0].time, LATER_TIME);

    // 修复配置后恢复成功
    fs.writeFileSync(path.join(project.repoRoot, 'config', 'config.yaml'), configYaml({ site_title: '恢复站点' }));
    const recovered = runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: LATER_NOW + 60000 });
    assert.equal(recovered.exitCode, 0);
    const recoveredMeta = loadGeneratedData(out).meta;
    assert.equal(recoveredMeta.status, 'success');
    assert.equal(recoveredMeta.site_title, '恢复站点');
    assert.equal(recoveredMeta.fatal_count, 0);
    assert.equal(recoveredMeta.total_bookmarks, 5);
    assert.ok(!loadGeneratedData(out).logs.records.some((r) => r.level === 'FATAL'));
  } finally {
    project.cleanup();
    removeDir(tempWeb);
  }
});

test('首次运行即 FATAL（默认配置缺失）：常驻壳缺失兜底、仅含 FATAL、不生成成功产物（META-09/12/13、MNT-03）', () => {
  const repoRoot = makeTempDir();
  try {
    writeFiles(repoRoot, { 'config/config.default.yaml': configYaml() });
    fs.mkdirSync(path.join(repoRoot, 'bookmarks'), { recursive: true });
    const result = runGenerate({ repoRoot, webDir: WEB_DIR, now: FIXED_NOW });
    assert.equal(result.exitCode, 1);
    const out = path.join(repoRoot, 'dist');
    for (const rel of ['index.html', 'log.html', 'assets/css/base.css', 'assets/js/bookmarks/app.js', 'assets/img/defaultfavicon.png', 'data/meta.js', 'data/logs.js']) {
      assert.ok(fs.existsSync(path.join(out, ...rel.split('/'))), `首次 FATAL 缺失兜底文件 ${rel}`);
    }
    assert.equal(fs.existsSync(path.join(out, 'bookmarks.html')), false);
    assert.equal(fs.existsSync(path.join(out, 'data', 'bookmarks.js')), false);
    const generated = loadGeneratedData(out);
    assert.equal(generated.meta.status, 'failed');
    assert.equal(generated.meta.fatal_count, 1);
    assert.equal(generated.meta.error_count, 0);
    assert.equal(generated.meta.warn_count, 0);
    assert.equal(generated.meta.info_count, 0);
    assert.equal(generated.meta.total_bookmarks, 0);
    assert.equal(generated.meta.tag_count, 0);
    assert.equal(generated.meta.last_success_time, null);
    assert.equal(generated.meta.last_attempt_time, FIXED_TIME);
    assert.equal(generated.logs.records.length, 1);
    assert.equal(generated.logs.records[0].level, 'FATAL');
    assert.match(generated.logs.records[0].message, /配置错误/);
    assert.match(generated.logs.records[0].message, /config\.yaml/);
    assert.ok(generated.logs.records.every((r) => r.level === 'FATAL'));
  } finally {
    removeDir(repoRoot);
  }
});

test('书签根目录缺失 FATAL：终端与日志输出 FATAL，保留失败状态（META-02/15）', () => {
  const project = makeFixtureProject({ config: { input_dir: 'no-such-bookmarks' } });
  try {
    const cap = captureIo();
    const result = runGenerate({ repoRoot: project.repoRoot, webDir: WEB_DIR, now: FIXED_NOW, io: cap.io });
    assert.equal(result.exitCode, 1);
    assert.match(result.error, /书签根目录不存在或不可读/);
    assert.match(cap.errText(), /\[FATAL\]/);
    assert.match(cap.errText(), /书签根目录不存在或不可读/);
    assert.ok(!cap.outText().includes('生成成功'));
    const out = path.join(project.repoRoot, 'dist');
    const generated = loadGeneratedData(out);
    assert.equal(generated.meta.status, 'failed');
    assert.equal(generated.meta.fatal_count, 1);
    assert.equal(generated.logs.records.length, 1);
    assert.equal(generated.logs.records[0].level, 'FATAL');
    assert.match(generated.logs.records[0].message, /书签根目录不存在或不可读/);
    assert.ok(!fs.existsSync(path.join(out, 'bookmarks.html')));
  } finally {
    project.cleanup();
  }
});

test('显式指定其他配置文件：只读该文件、不写默认 dist、配置生效；缺字段不合并 default（MNT-01/02/03/04）', () => {
  const repoRoot = makeTempDir();
  try {
    writeFiles(repoRoot, {
      'config/config.yaml': 'theme: [broken',
      'config/config.default.yaml': configYaml(),
      'config/alt.yaml': configYaml({
        input_dir: 'altbookmarks',
        output_dir: 'out/alt',
        site_title: 'Alt 站',
        default_search_scope: 'all',
        tag_prefix: '',
        search_weights: { title: 10, tag: 5, url: 1 },
        page_size: 5,
        theme: 'dark'
      }),
      'altbookmarks/BM.md': '## Alt One\n<https://alt.example/>\n#开源\n\n简介\n',
      'config/broken-alt.yaml': 'input_dir: altbookmarks\noutput_dir: out/broken\nsite_title: 缺字段\n'
    });
    const altPath = path.join(repoRoot, 'config', 'alt.yaml');
    const result = runGenerate({ repoRoot, webDir: WEB_DIR, configPath: altPath, now: FIXED_NOW });
    assert.equal(result.exitCode, 0);
    const out = path.join(repoRoot, 'out', 'alt');
    assert.ok(fs.existsSync(path.join(out, 'bookmarks.html')));
    assert.equal(fs.existsSync(path.join(repoRoot, 'dist')), false, '成功时不创建默认 dist');
    const gen = loadGeneratedData(out);
    assert.equal(gen.meta.site_title, 'Alt 站');
    assert.equal(gen.meta.theme, 'dark');
    assert.equal(gen.meta.default_search_scope, 'all');
    assert.equal(gen.meta.page_size, 5);
    assert.deepEqual(gen.meta.search_weights, { title: 10, tag: 5, url: 1 });
    assert.equal(gen.meta.total_bookmarks, 1);
    assert.equal(gen.meta.tag_count, 1);
    assert.deepEqual(gen.data.folders['/'].bookmarks[0].tags, ['开源']);

    const altMetaBefore = fs.readFileSync(path.join(out, 'data', 'meta.js'), 'utf8');
    const broken = runGenerate({ repoRoot, webDir: WEB_DIR, configPath: path.join(repoRoot, 'config', 'broken-alt.yaml'), now: LATER_NOW });
    assert.equal(broken.exitCode, 1);
    assert.match(broken.error, /配置错误/);
    assert.match(broken.error, /缺少必填配置项/);
    // 配置错误时输出目录不可知，失败报告固定写 <repoRoot>/dist（不覆盖 alt 配置的成功产物）
    assert.equal(fs.readFileSync(path.join(out, 'data', 'meta.js'), 'utf8'), altMetaBefore);
    const fallbackGen = loadGeneratedData(path.join(repoRoot, 'dist'));
    assert.equal(fallbackGen.meta.status, 'failed');
    assert.equal(fallbackGen.meta.fatal_count, 1);
    assert.ok(fs.existsSync(path.join(repoRoot, 'dist', 'index.html')));
    assert.equal(fs.existsSync(path.join(repoRoot, 'dist', 'bookmarks.html')), false);
  } finally {
    removeDir(repoRoot);
  }
});

test('写入失败按 FATAL 终止并输出终端错误（META-02 / META-15）', () => {
  const project = makeFixtureProject({ config: { output_dir: 'dist-as-file' } });
  try {
    writeFiles(project.repoRoot, { 'dist-as-file': '我是一个文件，不是目录' });
    const cap = captureIo();
    const result = runGenerate({ repoRoot: project.repoRoot, webDir: WEB_DIR, now: FIXED_NOW, io: cap.io });
    assert.equal(result.exitCode, 1);
    assert.equal(result.status, 'failed');
    assert.match(result.error, /写入文件失败/);
    assert.match(cap.errText(), /\[FATAL\]/);
    assert.match(cap.errText(), /写入文件失败/);
  } finally {
    project.cleanup();
  }
});

test('成功生成终端输出 INFO 与汇总，FATAL 输出到 stderr（META-15）', () => {
  const project = makeFixtureProject();
  try {
    const cap = captureIo();
    const result = runGenerate({ repoRoot: project.repoRoot, webDir: WEB_DIR, now: FIXED_NOW, io: cap.io });
    assert.equal(result.exitCode, 0);
    assert.match(cap.outText(), /\[INFO\]/);
    assert.match(cap.outText(), /生成成功：书签 5 条，标签 5 个（INFO 5 \/ WARN 0 \/ ERROR 1 \/ FATAL 0）/);
    assert.ok(cap.errText().includes('[ERROR]'));
    assert.ok(!cap.errText().includes('[FATAL]'));
  } finally {
    project.cleanup();
  }
});

test('构建阶段读失败（webDir 缺 bookmarks.html）按 FATAL 处理并保留失败状态', () => {
  const tempWeb = makeTempDir('mybookmarks-web-');
  copyWebDir(tempWeb);
  fs.rmSync(path.join(tempWeb, 'bookmarks.html'));
  const project = makeFixtureProject({ webDir: tempWeb });
  try {
    const result = runGenerate({ repoRoot: project.repoRoot, webDir: tempWeb, now: FIXED_NOW });
    assert.equal(result.exitCode, 1);
    assert.match(result.error, /bookmarks\.html/);
    const out = path.join(project.repoRoot, 'dist');
    const gen = loadGeneratedData(out);
    assert.equal(gen.meta.status, 'failed');
    assert.equal(gen.meta.fatal_count, 1);
    assert.equal(gen.logs.records.length, 1);
    assert.equal(gen.logs.records[0].level, 'FATAL');
    assert.ok(!fs.existsSync(path.join(out, 'bookmarks.html')));
    // 读失败不属于 FATAL 缺失兜底，但元数据/日志应写出；常驻壳仍按缺失兜底补齐
    assert.ok(fs.existsSync(path.join(out, 'index.html')));
  } finally {
    project.cleanup();
    removeDir(tempWeb);
  }
});

test('CLI：--config 指定其他配置；参数缺失/未知参数退出码为 1（MNT-01）', () => {
  const root = makeTempDir();
  try {
    const input = path.join(root, 'input');
    const output = path.join(root, 'output');
    writeFiles(root, {
      'input/BM.md': '## CLI One\n<https://cli.example/>\n#BM/Tag\n\n说明\n',
      'config/cli.yaml': configYaml({ input_dir: input, output_dir: output, site_title: 'CLI 站', tag_prefix: 'BM' })
    });
    const run = spawnSync(process.execPath, ['src/generator/index.js', '--config', path.join(root, 'config', 'cli.yaml')], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /生成成功：书签 1 条，标签 1 个/);
    const gen = loadGeneratedData(output);
    assert.equal(gen.meta.site_title, 'CLI 站');
    assert.equal(gen.meta.total_bookmarks, 1);
    assert.equal(gen.data.folders['/'].bookmarks[0].title, 'CLI One');

    const missing = spawnSync(process.execPath, ['src/generator/index.js', '--config'], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /参数错误/);
    const unknown = spawnSync(process.execPath, ['src/generator/index.js', '--nope'], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /参数错误/);
  } finally {
    removeDir(root);
  }
});

test('bm 命令入口：generate 子命令、--help/--version、旧式调用兼容与错误参数（MNT-01）', () => {
  const root = makeTempDir();
  try {
    const input = path.join(root, 'input');
    const output = path.join(root, 'output');
    const output2 = path.join(root, 'output2');
    const bin = path.join(REPO_ROOT, 'bin', 'bm.js');
    writeFiles(root, {
      'input/BM.md': '## BM One\n<https://bm.example/>\n#BM/Tag\n\n说明\n',
      'config/one.yaml': configYaml({ input_dir: input, output_dir: output, site_title: 'BM 站', tag_prefix: 'BM' }),
      'config/two.yaml': configYaml({ input_dir: input, output_dir: output2, site_title: 'BM 站 2', tag_prefix: 'BM' })
    });

    const bmRun = spawnSync(process.execPath, [bin, 'generate', '--config', path.join(root, 'config', 'one.yaml')], { cwd: root, encoding: 'utf8' });
    assert.equal(bmRun.status, 0, bmRun.stderr);
    assert.match(bmRun.stdout, /生成成功：书签 1 条，标签 1 个/);
    assert.equal(loadGeneratedData(output).meta.site_title, 'BM 站');

    // 旧式调用（省略 generate 子命令）+ --config= 形式
    const legacy = spawnSync(process.execPath, [bin, `--config=${path.join(root, 'config', 'two.yaml')}`], { cwd: root, encoding: 'utf8' });
    assert.equal(legacy.status, 0, legacy.stderr);
    assert.equal(loadGeneratedData(output2).meta.site_title, 'BM 站 2');

    const help = spawnSync(process.execPath, [bin, '--help'], { cwd: root, encoding: 'utf8' });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /bm generate \[--config <配置文件路径>\]/);
    const help2 = spawnSync(process.execPath, [bin, 'generate', '--help'], { cwd: root, encoding: 'utf8' });
    assert.equal(help2.status, 0);
    assert.match(help2.stdout, /用法：/);
    const version = spawnSync(process.execPath, [bin, '--version'], { cwd: root, encoding: 'utf8' });
    assert.equal(version.status, 0);
    assert.equal(version.stdout.trim(), `bm ${require('../../package.json').version}`);

    const unknown = spawnSync(process.execPath, [bin, 'bogus'], { cwd: root, encoding: 'utf8' });
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /参数错误：未知参数：bogus/);
    assert.match(unknown.stderr, /用法：/);
    const missing = spawnSync(process.execPath, [bin, 'generate', '--config'], { cwd: root, encoding: 'utf8' });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /参数错误：--config 需要一个配置文件路径/);
    const duplicate = spawnSync(process.execPath, [bin, 'generate', 'generate'], { cwd: root, encoding: 'utf8' });
    assert.equal(duplicate.status, 1);
    assert.match(duplicate.stderr, /重复的子命令/);
  } finally {
    removeDir(root);
  }
});
