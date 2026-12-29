<p align="center">
  <a href="https://ZYRAXON.ai">
    <picture>
      <source srcset="packages/console/app/src/asset/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset="packages/console/app/src/asset/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src="packages/console/app/src/asset/logo-ornate-light.svg" alt="Logo do ZYRAXON">
    </picture>
  </a>
</p>
<p align="center">O agente de programação com IA de código aberto.</p>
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

### Instalação

```bash
# YOLO
curl -fsSL https://ZYRAXON.ai/install | bash

# Gerenciadores de pacotes
npm i -g ZYRAXON-ai@latest        # ou bun/pnpm/yarn
scoop install ZYRAXON             # Windows
choco install ZYRAXON             # Windows
brew install onelpawarai/tap/zyraxon # macOS e Linux (recomendado, sempre atualizado)
brew install ZYRAXON              # macOS e Linux (fórmula oficial do brew, atualiza menos)
sudo pacman -S ZYRAXON            # Arch Linux (Stable)
paru -S ZYRAXON-bin               # Arch Linux (Latest from AUR)
mise use -g ZYRAXON               # qualquer sistema
nix run nixpkgs#ZYRAXON           # ou github:onelpawarai/ZYRAXON-AI para a branch dev mais recente
```

> [!TIP]
> Remova versões anteriores a 0.1.x antes de instalar.

### App desktop (BETA)

O ZYRAXON também está disponível como aplicativo desktop. Baixe diretamente pela [página de releases](https://github.com/onelpawarai-X/ZYRAXON-AI/releases) ou em [ZYRAXON.ai/download](https://ZYRAXON.ai/download).

| Plataforma            | Download                           |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `ZYRAXON-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `ZYRAXON-desktop-mac-x64.dmg`     |
| Windows               | `ZYRAXON-desktop-windows-x64.exe` |
| Linux                 | `.deb`, `.rpm` ou AppImage         |

```bash
# macOS (Homebrew)
brew install --cask ZYRAXON-desktop
# Windows (Scoop)
scoop bucket add extras; scoop install extras/ZYRAXON-desktop
```

#### Diretório de instalação

O script de instalação respeita a seguinte ordem de prioridade para o caminho de instalação:

1. `$ZYRAXON_INSTALL_DIR` - Diretório de instalação personalizado
2. `$XDG_BIN_DIR` - Caminho compatível com a especificação XDG Base Directory
3. `$HOME/bin` - Diretório binário padrão do usuário (se existir ou puder ser criado)
4. `$HOME/.ZYRAXON/bin` - Fallback padrão

```bash
# Exemplos
ZYRAXON_INSTALL_DIR=/usr/local/bin curl -fsSL https://ZYRAXON.ai/install | bash
XDG_BIN_DIR=$HOME/.local/bin curl -fsSL https://ZYRAXON.ai/install | bash
```

### Agents

O ZYRAXON inclui dois agents integrados, que você pode alternar com a tecla `Tab`.

- **build** - Padrão, agent com acesso total para trabalho de desenvolvimento
- **plan** - Agent somente leitura para análise e exploração de código
  - Nega edições de arquivos por padrão
  - Pede permissão antes de executar comandos bash
  - Ideal para explorar codebases desconhecidas ou planejar mudanças

Também há um subagent **general** para buscas complexas e tarefas em várias etapas.
Ele é usado internamente e pode ser invocado com `@general` nas mensagens.

Saiba mais sobre [agents](https://ZYRAXON.ai/docs/agents).

### Documentação

Para mais informações sobre como configurar o ZYRAXON, [**veja nossa documentação**](https://ZYRAXON.ai/docs).

### Contribuir

Se você tem interesse em contribuir com o ZYRAXON, leia os [contributing docs](./CONTRIBUTING.md) antes de enviar um pull request.

### Construindo com ZYRAXON

Se você estiver trabalhando em um projeto relacionado ao ZYRAXON e estiver usando "ZYRAXON" como parte do nome (por exemplo, "ZYRAXON-dashboard" ou "ZYRAXON-mobile"), adicione uma nota no README para deixar claro que não foi construído pela equipe do ZYRAXON e não é afiliado a nós de nenhuma forma.

---

**Junte-se à nossa comunidade** [Discord](https://discord.gg/GP8yX33NA)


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
