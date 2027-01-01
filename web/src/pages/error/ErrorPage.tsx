import { isRouteErrorResponse, useRouteError } from 'react-router'
import { Button } from '@/components/ui/button'

/** In place of the app when it breaks or the address is wrong. React Router logs the error itself. */
export function ErrorPage() {
  const error = useRouteError()
  const missing = isRouteErrorResponse(error) && error.status === 404
  return (
    <main className="grid h-dvh place-items-center bg-viewport p-3">
      <div role="alert" className="material grid max-w-sm justify-items-start gap-2 p-5 text-sm">
        <h1 className="text-base font-semibold">
          {missing ? 'This page doesn’t exist' : 'Something went wrong'}
        </h1>
        <p className="mb-2 text-muted-foreground">
          {missing
            ? 'Check the address, or go to the scan.'
            : 'Drift stopped working. Reload the page to try again.'}
        </p>
        {missing ? (
          <Button asChild>
            <a href={import.meta.env.BASE_URL}>Open Drift</a>
          </Button>
        ) : (
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
        )}
      </div>
    </main>
  )
}
