'use strict';

/**
 * 四级日志收集器（META-01）：INFO < WARN < ERROR < FATAL。
 * 每条记录包含六个字段：level / file / item / message / line / time。
 * 时间固定格式 YYYY-MM-DD HH:mm:ss，时区 UTC+8（不依赖运行机器时区）。
 * 一旦出现 FATAL，仅保留 FATAL 记录（META-08）。
 */

const LEVELS = ['INFO', 'WARN', 'ERROR', 'FATAL'];

function formatTime(ms) {
  const shifted = new Date(ms + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 19).replace('T', ' ');
}

class Logger {
  constructor({ now = () => Date.now(), onRecord = null } = {}) {
    this.now = now;
    this.onRecord = onRecord;
    this.records = [];
    this.fatalMode = false;
  }

  _add(level, file, item, message, line) {
    const record = {
      level,
      file: file === undefined || file === null ? '' : String(file),
      item: item === undefined || item === null ? '' : String(item),
      message: message === undefined || message === null ? '' : String(message),
      line: Number.isInteger(line) && line > 0 ? line : 0,
      time: formatTime(this.now())
    };
    if (level === 'FATAL') {
      if (!this.fatalMode) {
        this.fatalMode = true;
        this.records = [];
      }
    } else if (this.fatalMode) {
      return null;
    }
    this.records.push(record);
    if (typeof this.onRecord === 'function') this.onRecord(record);
    return record;
  }

  info(file, item, message, line) {
    return this._add('INFO', file, item, message, line);
  }

  warn(file, item, message, line) {
    return this._add('WARN', file, item, message, line);
  }

  error(file, item, message, line) {
    return this._add('ERROR', file, item, message, line);
  }

  fatal(file, item, message, line) {
    return this._add('FATAL', file, item, message, line);
  }

  counts() {
    const result = { INFO: 0, WARN: 0, ERROR: 0, FATAL: 0 };
    for (const record of this.records) {
      if (Object.prototype.hasOwnProperty.call(result, record.level)) result[record.level] += 1;
    }
    return result;
  }

  hasFatal() {
    return this.records.some((record) => record.level === 'FATAL');
  }
}

module.exports = { Logger, formatTime, LEVELS };
