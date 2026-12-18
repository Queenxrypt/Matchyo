import { Spinner } from './Spinner'

/** Full-area loading state, e.g. while the stored session is restored. */
export function LoadingScreen({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-1 items-center justify-center gap-3 py-24 text-grey">
      <Spinner />
      <span className="text-sm">{label}…</span>
    </div>
  )
}
