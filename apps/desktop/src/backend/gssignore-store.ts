import { randomUUID } from 'node:crypto'
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import {
  DEFAULT_GSSIGNORE_CONTENT,
  EMPTY_GSSIGNORE_MATCHER,
  GSSIGNORE_MAX_BYTES,
  createGssIgnoreMatcher,
  decodeGssIgnoreBytes,
} from '@savedata-sync/shared'
import type { GssIgnoreMatcher, GssIgnoreState, GssIgnoreWarningCode } from '@savedata-sync/shared'
import { HttpOperationError } from './http-errors.ts'

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

/**
 * 全局 `.gssignore` 普通文本文件存储。
 *
 * 目标为目录、超过 {@link GSSIGNORE_MAX_BYTES}、不可读或含非法 UTF-8 字节时记录警告并按空规则或容错解码处理。
 */
export class GssIgnoreStore {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  /** 仅在文件不存在时按 {@link DEFAULT_GSSIGNORE_CONTENT} 创建默认文件；写入失败时记录警告。 */
  async ensureDefault(): Promise<void> {
    try {
      await writeFile(this.file, DEFAULT_GSSIGNORE_CONTENT, { encoding: 'utf8', flag: 'wx' })
    } catch (error) {
      if (hasErrorCode(error, 'EEXIST')) {
        return
      }
      console.warn('Failed to initialize default .gssignore file', error)
    }
  }

  /**
   * 读取全局 `.gssignore` 文本与非阻断警告；文件缺失时返回空文本，路径异常或超限时记录警告并返回空文本与对应警告码。
   */
  async read(): Promise<GssIgnoreState> {
    try {
      const stats = await lstat(this.file)
      if (stats.isDirectory()) {
        console.warn('Global .gssignore path is a directory; ignoring rules.')
        return { content: '', warning: 'is-directory' }
      }
      if (!stats.isFile()) {
        console.warn('Global .gssignore path is not a regular file; ignoring rules.')
        return { content: '', warning: 'unreadable' }
      }
      if (stats.size > GSSIGNORE_MAX_BYTES) {
        console.warn('Global .gssignore file exceeds size limit; ignoring rules.')
        return { content: '', warning: 'too-large' }
      }
      const bytes = await readFile(this.file)
      if (bytes.byteLength > GSSIGNORE_MAX_BYTES) {
        console.warn('Global .gssignore file exceeds size limit; ignoring rules.')
        return { content: '', warning: 'too-large' }
      }
      return { content: decodeGssIgnoreBytes(bytes), warning: null }
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return { content: '', warning: null }
      }
      console.warn('Failed to read global .gssignore file; ignoring rules.', error)
      return { content: '', warning: 'unreadable' }
    }
  }

  /** 加载并编译当前 `.gssignore` 路径匹配器；读取出现警告或内容为空时返回 {@link EMPTY_GSSIGNORE_MATCHER}。 */
  async loadMatcher(): Promise<{
    readonly matcher: GssIgnoreMatcher
    readonly warning: GssIgnoreWarningCode | null
  }> {
    const state = await this.read()
    if (state.warning !== null || state.content.length === 0) {
      return { matcher: EMPTY_GSSIGNORE_MATCHER, warning: state.warning }
    }
    return { matcher: createGssIgnoreMatcher(state.content), warning: null }
  }

  /**
   * 原子保存全局 `.gssignore` 文本。
   *
   * @throws HttpOperationError content 编码超过 GSSIGNORE_MAX_BYTES、目标不是普通文件或写入失败时抛出。
   */
  async save(content: string): Promise<GssIgnoreState> {
    if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > GSSIGNORE_MAX_BYTES) {
      throw new HttpOperationError(
        'resource-limit',
        'The .gssignore content exceeds the maximum allowed size.',
      )
    }
    try {
      const existing = await lstat(this.file)
      if (!existing.isFile()) {
        throw new HttpOperationError(
          'io-failure',
          'The global .gssignore path is occupied by a directory or non-regular entry.',
        )
      }
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT')) {
        if (error instanceof HttpOperationError) {
          throw error
        }
        throw new HttpOperationError('io-failure', 'Could not inspect the .gssignore file.', error)
      }
    }
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' })
      await rename(temporary, this.file)
      return { content, warning: null }
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw new HttpOperationError('io-failure', 'Could not save the .gssignore file.', error)
    }
  }
}
