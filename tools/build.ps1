param([switch]$AudioReview,[switch]$Combined,[switch]$Presence,[switch]$Examples,[switch]$Art,[switch]$Recording,[switch]$Companion,[switch]$Dual,[switch]$Calibration,[switch]$Evolution,[switch]$Studio,[switch]$Isle,[switch]$Full)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
    $python = Join-Path $root 'tmp\buildenv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $python)) {
        py -3.12 -m venv tmp\buildenv
        if ($LASTEXITCODE) { throw 'Cannot create Python 3.12 environment' }
        & $python -m pip install 'pyinstaller==6.22.3'
        if ($LASTEXITCODE) { throw 'Cannot install the Windows packager' }
    }
    if ($Full) {
        & $python -c "import numpy, PyInstaller; assert (numpy.__version__, PyInstaller.__version__) == ('2.5.3', '6.22.3')" 2>$null
        if ($LASTEXITCODE) {
            & $python -m pip install 'numpy==2.5.3' 'pyinstaller==6.22.3'
            if ($LASTEXITCODE) { throw 'Cannot install the build dependencies' }
        }
        & $python -B -X utf8 -u tools\release_full.py
        if ($LASTEXITCODE) { throw 'Full package failed' }
        & $python -B -X utf8 tests\isle_release_test.py --full
        if ($LASTEXITCODE) { throw 'Full package audit failed' }
        return
    }
    if (-not (Test-Path -LiteralPath 'tools\qingji.ico')) {
        py -3.12 -X utf8 tools\make_icon.py
        if ($LASTEXITCODE) { throw 'Icon rendering failed' }
    }
    $appName = -join @([char]0x8F7B,[char]0x8BB0)
    if ($Isle) { $appName += -join @('-', [char]0x661F,[char]0x5C7F) }
    elseif ($Studio) { $appName += -join @('-', [char]0x5DE5,[char]0x4F5C,[char]0x53F0) }
    elseif ($Evolution) { $appName += -join @('-', [char]0x8FDB,[char]0x5316,[char]0x66F2,[char]0x7EBF) }
    elseif ($Calibration) { $appName += -join @('-', [char]0x8BC6,[char]0x522B,[char]0x6821,[char]0x51C6) }
    elseif ($Dual) { $appName += -join @('-', [char]0x53CC,[char]0x8DEF,[char]0x6807,[char]0x5B9A) }
    elseif ($Companion) { $appName += -join @('-', [char]0x6E56,[char]0x7554,[char]0x966A,[char]0x4F34) }
    elseif ($Recording) { $appName += -join @('-', [char]0x5168,[char]0x7A0B,[char]0x5F55,[char]0x50CF,[char]0x6D4B,[char]0x8BD5) }
    elseif ($Art) { $appName += -join @('-', [char]0x4ECA,[char]0x65E5,[char]0x5947,[char]0x9047) }
    elseif ($Examples) { $appName += -join @('-', [char]0x6E05,[char]0x55D3,[char]0x6837,[char]0x672C) }
    elseif ($Presence) { $appName += -join @('-', [char]0x5728,[char]0x573A,[char]0x68C0,[char]0x6D4B) }
    elseif ($Combined) { $appName += -join @('-', [char]0x7EC4,[char]0x5408,[char]0x8BC6,[char]0x522B) }
    elseif ($AudioReview) { $appName += -join @('-', [char]0x58F0,[char]0x97F3,[char]0x5206,[char]0x6790) }
    $assets = Join-Path $root 'app'
    $icon = Join-Path $root 'tools\qingji.ico'
    if ($Isle) {
        $icon = Join-Path $root 'tools\isle.ico'
        py -3.12 -X utf8 tools\make_isle_icon.py
        if ($LASTEXITCODE) { throw 'Isle icon rendering failed' }
    }
    & $python -c "import importlib.metadata as md; assert md.version('numpy') == '2.5.3'" 2>$null
    if ($LASTEXITCODE) {
        & $python -m pip install 'numpy==2.5.3'
        if ($LASTEXITCODE) { throw 'Cannot install the model runtime' }
    }
    & $python -m PyInstaller --onefile --windowed --noupx --noconfirm --name $appName --icon $icon --add-data "${assets}:app" --add-data "${icon}:tools" --distpath output --workpath tmp\build --specpath tmp assistant_local.py
    if ($LASTEXITCODE) { throw 'Packaging failed' }
    $binary = Join-Path $root "output\$appName.exe"
    $run = Start-Process -FilePath $binary -WindowStyle Hidden -ArgumentList '--self-test' -Wait -PassThru
    if ($run.ExitCode -ne 0) { throw 'Packaged self-test failed' }
    Write-Output 'Packaged self-test passed'
    Get-FileHash -LiteralPath $binary -Algorithm SHA256 | Format-List
} finally {
    Pop-Location
}
