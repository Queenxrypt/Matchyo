import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithAuth, testUser } from '../test/testAuth'
import { DashboardPage } from './DashboardPage'

vi.mock('../account/api', () => ({
  ensureMyDisplayName: vi.fn(),
  saveMyDisplayName: vi.fn(),
}))
import { ensureMyDisplayName, saveMyDisplayName } from '../account/api'

const mockEnsure = vi.mocked(ensureMyDisplayName)
const mockSave = vi.mocked(saveMyDisplayName)

beforeEach(() => {
  mockEnsure.mockReset()
  mockSave.mockReset()
  mockSave.mockImplementation(async (_id, name) => ({ ok: true, displayName: name.trim() }))
})

const nameInput = () => screen.getByRole('textbox', { name: 'Display name' }) as HTMLInputElement

describe('DashboardPage account identity', () => {
  it('shows the display name as the account identity, never the email or member-since date', async () => {
    mockEnsure.mockResolvedValue('Ada Lovelace')
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy()
    expect(mockEnsure).toHaveBeenCalledWith({ id: 'u1', user_metadata: undefined })
    expect(screen.queryByText(testUser.email!)).toBeNull()
    expect(screen.queryByText(/Member since/)).toBeNull()
    expect(screen.queryByText(/Email/)).toBeNull()
    // Hackathon actions and sign-out are kept.
    expect(screen.getByRole('link', { name: 'Browse hackathons' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'My hackathons' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy()
  })

  it('lets an existing account without a name add one', async () => {
    mockEnsure.mockResolvedValue(null)
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByText(/Add a display name so teammates/)).toBeTruthy()
    fireEvent.change(nameInput(), { target: { value: '  Grace Hopper ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Grace Hopper')).toBeTruthy()
    expect(mockSave).toHaveBeenCalledWith('u1', '  Grace Hopper ')
    expect(screen.queryByRole('textbox', { name: 'Display name' })).toBeNull()
  })

  it('lets a user edit their name, and cancel an edit', async () => {
    mockEnsure.mockResolvedValue('Ada')
    renderWithAuth(<DashboardPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }))
    expect(nameInput().value).toBe('Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Ada')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))
    fireEvent.change(nameInput(), { target: { value: 'Ada L.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Ada L.')).toBeTruthy()
    expect(mockSave).toHaveBeenCalledWith('u1', 'Ada L.')
  })

  it('validates before saving: no blank names, no email addresses', async () => {
    mockEnsure.mockResolvedValue(null)
    renderWithAuth(<DashboardPage />)
    await screen.findByText(/Add a display name/)
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Enter a display name.')).toBeTruthy()
    fireEvent.change(nameInput(), { target: { value: 'ada@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Use a name, not an email address.')).toBeTruthy()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it('keeps the form and shows the message when saving fails', async () => {
    mockEnsure.mockResolvedValue(null)
    mockSave.mockResolvedValueOnce({ ok: false, message: 'Couldn’t save your display name. Please try again.' })
    renderWithAuth(<DashboardPage />)
    await screen.findByText(/Add a display name/)
    fireEvent.change(nameInput(), { target: { value: 'Grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText(/Couldn’t save your display name/)).toBeTruthy()
    expect(nameInput().value).toBe('Grace')
    expect((screen.getByRole('button', { name: 'Save name' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('offers a retry when the name cannot be loaded', async () => {
    mockEnsure.mockRejectedValueOnce(new Error('offline'))
    mockEnsure.mockResolvedValueOnce('Ada')
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByText('Couldn’t load your display name.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByText('Ada')).toBeTruthy())
  })

  it('passes the sign-up name in user metadata to the safety net', async () => {
    mockEnsure.mockResolvedValue('Ada')
    const user = { ...testUser, user_metadata: { display_name: 'Ada' } } as typeof testUser
    renderWithAuth(<DashboardPage />, { user })
    await screen.findByText('Ada')
    expect(mockEnsure).toHaveBeenCalledWith({ id: 'u1', user_metadata: { display_name: 'Ada' } })
  })
})
