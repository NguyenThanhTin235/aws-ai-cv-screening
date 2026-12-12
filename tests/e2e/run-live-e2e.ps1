[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ApiBaseUrl,
  [Parameter(Mandatory = $true)][string]$CandidateToken,
  [string]$RecruiterToken,
  [string]$AdminToken,
  [Parameter(Mandatory = $true)][string]$JobId,
  [string]$GoodPdfPath = 'samples/cvs/01-high-match-backend.pdf',
  [string]$ManualReviewPdfPath = 'samples/cvs/06-low-text-manual-review.pdf',
  [ValidateRange(15, 600)][int]$TimeoutSeconds = 90
)

$ErrorActionPreference = 'Stop'
$script:Results = New-Object System.Collections.Generic.List[object]
$baseUrl = $ApiBaseUrl.TrimEnd('/')
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

function Resolve-InputPath {
  param([string]$InputPath)
  if ([System.IO.Path]::IsPathRooted($InputPath)) {
    return (Resolve-Path $InputPath).Path
  }
  return (Resolve-Path (Join-Path $repoRoot $InputPath)).Path
}

function Add-Result {
  param(
    [string]$Name,
    [bool]$Passed,
    [string]$Detail
  )
  $script:Results.Add([pscustomobject]@{
    Check  = $Name
    Result = if ($Passed) { 'PASS' } else { 'FAIL' }
    Detail = $Detail
  })
}

function Invoke-ApiRequest {
  param(
    [Parameter(Mandatory = $true)][string]$Method,
    [Parameter(Mandatory = $true)][string]$Path,
    [string]$Token,
    [string]$JsonBody
  )

  $headers = @{}
  if ($Token) {
    $headers['Authorization'] = "Bearer $Token"
  }
  $request = @{
    Uri             = "$baseUrl$Path"
    Method          = $Method
    Headers         = $headers
    UseBasicParsing = $true
    TimeoutSec      = 30
  }
  if ($null -ne $JsonBody) {
    $request['Body'] = $JsonBody
    $request['ContentType'] = 'application/json'
  }

  try {
    $response = Invoke-WebRequest @request
    $body = $null
    if ($response.Content) {
      try { $body = $response.Content | ConvertFrom-Json } catch { $body = $response.Content }
    }
    return [pscustomobject]@{ StatusCode = [int]$response.StatusCode; Body = $body }
  }
  catch {
    $statusCode = 0
    $body = $null
    $response = $_.Exception.Response
    if ($response) {
      try { $statusCode = [int]$response.StatusCode } catch { $statusCode = 0 }
      try {
        $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
        $rawBody = $reader.ReadToEnd()
        $reader.Dispose()
        if ($rawBody) {
          try { $body = $rawBody | ConvertFrom-Json } catch { $body = $rawBody }
        }
      }
      catch {
        $body = $_.Exception.Message
      }
    }
    return [pscustomobject]@{ StatusCode = $statusCode; Body = $body; Error = $_.Exception.Message }
  }
}

function Get-ResponseData {
  param($ResponseBody)
  if ($ResponseBody -is [string]) {
    try { $ResponseBody = $ResponseBody | ConvertFrom-Json } catch { return $ResponseBody }
  }
  if ($null -ne $ResponseBody -and $null -ne $ResponseBody.PSObject.Properties['data']) {
    return $ResponseBody.data
  }
  return $ResponseBody
}

function Test-PdfHeader {
  param([string]$Path)
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $buffer = New-Object byte[] 5
    $read = $stream.Read($buffer, 0, $buffer.Length)
    return ($read -eq 5 -and [System.Text.Encoding]::ASCII.GetString($buffer) -eq '%PDF-')
  }
  finally {
    $stream.Dispose()
  }
}

function Test-ExpectedStatus {
  param(
    [string]$Name,
    $Response,
    [int]$ExpectedStatus,
    [string]$Detail
  )
  $passed = $Response.StatusCode -eq $ExpectedStatus
  $responseDetail = if ($Response.StatusCode -eq 0 -and $Response.Error) { $Response.Error } else { $Detail }
  Add-Result -Name $Name -Passed $passed -Detail ("HTTP {0}; expected {1}. {2}" -f $Response.StatusCode, $ExpectedStatus, $responseDetail)
  return $passed
}

$goodPdf = $null
$manualReviewPdf = $null
try {
  $goodPdf = Resolve-InputPath $GoodPdfPath
  $manualReviewPdf = Resolve-InputPath $ManualReviewPdfPath
  $fixturesValid = (Test-PdfHeader $goodPdf) -and (Test-PdfHeader $manualReviewPdf)
  Add-Result -Name 'PDF fixtures' -Passed $fixturesValid -Detail ("Good={0}; ManualReview={1}" -f $goodPdf, $manualReviewPdf)
}
catch {
  Add-Result -Name 'PDF fixtures' -Passed $false -Detail $_.Exception.Message
}

$health = Invoke-ApiRequest -Method 'GET' -Path '/api/v1/health' -Token $CandidateToken
$healthData = Get-ResponseData $health.Body
$healthOk = Test-ExpectedStatus -Name 'Health endpoint' -Response $health -ExpectedStatus 200 -Detail 'Expected API health response.'
if ($healthOk -and $healthData.status -ne 'UP') {
  Add-Result -Name 'Health status' -Passed $false -Detail ("Expected UP, received '{0}'." -f $healthData.status)
}
elseif ($healthOk) {
  Add-Result -Name 'Health status' -Passed $true -Detail 'Service reports UP.'
}

$unauthorized = Invoke-ApiRequest -Method 'GET' -Path '/api/v1/users/me'
$null = Test-ExpectedStatus -Name 'Unauthenticated profile access' -Response $unauthorized -ExpectedStatus 401 -Detail 'Missing JWT must be rejected.'

$invalidType = Invoke-ApiRequest -Method 'POST' -Path '/api/v1/applications/upload-url' -Token $CandidateToken -JsonBody (@{
  jobId = $JobId; fileName = 'resume.docx'; fileType = 'DOCX'; fileSize = 1024
} | ConvertTo-Json -Compress)
$null = Test-ExpectedStatus -Name 'Reject non-PDF upload' -Response $invalidType -ExpectedStatus 400 -Detail 'Expected BAD_REQUEST for DOCX.'

$oversized = Invoke-ApiRequest -Method 'POST' -Path '/api/v1/applications/upload-url' -Token $CandidateToken -JsonBody (@{
  jobId = $JobId; fileName = 'large.pdf'; fileType = 'PDF'; fileSize = 6291456
} | ConvertTo-Json -Compress)
$null = Test-ExpectedStatus -Name 'Reject upload over 5 MB' -Response $oversized -ExpectedStatus 400 -Detail 'Expected BAD_REQUEST for a 6 MB file.'

$applicationId = $null
$uploadUrl = $null
$s3Key = $null
$documentId = $null
$validUploadUrl = Invoke-ApiRequest -Method 'POST' -Path '/api/v1/applications/upload-url' -Token $CandidateToken -JsonBody (@{
  jobId = $JobId
  fileName = [System.IO.Path]::GetFileName($goodPdf)
  fileType = 'PDF'
  fileSize = (Get-Item $goodPdf).Length
} | ConvertTo-Json -Compress)
if (Test-ExpectedStatus -Name 'Create valid upload URL' -Response $validUploadUrl -ExpectedStatus 200 -Detail 'Expected presigned URL and server-generated S3 key.') {
  $uploadData = Get-ResponseData $validUploadUrl.Body
  $uploadUrl = $uploadData.uploadUrl
  $s3Key = $uploadData.s3Key
  $documentId = $uploadData.documentId
  if (-not $uploadUrl -or -not $s3Key -or -not $documentId -or -not $s3Key.StartsWith('quarantine/')) {
    Add-Result -Name 'Upload URL payload' -Passed $false -Detail 'Response omitted uploadUrl, documentId, or a quarantine s3Key.'
  }
  else {
    Add-Result -Name 'Upload URL payload' -Passed $true -Detail 'Returned server-generated quarantine key and document ID.'
    try {
      $putResponse = Invoke-WebRequest -Method 'Put' -Uri $uploadUrl -InFile $goodPdf -ContentType 'application/pdf' -UseBasicParsing -TimeoutSec 60
      $putOk = [int]$putResponse.StatusCode -ge 200 -and [int]$putResponse.StatusCode -lt 300
      Add-Result -Name 'Upload PDF to S3 Quarantine' -Passed $putOk -Detail ("S3 returned HTTP {0}." -f [int]$putResponse.StatusCode)
      if ($putOk) {
        $fileName = [System.IO.Path]::GetFileName($goodPdf)
        $submitBody = @{
          jobId             = $JobId
          documentId        = $documentId
          s3Key              = $s3Key
          consentAi         = $true
          consentTalentPool = $true
          cvName            = $fileName
        } | ConvertTo-Json -Compress
        $submit = Invoke-ApiRequest -Method 'POST' -Path '/api/v1/applications' -Token $CandidateToken -JsonBody $submitBody
        if (Test-ExpectedStatus -Name 'Submit application' -Response $submit -ExpectedStatus 201 -Detail 'Expected application creation.' ) {
          $applicationId = (Get-ResponseData $submit.Body).applicationId
          if (-not $applicationId) {
            Add-Result -Name 'Application ID response' -Passed $false -Detail 'Application response did not contain applicationId.'
          }
          else {
            Add-Result -Name 'Application ID response' -Passed $true -Detail $applicationId
            $duplicate = Invoke-ApiRequest -Method 'POST' -Path '/api/v1/applications' -Token $CandidateToken -JsonBody $submitBody
            $null = Test-ExpectedStatus -Name 'Reject duplicate application' -Response $duplicate -ExpectedStatus 409 -Detail 'Expected active application lock to return CONFLICT.'

            $timer = [System.Diagnostics.Stopwatch]::StartNew()
            $terminalStatus = $null
            while ($timer.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
              Start-Sleep -Seconds 3
              $report = Invoke-ApiRequest -Method 'GET' -Path "/api/v1/applications/$applicationId/ai-report" -Token $CandidateToken
              if ($report.StatusCode -ne 200) { continue }
              $reportData = Get-ResponseData $report.Body
              $terminalStatus = [string]$reportData.aiStatus
              if ($terminalStatus -eq 'COMPLETED' -or $terminalStatus -eq 'NEEDS_MANUAL_REVIEW' -or $terminalStatus -eq 'FAILED') { break }
            }
            $timer.Stop()
            $pipelinePassed = $terminalStatus -eq 'COMPLETED' -or $terminalStatus -eq 'NEEDS_MANUAL_REVIEW'
            Add-Result -Name 'AI pipeline completion' -Passed $pipelinePassed -Detail ("aiStatus={0}; elapsed={1:N1}s" -f $terminalStatus, $timer.Elapsed.TotalSeconds)
          }
        }
      }
    }
    catch {
      Add-Result -Name 'Upload and submit workflow' -Passed $false -Detail $_.Exception.Message
    }
  }
}

if ($RecruiterToken -and $applicationId) {
  $jobApplications = Invoke-ApiRequest -Method 'GET' -Path "/api/v1/jobs/$JobId/applications" -Token $RecruiterToken
  if (Test-ExpectedStatus -Name 'Recruiter application list' -Response $jobApplications -ExpectedStatus 200 -Detail 'Recruiter must have access to the job company.') {
    $cvUrl = Invoke-ApiRequest -Method 'POST' -Path "/api/v1/applications/$applicationId/cv-access-url" -Token $RecruiterToken -JsonBody '{}' 
    $null = Test-ExpectedStatus -Name 'Recruiter CV access URL' -Response $cvUrl -ExpectedStatus 200 -Detail 'Expected authorized recruiter access and access audit.'
  }
}

if ($AdminToken) {
  $overview = Invoke-ApiRequest -Method 'GET' -Path '/api/v1/admin/overview' -Token $AdminToken
  if (Test-ExpectedStatus -Name 'Admin overview' -Response $overview -ExpectedStatus 200 -Detail 'Expected admin dashboard data.') {
    $overviewData = Get-ResponseData $overview.Body
    if ($overviewData.alarms) {
      Write-Output 'CloudWatch alarm summary:'
      $overviewData.alarms | ConvertTo-Json -Depth 8
    }
  }
}

Write-Output ''
Write-Output 'Live AWS E2E results'
$script:Results | Format-Table -AutoSize
$failures = @($script:Results | Where-Object { $_.Result -eq 'FAIL' }).Count
Write-Output ("Passed: {0}; Failed: {1}" -f (@($script:Results | Where-Object { $_.Result -eq 'PASS' }).Count), $failures)
if ($failures -gt 0) {
  exit 1
}
