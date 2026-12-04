import { useEffect, useMemo } from 'react'
import { createLocalRepo } from './lib/repo/local'
import Planner from './components/Planner'
import { LangProvider } from './state/LangContext'
import { trackVisualViewport } from './lib/viewport'
import './app.css'

export default function App() {
  // 键盘弹出时把「看得见的那块」量给 CSS，弹窗才不会被键盘盖住底部
  useEffect(trackVisualViewport, [])

  const repo = useMemo(() => createLocalRepo(), [])

  return (
    <LangProvider>
      <Planner repo={repo} />
    </LangProvider>
  )
}
