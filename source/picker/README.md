# picker · 桌面取元素

> 归属：`picker/` 只做"从屏幕拿事实"，归一化后进 `core/` 的契约对象。判据与选型理由见 `docs/adr/ADR-0002-原生层选型.md`。

## 文件

| 文件 | 干什么 |
|---|---|
| `uia-probe.ps1` | 一次取点：`AutomationElement.FromPoint` → 身份 + 祖先链 + 坐标 + 同级序号 + 遮挡判定（输出 `deskmark.probe/2`；PowerShell 5.1 直跑，零安装） |
| `pick.cjs` | 起探针、按 `schema/probe.schema.json` 校验、归一成 `target`、可选直接落一条草稿批注 |
| `capture.ps1` | 装袋截图：GDI+ `CopyFromScreen` 出 `target/context/window` 三张 PNG，context 上画红框，整帧全黑当场认出来 |
| `capture.cjs` | 截图桥：按 `schema/capture.schema.json` 校验、把字节读回来算 sha1、归一成 `evidence.images` + `capture.degraded` |
| `provenance.ps1` | 装袋门牌：CIM 读目标进程的 exe/命令行/父进程，再从命令行、窗口标题、元素文字里挖文件路径与 URL（纯 ASCII，PS 5.1 直跑） |
| `provenance.cjs` | 门牌桥：按 `schema/provenance.schema.json` 校验、归一成 `provenance`，挖不到的每条理由落进 `capture.degraded` |
| `overlay.ps1` | 圈选悬浮层：盖满虚拟屏、32% 不透明度，左键按下拖框（≥6px）出矩形、单击出点、`Esc` 取消、`-MaxMs` 到点自己退（输出 `deskmark.overlay/1`） |
| `overlay.cjs` | 圈选桥：按 `schema/overlay.schema.json` 校验、点/框归一成屏幕矩形，带 `-SelfTest` 自注入腿 |
| `probe-normalize.contract.test.cjs` | 归一化契约测试（不打真探针进程） |
| `capture.contract.test.cjs` | 截图装袋契约测试（喂假读数，不打真屏幕） |
| `provenance.contract.test.cjs` | 门牌契约测试（喂假读数，不起真 PowerShell） |
| `overlay.contract.test.cjs` | 圈选层契约测试（喂假读数，不起真悬浮层） |

## 怎么跑

```bash
node picker/pick.cjs --live --note="这块圈歪了" --intent=fix --save   # 先上圈选层：点一下＝取点，拖一块＝圈区域
node picker/pick.cjs --live --maxms=30000                            # 默认只给 20 秒（防挡住桌面没人兜底），要更久就顶上去
node picker/pick.cjs                                                 # 抓鼠标当前指着的元素（不给 --point 就是前台取点）
node picker/pick.cjs --point=1200,640 --raw                          # 指定物理像素点，打印探针原始 JSON
node picker/pick.cjs --note="这里错了" --intent=fix --save            # 取前台点并直接存进匣子
node picker/pick.cjs --note=… --save --nocap --noprov                        # 排障用：只取元素，别花那两次 PowerShell 冷起
```

`--live` 与直接取点的区别只在**谁决定坐标**：圈选层先上屏、你自己圈，层退掉之后才起探针，
所以探针读到的是你圈的那块中心，而不是"鼠标碰巧停在哪"。圈出来的是 `target.kind='region'`：
整块包住控件才留 `element` 身份（[F-007](`docs/lessons/F-007-圈到控件却被判成只有像素.md`)），
只圈到一块矩形则 `capture.degraded` 里会有一条 `anchors.identity` 写明"只能靠这块矩形找回"。

匣子根：默认 `var/box/`（一条批注＝一个文件夹），可用环境变量 `DESKMARK_HOME` 指到别处（**别指到 1042 的运行数据目录**）。
`--save` 存的是**按下那一刻封存的卷宗**：之后 `node cli/send.cjs --id=… --channel=file` 出正文时一次桌面都不碰（DM-007），
原窗口关了也照样能拖进任何 Agent 用。要现场核对东西还在不在，是另一条显式腿：`node cli/locate.cjs --id=…`。

## 已知拿不到元素的情况（诚实清单）

| 情况 | 现象 | 为什么 |
|---|---|---|
| 以管理员身份运行的应用 | 探针回来是空的壳（只有窗口，没身份） | 普通完整性进程读不到高完整性 UIA，跨这道墙要 `UIAccess=true`：需 Authenticode 签名 + 装在受保护目录 + 清单声明，是分发阶段的事，不是代码技巧 |
| 自绘 UI（Photoshop / Blender / 游戏 / 终端） | 只有窗口级 | 应用自己画像素，没实现 UIA 提供程序 → 只能走 OCR＋像素，`anchors.strength=pixel-only` |
| 远程桌面 / 虚拟机里的应用 | 只有像素 | 内容对本地 UIA 不可见 |
| 设了 `SetWindowDisplayAffinity` 的窗口（部分银行/DRM） | 截图黑、元素无 | 系统禁止抓取，绕它不是我们的活 |
| Chromium/Electron 深层页面元素 | 只有被"探测"后才暴露部分 | 渲染器惰性开无障碍；要 DOM 级精度得走 CDP，属 M3 之后 |

## 活体验收读数（本机实跑，非仿真）

机器：<本机>，缩放 1.25x，单屏 `<显示器1>`。日期均为 2026-12-27。
`pick.cjs` 现状＝**每次新起一个 powershell.exe**，所以下面的耗时含进程冷启动。

| 目标 | framework | 拿到的身份 | 单次耗时 | 备注 |
|---|---|---|---|---|
| 输入框（Qoder 桌面版，进程名 `Capy`） | Chrome | `ControlType.Edit` / name=`Message` / 祖先 6 层 | 1308 ms | className 是一长串 Tailwind 工具类 → **不能当身份主键**，name 才有用 |
| 聊天气泡正文 | Chrome | `ControlType.Text` / 中文 name 完整未乱码 | 1243 ms | 这条是编码修复的验收腿（早先 PS 5.1 按 OEM cp936 输出把中文打烂） |
| 同坐标 `1400,1310` 连跑两次 | Chrome | `ControlType.Group` / className=`rlClhW_layer` / rect 一致 | 1262 → 1181 ms | 身份与 rect 两次完全一致 → 指纹可复算，不是每次抖 |
| 窗口左上 `60,60` | Chrome | `ControlType.Group` | 1099 ms | |
| 前台取点（不带 `--point`） | Chrome | `ControlType.List` / **nativeWindowHandle=0** | 1146 ms | Electron 窗口句柄能给 0 → 句柄也不能当主键 |
| 资源管理器任务栏（今日早先一次，同坐标 `1400,1310`） | DirectUI | `AutomationId=StatusBarModuleInner` | ≈1.07 s | 原生非 Chromium 应用的腿。**后来同坐标再探已是 Capy** → 这正是"批注是快照、现场会变"的活例证（见 ADR-0004），不是探针 bug |
| 自起的 WinForms 沙箱窗口里的面板 | WinForm | `ControlType.Pane` / **automationId == nativeWindowHandle** / class `WindowsForms10.Window.8.app.0.<hex>_rN_adN` | 1980 ms（含截图装袋） | 原生 WinForms 腿。**两条假身份当场暴露**，见 [F-004](`docs/lessons/F-004-探针自报的AutomationId是窗口句柄.md`) |

### 常驻路径（M3 的选型依据，测量夹具、非产品代码）

同一台机器、同一 UIA 调用（`FromPoint` + 6 层祖先 + 读 5 个字段），差别只在**不重复起进程**：

| 量 | 读数 |
|---|---|
| 常驻进程冷启动 | 647 ms（一次性） |
| 启动后首笔取点 | 64 ms |
| 之后连续取点 | **6 / 7 / 8 / 17 ms** |
| 进程内 Stopwatch 单测 | 首次 99 ms，之后 5.5–8.2 ms |

→ 结论：**悬停高亮该走常驻探针，不必先换 Rust/C++**（ADR-0002 触发条件按这条改窄过）。
测量脚本落 `var/out/ps-server.ps1` + `ps-client.cjs`（不入 git，属一次性夹具）。

### 装袋的活体读数（图 + 门牌）

跑法：`node tests/live-capture.cjs`、`node tests/live-provenance.cjs`、`node tests/live-e2e.cjs`、`node tests/live-zip.cjs`（四条都是活体腿，不进闸门清单）。
只截自己起的沙箱窗口（白底 + 一块 `rgb(0,90,200)` 的 Panel），门牌那条拿**测试自己的 node 进程**当靶子，
**不碰团长正在用的任何程序**；每次跑按 pid 换落点，防上一轮残留窗口压在同一块像素上骗过读数。

| 腿 | 读数 | 怎么证的 |
|---|---|---|
| 三张图 | `target.png` 120×80 / `context.png` 560×520 / `window.png` 640×420，全带 sha1 | 读回 PNG 逐点采样，不看探针自报 |
| 红框落点 | context 的 `(220,220)` 采到 `r=255 g=0 b=0`，`(282,262)` 仍是那块蓝 | 坐标签错一位就露馅 |
| 没截到别人的桌面 | context 的 `(520,420)` 仍是沙箱白底 | 红框外一寸内没有外来内容 |
| 缩放与屏号 | 每张图带 `<显示器1> @1.25` | `MonitorFromPoint` + `GetDpiForMonitor`（POINT 只能逐字段赋值，`New-Object Type(a,b)` 在 5.1 绑不上结构体构造） |
| 门牌 | exe 读到 `node.exe`；命令行带脚本名；从命令行挖到 `tests\fixtures\sandbox-form.ps1`（`exists=true`）；`https://…` 认成 URL；父进程记进 `note` | 探针自报 614ms，含 powershell 冷起 1362ms（`tests/live-provenance.cjs`） |
| 挖不到时 | 假 pid 那条回三条英文原因（进程表读不到 / 没 URL / 没文件路径），`provenance` 留空而不是空串冒充 | 同一脚本第二条腿 |
| 台账不矛盾 | 三张图齐了，`capture.degraded` 只剩 `provenance.url`；建档时那条"还没截图"被冲掉 | 2026-12-27 活体先抓到自相矛盾，见 [F-005](`docs/lessons/F-005-装袋后台账仍写着没截图.md`) |
| 整条链耗时 | 截图探针自报 242–332ms；`pick --save` 端到端 `capture.tookMs` 2172–2293ms（含元素/门牌/截图三次 PowerShell 冷起） | 见上表 WinForms 行 |
| 生死线 | 关掉那个窗口之后，`sendOne` 仍出正文（6–10ms），且 `spawnSync` 被焊死后不炸 | `tests/live-e2e.cjs` 把探针入口整个禁掉再发 |

### 出包（一条 ZIP 拖走）的活体读数

跑法：`node tests/live-zip.cjs`。图是自己画的（`tests/fixtures/make-png.ps1`），解包用**别人的读者**（.NET `System.IO.Compression.ZipFile` + `System.Drawing`），不拿自家解析器自证。

| 读数 | 结果 | 怎么证的 |
|---|---|---|
| 打包耗时 | `sendOne` 全程 11ms，包 3804 字节（含 366 字节 PNG，STORE 法不压缩） | 现算，非估算 |
| 第三方打得开 | BCL 读到 3 条、条目名与尺寸两边一致，`ExtractToDirectory` 不报错 | `tests/fixtures/unzip-verify.ps1` |
| 二进制不损 | 解出的 PNG 与原文件 **sha256 相同**，`System.Drawing` 中心像素 `0,90,200` 两边一致 | 逐字节哈希＋真解码，不看探针自报 |
| 中文不串 | 正文里的中文原话在解压件里命中，UTF-8 名字标志被 BCL 认账 | 同一脚本 `-Marker` 那条腿 |
| 半份包拒收 | 截掉 30% 尾巴后 BCL `OpenRead` 直接抛错，不会"打开再说" | 同一脚本最后一条腿 |
| 不自我嵌套 | 重打时上一轮的 `<id>.zip` 不在打包清单里，两次字节数一致 | `core/store.contract.test.cjs` |

### 探针 v2：同级序号与遮挡（M4 的活体腿）

跑法：`node tests/live-occlusion.cjs`（活体腿，不进闸门清单）。自己起两个沙箱窗口让 B 压住 A，全程只碰自己的窗口。

| 读数 | 结果 | 怎么证的 |
|---|---|---|
| 顶层窗口句柄 | `target.app.rootHwnd` 与沙箱窗口 `Form.Handle` 完全一致（实测 7409006） | 探针走 `GetAncestor(GA_ROOT=2)`；同表 Electron 行 `nativeWindowHandle=0` 说明句柄不能当身份主键，只当"这是哪个窗口"的把手 |
| 同级序号 | 面板 `siblingIndex=0 / siblingCount=2`（面板＋标签） | `TreeWalker.GetPreviousSibling/GetNextSibling` 实走；超上限回 −1，归一化时整个字段缺席，绝不落成"第 −1 个" |
| 锚点升档 | WinForms 面板 `weak → strong`（理由：靠结构位置+同级序号，布局大改会失效） | 从 `pick --save` 出来的真卷宗里读，不靠单测自证 |
| 遮挡三档 | A 独占 → `present`；B 压上来 → `occluded`，`livecheck.occludedBy`＝`powershell（WindowsForms10.Window.8…）·同一程序的另一个窗口`；关掉 B → 回 `present`；关掉 A → `unknown`（依据 `window`，原话「这个位置上的也不是它了」） | 四档各重起一次探针戳同一像素点，单次 1282ms（含 PowerShell 冷起） |

判据要点：**遮挡要对着"卷宗里那个窗口"比，不是对着"探针刚读到的元素"比**——UIA `FromPoint` 报的本来就是最上面那个元素，只比它自己所属根窗口与置顶窗口，"同程序自压"这种最常见的情形结构性测不出来（[F-006](`docs/lessons/F-006-遮挡判据拿错了参照物.md`)）。所以核对时把卷宗的 `rootHwnd` 作为 `-ExpectRoot` 传给探针，由它回 `expectAlive`／`covered`／`expectRect`。

### 圈选层的活体读数（M3 的另一半）

跑法：`node tests/live-overlay.cjs`（活体腿，不进闸门清单）。**全程只往自己那个悬浮层的窗口句柄 `PostMessage`**——
不打系统级输入，团长的鼠标键盘照常能用；靶子仍是自起的沙箱窗口。

| 读数 | 结果 | 怎么证的 |
|---|---|---|
| 自己收到的框 | 发出 `(vs+120,80)→(vs+340,260)`，回 `rect{x:120,y:80,w:221,h:181}` | 消息真走过 `WM_LBUTTONDOWN/MOVE/UP` 的窗口过程，不是 node 端算出来的 |
| 尺寸含边界 | `w/h` ＝两点之差 **+1**（红框按下像素也算在内），非拖拽框常见的"差值" | 同一坐标两次跑必须一致，差一位就是 inclusive/exclusive 打架 |
| 屏幕与缩放 | `screen 2560×1440`、`scale 1.25`、`scaleVia=shcore` | `SetProcessDPIAware()` 先调，坐标才是物理像素；缩放走 `GetDpiForMonitor` |
| 层自身耗时 | 悬浮层 127–219ms；含 powershell 冷起 1.2s | 出包时刻现算，冷起单独列出（不混进"层的成本"） |
| 没人操作时 | `-AutoCancelMs=700` → `ok:false / cancelled / no-selection (Esc or timeout)`，`tookMs=722` | 到点自己退，且**不长出 rect 也不长出 point**（空框装袋＝假卷宗） |
| 不留层 | 三条腿跑完 `find-window.ps1` 找 `DeskMark pick layer` 均 `count=0` | EnumWindows 现扫；盖着一层不消失就是把人桌面糊了 |
| 端到端 | 层 → 真 UIA 探针 → 落盘：`kind=region`、`rect{x:252,y:268,w:145,h:105}`、`scale=1.25`、`element=Pane`、`strength=strong`、`target.png` 145×105 | 存的矩形＝圈的矩形；截图尺寸＝矩形尺寸，不是探针自报 |
| 端到端耗时 | `capture.tookMs` 2363–2653ms（层 + 元素探针 + 截图 + 门牌，四次 PowerShell 冷起） | 常驻探针路径接上后这一档应显著下来（见上面 M3 选型表） |

### 还没测的腿（别当成已验收）

- WPF / 记事本（RichEdit）/ Win32 原生按钮：只跑过 WinForms 与一次 DirectUI，**其余原生框架未实测**；
- 管理员权限应用 → 预期拿不到元素（UIAccess 墙），截图与 CIM 命令行也预期被挡，**未实测**；
- 浏览器网页元素的 `url`/`pageTitle`：只测过字符串里现成带 URL 的情形，**没真从浏览器标题挖过**；
- 多屏、非 1.25x 缩放、竖屏 → 未覆盖（本机只有一块 1.25x 屏）；
- `SetWindowDisplayAffinity` 的保护窗口 → 全黑识别逻辑已写、判据已钉测，**没有真样本**；
- 遮挡只在**同程序自压**（两个自起沙箱窗口）上活体实测过；跨程序压盖（如会议软件盖浏览器）只走了假读数的契约腿，**真桌面跨程序未实测**——不想在团长正在用的界面上开这个试验；
- 圈选层的**手拖**那一半未实测：活体腿是用 `PostMessage` 把三条鼠标消息发给自己那个句柄，验的是窗口过程、坐标换算、退出上界与不留层，
  **没有验"人手拖的感觉"**（起框阈值 6px、拖过头出屏、拖到别的显示器）——这一半要团长上手才测得出，且我不想在自己身上假称测过；
- 圈选层与遮挡的相互影响：正常流程是"层先退、再探针"，活体已钉住不留层；但**两层同时开**（连按两次热键/上一次没退干净）时
  探针会读到自己的遮罩并把它报成压着的东西，没有"这是我自己的壳"这一档，未实测；
- 多屏、非 1.25x 缩放、竖屏 → 未覆盖（本机只有一块 1.25x 屏）；圈选层目前按虚拟屏整幅铺，副屏上的目标未测。
