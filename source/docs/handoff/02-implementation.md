---
packet_id: dmk-2026-12-28-t5r2
tier: T5
role: implementation
run_id: gate-20261228-t5b
exp_id: —
hyp_id: —
generated_at: 2026-12-28T00:40:00+08:00
token_estimate: 2999
---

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
