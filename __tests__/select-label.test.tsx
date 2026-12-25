import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

it('a closed select shows the label of its value, not the value itself', () => {
  render(
    <Select defaultValue="all">
      <SelectTrigger aria-label="Type"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All types</SelectItem>
        {['income', 'expense'].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
      </SelectContent>
    </Select>,
  )
  expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('All types')
})
