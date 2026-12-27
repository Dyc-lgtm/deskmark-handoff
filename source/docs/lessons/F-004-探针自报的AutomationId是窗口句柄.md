# 探针自报的身份是假的：WinForms 把窗口句柄当 AutomationId 吐

日期：2026-12-27　｜　代价：1 条假 exact 落进真卷宗 + 1 张"整窗图"其实是元素那块（多花约 40 分钟现扫对答案）
现场：为了不再空口讲白话，本笔第一次让 `pick.cjs --save` 真跑起来截屏——抓自己起的沙箱 WinForms 窗口。
返回的 `annotation.json` 里：

```
element.automationId     = "3344492"
element.nativeWindowHandle = "3344492"
anchors.strength         = "exact"
anchors.reason           = "应用自己命名的控件（AutomationId+Framework）"
```

那个"AutomationId"就是 HWND 的十进制写法，**每次启动都不一样**。同一轮里 `-Handle` 传给截图探针的是
元素自己的 HWND（WinForms 一个控件一个句柄），于是 `window.png` 截回来 120×80，和 `target.png` 一模一样，
"整窗图"是假的。

我错在哪：
1. 把探针字段名当成字段含义——`automationId` 这个名字是 UIA 的槽位名，不是"应用自己起的名字"的担保；
   M1 只在 Chromium 应用上验过（Chrome 给的是真 DOM 身份），就以为这条对所有框架成立。
2. 把 `-Handle` 当成"窗口句柄"，没现扫过 `GetAncestor` 的返回值；`GA_ROOT` 传 0 直接返回 NULL，
   正确值是 **2**（`GA_PARENT=1 / GA_ROOT=2 / GA_ROOTOWNER=3`）。
3. 两条都是**只有真跑一遍才暴露**的：闸门 409 条断言全绿，包里的东西照样是假的。这正是团长说的"像 demo"。

判据落点：
- `core/norm.cjs → realAid()`（纯数字、或等于句柄的 AutomationId 不当身份），
  消费点：`core/annotation.cjs` 的 `deriveStrength` / `buildAnchors` / `ancestorPath` / `hasRealAncestor`，
  以及取证入口 `picker/pick.cjs → toTarget`（合成的干脆不进 target，门牌里另有 nativeWindowHandle）。
- `core/annotation.cjs → GENERATED_TOKEN` 新增点分十六进制尾巴一档，
  挡 `WindowsForms10.Window.8.app.0.<hex>_rN_adN` 这类 per-run 类名。
- 反例钉在 `core/annotation.contract.test.cjs`（7 条：假身份不报 exact、不进指纹、换句柄指纹不变、
  同级序号仍能区分、真命名控件不许误伤）。
- 整窗那条腿只能靠活体：`tests/live-capture.cjs` 传**子控件句柄**并要求 `window 宽 > target 宽 × 2`；
  `tests/live-e2e.cjs` 从 `pick --save` 出来的真卷宗里再验一次（实测 640 > 120）。

未覆盖：
- WPF 的 `AutomationId` 由 XAML 的 `x:Name` 决定，是真身份；这条规则只压数字，不会误伤，
  但**非数字的合成 id**（比如某些控件吐 `"AutomationId_123"`）现在仍会被当真身份——没有框架级白名单可依据。
- 提权进程读不到元素的场景仍未实测（UIAccess 墙），与本题无关但同属"探针自报不可信"这一类。
