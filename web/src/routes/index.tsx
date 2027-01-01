import { createBrowserRouter } from 'react-router'
import { ViewerLayout } from '@/layouts/ViewerLayout'
import { ReviewPage } from '@/pages/review/ReviewPage'

export const router = createBrowserRouter(
  [
    {
      element: <ViewerLayout />,
      children: [{ index: true, element: <ReviewPage /> }],
    },
  ],
  { basename: import.meta.env.BASE_URL },
)
