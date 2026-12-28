// Copyright (c) 2026 onelpawarai. All rights reserved.

const stage = process.env.SST_STAGE || "dev"

export default {
  url: stage === "production" ? "https://zyraxonaix.lovable.app" : `https://${stage}.zyraxonaix.lovable.app`,
  console: stage === "production" ? "https://zyraxonaix.lovable.app/auth" : `https://${stage}.zyraxonaix.lovable.app/auth`,
  email: "sayidilxs@gmail.com",
  github: "https://github.com/onelpawarai-X/ZYRAXON-AI",
  discord: "https://discord.gg/GP8yX33NA",
  headerLinks: [
    { name: "app.header.home", url: "/" },
    { name: "app.header.docs", url: "/docs/" },
  ],
}
