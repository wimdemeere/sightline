import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";

const buttonStyles = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        solid: "bg-accent text-ink transition-[background-color] duration-150 ease-out hover:bg-accent/90",
        quiet: "bg-surface-2 text-fg transition-[background-color] duration-150 ease-out hover:bg-line",
        ghost: "text-muted transition-[background-color,color] duration-150 ease-out hover:bg-surface-2 hover:text-fg",
        record: "bg-record text-fg transition-[background-color] duration-150 ease-out hover:bg-record/90",
        active: "bg-accent/15 text-accent",
      },
      size: {
        sm: "h-9 px-2.5 text-sm",
        md: "h-11 px-3 text-sm",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "quiet", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles>) {
  return <button type={type} className={cn(buttonStyles({ variant, size }), className)} {...props} />;
}
