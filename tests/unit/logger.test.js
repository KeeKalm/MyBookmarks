'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Logger, formatTime } = require('../../src/generator/logger');

test('formatTime 固定使用 UTC+8 并跨日正确', () => {
  assert.equal(formatTime(Date.UTC(2026, 11, 27, 12, 30, 45)), '2026-12-27 20:30:45');
  assert.equal(formatTime(Date.UTC(2026, 0, 1, 16, 0, 5)), '2026-01-02 00:00:05');
  assert.equal(formatTime(Date.UTC(2026, 5, 30, 23, 59, 59)), '2026-07-01 07:59:59');
});

test('记录包含六个字段并正确计数', () => {
  const logger = new Logger({ now: () => Date.UTC(2026, 11, 27, 12, 30, 45) });
  logger.info('A/BM.md', '', '目录 A 有 1 个书签', 0);
  logger.warn('A/BM.md', '条目', '缺少描述', 12);
  logger.error('B/BM.md', '', '文件夹缺少 BM.md', 0);
  assert.equal(logger.records.length, 3);
  assert.deepEqual(logger.records[0], {
    level: 'INFO',
    file: 'A/BM.md',
    item: '',
    message: '目录 A 有 1 个书签',
    line: 0,
    time: '2026-12-27 20:30:45'
  });
  assert.equal(logger.records[1].line, 12);
  assert.deepEqual(logger.counts(), { INFO: 1, WARN: 1, ERROR: 1, FATAL: 0 });
  assert.equal(logger.hasFatal(), false);
});

test('FATAL 出现后清空先前记录，仅保留 FATAL，且之后其他级别不再记录（META-08）', () => {
  const logger = new Logger({ now: () => 0 });
  logger.info('a', '', 'i', 0);
  logger.warn('a', '', 'w', 1);
  logger.error('a', '', 'e', 2);
  logger.fatal('config/config.yaml', '', '配置错误：X', 0);
  logger.info('b', '', 'after', 0);
  logger.warn('b', '', 'after', 0);
  logger.error('b', '', 'after', 0);
  assert.equal(logger.records.length, 1);
  assert.equal(logger.records[0].level, 'FATAL');
  assert.deepEqual(logger.counts(), { INFO: 0, WARN: 0, ERROR: 0, FATAL: 1 });
  assert.equal(logger.hasFatal(), true);
});

test('onRecord 回调按产生顺序收到每条记录', () => {
  const seen = [];
  const logger = new Logger({ now: () => 0, onRecord: (record) => seen.push(record.level) });
  logger.info('a', '', 'm', 0);
  logger.warn('a', '', 'm', 0);
  logger.fatal('a', '', 'm', 0);
  assert.deepEqual(seen, ['INFO', 'WARN', 'FATAL']);
});
