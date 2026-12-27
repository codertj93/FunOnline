/**
 * N1 · 本机阅读偏好存储（src/features/news/preferences.ts）
 *
 * 契约说明（PV01 / E03 / E22）：
 * - 正文、排版面板与个人设置共用同一 Zustand 来源，持久化 version: 2（支持 auto/white/warm/night）；
 * - 写入失败时记入固定白名单故障码 prefsWrite 并弹出错误提示，不静默吞错；
 * - 暴露 migratedFromLegacyWhite 与 dismissMigrationHint，用于在排版面板内提供一次性旧版 white→auto 迁移说明。
 */
import { create } from 'zustand'
import { value, persist } from '@/data/library'
import { recordFault } from '@/platform/diagnostics'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import {
  clampSize,
  readPrefsWithMeta,
  type ParsedReaderPrefs,
  type ReaderTheme,
} from './model'

type Prefs = { size: number; theme: ReaderTheme }
type ReaderSettings = Prefs & {
  migratedFromLegacyWhite: boolean
  setSize: (size: number) => void
  setTheme: (theme: ReaderTheme) => void
  dismissMigrationHint: () => void
}

function loadPrefs(): ParsedReaderPrefs {
  try {
    return readPrefsWithMeta(value('readerPrefs'))
  } catch {
    return readPrefsWithMeta()
  }
}

/** 写入受限时本次阅读仍可调节，但按 prefsWrite 记账并明确告知设置无法持久化。 */
export const useReaderSettings = create<ReaderSettings>((set, get) => {
  function writeV2(prefs: Prefs, silentError = false): boolean {
    try {
      persist('readerPrefs', JSON.stringify({ version: 2, ...prefs }))
      return true
    } catch {
      recordFault('prefsWrite')
      if (!silentError) {
        toast.show({ title: w.writeError, tone: 'error' })
      }
      return false
    }
  }

  function change(prefs: Prefs, clearMigration = false) {
    const state = get()
    if (
      state.theme === prefs.theme &&
      state.size === prefs.size &&
      (!clearMigration || !state.migratedFromLegacyWhite)
    ) {
      return
    }
    set(
      clearMigration
        ? { ...prefs, migratedFromLegacyWhite: false }
        : prefs,
    )
    writeV2(prefs)
  }

  return {
    ...loadPrefs(),
    setSize: (size) => change({ theme: get().theme, size: clampSize(size) }),
    setTheme: (theme) => change({ theme, size: get().size }, true),
    dismissMigrationHint: () => {
      const { theme, size, migratedFromLegacyWhite } = get()
      if (!migratedFromLegacyWhite) return
      set({ migratedFromLegacyWhite: false })
      // 同步落盘 v2，避免下次冷启重复展示一次性迁移提示
      writeV2({ theme, size }, true)
    },
  }
})
