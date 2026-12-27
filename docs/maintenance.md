# 维护说明

## 1. 架构总览

纯静态站点 + Node.js 生成器，无后端。生成器读取书签与配置，输出常驻页面、书签浏览页与 JS 包装数据；浏览器端用经典脚本（IIFE）+ hash 路由在本地完成浏览与搜索。

**命令行入口**：`bin/bm.js`（`package.json` 的 `bin.bm`，shebang `#!/usr/bin/env node`）转调 `src/generator/index.js#main`；支持 `bm generate [--config <路径>]`、`bm --help`、`bm --version`，并兼容省略 `generate` 的旧调用（`npm run generate`、`node src/generator/index.js`）。`npm link` 会在 npm 全局目录生成 `bm` / `bm.cmd` / `bm.ps1` 三个 shim，之后可在任意目录执行 `bm generate`；撤销用 `npm unlink -g mybookmarks`。

### 1.1 生成器模块（`src/generator/`）

| 模块 | 职责 |
|---|---|
| `index.js` | CLI 入口与流程编排：`--config` 解析、读取配置 → 扫描 → 解析 → 成功构建；捕获所有异常/配置错误/读写失败，输出 FATAL 并写失败报告；退出码 0 成功 / 1 FATAL |
| `config.js` | 每次只读取单个 YAML 配置并严格校验（无缺省值、无合并、未知键报错）；失败抛 `ConfigError`（统一前缀“配置错误：”） |
| `logger.js` | 四级日志容器与计数；每条记录固定六字段 `level/file/item/message/line/time`；`time` 为 UTC+8 的 `YYYY-MM-DD HH:mm:ss`；一旦出现 FATAL 清空此前记录且之后只保留 FATAL |
| `scanner.js` | 校验书签根目录；递归扫描子文件夹并按自然排序显式排序子文件夹；只识别直属 `BM.md`；子级符号链接/目录联接不跟随 |
| `parser.js` | 解析 `BM.md`：跳过 frontmatter；`##` 条目分块；头部识别 `<img>` / URL / 整行 tag；多行描述；前缀剥离；重复 title/URL 去重；协议白名单与图标 src 校验；产出条目与 WARN/ERROR |
| `sorter.js` | 文件夹名称自然排序（`Intl.Collator('zh-CN', {numeric:true, sensitivity:'base'})` + 码位回退）；标题拼音排序 |
| `builder.js` | 生成 `data/*.js` 包装；成功时两阶段提交（先全部写临时文件，再逐个重命名）写常驻页面/资源（仅变化时）、`bookmarks.html`、`data/*.js`；FATAL 时仅写 `meta.js`/`logs.js` 并在缺失时补拷常驻页面与资源 |

### 1.2 浏览器端（`src/web/`，同步到 `dist/`）

| 文件 | 职责 |
|---|---|
| `index.html` + `assets/js/index.js` | 导航页（常驻）：仪表盘、状态链接、搜索跳转到书签浏览页根目录/全库、`/` 与 `Esc` 快捷键 |
| `log.html` + `assets/js/log.js` | 日志页（常驻）：按级别/文件分组、级别筛选、hash 定位、回到顶部 |
| `bookmarks.html` | 书签浏览页壳（成功生成时写出） |
| `assets/js/bookmarks/router.js` | hash 路由解析/构建（UMD，可被 Node 单测） |
| `assets/js/bookmarks/search.js` | 查询解析、匹配、评分、排序、范围收集、高亮关键词提取（UMD，可被 Node 单测） |
| `assets/js/bookmarks/tree.js` | 左侧目录树 DOM 渲染（展开/收起、直属计数、选中态） |
| `assets/js/bookmarks/list.js` | 书签条目/子文件夹卡片/空状态/分页 DOM 渲染与高亮（仅用 DOM API 写入数据，避免 XSS） |
| `assets/js/bookmarks/app.js` | SPA 主导航与状态管理、目录/搜索渲染、范围切换、抽屉、回到顶部、快捷键 |
| `assets/js/theme.js` | 在 `<head>` 中读取 `meta.theme` 应用主题并监听系统主题变化 |
| `assets/css/*.css` | 主题变量与三页样式、响应式与 `prefers-reduced-motion` |
| `assets/img/defaultfavicon.png` | 默认书签图标（唯一源文件） |

### 1.3 产物与数据格式（`dist/`）

- 常驻页面：`index.html`、`log.html`、`assets/**`（仅缺失或内容变化时写入）；`bookmarks.html` 每次成功生成写出。
- `data/bookmarks.js`：`window.MyBookmarks.data = { generated_at, root_id: '/', folders: { [id]: { id, name, parent_id, children: [id...], bookmarks: [{ id, title, url, tags, desc, icon }] } } }`。目录 id 为路径（根 `/`，子目录 `/A/B`）；缺少 `BM.md` 的目录不进入 `folders`，其有效后代挂到最近的上级有效目录。
- `data/meta.js`：`window.MyBookmarks.meta = { … }`。必填九个字段（META-09）：`status`（成功为 `"success"`，FATAL 为 `"failed"`）、`fatal_count`、`error_count`、`warn_count`、`info_count`、`total_bookmarks`、`tag_count`、`last_success_time`、`last_attempt_time`；另含站点级附加字段：`site_title`、`theme`、`default_search_scope`、`page_size`、`search_weights`（FATAL 时沿用上次成功值）。
- `data/logs.js`：`window.MyBookmarks.logs = { attempt_time, records: [{ level, file, item, message, line, time }] }`；FATAL 时 `records` 仅含 FATAL。
- 数据文件均为独立 JS 包装文件，由页面通过相对路径 `<script>` 加载，不使用 `fetch` 读取 JSON。

### 1.4 写入规则

| 输出 | 成功 | FATAL |
|---|---|---|
| `index.html`、`log.html`、`assets/**` | 缺失或内容变化时写入（内容相同不改 mtime） | 不写；仅缺失时补拷（失败报告仍可打开） |
| `bookmarks.html` | 写出 | 不写（保留上次成功版本） |
| `data/bookmarks.js` | 写出 | 不写（保留上次成功版本） |
| `data/meta.js` / `data/logs.js` | 写出 | 写出（仅这两个数据文件） |

- 配置错误导致 `output_dir` 不可知时，失败报告固定写入 `<仓库根目录>/dist/data/`，缺失兜底同样作用于 `dist/`。
- 成功写入使用两阶段提交：先写所有临时文件，全部成功后再逐个重命名，降低部分写入风险。

## 2. 安全与输入处理

- 仓库同步：`.gitignore` 仅跟踪 `bookmarks/` 下任意层级的 `BM.md` 与 `.gitkeep`（根目录与所有子文件夹均可），其余文件/目录（其他笔记、附件、`.obsidian/` 等）一律忽略、不进入 Git 仓库；本地 `bookmarks/` 可为 Windows 目录联接，Git 提交真实文件而非 symlink（`core.symlinks=false`）。
- 书签 URL 仅允许 `http://` / `https://`；其他协议（如 `javascript:`、`ftp:`）按无法解析记 ERROR 跳过。
- 图标 `<img>` 的 `src` 仅允许 `data:image/<type>;base64,...` 或 `http(s)://`；其余忽略并记 WARN。
- 页面渲染全部使用 `document.createElement` + `textContent`（除静态常量 SVG 外不使用 innerHTML 拼接数据），避免 XSS。
- 所有资源为本地相对路径；无外部网络依赖、无硬编码密钥。

## 3. CI 发布流程（`.github/workflows/publish.yml`）

- 触发：推送到 `main`，且变更路径匹配 `bookmarks/**`、`src/**` 或 `config/**`；仅修改 `dist/` 不触发；`GITHUB_TOKEN` 推送不会递归触发 workflow。
- 权限：`permissions: contents: write`；`concurrency` 串行化发布。
- 步骤：checkout（`fetch-depth: 0`，以获取 `gh-pages`）→ setup-node 22 + npm cache → `npm ci --omit=dev`（CI 仅需生成器运行依赖 `yaml`）→ `npm run generate`（捕获退出码 0/1 写入 `GITHUB_OUTPUT`，其他退出码直接失败）→ 配置 git 身份 → `bash .github/scripts/publish.sh "$GEN_STATUS"`。

### 3.1 发布脚本规则（`.github/scripts/publish.sh`）

| 生成结果 | 主分支 `main` | `gh-pages` |
|---|---|---|
| 成功（退出码 0） | 提交 `dist/` 全部变化（仅变化时） | 根目录全量同步为最新 `dist/`（删除旧文件中不再存在的内容） |
| FATAL（退出码 1），远端已有 `gh-pages` | 仅提交 `dist/data/meta.js`、`dist/data/logs.js` | 仅更新 `data/meta.js`、`data/logs.js`，其余文件保持上次成功版本 |
| FATAL（退出码 1），远端尚无 `gh-pages`（PUB-08） | 仅提交 `dist/data/meta.js`、`dist/data/logs.js` | 初始化 `gh-pages` 分支并写入当前 `dist/`（含生成器缺失兜底补拷的常驻导航页、日志页、静态资源与失败数据） |

- 内容未变化时不产生新提交（幂等）。
- 自动提交信息遵循 `specs/git-commit.spec.md`（type 英文、`project=MyBookmarks`、subject 中文祈使句、总长 ≤ 72 字符，末尾保留 `[skip ci]` 以跳过 CI）：

| 场景 | 分支 | 提交信息 |
|---|---|---|
| 成功 | `main` | `chore(MyBookmarks.dist): 更新生成的站点产物 [skip ci]` |
| FATAL | `main` | `chore(MyBookmarks.dist): 记录 FATAL 生成尝试 [skip ci]` |
| 成功 | `gh-pages` | `chore(MyBookmarks.publish): 全量同步站点到 gh-pages [skip ci]` |
| 首次 FATAL 初始化 | `gh-pages` | `chore(MyBookmarks.publish): 初始化 gh-pages 失败状态 [skip ci]` |
| 非首次 FATAL | `gh-pages` | `chore(MyBookmarks.publish): 更新 gh-pages 失败状态数据 [skip ci]` |

- 脚本只依赖 bash、git 与常见 coreutils，可在本地临时裸仓库中完整模拟（见 `tests/unit/publish-script.test.js`，同时断言上述提交信息符合规范且 ≤ 72 字符）。

### 3.2 一次性仓库设置

1. Settings → Pages：Source 选择 *Deploy from a branch*，Branch 选择 `gh-pages` / `(root)`；站点地址默认为 `https://<用户名>.github.io/<仓库名>/`（PUB-06，不使用自定义域名）。
2. Settings → Actions → General：Workflow permissions 允许 *Read and write permissions*（或确保 workflow 的 `contents: write` 生效）；主分支保护规则需允许 GitHub Actions 推送（PUB-09 备注）。
3. 推送涉及 `bookmarks/**`、`src/**`、`config/**` 的提交到 `main` 触发首次构建；本地 `git pull` 后可获得 Actions 提交的最新 `dist/`。

> 注意：`publish.yml` 的触发路径严格为 `bookmarks/**`、`src/**`、`config/**`。仅修改 `.github/` 下文件本身不会触发工作流，需随下一次三类路径变更一起触发（或先在 Actions 页面确认工作流已被识别）。

### 3.3 Git 提交约束（`specs/git-commit.spec.md`）

- **优先级**：`AGENTS.md` > 约束文件 `*.spec.md` > 会话提示词 > 模型默认行为。
- **不擅自提交**：仅当用户明确要求提交时才生成/执行 commit；变更过大时先建议拆分为多次提交并向用户说明。
- **不擅自回退/重写历史**：禁止执行 `git reset`、`git revert`、`git rebase -i`、`git commit --amend` 等操作；若发现历史提交需合并、拆分或回退，先输出方案（问题描述、建议操作、影响范围）待用户明确确认后再执行。
- **格式**：基于 Conventional Commits 1.0.0：`<type>(<project>.[optional scope]): <subject>`，破坏性变更在 type/scope 后加 `!`。
  - `type` 用英文：`feat`、`fix`、`refactor`、`perf`、`test`、`docs`、`style`、`build`、`ci`、`chore`、`revert`。
  - `project` 固定为 `MyBookmarks`；`scope` 可选（如 `generator`、`web`、`dist`、`publish`、`ci`、`docs`）。
  - subject / body / footer 用中文；subject 用祈使句现在时，首字母小写（英文开头时），句末无句号，总长 ≤ 72 字符（含 type/scope）。
  - Footer token：`BREAKING CHANGE`、`Refs`、`Closes`、`Note`；涉及 `// FIXME` / `// BUG` / `// HACK` 标记的代码禁止在 body 中声称已修复，应在 footer 用 `Note:` 说明。
- **CI 自动提交**：由 `.github/scripts/publish.sh` 生成，已按规范改为中文 subject（scope 为 `dist` / `publish`，见 §3.1 消息表；末尾 `[skip ci]` 为 CI 跳过标记）。
- **历史提交**：规范加入前的已有提交保持原样，不按规范重写历史。
- **示例**：

```text
feat(MyBookmarks.generator): 添加 bm 命令入口
fix(MyBookmarks.web): 修复移动端目录抽屉遮罩点击
docs(MyBookmarks): 同步 Git 提交约束文档
```

## 4. 测试

```bash
npm test               # 全部测试：node --test（无参自动发现 tests/**/*.test.js）
npm run test:unit      # tests/unit/*.test.js
npm run test:e2e       # tests/e2e/site.test.js（本机 Chrome/Edge）
```

- 环境：Node.js >= 20（实测 Node 24.14.0 / npm 11.9.0）、Windows 10 x64、Chrome（E2E 通过 `puppeteer-core` 驱动本机 Chrome；找不到时可设 `CHROME_PATH`，找不到浏览器时 E2E 自动跳过并标注 skip）。
- 发布脚本测试需要 Git Bash（`git` 与 `bash` 在 PATH 中）。
- 测试分层：
  - `tests/unit/config.test.js`：配置读取/严格校验/单文件语义/默认文件显式选用。
  - `tests/unit/logger.test.js`：时间 UTC+8、六字段、计数、FATAL 清空。
  - `tests/unit/sorter.test.js`：自然排序、拼音排序、确定性。
  - `tests/unit/scanner.test.js`：递归扫描、直属 BM.md、排序、图标/目录标记、错误。
  - `tests/unit/parser.test.js`：三种 URL、描述、tag 前缀、图标、重复项、协议、行号等。
  - `tests/unit/search-router.test.js`：搜索匹配/评分/排序/范围/hash 路由。
  - `tests/unit/generator.integration.test.js`：真实读写产物、常驻文件不重写、FATAL 保留、首次 FATAL 兜底、多配置、终端输出、CLI（含 `bin/bm.js` 的 `generate` 子命令、`--help`/`--version` 与错误参数）。
  - `tests/unit/publish-script.test.js`：本地裸仓库模拟发布脚本全部分支、幂等与提交信息规范（中文格式、`MyBookmarks` project、≤ 72 字符）。
  - `tests/unit/workflow.test.js`：工作流 YAML 结构、脚本语法与 `package.json` 的 `bin.bm` 声明。
  - `tests/unit/gitignore.test.js`：`bookmarks/` 仅跟踪 `BM.md` 与 `.gitkeep`，其余文件与目录被忽略。
  - `tests/e2e/site.test.js`：真实 Chrome 下的 file:// 与 HTTP 子路径页面交互（仪表盘、目录树、搜索、分页、范围、主题、减少动效、移动端抽屉、回到顶部、日志页、新标签页打开、离线请求检查）。
- E2E 截图输出到 `tests/artifacts/`（已被 `.gitignore` 忽略），包括 `e2e-index-light.png`、`e2e-bookmarks-dark.png`、`e2e-bookmarks-mobile-drawer.png` 等。

## 5. 假设与设计决策（追溯阶段 0 假设清单）

| 编号 | 事项 | 采用方案 | 影响/备注 |
|---|---|---|---|
| A-01 | 活动配置 `tag_prefix` 与实际数据一致性 | `config/config.yaml` 与 `config/config.default.yaml` 均使用 `tag_prefix: "_BM"` 以匹配真实书签 `#_BM/...` | 若实际意图是其他前缀，修改所选用配置后重新生成即可（不匹配的标签将原样保留并 WARN） |
| A-02 | 成功时 `meta.status` 取值未在需求中固定 | 采用 `"success"`（FATAL 为需求规定的 `"failed"`） | 页面仅以 `status==='failed'` 或 `fatal_count>0` 判定失败 |
| A-03 | 常驻页面如何取得站点级配置 | `meta.js` 追加 `site_title`、`theme`、`default_search_scope`、`page_size`、`search_weights`；FATAL 时沿用上次值 | 不改变 META-09 九个必填字段；首次 FATAL 无历史值时页面使用内置回退展示 |
| A-04 | 配置错误时 `output_dir` 不可知 | 失败报告固定写 `<repoRoot>/dist/data/`，并补拷缺失常驻页面/资源 | 可能创建默认 `dist/`；不会覆盖其他输出目录中的上次成功产物 |
| A-05 | 文件级/文件夹级日志的“行号”字段 | 数据中记 `0`，页面显示 `—`；每条记录始终具备六字段 | META-11 |
| A-06 | hash 路由参数格式 | `#dir=<目录>&q=<查询>&scope=<范围>&page=<页码>`（`q` 存在即搜索模式，`page>1` 才写出） | 设计与实现一致，`file://` 与 HTTP 均可用 |
| A-07 | 书签数据文件名 | `data/bookmarks.js`（属性 `window.MyBookmarks.data`） | structure.md §4.3 授权设计阶段确定 |
| A-08 | 重复 title/URL 判定 | title 去首尾空白后忽略大小写；URL 忽略大小写、协议、开头 `www.`、末尾 `/`；全库按扫描先序保留第一个 | 扫描先序：根 `BM.md` → 子文件夹自然序先序 |
| A-09 | tag 匹配与计数大小写 | 所有 tag 匹配（含 `#tag` 精确匹配）不区分大小写；`tag_count` 按标准 tag 精确字符串去重 | SRCH-05 / META-14 |
| A-10 | URL 与图标协议白名单 | 书签 URL 仅 `http/https`，其他协议 ERROR 跳过；图标仅 `data:image/*;base64` 或 `http(s)`，否则 WARN 并忽略 | 安全考虑；需求未要求其他协议 |
| A-11 | 日志页级别定位 | 导航页状态链接为 `log.html#level=ERROR|WARN|FATAL`；日志页支持 `level` 筛选与 `group=level|file` | 满足 PAGE-05 / META-11 |
| A-12 | 空查询搜索结果 | hash 中存在 `q=`（可为空）进入搜索模式，空查询显示空状态；清空/`Esc` 移除 `q` 回到目录视图 | SRCH-11 |
| A-13 | 搜索结果数量显示 | 按“未纳入范围”不显示结果总数；分页仅显示页码/上一页/下一页 | 搜索结果增强项不实现 |
| A-14 | 根目录 INFO 日志名称 | 根目录处理成功时使用 `/`：`目录 / 有 N 个书签` | SRC-02 |
| A-15 | 分页适用范围 | 仅搜索结果分页；目录列表不分页（展示当前目录全部直属书签） | MNT-05（100 条内） |
| A-16 | 标签点击后的搜索范围 | 点击 `#tag` 使用当前目录与当前搜索范围执行 `#tag` 精确搜索 | 范围选择器可见，用户可切换 |
| A-17 | 缺少 BM.md 的目录如何挂载后代 | 该目录不进入目录树；其有效后代挂到最近的上级有效目录（根目录始终作为 `/` 容器存在） | SRC-08 “跳过该文件夹自身，仍继续递归子文件夹” |
| A-18 | 搜索字段限定前缀大小写 | 仅识别小写 `title:`、`tag:`、`url:`；其余按普通关键词 | 与需求写法一致 |
| A-19 | 未提交/未推送与线上验证 | 本次交付生成 `dist/` 但未执行 `git commit/push`（需用户授权）；GitHub Actions 线上运行与 Pages 启用需用户推送并完成一次性设置后验证 | 本地已用裸仓库模拟发布脚本，线上运行属未验证项 |
| A-20 | 额外构建策略 | 仅全量生成；不实现增量生成与其他格式导出 | MNT-05 / MNT-06 |
| A-21 | Git 提交信息规范（`specs/git-commit.spec.md`） | CI 自动提交改为规范中文格式（project=`MyBookmarks`，scope=`dist`/`publish`，末尾保留 `[skip ci]`）；历史 3 个旧提交不重写 | 优先级 `AGENTS.md` > `*.spec.md` > 会话提示词 > 模型默认；未获用户明确要求不提交；不再使用英文旧提交信息 |

## 6. 故障处理

| 现象 | 排查与处理 |
|---|---|
| 终端出现 `[FATAL] 配置错误…`，导航页显示“生成失败” | 查看 `log.html` 或 `dist/data/logs.js` 的 FATAL 信息，核对所选配置是否缺失/有拼写错误/多余键；`config/config.yaml` 缺失时不会回退到 `config.default.yaml` |
| `书签根目录不存在或不可读` | 检查 `input_dir` 以及 Windows junction `bookmarks/` 是否有效（`dir bookmarks` 可查看联接目标） |
| 书签未出现在页面 | 确认该文件夹存在直属 `BM.md`（非 `bm.md`）、条目有 `##` 标题与 `http/https` URL；查看日志页 WARN/ERROR |
| 标签显示为 `_BM/xxx` 而非 `xxx` | 核对 `tag_prefix` 是否与实际标签前缀一致（区分大小写）；缺前缀的 tag 会原样保留并 WARN |
| 页面双击打开空白/资源缺失 | 确认 `dist/` 含 `index.html`、`assets/**`、`data/**` 且未被移动；重新运行 `npm run generate` 或手动触发一次构建 |
| Actions 无法推送主分支 | 检查仓库 Actions 权限（Read and write）与主分支保护规则是否允许 Actions 推送（PUB-09） |
| Pages 访问 404 | 检查 Settings → Pages 是否选择 `gh-pages` / `(root)`，以及 `gh-pages` 分支是否存在；首次发布由工作流在首次运行后创建 |
| E2E 测试全部 skip | 本机未找到 Chrome/Edge；设置 `CHROME_PATH` 指向浏览器可执行文件 |
| 发布脚本测试失败提示找不到 bash | 在 Windows 上需 Git Bash 并在 PATH 中（测试会自动 skip 如果 `bash --version` 失败） |
