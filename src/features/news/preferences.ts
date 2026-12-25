/** N1 · 本机阅读偏好。正文和个人设置共用同一来源，避免返回读页重置。 */
import { create } from 'zustand'
import { value, persist } from '@/data/library'
import { toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { clampSize, readPrefs, type ReaderTheme } from './model'

type Prefs = { size: number; theme: ReaderTheme }
type ReaderSettings = Prefs & {
  setSize: (size: number) => void
  setTheme: (theme: ReaderTheme) => void
}

function loadPrefs(): Prefs {
  try {
    return readPrefs(value('readerPrefs'))
  } catch {
    return readPrefs()
  }
}

/** 写入受限时本次阅读仍可调节，并明确告知设置无法持久化。 */
export const useReaderSettings = create<ReaderSettings>((set, get) => {
  function change(prefs: Prefs) {
    if (get().theme === prefs.theme && get().size === prefs.size) return
    set(prefs)
    try {
      persist('readerPrefs', JSON.stringify({ version: 1, ...prefs }))
    } catch {
      toast.show({ title: w.writeError, tone: 'error' })
    }
  }
  return {
    ...loadPrefs(),
    setSize: size => change({ theme: get().theme, size: clampSize(size) }),
    setTheme: theme => change({ theme, size: get().size }),
  }
})
