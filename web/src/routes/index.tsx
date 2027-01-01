import { createBrowserRouter } from 'react-router'
import { takeInvite } from '@/hooks/useAuthentication'
import { ViewerLayout } from '@/layouts/ViewerLayout'
import { ErrorPage } from '@/pages/error/ErrorPage'
import { ReviewPage } from '@/pages/review/ReviewPage'

takeInvite()

export const router = createBrowserRouter(
  [
    {
      element: <ViewerLayout />,
      errorElement: <ErrorPage />,
      children: [{ index: true, element: <ReviewPage /> }],
    },
  ],
  { basename: import.meta.env.BASE_URL },
)
