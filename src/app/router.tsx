import { createBrowserRouter, type RouteObject } from 'react-router-dom'
import { RedirectIfAuthenticated, RequireAdmin, RequireAuth } from '../auth/RouteGuards'
import { DashboardPage } from '../pages/DashboardPage'
import { HackathonDetailPage } from '../pages/HackathonDetailPage'
import { HackathonsPage } from '../pages/HackathonsPage'
import { LandingPage } from '../pages/LandingPage'
import { LoginPage } from '../pages/LoginPage'
import { MyHackathonsPage } from '../pages/MyHackathonsPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { SignupPage } from '../pages/SignupPage'
import { AdminHackathonFormPage } from '../pages/admin/AdminHackathonFormPage'
import { AdminHackathonsPage } from '../pages/admin/AdminHackathonsPage'
import { RootLayout } from './RootLayout'

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <RootLayout />,
    children: [
      { index: true, element: <LandingPage /> },
      // Public discovery: published listings readable signed in or out.
      { path: 'hackathons', element: <HackathonsPage /> },
      { path: 'hackathons/:slug', element: <HackathonDetailPage /> },
      {
        // Public auth screens; signed-in users are redirected away.
        element: <RedirectIfAuthenticated />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'signup', element: <SignupPage /> },
        ],
      },
      {
        // Participant area; requires a signed-in user.
        element: <RequireAuth />,
        children: [
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'my-hackathons', element: <MyHackathonsPage /> },
        ],
      },
      {
        // Internal administration; requires an explicitly granted admin role.
        element: <RequireAdmin />,
        children: [
          { path: 'admin/hackathons', element: <AdminHackathonsPage /> },
          { path: 'admin/hackathons/new', element: <AdminHackathonFormPage mode="new" /> },
          { path: 'admin/hackathons/:id/edit', element: <AdminHackathonFormPage mode="edit" /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export const router = createBrowserRouter(routes)
