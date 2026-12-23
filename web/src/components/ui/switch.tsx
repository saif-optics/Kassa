"use client"

import * as React from "react"
import { cn } from "cn"
import { Switch as SwitchPrimitive } from "radix-ui"

function Switch({
  className,
  size = "default",
  tap,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
  /** на телефоне область нажатия 40 px по высоте и ширине, видимый размер не меняется */
  tap?: boolean
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      data-tap={tap ? "" : undefined}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-[color,background-color,border-color,outline-color,box-shadow,opacity] outline-none group-has-[:focus-visible]/field-label:border-transparent group-has-[:focus-visible]/field-label:ring-0 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-[18.4px] data-[size=default]:w-[32px] max-sm:data-[size=default]:h-6 max-sm:data-[size=default]:w-11 data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 data-disabled:cursor-not-allowed data-disabled:opacity-50 max-sm:data-tap:h-10! max-sm:data-tap:bg-transparent! max-sm:data-tap:before:absolute max-sm:data-tap:before:top-1/2 max-sm:data-tap:before:left-1/2 max-sm:data-tap:before:-translate-x-1/2 max-sm:data-tap:before:-translate-y-1/2 max-sm:data-tap:before:rounded-full max-sm:data-tap:before:h-6 max-sm:data-tap:before:w-11 max-sm:data-tap:data-[size=sm]:w-10! max-sm:data-tap:data-[size=sm]:before:h-[14px] max-sm:data-tap:data-[size=sm]:before:w-[24px] max-sm:data-tap:data-checked:before:bg-primary max-sm:data-tap:data-unchecked:before:bg-input",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none relative z-10 block max-sm:group-data-[tap]/switch:group-data-[size=sm]/switch:ml-2 rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-4 max-sm:group-data-[size=default]/switch:size-5 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] dark:data-checked:bg-primary-foreground group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
