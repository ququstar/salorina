# 切课压缩（course-switch compaction）— 设计稿，未实现

状态：**已实现（2026-11-29，`ae00c651` + `51297cd5`）**。2026-11-29 主人拍板方向：「给用户傻瓜式的解释，弹出小窗口问你是否要压缩，
并留出正经 harness 的斜杠指令」。

## 为什么需要它（不是优化，是正确性）

课型在会话中途可切换之后，历史里会留下**旧课型的行为证据**（题目、复述记录、卡片、A/B/C 选项卡）。
模型对"我刚做过什么"的模仿远强于一句新指令，所以：

- 提示词压不过示范 → 切到整理课后老师仍想测验；
- 被裁掉的工具历史调用还在 → 模型会尝试再调、然后绕路；
- 同一条对话里存在两种互相矛盾的人设。

结论：**必须把旧课型的行为证据从上下文里移除**，只留知识内容，并写入一行新课型锚点。

现有的压缩只解决"超预算"，解决不了这个语义污染：
`server/compaction.ts` 的 `kickCompaction` 第一句就是阈值判断，且 `core/compaction.ts`
的摘要提示词明确要求保留「teaching arc / quiz outcomes」——那正是要清掉的东西。

## 用户体验（傻瓜式）

课型切换后的第一次发送前，弹一个小窗：

> **这节课刚换了上课方式**
> 之前是「费曼复述」，现在是「整理」。旧的一轮在上下文里还留着，老师可能会顺着旧的来
> （比如还想出题）。要把它压缩成一段知识摘要吗？约 ¥0.0x。
> [ 压缩一次 ] [ 先不用 ] [ 以后自动 ]

三档偏好存在本地：`lh.compact.onSwitch = "ask" | "auto" | "off"`，默认 `ask`。
选「压缩一次」→ 只这一次压；「以后自动」→ 之后切课不再问、直接压。

## 斜杠指令（正经 harness 那套）

输入框支持以 `/` 开头、**不发给模型**的本地指令：

| 指令 | 行为 |
|---|---|
| `/compact` | 立刻压缩本会话（强制，不问） |
| `/compact-auto` | 切换课型时以后自动压缩（等价于选「以后自动」） |
| `/help` | 列出可用指令 |

实现要点：在 composer 的提交路径上拦截；命中就本地执行、在会话里插一条本地提示行，
不产生模型轮次。**未知 `/xxx` 一律不拦截**，按普通文本发送（避免误伤代码片段）。

## 三处必须改的地方

1. **强制压缩**（`src/server/compaction.ts`）
   - `compact(deps, chatId, opts?)`：`opts.force` 时跳过两处 `tokensBefore <= thresholdTokens` 的早退；
   - `ensureCompacted(deps, chatId, opts?)` 与 `kickCompaction(..., opts?)` 透传 `force`；
   - 正常超预算路径保持不变（默认 `force: false`）。

2. **切换专用摘要口径**（`src/core/compaction.ts`）
   `buildCompactionPrompt({ ..., switchNote?: string })`：有 `switchNote` 时追加一节：

   > ## 课型切换
   > 本会话已从 <旧> 切到 <新>。摘要保留：学生理解、知识点、材料；
   > 丢弃：旧课型的教学行为证据（题目、复述、卡片、选项卡）；
   > 结尾一句话写出按 <新> 继续的立场。

   不与现有四节冲突：`learner's understanding` 照留，`teaching arc` 降级为"知识点覆盖顺序"。

3. **请求通道**（`src/core/input-events.ts` 的 `parseChatInput`）
   带上一次性的 `compactionRequest?: "force"`；`chat-handler` 收到后按 `force` 调 `ensureCompacted`，
   并把 `switchNote` 传给摘要提示词。**不用新开路由**——压缩依赖（engine / projectMessages /
   side budget）与请求上下文绑得太死，抽独立路由是一次大重构，不值得为这个功能做。

## 触发点

- 服务端已经知道"切了"（`src/server/course-switch.ts` 的 `courseSwitchFrom`），
  它只负责**判断要不要提示**；真正压不压由客户端带上来的 `compactionRequest` 决定。
- 客户端用 `lh.compact.onSwitch` 记偏好，比对上次课型（`lh:session-last-course` 已有类似机制）。

## 界面不受影响（已核实 2026-11-29）

这条担心（"换了课型/压过之后还能不能回看历史"）不需要新设计，现有实现已经保证：

- **换课型不动消息**：课型只决定挂哪套工作台与发哪些工具，transcript 一条不删。
- **压缩不隐藏历史**：`src/core/view.ts:184` 的注释与实现都写明
  `user (full history is never hidden); only the MODEL's context jumps.`
  走到切点时它 push 一条 `data-compaction-cut` 卡片后**继续渲染**（不是 break / slice），
  界面上表现为历史中间多一条分隔线（`components/compaction-divider.tsx`，
  `data-testid="compaction-cut-divider"`），表示"模型从这之后不再读原文"。
- 因此**旧稿默认就是留着的**（上一节的待定项 1 已解决）：压缩只改模型上下文，
  会话里该显示的都显示。

## 还要定的一件事

材料版本变更（第 N 版）要不要复用同一条通道？
建议先跑通切课那条，材料版本另开一次（它的摘要口径不同：要保留"新旧材料差异"）。

## 测试要求（写的时候必须带）

- `force: true` 能压低于阈值的会话；`force: false` 保持原行为（现有测试不能红）；
- `buildCompactionPrompt` 带 `switchNote` 时包含「课型切换」节且仍保留原有四节；
- 斜杠指令 `/compact` 不产生模型轮次，`/xxx` 未知指令按文本发送；
- 弹窗三档偏好的持久化（`ask` / `auto` / `off`）。


## 实现落点（2026-11-29）

| 设计项 | 落地 |
|---|---|
| force + 切换口径 | `src/server/compaction.ts`（`CompactionDeps.force` / `forceReason`）、`src/core/compaction.ts`（`switchNote` → 「Lesson-kind change」节） |
| 请求通道 | `body.compaction: "force" \| "switch"` → `handleChatInput(turnOptions)`，无新路由 |
| 一次性排队 | `lib/compaction-request.ts`（switch 优先于 force，消费即清） |
| 傻瓜弹窗 | `components/compaction-prompt.tsx`（压缩一次 / 以后自动 / 先不用） |
| 斜杠指令 | `components/chat.tsx`：`/compact`、`/compact-auto`、`/compact-off`、`/help`；未知 `/xxx` 照常发给老师 |
| 切换通知 | 侧栏 PATCH 成功后派发 `lh:course-changed`，聊天区据此询问或排队 |

已知取舍：`/compact` 不新开路由，而是**排队到下一次发送**（压缩依赖来自那次请求的引擎）；因此它会晚一轮生效。
