'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { loadConfig, ConfigError } = require('./config');
const { Logger, formatTime } = require('./logger');
const { scanBookmarks } = require('./scanner');
const { parseMarkdown } = require('./parser');
const { buildSuccess, writeFailureReport } = require('./builder');

const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..');
const pkg = require('../../package.json');

const USAGE = [
  '用法：',
  '  bm generate [--config <配置文件路径>]',
  '  node src/generator/index.js [generate] [--config <配置文件路径>]',
  '',
  '选项：',
  '  --config <路径>   指定单个 YAML 配置文件（默认 config/config.yaml）',
  '  -h, --help        显示帮助',
  '  -v, --version     显示版本'
].join('\n');

function printRecord(record, io) {
  const location = record.line > 0 ? `${record.file}:${record.line}` : record.file;
  const item = record.item ? ` [${record.item}]` : '';
  const text = `${record.time} [${record.level}] ${location}${item} ${record.message}`;
  if (record.level === 'INFO') io.out.write(`${text}\n`);
  else io.err.write(`${text}\n`);
}

/**
 * 解析命令行参数（MNT-01）：
 * - 规范用法：`bm generate [--config <路径>]`
 * - 兼容旧用法：`node src/generator/index.js [--config <路径>]`（省略 generate 子命令）
 * - 支持 `--help`/`-h`/`help` 与 `--version`/`-v`。
 */
function parseCliArgs(argv) {
  let action = 'generate';
  let actionSet = false;
  let configPath;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h' || arg === 'help') {
      return { action: 'help' };
    }
    if (arg === '--version' || arg === '-v') {
      return { action: 'version' };
    }
    if (arg === 'generate') {
      if (actionSet) throw new Error('重复的子命令：generate');
      action = 'generate';
      actionSet = true;
      continue;
    }
    if (arg === '--config') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--config 需要一个配置文件路径');
      configPath = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--config=')) {
      const value = arg.slice('--config='.length);
      if (!value) throw new Error('--config 需要一个配置文件路径');
      configPath = value;
      continue;
    }
    throw new Error(`未知参数：${arg}`);
  }
  return { action, configPath };
}

/** 向后兼容的配置参数读取接口（仅用于 generate 场景）。 */
function readArgumentConfig(argv) {
  const parsed = parseCliArgs(argv);
  if (parsed.action !== 'generate') {
    throw new Error(`不支持的参数组合：${argv.join(' ')}`);
  }
  return { configPath: parsed.configPath };
}

/**
 * 执行一次完整生成（供 CLI 与测试调用）。
 *
 * @param {{ repoRoot?: string, configPath?: string, cwd?: string, webDir?: string, now?: number|Function, io?: { out: NodeJS.WritableStream, err: NodeJS.WritableStream } }} options
 * @returns {{ exitCode: number, status: 'success'|'failed', meta: object|null, error?: string, folders?: object, counts?: object }}
 */
function runGenerate(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const webDir = options.webDir ? path.resolve(options.webDir) : path.join(repoRoot, 'src', 'web');
  const nowValue = options.now;
  const nowMs = typeof nowValue === 'function' ? nowValue() : (typeof nowValue === 'number' ? nowValue : Date.now());
  const nowStr = formatTime(nowMs);
  const io = options.io || null;
  const logger = new Logger({ now: () => nowMs, onRecord: io ? (record) => printRecord(record, io) : null });

  // 配置读取失败时无法得知 output_dir，失败报告固定写入 <repoRoot>/dist（阶段 0 假设 A-04）。
  let outputDir = path.join(repoRoot, 'dist');

  try {
    const loaded = loadConfig({ repoRoot, configPath: options.configPath, cwd: options.cwd });
    const config = loaded.config;
    outputDir = path.isAbsolute(config.output_dir) ? path.normalize(config.output_dir) : path.resolve(repoRoot, config.output_dir);
    const inputDir = path.isAbsolute(config.input_dir) ? path.normalize(config.input_dir) : path.resolve(repoRoot, config.input_dir);

    const scanTree = scanBookmarks(inputDir);

    const folders = {};
    const seen = { titles: new Set(), urls: new Set() };
    const allTags = new Set();
    let totalBookmarks = 0;
    let nextBookmarkId = 1;

    function loadBm(node, folder, relBm) {
      let content;
      try {
        content = fs.readFileSync(node.bmPath, 'utf8');
      } catch (err) {
        const wrapped = new Error(`无法读取书签文件 ${relBm}：${err.message}`);
        wrapped.file = relBm;
        throw wrapped;
      }
      const parsed = parseMarkdown(content, { filePath: relBm, tagPrefix: config.tag_prefix, logger, seen });
      for (const item of parsed) {
        const bookmark = {
          id: `b${nextBookmarkId}`,
          title: item.title,
          url: item.url,
          tags: item.tags,
          desc: item.desc,
          icon: item.icon
        };
        nextBookmarkId += 1;
        folder.bookmarks.push(bookmark);
        totalBookmarks += 1;
        for (const tag of item.tags) allTags.add(tag);
      }
      logger.info(relBm, '', `目录 ${folder.name} 有 ${folder.bookmarks.length} 个书签`, 0);
    }

    // 根目录始终作为目录树容器保留，显示名固定为 "/"（SRC-02）。
    const rootFolder = { id: '/', name: '/', parent_id: null, children: [], bookmarks: [] };
    folders['/'] = rootFolder;

    if (scanTree.hasBm) {
      loadBm(scanTree, rootFolder, 'BM.md');
    } else if (scanTree.children.length > 0) {
      logger.error('BM.md', '', '根目录缺少 BM.md，已跳过根目录自身', 0);
    }

    function visit(node, parentFolder) {
      const relBm = `${node.relPath}/BM.md`;
      if (node.hasBm) {
        const folder = { id: `/${node.relPath}`, name: node.name, parent_id: parentFolder.id, children: [], bookmarks: [] };
        folders[folder.id] = folder;
        parentFolder.children.push(folder.id);
        loadBm(node, folder, relBm);
        for (const child of node.children) visit(child, folder);
        return;
      }
      if (node.children.length > 0) {
        logger.error(relBm, '', `文件夹「${node.name}」缺少 BM.md，已跳过该文件夹自身`, 0);
        // 跳过自身，子文件夹仍继续递归处理，并挂到最近的上级有效目录
        for (const child of node.children) visit(child, parentFolder);
      }
      // 既无 BM.md 又无子文件夹：按 IGNORE 忽略，不记录
    }

    for (const child of scanTree.children) visit(child, rootFolder);

    const counts = logger.counts();
    const meta = {
      status: 'success',
      fatal_count: counts.FATAL,
      error_count: counts.ERROR,
      warn_count: counts.WARN,
      info_count: counts.INFO,
      total_bookmarks: totalBookmarks,
      tag_count: allTags.size,
      last_success_time: nowStr,
      last_attempt_time: nowStr,
      site_title: config.site_title,
      theme: config.theme,
      default_search_scope: config.default_search_scope,
      page_size: config.page_size,
      search_weights: config.search_weights
    };
    const bookmarksData = { generated_at: nowStr, root_id: '/', folders };
    const logs = { attempt_time: nowStr, records: logger.records.slice() };

    buildSuccess({ outputDir, webDir, meta, bookmarksData, logs });

    if (io) {
      io.out.write(`生成成功：书签 ${totalBookmarks} 条，标签 ${allTags.size} 个（INFO ${counts.INFO} / WARN ${counts.WARN} / ERROR ${counts.ERROR} / FATAL 0）\n`);
    }
    return { exitCode: 0, status: 'success', meta, folders, counts };
  } catch (err) {
    const isConfig = err instanceof ConfigError;
    const file = err && err.file ? err.file : '';
    const line = err && Number.isInteger(err.line) ? err.line : 0;
    let message = err && err.message ? err.message : String(err);
    if (isConfig && !message.startsWith('配置错误')) message = `配置错误：${message}`;

    logger.fatal(file, '', message, line);

    let failureMeta = null;
    try {
      failureMeta = writeFailureReport({ outputDir, webDir, logger, nowStr });
    } catch (secondary) {
      const secondaryMessage = secondary && secondary.message ? secondary.message : String(secondary);
      if (io) io.err.write(`${nowStr} [FATAL] ${secondaryMessage}\n`);
    }

    if (io) io.err.write('生成失败：已保留上次成功产物，仅更新 meta.js 与 logs.js\n');
    return { exitCode: 1, status: 'failed', meta: failureMeta, error: message, counts: logger.counts() };
  }
}

function main(argv = process.argv.slice(2)) {
  let parsed;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    process.stderr.write(`参数错误：${err.message}\n${USAGE}\n`);
    return 1;
  }
  if (parsed.action === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (parsed.action === 'version') {
    process.stdout.write(`bm ${pkg.version}\n`);
    return 0;
  }
  const result = runGenerate({ configPath: parsed.configPath, io: { out: process.stdout, err: process.stderr } });
  return result.exitCode;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { runGenerate, main, parseCliArgs, readArgumentConfig, USAGE };
