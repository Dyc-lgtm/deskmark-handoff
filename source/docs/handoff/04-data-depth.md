---
packet_id: dmk-2026-12-28-t5r2
tier: T5
role: data-depth
run_id: live-e2e-20261227-2049
exp_id: EXP-4a
hyp_id: —
generated_at: 2026-12-28T00:40:00+08:00
token_estimate: 2579
---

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
