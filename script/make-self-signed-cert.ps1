<# SPDX-License-Identifier: LicenseRef-ZYRAXON-ZSL-X
   Copyright (c) 2026 onelpawarai. All rights reserved.

   Creates a local code-signing certificate for testing the Windows installer.
   It is NOT a substitute for a public CA or Azure Trusted Signing: other
   machines will still show "Unknown Publisher" unless they trust this
   certificate. #>

param(
  [string] $Subject = "CN=ZYRAXON",
  [string] $OutDir = "$PSScriptRoot\..\packages\desktop\dist",
  [switch] $Trust
)

$ErrorActionPreference = "Stop"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$password = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char] $_ })
$secure = ConvertTo-SecureString $password -AsPlainText -Force
$cert = New-SelfSignedCertificate `
  -Type CodeSigningCert `
  -Subject $Subject `
  -KeyUsage DigitalSignature `
  -FriendlyName "ZYRAXON Code Signing" `
  -CertStoreLocation "Cert:\CurrentUser\My" `
  -NotAfter (Get-Date).AddYears(5)

$pfx = Join-Path $OutDir "zyraxon-codesign.pfx"
$cer = Join-Path $OutDir "zyraxon-codesign.cer"
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $secure | Out-Null
Export-Certificate -Cert $cert -FilePath $cer | Out-Null
Set-Content -Path (Join-Path $OutDir "zyraxon-codesign-password.txt") -Value $password
Set-Content -Path (Join-Path $OutDir "zyraxon-codesign.pfx.base64") -Value ([Convert]::ToBase64String([IO.File]::ReadAllBytes($pfx)))

if ($Trust) {
  Import-Certificate -FilePath $cer -CertStoreLocation "Cert:\CurrentUser\Root" | Out-Null
  Import-Certificate -FilePath $cer -CertStoreLocation "Cert:\CurrentUser\TrustedPublisher" | Out-Null
  Write-Host "Certificate trusted for the current user."
}

Write-Host "PFX:      $pfx"
Write-Host "Password: $password"
Write-Host "Base64:   $(Join-Path $OutDir 'zyraxon-codesign.pfx.base64')"
Write-Host ""
Write-Host "Set WINDOWS_CERTIFICATE to the base64 file and WINDOWS_CERTIFICATE_PASSWORD to the password."
if (-not $Trust) {
  Write-Host "Run again with -Trust to trust it on THIS machine only."
}
