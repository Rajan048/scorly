$root = 'D:\ai_evaluation-main'
$mdFiles = Get-ChildItem -Path $root -Recurse -Filter *.md -File | Where-Object { $_.FullName -notmatch '\\venv\\' -and $_.FullName -notmatch '\\node_modules\\' }
$broken = @()
foreach ($file in $mdFiles) {
    $lines = Get-Content $file.FullName
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        $matches = [regex]::Matches($line, '\[.*?\]\((.*?)\)')
        foreach ($m in $matches) {
            $link = $m.Groups[1].Value
            if ($link -match '^\s*https?://') { continue }
            $path = $link.Split('#')[0]
            $target = Join-Path $file.DirectoryName $path
            if (-not (Test-Path $target)) {
                $broken += [pscustomobject]@{File=$file.FullName;Line=$i+1;Link=$link}
            }
        }
    }
}
if ($broken.Count -eq 0) {
    Write-Host "No broken links found."
} else {
    $broken | Format-Table -AutoSize
}
