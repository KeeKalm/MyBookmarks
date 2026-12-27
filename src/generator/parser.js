'use strict';

/**
 * BM.md 解析器（SRC-03 / SRC-04 / SRC-05 / SRC-06 / SRC-07 / META-03 / META-04）。
 *
 * 文件结构：
 *   [YAML frontmatter，忽略]
 *   # 一级标题（忽略，不参与目录命名）
 *   ## 条目标题
 *   [<img ...> 图标行，可选]
 *   <URL> / [text](url) / 裸 URL
 *   #tag1 #tag2
 *   多行描述
 *
 * 解析规则要点：
 * - 条目块以 `## ` 开头；`###` 及更深标题保留在块内。
 * - 块头部（条目开头连续的 空行 / 仅含 <img> 的行 / 仅含 URL 的行）中收集 URL 与图标；
 *   首个仅含 tag 的行作为 tag 行并结束头部；Markdown 图片行会被跳过且不当作图标。
 * - 头部之后到下一个 `##` 之前的全部正文为描述。
 * - 多 URL 取第一个可用 URL 并 WARN；多 <img> 取第一张并 WARN；缺 tag/描述 WARN；
 *   缺标题/缺 URL/协议不支持 ERROR；重复 title 或 URL 保留第一个并 WARN。
 */

const TAG_TOKEN_RE = /^#[^#\s]+$/;
const MARKDOWN_IMAGE_ONLY_RE = /^(?:!\[[^\]]*\]\([^)]*\)\s*)+$/;
const IMG_TAG_RE = /<img\b[^>]*>/gi;
const URL_LINE_TOKEN_RE = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i;
const ANGLE_URL_RE = /^<([^<>\s]+)>$/;
const MD_LINK_RE = /^\[[^\]]*\]\(([^()\s]+)\)$/;
const VISIBLE_URL_RE = /<[^<>\s]+>|\[[^\]]*\]\([^()\s]+\)|[a-z][a-z0-9+.-]*:\/\/\S+/i;
const DATA_ICON_RE = /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i;
const HTTP_ICON_RE = /^https?:\/\/[^\s]+$/i;

function isAllowedUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (err) {
    return false;
  }
}

function isAllowedIconSrc(src) {
  return typeof src === 'string' && (DATA_ICON_RE.test(src) || HTTP_ICON_RE.test(src));
}

function trimBareUrl(token) {
  return token.replace(/[.,;:]+$/, '');
}

/** 若整行只由 URL 表达式组成，返回 URL 字符串数组；否则返回 null。 */
function extractUrlTokens(line) {
  const angle = ANGLE_URL_RE.exec(line);
  if (angle) return [angle[1]];
  const md = MD_LINK_RE.exec(line);
  if (md) return [md[1]];
  const parts = line.split(/\s+/);
  const urls = [];
  for (const part of parts) {
    const a = ANGLE_URL_RE.exec(part);
    if (a) {
      urls.push(a[1]);
      continue;
    }
    const m = MD_LINK_RE.exec(part);
    if (m) {
      urls.push(m[1]);
      continue;
    }
    if (URL_LINE_TOKEN_RE.test(part)) {
      urls.push(trimBareUrl(part));
      continue;
    }
    return null;
  }
  return urls.length > 0 ? urls : null;
}

/** 若整行只由 <img> 标签组成，返回标签数组；否则返回 null。 */
function extractImgTags(line) {
  const matches = line.match(IMG_TAG_RE);
  if (!matches || matches.length === 0) return null;
  const rest = line.replace(IMG_TAG_RE, '').trim();
  if (rest !== '') return null;
  return matches;
}

function extractImgSrc(tag) {
  const m = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(tag);
  if (!m) return '';
  return m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
}

function isTagLine(line) {
  const parts = line.split(/\s+/);
  if (parts.length === 0) return false;
  return parts.every((part) => TAG_TOKEN_RE.test(part));
}

function matchHeading(line) {
  const m = /^##(?:\s(.*))?$/.exec(line);
  if (!m) return null;
  return { title: (m[1] || '').trim() };
}

function normalizeUrlKey(url) {
  return url
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

/**
 * 解析单个 BM.md 文本。
 *
 * @param {string} content 文件内容
 * @param {{ filePath: string, tagPrefix?: string, logger: import('./logger').Logger, seen?: { titles: Set<string>, urls: Set<string> } }} options
 * @returns {Array<{ title: string, url: string, tags: string[], desc: string, icon: string|null, line: number }>}
 */
function parseMarkdown(content, options) {
  const { filePath, tagPrefix = '', logger, seen } = options;
  const lines = String(content).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);

  // 跳过 YAML frontmatter（仅当首行是 --- 时）
  let start = 0;
  if (lines.length > 0 && lines[0].trim() === '---') {
    for (let i = 1; i < lines.length; i += 1) {
      const t = lines[i].trim();
      if (t === '---' || t === '...') {
        start = i + 1;
        break;
      }
    }
  }

  // 收集一级标题之后、第一个 ## 之前的孤立内容：若像条目（包含 URL），记录缺标题 ERROR
  const entries = [];
  const preamble = [];
  let current = null;
  let inFence = false;
  let fenceMarker = '';
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (fenceMarker === marker) {
        inFence = false;
      }
    }
    const heading = !inFence ? matchHeading(line) : null;
    if (heading) {
      if (current) entries.push(current);
      current = { title: heading.title, line: i + 1, lines: [] };
    } else if (current) {
      current.lines.push({ text: line, line: i + 1 });
    } else {
      preamble.push({ text: line, line: i + 1 });
    }
  }
  if (current) entries.push(current);

  for (const pre of preamble) {
    const t = pre.text.trim();
    if (t && !t.startsWith('#') && VISIBLE_URL_RE.test(t)) {
      logger.error(filePath, '', '条目缺少标题（##），已跳过', pre.line);
      break;
    }
  }

  const bookmarks = [];

  for (const entry of entries) {
    const title = entry.title;
    if (!title) {
      logger.error(filePath, '', '条目缺少标题（##），已跳过', entry.line);
      continue;
    }

    const rawLines = entry.lines;
    const urlCandidates = [];
    const imgTags = [];
    let tagFound = false;
    let tagLineNo = 0;
    let tagTokens = [];
    let descStart = rawLines.length;

    for (let idx = 0; idx < rawLines.length; idx += 1) {
      const text = rawLines[idx].text;
      const lineNo = rawLines[idx].line;
      const t = text.trim();
      if (t === '') continue;

      const imgs = extractImgTags(t);
      if (imgs) {
        for (const tag of imgs) imgTags.push({ tag, line: lineNo });
        continue;
      }
      if (MARKDOWN_IMAGE_ONLY_RE.test(t)) {
        // Markdown 图片语法不作为图标，也不参与头部判定
        continue;
      }
      const urls = extractUrlTokens(t);
      if (urls) {
        for (const url of urls) urlCandidates.push({ url, line: lineNo });
        continue;
      }
      if (!tagFound && isTagLine(t)) {
        tagFound = true;
        tagLineNo = lineNo;
        tagTokens = t.split(/\s+/);
        descStart = idx + 1;
        break;
      }
      descStart = idx;
      break;
    }

    // URL：过滤为 http/https，多个取第一个
    const validUrls = urlCandidates.filter((item) => isAllowedUrl(item.url));
    if (validUrls.length === 0) {
      if (urlCandidates.length > 0) {
        logger.error(filePath, title, 'URL 协议不受支持或无法解析，已跳过', entry.line);
      } else {
        logger.error(filePath, title, '条目缺少 URL，已跳过', entry.line);
      }
      continue;
    }
    const url = validUrls[0].url;
    if (urlCandidates.length > 1) {
      logger.warn(filePath, title, '存在多个 URL，取第一个', urlCandidates[1].line);
    }

    // 图标：仅支持 <img>，多张取第一张；不合法 src 忽略并 WARN
    let icon = null;
    if (imgTags.length > 0) {
      const src = extractImgSrc(imgTags[0].tag);
      if (isAllowedIconSrc(src)) {
        icon = src;
      } else {
        logger.warn(filePath, title, '图标 <img> 的 src 缺失或格式不受支持，已忽略图标', imgTags[0].line);
      }
      if (imgTags.length > 1) {
        logger.warn(filePath, title, '存在多个 <img> 图标，取第一张', imgTags[1].line);
      }
    }

    // 描述：头部之后到下一个 ## 之前的全部正文
    const desc = rawLines.slice(descStart).map((item) => item.text).join('\n').trim();

    // 重复 title / URL：全局保留第一个
    const titleKey = title.toLowerCase();
    const urlKey = normalizeUrlKey(url);
    if (seen) {
      const titleDup = seen.titles.has(titleKey);
      const urlDup = seen.urls.has(urlKey);
      if (titleDup || urlDup) {
        logger.warn(filePath, title, titleDup ? `重复的 title「${title}」，已保留第一条` : `重复的 URL「${url}」，已保留第一条`, entry.line);
        continue;
      }
    }

    // tag：固定一行、Obsidian #tag 语法；可配置前缀（区分大小写、固定 / 分隔）
    const tags = [];
    if (!tagFound) {
      logger.warn(filePath, title, '缺少 tag', entry.line);
    } else {
      const prefixWithSlash = tagPrefix ? `${tagPrefix}/` : '';
      for (const token of tagTokens) {
        const rawTag = token.slice(1);
        let standard = rawTag;
        if (tagPrefix) {
          if (rawTag.startsWith(prefixWithSlash) && rawTag.length > prefixWithSlash.length) {
            standard = rawTag.slice(prefixWithSlash.length);
          } else {
            logger.warn(filePath, title, `tag「#${rawTag}」缺少前缀「${tagPrefix}/」，已原样解析`, tagLineNo);
          }
        }
        if (!tags.includes(standard)) tags.push(standard);
      }
    }

    if (desc === '') {
      logger.warn(filePath, title, '缺少描述', entry.line);
    }

    if (seen) {
      seen.titles.add(titleKey);
      seen.urls.add(urlKey);
    }

    bookmarks.push({ title, url, tags, desc, icon, line: entry.line });
  }

  return bookmarks;
}

module.exports = {
  parseMarkdown,
  isAllowedUrl,
  isAllowedIconSrc,
  extractUrlTokens,
  extractImgTags,
  isTagLine,
  normalizeUrlKey
};
