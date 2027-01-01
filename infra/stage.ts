// Copyright (c) 2027 onelpawarai. All rights reserved.

export const domain = (() => {
  if ($app.stage === "production") return "zyraxonaix.lovable.app"
  if ($app.stage === "dev") return "dev.zyraxonaix.lovable.app"
  return `${$app.stage}.dev.zyraxonaix.lovable.app`
})()

export const zoneID = "430ba34c138cfb5360826c4909f99be8"
export const awsStage = $app.stage === "production" ? "production" : "dev"
export const deployAws = $app.stage === awsStage

// ZYRAXON-specific configuration
export const zyraxonConfig = {
  version: "1.14.0",
  mcpToolsCount: 8202,
  streamingEnabled: true,
  selfHealingEnabled: true,
  memorySystemEnabled: true,
  torIntegrationEnabled: true,
  desktopAutomationEnabled: true,
  youtubeStreamingEnabled: true,
  maxQualityEncoding: true,
  crossPlatformSupport: true,
}

if ($app.stage === "production") {
  new cloudflare.DnsRecord("TrustCenter", {
    zoneId: zoneID,
    name: "trust.zyraxonaix.lovable.app",
    type: "CNAME",
    content: "3a69a5bb27875189.vercel-dns-016.com",
    proxied: false,
    ttl: 60,
  })

  new cloudflare.DnsRecord("TrustCenterVerification", {
    zoneId: zoneID,
    name: "zyraxonaix.lovable.app",
    type: "TXT",
    content: "compai-domain-verification=org_6993a99c6200a2d642bb115d",
    ttl: 60,
  })
}

new cloudflare.RegionalHostname("RegionalHostname", {
  hostname: domain,
  regionKey: "us",
  zoneId: zoneID,
})

export const shortDomain = (() => {
  if ($app.stage === "production") return "opncd.ai"
  if ($app.stage === "dev") return "dev.opncd.ai"
  return `${$app.stage}.dev.opncd.ai`
})()
