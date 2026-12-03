import { GSSIGNORE_CHANNELS } from '../bridge/gssignore-bridge.ts'
import type { ChannelRegistry } from './channel-registry.ts'
import type { GssIgnoreStore } from './gssignore-store.ts'
import { HttpOperationError, toHttpError } from './http-errors.ts'

/**
 * 注册全局 `.gssignore` 读写与打开所在目录的通道处理函数。
 *
 * @returns 移除这些处理函数的函数。
 */
export function registerGssIgnoreIpc(
  ipc: ChannelRegistry,
  store: GssIgnoreStore,
  openFolder: () => Promise<void>,
): () => void {
  ipc.handle(GSSIGNORE_CHANNELS.read, async (...args: unknown[]) => {
    try {
      if (args.length) {
        throw new HttpOperationError(
          'invalid-request',
          'The .gssignore request parameters are invalid.',
        )
      }
      return { status: 'success', value: await store.read() }
    } catch (error) {
      return { status: 'error', error: toHttpError(error).operationError }
    }
  })
  ipc.handle(GSSIGNORE_CHANNELS.save, async (...args: unknown[]) => {
    try {
      const content = args[0]
      if (args.length !== 1 || typeof content !== 'string') {
        throw new HttpOperationError('invalid-request', 'The .gssignore content is invalid.')
      }
      return { status: 'success', value: await store.save(content) }
    } catch (error) {
      return { status: 'error', error: toHttpError(error).operationError }
    }
  })
  ipc.handle(GSSIGNORE_CHANNELS.openFolder, async (...args: unknown[]) => {
    try {
      if (args.length) {
        throw new HttpOperationError(
          'invalid-request',
          'The .gssignore request parameters are invalid.',
        )
      }
      await openFolder()
      return { status: 'success', value: null }
    } catch (error) {
      return { status: 'error', error: toHttpError(error).operationError }
    }
  })
  return () => {
    for (const channel of Object.values(GSSIGNORE_CHANNELS)) {
      ipc.removeHandler(channel)
    }
  }
}
