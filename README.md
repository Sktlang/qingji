# 轻记 · 星屿

[下载 Windows 便携包](https://github.com/Sktlang/qingji/releases/download/v0.2.0/Qingji-Isle-v0.2.0-Windows.zip)　·　[版本说明与校验值](https://github.com/Sktlang/qingji/releases/tag/v0.2.0)　·　[使用说明](先看这里-星屿.txt)　·　[训练与验证](research/星屿预判训练与验证.md)

在专注做事时，察觉到一点预感，往往来不及打开笔记。轻记把标记放在一个可以置顶的小窗里。等有空了，再从时间线回看动作和声音，告诉它哪些提醒真的帮上了忙。

Windows 桌面版可离线记录、回看和训练。摄像头和麦克风在启动时保持关闭，不需要注册或填写 API Key。

> **关闭主窗口默认会收至系统托盘。** 已开启的录像、识别和已授权的自动复核可能继续。离开前请停止并等候保存。需要关窗即退出时，在「设置 → 窗口与后台」选「保存并退出」，点击「应用设置」。

## 第一次使用

1. 下载上面的 ZIP，解压后运行 `轻记-星屿.exe`。如果之前的版本还在运行，请先保存录像，再从托盘彻底退出。各版共用同一 Windows 账户的本机存档。
2. 选「全程录像」，需要回听原声时勾选声音，点「开始录像与识别」。只想手动记一次也可以跳过录像。
3. 点「伴随小窗」。有苗头时点「有预感」，在类似活动下、确实没有预感时偶尔点「此刻平稳」。事后定位可点「刚才抽动了」。点「展开」查看纸条，关闭小窗会回到主窗口。
4. 提醒出现后可以先调整，方便时点「及时帮我调整了」。点「更多反馈」能说明提醒前的感受，也可以稍后到「个人训练 → 提醒与预感」补记或改判。
5. 停止并等待保存完成。回放时，把鼠标移到时间线标记上展开详情。结合前后画面与声音核对动作和起点，不确定的可以先留着。

## v0.2.0 有哪些变化

| 功能 | 用法 |
| --- | --- |
| 紧凑小窗 | 常用标记、计时和停止录像直接可见。测试环境中常驻外框从 391 × 436 缩至约 304 × 221 个 CSS 像素。活动和详细反馈按需展开，实际大小受系统缩放影响。 |
| 窗口与后台 | 关闭方式在当前 Windows 账户下保存。首页「收至托盘」「彻底退出」只执行一次，保留默认选择。后台模式不会启用开机自启。 |
| 线上 AI | 画面、声音、寄语和插画共用一个设置入口。可共用地址与密钥，也可以给不同用途设置独立服务。 |
| 进化曲线 | 移动鼠标查看原始数值，点击或用键盘选点。曲线在缺测、回退或版本变化处断开。训练损失与独立验证分开展示。 |
| 个人提醒 | 分开查看提醒是否及时有用、按键前能否找到变化，以及可见动作何时出现。主窗和小窗的同一条反馈只记一次。 |

单击任务栏通知区域里的星汐图标，或再次打开轻记即可恢复主窗。右键图标可选「停止识别并保存」或「彻底退出」。如果页面提示托盘不可用，请先手动停止并等待保存，再关闭窗口。

### 怎么判断提醒有没有用

你确认提醒及时、帮助自己做了调整，就可以记一次有效。后来即使没有发生动作，也会保留这次反馈。未回答或说不清的提醒暂不计分。仅凭后续没有动作，无法确定当时若没有提醒会发生什么。

本机个人模型使用同一套流式声画特征，分别学习预感、动作起点和已发生的动作。新候选默认不提醒，需要主动选择试用。验证使用更晚场次的独立人工标记。查看[具体计分、训练窗口和跨场复测方法](research/星屿预判训练与验证.md)。

本项目用于个人记录和复查。提示可能误报或漏报，不能用于诊断、评估疗效或替代专业 CBIT 治疗。训练损失下降不能证明提醒更有效。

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

## 从源码运行

在装有 Microsoft Edge 和 Python 3.12 的 Windows 电脑上，从项目根目录打开 PowerShell。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy==2.5.3
.\.venv\Scripts\python.exe -X utf8 assistant_local.py --self-test
.\.venv\Scripts\python.exe -X utf8 assistant_local.py
```

### 构建和验证

构建脚本使用系统 Python 生成图标，在 `tmp/buildenv` 创建独立的打包环境。生成的程序和便携包在 `output` 下。发布包附有使用说明、第三方声明和旧版校准图解，界面以星屿版为准。

```powershell
py -3.12 -m pip install pillow playwright
pwsh.exe -NoProfile -File .\tools\build.ps1 -Isle
py -3.12 -X utf8 tools/release_isle.py
& '.\tmp\buildenv\Scripts\python.exe' -B -X utf8 tests/isle_release_test.py
```

下列检查需另装 Node.js、FFmpeg 和 ffprobe，并加入 PATH。原生窗口测试使用隔离桌面、临时档案和模拟设备。隔离桌面没有 Explorer，图标注册单独由 `shell_icon_test.py` 测试。请串行运行录制测试。

```powershell
py -3.12 -m pip install numpy==2.5.3 scipy pillow playwright pywin32
py -3.12 -m playwright install chromium
node --test (Get-ChildItem tests -Filter '*.test.mjs').FullName
py -3.12 -B -X utf8 tests/window_settings_test.py
py -3.12 -B -X utf8 tests/window_settings_ui_test.py
py -3.12 -B -X utf8 tests/compact_pip_test.py --native
py -3.12 -B -X utf8 tests/window_test.py --tray --recording
py -3.12 -B -X utf8 tests/window_test.py --tray --recording --close-exit
py -3.12 -B -X utf8 tests/shell_icon_test.py
```

[第三方组件与许可](第三方说明-星屿版.txt)　·　[内置短句与来源](app/public-notices.txt)

如果轻记帮到了你，欢迎点一颗 Star。反馈问题时，请尽量用模拟数据说明复现步骤。
