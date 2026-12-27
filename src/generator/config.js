'use strict';

const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const CONFIG_KEYS = [
  'input_dir',
  'output_dir',
  'site_title',
  'default_search_scope',
  'tag_prefix',
  'search_weights',
  'page_size',
  'theme'
];
const WEIGHT_KEYS = ['title', 'tag', 'url'];
const SEARCH_SCOPES = ['current', 'all', 'current_only'];
const THEMES = ['light', 'dark', 'system'];

class ConfigError extends Error {
  constructor(message, { file = '', line = 0 } = {}) {
    super(message);
    this.name = 'ConfigError';
    this.file = file;
    this.line = line;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function displayFile(repoRoot, file) {
  const rel = path.relative(repoRoot, file);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return rel.split(path.sep).join('/');
  }
  return file;
}

/**
 * 读取并严格校验单个 YAML 配置文件（MNT-01 / MNT-03）。
 * - 未指定 configPath 时只读取 <repoRoot>/config/config.yaml，不回退到任何其他文件。
 * - 不内置缺省值、不做缺省合并；所选配置缺失、格式错误、字段缺失、类型/取值非法、未知键均抛 ConfigError。
 *
 * @param {{ repoRoot: string, configPath?: string, cwd?: string }} options
 */
function loadConfig({ repoRoot, configPath, cwd = process.cwd() } = {}) {
  const defaultFile = path.resolve(repoRoot, 'config', 'config.yaml');
  let file;
  if (typeof configPath === 'string' && configPath !== '') {
    file = path.isAbsolute(configPath) ? path.normalize(configPath) : path.resolve(cwd, configPath);
  } else {
    file = defaultFile;
  }
  const shown = displayFile(path.resolve(repoRoot), file);

  let text;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) {
      throw new ConfigError(`配置错误：所选配置文件不是文件：${shown}`, { file: shown });
    }
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    const reason = err.code === 'ENOENT' ? '文件不存在' : err.message;
    throw new ConfigError(`配置错误：无法读取所选配置文件 ${shown}（${reason}）`, { file: shown });
  }

  let data;
  try {
    const doc = YAML.parseDocument(text, { uniqueKeys: true, prettyErrors: true });
    if (doc.errors && doc.errors.length > 0) {
      const first = doc.errors[0];
      const line = first.linePos && first.linePos[0] ? first.linePos[0].line : 0;
      throw new ConfigError(`配置错误：配置文件 ${shown} YAML 格式错误（${first.message}）`, { file: shown, line });
    }
    data = doc.toJS();
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    throw new ConfigError(`配置错误：配置文件 ${shown} YAML 格式错误（${err.message}）`, { file: shown });
  }

  if (!isPlainObject(data)) {
    throw new ConfigError(`配置错误：配置文件 ${shown} 的顶层必须是映射（键值对）`, { file: shown });
  }

  const errors = [];

  for (const key of CONFIG_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) errors.push(`缺少必填配置项 ${key}`);
  }
  for (const key of Object.keys(data)) {
    if (!CONFIG_KEYS.includes(key)) errors.push(`未知配置项 ${key}`);
  }

  const has = (key) => Object.prototype.hasOwnProperty.call(data, key);

  if (has('input_dir') && !(typeof data.input_dir === 'string' && data.input_dir.trim() !== '')) {
    errors.push('input_dir 必须是非空字符串');
  }
  if (has('output_dir') && !(typeof data.output_dir === 'string' && data.output_dir.trim() !== '')) {
    errors.push('output_dir 必须是非空字符串');
  }
  if (has('site_title') && !(typeof data.site_title === 'string' && data.site_title.trim() !== '')) {
    errors.push('site_title 必须是非空字符串');
  }
  if (has('default_search_scope') && !(typeof data.default_search_scope === 'string' && SEARCH_SCOPES.includes(data.default_search_scope))) {
    errors.push(`default_search_scope 只能是 ${SEARCH_SCOPES.join(' / ')} 之一`);
  }
  if (has('tag_prefix')) {
    const v = data.tag_prefix;
    if (v === null) {
      // 显式留空（null）表示不启用前缀
    } else if (typeof v === 'string') {
      if (v !== '' && v.includes('/')) errors.push('tag_prefix 非空时不得包含 "/"');
      if (/\s/.test(v)) errors.push('tag_prefix 不得包含空白字符');
    } else {
      errors.push('tag_prefix 必须是字符串或 null');
    }
  }
  if (has('search_weights')) {
    const w = data.search_weights;
    if (!isPlainObject(w)) {
      errors.push('search_weights 必须是包含 title / tag / url 的映射');
    } else {
      for (const key of WEIGHT_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(w, key)) errors.push(`search_weights 缺少 ${key}`);
      }
      for (const key of Object.keys(w)) {
        if (!WEIGHT_KEYS.includes(key)) errors.push(`search_weights 含未知键 ${key}`);
      }
      for (const key of WEIGHT_KEYS) {
        if (Object.prototype.hasOwnProperty.call(w, key)) {
          const val = w[key];
          if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
            errors.push(`search_weights.${key} 必须是大于等于 0 的有限数字`);
          }
        }
      }
    }
  }
  if (has('page_size') && !(typeof data.page_size === 'number' && Number.isInteger(data.page_size) && data.page_size >= 1)) {
    errors.push('page_size 必须是大于等于 1 的整数');
  }
  if (has('theme') && !(typeof data.theme === 'string' && THEMES.includes(data.theme))) {
    errors.push(`theme 只能是 ${THEMES.join(' / ')} 之一`);
  }

  if (errors.length > 0) {
    throw new ConfigError(`配置错误：配置文件 ${shown} 校验失败（${errors.join('；')}）`, { file: shown });
  }

  const config = {
    input_dir: data.input_dir,
    output_dir: data.output_dir,
    site_title: data.site_title.trim(),
    default_search_scope: data.default_search_scope,
    tag_prefix: data.tag_prefix === null ? '' : data.tag_prefix,
    search_weights: {
      title: data.search_weights.title,
      tag: data.search_weights.tag,
      url: data.search_weights.url
    },
    page_size: data.page_size,
    theme: data.theme
  };

  return { file, displayFile: shown, config };
}

module.exports = { loadConfig, ConfigError, CONFIG_KEYS, WEIGHT_KEYS, SEARCH_SCOPES, THEMES };
