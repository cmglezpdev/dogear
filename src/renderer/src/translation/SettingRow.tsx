import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'

interface Props {
  label: string
  // The id of the input that the label names.
  input?: string
  description: ReactNode
  error?: string
  children: ReactNode
}

export function SettingRow({ label, input, description, error, children }: Props) {
  return (
    <div className="grid gap-3 py-3.5">
      <div className="flex items-center justify-between gap-6">
        <div className="grid gap-1">
          {input ? (
            <Label htmlFor={input} className="leading-normal">
              {label}
            </Label>
          ) : (
            <span className="font-medium">{label}</span>
          )}
          <div id={input && `${input}-hint`} className="text-muted-foreground">
            {description}
          </div>
        </div>

        <div className="flex w-84 shrink-0 items-center justify-end gap-2">{children}</div>
      </div>

      {error && (
        <Alert variant="destructive" id={input && `${input}-error`} className="px-3 py-2">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
