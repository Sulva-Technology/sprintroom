import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CreateProjectDialog } from '@/app/dashboard/projects/create-project-dialog'

const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace }) }))
vi.mock('@/app/actions/projects', () => ({ createProject: vi.fn() }))

it('opens when "+" is pressed while already on the Projects page, and can be pressed again', () => {
  const { rerender } = render(<CreateProjectDialog defaultOpen={false} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  rerender(<CreateProjectDialog defaultOpen />) // ?new=true arrives without a remount
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(replace).toHaveBeenCalledWith('/dashboard/projects', { scroll: false })
})
