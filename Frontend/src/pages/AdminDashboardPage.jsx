import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw, ShieldCheck, X } from 'lucide-react'
import Header from '../components/layout/Header'
import Spinner from '../components/ui/Spinner'
import { useAuth } from '../features/auth/AuthContext'
import { decideDriverApplication, getDriverApplications } from '../services/adminApi'

export default function AdminDashboardPage() {
  const { user } = useAuth()
  if (user?.role !== 'ADMIN') return <AdminAccessDenied />
  return <DriverApprovalDashboard />
}

function DriverApprovalDashboard() {
  const [applications, setApplications] = useState([])
  const [statusFilter, setStatusFilter] = useState('PENDING')
  const [counts, setCounts] = useState({ PENDING: 0, APPROVED: 0, REJECTED: 0 })
  const [isLoading, setIsLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  const loadApplications = useCallback(async () => {
    try {
      setIsLoading(true)
      const [nextApplications, pending, approved, rejected] = await Promise.all([
        getDriverApplications(statusFilter),
        getDriverApplications('PENDING'),
        getDriverApplications('APPROVED'),
        getDriverApplications('REJECTED'),
      ])
      setApplications(nextApplications)
      setCounts({ PENDING: pending.length, APPROVED: approved.length, REJECTED: rejected.length })
      setError('')
    } catch (loadError) {
      setError(loadError.message || 'Could not load driver applications.')
    } finally {
      setIsLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    // Initial synchronization with the admin API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadApplications()
  }, [loadApplications])

  async function decide(application, status) {
    if (busyId) return
    try {
      setBusyId(application.user_id)
      setError('')
      await decideDriverApplication(application.user_id, status)
      await loadApplications()
    } catch (decisionError) {
      setError(decisionError.message || 'Could not update this application.')
    } finally {
      setBusyId(null)
    }
  }

  const filters = [
    { key: 'PENDING', label: 'Pending' },
    { key: 'APPROVED', label: 'Approved' },
    { key: 'REJECTED', label: 'Rejected' },
  ]

  return <div className="min-h-screen bg-neutral-950 text-white lg:flex">
    <Header variant="sidebar" prop1="Admin dashboard" prop2="Driver applications" />
    <main className="mx-auto w-full max-w-6xl px-4 pb-12 pt-20 sm:px-6 lg:px-8 lg:pt-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-lime-200">Administration</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Driver applications</h1>
          <p className="mt-2 text-sm text-neutral-400 sm:text-base">Review new driver applications before they can receive ride requests.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 self-start">
          <div className="inline-flex items-center gap-2 rounded-full border border-lime-200/20 bg-lime-200/10 px-3 py-2 text-sm font-semibold text-lime-100"><ShieldCheck className="size-4" aria-hidden="true" />Admin-only workspace</div>
          <button type="button" onClick={loadApplications} disabled={isLoading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-sm font-semibold text-neutral-200 hover:bg-white/10 disabled:cursor-wait disabled:opacity-50"><RefreshCw className={`size-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button>
        </div>
      </div>

      {error && <div className="mb-6 flex items-start justify-between gap-4 rounded-2xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-100" role="alert"><span>{error}</span><button type="button" onClick={loadApplications} className="shrink-0 font-bold underline">Retry</button></div>}
      <section className="mb-6 grid gap-3 sm:grid-cols-3" aria-label="Driver application totals">
        {filters.map((filter) => <button key={filter.key} type="button" onClick={() => setStatusFilter(filter.key)} className={`rounded-2xl border p-4 text-left transition ${statusFilter === filter.key ? 'border-lime-200/50 bg-lime-200/10' : 'border-white/10 bg-neutral-900/70 hover:bg-white/5'}`}><span className="text-sm font-semibold text-neutral-300">{filter.label}</span><strong className="mt-2 block text-2xl text-white">{counts[filter.key]}</strong></button>)}
      </section>
      <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-xl font-bold">{filters.find((filter) => filter.key === statusFilter)?.label} applications</h2><span className="text-sm text-neutral-500">{applications.length} shown</span></div>
      {isLoading ? <div className="flex justify-center rounded-3xl border border-white/10 bg-neutral-900/70 p-10"><Spinner label="Loading driver applications" size="md" /></div> : applications.length === 0 ? <section className="rounded-3xl border border-dashed border-white/15 bg-neutral-900/50 p-10 text-center"><ShieldCheck className="mx-auto size-8 text-lime-200" aria-hidden="true" /><h2 className="mt-4 text-lg font-bold">No {statusFilter.toLowerCase()} applications</h2><p className="mt-2 text-sm text-neutral-400">{statusFilter === 'PENDING' ? 'New driver applications will appear here.' : 'Applications in this state will appear here.'}</p></section> : <div className="grid gap-4">
        {applications.map((application) => <ApplicationCard key={application.user_id} application={application} busy={busyId === application.user_id} onDecide={decide} />)}
      </div>}
    </main>
  </div>
}

function ApplicationCard({ application, busy, onDecide }) {
  const applicant = application.user
  const isApproved = application.approval_status === 'APPROVED'
  const nextStatus = isApproved ? 'REJECTED' : 'APPROVED'
  const actionLabel = isApproved ? 'Revoke approval' : application.approval_status === 'REJECTED' ? 'Approve driver' : 'Approve driver'
  function confirmDecision() {
    if (nextStatus === 'REJECTED' && !window.confirm(`Revoke approval for ${applicant?.full_name || 'this driver'}?`)) return
    onDecide(application, nextStatus)
  }

  return <article className="rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
    <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
      <div className="min-w-0">
        <div className="flex items-center gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lime-200 text-sm font-bold text-neutral-950">{applicant?.full_name?.slice(0, 2).toUpperCase() || 'DR'}</span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-lg font-bold">{applicant?.full_name || `Driver #${application.user_id}`}</h2><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${isApproved ? 'bg-emerald-300/15 text-emerald-200' : application.approval_status === 'REJECTED' ? 'bg-red-300/15 text-red-200' : 'bg-amber-300/15 text-amber-200'}`}>{application.approval_status.toLowerCase()}</span></div><p className="truncate text-sm text-neutral-400">{applicant?.email || 'Email unavailable'} · {applicant?.phone || 'Phone unavailable'}</p></div></div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-3"><Detail label="Vehicle" value={application.vehicle_type} /><Detail label="Plate number" value={application.plate_number} /><Detail label="Passenger capacity" value={`${application.capacity} seats`} /></dl>
      </div>
      <div className="flex shrink-0 gap-2"><button type="button" disabled={busy || application.approval_status === 'REJECTED'} onClick={() => { if (window.confirm(`Reject ${applicant?.full_name || 'this driver'}?`)) onDecide(application, 'REJECTED') }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-bold text-neutral-300 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"><X className="size-4" aria-hidden="true" />{isApproved ? 'Revoke' : 'Reject'}</button>{application.approval_status !== 'APPROVED' && <button type="button" disabled={busy} onClick={confirmDecision} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-lime-200 px-4 text-sm font-bold text-neutral-950 hover:bg-lime-300 disabled:cursor-wait disabled:opacity-50"><Check className="size-4" aria-hidden="true" />{busy ? 'Saving…' : actionLabel}</button>}</div>
    </div>
  </article>
}

function Detail({ label, value }) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wider text-neutral-500">{label}</dt><dd className="mt-1 truncate text-sm font-semibold text-neutral-100">{value}</dd></div>
}

function AdminAccessDenied() {
  return <div className="min-h-screen bg-neutral-950 px-4 py-24 text-white"><main className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-neutral-900/70 p-8"><h1 className="text-2xl font-bold">Admin access required</h1><p className="mt-3 text-sm leading-6 text-neutral-400">Only administrator accounts can review driver applications.</p></main></div>
}
