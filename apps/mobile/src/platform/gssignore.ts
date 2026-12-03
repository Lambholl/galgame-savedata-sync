import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  GSSIGNORE_MAX_BYTES,
  isGssIgnoreState,
  isOperationResult,
  nonRetryableError,
} from '@savedata-sync/shared'
import type { GssIgnoreState, OperationErrorCode, OperationResult } from '@savedata-sync/shared'

/** 全局 `.gssignore` 的原生插件；方法说明见 {@link MobileGssIgnoreApi}。 */
interface GssIgnoreNativePlugin {
  read(): Promise<unknown>
  save(options: { content: string }): Promise<unknown>
}

/** 本机全局 `.gssignore` 接口。所有失败以错误结果返回。 */
export interface MobileGssIgnoreApi {
  /** 读取外部应用专属目录下的 `.gssignore` 文本与非阻断警告。 */
  read(): Promise<OperationResult<GssIgnoreState>>
  /** 保存 `.gssignore` 文本；UTF-8 编码超过 GSSIGNORE_MAX_BYTES 时返回 resource-limit 错误。 */
  save(content: string): Promise<OperationResult<GssIgnoreState>>
}

const NATIVE =
  Capacitor.getPlatform() === 'android' ? registerPlugin<GssIgnoreNativePlugin>('GssIgnore') : null

function fail(code: OperationErrorCode, message: string): OperationResult<never> {
  return { status: 'error', error: nonRetryableError(code, message) }
}

async function callState(
  run: (plugin: GssIgnoreNativePlugin) => Promise<unknown>,
): Promise<OperationResult<GssIgnoreState>> {
  if (!NATIVE) {
    return fail('unsupported-operation', 'Global .gssignore storage requires Android.')
  }
  try {
    const result = await run(NATIVE)
    if (isOperationResult(result, isGssIgnoreState)) {
      return result
    }
    return fail('invalid-request', 'Invalid .gssignore plugin response.')
  } catch (cause) {
    return fail(
      'io-failure',
      cause instanceof Error && cause.message
        ? cause.message
        : 'The .gssignore plugin call failed.',
    )
  }
}

/** 移动端全局 `.gssignore` 接口。 */
export const mobileGssIgnore: MobileGssIgnoreApi = {
  read: () => callState((plugin) => plugin.read()),
  save(content: string): Promise<OperationResult<GssIgnoreState>> {
    if (new TextEncoder().encode(content).byteLength > GSSIGNORE_MAX_BYTES) {
      return Promise.resolve(
        fail('resource-limit', 'The .gssignore content exceeds the maximum allowed size.'),
      )
    }
    return callState((plugin) => plugin.save({ content }))
  },
}
