import { createBrowserRouter } from 'react-router'
import { takeInvite } from '@/hooks/useAuthentication'
import { ViewerLayout } from '@/layouts/ViewerLayout'
import { ReviewPage } from '@/pages/review/ReviewPage'

takeInvite()

export const router = createBrowserRouter(
  [
    {
      element: <ViewerLayout />,
      children: [{ index: true, element: <ReviewPage /> }],
    },
  ],
  { basename: import.meta.env.BASE_URL },
)
