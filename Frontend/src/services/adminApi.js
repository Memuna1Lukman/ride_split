const API_BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '')

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  })
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.detail || 'Request failed')
  return response.status === 204 ? null : response.json()
}

export function getDriverApplications(status = 'PENDING') {
  return request(`/admin/drivers?approval_status=${encodeURIComponent(status)}`)
}

export function decideDriverApplication(driverId, status) {
  return request(`/admin/drivers/${driverId}/approval?approval_status=${encodeURIComponent(status)}`, { method: 'PATCH' })
}
