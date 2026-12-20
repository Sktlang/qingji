![轻记 · 星屿。星汐坐在月牙船上，身后是星空、湖水和远处亮灯的小屋。](docs/images/cover.png)

<p align="center">
  <strong><a href="https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip">下载 Windows x64 完整版</a></strong> ·
  <a href="https://github.com/Sktlang/qingji/releases/tag/v0.3.0">v0.3.0 更新与校验</a> ·
  <a href="先看这里-星屿.txt">使用说明</a>　·　
  <a href="research/星屿预判训练与验证.md">训练与验证</a>
</p>

**轻记** 是一款 Windows 桌面工具，用来记录动作、声音和抽动前的感受。学习或工作时，可以用置顶小窗记下一个瞬间，等有空再回到时间线，听一听、看一看当时发生了什么。

**Windows 10 / 11 x64，解压即用。** 下载上面的完整版 ZIP（约 245 MiB），右键选「全部解压」，双击文件夹里的 `轻记-星屿.exe`。请保留同目录的 `Runtime` 文件夹，需要桌面入口时可以给主程序创建快捷方式。GitHub 自动生成的 Source code 压缩包供开发者使用。

窗口、Python、声画识别模型和本机训练组件均已内置。首次启动、记录、回放和个人训练都能离线完成，无需安装 Edge、Chrome、Python 或 FFmpeg。启动时摄像头和麦克风保持关闭。首次录制时，请按需允许设备访问。线上 AI 可跳过，使用时需要自己配置服务、密钥并授权。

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

## 上传前请看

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

[第三方组件与许可](第三方说明-星屿版.txt) · [内置窗口许可](tools/chromium-notices.txt) · [内置短句与来源](app/public-notices.txt)

如果轻记帮到了你，欢迎点一颗 Star。反馈问题时，请尽量用模拟数据说明复现步骤。
