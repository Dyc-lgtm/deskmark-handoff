第二轮对照实验

假设理论专家：Gemini
{先一句话把“语言”说清楚：给 Agent 看的包根本不需要做中英文设计——键名用简洁英文（省 token、各家模型都熟），用户原话和屏幕抓到的原文原样封存不翻译就行。上一轮提中文/英文，只指 Windows OCR 识别你截图画面里画着的字（默认引擎不识中文），跟数据包用什么语言毫无关系。
一、前沿论文与理论调研（真正和 DeskMark “高度”相关的 4 条结论）
纯整屏截图在高分辨率桌面上会大面积失手（ScreenSpot-Pro / SeeClick）
ScreenSpot-Pro（Li et al.）实测：专业桌面应用里单个目标常只占全屏面积的 <0.1%。直接喂整屏给多模态模型会因下采样丢细节、被杂乱工具栏干扰而严重误判。
对你们的印证：DeskMark 现在的 target（特写）+ context（红框局部）+ window（整窗）三档图，恰好踩中了 Set-of-Mark（微软 SoM）和 2025 年最新的 Coarse-to-Fine / Zoom 范式（如 ZoomClick、GUI-Lens）——这一层其实是你们现在最值钱、最接近世界前沿的护城河，比结构路径本身更能打赢普通截图工具。
纯 UIA 和纯视觉各有死穴，胜出范式是“视觉打底 + 原生硬状态互补”（UFO2 / OmniParser V2 / Windows Agent Arena）
微软 OmniParser V2 在 Windows Agent Arena 上证明：高质量纯视觉解析在跨应用桌面上已经能打平甚至胜过复杂的 DOM/OCR/UIA 混合流水线（在 ScreenSpot-Pro 上 V2 均分 ~39.6%）。
微软 UFO2: The Desktop AgentOS 则直接点出桌面接地的三大天花板：① UIA 覆盖残缺（旧 Win32、自绘、未映射 Electron）；② UIA 与视觉框的坐标/DPI 漂移（正好撞上你们第一轮 H-4 测出的问题）；③ 静态快照瞬时过期。
理论定锚：匣子包的真正价值不是“用 UIA 重建整个活树”，而是用三档红框视觉图（L1）解决“长什么样、在哪儿”，用零伪造的门牌和状态（L2/L3）解决“纯视觉绝对看不出来的东西”——URL、文档路径、进程/命令行、控件真实启用/禁用态、精确源码线索。
不要再把“语义理解”全押在无障碍字段上
你们第一轮 H-5（无障碍属性 0%）不是偶然——学术界和微软自己的报告都承认，大量桌面应用开发者根本不填 HelpText/LabeledBy。真正稳定的语义来源只有三类：视觉本身（多尺度红框图）+ 文本/地址门牌（标题/URL/路径）+ 按需的局部视觉文字提取（OCR）。
二、Windows 与应用底层逻辑（解释你们第一轮读数 + 挖出一个大盲区）
你们踩在老一代 API 上：UIA2 vs UIA3（COM）
现役 picker/uia-probe.ps1 加载的是 System.Windows.Automation——这是 .NET Framework 3.0 时代的 UIA2 托管包装层。
按 Microsoft 官方与工业界（FlaUI / pywinauto）口径：UIA2 仅在传统 Win32/WinForms 稳；对 WPF、WinUI/UWP、Chrome、Edge、Electron 存在性能慢、缺现代 TextPattern、深层树遍历残缺等问题。真正面向现代 Windows 应用的是 UIA3（UIAutomationCore.dll 原生 COM：IUIAutomation–IUIAutomation6）。
关键变化：Chrome 138+（2024–2025） 已在 Windows 默认开启原生 UIA Provider，不再走老旧的 MSAA 代理层。
Electron / 浏览器“空壳”可能是假自绘：Chromium 懒激活（Lazy Activation）
Chromium/Electron 为了省内存，默认不启动内部 AXTree。外部第一次读它时可能只看到一个光秃秃的 Pane/Document——发一次 WM_GETOBJECT 触发懒激活并短暂等待后，原本“看起来是自绘”的界面经常会突然吐出完整控件树。（另：Chromium UIA 文档也提示绝不能从桌面根全局搜索，必须限定在目标窗口 HWND 作用域内，这正好呼应你们 H-1 的教训。）
Windows 真实应用四族的暴露断层
WinForms / 老 Win32：易出“把 HWND 塞进 AutomationId”的假身份（所以你们 exact 不可达）。
WPF / WinUI 3 / UWP：真正原生支持 AutomationId + 现代 UIA 的主力阵营（但几乎没出现在你们第一轮样本里！）。
Chromium 浏览器（Edge/Chrome）与 Electron：进程隔离、多 HWND 边界、AXTree 懒加载；但在外壳和地址栏上通常可零参数读到 URL。
真自绘 / 游戏 / DRM / 管理员进程：由 Windows UIPI（用户界面特权隔离） 和 SetWindowDisplayAffinity 硬隔离；官方规定 UIAccess 必须签可信证书且装进 Program Files/System32，在“零安装不签名”红线下就是物理死墙。
RuntimeId 的官方定性
Microsoft Learn 明确定义 RuntimeId 只保证在当前实例生命周期内唯一，元素销毁即可能复用，绝不能当跨重启身份——这彻底锁死了“同会话校验”和“跨重启定位”必须分开度量。
三、第二轮对照实验（Round 2：直接测出“匣子”在真实 Windows 主战场上的真高度）
第一轮已收口的不再重测（H-5 死、H-1/H-9 根因已锁、H-10 只扛平移、H-3 子控件吞标题已证）。本轮彻底走出 sandbox-form.ps1，直接用真应用和前沿基准回答：“匣子包到底比 Win+Shift+S 高多少、高在哪？”
编号	可证伪假设	30 分钟最小实验（命令/方法级）	判据（活 / 死）	回答哪条“高度”问题
R2-1	换层假说：UIA3（COM）比现役 UIA2 在现代应用上显著多出节点/属性或更快	在同一批 40 个真元素上（Win11 记事本/设置、独立临时 Edge 页、一个本地 Electron 应用、WPF 窗）分别跑现役 UIA2（uia-probe.ps1）与一段轻量 PS 5.1/C# COM IUIAutomation（UIA3）取点，对比 controlType 粒度、automationId、name、value 非空率与耗时 ms	任一现代框架上有效属性/粒度覆盖率提升 ≥20pp 或耗时下降 ≥40% 即活；4 类框架差异全 <5pp 即死	你们现在的底层探针是不是卡在了 2006 年的 UIA2 层
R2-2	懒激活假说：部分被误判 pixel-only 的 Electron/网页，发 WM_GETOBJECT 唤醒后能吐出真实控件树	对未加 --force-renderer-accessibility 正常启动的 Electron 应用与 Edge 新开网页（各 10 点），先直采一次记为 T0；再向内容区 HWND 发 WM_GETOBJECT 等 300ms 重采记为 T1，对比 elementAccess、controlType 与子节点数	≥30% 的 T0 空壳/泛 Pane 样本在 T1 吐出真实子控件树且耗时 ≤600ms 即活；0–10% 即死	到底有多少“自绘不可读”其实只是没叫醒 Chromium
R2-3	浏览器主战场假说：零调试口 UIA 能稳定拿到 Edge/Chrome 的真实 URL 与页标题（补完 H-8 + H-3 浏览器半条）	用独立临时 --user-data-dir profile 开 Edge（绝不碰用户窗口），随机开 10 类页（静态/文档/SPA/本地 HTML/PDF），只用窗口作用域 UIA 找地址栏 ValuePattern + 根窗口标题，对照真实 URL；同时查默认 9222 调试口监听率	URL 完整命中率 ≥80% 且耗时 ≤400ms 即活；<40% 或 >1000ms 即死	匣子在第一主战场（浏览器）能不能拿到截图绝对拿不到的 URL 门牌
R2-4	真实四族天花板普查：给“任意应用”画出真实可达高度分布	废弃“只有 WinForms”的代表性：按 4 族真靶子（① Win32/WinForms、② WPF/WinUI 3 如系统计算器/设置/新版记事本、③ Edge 网页、④ 一个 Electron 应用）每族随机采 10 个日常可交互点，统计真实 strength 分布（exact/strong/weak/pixel-only）、docs/url 命中率与耗时	产出完整的 4×4 族×档位矩阵与每族真实可用字段清单（不许空缺）即达成；以此替代原先拍脑袋的“L4=0.3”	回答“匣子包在真实 Windows 桌面上到底值不值”
R2-5	护城河量化：ScreenSpot-Pro 式“三档红框图” vs “单张整屏图”（直接对标 Win+Shift+S）	在 2560×1440@125% 上挑 15 个小目标（面积 <0.2%，类似工具栏图标/行内按钮），离线生成两组包（A 仅整屏 window.png 无红框/无裁剪；B 现役 target + context 红框 + window 三档），交给 2 个全新陌生多模态 Agent 指认具体目标	B 组指认正确率比 A 组高 ≥25pp 且可明确指出目标功能即活；<10pp 即死	用硬数据证明“三档红框 + 门牌”比普通截图工具高出的真实代差
R2-6	跨重启真上限：在 WPF/WinUI（真正有 AutomationId 的应用）上测试 exact 档可达性与跨重启存活率	针对系统计算器/设置或一个带真 AutomationId 的 WPF 样本，采 15 个控件建卷宗后彻底关闭并重开进程（不传 rootHwnd，单独跑跨重启找回脚本）+ 15 对同窗异物负例，测 exact 档实际占比、跨重启 Recall 与 FPR	exact 占比 ≥50% 且跨重启 Recall ≥0.85、FPR ≤0.05 即活；否则证实即便在原生现代应用上跨重启也不稳定	彻底划清“同会话找回”和“关窗重开还能找回”的理论边界
这 6 条里，R2-1（UIA2 vs UIA3）+ R2-2（WM_GETOBJECT 懒激活）+ R2-3（临时 profile 浏览器 URL） 是最有可能把“匣子”的真实高度直接抬一档的三个突破口；R2-4 + R2-5 + R2-6 则负责给“这东西配不配叫 Windows 桌面级应用”出一份硬账本。}