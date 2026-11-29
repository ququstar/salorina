# Salorina

**Salorina is a modified distribution of LearnHarness.**

- Upstream project: LearnHarness **v0.7.0**
- Upstream author: **Amos Blomqvist**
- Upstream repository: <https://github.com/amosblomqvist/learnharness>
- License: **GNU Affero General Public License v3.0 only** (`AGPL-3.0-only`)

Salorina is not affiliated with or endorsed by the upstream author.

---

## How this fork was built

The changes in Salorina were written in collaboration between AI coding agents and
the project owner. Stating that plainly is part of the attribution, but it must not be
confused with authorship or copyright:

- **Code generation**: mostly by **DeepSeek** models, working as an agent inside the
  DeepSeek Harness (the agent signs itself 盐灯 / saltLAMP), plus **Gemini** through an
  Antigravity workflow for the review-workbench pass. Some earlier work came from other
  agents and prototypes.
- **Decisions, review and release**: the project owner (`ququstar`) — what to build,
  what ships, what gets rejected.
- **Commit identity**: every commit is signed locally as `saltlamp@localhost` by the
  agent, so the GitHub contributor list shows a single identity. That is not hidden
  authorship; it is a hard limit of keeping the committing identity local.
- **No extra rights**: AI-generated code creates no new copyright holder. As stated
  above, the distribution stays **AGPL-3.0-only**, copyright remains with the upstream
  author (Amos Blomqvist) and the project owner for their respective parts.

模型与工具只是工具：它们的名字写在这里，是因为「这代码怎么来的」值得说清楚，
而不是因为它们对这份代码享有权利。

---

## 中文（同一件事的原文口径）

Salorina 的改动由 AI 编程代理与项目所有者协作完成：代码主要由 **DeepSeek** 模型
（以「盐灯 / saltLAMP」的代理身份在 DeepSeek Harness 里工作）生成，复盘台那一轮另由
**Gemini**（Antigravity 工作流）参与；部分早期工作来自其他代理与原型。要不要做、做成什么样、
发不发，全部由项目所有者决定。所有提交在本地以 `saltlamp@localhost` 署名，
所以 GitHub 的贡献者列表只有一个身份——这是本地提交身份的硬限制，不是隐藏作者。
AI 生成的代码不产生新的版权主体：许可证仍是 **AGPL-3.0-only**，
版权分别属于上游作者（Amos Blomqvist）与项目所有者各自完成的部分。


---

## What we changed

Salorina is a fork built for self-directed study in Chinese, by a small team
that uses it every day. The changes are substantial:

- **Chinese-first**: the interface, teacher prompts and default dictation
  language were localized; upstream hardcoded English in the middle column
  and most settings pages, so those components were edited in place.
- **Courses**: sessions are organized into courses → sections → lesson kinds
  (teach / practice / review / organize / hands-on / feynman), with a
  dedicated course rail replacing the flat session list.
- **Two new classroom structures**: `teach_back` (the learner retells, the
  teacher only asks follow-ups) and `review_deck` (inline flip-card sweeps
  for review lessons). Both are model-callable tools, and the teacher's tool
  registry is trimmed per lesson kind so a lesson never gets the wrong moves.
- **Right rail**: a shelf, a stationery drawer and a review desk built on
  produced artifacts rather than chat history.
- **Local dictation**: speech-to-text runs on this machine over a loopback
  WebSocket, with the model shipped in the installer. Audio never leaves the
  box and no speech-service key is needed — the app still talks to your
  language model over the network, so "local" here means local speech, not an
  offline product. The app stays usable — and quiet — when the engine is not
  running.
- **Fork hygiene**: upstream auto-update is disabled, the product name is
  independent (`Salorina`), and fork data lives in its own directory so it
  can coexist with an upstream install.

The full list lives in the repository's commit history.

---

## License and source code

Salorina is distributed under **AGPL-3.0-only**. The complete license text is
in [`LICENSE`](LICENSE) and applies to the whole distribution.

**AGPL §6 requires the corresponding source code:** every distributed build of
Salorina ships with its complete source (see the `source/` archive shipped
alongside the installer, or the source tree the build was produced from). If
you received a binary of Salorina without its source, ask whoever gave it to
you — that distribution is not compliant and we did not authorize it.

---

## 中文

Salorina 是 LearnHarness v0.7.0 的改版（fork），原项目作者 Amos Blomqvist，
原许可证 AGPL-3.0-only。我们为中文自学场景重做了课程组织、两类课堂结构
（复述与复盘）、右栏三件套与本地听写，详见上方改动清单。

**Salorina 同样以 AGPL-3.0-only 发布。** 按 AGPL §6，每一份分发出去的
Salorina 都必须同时提供完整源码（安装包旁附的 `source/` 压缩包，或生成本
版本所用的源码树）。如果你拿到的二进制没有源码，请去找给你的人——那份分
发不合规，也不是我们放出去的。
