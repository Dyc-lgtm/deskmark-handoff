# 包内文件清单（共 187 个）

每路径一句话职责由脚本从文件开头的目的注释现取（不手抄，抄了必漂移）。

| 目录 | 文件数 | 归口 |
|---|---|---|
| `01-gemini-round2-prompt.md` | 1 | Gemini 第二轮题面原文 |
| `02-reply-to-gemini.md` | 1 | ★ 本轮主件（六条裁定 + §H 新问题） |
| `03-ledger-round2.md` | 1 | 本机台账（深读可选） |
| `R2-ALL-IN-ONE.md` | 1 | 单文件版：读我 + 主件回复 + 读数件索引 + 脱敏说明（粘一条裸链就够） |
| `evidence/00-index.md` | 1 | — |
| `evidence/r21-run2-hang.log` | 1 | — |
| `evidence/r21b-process-net.json` | 1 | — |
| `evidence/r22-lazy.json` | 1 | — |
| `evidence/r23-url.json` | 1 | — |
| `evidence/r24-result-wpf-rerun.json` | 1 | — |
| `evidence/r24-run17.log` | 1 | — |
| `evidence/r24-run18-wpf.log` | 1 | — |
| `evidence/r24-walk-Chromium.json` | 1 | — |
| `evidence/r24-walk-ElectronCapy.json` | 1 | — |
| `evidence/r24-walk-WPF.json` | 1 | — |
| `evidence/r24-walk-Win32.json` | 1 | — |
| `evidence/r24-walk-index-pair.json` | 1 | — |
| `evidence/r24-walk-runtimeid-pair.json` | 1 | — |
| `evidence/r26-cross-restart.json` | 1 | — |
| `evidence/r26-run10.log` | 1 | — |
| `source/.editorconfig` | 1 | — |
| `source/.gitattributes` | 1 | — |
| `source/.gitignore` | 1 | — |
| `source/AGENTS.md` | 1 | — |
| `source/README.md` | 1 | — |
| `source/cli` | 4 | 命令行入口：投递 send、现场核对 locate |
| `source/core` | 19 | 内核（零桌面依赖）：卷宗构造、取证归一化、落盘、渲染、打包、五态核对、迁移 |
| `source/docs` | 37 | ADR、契约说明、翻车账 F-001…F-009、认领台账、研发层映射与传阅协议 |
| `source/package.json` | 1 | — |
| `source/picker` | 21 | 现场层：圈选悬浮层、UIA 探针、定格标注窗、截图、门牌、toast、主循环 |
| `source/plugins` | 1 | 适配层占位（MCP/客户端接线，未开始） |
| `source/schema` | 7 | 数据契约真源：annotation/probe/overlay/capture/freeze/toast/provenance |
| `source/tests` | 57 | 闸门内测试 + 活体腿与实验腿（live-* / exp-* 需真桌面会话，不进闸门） |
| `source/tools` | 15 | 闸门：判据 rules.json、静态/契约/测试三类腿、规模体检、认领、影响面 |

## 逐条路径与职责

| 路径 | 职责 |
|---|---|
| `01-gemini-round2-prompt.md` | ★ Gemini 第二轮题面原文（六条假说＋它自己写的判据，逐字未改；源在 var/ 故点名摊出） |
| `02-reply-to-gemini.md` | ★ 本轮主件：六条判据的裁定 + 复算件 + 技术路线 + §H 高度稳定性新问题 |
| `03-ledger-round2.md` | 本机台账：逐假说的原始读数、判据对照、走过的弯路（深读可选） |
| `R2-ALL-IN-ONE.md` | 单文件版：读我 + 主件回复 + 读数件索引 + 脱敏说明逐字合成 |
| `evidence/00-index.md` | — |
| `evidence/r21-run2-hang.log` | R2-1：换层复跑腿被夹停在第一段时留下的尾读（死因未归因，照实带） |
| `evidence/r21b-process-net.json` | R2-1：整进程净耗时：UIA3 中位 vs UIA2 中位（每臂 7 次） |
| `evidence/r22-lazy.json` | R2-2：50 次冷试验的 T0 空壳计数与三类对照 |
| `evidence/r23-url.json` | R2-3：11 类页面的地址栏读数 vs 请求地址（对齐率与字面率） |
| `evidence/r24-result-wpf-rerun.json` | R2-4：15:07 那次单族复扫的结构化产物——run17 的 result.json 已被它覆盖，所以这份**只有 WPF 行** |
| `evidence/r24-run17.log` | R2-4：四族×档位矩阵 + 每族可用字段普查（人读版全在这张） |
| `evidence/r24-run18-wpf.log` | R2-4：WPF 单族复扫（抬顶修复后），used/abstain 拆档 |
| `evidence/r24-walk-Chromium.json` | R2-4：Chromium 族填充率（同上，只落字段有无） |
| `evidence/r24-walk-ElectronCapy.json` | R2-4：Electron 族填充率（禁抬顶，只借自然在最顶的像素） |
| `evidence/r24-walk-WPF.json` | R2-4：我方 WPF 夹具的句柄路逐字段填充率（含原文 name，夹具自产） |
| `evidence/r24-walk-Win32.json` | R2-4：Win32 原生族填充率（nodes=0：外来族按隐私闸不落原文） |
| `evidence/r24-walk-index-pair.json` | R2-4：节点普查按**序号**配对：paired=0、pairFail=28（错位就是它暴露的） |
| `evidence/r24-walk-runtimeid-pair.json` | R2-4：改成按 runtimeId 配对：paired=28、only3=6、only2=0（多出的 6 个是非客户区） |
| `evidence/r26-cross-restart.json` | R2-6：跨重启 Recall / FPR / exact 三判据 + 撒点几何 geom（§H 的现成读数） |
| `evidence/r26-run10.log` | R2-6：两轮独立进程的逐条命中与档位 |
| `source/.editorconfig` | — |
| `source/.gitattributes` | — |
| `source/.gitignore` | — |
| `source/AGENTS.md` | — |
| `source/README.md` | — |
| `source/cli/locate.cjs` | — |
| `source/cli/locate.contract.test.cjs` | — |
| `source/cli/send.cjs` | — |
| `source/cli/send.contract.test.cjs` | — |
| `source/core/annotation.cjs` | — |
| `source/core/annotation.contract.test.cjs` | — |
| `source/core/args.cjs` | — |
| `source/core/fixtures/annotation-v1.json` | — |
| `source/core/migrate.cjs` | — |
| `source/core/migrate.contract.test.cjs` | — |
| `source/core/norm.cjs` | — |
| `source/core/packet.cjs` | — |
| `source/core/packet.contract.test.cjs` | — |
| `source/core/relocate.cjs` | — |
| `source/core/relocate.contract.test.cjs` | — |
| `source/core/render.cjs` | — |
| `source/core/render.contract.test.cjs` | — |
| `source/core/store.cjs` | — |
| `source/core/store.contract.test.cjs` | — |
| `source/core/validate.cjs` | — |
| `source/core/validate.contract.test.cjs` | — |
| `source/core/zip.cjs` | — |
| `source/core/zip.contract.test.cjs` | — |
| `source/docs/README.md` | — |
| `source/docs/adr/ADR-0001-项目位置与命名.md` | — |
| `source/docs/adr/ADR-0002-原生层选型.md` | — |
| `source/docs/adr/ADR-0003-不做保鲜只做投递时现算.md` | — |
| `source/docs/adr/ADR-0004-标注必须自包含.md` | — |
| `source/docs/claims/feat-selfcontained-packet.md` | — |
| `source/docs/claims/master.md` | — |
| `source/docs/contract/标注数据格式-v1.md` | — |
| `source/docs/contract/标注数据格式-v2.md` | — |
| `source/docs/handoff/00-requirements.md` | — |
| `source/docs/handoff/01-requirements.md` | — |
| `source/docs/handoff/02-implementation.md` | — |
| `source/docs/handoff/03-current-state.md` | — |
| `source/docs/handoff/04-data-depth.md` | — |
| `source/docs/handoff/05-task.md` | — |
| `source/docs/handoff/10-current-state.md` | — |
| `source/docs/handoff/20-hypotheses.md` | — |
| `source/docs/handoff/30-loop-format.md` | — |
| `source/docs/lessons/F-001-从1042带出来的四个坑.md` | — |
| `source/docs/lessons/F-002-空仓库首笔把认领人记成unknown.md` | — |
| `source/docs/lessons/F-003-把窗口遮挡判成元素失效还当成成功汇报.md` | — |
| `source/docs/lessons/F-004-探针自报的AutomationId是窗口句柄.md` | — |
| `source/docs/lessons/F-005-装袋后台账仍写着没截图.md` | — |
| `source/docs/lessons/F-006-遮挡判据拿错了参照物.md` | — |
| `source/docs/lessons/F-007-圈到控件却被判成只有像素.md` | — |
| `source/docs/lessons/F-008-测试写完没现跑就算绿.md` | — |
| `source/docs/lessons/F-009-像素探针的计数器盖掉了阈值.md` | — |
| `source/docs/lessons/README.md` | — |
| `source/docs/ownership.json` | — |
| `source/docs/research/README.md` | 把外部送来的《实验性研发项目：目录架构与背景文档规范 v1.0》落到本仓库，同时**不制造第二个真源**。 |
| `source/docs/research/gemini-t5b/回复-dmk.reply-1-gate-20261228-t5b.md` | — |
| `source/docs/research/gemini-t5b/对拍回复-第二轮-发Gemini-20261228.md` | — |
| `source/docs/research/gemini-t5b/对拍结论-本机实测-20261228.md` | — |
| `source/docs/research/gemini-t5b/对拍结论-第二轮-本机实测-20261228.md` | — |
| `source/docs/research/implementation-status.md` | 回答"每条链路做到哪一步、卡在哪、行业怎么做、我们的突破点在哪"，供外部方向单元在**不看代码**的情况下也能给出可证伪假设。 |
| `source/docs/research/open-questions.md` | 把"还没搞清 / 还没做"的东西登记成可执行条目，让实验不被材料拖住。 |
| `source/docs/research/packet-protocol.md` | 规定"发给外部方向单元的东西长什么样"，让每一轮都收得到**能证伪的方向**，而不是一篇方案书。 |
| `source/package.json` | — |
| `source/picker/README.md` | — |
| `source/picker/capture.cjs` | — |
| `source/picker/capture.contract.test.cjs` | — |
| `source/picker/capture.ps1` | — |
| `source/picker/flow.cjs` | — |
| `source/picker/flow.contract.test.cjs` | — |
| `source/picker/freeze.cjs` | — |
| `source/picker/freeze.ps1` | — |
| `source/picker/lib/ps-frozen.ps1` | — |
| `source/picker/lib/ps-win.ps1` | — |
| `source/picker/overlay.cjs` | — |
| `source/picker/overlay.contract.test.cjs` | — |
| `source/picker/overlay.ps1` | — |
| `source/picker/pick.cjs` | — |
| `source/picker/probe-normalize.contract.test.cjs` | — |
| `source/picker/provenance.cjs` | — |
| `source/picker/provenance.contract.test.cjs` | — |
| `source/picker/provenance.ps1` | — |
| `source/picker/toast.cjs` | — |
| `source/picker/toast.ps1` | — |
| `source/picker/uia-probe.ps1` | — |
| `source/plugins/README.md` | — |
| `source/schema/annotation.schema.json` | — |
| `source/schema/capture.schema.json` | — |
| `source/schema/freeze.schema.json` | — |
| `source/schema/overlay.schema.json` | — |
| `source/schema/probe.schema.json` | — |
| `source/schema/provenance.schema.json` | — |
| `source/schema/toast.schema.json` | — |
| `source/tests/exp-anchor-stability.cjs` | — |
| `source/tests/exp-h1-collision.cjs` | — |
| `source/tests/exp-h10-visual.cjs` | — |
| `source/tests/exp-h1112-offline.cjs` | — |
| `source/tests/exp-h23-deep.cjs` | — |
| `source/tests/exp-h3-title.cjs` | — |
| `source/tests/exp-h4-dpi.cjs` | — |
| `source/tests/exp-h56-semantics.cjs` | — |
| `source/tests/exp-h7-ocr.cjs` | — |
| `source/tests/exp-h9-abstain.cjs` | — |
| `source/tests/exp-h9-bench.cjs` | — |
| `source/tests/exp-p1-strip.cjs` | — |
| `source/tests/exp-r21-uia3.cjs` | — |
| `source/tests/exp-r21b-process.cjs` | — |
| `source/tests/exp-r22-lazy.cjs` | — |
| `source/tests/exp-r23-url.cjs` | — |
| `source/tests/exp-r24-matrix.cjs` | — |
| `source/tests/exp-r25-moat.cjs` | — |
| `source/tests/exp-r25-score.cjs` | — |
| `source/tests/exp-r26-restart.cjs` | — |
| `source/tests/fixtures/dhash.ps1` | — |
| `source/tests/fixtures/dpi-info.ps1` | — |
| `source/tests/fixtures/find-window.ps1` | — |
| `source/tests/fixtures/ink-bounds.ps1` | — |
| `source/tests/fixtures/make-png.ps1` | — |
| `source/tests/fixtures/mk-two-tone.ps1` | — |
| `source/tests/fixtures/ocr-probe.ps1` | — |
| `source/tests/fixtures/pixowner.ps1` | — |
| `source/tests/fixtures/probe-png.ps1` | — |
| `source/tests/fixtures/sandbox-form.ps1` | — |
| `source/tests/fixtures/scan-band.ps1` | — |
| `source/tests/fixtures/sweep-stale-fixtures.ps1` | — |
| `source/tests/fixtures/text-png.ps1` | — |
| `source/tests/fixtures/tiny-targets.ps1` | — |
| `source/tests/fixtures/top-zorder.ps1` | — |
| `source/tests/fixtures/uia-extra.ps1` | — |
| `source/tests/fixtures/unzip-verify.ps1` | — |
| `source/tests/fixtures/win-pid.ps1` | — |
| `source/tests/fixtures/win-rect.ps1` | — |
| `source/tests/fixtures/wpf-form.ps1` | — |
| `source/tests/gate-selftest.cjs` | — |
| `source/tests/live-capture.cjs` | — |
| `source/tests/live-e2e.cjs` | — |
| `source/tests/live-harness.cjs` | — |
| `source/tests/live-layers.cjs` | — |
| `source/tests/live-occlusion.cjs` | — |
| `source/tests/live-overlay.cjs` | — |
| `source/tests/live-provenance.cjs` | — |
| `source/tests/live-teardown.cjs` | — |
| `source/tests/live-zip.cjs` | — |
| `source/tests/probe-batch.ps1` | — |
| `source/tests/uia-lazy.ps1` | — |
| `source/tests/uia-tlb.ps1` | — |
| `source/tests/uia3-com.ps1` | — |
| `source/tests/url-scope.ps1` | — |
| `source/tests/zdiag.ps1` | — |
| `source/tests/ztrace.ps1` | — |
| `source/tools/gate/check.cjs` | — |
| `source/tools/gate/checks-contract.cjs` | — |
| `source/tools/gate/checks-static.cjs` | — |
| `source/tools/gate/checks-tests.cjs` | — |
| `source/tools/gate/claim.cjs` | — |
| `source/tools/gate/commit-msg-hook.cjs` | — |
| `source/tools/gate/harness.cjs` | — |
| `source/tools/gate/impact.cjs` | — |
| `source/tools/gate/install-hooks.cjs` | — |
| `source/tools/gate/lib.cjs` | — |
| `source/tools/gate/pre-commit.cjs` | — |
| `source/tools/gate/rules.json` | — |
| `source/tools/gate/size-audit.cjs` | — |
| `source/tools/gate/size-caps.json` | — |
| `source/tools/gate/test-manifest.json` | — |
