<p align="center">
  <a href="https://ZYRAXON.ai">
    <picture>
      <source srcset="packages/console/app/src/asset/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset="packages/console/app/src/asset/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src="packages/console/app/src/asset/logo-ornate-light.svg" alt="ZYRAXON logo">
    </picture>
  </a>
</p>
<p align="center">Den open source AI-kodeagent.</p>
<p align="center">
  <a href="https://ZYRAXON.ai/discord"><img alt="Discord" src="https://img.shields.io/discord/1391832426048651334?style=flat-square&label=discord" /></a>
  <a href="https://www.npmjs.com/package/ZYRAXON-ai"><img alt="npm" src="https://img.shields.io/npm/v/ZYRAXON-ai?style=flat-square" /></a>
  <a href="https://github.com/onelpawarai-X/ZYRAXON-AI/actions/workflows/publish.yml"><img alt="Build status" src="https://img.shields.io/github/actions/workflow/status/onelpawarai/ZYRAXON-AI/publish.yml?style=flat-square&branch=dev" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.zht.md">繁體中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.it.md">Italiano</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.bs.md">Bosanski</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.no.md">Norsk</a> |
  <a href="README.br.md">Português (Brasil)</a> |
  <a href="README.th.md">ไทย</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.uk.md">Українська</a> |
  <a href="README.bn.md">বাংলা</a> |
  <a href="README.gr.md">Ελληνικά</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

[![ZYRAXON Terminal UI](packages/web/src/assets/lander/screenshot.png)](https://ZYRAXON.ai)

---

### Installation

```bash
# YOLO
curl -fsSL https://ZYRAXON.ai/install | bash

# Pakkehåndteringer
npm i -g ZYRAXON-ai@latest        # eller bun/pnpm/yarn
scoop install ZYRAXON             # Windows
choco install ZYRAXON             # Windows
brew install onelpawarai/tap/zyraxon # macOS og Linux (anbefalet, altid up to date)
brew install ZYRAXON              # macOS og Linux (officiel brew formula, opdateres sjældnere)
sudo pacman -S ZYRAXON            # Arch Linux (Stable)
paru -S ZYRAXON-bin               # Arch Linux (Latest from AUR)
mise use -g ZYRAXON               # alle OS
nix run nixpkgs#ZYRAXON           # eller github:onelpawarai/ZYRAXON-AI for nyeste dev-branch
```

> [!TIP]
> Fjern versioner ældre end 0.1.x før installation.

### Desktop-app (BETA)

ZYRAXON findes også som desktop-app. Download direkte fra [releases-siden](https://github.com/onelpawarai-X/ZYRAXON-AI/releases) eller [ZYRAXON.ai/download](https://ZYRAXON.ai/download).

| Platform              | Download                           |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `ZYRAXON-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `ZYRAXON-desktop-mac-x64.dmg`     |
| Windows               | `ZYRAXON-desktop-windows-x64.exe` |
| Linux                 | `.deb`, `.rpm`, eller AppImage     |

```bash
# macOS (Homebrew)
brew install --cask ZYRAXON-desktop
# Windows (Scoop)
scoop bucket add extras; scoop install extras/ZYRAXON-desktop
```

#### Installationsmappe

Installationsscriptet bruger følgende prioriteringsrækkefølge for installationsstien:

1. `$ZYRAXON_INSTALL_DIR` - Tilpasset installationsmappe
2. `$XDG_BIN_DIR` - Sti der følger XDG Base Directory Specification
3. `$HOME/bin` - Standard bruger-bin-mappe (hvis den findes eller kan oprettes)
4. `$HOME/.ZYRAXON/bin` - Standard fallback

```bash
# Eksempler
ZYRAXON_INSTALL_DIR=/usr/local/bin curl -fsSL https://ZYRAXON.ai/install | bash
XDG_BIN_DIR=$HOME/.local/bin curl -fsSL https://ZYRAXON.ai/install | bash
```

### Agents

ZYRAXON har to indbyggede agents, som du kan skifte mellem med `Tab`-tasten.

- **build** - Standard, agent med fuld adgang til udviklingsarbejde
- **plan** - Skrivebeskyttet agent til analyse og kodeudforskning
  - Afviser filredigering som standard
  - Spørger om tilladelse før bash-kommandoer
  - Ideel til at udforske ukendte kodebaser eller planlægge ændringer

Derudover findes der en **general**-subagent til komplekse søgninger og flertrinsopgaver.
Den bruges internt og kan kaldes via `@general` i beskeder.

Læs mere om [agents](https://ZYRAXON.ai/docs/agents).

### Dokumentation

For mere info om konfiguration af ZYRAXON, [**se vores docs**](https://ZYRAXON.ai/docs).

### Bidrag

Hvis du vil bidrage til ZYRAXON, så læs vores [contributing docs](./CONTRIBUTING.md) før du sender en pull request.

### Bygget på ZYRAXON

Hvis du arbejder på et projekt der er relateret til ZYRAXON og bruger "ZYRAXON" som en del af navnet; f.eks. "ZYRAXON-dashboard" eller "ZYRAXON-mobile", så tilføj en note i din README, der tydeliggør at projektet ikke er bygget af ZYRAXON-teamet og ikke er tilknyttet os på nogen måde.

---

**Bliv en del af vores community** [Discord](https://discord.gg/GP8yX33NA)


---

## 📬 Contact / যোগাযোগ

| | |
|:--|:--|
| Author | **onelpawarai** |
| Based in | Bangladesh · operating globally |
| Email | [sayidilxs@gmail.com](mailto:sayidilxs@gmail.com) |
| Website | [zyraxonaix.lovable.app](https://zyraxonaix.lovable.app/) |
| Cloud Agent | [zyraxon-pro-x.lovable.app](https://zyraxon-pro-x.lovable.app/) |
| Portfolio | [ZYRAXON Lab Limited](https://zyraxon-group-x.lovable.app/) |
| YouTube | [@ZYRAXONAI](https://www.youtube.com/@ZYRAXONAI) |
| Facebook | [onelpawarai](https://www.facebook.com/onelpawarai) |
| Access codes | [ZYRAXON Group](https://zyraxon-group-x.lovable.app/) |

---

<p align="center">
  <sub>Built by <a href="https://zyraxon-group-x.lovable.app/">ZYRAXON AI Ltd.</a> — Bangladesh, operating globally.</sub><br/>
  <sub>© 2026 ZYRAXON AI Ltd. All rights reserved.</sub><br/>
  <sub>ZYRAXON AI Ltd. · ZYRAXON Lab Limited · ZYRAXON Technologies Ltd.</sub><br/>
  <sub>ZYRAXON, MEKRA and MYRA are marks of onelpawarai. Third-party names belong to their owners.</sub>
</p>
