<p align="center">
  <img src="src/icon.png" width="72" alt="">
</p>
<h1 align="center">Harness</h1>
<p align="center">
  Локальный ИИ-помощник для Linux: ChatGPT/Codex, OpenCode и API-модели в одном окне — с проектами, инструментами, очередью сообщений и красивым оформлением ответов.
</p>
<p align="center">
  <a href="#установка"><b>Установка</b></a> &nbsp;·&nbsp;
  <a href="docs/guide.md">Подробная инструкция</a> &nbsp;·&nbsp;
  <a href="https://github.com/Fomkali/Harness/releases">История версий</a>
</p>
<p align="center">
  <a href="https://www.electronjs.org/"><img src="https://img.shields.io/badge/Electron-45.6-47848F?logo=electron&logoColor=white" alt="Electron 45.6"></a>
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodejs&logoColor=white" alt="Node.js 22+">
  <img src="https://img.shields.io/badge/Linux-x86__64-FCC624?logo=linux&logoColor=black" alt="Linux">
  <img src="https://img.shields.io/badge/license-MIT-3DA639" alt="MIT">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/material-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/material-light.png">
  <img src="docs/screenshots/material-dark.png" width="100%" alt="Harness: ответ с карточкой изображения, клавишами, карточкой итогов и сворачиваемым пояснением.">
</picture>

<p align="center">
  <sub><a href="docs/screenshots/material-light.png">Светлая тема</a> &nbsp; / &nbsp; <a href="docs/screenshots/material-dark.png">Тёмная тема</a></sub>
</p>

## Возможности

| | |
| --- | --- |
| **Модели** | ChatGPT/Codex, OpenCode Desktop (Go и Console), OpenCode API, OpenAI API, OpenRouter и DeepSeek через совместимый API. Агенты для проверки ответа и подзадач. |
| **Проекты и чаты** | Локальные папки проектов, память и поиск по чатам, импорт истории из ChatGPT, несколько задач одновременно. |
| **Очередь и диалог** | Сообщения можно ставить в очередь (Ctrl+Enter) — они отправятся по одному после текущего ответа. Обычное сообщение во время работы передаётся модели на месте, не уезжая вниз. Модель умеет задавать вопросы через `ask_user` и продолжать задачу после ответа. |
| **Красивые ответы** | Формулы KaTeX, таблицы, цветные плашки, выноски, карточки итогов, сворачиваемые блоки, клавиши, карточки изображений, полосы пропорций и блоки кода с копированием. ИИ получает инструкцию по оформлению автоматически. |
| **Настройка под себя** | Живой предпросмотр, пять тем, акцентный цвет, размер текста, ширина ленты, плотность и собственная инструкция для ИИ. Вход — кнопка «Настройка» в шапке, пункт в боковой панели и `Ctrl + ,`. |
| **Инструменты** | Чтение и правка файлов, команды с подтверждением или полным доступом, фото, которые смотрит ИИ, вложения и цитаты из выделенного фрагмента. |
| **Контроль** | Панель контекста и токенов, скорость в ток/с, длительность работы шага, экспорт сессии в JSON, живые статусы выполняющихся чатов. |

## Скриншоты

<p align="center">
  <img src="docs/screenshots/formatting.png" width="49%" alt="Формулы, таблицы, цветные плашки, выноска и полосы пропорций">
  <img src="docs/screenshots/queue.png" width="49%" alt="Очередь из трёх сообщений во время работы модели">
</p>
<p align="center">
  <img src="docs/screenshots/appearance.png" width="49%" alt="Окно настройки Harness: темы, акцент, размер текста, ширина и инструкция для ИИ">
  <img src="docs/screenshots/selection.png" width="49%" alt="Панель «Спросить», «Объяснить», «Перевести» над выделенным фрагментом">
</p>
<p align="center">
  <img src="docs/screenshots/images.png" width="49%" alt="Просмотр изображений и вложений в чате">
  <img src="docs/screenshots/appearance-light.png" width="49%" alt="Светлая тема с карточкой итогов и блоком кода">
</p>

## Установка

Нужны **Linux**, **Node.js 22 или новее** и **npm**. Для ChatGPT — установленный Codex с выполненным входом; для OpenCode Desktop — установленный OpenCode (необязательно).

```bash
git clone https://github.com/Fomkali/Harness.git
cd Harness
./install.sh
```

Скрипт установит зависимости, создаст ярлык **Harness** в меню приложений и подготовит песочницу Chromium для Ubuntu. После перемещения папки повторите `./install.sh`.

Запуск без установки ярлыка:

```bash
npm ci
npm start
```

<details>
<summary><b>Первые шаги</b></summary>

- Откройте **Подключения** и проверьте вход в ChatGPT через Codex. Для OpenCode, OpenAI API, OpenRouter и GitHub там же есть отдельные поля и кнопки.
- Создайте проект (или оставьте автоматическое создание папки) и напишите задачу. **Полный доступ** даёт модели выполнять команды и менять файлы; в обычном режиме каждое действие подтверждается.
- Выделите слово или фразу в ответе — появится панель **Спросить**, **Объяснить**, **Перевести**.
- Кнопка с палитрой в шапке открывает **Настройку Harness**: темы, акцент, шрифт, ширину ленты и дополнительную инструкцию для ИИ.
- Данные приложения хранятся в `~/.config/Harness`. История чатов — в локальной базе SQLite; ключи и токены шифруются системным хранилищем.

Подробности — в [подробной инструкции](docs/guide.md).

</details>

<details>
<summary><b>Оформление ответов для ИИ</b></summary>

Модели автоматически получают инструкцию с поддерживаемым синтаксисом:

- **Формулы**: `$...$`, `$$...$$`, `\frac`, `\sqrt`, `\boxed{...}`.
- **Таблицы и заголовки**: обычный Markdown и GFM.
- **Плашки**: `:green[…], :red[…], :yellow[…], :orange[…], :blue[…], :purple[…], :gray[…]`.
- **Выноски**: `:::note`, `:::tip`, `:::warning`, `:::danger`, `:::success`, `:::summary`.
- **Карточки итогов**:

  ```markdown
  :::stats green Копирование завершено
  3D-детали | **191**
  Сборки | **49**
  ---
  Всего | **405** файлов · 992 МБ
  :::
  ```

- **Сворачиваемые пояснения**: `:::details Заголовок` … `:::`.
- **Клавиши**: `:kbd[Ctrl + S]`.
- **Карточки изображений**: `![описание](diagram.png "подпись")` — локальный путь или HTTPS-ссылка.
- **Полосы пропорций**: блок кода с языком `progress`.
- **Код**: блоки с языком и кнопкой копирования.

Неизвестный HTML и скрипты очищаются при отрисовке. Полный список — в [инструкции](docs/guide.md#оформление-ответов).

</details>

<details>
<summary><b>Технологии</b></summary>

- **Electron 45** + ванильный JavaScript, HTML и CSS без сборщика.
- **Codex app-server** для ChatGPT, **OpenCode** (Desktop и API), потоковые API OpenAI-совместимых сервисов.
- **marked** + **DOMPurify** для Markdown, **KaTeX** для формул, **lucide** для иконок, **fflate** для импорта ZIP, встроенный `node:sqlite`.
- Шрифты **Inter** и **JetBrains Mono Nerd Font** поставляются с лицензиями в папке [`licenses`](licenses).

</details>

## Проверки

```bash
npm test                      # модульные тесты: 56 тестов
npm run test:engines          # Codex и OpenCode с временными профилями
npm run test:ui               # основной UI-сценарий с тестовым API
npx electron test/material-ui.cjs      # карточки итогов, изображения, клавиши, спойлеры
npx electron test/format-ui.cjs        # формулы, таблицы, плашки, выноски, полосы, код
npx electron test/queue-list-ui.cjs    # очередь сообщений и автозапуск после ответа
npx electron test/queue-ui.cjs         # уточнения во время ответа и остановка
npx electron test/appearance-ui.cjs    # темы, акцент, шрифт, ширина, плотность и инструкция
npx electron test/question-ui.cjs      # вопрос модели без завершения задачи
npx electron test/selection-ui.cjs     # вопрос о выделенном фрагменте
npx electron test/images-ui.cjs        # вложения и изображения, которые смотрит ИИ
npx electron test/activity-live-ui.cjs # живой статус выполняющегося чата
npx electron test/attachments-ui.cjs   # вложения в поле ввода
npx electron test/links-ui.cjs         # локальные и внешние ссылки в ответах
npx electron test/switch-ui.cjs        # мгновенное переключение чатов
```

UI-тесты используют временные профили в `work/ui-*` и сохраняют снимки в `outputs`. Для запуска нужен графический сеанс (X11 или Wayland).

## Лицензия

Код Harness распространяется по лицензии [MIT](LICENSE). Шрифты и сторонние компоненты сохраняют собственные лицензии — см. папку [`licenses`](licenses) и `node_modules/*/LICENSE`.
