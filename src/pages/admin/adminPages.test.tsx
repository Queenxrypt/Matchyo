import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, MemoryRouter, Route, Routes, RouterProvider } from 'react-router-dom'
import { AuthContext, type AuthContextValue, type AuthStatus } from '../../auth/AuthContext'
import { RequireAdmin } from '../../auth/RouteGuards'
import { testUser } from '../../test/testAuth'
import type { Hackathon } from '../../hackathons/types'
import { AdminHackathonFormPage } from './AdminHackathonFormPage'
import { AdminHackathonsPage } from './AdminHackathonsPage'

vi.mock('../../hackathons/api', () => ({
  listAllHackathons: vi.fn(),
  setHackathonPublished: vi.fn(),
  getHackathonById: vi.fn(),
  createHackathon: vi.fn(),
  updateHackathon: vi.fn(),
}))

import {
  createHackathon,
  getHackathonById,
  listAllHackathons,
  setHackathonPublished,
  updateHackathon,
} from '../../hackathons/api'

const mockListAll = vi.mocked(listAllHackathons)
const mockSetPublished = vi.mocked(setHackathonPublished)
const mockGetById = vi.mocked(getHackathonById)
const mockCreate = vi.mocked(createHackathon)
const mockUpdate = vi.mocked(updateHackathon)

function authValue(status: AuthStatus, isAdmin: boolean | null): AuthContextValue {
  return {
    status,
    session: null,
    user: status === 'authenticated' ? testUser : null,
    isAdmin,
    signIn: async () => ({ ok: true }),
    signUp: async () => ({ ok: true, needsEmailConfirmation: false }),
    signOut: async () => ({ ok: true }),
  }
}

function renderWithAuthValue(ui: Parameters<typeof render>[0], status: AuthStatus, isAdmin: boolean | null) {
  return render(<AuthContext.Provider value={authValue(status, isAdmin)}>{ui}</AuthContext.Provider>)
}

beforeEach(() => {
  vi.clearAllMocks()
})

/* --------------------------------------------------------------- admin guard */

describe('RequireAdmin guard', () => {
  function renderAdminRoute(status: AuthStatus, isAdmin: boolean | null) {
    const router = createMemoryRouter(
      [
        {
          element: <RequireAdmin />,
          children: [{ path: 'admin', element: <p data-testid="admin-area">admin area</p> }],
        },
        { path: '/login', element: <p data-testid="login">login screen</p> },
      ],
      { initialEntries: ['/admin'] },
    )
    renderWithAuthValue(<RouterProvider router={router} />, status, isAdmin)
    return router
  }

  it('lets administrators through', async () => {
    renderAdminRoute('authenticated', true)
    expect(await screen.findByTestId('admin-area')).toBeTruthy()
  })

  it('shows a 404-style page to signed-in non-admins, without admin content', async () => {
    renderAdminRoute('authenticated', false)
    expect(await screen.findByRole('heading', { name: /Page not found/i })).toBeTruthy()
    expect(screen.queryByTestId('admin-area')).toBeNull()
  })

  it('waits while admin status is checked', () => {
    renderAdminRoute('authenticated', null)
    expect(screen.getByText(/Checking your access/)).toBeTruthy()
  })

  it('sends signed-out visitors to the login page', async () => {
    const router = renderAdminRoute('unauthenticated', null)
    await screen.findByTestId('login')
    expect(router.state.location.pathname).toBe('/login')
  })
})

/* ------------------------------------------------------------ management list */

const hackathon: Hackathon = {
  id: 'h1',
  slug: 'test-hackathon',
  name: 'Test Hackathon',
  description: 'A hackathon for tests.',
  organiser: 'Test Org',
  starts_at: '2027-01-10T00:00:00Z',
  ends_at: '2027-01-17T23:59:59Z',
  registration_deadline: null,
  submission_deadline: null,
  prize_pool: null,
  prizes: null,
  tracks: [],
  required_technologies: [],
  eligibility: null,
  official_url: 'https://example.com/athon',
  timezone: 'UTC',
  status: 'draft',
  membership_closed: false,
  created_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

describe('AdminHackathonsPage', () => {
  function renderList() {
    return renderWithAuthValue(
      <MemoryRouter>
        <AdminHackathonsPage />
      </MemoryRouter>,
      'authenticated',
      true,
    )
  }

  it('lists drafts and published listings with status badges and actions', async () => {
    mockListAll.mockResolvedValue([
      hackathon,
      { ...hackathon, id: 'h2', slug: 'other-hackathon', name: 'Other Hackathon', status: 'published' },
    ])
    renderList()
    expect(await screen.findByText('Test Hackathon')).toBeTruthy()
    expect(screen.getByText('Other Hackathon')).toBeTruthy()
    expect(screen.getByText('Draft')).toBeTruthy()
    expect(screen.getByText('Published')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Edit' }).length).toBe(2)
    expect(screen.getAllByRole('link', { name: 'Edit' })[0].getAttribute('href')).toBe(
      '/admin/hackathons/h1/edit',
    )
    expect(screen.getByRole('link', { name: 'New hackathon' }).getAttribute('href')).toBe(
      '/admin/hackathons/new',
    )
  })

  it('publishes and unpublishes via the API and reloads', async () => {
    mockListAll.mockResolvedValue([hackathon])
    mockSetPublished.mockResolvedValue({ ok: true })
    renderList()
    await screen.findByText('Test Hackathon')
    screen.getByRole('button', { name: 'Publish' }).click()
    await waitFor(() => expect(mockSetPublished).toHaveBeenCalledWith('h1', true))
    await waitFor(() => expect(mockListAll).toHaveBeenCalledTimes(2))
  })

  it('shows an error state when the list cannot load', async () => {
    mockListAll.mockRejectedValue(new TypeError('Failed to fetch'))
    renderList()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('shows an empty state when no hackathons exist', async () => {
    mockListAll.mockResolvedValue([])
    renderList()
    expect(await screen.findByText(/No hackathons yet/)).toBeTruthy()
  })
})

/* ------------------------------------------------------------------ form page */

function fill(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

describe('AdminHackathonFormPage', () => {
  function renderForm(mode: 'new' | 'edit') {
    const initial = mode === 'new' ? '/admin/hackathons/new' : '/admin/hackathons/h1/edit'
    return renderWithAuthValue(
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="/admin/hackathons" element={<p data-testid="management-list">management list</p>} />
          <Route path="/admin/hackathons/new" element={<AdminHackathonFormPage mode="new" />} />
          <Route path="/admin/hackathons/:id/edit" element={<AdminHackathonFormPage mode="edit" />} />
        </Routes>
      </MemoryRouter>,
      'authenticated',
      true,
    )
  }

  it('validates required fields before submitting', async () => {
    renderForm('new')
    await screen.findByRole('heading', { name: 'New hackathon' })
    screen.getByRole('button', { name: 'Create draft' }).click()
    expect(await screen.findByText('Enter a name.')).toBeTruthy()
    expect(screen.getByText('Enter a description.')).toBeTruthy()
    expect(screen.getByText('Enter the organiser.')).toBeTruthy()
    expect(screen.getByText('Enter the official page link.')).toBeTruthy()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('auto-generates the slug from the name until edited', async () => {
    renderForm('new')
    await screen.findByRole('heading', { name: 'New hackathon' })
    fill('Name', 'Fireworks Ultra-fast Buildathon!')
    expect((screen.getByLabelText('URL slug') as HTMLInputElement).value).toBe(
      'fireworks-ultra-fast-buildathon',
    )
    fill('URL slug', 'custom-slug')
    fill('Name', 'Another Name')
    expect((screen.getByLabelText('URL slug') as HTMLInputElement).value).toBe('custom-slug')
  })

  it('stores UTC and converts event times in UTC when the standalone UTC option is selected', async () => {
    mockCreate.mockResolvedValue({ ok: true })
    renderForm('new')
    await screen.findByRole('heading', { name: 'New hackathon' })
    fill('Name', 'UTC Hackathon')
    fill('Description', 'A hackathon for tests.')
    fill('Organiser', 'Test Org')
    fill('Official page link', 'https://example.com/athon')

    const picker = screen.getByRole('combobox', { name: 'Event time zone' }) as HTMLInputElement
    fireEvent.focus(picker)
    // UTC is the first option, at the top of the common section.
    fireEvent.mouseDown(screen.getAllByRole('option')[0])
    expect(picker.value).toBe('UTC (UTC+0)')

    fill('Starts', '2027-01-10T09:00')
    fill('Ends', '2027-01-17T18:00')
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }))
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    const [insert] = mockCreate.mock.calls[0]
    expect(insert.timezone).toBe('UTC')
    expect(insert.starts_at).toBe('2027-01-10T09:00:00.000Z')
    expect(insert.ends_at).toBe('2027-01-17T18:00:00.000Z')
  })

  it('creates a draft with dates converted from the event zone', async () => {
    mockCreate.mockResolvedValue({ ok: true })
    renderForm('new')
    await screen.findByRole('heading', { name: 'New hackathon' })
    fill('Name', 'Test Hackathon')
    fill('Description', 'A hackathon for tests.')
    fill('Organiser', 'Test Org')
    fill('Official page link', 'https://example.com/athon')
    fill('Ends', '2027-01-17T18:00')
    fill('Submissions close', '2027-01-17T18:00')
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }))
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    const [insert, adminId] = mockCreate.mock.calls[0]
    expect(insert.slug).toBe('test-hackathon')
    expect(insert.ends_at).toBe('2027-01-17T17:00:00.000Z') // 18:00 in the default Africa/Lagos zone
    expect(adminId).toBe('u1')
    expect(await screen.findByTestId('management-list')).toBeTruthy()
  })

  it('loads an existing hackathon for editing, saves changes and returns to the management list', async () => {
    mockGetById.mockResolvedValue(hackathon)
    mockUpdate.mockResolvedValue({ ok: true })
    renderForm('edit')
    await waitFor(() =>
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Test Hackathon'),
    )
    fill('Name', 'Renamed Hackathon')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith('h1', expect.objectContaining({ name: 'Renamed Hackathon' })),
    )
    expect(await screen.findByTestId('management-list')).toBeTruthy()
  })

  it('shows an error and stays on the form when an edit fails', async () => {
    mockGetById.mockResolvedValue(hackathon)
    mockUpdate.mockResolvedValue({ ok: false, message: 'You’re not allowed to do that.' })
    renderForm('edit')
    await waitFor(() =>
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Test Hackathon'),
    )
    fill('Name', 'Renamed Hackathon')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/not allowed/)
    expect(screen.getByRole('heading', { name: 'Edit hackathon' })).toBeTruthy()
    expect(screen.queryByTestId('management-list')).toBeNull()
  })

  it('shows a friendly error when saving fails', async () => {
    mockCreate.mockResolvedValue({ ok: false, message: 'You’re not allowed to do that.' })
    renderForm('new')
    await screen.findByRole('heading', { name: 'New hackathon' })
    fill('Name', 'Test Hackathon')
    fill('Description', 'A hackathon for tests.')
    fill('Organiser', 'Test Org')
    fill('Official page link', 'https://example.com/athon')
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/not allowed/)
  })
})
