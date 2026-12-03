import { useEffect, useState } from 'react'
import { ConfigProvider } from 'antd'
import antdEnUS from 'antd/locale/en_US'
import antdJaJP from 'antd/locale/ja_JP'
import antdZhCN from 'antd/locale/zh_CN'
import antdZhTW from 'antd/locale/zh_TW'
import type { Locale } from 'antd/es/locale'
import { createTranslator, resolveLocale } from '@savedata-sync/shared'
import type { AppLocale, ResolvedTheme } from '@savedata-sync/shared'
import {
  DESIGN_BUTTON,
  I18nProvider,
  LocalDeviceProvider,
  designTheme,
} from '@savedata-sync/shared/ui'
import { MobileApp } from './app/MobileApp'
import { useAppPreferences } from './app/app-preferences'
import { androidBackButton } from './app/back-button'
import { createMobileLibraryAdapter } from './platform/library-adapter'
import { createMobileSyncAdapter, hasAndroidSyncWork } from './platform/sync-adapter'

const ADAPTER = createMobileLibraryAdapter({ hasSyncWork: hasAndroidSyncWork })
const SYNC = createMobileSyncAdapter(ADAPTER)
const ANTD_LOCALES: Readonly<Record<AppLocale, Locale>> = {
  'zh-CN': antdZhCN,
  'zh-TW': antdZhTW,
  'en-US': antdEnUS,
  'ja-JP': antdJaJP,
}

/** antd 按钮的点击水波不用，移动端所有按钮只有按下遮罩。 */
const NO_WAVE = { disabled: true } as const

function readTheme(): ResolvedTheme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

/** 移动应用的根组件：跟随主题切换 antd 主题，整个应用共用一份游戏库和复制适配器。 */
export function App(): React.JSX.Element {
  const preferences = useAppPreferences()
  const locale = resolveLocale(preferences.locale, navigator.languages)
  // system-theme 已按偏好与系统设置 data-theme；这里只跟随它切换 antd 主题。
  const [resolvedTheme, setResolvedTheme] = useState(readTheme)
  useEffect(() => {
    const observer = new MutationObserver(() => setResolvedTheme(readTheme()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    document.documentElement.lang = locale
    document.title = createTranslator(locale)('app.name')
  }, [locale])
  return (
    <I18nProvider locale={locale}>
      <ConfigProvider
        locale={ANTD_LOCALES[locale]}
        theme={designTheme(resolvedTheme, 'mobile')}
        button={DESIGN_BUTTON}
        wave={NO_WAVE}
      >
        <LocalDeviceProvider device="dialer">
          <MobileApp
            adapter={ADAPTER}
            sync={SYNC}
            isDark={resolvedTheme === 'dark'}
            backButton={androidBackButton}
          />
        </LocalDeviceProvider>
      </ConfigProvider>
    </I18nProvider>
  )
}
