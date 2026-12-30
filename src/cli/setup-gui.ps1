#requires -Version 5.1
# Graphical picker used by `dsh-todo-setup --gui` (Windows PowerShell 5.1, STA).
# Prints exactly one JSON line: {cancelled:true} | {vault,note,create} | {file,init}.
param(
  [string]$InitialVault = '',
  [string]$SimulateVault = '',
  [string]$SimulateFile = '',
  [switch]$SimulateCreate
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

# Test hook: feed a canned choice as JSON without opening dialogs (used by tests).
if ($env:DSH_TODO_SETUP_GUI_SIMULATE) {
  Write-Output $env:DSH_TODO_SETUP_GUI_SIMULATE
  exit 0
}

function Get-VaultRoot([string]$Value) {
  $full = [System.IO.Path]::GetFullPath($Value)
  $root = [System.IO.Path]::GetPathRoot($full)
  if ($full.Length -le $root.Length) { return $root }
  return $full.TrimEnd('\', '/')
}

function Get-PickResult([string]$Vault, [string]$PickedFile) {
  $vaultFull = (Get-VaultRoot $Vault)
  $picked = [System.IO.Path]::GetFullPath($PickedFile)
  $prefix = $vaultFull.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
  if ($picked.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    $rel = $picked.Substring($prefix.Length).Replace('\', '/')
    return @{ vault = $vaultFull; note = $rel; create = $false }
  }
  return @{ file = $picked; init = $false }
}

# Test hook: no UI, same decision logic as the dialogs below.
if ($SimulateVault) {
  if ($SimulateFile) {
    (Get-PickResult $SimulateVault $SimulateFile) | ConvertTo-Json -Compress -Depth 4 | Write-Output
  } elseif ($SimulateCreate) {
    @{ vault = (Get-VaultRoot $SimulateVault); create = $true } | ConvertTo-Json -Compress -Depth 4 | Write-Output
  } else {
    @{ cancelled = $true } | ConvertTo-Json -Compress -Depth 4 | Write-Output
  }
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$result = @{ cancelled = $true }
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Opacity = 0
$owner.Show()

try {
  $folder = New-Object System.Windows.Forms.FolderBrowserDialog
  $folder.Description = '选择 Obsidian 库根目录（包含 .obsidian 文件夹的那个目录）'
  $folder.ShowNewFolderButton = $false
  if ($InitialVault -and (Test-Path -LiteralPath $InitialVault -PathType Container)) { $folder.SelectedPath = $InitialVault }
  $dr = $folder.ShowDialog($owner)
  if ($dr -eq [System.Windows.Forms.DialogResult]::OK -and -not [string]::IsNullOrWhiteSpace($folder.SelectedPath)) {
    $vault = (Get-VaultRoot $folder.SelectedPath)

    $fileDialog = New-Object System.Windows.Forms.OpenFileDialog
    $fileDialog.Title = '选择库里的待办笔记（取消可在库里新建 DSH待办.md）'
    $fileDialog.Filter = 'Markdown 笔记 (*.md)|*.md'
    $fileDialog.CheckFileExists = $true
    $fileDialog.Multiselect = $false
    $fileDialog.InitialDirectory = $vault
    $fileDialog.RestoreDirectory = $true
    $fr = $fileDialog.ShowDialog($owner)
    if ($fr -eq [System.Windows.Forms.DialogResult]::OK -and -not [string]::IsNullOrWhiteSpace($fileDialog.FileName)) {
      $result = Get-PickResult $vault $fileDialog.FileName
    } else {
      $answer = [System.Windows.Forms.MessageBox]::Show(
        $owner,
        ("没有选择已有笔记。`n`n要在库里新建默认待办笔记 DSH待办.md 吗？`n（已有同名文件不会覆盖）`n`n库：{0}" -f $vault),
        '绑定 Obsidian 待办笔记',
        [System.Windows.Forms.MessageBoxButtons]::YesNoCancel,
        [System.Windows.Forms.MessageBoxIcon]::Question
      )
      if ($answer -eq [System.Windows.Forms.DialogResult]::Yes) {
        $result = @{ vault = $vault; create = $true }
      }
    }
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  try { $owner.Close(); $owner.Dispose() } catch { }
  exit 1
}

try { $owner.Close(); $owner.Dispose() } catch { }
$result | ConvertTo-Json -Compress -Depth 4 | Write-Output
exit 0
