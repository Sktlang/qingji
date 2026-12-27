![Qingji Isle. Xingxi sits on a crescent boat with a starry sky, a quiet lake, and a lit cottage in the distance.](docs/images/cover.png)

<p align="center">
  <a href="README.md">中文</a> · <strong>English</strong>
</p>

<p align="center">
  <strong><a href="https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip">Download Windows x64 Full Bundle (Portable)</a></strong> ·
  <a href="https://github.com/Sktlang/qingji/releases/tag/v0.3.0">v0.3.0 Release &amp; SHA-256</a> ·
  <a href="research/星屿预判训练与验证.md">Training &amp; Evaluation (ZH)</a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/Sktlang/qingji?label=Release&color=087767" alt="Release">
  <img src="https://img.shields.io/badge/Windows%2010%2F11-x64%20Portable-132F46" alt="Windows x64 Portable">
  <img src="https://img.shields.io/badge/100%25-Offline%20%26%20Local-087767" alt="100% Offline and Local">
</p>

# Qingji Isle (轻记 · 星屿)

I have lived with tics since I was 7—blinking, nose wrinkling, neck jerks, finger movements, throat clearing, and vocal tics. Most of the time they hit without warning; by the time I realize what is happening, the tic has already passed.

When I tried to practice CBIT (Comprehensive Behavioral Intervention for Tics) seriously, reality kept getting in the way: specialist appointments were booked out, cross-region insurance paperwork dragged on, and even after seeing a doctor, nobody can sit next to you at your desk all day. Counting tics from memory at night is exhausting and inaccurate, and it still leaves the hardest problem unsolved—catching a tic before it breaks out.

Still, I have always believed life can get better than this.

I built **Qingji Isle** with one clear goal: **use continuous on-device learning to anticipate tics before they happen**. It stays quietly in the corner of your screen without hovering over you or uploading sensitive face/voice footage to anyone's server. First it helps you capture and review the moments that slip by too fast; over time, it learns your personal audio-visual patterns locally so it can nudge you gently in time to adjust.

> **Scope & Disclaimer:** Qingji Isle is a personal self-observation and CBIT practice tool. Cues can produce false positives or misses, and anticipation remains under active personal training and trial evaluation. It is **not** a medical device and cannot diagnose conditions, measure clinical efficacy, or replace professional CBIT therapy.

---

## How It Works

Download the [Windows x64 Full Bundle ZIP](https://github.com/Sktlang/qingji/releases/download/v0.3.0/Qingji-Isle-v0.3.0-Full-Windows-x64.zip) (~245 MiB), extract all files, and launch `轻记-星屿.exe` (keep the sibling `Runtime` folder intact). Chromium, Python/NumPy, the audio-visual models, and local training components are all bundled—no browser setup, Python install, FFmpeg, or GPU needed. *(Note: the app UI is currently in Simplified Chinese.)*

### 1. Quiet Local Recording & Presence Guard

Camera and microphone stay off on launch. Choose full-session recording with whichever channels you want (face, head/shoulders, sound). When you step away from the camera, capture and active timers pause automatically so empty frames are never counted.

While studying or working, you can pop out a compact always-on-top mini window (~`304 × 221` CSS px) to tap quick markers without losing focus. Closing the main window minimizes to the system tray by default so active recording and review continue uninterrupted.

![Main live recording view on an empty profile. Devices start off; recording mode and face/head-shoulder/audio channels are configurable on the right.](docs/images/home.png)

<details>
<summary>Tray & background window settings</summary>

- Switch close behavior between **Run in tray (default)** and **Save and exit** under *Settings → Window & Background*.
- Background mode never enables auto-start on boot.
- Click the tray icon to restore the main window, or right-click to stop and save cleanly.

![Window and background settings showing tray run mode, save-and-exit option, and system tray icon.](docs/images/background.png)

</details>

### 2. Gentle Cues, Feedback on Your Terms

<p align="center">
  <img src="docs/images/companion-hint.png" width="394" alt="Cue notification from Xingxi suggesting a possible change">
  <img src="docs/images/companion-reply.png" width="394" alt="Compact reply buttons to confirm the cue helped or defer logging">
</p>

Choose from four calm animations (Xingxi waving, heron ripple, peeking kitten, soft ring). Audio chimes are muted by default and cues can be paused anytime from the mini window. When a cue appears, focus on adjusting first; if it helped, tap *"Helped me adjust in time"*—even if no tic happens afterward, that help still counts.

![Four calm cue animations from left to right: Xingxi waving, heron ripple, peeking kitten, and soft ring.](docs/images/cue-styles.png)

### 3. 10-Second Timeline Replay & Transparent Progress

After a session finishes, clicking any marker on the timeline jumps back 10 seconds with `0.25×` slow motion, `±0.1s` nudging, and waveform scrub so you can pinpoint exact movement onsets. Your confirmed labels stay local and train your personal model incrementally.

<p align="center">
  <img src="docs/images/evolution.png" width="730" alt="Simulated evolution curve showing miss rate and false-alarm rate across 12 rounds with intentional gaps at missing data and model switches.">
</p>

The green solid line tracks miss rate and the orange dashed line tracks false alarms. The chart above uses 12 simulated rounds and intentionally breaks the line at missing evaluations (round 5) and model switches (round 9) instead of faking smooth trends.

---

## Key Engineering Ideas

Most motion detectors only count events after the fact or stream video to the cloud. Building toward personal tic anticipation surfaces four harder engineering problems:

- **Counterfactual-aware evaluation (a prevented tic is not a false positive):** If a cue arrives early and you adjust so the tic never happens, naive classification scores that cue as a false alarm—penalizing the model whenever it actually works. Qingji Isle decouples three questions: whether the cue helped you subjectively, whether it anticipates user-marked moments, and whether observable pre-onset signals appear before movement starts. It also isolates a conservative ~10-second post-cue protection window so altered post-intervention states do not corrupt training labels.
- **One lightweight local streaming causal network:** Runs on CPU without a GPU or internet connection. Local extractors emit 31 face, head-shoulder, and audio channels every 100 ms into 12 shared causal convolution kernels, producing 17 unified outputs covering short/sustained tics, movement onsets, and early-cue timing.
- **Zero-leakage causal cutoffs & cross-session holdout:** Reaching for a mouse button creates its own motion signature. Features for manual taps are strictly cut off 450 ms before the click (and 50 ms before cue decisions) so the model cannot cheat on button-press motion. Promotion requires held-out validation on strictly later, non-intervened sessions—neither cloud suggestions nor immediate feedback can grade themselves.
- **Privacy-first portable packaging:** Sensitive recordings should never require cloud accounts or complex Python/FFmpeg setups. The ~245 MiB portable bundle embeds ungoogled-chromium, Python/NumPy, and recognition models, verifies runtime SHA-256 manifests at startup, and encrypts recordings, logs, and personal training features under the current Windows account via DPAPI (`%LOCALAPPDATA%\QingJiCBIT`).

## Who This Is For

- People living with tics / Tourette syndrome practicing CBIT at home who want an objective record and a path toward personal pre-tic cues.
- Individuals and families who want audio-visual review tools but refuse to upload intimate footage or voice recordings to cloud servers.
- Students and knowledge workers spending long hours at a PC who need a quiet, low-anxiety companion in the corner of the screen.
- Developers and researchers interested in assistive tech, on-device multimodal streaming models, and evaluation under interventions.

---

## Privacy & Optional Cloud AI

All local archives live in `%LOCALAPPDATA%\QingJiCBIT` encrypted via Windows DPAPI; copying the app folder never copies your personal records. Full recordings remain local until you delete them (manually exported WebM clips are unencrypted and managed by you).

Cloud AI review and postcard features are **100% optional and off by default**. If you choose to configure your own HTTPS endpoint and API key (held in memory for the current session only), uploads require explicit authorization:

| Feature | Trigger | Data Sent |
| --- | --- | --- |
| Two-image connectivity test | Manual confirmation | Two synthetic solid-color test images + test prompt |
| Dual-path calibration | Session authorization in *Training → Dual Calibration* | Two 16-frame contact sheets (32 frames) per candidate, plus 2–3 pre-onset/control sheets when comparing patterns. Never sends raw audio, full videos, journals, or manual text labels. |
| Single-item review | Per-item preview & confirmation | 1–3 selected frames or up to 2 seconds of audio + observation prompt |
| Postcards | Per-item confirmation | Theme prompt for text; 1–3 user-selected photos + style prompt for illustration |

Please never commit personal recordings, faces, voice clips, logs, or API keys to repositories or issues.

## Building & Testing from Source

<details>
<summary>Expand build, source run, and verification commands (Windows x64)</summary>

Requires Python 3.12 and PowerShell 7 on Windows x64. The first full build downloads packaging dependencies and a pinned [ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium-windows/releases/tag/159.0.8154.58-1.1) archive with hash verification:

```powershell
pwsh.exe -NoProfile -File .\tools\build.ps1 -Full
```

Artifacts are written to `output/`. To run directly from source (requires Microsoft Edge and Python 3.12):

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy==2.5.3
.\.venv\Scripts\python.exe -X utf8 assistant_local.py --self-test
.\.venv\Scripts\python.exe -X utf8 assistant_local.py
```

Full verification suite (requires Node.js, FFmpeg, and ffprobe on PATH; run recording tests serially):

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

[Third-Party Notices (ZH)](第三方说明-星屿版.txt) · [Bundled Chromium Notices](tools/chromium-notices.txt) · [Built-in Quotes & Sources](app/public-notices.txt)

If Qingji Isle helps you—or if you want more people who need an offline tic-awareness tool to find it—a Star helps a lot. When opening issues, please reproduce with synthetic data rather than personal footage.
