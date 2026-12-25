import { afterEach, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { InboxList } from '@/components/inbox/inbox-list'
import { FinancialDashboard } from '@/components/finances/financial-dashboard'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/app/actions/notifications', () => ({ markAllNotificationsRead: vi.fn(), markNotificationRead: vi.fn() }))
vi.mock('@/app/actions/finances', () => ({}))

afterEach(() => vi.unstubAllEnvs())
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

it('the server never prints a clock time, the browser does', () => {
  const list = <InboxList items={[{ id: '1', text: 'Hello', href: '/x', unread: false, createdAt: '2026-12-25T14:54:00Z' }]} />
  expect(renderToString(list).replace(/<[^>]+>/g, '')).not.toMatch(/\d:54/)
  render(list)
  expect(screen.getByText(/:54/)).toBeInTheDocument()
})

it('an entry keeps its own day west of London', () => {
  vi.stubEnv('TZ', 'America/New_York')
  const entry = { id: 'e1', type: 'income', amount: 10, description: 'Deposit', entry_date: '2026-12-25', category: 'Sales' }
  const props = { entries: [entry], metrics: { totalIncome: 10, totalExpense: 0, netBalance: 10 }, aiInsights: [], workspaceId: 'w', projects: [] }
  render(<FinancialDashboard {...(props as unknown as React.ComponentProps<typeof FinancialDashboard>)} />)
  expect(screen.getByText('Dec 25, 2026')).toBeInTheDocument()
})
