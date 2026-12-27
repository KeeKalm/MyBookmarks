# Git Commit 约束

## 1 优先级

`AGENTS.md` > 约束文件`*.spec.md` > 会话提示词 > 模型默认行为

## 2 行为边界

### 2.1 全中文输出

subject / body / footer 用中文, type 保留英文

### 2.2 不擅自提交

**仅当用户明确要求提交时**才生成 commit message

### 2.3 变更拆分建议

若变更过大，建议拆分为多次提交，向用户说明

### 2.4 不擅自回退提交

禁止执行 `git reset`、`git revert`、`git rebase -i`、`git commit --amend` 等任何重写提交历史的操作。若发现历史提交需要合并、拆分或回退，必须输出方案（问题描述、建议操作、影响范围）待用户明确确认后方可执行
- ❌ AI 发现连续提交可合并，直接 `git reset --soft HEAD~2` 重新提交

> **回退场景示例**:
>
> 已有提交：`修改约束文档A` → `实现武器功能` → 当前暂存 `修改约束文档A`
> AI 不得自行回退合并。正确行为：
> 1. 提醒用户"检测到约束文档分散在 3 个提交中"；
> 2. 输出方案（如"建议交互式 rebase 合并两次修改约束文档A"）；
> 3. 等待用户确认（或明确说"直接做"）后方可执行。

## 3 commit 格式规范

> 基于 [Conventional Commits 1.0.0](https://www.conventionalcommits.org/)

```
<type>(<project>.[optional scope]): <subject>

[optional body]

[optional footer]
```

### 3.1 Type

| 类型       | 用途                        |
| ---------- | --------------------------- |
| `feat`     | 新功能                      |
| `fix`      | 修复 bug                    |
| `refactor` | 重构（无行为变更）          |
| `perf`     | 性能优化                    |
| `test`     | 测试相关                    |
| `docs`     | 文档 / 注释                 |
| `style`    | 纯格式（空格、缩进、分号）  |
| `build`    | 构建 / 依赖                 |
| `ci`       | 自动化脚本                  |
| `chore`    | 杂项（配置、.gitignore 等） |
| `revert`   | 回滚某次提交                |

### 3.2 Project

具体的项目名字

### 3.3 Scope（可选，推荐用）

标识变更模块：`player` `enemy` `weapon` `ui` `save` `core` `build` 等。跨模块时省略。

### 3.4 Description 三条铁律

1. **祈使句现在时**：`add` / `fix` / `refactor`，不用 `added` / `fixes` / `adding`。
2. **首字母小写，句末无句号**：`feat: add dash ability` ✅  `feat: Added dash ability.` ❌
3. **≤ 72 字符**（含 type/scope）。

### 3.5 破坏性变更

在 type/scope 后加 `!`：

```
feat(api)!: remove legacy save format
```

### 3.6 Footer 规范

| Token             | 用途                                   | 示例                                |
| ----------------- | -------------------------------------- | ----------------------------------- |
| `BREAKING CHANGE` | 破坏性变更说明                         | `BREAKING CHANGE: 移除旧版存档格式` |
| `Refs`            | 关联 Issue / PR                        | `Refs: #42`                         |
| `Closes`          | 关闭 Issue                             | `Closes: #123`                      |
| `Note`            | 补充说明（如涉及 FIXME/BUG/HACK 标记） | `Note: 涉及 FIXME 标记，未修复`     |

**FIXME / BUG / HACK 标记**：若变更涉及带 `// FIXME` / `// BUG` / `// HACK` 标记的代码，**禁止在 body 中声称已修复**；应在 footer 中以 `Note` 标记，例如 `Note: 涉及 FIXME 标记，未修复`。若用户明确要求处理该标记，则按常规 fix 提交，无需额外 Note。

### 3.7 示例

```text
feat(project): 添加武器系统
feat(project.Weapon): 添加霰弹枪散射模式
fix(project.Player): 修复冲刺可穿墙问题
refactor(project.enemy): 将状态机提取为基类
perf(project.core): 优化敌人生成时的对象池分配
docs(project): 更新 A3 阶段设计文档
```

**含 Footer 的示例**：

```text
refactor(player): 提取移动逻辑至 MovementComponent

- 将玩家移动、冲刺、闪避逻辑从 Player.gd 中提取至独立的 MovementComponent，便于敌人复用。

Note: 涉及 FIXME 标记，未修复
```


