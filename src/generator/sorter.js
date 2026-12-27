'use strict';

/**
 * 名称与标题排序工具。
 * - compareNames：显式实现类似 Windows 资源管理器“名称升序、自然排序”的文件夹排序，
 *   数字按数值比较、忽略大小写与全半角差异，保证跨平台/跨 Runner 结果一致。
 * - compareTitles：中文标题按拼音顺序（zh-CN collator），用于搜索结果同分排序（SRCH-13）。
 * 两者在 collator 判定相等时都回退到码位比较，保证完全确定性。
 */

const folderCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const titleCollator = new Intl.Collator('zh-CN', { sensitivity: 'base' });

function codePointCompare(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareNames(a, b) {
  const sa = String(a);
  const sb = String(b);
  const c = folderCollator.compare(sa, sb);
  if (c !== 0) return c;
  return codePointCompare(sa, sb);
}

function compareTitles(a, b) {
  const sa = String(a);
  const sb = String(b);
  const c = titleCollator.compare(sa, sb);
  if (c !== 0) return c;
  return codePointCompare(sa, sb);
}

module.exports = { compareNames, compareTitles };
