## 桌面批注 dm-20261227-b75ddb

- **用户说**：这块蓝点下去没反应，应该提交表单
- **要我做什么**：改它　｜　**来源**：picker　｜　**格式**：deskmark.annotation/2

### 图（先看这个，别靠名字猜）

- 目标特写：<匣子目录>\target.png（120×80，0KB）
- 周围一圈（红框指出目标）：<匣子目录>\context.png（560×520，27KB，已画红框）
- 整个窗口：<匣子目录>\window.png（640×420，4KB，已画红框）

> 图片是本地绝对路径。会读图的 Agent 直接打开；只能读文字的终端，请把这个路径原样念给用户或工具。
### 位置（按下那一刻的快照，界面可能已经变了）

- 在哪儿：桌面控件 — powershell · WinForm
- 元素：Pane (Class=WindowsForms10.Window.8.app.0.3b1aea_r13_ad1, 同级第 1 个/2)
- 祖先链：Window WindowsForms10.Window.8.app.0.3b1aea_r13_ad1#0  ←  Pane #32769#0
- 当时的坐标：x=372 y=262 w=120 h=80 @1.25x <显示器1>
- 还能不能找回来：靠结构位置/类名认得，界面大改可能失效（靠结构位置+同级序号，布局大改会失效）
- 怎么找：按结构路径 `Window/?#0>Pane/?#0>Pane#0` 找，找不到再用可见文字 `` 兜底。

### 门牌（窗口关掉后靠这些接手）

- 进程：powershell（pid 34840）
- 可执行文件：<windir>\System32\WindowsPowerShell\v1.0\powershell.exe
- 命令行：<windir>\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File <repo>\tests\fixtures\sandbox-form.ps1 -DoneFile <repo>\var\out\e2e\done.flag -TimeoutMs 90000 -Left 312 -Top 222
- 当时在编辑：<repo>\tests\fixtures\sandbox-form.ps1（来自启动命令行）
- 窗口类名：WindowsForms10.Window.8.app.0.3b1aea_r13_ad1
- 备注：父进程 node

### 这次装袋抓到/没抓到什么

- 缺 provenance.url：no http(s) URL found in the window title, command line or element text

> 缺的项目是真拿不到，不是没写。接手时请按现有材料判断，不要假设还有隐藏信息。

> 定位指纹 `sha1:c52a36649185aaa786456c825d8fc047e6b0f9d2`（v2 口径）。
> 这条批注是按下那一刻封存的卷宗快照：**窗口关了、页面跳走了也照样能用**。不做后台同步，也不会放着放着就失效；现场位置只在显式调用 `node cli/locate.cjs --id=dm-20261227-b75ddb` 时才核对。
