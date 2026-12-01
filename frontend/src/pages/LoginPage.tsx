import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthContext'
import { Scissors, Sparkles, Crown, CalendarCheck2, Mic } from 'lucide-react'

const DEMO_ACCOUNTS = [
  { label: 'Aura Luxe Salon (Bengaluru)', email: 'owner@auraluxe.in', pass: 'Demo@1234', tag: 'Unisex Studio' },
  { label: 'Velvet Scissors (Mumbai)', email: 'owner@velvetscissors.in', pass: 'Demo@1234', tag: 'Barbershop' },
  { label: 'Noor Bridal Studio (Ujjain)', email: 'owner@noorbridal.in', pass: 'Demo@1234', tag: 'Bridal' },
  { label: 'Superadmin Console', email: 'superadmin@salonai.in', pass: 'Admin@1234', tag: 'Platform' },
]

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true); setError('')
    try {
      const u = await login(email, password)
      navigate(u.is_superadmin ? '/superadmin' : '/dashboard')
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Invalid email or password')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#faf6f0] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl bg-white rounded-3xl shadow-2xl border border-salon-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Luxury Editorial Showcase */}
        <div className="lg:col-span-6 bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3d1c26] text-white p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-60 h-60 rounded-full bg-primary-500/20 blur-3xl pointer-events-none" />
          <div className="absolute -left-16 -bottom-16 w-56 h-56 rounded-full bg-salon-500/15 blur-3xl pointer-events-none" />

          <div className="relative">
            <div className="inline-flex items-center gap-2.5 mb-6">
              <div className="w-10 h-10 rounded-full bg-white/10 border border-salon-400/40 text-salon-300 flex items-center justify-center">
                <Scissors className="w-5 h-5 -rotate-45" />
              </div>
              <div>
                <span className="font-serif text-2xl font-bold tracking-tight">SalonAI</span>
                <span className="ml-2 text-[10px] uppercase tracking-[0.2em] text-salon-300">Atelier</span>
              </div>
            </div>

            <h2 className="font-serif text-3xl sm:text-4xl font-semibold leading-tight">
              Where Hospitality Meets{' '}
              <span className="italic text-salon-300 font-medium">Effortless Scheduling</span>
            </h2>
            <p className="text-stone-300 text-sm mt-3 leading-relaxed">
              Manage stylists, signature service menus, shift breaks, and your 24×7 Hindi &amp; English AI voice receptionist from one refined studio desk.
            </p>
          </div>

          <div className="relative space-y-3 mt-8 pt-6 border-t border-white/10 text-xs">
            <div className="flex items-center gap-3 text-stone-200">
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-salon-300 shrink-0">
                <Mic className="w-4 h-4" />
              </div>
              <span>Bilingual Hindi &amp; English Voice Booking Concierge</span>
            </div>
            <div className="flex items-center gap-3 text-stone-200">
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-primary-300 shrink-0">
                <CalendarCheck2 className="w-4 h-4" />
              </div>
              <span>Zero Double-Bookings with Stylist Shift &amp; Break Awareness</span>
            </div>
            <div className="flex items-center gap-3 text-stone-200">
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-salon-300 shrink-0">
                <Crown className="w-4 h-4" />
              </div>
              <span>Multi-Salon SaaS Console &amp; Client Voice Portal</span>
            </div>
          </div>
        </div>

        {/* Right Sign-in Panel */}
        <div className="lg:col-span-6 p-8 sm:p-10 bg-[#fffdf9] flex flex-col justify-center">
          <div className="mb-6">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary-700">
              <Sparkles className="w-3.5 h-3.5 text-salon-500" /> Partner Portal
            </span>
            <h1 className="font-serif text-3xl font-semibold text-espresso-900 mt-1">
              Welcome Back
            </h1>
            <p className="text-stone-500 text-sm mt-0.5">
              Sign in as a Salon Owner or Platform Superadmin
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full bg-white border border-salon-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-400"
                placeholder="owner@auraluxe.in"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 mb-1.5">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full bg-white border border-salon-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-400"
                placeholder="••••••••"
              />
            </div>
            {error && (
              <p className="text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 text-xs">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-primary-600 to-espresso-900 text-white py-2.5 rounded-xl font-semibold text-sm hover:opacity-95 disabled:opacity-50 transition-all shadow-md"
            >
              {loading ? 'Signing in…' : 'Enter Studio Console'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-salon-200/80">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-stone-400 mb-2.5">
              Quick-fill Demo Accounts
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => { setEmail(acc.email); setPassword(acc.pass); setError('') }}
                  className="text-left text-xs px-3 py-2 rounded-xl bg-salon-50/80 hover:bg-primary-50/70 text-espresso-900 flex items-center justify-between border border-salon-200/80 transition-colors"
                >
                  <span className="font-medium truncate mr-2">{acc.label}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-salon-200 text-stone-600 shrink-0">
                    {acc.tag}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="text-center mt-6">
            <Link to="/" className="text-xs font-semibold text-primary-700 hover:underline">
              ← Back to Salon Client Voice Portal
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
