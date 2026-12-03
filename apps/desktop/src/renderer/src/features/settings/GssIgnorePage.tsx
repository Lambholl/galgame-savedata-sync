import { useEffect, useState } from 'react'
import { Button, Empty } from 'antd'
import { DEFAULT_GSSIGNORE_CONTENT, toShownError, unwrap } from '@savedata-sync/shared'
import type { GssIgnoreWarningCode, ShownError } from '@savedata-sync/shared'
import { GssIgnoreEditor, Notice, useT } from '@savedata-sync/shared/ui'
import { useAppMessage } from '../../app/app-message.ts'
import { useShowFailure } from '../../app/failure-message.ts'
import { FolderOutlined, SaveOutlined } from '@ant-design/icons'

/** {@link GssIgnorePage} 的属性。 */
export interface GssIgnorePageProps {
  /** 是否使用深色编辑主题。 */
  readonly isDark: boolean
}

/** 全局 `.gssignore` 规则编辑页。 */
export function GssIgnorePage({ isDark }: GssIgnorePageProps): React.JSX.Element {
  const t = useT()
  const [appMessage, failureHolder] = useAppMessage()
  const showFailure = useShowFailure(appMessage)
  const [saved, setSaved] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [warning, setWarning] = useState<GssIgnoreWarningCode | null>(null)
  const [loadError, setLoadError] = useState<ShownError | null>(null)
  const [version, setVersion] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let isCurrent = true
    const api = window.desktopGssIgnore
    if (!api) {
      return
    }
    api
      .read()
      .then((result) => {
        const state = unwrap(result)
        if (isCurrent) {
          setSaved(state.content)
          setDraft(state.content)
          setWarning(state.warning)
          setLoadError(null)
        }
      })
      .catch((cause: unknown) => {
        if (isCurrent) {
          const shown = toShownError(cause)
          setLoadError(shown)
          showFailure(shown, t('settings.gssignoreReadFailed'))
        }
      })
      .finally(() => {
        if (isCurrent) {
          setIsLoading(false)
        }
      })
    return () => {
      isCurrent = false
    }
  }, [showFailure, t, version])

  function handleRetry(): void {
    setIsLoading(true)
    setLoadError(null)
    setVersion((value) => value + 1)
  }

  function handleSave(): void {
    const api = window.desktopGssIgnore
    if (!api) {
      return
    }
    setIsSaving(true)
    showFailure(null)
    api
      .save(draft)
      .then((result) => {
        const next = unwrap(result)
        setSaved(next.content)
        setDraft(next.content)
        setWarning(next.warning)
        appMessage.show({
          type: 'success',
          content: t('settings.gssignoreSaved'),
          slot: 'gssignore',
        })
      })
      .catch((cause: unknown) => {
        showFailure(toShownError(cause), t('settings.gssignoreSaveFailed'))
      })
      .finally(() => {
        setIsSaving(false)
      })
  }

  function handleOpenFolder(): void {
    const api = window.desktopGssIgnore
    if (!api) {
      return
    }
    api
      .openFolder()
      .then((result) => {
        unwrap(result)
      })
      .catch((cause: unknown) => {
        showFailure(toShownError(cause), t('settings.gssignoreReadFailed'))
      })
  }

  const isUnavailable = !window.desktopGssIgnore || isLoading

  return (
    <div className="desktop-gssignore-page">
      {failureHolder}
      {warning ? (
        <Notice tone="warning" text={t(`settings.gssignoreWarning.${warning}`)} action={null} />
      ) : null}
      {loadError && saved === null ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('settings.gssignoreReadFailed')}>
          <Button onClick={handleRetry}>{t('common.retry')}</Button>
        </Empty>
      ) : (
        <>
          <GssIgnoreEditor
            value={draft}
            onChange={setDraft}
            isDark={isDark}
            size="expanded"
            placeholder={DEFAULT_GSSIGNORE_CONTENT.trimEnd()}
            disabled={isUnavailable || saved === null || isSaving}
          />
          <div className="desktop-gssignore-actions">
            <span className="desktop-gssignore-note">{t('settings.gssignoreSyntax')}</span>
            <Button
              onClick={handleOpenFolder}
              disabled={!window.desktopGssIgnore || isSaving}
              icon={<FolderOutlined />}
            >
              {t('settings.gssignoreOpenFolder')}
            </Button>
            <Button
              type="primary"
              loading={isSaving}
              disabled={isUnavailable || saved === null || (draft === saved && warning === null)}
              onClick={handleSave}
              icon={<SaveOutlined />}
            >
              {t('common.save')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
