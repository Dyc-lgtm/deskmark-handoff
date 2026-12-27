# DeskMark T5 交接包（摊开版，五张正文合并）

> 机器合并：`01`–`05` 正文原样串联（只去掉每张顶部的 front-matter 记者头）；与同目录单文件、与 zip 分支里的字节同源（同一次解包回读）。
> 字段事实：`data/fields.json`；示例卷宗：`data/example-annotation.md`；全部实现：`source/`；脱敏台账：`00-redaction.md`。
> 阅读顺序与本轮边界见第一章；**这一轮只要数据层深度的方向，不要 UI 建议**。


---

<!-- 下一段原文件：01-requirements.md / 71 行 -->


# 01 · 需求与五步状态（DeskMark / 圈选匣子）

> **这一轮请只读不评 UI。** 界面还在改，任何关于"框怎么画、卡放哪"的建议本轮都用不上；
> 要你出力的是**数据层的深度**（题目在 `05-task.md`）。
> 本包由 `03-current-state.md` 提供读数、`04-data-depth.md` 提供字段事实、`02-implementation.md` 提供实现形状。

## 1. 一句话现状

工程骨架、取证链、投递包、契约闸门都已在本机跑绿（16 套件 / 736 条断言 / 闸门 PASS），
但**顶层五步没有一步真正闭环**：触发方式连"用什么触发"都还没定，生死线（关窗换机后拖进任意 Agent）
**一次完整往返都没做过**。本包不是成果汇报，是**带证据的未完成清单 + 一道求方向的题**。

## 2. 顶层需求（不变的那句话）

Windows 桌面上圈选**任意应用**的**任意元素或任意区域** → 写一句人话 → 收进匣子 → 投给**任意 Agent**，
让接手的 Agent 当场知道"他说的是屏幕上哪一个东西"，不用再搜索、不用再猜。

**生死线（压过一切功能）**：批注一旦进匣子就与桌面无关——关掉原窗口、换一台机器、拖进任何一个
不装我们插件的 Agent 输入框，照样能用。做不到这点，这个项目不做。（ADR-0004 / 闸门 DM-007）

## 3. 顶层五步需求与当前状态（逐条如实标，不许写成已闭环）

档位只有四档：**已实现 / 部分实现 / 未实现 / 未验证**。"已实现"＝本机闸门与契约测试在册且绿；
**"未验证"＝代码看着走通，但没有别人家的眼睛证过**。

| 步 | 需求 | 状态 | 依据（现扫） | 复算 |
|---|---|---|---|---|
| 1 | **触发**：把人一下带进圈选态 | **未实现（且方式未定）** | 全仓 `*.ps1` 里 `RegisterHotKey` / 低级键盘钩子 / `NotifyIcon` **零命中**；无 `.cmd`/`.bat` 启动器；`cli/` 只有 `send.cjs` 与 `locate.cjs`。现役唯一入口是开发用命令行直调 `node picker/flow.cjs`（该文件**尚未提交**，在飞）。README 第 1 步写的"按全局热键"是**目标形态**，不是现状 | `grep -rIn --include=*.ps1 -e RegisterHotKey -e NotifyIcon picker tests`（应无输出）；`ls cli`；`find . -name "*.cmd"`（应无输出） |
| 2 | **选中 + 标注**：拖框/单击 → 定格 → 写一句人话 | **部分实现** | 圈选层（拖框/单击/Esc/到点自退/不留层）活体已实测；定格窗 + 标注卡 + 避让判据已写完并过**自测腿**（`WM_LBUTTONDOWN/UP` 自戳按钮，零系统输入注入）。**未证**：真人手拖、中文 IME 真打、Alt+方向键真按、5 分钟定格窗在人眼下的手感 | `node picker/overlay.contract.test.cjs`（75 条）、`node picker/flow.contract.test.cjs`（38 条）、`node tests/live-overlay.cjs`（需真桌面，会短暂盖屏） |
| 3 | **收进匣子**：一条批注＝一个自包含卷宗 | **已实现（人眼未验）** | 落盘/截图三档/门牌/强度分档/降级台账全在契约里，活体端到端跑过（沙箱窗口，非用户屏幕）。**未证**：真人亲手点"收进匣子"看到 toast 那一次 | `node tests/live-e2e.cjs`、`node picker/flow.contract.test.cjs` |
| 4 | **格式兼容多数 Agent**：对方什么都不知道 | **部分实现** | 出口有 markdown 正文与 `<id>.zip` 单文件两种，渲染与打包各有契约（含"匣子目录整个删掉后包内三样仍能还原卷宗"）。**未量化**：真实 Agent 输入框里的存活率（长文截断 / 图片被压 / 相对路径断链 / 中文目录名）；真剪贴板通道未接；MCP/WebSocket 未接 | `node core/render.contract.test.cjs`、`node core/zip.contract.test.cjs`、`node tests/live-zip.cjs` |
| 5 | **拖进 Agent 窗口**（生死线） | **未验证** | 一次完整往返都没做过：团长指定的靶子会话还没到用时；没有任何一条"另一个 Agent 因此找对了东西"的记录。包能出、能解、能读 ≠ 能用 | 见 `docs/research/open-questions.md` OQ-03 / OQ-04 |

**结论一句话**：五步里 1 未实现、2/3/4 部分或人眼未验、5 未验证。**任何一步都不许被读成"做完了"。**

## 4. 本轮要收的东西（细节见 `05-task.md`）

围绕**数据层深度**（像素 / 窗口 / 控件 / 语义 / 意图 五层）提可本机证伪的假设与方向：
一轮 **≤12 条假设、≤3 条方案**，每条 30 分钟内能在本机出"活了/死了"的读数。**不要 UI 层建议**，
不要代码，不要"建议重构/引入某库/加个缓存"这类不可证伪的话。

## 5. 档位、预算与偏离声明（为什么这么发）

- 档位 **T5**（`docs/research/packet-protocol.md` §3：里程碑轮，允许带源码包）。升级理由：本轮要求方向单元
  **推翻或加固数据分层**，看不到字段与实现就只能给通用建议——那正是"徒劳方案"的来源。
- 五张正文实测合计 **502 行 / 12,312 token**（估算口径：中日韩字符≈1 token、其余≈4 字符/token，偏保守）。
  **超出 §7 第 7 条的 12,000 上界约 2.6%**——按 §3「里程碑轮可超」处理，理由：这一轮要把**五步状态逐条给依据**
  并给全 **32 个字段的可用性表**（`04`），砍掉任何一处都会让方向单元凭空猜。为压这条线，`02` §2 的逐文件表
  已改成指向包内 `00-file-manifest.md`（脚本现取），§3 的返回字段全表也已收拢。
  若你仍嫌长，**可整段删 `02` §3**（接口签名块）——协议削减顺序本是"先 05、再 04"，本包把这条改成本句，因为 05 是题目。
- 编号与角色名按团长 2026-12-28 直接指定（`01-requirements` … `05-task`），与 §2 默认的五档角色名
  （`01-summary` … `05-proposal`）**不一致**——这是**显式偏离**，不是忘了改。
- 源码包另计，不计入正文预算（§4）。脱敏门逐条过，读数写在 `00-file-manifest.md` 与 `00-redaction.md`。

## 6. 读的顺序

`01`（本张，题目与状态）→ `04`（字段事实，**这轮的主菜**）→ `03`（读数与未验证清单）→
`02`（实现形状，需要时查）→ `05`（你要产出什么形状）。
翻过的坑在 `source/docs/lessons/`（F-001…F-009），**请先扫一遍再提假设**，别重走。


---

<!-- 下一段原文件：02-implementation.md / 126 行 -->


# 02 · 实现方法（架构 / 模块 / 接口 / 契约 / 硬约束 / 细节）

> 目的：让方向单元**不看代码也能判断"这条假设在我这套形状里成不成立"**。
> 能指向文件的地方只给指针，不抄正文（协议 §2 对 04 档的要求）。路径都是仓库相对路径。

## 1. 顶层架构（三层，依赖单向）

```
用户 ──(命令行，唯一现役入口)──> picker/flow.cjs  ← 主循环：IDLE→SELECTING→FROZEN+标注→SUBMITTING→IDLE
                                     │
        ┌────────────────────────────┼─────────────────────────────┐
        ▼                            ▼                             ▼
  现场层 picker/                契约 schema/                   内核 core/（零桌面依赖）
  overlay.ps1  拖框/单击        annotation/2 卷宗               annotation.cjs 构造+强度
  uia-probe.ps1 认元素          probe/overlay/capture/          packet.cjs 取证归一化
  capture.ps1  裁图三档          freeze/toast/provenance         store.cjs 匣子落盘
  provenance.ps1 门牌            （schema 是真源，代码必须真校验） render.cjs 出正文
  freeze.ps1  定格+标注卡                                        zip.cjs 单文件整包
  toast.ps1  回执                                                relocate.cjs 五态现场核对
                                                                 migrate.cjs v1→v2 读迁移
        ▲                            ▲
        └── 投递 cli/send.cjs ────────┘   现场核对 cli/locate.cjs（显式、独立一条腿）
```

- **core/ 不许碰桌面**：发送链路一旦回扫桌面，关窗之后就废（闸门 DM-007 用"把探针入口焊死后仍能发"这条腿钉住）。
- **原生层只有 PowerShell 5.1 + .NET Framework**（WinForms/GDI/UIAutomation），零安装、无编译器、无第三方框架（ADR-0002）。
  Node 侧只做编排与数据，所有 `powershell.exe` 冷起 **1.1–1.3 s**（常驻路径 6–17 ms，但常驻未做）。
- **schema 先行**：脚本回吐的字段必须都在 schema 声明过，闸门 `overlay-fields / freeze-fields / toast-fields`
  三条腿直接扫 `.ps1` 的 Emit 形状对账，不靠人记着改两处。

## 2. 模块清单

**逐文件职责与行数见包内 `00-file-manifest.md`（120 个文件，脚本现取，不手抄）**，这里只列本轮新增/改动的：

| 文件 | 行 | 职责 |
|---|---|---|
| `picker/flow.cjs` | 210 | 主循环编排：拖框→认元素→定格标注→装袋→toast；「重选」有界（`MAX_ROUNDS=6`） |
| `picker/freeze.ps1` + `lib/ps-frozen.ps1` + `lib/ps-win.ps1` | 413 / 167 / 199 | 定格窗：框内清晰、框外压暗、8 个把手调框、标注卡与避让（**413 行已越 400 警戒，待拆**） |
| `picker/toast.ps1` / `.cjs` | 111 / 69 | 右下角回执，`WS_EX_NOACTIVATE\|WS_EX_TOOLWINDOW`，由 `-Ms` 写死上限 |
| `core/annotation.cjs` | 343 | 卷宗构造 + 强度四档（按**证据**判，不按入口种类）+ 指纹 v2 |
| `tools/gate/*` | — | 20 条判据（`rules.json` DM-001…DM-020）+ 契约测试清单 + 规模体检 |

## 3. 接口（签名与返回形状，别猜）

```js
runOverlay({maxMs, hint, frozenPng, selfTest, selfRect, runner, outFile})
  → {ok, cancelled, mode:'region'|'point', rect|point, screen, scale, scaleVia, phase,
     frozenOk, frozenVia, frozenW/H, frozenReason, hintShown, tookMs, hwnd, reason, raw}
     // 校验失败 → {ok:false, error:'E_OVERLAY_SCHEMA: …'}；字段全表见 schema/overlay.schema.json
runProbe({x,y}) → probe 对象（32 字段，见 04 §2）    // 读不到抛错，调用方决定"区域也算交付"
enclosed(box, elRect, tol=2) → bool                  // 框必须整块包住元素，元素身份才留得住
regionTarget(probe, rect, {scale}) / toTarget(probe) → target 段
fetchProvenance({pid, title, value, windowClass}) → {provenance, degraded[], tookMs}
runFreeze({rect, png, summary, maxMs, selfTest, selfAction, selfNote})
  → {ok, action:'save'|'cancel'|'resel'|'small', note, rect, startRect, adjusted, overlapPx,
     pngOk, focused, card, screen, work, tookMs, hwnd, scale}
showToast({text, ms}) → {ok, shown, quiet, text, ms, rect, tookMs}
commitPick({store, note, intent, target, probe, probeError, provDegraded, provenance, tookMs,
            capture:{rect, kinds, fromPng}}) → {ann, dir}   // 全项目唯一的装袋出口，flow 不另开一条
sendOne({id, channel, store}) → {body, ann, elapsedMs}      // 全程离线，禁扫桌面
```

## 4. 数据契约（`deskmark.annotation/2`，真源 `docs/contract/标注数据格式-v2.md`）

一条批注＝`var/box/<id>/` 一个文件夹：`annotation.json`（卷宗）+ `annotation.md`（正文）+
`source.json`（探针原始回吐）+ `target.png` / `context.png` / `window.png` + `<id>.zip`（整包）。

卷宗顶层：`schema id createdAt updatedAt note intent source status target anchors capture
provenance evidence assets delivery livecheck`。

- **强度四档**（`anchors.strength`，按手里有没有证据判）：
  `exact`＝自带 AutomationId+Framework 或 DOM 选择器或文件路径；`strong`＝有 aid 无框架 / 祖先有自命名控件 /
  类名+同级序号；`weak`＝只有可见文字或只锁到窗口级；`pixel-only`＝只有圈选区域坐标。
- **降级台账**（`capture.degraded[]`）：拿不到的一律点名（`image.target`、`provenance.url`、
  `capture.occluded`、`anchors.identity`、`ui.card-overlap`、`capture.frozen-frame`），
  `capture.complete` 由机器算，**不许静默退化**。
- **五态**只属于显式的现场核对（`cli/locate.cjs`），永远不参与把批注判死。

## 5. 硬约束（违反＝方案直接出局）

| # | 约束 | 对方向的含义 |
|---|---|---|
| 1 | 零安装（PS 5.1 + .NET + Node） | 需要编译原生 DLL 的要么自带预编译产物，要么不算可行 |
| 2 | 不签 UIAccess、不装服务、不改系统注册表 | 跨完整性级别读屏、全局输入有天花板，方案必须在无特权下成立 |
| 3 | **绝不 SendInput**，只允许给自己窗口句柄 PostMessage | 任何"模拟用户点击/按键"直接出局 |
| 4 | 不碰生产进程与真实数据、密钥零外泄、只本地提交（推送需拍板） | 取证一律跑在自己起的沙箱窗口上 |
| 5 | 机制的运行成本近零：不做保鲜、不做实时同步（ADR-0003） | 提"后台常驻/定时刷新元数据"前先回答"人每天要多做什么" |
| 6 | 规模红线：新文件 ≤400 行理想、`.ps1` 400 警告 / 600 硬顶 | 架构要能切成小包，别给 3000 行巨型模块 |
| 7 | 不叠补丁：改到位、不留新旧两套并存 | "先加个开关兜一下"须自带退场路径 |
| 8 | PS 脚本一律 UTF-8 BOM + CRLF + **纯 ASCII**（DM-011） | 用户能看见的字串一律走参数，中文不进脚本源码 |
| 9 | 判据必须来自"别人家的眼睛"（系统 API 回读、截图像素、解包校验） | 被测对象自报不算证据（F-004 为此付过代价） |

## 6. 视觉 / 交互细节（现有 vs 目标）

| 面 | 现在代码里的真值 | 目标 | 差在哪 |
|---|---|---|---|
| SELECTING 压暗 | `Form.Opacity = 0.32` 整窗透明（实测蓝底 `0,90,200 → 0,61,136`，正好 0.68 系数） | 同左 | **画在这层上的墨都要先乘 0.32**：橡皮筋红框在白桌面被压成粉（OQ-01，未修） |
| 提示条 | 独立**不透明**窗，672×47，`WS_EX_TRANSPARENT\|WS_EX_NOACTIVATE`，实测 908 个全亮像素 | 同左 | 已闭环（机制：把字挪出那层，不是调不透明度） |
| FROZEN 定格 | 不透明整窗：先 `DrawImage(帧)` → 四块 `FromArgb(127,0,0,0)` 压暗框外 → 红边 `Pen(Red,2)` → 8 个 12×scale 白柄 → 尺寸牌 `FromArgb(235,12,14,20)` | 同左 | 机制已换对（框内清晰/框外更深），**真人眼未证** |
| 调框 | 四角/四边把手、框内整体拖动、`Alt+方向键` 1px、`Alt+Shift+方向键` 10px（裸方向键归光标） | 同左 | 键盘腿只按过自测，真人没按过 |
| 标注卡 | 420×214×scale，深底 `24,26,34`，顶部摘要一行 + 多行文本框（placeholder「说一句人话：这是什么、要干什么」，上限 4000 字）+ 收进匣子 / 重选 / 取消 | 同左 | 卡是同一不透明窗的**子 Panel**（另开窗会丢焦点、IME 候选飘） |
| 避让 | 候选序：框下 → 框上 → 框右 → 框左 → 屏幕右下；合法＝整块在工作区内 **且** 与框零重叠；都不合法就硬放并记 `forced` + `overlapPx`（进卷宗降级台账） | 同左 | 有迟滞：卡一旦不压框就原地不动，避免拖框时来回跳 |
| 提交 | `Ctrl+Enter` 提交、`Esc` 取消（三阶段一致：FROZEN 的 Esc 走「重选」回 SELECTING）、框 <8px 判 `small` 并提示重来 | 同左 | 键盘组合真人未证；`PostMessage` 造不出 `e.Ctrl`，自测改用打按钮中心 |
| 回执 | toast 右下 258 宽、2000ms、文案「已收进匣子 · <id 后 6 位>」 | 同左 | 真人没见过 |
| 匣子列表窗 | **只有 Canvas 模型，PowerShell 版未写**（`cli/list.cjs` 不存在） | 每行缩略图+批注前 30 字+时间，展开详情，复制 md / 导出 zip / 删除 | 未实现 |

## 7. 两条写死的顺序约束（改代码前必读）

1. **先定格抓帧、再跑探针**：探针要 hit-test 真实桌面，我方顶层窗压在上面就会被它认成目标。
   所以 overlay 松手时**藏起自己**抓一张帧 → 退场 → 探针在无遮挡桌面上跑 → freeze 拿那张帧画定格 →
   装袋时三档图全部从**用户点头那一刻的同一帧**裁出（ADR-0004）。
   代价如实说：中间约 **0.9 s** 桌面上没有我们的层（人眼几乎无感，但确实是"活的"），记在 `picker/README.md`。
2. **匣子只有一个装袋出口** `commitPick()`：任何新入口（列表窗、插件、MCP）都不得自己写 store/截图，
   否则同一批注会出现两套形状（1042 的老教训）。


---

<!-- 下一段原文件：03-current-state.md / 115 行 -->


# 03 · 当前状态（全部为 2026-12-28 本机现扫读数，可按 §6 复算）

> 这张纸是**证据**，不是宣传。凡"没跑过"的地方一律写"未验"，凡"跑过但只有自测"的地方写"自证"。

## 1. 环境与真源

| 项 | 读数 |
|---|---|
| OS | Windows 10.0.26300 x64，单台机器（本机名已按脱敏门抹去） |
| 运行时 | Node v24（工程侧）/ PowerShell 5.1（原生层，零安装约束） |
| 屏幕 | 2560×1440，**缩放 1.25**（来源 `shcore!GetDpiForMonitor`）；单屏，多屏/负坐标/混排 DPI **未测** |
| 代码规模 | 已入库 105 个文件 / 10,467 行（md 1,095 · cjs 6,965 · json 901 · ps1 1,441）；另有 11 个新文件在飞未提交 |
| 契约测试 | **16 套件 / 736 条断言，全绿**（本轮新增 `picker/flow` 38 条并登记进 `tools/gate/test-manifest.json`） |
| 闸门 | 20 条判据登记（`tools/gate/rules.json`），本次 `RESULT: PASS fail=0 warn=2`；两条 warn＝DM-015 / DM-016 目前只有人工走查 |
| 规模体检 | `over=0 warn=1`——`picker/freeze.ps1` 413 行，越过 400 警戒（`.ps1` 硬顶 600），已登记待拆 |
| 分支 | `feat/selfcontained-packet`，领先本地 master **14 笔** |
| 在飞未提交 | 9 个改动 + 11 个新文件（`flow.cjs` / `freeze.*` / `toast.*` / `lib/ps-*.ps1` / `schema/freeze|toast` / 本包 01–02） |
| 远端 | **本仓库当前没有配置任何 remote**，14 笔全在本地；推送需团长授权后才发生 |
| 匣子实况 | 真批注 1 条（v1 老记录，读时迁移）；沙箱夹具卷宗 1 条（`data/` 里那份就是它） |

## 2. 已实现 / 部分实现 / 未实现 / 未验证

### 2.1 按链路（细节与瓶颈见 `docs/research/implementation-status.md`，本包已随源码带上）

| 链路 | 档位 | 本轮最新依据 |
|---|---|---|
| 1 点选取元素（UIA） | 已实现 | 32 字段回吐 + 假身份白名单；`picker/probe-normalize.contract.test.cjs` 50 条 |
| 2 圈选区域（拖框/单击） | **部分实现** | 层与桥 75 条绿；**框线仍画在 0.32 层上被压成粉**（OQ-01 未修）；定格链路只有自测 |
| 3 截图装袋 | 已实现 | `target/context/window` 三档 + sha1 + 全黑识别；契约 30 条 |
| 4 程序门牌取证 | 已实现 | exe/命令行/父进程/挖路径与 URL；契约 32 条 |
| 5 建档进匣子 | 已实现 | 强度四档按证据判（F-007 修过）；契约 67 条 |
| 6 出包投递 | **部分实现** | md + `<id>.zip` 两出口绿；**真剪贴板通道未接、MCP/WS 未接、真实 Agent 输入框存活率未量化** |
| 7 现场找回（livecheck） | 已实现 | 五态 + 非像素档不吃坐标；契约 51 条含 F-003 六个反例 |
| 8 **生死线：关窗/跨机后仍可用** | **未验证** | 机制在（沙箱窗口关掉后仍能出正文，12-27 活体），但**没有任何一次"另一个 Agent 因此找对东西"的往返** |
| 9 触发（热键/托盘/输入框旁按钮） | **未实现** | `grep -rIn --include=*.ps1 -e RegisterHotKey -e NotifyIcon picker tests` 零命中；无 `.cmd`；**触发方式本身未定** |
| 10 把正文塞进光标所在输入框 | 未实现（明确后置） | 团长口径"不需要着急"，且不许模拟按键 |
| 11 网页内元素（DOM/`_debugSource`） | 未实现 | 计划走 CDP，未起 |
| 12 匣子列表窗 | **未实现** | 只有 Canvas 交互模型；`cli/list.cjs` 与 `picker/boxlist.*` 都不存在（OQ-03 已更正复算命令） |

### 2.2 两扇窗（团长 2026-12-27 指定的最小界面）

| 件 | 状态 | 说明 |
|---|---|---|
| 圈选定格 + 标注窗 | 代码写完、**自测绿、人眼未验** | `picker/freeze.ps1` + `lib/ps-frozen.ps1`；`schema/freeze.schema.json` 17 个回传字段在册 |
| 匣子列表窗 | **未写** | 只有演示模型；缩略图/展开/复制 md/导出 zip/删除 四项都还没有 PowerShell 实现 |
| 启动方式 | **未写** | 计划 `圈选.cmd` / `匣子.cmd` 两个 ASCII 启动器，还没落地；所以"怎么打开两个窗"目前只能回答：命令行跑 `node picker/flow.cjs` |

## 3. 本轮改了什么（相对上一包）

1. 新增主循环 `picker/flow.cjs`：把 overlay / 探针 / 定格 / 装袋 / toast 串成一条链，失败与取消都不静默
   （取消时把人打过的原话回显到 stdout，超时同理；「重选」连按 6 次封顶报人）。
2. 定格窗换成**不透明整窗 + 帧内清晰 + 框外 0.5 压暗**，绕开 `Form.Opacity` 把自绘墨冲淡的死结；
   标注卡做成同窗子 Panel（另开窗会丢焦点、IME 候选会飘）。
3. 圈选层松手时**先藏起自己抓一张帧**再退场，让探针在无遮挡桌面上跑；定格失败也照实进卷宗降级台账
   （`capture.frozen-frame`）。
4. 契约测试 +70 条（flow 38、overlay 新增定格字段 4、其余为字段对账），并把 flow 登记进闸门清单。
5. **修掉一处会让汇报失真的东西**：`picker/overlay.contract.test.cjs` 的桩没跟上 schema 新增的
   `phase / frozenOk / frozenVia` 三个必填字段，导致闸门红（`TypeError: Cannot read properties of undefined`）。
   12-27 那包发出去时这条腿是绿的，因为定格字段还没进 schema——**这是"改了生产没改测试"的经典债，本轮补齐**。

## 4. 已经排除或付过代价的路（别再提，除非给出新证据）

| 编号 | 坑 | 结论 |
|---|---|---|
| F-001 | 从 1042 带出来的四个坑 | PS 一律 UTF-8 BOM + CRLF + 纯 ASCII；中文只能当参数传进脚本 |
| F-003 | 把"窗口被遮挡"判成"元素失效"还当成功汇报 | 五态分开，`occluded ≠ gone` |
| F-004 | 探针自报的 AutomationId 其实是窗口句柄 | 自报不当证据；`realAid` + `GENERATED_TOKEN` 白名单在册 |
| F-005 | 装袋之后台账还写着"没截图" | 装袋后 `image.*` 一律重算 |
| F-006 | 遮挡判据拿错参照物 | 探针 `-ExpectRoot` 三档读数 |
| F-007 | 圈到控件却被判成"只有像素" | 强度按**证据**判，不按入口种类判 |
| F-008 | 测试写完没现跑就算绿 | 报"通过"必须贴本轮读数 |
| F-009 | 像素探针的计数器盖掉了阈值 | PS 变量名不分大小写；尺子必须自带已知答案的自证腿（闸门 DM-019 钉住） |

**六条机制级死路**（别再提，细节在 `source/picker/README.md` 与各脚本头注释）：
① 0.32 层上画字/画框——墨先乘 0.32（白字顶到 ~82–133、红框变粉），字已挪进独立不透明窗，**框线未解决**；
② `Form.Bounds` 直填铺满全屏——默认 `StartPosition` 会重摆（实测变 513×260 小黑块），须 `Manual`+`Shown` 重申+回读；
③ node `windowsHide:true` 起 PS——造出"收得到消息但看不见"的窗，须在 `Shown` 里 `ShowWindow`+`SetWindowPos(TOPMOST|NOACTIVATE)`；
④ `TextRenderer.DrawText` 传字符串 flag——5.1 挑不出重载，在 Paint 里抛 .NET 对话框把人卡死，须显式 cast；
⑤ `PostMessage` 造不出 `e.Ctrl/e.Alt`、`BM_CLICK` 不触发 WinForms Click——自测改打按钮客户端中心；
⑥ "亮像素数量变化"证明不了压暗——0.68 系数下纯白 255→173 仍过阈值，改用平均和 + 深色档双判据。

## 5. 缺口清单（诚实版）

- **未测**：真人手拖、中文 IME 真打、`Ctrl+Enter` 与 `Alt+方向键`、多屏/负坐标/副屏不同 DPI、双层同开、
  真剪贴板通道、DOM 侧选择器、常驻探针、**触发入口**、**跨机生死线往返**。
- **已知不体面**：`freeze.ps1` 413 行越警戒线；正文里小图显示"0KB"（316 字节被取整）；活体腿会被真人打断；
  定格前的约 0.9 s 桌面空档（层已退、探针在跑）。
- **明确后置**：各家 Agent 输入框适配、界面美化、商业化（付费墙已全链拆除，禁止重入）。

## 6. 复算命令

```bash
node tools/gate/check.cjs                 # 全量闸门（含 16 套件 736 条断言）
node tools/gate/check.cjs --fast          # 快检（跳过测试，提交前必过）
node tools/gate/size-audit.cjs            # 谁逼近规模红线
node picker/flow.contract.test.cjs        # 主循环 38 条（纯桩，不起 PowerShell、不动鼠标）
node picker/overlay.contract.test.cjs     # 圈选层桥 75 条
node tests/live-e2e.cjs                   # 生死线活体腿（起自己的沙箱窗口，90 秒自退，不碰用户应用）
node tests/live-overlay.cjs               # 圈选层活体像素腿（会短暂盖屏，故不进闸门）
node tests/live-zip.cjs                   # 用 .NET 解压器交叉验整包
node cli/send.cjs --id=<批注号> --channel=drag
node cli/locate.cjs --id=<批注号>         # 显式现场核对（唯一会扫桌面的一条腿）
```


---

<!-- 下一段原文件：04-data-depth.md / 97 行 -->


# 04 · 当前数据深度（截图到底能拿到什么、封到哪一层）

> **这轮的主菜。** 事实全部来自本机真跑：`data/example-probe.json` 是探针原始回吐，
> `data/example-annotation.json` 是同一件事装袋后的卷宗（已脱敏），`data/fields.json` 是脚本从 schema 现生成的字段清单。
> 复算：`node tests/live-e2e.cjs`（起我们自己的沙箱窗口，90 秒自退，不含任何用户屏幕内容）。

## 1. 五层模型与当前落点

| 层 | 装什么 | 现在能封住吗 | 关窗/换机后还在吗 | 落点 |
|---|---|---|---|---|
| **L1 像素** | 矩形、缩放、显示器、三档截图、字节哈希 | **能**（已实现） | **在**——图与矩形都封在包里 | 已到位 |
| **L2 窗口** | 顶层窗口句柄/类名/标题、进程名、pid、门牌（exe/命令行/父进程/挖出的文件路径与 URL） | **能**（当场） | **一半**：句柄与 pid 当场作废；exe 名、窗口类名、标题里挖出的路径/URL 是静态事实，留在包里 | 已到位，但没人验证过"另一个 Agent 拿这些能不能重新打开同一个界面" |
| **L3 控件** | controlType / AutomationId / className / Framework / name / value / 同级序号 / 祖先链 / 结构路径 / 指纹 v2 | **能**（UIA 暴露的前提下） | **只在包里留下一串字符串**：树没了就无从比对，能否重建取决于应用重开后结构是否一致——**这件事从未量化** | 已到位（自证），上限未知 |
| **L4 语义** | "这是干什么用的"：功能名、所属页面/路由、DOM 选择器、源码文件+行号、周边文本语境 | **只有碎片**：`name`、`value`、祖先 `name`、窗口标题里挖到的文档路径/URL、截图本身 | 碎片在包里，**但没有结构化**，Agent 得自己从图里猜 | **当前卡在这层的门口** |
| **L5 意图** | 要谁做什么、动作对象、验收口径、紧急度、关联上下文 | **只有自由文本**：`note`（人话）+ `intent`（`reference/fix/request/…` 枚举）+ `status` + 投递回执 | 在包里（就是文字） | **未结构化**，等于把推理全推给接手的 Agent |

**一句话**：L1–L3 有硬数据、L4 只有碎片、L5 只有一句话。**深度到 L3 满、L4 约 0.3、L5 约 0.2。**
本项目真正的天花板不在"能不能截到图"，在**L4/L5 能不能被可靠地封进去、以及在什么应用上封不进去**。

## 2. 截图/探针当场实际能拿到的字段（32 个，逐条标可用性）

来源 `schema/probe.schema.json`（真源），实例 `data/example-probe.json`。

| 字段 | 含义 | 关窗后 | 备注（实测踩过的） |
|---|---|---|---|
| `point` `rect` | 取点坐标与元素矩形（物理像素） | 失效 | 圈选 inclusive，中心点允许 ±1px |
| `scale` `monitor` | 缩放（1.25）与 `<显示器1>` | 静态可用 | 缩放取 `shcore!GetDpiForMonitor`，不是自报 |
| `controlType` `localizedControlType` | 控件类型（枚举 + 本地化名） | 静态可用 | 自绘 UI 常整窗只有一个 `Pane`/`Document` |
| `automationId` | 应用自己命名的控件 ID | 静态可用 | **WinForms 会把窗口句柄塞进来冒充**——`realAid` 白名单挡掉后留空（F-004） |
| `name` `value` | 可见文字 / 控件值 | 静态可用 | 改一个字就不是它了，所以只给 `weak` |
| `className` `framework` | 类名与 UI 框架 | 静态可用 | Chromium 内部类名无语义；`WinForm`/`DirectUI`/`WPF` 可分档 |
| `clickable` `isEnabled` `isOffscreen` `hasKeyboardFocus` | 交互态 | 失效 | 只描述按下那一刻 |
| `runtimeId` `nativeWindowHandle` | UIA 运行时 ID / 原生句柄 | 失效 | 进程重启就变，**绝不当身份用** |
| `windowTitle` | 窗口标题 | 静态可用 | 门牌从这里挖文档路径与 URL |
| `processId` `processName` `topProcessId` `topProcessName` | 进程归属 | pid 失效、名字可用 | 管理员窗口读不到（跨完整性级别） |
| `topHwnd` `rootHwnd` `topWindowClass` | 顶层窗口 | 句柄失效、类名可用 | 现场核对靠它分清"被压着"与"关了" |
| `expectRoot` `expectAlive` `expectRect` | 期望核对三档 | — | 显式现场核对（livecheck）用的输入 |
| `covered` | 是否被别的窗口压住 | 失效 | **必须拿真窗口比**，不能拿层自己当参照（F-006） |
| `siblingIndex` `siblingCount` | 同级序号与总数 | 静态可用（结构不变时） | 一排同样子元素不串项的关键，能把 `weak` 升到 `strong` |
| `ancestors[]` | 祖先链（类型/类名/名/句柄/同级序号） | 静态可用 | 结构路径与指纹 v2 的原料 |

**没有的**（明确说，别让方向单元猜我们有）：DOM 选择器、源码文件+行号、页内路由、无障碍属性
（`HelpText`/`LabeledBy`/`LegacyIAccessible`）、控件的可访问性树全量遍历（只走命中点往上）、
剪贴板内容、进程内文本、任何"这个控件是干什么的"的语义标注。

## 3. 装袋之后卷宗里多出来的东西

| 段 | 字段 | 说明 |
|---|---|---|
| `evidence.images[]` | `file kind w h bytes scale monitor sha1 marked allBlack failed reason` | 三档图（`target` 特写 / `context` 带红框的一圈 / `window` 整窗）；`sha1` 以**磁盘字节**算，不信探针自报；`allBlack` 用来认 DRM/安全桌面 |
| `provenance` | `exe cmdline parent windowClass url pageTitle docs[{path,via,exists,line}] reasons note` | 窗口一关就再也问不回来的来路；挖不到就进 `capture.degraded` 点名 |
| `anchors` | `fingerprint fingerprintVersion strength reason parts{framework controlType automationId className ancestorPath structurePath siblingIndex textHint}` | 四档 `exact/strong/weak/pixel-only`，**按证据判不按入口种类判**（F-007） |
| `capture` | `at tookMs complete degraded[]` | 缺了什么、为什么缺，全在包里；`complete` 由机器算 |
| `delivery` | `last{channel result target files elapsedMs} history[]` | 回执只说"已出正文"，**不吹"已送达"** |
| `livecheck` | `at state basis detail tookMs` | 五态，只有显式调用才写 |

## 4. 一条真样本的形状（沙箱夹具，非用户屏幕）

```
target.kind=uia  app{process powershell, framework WinForm, rootHwnd 37817876, elementAccess true}
element{Pane, class WindowsForms10.Window.8.app.0.3b1aea_r13_ad1, sibling 0/2, rect 372,262 120x80}
anchors.strength=strong  reason=靠结构位置+同级序号，布局大改会失效  fingerprint v2
capture{tookMs 2491, complete false, degraded[provenance.url]}
evidence.images=[target 120x80 316B, context 560x520 27KB(已画红框), window 640x420 3.9KB(已画红框)]
provenance{exe <windir>\System32\WindowsPowerShell\v1.0\powershell.exe, docs[tests/fixtures/sandbox-form.ps1 via cmdline exists true], note 父进程 node}
```

完整件在 `data/example-annotation.json`；渲染给 Agent 读的正文在 `data/example-annotation.md`
（正文里图给的是**打开那一刻的绝对路径**，因为对方终端不会解析相对路径——这条是设计取舍，不是漏改）。

## 5. 三个必须说白的"有值≠可信"

1. **`automationId` 会被句柄冒充**：WinForms 把 `nativeWindowHandle` 写进 aid。我们的处置是挡掉并留空，
   代价是这条记录从 `exact` 掉到 `strong`。**字段在不在，取决于应用愿不愿意好好命名。**
2. **自绘 UI 直接把 L3 抹平**：Chromium 内部、游戏、未开 Accessibility 的 Electron，命中点读到的是
   整窗或空壳 → 卷宗退成 `region` + `pixel-only`。这类占比**从未统计过**。
3. **`covered`/遮挡判据需要参照物**：我们自己的层压在上面时，探针会把"我们的层"认成目标（F-004 同族），
   所以顺序被写死成"层先退、再探针"，代价是中间约 0.9 s 桌面没有遮挡层。

## 6. 从没量化过、但决定成败的两件事（本轮请对方重点想）

- **命中率**：同一元素在不同时刻/不同窗口状态下，指纹能不能找回？改版后掉多少？
  现在**只有单例**（"命中/没命中"），没有分母。匣子里 2 条样本的档位分布（`exact` 1 / `strong` 1）**不算数**。
- **上限在哪、怎么诚实降级**：哪些 UI 天生不可能（自绘、跨完整性、DRM 全黑帧）？
  不可能的时候包里该写什么，才能让接手方**不白跑一趟**、也不误以为还有隐藏信息？


---

<!-- 下一段原文件：05-task.md / 93 行 -->


# 05 · 任务：请围绕**数据层深度**提假设（本轮不做 UI）

## 0. 边界（先说清，否则你写不出我能用的东西）

- **不要 UI 层建议**。框怎么画、卡放哪、配色、动效、列表窗长什么样——本轮一律不收（界面还在改，收了也用不上）。
- **不要代码**。要的是**假设 + 实验设计 + 判定标准 + 天花板在哪**。
- 我**看不见你的机器**，你**看不见我的屏幕**。所有结论我按本机实测判，**不按说理漂亮程度判**。
- 我拒绝这类方案：要用户装东西、要签名/管理员、要注入系统输入（`SendInput` 一律禁）、要"每天记得做一下"、
  把一个模块做成 3000 行、把付费/授权机制重新引入。
- 我欢迎这类方案：**换一层机制**（我在错误的层上打补丁的直觉经常迟到），以及
  "这件事的天花板本来就在这儿，别做了"的斩断。

## 1. 题目

一条批注进匣子之后，**关掉原窗口、换一台机器、拖进一个不装我们任何插件的 Agent**——
它到底还能不能知道"人说的是哪一个东西"？把这个问题拆成五问，逐问作答。

### 必答五问

1. **重建力**：L1 像素 / L2 窗口 / L3 控件 / L4 语义 / L5 意图（定义与现状见 `04-data-depth.md`）——
   关窗后、换机后、应用改版后，**哪几层能从包里的材料重建出来**？给分层判定，不要笼统说"看情况"。
2. **可封数据项与格式**：每层**还能多封进什么**、以什么格式（字段名 + 类型 + 上限字节），
   以及封进去之后**接手方读它的成本**（要不要工具、能不能纯文本读懂）。
   注意：包是给 LLM 读的，不是给数据库读的——请考虑"自解释"的权重。
3. **语义层怎么拿、代价多大**：L4 现在只有碎片（`name`/`value`/祖先名/标题挖出的路径与 URL）。
   要拿到"这是干什么用的"，可行路径有哪些（UIA 无障碍属性扩展 / 周边文本聚类 / OCR 锚点 /
   让 Agent 反问用户 / 本地视觉模板 / CDP 拿 `_debugSource` 直连源码位置）？
   **每条给：本机 30 分钟内能不能出第一个读数、需要的前置、失败模式、我方要改哪几个文件。**
4. **命中率怎么先量化**：在**没有真靶子**之前，工程上如何造一个可重复的对照台把"指认上限"测出来？
   （我方现成条件：Windows 自带的 WinForms/记事本/资源管理器/Edge 当靶子、`tests/fixtures/sandbox-form.ps1`
   自起窗口、`node cli/locate.cjs --id=…` 已能出五态、改版可用"同一窗口改布局/改文案/换类名"三种扰动模拟。）
   请给出**分母怎么定、样本量多少、什么算命中**，以及一个能在本机一晚跑完的实验设计。
5. **天花板与诚实降级**：哪些 UI 天生不可能（自绘、跨完整性级别、DRM 全黑帧、虚拟化列表、远程桌面）？
   不可能时包里该写什么形状，才能让接手方**不白跑一趟、也不误以为还有隐藏信息**？
   如果结论是"某些场景只能靠 Agent 反问用户"，请直说，并给出**反问该带哪几句材料**才问得准。

## 2. 产出形状（照这个写，我才能直接开跑）

每条假设一段，字段齐全：

```
H-<题><序>  一句话主张（可证伪）
  判据      跑出什么读数算活、跑出什么算死（要带数字/单位）
  实验      本机 30 分钟内怎么做：起什么、量什么、用什么当参照（"别人家的眼睛"）
  前置      需要装什么/签什么/开什么调试口（写"无"最好）
  失败模式  最可能怎么骗人（假绿/假红）
  落点      若成立，我方要改哪几个文件；若不成立，下一轮该换哪一层
```

- **一轮 ≤12 条假设**（含我方自提，见协议 §8），**≤3 条方案/建议**（推翻设计、加机制、改口径都算方案）。
  超出的下一轮再谈——别把一轮塞成清单。
- 不能证伪的，请标成"**这是立场，不是方案**"，我会归档但不排实验。
- 每条 30 分钟是**单次实验**的上界，不是整条研究的上界；一个假设需要多轮请写清第一轮测什么。

## 3. 我方已排好的实验台（你写实验时可以直接用）

| 能力 | 现成命令 | 状态 |
|---|---|---|
| 取一个真元素的 32 字段 | `node picker/pick.cjs --point=x,y --raw` | 可用 |
| 装袋成卷宗（含三档图与门牌） | `node picker/pick.cjs --point=x,y --note=… --save --root=<临时匣子>` | 可用 |
| 出正文 / 出整包 | `node cli/send.cjs --id=… --channel=drag` | 可用 |
| 现场五态核对 | `node cli/locate.cjs --id=…` | 可用 |
| 自起沙箱窗口当靶子（不碰用户应用） | `tests/fixtures/sandbox-form.ps1`（90 秒自退） | 可用 |
| 像素取证（判"框内清晰/框外压暗/红边"） | `tests/fixtures/mk-two-tone.ps1` + `probe-png.ps1` + `find-window.ps1` | 可用 |
| 半份包/换字节检测 | `tests/live-zip.cjs`（.NET 解压器交叉验） | 可用 |
| 真桌面盖屏类实验 | `tests/live-*.cjs` | 可用，但**需团长在场**（会短暂盖屏） |

## 4. 我会怎么回你

每条假设回**三态之一 + 读数 + 复算命令**：**活了 / 死了 / 没测到**。
死了的会带**怎么死的**（含骗人的那条判据长什么样），请把它当下一轮的输入，不要当驳回。
死了的假设连同死法归档进 `docs/research/hypotheses/`，**下一轮再引用它＝违规**。

## 5. 我方自己的候选（占额度，请一并推翻或加固）

- **H-4a**：探针加抓 UIA 无障碍属性（`HelpText`/`ItemStatus`/`LabeledBy`/`LegacyIAccessible`），
  能在原生 UI 上把 L4 从碎片升到"有一句功能描述"，不需特权。判据：改版前后该字段稳定率 ≥80% 算活，普遍为空即判死。
- **H-7a**：改版对照台量化命中率——同一窗口三种扰动（挪位/改文案/换类名）各 20 次，得出四档各自的找回率。
  判据：跑完能给出四个百分数与区间，否则算"没测到"。
- **H-8a**：生死线的瓶颈不是数据缺失，是正文没把"怎么找回"写成给 Agent 的指令——把五态翻成三句话指令塞进
  md 顶部。判据：同批卷宗带指令 vs 不带，在两个陌生 Agent 上各 10 次，比对"找对东西"的比例。
