![轻记 · 星屿。星汐坐在月牙船上，身后是星空、湖水和远处亮灯的小屋。](docs/images/cover.png)

<p align="center">
  <strong>中文</strong> · <a href="README_EN.md">English</a>
</p>

<p align="center">
  <strong><a href="https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip">下载 Windows x64 完整版（解压即用）</a></strong> ·
  <a href="https://github.com/Sktlang/qingji/releases/tag/v0.3.0">v0.3.0 发布与校验</a> ·
  <a href="先看这里-星屿.txt">使用说明</a> ·
  <a href="research/星屿预判训练与验证.md">训练与验证</a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/Sktlang/qingji?label=Release&color=087767" alt="Release">
  <img src="https://img.shields.io/badge/Windows%2010%2F11-x64%20%E8%A7%A3%E5%8E%8B%E5%8D%B3%E7%94%A8-132F46" alt="Windows x64 解压即用">
  <img src="https://img.shields.io/badge/100%25-%E6%9C%AC%E6%9C%BA%E7%A6%BB%E7%BA%BF%E5%8F%AF%E7%94%A8-087767" alt="本机离线可用">
</p>

# 轻记 · 星屿

从 7 岁起，抽动就一直跟着我。眨眼、皱鼻子、扭脖子、动手指、清嗓子、突然发出声音，很多时候来得毫无防备，等脑子反应过来，动作已经出去了。

后来知道了 CBIT（综合行为干预），想正经跟着练，现实里却到处碰壁。想挂的号约满了，异地就医和医保来回折腾；就算见上医生，回到平时学习、写东西的书桌前，也没人能一直守在旁边。晚上靠回忆去数白天抽了多少次，既折磨人又不准，更做不到最难的那一步——在动作真的爆发前把节奏拉回来。

可我一直觉得，我会过得比现在好。

我做「轻记 · 星屿」，目标很直接：**用本机持续学习去预识别抽动**。平时它安安静静缩在屏幕角落，不盯人，也不用把最私密的脸和声音传给任何服务器。先帮自己把来不及反应的瞬间完整记下来、回看校准，再一步步从个人数据里学出动作前的细微规律，争取在抽动发生前轻声拉自己一把。

> 边界说明：轻记是面向抽动居家记录与 CBIT 觉察练习的个人开源工具，提示会误报也会漏报，预识别仍在个人持续学习与试用验证阶段。它**不能**用于医学诊断、评估疗效，也**不能**替代医生和正规 CBIT 治疗。

---

## 怎么用：从记录到提前提醒

下载 [Windows x64 完整版 ZIP](https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip)（约 245 MiB），右键「全部解压」，双击 `轻记-星屿.exe` 即可打开（保留同目录下的 `Runtime` 文件夹）。窗口、Python、声画识别模型和本机训练组件都已内置，无需安装 Edge、Chrome、Python 或 FFmpeg，全程可离线运行。

### 1. 日常录着走，角落随时落点

启动时摄像头和麦克风默认关闭。选「全程录像」，按需勾选面部、头肩和声音后开始；检测到人离开镜头会自动暂停采集和计时，不把空画面算进有效时长。

学习办公时可以开一个约 `304 × 221` 像素的置顶「伴随小窗」放在角落：事后定位点「刚才抽动了」，有苗头点「有预感」，平时平稳时偶尔点「此刻平稳」留对照。主窗点关闭后默认收进右下角系统托盘，录像和识别在后台继续，不打断专注。

![全新档案中的实时记录页。设备未开启，右侧可以选择记录方式以及面部、头肩和声音。](docs/images/home.png)

<details>
<summary>查看托盘与后台运行设置</summary>

- 想关窗直接退出，到「设置 → 窗口与后台」改成「保存并退出」并应用。
- 首页的「收至托盘」「彻底退出」只执行一次，不改偏好；后台模式不会开启开机自启。
- 单击右下角星汐图标恢复主窗，右键可直接停止识别并保存。

![窗口与后台设置，展示后台运行、保存并退出和系统托盘图标的位置。](docs/images/background.png)

</details>

### 2. 收到轻提醒，先照顾自己

<p align="center">
  <img src="docs/images/companion-hint.png" width="394" alt="收到提醒时，星汐提示可能有变化，请留意此刻的感觉">
  <img src="docs/images/companion-reply.png" width="394" alt="调整后，在伴随小窗点及时帮我调整了，或选择稍后补记">
</p>

提醒动画有星汐挥爪、白鹭点水、小猫探头和柔光圆环四种，默认静音，小窗里随时可以暂停。看到提醒后先按自己的方式调整；如果来得及且有帮助，点一下「及时帮我调整了」——即使后来没有抽动，这次帮助依然算数。没空回答就稍后到「个人训练 → 提醒与预感」补记。

![四种提醒动画的定格画面，从左到右依次是星汐挥爪、白鹭点水、小猫探头和柔光圆环。](docs/images/cue-styles.png)

### 3. 忙完回看 10 秒，看懂进化曲线

结束本场后，在「录像回看」点任意时间线标记，会自动回到前 10 秒播放，支持 `0.25×` 慢放、`±0.1s` 微调和声波定位，把抽动真正开始的起点校准出来。你确认的片段和反馈会留在本机，慢慢训练专属模型。

<p align="center">
  <img src="docs/images/evolution.png" width="730" alt="模拟上看动作的验证曲线。第 5 轮缺测，第 9 轮切换版本。下表对照相同验证片段里的漏记与误报数量。">
</p>

绿色实线是漏记率，橙色虚线是误报率，悬停可看原始数量。上图为 12 轮模拟数据，第 5 轮缺测、第 9 轮切换模型，两处主动断开连线，不把没测到的数据画成趋势。日常复盘还支持按时段/活动看频率趋势，以及「湖畔日历 → 今日奇遇」离线明信片。

---

## 核心设计与实现亮点

普通动作检测大多只统计“刚才抽了几次”，或者把视频传上云端。真正往“预识别抽动”走，绕不开下面四个工程问题：

- **提醒后没抽，不能算作误报**：如果模型在抽动前拉了我一把，我调整过来了、最后没抽，按传统指标会被算成一次误报，模型越帮得上忙反而越练不出来。轻记把「提醒对你有没有帮助」「能否提前命中预感时段」「动作真正开始前有没有可见变化」三件事拆开计分，并在提醒后保守留出约 10 秒保护期，避免调整后的状态把训练数据带偏。
- **单一本机流式因果网络**：不靠显卡、不靠云端。本机提取的 31 通道面部/头肩/声音特征每 100 毫秒步进一次，送入 12 个共享因果卷积核，同时输出 17 项结果——兼顾已发生的短/长动作识别、动作起点定位和提前提醒时机。
- **防“偷看答案”的严格时间截断与跨场复测**：人伸手点按钮本身会产生动作信号。主动标记的输入严格截断在按键前 450 毫秒，提醒反馈截断在决策前 50 毫秒；验证必须按整场时间留出更晚的未干预录像，参与拟合的 AI 建议和即时反馈都不能给自己打分。[查看完整训练与验证细则](research/星屿预判训练与验证.md)
- **物理级隐私隔离与开箱即用**：完整版内置独立 Chromium 与 Python/NumPy 运行时，启动时校验 SHA-256 防篡改；录像、日记和训练特征全部以当前 Windows 账户 DPAPI 加密存于 `%LOCALAPPDATA%\QingJiCBIT`。

## 适合谁用

- 想尝试居家 CBIT 觉察练习、希望借助个人持续学习提前发现抽动苗头的亲历者。
- 极度看重隐私、绝不愿把摄像头录像或原声上传云端的抽动症 / 妥瑞氏综合征（Tourette Syndrome）个体与家庭。
- 长期在电脑前学习或办公、希望工具安静常驻角落不添焦虑的用户。
- 关注无障碍辅助技术、端侧流式多模态模型以及反事实干预评估的开发者与研究者。

---

## 隐私与线上 AI 边界

所有本机存档位于 `%LOCALAPPDATA%\QingJiCBIT`，随当前 Windows 账户加密，复制程序目录不会带走个人记录。全程录像保留到你手动删除为止；手动导出的 WebM 等文件未加密，请自行保管。

线上 AI 完全可选、默认关闭。如需开启，在「设置 → 线上 AI」填入你信任的 HTTPS 地址、API Key 和模型 ID（密钥仅在本次运行有效，更换地址自动清空），并按功能单独授权：

| 功能 | 何时发送 | 发送内容 |
| --- | --- | --- |
| 测试双图识别 | 单独确认 | 两张随机纯色图与测试指令 |
| 双路标定 | 在「个人训练 → 双路标定」授权本次复核 | 已有和新增的可用候选，每段 2 张拼图共 32 帧；比较共性时另发 2 至 3 张动作前或普通活动拼图。不发原声、整场录像、日记或人工标记文字。 |
| 单次复核 | 逐次预览和确认 | 选中的 1 至 3 张图片或最长 2 秒的原声，以及观察指令 |
| 明信片 | 逐次确认 | 寄语发送主题与写作指令；插画发送所选 1 至 3 张照片和画面提示词 |

服务商可能计费或留存内容，开启前请确认入镜与被录音者知情同意；点击「停止发送」可拦截后续请求，彻底退出后需重新授权。请勿把个人录像、人脸、原声、档案或密钥提交到仓库或 Issue。

## 开发者构建与验证

<details>
<summary>展开查看从源码运行、构建完整版 ZIP 与自动化测试命令</summary>

在 Windows x64 上使用 Python 3.12 和 PowerShell 7，在仓库根目录运行以下命令即可打包完整版（首次构建会自动拉取打包依赖和固定版本的 [ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium-windows/releases/tag/159.0.8154.58-1.1) 并核验哈希）：

```powershell
pwsh.exe -NoProfile -File .\tools\build.ps1 -Full
```

成品输出到 `output`，含可直接运行的目录和同内容 ZIP。若已有上游 Windows x64 ZIP，可原样放到 `tmp/full-release/chromium.zip`。改动应用资源后请同步核对 `tools/isle-assets.sha256`。

### 直接运行源码

在装有 Microsoft Edge 和 Python 3.12 的 Windows 电脑上执行：

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy==2.5.3
.\.venv\Scripts\python.exe -X utf8 assistant_local.py --self-test
.\.venv\Scripts\python.exe -X utf8 assistant_local.py
```

### 运行完整版验证

需另装 Node.js、FFmpeg 和 ffprobe 并加入 PATH。窗口与录制测试使用隔离桌面、临时档案和模拟设备，请串行运行录制相关测试：

```powershell
py -3.12 -m pip install numpy==2.5.3 scipy pillow playwright pywin32
py -3.12 -m playwright install chromium
node --test (Get-ChildItem tests -Filter '*.test.mjs').FullName
py -3.12 -B -X utf8 tests/window_settings_test.py
py -3.12 -B -X utf8 tests/window_settings_ui_test.py
py -3.12 -B -X utf8 tests/packaged_test.py --full
py -3.12 -B -X utf8 tests/full_runtime_test.py
py -3.12 -B -X utf8 tests/compact_pip_test.py --native --bundled
py -3.12 -B -X utf8 tests/window_test.py --bundled --tray --recording
py -3.12 -B -X utf8 tests/window_test.py --bundled --tray --recording --close-exit
py -3.12 -B -X utf8 tests/shell_icon_test.py
```

</details>

[第三方组件与许可](第三方说明-星屿版.txt) · [内置窗口许可](tools/chromium-notices.txt) · [内置短句与来源](app/public-notices.txt)

如果轻记帮到了你，或者你也希望这个小众工具能被更多需要的人搜到，欢迎点一颗 Star。反馈问题时请尽量用模拟数据说明复现步骤。
