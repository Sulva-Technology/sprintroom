import { chainSummary, type ChainDay } from '@/lib/habits'
import { cn } from '@/lib/utils'

/** The last four weeks as squares. Shape as well as colour tells the states apart. */
export function HabitChain({ chain, className }: { chain: ChainDay[]; className?: string }) {
  return (
    <div className={className}>
      <div role="img" aria-label={chainSummary(chain)} className="flex gap-[3px]">
        {chain.map((d) => (
          <span
            key={d.date}
            title={`${d.date}: ${{ done: 'done', missed: 'missed', open: 'today', off: 'not planned' }[d.state]}`}
            className={cn(
              'flex h-3.5 min-w-0 flex-1 items-center justify-center rounded-[4px]',
              d.state === 'done' && 'bg-primary',
              d.state === 'missed' && 'border border-slate-300',
              d.state === 'open' && 'border-2 border-primary',
            )}
          >
            {d.state === 'off' && <span className="h-[3px] w-[3px] rounded-full bg-slate-300" />}
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground" aria-hidden="true">{chainSummary(chain)}</p>
    </div>
  )
}
