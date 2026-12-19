const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { fileURLToPath } = require('node:url')

const externalProtocols = new Set(['http:', 'https:', 'mailto:'])

function resolveLink(raw, baseDir) {
  if (typeof raw !== 'string') throw Error('Некорректная ссылка.')
  const href = raw.trim()
  if (!href) throw Error('Пустая ссылка.')
  if (href.startsWith('#')) return { kind: 'anchor' }
  let url = null
  try {
    url = new URL(href.startsWith('//') ? 'https:' + href : href)
  } catch {}
  if (url) {
    if (externalProtocols.has(url.protocol)) return { kind: 'external', target: url.href }
    if (url.protocol === 'file:') {
      try {
        return { kind: 'file', target: path.resolve(fileURLToPath(url)) }
      } catch {
        throw Error('Некорректная ссылка на файл.')
      }
    }
    throw Error('Ссылки с таким протоколом открывать нельзя.')
  }
  let local = href
  if (local === '~' || local.startsWith('~/')) local = path.join(os.homedir(), local.slice(1))
  if (!path.isAbsolute(local)) {
    if (!baseDir) throw Error('Не удалось определить путь к файлу.')
    local = path.resolve(baseDir, local)
  } else local = path.resolve(local)
  return { kind: 'file', target: local }
}

function existingFile(file) {
  const exists = (candidate) => {
    try {
      return fs.existsSync(candidate)
    } catch {
      return false
    }
  }
  const candidates = [file]
  try {
    const decoded = decodeURIComponent(file)
    if (decoded !== file) candidates.push(decoded)
  } catch {}
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate
    const withoutLine = candidate.replace(/:\d+(?::\d+)?$/, '')
    if (withoutLine !== candidate && exists(withoutLine)) return withoutLine
  }
  return null
}

module.exports = { resolveLink, existingFile }
