# 仓库文件结构说明

- 依据：`docs/requirements.md`（v1.0）
- 更新日期：2026-12-27
- 范围：仓库目录、各目录与文件的职责、生成时的写入规则、静态资源同步与配置文件放置。

## 1. 目标结构总览

```text
MyBookmarks/
├─ .github/
│  ├─ workflows/
│  │  └─ publish.yml                  # CI：生成 → 提交 dist → 同步 gh-pages
│  └─ scripts/
│     └─ publish.sh                   # 发布脚本（提交信息遵循 specs/git-commit.spec.md）
├─ bin/
│  └─ bm.js                          # bm 命令入口（package.json 的 bin.bm；npm link 后全局可用 bm generate）
├─ bookmarks/                         # 书签源（Obsidian 兼容）
│  ├─ BM.md                           # 根目录书签
│  └─ <文件夹>/BM.md                  # 子文件夹书签（可多层嵌套）
├─ config/                            # 可放多个配置文件；每次生成只使用其中一个
│  ├─ config.yaml                     # 默认使用的配置文件（完整键）
│  └─ config.default.yaml             # 最初的配置文件（完整默认值 + 注释，保留）
├─ src/
│  ├─ generator/                      # Node.js 生成器
│  │  ├─ index.js                     # 入口：流程编排、退出码
│  │  ├─ config.js                    # 读取 + 严格校验（无缺省值）
│  │  ├─ logger.js                    # 四级日志、计数、终端输出
│  │  ├─ scanner.js                   # 目录递归、直属 BM.md、自然排序
│  │  ├─ parser.js                    # BM.md 条目解析与容错
│  │  ├─ sorter.js                    # Windows 式自然排序 / 拼音排序键
│  │  └─ builder.js                   # 写页面与 data/*.js
│  └─ web/                            # 浏览器端源码（与 dist/ 静态部分 1:1 对应）
│     ├─ index.html                   # 导航页
│     ├─ log.html                     # 日志页
│     ├─ bookmarks.html               # 书签浏览页壳
│     └─ assets/
│        ├─ css/
│        │  ├─ base.css               # 主题变量、基础样式（三页共用）
│        │  ├─ index.css
│        │  ├─ log.css
│        │  └─ bookmarks.css
│        ├─ js/
│        │  ├─ theme.js               # 主题初始化（light / dark / system）
│        │  ├─ index.js               # 导航页脚本
│        │  ├─ log.js                 # 日志页脚本
│        │  └─ bookmarks/             # 书签浏览页 SPA
│        │     ├─ app.js              # 入口（IIFE）
│        │     ├─ router.js           # hash 路由
│        │     ├─ tree.js             # 左侧目录树
│        │     ├─ search.js           # 查询解析 / 匹配 / 评分
│        │     └─ list.js             # 列表渲染 / 分页 / 高亮
│        └─ img/
│           └─ defaultfavicon.png     # 默认书签图标（唯一源文件）
├─ dist/                              # 生成产物（提交主分支）
│  ├─ index.html                      # 常驻（不随生成重建）
│  ├─ log.html                        # 常驻（不随生成重建）
│  ├─ bookmarks.html                  # 每次成功生成写出
│  ├─ assets/                         # 与 src/web/assets 对应
│  │  ├─ css/
│  │  ├─ js/
│  │  └─ img/defaultfavicon.png
│  └─ data/
│     ├─ bookmarks.js                 # 书签数据（成功时更新）
│     ├─ meta.js                      # 元数据（每次尝试更新）
│     └─ logs.js                      # 日志明细（每次尝试更新）
├─ docs/
│  ├─ requirements.md                 # 需求清单
│  ├─ structure.md                    # 本文件
│  ├─ configuration.md                # 配置说明
│  ├─ usage.md                        # 使用说明
│  └─ maintenance.md                  # 维护说明
├─ specs/
│  └─ git-commit.spec.md              # Git 提交约束（type 英文、project+中文 subject、不擅自提交/重写历史）
├─ tests/                             # 测试（node --test）
├─ package.json
├─ package-lock.json
├─ .gitignore                         # 忽略 node_modules 等；不忽略 dist/
└─ README.md
```

## 2. 顶层目录与文件职责

| 路径 | 职责 | 是否提交主分支 | 说明 |
|---|---|---|---|
| `.github/workflows/publish.yml` | CI 构建与发布 | 是 | 推送触发、生成、提交 `dist/`、同步 `gh-pages` |
| `.github/scripts/publish.sh` | CI 发布脚本 | 是 | 主分支与 `gh-pages` 同步规则；自动提交信息遵循 `specs/git-commit.spec.md` |
| `bin/bm.js` | `bm` 命令入口 | 是 | `package.json` 的 `bin.bm`；`npm link` 后提供 `bm generate [--config]`、`--help`、`--version` |
| `bookmarks/` | 书签源 | 是（真实文件，仅 `BM.md` 与 `.gitkeep`） | 本地可用 Windows 目录联接（junction）指向 Obsidian 书签目录；Git 中不提交 symlink；`.gitignore` 只放行任意层级的 `BM.md` 与 `.gitkeep`，其余文件/目录忽略 |
| `config/` | 配置 | 是 | 可存放多个配置文件，每次生成只使用其中一个；默认 `config.yaml`，见第 5 节 |
| `src/generator/` | 生成器源码 | 是 | Node.js；运行依赖为 YAML 解析库 |
| `src/web/` | 浏览器端源码 | 是 | HTML、CSS、经典脚本（IIFE）、默认图标 |
| `dist/` | 生成产物 | 是 | `gh-pages` 分支根目录与最新 `dist/` 保持一致 |
| `docs/` | 项目文档 | 是 | 需求、结构、配置、使用、维护 |
| `specs/` | 约束文档 | 是 | `git-commit.spec.md`：Git 提交约束（优先级、中文规范格式、不擅自提交/重写历史） |
| `tests/` | 测试 | 是 | 覆盖解析、校验、排序、构建与写入规则 |
| `package.json` / `package-lock.json` | Node 项目清单与依赖锁定 | 是 | 提供 `npm run generate` 等脚本 |
| `.gitignore` | Git 忽略规则 | 是 | 只忽略依赖与临时文件，不忽略 `dist/` |

## 3. src/generator 模块职责

| 模块 | 职责 |
|---|---|
| `index.js` | CLI 入口：串联配置读取、扫描、解析、构建；以退出码区分成功与 FATAL，供 CI 选择提交策略 |
| `config.js` | 每次只读取一个配置文件：未指定时读 `config/config.yaml`，可通过命令行参数（`--config <路径>`）指定其他单个配置文件；严格校验，不内置缺省值、不做缺省合并；所选配置缺文件、YAML 语法错误、缺键、类型非法、取值非法、未知键均按 FATAL「配置错误」处理；默认 `config.yaml` 缺失时不回退到 `config.default.yaml` |
| `logger.js` | 收集 INFO / WARN / ERROR / FATAL 四级日志及计数；每条记录含级别、来源文件、条目、消息、行号、时间；同时输出到终端 |
| `scanner.js` | 校验书签根目录；递归扫描子文件夹；每个文件夹只识别直属 `BM.md`；缺 `BM.md` 记录 ERROR 并跳过自身、继续子文件夹；非 `BM.md` 文件与空目录按 IGNORE 不记录；子文件夹显式自然排序 |
| `parser.js` | 解析 `BM.md` 条目：title、URL 三种写法、tag 行与前缀剥离、描述、`<img>` 图标、重复项处理及对应 WARN / ERROR |
| `sorter.js` | Windows 资源管理器式自然排序；中文标题拼音排序键（用于搜索同分排序） |
| `builder.js` | 组装书签树与数据 JS；按第 4 节规则写出页面与数据文件；执行静态资源同步与 FATAL 分支 |

## 4. 生成产物的写入规则

### 4.1 写入时机

| 输出路径 | 成功生成 | FATAL | 说明 |
|---|---|---|---|
| `index.html`、`log.html` | 仅在源文件有变化时同步 | 不写（仅缺失时补拷） | 常驻静态页面，不重建 |
| `assets/**` | 仅在源文件有变化时同步 | 不写（仅缺失时补拷） | 由 `src/web/assets/**` 同步，见 4.2 |
| `bookmarks.html` | 写 | 不写 | 保留上次成功版本 |
| `data/bookmarks.js` | 写 | 不写 | 保留上次成功版本 |
| `data/meta.js` | 写 | 写 | 元数据 |
| `data/logs.js` | 写 | 写 | FATAL 时仅含 FATAL 记录 |

### 4.2 静态资源同步规则（已定稿：成功时自动同步）

- `src/web/` 与输出目录的静态部分按 1:1 对应：`src/web/index.html` → `<output_dir>/index.html`，`src/web/assets/img/defaultfavicon.png` → `<output_dir>/assets/img/defaultfavicon.png`。
- 只有**成功生成**才执行同步：目标不存在或内容不同才写入，内容相同直接跳过（不改内容也不改修改时间）。因此 `src/web/` 未改动时，重复生成实际只写 `bookmarks.html` 与 `data/*.js`。
- **FATAL 不执行同步**，只写 `data/meta.js`、`data/logs.js`。
- 缺失兜底：若输出目录连常驻壳都没有（首次生成或更换了 `output_dir`），先只补拷缺失的常驻壳与资源，再写失败报告，保证失败时也能打开导航页与日志页。
- `output_dir` 可配置：相对路径以仓库根目录为基准，也可写绝对路径；新输出目录在成功生成后得到完整静态壳。

### 4.3 数据文件与默认图标

- 数据目录为 `dist/data/`：`bookmarks.js`（书签数据，文件名在设计中确定）、`meta.js`（元数据）、`logs.js`（日志明细）。
- 数据采用独立 JS 包装文件，通过 `<script>` 标签以相对路径加载，不使用 `fetch` 读取本地 JSON。
- 默认书签图标源文件为 `src/web/assets/img/defaultfavicon.png`（由仓库根目录移入），输出副本为 `dist/assets/img/defaultfavicon.png`。

## 5. 配置文件放置

| 文件 | 角色 | 何时被读取 |
|---|---|---|
| `config/config.yaml` | 默认使用的配置文件；所有键必填，缺失或非法按 FATAL「配置错误」终止 | 未指定其他配置文件时（默认） |
| `config/config.default.yaml` | 最初的配置文件；包含完整默认值与注释，保留在仓库中；不自动读取、不自动合并 | 仅当被显式选定为本次配置时 |
| `config/<其他>.yaml` | 可选的其他配置文件，按需自建 | 仅当被指定为本次配置时 |

- `config/` 下允许存放多个 YAML 配置文件，但每次生成只使用一个：未指定时为 `config/config.yaml`，可通过命令行参数 `--config <路径>` 指定其他单个配置文件。
- 不做多文件合并：`config.default.yaml` 不会作为缺省值自动补入其他配置；所选配置缺字段仍按 MNT-03 触发 FATAL「配置错误」。
- 默认的 `config/config.yaml` 缺失时直接按 FATAL「配置错误」终止，不回退到 `config.default.yaml`。
- `tag_prefix` 为扁平字符串：非空（如 `"BM"`）表示启用前缀；`""` 或留空（`null`）表示无前缀。非空时不得含 `/` 或空白字符，固定 `/` 分隔、区分大小写。
- 配置项说明见后续的 `docs/configuration.md`。

## 6. CI 触发与发布（publish.yml）

- 触发条件：推送到主分支且改动涉及 `bookmarks/**`、`src/**` 或 `config/**`；只改 `dist/` 不触发。
- 需 `contents: write` 权限，允许 Actions 提交并推送主分支。
- 成功：提交并推送 `dist/` 的变更（仅变化时）到主分支，并以 `dist/` 根目录全量同步 `gh-pages`。
- FATAL：主分支 `dist/` 与 `gh-pages` 中只更新 `data/meta.js`、`data/logs.js`，页面与书签数据保留上次成功版本。
- 首次发布由 workflow 初始化 `gh-pages`（含常驻导航页、日志页、静态资源与初始数据）。
- 使用 `GITHUB_TOKEN` 推送不会递归触发 workflow。
- 自动提交信息遵循 `specs/git-commit.spec.md`：`chore(MyBookmarks.dist): … [skip ci]`、`chore(MyBookmarks.publish): … [skip ci]`（中文 subject、总长 ≤ 72 字符）。

## 7. 当前落地状态（2026-12-27）

已全部落地：

- 文档：`docs/requirements.md`、`docs/structure.md`（本文件）、`docs/configuration.md`、`docs/usage.md`、`docs/maintenance.md`、`README.md`
- 约束文档：`specs/git-commit.spec.md`（Git 提交规范；CI 自动提交信息已同步为规范中文格式）
- 配置：`config/config.yaml`（默认使用，`tag_prefix` 取 `_BM` 以匹配实际书签 `#_BM/...`）、`config/config.default.yaml`（最初完整配置，当前 `tag_prefix: "_BM"`，不自动读取/合并）
- 命令行入口：`bin/bm.js`（`package.json` `bin.bm`，`bm generate [--config <路径>]`、`bm --help`、`bm --version`）
- 生成器：`src/generator/{index,config,logger,scanner,parser,sorter,builder}.js`
- 浏览器端：`src/web/{index,log,bookmarks}.html` 与 `src/web/assets/{css,js,img}/**`
- 产物：`dist/` 初始成功产物（由 `npm run generate` 生成，提交到主分支）
- 测试：`tests/unit/*.test.js`（含配置、日志、解析、扫描、搜索、集成、发布模拟与提交信息规范、工作流、忽略规则、`bm` 入口）、`tests/e2e/site.test.js`、`tests/helpers.js`
- CI：`.github/workflows/publish.yml` 与 `.github/scripts/publish.sh`（发布脚本可本地模拟测试）
- 工程：`package.json`、`package-lock.json`、`.gitignore`
- `bookmarks/`：通过目录联接（junction）指向本地 Obsidian 书签目录；Git 中呈现为真实文件（`core.symlinks=false`），不提交 symlink

## 8. 已确认的实现约定（原待确认事项）

- 常驻页面站点级配置：在 `meta.js` 中增加站点级附加字段 `site_title`、`theme`、`default_search_scope`、`page_size`、`search_weights`（与 META-09 的九个必填字段并存）；FATAL 时沿用上次成功 `meta.js` 中的站点级字段。
- 配置错误时 `output_dir` 不可知：FATAL 的 `meta.js`、`logs.js` 固定写入 `<repoRoot>/dist/data/`，并按缺失兜底补拷常驻导航页、日志页与静态资源。
- 上述约定及搜索排序、URL 去重、成功状态值等设计细节的完整清单见 `docs/maintenance.md` 的“假设与设计决策”。
