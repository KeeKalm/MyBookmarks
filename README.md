# MyBookmarks

个人使用的书签站生成器：从 Obsidian 兼容的书签目录（`bookmarks/`）解析 `BM.md`，生成纯静态、可离线浏览与搜索的书签网站，并支持通过 GitHub Actions 自动发布到 GitHub Pages 项目页面。

## 特性

- 数据源：`bookmarks/` 下任意层级文件夹中的 `BM.md`；`##` 二级标题为条目标题，支持 `<url>` / `[text](url)` / 裸 URL、整行 `#tag`、可选 `<img>` 图标与多行描述；YAML frontmatter 与 `#` 一级标题被忽略。
- 静态产物：导航页 `index.html`、书签浏览页 `bookmarks.html`（SPA）、日志页 `log.html`；hash 路由、经典脚本 IIFE、JS 包装数据文件；`file://` 直接打开与本地静态服务器等效；完全离线、无外部 CDN/字体/脚本。
- 搜索：title / tag / url 三字段（描述不参与）；`title:` / `tag:` / `url:` 字段限定；`#标签` 整标签精确匹配；多关键词空格分隔按 AND；相关度权重默认 3/2/1 且多字段累加，同分按标题升序（中文按拼音）；范围支持当前文件夹（含子文件夹）/ 整个 / 不含子文件夹；每页条数可配。
- 日志与失败保留：`INFO < WARN < ERROR < FATAL` 四级；FATAL 时终止生成、保留上次成功的页面与书签数据，仅更新 `data/meta.js` 与 `data/logs.js`，导航页只显示“生成失败”。
- 主题与体验：`light` / `dark` / `system` 主题；窄屏目录树折叠为抽屉；遵循 `prefers-reduced-motion`；搜索框自动聚焦、`/` 聚焦、`Esc` 清空；目录树显示直属书签数；返回顶部按钮。

## 环境要求

- Node.js >= 20（开发与测试使用 Node 24，CI 使用 Node 22）
- 浏览器兼容基线：Windows 上的 Google Chrome
- E2E 测试需要本机 Chrome 或 Edge（`puppeteer-core` 不会下载浏览器，可用 `CHROME_PATH` 环境变量指定可执行文件）
- 本地模拟发布脚本测试需要 Git Bash（Windows）

## 快速开始

```bash
npm ci
npm link             # 一次性：注册全局 bm 命令（写入 npm 全局目录；撤销：npm unlink -g mybookmarks）
bm generate          # 读取 config/config.yaml，生成到 dist/（也可继续用 npm run generate）
bm generate --config config/other.yaml
bm --help
bm --version
npm test             # 运行全部单元 + 集成 + E2E 测试（E2E 需要本机 Chrome/Edge）
```

**命令行入口**（`bin/bm.js`，由 `package.json` 的 `bin.bm` 声明）：

| 命令 | 说明 |
|---|---|
| `bm generate [--config <路径>]` | 生成站点；`npm link` 后在任意目录可用（默认配置按仓库位置解析，`--config` 相对路径按当前目录解析，也可写绝对路径） |
| `bm --help` / `bm --version` | 显示帮助 / 版本 |
| `node src/generator/index.js [generate] [--config <路径>]` | 不依赖全局链接的等价调用（省略 `generate` 保持旧行为） |
| `npx --no-install bm generate` / `npm exec -- bm generate` | 未执行 `npm link` 时，在仓库目录及其子目录内可用的临时调用（仍带 npx/npm 字样） |
| `npm run generate -- [--config <路径>]` | 兼容原有 npm 脚本调用 |

生成后可直接双击打开 `dist/index.html`，或启动本地静态服务器：

```bash
python -m http.server 8080 --directory dist
# 浏览器访问 http://localhost:8080/index.html
```

使用其他配置文件（每次生成只读取一个配置文件，不做多文件合并）：

```bash
bm generate --config config/other.yaml
# 等价写法：npm run generate -- --config config/other.yaml
```

## 目录结构

```text
MyBookmarks/
├─ .github/
│  ├─ workflows/publish.yml     # CI：生成 → 提交 dist → 同步 gh-pages
│  └─ scripts/publish.sh        # 发布脚本（可本地模拟测试）
├─ bin/bm.js                    # bm 命令入口（package.json 的 bin.bm）
├─ bookmarks/                   # 书签源（Obsidian 兼容 BM.md；本地可为 Windows 目录联接）
├─ config/
│  ├─ config.yaml               # 默认使用的配置文件（所有键必填）
│  └─ config.default.yaml       # 最初的完整配置（保留，不自动读取/合并）
├─ src/
│  ├─ generator/                # Node.js 生成器（index/config/logger/scanner/parser/sorter/builder）
│  └─ web/                      # 浏览器端源码（HTML、CSS、经典脚本 IIFE、默认图标）
├─ dist/                        # 生成产物（提交主分支；gh-pages 根目录与其一致）
├─ docs/                        # 需求、结构、配置、使用、维护文档
├─ specs/                       # 约束文档（git-commit.spec.md）
├─ tests/                       # node --test 测试（unit + e2e）
├─ package.json / package-lock.json
└─ .gitignore
```

## 当前默认配置说明

- 默认读取 `config/config.yaml`，其 `tag_prefix` 为 `_BM`，用于匹配本仓库实际书签中的 `#_BM/...` 标签（如 `#_BM/Windows/QoL` → 标准 tag `Windows/QoL`）。
- `config/config.default.yaml` 是最初的完整默认配置（当前 `tag_prefix: "_BM"`，与活动配置一致），仅在显式 `--config config/config.default.yaml` 时才会被读取，不自动读取或合并。
- 如实际书签使用其他前缀（或不使用前缀），修改 `config/config.yaml` 的 `tag_prefix` 后重新生成即可，详见 [docs/configuration.md](docs/configuration.md)。

## 本地书签同步（Windows 目录联接）

`bookmarks/` 可用 Windows 目录联接指向本地 Obsidian 书签目录。当前仓库的 `bookmarks/` 已是 junction，Git 中提交真实文件而不提交 symlink（仓库已设置 `core.symlinks=false`）。`.gitignore` 只让 Git 跟踪 `bookmarks/` 下的 `BM.md` 与 `.gitkeep`（可放在任意层级用于保留空目录），其余文件（其他笔记、附件、`.obsidian/` 等）一律忽略，不会进入仓库：

```powershell
# 如果 bookmarks 已存在，先移走/删除该目录项，再创建联接
cmd /c mklink /J bookmarks "F:\Obsidian\Obsidian_Docs\Notebook\36-Bookmarks\bookmarks"
```

## 发布到 GitHub Pages

工作流 `.github/workflows/publish.yml` 在向 `main` 推送且变更涉及 `bookmarks/**`、`src/**` 或 `config/**` 时触发（仅修改 `dist/` 不触发）。成功时提交 `dist/` 到主分支并把 `gh-pages` 根目录全量同步为最新 `dist/`；FATAL 时主分支与 `gh-pages` 只更新 `data/meta.js` 与 `data/logs.js`。

一次性仓库设置：

1. **Settings → Pages**：Build and deployment 的 Source 选择 *Deploy from a branch*，Branch 选择 `gh-pages` / `(root)`。站点地址默认为 `https://<用户名>.github.io/<仓库名>/`（不使用自定义域名）。
2. **Settings → Actions → General**：Workflow permissions 选择 *Read and write permissions*（工作流声明了 `contents: write`），并确保主分支保护规则允许 GitHub Actions 推送。
3. 向 `main` 推送一次涉及 `bookmarks/**`、`src/**` 或 `config/**` 的变更即可触发。

更多细节（首次 FATAL 初始化 `gh-pages`、故障处理、假设清单）见 [docs/maintenance.md](docs/maintenance.md)。Actions 的自动提交信息遵循 `specs/git-commit.spec.md`。

## Git 提交规范

遵循 [specs/git-commit.spec.md](specs/git-commit.spec.md)（优先级：`AGENTS.md` > `specs/*.spec.md` > 会话提示词 > 模型默认行为）：

- 仅当用户明确要求提交时才生成/执行 commit；不擅自执行 `git reset`、`git revert`、`git rebase -i`、`git commit --amend` 等重写历史的操作；变更过大时先建议拆分并说明。
- 格式：`<type>(<project>.[optional scope]): <subject>`；`type` 用英文（`feat`/`fix`/`refactor`/`perf`/`test`/`docs`/`style`/`build`/`ci`/`chore`/`revert`），`project` 固定 `MyBookmarks`，subject/body/footer 用中文；subject 用祈使句、句末无句号、总长 ≤ 72 字符；破坏性变更在 type/scope 后加 `!`。
- Footer token：`BREAKING CHANGE`、`Refs`、`Closes`、`Note`；涉及 `// FIXME` / `// BUG` / `// HACK` 标记的代码不得在 body 中声称已修复，用 `Note:` 说明。
- CI 自动提交由 `.github/scripts/publish.sh` 生成并遵循同一规范，例如 `chore(MyBookmarks.dist): 更新生成的站点产物 [skip ci]`、`chore(MyBookmarks.publish): 全量同步站点到 gh-pages [skip ci]`（`[skip ci]` 为跳过 CI 的标记）。
- 规范加入前的历史提交保持原样，不重写历史。

## 文档

- [docs/requirements.md](docs/requirements.md)：需求清单（唯一真源）
- [docs/structure.md](docs/structure.md)：仓库文件结构与生成写入规则
- [docs/configuration.md](docs/configuration.md)：配置说明（全部配置键、校验规则、多配置）
- [docs/usage.md](docs/usage.md)：使用说明（`BM.md` 格式、日志级别、搜索语法、页面操作、hash 路由）
- [docs/maintenance.md](docs/maintenance.md)：维护说明（架构、数据格式、CI 发布、测试、假设与故障处理）
- [specs/git-commit.spec.md](specs/git-commit.spec.md)：Git 提交约束（中文规范格式、不擅自提交/重写历史）

## 定位

个人使用工具，纯静态无后端；未声明开源许可。
