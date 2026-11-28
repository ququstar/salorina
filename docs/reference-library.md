# 参考库与动效预算（reference library）

这份文档回答两个问题：**本机 / 本仓库能用哪些动效能力**，**哪些被禁止以及谁在拦**。
判断留给人，路径和判据留在这里。

> 主机上的完整台账（含抓取快照、体积统计）在 `D:\PatchKit\work\design\refs\INDEX.md`；
> 本页是它的仓库内副本，路径写成相对或标注「本机」，方便换机器阅读。

## 1. 仓库内已可用（零新增体积）

| 能力 | 位置 | 用在哪 |
| --- | --- | --- |
| `motion`（Framer Motion 新包） | `package.json` 依赖 | 面板/卡片位移、`layoutId`、弹簧 |
| Web Animations API | 原生 | `plugins/chart/src/main.ts` 的 `reveal` 错峰淡入（尊重 `prefers-reduced-motion`） |
| **three.js r158**（UMD，651 KB，MIT） | `plugins/surface3d/src/vendor/three.cjs` | `surface3d` 围栏；钉 r158 的原因见 `plugins/surface3d/THIRD-PARTY.md` |
| **JSXGraph 1.14.3**（1 MB，MIT） | `plugins/geometry/src/vendor/jsxgraph.cjs` | `geometry` 围栏 |

## 2. 动效预算：什么被禁止，谁在拦

**夸张档组件名不得进入产品代码**，名单：

```
aurora-background  background-beams  background-cubes-grid  cloud-shader
lamp-effect        github-globe       3d-globe               3d-marquee
hero-parallax      macbook-scroll     tracing-beam           wavy-background
```

- 拦截者：`tests/motion-budget.test.ts` —— 扫 `components/` `app/` `lib/` `plugins/`（跳过 `dist/` `vendor/` `.sdk/` `tests/`），命中即失败并打印 `文件:行号`。
- 该测试还有一个**故意种违规再断言被抓到**的用例，防止它退化成永远通过。
- **放宽禁令的唯一方式**：同时改这里的名单、测试里的 `BANNED_EFFECTS`，以及主机台账。只改一处视为不一致。

## 3. 参考库分层（主机路径）

### 3.1 仓库与快照

| 路径（本机） | 版本 | 能读到哪一层 | 克制度 |
| --- | --- | --- | --- |
| `D:\PatchKit\work\design\refs\src\anime` | animejs **4.5.0** | 完整源码；`src/svg/drawable.js` / `morphto.js` / `motionpath.js` + examples | ★★★★★ 机制层 |
| `D:\PatchKit\work\design\refs\src\react-bits` | `0.0.0`（dev） | 组件级实现 | ★★★ 偏花哨，作上限 |
| `D:\PatchKit\work\design\refs\cache\2026-11-07\aceternity-src` | 快照 | 组件源码 | ★★ 多数夸张 |
| `D:\PatchKit\work\design\refs\cache\2026-11-07\*.html` | 快照 | 视觉样本（animejs / motionsites / showreel / uiverse） | ★★★ 观察用 |

### 3.2 已拆到机制层的零件（`C:\Users\hp\.memory\labs\research\parts\interface\`，33 条）

- **克制档**（可直接进产品）：`floating-dock` `card-hover-effect` `animated-tooltip` `moving-border` `text-flipping-board` `timeline` `decoration-tier` `radius-system` `icon-language` `motion-playback-controller` `wobble-card`
- **中档**（一处一次，别叠加）：`apple-cards-carousel` `infinite-moving-cards` `hero-highlight` `image-generation-loader` `3d-pin` `3d-card-effect` `liquid-glass` `parallax-scroll` `parallax-scroll-second`
- **夸张档**（只做上限参照）：见第 2 节名单

### 3.3 专题研究（`D:\PatchKit\work\design\research\`，全部追到 `文件:行号`）

| 文件 | 专题 | 一句话 |
| --- | --- | --- |
| `A-瑞士网格与平面构成.md` | 量化标尺 | 9 档字号、间距阶、12 列栅格、CRAP 清单 |
| `B-哑光印刷色带与色彩工程.md` | 色彩工程 | 4 套 OKLCH 配方、去霓虹判据 |
| `C-原生WebGL2-Shader图谱.md` | Shader | 64 个里仅 Dither / Grainient 可常驻 |
| `D-高级交互物理与卡牌抽屉模型.md` | 交互物理 | 四原语参数表、时长三档 |
| `E-p5生成式艺术.md` | p5 | 无 `curveVertex`、逐点 `point()` 须批处理、LGPL-2.1 |
| `F-twojs矢量场景图.md` | two.js | 不派发指针事件、Instances 只增不减 |
| `G-roughjs手绘质感.md` | Rough.js | 22 项参数推荐值、`seed:0` 是随机 |
| `H-threejs-3D渲染.md` | three.js | 玻璃/透射陷阱、0fps 走 `invalidate()`、dithering 去条带 |
| `I-simplex-noise梯度噪声.md` | simplex-noise | 分布实测、别每帧 `create`、全屏逐帧不可行 |

## 4. 本产品的动效口径（和上面的库对应）

- **内容出现**：WAAPI 错峰（已在 `chart` 的 `reveal` 里），不用循环位移
- **面板/卡片位移**：`motion` 的 `layout` + 弹簧（如命令面板 `components/command-palette.tsx` 使用 `STUDY_SPRING`，遵守 `useReducedMotion`），不手写 `cubic-bezier`
- **线条/构造**：anime `src/svg/drawable.js` 的 `strokeDasharray` 机制
- **触控/编辑区**：`Element.animate` 的时长上限 0.42s，错峰 0.14s（`chart` 的 house timing）
- **三维**：只在「三维本身是知识点」时启用；渲染舞台的观感由 `plugins/surface3d/src/look.ts` 单独负责

## 5. 已知缺口

| 缺什么 | 现状 |
| --- | --- |
| `TECHNIQUES.md`（45 条带行号配方） | 本机 `D:\Colorina`、`D:\PatchKit`、`C:\Users\hp`（深 4 层）均无 |
| GSAP / Lottie | 无本地副本 |
| `react-bits` 发布版 | 只有 dev 仓库 `0.0.0` |
