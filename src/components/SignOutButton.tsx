import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button } from './Button'

type SignOutButtonProps = {
  variant?: 'primary' | 'outline'
  size?: 'sm' | 'md'
}

export function SignOutButton({ variant = 'outline', size = 'md' }: SignOutButtonProps) {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleClick() {
    setPending(true)
    setError(null)
    const result = await signOut()
    setPending(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    navigate('/', { replace: true })
  }

  return (
    <span className="inline-flex flex-col items-start gap-2">
      <Button variant={variant} size={size} onClick={handleClick} disabled={pending}>
        {pending ? 'Logging out…' : 'Log out'}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-coral">
          {error}
        </span>
      )}
    </span>
  )
}
