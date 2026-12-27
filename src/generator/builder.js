'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SCRIPT_HEADER = '/* 由 MyBookmarks 生成器自动生成，请勿手动编辑 */\n';
const SITE_FIELDS = ['site_title', 'theme', 'default_search_scope', 'page_size', 'search_weights'];
const META_MARKER = 'window.MyBookmarks.meta = ';

function wrapFileError(prefix, err, file) {
  const wrapped = new Error(`${prefix}：${err && err.message ? err.message : String(err)}`);
  wrapped.file = file;
  return wrapped;
}

/** 生成独立 JS 包装数据文件（BUILD-05 / META-08）：通过 <script> 加载，不使用 fetch。 */
function wrapScript(prop, value) {
  let json = JSON.stringify(value, null, 2);
  json = json.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `${SCRIPT_HEADER}window.MyBookmarks = window.MyBookmarks || {};\nwindow.MyBookmarks.${prop} = ${json};\n`;
}

function fileContentEquals(file, buffer) {
  try {
    return fs.readFileSync(file).equals(buffer);
  } catch (err) {
    return false;
  }
}

/** 常驻静态文件 = src/web 下除 bookmarks.html（书签浏览页壳）之外的全部文件（index.html、log.html、assets/**）。 */
function collectResidentFiles(webDir) {
  const result = [];
  function walk(dir, relPrefix) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      throw wrapFileError('无法读取页面资源目录', err, relPrefix || 'src/web');
    }
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        if (rel === 'bookmarks.html') continue;
        result.push(rel);
      }
    }
  }
  walk(webDir, '');
  result.sort();
  return result;
}

/** 两阶段提交：先把所有目标写入临时文件，全部成功后再逐个重命名，降低部分写入风险。 */
function stageAndCommit(outputs) {
  const staged = [];
  try {
    for (const item of outputs) {
      fs.mkdirSync(path.dirname(item.target), { recursive: true });
      const tmp = `${item.target}.tmp-${process.pid}-${staged.length}`;
      fs.writeFileSync(tmp, item.content);
      staged.push({ tmp, target: item.target });
    }
    for (const item of staged) {
      fs.renameSync(item.tmp, item.target);
    }
  } catch (err) {
    for (const item of staged) {
      try {
        fs.unlinkSync(item.tmp);
      } catch (cleanupErr) {
        // 忽略清理失败
      }
    }
    const wrapped = new Error(`写入文件失败：${err && err.message ? err.message : String(err)}`);
    wrapped.file = err && err.path ? String(err.path) : '';
    throw wrapped;
  }
}

function readPreviousMeta(outputDir) {
  let text;
  try {
    text = fs.readFileSync(path.join(outputDir, 'data', 'meta.js'), 'utf8');
  } catch (err) {
    return null;
  }
  const index = text.lastIndexOf(META_MARKER);
  if (index < 0) return null;
  let json = text.slice(index + META_MARKER.length).trim();
  if (json.endsWith(';')) json = json.slice(0, -1).trim();
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    return null;
  }
}

/**
 * 成功生成写入（structure.md 第 4 节）：
 * - 常驻页面与资源仅在缺失或内容变化时写入（不改变未变化文件的修改时间）；
 * - bookmarks.html 与 data/*.js 每次成功生成写出；
 * - 全部输出先写临时文件，再统一重命名。
 */
function buildSuccess({ outputDir, webDir, meta, bookmarksData, logs }) {
  let bookmarksHtml;
  try {
    bookmarksHtml = fs.readFileSync(path.join(webDir, 'bookmarks.html'));
  } catch (err) {
    throw wrapFileError('无法读取书签浏览页模板 bookmarks.html', err, 'src/web/bookmarks.html');
  }

  const resident = collectResidentFiles(webDir);
  const outputs = [];

  for (const rel of resident) {
    const src = path.join(webDir, ...rel.split('/'));
    let buffer;
    try {
      buffer = fs.readFileSync(src);
    } catch (err) {
      throw wrapFileError(`无法读取静态资源 ${rel}`, err, `src/web/${rel}`);
    }
    const target = path.join(outputDir, ...rel.split('/'));
    if (!fileContentEquals(target, buffer)) outputs.push({ target, content: buffer });
  }

  outputs.push({ target: path.join(outputDir, 'bookmarks.html'), content: bookmarksHtml });
  outputs.push({ target: path.join(outputDir, 'data', 'bookmarks.js'), content: wrapScript('data', bookmarksData) });
  outputs.push({ target: path.join(outputDir, 'data', 'meta.js'), content: wrapScript('meta', meta) });
  outputs.push({ target: path.join(outputDir, 'data', 'logs.js'), content: wrapScript('logs', logs) });

  stageAndCommit(outputs);
  return { written: outputs.map((item) => item.target) };
}

/**
 * FATAL 失败报告（META-08 / META-09 / META-10 / PAGE-06）：
 * - 仅更新 data/meta.js 与 data/logs.js；保留上次成功的页面与书签数据；
 * - meta：status=failed、fatal_count=本次 FATAL 条数、其余计数为 0，total_bookmarks / tag_count / last_success_time 保留上次成功值；
 * - 缺失兜底：输出目录缺少常驻导航页、日志页或资源时只补拷缺失文件，保证失败状态仍可打开导航页与日志页；
 * - 站点级附加字段（site_title 等）沿用上次成功 meta，供常驻页面展示。
 */
function writeFailureReport({ outputDir, webDir, logger, nowStr }) {
  const previous = readPreviousMeta(outputDir);

  try {
    if (fs.existsSync(webDir)) {
      const resident = collectResidentFiles(webDir);
      for (const rel of resident) {
        const target = path.join(outputDir, ...rel.split('/'));
        if (!fs.existsSync(target)) {
          const source = path.join(webDir, ...rel.split('/'));
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.copyFileSync(source, target);
        }
      }
    }
  } catch (err) {
    // 缺失兜底为尽力而为，不阻断失败报告写入
  }

  const counts = logger.counts();
  const meta = {
    status: 'failed',
    fatal_count: counts.FATAL,
    error_count: 0,
    warn_count: 0,
    info_count: 0,
    total_bookmarks: previous && Number.isFinite(previous.total_bookmarks) ? previous.total_bookmarks : 0,
    tag_count: previous && Number.isFinite(previous.tag_count) ? previous.tag_count : 0,
    last_success_time: previous && typeof previous.last_success_time === 'string' ? previous.last_success_time : null,
    last_attempt_time: nowStr
  };
  for (const field of SITE_FIELDS) {
    if (previous && previous[field] !== undefined) meta[field] = previous[field];
  }

  const logs = { attempt_time: nowStr, records: logger.records.slice() };
  stageAndCommit([
    { target: path.join(outputDir, 'data', 'meta.js'), content: wrapScript('meta', meta) },
    { target: path.join(outputDir, 'data', 'logs.js'), content: wrapScript('logs', logs) }
  ]);

  return meta;
}

module.exports = {
  wrapScript,
  readPreviousMeta,
  collectResidentFiles,
  stageAndCommit,
  buildSuccess,
  writeFailureReport
};
