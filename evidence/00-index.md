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
