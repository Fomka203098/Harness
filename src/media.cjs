// Загрузка изображений для карточек в ответах ИИ: локальные файлы и https-ссылки.
const fs = require('node:fs')
const path = require('node:path')
const { resolveLink, existingFile } = require('./links.cjs')

const MAX_BYTES = 12 * 1024 * 1024
const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}
const REMOTE_MIME = new Set(Object.values(MIME))

function sourceLabel(src) {
  try {
    const url = new URL(src)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.hostname.replace(/^www\./, '')
  } catch {}
  return path.basename(String(src || '').split(/[?#]/)[0]) || 'Изображение'
}

function readLocalImage(file) {
  let stat
  try {
    stat = fs.statSync(file)
  } catch {
    throw Error('Файл изображения не найден.')
  }
  if (!stat.isFile()) throw Error('Это не файл изображения.')
  if (stat.size > MAX_BYTES) throw Error('Изображение больше 12 МБ.')
  const mime = MIME[path.extname(file).toLowerCase()]
  if (!mime) throw Error('Поддерживаются PNG, JPEG, WebP, GIF и AVIF.')
  return { mime, bytes: new Uint8Array(fs.readFileSync(file)), source: sourceLabel(file) }
}

async function fetchRemoteImage(url) {
  let response
  try {
    response = await fetch(url, {
      redirect: 'follow',
      headers: { Accept: 'image/*', 'User-Agent': 'Harness/' + require('../package.json').version },
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw Error('Не удалось загрузить изображение по ссылке.')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw Error('Сервер вернул ошибку ' + response.status + ' для изображения.')
  }
  const type = String(response.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (!REMOTE_MIME.has(type)) {
    await response.body?.cancel().catch(() => {})
    throw Error('По ссылке не изображение PNG, JPEG, WebP, GIF или AVIF.')
  }
  const declared = Number(response.headers.get('content-length') || 0)
  if (declared > MAX_BYTES) {
    await response.body?.cancel().catch(() => {})
    throw Error('Изображение больше 12 МБ.')
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!bytes.length) throw Error('Пустое изображение.')
  if (bytes.length > MAX_BYTES) throw Error('Изображение больше 12 МБ.')
  return { mime: type, bytes, source: sourceLabel(url) }
}

async function loadMedia(raw, baseDir) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 4000) throw Error('Некорректная ссылка на изображение.')
  const src = raw.trim()
  const link = resolveLink(src, baseDir)
  if (link.kind === 'external') {
    const url = new URL(link.target)
    if (url.protocol !== 'https:') throw Error('Изображения по ссылке загружаются только по HTTPS.')
    return fetchRemoteImage(url.href)
  }
  if (link.kind !== 'file') throw Error('Некорректная ссылка на изображение.')
  const target = existingFile(link.target)
  if (!target) throw Error('Файл изображения не найден.')
  return readLocalImage(target)
}

module.exports = { loadMedia, readLocalImage, fetchRemoteImage, sourceLabel, MAX_BYTES }
