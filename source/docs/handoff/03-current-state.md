---
packet_id: dmk-2026-12-28-t5r2
tier: T5
role: current-state
run_id: gate-20261228-t5b
exp_id: —
hyp_id: —
generated_at: 2026-12-28T00:40:00+08:00
token_estimate: 2681
---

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
DMK_LIVE=1 node tests/live-e2e.cjs           # 生死线活体腿（起自己的沙箱窗口，跑完必收，不碰用户应用）
DMK_LIVE=1 node tests/live-overlay.cjs       # 圈选层活体像素腿（会短暂盖屏，故不进闸门）
DMK_LIVE=1 node tests/live-teardown.cjs      # 收窗回归：门闸＋父死子亡＋上限，三条判据实测毫秒
node tests/live-zip.cjs                   # 用 .NET 解压器交叉验整包
node cli/send.cjs --id=<批注号> --channel=drag
node cli/locate.cjs --id=<批注号>         # 显式现场核对（唯一会扫桌面的一条腿）
```
