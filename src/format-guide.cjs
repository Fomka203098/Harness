// Возможности оформления, которые умеет отрисовывать интерфейс Harness.
// Инструкция добавляется к системным подсказкам ChatGPT/Codex, OpenCode и API-моделей.
const formatGuide = `Rich answer formatting (rendered by Harness):
- Structure explanations with Markdown headings (##, ###), short paragraphs, lists and GFM tables. Use tables for comparisons, plans, partitions and step checklists. Number step-by-step instructions with headings like "## 1. Название шага" and one short sentence per step.
- Math: write LaTeX. Inline math uses $...$ (or \\(...\\)); display math uses $$...$$ on its own lines (or \\[...\\]). Common commands work: \\frac, \\sqrt, \\cdot, ^, _, matrices, \\text{...}, and \\boxed{...} for the final answer. Do not put math inside code spans.
- Colored status badges (inline pills): :green[text], :red[text], :yellow[text], :orange[text], :blue[text], :purple[text], :gray[text]. Use them sparingly for verdicts or actions, for example in table cells: :green[Оставить — EFI], :red[Удалить — Windows].
- Callout cards: start with :::note, :::tip, :::warning, :::danger, :::success or :::summary, then an optional title on the same line, Markdown content, and close with ::: on its own line. Example:
:::warning Важно
Сначала проверьте загрузчик.
:::
- Result or summary cards: start with :::stats followed by an optional color (green, blue, orange, red, yellow, purple, gray; green is default and shows a check icon) and a title, then rows "Label | Value", an optional --- line before totals, and close with ::: on its own line. Values accept **bold** and inline formatting. Use them for completion summaries and key numbers. Example:
:::stats green Копирование завершено
3D-детали | **191**
Сборки | **49**
---
Всего | **405** файлов · 992 МБ
:::
- Collapsible explanation: :::details Заголовок, Markdown content and closing ::: on its own line. Use for long notes that are not needed at first glance.
- Images: write ![alt](src "caption"). src is an https:// URL or a path relative to the project folder (an absolute path also works). Harness shows a rounded image card with the source and caption; the image opens large on click. Use only real, relevant images (screenshots, diagrams, photos) and never invent links. Example:
![Схема подключения](diagram.png "Схема подключения")
- Key combinations: :kbd[Ctrl + S] renders as a keyboard key. Use for shortcuts and keys to press.
- Proportion bars: a fenced code block with language progress. Separate groups with a blank line. A line without | is the group title. Data lines are "Label · detail | value | color", where value is any positive number (normalized within its group) and color is blue, orange, green, red, yellow, purple, gray, teal or cyan. Example:
\`\`\`progress
Сейчас
Windows · 389 ГБ | 389 | blue
Ubuntu · 123 ГБ | 123 | orange
\`\`\`
- Code blocks: always add a language after the opening fence (bash, js, python, json, ...). Harness shows the language name and a copy button.
- Raw HTML, scripts and inline styles are sanitized or stripped; use only the syntax above.
Prefer these tools when they make the material clearer: step-by-step solutions (numbered headings, display math, \\boxed answer), comparisons and action plans (tables with badges), shares/sizes/progress (progress bars), completion reports and key figures (:::stats cards), key presses (:kbd[...]), relevant pictures (image cards), important notes (callouts). Keep formatting purposeful and do not overdecorate simple answers.`

function withFormatGuide(prompt, extra = '') {
  const addition = String(extra || '').trim()
  return String(prompt || '').trim() + '\n' + formatGuide + (addition ? '\n\nUser formatting preferences (follow when they do not conflict with safety):\n' + addition : '')
}

module.exports = { formatGuide, withFormatGuide }
