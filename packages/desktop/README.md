# ZYRAXON Desktop

The ZYRAXON Desktop app, built with Electron.

## Development

```bash
bun install
bun dev
```

## Build

Run the `build` script to build the app's JS assets, then `package` to
bundle the assets as an application. The resulting app will be in `dist/`.

```bash
bun run build && bun run package
```

## Windows code signing and the publisher name

Windows shows **Unknown Publisher** when the installer or the app executable is
not signed with a trusted Authenticode certificate. The publisher shown by the
UAC prompt, SmartScreen and the file's Properties page is the subject of that
certificate, not a text field in `package.json`.

The build is wired for both supported signing paths:

| Secret | What it is |
| --- | --- |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | Azure service principal used through GitHub OIDC |
| `AZURE_TRUSTED_SIGNING_ENDPOINT` | Azure Trusted Signing endpoint |
| `AZURE_TRUSTED_SIGNING_ACCOUNT_NAME` | Trusted Signing account |
| `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE` | Trusted Signing certificate profile |
| `WINDOWS_CERTIFICATE` | Base64-encoded PFX code-signing certificate (fallback) |
| `WINDOWS_CERTIFICATE_PASSWORD` | PFX password |

The certificate subject must match `win.publisherName` in
`electron-builder.config.ts` (`ZYRAXON` by default). `script/sign-windows.ps1`
signs every file electron-builder hands it, timestamps the signature, and then
verifies it. The Windows release job also verifies every produced `.exe` and
fails when `ZYRAXON_REQUIRE_SIGNING=1` is set and a signature is missing, so an
unsigned release cannot ship as "Unknown Publisher".

The installer also carries the metadata Windows displays in Apps & features and
the file's Details tab: publisher, company, product name, version, description,
copyright, trademark, support/homepage, license and icon.

Local test:

```powershell
$env:WINDOWS_CERTIFICATE = [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\codesign.pfx"))
$env:WINDOWS_CERTIFICATE_PASSWORD = "…"
bun run package:win
Get-AuthenticodeSignature .\dist\ZYRAXON-win-x64-installer.exe
```

A self-signed certificate is useful for a local test after it is trusted in
`Cert:\CurrentUser\Root` and `Cert:\CurrentUser\TrustedPublisher`; it will still
be unknown on other machines. Public releases need a public CA certificate or
Azure Trusted Signing.

### Without Azure (local self-signed test)

```powershell
pwsh -File script/make-self-signed-cert.ps1 -Trust
$env:WINDOWS_CERTIFICATE = Get-Content .\packages\desktop\dist\zyraxon-codesign.pfx.base64 -Raw
$env:WINDOWS_CERTIFICATE_PASSWORD = Get-Content .\packages\desktop\dist\zyraxon-codesign-password.txt -Raw
$env:ZYRAXON_ALLOW_SELF_SIGNED = "1"
bun run package:win
```

The installer's Details tab and welcome page now show **Publisher: ZYRAXON**,
the company, copyright, product name and version. On the machine where the
certificate was trusted, the UAC prompt shows ZYRAXON too. Other machines will
still show Unknown Publisher until a public certificate is used. The release
workflow warns about unsigned artifacts instead of failing; set
`ZYRAXON_REQUIRE_SIGNING=1` when a trusted certificate is in place.
