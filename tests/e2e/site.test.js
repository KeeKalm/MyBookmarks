'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const puppeteer = require('puppeteer-core');
const { REPO_ROOT, WEB_DIR, FIXED_NOW, makeTempDir, removeDir, writeFiles, configYaml } = require('../helpers');
const { runGenerate } = require('../../src/generator/index');

const CHROME_PATH = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].find((p) => fs.existsSync(p));
const skip = CHROME_PATH ? false : '未找到 Chrome/Edge 可执行文件（可用 CHROME_PATH 指定）';
const ARTIFACTS = path.join(REPO_ROOT, 'tests', 'artifacts');

const BASE_CONFIG = {
  input_dir: 'bookmarks',
  output_dir: 'site-system',
  site_title: 'E2E 书签站',
  default_search_scope: 'current',
  tag_prefix: 'BM',
  search_weights: { title: 3, tag: 2, url: 1 },
  page_size: 3,
  theme: 'system'
};

const ICON_DATA_URI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const FIXTURE = {
  'BM.md': '## Root Bookmark\n<https://root.example/>\n#BM/通用\n\n根目录书签\n',
  'Alpha 2/BM.md': [
    '## GitHub 开源指南',
    `<img src="${ICON_DATA_URI}">`,
    '<https://www.github.com/alpha/git>',
    '#BM/开源 #BM/工具',
    '',
    'GitHub 上的开源项目指南，含 git 工作流。',
    '',
    '## Git 教程',
    '<https://git-scm.com/>',
    '#BM/开源工具 #BM/Dev',
    '',
    '版本控制教程',
    '',
    '## 阿里云',
    '<https://aliyun.example/>',
    '#BM/Dev',
    '',
    '云服务',
    '',
    '## 中文网',
    '<https://zhongwen.example/>',
    '#BM/Dev',
    '',
    '中文示例',
    '',
    '## Example Site',
    '<https://example.com/git>',
    '#BM/Dev',
    '',
    '只有网址包含目标词',
    '',
    '## 价格 $git 说明',
    '<https://price.example/>',
    '#BM/Dev',
    '',
    '用于验证美元符号按字面匹配',
    '',
    '## 普通条目',
    '<https://desc.example/>',
    '#BM/Dev',
    '',
    '仅在简介里的独特词',
    '',
    '## Open Source Tools',
    '<https://oss.example/>',
    '#BM/开源',
    '',
    'another open source item',
    ''
  ].join('\n'),
  'Alpha 2/Sub/BM.md': '## Sub GitHub Note\n<https://sub.example/github>\n#BM/子目录\n\n子目录里的 GitHub 书签\n',
  'Alpha 10/BM.md': '## Alpha Ten\n<https://alpha10.example/>\n#BM/Dev\n\n第十个文件夹\n',
  'Beta/BM.md': '## Beta Git\n<https://beta.example/>\n#BM/Dev\n\nbeta 文件夹\n\n## No Desc Entry\n<https://nodesc.example/>\n',
  'Empty Folder/BM.md': '# 空文件夹\n',
  'Parent/BM.md': '## Parent Book\n<https://parent.example/>\n#BM/父级\n\n父目录书签\n',
  'Parent/Child/BM.md': '## Child Book\n<https://child.example/>\n#BM/子级\n\n子目录书签\n',
  'NoBm/readme.txt': '非 BM.md 文件应被忽略\n',
  'NoBm/Kid/BM.md': '## Kid Book\n<https://kid.example/>\n#BM/Kid\n\n被跳过的父目录下的子书签\n',
  'OnlyFile/note.txt': '空目录中的非 BM.md 文件\n'
};

let rootDir;
let sites;
let fatalSite;
let firstFatalSite;
let browser;
let httpServer;
let httpBase;

before(async () => {
  rootDir = makeTempDir('mybookmarks-e2e-');
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const bookmarksDir = path.join(rootDir, 'bookmarks');
  writeFiles(bookmarksDir, FIXTURE);
  fs.mkdirSync(path.join(bookmarksDir, 'Truly Empty'), { recursive: true });

  sites = {};
  const variants = {
    system: { theme: 'system', output_dir: 'site-system', default_search_scope: 'current', site_title: 'E2E 书签站' },
    light: { theme: 'light', output_dir: 'site-light', default_search_scope: 'all', site_title: 'E2E 浅色站' },
    dark: { theme: 'dark', output_dir: 'site-dark', default_search_scope: 'current', site_title: 'E2E 深色站' }
  };
  for (const [name, variant] of Object.entries(variants)) {
    const cfg = { ...BASE_CONFIG, ...variant, input_dir: bookmarksDir };
    const cfgPath = path.join(rootDir, `config-${name}.yaml`);
    fs.writeFileSync(cfgPath, configYaml(cfg));
    const res = runGenerate({ repoRoot: rootDir, webDir: WEB_DIR, configPath: cfgPath, now: FIXED_NOW });
    assert.equal(res.exitCode, 0, res.error);
    sites[name] = { dir: path.join(rootDir, variant.output_dir), cfg, meta: res.meta, result: res };
  }
  assert.equal(sites.system.meta.total_bookmarks, 16);
  assert.equal(sites.system.meta.error_count, 1);
  assert.equal(sites.system.meta.warn_count, 2);
  assert.equal(sites.system.meta.info_count, 9);
  assert.equal(sites.system.meta.tag_count, 9);
  assert.equal(sites.light.meta.default_search_scope, 'all');
  assert.equal(sites.light.meta.theme, 'light');
  assert.equal(sites.dark.meta.theme, 'dark');

  // 已有成功产物后制造 FATAL（书签根目录缺失）
  const fatalDir = path.join(rootDir, 'site-fatal');
  fs.cpSync(sites.system.dir, fatalDir, { recursive: true });
  const prevBookmarksHtml = fs.readFileSync(path.join(fatalDir, 'bookmarks.html'));
  const prevBookmarksJs = fs.readFileSync(path.join(fatalDir, 'data', 'bookmarks.js'));
  const fatalCfgPath = path.join(rootDir, 'config-fatal.yaml');
  fs.writeFileSync(fatalCfgPath, configYaml({ ...BASE_CONFIG, output_dir: 'site-fatal', input_dir: path.join(rootDir, 'missing-input'), site_title: 'E2E 书签站' }));
  const failRes = runGenerate({ repoRoot: rootDir, webDir: WEB_DIR, configPath: fatalCfgPath, now: FIXED_NOW + 3600 * 1000 });
  assert.equal(failRes.exitCode, 1);
  fatalSite = { dir: fatalDir, prevBookmarksHtml, prevBookmarksJs, failRes, failTime: '2026-12-27 21:30:45' };

  // 首次运行即 FATAL（配置错误，输出目录不可知 → 固定写 <repoRoot>/dist）
  const badCfgPath = path.join(rootDir, 'config-invalid.yaml');
  fs.writeFileSync(badCfgPath, 'theme: [bad');
  const firstRes = runGenerate({ repoRoot: rootDir, webDir: WEB_DIR, configPath: badCfgPath, now: FIXED_NOW + 7200 * 1000 });
  assert.equal(firstRes.exitCode, 1);
  firstFatalSite = { dir: path.join(rootDir, 'dist'), res: firstRes, failTime: '2026-12-27 22:30:45' };

  // 本地 HTTP 服务器：以 /MyBookmarks/ 子路径提供 system 站点，模拟 GitHub Pages 项目页面
  httpServer = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '').split('?')[0]);
    const prefix = '/MyBookmarks/';
    if (!urlPath.startsWith(prefix)) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    const rel = urlPath.slice(prefix.length) || 'index.html';
    if (rel === 'ok.html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<!doctype html><meta charset="utf-8"><title>OK</title><h1>OK</h1>');
      return;
    }
    const file = path.join(sites.system.dir, ...rel.split('/'));
    if (!file.startsWith(sites.system.dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };
    res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  httpBase = `http://127.0.0.1:${httpServer.address().port}/MyBookmarks/`;

  if (CHROME_PATH) {
    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files'],
      defaultViewport: { width: 1280, height: 860 }
    });
  }
});

after(async () => {
  if (browser) await browser.close();
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  removeDir(rootDir);
});

function e2eTest(name, fn) {
  test(name, { skip }, fn);
}

function fileUrl(siteDir, file, hash = '') {
  return pathToFileURL(path.join(siteDir, file)).href + hash;
}

async function waitRendered(page) {
  await page.waitForFunction(() => {
    const content = document.getElementById('content');
    return !!content && content.getAttribute('data-rendered-hash') === (window.location.hash || '#');
  });
}

async function openPage(url, options = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: options.width || 1280, height: options.height || 860 });
  if (options.media) await page.emulateMediaFeatures(options.media);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err && err.message ? err.message : err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push('console: ' + msg.text());
  });
  await page.goto(url, { waitUntil: 'load' });
  return { page, errors };
}

async function titles(page, selector = '.search-results .bookmark-title') {
  return page.$$eval(selector, (els) => els.map((el) => el.textContent));
}

async function submitSearch(page, query) {
  await page.evaluate((q) => {
    document.getElementById('search-input').value = q;
  }, query);
  await page.click('#search-btn');
  await waitRendered(page);
}

async function selectScope(page, scope) {
  await page.select('#scope-select', scope);
  await waitRendered(page);
}

async function gotoBookmark(page, hash) {
  await page.evaluate((h) => {
    window.location.hash = h;
  }, hash);
  await waitRendered(page);
}

e2eTest('导航页仪表盘：统计/状态/时间、自动聚焦与键盘、搜索跳转全库、FATAL 与首次 FATAL（PAGE-01/04/05/06、SRCH-07/08、UX-03）', async () => {
  const { page, errors } = await openPage(fileUrl(sites.system.dir, 'index.html'));
  assert.equal(await page.title(), 'E2E 书签站');
  assert.equal(await page.$eval('#search-input', (el) => document.activeElement === el), true);
  assert.equal(await page.$eval('#stat-total', (el) => el.textContent), '16');
  assert.equal(await page.$eval('#stat-tags', (el) => el.textContent), String(sites.system.meta.tag_count));
  assert.equal(await page.$eval('#stat-last-success', (el) => el.textContent), '2026-12-27 20:30:45');
  assert.equal(await page.$eval('#stat-last-attempt', (el) => el.textContent), '2026-12-27 20:30:45');
  const statusLinks = await page.$$eval('#stat-status a', (els) => els.map((el) => ({ text: el.textContent, href: el.getAttribute('href') })));
  assert.deepEqual(statusLinks, [
    { text: 'ERROR 1', href: 'log.html#level=ERROR' },
    { text: 'WARN 2', href: 'log.html#level=WARN' }
  ]);
  const bodyText = await page.$eval('body', (el) => el.textContent);
  assert.ok(!bodyText.includes('生成失败'));
  assert.ok(!bodyText.includes('无法生成'));
  assert.equal(await page.$eval('#browse-btn', (el) => el.getAttribute('href')), 'bookmarks.html');

  // 输入过程不触发搜索与跳转；清空按钮；/ 聚焦；Esc 清空
  await page.type('#search-input', 'git');
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.ok(page.url().endsWith('/index.html'));
  await page.click('#clear-btn');
  assert.equal(await page.$eval('#search-input', (el) => el.value), '');
  assert.equal(await page.$eval('#search-input', (el) => document.activeElement === el), true);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  assert.equal(await page.$eval('#search-input', (el) => document.activeElement === el), true);
  await page.type('#search-input', 'abc');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#search-input', (el) => el.value), '');

  // 导航页搜索：回车进入书签浏览页，根目录 /、范围“整个”
  await page.type('#search-input', 'github');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
  assert.ok(page.url().includes('/bookmarks.html#'));
  const parsed = await page.evaluate(() => {
    const p = new URLSearchParams(location.hash.slice(1));
    return { dir: p.get('dir'), q: p.get('q'), scope: p.get('scope') };
  });
  assert.deepEqual(parsed, { dir: '/', q: 'github', scope: 'all' });
  await waitRendered(page);
  assert.equal(await page.$eval('.tree-row.is-selected .tree-name', (el) => el.textContent), '/');
  assert.equal(await page.$eval('#scope-select', (el) => el.value), 'all');
  assert.deepEqual(await titles(page), ['GitHub 开源指南', 'Sub GitHub Note']);
  assert.equal(await page.$eval('#search-input', (el) => el.value), 'github');
  assert.deepEqual(errors, []);
  await page.close();

  // FATAL（已有上次成功数据）：只显示“生成失败”，统计/时间保留上次成功值，最后尝试时间更新
  assert.ok(fs.readFileSync(path.join(fatalSite.dir, 'bookmarks.html')).equals(fatalSite.prevBookmarksHtml));
  assert.ok(fs.readFileSync(path.join(fatalSite.dir, 'data', 'bookmarks.js')).equals(fatalSite.prevBookmarksJs));
  const f = await openPage(fileUrl(fatalSite.dir, 'index.html'));
  assert.equal(await f.page.$eval('#stat-total', (el) => el.textContent), '16');
  assert.equal(await f.page.$eval('#stat-tags', (el) => el.textContent), String(sites.system.meta.tag_count));
  assert.equal(await f.page.$eval('#stat-last-success', (el) => el.textContent), '2026-12-27 20:30:45');
  assert.equal(await f.page.$eval('#stat-last-attempt', (el) => el.textContent), fatalSite.failTime);
  const fatalLinks = await f.page.$$eval('#stat-status a', (els) => els.map((el) => ({ text: el.textContent, href: el.getAttribute('href'), cls: el.className })));
  assert.equal(fatalLinks.length, 1);
  assert.equal(fatalLinks[0].text, '生成失败');
  assert.equal(fatalLinks[0].href, 'log.html#level=FATAL');
  assert.ok(fatalLinks[0].cls.includes('status-failed'));
  assert.equal(await f.page.$eval('#stat-status', (el) => el.textContent), '生成失败');
  assert.ok(!(await f.page.$eval('body', (el) => el.textContent)).includes('无法生成'));
  await Promise.all([f.page.waitForNavigation({ waitUntil: 'load' }), f.page.click('#stat-status a')]);
  assert.ok(f.page.url().includes('log.html#level=FATAL'));
  await f.page.waitForSelector('.log-entry');
  const fatalEntries = await f.page.$$eval('.log-entry', (els) => els.map((el) => ({ level: el.querySelector('.badge').textContent, text: el.textContent })));
  assert.equal(fatalEntries.length, 1);
  assert.equal(fatalEntries[0].level, 'FATAL');
  assert.ok(fatalEntries[0].text.includes('书签根目录不存在或不可读'));
  assert.equal(await f.page.$$eval('.log-group', (els) => els.length), 1);
  assert.deepEqual(f.errors, []);
  await f.page.close();

  // 首次运行即 FATAL（配置错误，无上次成功数据）
  const first = await openPage(fileUrl(firstFatalSite.dir, 'index.html'));
  assert.equal(await first.page.$eval('#stat-total', (el) => el.textContent), '0');
  assert.equal(await first.page.$eval('#stat-tags', (el) => el.textContent), '0');
  assert.equal(await first.page.$eval('#stat-last-success', (el) => el.textContent), '—');
  assert.equal(await first.page.$eval('#stat-last-attempt', (el) => el.textContent), firstFatalSite.failTime);
  assert.equal(await first.page.$eval('#stat-status', (el) => el.textContent), '生成失败');
  assert.equal(await first.page.$eval('#stat-status a', (el) => el.getAttribute('href')), 'log.html#level=FATAL');
  await first.page.goto(fileUrl(firstFatalSite.dir, 'log.html'), { waitUntil: 'load' });
  await first.page.waitForSelector('.log-entry');
  const firstLogText = await first.page.$eval('#log-content', (el) => el.textContent);
  assert.ok(firstLogText.includes('FATAL'));
  assert.ok(firstLogText.includes('配置错误'));
  assert.equal(await first.page.$$eval('.log-entry', (els) => els.length), 1);
  assert.equal(fs.existsSync(path.join(firstFatalSite.dir, 'bookmarks.html')), false);
  assert.deepEqual(first.errors, []);
  await first.page.close();
});

e2eTest('书签浏览页：目录树、自然排序、直属展示、空目录、hash 恢复、无返回上一级（PAGE-02/07/08、SRCH-10、BUILD-04、UX-05）', async () => {
  const { page, errors } = await openPage(fileUrl(sites.system.dir, 'bookmarks.html'));
  await waitRendered(page);
  assert.equal(await page.$eval('.folder-title', (el) => el.textContent), '/');
  assert.equal(await page.$eval('.tree-row.is-selected .tree-name', (el) => el.textContent), '/');
  assert.equal(await page.$eval('#scope-select', (el) => el.value), 'current');
  assert.deepEqual(await page.$$eval('.folder-card .folder-name', (els) => els.map((el) => el.textContent)), ['Alpha 2', 'Alpha 10', 'Beta', 'Empty Folder', 'Kid', 'Parent']);
  assert.deepEqual(await titles(page, '.bookmarks-list .bookmark-title'), ['Root Bookmark']);
  const treeLabels = await page.$$eval('.tree-row', (rows) => rows.map((row) => [row.querySelector('.tree-name').textContent, row.querySelector('.tree-count').textContent]));
  assert.deepEqual(treeLabels, [['/', '1'], ['Alpha 2', '8'], ['Alpha 10', '1'], ['Beta', '2'], ['Empty Folder', '0'], ['Kid', '1'], ['Parent', '1']]);
  assert.ok(!treeLabels.some((pair) => pair[0] === 'NoBm'));
  assert.ok(!(await page.$eval('#tree', (el) => el.textContent)).includes('Sub'));

  // 展开/折叠
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.tree-row')].find((r) => r.querySelector('.tree-name').textContent === 'Alpha 2');
    row.querySelector('.tree-caret').click();
  });
  await page.waitForFunction(() => [...document.querySelectorAll('.tree-name')].some((el) => el.textContent === 'Sub'));
  const subRow = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.tree-row')].find((r) => r.querySelector('.tree-name').textContent === 'Sub');
    return [row.querySelector('.tree-name').textContent, row.querySelector('.tree-count').textContent];
  });
  assert.deepEqual(subRow, ['Sub', '1']);

  // 进入 Alpha 2：仅直属子文件夹与直属书签，子文件夹在前，书签保持书写顺序
  await page.evaluate(() => {
    [...document.querySelectorAll('.folder-card')].find((a) => a.textContent.includes('Alpha 2')).click();
  });
  await waitRendered(page);
  assert.equal(await page.$eval('.folder-title', (el) => el.textContent), 'Alpha 2');
  assert.ok(await page.evaluate(() => location.hash.includes('dir=%2FAlpha%202')));
  assert.equal(await page.$eval('.tree-row.is-selected .tree-name', (el) => el.textContent), 'Alpha 2');
  const order = await page.evaluate(() => {
    const folders = document.querySelector('.folders-section');
    const bookmarks = document.querySelector('.bookmarks-list');
    return {
      hasFolders: !!folders,
      hasBookmarks: !!bookmarks,
      foldersBefore: !!(folders && bookmarks && (folders.compareDocumentPosition(bookmarks) & Node.DOCUMENT_POSITION_FOLLOWING))
    };
  });
  assert.deepEqual(order, { hasFolders: true, hasBookmarks: true, foldersBefore: true });
  assert.deepEqual(await page.$$eval('.folder-card .folder-name', (els) => els.map((el) => el.textContent)), ['Sub']);
  const alphaTitles = await titles(page, '.bookmarks-list .bookmark-title');
  assert.deepEqual(alphaTitles, ['GitHub 开源指南', 'Git 教程', '阿里云', '中文网', 'Example Site', '价格 $git 说明', '普通条目', 'Open Source Tools']);
  assert.ok(!alphaTitles.includes('Sub GitHub Note'));
  assert.ok(!/https?:\/\//.test(await page.$eval('.bookmarks-list', (el) => el.textContent)));
  const items = await page.$$eval('.bookmarks-list .bookmark', (els) => els.map((el) => {
    const title = el.querySelector('.bookmark-title');
    const icon = el.querySelector('.bookmark-icon');
    return {
      title: title.textContent,
      href: title.getAttribute('href'),
      target: title.getAttribute('target'),
      rel: title.getAttribute('rel'),
      icon: icon.getAttribute('src'),
      hasDesc: !!el.querySelector('.bookmark-desc'),
      hasTags: !!el.querySelector('.bookmark-tags'),
      tags: [...el.querySelectorAll('.tag')].map((t) => t.textContent)
    };
  }));
  assert.equal(items[0].href, 'https://www.github.com/alpha/git');
  assert.equal(items[0].target, '_blank');
  assert.ok(items[0].rel.includes('noopener') && items[0].rel.includes('noreferrer'));
  assert.ok(items[0].icon.startsWith('data:image/png;base64,'));
  assert.equal(items[1].icon, 'assets/img/defaultfavicon.png');
  assert.deepEqual(items[0].tags, ['#开源', '#工具']);
  assert.ok(items.every((item) => item.hasDesc && item.hasTags));

  assert.deepEqual(errors, []);
  // 图标加载失败 → 默认图标（该主动请求必然产生一次 ERR_FILE_NOT_FOUND 控制台噪声）
  await page.evaluate(() => {
    document.querySelector('.bookmark-icon').src = 'assets/img/not-exist.png';
  });
  await page.waitForFunction(() => document.querySelector('.bookmark-icon').getAttribute('src') === 'assets/img/defaultfavicon.png');
  const iconErrors = errors.splice(0);
  assert.ok(iconErrors.every((text) => text.includes('ERR_FILE_NOT_FOUND')));

  // 树计数只统计直属书签
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.tree-row')].find((r) => r.querySelector('.tree-name').textContent === 'Alpha 2').querySelector('.tree-count').textContent), '8');

  // 无 tag / 无描述条目不渲染对应行（无占位）
  await gotoBookmark(page, '#dir=%2FBeta&scope=current');
  const beta = await page.$$eval('.bookmarks-list .bookmark', (els) => els.map((el) => ({
    title: el.querySelector('.bookmark-title').textContent,
    hasDesc: !!el.querySelector('.bookmark-desc'),
    hasTags: !!el.querySelector('.bookmark-tags')
  })));
  assert.deepEqual(beta, [
    { title: 'Beta Git', hasDesc: true, hasTags: true },
    { title: 'No Desc Entry', hasDesc: false, hasTags: false }
  ]);

  // 空目录提示
  await gotoBookmark(page, '#dir=%2FEmpty%20Folder&scope=current');
  assert.equal(await page.$eval('.folder-title', (el) => el.textContent), 'Empty Folder');
  assert.ok(await page.$('.empty-state'));
  assert.equal(await page.$$eval('.bookmark', (els) => els.length), 0);

  // 直接 URL（嵌套目录）恢复状态，树自动展开祖先
  await page.goto(fileUrl(sites.system.dir, 'bookmarks.html', '#dir=%2FParent%2FChild&scope=current'), { waitUntil: 'load' });
  await waitRendered(page);
  assert.equal(await page.$eval('.folder-title', (el) => el.textContent), 'Child');
  assert.equal(await page.$eval('.tree-row.is-selected .tree-name', (el) => el.textContent), 'Child');
  const visibleNames = await page.$$eval('.tree-name', (els) => els.map((el) => el.textContent));
  assert.ok(visibleNames.includes('Parent') && visibleNames.includes('Child'));
  assert.deepEqual(await titles(page, '.bookmarks-list .bookmark-title'), ['Child Book']);
  const bodyText = await page.$eval('body', (el) => el.textContent);
  assert.ok(!bodyText.includes('返回上一级'));
  assert.ok(!bodyText.includes('上一级'));
  assert.deepEqual(errors, []);
  await page.close();

  // 配置默认搜索范围生效
  const light = await openPage(fileUrl(sites.light.dir, 'bookmarks.html'));
  await waitRendered(light.page);
  assert.equal(await light.page.$eval('#scope-select', (el) => el.value), 'all');
  const options = await light.page.$$eval('#scope-select option', (els) => els.map((el) => ({ value: el.value, text: el.textContent })));
  assert.deepEqual(options, [
    { value: 'current', text: '当前文件夹（含子文件夹）' },
    { value: 'all', text: '整个' },
    { value: 'current_only', text: '不含子文件夹' }
  ]);
  await light.page.close();
});

e2eTest('搜索：字段限定、URL 归一化、#精确标签、AND、$ 字面量、描述不参与、高亮、分页与 URL 恢复（SRCH-01~06/09~13、PAGE-03）', async () => {
  const { page, errors } = await openPage(fileUrl(sites.system.dir, 'bookmarks.html'));
  await waitRendered(page);
  // 输入过程不自动搜索
  await page.type('#search-input', 'git');
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.ok(await page.$('.folders-section'));
  assert.equal(await page.$('.search-results'), null);
  assert.ok(!(await page.evaluate(() => location.hash)).includes('q='));

  // 回车触发搜索；page_size=3 分页
  await page.keyboard.press('Enter');
  await waitRendered(page);
  const collator = new Intl.Collator('zh-CN', { sensitivity: 'base' });
  const topThree = ['GitHub 开源指南', 'Git 教程', 'Sub GitHub Note'].sort((a, b) => collator.compare(a, b));
  assert.deepEqual(await titles(page), topThree);
  assert.equal(await page.$$eval('.search-results .bookmark', (els) => els.length), 3);
  assert.deepEqual(await page.$$eval('.pagination .page-current', (els) => els.map((el) => el.textContent)), ['1']);
  const pagination = await page.$$eval('.pagination a, .pagination .page-disabled', (els) => els.map((el) => ({ text: el.textContent, href: el.getAttribute('href'), disabled: el.classList.contains('page-disabled') })));
  assert.equal(pagination[0].text, '上一页');
  assert.equal(pagination[0].disabled, true);
  const next = pagination.find((item) => item.text === '下一页');
  assert.ok(next && next.href.includes('page=2'));

  // 高亮：title 与 desc 的匹配片段
  const firstMarks = await page.$$eval('.search-results .bookmark', (els) => {
    const el = els.find((item) => item.querySelector('.bookmark-title').textContent === 'GitHub 开源指南');
    return {
      titleMarks: [...el.querySelectorAll('.bookmark-title mark')].map((m) => m.textContent.toLowerCase()),
      descMarks: [...el.querySelectorAll('.bookmark-desc mark')].map((m) => m.textContent.toLowerCase()),
      titleAll: !!el.querySelector('.bookmark-title mark.hl-all')
    };
  });
  assert.ok(firstMarks.titleMarks.length > 0 && firstMarks.titleMarks.every((t) => t === 'git'));
  assert.ok(firstMarks.descMarks.length > 0 && firstMarks.descMarks.every((t) => t === 'git'));
  assert.equal(firstMarks.titleAll, false);

  // 下一页
  await page.evaluate(() => {
    [...document.querySelectorAll('.pagination a')].find((a) => a.textContent === '下一页').click();
  });
  await waitRendered(page);
  assert.ok(await page.evaluate(() => location.hash.includes('page=2')));
  assert.deepEqual(await titles(page), ['价格 $git 说明', 'Beta Git', 'Example Site']);
  assert.deepEqual(await page.$$eval('.pagination .page-current', (els) => els.map((el) => el.textContent)), ['2']);
  const urlOnlyHighlight = await page.$$eval('.search-results .bookmark', (els) => els.map((el) => {
    const markAll = el.querySelector('.bookmark-title mark.hl-all');
    return { title: el.querySelector('.bookmark-title').textContent, whole: !!markAll, markText: markAll ? markAll.textContent : null };
  }));
  assert.equal(urlOnlyHighlight.find((item) => item.title === 'Example Site').whole, true);
  assert.equal(urlOnlyHighlight.find((item) => item.title === 'Example Site').markText, 'Example Site');
  assert.equal(urlOnlyHighlight.find((item) => item.title === 'Beta Git').whole, false);
  // 刷新恢复 page=2 状态
  await page.reload({ waitUntil: 'load' });
  await waitRendered(page);
  assert.deepEqual(await titles(page), ['价格 $git 说明', 'Beta Git', 'Example Site']);

  // 回到第 1 页，点击标签触发精确标签搜索
  await page.evaluate(() => {
    [...document.querySelectorAll('.pagination a')].find((a) => a.textContent === '上一页' || a.textContent === '1').click();
  });
  await waitRendered(page);
  assert.equal((await titles(page)).length, 3);
  const clicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.search-results .tag')].find((b) => b.textContent === '#开源');
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(clicked, true);
  await waitRendered(page);
  assert.equal(await page.$eval('#search-input', (el) => el.value), '#开源');
  assert.deepEqual(new Set(await titles(page)), new Set(['GitHub 开源指南', 'Open Source Tools']));
  assert.equal(await page.$('.pagination'), null);

  const cases = [
    ['title:GitHub', ['GitHub 开源指南', 'Sub GitHub Note']],
    ['tag:开源', ['GitHub 开源指南', 'Git 教程', 'Open Source Tools']],
    ['#开源', ['GitHub 开源指南', 'Open Source Tools']],
    ['url:github', ['GitHub 开源指南', 'Sub GitHub Note']],
    ['url:git-scm.com', ['Git 教程']],
    ['url:https://www.github.com', ['GitHub 开源指南']],
    ['tag:开源 github', ['GitHub 开源指南']],
    ['$git', ['价格 $git 说明']]
  ];
  for (const [query, expected] of cases) {
    await submitSearch(page, query);
    assert.deepEqual(new Set(await titles(page)), new Set(expected), `查询「${query}」`);
    if (query === 'tag:开源') {
      const tagMarks = await page.$$eval('.search-results .tag mark', (els) => els.map((el) => el.textContent));
      assert.ok(tagMarks.includes('开源'), 'tag 命中片段应高亮');
    }
  }

  // 仅 URL 命中时高亮整个 TITLE
  await submitSearch(page, 'github.com');
  assert.deepEqual(await titles(page), ['GitHub 开源指南']);
  const wholeMark = await page.$eval('.search-results .bookmark-title', (el) => {
    const mark = el.querySelector('mark.hl-all');
    return mark ? { text: mark.textContent, all: el.textContent } : null;
  });
  assert.deepEqual(wholeMark, { text: 'GitHub 开源指南', all: 'GitHub 开源指南' });

  // 描述不参与搜索
  await submitSearch(page, '独特词');
  assert.equal(await page.$$eval('.search-results .bookmark', (els) => els.length), 0);
  assert.ok(await page.$('.empty-state'));
  await submitSearch(page, 'tag:开源 git');
  assert.deepEqual(new Set(await titles(page)), new Set(['GitHub 开源指南', 'Git 教程']));
  await submitSearch(page, '开源 github');
  assert.deepEqual(await titles(page), ['GitHub 开源指南']);

  // 清空按钮：重置输入与结果并回到目录视图
  await page.click('#clear-btn');
  await waitRendered(page);
  assert.equal(await page.$eval('#search-input', (el) => el.value), '');
  assert.ok(await page.$('.folders-section'));
  assert.ok(!(await page.evaluate(() => location.hash)).includes('q='));

  // 空查询搜索：空状态，不显示全部条目
  await page.focus('#search-input');
  await page.keyboard.press('Enter');
  await waitRendered(page);
  assert.ok(await page.evaluate(() => location.hash.includes('q=')));
  assert.ok(await page.$('.empty-state'));
  assert.equal(await page.$$eval('.bookmark', (els) => els.length), 0);

  // Esc：清空输入并退出搜索
  await page.keyboard.press('Escape');
  await waitRendered(page);
  assert.equal(await page.$eval('#search-input', (el) => el.value), '');
  assert.ok(!(await page.evaluate(() => location.hash)).includes('q='));
  assert.ok(await page.$('.folders-section'));
  assert.deepEqual(errors, []);
  await page.close();
});

e2eTest('搜索范围：current 含子文件夹、current_only 仅当前、all 全库，切换后 hash 变化并重新搜索（SRCH-07、BUILD-04）', async () => {
  const { page, errors } = await openPage(fileUrl(sites.system.dir, 'bookmarks.html', '#dir=%2FAlpha%202&scope=current'));
  await waitRendered(page);
  assert.equal(await page.$eval('#scope-select', (el) => el.value), 'current');
  await submitSearch(page, 'git');
  assert.ok(await page.$('.pagination'));
  assert.equal(await page.$$eval('.search-results .bookmark', (els) => els.length), 3);
  assert.ok((await titles(page)).includes('Sub GitHub Note'));
  await page.evaluate(() => {
    [...document.querySelectorAll('.pagination a')].find((a) => a.textContent === '下一页').click();
  });
  await waitRendered(page);
  assert.deepEqual(await titles(page), ['价格 $git 说明', 'Example Site']);

  // 切换 current_only：hash 变化、页码重置、仅当前目录直属（4 条，仍分页）
  await selectScope(page, 'current_only');
  assert.ok(await page.evaluate(() => location.hash.includes('scope=current_only')));
  assert.ok(!(await page.evaluate(() => location.hash)).includes('page='));
  assert.equal(await page.$eval('#scope-select', (el) => el.value), 'current_only');
  assert.deepEqual(new Set(await titles(page)), new Set(['GitHub 开源指南', 'Git 教程', '价格 $git 说明']));
  assert.ok(!(await titles(page)).includes('Sub GitHub Note'));
  assert.ok(await page.$('.pagination'));
  await page.evaluate(() => {
    [...document.querySelectorAll('.pagination a')].find((a) => a.textContent === '下一页').click();
  });
  await waitRendered(page);
  assert.deepEqual(await titles(page), ['Example Site']);

  // 切换 all：包含其他文件夹（Beta Git）结果
  await selectScope(page, 'all');
  assert.ok(await page.evaluate(() => location.hash.includes('scope=all')));
  assert.equal(await page.$eval('#scope-select', (el) => el.value), 'all');
  assert.equal(await page.$$eval('.search-results .bookmark', (els) => els.length), 3);
  assert.ok(await page.$('.pagination'));
  await page.evaluate(() => {
    [...document.querySelectorAll('.pagination a')].find((a) => a.textContent === '下一页').click();
  });
  await waitRendered(page);
  assert.deepEqual(await titles(page), ['价格 $git 说明', 'Beta Git', 'Example Site']);
  assert.deepEqual(errors, []);
  await page.close();
});

e2eTest('主题、减少动效、移动端抽屉与返回顶部（UX-01/02/04/06）', async () => {
  // light / dark 固定主题
  const light = await openPage(fileUrl(sites.light.dir, 'index.html'));
  assert.equal(await light.page.$eval('html', (el) => el.getAttribute('data-theme')), 'light');
  const lightBg = await light.page.$eval('body', (el) => getComputedStyle(el).backgroundColor);
  await light.page.close();
  const dark = await openPage(fileUrl(sites.dark.dir, 'bookmarks.html'));
  await waitRendered(dark.page);
  assert.equal(await dark.page.$eval('html', (el) => el.getAttribute('data-theme')), 'dark');
  const darkBg = await dark.page.$eval('body', (el) => getComputedStyle(el).backgroundColor);
  assert.notEqual(lightBg, darkBg);
  await dark.page.screenshot({ path: path.join(ARTIFACTS, 'e2e-bookmarks-dark.png') });
  await dark.page.close();

  // system 跟随系统并监听变化
  const sys = await openPage(fileUrl(sites.system.dir, 'index.html'), { media: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  assert.equal(await sys.page.$eval('html', (el) => el.getAttribute('data-theme')), 'dark');
  await sys.page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await sys.page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  await new Promise((resolve) => setTimeout(resolve, 300)); // 等待主题过渡结束再截图
  await sys.page.screenshot({ path: path.join(ARTIFACTS, 'e2e-index-light.png') });
  await sys.page.close();

  // 减少动效（UX-04）
  const rm = await openPage(fileUrl(sites.system.dir, 'bookmarks.html'), { media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await waitRendered(rm.page);
  const reduceState = await rm.page.evaluate(() => ({
    matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    button: getComputedStyle(document.querySelector('.btn')).transitionDuration,
    sidebar: getComputedStyle(document.querySelector('.sidebar')).transitionDuration,
    body: getComputedStyle(document.body).transitionDuration
  }));
  assert.equal(reduceState.matches, true);
  for (const value of [reduceState.button, reduceState.sidebar, reduceState.body]) {
    assert.ok(parseFloat(value) <= 0.001, `应禁用/弱化过渡：${value}`);
  }
  await rm.page.close();

  // 移动端抽屉与无横向溢出（UX-02）
  const mobile = await openPage(fileUrl(sites.system.dir, 'bookmarks.html'), { width: 390, height: 844 });
  await waitRendered(mobile.page);
  const overflow = await mobile.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert.ok(overflow.sw <= overflow.iw, `移动端横向溢出 ${overflow.sw} > ${overflow.iw}`);
  assert.equal(await mobile.page.$eval('#tree-toggle', (el) => getComputedStyle(el).display !== 'none'), true);
  assert.equal(await mobile.page.$eval('#sidebar', (el) => getComputedStyle(el).visibility), 'hidden');
  await mobile.page.click('#tree-toggle');
  await mobile.page.waitForFunction(() => document.body.classList.contains('sidebar-open'));
  assert.equal(await mobile.page.$eval('#sidebar', (el) => getComputedStyle(el).visibility), 'visible');
  assert.equal(await mobile.page.$eval('#sidebar-overlay', (el) => el.hidden), false);
  await new Promise((resolve) => setTimeout(resolve, 300)); // 等待抽屉滑入动画结束再截图
  await mobile.page.screenshot({ path: path.join(ARTIFACTS, 'e2e-bookmarks-mobile-drawer.png') });
  await mobile.page.evaluate(() => {
    [...document.querySelectorAll('a.tree-label')].find((a) => a.textContent.includes('Alpha 10')).click();
  });
  await waitRendered(mobile.page);
  await mobile.page.waitForFunction(() => !document.body.classList.contains('sidebar-open'));
  assert.equal(await mobile.page.$eval('.folder-title', (el) => el.textContent), 'Alpha 10');
  assert.equal(await mobile.page.$eval('#sidebar-overlay', (el) => el.hidden), true);
  await mobile.page.click('#tree-toggle');
  await mobile.page.waitForFunction(() => document.body.classList.contains('sidebar-open'));
  await mobile.page.mouse.click(380, 400); // 点击抽屉右侧露出的遮罩区域（遮罩中心被抽屉覆盖）
  await mobile.page.waitForFunction(() => !document.body.classList.contains('sidebar-open'));
  assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await mobile.page.close();

  // 返回顶部（UX-06）
  const top = await openPage(fileUrl(sites.system.dir, 'bookmarks.html', '#dir=%2FAlpha%202&scope=current'), { width: 1000, height: 360 });
  await waitRendered(top.page);
  assert.equal(await top.page.$eval('#back-to-top', (el) => el.hidden), true);
  assert.equal(await top.page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 100), true);
  await top.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await top.page.waitForFunction(() => !document.getElementById('back-to-top').hidden);
  await top.page.click('#back-to-top');
  await top.page.waitForFunction(() => window.scrollY < 2, { timeout: 4000 });
  await top.page.waitForFunction(() => document.getElementById('back-to-top').hidden);
  await top.page.close();
});

e2eTest('日志页：六项字段、按级别/文件分组、级别筛选与导航页链接定位（META-11、PAGE-05）', async () => {
  const { page, errors } = await openPage(fileUrl(sites.system.dir, 'log.html'));
  await page.waitForSelector('.log-entry');
  const expectedTotal = sites.system.meta.info_count + sites.system.meta.warn_count + sites.system.meta.error_count;
  assert.equal(await page.$$eval('.log-entry', (els) => els.length), expectedTotal);
  const groups = await page.$$eval('.log-group-title', (els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(groups.length, 3);
  assert.ok(groups[0].includes('ERROR') && groups[0].includes('1 条'));
  assert.ok(groups[1].includes('WARN') && groups[1].includes('2 条'));
  assert.ok(groups[2].includes('INFO') && groups[2].includes('9 条'));
  const firstEntry = await page.$eval('.log-entry', (el) => ({
    badge: el.querySelector('.badge').textContent,
    message: el.querySelector('.log-message').textContent,
    labels: [...el.querySelectorAll('.log-meta dt')].map((dt) => dt.textContent),
    values: [...el.querySelectorAll('.log-meta dd')].map((dd) => dd.textContent)
  }));
  assert.equal(firstEntry.badge, 'ERROR');
  assert.match(firstEntry.message, /缺少 BM\.md/);
  assert.deepEqual(firstEntry.labels, ['级别', '来源文件', '条目', '行号', '时间']);
  assert.deepEqual(firstEntry.values.slice(0, 5), ['ERROR', 'NoBm/BM.md', '—', '—', '2026-12-27 20:30:45']);

  // 按文件分组
  await page.click('#group-switch button[data-group="file"]');
  await page.waitForFunction(() => document.querySelectorAll('.log-group-title .group-name').length > 0);
  assert.ok(decodeURIComponent(await page.evaluate(() => location.hash)).includes('group=file'));
  const fileGroups = await page.$$eval('.log-group-title .group-name', (els) => els.map((el) => el.textContent));
  assert.deepEqual(new Set(fileGroups), new Set([
    'BM.md', 'NoBm/BM.md', 'Alpha 2/BM.md', 'Alpha 2/Sub/BM.md', 'Alpha 10/BM.md', 'Beta/BM.md',
    'Empty Folder/BM.md', 'Parent/BM.md', 'Parent/Child/BM.md', 'NoBm/Kid/BM.md'
  ]));
  const betaGroup = await page.$$eval('.log-group', (groupEls) => {
    const group = groupEls.find((el) => el.getAttribute('data-group') === 'Beta/BM.md');
    return [...group.querySelectorAll('.log-entry')].map((el) => ({
      badge: el.querySelector('.badge').textContent,
      item: el.querySelectorAll('.log-meta dd')[2].textContent,
      message: el.querySelector('.log-message').textContent
    }));
  });
  assert.equal(betaGroup.length, 3);
  assert.ok(betaGroup.some((entry) => entry.badge === 'WARN' && entry.item === 'No Desc Entry' && entry.message === '缺少 tag'));
  assert.ok(betaGroup.some((entry) => entry.badge === 'WARN' && entry.item === 'No Desc Entry' && entry.message === '缺少描述'));

  // 按级别筛选 ERROR
  await page.click('#level-filter button[data-level="ERROR"]');
  await page.waitForFunction(() => document.querySelectorAll('.log-entry').length === 1);
  assert.ok(decodeURIComponent(await page.evaluate(() => location.hash)).includes('level=ERROR'));
  assert.equal(await page.$$eval('.log-entry .badge', (els) => els.map((el) => el.textContent).join(',')), 'ERROR');
  assert.equal(await page.$eval('#level-filter button[data-level="ERROR"]', (el) => el.classList.contains('is-active')), true);

  // 直接打开 #level=WARN
  await page.goto(fileUrl(sites.system.dir, 'log.html', '#level=WARN'), { waitUntil: 'load' });
  await page.waitForSelector('.log-entry');
  assert.equal(await page.$$eval('.log-entry', (els) => els.length), 2);
  assert.ok((await page.$$eval('.log-entry .badge', (els) => els.map((el) => el.textContent))).every((level) => level === 'WARN'));
  assert.equal(await page.$eval('#level-filter button[data-level="WARN"]', (el) => el.classList.contains('is-active')), true);

  // 导航页 ERROR 链接定位
  await page.goto(fileUrl(sites.system.dir, 'index.html'), { waitUntil: 'load' });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('.status-error')]);
  await page.waitForSelector('.log-entry');
  assert.ok(page.url().endsWith('log.html#level=ERROR'));
  assert.equal(await page.$$eval('.log-entry', (els) => els.length), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

e2eTest('离线与本地访问：无外部资源、file:// 全功能、HTTP 子路径部署等效、点击标题新标签页打开（BUILD-02/05/07/09）', async () => {
  // 静态模板与资源不存在外部引用或根绝对路径引用
  const staticFiles = [];
  const collect = (dir, prefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) collect(path.join(dir, entry.name), rel);
      else if (/\.(html|css|js)$/.test(entry.name) && !rel.startsWith('data/')) staticFiles.push(rel);
    }
  };
  collect(sites.system.dir);
  assert.ok(staticFiles.length >= 12);
  for (const rel of staticFiles) {
    const text = fs.readFileSync(path.join(sites.system.dir, ...rel.split('/')), 'utf8');
    if (rel.endsWith('.html')) {
      assert.ok(!/<(?:script|link|img)[^>]+(?:src|href)=["']https?:\/\//i.test(text), `${rel} 含外部资源引用`);
      assert.ok(!/(?:src|href)=["']\/\//.test(text), `${rel} 含协议相对引用`);
      assert.ok(!/(?:src|href)=["']\//.test(text), `${rel} 含根绝对路径引用`);
    }
    if (rel.endsWith('.css')) {
      assert.ok(!/url\(\s*["']?https?:\/\//i.test(text), `${rel} 含外链资源`);
      assert.ok(!/@import/i.test(text), `${rel} 含 @import`);
    }
  }

  // file:// 全流程：所有请求均为本地
  const { page, errors } = await openPage(fileUrl(sites.system.dir, 'index.html'));
  const requests = [];
  page.on('request', (req) => requests.push(req.url()));
  await page.type('#search-input', 'github');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
  await waitRendered(page);
  assert.deepEqual(new Set(await titles(page)), new Set(['GitHub 开源指南', 'Sub GitHub Note']));
  await page.click('#clear-btn');
  await waitRendered(page);
  await page.evaluate(() => {
    [...document.querySelectorAll('.folder-card')].find((a) => a.textContent.includes('Alpha 2')).click();
  });
  await waitRendered(page);
  assert.equal(await page.$eval('.folder-title', (el) => el.textContent), 'Alpha 2');
  await page.goto(fileUrl(sites.system.dir, 'log.html'), { waitUntil: 'load' });
  await page.waitForSelector('.log-entry');
  for (const url of requests) {
    assert.ok(url.startsWith('file://') || url.startsWith('data:') || url.startsWith('blob:'), `出现非本地请求：${url}`);
  }
  assert.ok(requests.length > 5);
  assert.deepEqual(errors, []);
  await page.close();

  // HTTP 子路径（模拟 https://<user>.github.io/<repo>/）
  const h = await browser.newPage();
  await h.setViewport({ width: 1280, height: 860 });
  const httpRequests = [];
  const httpErrors = [];
  h.on('request', (req) => httpRequests.push(req.url()));
  h.on('pageerror', (err) => httpErrors.push(String(err)));
  h.on('console', (msg) => {
    if (msg.type() === 'error') httpErrors.push(msg.text());
  });
  await h.goto(httpBase + 'index.html', { waitUntil: 'load' });
  assert.equal(await h.$eval('#stat-total', (el) => el.textContent), '16');
  await h.type('#search-input', 'github');
  await Promise.all([h.waitForNavigation({ waitUntil: 'load' }), h.keyboard.press('Enter')]);
  await waitRendered(h);
  assert.ok(h.url().startsWith(httpBase + 'bookmarks.html#'));
  assert.deepEqual(new Set(await titles(h)), new Set(['GitHub 开源指南', 'Sub GitHub Note']));
  await h.click('#clear-btn');
  await waitRendered(h);
  await h.evaluate(() => {
    [...document.querySelectorAll('.folder-card')].find((a) => a.textContent.includes('Parent')).click();
  });
  await waitRendered(h);
  assert.equal(await h.$eval('.folder-title', (el) => el.textContent), 'Parent');

  // 点击 TITLE 在新标签页打开
  const titleInfo = await h.$eval('.bookmark-title', (el) => ({ href: el.href, target: el.target, rel: el.rel }));
  assert.equal(titleInfo.href, 'https://parent.example/');
  assert.equal(titleInfo.target, '_blank');
  assert.ok(titleInfo.rel.includes('noopener') && titleInfo.rel.includes('noreferrer'));
  // 点击前把目标改到本机测试页，避免测试访问外网；验证 target=_blank 真实打开新标签页
  const okUrl = httpBase + 'ok.html';
  await h.$eval('.bookmark-title', (el, url) => {
    el.href = url;
  }, okUrl);
  const targetPromise = browser.waitForTarget((target) => target.type() === 'page' && target.url() === okUrl, { timeout: 6000 });
  await h.click('.bookmark-title');
  const newTarget = await targetPromise;
  const opened = await newTarget.page();
  await opened.waitForSelector('h1');
  assert.equal(await opened.$eval('h1', (el) => el.textContent), 'OK');
  assert.equal(opened.url(), okUrl);
  await opened.close();
  await h.bringToFront();

  await h.goto(httpBase + 'log.html', { waitUntil: 'load' });
  await h.waitForSelector('.log-entry');
  assert.ok(httpRequests.length > 5);
  for (const url of httpRequests) {
    assert.ok(url.startsWith(httpBase) || url.startsWith('data:') || url.startsWith('blob:'), `子路径外请求：${url}`);
  }
  assert.deepEqual(httpErrors, []);
  await h.close();
});
