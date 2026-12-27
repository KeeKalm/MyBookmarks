#!/usr/bin/env node
'use strict';

// bm 命令入口（package.json 的 bin.bm）。由 npm link / npm install -g 生成的 shim 调用。
process.exitCode = require('../src/generator/index.js').main(process.argv.slice(2));
