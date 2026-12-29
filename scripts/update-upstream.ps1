[CmdletBinding()]
param(
  [string]$UpstreamUrl = 'https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git',
  [string]$UpstreamBranch = 'master',
  [string]$TargetBranch = 'feature/joox-apple'
)

$ErrorActionPreference = 'Stop'

function Invoke-Git {
  param([Parameter(Mandatory)][string[]]$Arguments)
  & git @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "git $($Arguments -join ' ') 执行失败，退出码：$LASTEXITCODE"
  }
}

$repoRoot = (& git rev-parse --show-toplevel).Trim()
if ($LASTEXITCODE -ne 0 -or -not $repoRoot) {
  throw '请在 Git 仓库内运行此脚本。'
}
Set-Location $repoRoot

$currentBranch = (& git branch --show-current).Trim()
if ($LASTEXITCODE -ne 0) { throw '读取当前分支失败。' }
if ($currentBranch -ne $TargetBranch) {
  throw "当前分支是 '$currentBranch'，请切换到 '$TargetBranch' 后再运行。"
}

$status = & git status --porcelain
if ($LASTEXITCODE -ne 0) { throw '读取工作区状态失败。' }
if ($status) {
  throw '工作区有未提交或未跟踪文件。请先提交或妥善保存后再更新，避免合并影响这些文件。'
}

$remoteUrl = & git remote get-url upstream 2>$null
if ($LASTEXITCODE -eq 0) {
  if ($remoteUrl.TrimEnd('/') -ne $UpstreamUrl.TrimEnd('/')) {
    throw "upstream 已存在但地址不是预期地址：$remoteUrl"
  }
} else {
  Invoke-Git -Arguments @('remote', 'add', 'upstream', $UpstreamUrl)
}

Write-Host "抓取上游 $UpstreamUrl ($UpstreamBranch)..."
Invoke-Git -Arguments @('fetch', 'upstream', $UpstreamBranch)

$upstreamRef = "upstream/$UpstreamBranch"
$commits = & git rev-list --count "HEAD..$upstreamRef"
if ($LASTEXITCODE -ne 0) { throw "上游分支 '$upstreamRef' 不存在。" }
if ([int]$commits -eq 0) {
  Write-Host '当前分支已包含上游最新提交，无需合并。'
  exit 0
}

Write-Host "待合并的上游提交：$commits"
Invoke-Git -Arguments @('log', '--oneline', '--decorate', "HEAD..$upstreamRef")
$answer = Read-Host "确认将 $upstreamRef 合并到 $TargetBranch？输入 y 继续"
if ($answer -notin @('y', 'Y', 'yes', 'YES')) {
  Write-Host '已取消合并；上游已抓取到本地。'
  exit 0
}

Invoke-Git -Arguments @('merge', '--no-edit', $upstreamRef)
Write-Host "合并完成。当前分支：$TargetBranch。脚本不会自动推送。"
