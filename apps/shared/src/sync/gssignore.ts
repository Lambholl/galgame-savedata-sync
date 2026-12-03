import ignore from 'ignore'

/** 全局排除规则的文件名。 */
export const GSSIGNORE_FILE_NAME = '.gssignore'

/** 全局排除规则文件的最大字节数。 */
export const GSSIGNORE_MAX_BYTES = 64 * 1024

/** 首次创建全局 `.gssignore` 文件时的默认内容。 */
export const DEFAULT_GSSIGNORE_CONTENT = '.nomedia\n'

/** 读取全局 `.gssignore` 文件时可能出现的非阻断警告码。 */
export type GssIgnoreWarningCode = 'is-directory' | 'too-large' | 'unreadable'

/** 全局 `.gssignore` 文件的读取结果，包含文本内容与非阻断警告。 */
export interface GssIgnoreState {
  readonly content: string
  readonly warning: GssIgnoreWarningCode | null
}

/** 全局 `.gssignore` 路径匹配器。 */
export interface GssIgnoreMatcher {
  /** 判断相对于存档根目录的路径条目是否应被排除。 */
  isIgnored(path: readonly string[], kind: 'file' | 'directory'): boolean
}

const WARNING_CODES: readonly GssIgnoreWarningCode[] = ['is-directory', 'too-large', 'unreadable']

/** 校验警告码是否为已知取值。 */
export function isGssIgnoreWarningCode(value: unknown): value is GssIgnoreWarningCode {
  return WARNING_CODES.some((code) => code === value)
}

/** 校验全局 `.gssignore` 的读取结果结构。 */
export function isGssIgnoreState(value: unknown): value is GssIgnoreState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const keys = Object.keys(value)
  if (keys.length !== 2 || !('content' in value) || !('warning' in value)) {
    return false
  }
  if (typeof value.content !== 'string') {
    return false
  }
  return value.warning === null || isGssIgnoreWarningCode(value.warning)
}

function isContinuation(byte: number | undefined): byte is number {
  return byte !== undefined && (byte & 0xc0) === 0x80
}

/** 按容错 UTF-8 解码 `.gssignore` 原始字节流，将非法 UTF-8 字节序列替换为 U+FFFD。 */
export function decodeGssIgnoreBytes(bytes: Uint8Array): string {
  let result = ''
  let index = 0
  while (index < bytes.length) {
    const b0 = bytes[index]
    if (b0 === undefined) {
      break
    }
    if (b0 < 0x80) {
      result += String.fromCharCode(b0)
      index += 1
      continue
    }
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      const b1 = bytes[index + 1]
      if (isContinuation(b1)) {
        result += String.fromCodePoint(((b0 & 0x1f) << 6) | (b1 & 0x3f))
        index += 2
        continue
      }
      result += '\uFFFD'
      index += 1
      continue
    }
    if (b0 >= 0xe0 && b0 <= 0xef) {
      const b1 = bytes[index + 1]
      const b2 = bytes[index + 2]
      const isSecondValid =
        b1 !== undefined &&
        (b0 === 0xe0
          ? b1 >= 0xa0 && b1 <= 0xbf
          : b0 === 0xed
            ? b1 >= 0x80 && b1 <= 0x9f
            : isContinuation(b1))
      if (isSecondValid && isContinuation(b2)) {
        result += String.fromCodePoint(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f))
        index += 3
        continue
      }
      result += '\uFFFD'
      index += isSecondValid ? 2 : 1
      continue
    }
    if (b0 >= 0xf0 && b0 <= 0xf4) {
      const b1 = bytes[index + 1]
      const b2 = bytes[index + 2]
      const b3 = bytes[index + 3]
      const isSecondValid =
        b1 !== undefined &&
        (b0 === 0xf0
          ? b1 >= 0x90 && b1 <= 0xbf
          : b0 === 0xf4
            ? b1 >= 0x80 && b1 <= 0x8f
            : isContinuation(b1))
      if (isSecondValid && isContinuation(b2) && isContinuation(b3)) {
        result += String.fromCodePoint(
          ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f),
        )
        index += 4
        continue
      }
      result += '\uFFFD'
      if (!isSecondValid) {
        index += 1
      } else if (!isContinuation(b2)) {
        index += 2
      } else {
        index += 3
      }
      continue
    }
    result += '\uFFFD'
    index += 1
  }
  return result
}

/** 不排除任何条目的空匹配器。 */
export const EMPTY_GSSIGNORE_MATCHER: GssIgnoreMatcher = {
  isIgnored: (): boolean => false,
}

/**
 * 从全局 `.gssignore` 文本构造遵循 gitignore(5) 语法的区分大小写路径匹配器。
 */
export function createGssIgnoreMatcher(content: string): GssIgnoreMatcher {
  if (content.length === 0) {
    return EMPTY_GSSIGNORE_MATCHER
  }
  const matcher = ignore({ ignorecase: false }).add(content)
  return {
    isIgnored(path: readonly string[], kind: 'file' | 'directory'): boolean {
      if (path.length === 0) {
        return false
      }
      const relativePath = path.join('/')
      const target = kind === 'directory' ? `${relativePath}/` : relativePath
      try {
        return matcher.ignores(target)
      } catch {
        // ignore 库对无法识别为合法相对路径的输入会抛出异常；遇到此类条目时视为不匹配。
        return false
      }
    },
  }
}
