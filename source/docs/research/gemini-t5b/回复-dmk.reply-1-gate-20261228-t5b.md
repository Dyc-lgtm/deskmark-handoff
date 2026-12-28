dmk.reply/1 run=gate-20261228-t5b packet=dmk-2026-12-28-t5r2

A. 必答五问

1) 关窗换机后五层重建判定：
- L1 像素：可重建（档位：满）—— 三档 PNG、矩形、scale、sha1 已封包；仅缺相对坐标，且纯文本终端受 render.cjs:102 把 316B 四舍五入成 0KB 影响。
- L2 窗口：部分可重建（档位：半）—— exe、windowClass、docs、url、父进程名留在包里；pid、rootHwnd、nativeWindowHandle 当场作废，异机本机绝对路径不可达，且当前子控件 windowTitle 常被自身句柄吞为空。
- L3 控件：永久丢失活树（档位：半→低）—— 关窗/换机后仅剩静态字符串线索；无自动化活体比对能力，且当前 WinForms/无 aid 控件存在结构路径倒序与跨窗指纹碰撞。
- L4 语义：弱留存（档位：0.3）—— 仅剩 name、value、祖先 name 碎片和截图本身；无结构化功能描述、无近邻标签、无浏览器 UIA URL、无 OCR 锚点。
- L5 意图：文本留存、结构丢失（档位：0.2）—— note 与 intent 枚举在包里；缺“真失败 vs 本应用不适用”区分及给陌生 Agent 的边界指令。

2) 每层还可封的数据项（字段名 + 格式 + 体积量级；总增量 ≤4KB，不含现有 PNG）：
- L1：target.region.relRect = {rx,ry,rw,rh} float[4] 0..1，~64B；evidence.visualHash = dhash64 hex string(16)，~32B。
- L2：target.app.rootWindowTitle = string，≤300B；provenance.parentChain = string[2]，≤160B；capture.ceiling = enum(native|web-uia|self-drawn|elevated|drm|virtualized|rdp|unknown)，≤24B。
- L3：anchors.parts.structureOrder = enum(outer-to-inner)，~18B；anchors.parts.cleanStructurePath = string（去 #32769），≤400B；anchors.collisionRisk = enum(low|medium|high) + collisionReason string，≤120B。
- L4：semantics.a11y = {helpText,itemStatus,labeledBy,roleDesc,shortcut} object，≤600B；semantics.neighbors = [{rel,controlType,text}] array(≤8)，≤1200B；semantics.ocr = {engine,lang,text,lowConf} object，≤800B。
- L5：capture.notApplicable = [{item,reason}] array，≤400B；agentBrief = string（3 行固定槽位：确定度/先信项/真缺失项），≤360B。

3) 语义层（L4）三档代价与获取路径：
- 无特权可拿：UIA 无障碍属性（HelpText/ItemStatus/LabeledBy/AcceleratorKey）、近邻短文本聚类（ControlViewWalker 前后兄弟）、浏览器顶层窗口 UIA 地址栏 ValuePattern 取 URL、$ownRoot 补全 windowTitle、Windows 内置 WinRT OcrEngine（仅限本机已带对应语言包时）、窗口内 relRect + dHash。
- 需签名或提权：管理员/高完整性窗口的 UIA 树与 Win32_Process ExecutablePath/CommandLine（需 UIAccess 或提权，红线禁止）；全局注入或跨进程内存读取。
- 根本拿不到：DRM/SetWindowDisplayAffinity 全黑帧像素、游戏/未开无障碍自绘 Canvas 的内部控件语义、远程桌面（RDP）远端应用控件树、未开启调试口的浏览器内部源码行号（_debugSource/DOM 选择器）及虚拟化列表未渲染行的长期序号。

4) 元素身份命中率现状与量化方案：
- 当前命中率：未知（匣子仅 2 条样本，且无同类异物负例，任何百分数都不算数）。
- 量化方案：用 sandbox-form.ps1 变体（30 控件）+ 记事本（30）+ 资源管理器（30）+ Edge 外壳与本地静态 HTML（30）组成 120 组正例，外加 60 对同类异物负例（同窗同类型不同位 20 对、双开不同 WinForms 窗的 Pane#0 20 对、同应用不同页同结构位 20 对）；对正例分别施加 3 种扰动（挪位 +200,+120px / 改文案 / 类名尾巴变异或前插 1 个同级兄弟）；以预先记录的真实句柄/唯一标签为 Ground Truth，跑 cli/locate.cjs --nosave，按 anchors.strength 四档分别计算 Recall = TP/(TP+FN+Abstain)、Precision = TP/(TP+FP)、FPR = FP/负例总数、AbstainRate 及 Wilson 95% 置信区间。

5) 天花板与诚实降级形状：
- 天花板：自绘/游戏/Canvas、跨完整性提权窗口、DRM 全黑帧、虚拟化长列表（仅视口序号）、RDP 远端画布、未开调试口的生产网页源码行号。
- 诚实降级的一句话（用户与接手 Agent 可直接感知）：「该目标受限于 [自绘无控件树/高权限进程/系统禁抓全黑帧/远端画布]，工具未作猜测也无隐藏数据；仅提供现有 [截图/窗口标题/相对位置]，请先确认目标对应的 [文件/页面/功能名]。」

B. 假设（12 条，含加固后的自提 H-4a→H-5、H-7a→H-9、H-8a→H-12）

H-1
主张：现行 deriveStrength 与 v2 指纹在无 AutomationId、类名含生成哈希的 WinForms 控件上会产生跨窗口指纹碰撞与伪 strong。
可证伪预测：双开两个不同标题与尺寸的 WinForms 窗口，各取无 aid 的 Pane#0，其 buildAnchors 输出的 fingerprint 完全相同且 strength 仍为 strong，同时 checkLive（不含 windowGone）报 present 或 moved；若两者指纹不同或 strength 非 strong 即判死。
30 分钟最小实验：在 <repo> 起两个改了 Form.Text 的 tests/fixtures/sandbox-form.ps1（分别 -Left 100 -Top 100 与 -Left 820 -Top 100），分别执行 node picker/pick.cjs --point=x,y --raw 存成 p1.json/p2.json，再用 node -e 调 core/annotation.cjs 的 buildAnchors 与 core/relocate.cjs 的 checkLive，读取两者 anchors.strength、anchors.fingerprint、anchors.parts.structurePath 与 checkLive.state。
判据：≥1 对异窗口无 aid 控件指纹相等（collisionCount >= 1）且 checkLive.state 命中 present/moved 即活；0 对碰撞即死。
若成立的影响：L3 从 伪强（不可信） 抬到 有真实碰撞风险标注，且 需求 3/7（建档强度与现场找回）从 自证绿 变 可校准。
代价/风险：无特权、零体积增量；收紧口径后现有 WinForms 样本会从 strong 降到 weak（诚实暴露真实上限，非退化）。
依据：source/core/annotation.cjs 的 GENERATED_TOKEN(L31)/deriveStrength(L90-92)/buildAnchors basis(L138-147)、source/core/relocate.cjs 的 identity(L18-24)/checkLive(L81)、data/example-annotation.json 的 anchors.parts.structurePath。

H-2
主张：uia-probe.ps1 按内→外采集 ancestors 而 annotation.cjs 未反转直接拼叶子，且 MaxAncestors=6 在深层树触不到顶层窗口导致 rootHwnd 缺失或路径倒序。
可证伪预测：在 Edge 网页内元素、资源管理器内容项、记事本、sandbox-form.ps1 各采 10 点（共 40 点），深层样本会出现 ancestors.length === 6 且最末节点非 ControlType.Window，或 rootHwnd 缺失/等于桌面 #32769；若 40 点全能触达正确顶层 Window 则判死。
30 分钟最小实验：在 <repo> 对上述 4 个窗口各跑 10 次 node picker/pick.cjs --point=x,y --raw，统计 rootHwnd 为空数、ancestors.length===6 且末项非 Window 数，以及 structurePath 节点顺序与 Win32 GetAncestor(WindowFromPoint, 2) 独立回读的差异。
判据：深层样本截断率 ≥40% 或 rootHwnd 缺失率 ≥25% 即活；两项均 <10% 即死。
若成立的影响：L3 从 倒序/截断 抬到 外→内确定路径且稳定锚定顶层句柄，且 需求 7（现场找回/遮挡判定）从 仅浅层可靠 变 覆盖深层 UI。
代价/风险：无特权；遍历上限放宽可能增加耗时（需实测单次增量，上限封在 16 层防止拖慢）；若顺手补 pick.cjs:118 与 annotation.cjs:52 漏传的祖先句柄，无额外体积。
依据：source/picker/uia-probe.ps1 的 MaxAncestors(L11)/ControlViewWalker(L199-215)、source/core/annotation.cjs 的 ancestorPath(L46-58)/ancestors.slice(0,6)(L199)、source/picker/pick.cjs 的 realAid(L106 vs L118)。

H-3
主张：uia-probe.ps1:293 用控件自身句柄 $hwnd 而非 $ownRoot 取 windowTitle，导致子控件普遍丢失窗口标题并连带使 provenance.ps1 的标题挖路径/URL 空转。
可证伪预测：对沙箱面板、记事本编辑区、Edge 标签/网页区、资源管理器列表项共 40 个子控件，probe.windowTitle 为空但 Win32 GetWindowText(rootHwnd) 非空；改传根标题给 provenance.ps1 后，打开已知文件/URL 时 docs 或 url 命中率显著上升；若大多数子控件 windowTitle 本就非空则判死。
30 分钟最小实验：在 <repo> 用 node picker/pick.cjs --point=x,y --raw 读子控件 windowTitle 与 rootHwnd，另起 5 行 PS 调 GetWindowText(rootHwnd) 对照；再分别用 -Title '' 与 -Title <rootTitle> 跑 powershell -NoProfile -ExecutionPolicy Bypass -File picker/provenance.ps1 -TargetPid <pid> 看 docs/url 字段。
判据：40 点里 windowTitle 为空而 rootWindowTitle 非空的比例 ≥50%，且补传根标题后已知文件/URL 场景命中率提升 ≥30 个百分点即活；<15% 即死。
若成立的影响：L2 从 子控件空标题 抬到 稳定保留顶层标题，且 需求 3（门牌取证）从 部分失效 变 标题可挖。
代价/风险：无特权；每条增加 ≤300B；部分浏览器标题不含完整 URL，仍需 H-8 配合。
依据：source/picker/uia-probe.ps1 的 $hwnd(L263-265)/windowTitle(L293)、source/picker/provenance.ps1 的 MinePaths/RE_URL(L115-120)、data/example-probe.json 的 windowTitle="" 与 ancestors[0].name。

H-4
主张：uia-probe.ps1 使用主屏系统 DPI（FromHwnd(0).DpiX/96）而非 capture.ps1 的 per-monitor GetDpiForMonitor，导致跨屏混排或运行时改缩放时两处 scale 口径不一致。
可证伪预测：同一台机器运行时改变缩放比例（不重启后台进程）或存在不同 DPI 副屏时，uia-probe.ps1 输出的 scale 与 capture.ps1 输出的 scale 差值 >0.01；若动态变化后两者仍始终一致（误差 ≤0.01）则判死。
30 分钟最小实验：在 <repo> 同一次会话里先读 125% 下 uia-probe.ps1 的 scale 与 capture.ps1 的 scale，若条件允许临时切一次显示缩放（如 100% 或 150%）再复测两者输出字段 scale；若单屏无法切换则记录当前差异仅作源码核实、标记“动态未测到”。
判据：动态缩放/双屏下 |probe.scale - capture.scale| > 0.01 即活；≤0.01 即死（单屏固定缩放下两值相等记“没测到”，不判死）。
若成立的影响：L1 从 单屏隐式一致 抬到 多屏/改缩放口径统一，且 需求 1/2/3（坐标与裁剪对齐）从 混排未知 变 一致。
代价/风险：无特权、零体积增量；需要单机人工切换一次缩放或接副屏才能出动态真读数。
依据：source/picker/uia-probe.ps1 的 Graphics.FromHwnd(0)(L273-275)、source/picker/capture.ps1 的 Get-Scale/GetDpiForMonitor(L63)、04-data-depth.md §2 对 scale 来源的声明。

H-5
主张（加固自提 H-4a）：在原生 UI 上补抓 UIA 无障碍属性（HelpText/ItemStatus/LabeledBy/AcceleratorKey/LegacyIAccessible）可获得不同于 Name 且扰动后稳定的功能描述，不需特权。
可证伪预测：在 4 类原生靶子（sandbox-form.ps1、记事本、资源管理器、Edge 外壳）各 15 个可交互控件共 60 个样本中，存在足够比例的非空且归一化后≠Name 的字段，且在挪窗/改标题扰动后值不变；若普遍为空或只是复制 Name 则判死。
30 分钟最小实验：在 <repo> 用临时 PS 5.1 脚本按 UIAutomationClient 读取这 60 个控件的 HelpText/ItemStatus/LabeledBy.Name/AcceleratorKey（如暴露再测 LegacyIAccessible），输出非空率、去重于 Name 的有效率、以及扰动前后一致率三个字段。
判据：有效非空率 ≥25% 且扰动稳定率 ≥80% 即活；有效非空率 <10% 或稳定率 <60% 即死。
若成立的影响：L4 从 0.3（碎片） 抬到 0.5（原生控件带功能描述），且 需求 5（跨机指认）从 未验证 变 可提供语义线索。
代价/风险：无特权，增量 ≤600B/条；PS 5.1 下 LegacyIAccessible 可能需要额外互操作（未验证），且原生应用开发者若懒填无障碍属性则全空。
依据：05-task.md §5 H-4a、04-data-depth.md §2 “没有的”清单。

H-6
主张：向旁抓取有限个近邻节点短文本（ControlViewWalker 前后各 3 个兄弟的 controlType 与 name，硬上限 ≤8 条 / 1.2KB、跳过超 80 字正文节点）能在不装 OCR/CDP 下补齐无 name 控件的 L4 语义。
可证伪预测：从 sandbox-form.ps1（加 Label+无名输入框）、记事本、资源管理器、Edge 外壳挑 30 个 name 为空的控件，采集前后兄弟文本后至少一半命中人工核验的真实功能词且耗时增量可控；若多数抓到空串/无关词或超时则判死。
30 分钟最小实验：在 <repo> 对这 30 点运行扩展版 PS 5.1 兄弟遍历脚本（遇到 >50 兄弟早退，防虚拟化列表卡死），打印 neighbors 数组与单次耗时 ms，人工对照截图判断是否含目标用途词。
判据：有效功能词命中率 ≥50% 且单次额外耗时 ≤150ms 即活；命中率 <20% 或额外耗时 >500ms 即死。
若成立的影响：L4 从 0.3 抬到 0.55（覆盖无名控件语境），且 需求 3（装袋取证）从 只记自身碎片 变 带周边标签语境。
代价/风险：无特权，增量 ≤1.2KB/条；需用 core/packet.cjs 的 quoteBlock 包裹防屏幕文本提示注入；复杂网格/绝对定位布局下 DOM/树顺序可能与视觉顺序不符。
依据：source/picker/uia-probe.ps1 的 Get-SiblingStat/ControlViewWalker(L136,199)、source/core/packet.cjs 的 quoteBlock、04-data-depth.md §2。

H-7
主张：零安装调用 Windows 自带 WinRT Windows.Media.Ocr.OcrEngine 对 context.png 做局部文字抽取，能在无障碍缺失/自绘截图上补出可用的中英文文本锚点。
可证伪预测：本机 AvailableRecognizerLanguages 含 zh 或 en，且用已知原文字串的 20 张 context.png 跑识别时，关键字符召回高且耗时可控；若无对应语言包、PS 5.1 无法调用 WinRT 异步方法、中文准确率低或太慢则判死。
30 分钟最小实验：在 <repo> 先用 PS 5.1 查 [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages；若含语言包，再对 data/window.png 及 19 张自制含中文/英文小字（125% 缩放）的沙箱/Edge context.png 跑识别，记录识别文本、耗时 ms 与相对已知原文的字符召回率。
判据：关键字符召回率 ≥80% 且单次耗时 ≤1200ms 即活；缺中文语言包、召回 <50% 或耗时 >3000ms 即死。
若成立的影响：L4 从 0.3 抬到 0.6（自绘/pixel-only 仍有文字锚点），且 需求 5（跨机指认自绘界面）从 全靠人眼看图 变 带可检索文本锚点。
代价/风险：零安装前提依赖系统预装语言包；增量 ≤800B/条；错字可能误导 LLM（必须标明 lowConf/来源 OCR）；PS 5.1 WinRT 异步调用兼容性未知。
依据：04-data-depth.md §5 第 2 条（自绘把 L3 抹平）、05-task.md §1 第 3 问、data/window.png。

H-8
主张：不改浏览器启动参数前提下，UIA 可直接从正常启动的 Edge 顶层窗口地址栏 ValuePattern 读到完整 URL，且常态浏览器默认不存在可用 CDP 端口（故 CDP 不能当主链）。
可证伪预测：在未加 --remote-debugging-port 的 Edge 随机打开 10 个网页标签，UIA 查找地址栏 Edit 并读取 ValuePattern 能拿到完整 http(s) URL，而本地 9222 端口 / DevToolsActivePort 监听率为 0%；若 UIA 取不到 URL 或 9222 实际普遍开启则判死。
30 分钟最小实验：在 <repo> 开正常 Edge 10 个网页，依次跑 PS 5.1 UIA FindFirst（ControlType.Edit）读 ValuePattern.Value 并记录耗时 ms 与真实 URL 比对；同时探测本地是否存在 DevToolsActivePort 文件与 127.0.0.1:9222 监听。
判据：UIA 完整 URL 成功率 ≥80% 且耗时 ≤400ms 判 UIA 腿活；UIA <40% 或耗时 >1000ms 判死；同步记录 CDP 发现率（=0% 即证实默认不可用）。
若成立的影响：L2/L4 从 浏览器页面常缺 provenance.url 抬到 零入侵拿完整 URL，且 需求 3（门牌完整性）从 常标缺 url 变 网页场景可闭环。
代价/风险：无特权，增量 ≤600B/条；浏览器换皮/全屏隐藏地址栏/多语言版本可能让查找条件失效；SPA 内部未写入地址栏的路由状态仍不可见。
依据：source/picker/provenance.ps1 的 RE_URL(L42,118-121)、03-current-state.md §2.1 链路 11（CDP 未起）、data/example-annotation.json 的 degraded[provenance.url]。

H-9
主张（加固自提 H-7a）：用 120 组正例（sandbox-form.ps1+记事本+资源管理器+Edge）× 3 类扰动 + 60 对同类异物负例，可在单晚内量化四档强度各自的真实 Recall、FPR 与置信区间。
可证伪预测：自动化对照台跑完能同时输出四档各自的 TP/FP/FN/Abstain、Recall、FPR 及 Wilson 95% 区间，且能把 H-1 的跨窗伪 strong 碰撞率量化为具体数值；若跑不出负例 FPR 或样本未达量级即判“没测到”。
30 分钟最小实验：30 分钟首轮先跑最小子集——sandbox-form.ps1 造 10 个控件（无 aid/有 aid/并列按钮）× 3 扰动 + 10 对异物负例，调用 node cli/locate.cjs --id=… --nosave 与预埋句柄真值比对，验证指标计算脚本无假绿后当晚扩跑至 120+60。
判据：产出完整四档 Recall、Precision、FPR、AbstainRate 及 Wilson 95% 区间（无空分母）即活；只有命中率无负例 FPR 判“没测到”。
若成立的影响：L3 从 无分母单例自证 抬到 有统计区间基线，且 需求 7/8（现场找回与生死线评估）从 未量化 变 可回归。
代价/风险：无特权，纯临时目录运行不污染生产匣子；若未隔离遮挡/窗口重启干扰，会混入非改版原因的 FN。
依据：05-task.md §5 H-7a、04-data-depth.md §6、source/cli/locate.cjs 的 checkById(--nosave)。

H-10
主张：对 pixel-only 或无 aid 控件，封存窗口归一化相对坐标 relRect + 64-bit 灰度 dHash，在窗口平移与 ±15% 缩放下比绝对坐标多保住找回力（但纯色块除外）。
可证伪预测：取 30 个混合样本（10 个带字/图标按钮、10 个复杂区域、10 个纯色块）做挪窗 +200px、窗宽 ±15% 及 30 对异物负例，有纹理样本的 dHash 区分度显著高于纯色块且整体 Recall-FPR 达标；若带字/图标样本仍高碰撞或缩放后召回崩盘则判死。
30 分钟最小实验：在 <repo> 用 capture.ps1 抓扰动前后图，离线脚本计算 relRect 中心偏移与 8×8 灰度 dHash 汉明距离（阈值 ≤8），分别统计“全部 30 样”和“剔除纯色块 20 样”的 Recall、FPR 及字节增量。
判据：有效样本（含纹理）Recall - FPR ≥ 0.60、FPR ≤ 0.10 且新增字节 ≤128B 即活；FPR > 0.25 或缩放后 Recall <40% 即死。
若成立的影响：L1 从 绝对坐标一挪即废 抬到 窗口级相对锚点+视觉指纹，且 需求 5（关窗换机后视觉对照）从 仅绝对坐标 变 支持轻度挪窗/缩放对照。
代价/风险：无特权，≤128B/条；纯色块（如 sandbox-form.ps1 蓝面板）必然撞哈希，绝不可单独判 present（守住 F-003）。
依据：source/picker/capture.ps1、source/core/relocate.cjs 的 pixel-only 判据、data/target.png（316B 纯色块）。

H-11
主张：将 capture.degraded[] 拆成真失败（degraded）与不适用/能力天花板（notApplicable + ceiling），能显著减少陌生 Agent 误判“还有隐藏信息”并减少无效搜索。
可证伪预测：12 份含 4 类边界（普通 WinForms、模拟提权、allBlack:true DRM 样本、无障碍空壳）的包离线盲测给两个不装插件的陌生 Agent，拆分版比现行单列表版更少触发“去搜不存在 URL/源码或怀疑漏文件”；若无明显下降则判死。
30 分钟最小实验：在 <repo> 以 data/example-annotation.json 为底造 12 份变体 JSON/MD（A 组保留现行 degraded=[provenance.url]；B 组拆成 ceiling/notApplicable/degraded），打乱顺序喂给两个干净上下文的陌生 Agent，统计每份回答里“猜测存在隐藏信息/尝试查不存在 URL 或源码”的次数与零新增误报率。
判据：无效搜索/怀疑隐藏信息次数下降 ≥50% 且新增误报 = 0 即活；下降 <25% 即死。
若成立的影响：L5 从 单一 complete:false 噪声 抬到 明确能力边界三态台账，且 需求 4/5（格式兼容多数 Agent 与诚实降级）从 易误导 变 边界清晰。
代价/风险：无特权，增量 ≤424B/条；无技术失败面，仅需防盲测样本过于单一。
依据：source/core/packet.cjs 的 deriveDegraded(L228)/complete(L246)、source/picker/provenance.ps1 的 L121、data/example-annotation.json 的 degraded。

H-12
主张（加固自提 H-8a）：在渲染出的 annotation.md 顶部放置 3 行找回指令（确定度/优先信项/禁用兜底项）并屏蔽退化的 `?` 路径与空文案兜底，能提高陌生 Agent 找对目标的比例。
可证伪预测：同批 12 份混合档位卷宗（含 exact、伪 strong/weak、pixel-only 与含降级）分别出“现行 md”与“顶部 3 行指令+屏蔽空兜底”两版，在两个陌生 Agent 上各测 12 题，新版找对目标比例显著高于旧版；若差距小则判死。
30 分钟最小实验：在 <repo> 用 node cli/send.cjs --id=… --channel=drag 导出基线 md，手工生成对照版 md（仅改顶部 3 行与删空 `` 兜底，不增删底层事实字段），打乱喂给两个全新会话的陌生 Agent，按预留真值判对错并统计正确率差。
判据：目标指认正确率提升 ≥20 个百分点且误用退化路径/空文案兜底次数下降 ≥30 个百分点即活；正确率提升 <10 个百分点即死。
若成立的影响：L5 从 纯材料堆砌 抬到 可执行找回指令，且 需求 5（生死线往返）从 未验证 变 可量化验证。
代价/风险：无特权，增量 ≤360B/条；若样本全是简单 exact 会出现天花板效应（两组都满分）。
依据：05-task.md §5 H-8a、source/core/render.cjs 的 locateHint(L74)/toMarkdown(L218)、data/example-annotation.md 的「找不到再用可见文字 `` 兜底」。

C. 方案（3 条，均标注假设依赖）

P-1 修根锚点、标题与 DPI 口径（不打补丁，直接换真值）
- 依赖：H-1、H-2、H-3、H-4、H-9（先由 H-1/H-2/H-3/H-4 证实缺陷存在，再由 H-9 确认修正后 FPR 下降、Recall 不虚高）。
- 内容：将 ancestorPath 改为外→内并剔除 #32769，补齐 pick.cjs:118 与 annotation.cjs:52 的 realAid 句柄参数；撤销仅凭 controlType+siblingIndex 标 strong 的规则（降为 weak 或强标 collisionRisk:high）；relocate.cjs 禁止跨窗口/跨进程仅凭退化指纹判 present/moved；uia-probe.ps1 改用 $ownRoot 取 windowTitle 并统一 GetDpiForMonitor；同时修正 render.cjs:102 把 316B 四舍五入成 0KB 的失真。

P-2 能力档位 + 三态台账 + 顶部边界指令（诚实降级闭环）
- 依赖：H-11、H-12（确认拆台账和顶部 3 行确实能压低陌生 Agent 的误判与无效搜索）。
- 内容：annotation.json 增加 capture.ceiling（8 档枚举）与 capture.notApplicable[]，把真失败 degraded[] 与不适用彻底分离；annotation.md 顶部固化 3 行 agentBrief 并屏蔽退化 `?` 路径与空 `` 兜底；凡落在 self-drawn/drm/rdp 且无 OCR/docs/url 时直接触发带 3 句包内事实的反问模板。

P-3 L4 语义按零前置成本阶梯分级（放弃 CDP 主链假设）
- 依赖：H-5、H-6、H-7、H-8、H-10（按各自活/死决定装袋时开哪几腿，死了的当场砍掉）。
- 内容：常规路径只跑通过验证且毫秒级的零前置腿（$ownRoot 标题、有效无障碍属性、近邻短文本、浏览器白名单 UIA 地址栏）；WinRT OCR 仅在 pixel-only 或 name 为空且本机语言包过检时按需运行；relRect + dHash 仅作辅助线索绝不单独判 present；CDP _debugSource 正式划为可选插件位点，不占主链预期。

D. 已排除 / 不值得试的方向

- 后台常驻进程或定时刷新元数据做“保鲜”：违背 ADR-0003/ADR-0004 与日常零人工成本硬约束。
- 用 SendInput 模拟按键把正文自动塞进光标所在输入框：触犯红线且跨完整性必然不可靠。
- 签 UIAccess、提权或装系统服务以读取管理员窗口元素：触犯零安装/不签名/不装服务红线。
- 把 CDP（_debugSource/DOM 选择器）作为默认 L4 主链：普通用户启动的浏览器/Electron 默认不开调试口，且生产构建常剥离源码映射。
- 仅凭矩形坐标或 64-bit dHash 单独判 livecheck 为 present：违背 F-003（纯色块与同位换物都会假绿）。
- 要求用户另装第三方 OCR/Python/编译原生 DLL：触犯零安装硬约束。
- 在修掉 H-1/H-2/H-3 的伪 strong、倒序路径和空标题之前，先叠加复杂的加权指纹评分器：在脏输入上叠补丁只会制造更隐蔽的假绿。

E. 最没把握的一条

H-7（Windows 内置 WinRT Windows.Media.Ocr.OcrEngine）。
- 为什么最可能错：1）PowerShell 5.1 调用 WinRT IAsyncOperation 异步投影存在类型绑定/卡死风险，不一定能零依赖稳定跑通；2）部分 Windows 环境默认未预装中文 OCR 语言包，而红线禁止让用户安装；3）125% 缩放下的小字号中文 UI 识别准确率与耗时极可能突破 ≥80% / ≤1200ms 判据；4）如果只拿清晰大字测试会误判活了，真实场景却频频吐错字反而污染 Agent 推理。
- 最便宜的先证实验（<5 分钟）：先在 PS 5.1 里只查一行 [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages 看有没有 zh-Hans/zh-CN（没有直接判死，不必往下写异步调用）；若有，再仅对 1 张含已知小字中文的截图跑一次识别，直接读出耗时 ms 与错字数，超时或乱码即当场止损。