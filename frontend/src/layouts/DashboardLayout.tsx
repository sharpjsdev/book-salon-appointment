import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthContext'
import { clsx } from 'clsx'
import {
  LayoutDashboard, Calendar, Users, Scissors, Settings,
  LogOut, PhoneCall, Bot, BarChart3, ClipboardList, Mic, Menu, X,
} from 'lucide-react'

const NAV_ITEMS = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Overview' },
  { to: '/appointments', icon: Calendar, label: 'Appointments' },
  { to: '/customers', icon: Users, label: 'Clients' },
  { to: '/stylists', icon: Scissors, label: 'Stylists' },
  { to: '/services', icon: ClipboardList, label: 'Service Menu' },
  { to: '/agents', icon: Bot, label: 'AI Concierge' },
  { to: '/calls', icon: PhoneCall, label: 'Call Logs' },
  { to: '/analytics', icon: BarChart3, label: 'Analytics' },
  { to: '/settings', icon: Settings, label: 'Studio Settings' },
]

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { tenant, user, logout } = useAuth()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  const sidebarContent = (
    <>
      <div className="p-5 border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary-600 to-salon-600 text-white flex items-center justify-center shrink-0 border border-salon-300/40 shadow-sm">
              <Scissors className="w-4 h-4 -rotate-45" />
            </div>
            <div className="min-w-0">
              <p className="font-serif font-semibold text-base text-white truncate leading-tight">
                {tenant?.name || 'SalonAI'}
              </p>
              <p className="text-[11px] text-salon-300/80 capitalize tracking-wide">
                {(tenant?.business_type || 'Salon').replace('_', ' ')} Studio
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-stone-400 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map(({ to, icon: Icon, label }) => {
          const active = location.pathname.startsWith(to)
          return (
            <Link
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              className={clsx(
                'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all',
                active
                  ? 'bg-gradient-to-r from-primary-600 to-primary-700 text-white shadow-sm border border-primary-400/30'
                  : 'text-stone-300 hover:bg-white/5 hover:text-salon-100'
              )}
            >
              <Icon className={clsx('w-4 h-4', active ? 'text-salon-200' : 'text-stone-400')} />
              {label}
            </Link>
          )
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3 bg-espresso-950/60">
        <Link
          to="/"
          className="flex items-center justify-center gap-2 text-espresso-950 bg-salon-300 hover:bg-salon-200 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
        >
          <Mic className="w-3.5 h-3.5" />
          Open Client Voice Portal
        </Link>
        <div className="text-[11px] text-stone-400 truncate px-1">{user?.email}</div>
        <button
          onClick={logout}
          className="flex items-center gap-2 text-stone-300 hover:text-white text-xs font-medium w-full px-1 py-1"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </>
  )

  return (
    <div className="min-h-screen flex bg-[#faf6f0]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 bg-espresso-900 text-white flex-col fixed h-full border-r border-salon-700/20">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 bg-espresso-900 text-white flex flex-col h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="lg:ml-64 flex-1 flex flex-col min-h-screen min-w-0">
        {/* Mobile Topbar */}
        <header className="lg:hidden sticky top-0 z-20 bg-espresso-900 text-white px-4 h-14 flex items-center justify-between border-b border-white/10">
          <button type="button" onClick={() => setMobileOpen(true)} className="p-1.5 text-salon-200">
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-serif font-semibold text-lg truncate">{tenant?.name || 'SalonAI'}</span>
          <Link to="/" className="text-xs text-salon-300 font-medium">Portal</Link>
        </header>

        <main className="flex-1 p-5 sm:p-8 min-w-0">
          {children}
        </main>
      </div>
    </div>
  )
}
