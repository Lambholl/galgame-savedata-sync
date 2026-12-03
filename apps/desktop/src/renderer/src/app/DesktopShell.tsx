import type { ReactNode } from 'react'
import { Button, ConfigProvider, Menu } from 'antd'
import antdEnUS from 'antd/locale/en_US'
import antdJaJP from 'antd/locale/ja_JP'
import antdZhCN from 'antd/locale/zh_CN'
import antdZhTW from 'antd/locale/zh_TW'
import type { Locale } from 'antd/es/locale'
import { DESIGN_BUTTON, designTheme, useLocale, useT } from '@savedata-sync/shared/ui'
import { APP_VERSION } from '@savedata-sync/shared'
import type { AppLocale } from '@savedata-sync/shared'
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  DesktopOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import appLogo from '../../../../../../assets/app-logo.webp'
import { isRootPage } from './navigation.ts'
import type { Page } from './navigation.ts'
import type { ResolvedTheme } from '@savedata-sync/shared'

const NAV = [
  { key: 'devices', label: 'nav.devices', icon: <DesktopOutlined /> },
  { key: 'games', label: 'nav.games', icon: <AppstoreOutlined /> },
  { key: 'settings', label: 'nav.settings', icon: <SettingOutlined /> },
] as const

const FILL: readonly Page[] = ['transfer', 'gssignore']

const ANTD_LOCALES: Readonly<Record<AppLocale, Locale>> = {
  'zh-CN': antdZhCN,
  'zh-TW': antdZhTW,
  'en-US': antdEnUS,
  'ja-JP': antdJaJP,
}

/** 桌面窗口的框架：主题和语言、侧边导航、标题栏和页面内容区。 */
export function DesktopShell({
  theme: resolvedTheme,
  page,
  title,
  gameName,
  hasBack,
  headerAction,
  dialogs,
  onBack,
  onNavigate,
  children,
}: {
  readonly theme: ResolvedTheme
  readonly page: Page
  readonly title: string
  readonly gameName: string | null
  /** 有来源页时显示返回按钮。 */
  readonly hasBack: boolean
  /** 标题栏右侧的页面操作（如传输页的游戏设置、备份入口）。 */
  readonly headerAction: ReactNode
  readonly dialogs: ReactNode
  readonly onBack: () => void
  readonly onNavigate: (page: Page) => void
  readonly children: ReactNode
}): React.JSX.Element {
  const activeNav = page === 'devices' || page === 'settings' ? page : 'games'
  const isDark = resolvedTheme === 'dark'
  const t = useT()
  const locale = useLocale()
  return (
    <ConfigProvider
      locale={ANTD_LOCALES[locale]}
      theme={designTheme(resolvedTheme, 'desktop')}
      button={DESIGN_BUTTON}
    >
      <div className={`library-app library-desktop ${isDark ? 'library-dark' : ''}`}>
        <aside className="library-sidebar">
          <div className="library-brand">
            <img src={appLogo} alt="" width={128} height={128} />
            <span>{t('app.name')}</span>
          </div>
          <Menu
            mode="inline"
            selectedKeys={[activeNav]}
            items={NAV.map((item) => ({ ...item, label: t(item.label) }))}
            onClick={({ key }) => onNavigate(key as Page)}
          />
          <small>
            v<span className="ss-copyable">{APP_VERSION}</span>
          </small>
        </aside>
        <div className="library-surface">
          <header className="library-header">
            {hasBack ? (
              <Button
                type="text"
                className="library-back"
                aria-label={t('nav.back')}
                icon={<ArrowLeftOutlined />}
                onClick={onBack}
              />
            ) : null}
            <div className="library-header-title">
              <h1>{title}</h1>
              {/* 游戏设置页正文就是可编辑的游戏名，不在标题下重复。 */}
              {gameName && !isRootPage(page) && page !== 'task' && page !== 'edit' ? (
                <p>{gameName}</p>
              ) : null}
            </div>
            {headerAction ? <div className="library-header-actions">{headerAction}</div> : null}
          </header>
          {/* 铺满窗口高度的页面：正文不整体滚动，由内部主区域各自伸缩或滚动。 */}
          <main className={`library-main${FILL.includes(page) ? ' is-fill' : ''}`}>
            <div className="library-stack">{children}</div>
          </main>
        </div>
      </div>
      {dialogs}
    </ConfigProvider>
  )
}
