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
  <a href="README.md">简体中文</a> · <a href="README_EN.md">English</a> · <b>Русский</b> · <a href="README_FA.md">فارسی</a>
</p>

<p align="center">
  <img src=".github/assets/hero.png" width="100%" alt="Главное окно EagleProxy">
</p>
<p align="center">
  <sub>Все линии — в одном окне. Подписки, узлы, два режима, правила и DNS: видно с первого взгляда, переключается мгновенно, работает стабильно.</sub>
</p>

<p align="center">
  <a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/badge/СКАЧАТЬ-FULL%20ZIP-2f7d5a?style=for-the-badge" alt="download full"></a>
  <a href="https://github.com/thinking-dotcom/EagleProxy/releases/latest"><img src="https://img.shields.io/badge/СКАЧАТЬ-EXE%20ONLY-0b6cbd?style=for-the-badge" alt="download exe"></a>
</p>
<p align="center">
  <sub>Распакуйте и запускайте · без реестра · без служб · данные остаются в своей папке</sub>
</p>

---

## ✨ Шесть вещей. Одно окно.

| Возможность | Что даёт |
|---|---|
| **📥 Подписка одной вставкой** | Вставьте ссылку или локальный конфиг — лимит и срок разберутся сами. Экспорт в sing-box, Clash или ссылку — когда захотите. |
| **⚡ Переключение без заминки** | Смена узла внутри группы без перезапуска ядра. TUN прогрет заранее — первый переход без ожидания. |
| **🧭 Два режима в один клик** | Системный прокси или TUN. Свой список исключений — и вы решаете, кто идёт напрямую. |
| **📡 Один адрес для всех** | Общий доступ по локальной сети для всех устройств Wi-Fi; число активных устройств всегда на виду. |
| **🧱 Правила и DNS — ваша воля** | Наборы `.srs` по странам, два списка резолверов с автопроверкой — быстрейший выбирается сам. |
| **🔎 Трафик виден** | Любое соединение рвётся в один клик; почасовой график прямого/прокси-трафика и журнал по категориям. |

<p align="center">
  <sub>Ещё: горячие клавиши и трей · 简体中文 / English / Русский / فارسی · проверка обновлений на карточке «О программе»</sub>
</p>

---

## 🖥 Взгляд изнутри

<p align="center">
  <img src=".github/assets/workspace.png" width="100%" alt="Подписки и настройки в одном окне">
</p>
<p align="center">
  <sub>Подписки и настройки делят одно окно: выбрали слева — читаете справа. Соединения, темы и уведомления делят боковую панель.</sub>
</p>

- **Список узлов** — таблица или карточки, ширина колонок подстраивается под содержимое, после теста список сортируется по результату
- **Правая панель** — работающий узел, скорость и график, почасовой график прямого/прокси-трафика; сворачивается в полоску иконок
- **Рабочее окно** — карточки подписок и настройки в одном окне: карточки разделов слева, страница справа
- **Боковая панель** — соединения, темы (наведение показывает палитру) и уведомления, по одной карточке на каждое

<p align="center">
  <sub>Окно открывается в 1200×600 — это и минимальный размер; разворачивание доступно в любой момент.</sub>
</p>

---

## 🚀 Быстрый старт

| Файл | Для кого | Внутри |
|---|---|---|
| `Eagle-v*-windows-full.zip` | первая установка | `Eagle.exe` + папка ядра `sing-box\`, распаковать и запускать |
| `Eagle-v*-windows.exe` | обновление поверх | только программа, положить поверх старой |

1. Скачайте **full zip** со страницы [Releases](https://github.com/thinking-dotcom/EagleProxy/releases/latest) и распакуйте в любую папку (сохранив `Eagle.exe` и `sing-box\` рядом)
2. Запустите `Eagle.exe`, вставьте ссылку подписки или узла
3. Выберите узел и нажмите кнопку пуска на карточке в правой панели (или дважды щёлкните строку)

> **Требования**: Windows 10 / 11 x64. При отсутствии WebView2 программа предложит его установить; режим TUN при первом включении просит права администратора.

---

## 🧩 Ядро

Ядро не встроено: программа ищет `sing-box.exe` рядом с собой, в папке `sing-box\` и рядом с каталогом данных. Настройки → путь к ядру показывают всё найденное — сборку можно выбрать, так что несколько версий живут рядом.

## ⚖️ Дисклеймер

Это проект только клиентской части: никаких узлов или подписочных услуг он не предоставляет. Пользуйтесь в согласии с законами вашего региона.

---

<p align="center">
  <sub>Ядро <a href="https://github.com/SagerNet/sing-box">sing-box</a> · каркас <a href="https://wails.io">Wails</a> · структуры данных по образцу <a href="https://github.com/MatsuriDayo/nekoray">nekoray</a> · <a href="LICENSE">GPL-3.0</a></sub>
</p>
