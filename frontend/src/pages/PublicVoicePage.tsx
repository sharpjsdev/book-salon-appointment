import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import Vapi from '@vapi-ai/web'
import { publicApi } from '../services/api'
import { useAuth } from '../features/auth/AuthContext'
import { formatVoiceError, isCallEndedNotice } from '../utils/formatError'
import { startRingbackTone, stopRingbackTone } from '../utils/ringtone'
import {
  Mic, MicOff, PhoneOff, PhoneCall, MapPin, Clock, Scissors, Sparkles,
  ArrowRight, Volume2, Search, Phone, Crown, HeartHandshake, Palette,
} from 'lucide-react'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const FULL_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

type SalonHour = { weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean }
type PublicSalon = {
  id: string
  name: string
  slug: string
  business_type: string
  city: string | null
  address: string | null
  phone: string | null
  description: string | null
  voice_ready: boolean
  hours: SalonHour[]
  stylists: { name: string; specialization: string | null; staff_type?: string }[]
  services: { name: string; category?: string; price: number | null; duration_minutes: number }[]
}

const TYPE_FILTERS = [
  { id: 'all', label: 'All Studios' },
  { id: 'salon', label: 'Unisex Hair Studios' },
  { id: 'barbershop', label: 'Men’s Grooming' },
  { id: 'bridal_studio', label: 'Bridal & Beauty' },
]

const SAMPLE_PROMPTS = [
  'मुझे हेयरकट और स्पा की services बताइए',
  'What services & prices do you offer?',
  'Check available slots for tomorrow',
  'मुझे अपना appointment बुक करना है',
]

function getTodayWeekdayIndex(): number {
  const jsDay = new Date().getDay() // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1 // 0=Mon..6=Sun
}

function getTodayHoursText(hours: SalonHour[]): { isOpen: boolean; label: string } {
  if (!hours || hours.length === 0) return { isOpen: true, label: 'Call for hours' }
  const todayIdx = getTodayWeekdayIndex()
  const todayRows = hours.filter((h) => h.weekday === todayIdx)
  if (todayRows.length === 0 || todayRows.every((h) => h.is_closed)) {
    return { isOpen: false, label: `Closed ${FULL_WEEKDAYS[todayIdx]}` }
  }
  const shifts = todayRows
    .filter((h) => !h.is_closed && h.opens_at && h.closes_at)
    .map((h) => `${h.opens_at}–${h.closes_at}`)
  return { isOpen: true, label: `Open Today · ${shifts.join(' & ')}` }
}

function formatHoursSummary(hours: SalonHour[]): string {
  if (!hours || hours.length === 0) return 'Hours available on call'
  const openDays = hours.filter((h) => !h.is_closed && h.opens_at && h.closes_at)
  if (openDays.length === 0) return 'Schedule unavailable'
  const sampleDay = openDays[0].weekday
  const shifts = openDays
    .filter((h) => h.weekday === sampleDay)
    .map((h) => `${h.opens_at}–${h.closes_at}`)
  const closedDays = hours.filter((h) => h.is_closed).map((h) => WEEKDAYS[h.weekday])
  const closedText = closedDays.length > 0 ? ` · ${closedDays.join('/')} Off` : ' · Open Daily'
  return `${shifts.join(' & ')}${closedText}`
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('')
}

function getStartingPrice(services: PublicSalon['services']): number | null {
  const prices = services.map((s) => s.price).filter((p): p is number => p !== null && p > 0)
  return prices.length > 0 ? Math.min(...prices) : null
}

export default function PublicVoicePage() {
  const { user } = useAuth()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [selectedSalonId, setSelectedSalonId] = useState<string>('')
  const [activeTab, setActiveTab] = useState<'concierge' | 'menu' | 'stylists'>('concierge')
  const [serviceCatFilter, setServiceCatFilter] = useState('all')
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking'>('idle')
  const [isMuted, setIsMuted] = useState(false)
  const [autoMuteOnSpeak, setAutoMuteOnSpeak] = useState(true)
  const [micLevel, setMicLevel] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const vapiRef = useRef<Vapi | null>(null)
  const manualMutedRef = useRef(false)
  const autoMuteRef = useRef(true)
  const unmuteTimerRef = useRef<number | null>(null)

  useEffect(() => {
    autoMuteRef.current = autoMuteOnSpeak
  }, [autoMuteOnSpeak])

  useEffect(() => {
    return () => {
      if (unmuteTimerRef.current) window.clearTimeout(unmuteTimerRef.current)
      stopRingbackTone()
      vapiRef.current?.stop()
    }
  }, [])

  const { data: salonsRes, isLoading } = useQuery({
    queryKey: ['public-salons'],
    queryFn: () => publicApi.listSalons(),
  })

  const salons: PublicSalon[] = salonsRes?.data?.data || []

  const filteredSalons = salons.filter((s) => {
    if (typeFilter !== 'all' && s.business_type !== typeFilter) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      s.name.toLowerCase().includes(q) ||
      (s.city || '').toLowerCase().includes(q) ||
      s.business_type.toLowerCase().includes(q) ||
      s.stylists.some(
        (st) =>
          st.name.toLowerCase().includes(q) ||
          (st.specialization || '').toLowerCase().includes(q)
      ) ||
      s.services.some((sv) => sv.name.toLowerCase().includes(q) || (sv.category || '').toLowerCase().includes(q))
    )
  })

  useEffect(() => {
    if (salons.length > 0 && (!selectedSalonId || !salons.some((s) => s.id === selectedSalonId))) {
      const readyFirst = salons.find((s) => s.voice_ready) || salons[0]
      setSelectedSalonId(readyFirst.id)
    }
  }, [salons, selectedSalonId])

  const selectedSalon = salons.find((s) => s.id === selectedSalonId) || null

  const stopCall = async () => {
    stopRingbackTone()
    if (unmuteTimerRef.current) {
      window.clearTimeout(unmuteTimerRef.current)
      unmuteTimerRef.current = null
    }
    try {
      await vapiRef.current?.stop()
    } finally {
      manualMutedRef.current = false
      setCallState('idle')
      setIsMuted(false)
      setMicLevel(0)
    }
  }

  const toggleMute = () => {
    if (!vapiRef.current) return
    const next = !isMuted
    manualMutedRef.current = next
    vapiRef.current.setMuted(next)
    setIsMuted(next)
  }

  const toggleAutoMuteMode = () => {
    const next = !autoMuteOnSpeak
    setAutoMuteOnSpeak(next)
    autoMuteRef.current = next
    if (!next && vapiRef.current && !manualMutedRef.current) {
      vapiRef.current.setMuted(false)
      setIsMuted(false)
    }
  }

  const handleSalonChange = async (salonId: string) => {
    if (callState !== 'idle') {
      await stopCall()
    }
    setErrorMsg('')
    setServiceCatFilter('all')
    setSelectedSalonId(salonId)
  }

  const startCall = async () => {
    if (!selectedSalon) return
    if (callState !== 'idle') {
      await stopCall()
      return
    }
    setErrorMsg('')
    manualMutedRef.current = false
    setIsMuted(false)
    setMicLevel(0)
    setActiveTab('concierge')
    setCallState('connecting')
    startRingbackTone()

    try {
      const res = await publicApi.createVoiceSession(selectedSalon.id)
      if (!res.data.success) {
        stopRingbackTone()
        setCallState('idle')
        setErrorMsg(res.data.message || 'Voice concierge is currently unavailable.')
        return
      }
      const { public_key, assistant_id } = res.data.data
      if (vapiRef.current) {
        await vapiRef.current.stop()
      }

      const vapi = new Vapi(public_key)
      vapiRef.current = vapi

      vapi.on('call-start', () => {
        stopRingbackTone()
        vapi.setMuted(false)
        setIsMuted(false)
        setCallState('listening')
      })
      vapi.on('speech-start', () => {
        stopRingbackTone()
        if (unmuteTimerRef.current) {
          window.clearTimeout(unmuteTimerRef.current)
          unmuteTimerRef.current = null
        }
        setCallState('speaking')
        if (autoMuteRef.current) {
          vapi.setMuted(true)
          setIsMuted(true)
        }
      })
      vapi.on('speech-end', () => {
        setCallState('listening')
        if (autoMuteRef.current && !manualMutedRef.current) {
          unmuteTimerRef.current = window.setTimeout(() => {
            vapi.setMuted(false)
            setIsMuted(false)
          }, 150)
        }
      })
      vapi.on('message', (msg: any) => {
        if (msg?.type === 'transcript' && msg?.role === 'user' && msg?.transcriptType === 'final') {
          setCallState((prev) => (prev === 'listening' ? 'thinking' : prev))
        }
      })
      vapi.on('local-volume-level', (vol: number) => {
        setMicLevel(Math.min(100, Math.round(vol * 100)))
      })
      vapi.on('call-end', () => {
        stopRingbackTone()
        if (unmuteTimerRef.current) {
          window.clearTimeout(unmuteTimerRef.current)
          unmuteTimerRef.current = null
        }
        manualMutedRef.current = false
        setCallState('idle')
        setIsMuted(false)
        setMicLevel(0)
      })
      vapi.on('error', (err: any) => {
        stopRingbackTone()
        if (unmuteTimerRef.current) {
          window.clearTimeout(unmuteTimerRef.current)
          unmuteTimerRef.current = null
        }
        manualMutedRef.current = false
        setCallState('idle')
        setIsMuted(false)
        setMicLevel(0)
        if (isCallEndedNotice(err)) {
          setErrorMsg('')
          return
        }
        setErrorMsg(formatVoiceError(err, 'Microphone or connection error. Please allow mic access.'))
      })

      await vapi.start(assistant_id, undefined, undefined, undefined, undefined, {
        clientSideNoiseCancellationEnabled: false,
      })
    } catch (err: any) {
      stopRingbackTone()
      setCallState('idle')
      setMicLevel(0)
      setErrorMsg(formatVoiceError(err, 'Could not connect to AI Concierge.'))
    }
  }

  const isInCall = callState !== 'idle'
  const loginTarget = user ? (user.is_superadmin ? '/superadmin' : '/dashboard') : '/login'
  const loginLabel = user ? (user.is_superadmin ? 'Superadmin Console' : 'Salon Dashboard') : 'Salon Partner Login'

  const serviceCategories = selectedSalon
    ? ['all', ...Array.from(new Set(selectedSalon.services.map((s) => s.category || 'hair')))]
    : ['all']
  const displayedServices = selectedSalon
    ? selectedSalon.services.filter((sv) => serviceCatFilter === 'all' || (sv.category || 'hair') === serviceCatFilter)
    : []

  const todayStatus = selectedSalon ? getTodayHoursText(selectedSalon.hours) : { isOpen: true, label: '' }
  const startingPrice = selectedSalon ? getStartingPrice(selectedSalon.services) : null

  return (
    <div className="min-h-screen bg-[#faf6f0] text-espresso-900 relative overflow-x-hidden flex flex-col">
      {/* Subtle Ambient Salon Atelier Glows */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute -top-40 -right-32 w-[520px] h-[520px] rounded-full bg-primary-200/35 blur-3xl" />
        <div className="absolute top-1/3 -left-40 w-[460px] h-[460px] rounded-full bg-salon-200/45 blur-3xl" />
      </div>

      {/* Top Luxury Navigation */}
      <header className="w-full border-b border-salon-200/80 bg-[#fffdf9]/85 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-espresso-900 text-salon-300 flex items-center justify-center shadow-sm border border-salon-400/40">
              <Scissors className="w-5 h-5 -rotate-45" />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="font-serif font-bold text-espresso-900 text-2xl tracking-tight leading-none">
                  SalonAI
                </span>
                <span className="text-[10px] uppercase tracking-[0.22em] text-salon-600 font-semibold hidden sm:inline">
                  Atelier
                </span>
              </div>
              <p className="text-[11px] text-stone-500 hidden sm:block">
                Luxury Hair Studios · Bridal Lounges · Grooming Bars
              </p>
            </div>
          </div>

          <Link
            to={loginTarget}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-espresso-900 bg-salon-100 hover:bg-salon-200/80 border border-salon-300/70 px-4 py-2 rounded-full transition-all shadow-sm"
          >
            {loginLabel}
            <ArrowRight className="w-3.5 h-3.5 text-primary-600" />
          </Link>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {/* Editorial Salon Hero */}
        <section className="text-center max-w-3xl mx-auto mb-8">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white/90 text-primary-700 text-xs font-semibold mb-4 border border-primary-200/80 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-salon-500" />
            <span>24×7 Hindi &amp; English AI Salon Concierge</span>
          </div>

          <h1 className="font-serif text-4xl sm:text-5xl lg:text-6xl font-semibold text-espresso-900 tracking-tight leading-[1.08]">
            Reserve Your Salon Chair,{' '}
            <span className="italic text-primary-600 font-medium">Effortlessly by Voice</span>
          </h1>
          <p className="text-stone-600 mt-3 text-sm sm:text-base max-w-2xl mx-auto leading-relaxed">
            Explore curated hair studios, bridal lounges, and grooming bars. Browse signature rate cards, meet master stylists, and book your appointment instantly in Hindi or English.
          </p>

          {/* Search + Category Pills */}
          <div className="mt-6 max-w-2xl mx-auto space-y-3">
            <div className="relative">
              <Search className="w-5 h-5 text-stone-400 absolute left-4 top-3.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search salon, stylist, city, or treatment (Haircut, Keratin, HydraFacial, Bridal)…"
                className="w-full bg-white/95 border border-salon-200 rounded-full pl-12 pr-5 py-3 text-sm shadow-sm placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-500/25 focus:border-primary-400"
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {TYPE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTypeFilter(f.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all border ${
                    typeFilter === f.id
                      ? 'bg-espresso-900 text-salon-100 border-espresso-900 shadow-sm'
                      : 'bg-white/80 text-stone-600 border-salon-200 hover:border-salon-300 hover:bg-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {isLoading ? (
          <div className="bg-white/90 rounded-3xl border border-salon-200 shadow-sm p-14 text-center text-stone-500">
            <Scissors className="w-8 h-8 mx-auto mb-3 text-primary-500 animate-pulse" />
            <p className="font-serif text-xl text-espresso-900">Preparing our salon directory…</p>
          </div>
        ) : salons.length === 0 ? (
          <div className="bg-white/90 rounded-3xl border border-salon-200 shadow-sm p-14 text-center text-stone-500">
            No salons are active right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Left Column: Curated Salons List */}
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-stone-500">
                  Curated Studios ({filteredSalons.length})
                </span>
                <span className="text-[11px] text-stone-400">Select a salon to talk or view menu</span>
              </div>

              <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                {filteredSalons.length === 0 ? (
                  <div className="bg-white/90 rounded-2xl border border-salon-200 p-8 text-center">
                    <p className="text-sm text-stone-600">No salon or treatment matched “{search}”.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('')
                        setTypeFilter('all')
                      }}
                      className="mt-2.5 text-xs font-semibold text-primary-600 hover:underline"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  filteredSalons.map((s) => {
                    const active = selectedSalonId === s.id
                    const minPrice = getStartingPrice(s.services)
                    const statusToday = getTodayHoursText(s.hours)
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleSalonChange(s.id)}
                        className={`w-full text-left p-4 rounded-2xl border transition-all relative overflow-hidden ${
                          active
                            ? 'bg-white border-primary-400 ring-2 ring-primary-500/20 shadow-md'
                            : 'bg-white/85 border-salon-200/80 hover:border-salon-300 hover:bg-white shadow-sm'
                        }`}
                      >
                        {active && (
                          <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-primary-500 to-salon-500" />
                        )}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 font-serif font-bold text-base border ${
                                active
                                  ? 'bg-espresso-900 text-salon-300 border-salon-400/50'
                                  : 'bg-salon-100 text-espresso-900 border-salon-200'
                              }`}
                            >
                              {getInitials(s.name)}
                            </div>
                            <div className="min-w-0">
                              <div className="font-serif font-semibold text-lg text-espresso-900 leading-snug truncate">
                                {s.name}
                              </div>
                              <div className="text-xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                                {s.city && (
                                  <span className="inline-flex items-center gap-0.5 font-medium text-stone-700">
                                    <MapPin className="w-3 h-3 text-primary-500" />
                                    {s.city}
                                  </span>
                                )}
                                <span className="text-stone-300">·</span>
                                <span className="capitalize">{s.business_type.replace('_', ' ')}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                                s.voice_ready
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {s.voice_ready && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                              {s.voice_ready ? 'AI Live' : 'Setup'}
                            </span>
                            {minPrice !== null && (
                              <span className="text-[11px] font-medium text-stone-500">
                                From ₹{minPrice.toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                        </div>

                        {s.description && (
                          <p className="text-xs text-stone-500 mt-2.5 line-clamp-2 leading-relaxed">
                            {s.description}
                          </p>
                        )}

                        <div className="mt-3 pt-2.5 border-t border-salon-100 flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {s.stylists.slice(0, 3).map((st, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-salon-50 text-stone-700 border border-salon-200/70"
                              >
                                <span className="w-3.5 h-3.5 rounded-full bg-primary-100 text-primary-700 text-[9px] font-bold flex items-center justify-center">
                                  {st.name[0]}
                                </span>
                                {st.name.split(' ')[0]}
                              </span>
                            ))}
                            {s.services.length > 0 && (
                              <span className="text-[11px] text-stone-400 ml-0.5">
                                · {s.services.length} services
                              </span>
                            )}
                          </div>

                          <span
                            className={`text-[11px] font-medium ${
                              statusToday.isOpen ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {statusToday.isOpen ? 'Open Today' : 'Closed Today'}
                          </span>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>

            {/* Right Column: Selected Salon Atelier Showcase & AI Voice Studio */}
            <div className="lg:col-span-7">
              {selectedSalon && (
                <div className="bg-white rounded-3xl border border-salon-200/90 shadow-xl overflow-hidden">
                  {/* Dark Espresso & Rose-Gold Atelier Header */}
                  <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3d1c26] text-white p-6 sm:p-7 relative overflow-hidden">
                    <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-primary-500/15 blur-2xl pointer-events-none" />
                    <div className="absolute -left-10 -bottom-12 w-40 h-40 rounded-full bg-salon-500/15 blur-2xl pointer-events-none" />

                    <div className="relative flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5 max-w-xl">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.2em] font-semibold text-salon-300">
                            <Crown className="w-3.5 h-3.5" />
                            {selectedSalon.business_type.replace('_', ' ')} Atelier
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              todayStatus.isOpen
                                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                                : 'bg-rose-500/20 text-rose-200 border border-rose-400/30'
                            }`}
                          >
                            {todayStatus.label}
                          </span>
                        </div>
                        <h2 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {selectedSalon.name}
                        </h2>
                        {selectedSalon.description && (
                          <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
                            {selectedSalon.description}
                          </p>
                        )}
                      </div>

                      {selectedSalon.phone && (
                        <a
                          href={`tel:${selectedSalon.phone}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-salon-100 transition-colors shrink-0"
                        >
                          <Phone className="w-3.5 h-3.5 text-salon-300" />
                          {selectedSalon.phone}
                        </a>
                      )}
                    </div>

                    <div className="relative mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-300">
                      {selectedSalon.address && (
                        <span className="inline-flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-primary-300 shrink-0 mt-0.5" />
                          <span>{selectedSalon.address}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-salon-300 shrink-0" />
                        <span>{formatHoursSummary(selectedSalon.hours)}</span>
                      </span>
                    </div>

                    {/* Studio Quick Metrics + Tabs */}
                    <div className="relative mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-4 text-xs">
                        <div>
                          <span className="text-stone-400">Menu: </span>
                          <span className="font-semibold text-white">{selectedSalon.services.length} Treatments</span>
                        </div>
                        <div>
                          <span className="text-stone-400">Team: </span>
                          <span className="font-semibold text-white">{selectedSalon.stylists.length} Stylists</span>
                        </div>
                        {startingPrice !== null && (
                          <div>
                            <span className="text-stone-400">From: </span>
                            <span className="font-semibold text-salon-300">₹{startingPrice.toLocaleString('en-IN')}</span>
                          </div>
                        )}
                      </div>

                      <div className="inline-flex rounded-full bg-black/30 p-1 border border-white/10">
                        {[
                          { id: 'concierge', label: 'AI Voice Desk' },
                          { id: 'menu', label: `Rate Card (${selectedSalon.services.length})` },
                          { id: 'stylists', label: `Stylists (${selectedSalon.stylists.length})` },
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                              activeTab === tab.id
                                ? 'bg-salon-400 text-espresso-950 font-semibold shadow-sm'
                                : 'text-stone-300 hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* TAB 1: AI Voice Concierge Studio */}
                  {activeTab === 'concierge' && (
                    <div className="p-6 sm:p-9 bg-gradient-to-b from-[#fffdf9] to-salon-50/40">
                      <div className="flex flex-col items-center text-center">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-salon-600 mb-1">
                          {isInCall ? `Connected · ${selectedSalon.name}` : 'Personal Receptionist'}
                        </span>
                        <h3 className="font-serif text-2xl font-semibold text-espresso-900">
                          {isInCall ? 'Listening to Your Request' : `Speak with ${selectedSalon.name}`}
                        </h3>
                        <p className="text-xs text-stone-500 mt-1 max-w-md">
                          {isInCall
                            ? 'Ask about haircut, facial, keratin prices, stylist slots, or book an appointment in Hindi or English.'
                            : 'Tap the rose-gold microphone to start a live voice call in Hindi or English.'}
                        </p>

                        {/* Interactive Sculptural Voice Orb */}
                        <div className="relative flex items-center justify-center my-8">
                          {isInCall && (
                            <>
                              <span
                                className={`absolute rounded-full transition-transform duration-150 ${
                                  callState === 'speaking'
                                    ? 'bg-emerald-400/20 animate-ping'
                                    : 'bg-primary-400/20'
                                }`}
                                style={{
                                  width: `${164 + micLevel * 0.7}px`,
                                  height: `${164 + micLevel * 0.7}px`,
                                }}
                              />
                              <span
                                className="absolute w-44 h-44 rounded-full border border-salon-300/60 animate-pulse"
                              />
                            </>
                          )}
                          {!isInCall && selectedSalon.voice_ready && (
                            <>
                              <span className="absolute w-40 h-40 rounded-full border border-salon-300/70" />
                              <span className="absolute w-36 h-36 rounded-full bg-primary-100/70 animate-pulse" />
                            </>
                          )}

                          <button
                            type="button"
                            disabled={!selectedSalon.voice_ready}
                            onClick={startCall}
                            aria-label={isInCall ? 'End voice call' : `Talk to ${selectedSalon.name} concierge`}
                            className={`relative z-10 w-28 h-28 rounded-full flex flex-col items-center justify-center shadow-2xl transition-all duration-200 focus:outline-none focus:ring-4 border-2 ${
                              !selectedSalon.voice_ready
                                ? 'bg-stone-200 text-stone-400 border-stone-300 cursor-not-allowed'
                                : callState === 'speaking'
                                ? 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white border-emerald-300 focus:ring-emerald-200 scale-105'
                                : isInCall
                                ? 'bg-gradient-to-br from-primary-600 to-espresso-900 text-white border-salon-300 focus:ring-primary-200'
                                : 'bg-gradient-to-br from-primary-600 via-primary-700 to-espresso-900 hover:scale-105 text-white border-salon-300/80 focus:ring-primary-200'
                            }`}
                          >
                            {callState === 'speaking' ? (
                              <Volume2 className="w-10 h-10 animate-pulse" />
                            ) : callState === 'connecting' ? (
                              <PhoneCall className="w-10 h-10 animate-bounce" />
                            ) : (
                              <Mic className="w-10 h-10" />
                            )}
                          </button>
                        </div>

                        {/* Equalizer + Status */}
                        <div className="min-h-[34px] flex flex-col items-center justify-center gap-2">
                          {isInCall && (
                            <div className="flex items-center gap-1 h-5 mb-1">
                              {[0, 0.15, 0.3, 0.45, 0.2, 0.35, 0.1].map((delay, i) => (
                                <span
                                  key={i}
                                  className={`w-1 rounded-full salon-wave-bar ${
                                    callState === 'speaking' ? 'bg-emerald-500 h-5' : 'bg-primary-500 h-4'
                                  }`}
                                  style={{ animationDelay: `${delay}s` }}
                                />
                              ))}
                            </div>
                          )}

                          {!selectedSalon.voice_ready ? (
                            <span className="text-xs px-3.5 py-1.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              AI Concierge is not published to Vapi for this salon yet
                            </span>
                          ) : callState === 'idle' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary-700 bg-primary-50 px-4 py-1.5 rounded-full border border-primary-200/80">
                              <Sparkles className="w-3.5 h-3.5" /> Tap Mic to Start Voice Booking
                            </span>
                          ) : callState === 'connecting' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs px-4 py-1.5 rounded-full bg-salon-100 text-espresso-900 font-semibold border border-salon-300">
                              <PhoneCall className="w-3.5 h-3.5 animate-pulse text-primary-600" />
                              Ringing &amp; connecting to {selectedSalon.name}…
                            </span>
                          ) : callState === 'speaking' ? (
                            <span className="text-xs px-4 py-1.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                              {autoMuteOnSpeak ? 'Concierge speaking… (Mic muted)' : 'Concierge speaking…'}
                            </span>
                          ) : callState === 'thinking' ? (
                            <span className="text-xs px-4 py-1.5 rounded-full bg-salon-100 text-espresso-900 font-semibold border border-salon-300">
                              Heard you · Replying…
                            </span>
                          ) : (
                            <span className="text-xs px-4 py-1.5 rounded-full bg-primary-50 text-primary-800 font-semibold border border-primary-200">
                              Listening… Speak now in Hindi or English
                            </span>
                          )}
                        </div>

                        <div className="mt-4 flex items-center justify-center">
                          <button
                            type="button"
                            onClick={toggleAutoMuteMode}
                            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                              autoMuteOnSpeak
                                ? 'bg-salon-100/90 border-salon-300 text-espresso-900'
                                : 'bg-white border-salon-200 text-stone-500 hover:text-espresso-900'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                autoMuteOnSpeak ? 'bg-emerald-500' : 'bg-stone-300'
                              }`}
                            />
                            Turn-Based Mic: {autoMuteOnSpeak ? 'Auto-Mute While AI Speaks (Echo Safe)' : 'Always Open (Barge-In)'}
                          </button>
                        </div>

                        {isInCall && (
                          <div className="mt-5 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={toggleMute}
                              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
                                isMuted
                                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                                  : 'bg-white border-salon-200 text-espresso-900 hover:bg-salon-50'
                              }`}
                            >
                              {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-emerald-600" />}
                              {isMuted ? 'Unmute Mic' : 'Mute Mic'}
                            </button>

                            <button
                              type="button"
                              onClick={stopCall}
                              className="inline-flex items-center gap-2 px-5 py-2 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors"
                            >
                              <PhoneOff className="w-3.5 h-3.5" /> End Call
                            </button>
                          </div>
                        )}

                        {errorMsg && (
                          <div className="mt-5 w-full p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                            {errorMsg}
                          </div>
                        )}

                        {/* Suggested Voice Prompts */}
                        <div className="mt-7 w-full pt-5 border-t border-salon-200/70">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-stone-400 mb-2.5">
                            Try Asking On Call
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {SAMPLE_PROMPTS.map((p, idx) => (
                              <span
                                key={idx}
                                className="text-[11px] px-3 py-1 rounded-full bg-white border border-salon-200 text-stone-600 shadow-sm"
                              >
                                “{p}”
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: Boutique Service Menu & Rate Card */}
                  {activeTab === 'menu' && (
                    <div className="p-6 sm:p-7 bg-[#fffdf9]">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                        <div>
                          <h3 className="font-serif text-2xl font-semibold text-espresso-900 flex items-center gap-2">
                            <Palette className="w-5 h-5 text-primary-600" />
                            Signature Rate Card
                          </h3>
                          <p className="text-xs text-stone-500">Transparent INR pricing &amp; session duration</p>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {serviceCategories.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setServiceCatFilter(cat)}
                              className={`px-3 py-1 rounded-full text-xs font-medium capitalize border transition-colors ${
                                serviceCatFilter === cat
                                  ? 'bg-espresso-900 text-salon-100 border-espresso-900'
                                  : 'bg-salon-50 text-stone-600 border-salon-200 hover:bg-salon-100'
                              }`}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      </div>

                      {displayedServices.length === 0 ? (
                        <p className="text-sm text-stone-400 py-8 text-center">No services listed in this category.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {displayedServices.map((sv, idx) => (
                            <div
                              key={idx}
                              className="p-4 rounded-2xl bg-salon-50/60 border border-salon-200/80 hover:border-primary-300 transition-colors flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full bg-white text-primary-700 border border-primary-200/70">
                                    {sv.category || 'salon'}
                                  </span>
                                  <span className="text-[11px] text-stone-500">{sv.duration_minutes} min</span>
                                </div>
                                <div className="font-medium text-sm text-espresso-900 mt-1.5">{sv.name}</div>
                              </div>
                              <div className="font-serif text-xl font-bold text-espresso-900 shrink-0">
                                {sv.price !== null ? `₹${sv.price.toLocaleString('en-IN')}` : 'On Request'}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="mt-6 pt-4 border-t border-salon-200/70 flex items-center justify-between flex-wrap gap-3">
                        <span className="text-xs text-stone-500">
                          Ready to book one of these treatments?
                        </span>
                        <button
                          type="button"
                          onClick={startCall}
                          disabled={!selectedSalon.voice_ready}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          {isInCall ? 'Return to Live Call' : 'Book by Voice Now'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: Master Stylists & Weekly Hours */}
                  {activeTab === 'stylists' && (
                    <div className="p-6 sm:p-7 bg-[#fffdf9] space-y-6">
                      <div>
                        <h3 className="font-serif text-2xl font-semibold text-espresso-900 flex items-center gap-2 mb-3">
                          <HeartHandshake className="w-5 h-5 text-primary-600" />
                          Master Stylists &amp; Specialists
                        </h3>
                        {selectedSalon.stylists.length === 0 ? (
                          <p className="text-sm text-stone-400">No stylists listed yet.</p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {selectedSalon.stylists.map((st, idx) => (
                              <div
                                key={idx}
                                className="p-4 rounded-2xl bg-salon-50/70 border border-salon-200/80 flex items-center gap-3.5"
                              >
                                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary-600 to-espresso-900 text-salon-100 font-serif font-bold text-lg flex items-center justify-center shrink-0 shadow-sm">
                                  {getInitials(st.name)}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-sm text-espresso-900 truncate">{st.name}</div>
                                  <div className="text-xs text-primary-700 font-medium capitalize">
                                    {(st.staff_type || 'stylist').replace('_', ' ')}
                                  </div>
                                  {st.specialization && (
                                    <div className="text-[11px] text-stone-500 mt-0.5 line-clamp-1">
                                      {st.specialization}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-5 border-t border-salon-200/70">
                        <h4 className="font-serif text-xl font-semibold text-espresso-900 mb-3 flex items-center gap-2">
                          <Clock className="w-4 h-4 text-salon-600" />
                          Studio Opening Hours
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {FULL_WEEKDAYS.map((day, wd) => {
                            const rows = selectedSalon.hours.filter((h) => h.weekday === wd)
                            const isToday = wd === getTodayWeekdayIndex()
                            const closed = rows.length === 0 || rows.every((h) => h.is_closed)
                            const txt = closed
                              ? 'Closed'
                              : rows
                                  .filter((h) => !h.is_closed && h.opens_at && h.closes_at)
                                  .map((h) => `${h.opens_at} – ${h.closes_at}`)
                                  .join(' & ')
                            return (
                              <div
                                key={day}
                                className={`flex items-center justify-between px-3.5 py-2 rounded-xl border ${
                                  isToday
                                    ? 'bg-primary-50/70 border-primary-300 font-semibold text-espresso-900'
                                    : 'bg-salon-50/40 border-salon-200/70 text-stone-700'
                                }`}
                              >
                                <span>
                                  {day} {isToday && <span className="text-[10px] text-primary-700">(Today)</span>}
                                </span>
                                <span className={closed ? 'text-rose-600' : 'text-stone-600'}>{txt}</span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
