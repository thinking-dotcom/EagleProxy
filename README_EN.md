<p align="center">
  <img src="build/banner.svg" width="100%" alt="EagleProxy">
</p>

<p align="center">
  <a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/github/v/release/thinking-dotcom/EagleProxy?style=flat-square" alt="release"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0b6cbd?style=flat-square" alt="platform">
  <img src="https://img.shields.io/badge/core-sing--box-2f7d5a?style=flat-square" alt="core">
  <img src="https://img.shields.io/badge/ui-4%20languages-6e6a86?style=flat-square" alt="languages">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/thinking-dotcom/EagleProxy?style=flat-square" alt="license"></a>
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README_RU.md">Русский</a> · <a href="README_FA.md">فارسی</a>
</p>

<p align="center">
  <img src=".github/assets/hero.png" width="100%" alt="EagleProxy main window">
</p>
<p align="center">
  <sub>Every line, one window. Subscriptions, nodes, two modes, rules and DNS — clear at a glance, instant to switch, steady to run.</sub>
</p>

<p align="center">
  <a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/badge/DOWNLOAD-FULL%20ZIP-2f7d5a?style=for-the-badge" alt="download full"></a>
  <a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/badge/DOWNLOAD-EXE%20ONLY-0b6cbd?style=for-the-badge" alt="download exe"></a>
</p>
<p align="center">
  <sub>Unzip and run · no registry · no service · data stays in its own folder</sub>
</p>

---

## ✨ Six things. One window.

| | |
|---|---|
| **📥 Subscribe in one paste** | Drop a link or a local config; quota and expiry are read for you. Export back to sing-box, Clash or share links whenever you like. |
| **⚡ Switch without a stutter** | Change nodes inside a group while the core keeps running. TUN is prewarmed — the first switch waits for nothing. |
| **🧭 Two modes, one click** | System proxy or TUN. Write your own bypass list and decide exactly who goes direct. |
| **📡 One endpoint for everyone** | Share the LAN with every device on the same Wi-Fi; the live device count sits right there. |
| **🧱 Rules and DNS, your call** | `.srs` rule sets by country, two resolver lists measured automatically — the fastest wins. |
| **🔎 Traffic you can see** | Close any live connection in one click; an hourly direct/proxy chart and colour-coded logs make the rest obvious. |

<p align="center">
  <sub>Plus: global hotkeys and a tray icon · 简体中文 / English / Русский / فارسی · one-click update check on the About card</sub>
</p>

---

## 🖥 A look inside

<p align="center">
  <img src=".github/assets/workspace.png" width="100%" alt="Subscriptions and settings share one window">
</p>
<p align="center">
  <sub>Subscriptions and settings share one window — pick on the left, read on the right. Connections, themes and notifications share a side panel of their own.</sub>
</p>

- **Node list** — table or cards, columns sized to their content, results auto-sorted after a test
- **Right rail** — the running node, live rates and curve, an hourly direct/proxy chart; folds into an icon strip
- **Workspace** — subscription cards and settings in one window; option cards on the left, the chosen page on the right
- **Side panel** — connections, themes (hover to preview) and notifications, one card each

<p align="center">
  <sub>The window opens at 1200×600 — its minimum too. Maximise whenever you want more room.</sub>
</p>

---

## 🚀 Quick start

| Asset | For | Contains |
|---|---|---|
| `Eagle-v*-windows-full.zip` | first install | `Eagle.exe` + the `sing-box\` core folder, unzip and run |
| `Eagle-v*-windows.exe` | upgrade in place | the program only, drop it over the old copy |

1. Download the **full zip** from [Releases](https://github.com/thinking-dotcom/EagleProxy/releases/latest) and unzip anywhere (keep `Eagle.exe` and `sing-box\` side by side)
2. Run `Eagle.exe`, paste a subscription or share link
3. Pick a node, then press Start on the node card in the right rail (or double-click the row)

> **Requirements**: Windows 10 / 11 x64. The app offers to install the WebView2 runtime when it is missing; TUN mode asks for administrator rights the first time it is switched on.

---

## 🧩 The core

The core is not embedded: the program looks for `sing-box.exe` beside itself, in the `sing-box\` folder next to it, and around the data directory. Settings → core path lists every core it finds — switching builds is a pick, so several versions can live side by side.

## ⚖️ Disclaimer

This project is a proxy client only: it provides no nodes or subscription services of its own. Use it in accordance with the laws of your region.

---

<p align="center">
  <sub>Core <a href="https://github.com/SagerNet/sing-box">sing-box</a> · framework <a href="https://wails.io">Wails</a> · data structures after <a href="https://github.com/MatsuriDayo/nekoray">nekoray</a> · <a href="LICENSE">GPL-3.0</a></sub>
</p>
