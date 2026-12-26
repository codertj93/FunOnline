/**
 * 纯 TypeScript 音频标签与内嵌封面解析器（src/platform/audioMetadata.ts）
 *
 * 设计目标：
 * 1. 零额外原生依赖，双端（iOS / Android）与 Node 单元测试 100% 行为一致；
 * 2. 支持主流格式内嵌封面与标题/歌手标签：
 *    - MP3：ID3v2.2 / v2.3 / v2.4（APIC / PIC 封面，TIT2 / TPE1 / TALB 标签，处理同步安全字节、
 *      扩展头、反同步 0xFF 0x00 及 UTF-8 / UTF-16 BOM / GBK 启发式解码，防止中文乱码覆盖文件名）；
 *    - M4A / MP4 / AAC：随机寻址跳过 mdat，直达文件头或文件尾的 moov -> udta -> meta -> ilst
 *      提取 covr 封面与 ©nam / ©ART 标签；
 *    - FLAC：解析 fLaC 元数据块中的 PICTURE（type 6）与 VORBIS_COMMENT（type 4）；
 * 3. 通过 expo-file-system 的 FileHandle 随机读取仅拉取标签区（上限 6 MB），大体积无损音频不 OOM。
 */

export type CoverImageExt = 'jpg' | 'png' | 'webp'

export type ParsedAudioMetadata = {
  title?: string
  artist?: string
  album?: string
  coverBytes?: Uint8Array
  coverExt?: CoverImageExt
}

const MAX_TAG_READ_BYTES = 6 * 1024 * 1024

function readU24BE(b: Uint8Array, off: number): number {
  return (b[off] << 16) | (b[off + 1] << 8) | b[off + 2]
}

function readU32BE(b: Uint8Array, off: number): number {
  return (
    ((b[off] << 24) >>> 0) |
    (b[off + 1] << 16) |
    (b[off + 2] << 8) |
    b[off + 3]
  )
}

function readU32LE(b: Uint8Array, off: number): number {
  return (
    b[off] |
    (b[off + 1] << 8) |
    (b[off + 2] << 16) |
    ((b[off + 3] << 24) >>> 0)
  ) >>> 0
}

function readSyncsafe32(b: Uint8Array, off: number): number {
  return (
    ((b[off] & 0x7f) << 21) |
    ((b[off + 1] & 0x7f) << 14) |
    ((b[off + 2] & 0x7f) << 7) |
    (b[off + 3] & 0x7f)
  )
}

function readAscii(b: Uint8Array, start: number, len: number): string {
  let out = ''
  const end = Math.min(b.length, start + len)
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(b[i])
  }
  return out
}

function stripNulls(s: string): string {
  return s.replace(/\u0000+$/g, '').trim()
}

/** 从二进制头部嗅探 JPEG / PNG / WebP 魔数（容忍少量非标编码器前置填充字节）。 */
export function detectImageFormat(
  bytes: Uint8Array,
): { ext: CoverImageExt; offset: number } | null {
  const limit = Math.min(bytes.length - 4, 64)
  for (let i = 0; i <= limit; i++) {
    // JPEG: FF D8 FF
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      return { ext: 'jpg', offset: i }
    }
    // PNG: 89 50 4E 47
    if (
      bytes[i] === 0x89 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x4e &&
      bytes[i + 3] === 0x47
    ) {
      return { ext: 'png', offset: i }
    }
    // WebP: RIFF....WEBP
    if (
      i + 12 <= bytes.length &&
      bytes[i] === 0x52 &&
      bytes[i + 1] === 0x49 &&
      bytes[i + 2] === 0x46 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 8] === 0x57 &&
      bytes[i + 9] === 0x45 &&
      bytes[i + 10] === 0x42 &&
      bytes[i + 11] === 0x50
    ) {
      return { ext: 'webp', offset: i }
    }
  }
  return null
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return ''
  }
}

function decodeUtf16(bytes: Uint8Array, forceBE = false): string {
  if (bytes.length < 2) return ''
  let le = !forceBE
  let start = 0
  if (!forceBE) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      le = true
      start = 2
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      le = false
      start = 2
    } else {
      le = false
    }
  }
  const codes: number[] = []
  for (let i = start; i + 1 < bytes.length; i += 2) {
    const code = le
      ? bytes[i] | (bytes[i + 1] << 8)
      : (bytes[i] << 8) | bytes[i + 1]
    if (code === 0) break
    codes.push(code)
  }
  return String.fromCharCode(...codes)
}

/**
 * 解码 ID3 文本帧内容。
 * 针对中文 MP3 常见的「声明 ISO-8859-1（0）却写入 UTF-8 / GBK 字节」情况做安全启发式回退，
 * 遇到无法辨识的高位乱码时返回空字符串，保留干净的文件名解析结果。
 */
function decodeId3Text(encoding: number, payload: Uint8Array): string {
  if (!payload.length) return ''
  if (encoding === 3) {
    return stripNulls(decodeUtf8(payload))
  }
  if (encoding === 1) {
    return stripNulls(decodeUtf16(payload, false))
  }
  if (encoding === 2) {
    return stripNulls(decodeUtf16(payload, true))
  }
  // encoding === 0 (ISO-8859-1)
  let hasHighBit = false
  for (let i = 0; i < payload.length; i++) {
    if (payload[i] === 0) {
      payload = payload.subarray(0, i)
      break
    }
    if (payload[i] >= 0x80) hasHighBit = true
  }
  if (!hasHighBit) {
    return stripNulls(readAscii(payload, 0, payload.length))
  }
  // 优先尝试严格 UTF-8（大量国内工具在 encoding=0 中误写 UTF-8）
  const asUtf8 = decodeUtf8(payload)
  if (asUtf8) return stripNulls(asUtf8)
  // 尝试运行时自带的 GB18030 / GBK 解码器
  try {
    const asGbk = new TextDecoder('gb18030').decode(payload)
    if (asGbk && !asGbk.includes('\uFFFD')) return stripNulls(asGbk)
  } catch {
    /* Hermes 未内置 GB18030 时忽略，避免用拉丁乱码覆盖干净文件名 */
  }
  return ''
}

function undoUnsync(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  let w = 0
  for (let i = 0; i < bytes.length; i++) {
    out[w++] = bytes[i]
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i++
    }
  }
  return out.subarray(0, w)
}

function findTerminator(bytes: Uint8Array, start: number, wide: boolean): number {
  if (!wide) {
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0) return i
    }
    return bytes.length
  }
  for (let i = start; i + 1 < bytes.length; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] === 0) return i
  }
  return bytes.length
}

/** 解析 MP3 内嵌的 ID3v2.2 / v2.3 / v2.4 标签与 APIC/PIC 封面。 */
export function parseId3v2(bytes: Uint8Array): ParsedAudioMetadata {
  if (
    bytes.length < 10 ||
    bytes[0] !== 0x49 ||
    bytes[1] !== 0x44 ||
    bytes[2] !== 0x33
  ) {
    return {}
  }
  const major = bytes[3]
  if (major < 2 || major > 4) return {}
  const flags = bytes[5]
  const tagUnsync = (flags & 0x80) !== 0
  const hasExtended = (flags & 0x40) !== 0
  const tagSize = readSyncsafe32(bytes, 6)
  const tagEnd = Math.min(bytes.length, 10 + tagSize)
  let body = bytes.subarray(10, tagEnd)
  if (tagUnsync && major < 4) {
    body = undoUnsync(body)
  }

  let offset = 0
  if (hasExtended && body.length >= 4) {
    const extSize = major === 4 ? readSyncsafe32(body, 0) : readU32BE(body, 0)
    offset += major === 4 ? extSize : extSize + 4
  }

  const result: ParsedAudioMetadata = {}
  let bestPicScore = -1

  while (offset < body.length) {
    let frameId: string
    let frameSize: number
    let frameHeaderLen: number
    let frameFlags2 = 0

    if (major === 2) {
      if (offset + 6 > body.length) break
      if (body[offset] === 0) break
      frameId = readAscii(body, offset, 3)
      frameSize = readU24BE(body, offset + 3)
      frameHeaderLen = 6
    } else {
      if (offset + 10 > body.length) break
      if (body[offset] === 0) break
      frameId = readAscii(body, offset, 4)
      const syncSize = readSyncsafe32(body, offset + 4)
      const rawSize = readU32BE(body, offset + 4)
      frameFlags2 = body[offset + 9]
      frameHeaderLen = 10
      if (major === 4) {
        // 兼容部分将 ID3v2.4 帧长写成普通大端整数的非标编码器
        const syncValid =
          body[offset + 4] < 0x80 &&
          body[offset + 5] < 0x80 &&
          body[offset + 6] < 0x80 &&
          body[offset + 7] < 0x80
        const nextAfterSync = offset + 10 + syncSize
        const nextLooksFrame =
          nextAfterSync >= body.length ||
          body[nextAfterSync] === 0 ||
          (body[nextAfterSync] >= 0x41 && body[nextAfterSync] <= 0x5a)
        frameSize = syncValid && nextLooksFrame ? syncSize : rawSize
      } else {
        frameSize = rawSize
      }
    }

    if (frameSize <= 0 || offset + frameHeaderLen + frameSize > body.length) {
      break
    }

    let frameData = body.subarray(
      offset + frameHeaderLen,
      offset + frameHeaderLen + frameSize,
    )
    offset += frameHeaderLen + frameSize

    if (major === 4 && (frameFlags2 & 0x01) !== 0 && frameData.length > 4) {
      // Data Length Indicator: 跳过前 4 字节原始长度声明
      frameData = frameData.subarray(4)
    }
    if (major === 4 && ((frameFlags2 & 0x02) !== 0 || tagUnsync)) {
      frameData = undoUnsync(frameData)
    }

    if ((frameId === 'TIT2' || frameId === 'TT2') && frameData.length > 1) {
      const val = decodeId3Text(frameData[0], frameData.subarray(1))
      if (val && !result.title) result.title = val
    } else if ((frameId === 'TPE1' || frameId === 'TP1') && frameData.length > 1) {
      const val = decodeId3Text(frameData[0], frameData.subarray(1))
      if (val && !result.artist) result.artist = val
    } else if ((frameId === 'TALB' || frameId === 'TAL') && frameData.length > 1) {
      const val = decodeId3Text(frameData[0], frameData.subarray(1))
      if (val && !result.album) result.album = val
    } else if ((frameId === 'APIC' || frameId === 'PIC') && frameData.length > 8) {
      const encoding = frameData[0]
      let picType = 0
      let imgStart = 0
      if (frameId === 'PIC') {
        // ID3v2.2 PIC: encoding(1) + format(3) + picType(1) + desc(null-term) + image
        picType = frameData[4]
        const wide = encoding === 1 || encoding === 2
        const descEnd = findTerminator(frameData, 5, wide)
        imgStart = descEnd + (wide ? 2 : 1)
      } else {
        // ID3v2.3/2.4 APIC: encoding(1) + mime(null-term) + picType(1) + desc(null-term) + image
        const mimeEnd = findTerminator(frameData, 1, false)
        if (mimeEnd + 2 >= frameData.length) continue
        picType = frameData[mimeEnd + 1]
        const wide = encoding === 1 || encoding === 2
        const descEnd = findTerminator(frameData, mimeEnd + 2, wide)
        imgStart = descEnd + (wide ? 2 : 1)
      }
      if (imgStart >= frameData.length) continue
      const candidate = frameData.subarray(imgStart)
      const detected = detectImageFormat(candidate)
      if (!detected) continue
      // 优先选择 Front Cover（type 3），其次其他有效封面
      const score = picType === 3 ? 2 : 1
      if (score > bestPicScore) {
        bestPicScore = score
        result.coverBytes = candidate.slice(detected.offset)
        result.coverExt = detected.ext
      }
    }
  }

  return result
}

/** 解析 MP4 / M4A 容器（moov -> udta -> meta -> ilst）中的内嵌封面与标题/歌手。 */
export function parseMp4Metadata(bytes: Uint8Array): ParsedAudioMetadata {
  const result: ParsedAudioMetadata = {}

  function walkBoxes(start: number, end: number, path: string[]) {
    let pos = start
    while (pos + 8 <= end) {
      let size = readU32BE(bytes, pos)
      const name = readAscii(bytes, pos + 4, 4)
      let headerLen = 8
      if (size === 1 && pos + 16 <= end) {
        const hi = readU32BE(bytes, pos + 8)
        const lo = readU32BE(bytes, pos + 12)
        size = hi * 4294967296 + lo
        headerLen = 16
      } else if (size === 0) {
        size = end - pos
      }
      if (size < headerLen || pos + size > end) break

      const contentStart = pos + headerLen
      const contentEnd = pos + size

      if (name === 'moov' || name === 'udta' || name === 'ilst') {
        walkBoxes(contentStart, contentEnd, [...path, name])
      } else if (name === 'meta') {
        // MP4 meta 是 FullBox（前 4 字节为 version + flags）
        if (contentStart + 4 <= contentEnd) {
          walkBoxes(contentStart + 4, contentEnd, [...path, 'meta'])
        }
      } else if (path[path.length - 1] === 'ilst') {
        // ilst 子项包含一个或多个 data atom（8 字节头 + 8 字节 type/locale + payload）
        let dpos = contentStart
        while (dpos + 16 <= contentEnd) {
          const dsize = readU32BE(bytes, dpos)
          const dname = readAscii(bytes, dpos + 4, 4)
          if (dsize < 16 || dpos + dsize > contentEnd) break
          if (dname === 'data') {
            const payload = bytes.subarray(dpos + 16, dpos + dsize)
            if (name === 'covr' && !result.coverBytes) {
              const detected = detectImageFormat(payload)
              if (detected) {
                result.coverBytes = payload.slice(detected.offset)
                result.coverExt = detected.ext
              }
            } else if (name === '\u00a9nam' && !result.title) {
              const text = stripNulls(decodeUtf8(payload))
              if (text) result.title = text
            } else if (name === '\u00a9ART' && !result.artist) {
              const text = stripNulls(decodeUtf8(payload))
              if (text) result.artist = text
            } else if (name === '\u00a9alb' && !result.album) {
              const text = stripNulls(decodeUtf8(payload))
              if (text) result.album = text
            }
          }
          dpos += dsize
        }
      }

      pos += size
    }
  }

  walkBoxes(0, bytes.length, [])
  return result
}

/** 解析 FLAC 文件头部的 PICTURE 封面块与 VORBIS_COMMENT 标签块。 */
export function parseFlacMetadata(bytes: Uint8Array): ParsedAudioMetadata {
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x66 ||
    bytes[1] !== 0x4c ||
    bytes[2] !== 0x61 ||
    bytes[3] !== 0x43
  ) {
    return {}
  }
  const result: ParsedAudioMetadata = {}
  let pos = 4
  let bestPicScore = -1

  while (pos + 4 <= bytes.length) {
    const header = bytes[pos]
    const isLast = (header & 0x80) !== 0
    const blockType = header & 0x7f
    const len = readU24BE(bytes, pos + 1)
    pos += 4
    if (pos + len > bytes.length) break
    const block = bytes.subarray(pos, pos + len)
    pos += len

    if (blockType === 4 && block.length >= 8) {
      // VORBIS_COMMENT（小端长度）
      const vendorLen = readU32LE(block, 0)
      let cpos = 4 + vendorLen
      if (cpos + 4 <= block.length) {
        const count = readU32LE(block, cpos)
        cpos += 4
        for (let i = 0; i < count && cpos + 4 <= block.length; i++) {
          const clen = readU32LE(block, cpos)
          cpos += 4
          if (cpos + clen > block.length) break
          const entry = decodeUtf8(block.subarray(cpos, cpos + clen))
          cpos += clen
          const eq = entry.indexOf('=')
          if (eq > 0) {
            const key = entry.slice(0, eq).toUpperCase()
            const val = entry.slice(eq + 1).trim()
            if (key === 'TITLE' && val && !result.title) result.title = val
            else if (key === 'ARTIST' && val && !result.artist) result.artist = val
            else if (key === 'ALBUM' && val && !result.album) result.album = val
          }
        }
      }
    } else if (blockType === 6 && block.length > 32) {
      // PICTURE（大端长度）
      const picType = readU32BE(block, 0)
      const mimeLen = readU32BE(block, 4)
      let p = 8 + mimeLen
      if (p + 4 > block.length) continue
      const descLen = readU32BE(block, p)
      p += 4 + descLen + 16 // width(4)+height(4)+depth(4)+colors(4)
      if (p + 4 > block.length) continue
      const imgLen = readU32BE(block, p)
      p += 4
      if (imgLen <= 0 || p + imgLen > block.length) continue
      const candidate = block.subarray(p, p + imgLen)
      const detected = detectImageFormat(candidate)
      if (!detected) continue
      const score = picType === 3 ? 2 : 1
      if (score > bestPicScore) {
        bestPicScore = score
        result.coverBytes = candidate.slice(detected.offset)
        result.coverExt = detected.ext
      }
    }

    if (isLast) break
  }

  return result
}

/** 自动识别音频字节流格式并提取内嵌标签与封面。 */
export function parseAudioMetadataFromBytes(
  bytes: Uint8Array,
): ParsedAudioMetadata {
  if (bytes.length < 12) return {}
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return parseId3v2(bytes)
  }
  if (
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43
  ) {
    return parseFlacMetadata(bytes)
  }
  if (readAscii(bytes, 4, 4) === 'ftyp' || readAscii(bytes, 4, 4) === 'moov') {
    return parseMp4Metadata(bytes)
  }
  return {}
}

/**
 * 从本机音频文件路径高效提取标签与内嵌封面。
 * 通过 expo-file-system FileHandle 随机读取，跳过音频帧与 mdat 载荷，大文件零 OOM。
 */
export async function extractAudioMetadataFromFile(
  fileUri: string,
): Promise<ParsedAudioMetadata> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('expo-file-system') as typeof import('expo-file-system')
    const file = new fs.File(fileUri)
    if (!file.exists) return {}
    const totalSize = file.size ?? 0
    if (totalSize < 16) return {}

    const handle = file.open()
    try {
      handle.offset = 0
      const head = await handle.readBytes(Math.min(16, totalSize))
      if (head.length < 12) return {}

      // 1. MP3 ID3v2
      if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
        const tagSize = readSyncsafe32(head, 6) + 10
        const toRead = Math.min(totalSize, Math.min(tagSize, MAX_TAG_READ_BYTES))
        handle.offset = 0
        const buf = await handle.readBytes(toRead)
        return parseId3v2(buf)
      }

      // 2. FLAC
      if (
        head[0] === 0x66 &&
        head[1] === 0x4c &&
        head[2] === 0x61 &&
        head[3] === 0x43
      ) {
        // 先读取至多 4 MB 的前置元数据块，覆盖绝大部分含高清封面的 FLAC 文件
        const toRead = Math.min(totalSize, MAX_TAG_READ_BYTES)
        handle.offset = 0
        const buf = await handle.readBytes(toRead)
        return parseFlacMetadata(buf)
      }

      // 3. M4A / MP4：逐个跳过顶层 Box（直接跳过体积庞大的 mdat）定位 moov
      if (readAscii(head, 4, 4) === 'ftyp') {
        let pos = 0
        let guard = 0
        while (pos + 8 <= totalSize && guard++ < 64) {
          handle.offset = pos
          const boxHead = await handle.readBytes(Math.min(16, totalSize - pos))
          if (boxHead.length < 8) break
          let size = readU32BE(boxHead, 0)
          const name = readAscii(boxHead, 4, 4)
          if (size === 1 && boxHead.length >= 16) {
            size = readU32BE(boxHead, 8) * 4294967296 + readU32BE(boxHead, 12)
          } else if (size === 0) {
            size = totalSize - pos
          }
          if (size < 8) break
          if (name === 'moov') {
            if (size <= MAX_TAG_READ_BYTES) {
              handle.offset = pos
              const moovBytes = await handle.readBytes(size)
              return parseMp4Metadata(moovBytes)
            }
            break
          }
          pos += size
        }
      }
    } finally {
      try {
        handle.close()
      } catch {
        /* ignore handle close error */
      }
    }
  } catch {
    /* 任意解析失败静默回落文件名与默认画报封套，绝不阻断导入 */
  }
  return {}
}
