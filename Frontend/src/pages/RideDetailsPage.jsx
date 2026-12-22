import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { CheckCircle2, Circle, Clock3, MapPin, Search, UserPlus, Users, XCircle } from 'lucide-react'
import Header from '../components/layout/Header'
import InviteModal from '../components/split/InviteModal'
import Spinner from '../components/ui/Spinner'
import { beginMatching, getMyRidePayments, getParticipants, getRide, getRideInvitations, initializePayment, verifyPayment } from '../services/rideApi'
import { useAuth } from '../features/auth/AuthContext'

function readableStatus(status) {
  return status?.replaceAll('_', ' ').toLowerCase() ?? 'Unknown'
}

export default function RideDetailsPage() {
  const { rideId } = useParams()
  const { user } = useAuth()
  const [ride, setRide] = useState(null)
  const [participants, setParticipants] = useState([])
  const [invitations, setInvitations] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
  const [isMatching, setIsMatching] = useState(false)
  const [matchingRequested, setMatchingRequested] = useState(false)
  const [payments, setPayments] = useState([])
  const [paymentBusy, setPaymentBusy] = useState(false)
  const [paymentReference] = useState(() => new URLSearchParams(window.location.search).get('payment_reference'))
  const [paymentVerified, setPaymentVerified] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const userId = user?.id

  useEffect(() => {
    let isCurrent = true
    async function loadRide(showLoading = false) {
      try {
        if (showLoading) setIsLoading(true)
        const nextRide = await getRide(rideId)
        const nextParticipants = await getParticipants(rideId)
        const nextPayments = await getMyRidePayments(rideId)
        const nextInvitations = nextRide.creator_id === userId ? await getRideInvitations(rideId) : []
        if (!isCurrent) return
        setRide(nextRide)
        setParticipants(nextParticipants)
        setInvitations(nextInvitations)
        setPayments(nextPayments)
        if (nextRide.status === 'READY_FOR_MATCHING' || nextRide.status === 'MATCHING') setMatchingRequested(true)
        setError('')
      } catch (loadError) {
        if (isCurrent) setError(loadError.message)
      } finally {
        if (isCurrent && showLoading) setIsLoading(false)
      }
    }
    loadRide(true)
    const terminalStatuses = ['COMPLETED', 'CANCELLED', 'EXPIRED']
    const timer = terminalStatuses.includes(ride?.status) ? null : window.setInterval(() => loadRide(false), 5000)
    return () => {
      isCurrent = false
      if (timer) window.clearInterval(timer)
    }
  }, [rideId, reloadToken, userId, ride?.status])

  useEffect(() => {
    if (!paymentReference || paymentVerified || !payments.length) return
    verifyPayment(paymentReference)
      .then((updatedPayment) => {
        setPayments((current) => current.map((payment) => payment.id === updatedPayment.id ? updatedPayment : payment))
        setPaymentVerified(true)
        window.history.replaceState({}, document.title, window.location.pathname)
      })
      .catch((paymentError) => setError(paymentError.message))
  }, [paymentReference, paymentVerified, payments])

  function retryLoad() {
    setIsLoading(true)
    setReloadToken((current) => current + 1)
  }

  const isCreator = ride?.creator_id === user?.id
  const rideIsOpen = ride?.status === 'GATHERING_PASSENGERS'
  const isFull = participants.length >= (ride?.capacity ?? 0)
  const currentParticipant = participants.find((participant) => participant.user_id === user?.id)
  const canStartMatching = isCreator && (rideIsOpen || ride?.status === 'READY_FOR_MATCHING') && participants.length > 0

  async function findDriver() {
    if (!canStartMatching || isMatching) return
    try {
      setIsMatching(true)
      setError('')
      const offer = await beginMatching(ride.id)
      setMatchingRequested(true)
      if (!offer) setError('No nearby approved driver is available yet. We’ll keep this ride ready while you try again.')
      setReloadToken((current) => current + 1)
    } catch (matchingError) {
      setError(matchingError.message)
    } finally {
      setIsMatching(false)
    }
  }

  async function payFare() {
    const payment = payments[0]
    if (!payment) return
    try {
      setPaymentBusy(true)
      setError('')
      const checkout = await initializePayment(payment.id)
      window.location.assign(checkout.authorization_url)
    } catch (paymentError) {
      setError(paymentError.message)
      setPaymentBusy(false)
    }
  }

  async function refreshPayment(reference) {
    try {
      setPaymentBusy(true)
      const updatedPayment = await verifyPayment(reference)
      setPayments((current) => current.map((payment) => payment.id === updatedPayment.id ? updatedPayment : payment))
    } catch (paymentError) {
      setError(paymentError.message)
    } finally {
      setPaymentBusy(false)
    }
  }

  return <div className="min-h-screen bg-neutral-950 text-white lg:flex">
    <Header variant="sidebar" prop1="Request a ride" prop2="My invitations" />
    <main className="mx-auto w-full max-w-5xl px-4 pb-10 pt-20 sm:px-6 sm:pt-24 lg:px-8 lg:pt-10">
      <Link to="/request-ride" className="text-sm font-semibold text-lime-200 hover:text-lime-100">← Request another ride</Link>
      {isLoading && <div className="mt-10 flex justify-center"><Spinner label="Loading ride details" /></div>}
      {error && <section className="mt-8 rounded-2xl border border-red-400/20 bg-red-400/10 p-5"><p role="alert" className="text-red-100">{error}</p><button type="button" onClick={retryLoad} className="mt-3 text-sm font-bold text-white underline">Try again</button></section>}
      {ride && !isLoading && <>
        <div className="mt-6 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div><p className="text-sm font-semibold text-lime-200">Ride #{ride.id}</p><h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Your ride</h1><p className="mt-2 text-neutral-400">Invite passengers, find a driver, and follow the ride status here.</p></div>
          <span className="w-fit rounded-full border border-lime-200/20 bg-lime-200/10 px-3 py-2 text-sm font-semibold capitalize text-lime-100">{readableStatus(ride.status)}</span>
        </div>

        <RideProgress status={ride.status} />

        {ride.status === 'DRIVER_ASSIGNED' && ride.driver && <section className="mt-6 rounded-3xl border border-lime-200/20 bg-lime-200/10 p-5 sm:p-6" role="status">
          <p className="text-xs font-bold uppercase tracking-wider text-lime-200">Driver assigned</p>
          <h2 className="mt-2 text-xl font-bold">{ride.driver.full_name} is ready for your ride</h2>
          <p className="mt-2 text-sm text-neutral-300">Your driver will start the ride when you are ready to leave.</p>
        </section>}

        {ride.status === 'IN_PROGRESS' && <section className="mt-6 rounded-3xl border border-sky-300/20 bg-sky-300/10 p-5 sm:p-6" role="status">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-200">Ride in progress</p>
          <h2 className="mt-2 text-xl font-bold">You are on your way</h2>
          <p className="mt-2 text-sm text-neutral-300">Your driver has started the trip. This page refreshes automatically.</p>
        </section>}

        {ride.status === 'COMPLETED' && <section className="mt-6 rounded-3xl border border-emerald-300/20 bg-emerald-300/10 p-5 sm:p-6" role="status">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-200">Trip completed</p>
          <h2 className="mt-2 text-xl font-bold">Thanks for riding with Ride Split</h2>
          {ride.final_fare_pesewas == null ? <p className="mt-2 text-sm text-neutral-300">Your final fare is being recorded. Your fare status will update here shortly.</p> : <p className="mt-2 text-sm text-neutral-300">Final fare: <strong className="text-white">{ride.currency} {(ride.final_fare_pesewas / 100).toFixed(2)}</strong>.</p>}
          {payments[0] && <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4"><p className="text-sm text-neutral-300">Your share: <strong className="text-white">{payments[0].currency} {(payments[0].amount_pesewas / 100).toFixed(2)}</strong></p><p className="mt-1 text-xs text-neutral-400">Payment status: {payments[0].status.toLowerCase()}</p>{payments[0].status !== 'SUCCEEDED' && <button type="button" disabled={paymentBusy} onClick={payFare} className="mt-3 min-h-10 rounded-xl bg-lime-200 px-4 text-sm font-bold text-neutral-950 hover:bg-lime-300 disabled:cursor-wait disabled:opacity-60">{paymentBusy ? 'Opening Paystack…' : 'Pay with Paystack'}</button>}</div>}
        </section>}

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            <section className="rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
              <h2 className="text-lg font-bold">Ride summary</h2>
              <div className="mt-5 space-y-5">
                <RoutePoint icon={Circle} label="Pickup" value={ride.pickup_label || 'Location selected for this ride'} iconClass="text-lime-200" />
                <RoutePoint icon={MapPin} label="Destination" value={ride.dropoff_label || 'Location selected for this ride'} iconClass="text-rose-300" />
              </div>
            </section>

            <section className="rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
              <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Confirmed passengers</h2><p className="mt-1 text-sm text-neutral-400">{participants.length} of {ride.capacity} seats filled</p></div><Users className="size-5 text-lime-200" aria-hidden="true" /></div>
              <div className="mt-5 divide-y divide-white/10">{participants.map((participant) => <div key={participant.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><span className="flex size-10 items-center justify-center rounded-full bg-white/10 text-sm font-bold text-lime-100">{participant.user.full_name.slice(0, 2).toUpperCase()}</span><div className="min-w-0"><p className="truncate font-semibold">{participant.user.full_name}</p><p className="truncate text-sm text-neutral-400">{participant.is_creator ? 'Ride creator' : 'Confirmed passenger'}</p></div></div>)}</div>
            </section>
          </div>

          <aside className="h-fit rounded-3xl border border-white/10 bg-neutral-900/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
            <h2 className="text-lg font-bold">Passengers</h2>
            <p className="mt-2 text-sm leading-6 text-neutral-400">Only confirmed passengers will be included when the fare is split.</p>
            {isCreator && <button type="button" disabled={!rideIsOpen || isFull} onClick={() => setIsInviteModalOpen(true)} className="mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-lime-200 px-4 text-sm font-bold text-neutral-950 transition hover:bg-lime-300 disabled:cursor-not-allowed disabled:opacity-50"><UserPlus className="size-4" aria-hidden="true" />{isFull ? 'Ride is full' : 'Invite passengers'}</button>}
            {isCreator && (rideIsOpen || ride.status === 'READY_FOR_MATCHING') && <button type="button" disabled={!canStartMatching || isMatching} onClick={findDriver} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-lime-200/40 px-4 text-sm font-bold text-lime-100 transition hover:bg-lime-200/10 disabled:cursor-not-allowed disabled:opacity-50"><Search className="size-4" aria-hidden="true" />{isMatching ? 'Finding a driver…' : ride.status === 'READY_FOR_MATCHING' ? 'Try matching again' : participants.length === 1 ? 'Find a driver' : 'Find a driver for the group'}</button>}
            {ride.status === 'MATCHING' ? <div className="mt-5 flex items-start gap-3 rounded-2xl border border-sky-300/20 bg-sky-300/10 p-4 text-sm text-sky-100"><Spinner label="Searching for a driver" /><span><strong className="block">Searching for a driver</strong><span className="mt-1 block text-sky-100/75">We’ll update this page when a driver accepts.</span></span></div> : null}
            {ride.status === 'READY_FOR_MATCHING' && matchingRequested ? <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100" role="status"><XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span><strong className="block">No driver found yet</strong><span className="mt-1 block text-amber-100/75">There is no nearby approved driver available. Try matching again when a driver comes online.</span></span></div> : null}
            {!isCreator && <Link to="/invitations" className="mt-5 flex min-h-11 items-center justify-center rounded-xl border border-white/10 px-4 text-sm font-bold text-white transition hover:bg-white/5">View invitations</Link>}
            {isCreator && <div className="mt-6 border-t border-white/10 pt-5"><h3 className="text-sm font-bold">Invitations</h3><div className="mt-3 space-y-3">{invitations.length === 0 ? <p className="text-sm text-neutral-500">No invitations sent yet.</p> : invitations.map((invitation) => <div key={invitation.id} className="flex items-center justify-between gap-3 text-sm"><span className="text-neutral-300">Passenger #{invitation.invitee_id}</span><span className="capitalize text-neutral-500">{readableStatus(invitation.status)}</span></div>)}</div></div>}
          </aside>
        </div>
      </>}
    </main>
    {isInviteModalOpen && <InviteModal rideId={ride.id} participantIds={participants.map((participant) => participant.user_id)} invitedUserIds={invitations.map((invitation) => invitation.invitee_id)} onClose={() => setIsInviteModalOpen(false)} onInvitationSent={(invitation) => setInvitations((current) => [invitation, ...current])} />}
  </div>
}

function RoutePoint({ icon: Icon, label, value, iconClass }) {
  return <div className="flex gap-3"><Icon className={`mt-0.5 size-4 shrink-0 ${iconClass}`} aria-hidden="true" /><div><p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">{label}</p><p className="mt-1 text-sm font-medium text-neutral-200">{value}</p></div></div>
}

function RideProgress({ status }) {
  const steps = [
    { key: 'GATHERING_PASSENGERS', label: 'Passengers' },
    { key: 'MATCHING', label: 'Driver' },
    { key: 'DRIVER_ASSIGNED', label: 'Assigned' },
    { key: 'IN_PROGRESS', label: 'In progress' },
    { key: 'COMPLETED', label: 'Completed' },
  ]
  const order = steps.findIndex((step) => step.key === status)
  const currentIndex = status === 'READY_FOR_MATCHING' ? 1 : order
  if (status === 'CANCELLED' || status === 'EXPIRED') return <div className="mt-6 rounded-2xl border border-red-300/20 bg-red-300/10 p-4 text-sm text-red-100">This ride is {readableStatus(status)}.</div>
  return <section className="mt-6 rounded-3xl border border-white/10 bg-neutral-900/70 p-4 sm:p-5" aria-label="Ride progress">
    <div className="grid grid-cols-5 gap-2">
      {steps.map((step, index) => <div key={step.key} className="min-w-0 text-center"><div className={`mx-auto flex size-8 items-center justify-center rounded-full border text-xs font-bold ${index <= currentIndex ? 'border-lime-200 bg-lime-200 text-neutral-950' : 'border-white/15 bg-white/5 text-neutral-500'}`}>{index <= currentIndex ? <CheckCircle2 className="size-4" aria-hidden="true" /> : index + 1}</div><p className={`mt-2 truncate text-[10px] font-semibold sm:text-xs ${index <= currentIndex ? 'text-lime-100' : 'text-neutral-500'}`}>{step.label}</p></div>)}
    </div>
    {(status === 'READY_FOR_MATCHING' || status === 'MATCHING') && <p className="mt-4 flex items-center justify-center gap-2 text-center text-xs text-sky-200"><Clock3 className="size-3.5" aria-hidden="true" />Matching refreshes automatically</p>}
  </section>
}
