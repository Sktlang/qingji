![轻记 · 星屿。星汐坐在月牙船上，身后是星空、湖水和远处亮灯的小屋。](docs/images/cover.png)

<p align="center">
  <strong><a href="https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip">下载 Windows x64 完整版（解压即用）</a></strong> ·
  <a href="https://github.com/Sktlang/qingji/releases/tag/v0.3.0">v0.3.0 更新与校验</a> ·
  <a href="先看这里-星屿.txt">使用说明</a> ·
  <a href="research/星屿预判训练与验证.md">训练与验证</a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/Sktlang/qingji?label=Release&color=087767" alt="Release">
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-132F46" alt="Windows 10/11 x64">
  <img src="https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E6%9C%BA%E7%A6%BB%E7%BA%BF%E5%8F%AF%E7%94%A8-087767" alt="本机离线可用">
  <img src="https://img.shields.io/badge/Domain-CBIT%20%E6%8A%BD%E5%8A%A8%E8%A7%89%E5%AF%9F%E8%BE%85%E5%8A%A9-7061A4" alt="CBIT 抽动觉察辅助">
</p>

> **English TL;DR:** **Qingji Isle (轻记 · 星屿)** is a free, open-source, 100% offline Windows companion for tic awareness and CBIT habit-reversal practice, built by someone who has lived with tics since age 7. It combines local audio-visual recording, 10-second timeline replay, DPAPI encryption, a lightweight 31-channel streaming causal model with counterfactual-aware evaluation, and gentle desktop cues—no cloud upload, no GPU, no Python setup required. *(Personal awareness tool only; not a medical device and not a substitute for professional CBIT therapy.)*

# 轻记 · 星屿

## 为什么要做这个项目

从 7 岁起，我就一直在和抽动症相处。眨眼、皱鼻子、扭脖子、手指动作、清嗓子、发出声音，每次发作前其实能感觉到一点信号：眼鼻的异物感、胸口发紧、喘不上气、坐不住、心里很不舒服。可一切发生得太快，还没来得及反应，动作就已经出来了。

我也想认真做正规的 CBIT（综合行为干预）行为治疗，现实里却屡屡碰壁。好不容易准备挂号，号源约满了；异地就医，医保流程来回折腾；真回到日常的学习工作里，也没有人能一直守在旁边提醒。我心里一直抱着一个朴素的念头：“我觉得我会过得比现在好。”只是靠自己硬扛、靠事后回忆去记每天抽了多少次，太折磨人，也抓不住快要抽动前的那一两秒。

于是我决定给自己造一个安静的陪伴工具。它只在屏幕角落待着，不盯人，不添焦虑，也不会把最脆弱、最私密的脸和声音上传给陌生服务器。先帮自己把来不及抓住的瞬间记下来，再慢慢学会在抽出来之前轻声拉自己一把。哪怕收到提醒后调整好了、最后没抽出来，这份努力也依然算数。

如果你也在经历这些，希望「轻记 · 星屿」能陪你多留住那一两秒；如果你只是路过，也谢谢你愿意读完。

---

## 项目概览

### 1. 项目对应的题类

**健康辅助 / 神经多样性支持软件（抽动障碍居家觉察与 CBIT 行为训练辅助）**。

在抽动症的综合行为干预（CBIT）里，第一步不是硬忍，而是**觉察训练**：看清抽动什么时候出现、出现前身体有什么先兆感（前驱冲动），再逐步练习适合自己的调整方式。轻记为日常居家场景补上「客观记录 + 事后回看 + 事前轻提醒」这一环。

> **能力边界说明**：轻记是个人记录与觉察辅助软件，提示可能误报或漏报，预测模型仍处于个人持续学习与工程验证阶段。它**不能**用于医学诊断、评估疗效，也**不能**替代医生或专业治疗师的 CBIT 治疗。

### 2. 项目能做什么

- **无感全程记录与离席保护**：支持面部、头肩动作和声音（如清嗓、吸鼻、尖锐发声等）多通道本机记录。识别到人离开镜头时自动暂停计时与采集，不把空镜算作有效时长。
- **置顶迷你伴随小窗与托盘值守**：学习或办公时，可以把约 `304 × 221` 像素的小窗放在屏幕角落——有苗头点「有预感」，平时点「此刻平稳」留对照，事后点「刚才抽动了」落点。主窗关闭后默认收至系统托盘，录像与识别在后台继续，不打断专注。
- **10 秒回溯与精校时间线**：全程录像按段加密存在本机。点击任意标记自动跳到前 10 秒播放，支持 `0.25×` 慢放、`±0.1s` 微调和声波定位，把模糊的记忆核对成清晰的起点和复盘依据。
- **四种轻打扰动画与一键反馈**：提供星汐挥爪、白鹭点水、小猫探头、柔光圆环四种柔和动画（默认静音，小窗可随时暂停）。看到提醒先照顾自己、按自己的方式调整，方便时点一下「及时帮我调整了」，没空就稍后补记。
- **本机个人持续学习与透明复查**：只拿你亲手确认的片段和预感标记，在本机训练专属于你的轻量模型；通过「进化曲线」「跨场复测」和「录像实验」，清清楚楚看到漏记率、误报率和帮助度，不把黑箱塞给用户。
- **频率趋势与湖畔明信片**：按时段、活动回看频率与组合变化；在「湖畔日历 → 今日奇遇」里还能把日常片段做成离线明信片，让长期记录多一点温柔，少一点负担。

### 3. 具体的实现创新

- **把亲历者的反常识洞察写进评估机制（解耦「提醒帮助」与「后来有没有抽」）**：
  如果软件在抽动前提醒了你，你调整好了、最后没抽出来——按传统机器学习的评价方式，没有后续抽动会被记成一次「误报」，这样模型永远都练不出来。轻记把「这次提醒有没有帮到我」「事前能否提前找到预感时段」「动作真正开始前有没有可见变化」三件事彻底拆开计分，并在提醒后保守设置约 10 秒的干预保护期，避免把主动调整后的状态污染成错误标签。
- **用一个本机流式因果网络同时学习「预感、动作起点、已发生动作」**：
  不做单帧拼凑，也不用把视频传上云端。本机特征提取器每 100 毫秒产出 31 通道面部/头肩/声音信号，送入 12 个共享因果卷积核，在普通电脑 CPU 上实时输出 17 项结果——同时覆盖已发生的短/长动作识别、动作起点定位，以及面向持续个人学习的「下一次抽动/预感提前提醒」目标。
- **严格防信息泄露的时间截断与跨场独立验证**：
  主动按键的训练特征严格截止于按键前 450 毫秒，提醒反馈的输入截止于决策前 50 毫秒，防止模型偷看「你伸手点鼠标」的动作作弊；独立验证必须按整场时间顺序留出更晚的未干预录像，参与拟合的 AI 建议和即时反馈都不能给自己打分；进化曲线遇到缺测或切换模型版本时主动断开连线，不画虚假趋势。
- **隐私物理隔离 + 245 MiB 解压即用的离线完整架构**：
  普通病友和家长不该被配 Python、装 Chrome、折腾环境变量拦在门外。完整版直接内置独立 Chromium、Python/NumPy 和声画识别模型，启动时自动校验 Runtime 清单与 SHA-256 防篡改；录像、日记与训练特征全通过当前 Windows 账户 DPAPI 加密存在 `%LOCALAPPDATA%\QingJiCBIT`。可选的线上 AI 画面复核/明信片功能默认关闭，需要用户自备接口与密钥并单独授权，双路标定只发稀疏拼图，不发原声、整场录像或日记。

### 4. 目标用户

- **正在做 CBIT 行为训练，或希望练习抽动觉察的亲历者**：想抓住抽动前的细微预感、理清高频场景与节律，留下一份客观清晰的复盘材料。
- **极度看重隐私的抽动症 / 妥瑞氏综合征（Tourette Syndrome）个体与家庭**：需要摄像头和麦克风辅助回看，但绝不希望自己或孩子最敏感的影像、声音和日记离开本机。
- **长期在电脑前学习、写代码、办公的人**：希望工具像角落里安静的小窗一样默默陪伴，平时不抢焦点、不添焦虑，需要时抬手点一下就能记下瞬间。
- **关注无障碍辅助技术、端侧多模态 AI 与干预下因果评估的开发者与研究者**：对离线流式推理、反事实评估设计和隐私优先桌面工程实践感兴趣的同行。

---

## 快速上手（Windows 10 / 11 x64，解压即用）

下载顶部的 [Windows x64 完整版 ZIP](https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip)（约 245 MiB），右键选「全部解压」，双击文件夹里的 `轻记-星屿.exe` 即可使用。请保留同目录下的 `Runtime` 文件夹，需要桌面入口时给主程序创建快捷方式。

> 窗口、Python、声画识别模型和本机训练组件均已内置，首次启动、记录、回放和个人训练均可完全离线完成。启动时摄像头和麦克风保持关闭，首次录制时按需授权即可。GitHub 自动生成的 Source code 压缩包仅供开发者查看源码。

## 一次提醒，两个时刻

<p align="center">
  <img src="docs/images/companion-hint.png" width="394" alt="收到提醒时，星汐提示可能有变化，请留意此刻的感觉">
  <img src="docs/images/companion-reply.png" width="394" alt="调整后，在伴随小窗点及时帮我调整了，或选择稍后补记">
</p>

**看到提醒，先按自己的方式调整。** 如果来得及，而且提醒确实有帮助，点「及时帮我调整了」。即使后来没有抽动，这次帮助仍然算数。来不及回答，可以稍后到「个人训练 → 提醒与预感」补记。

在「提醒」里可以选一种喜欢的动画。提示音默认关闭，小窗里也能暂停提醒。

![四种提醒动画的定格画面，从左到右依次是星汐挥爪、白鹭点水、小猫探头和柔光圆环。](docs/images/cue-styles.png)

## 第一次使用

1. 升级前先保存录像，右键托盘图标选「彻底退出」。把新版完整解压到新目录。同一台电脑上使用原 Windows 账户即可继续使用本机存档，复制程序目录不会带走个人记录。
2. 选「全程录像」。需要回听原声时，先勾选「声音」，再点「开始录像与识别」。只想手动记一次也可以跳过录像。
3. 打开「伴随小窗」。有苗头时点「有预感」，在类似活动下、确实没有预感时偶尔点「此刻平稳」。事后定位可点「刚才抽动了」。
4. 停止并等待保存完成。在「录像回看」把鼠标移到时间线标记上，结合前后的声音和画面核对动作及起点。没把握的片段可以先留着。

![全新档案中的实时记录页。设备未开启，右侧可以选择记录方式以及面部、头肩和声音。](docs/images/home.png)

### 关掉窗口后，录像会继续吗？

**默认会。** 关闭主窗口会收至系统托盘，已经开启的识别、录像和已授权的自动复核仍可继续。关闭伴随小窗只会返回主窗。小窗常驻时的外框实测约 304 × 221 个 CSS 像素，比上一版少占约 61% 的面积。实际大小受系统缩放影响。

- 想关窗即退出，到「设置 → 窗口与后台」选「保存并退出」，点「应用设置」。重启后仍记得这个选择。
- 只想临时换一次，直接点首页的「收至托盘」或「彻底退出」。后台模式不会启用开机自启。
- 单击任务栏右下角的星汐图标或再次打开轻记，即可恢复主窗口。右键图标可以停止识别并保存。如果托盘不可用，请先手动停止并等待保存，再关闭窗口。

<details>
<summary>查看「窗口与后台」设置界面</summary>

![窗口与后台设置，展示后台运行、保存并退出和系统托盘图标的位置。](docs/images/background.png)

</details>

## 看懂进化曲线

绿色实线表示漏记率，橙色虚线表示误报率。把鼠标移到点上可以看原始数量，单击或用方向键选择轮次。**下图使用 12 轮模拟数据**，第 5 轮缺少结果，第 9 轮切换了模型。两处都断开连线，以免把没有测量的变化画成趋势。

<p align="center">
  <img src="docs/images/evolution.png" width="730" alt="模拟上看动作的验证曲线。第 5 轮缺测，第 9 轮切换版本。下表对照相同验证片段里的漏记与误报数量。">
</p>

一个本机流式声画模型分别学习预感、动作起点和已经发生的动作。新候选默认不提醒，需要主动选择试用。独立验证使用后续场次的人工标记。模型有没有认对动作、提醒是否对你有帮助，分开统计。[查看计分规则和跨场复测方法](research/星屿预判训练与验证.md)

所有界面图均来自空白档案或模拟场次。曲线数字只用于解释界面。轻记用于个人记录和复查，提示可能误报或漏报，不能用于诊断、评估疗效或替代专业 CBIT 治疗。

## 隐私与线上 AI 边界（上传前请看）

本机存档在 `%LOCALAPPDATA%\QingJiCBIT`。使用当前 Windows 账户加密，同一登录账户仍可访问。全程录像保留到手动删除。导出的 WebM 等文件未加密，请单独保管。其他人入镜也可能触发在场检测。

在「设置 → 线上 AI」填写可信的 HTTPS 基础地址、API Key 和相应模型 ID。更换地址会清除关联密钥，密钥仅在本次运行使用。应用设置不会授权发送。服务商可能计费或留存内容，请先取得被拍摄、录音者的同意。

| 功能 | 何时发送 | 发送内容 |
| --- | --- | --- |
| 测试双图识别 | 单独确认 | 两张随机纯色图与测试指令 |
| 双路标定 | 在「个人训练 → 双路标定」授权本次复核 | 已有和新增的可用候选，每段 2 张拼图共 32 帧。比较共性时另发 2 至 3 张动作前或普通活动拼图，以及相应的指令和时间信息。此流程不发原声、整场录像、日记或人工标记文字。 |
| 单次复核 | 逐次预览和确认 | 选中的 1 至 3 张图片或最长 2 秒的原声，以及观察指令 |
| 明信片 | 逐次确认 | 寄语发送主题与写作指令。插画发送所选 1 至 3 张照片和画面提示词。 |

关闭训练面板或收至托盘后，本次自动复核仍可能继续。「停止发送」会阻止后续提交，已发出的请求仍可能完成和计费。彻底退出后需要重新授权。请勿把人脸、原声、日记、录像、个人模型存档或密钥提交到仓库或 Issue。

## 开发者构建与验证

<details>
<summary>展开查看从源码运行、打包完整版与自动化验证命令</summary>

在 Windows x64 上用 Python 3.12 和 PowerShell 7，在项目根目录执行以下命令即可构建完整版。首次构建需要联网下载打包依赖和固定版本的 [Chromium 运行文件](https://github.com/ungoogled-software/ungoogled-chromium-windows/releases/tag/159.0.8154.58-1.1)。构建时核验上游 ZIP 摘要，启动时校验内置运行文件。浏览器组件随轻记更新，请定期查看发布页。

```powershell
pwsh.exe -NoProfile -File .\tools\build.ps1 -Full
```

成品在 `output` 下，包括可直接运行的目录和同内容的 ZIP。构建脚本复用仓库内的图标并创建独立打包环境。若已下载上游 Windows x64 ZIP，可原样放到 `tmp/full-release/chromium.zip`。更新应用资源后，请审核并同步 `tools/isle-assets.sha256`。发布前检查 ZIP 清单、模型、源代码与打包结果是否一致。

### 直接运行源码

在装有 Microsoft Edge 和 Python 3.12 的 Windows 电脑上，从项目根目录打开 PowerShell。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy==2.5.3
.\.venv\Scripts\python.exe -X utf8 assistant_local.py --self-test
.\.venv\Scripts\python.exe -X utf8 assistant_local.py
```

### 验证完整版

下列检查需另装 Node.js、FFmpeg 和 ffprobe，并加入 PATH。原生窗口测试使用隔离桌面、临时档案和模拟设备。隔离桌面没有 Explorer，图标注册单独由 `shell_icon_test.py` 测试。请串行运行录制测试。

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

如果轻记帮到了你，或者你觉得这样的小众无障碍工具值得被更多需要的人看到，欢迎点一颗免费的 Star。反馈问题时，请尽量用模拟数据说明复现步骤。
