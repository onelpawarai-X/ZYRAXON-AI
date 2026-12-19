<# SPDX-License-Identifier: LicenseRef-ZYRAXON-ZSL-X
   Copyright (c) 2026 onelpawarai. All rights reserved. #>

param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]] $Path
)

$ErrorActionPreference = "Stop"

if (-not $Path -or $Path.Count -eq 0) {
  throw "At least one path is required"
}

$files = @($Path | ForEach-Object { Resolve-Path $_ -ErrorAction SilentlyContinue } | Select-Object -ExpandProperty Path -Unique)
if (-not $files -or $files.Count -eq 0) {
  throw "No files matched the requested paths"
}

function Assert-Signed {
  foreach ($file in $files) {
    $sig = Get-AuthenticodeSignature $file
    if ($sig.Status -ne "Valid") {
      throw "Invalid signature for ${file}: $($sig.Status)"
    }
    Write-Host "Signed: $file"
    Write-Host "  Publisher: $($sig.SignerCertificate.Subject)"
  }
}

function Require-Signing {
  if ($env:ZYRAXON_REQUIRE_SIGNING -eq "1") {
    throw "Windows code signing is required, but no certificate is configured. Add WINDOWS_CERTIFICATE + WINDOWS_CERTIFICATE_PASSWORD, or the Azure Trusted Signing secrets."
  }
}

# A PFX certificate works locally and on CI. The installer and the app
# executable are both signed, so Windows shows the publisher instead of
# "Unknown Publisher".
if ($env:WINDOWS_CERTIFICATE) {
  $pfx = Join-Path ([IO.Path]::GetTempPath()) ("zyraxon-codesign-" + [guid]::NewGuid().ToString("N") + ".pfx")
  [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE))
  try {
    $signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
      Sort-Object FullName -Descending | Select-Object -First 1
    if (-not $signtool) {
      $signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue
    }
    if (-not $signtool) {
      throw "signtool.exe was not found. Install the Windows SDK."
    }
    $exe = if ($signtool.Source) { $signtool.Source } else { $signtool.FullName }
    & $exe sign /fd SHA256 /td SHA256 /tr http://timestamp.digicert.com /f $pfx /p $env:WINDOWS_CERTIFICATE_PASSWORD $files
    if ($LASTEXITCODE -ne 0) {
      throw "signtool failed with exit code $LASTEXITCODE"
    }
  }
  finally {
    Remove-Item $pfx -Force -ErrorAction SilentlyContinue
  }
  if ($env:ZYRAXON_ALLOW_SELF_SIGNED -ne "1") {
    Assert-Signed
  }
  exit 0
}

if ($env:GITHUB_ACTIONS -ne "true") {
  Write-Host "Skipping Windows signing: set WINDOWS_CERTIFICATE to sign locally, or run in CI with Azure Trusted Signing."
  Require-Signing
  exit 0
}

$vars = @{
  endpoint = $env:AZURE_TRUSTED_SIGNING_ENDPOINT
  account = $env:AZURE_TRUSTED_SIGNING_ACCOUNT_NAME
  profile = $env:AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE
}

if ($vars.Values | Where-Object { -not $_ }) {
  Write-Host "Skipping Windows signing because Azure Trusted Signing is not configured."
  Require-Signing
  exit 0
}

$moduleVersion = "0.5.8"
$module = Get-Module -ListAvailable -Name TrustedSigning | Where-Object { $_.Version -eq [version] $moduleVersion }

if (-not $module) {
  try {
    Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Force -Scope CurrentUser | Out-Null
  }
  catch {
    Write-Host "NuGet package provider install skipped: $($_.Exception.Message)"
  }

  Install-Module -Name TrustedSigning -RequiredVersion $moduleVersion -Force -Repository PSGallery -Scope CurrentUser
}

Import-Module TrustedSigning -RequiredVersion $moduleVersion -Force

$params = @{
  Endpoint                         = $vars.endpoint
  CodeSigningAccountName           = $vars.account
  CertificateProfileName           = $vars.profile
  Files                            = ($files -join ",")
  FileDigest                       = "SHA256"
  TimestampDigest                  = "SHA256"
  TimestampRfc3161                 = "http://timestamp.acs.microsoft.com"
  ExcludeEnvironmentCredential     = $true
  ExcludeWorkloadIdentityCredential = $true
  ExcludeManagedIdentityCredential = $true
  ExcludeSharedTokenCacheCredential = $true
  ExcludeVisualStudioCredential    = $true
  ExcludeVisualStudioCodeCredential = $true
  ExcludeAzureCliCredential        = $false
  ExcludeAzurePowerShellCredential = $true
  ExcludeAzureDeveloperCliCredential = $true
  ExcludeInteractiveBrowserCredential = $true
}

Invoke-TrustedSigning @params
Assert-Signed
