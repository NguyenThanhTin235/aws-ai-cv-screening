param(
  [Parameter(Mandatory = $true)][string]$ApiBaseUrl,
  [Parameter(Mandatory = $true)][string]$IdToken,
  [Parameter(Mandatory = $true)][string]$JobId,
  [string]$PdfPath = "samples/cvs/01-high-match-backend.pdf",
  [bool]$ConsentTalentPool = $true
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $PdfPath)) {
  throw "Khong tim thay file CV mau: $PdfPath"
}

$fileInfo = Get-Item $PdfPath
$headers = @{
  "Authorization" = "Bearer $IdToken"
  "Content-Type"  = "application/json"
}

Write-Host "[1/4] Xin Presigned PUT URL cho $($fileInfo.Name) ($($fileInfo.Length) bytes)..."
$uploadBody = @{
  jobId    = $JobId
  fileName = $fileInfo.Name
  fileType = "PDF"
  fileSize = $fileInfo.Length
} | ConvertTo-Json

$uploadRes = Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/applications/upload-url" -Headers $headers -Body $uploadBody
$presignedUrl = $uploadRes.data.uploadUrl
$s3Key = $uploadRes.data.s3Key
$documentId = $uploadRes.data.documentId

Write-Host "[2/4] Upload PDF len S3 Quarantine ($s3Key)..."
Invoke-WebRequest -Method Put -Uri $presignedUrl -InFile $PdfPath -ContentType "application/pdf" -UseBasicParsing | Out-Null

Write-Host "[3/4] Nop don ung tuyen..."
$submitBody = @{
  jobId             = $JobId
  documentId        = $documentId
  s3Key             = $s3Key
  consentAi         = $true
  consentTalentPool = $ConsentTalentPool
  cvName            = $fileInfo.Name
} | ConvertTo-Json

$submitRes = Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/v1/applications" -Headers $headers -Body $submitBody
$appId = $submitRes.data.applicationId
Write-Host "Da tao applicationId = $appId. Bat dau theo doi tien trinh AI..."

$sw = [System.Diagnostics.Stopwatch]::StartNew()
while ($sw.Elapsed.TotalSeconds -lt 120) {
  Start-Sleep -Seconds 3
  $reportRes = Invoke-RestMethod -Method Get -Uri "$ApiBaseUrl/api/v1/applications/$appId/ai-report" -Headers $headers
  $status = $reportRes.data.aiStatus
  Write-Host ("[{0:N1}s] aiStatus = {1}" -f $sw.Elapsed.TotalSeconds, $status)

  if ($status -eq "COMPLETED" -or $status -eq "NEEDS_MANUAL_REVIEW" -or $status -eq "FAILED") {
    Write-Host "Hoan tat trong $([Math]::Round($sw.Elapsed.TotalSeconds, 1))s! aiScore = $($reportRes.data.aiScore), matchLevel = $($reportRes.data.matchLevel)"
    exit 0
  }
}

throw "Timeout sau 120s cho applicationId $appId"
