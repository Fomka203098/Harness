// Настройки оформления Harness. Хранятся в таблице settings и применяются в интерфейсе.
const DEFAULTS = Object.freeze({
  theme: 'dark',
  accent: '#6ea8fe',
  fontSize: 14,
  width: 800,
  density: 'normal',
})
const THEMES = ['dark', 'graphite', 'midnight', 'warm', 'light']
const DENSITIES = ['normal', 'compact']
const ACCENTS = ['#6ea8fe', '#a78bfa', '#4ade80', '#fb923c', '#f472b6', '#2dd4bf', '#facc15', '#e6e5e3']
const MAX_CUSTOM_PROMPT = 4000

const clamp = (value, min, max, fallback) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function normalizeAppearance(input) {
  const value = input && typeof input === 'object' ? input : {}
  const accent =
    typeof value.accent === 'string' && /^#[0-9a-f]{6}$/i.test(value.accent.trim())
      ? value.accent.trim().toLowerCase()
      : DEFAULTS.accent
  return {
    theme: THEMES.includes(value.theme) ? value.theme : DEFAULTS.theme,
    accent,
    fontSize: clamp(value.fontSize, 12, 18, DEFAULTS.fontSize),
    width: clamp(value.width, 640, 1100, DEFAULTS.width),
    density: DENSITIES.includes(value.density) ? value.density : DEFAULTS.density,
  }
}

function readAppearance(library) {
  try {
    return normalizeAppearance(JSON.parse(library.setting('appearance') || 'null'))
  } catch {
    return normalizeAppearance(null)
  }
}

function saveAppearance(library, values) {
  const next = normalizeAppearance({ ...readAppearance(library), ...(values || {}) })
  library.setSetting('appearance', JSON.stringify(next))
  return next
}

function readCustomPrompt(library) {
  return String(library.setting('customPrompt') || '').slice(0, MAX_CUSTOM_PROMPT)
}

function saveCustomPrompt(library, value) {
  const text = String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, MAX_CUSTOM_PROMPT)
  library.setSetting('customPrompt', text || null)
  return text
}

module.exports = {
  DEFAULTS,
  THEMES,
  DENSITIES,
  ACCENTS,
  MAX_CUSTOM_PROMPT,
  normalizeAppearance,
  readAppearance,
  saveAppearance,
  readCustomPrompt,
  saveCustomPrompt,
}
