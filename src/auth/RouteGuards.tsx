import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { LoadingScreen } from '../components/LoadingScreen'
import { NotAvailablePage } from '../pages/NotAvailablePage'
import { useAuth } from './AuthContext'
import { redirectFromState, type RedirectState } from './redirect'

/**
 * Renders child routes only for signed-in users. Anyone else is sent to /login,
 * remembering where they were going so they return there after logging in.
 *
 * This is a UX boundary, not a security one: data access is enforced by
 * Supabase Row Level Security.
 */
export function RequireAuth() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <LoadingScreen label="Checking your session" />
  if (status !== 'authenticated') {
    const state: RedirectState = { from: location.pathname + location.search + location.hash }
    return <Navigate to="/login" replace state={state} />
  }
  return <Outlet />
}

/** Keeps signed-in users off the login and sign-up screens. */
export function RedirectIfAuthenticated() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <LoadingScreen label="Checking your session" />
  if (status === 'authenticated') return <Navigate to={redirectFromState(location.state)} replace />
  return <Outlet />
}

/**
 * Renders child routes only for Matchyo administrators. Non-admins see a plain
 * "not available" page, never the admin controls. Authorisation itself is
 * enforced by Row Level Security, not by this guard.
 */
export function RequireAdmin() {
  const { status, isAdmin } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <LoadingScreen label="Checking your session" />
  if (status !== 'authenticated') {
    const state: RedirectState = { from: location.pathname + location.search + location.hash }
    return <Navigate to="/login" replace state={state} />
  }
  if (isAdmin === null) return <LoadingScreen label="Checking your access" />
  if (!isAdmin) return <NotAvailablePage />
  return <Outlet />
}
