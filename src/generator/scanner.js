'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { compareNames } = require('./sorter');

/**
 * 递归扫描书签根目录（SRC-01 / SRC-02 / SRC-08）。
 * - 每个文件夹只识别直属 BM.md。
 * - 子文件夹按与 Windows 资源管理器一致的自然排序显式排序（PAGE-07），不依赖 readdir 顺序。
 * - 符号链接 / 目录联接（根目录之下）不跟随，避免循环；根目录本身可为目录联接。
 * - 缺少 BM.md、空目录、非 BM.md 文件的日志与跳过策略由调用方（index.js）执行。
 */

function fatal(message, file) {
  const err = new Error(message);
  err.file = file;
  return err;
}

function scanFolder(absDir, relPath, name) {
  let dirents;
  try {
    dirents = fs.readdirSync(absDir, { withFileTypes: true });
  } catch (err) {
    throw fatal(`无法读取文件夹「${relPath || '/'}」：${err.message}`, relPath || '/');
  }

  let hasBm = false;
  const childNames = [];
  for (const entry of dirents) {
    if (entry.isFile() && entry.name === 'BM.md') hasBm = true;
    else if (entry.isDirectory()) childNames.push(entry.name);
  }

  const children = childNames.map((childName) => {
    const childRel = relPath ? `${relPath}/${childName}` : childName;
    return scanFolder(path.join(absDir, childName), childRel, childName);
  });
  children.sort((a, b) => compareNames(a.name, b.name));

  return {
    name,
    relPath,
    absPath: absDir,
    hasBm,
    bmPath: hasBm ? path.join(absDir, 'BM.md') : null,
    children
  };
}

function scanBookmarks(inputDir) {
  const absRoot = path.resolve(inputDir);
  let stat;
  try {
    stat = fs.statSync(absRoot);
  } catch (err) {
    throw fatal(`书签根目录不存在或不可读：${inputDir}（${err.code || err.message}）`, String(inputDir));
  }
  if (!stat.isDirectory()) {
    throw fatal(`书签根目录不是文件夹：${inputDir}`, String(inputDir));
  }
  try {
    fs.accessSync(absRoot, fs.constants.R_OK);
  } catch (err) {
    throw fatal(`书签根目录不可读：${inputDir}（${err.code || err.message}）`, String(inputDir));
  }
  return scanFolder(absRoot, '', '/');
}

module.exports = { scanBookmarks };
