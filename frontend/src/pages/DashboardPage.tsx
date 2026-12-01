import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../features/auth/AuthContext'
import { appointmentsApi, staffApi, servicesApi } from '../services/api'
import { Calendar, Users, Scissors, TrendingUp, User, Phone, Bot, Sparkles, ArrowRight } from 'lucide-react'

function StatCard({ icon: Icon, label, value, color }: {
  icon: any; label: string; value: string | number; color: string
}) {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-salon-200/80 p-5 hover:border-primary-300/70 transition-colors">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">{label}</p>
          <p className="font-serif text-3xl font-bold text-espresso-900 mt-1">{value}</p>
        </div>
        <div className={`p-3 rounded-2xl ${color}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const { user, tenant } = useAuth()

  const { data: appointments } = useQuery({
    queryKey: ['appointments'],
    queryFn: () => appointmentsApi.list(),
    enabled: !!tenant,
    refetchInterval: 30000,
  })

  const { data: staff } = useQuery({
    queryKey: ['staff'],
    queryFn: () => staffApi.list(),
    enabled: !!tenant,
  })

  const { data: services } = useQuery({
    queryKey: ['services'],
    queryFn: () => servicesApi.list(),
    enabled: !!tenant,
  })

  const apptList = appointments?.data?.data || []
  const upcomingOrToday = apptList.filter((a: any) => {
    const d = new Date(a.starts_at)
    const today = new Date()
    return d.toDateString() === today.toDateString()
  })

  return (
    <div>
      {/* Salon Studio Welcome Banner */}
      <div className="mb-7 rounded-3xl bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#3d1c26] text-white p-6 sm:p-7 shadow-lg relative overflow-hidden">
        <div className="absolute -right-10 -top-10 w-44 h-44 rounded-full bg-primary-500/20 blur-2xl pointer-events-none" />
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.2em] text-salon-300 font-semibold">
              <Sparkles className="w-3.5 h-3.5" /> Salon Studio Desk
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold mt-1">
              Namaste, {user?.full_name?.split(' ')[0]}
            </h1>
            <p className="text-stone-300 text-xs sm:text-sm mt-1">
              {tenant?.name} · {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              to="/appointments"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-salon-300 hover:bg-salon-200 text-espresso-950 text-xs font-semibold transition-colors"
            >
              <Calendar className="w-3.5 h-3.5" /> Appointments
            </Link>
            <Link
              to="/agents"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-medium transition-colors"
            >
              <Bot className="w-3.5 h-3.5 text-salon-300" /> Test AI Concierge
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
        <StatCard icon={Calendar} label="Today’s Chairs" value={upcomingOrToday.length}
          color="bg-primary-50 text-primary-600 border border-primary-100" />
        <StatCard icon={TrendingUp} label="Total Bookings" value={apptList.length}
          color="bg-emerald-50 text-emerald-700 border border-emerald-100" />
        <StatCard icon={Users} label="Master Stylists" value={staff?.data?.data?.length || 0}
          color="bg-salon-100 text-salon-700 border border-salon-200" />
        <StatCard icon={Scissors} label="Menu Treatments" value={services?.data?.data?.length || 0}
          color="bg-purple-50 text-purple-700 border border-purple-100" />
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-salon-200/80 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-serif text-2xl font-semibold text-espresso-900">Recent &amp; Upcoming Appointments</h2>
          <Link to="/appointments" className="text-xs font-semibold text-primary-700 hover:underline">
            View full calendar →
          </Link>
        </div>
        {apptList.length === 0 ? (
          <div className="text-center py-12 text-stone-400">
            <Calendar className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <p className="text-sm">No appointments booked yet</p>
          </div>
        ) : (
          <div className="space-y-3">
            {apptList.slice(0, 8).map((a: any) => (
              <div key={a.id} className="flex items-center gap-4 p-3.5 rounded-2xl bg-salon-50/70 border border-salon-200/60 hover:border-primary-200 transition-colors">
                <div className="text-xs font-mono text-espresso-900 w-24 shrink-0 bg-white px-2.5 py-1.5 rounded-xl border border-salon-200 text-center">
                  <div className="font-semibold">{new Date(a.starts_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</div>
                  <div className="text-stone-400 text-[11px]">
                    {new Date(a.starts_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-espresso-900 flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-primary-600" />
                      {a.customer_name || 'Client'}
                    </span>
                    {a.customer_phone && (
                      <span className="text-xs text-stone-500 flex items-center gap-1">
                        <Phone className="w-3 h-3" /> {a.customer_phone}
                      </span>
                    )}
                    {a.booking_reference && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-white border border-salon-200 text-stone-500">
                        {a.booking_reference}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    <span className="font-medium text-espresso-800">{a.stylist_name || 'Any Stylist'}</span> · {a.service_name || 'Service'} ·{' '}
                    <span className="capitalize">{a.source}</span>
                  </div>
                </div>
                <span className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                  a.status === 'confirmed' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                  a.status === 'pending' ? 'bg-amber-50 text-amber-800 border border-amber-200' :
                  'bg-stone-100 text-stone-600 border border-stone-200'
                }`}>
                  {a.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
