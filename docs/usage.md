# 使用说明

## 1. 生成站点

```bash
npm ci
npm link                                           # 一次性：注册 bm 命令（撤销：npm unlink -g mybookmarks）
bm generate                                        # 使用 config/config.yaml
bm generate --config config/other.yaml             # 指定其他单个配置
bm --help                                          # 帮助
bm --version                                       # 版本

# 兼容写法（不依赖全局 bm 命令）
npm run generate                                   # 使用 config/config.yaml
npm run generate -- --config config/other.yaml     # 指定其他单个配置
node src/generator/index.js generate --config config/other.yaml
npx --no-install bm generate                       # 在仓库目录及子目录内可用（未 npm link 时）
```

- `bm generate` 默认使用仓库内的 `config/config.yaml`（与执行时所在目录无关）；`--config` 的相对路径按当前工作目录解析，从仓库外调用时请使用绝对路径或先进入仓库目录。
- `--help`/`-h`/`help` 输出帮助，`--version`/`-v` 输出版本；省略 `generate` 子命令时仍按旧行为执行生成，未知子命令/参数返回退出码 1 并输出用法。
- 成功：退出码 0，终端输出 INFO/ERROR 等日志与汇总；写入 `dist/bookmarks.html`、`dist/data/{bookmarks,meta,logs}.js`，并按需同步常驻页面与静态资源。
- FATAL：退出码 1，终端输出 `[FATAL] …`；保留上次成功的页面与书签数据，仅更新 `dist/data/meta.js` 与 `dist/data/logs.js`；`logs.js` 仅含 FATAL 记录。

## 2. 书签源 `BM.md` 格式

- 书签根目录默认 `bookmarks/`，递归扫描全部子文件夹；**目录节点名以文件夹名为准**，根目录显示 `/`，不采用 `BM.md` 一级标题。
- 每个文件夹只识别其直属的 `BM.md`，`##` 二级标题为一个书签条目的 title（`###` 及更深标题属于描述内容；代码围栏内的 `##` 不会被当作条目）。
- YAML frontmatter（文件开头 `---` 到 `---`）与第一个 `##` 之前除 URL 外的内容被忽略。

### 2.1 条目结构

```markdown
## 条目标题
<img src="data:image/png;base64,iVBORw0KGgo...">   <!-- 可选图标，仅支持 <img>，多张取第一张 -->
<https://example.com/>                               <!-- URL：<url> / [text](url) / 裸 URL；仅允许 http/https -->
#BM/开源 #BM/工具                                   <!-- tag 固定一行，Obsidian #tag 语法 -->

描述第一行（URL 与 tag 行之后、下一个 ## 之前的全部正文）
描述第二行
```

### 2.2 解析与容错规则

| 场景 | 级别 | 行为 |
|---|---|---|
| 根目录不存在 / 不可读 / 不是文件夹 | FATAL | 终止生成，保留上次成功产物 |
| 配置缺失、YAML 错误、缺键、类型/取值非法、未知键 | FATAL | 终止生成 |
| 读写失败、未捕获异常 | FATAL | 终止生成 |
| 文件夹缺少 `BM.md`（含根目录，且该文件夹有子文件夹） | ERROR | 跳过该文件夹自身，继续递归子文件夹；子文件夹挂到最近的上级有效目录（根目录始终保留为 `/` 容器） |
| 非 `BM.md` 文件；既无 `BM.md` 又无子文件夹的空目录 | IGNORE | 忽略且不记录、不计数 |
| 条目缺少 title（空 `##` 或第一个 `##` 前出现孤立 URL） | ERROR | 跳过该条目 |
| 条目缺少 URL，或 URL 协议不是 http/https / 无法解析 | ERROR | 跳过该条目 |
| 条目出现多个 URL | WARN | 取第一个可用 URL，其余忽略 |
| 缺 tag 行 | WARN | 仍解析，`tags` 为空 |
| 描述为空 | WARN | 仍解析，页面不渲染描述行 |
| 启用 tag 前缀但 tag 无该前缀（含大小写不符） | WARN | 该 tag 原样解析 |
| 多个 `<img>` 图标 | WARN | 只取第一张 |
| `<img>` 缺少 src 或 src 不是 `data:image/...;base64,...` / http(s) | WARN | 忽略图标（使用默认图标）；Markdown 图片语法 `![…](…)` 不当作图标，也不产生该警告 |
| 重复 title（忽略大小写）或重复 URL（忽略大小写、协议、开头 `www.`、末尾 `/`） | WARN | 全库范围内保留第一个，后续条目跳过 |
| 每个成功处理的文件夹（含 `BM.md`） | INFO | 记录一条形如 `目录 开源社区 有 12 个书签` 的日志（根目录显示 `/`） |

每个条目在 `BM.md` 中的书写顺序即页面展示顺序；子文件夹按 Windows 资源管理器式自然排序（名称升序、数字按数值、中英文规则由 `Intl.Collator('zh-CN', numeric)` 显式实现，跨环境一致）。

统计口径：`total_bookmarks` 为成功解析（且非重复）的书签条目数；`tag_count` 为剥离前缀后的标准 tag 去重数（精确字符串去重）。

## 3. 页面与操作

### 3.1 导航页 `index.html`

- 搜索栏：输入后按回车或点击“搜索”触发，跳转书签浏览页并定位根目录 `/`、搜索范围固定为“整个”；输入过程不自动搜索。“清空”清空输入。
- “浏览书签”按钮进入 `bookmarks.html`；“查看日志”/导航链接进入 `log.html`。
- 仪表盘展示：总书签数、标签数、状态标记、本次页面生成时间（`last_success_time`）、最后一次尝试生成时间（`last_attempt_time`），时间格式 `YYYY-MM-DD HH:mm:ss`（UTC+8）。
- 状态标记：无 FATAL 时显示 `ERROR n` 与 `WARN n`，分别链接 `log.html#level=ERROR` / `log.html#level=WARN`；存在 FATAL 时只显示“生成失败”，链接 `log.html#level=FATAL`，统计与时间保留上次成功值，仅 `last_attempt_time` 更新。
- 快捷键：页面加载后自动聚焦搜索框；按 `/` 聚焦搜索框；按 `Esc` 清空输入。

### 3.2 书签浏览页 `bookmarks.html`

- 左侧可展开目录树（每个节点显示**直属**书签数，0 也显示；不统计后代），顶部搜索栏 + 搜索范围下拉框 + 主内容区。
- 主内容区只显示当前文件夹的直属子文件夹与直属书签（不含子文件夹内书签），先子文件夹后书签；没有“返回上一级”控件。
- 单条书签：首行 `[图标] [TITLE 超链接]`，下方 `[#TAG …]`、`[DESC]`。TITLE 在新标签页打开；点击 `#tag` 触发该 tag 的精确搜索（`#tag`，保持当前目录与搜索范围）；无描述不渲染描述行；无图标或图标加载失败使用默认图标；列表不显示 URL。
- 有效目录（有 `BM.md`）既无直属书签也无直属子文件夹时显示空提示。
- 搜索范围（`scope`）：
  - `current` 当前文件夹（含子文件夹，默认，除非配置 `default_search_scope` 指定其他）；
  - `all` 整个（从根目录开始）；
  - `current_only` 不含子文件夹（仅当前文件夹直属书签）。
  - 切换范围会更新 URL 并重新执行当前搜索（页码重置为 1）。
- 搜索触发：按回车或点击“搜索”；空查询进入搜索模式并显示空状态（不显示全部条目）；“清空”/`Esc` 清空输入并回到目录视图。
- 搜索结果分页：每页条数取配置 `page_size`；页码写入 URL hash，刷新/复制 URL 可恢复目录、搜索条件、范围与页码。
- 高亮：title / tag / 描述中出现的匹配关键词高亮；仅 URL 命中（title 与 tag 均未命中）时高亮整个 TITLE。
- 快捷键：加载后自动聚焦搜索框；`/` 聚焦；`Esc` 清空搜索；窄屏（≤ 880px）目录树变为抽屉，可用左上角按钮/遮罩/`Esc` 收起；滚动超过 300px 显示“返回顶部”按钮。

### 3.3 URL hash 格式

```text
#dir=<encodeURIComponent(目录id)>&q=<encodeURIComponent(查询)>&scope=<current|all|current_only>&page=<页码>
```

- `dir`：目录 id（根目录 `/`，子目录形如 `/Alpha 2`、`/Parent/Child`）；缺省为 `/`，不存在时回退到 `/`。
- `q`：存在即进入搜索模式（`q=` 为空表示空查询，显示空状态）；缺省表示目录视图。
- `scope`：缺省取配置 `default_search_scope`。
- `page`：仅大于 1 时写入，非法值回退为 1。

### 3.4 日志页 `log.html`

- 展示最近一次尝试的全部日志（INFO / WARN / ERROR / FATAL；IGNORE 不记录）。FATAL 时 `logs.js` 仅含 FATAL。
- 每条日志包含六项字段：级别、来源文件、条目、消息、行号、时间（文件级/文件夹级日志行号显示 `—`，对应数据中的 `0`）。
- 默认按级别分组（FATAL → ERROR → WARN → INFO）；可切换“按文件分组”；可按级别筛选；状态写入 hash（`#level=ERROR`、`#group=file`），导航页状态链接通过 `#level=…` 直接定位对应级别。
- 页面较长时右下角提供“返回顶部”按钮。

## 4. 搜索语法

| 输入 | 含义 |
|---|---|
| `git` | 在 title、tag、url 三字段中做不区分大小写的子串匹配（描述不参与） |
| `title:GitHub` | 只在 title 中匹配子串 |
| `tag:开源` | 只在 tag 中匹配子串（基于剥离前缀后的标准 tag） |
| `url:github` | 只在 url 中匹配子串 |
| `#开源` | 整标签精确匹配（不区分大小写），不匹配“开源工具”，也不匹配无该 tag 的条目；等价于 `tag:#开源` |
| `tag:开源 github` | 多关键词空格分隔、AND 组合；不同关键词可命中不同字段 |
| `github.com` | 普通关键词；URL 匹配忽略协议（http/https）与开头 `www.`，因此命中 `https://www.github.com/...` |
| `url:https://www.github.com` | 查询侧同样忽略协议与开头 `www.` |
| `$git` | 不使用 `$` 语法，`$` 按普通字符匹配 |

- 相关度得分 = 每个关键词命中字段的权重之和（默认 title 3 / tag 2 / url 1，多字段命中累加，多关键词累加）。
- 同分按标题升序（`Intl.Collator('zh-CN')`，中文按拼音）；仍相同则保持候选顺序（目录树先序 + 文件内书写顺序）。
- 搜索范围：`current` 与 `all` 收集当前目录（或根目录）子树的书签；`current_only` 仅收集当前目录直属书签。

## 5. 本地访问与离线

- 可直接双击 `dist/index.html`（`file://`）使用全部功能；也可用本地静态服务器访问（如 `python -m http.server 8080 --directory dist`）。
- 页面只通过相对路径加载本地 CSS/JS/图片与 `data/*.js`（JS 包装数据，不使用 `fetch`），无外部 CDN、字体、脚本等网络依赖，断网可用。

## 6. 书签同步与发布速览

- 本地把 Obsidian 书签目录通过 Windows 目录联接（junction）挂到 `bookmarks/`，Git 提交真实文件而非 symlink。
- 推送到 `main` 且涉及 `bookmarks/**`、`src/**`、`config/**` 时，GitHub Actions 自动生成、提交 `dist/` 到主分支并同步 `gh-pages`。详细要求与一次性设置见 [docs/maintenance.md](maintenance.md)。
