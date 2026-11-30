import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'

const root = document.getElementById('root')

if (!root) throw new Error('Main window not found.')

createRoot(root).render(
  <TooltipProvider>
    <App />
    <Toaster />
  </TooltipProvider>,
)
