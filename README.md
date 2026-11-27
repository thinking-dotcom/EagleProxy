<table>
<tr>
<td width="62%" valign="top">

<h1>EagleProxy</h1>

<p><sub>一个窗口，管好每一条线路。<br>订阅、节点、双模式、规则与 DNS —— 看得清，切得快，稳得住。</sub></p>

<p>
<a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/github/v/release/thinking-dotcom/EagleProxy?style=flat-square" alt="release"></a>
<img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0b6cbd?style=flat-square" alt="platform">
<img src="https://img.shields.io/badge/core-sing--box-2f7d5a?style=flat-square" alt="core">
<img src="https://img.shields.io/badge/ui-4%20languages-6e6a86?style=flat-square" alt="languages">
<a href="LICENSE"><img src="https://img.shields.io/github/license/thinking-dotcom/EagleProxy?style=flat-square" alt="license"></a>
</p>

<p><b>简体中文</b> · <a href="README_EN.md">English</a> · <a href="README_RU.md">Русский</a> · <a href="README_FA.md">فارسی</a></p>

</td>
<td width="38%" valign="top" align="right">

<p><a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/badge/DOWNLOAD-FULL%20ZIP-2f7d5a?style=for-the-badge" alt="download full"></a></p>

<p><a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/badge/DOWNLOAD-EXE%20ONLY-0b6cbd?style=for-the-badge" alt="download exe"></a></p>

<p><sub>解压即用 · 不写注册表<br>不装服务 · 数据只留在自己的目录</sub></p>

</td>
</tr>
</table>

<img src=".github/assets/hero.png" width="100%" alt="EagleProxy 主界面">

<sub>　节点快慢一眼看清：延迟与速率分级着色，👍 标出好节点；右侧栏随时掌握当前节点与每小时流量。</sub>

---

## 六件事，一个窗口

<table>
<tr>
<td width="33%" valign="top">

<b>📥 订阅一贴就通</b>

<p><sub>粘贴链接或读入本地配置，配额与到期自动解析；要导出，sing-box / Clash / 分享链接随你挑。</sub></p>

</td>
<td width="33%" valign="top">

<b>⚡ 换节点不卡壳</b>

<p><sub>组内换节点不用重启内核。TUN 提前预热，第一次开启不用等。</sub></p>

</td>
<td width="34%" valign="top">

<b>🧭 两种模式随手切</b>

<p><sub>系统代理与 TUN 一键互换；绕过列表自己写，想让谁直连就让谁直连。</sub></p>

</td>
</tr>
<tr>
<td valign="top">

<b>📡 一个端点，全家能用</b>

<p><sub>局域网共享给同一 Wi-Fi 下的设备，在线数实时显示。</sub></p>

</td>
<td valign="top">

<b>🧱 规则与 DNS，你说了算</b>

<p><sub>`.srs` 规则集按国家管理，双列表测速自动优选最快解析器。</sub></p>

</td>
<td valign="top">

<b>🔎 流量看得见</b>

<p><sub>实时连接一键断开；每小时直连与代理流量分开画；日志按类别着色。</sub></p>

</td>
</tr>
</table>

<sub>另有：全局热键与托盘常驻 · 简体中文 / English / Русский / فارسی · 关于卡一键检查更新</sub>

---

## 界面速览

<img src=".github/assets/workspace.png" width="100%" alt="订阅分组与设置共用一窗">

<sub>　订阅分组与设置共用一个窗口——左边选什么，右边看什么；连接、主题与通知也共用一扇侧栏面板。</sub>

- **节点列表**：表格与卡片两种看法，列宽随内容自适应，测试后自动按结果排序
- **右侧栏**：当前节点、实时速率与曲线、每小时直连 / 代理流量图；可折叠成图标条
- **工作区**：订阅卡片与设置页同窗，设置左侧是选项卡、右侧是对应页面
- **侧栏面板**：活跃连接、主题（划过即预览）、通知中心，一条通知一张卡

<sub>　窗口默认 1200×600，也是最小尺寸；想看更多，随时最大化。</sub>

---

## 三步开始

<table>
<tr>
<td width="52%" valign="top">

<b>① 下载附件</b>

<table>
<tr>
<td><code>Eagle-v*-windows-full.zip</code></td>
<td>首次安装</td>
<td><code>Eagle.exe</code> + <code>sing-box\</code> 内核目录</td>
</tr>
<tr>
<td><code>Eagle-v*-windows.exe</code></td>
<td>覆盖升级</td>
<td>仅程序本体，替换旧版即可</td>
</tr>
</table>

</td>
<td width="48%" valign="top">

<b>② 解压到任意目录</b>

<p><sub><code>Eagle.exe</code> 与 <code>sing-box\</code> 保持同级，双击运行。</sub></p>

<b>③ 导入并启动</b>

<p><sub>粘贴订阅链接 → 选一个节点 → 点右侧栏节点卡的启停键（或双击表格行）。</sub></p>

</td>
</tr>
</table>

> **系统要求**：Windows 10 / 11 x64。WebView2 缺失时启动会引导安装；TUN 模式首次开启需管理员授权。

---

## 内核

内核不内嵌。程序在自身目录、`sing-box\` 子目录与数据目录附近查找 `sing-box.exe`；设置 → 核心路径会列出找到的每一个内核，点选即切换 —— 多个版本可以并存，随时换。

## 声明

本项目仅是一个代理客户端程序，不提供、不分发任何节点或订阅服务；请遵守所在地区的法律法规。

---

<sub>内核 <a href="https://github.com/SagerNet/sing-box">sing-box</a> · 框架 <a href="https://wails.io">Wails</a> · 数据结构参考 <a href="https://github.com/MatsuriDayo/nekoray">nekoray</a> · 以 <a href="LICENSE">GPL-3.0</a> 发布</sub>
