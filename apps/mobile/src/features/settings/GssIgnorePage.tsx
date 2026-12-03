import { useEffect, useState } from 'react'
import { Button } from 'antd-mobile'
import { DEFAULT_GSSIGNORE_CONTENT, toShownError, unwrap } from '@savedata-sync/shared'
import type { GssIgnoreWarningCode, ShownError } from '@savedata-sync/shared'
import { GssIgnoreEditor, Notice, useT } from '@savedata-sync/shared/ui'
import { useAppMessage } from '../../app/app-message'
import { useFailureMessage } from '../../app/failure-message'
import { mobileGssIgnore } from '../../platform/gssignore'

/** {@link GssIgnorePage} 的属性。 */
export interface GssIgnorePageProps {
  /** 是否使用深色编辑主题。 */
  readonly isDark: boolean
}

/** 全局 `.gssignore` 规则编辑页。 */
export function GssIgnorePage({ isDark }: GssIgnorePageProps): React.JSX.Element {
  const t = useT()
  const [appMessage, messageHolder] = useAppMessage()
  const [showFailure, failureHolder] = useFailureMessage()
  const [saved, setSaved] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [warning, setWarning] = useState<GssIgnoreWarningCode | null>(null)
  const [loadError, setLoadError] = useState<ShownError | null>(null)
  const [version, setVersion] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let isCurrent = true
    mobileGssIgnore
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
    setIsSaving(true)
    showFailure(null)
    mobileGssIgnore
      .save(draft)
      .then((result) => {
        const next = unwrap(result)
        setSaved(next.content)
        setDraft(next.content)
        setWarning(next.warning)
        showFailure(null)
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

  return (
    <div className="gssignore-page">
      {messageHolder}
      {failureHolder}
      {warning ? (
        <Notice tone="warning" text={t(`settings.gssignoreWarning.${warning}`)} action={null} />
      ) : null}
      {loadError && saved === null ? (
        <div className="empty-state">
          <p>{t('settings.gssignoreReadFailed')}</p>
          <Button size="small" onClick={handleRetry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : (
        <>
          <GssIgnoreEditor
            value={draft}
            onChange={setDraft}
            isDark={isDark}
            size="expanded"
            placeholder={DEFAULT_GSSIGNORE_CONTENT}
            disabled={isLoading || isSaving}
          />
          <div className="gssignore-page-actions">
            <Button
              color="primary"
              block
              loading={isSaving}
              disabled={isLoading || isSaving || draft === saved}
              onClick={handleSave}
            >
              {t('common.save')}
            </Button>
          </div>
          <p className="foot-note">{t('settings.gssignoreSyntax')}</p>
        </>
      )}
    </div>
  )
}
