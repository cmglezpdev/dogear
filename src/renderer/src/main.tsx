import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { defaultSettings, type Settings } from '@shared/contracts'
import { App } from './App'
import './style.css'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { applyAppColor } from './settings/appColor'

const root = document.getElementById('root')

if (!root) throw new Error('Main window not found.')

// The saved colour is set before the first React render, so no frame shows another colour.
async function start(root: HTMLElement): Promise<void> {
  let settings: Settings = defaultSettings
  let failure = ''

  try {
    settings = await window.dogear.getSettings()
  } catch (error) {
    failure = `Could not load your settings. ${String(error)}`
  }

  applyAppColor(settings.appColor)

  createRoot(root).render(
    <TooltipProvider>
      <App initialSettings={settings} />
      {/* Above the EPUB page buttons, level with the timer. */}
      <Toaster offset={{ bottom: 78 }} />
    </TooltipProvider>,
  )

  if (failure) toast.error(failure)
}

void start(root)
