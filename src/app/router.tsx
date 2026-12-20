import { createBrowserRouter, type RouteObject } from 'react-router-dom'
import { RedirectIfAuthenticated, RequireAdmin, RequireAuth } from '../auth/RouteGuards'
import { DashboardPage } from '../pages/DashboardPage'
import { HackathonDetailPage } from '../pages/HackathonDetailPage'
import { HackathonsPage } from '../pages/HackathonsPage'
import { InterviewPage } from '../pages/InterviewPage'
import { LandingPage } from '../pages/LandingPage'
import { LoginPage } from '../pages/LoginPage'
import { MatchProfilePage } from '../pages/MatchProfilePage'
import { MatchesPage } from '../pages/MatchesPage'
import { MyHackathonsPage } from '../pages/MyHackathonsPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { ProfileReviewPage } from '../pages/ProfileReviewPage'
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
          // Event-specific interview and profile (participant data; sign-in required).
          { path: 'hackathons/:slug/interview', element: <InterviewPage /> },
          { path: 'hackathons/:slug/profile', element: <ProfileReviewPage /> },
          // Teammate matching (Stage 5): same-hackathon recommendations and their profiles.
          { path: 'hackathons/:slug/matches', element: <MatchesPage /> },
          { path: 'hackathons/:slug/matches/:profileId', element: <MatchProfilePage /> },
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
