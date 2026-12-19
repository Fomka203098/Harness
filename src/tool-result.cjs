const fs = require('node:fs')
const path = require('node:path')

const MAX_IMAGE = 12 * 1024 * 1024
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

function safeName(value, fallback = 'image') {
  const base = path.basename(String(value || '').replace(/[\x00-\x1f]/g, '_')) || fallback
  return base.slice(-180)
}

function maskSecrets(value) {
  return String(value)
    .replace(/\b(?:sk-|ghp_|github_pat_|oc_sk_)[\w-]+/g, '…')
    .replace(
      /\b(authorization|bearer)\b["']?\s*[:=]?\s*["']?(?:Bearer\s+)?[^\s"']+/gi,
      '$1 …'
    )
    .replace(
      /((?:cookie|[\w-]*(?:token|password|secret|api[_-]?key))["']?\s*[:=]\s*["']?)[^\s"']+/gi,
      '$1…'
    )
}

function excerpt(text, max = 520) {
  const value = maskSecrets(String(text).trim())
  return value.length > max ? value.slice(0, max).trimEnd() + '…' : value
}

function imageFromDataUri(part) {
  if (typeof part?.uri !== 'string') return null
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(part.uri)
  if (!match) return null
  if (match[2].length > Math.ceil((MAX_IMAGE * 4) / 3) + 1024) return null
  const bytes = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
  if (!bytes.length || bytes.length > MAX_IMAGE) return null
  return {
    name: safeName(part.name || part.filename || 'image'),
    mime: match[1].toLowerCase(),
    bytes,
  }
}

// OpenCode returns tool output as typed parts: text plus inline images (data: URIs).
function summarizeToolResult(name, content, failed = false) {
  const parts = Array.isArray(content) ? content : []
  const texts = []
  const images = []
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    if (part.type === 'text' && typeof part.text === 'string' && part.text.trim())
      texts.push(part.text.trim())
    else if (part.type === 'file' && typeof part.mime === 'string' && part.mime.startsWith('image/')) {
      if (images.length >= 6) continue
      const image = imageFromDataUri(part)
      if (image) images.push(image)
    }
  }
  const text = texts.join('\n')
  let details
  if (failed) details = text ? 'Ошибка: ' + excerpt(text) : 'Инструмент завершился с ошибкой.'
  else if (images.length) {
    const names = images.map((image) => image.name).join(', ')
    details = 'Изображений: ' + images.length + ' · ' + names
    if (text && !/^Image read successfully\.?$/i.test(text)) details += '\n' + excerpt(text, 260)
  } else if (text) {
    if (/^Read file\b/.test(text)) {
      const body = text.split('\n').slice(1)
      details = 'Прочитано строк: ' + body.length
    } else details = excerpt(text)
  } else details = 'Инструмент завершился без текстового вывода.'
  return { text: details, images }
}

function loadLocalImage(filePath) {
  try {
    if (typeof filePath !== 'string' || !filePath) return null
    const stat = fs.statSync(filePath)
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_IMAGE) return null
    const bytes = fs.readFileSync(filePath)
    let mime =
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        ? 'image/png'
        : bytes[0] === 0xff && bytes[1] === 0xd8
          ? 'image/jpeg'
          : bytes.subarray(0, 4).toString() === 'GIF8'
            ? 'image/gif'
            : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
              ? 'image/webp'
              : TYPES[path.extname(filePath).slice(1).toLowerCase()]
    if (!mime) return null
    return { name: safeName(filePath), mime, bytes }
  } catch {
    return null
  }
}

module.exports = { summarizeToolResult, loadLocalImage, maskSecrets }
