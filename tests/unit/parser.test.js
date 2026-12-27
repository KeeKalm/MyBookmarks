'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Logger } = require('../../src/generator/logger');
const { parseMarkdown, isAllowedUrl, normalizeUrlKey } = require('../../src/generator/parser');

function run(content, { prefix = '', logger, seen, filePath = 'F.md' } = {}) {
  const log = logger || new Logger({ now: () => 0 });
  const bookmarks = parseMarkdown(content, { filePath, tagPrefix: prefix, logger: log, seen });
  return { bookmarks, records: log.records };
}

function levels(records, level) {
  return records.filter((r) => r.level === level);
}

test('基础解析：frontmatter 与一级标题忽略、三种 URL、多行描述、### 不截断（SRC-02/03/04）', () => {
  const content = [
    '---',
    'tags: [frontmatter-tag]',
    '# 不是注释',
    '---',
    '# 文件夹一级标题不参与命名',
    '',
    '## 条目一',
    '<https://example.com/one>',
    '#tag1 #tag2',
    '',
    '描述第一行',
    '描述第二行',
    '',
    '### 描述内的小标题',
    '继续描述',
    '',
    '## 条目二',
    '[链接文本](https://example.com/two)',
    '#tag3',
    '仅一行描述',
    '',
    '## 条目三',
    'https://example.com/three',
    '#tag4',
    '裸链接描述'
  ].join('\n');
  const { bookmarks, records } = run(content);
  assert.equal(records.length, 0);
  assert.equal(bookmarks.length, 3);
  assert.equal(bookmarks[0].title, '条目一');
  assert.equal(bookmarks[0].url, 'https://example.com/one');
  assert.deepEqual(bookmarks[0].tags, ['tag1', 'tag2']);
  assert.ok(bookmarks[0].desc.includes('描述第一行\n描述第二行'));
  assert.ok(bookmarks[0].desc.includes('### 描述内的小标题'));
  assert.ok(bookmarks[0].desc.includes('继续描述'));
  assert.ok(!bookmarks[0].desc.includes('条目二'));
  assert.equal(bookmarks[1].url, 'https://example.com/two');
  assert.equal(bookmarks[1].desc, '仅一行描述');
  assert.equal(bookmarks[2].url, 'https://example.com/three');
  assert.equal(bookmarks[0].icon, null);
});

test('多个 URL 取第一个并 WARN（SRC-03 / META-04）', () => {
  const multiLine = run('## A\n<https://first.example/>\n<https://second.example/>\n#t\nd');
  assert.equal(multiLine.bookmarks.length, 1);
  assert.equal(multiLine.bookmarks[0].url, 'https://first.example/');
  assert.equal(levels(multiLine.records, 'WARN').length, 1);
  assert.match(levels(multiLine.records, 'WARN')[0].message, /多个 URL/);

  const sameLine = run('## B\n<https://a.example/> <https://b.example/>\n#t\nd');
  assert.equal(sameLine.bookmarks[0].url, 'https://a.example/');
  assert.equal(levels(sameLine.records, 'WARN').length, 1);
});

test('缺少 URL、缺少标题、无 ## 的孤立 URL 均 ERROR 并跳过（SRC-07 / META-03）', () => {
  const content = [
    '# H1',
    '<https://orphan.example/>',
    '#tag',
    '孤立描述',
    '',
    '##',
    '<https://empty-title.example/>',
    '#tag',
    'desc',
    '',
    '## 缺 URL',
    '#tag',
    '只有描述',
    '',
    '## 正常条目',
    '<https://ok.example/>',
    '#tag',
    'desc'
  ].join('\n');
  const { bookmarks, records } = run(content);
  assert.equal(bookmarks.length, 1);
  assert.equal(bookmarks[0].title, '正常条目');
  const errors = levels(records, 'ERROR');
  assert.equal(errors.length, 3);
  assert.ok(errors.some((r) => /条目缺少标题/.test(r.message)));
  assert.ok(errors.some((r) => /缺少 URL/.test(r.message)));
});

test('不支持的 URL 协议按无法解析 ERROR 跳过；http/https 允许', () => {
  const { bookmarks, records } = run([
    '## JS',
    '<javascript:alert(1)>',
    '#t',
    'd',
    '## FTP',
    '<ftp://files.example/x>',
    '#t',
    'd',
    '## HTTPS',
    '<HTTPS://OK.EXAMPLE/path>',
    '#t',
    'd'
  ].join('\n'));
  assert.equal(bookmarks.length, 1);
  assert.equal(bookmarks[0].url, 'HTTPS://OK.EXAMPLE/path');
  assert.equal(levels(records, 'ERROR').length, 2);
  assert.equal(isAllowedUrl('https://x.test'), true);
  assert.equal(isAllowedUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedUrl('not a url'), false);
});

test('缺 tag / 缺描述仍解析并分别 WARN（SRC-04 / SRC-07 / META-04）', () => {
  const bothMissing = run('## 只有标题与 URL\n<https://a.example/>');
  assert.equal(bothMissing.bookmarks.length, 1);
  assert.deepEqual(bothMissing.bookmarks[0].tags, []);
  assert.equal(bothMissing.bookmarks[0].desc, '');
  const warns = levels(bothMissing.records, 'WARN');
  assert.equal(warns.length, 2);
  assert.ok(warns.some((r) => /缺少 tag/.test(r.message)));
  assert.ok(warns.some((r) => /缺少描述/.test(r.message)));

  const onlyDesc = run('## A\n<https://a.example/>\n#tag\n');
  assert.equal(levels(onlyDesc.records, 'WARN').length, 1);
  assert.match(levels(onlyDesc.records, 'WARN')[0].message, /缺少描述/);

  const onlyTag = run('## B\n<https://a.example/>\n#tag\n有描述');
  assert.equal(levels(onlyTag.records, 'WARN').length, 0);
});

test('描述内独立成行的 #标签 不会被误判为 tag 行', () => {
  const { bookmarks, records } = run('## A\n<https://a.example/>\n#real\n第一行描述\n#看起来像标签\n第二行');
  assert.equal(records.length, 0);
  assert.deepEqual(bookmarks[0].tags, ['real']);
  assert.equal(bookmarks[0].desc, '第一行描述\n#看起来像标签\n第二行');
});

test('tag 前缀：启用时剥离前缀、区分大小写、缺前缀原样解析并 WARN；未启用时原样（SRC-05 / SRCH-12）', () => {
  const enabled = run('## A\n<https://a.example/>\n#BM/开源 #BM/Windows/QoL #开源 #bm/x #BMX/Foo\nd', { prefix: 'BM' });
  assert.deepEqual(enabled.bookmarks[0].tags, ['开源', 'Windows/QoL', '开源', 'bm/x', 'BMX/Foo'].filter((t, i, a) => a.indexOf(t) === i));
  // 去重后应为 开源、Windows/QoL、bm/x、BMX/Foo
  assert.deepEqual(enabled.bookmarks[0].tags, ['开源', 'Windows/QoL', 'bm/x', 'BMX/Foo']);
  const warns = levels(enabled.records, 'WARN');
  assert.equal(warns.length, 3); // #开源、#bm/x、#BMX/Foo
  assert.ok(warns.every((r) => /缺少前缀/.test(r.message)));

  const disabled = run('## B\n<https://b.example/>\n#BM/开源 #开源\nd', { prefix: '' });
  assert.deepEqual(disabled.bookmarks[0].tags, ['BM/开源', '开源']);
  assert.equal(levels(disabled.records, 'WARN').length, 0);
});

test('tag 行允许前导空白；同一 tag 重复出现时去重', () => {
  const { bookmarks, records } = run('## A\n<https://a.example/>\n  #tag1   #tag1  #tag2\nd');
  assert.deepEqual(bookmarks[0].tags, ['tag1', 'tag2']);
  assert.equal(records.length, 0);
});

test('图标：仅解析 <img>，多张取第一张并 WARN，非法 src 忽略并 WARN，Markdown 图片不作为图标（SRC-06 / META-04）', () => {
  const icon = 'data:image/png;base64,AAAA';
  const content = [
    '## 单图标',
    `<img src="${icon}">`,
    '<https://icon.example/>',
    '#tag',
    'desc',
    '',
    '## 多图标',
    `<img src="${icon}">`,
    "<img src='data:image/jpeg;base64,BBBB'>",
    '<https://multi.example/>',
    '#tag',
    'desc',
    '',
    '## 非法图标',
    '<img src="javascript:alert(1)">',
    '<https://bad.example/>',
    '#tag',
    'desc',
    '',
    '## Markdown 图片',
    '![x](data:image/png;base64,AAAA)',
    '<https://md.example/>',
    '#tag',
    'desc'
  ].join('\n');
  const { bookmarks, records } = run(content);
  assert.equal(bookmarks.length, 4);
  assert.equal(bookmarks[0].icon, icon);
  assert.equal(bookmarks[1].icon, icon);
  assert.equal(bookmarks[2].icon, null);
  assert.equal(bookmarks[3].icon, null);
  const warns = levels(records, 'WARN');
  assert.equal(warns.length, 2);
  assert.ok(warns.some((r) => /多个 <img>/.test(r.message)));
  assert.ok(warns.some((r) => /src 缺失或格式不受支持/.test(r.message)));
});

test('重复 title 或 URL 保留第一个并 WARN，支持跨文件共享 seen（SRC-07 / META-04）', () => {
  const seen = { titles: new Set(), urls: new Set() };
  const first = run('## Alpha\n<https://a.example/>\n#t\nd', { seen });
  assert.equal(first.bookmarks.length, 1);

  const sameTitle = run('## alpha\n<https://b.example/>\n#t\nd', { seen });
  assert.equal(sameTitle.bookmarks.length, 0);
  assert.equal(levels(sameTitle.records, 'WARN').length, 1);
  assert.match(levels(sameTitle.records, 'WARN')[0].message, /重复的 title/);

  const sameUrl = run('## Beta\n<https://www.a.example/>\n#t\nd', { seen });
  assert.equal(sameUrl.bookmarks.length, 0);
  assert.match(levels(sameUrl.records, 'WARN')[0].message, /重复的 URL/);

  const fresh = run('## Gamma\n<https://c.example/>\n#t\nd', { seen });
  assert.equal(fresh.bookmarks.length, 1);
  assert.equal(normalizeUrlKey('HTTPS://WWW.Example.com/path/'), 'example.com/path');
});

test('CRLF / BOM / frontmatter 下行号保持准确', () => {
  const content = '\uFEFF---\r\ntitle: x\r\n---\r\n# H\r\n\r\n## Ent\r\n<https://line.example/>\r\n#tag\r\ndesc\r\n\r\n## NoDesc\r\n<https://nodesc.example/>\r\n#tag\r\n';
  const { bookmarks, records } = run(content);
  assert.equal(bookmarks.length, 2);
  assert.equal(bookmarks[0].line, 6);
  assert.equal(bookmarks[1].line, 11);
  assert.equal(levels(records, 'WARN').length, 1);
  assert.equal(levels(records, 'WARN')[0].line, 11);
  assert.equal(levels(records, 'WARN')[0].item, 'NoDesc');
});

test('空标题 ## 触发 ERROR；代码围栏中的 ## 不被当作条目分割', () => {
  const empty = run('## \n<https://x.example/>\n#t\nd');
  assert.equal(empty.bookmarks.length, 0);
  assert.equal(levels(empty.records, 'ERROR').length, 1);

  const fenced = run('## 代码\n<https://code.example/>\n#t\n说明\n```bash\n## 不是标题\n```\n结束');
  assert.equal(fenced.bookmarks.length, 1);
  assert.ok(fenced.bookmarks[0].desc.includes('## 不是标题'));
  assert.equal(levels(fenced.records, 'ERROR').length, 0);
});
