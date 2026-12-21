import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, CarFront, Check, Circle, Clock3, MapPin, Navigation, Power, Radio, X } from 'lucide-react'
import Header from '../components/layout/Header'
import { useAuth } from '../features/auth/AuthContext'
import {
  applyAsDriver,
  completeDriverRide,
  finalizeDriverRideFare,
  getDriverActiveRides,
  getDriverPendingFares,
  getDriverOffers,
  getDriverProfile,
  respondToDriverOffer,
  startDriverRide,
  updateDriverLocation,
  updateDriverStatus,
} from '../services/driverApi'

const ONLINE = 'AVAILABLE'
const OFFLINE = 'OFFLINE'

export default function DriverModePage() {
  const { user } = useAuth()

  if (user?.role === 'ADMIN') return <DriverAccessDenied />
  if (user?.role !== 'DRIVER') return <DriverOnboarding />
  return <DriverWorkspace />
}

function DriverWorkspace() {
  const { user } = useAuth()
  const [profile, setProfile] = useState(null)
  const [offers, setOffers] = useState([])
  const [rides, setRides] = useState({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [locationError, setLocationError] = useState('')
  const [pendingFares, setPendingFares] = useState({})
  const [fareInputs, setFareInputs] = useState({})

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [nextProfile, nextOffers, activeRides, pendingFareRides] = await Promise.all([
        getDriverProfile(),
        getDriverOffers(),
        getDriverActiveRides(),
        getDriverPendingFares(),
      ])
      setProfile(nextProfile)
      setOffers(nextOffers)
      setRides(Object.fromEntries(activeRides.map((ride) => [ride.id, ride])))
      setPendingFares(Object.fromEntries(pendingFareRides.map((ride) => [ride.id, ride])))
      setError('')
    } catch (loadError) {
      setError(loadError.message || 'Could not load the driver workspace.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // The initial fetch is the external synchronization this effect owns.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    const timer = setInterval(() => load(true), 15000)
    return () => clearInterval(timer)
  }, [load])

  const assignedRide = useMemo(
    () => Object.values(rides).find(
      (ride) => ride.driver_id === user?.id && ['DRIVER_ASSIGNED', 'IN_PROGRESS'].includes(ride.status),
    ),
    [rides, user?.id],
  )
  const isOnline = profile?.status === ONLINE
  const isApproved = profile?.approval_status === 'APPROVED'

  const refreshLocation = useCallback(async () => {
    if (!isOnline || !navigator.geolocation) return
    try {
      const position = await getCurrentPosition()
      await updateDriverLocation(position.coords.latitude, position.coords.longitude)
      setLocationError('')
    } catch (locationUpdateError) {
      setLocationError(locationUpdateError.message || 'Location update failed.')
    }
  }, [isOnline])

  useEffect(() => {
    if (!isOnline) {
      return undefined
    }
    // This starts the external geolocation synchronization for the online state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshLocation()
    const timer = setInterval(refreshLocation, 120000)
    return () => clearInterval(timer)
  }, [isOnline, refreshLocation])

  async function setAvailability() {
    setBusy('availability')
    setError('')
    try {
      if (!isOnline) {
        if (!navigator.geolocation) throw new Error('Location is required before you can go online.')
        const position = await getCurrentPosition()
        await updateDriverLocation(position.coords.latitude, position.coords.longitude)
        setProfile(await updateDriverStatus(ONLINE))
      } else {
        setProfile(await updateDriverStatus(OFFLINE))
        setLocationError('')
      }
    } catch (availabilityError) {
      setError(availabilityError.message || 'Could not update availability.')
    } finally {
      setBusy('')
    }
  }

  async function respond(offer, responseStatus) {
    setBusy(`${responseStatus}-${offer.id}`)
    setError('')
    try {
      await respondToDriverOffer(offer.id, responseStatus)
      await load(true)
    } catch (responseError) {
      setError(responseError.message || 'Could not respond to the offer.')
    } finally {
      setBusy('')
    }
  }

  async function advanceRide(action, rideId) {
    setBusy(action)
    setError('')
    try {
      const ride = action === 'start' ? await startDriverRide(rideId) : await completeDriverRide(rideId)
      setRides((previous) => ({ ...previous, [ride.id]: ride }))
      if (action === 'complete') {
        setPendingFares((previous) => ({ ...previous, [ride.id]: ride }))
        setFareInputs((previous) => ({ ...previous, [ride.id]: '' }))
      }
      await load(true)
    } catch (rideError) {
      setError(rideError.message || 'Could not update the ride.')
    } finally {
      setBusy('')
    }
  }

  async function submitFinalFare(event, rideId) {
    event.preventDefault()
    const amount = Number(fareInputs[rideId])
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a final fare greater than GHS 0.00.')
      return
    }
    setBusy(`fare-${rideId}`)
    setError('')
    try {
      const ride = await finalizeDriverRideFare(rideId, Math.round(amount * 100))
      setRides((previous) => ({ ...previous, [ride.id]: ride }))
      setPendingFares((previous) => {
        const next = { ...previous }
        delete next[ride.id]
        return next
      })
      setFareInputs((previous) => {
        const next = { ...previous }
        delete next[ride.id]
        return next
      })
    } catch (fareError) {
      setError(fareError.message || 'Could not record the final fare.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-white lg:flex">
      <Header variant="sidebar" prop1="City Ride" prop2="My invitations" prop6="Driver mode" />
      <main className="mx-auto w-full max-w-7xl px-4 pb-12 pt-20 sm:px-6 lg:px-8 lg:pt-10">
        <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 text-sm font-semibold text-lime-200">Driver workspace</p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Good morning, {user?.full_name?.split(' ')[0] || 'driver'}
            </h1>
            <p className="mt-2 text-sm text-neutral-400 sm:text-base">
              Ride offers refresh automatically every 15 seconds.
            </p>
            {locationError && <p role="status" className="mt-2 text-xs text-amber-200">{locationError}</p>}
          </div>
          <button
            type="button"
            onClick={setAvailability}
            disabled={(!isApproved && !isOnline) || busy === 'availability' || loading}
            className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-200 ${isOnline ? 'border border-lime-200/30 bg-lime-200/10 text-lime-100 hover:bg-lime-200/20' : 'bg-lime-200 text-neutral-950 hover:bg-lime-300'} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <Power className="size-4" aria-hidden="true" />
            {busy === 'availability' ? 'Updating…' : isOnline ? 'Go offline' : 'Go online'}
          </button>
        </div>

        {!isApproved && <ApprovalNotice status={profile?.approval_status} />}
        {error && <Alert message={error} />}

        {Object.values(pendingFares).map((ride) => <section key={ride.id} className="mb-6 rounded-3xl border border-emerald-300/20 bg-emerald-300/10 p-5 shadow-2xl shadow-black/20 sm:p-6" aria-labelledby={`fare-heading-${ride.id}`}>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-200">Ride #{ride.id} completed</p>
          <h2 id={`fare-heading-${ride.id}`} className="mt-2 text-xl font-bold">Record the final fare</h2>
          <p className="mt-2 text-sm text-neutral-300">Enter the amount shown on the trip meter. Ride Split will split it equally among confirmed passengers.</p>
          <form onSubmit={(event) => submitFinalFare(event, ride.id)} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <label className="sr-only" htmlFor={`final-fare-${ride.id}`}>Final fare in Ghana cedi</label>
            <div className="flex min-h-12 flex-1 items-center rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-neutral-400"><span className="mr-2">GHS</span><input id={`final-fare-${ride.id}`} name={`final-fare-${ride.id}`} type="number" min="0.01" step="0.01" inputMode="decimal" value={fareInputs[ride.id] ?? ''} onChange={(event) => setFareInputs((previous) => ({ ...previous, [ride.id]: event.target.value }))} placeholder="0.00" className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-neutral-600" /></div>
            <button type="submit" disabled={busy === `fare-${ride.id}`} className="min-h-12 rounded-xl bg-lime-200 px-5 text-sm font-bold text-neutral-950 hover:bg-lime-300 disabled:cursor-wait disabled:opacity-60">{busy === `fare-${ride.id}` ? 'Saving…' : 'Save fare'}</button>
          </form>
        </section>)}

        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <Stat icon={Radio} label="Availability" value={profile?.status === ONLINE ? 'Online' : profile?.status === 'BUSY' ? 'On a ride' : 'Offline'} tone={profile?.status === ONLINE ? 'lime' : 'neutral'} />
          <Stat icon={Clock3} label="Ride requests" value={offers.length ? `${offers.length} waiting` : 'No requests'} />
          <Stat icon={CarFront} label="Vehicle" value={profile ? `${profile.vehicle_type} · ${profile.plate_number}` : 'Loading…'} />
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <section className="rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">Ride requests</h2>
                <p className="mt-1 text-sm text-neutral-400">Offers expire after a short window.</p>
              </div>
              <span className="rounded-full bg-white/5 px-3 py-1.5 text-xs font-semibold text-neutral-400">Polling · 15s</span>
            </div>
            {loading ? <LoadingState /> : !offers.length ? <EmptyRequests online={isOnline} /> : (
              <div className="space-y-4">
                {offers.map((offer) => <OfferCard key={offer.id} offer={offer} busy={busy} onRespond={respond} />)}
              </div>
            )}
          </section>

          <aside className="space-y-6">
            <section className="rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20">
              <h2 className="font-semibold">Your current ride</h2>
              {assignedRide ? (
                <div className="mt-4 space-y-4">
                  <RouteRow icon={Circle} label="Pickup" value={assignedRide.pickup_label} />
                  <RouteRow icon={MapPin} label="Destination" value={assignedRide.dropoff_label} />
                  <button type="button" onClick={() => advanceRide(assignedRide.status === 'DRIVER_ASSIGNED' ? 'start' : 'complete', assignedRide.id)} disabled={Boolean(busy)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-lime-200 px-4 text-sm font-bold text-neutral-950 hover:bg-lime-300 disabled:opacity-50">
                    {assignedRide.status === 'DRIVER_ASSIGNED' ? <><Navigation className="size-4" />Start ride</> : <><Check className="size-4" />Complete ride</>}
                  </button>
                </div>
              ) : <p className="mt-3 text-sm leading-6 text-neutral-400">Accept a request to see pickup and destination details here.</p>}
            </section>
            <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <h2 className="font-semibold">Driver checklist</h2>
              <ul className="mt-4 space-y-3 text-sm text-neutral-400">
                <li className="flex gap-2"><Check className="size-4 shrink-0 text-lime-200" />Keep your location up to date</li>
                <li className="flex gap-2"><Check className="size-4 shrink-0 text-lime-200" />Only go online when ready to drive</li>
                <li className="flex gap-2"><Check className="size-4 shrink-0 text-lime-200" />Confirm pickup before starting</li>
              </ul>
            </section>
          </aside>
        </div>
      </main>
    </div>
  )
}

function DriverAccessDenied() {
  return (
    <div className="min-h-screen bg-neutral-950 px-4 py-24 text-white">
      <main className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-neutral-900/70 p-8">
        <h1 className="text-2xl font-bold">Driver mode unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-neutral-400">Administrator accounts cannot submit driver applications.</p>
      </main>
    </div>
  )
}

function DriverOnboarding() {
  const { retryProfile } = useAuth()
  const [form, setForm] = useState({ vehicleType: '', plateNumber: '', capacity: '4' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function update(event) {
    setForm((previous) => ({ ...previous, [event.target.name]: event.target.value }))
  }

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await applyAsDriver({ vehicle_type: form.vehicleType.trim(), plate_number: form.plateNumber.trim(), capacity: Number(form.capacity) })
      await retryProfile()
    } catch (submitError) {
      setError(submitError.message || 'Could not submit the driver application.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-white lg:flex">
      <Header variant="sidebar" prop1="City Ride" prop2="My invitations" prop6="Driver mode" />
      <main className="mx-auto w-full max-w-2xl px-4 pb-12 pt-20 sm:px-6 lg:px-8 lg:pt-16">
        <p className="text-sm font-semibold text-lime-200">Driver application</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Submit your vehicle details</h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-neutral-400 sm:text-base">An administrator must approve the application before you can go online or accept rides.</p>
        <form onSubmit={submit} className="mt-8 space-y-5 rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20 sm:p-7">
          <Field label="Vehicle type" name="vehicleType" value={form.vehicleType} onChange={update} placeholder="Toyota Corolla" />
          <Field label="Plate number" name="plateNumber" value={form.plateNumber} onChange={update} placeholder="GR 1234-24" />
          <Field label="Passenger capacity" name="capacity" type="number" min="1" max="100" value={form.capacity} onChange={update} />
          {error && <Alert message={error} />}
          <button type="submit" disabled={saving} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-lime-200 px-5 text-sm font-bold text-neutral-950 hover:bg-lime-300 disabled:cursor-wait disabled:opacity-60">{saving ? 'Submitting…' : 'Submit application'}</button>
        </form>
      </main>
    </div>
  )
}

function ApprovalNotice({ status }) {
  const message = status === 'REJECTED' ? 'This application was rejected. Contact support before submitting new vehicle details.' : 'Your application is pending administrator review.'
  return <div role="status" className="mb-6 rounded-2xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-100">{message}</div>
}

function Alert({ message }) { return <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-100"><AlertCircle className="mt-0.5 size-4 shrink-0" />{message}</div> }
function LoadingState() { return <p role="status" className="rounded-2xl bg-white/5 p-5 text-sm text-neutral-400">Checking for ride requests…</p> }
function Field({ label, name, type = 'text', value, onChange, placeholder, min, max }) { return <label className="block"><span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-neutral-400">{label}</span><input required name={name} type={type} value={value} onChange={onChange} placeholder={placeholder} min={min} max={max} className="min-h-12 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none placeholder:text-neutral-600 focus:border-lime-200/50 focus:ring-2 focus:ring-lime-200/10" /></label> }
function Stat({ icon: Icon, label, value, tone = 'neutral' }) { return <div className="rounded-2xl border border-white/10 bg-neutral-900/70 p-4"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-500"><Icon className={`size-4 ${tone === 'lime' ? 'text-lime-200' : 'text-neutral-500'}`} />{label}</div><p className="mt-3 truncate text-sm font-semibold text-white">{value}</p></div> }
function RouteRow({ icon: Icon, label, value }) { return <div className="flex gap-3"><Icon className="mt-0.5 size-4 shrink-0 text-lime-200" /><div className="min-w-0"><p className="text-xs uppercase tracking-wider text-neutral-500">{label}</p><p className="mt-1 truncate text-sm font-medium text-neutral-200">{value || 'Not available'}</p></div></div> }
function EmptyRequests({ online }) { return <div className="rounded-2xl border border-dashed border-white/10 bg-black/10 p-8 text-center"><Radio className="mx-auto size-7 text-neutral-600" /><h3 className="mt-3 text-sm font-semibold text-white">{online ? 'You’re ready for requests' : 'You’re offline'}</h3><p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-neutral-500">{online ? 'The workspace will refresh for nearby offers.' : 'Go online to start receiving nearby ride requests.'}</p></div> }
function OfferCard({ offer, busy, onRespond }) { return <article className="rounded-2xl border border-lime-200/20 bg-lime-200/[0.04] p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2"><span className="size-2 animate-pulse rounded-full bg-lime-200" /><span className="text-xs font-bold uppercase tracking-wider text-lime-200">New request</span></div><p className="mt-2 text-sm text-neutral-400">Ride #{offer.ride_id} · {timeAgo(offer.sent_at)}</p></div><span className="rounded-full bg-lime-200 px-2.5 py-1 text-xs font-bold text-neutral-950">Respond</span></div><div className="mt-4 grid gap-3 border-y border-white/10 py-4"><RouteRow icon={Circle} label="Pickup" value={offer.pickup_label} /><RouteRow icon={MapPin} label="Destination" value={offer.dropoff_label} /></div><div className="mt-4 flex gap-2"><button type="button" onClick={() => onRespond(offer, 'REJECTED')} disabled={Boolean(busy)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 px-3 text-sm font-semibold text-neutral-300 hover:bg-white/5 disabled:opacity-50"><X className="size-4" />Decline</button><button type="button" onClick={() => onRespond(offer, 'ACCEPTED')} disabled={Boolean(busy)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-lime-200 px-3 text-sm font-bold text-neutral-950 hover:bg-lime-300 disabled:opacity-50"><Check className="size-4" />Accept</button></div></article> }
function timeAgo(value) { if (!value) return 'just now'; const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000)); return seconds < 60 ? 'just now' : `${Math.floor(seconds / 60)}m ago` }
function getCurrentPosition() { return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 })) }
