'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { mobileNavItems, isNavActive } from '@/lib/navigation'

export function MobileNav() {
  const pathname = usePathname()
  const navItems = mobileNavItems()

  return (
    <div className="md:hidden fixed bottom-0 left-0 right-0 h-16 border-t border-border/40 bg-white/80 backdrop-blur-xl supports-[backdrop-filter]:bg-white/60 z-30 pb-safe">
      <nav className="flex items-center justify-around h-full px-2">
        {navItems.map((item) => {
          const Icon = item.icon
          const isActive = isNavActive(pathname, item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center w-full h-full space-y-1 text-muted-foreground hover:text-foreground transition-colors",
                isActive && "text-primary"
              )}
            >
              <div className={cn(
                "flex items-center justify-center w-12 h-8 rounded-full transition-colors",
                isActive ? "bg-primary/10 text-primary" : "text-muted-foreground"
              )}>
                <Icon className={cn("w-5 h-5", isActive ? "stroke-[2.5px]" : "stroke-[2px]")} />
              </div>
              <span className={cn("text-xs font-medium leading-none", isActive ? "text-primary font-semibold" : "")}>{item.label}</span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
