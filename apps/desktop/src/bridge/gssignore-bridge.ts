import { GSSIGNORE_MAX_BYTES, isGssIgnoreState, isOperationResult } from '@savedata-sync/shared'
import type { GssIgnoreState, OperationResult } from '@savedata-sync/shared'

/** 本机全局 `.gssignore` 接口。 */
export interface DesktopGssIgnoreApi {
  /** 读取 `.gssignore` 内容与非阻断警告。 */
  read(): Promise<OperationResult<GssIgnoreState>>
  /** 保存 `.gssignore` 内容。 */
  save(content: string): Promise<OperationResult<GssIgnoreState>>
  /** 打开存放 `.gssignore` 的数据文件夹。 */
  openFolder(): Promise<OperationResult<null>>
}

/** 全局 `.gssignore` 接口的 IPC 通道名。 */
export const GSSIGNORE_CHANNELS = {
  read: 'gssignore:read',
  save: 'gssignore:save',
  openFolder: 'gssignore:openFolder',
} as const

function invalid(): OperationResult<never> {
  return {
    status: 'error',
    error: { code: 'invalid-request', message: '.gssignore 参数或响应无效。', canRetry: false },
  }
}

function isNull(value: unknown): value is null {
  return value === null
}

function utf8ByteLength(value: string): number {
  let count = 0
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    count += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return count
}

/**
 * 用 invoke 创建冻结的 DesktopGssIgnoreApi。
 *
 * @returns invoke 失败或返回格式不对时，对应方法返回 invalid-request 错误结果。
 */
export function createGssIgnoreBridge(
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>,
): DesktopGssIgnoreApi {
  async function callState(
    channel: string,
    args: readonly unknown[],
  ): Promise<OperationResult<GssIgnoreState>> {
    try {
      const result = await invoke(channel, ...args)
      if (isOperationResult(result, isGssIgnoreState)) {
        return result
      }
    } catch {
      /* 无效的 IPC 返回值由外层返回统一的错误结果。 */
    }
    return invalid()
  }
  return Object.freeze({
    read: () => callState(GSSIGNORE_CHANNELS.read, []),
    save: (content: string) =>
      typeof content === 'string' && utf8ByteLength(content) <= GSSIGNORE_MAX_BYTES
        ? callState(GSSIGNORE_CHANNELS.save, [content])
        : Promise.resolve(invalid()),
    openFolder: async () => {
      try {
        const result = await invoke(GSSIGNORE_CHANNELS.openFolder)
        if (isOperationResult(result, isNull)) {
          return result
        }
      } catch {
        /* 无效的 IPC 返回值由外层返回统一的错误结果。 */
      }
      return invalid()
    },
  })
}
