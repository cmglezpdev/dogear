import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-stone-800 text-white hover:bg-stone-700 dark:bg-stone-200 dark:text-stone-900',
        ghost: 'hover:bg-stone-200/70 dark:hover:bg-stone-700',
        outline:
          'border border-stone-300 hover:bg-stone-100 dark:border-stone-600 dark:hover:bg-stone-800',
      },
      size: { default: 'h-10 px-4', icon: 'h-9 w-9' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)
function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      data-slot="button"
      className={twMerge(clsx(buttonVariants({ variant, size, className })))}
      {...props}
    />
  )
}
export { Button }
