const API_BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '')

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  })
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.detail || 'Could not load notifications')
  return response.status === 204 ? null : response.json()
}

export function getNotifications() { return request('/notifications/') }
export function getUnreadNotificationCount() { return request('/notifications/unread-count') }
export function markNotificationRead(notificationId) { return request(`/notifications/${notificationId}/read`, { method: 'PATCH' }) }
export function markAllNotificationsRead() { return request('/notifications/read-all', { method: 'PATCH' }) }
