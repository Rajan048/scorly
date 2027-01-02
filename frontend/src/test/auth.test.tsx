import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../services/api'
import { AuthProvider } from '../context/AuthContext'
import { ToastProvider } from '../context/ToastContext'
import Login from '../pages/Login'
import ChangePassword from '../pages/ChangePassword'
import { isStrongPassword } from '../lib/format'

const ok = (data: unknown) => ({ data: { success: true, data, requestId: 'test-request' } })

function renderAuth(initialPath: string, element: React.ReactNode) {
  return render(
    <ToastProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="*" element={element} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </ToastProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('authentication UI', () => {
  it('signs in and routes by the role returned by the API without a role selector', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue(ok({
      accessToken: 'test-token',
      tokenType: 'Bearer',
      expiresIn: 3600,
      user: {
        id: '507f1f77bcf86cd799439011',
        name: 'Admin',
        email: 'admin@example.com',
        role: 'institution_admin',
        institutionId: '507f1f77bcf86cd799439012',
      },
    }) as any)

    const user = userEvent.setup()
    renderAuth('/login', <Login />)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/Email/i), 'admin@example.com')
    await user.type(screen.getByLabelText('Password', { exact: true }), 'SomePassword1!')
    await user.click(screen.getByRole('button', { name: /Sign In/i }))

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/auth/login', {
      email: 'admin@example.com',
      password: 'SomePassword1!',
    }))
    await waitFor(() => expect(localStorage.getItem('token')).toBe('test-token'))
  })

  it('shows the expired-session notice on login', () => {
    renderAuth('/login?expired=1', <Login />)
    expect(screen.getByText(/session has expired/i)).toBeInTheDocument()
  })

  it('enforces Node password rules before submitting change-password', async () => {
    const post = vi.spyOn(api, 'post')
    const user = userEvent.setup()
    renderAuth('/change-password', <ChangePassword />)

    await user.type(screen.getByLabelText(/Current Password/i), 'OldPassword1!')
    await user.type(screen.getByLabelText(/^New Password/i), 'short')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'short')
    await user.click(screen.getByRole('button', { name: /Update Password/i }))

    expect((await screen.findAllByText(/satisfy all password requirements/i)).length).toBeGreaterThan(0)
    expect(post).not.toHaveBeenCalled()
  })

  it('clears the local session after a successful password change', async () => {
    localStorage.setItem('token', 'old-token')
    localStorage.setItem('user', '{}')
    const post = vi.spyOn(api, 'post').mockResolvedValue(ok({ changed: true }) as any)
    const user = userEvent.setup()
    renderAuth('/change-password', <ChangePassword />)

    await user.type(screen.getByLabelText(/Current Password/i), 'OldPassword1!')
    await user.type(screen.getByLabelText(/^New Password/i), 'NewStrongPassword1!')
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewStrongPassword1!')
    await user.click(screen.getByRole('button', { name: /Update Password/i }))

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/auth/change-password', {
      currentPassword: 'OldPassword1!',
      newPassword: 'NewStrongPassword1!',
    }))
    await waitFor(() => expect(localStorage.getItem('token')).toBeNull())
  })
})

describe('password rules parity with Node registrationPasswordSchema', () => {
  it('accepts strong passwords and rejects weak ones', () => {
    expect(isStrongPassword('StrongPass1!')).toBe(true)
    expect(isStrongPassword('short1!A')).toBe(false)
    expect(isStrongPassword('alllowercase1!')).toBe(false)
    expect(isStrongPassword('NoSymbols123')).toBe(false)
    expect(isStrongPassword('A'.repeat(80) + 'a1!')).toBe(false)
  })
})
