# 在无已读安装记录和快捷方式的 Windows 测试账户中运行。
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw -Encoding UTF8 package.json | ConvertFrom-Json).version
$release = (Resolve-Path "releases\$version").Path
$setup = "$release\YIDU-Setup-$version-win-x64.exe"
$portable = "$release\YIDU-$version-win-x64.zip"
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\com.yidu.canvas'
$links = 'DesktopDirectory','Programs' | ForEach-Object {
    Join-Path ([Environment]::GetFolderPath($_)) '已读.lnk'
}
foreach ($path in @($key) + $links) {
    if (Test-Path -LiteralPath $path) { throw "已存在 $path，取消安装测试" }
}
foreach ($line in Get-Content -LiteralPath "$release\SHA256SUMS.txt") {
    $hash,$name = $line -split '  ',2
    if ((Get-FileHash -LiteralPath "$release\$name").Hash -ne $hash) { throw $name }
}

$target = Join-Path $release ("安装测试 " + [guid]::NewGuid().ToString('N'))
$exe = "$target\YIDU.exe"
$uninstall = "$target\Uninstall.exe"
$extra = "$target\我的笔记.txt"
function Test-YiduRefusal {
    $process = Start-Process -FilePath $setup -ArgumentList "/S /D=$target" -Wait -PassThru -WindowStyle Hidden
    if ($process.ExitCode -eq 0) { throw '安装程序应拒绝写入此目录' }
}
function Invoke-YiduSetup {
    $process = Start-Process -FilePath $setup -ArgumentList "/S /D=$target" -Wait -PassThru -WindowStyle Hidden
    if ($process.ExitCode -ne 0) { throw "安装退出码 $($process.ExitCode)" }
    $record = Get-ItemProperty -LiteralPath $key
    if ($record.InstallLocation -ne $target -or $record.DisplayVersion -ne $version -or
        $record.UninstallString -ne ('"' + $uninstall + '"')) { throw '系统卸载记录错误' }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($link in $links) {
        if ($shell.CreateShortcut($link).TargetPath -ne $exe) { throw "快捷方式错误 $link" }
    }
}

try {
    New-Item -ItemType Directory -Path $target | Out-Null
    Set-Content -LiteralPath $extra -Value 'keep'
    Test-YiduRefusal
    if ((Test-Path -LiteralPath $exe) -or (Get-Content -LiteralPath $extra) -ne 'keep') { throw '未保护非空目录' }
    Remove-Item -LiteralPath $extra
    Invoke-YiduSetup
    Write-Output 'PASS 非空目录保护、安装、快捷方式、系统卸载记录'
    Set-Content -LiteralPath $extra -Value 'keep'
    Set-Content -LiteralPath "$target\version" -Value 'old'
    $lock = [IO.File]::OpenRead($exe)
    try { Test-YiduRefusal } finally { $lock.Dispose() }
    if ((Get-Content -LiteralPath "$target\version") -ne 'old') { throw '文件占用时不应覆盖' }
    Write-Output 'PASS 程序文件占用时拒绝覆盖'
    Invoke-YiduSetup
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($portable)
    try {
        $count = 0
        foreach ($entry in $zip.Entries) {
            if (!$entry.Name) { continue }
            if ($entry.FullName -notmatch '^YIDU/([\w./-]+)$' -or $entry.FullName.Contains('..')) { throw $entry.FullName }
            $file = Join-Path $target $Matches[1]
            $stream = $entry.Open()
            try { $hash = (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
            if ($hash -ne (Get-FileHash -LiteralPath $file).Hash) { throw "内容不一致 $file" }
            $count++
        }
        if (!$count -or $count + 2 -ne (Get-ChildItem -LiteralPath $target -File -Recurse).Count) { throw '文件数量不一致' }
        Write-Output "PASS 覆盖安装，全部 $count 个程序文件与 ZIP 一致"
    } finally { $zip.Dispose() }
    node --experimental-websocket tests/desktop.mjs $exe
    if ($LASTEXITCODE -ne 0) { throw '桌面版测试失败' }
} finally {
    if ((Get-ItemPropertyValue -LiteralPath $key -Name InstallLocation -ErrorAction SilentlyContinue) -eq $target) {
        $process = Start-Process -FilePath $uninstall -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
        if ($process.ExitCode -ne 0) { throw "卸载退出码 $($process.ExitCode)" }
    }
}
foreach ($path in @($key,$exe,$uninstall) + $links) {
    if (Test-Path -LiteralPath $path) { throw "卸载后残留 $path" }
}
if ((Get-Content -LiteralPath $extra) -ne 'keep' -or (Get-ChildItem -LiteralPath $target -Force).Count -ne 1) {
    throw '未正确保留用户文件或清理程序文件'
}
Remove-Item -LiteralPath $extra
[IO.Directory]::Delete($target)
Write-Output 'PASS 卸载移除程序、注册项和快捷方式，保留额外文件'
