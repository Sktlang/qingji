# 轻记 · 星屿

一款面向 Windows 的个人动作与声音记录工具。想回看某次眨眼、耸肩或清嗓前后发生了什么时，可以先标记时间，再从时间线回到对应片段。基本记录功能可以离线使用。

[下载 Windows 便携包](https://github.com/Sktlang/qingji/releases/latest) · [星屿使用说明](先看这里-星屿.txt) · [第三方声明](第三方说明-星屿版.txt)

> 本项目是实验性记录工具。自动候选和提前提示可能误报或漏报，不能用于诊断、评估疗效或替代专业 CBIT 治疗。模型曲线反映训练情况，不代表症状变化。

## 第一次使用

1. 在 Releases 页面下载 Windows ZIP 附件，解压后运行「轻记-星屿.exe」。如有旧版在运行，先保存录像并从托盘彻底退出。
2. 摄像头和麦克风默认关闭。先试一次手动计时，再到「本机记录」检查持续时间。没有把握时可以留空。
3. 要回看动作，选择「全程录像」并点击「开始录像与识别」。需要回听原声时，请提前勾选声音。
4. 停止并等待保存完成。在时间线上悬停查看候选详情，结合上下文核对动作与起点。无法确定的片段可以留待复查。
5. 需要个性化时，再进入「个人训练」。可使用本地声画模型，云端复核为可选功能。

**关闭窗口后可能仍在录像。** 启用收至托盘时，右键托盘图标选择「停止识别并保存」或「彻底退出」。离开画面后，其他人入镜也可能触发识别。

## 数据与隐私

| 操作 | 数据去向与注意事项 |
| --- | --- |
| 本机记录 | 默认存档目录为 `%LOCALAPPDATA%\QingJiCBIT`。同一 Windows 账户的版本共用存档。请单独保管导出文件。 |
| 双路标定的云端复核 | 授权覆盖本次已有和新增的可用片段。每段向所选服务发送两张拼图，共 32 帧原画面。比较共性时还可能发送每组 16 帧的动作前照片和对照照片。该流程不发送原声或整场录像。 |
| 清理误报 | 明确复核为正常的纯画面自动候选可移除索引，原片与手动标记仍保留。 |

开启云端前，请确认服务商、费用、数据留存规则及入镜人员同意。可先用色块测试连接。不要将密钥、个人录像、日记、模型存档或含人脸的截图提交到仓库或 Issue。

## 从源码运行

在安装了 Microsoft Edge、Python 3.12 和 Node.js 的 Windows 环境中，从仓库根目录运行以下 PowerShell 命令。Node.js 仅用于前端测试。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy==2.5.3
.\.venv\Scripts\python.exe -X utf8 assistant_local.py --self-test
node --test tests/*.test.mjs
.\.venv\Scripts\python.exe -X utf8 assistant_local.py
```

### 构建星屿版

图标脚本使用系统 Python 3.12 和本机 Edge。构建脚本会在 tmp 下创建独立打包环境，下载依赖，生成单文件程序并执行自检。

```powershell
py -3.12 -m pip install pillow playwright
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\build.ps1 -Isle
```

可执行文件位于 `output\轻记-星屿.exe`。发布包另含使用说明、第三方声明及旧版校准图解，界面以星屿版为准。

## 代码导览

- `assistant_local.py` 启动本机回环服务并管理桌面窗口。
- `app/` 包含界面、音视频采集、时间线、离线模型和运行库。
- `recording_local.py` 管理录像，`learning_local.py` 和 `fusion_local.py` 负责个性化学习与声画融合。
- `dual_local.py` 和 `review_service.py` 处理可选复核服务。
- `tests/` 包含前端自动化测试，`research/选句核对.json` 提供离线选读内容的出处校验数据。

提交问题时请附 Windows 版本、软件版本、复现步骤和预期结果。优先使用模拟数据。自动测试不衡量真实环境识别准确率。
