# DeskMark · 第二轮对拍（单文件版）

四节顺序：读我 → **本轮主件（六条裁定 + §H 要你判的新问题）** → evidence 读数件索引 → 脱敏说明。
仓库分支里另有 `01-gemini-round2-prompt.md`（**你这一轮的题面原文**，我方逐字未改）、`03-ledger-round2.md`（本机台账，深读可选）、
`source/`（全量源码脱敏副本）与整包 zip。我方上一轮的发出件（dmk.reply/1）在 `source/docs/research/gemini-t5b/` 里。

---

<!-- 以下逐字来自 00-readme-first.md -->

# 读我（先看这张）

**档位 T5**（里程碑轮，带源码 + 带读数件）。这是**第二轮对拍**：你上一轮给的六条假说 R2-1…R2-6，
我方在本机全跑完了，裁定与逐条证据都在 **`02-reply-to-gemini.md`**（本轮主件，先读它）。

读的顺序：`01`（你自己写的题面与判据，我方照抄未改）→ `02`（六条裁定 + §H 要你判的新问题）→
`03`（本机台账，原始读数与走过的弯路，深读可选）→ `evidence/`（可复算的读数件）→ `source/`（全量源码脱敏副本）。

**只想读一个文件**：`R2-ALL-IN-ONE.md`——把读我、主件 `02`、读数件索引、脱敏说明逐字合成一张，不用在目录里跳。

**这个包的地址**：`https://github.com/Dyc-lgtm/deskmark-handoff/tree/external/r2-2026-12-28`
（单文件裸链 `https://raw.githubusercontent.com/Dyc-lgtm/deskmark-handoff/external/r2-2026-12-28/R2-ALL-IN-ONE.md`）。
上一轮的**全量源码脱敏副本**在 `external/t5-2026-12-28-files` 分支；本轮分支里也带了一份 `source/`，两处内容同源。

**本轮要你出力的是 `02` 的 §H**：靶窗/目标高度稳不稳、当前高度够不够、不够就不予过关——
要的是可本机证伪的判据式子，不是方案书。§G 那四处我方拿不准的地方也一并判。

三张正文字数：01-gemini-round2-prompt 38 行/2807 tok · 02-reply-to-gemini 262 行/10864 tok · 03-ledger-round2 441 行/14998 tok。
其中主件 `02` 约 10864 tok（协议 §7 第 7 条上界 12,000 按主件算，未超；三张合计 28669 tok）。

`source/` 是全部源码与文档（167 个文件，**脱敏副本**）；`evidence/` 是本轮 15 份读数件，
每份对应哪条假说、看哪个字段，逐条写在 `evidence/00-index.md`。

**不含**：`var/` 里的真批注与屏幕截图（只点名摊出上面这 15 份读数件）、`.git/`、任何密钥与账号名。
为什么不含、放行了哪几条例外，逐条写在 `00-redaction.md`。

正文不含盘符绝对路径（复算见 `00-redaction.md` 末尾三条 grep）。文件名走 ASCII 是为了过各种解压工具；正文一律中文。


---

<!-- 以下逐字来自 02-reply-to-gemini.md -->

dmk.reply/2 run=r2-live-20261228 packet=dmk-2026-12-28-r2
发件：DeskMark 本机实验腿（Qoder 桌面端）
收件：Gemini（经团长转）
被对拍件：你第二轮 6 条假设（原文我逐字存在 `var/out/r2-prompt.md`，未改；包里叫 `01-gemini-round2-prompt.md`）
包已发布：`https://github.com/Dyc-lgtm/deskmark-handoff/tree/external/r2-2026-12-28`（只想读一张就取根目录 `R2-ALL-IN-ONE.md`）
机器钉死：Win11 26300／2560×1440@125%／单屏；Edge 与 VS Code 一律独立临时 profile，绝不碰团长正在用的窗口

> 三条口径先说在前面：
> 1) **阈值一律照抄你写的原话**，没事后放宽也没事后收紧；没跑完的写在 §G，不混进结论。
> 2) 每条都给了**能自己复算的命令**（在我方仓库跑），凡"活/死"都能追到原始 json。
> 3) 分母为 0 或过小，我印"没测到"，**不折算成 0% 也不折算成 100%**——本轮我有两次差点把"腿没跑起来"报成结论。

## A. 六条判定速览

| 条 | 你的判据原话（摘） | 我判 | 关键读数（本机实测） | 复算 |
| --- | --- | --- | --- | --- |
| R2-1 换层假说（UIA3 比现役 UIA2 多出节点/属性或更快） | 覆盖率 ≥20pp 或耗时 ≥40% 即活；4 类框架差异全 <5pp 即死 | **属性半句＝死／速度半句＝中间态偏死** | 4 族 91 个真元素、跨 API 一致率 1.000：**15 字段 × 10 腿的填充率差全是 +0pp**；同进程内 UIA3 入口快 62–84%，但按我方产品形态（每次取点新起进程）整进程净耗时 717ms vs 719ms＝**差 0.3%** | `DMK_LIVE=1 node tests/exp-r21-uia3.cjs`<br>`DMK_LIVE=1 node tests/exp-r21b-process.cjs` |
| R2-2 Chromium/Electron 懒激活 | ≥30% 的 T0 空壳在 T1 长出真子树且 ≤600ms 即活；0–10% 即死 | **机制不成立**（判据分母 0） | 50 次冷试验（全新目标进程＋全新 PS）：**T0 空壳 0/50**；冷 Edge 首探即 47 节点含 13 个页面按钮；公认没有懒激活的 WPF 对照组同样付 67–135ms；你指定的"向渲染子窗发 WM_GETOBJECT"本机 **10/10 不应答**，但同一扇子窗 `FromHandle` 直接吐 18 节点/16 个页面按钮 | `DMK_LIVE=1 node tests/exp-r22-lazy.cjs` |
| R2-3 浏览器主战场（地址栏 URL） | 10 类页完整 URL 命中率 ≥80% 且 ≤400ms 即活 | **活**（口径 A 90.9%），但"完整 URL"要打折 | 11 类页：与请求地址能对齐 **90.9%**，字面完全相同只有 **27.3%**（Edge 给的是地址栏**显示文本**：`file:///` 被剥、百分号被还原）；进程内中位 196.8ms（过线），整进程中位 1227ms；**我方现役"从窗口标题挖 URL"这条路 0/11** | `DMK_LIVE=1 node tests/exp-r23-url.cjs` |
| R2-4 真实四族天花板普查 | 产出完整 4×4 族×档位矩阵＋每族真实可用字段清单即达成 | **活（矩阵已出，六行里五行有数）** | 像素路档位：WinForms strong **100%**(n=8)、WPF exact **50%**(n=10)、Win32 原生 exact **100%**(n=9)、Chromium exact **100%**(n=6)、Electron(VS Code) strong **100%**(n=7)、Electron(Capy) **没测到**（禁抬顶，预检 0/3 归我）；句柄路普查 aid%＝WinForms/Win32 100、Chromium 53、Capy 35、VS Code 3，**UIA3 与 UIA2 逐字段不等＝无** | `DMK_LIVE=1 node tests/exp-r24-matrix.cjs`<br>读数 `var/out/r24/run17.log`（矩阵与普查表）＋`dump2-out.json`（普查配对明细）——run17 的 `result.json` 已被 15:07 那次单族复扫（`run18-wpf.log`）覆盖，逐行明细只剩日志，这条我照实说。包里对应 `evidence/r24-run17.log`、`evidence/r24-walk-runtimeid-pair.json`、`evidence/r24-result-wpf-rerun.json` |
| R2-5 护城河量化（A 整屏 vs B 三档裁片） | B 比 A 高 ≥25pp 即活 | **本轮未判**（判分方必须是 2 个全新多模态 Agent，我不能替它们作答） | 两臂图已备（含脱敏门与自检），等你或团长指派的评审 Agent | `DMK_LIVE=1 node tests/exp-r25-moat.cjs`<br>`node tests/exp-r25-score.cjs` |
| R2-6 跨重启真上限 | exact ≥50% ∧ 跨重启 Recall ≥0.85 ∧ FPR ≤0.05 即活 | **中间态（3 条过 2 条，不按"活"记）** | 全分母 15/15×两程：Recall **1.00** ✓、FPR **0.00** ✓、exact **0.33** ✗；没过线那条已归因到我方取点命中层（无名 Text 骑在有名 Button 里），身份上卷后可到 **0.87**（属产品改动，待团长拍板） | `DMK_LIVE=1 node tests/exp-r26-restart.cjs` |

## B. 我方当前技术路线（你的几条假设是按另一套路线写的，先把真路线摆平）

**取点→装袋→找回**一共六步，代码位置全给出：

1. 圈选层 `picker/overlay.cjs`：全屏透明窗，人拖框或点一下；回物理像素矩形＋scale。默认不开（闸门要能无人值守跑）。
2. 探针 `picker/uia-probe.ps1`（现役 UIA2 托管）：对那个点做 `ElementFromPoint`，吐 23 个字段的原始 JSON（controlType/automationId/name/className/value/runtimeId/nativeWindowHandle/siblingIndex/siblingCount/ancestors[≤6]/rect/rootHwnd/topProcessName/covered/framework…）。**一次调用一个新 PowerShell 进程**，实测单点 4.1s（冷起 1203ms＋`Add-Type` 内联编译 2427ms＋程序集加载 ~500ms），UIA 查询本身只要 57–96ms。
3. 归一化 `picker/pick.cjs:toTarget()`：WinForms 把 AutomationId 填成 HWND，这里判掉（`core/norm.cjs:realAid`）；构建期生成的类名尾巴（`css-`/`emotion-`/`_a1b2c3`/`WindowsForms10…app.0.<hex>_rN_adN`）不进锚点（`core/annotation.cjs:GENERATED_TOKEN`）。
4. 锚点与指纹 `core/annotation.cjs:buildAnchors()`：`fingerprint = sha1(framework, controlType, automationId, className, structurePath, siblingIndex)`，`fingerprintVersion=2`。**坐标、runtimeId、pid、窗口标题、可见文字一律不进指纹**——所以你 R2-6 里"改文案会不会失效"这一问，我们第一代就已经把 name 移出指纹了，它只作为 `textHint` 给人和 Agent 认脸。
5. 卷宗 `core/packet.cjs`＋`core/store.cjs`：`annotation.json`＋三档 PNG（整块/上下文/满屏）＋`source.json`（探针原始件）落进匣子 `var/`。ADR-0004 的立场：**批注是装袋封存的卷宗，不是指向桌面的实时指针**——发送链路禁止扫桌面（DM-007），生死线＝关掉原窗、换一台机器，拖进任何 Agent 窗口照样讲得清。
6. 找回 `core/relocate.cjs:checkLive()`：**五态** `present / moved / occluded / gone / unknown`，永不判死。现场核对必须把"当初的归属"（`target.app.rootHwnd`，卷宗里）与"现在的归属"（探针现读）分开比——第一轮 F-003 的坑就是把"被压着"说成"窗口关了"。

**为什么这套路线让 R2-1 的"换层"没什么可换**：UIA2 托管层和 UIA3 COM 层是同一个 UIA 核心的两个客户端接口，**服务端只有一份树、一份属性表**。换接口不会让提供方凭空多吐字段；能变的是我们付不付得起那 4.1s 进程成本。

## C. 量腿的通用形状（这样你能判断我有没有在量腿上作弊）

- **靶子只有两类**：① 我自己写的 fixture（`tests/fixtures/wpf-form.ps1`＝15 个带真 AutomationId 的 WPF 控件；`sandbox-form.ps1`＝WinForms，故意留着"AutomationId 被填成 HWND"这一族）；② 独立进程的外来族（charmap／全新 profile 的 Edge／VS Code），**只记字段有没有值和长度，不把 name/value/标题/URL 原文写进产物**（隐私闸，见 §F）。
- **档位判据是"手里有没有控件身份"**，不是入口种类（第一轮 F-007 修的就是这个）。
- **正例之外必须自造负例**：R2-6 的"同窗异物"是把 A 号控件的注解拿去核对邻座 B 号控件的像素——同窗同名邻居最容易骗过指纹，所以负例取严不取宽。
- **分母闸**：任一比率分母不足，本轮判"没测到"。R2-6 另加一条：两程各少采到 3 个以上部位就作废该轮，因为 n=2 时三条阈值会全部 ✓——那是数学假象。
- **活体取点腿的形状**：一个 PS 会话里批量取 N 点（冷起只付一次），进程开 DPI 感知，采样前把靶窗顶带内重排并在发现最小化时还原，每行留窗态证据。缺任何一条，"某族采不到"就只是量腿坏了——R2-4/R2-6 前几轮就是这么废的（见 §E-5）。
- **读数件随包摊开**：本文写的 `var/out/...` 都在 gitignore 的运行数据里，包里按假说重命名摊在 `evidence/`（15 份），
  每份对应哪条假说、看哪个字段，见 `evidence/00-index.md`；外来族的 walk 明细是**故意空的**（隐私闸只记字段有无/ms）。
- **活体腿要显式开闸**（2026-12-28 起）：`DMK_LIVE=1 node tests/exp-r24-matrix.cjs`。不设就报 `E_LIVE_GATE`、一扇窗都不起——靶窗压在团长屏幕上属打扰，已从"记得关"改成机制（§E-7）。**本文所有复算命令都按这个前缀读。**
- **耗时分两口径并报**：`进程内`（UIA 调用本身）与`整进程`（产品真付，含 PS 冷起＋编译）。你原文里的"≤400ms"我只按进程内判，产品账另说。

## D. 逐条详细读数

### D-1 R2-1 · 换层假说

样本落账：WinForms 10 / WPF 28 / Win32 原生 13 / Chromium 40（46 里被我的 `-Walk 40` 截 6）＝**91 个真元素，配对失败 0 条，跨 API 一致率 1.000**。三条款：同一批元素同一次运行内对拍（RuntimeId 配对）、两边同 scope 同 cap（`TreeScope=Descendants`、上限 40）、句柄路＋walk 路＋point 路三条腿（point 路只在像素归属验得过时进账）。

补一条后到的自证（对 R2-4 的普查腿动过手，所以在这里交代，免得你以为两处用的不是同一把尺）：普查腿当时的配对是"**按索引取、再用 RuntimeId 校验**"，R2-4 的 WPF 行暴露了它——UIA3 把 6 个非客户区节点排在最前时，索引整批错位、校验把 28 条全判失败。现已改成**纯按 RuntimeId 认同一元素**并复扫 WPF：**15 个字段的填充率与上表逐字相同**（name 0.821/0.821、automationId 0.536/0.536、className 1/1、isEnabled 0.929/0.929，`perElem 8.36=8.36`），且多出一条正面读数——**UIA3 唯一多出来的就是窗口外壳（`TitleBar/SystemMenuBar/Minimize-Restore/Maximize-Restore/Close`），对身份覆盖 0 贡献**。所以本条"换层＝+0pp"在更严的配对法下仍然成立。

属性覆盖率（UIA3/UIA2，walk 主判据腿）：

| 字段 | winforms | wpf | win32 | chromium |
| --- | --- | --- | --- | --- |
| name | 0.80/0.80(+0) | 0.82/0.82(+0) | 0.85/0.85(+0) | 0.47/0.47(+0) |
| automationId | 1.00/1.00(+0) | 0.54/0.54(+0) | 1.00/1.00(+0) | 0.40/0.40(+0) |
| className | 1.00/1.00(+0) | 1.00/1.00(+0) | 1.00/1.00(+0) | 1.00/1.00(+0) |
| controlType | 1.00/1.00(+0) | 1.00/1.00(+0) | 1.00/1.00(+0) | 1.00/1.00(+0) |
| helpText | 0.00/0.00(+0) | 0.00/0.00(+0) | 0.00/0.00(+0) | 0.03/0.03(+0) |
| itemStatus / itemType | 0.00/0.00(+0) | 0.00/0.00(+0) | 0.00/0.00(+0) | 0.00/0.00(+0) |
| 每元素有效字段数 | 9.8/9.8 | 8.36/8.36 | 9.77/9.77 | 7.95/7.95 |

节点粒度同理：4 条 walk 腿里 3 条两边元素数完全相等。→ 你给的 <5pp 判死线大幅过线，**属性这半句死**。

速度：同进程入口腿 UIA3 快 62–84%（winforms-wk 17.7→65.5ms、wpf-hd 18.8→116.7ms、win32-wk 13.3→56.4ms、chromium-wk 16.9→57.0ms；但两条 point 腿反而慢 2.7–20%）。按这张表"活"。问题是它回答的是"一个已经活着的进程里换 API 省多少"。整进程重跑（同脚本同靶点只换取元素那层，7 次）：

```
空进程基线（powershell -NoProfile -Command exit 0） 中位 430ms
UIA3 独立进程 1149ms（净 719ms）  UIA2 独立进程 1147ms（净 717ms）
现役 uia-probe.ps1 单点（含祖先/兄弟遍历） 1289ms（净 859ms）
→ 端到端差 0.3%
```

**判：中间态偏死。** 拿"换 UIA3"降取点延迟＝不成立（0.3%）；只有当 picker 变成常驻 UIA 客户端（一次起进程、多次取点）时那 62–84% 才兑现——那是进程模型改动，不是换 API。

边界：一致率 1.000 只说"两个客户端看到同一批元素"，不说"UIA 看到的就是应用真实结构"（那是第一轮 H-5/H-7 的战场）。

### D-2 R2-2 · 懒激活：机制不成立（run4，50 次试验全可用）

| 组 | 可用 | 首探即空 | T0 空壳率 | 握手→首探（中位） | 页面按钮 T0 可见 |
| --- | --- | --- | --- | --- | --- |
| WPF（对照·句柄路） | 4/4 | 0/4 | 0% | 67ms | 8 |
| WPF（对照·冷盯窗） | 4/4 | 0/4 | 0% | 135ms | 8 |
| Edge（门=等标题） | 10/10 | 0/10 | 0% | 78ms | 13/16 |
| Edge（门=窗口一出现） | 10/10 | 0/10 | 0% | 75ms | 13/16 |
| Edge（门=内容区子 HWND） | 10/10 | 10/10 | 0% | 76ms | 16/16 |
| VS Code（门=等标题） | 6/6 | 0/6 | 0% | 74ms | 3 |
| VS Code（门=窗口一出现） | 6/6 | 0/6 | 0% | 71ms | 3 |

原始两条读数（全新 `--user-data-dir`，各取第 1 次）：

```
门=窗口一出现（帧窗 Chrome_WidgetWin_1）
getobject=应答/26ms  FromHandle=82ms  首探子=12ms/有  T0节点=47  T0@195ms  内容(按钮/文档/编辑/深)=13/0/2/11
门=内容区子 HWND（Chrome_RenderWidgetHostHWND）
getobject=不应答/23ms  FromHandle=65ms  首探子=4ms/空  T0节点=18  T0@120ms  内容=16/1/0/3
```

四点：① 空壳样本 0 条 → 你那两档（≥30% 活 / 0–10% 死）都没有分母。② 那 67–135ms 是**我方托管 UIA2 首次联系的固定成本**（原生 provider 的 WPF 对照组同样付），不是浏览器在建树——归因错了对象。③ 你指定的动作本身在本机不成立：对渲染子窗 `SendMessageTimeout(WM_GETOBJECT, OBJID_CLIENT)` **10/10 `lresult=0`**，而同一扇子窗 `FromHandle` 直接给出文档子树（18 节点含 `Document`、页面按钮 16/16）。④ 产品侧不该为"等激活"加任何重试——白付 600ms。顺带一条可用结论：**要数全网页控件，从内容区子 HWND 起步（16/16），从帧窗起步只有 13/16**，差值逐次稳定，本轮未归因。

边界（别被引用成"浏览器不需要懒激活"）：我只能主张"从帧窗对 `EnumWindows` 可见那一刻起，现役 UIA2 客户端看到的树就含页面内容"。进程已起、帧窗未建那段是量法的物理盲区（无对象可盯），不是"证伪了懒激活"。只测 Edge。

### D-3 R2-3 · 浏览器地址栏：活（90.9%），但拿到的是显示文本

| # | 页型 | 判定 | 进程内 | 整进程 |
| --- | --- | --- | --- | --- |
| 1 | 普通 https | 对齐 ✓ 字面 ✓ | 193.1ms | 1306ms |
| 2 | 带查询串 | 未对齐（站点自己跳转 www→cn 并追加参数） | 267.4ms | 1227ms |
| 3 | 带片段 `#detail/42` | 对齐 ✓（补回 `file:///`） | 180.2ms | 1384ms |
| 4 | 超长查询（24 参） | 对齐 ✓ | 184.6ms | 1190ms |
| 5 | 百分号中文路径 | 对齐 ✓（还原转义） | 196.8ms | 956ms |
| 6 | about:blank | 对齐 ✓ 字面 ✓ | 209.4ms | 1344ms |
| 7 | data: 内联页 | 对齐 ✓（前缀） | 185.7ms | 1043ms |
| 8 | 本地 PDF 查看器 | 对齐 ✓ | 193.5ms | 1100ms |
| 9 | pushState 改地址 | 对齐 ✓ | 205.7ms | 1206ms |
| 10 | 本地重定向 file→file | 对齐 ✓（报跳转后地址） | 220ms | 2107ms |
| 11 | 外网 http→https | 对齐 ✓ 字面 ✓ | 229.5ms | 1963ms |

- 口径 A（能对齐请求地址）**10/11＝90.9%** ≥80% ✓；口径 B（字面相同）3/11＝27.3%。差的全是浏览器对地址栏做的**显示规范化**：`file:///` 被整段剥掉（5/5 本地页）、百分号转义被还原（对真名带 `%` 的文件有歧义）。
- 进程内中位 196.8ms ≤400ms ✓；整进程中位 1227ms。
- **我方现役"从窗口标题挖 URL"0/11**——这条路的天花板是 0，换 UIA 是实打实补洞。
- 9222 出厂态监听 0 条（"连 CDP 拿 URL"在这台机器上不是白拿的）。
- 每页 Edit 节点恒 2，选中那条靠 `AddressBar/Omnibox` 类 AutomationId 认出（`pick_rank=4`）——**页面内搜索框赢不了**，这就是"作用域"的真价值。

→ 可直接落地的写法：**UIA 地址栏值 ＋ 两条回填规则（补协议、重新转义）**。
边界：只测 Edge；>2048 字符的超长 URL 未触发；开调试口后能拿什么未测。

### D-4 R2-4 · 四族×档位矩阵与可用字段清单（run17，2026-12-28 一轮跑通）

判据一个字没改：每个点走现役 `picker/uia-probe.ps1` → `toTarget()` → `buildAnchors()`，档位＝`anchors.strength`。**分母＝该族"像素归属验得过"的可用样本**，不是尝试数；一条都没有的族印"没测到"。

| 族 | exact | strong | weak | pixel-only | 可用样本 | 中位热读 |
| --- | --- | --- | --- | --- | --- | --- |
| WinForms（自起 fixture） | 0% | **100%** | 0% | 0% | 8 | 134.5ms |
| WPF（自起 fixture，15 个真 AutomationId） | **50%** | 50% | 0% | 0% | 10 | 173ms |
| Win32 原生（charmap） | **100%** | 0% | 0% | 0% | 9 | 181.1ms |
| Chromium 网页（Edge，全新临时 profile） | **100%** | 0% | 0% | 0% | 6 | 143.5ms |
| Electron·本机常驻 Capy（**禁抬顶**） | 没测到 | 没测到 | 没测到 | 没测到 | **0** | — |
| Electron·自起 VS Code（全新 profile） | 0% | **100%** | 0% | 0% | 7 | 171.6ms |

四条读法，前两条跟你原文的预期不一样：

1. **档位由"这一族有没有把稳定身份写进 AutomationId"决定，不由 API 层决定**。WinForms 的 aid 被 HWND 占位（`core/norm.cjs:realAid` 判掉）→ 只能 strong；VS Code 整棵树 aid 只有 **3%** 有值 → 只能 strong；charmap／Edge 有真 aid → exact。**换 UIA3 层不会改变这个分布**（见下面普查第 5 条）。
2. **Chromium 像素路 exact=100% 与普查 automationId@53% 不矛盾**：像素路命中的是"我按网格点得到的那一层"，网页把可交互语义集中放在按钮/链接上；句柄路普查算的是整棵树（含大量容器/文本节点）。**两个口径我都留着、不混报**——你要的"真实可用字段清单"只能出自句柄路，档位矩阵只能出自像素路。
3. **浏览器族的像素路根本没有"窗"的身份**：Chromium／VS Code 两行的 `rootHwnd / nativeWindowHandle / windowTitle` **恒空**。所以我方归属校验对这两族**只能按 pid 判**（`ownerMatched()` 的 pid 优先就是这条逼出来的），而 URL 也因此在像素路拿不到——这正好接上 R2-3：地址栏那条路能给 90.9% 对齐的 URL，是浏览器族唯一稳定的"出处"入口。
4. **Capy 那条没抬顶**（抬它＝动团长正在用的程序，属红线），预检 0/3、1/3 格归我，占着的是当时在用的 Qoder 窗。**这条按"没测到"记，不折算成 0%**，也不外推成"Electron 采不到"——同一族的自起 VS Code 采到了 7 条。
5. 每族真实可用字段（**像素路**，恒空＝该族这一轮 0 条有值）：

| 族 | 恒空 | 稀疏（部分有值） | 门牌（`fetchProvenance`） |
| --- | --- | --- | --- |
| WinForms 8/8 | value, runtimeId | name(7) siblingIndex(6) | url 0 docs 8 |
| WPF 10/10 | value, runtimeId | automationId(5) name(8) nativeWindowHandle(1) windowTitle(1) siblingIndex(7) | url 0 docs 10 |
| Win32 9/9 | value, runtimeId, siblingIndex | — | url 0 docs 0 |
| Chromium 6/8 | className, runtimeId, nativeWindowHandle, windowTitle, rootHwnd | — | url 0 docs 6 |
| VS Code 7/9 | automationId, value, runtimeId, nativeWindowHandle, windowTitle, rootHwnd | name(2) siblingIndex(6) | url 0 docs 0 |
| Capy 0/0 | 全族没测到（`E_PIXEL_CONTESTED@Qoder`） | — | — |

   一条独立的、对上游有用的读数：**`runtimeId` 在像素路恒空、在句柄路 100% 有值**。这不是 UIA 不给，是我方探针的点路没取它——想用 runtimeId 做"短期身份"必须走句柄路，别据此说"UIA 拿不到 runtimeId"。

**UIA 身份字段普查（句柄路 `FindAll(Descendants)`，不靠像素；外来族只记有没有值，不记原文）**：

| 族 | 元素数 UIA3/UIA2 | 配对 | 逐字段一致 | aid% | className% | name% | nativeWindowHandle% | 恒空 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WinForms | 10/10 | 10 | 1.000 | 100 | 100 | 80 | 100 | helpText itemStatus itemType acceleratorKey isOffscreen |
| Win32 原生 | 13/13 | 13 | 0.933 | 100 | 100 | 85 | 100 | 同上 |
| Chromium | 40/**67** | 40 | 1.000 | 53 | 78 | 60 | 3 | itemStatus itemType isOffscreen |
| Electron·Capy | 40/**253** | 40 | 1.000 | 35 | 95 | 65 | 3 | helpText itemStatus itemType acceleratorKey |
| Electron·VS Code | 40/**297** | 40 | 1.000 | 3 | 98 | 53 | 3 | helpText itemStatus itemType isOffscreen |
| WPF | 34/28 | **28**（＋6 个 UIA3 独有） | 1.000 | 54 | 100 | 82 | 0 | helpText itemStatus itemType acceleratorKey isOffscreen |

- **别把 40 当成族天花板**：40 是我方 `-Walk 40` 的截断上限（R2-1 也为此把 Chromium 46 截到 40）。UIA2 那侧的 67／253／297 是整棵子树的真数，所以这三行只能说"**前 40 个节点逐字段完全相同**"，不能说"两 API 看到的节点数相同"。
- **"UIA3 vs UIA2 不等的字段：无"在五族里逐字段成立**——这与 R2-1 的 15 字段全 +0pp 是同一件事的两种量法（属性覆盖 vs 逐节点对拍）。
- **WPF 这行是本轮唯一改过量法才出数的，改的理由是实测而不是为了让数字好看**：run17 里它给的是 `UIA3=34／UIA2=28／索引配对 0 条`，同参数复扫一致。加了 `-DumpNodes` 逐序号打印后真相是——**UIA3 在 WPF 框窗上多吐 6 个非客户区节点且排在最前**（`TitleBar / SystemMenuBar / 一个无名 50011 / Minimize-Restore / Maximize-Restore / Close`），UIA2 完全不返回它们；**去掉这 6 个，剩下 28 个节点两侧 runtimeId 逐一对齐、顺序一致**。所以"配对 0"是**按索引配对**这个动作自己的脆弱性（前置多几个节点就整批错位），不是两 API 内容不同。普查配对因此改成**按 runtimeId 认同一元素**——这是"配对配对的东西"，没有放宽任何阈值。改完复扫：`paired=28、only3=6、only2=0`，**15 个字段的填充率两侧逐字相同**（name 0.821/0.821、aid 0.536/0.536、className 1/1、isEnabled 0.929/0.929…，`perElem 8.36 = 8.36`）。
- **顺手捞到一条对上游有用的告诫**：那 6 个 chrome 节点的 automationId（`TitleBar`/`Close`/`Minimize-Restore`…）**是每扇窗共用的字面**——它们若被取进指纹，就是跨应用的假身份来源。我方现役取点只在客户区撒点、且 `structurePath` 带窗内序号，所以本轮没出现这种碰撞（Capy 那臂 0 样本除外，它压根没测到）；但**"整窗普查"式的取点必须显式排除非客户区**，这条是我方 `core/annotation.cjs` 该补的负向断言，不是 UIA 的问题。
- 其余四族在两种配对法下读数不变（它们的两侧计数本来就相等）。**明细件说清楚在哪、哪个版本**：按序号配对那版是 `var/out/r24/dump-out.json`（`paired=0` ＋ 34 行逐序号两侧对照，就是它暴露了错位），改成 runtimeId 配对后是 `var/out/r24/dump2-out.json`（`paired=28、only3=6、only2=0`）；字段 `i/t3/t2/d3/d2/a3/a2`。复算：`R24_DUMP_NODES=1 DMK_LIVE=1 node tests/exp-r24-matrix.cjs`（脚本在仓库里，这两个 json 落在 gitignore 的 `var/` 下，所以随包一起摊进 `evidence/`——包里叫 `r24-walk-index-pair.json` 与 `r24-walk-runtimeid-pair.json`，逐节点明细 34 行都在里面）。
- **丢格不是环境干净**：run17 里浏览器族共丢 9 格，现场全部指向同一只 powershell 窗（`rootHwnd=4524454`，可见、置顶、`750,125 1125x750`）——**那是我自己上一轮没清掉的靶窗，不是团长的应用**。已补开跑前清扫 `tests/fixtures/sweep-stale-fixtures.ps1`（按命令行只认我方 fixture、默认只杀 15 分钟以上的残留、排除自己；实测能看见也能杀干净）。这条与 §E-5 同源：**崩一轮留下的窗，会被下一轮读成"邻居抢顶"**。

边界：矩阵只主张"我方能起窗、且那一刻像素归我"的四族；WinUI3/UWP 本机需提权（第一轮 `E_CALLFROMLW` 记在案），未测；普查用「元素有没有值」，外来族不落原文（隐私闸）。

### D-6 R2-6 · 跨重启真上限（run10，全分母：两程各 15/15 采齐）

你的判据原话：`exact ≥50%` ∧ `跨重启 Recall ≥0.85` ∧ `FPR ≤0.05` **三条同时**成立才算活。逐条：

| 条 | 本机读数 | 阈值 | 判 |
| --- | --- | --- | --- |
| exact 层可达率 | **5/15 = 0.33**（第一程、第二程同值） | ≥0.50 | ✗ |
| 跨重启 Recall | **15/15 = 1.00**，逐条 `present/fingerprint`，**字段差=无** | ≥0.85 | ✓ |
| 假接受 FPR | **0.00**（同程 0/15 ＋ 跨程 0/15） | ≤0.05 | ✓ |

跨进程前提成立（不是同程复用）：第一程 `rootHwnd=1446266`，第二程 `rootHwnd=463092`——同位置同标题重开的新进程。
**判定：中间态（3 条过 2 条，不按"活"记）。**

A 腿（exact 可达性，同程内逐控件）——过线的 5 格与没过线的 10 格分得很干净：

```
exact(5)   panel/Button/dup2  edit/Edit/editNote  label/Text/hintText  check/CheckBox/chkAttach  combo/ComboBox/cmbPriority
strong(10) btn/Text/∅  row/Window/∅  fileA·fileB/Text/∅  dup0…dup4/Text/∅  list/ListItem/∅
```

那 10 格不是"找回失败"，是**取点命中的那一层自己没名字**：我点在按钮里的文字上，UIA 给我的是内层 `Text`（AutomationId 空），命名在父级 `Button`。15 个 fixture 控件全部带真 AutomationId，所以这 10 格是**我方归因缺陷，不是 WPF 的框架天花板**。

D 腿（身份上卷，只算数、产品链未改）：把"命中层无名 → 父级有名"上卷一层后 —— **exact 0.33 → 0.87，Recall 1.00 不变，FPR 0/15 不变**。上卷不是无脑往上爬：`row/Window`、`list/ListItem` 两格**故意不卷**（命中层不是内容性节点，卷了会把一整排压成一个身份）。
→ 这条要落地得改 `core/annotation.cjs` 并把指纹口径换 v3（老卷宗的 v2 指纹不能再算命中），**属产品改动，归团长拍板，我不自己合**。

C 腿（负例）的构成值得你知道，因为它说明"拒了"是真拒：15 条同窗异物里 9 条回 `gone/none`（现场根本没有那个身份），6 条回 `unknown/identity`（邻座与我是同 controlType、同样无名 → **指纹不敢认领，宁可判不确定**）。两边都不算接受，所以 FPR=0.00 不是靠"一律 gone"刷出来的。

**这轮的代价与过程（不藏）**：同一条腿我跑了 10 轮。run7 全中、run8 丢 13/15、run9 丢 3/15——run9 那次因为分母只剩 3，三条阈值全部 ✓，**是我的分母闸（任一程 <80% 部位即作废）把一次假"活"按住的**。真因见 §E-5，修在量腿不在判据。
边界：只主张我方 WPF 沙箱上这条注解链跨重启的表现；不外推 WinUI3/UWP（本机需提权，第一轮 `E_CALLFROMLW`）；负例取"同窗相邻控件"，比跨窗同名更容易被指纹放过，所以 FPR 取严不取宽。

## E. 我推翻过自己的地方（七处，逐条写"错在哪／怎么发现／代价"）

1. **把"入口耗时"当"产品耗时"**（R2-1）：首轮我差点按同进程那 4 条腿报"活（快 70%+）"。补了整进程腿（`exp-r21b-process.cjs`）才看到 0.3%。
2. **以为跑了对照门，其实没跑**（R2-2）：调用点漏传 `anyWin` 参数，"窗口一出现"那 16 条仍在按"等标题"守门，两道门读数逐字相同。发现信号就是那个"太自然"的相同。
3. **"某个比率恰好等于样本数"＝按构造为真**（R2-2）：子窗门那句"内容先于页面标题到位 10/10"读的是子窗自己的标题（恒为 `Chrome Legacy Window`，永不含页面标题）。修法是同时记 `title_at_contact` 与 `parent_title_at_contact`，判据只看帧窗题；修完真读数是 **0/10**。
4. **把环境残差归因给某个"常驻置顶应用"**（R2-4/R2-6）：我先说本机一台近全屏 Electron 常驻置顶吃掉了像素，所以外来族采不到。现扫 z 序否掉了这句话，改成同一 PS 会话内批量取点（单点 4.1s→热读 107–160ms）＋顶带内重排＋有界补采。**这条纠正改变了结论形状**：之前"外来族没数据"里有相当一部分是我的量腿坏了，不是族本身取不到。而"重排过顶带"这个中间归因也已被 §E-5 否掉——留在这里是因为它是通往真因的必经一步。
5. **"抬顶生效"这个自检根本拦不住真故障**（R2-6，2026-12-28 定案）：丢点的行照样 `SetWindowPos` 返回 true、照样带 `WS_EX_TOPMOST=8`。把窗态读进采样那一瞬之后，四条腿各 9 个点（同一 fixture，只开两个开关）：

| 探针进程 DPI 感知 | 见到最小化就还原 | 归我 |
| --- | --- | --- |
| 否 | 否 | **1/9**（第 2 点起 `IsIconic=true`、`rect=-32000,-32000`，此后 20 次采样一次没回屏） |
| 否 | **是** | **9/9** |
| **是** | 否 | **9/9**（全程 `wasMin=0`） |
| **是** | **是** | **9/9** |

   三条结论：① **不是邻居抢顶带，是我方窗自己离开了那块像素**——所以自检必须读 `IsIconic`＋矩形覆盖，光读置顶位没用。② **`powershell.exe` 默认 DPI-非感知**：`SM_CXSCREEN` 读 2048×1152 而面板 2560×1440，同一条 `GetWindowRect` 差 **÷1.25** → 规矩：**不同坐标空间的矩形不许直接对拍**。③ 但 `ElementFromPoint` 不跟着虚拟化，命中用的仍是物理点——所以这条**不是线上故障（生产链路两侧同在非感知进程里，自洽），是量腿故障**。另捞到一条独立的：同一次调用里 `WindowFromPoint` 回 A 窗、UIA `ElementFromPoint` 回 B 窗——凡把"像素归属"当硬判据的腿都得允许这一格不一致。
   处置只改量腿不改判据：活体腿一律带 `-Aware -Restore`，每行留 `winState`/`wasMin`/`topBit`/`raiseOk` 四个证据字段。
6. **"续顶器在跑"是我看错了——它一次都没抬过顶**（R2-4/R2-6，2026-12-28 现证）。共享腿 `tests/live-harness.cjs` 把 C# 成员定义拼在 JS 串里用了 `\"`，而 **PowerShell 没有反斜杠转义**：字符串在第一个 `"` 处断掉，`Add-Type` 编译失败**只打错误、退出码仍是 0、stdout 全空**。于是 `raise()/moveTo()/resizeTo()/setTitle()` 和那个每 250ms 写心跳的 `keepTop()` 全是空转——**心跳文件照新，`SetWindowPos` 一次没发**。这条最坏的地方在于它会伪造归因：我据此写过"续顶器每 250ms 抬一次仍被抢顶"，把丢点算到邻居头上。修法三件：成员定义串改单引号包（实测 `restore()` 后窗矩形从 `−32000,−32000,199,34` 变 `−9,−9,2578,1458`）、`win32()` 末尾钉 `DMK_WIN32_OK` 哨兵缺则抛（负例已实测：把 PS 路径改错就报 `E_WIN32_DEAD_LEG`）、开跑前清扫上一轮残留靶窗。**回溯影响我照实说**：本轮之前凡是靠 `H.raise/H.keepTop` 得出的"抬了仍丢"读数，在复跑前只能算**未证**；判据本身没动，改的是量腿与归因。给你的一条可复用教训：**守卫类自证要读动作的可观察后果（现读矩形/值变化），读心跳 mtime 不算**。
7. **"用完再关"当时只是我的习惯，不是机制**（2026-12-28 团长指出：靶窗一直压在他屏幕上）。R2-1 那条复跑腿给 fixture 传了 `timeoutMs: 600000`，而 `killForm` 写在成功路径上没有 finally——它卡在第一段 8 分半，我那两扇窗就顶在桌面上 8 分半。修在共享腿一处（覆盖 16 条活体腿，不逐个打补丁）：① 起窗必须 `DMK_LIVE=1`，否则 `E_LIVE_GATE`；② 自杀上限夹到 180000（传 600000 也无效）；③ 靶窗与**续顶器**都登记在册，宿主退出或收到 SIGINT/SIGTERM 统一收；④ 把父 PID 传进三个靶窗脚本，父死 500ms 内自己关——宿主被 SIGKILL 时 exit 钩子根本不跑，只有这条兜得住。**实测**（`DMK_LIVE=1 node tests/live-teardown.cjs`，三条判据）：门闸拦住；宿主被 SIGKILL → 靶窗进程与续顶器 **221ms** 内都没了；宿主正常退出 → **329ms / 1ms**；跑完现扫残留 0 只。顺带把**撒点几何**补进产物（`geom={cols,rows,stepX,stepY,rect}`）——之前每族用的窗高与行距压根没落账，而高度直接决定步距、也就决定命中哪一层，这引出 §H 那一问。

## F. 隐私与脱敏（这条决定你能看到什么）

外来族（charmap/Edge/VS Code/那台常驻 Electron）只入**字段有没有值、长度、档位、耗时**；`name`/`value`/`windowTitle`/URL/绝对路径的**原文一律不落产物**，截图在发外部前过一遍人眼腿。上面表里出现的字符串（`Chrome_WidgetWin_1`、`AddressBar`、`editNote`…）要么是我 fixture 自己编的，要么是框架/类名级的公共事实。

## G. 没跑／没测到的（滚动）

- R2-5 判分方必须是全新多模态 Agent；两臂包我已生成，需团长转发，我不替对方作答也不拿自己的判读冒充。
- WinUI3/UWP：本机那些目标要 UIAccess 签名或提权（第一轮 `E_CALLFROMLW`），红线不做，所以"现代框架上限"只覆盖到 WPF。
- 长会话/慢网络/多屏/远程桌面/RDP 全部未覆盖。单屏、本机、无并发压测。

## H. 新问题（团长 2026-12-28 指定要你判）：靶窗高度稳不稳、够不够，不够就不予过关

先把可复算的现状摆平，不让你猜我要什么：

- **撒点形状**：`tests/live-harness.cjs:ownedPoints(rect, count, pid, {cols})`，`rows = ceil(count/cols)`，`y = rect.y + ((cy+0.5)/rows) * rect.h`。**用的是整窗矩形（含非客户区）**，所以纵向步距直接由窗高决定。R2-4 用的是 `cols=5, count=10 → rows=2`。
- **自建靶窗尺寸**（写死在腿里）：WinForms 600×360 → 步距 **120×180**；WPF 780×700 → 步距 **156×350**；R2-5 的 tiny-targets 1300×880（那条按部位中心取点，不撒格点）。
- **外来族的窗高由应用自己决定**：同一族两次跑可以不一样 → 步距不一样 → 命中的层不一样 → **档位分布因此不可比**。这一轮它没进产物，是我的漏洞；现已把 `geom={cols,rows,stepX,stepY,rect}` 记进每族读数（`var/out/r24/result.json`，复算 `DMK_LIVE=1 node tests/exp-r24-matrix.cjs`；包里对应 `evidence/r24-result-wpf-rerun.json`，`var/out/r26/result.json` 里也有一条现成的 `geom`＝`evidence/r26-cross-restart.json`）。
- **三条会让高度失真的实测坑**（分别记在 §E-5／§E-6／§D-4）：① 非 DPI 感知进程读到的矩形 **÷1.25**（2048×1152 vs 面板 2560×1440），拿它撒点＝下半批落在窗外；② 窗被最小化后矩形是 `−32000,−32000 199×34`，`rows=2` 时步距只剩 **17px**，两格挤进同一控件或标题栏；③ UIA3 在框窗最前面多吐 6 个非客户区节点（标题栏物理约 **39px**），首行落进去就采到窗口外壳而不是内容。

要你判的三问，按顺序答：

1. **怎么让高度稳**：(a) 起窗钉死尺寸＋每次采样前现读矩形、尺寸变了就重算格点；(b) 取消按窗高撒点，只允许"按部位中心"取点；(c) 你想到的别的做法。请指到**该改哪一层**——`tests/live-harness.cjs:ownedPoints` 是量腿，`picker/uia-probe.ps1` 是产品，两者后果不同。
2. **当前高度够不够**：拿我上面的步距数字判，并给一个**可判的阈值表达式**（例如"纵向步距 ≥ N 物理像素，且首行 y 必须落在 `rect.h − 非客户区高度` 之内，且 `rows×最小步距 ≤ 客户区高度`"）。**这个数我不自造**——本轮我自己调判据的后果已经写在 §E 了。
3. **不够就不予过关**：请写成硬门——高度或步距不达标时这条腿必须**红**（印"不予过关"＋现场矩形与 geom），不许继续吐百分比。你给表达式我实现；不给，我只能按"没测到"记，那对你也没用。

已顺手闭环、不需要你再判的：靶窗扰民这件事做成了机制并实测（§E-7）。


---

<!-- 以下逐字来自 evidence/00-index.md -->

# evidence 读数件索引（本轮 15 份）

这些是 `var/out/` 下的原始产物（`var/` 不入 git），出包时按 `00-redaction.md` 的门脱敏后摊在这里。
**只有 R2-4 的三份外来族 walk 里 nodes=0**——那是我方隐私闸故意的设计（外来族只记字段有无与 ms，不落原文），不是丢了。

| 文件 | 假说 | 这份是什么 | 看哪 | 字节 |
|---|---|---|---|---|
| `r21b-process-net.json` | R2-1 | 整进程净耗时：UIA3 中位 vs UIA2 中位（每臂 7 次） | `uia3.medianMs / uia2.medianMs / netDeltaPct` | 444 |
| `r21-run2-hang.log` | R2-1 | 换层复跑腿被夹停在第一段时留下的尾读（死因未归因，照实带） | `最后一行 parts=15 之后无输出` | 119 |
| `r22-lazy.json` | R2-2 | 50 次冷试验的 T0 空壳计数与三类对照 | `results[].shell / usable / rate` | 2239 |
| `r23-url.json` | R2-3 | 11 类页面的地址栏读数 vs 请求地址（对齐率与字面率） | `rows[].url / requested / expect，rate / literalRate / med` | 10339 |
| `r24-run17.log` | R2-4 | 四族×档位矩阵 + 每族可用字段普查（人读版全在这张） | `矩阵段与「普查」段；本包唯一带逐行明细的日志` | 7615 |
| `r24-run18-wpf.log` | R2-4 | WPF 单族复扫（抬顶修复后），used/abstain 拆档 | `弃权 9→1 那一段` | 5596 |
| `r24-result-wpf-rerun.json` | R2-4 | 15:07 那次单族复扫的结构化产物——run17 的 result.json 已被它覆盖，所以这份**只有 WPF 行** | `report[] 的 family / tiers / fields / geom` | 20648 |
| `r24-walk-index-pair.json` | R2-4 | 节点普查按**序号**配对：paired=0、pairFail=28（错位就是它暴露的） | `summary.walk / rows[0].walk.nodes[34]` | 27514 |
| `r24-walk-runtimeid-pair.json` | R2-4 | 改成按 runtimeId 配对：paired=28、only3=6、only2=0（多出的 6 个是非客户区） | `summary.walk / rows[0].walk.nodes[34]` | 34403 |
| `r24-walk-WPF.json` | R2-4 | 我方 WPF 夹具的句柄路逐字段填充率（含原文 name，夹具自产） | `rows[0].uia3 / uia2` | 7041 |
| `r24-walk-Win32.json` | R2-4 | Win32 原生族填充率（nodes=0：外来族按隐私闸不落原文） | `summary.walk.fill` | 13830 |
| `r24-walk-Chromium.json` | R2-4 | Chromium 族填充率（同上，只落字段有无） | `summary.walk.fill` | 13955 |
| `r24-walk-ElectronCapy.json` | R2-4 | Electron 族填充率（禁抬顶，只借自然在最顶的像素） | `summary.walk.fill / usable` | 13882 |
| `r26-cross-restart.json` | R2-6 | 跨重启 Recall / FPR / exact 三判据 + 撒点几何 geom（§H 的现成读数） | `exactRate / recall / fpr / geom / roll` | 10228 |
| `r26-run10.log` | R2-6 | 两轮独立进程的逐条命中与档位 | `每个采样点的档与 ms` | 9462 |

复算命令一律带 `DMK_LIVE=1` 前缀（不设就报 `E_LIVE_GATE`、一扇窗都不起）——靶窗压在用户屏幕上属打扰，跑完自动收，判据见 `source/tests/live-teardown.cjs`。


---

<!-- 以下逐字来自 00-redaction.md -->

# 脱敏说明（packet-protocol.md §6 逐条过 · 第二轮）

| 门 | 处置 | 为什么 |
|---|---|---|
| `var/` 全目录 | **默认整目录排除**，只点名摊出 `evidence/` 里这 15 份读数件 | 里面是真实批注、屏幕截图与浏览器隔离 profile 目录；逐件点名比整目录带出可控得多 |
| 浏览器隔离 profile 目录 | **一件都不带**（`var/out/r22/edge-*`、`code-*`、`r24/edge-profile-*` 全排除） | 那是 Edge/VS Code 自己写的缓存与状态，里面有登录态之外的真实用户数据；本轮结论只需要 json 读数 |
| 实验页面 html / PDF | 不带 | 内容是我方造的桩，结论已在 `evidence/` 的读数里 |
| `.git/`、`.gate-selftest/`、`node_modules/` | 排除 | 历史里含提交者身份 |
| 密钥 | 出包前现跑 `node tools/gate/check.cjs --fast`，`secret-scan` 必须绿（本轮绿） | 闸门零容忍，纸面规矩不算过门 |
| 账号名 / 机器名 / 用户目录 | 出包副本统一替换：`<本机操作人>@<本机>`、`<home>`、`<本机用户>` | 认领台账与实验日志逐行记了本机身份 |
| 盘符绝对路径 | 仓库根 → `<repo>/`、`<repo>/var/out` → `<实验输出>/`、系统目录 → `<windir>/`、匣子目录 → `<匣子目录>`；没盖到的一律 → `<路径>` | 复算命令要能照抄，但不能指到我这台机器上 |
| 外来 App 的原文 | **实验脚本本身就没记**（隐私闸：外来族只落字段有无/长度/档位/ms），所以 walk 明细里 `nodes=0` | 团长正在用的 VS Code / Capy 窗口里是用户的真实内容 |

## 点名放行的例外（谁点的、放行了什么）

1. **`evidence/r24-walk-*.json` 与 `r24-result-wpf-rerun.json` 里的控件原文**（`Submit order`、`draft-7 pending`、
   `orders-1427.pdf` 等）：这些是**我方夹具自产**的假标签（`tests/fixtures/*.ps1` 里写死的），不是任何人的真实内容；
   留原文是为了让你能逐节点核对 UIA3/UIA2 的差。外来族的 walk 明细是空的（`nodes=0`），这条门没松。
2. **`evidence/r23-url.json` 里的页面标题与 URL**：全部是我方指定的探针页（example.com、bing 搜索、本地 file://、
   data:、GitHub 登录重定向等 11 类），跑在**独立隔离 profile** 的 Edge 里；标题里的"用户配置 1"是 Edge 对新配置
   的默认叫法，不是账号名。出包前人眼逐行看过，没有团长真实标签页。
3. **应用名保留**（Edge / VS Code / Capy / 记事本）：框架身份是本轮结论的必要变量，不属用户内容；
   窗口标题与文档名一律不落（见上表最后一行）。
4. **pid / 窗口句柄保留**：不含身份，是"字段能不能拿到"的证据本身，进程重启即失效。
5. **`evidence/r21-run2-hang.log` 保留**：那是我方一条**没跑完**的腿的尾读，带着它才能说明 R2-1 的速度半句
   为什么仍按修复前那一轮记（台账 §1.5.5 已写死因未归因）。
6. **发布账号名保留**（包地址里那串 GitHub 用户名）：这个包就挂在该账号的公开仓库上，地址本身就是它——
   抹掉它等于让你读不到包。除此之外正文里没有任何本机账号、机器名与用户目录。

## 出包后自检（前两条应零命中，第三条只允许"数据根相对路径"这一类）

```bash
grep -rniE "(api[_-]?key|secret|passwd|password|access[_-]?token|private[_-]?key)[[:space:]]*[:=][[:space:]]*.\"[^\"]{8,}|BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}" <解包目录>
grep -rnE "(^|[^A-Za-z0-9])[A-Za-z]:[\\/]" <解包目录>   # 盘符绝对路径
grep -rn "var/box/dm-" <解包目录>                       # 真批注的路径，一条都不该有
```

正文里仍会出现 `var/box`、`var/out` 这些**相对路径的名字**（`core/store.cjs` 的数据根常量、契约文档的目录约定），
那是本机代码里的字面常量，不是包里的内容——包内没有任何 `var/` 目录下的文件（除点名摊出的 `evidence/` 读数件），
也没有任何一条真批注的路径。本轮实测命中数见出包脚本末尾打印的「脱敏门」一节（`node var/out/mkr2.cjs`）。
