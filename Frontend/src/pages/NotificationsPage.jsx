import { useEffect, useState } from 'react'
import { Bell, CheckCheck } from 'lucide-react'
import Header from '../components/layout/Header'
import Spinner from '../components/ui/Spinner'
import { getNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notificationApi'

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let isCurrent = true
    async function refresh(silent = false) {
      try {
        if (!silent) setIsLoading(true)
        const nextNotifications = await getNotifications()
        if (isCurrent) {
          setNotifications(nextNotifications)
          setError('')
        }
      } catch (loadError) {
        if (isCurrent) setError(loadError.message)
      } finally {
        if (isCurrent && !silent) setIsLoading(false)
      }
    }

    refresh()
    const timer = window.setInterval(() => refresh(true), 10000)
    return () => {
      isCurrent = false
      window.clearInterval(timer)
    }
  }, [])

  async function readNotification(notification) {
    if (notification.is_read) return
    try {
      const updated = await markNotificationRead(notification.id)
      setNotifications((current) => current.map((item) => item.id === updated.id ? updated : item))
    } catch (readError) {
      setError(readError.message)
    }
  }

  async function readAll() {
    try {
      await markAllNotificationsRead()
      setNotifications((current) => current.map((notification) => ({ ...notification, is_read: true })))
    } catch (readError) {
      setError(readError.message)
    }
  }

  return <div className="min-h-screen bg-neutral-950 text-white lg:flex">
    <Header variant="sidebar" prop1="Request a ride" prop2="My invitations" />
    <main className="mx-auto w-full max-w-3xl px-4 pb-10 pt-20 sm:px-6 sm:pt-24 lg:px-8 lg:pt-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-sm font-semibold text-lime-200">Updates</p><h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Notifications</h1><p className="mt-2 text-base text-neutral-400">Ride Split updates and important account activity.</p><p className="mt-2 text-sm text-neutral-500">Automatically checking for new updates.</p></div>
        <button type="button" onClick={readAll} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-bold text-neutral-200 hover:bg-white/10"><CheckCheck className="size-4" aria-hidden="true" />Mark all read</button>
      </div>
      {error && <p role="alert" className="mt-6 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-100">{error}</p>}
      {isLoading ? <div className="mt-10 flex justify-center"><Spinner label="Loading notifications" size="md" /></div> : notifications.length === 0 ? <section className="mt-8 rounded-3xl border border-dashed border-white/15 bg-neutral-900/70 p-10 text-center"><Bell className="mx-auto size-8 text-lime-200" aria-hidden="true" /><h2 className="mt-4 text-xl font-bold">You’re all caught up</h2><p className="mt-2 text-base text-neutral-400">New ride and payment updates will appear here.</p></section> : <div className="mt-8 space-y-3">{notifications.map((notification) => <button key={notification.id} type="button" onClick={() => readNotification(notification)} className={`w-full rounded-2xl border p-5 text-left transition hover:border-lime-200/30 ${notification.is_read ? 'border-white/10 bg-neutral-900/60' : 'border-lime-200/30 bg-lime-200/[0.06]'}`}><div className="flex items-start gap-4"><span className={`mt-1 flex size-10 shrink-0 items-center justify-center rounded-full ${notification.is_read ? 'bg-white/10 text-neutral-400' : 'bg-lime-200 text-neutral-950'}`}><Bell className="size-5" aria-hidden="true" /></span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center justify-between gap-2"><strong className="text-base text-white">{notification.title}</strong><time className="text-sm text-neutral-500">{formatDate(notification.created_at)}</time></span><span className="mt-1 block text-base leading-6 text-neutral-300">{notification.body}</span>{!notification.is_read && <span className="mt-3 inline-block text-sm font-bold text-lime-200">Unread</span>}</span></div></button>)}</div>}
    </main>
  </div>
}
