'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { REPO_ROOT } = require('../helpers');

const WORKFLOW = path.join(REPO_ROOT, '.github', 'workflows', 'publish.yml');
const SCRIPT = path.join(REPO_ROOT, '.github', 'scripts', 'publish.sh');

test('publish.yml 语法有效，触发条件只包含 bookmarks/src/config 且具有 contents: write（PUB-04/07/09）', () => {
  const text = fs.readFileSync(WORKFLOW, 'utf8');
  const doc = YAML.parseDocument(text);
  assert.deepEqual(doc.errors, []);
  const parsed = doc.toJS();
  assert.ok(parsed.on && parsed.on.push, '缺少 on.push 触发器');
  assert.deepEqual(parsed.on.push.branches, ['main']);
  assert.deepEqual(parsed.on.push.paths, ['bookmarks/**', 'src/**', 'config/**']);
  assert.ok(!parsed.on.push.paths.some((p) => p.startsWith('dist')));
  assert.equal(parsed.permissions.contents, 'write');
  const job = parsed.jobs['build-and-publish'];
  assert.ok(job, '缺少 build-and-publish job');
  assert.equal(job['runs-on'], 'ubuntu-latest');
  const steps = job.steps;
  const checkout = steps.find((s) => s.uses && s.uses.startsWith('actions/checkout@'));
  assert.ok(checkout, '缺少 checkout 步骤');
  assert.equal(checkout.with['fetch-depth'], 0, '需要完整历史以检出 gh-pages');
  const setupNode = steps.find((s) => s.uses && s.uses.startsWith('actions/setup-node@'));
  assert.ok(setupNode && setupNode.with.cache === 'npm');
  const install = steps.find((s) => s.run && s.run.includes('npm ci'));
  assert.ok(install, '缺少 npm ci');
  const generate = steps.find((s) => s.id === 'generate');
  assert.ok(generate && generate.run.includes('npm run generate'));
  assert.ok(generate.run.includes('GITHUB_OUTPUT'));
  const publish = steps.find((s) => s.run && s.run.includes('.github/scripts/publish.sh'));
  assert.ok(publish && publish.env && publish.env.GEN_STATUS, '发布步骤应接收生成退出码');
  assert.ok(steps.some((s) => s.run && s.run.includes('git config user.name')), '应配置 git 提交身份');
});

test('publish.sh 存在并以 bash 语法有效（bash -n）', () => {
  assert.ok(fs.existsSync(SCRIPT));
  const { spawnSync } = require('node:child_process');
  const res = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
});

test('package.json 声明 bin.bm，入口文件带 shebang 并转调 main（bm generate 命令入口）', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.bin, { bm: 'bin/bm.js' });
  const binFile = path.join(REPO_ROOT, 'bin', 'bm.js');
  assert.ok(fs.existsSync(binFile), '缺少 bin/bm.js');
  const text = fs.readFileSync(binFile, 'utf8');
  assert.ok(text.startsWith('#!/usr/bin/env node\n'), '入口文件需带 node shebang');
  assert.match(text, /require\('\.\.\/src\/generator\/index\.js'\)\.main\(process\.argv\.slice\(2\)\)/);
  assert.ok(text.includes('process.exitCode'));
});
