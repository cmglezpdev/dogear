import type { ReactNode } from 'react'
import { Minus, Palette, Plus } from 'lucide-react'
import {
  AppColorSchema,
  AppThemeSchema,
  EpubFontSchema,
  EpubMarginsSchema,
  EpubTypographySchema,
  ReadingThemeSchema,
  type Book,
  type Settings,
} from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ReadingAdjust } from '@/readers/themes'

const fontSizes = EpubTypographySchema.shape.fontSize
const lineHeights = EpubTypographySchema.shape.lineHeight

const appThemes = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const

const appColors = [
  ['olive', 'Olive'],
  ['graphite', 'Graphite'],
  ['rose', 'Rose'],
  ['amber', 'Amber'],
  ['emerald', 'Emerald'],
  ['cyan', 'Cyan'],
  ['blue', 'Blue'],
  ['violet', 'Violet'],
] as const

const readingThemes = [
  ['auto', 'Auto'],
  ['light', 'Light'],
  ['sepia', 'Sepia'],
  ['dark', 'Dark'],
  ['contrast', 'High contrast'],
] as const

const fonts = [
  ['serif', 'Serif'],
  ['sans', 'Sans'],
] as const

const margins = [
  ['narrow', 'Narrow'],
  ['medium', 'Medium'],
  ['wide', 'Wide'],
] as const

interface Props {
  settings: Settings
  // The contrast and brightness the reader shows, which follow a slider while it drags.
  adjust: ReadingAdjust
  // Called on every move with `commit` false, and once on release with `commit` true.
  onAdjust: (adjust: ReadingAdjust, commit: boolean) => void
  // Called when the popover closes.
  onClose: () => void
  // The open book's format, or null in the library and statistics.
  format: Book['format'] | null
  onChange: (settings: Settings) => void
}

export function Appearance({ settings, adjust, onAdjust, onClose, format, onChange }: Props) {
  const { epub } = settings

  const setEpub = (change: Partial<Settings['epub']>): void =>
    onChange({ ...settings, epub: { ...epub, ...change } })

  // Steppers stay inside the schema's range, and lineHeight avoids float drift.
  const stepFontSize = (direction: 1 | -1): void => {
    const next = fontSizes.safeParse(epub.fontSize + direction)

    if (next.success) setEpub({ fontSize: next.data })
  }

  const stepLineHeight = (direction: 1 | -1): void => {
    const next = lineHeights.safeParse(Math.round((epub.lineHeight + direction * 0.05) * 100) / 100)

    if (next.success) setEpub({ lineHeight: next.data })
  }

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Appearance">
              <Palette size={18} />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Appearance</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" aria-label="Appearance settings" className="w-96 text-xs">
        <div className="flex flex-col gap-4">
          {/* App theme */}
          <Section title="App theme">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-label="App theme"
              value={settings.appTheme}
              onValueChange={(value) => {
                const appTheme = AppThemeSchema.safeParse(value)

                if (appTheme.success) onChange({ ...settings, appTheme: appTheme.data })
              }}
            >
              {appThemes.map(([value, label]) => (
                <ToggleGroupItem key={value} value={value}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Section>

          {/* App colour. Each swatch carries data-color, so it draws with its own tokens. */}
          <Section title="Color">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={1}
              className="flex-wrap"
              aria-label="Color"
              value={settings.appColor}
              onValueChange={(value) => {
                const appColor = AppColorSchema.safeParse(value)

                if (appColor.success) onChange({ ...settings, appColor: appColor.data })
              }}
            >
              {appColors.map(([value, label]) => (
                <ToggleGroupItem key={value} value={value}>
                  <span className="swatch" data-color={value} aria-hidden="true" />
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Section>

          {/* Reading theme */}
          {format && (
            <>
              <Separator />
              <Section title="Reading theme">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={1}
                  className="flex-wrap"
                  aria-label="Reading theme"
                  value={settings.readingTheme}
                  onValueChange={(value) => {
                    const readingTheme = ReadingThemeSchema.safeParse(value)

                    if (readingTheme.success)
                      onChange({ ...settings, readingTheme: readingTheme.data })
                  }}
                >
                  {readingThemes.map(([value, label]) => (
                    <ToggleGroupItem key={value} value={value}>
                      {label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>

                <AdjustSlider
                  label="Contrast"
                  value={adjust.contrast}
                  onChange={(contrast, commit) => onAdjust({ ...adjust, contrast }, commit)}
                />

                <AdjustSlider
                  label="Brightness"
                  value={adjust.brightness}
                  onChange={(brightness, commit) => onAdjust({ ...adjust, brightness }, commit)}
                />
              </Section>
            </>
          )}

          {/* Text */}
          {format === 'epub' && (
            <>
              <Separator />
              <Section title="Text">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  aria-label="Font"
                  value={epub.font}
                  onValueChange={(value) => {
                    const font = EpubFontSchema.safeParse(value)

                    if (font.success) setEpub({ font: font.data })
                  }}
                >
                  {fonts.map(([value, label]) => (
                    <ToggleGroupItem key={value} value={value}>
                      {label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>

                <Stepper
                  label="Font size"
                  value={`${epub.fontSize} px`}
                  onStep={stepFontSize}
                  decrease="Decrease font size"
                  increase="Increase font size"
                />

                <Stepper
                  label="Line height"
                  value={epub.lineHeight.toFixed(2)}
                  onStep={stepLineHeight}
                  decrease="Decrease line height"
                  increase="Increase line height"
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Margins</span>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    aria-label="Margins"
                    value={epub.margins}
                    onValueChange={(value) => {
                      const next = EpubMarginsSchema.safeParse(value)

                      if (next.success) setEpub({ margins: next.data })
                    }}
                  >
                    {margins.map(([value, label]) => (
                      <ToggleGroupItem key={value} value={value}>
                        {label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
              </Section>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">{title}</p>
      {children}
    </div>
  )
}

// A 0..1 setting shown as a percentage. It reports each move, then the value the reader let go at.
function AdjustSlider({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number, commit: boolean) => void
}) {
  const percent = Math.round(value * 100)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums" aria-live="polite">
          {percent}%
        </span>
      </div>

      <Slider
        aria-label={label}
        min={0}
        max={100}
        step={1}
        value={[percent]}
        onValueChange={([next]) => onChange(next / 100, false)}
        onValueCommit={([next]) => onChange(next / 100, true)}
      />
    </div>
  )
}

function Stepper({
  label,
  value,
  decrease,
  increase,
  onStep,
}: {
  label: string
  value: string
  decrease: string
  increase: string
  onStep: (direction: 1 | -1) => void
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon-sm" aria-label={decrease} onClick={() => onStep(-1)}>
          <Minus size={14} />
        </Button>
        <span className="w-14 text-center tabular-nums" aria-live="polite">
          {value}
        </span>
        <Button variant="outline" size="icon-sm" aria-label={increase} onClick={() => onStep(1)}>
          <Plus size={14} />
        </Button>
      </div>
    </div>
  )
}
