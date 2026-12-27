'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO_ROOT } = require('../helpers');

function git(cwd, args) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (res.status !== 0) throw new Error('git ' + args.join(' ') + ' 失败：' + (res.stderr || res.stdout));
  return res.stdout;
}

test('bookmarks/ 仅跟踪 BM.md 与 .gitkeep，其余文件与目录被忽略（PUB-02）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mybookmarks-ignore-'));
  try {
    fs.writeFileSync(path.join(root, '.gitignore'), fs.readFileSync(path.join(REPO_ROOT, '.gitignore')));
    const files = [
      'bookmarks/BM.md',
      'bookmarks/CMake/BM.md',
      'bookmarks/A/B/BM.md',
      'bookmarks/.gitkeep',
      'bookmarks/CMake/.gitkeep',
      'bookmarks/notes.txt',
      'bookmarks/CMake/other.md',
      'bookmarks/CMake/image.png',
      'bookmarks/.obsidian/app.json',
      'bookmarks/A/B/readme.md',
      'bookmarks/OtherFolder/foo.md',
      'src/keep.js',
      'dist/index.html'
    ];
    for (const rel of files) {
      const target = path.join(root, ...rel.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, rel.endsWith('.md') ? '## Entry\n<https://example.com/>\n#t\n\nd\n' : 'x');
    }
    git(root, ['init', '-q']);
    git(root, ['add', '.gitignore']);
    const status = git(root, ['status', '--porcelain', '-uall']);
    const listed = status
      .split(/\r?\n/)
      .filter((line) => line.startsWith('?? '))
      .map((line) => line.slice(3).replace(/^"|"$/g, ''))
      .sort();
    assert.deepEqual(listed, [
      'bookmarks/.gitkeep',
      'bookmarks/A/B/BM.md',
      'bookmarks/BM.md',
      'bookmarks/CMake/.gitkeep',
      'bookmarks/CMake/BM.md',
      'dist/index.html',
      'src/keep.js'
    ]);

    // 抽查 check-ignore 结果
    const ignored = git(root, ['check-ignore', '--no-index', 'bookmarks/CMake/other.md', 'bookmarks/.obsidian/app.json', 'bookmarks/OtherFolder/foo.md']);
    assert.deepEqual(ignored.split(/\r?\n/).filter(Boolean).sort(), ['bookmarks/.obsidian/app.json', 'bookmarks/CMake/other.md', 'bookmarks/OtherFolder/foo.md']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
