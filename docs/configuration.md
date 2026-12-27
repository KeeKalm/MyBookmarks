# 配置说明

生成器每次生成**只读取一个** YAML 配置文件，不内置缺省值、不做缺省合并，所有键均为必填。

## 1. 配置文件的选择

| 场景 | 读取的文件 |
|---|---|
| 未指定 `--config` | `config/config.yaml`（相对仓库根目录） |
| `npm run generate -- --config config/other.yaml` | 仅读取指定文件；相对路径基于当前工作目录解析 |
| 默认 `config/config.yaml` 缺失 | 直接 FATAL「配置错误」，**不回退**到 `config/config.default.yaml` |
| 指定配置缺少某个键 | FATAL「配置错误」，**不合并** `config.default.yaml` 或其他文件 |

- `config/config.default.yaml` 是最初的完整默认配置与说明，保留在仓库中；它不会被自动读取或自动合并，仅在显式指定 `--config config/config.default.yaml` 时与其他配置文件同等对待。
- `config/` 下可存放多个配置文件，每次生成只使用其中一个。
- 命令参数：`bm generate [--config <配置文件路径>]`（`npm link` 后全局可用）；等价写法：`npm run generate -- --config <路径>`、`node src/generator/index.js [generate] [--config <路径>]`；也支持 `--config=<路径>`。

> 注意：当前仓库的 `config/config.yaml` 与 `config/config.default.yaml` 均将 `tag_prefix` 设为 `_BM`，用于匹配实际书签中的 `#_BM/...` 标签；如实际前缀不同，修改所选配置后重新生成即可。

## 2. 严格校验规则（MNT-03）

以下任一情况均按 FATAL「配置错误」终止本次生成，不产生部分成功产物，并保留上次成功结果：

- 所选配置文件不存在、不可读或不是普通文件；
- YAML 语法错误（重复键也会报错）或顶层不是映射（键值对）；
- 缺少任一必填键、存在未知键；
- 字段类型或取值非法（见下表）。

配置解析不读取任何其他配置文件，也不提供缺省值。错误信息会输出到终端（`[FATAL] … 配置错误 …`）并写入 `logs.js`。

配置错误时 `output_dir` 不可知，失败报告固定写入 `<仓库根目录>/dist/data/meta.js` 与 `logs.js`，并在 `dist/` 缺少常驻导航页、日志页或静态资源时只补拷缺失文件。

## 3. 配置项

| 键 | 类型 | 取值约束 | 默认示例值（config.default.yaml） | 说明 |
|---|---|---|---|---|
| `input_dir` | string | 非空（不能仅空白） | `bookmarks` | 书签根目录。相对路径以仓库根目录为基准，也可写绝对路径。根目录不存在/不可读/不是文件夹 → FATAL |
| `output_dir` | string | 非空（不能仅空白） | `dist` | 输出目录。相对路径以仓库根目录为基准，也可写绝对路径 |
| `site_title` | string | 非空（去除首尾空白后） | `MyBookmarks` | 站点标题；用于页面标题、导航页主标题、书签浏览页品牌与日志页标题 |
| `default_search_scope` | string | `current` / `all` / `current_only` | `current` | 书签浏览页默认搜索范围：`current` 当前文件夹（含子文件夹）、`all` 整个、`current_only` 不含子文件夹 |
| `tag_prefix` | string 或 null | `null` 或 `""` 表示不启用；非空字符串不得含 `/` 或空白字符 | `"_BM"`（当前 `config.yaml` / `config.default.yaml` 均为 `"_BM"`） | tag 前缀。启用时固定 `/` 分隔、区分大小写：`#<前缀>/xxx` → 标准 tag `xxx`；无该前缀的 tag 原样解析并记 WARN；未启用时 tag 原样解析 |
| `search_weights.title` | number | 有限数字且 ≥ 0 | `3` | 搜索命中 title 字段的加分 |
| `search_weights.tag` | number | 有限数字且 ≥ 0 | `2` | 搜索命中 tag 字段的加分 |
| `search_weights.url` | number | 有限数字且 ≥ 0 | `1` | 搜索命中 url 字段的加分 |
| `page_size` | integer | ≥ 1 | `20` | 搜索结果每页条数（仅作用于搜索结果分页；目录列表不分页） |
| `theme` | string | `light` / `dark` / `system` | `system` | 主题：`light` 固定浅色、`dark` 固定深色、`system` 跟随系统 |

`search_weights` 必须恰好包含 `title`、`tag`、`url` 三个键，不支持额外键或缺失键。

## 4. `tag_prefix` 示例

`tag_prefix: "BM"` 时：

| 书签中的写法 | 标准 tag | 日志 |
|---|---|---|
| `#BM/开源` | `开源` | 无 |
| `#BM/Windows/QoL` | `Windows/QoL` | 无（剥离第一个 `BM/`） |
| `#开源` | `开源` | WARN：缺少前缀 `BM/`，原样解析 |
| `#bm/x` | `bm/x` | WARN：前缀区分大小写，不匹配 |
| `#BMX/Foo` | `BMX/Foo` | WARN：不匹配 `BM/` |

`tag_prefix: ""` 或 `tag_prefix: null` 时，所有标签原样解析，不产生前缀 WARN。标签匹配与统计均基于剥离前缀后的标准 tag。

## 5. 多配置文件示例

```bash
# 使用完整默认配置（tag_prefix 为 _BM）
bm generate --config config/config.default.yaml

# 新建一个深色主题、每页 10 条的配置，只读取该文件
# config/dark.yaml 必须包含全部 9 个键
bm generate --config config/dark.yaml

# 未执行 npm link 时的等价写法
npm run generate -- --config config/dark.yaml
```

生成后配置值（`site_title`、`theme`、`default_search_scope`、`page_size`、`search_weights`）会固化到 `dist/data/meta.js`；修改配置后需重新生成才生效。
