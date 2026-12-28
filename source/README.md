# DeskMark · 圈选匣子

Windows 桌面上圈选**任意应用**的**任意元素**或**任意区域**，写一句批注，收进「匣子」，
再投给**任意 Agent**（Claude Code / Codex / WorkBuddy / Qoder / DeepSeek harness）。
Agent 拿到的不是一张截图，而是**能当场定位到那个东西的坐标＋身份指纹＋可读正文**。

## 用户怎么用（目标形态，第 3 节是进度）

1. 按全局热键（或点输入框旁的匣子按钮）→ 屏幕进入圈选态。
2. 单击一个控件，或像截图一样拖一块区域 → 自动抓元素身份（UIA）＋区域截图＋可读文本。
3. 写批注（打字或说话）→ 存进匣子。
4. 匣子里每条批注一个「发送」；可多选一起发。发出去的可以是：富文本粘贴、Markdown、PNG、一份 `<id>.zip` 整包，
   或走 MCP/插件直连——**同一条数据，四种出口**。拖不动文件夹的窗口就拖那份 ZIP。

## 为什么值得做

- 截图给 AI 只能靠像素猜（公开评测里，专业软件小图标定位最好成绩 18.9%，GPT-4o 0.8%）。
- 元素身份是 AI 现在**完全没有**的入口：桌面 UIA/AX/AT-SPI 树里有，但没人把它变成「人可圈、AI 可读」的中转层。
- 只做本机、只在用户主动圈选时采集——**圈选本身就是最小授权**，比全程直播桌面屏幕干净。

## 现状与里程碑

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M0 | 工程骨架：目录归属、契约真源、闸门、钩子、认领台账、翻车记录 | 已完成 |
| M1 | UIA 取元素探针（无安装依赖，PowerShell 5.1 直跑） | 已完成，本机活体已跑通 5 组读数（冷起进程 1.1–1.3s；常驻路径 6–17ms），见 `picker/README.md` |
| M2 | 匣子落盘（一条批注＝一个文件夹：JSON＋MD＋PNG）＋四种出口渲染 | 已完成（PNG 那条腿在 M3 装袋里补齐，见下） |
| M2.5 | 卷宗自包含改造（ADR-0004）：契约 v2、发送链路禁扫桌面、五态现场核对拆成显式加餐、v1 记录读迁移 | **已完成**：闸门 14 项全绿（`RESULT: PASS`），在册 14 份测试 608 条断言全过；本机那条真 v1 记录实测迁移后仍能出正文（9ms，全程不碰桌面） |
| M3 | 装袋取证：截图三张（`target/context/window` + 红框 + 全黑识别）与门牌（exe/命令行/父进程 + 挖文件路径与 URL）；全屏圈选悬浮层 | **两条取证腿已完成并活体实测**：`picker/capture.*` + `picker/provenance.*`，契约 `schema/capture.schema.json`／`schema/provenance.schema.json`，`node tests/live-capture.cjs`／`live-provenance.cjs`／`live-e2e.cjs` 三 PASS（一次 `pick --save` ≈2.2s，含三次 PowerShell 冷起）。**全屏圈选悬浮层未开始**（缺的是拾取层，`capture` 已能吃任意矩形） |
| M4 | 现场找回（`node cli/locate.cjs --id=…`：还在原位/位置变了/被压着/找不到了/无法确认） | **判定内核与探针 v2 已活体闭环**：`core/relocate.contract.test.cjs` 51 条含 F-003 那六个反例（遮挡不报死、挪开找回、同矩形不同身份、列表第 N 项不串项、改文案不掉指纹、Tailwind 换类名不掉指纹）；活体腿 `node tests/live-occlusion.cjs` 拿两个自起的沙箱窗口实测 present → occluded → present → unknown（遮挡核对 1282ms，压着谁的窗口写进 `livecheck.occludedBy`）。**未覆盖**：WPF/记事本等原生框架、多屏与非 1.25x 缩放、提权进程（见 `picker/README.md` 诚实清单） |
| M4.5 | 发送编排 `cli/send.cjs`（读卷宗→出正文→**出一份 `<id>.zip` 整包**→记三态回执，全程离线可测） | 已完成，38 条契约测试断言在册（含"探针入口焊死后仍能发"与"匣子目录整个删掉后包内三样仍能还原卷宗"两条生死线腿）。打包器 `core/zip.cjs` 零依赖 STORE 法，活体腿 `node tests/live-zip.cjs` 用 .NET 解压器交叉验过：PNG 逐字节同哈希、中文不串、半份包被拒收 |
| M5 | 适配层：MCP 服务、DeepSeek harness 插件（Box/CC/Studio 输入框入口）、拖拽投递 | 未开始 |

> 「已完成」只指本机闸门与测试绿；没有活体应用实测的部分在上面明确标了未覆盖。

## 快速上手

```bash
node tools/gate/install-hooks.cjs      # 新环境第一件事
node tools/gate/check.cjs              # 全检
node picker/pick.cjs                   # 抓鼠标当前指着的元素，打印 target JSON
node cli/send.cjs --id=<批注号> --channel=drag   # 出正文并打一份可拖走的 <id>.zip（不碰桌面）
node tests/live-zip.cjs                # 活体腿：拿 .NET 解压器交叉验这份包
DMK_LIVE=1 node tests/live-teardown.cjs # 收窗回归：证明靶窗不会留在屏幕上
```

会起桌面窗的活体腿（`tests/live-*` 里除 `live-zip`、`tests/exp-*`）都要带 `DMK_LIVE=1` 前缀：不设就报
`E_LIVE_GATE` 不起窗。这是 2026-12-28 立的机制——靶窗压在屏幕上属打扰，跑完（含宿主被杀）必须自己收干净。

工程规范见 [AGENTS.md](`AGENTS.md`)，数据契约见
[docs/contract/标注数据格式-v2.md](`docs/contract/标注数据格式-v2.md`)（v1 已退役留档）。
