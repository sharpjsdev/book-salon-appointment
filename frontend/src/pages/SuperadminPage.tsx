import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { superadminApi } from '../services/api'
import { useAuth } from '../features/auth/AuthContext'
import {
  ShieldCheck, Plus, Scissors, Eye, EyeOff, Pencil, Trash2, Bot, MapPin, Phone, X,
  LogOut, Mic, Search, UserCheck, CreditCard, Users, Radio, RefreshCw, CheckCircle2, AlertTriangle,
} from 'lucide-react'

type SuperMenu = 'salons' | 'plans' | 'owners' | 'voice'

type SuperSalon = {
  id: string
  name: string
  slug: string
  business_type: string
  plan: string
  plan_name: string
  plan_price_monthly: number
  status: string
  enabled: boolean
  city: string | null
  address: string | null
  phone: string | null
  description: string | null
  owner_name: string | null
  owner_email: string | null
  stylists_count: number
  services_count: number
  appointments_count: number
  calls_count: number
  voice_ready: boolean
}

type SaasPlan = {
  id: string
  code: string
  name: string
  description: string | null
  price_monthly: number
  billing_cycle: string
  max_stylists: number
  max_agents: number
  max_monthly_calls: number
  features: string[]
  is_active: boolean
  sort_order: number
  salons_count: number
}

type SalonOwner = {
  id: string
  full_name: string
  email: string
  is_active: boolean
  role: string
  salon_id: string
  salon_name: string
  salon_plan: string
  salon_enabled: boolean
}

type PlatformStatus = {
  backend_url: string
  webhook_url: string
  detected_ngrok_url?: string | null
  tunnel_mismatch?: boolean
  vapi_public_key_set: boolean
  vapi_private_key_set: boolean
  vapi_webhook_secret_set: boolean
  webhook_reachable: boolean
  health_status_code: number | null
  health_error: string | null
}

const PLAN_BADGES: Record<string, string> = {
  starter: 'bg-slate-100 text-slate-700 border-slate-200',
  studio: 'bg-rose-50 text-primary-700 border-rose-200',
  luxury: 'bg-amber-50 text-amber-700 border-amber-200',
}

export default function SuperadminPage() {
  const qc = useQueryClient()
  const { user, logout } = useAuth()

  const [activeMenu, setActiveMenu] = useState<SuperMenu>('salons')
  const [search, setSearch] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const [showCreateSalon, setShowCreateSalon] = useState(false)
  const [editingSalon, setEditingSalon] = useState<SuperSalon | null>(null)

  const [name, setName] = useState('')
  const [businessType, setBusinessType] = useState('salon')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [description, setDescription] = useState('')
  const [plan, setPlan] = useState('starter')
  const [enabled, setEnabled] = useState(true)
  const [ownerName, setOwnerName] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')

  const [editName, setEditName] = useState('')
  const [editCity, setEditCity] = useState('')
  const [editAddress, setEditAddress] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [editPlan, setEditPlan] = useState('starter')

  const [showPlanModal, setShowPlanModal] = useState(false)
  const [editingPlan, setEditingPlan] = useState<SaasPlan | null>(null)
  const [planCode, setPlanCode] = useState('')
  const [planName, setPlanName] = useState('')
  const [planDesc, setPlanDesc] = useState('')
  const [planPrice, setPlanPrice] = useState('0')
  const [planMaxStylists, setPlanMaxStylists] = useState('3')
  const [planMaxAgents, setPlanMaxAgents] = useState('1')
  const [planMaxCalls, setPlanMaxCalls] = useState('300')
  const [planFeaturesText, setPlanFeaturesText] = useState('')
  const [planActive, setPlanActive] = useState(true)
  const [planSortOrder, setPlanSortOrder] = useState('0')

  const { data: salonsRes, isLoading: salonsLoading } = useQuery({
    queryKey: ['superadmin-salons'],
    queryFn: () => superadminApi.listSalons(),
    enabled: !!user?.is_superadmin,
  })

  const { data: plansRes, isLoading: plansLoading } = useQuery({
    queryKey: ['superadmin-plans'],
    queryFn: () => superadminApi.listPlans(),
    enabled: !!user?.is_superadmin,
  })

  const { data: ownersRes, isLoading: ownersLoading } = useQuery({
    queryKey: ['superadmin-owners'],
    queryFn: () => superadminApi.listOwners(),
    enabled: !!user?.is_superadmin && activeMenu === 'owners',
  })

  const { data: platformRes, isLoading: platformLoading, refetch: refetchPlatform } = useQuery({
    queryKey: ['superadmin-platform-status'],
    queryFn: () => superadminApi.getPlatformStatus(),
    enabled: !!user?.is_superadmin && activeMenu === 'voice',
  })

  const createSalon = useMutation({
    mutationFn: () =>
      superadminApi.createSalon({
        name: name.trim(),
        business_type: businessType,
        city: city.trim() || null,
        address: address.trim() || null,
        phone: phone.trim() || null,
        description: description.trim() || null,
        plan,
        enabled,
        owner_name: ownerName.trim(),
        owner_email: ownerEmail.trim(),
        owner_password: ownerPassword,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      await qc.invalidateQueries({ queryKey: ['superadmin-plans'] })
      setShowCreateSalon(false)
      setErrorMsg('')
      setName(''); setCity(''); setAddress(''); setPhone(''); setDescription('')
      setPlan('starter'); setEnabled(true); setOwnerName(''); setOwnerEmail(''); setOwnerPassword('')
      setStatusMsg('New salon & owner account registered successfully!')
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.detail || 'Could not register salon'),
  })

  const updateSalon = useMutation({
    mutationFn: () => {
      if (!editingSalon) throw new Error('No salon selected')
      return superadminApi.updateSalon(editingSalon.id, {
        name: editName.trim(),
        city: editCity.trim() || null,
        address: editAddress.trim() || null,
        phone: editPhone.trim() || null,
        description: editDesc.trim() || null,
        plan: editPlan,
      })
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      await qc.invalidateQueries({ queryKey: ['superadmin-plans'] })
      setEditingSalon(null)
      setStatusMsg('Salon info & plan updated!')
    },
  })

  const toggleSalonStatus = useMutation({
    mutationFn: ({ id, nextEnabled }: { id: string; nextEnabled: boolean }) =>
      superadminApi.toggleSalonStatus(id, nextEnabled),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      setStatusMsg(res.data.message || 'Salon status updated')
    },
  })

  const deleteSalon = useMutation({
    mutationFn: (id: string) => superadminApi.deleteSalon(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      await qc.invalidateQueries({ queryKey: ['superadmin-plans'] })
      setStatusMsg('Salon deleted.')
    },
  })

  const syncSalonVoice = useMutation({
    mutationFn: (id: string) => superadminApi.syncSalonVoice(id),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      setStatusMsg(res.data.message || 'AI Concierge synced to Vapi')
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.detail || 'Voice sync failed'),
  })

  const syncAllVoices = useMutation({
    mutationFn: () => superadminApi.syncAllVoices(),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      setStatusMsg(res.data.message || 'All active salon assistants synced')
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.detail || 'Bulk sync failed'),
  })

  const detectTunnelAndSync = useMutation({
    mutationFn: () => superadminApi.detectTunnelAndSync(true),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      await refetchPlatform()
      setStatusMsg(res.data.message || 'Ngrok tunnel detected & salons synced')
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.detail || 'Tunnel sync failed'),
  })

  const savePlan = useMutation({
    mutationFn: () => {
      const features = planFeaturesText.split('\n').map((s) => s.trim()).filter(Boolean)
      const payload = {
        name: planName.trim(),
        description: planDesc.trim() || null,
        price_monthly: Number(planPrice) || 0,
        billing_cycle: 'monthly',
        max_stylists: Number(planMaxStylists) || 1,
        max_agents: Number(planMaxAgents) || 1,
        max_monthly_calls: Number(planMaxCalls) || 100,
        features,
        is_active: planActive,
        sort_order: Number(planSortOrder) || 0,
      }
      if (editingPlan) return superadminApi.updatePlan(editingPlan.id, payload)
      return superadminApi.createPlan({ ...payload, code: planCode.trim() })
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['superadmin-plans'] })
      await qc.invalidateQueries({ queryKey: ['superadmin-salons'] })
      setShowPlanModal(false)
      setEditingPlan(null)
      setErrorMsg('')
      setStatusMsg(res.data.message || 'SaaS plan saved!')
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.detail || 'Could not save plan'),
  })

  const togglePlanActive = useMutation({
    mutationFn: ({ id, nextActive }: { id: string; nextActive: boolean }) =>
      superadminApi.updatePlan(id, { is_active: nextActive }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['superadmin-plans'] })
      setStatusMsg('Plan visibility updated!')
    },
  })

  const deletePlan = useMutation({
    mutationFn: (id: string) => superadminApi.deletePlan(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['superadmin-plans'] })
      setStatusMsg('SaaS plan deleted.')
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.detail || 'Cannot delete plan'),
  })

  const toggleOwnerStatus = useMutation({
    mutationFn: ({ id, nextActive }: { id: string; nextActive: boolean }) =>
      superadminApi.toggleOwnerStatus(id, nextActive),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['superadmin-owners'] })
      setStatusMsg(res.data.message || 'Owner status updated')
    },
  })

  const salons: SuperSalon[] = salonsRes?.data?.data || []
  const plans: SaasPlan[] = plansRes?.data?.data || []
  const activePlans = plans.filter((p) => p.is_active)
  const owners: SalonOwner[] = ownersRes?.data?.data || []
  const platformStatus: PlatformStatus | undefined = platformRes?.data?.data

  const filteredSalons = salons.filter((c) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      c.name.toLowerCase().includes(q) ||
      (c.city || '').toLowerCase().includes(q) ||
      (c.owner_email || '').toLowerCase().includes(q) ||
      c.plan.toLowerCase().includes(q) ||
      (c.plan_name || '').toLowerCase().includes(q)
    )
  })

  const enabledCount = salons.filter((c) => c.enabled).length
  const totalBookings = salons.reduce((acc, c) => acc + (c.appointments_count || 0), 0)
  const totalCalls = salons.reduce((acc, c) => acc + (c.calls_count || 0), 0)
  const monthlyMRR = salons
    .filter((c) => c.enabled)
    .reduce((acc, c) => acc + (c.plan_price_monthly || 0), 0)

  const openEditSalon = (c: SuperSalon) => {
    setEditingSalon(c)
    setEditName(c.name)
    setEditCity(c.city || '')
    setEditAddress(c.address || '')
    setEditPhone(c.phone || '')
    setEditDesc(c.description || '')
    setEditPlan(c.plan || 'starter')
    setErrorMsg('')
  }

  const openCreatePlan = () => {
    setEditingPlan(null)
    setPlanCode('')
    setPlanName('')
    setPlanDesc('')
    setPlanPrice('1999')
    setPlanMaxStylists('5')
    setPlanMaxAgents('2')
    setPlanMaxCalls('1000')
    setPlanFeaturesText('Hindi & English AI Concierge\nPublic Salon Portal\nSmart Stylist Slot Booking')
    setPlanActive(true)
    setPlanSortOrder(String(plans.length + 1))
    setErrorMsg('')
    setShowPlanModal(true)
  }

  const openEditPlan = (p: SaasPlan) => {
    setEditingPlan(p)
    setPlanCode(p.code)
    setPlanName(p.name)
    setPlanDesc(p.description || '')
    setPlanPrice(String(p.price_monthly))
    setPlanMaxStylists(String(p.max_stylists))
    setPlanMaxAgents(String(p.max_agents))
    setPlanMaxCalls(String(p.max_monthly_calls))
    setPlanFeaturesText((p.features || []).join('\n'))
    setPlanActive(p.is_active)
    setPlanSortOrder(String(p.sort_order))
    setErrorMsg('')
    setShowPlanModal(true)
  }

  const MENU_ITEMS: { id: SuperMenu; label: string; icon: any; badge?: number }[] = [
    { id: 'salons', label: 'Salons', icon: Scissors, badge: salons.length },
    { id: 'plans', label: 'SaaS Plans', icon: CreditCard, badge: plans.length },
    { id: 'owners', label: 'Salon Owners', icon: Users },
    { id: 'voice', label: 'Voice & Webhook', icon: Radio },
  ]

  return (
    <div className="min-h-screen bg-[#faf6f0] flex flex-col">
      <header className="bg-espresso-900 text-white border-b border-white/10 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary-600 to-salon-600 flex items-center justify-center border border-salon-300/40">
              <ShieldCheck className="w-5 h-5 text-salon-100" />
            </div>
            <div>
              <div className="font-serif font-semibold text-base sm:text-lg">SalonAI · Superadmin Atelier</div>
              <div className="text-xs text-stone-400 hidden sm:block">{user?.email}</div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-espresso-950 font-semibold bg-salon-300 hover:bg-salon-200 px-3.5 py-1.5 rounded-full transition-colors"
            >
              <Mic className="w-3.5 h-3.5" /> Client Portal (/)
            </Link>
            <button
              onClick={logout}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-stone-300 hover:text-white px-3 py-1.5 rounded-full hover:bg-white/10"
            >
              <LogOut className="w-4 h-4" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex flex-col md:flex-row gap-6 flex-1">
        <aside className="w-full md:w-60 shrink-0">
          <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm p-2.5 space-y-1">
            <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Platform Menu
            </div>
            {MENU_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeMenu === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setActiveMenu(item.id); setErrorMsg(''); setStatusMsg('') }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-stone-900 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-stone-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      isActive ? 'bg-stone-700 text-white' : 'bg-stone-100 text-slate-600'
                    }`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </aside>

        <main className="flex-1 min-w-0">
          {statusMsg && (
            <div className="mb-5 p-3 rounded-xl bg-green-50 border border-green-200 text-sm text-green-800 flex items-center justify-between">
              <span>{statusMsg}</span>
              <button onClick={() => setStatusMsg('')} className="text-green-600 hover:text-green-800">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {errorMsg && !showCreateSalon && !showPlanModal && (
            <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between">
              <span>{errorMsg}</span>
              <button onClick={() => setErrorMsg('')} className="text-red-500 hover:text-red-700">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeMenu === 'salons' && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Registered Salons</h1>
                  <p className="text-slate-500 text-sm">
                    Onboard salons with owner logins, assign SaaS plans, and toggle visibility on /
                  </p>
                </div>
                <button
                  onClick={() => { setShowCreateSalon(true); setErrorMsg('') }}
                  className="inline-flex items-center gap-2 bg-primary-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-primary-700 shadow-sm"
                >
                  <Plus className="w-4 h-4" /> Register New Salon
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 mb-6">
                <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-sm">
                  <div className="text-xs text-slate-500">Total Salons</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">{salons.length}</div>
                </div>
                <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-sm">
                  <div className="text-xs text-slate-500">Active (Live on /)</div>
                  <div className="text-2xl font-bold text-emerald-600 mt-1">{enabledCount}</div>
                </div>
                <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-sm">
                  <div className="text-xs text-slate-500">Est. Monthly MRR</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">₹{monthlyMRR.toLocaleString('en-IN')}</div>
                </div>
                <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-sm">
                  <div className="text-xs text-slate-500">Total Bookings</div>
                  <div className="text-2xl font-bold text-primary-600 mt-1">{totalBookings}</div>
                </div>
                <div className="bg-white rounded-xl border border-stone-200/80 p-4 shadow-sm">
                  <div className="text-xs text-slate-500">Total AI Calls</div>
                  <div className="text-2xl font-bold text-indigo-600 mt-1">{totalCalls}</div>
                </div>
              </div>

              <div className="mb-5 relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search salon, city, owner email, or plan…"
                  className="w-full border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500/30"
                />
              </div>

              {salonsLoading ? (
                <div className="bg-white rounded-2xl border border-stone-200 p-12 text-center text-slate-400">Loading salons…</div>
              ) : filteredSalons.length === 0 ? (
                <div className="bg-white rounded-2xl border border-stone-200 p-12 text-center text-slate-400">
                  No salons found.
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-stone-50 text-slate-500 text-xs uppercase tracking-wider border-b border-stone-100">
                        <th className="text-left px-4 py-3 font-medium">Salon</th>
                        <th className="text-left px-4 py-3 font-medium">Owner</th>
                        <th className="text-left px-4 py-3 font-medium">Plan</th>
                        <th className="text-left px-4 py-3 font-medium">Usage</th>
                        <th className="text-left px-4 py-3 font-medium">AI Voice</th>
                        <th className="text-left px-4 py-3 font-medium">Portal Status</th>
                        <th className="text-right px-4 py-3 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredSalons.map((c) => (
                        <tr key={c.id} className="hover:bg-stone-50/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-start gap-2.5">
                              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                c.enabled ? 'bg-rose-50 text-primary-600' : 'bg-slate-100 text-slate-400'
                              }`}>
                                <Scissors className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="font-semibold text-slate-900">{c.name}</div>
                                <div className="text-xs text-slate-500 flex flex-wrap gap-2 mt-0.5">
                                  {c.city && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{c.city}</span>}
                                  {c.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" />{c.phone}</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            {c.owner_email ? (
                              <div className="text-xs">
                                <div className="font-medium text-slate-800 flex items-center gap-1">
                                  <UserCheck className="w-3.5 h-3.5 text-slate-400" /> {c.owner_name || 'Owner'}
                                </div>
                                <div className="text-slate-500 font-mono mt-0.5">{c.owner_email}</div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                              PLAN_BADGES[c.plan] || 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            }`}>
                              {c.plan_name || c.plan}
                            </span>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              ₹{(c.plan_price_monthly || 0).toLocaleString('en-IN')}/mo
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600">
                            <div>{c.stylists_count} Stylists · {c.services_count} Services</div>
                            <div className="text-slate-400 mt-0.5">{c.appointments_count} Bookings · {c.calls_count} Calls</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <span className={`px-2 py-0.5 rounded text-xs font-medium inline-flex items-center gap-1 ${
                                c.voice_ready ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                              }`}>
                                <Bot className="w-3 h-3" />
                                {c.voice_ready ? 'Active' : 'Draft'}
                              </span>
                              <button
                                type="button"
                                onClick={() => syncSalonVoice.mutate(c.id)}
                                title="Sync AI concierge to Vapi"
                                className="text-slate-400 hover:text-primary-600 p-1 rounded hover:bg-stone-100"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${syncSalonVoice.isPending ? 'animate-spin' : ''}`} />
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <button
                              type="button"
                              onClick={() => toggleSalonStatus.mutate({ id: c.id, nextEnabled: !c.enabled })}
                              disabled={toggleSalonStatus.isPending}
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                                c.enabled
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                              }`}
                            >
                              {c.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              {c.enabled ? 'Active' : 'Deactive'}
                            </button>
                          </td>
                          <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              onClick={() => openEditSalon(c)}
                              className="inline-flex items-center gap-1 text-xs text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg hover:bg-stone-100"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              onClick={() => {
                                if (confirm(`Delete "${c.name}" permanently?`)) deleteSalon.mutate(c.id)
                              }}
                              className="inline-flex items-center gap-1 text-xs text-red-600 border border-red-200 px-2.5 py-1.5 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeMenu === 'plans' && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">SaaS Subscription Plans</h1>
                  <p className="text-slate-500 text-sm">
                    Create, configure pricing, stylist/agent/call quotas, and manage salon subscriptions
                  </p>
                </div>
                <button
                  onClick={openCreatePlan}
                  className="inline-flex items-center gap-2 bg-primary-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-primary-700 shadow-sm"
                >
                  <Plus className="w-4 h-4" /> Create New Plan
                </button>
              </div>

              {plansLoading ? (
                <div className="bg-white rounded-2xl border border-stone-200 p-12 text-center text-slate-400">Loading plans…</div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {plans.map((p) => (
                    <div
                      key={p.id}
                      className={`bg-white rounded-2xl border p-5 shadow-sm flex flex-col justify-between ${
                        p.is_active ? 'border-stone-200' : 'border-stone-200 opacity-70 bg-stone-50'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">{p.code}</span>
                            <h3 className="text-lg font-bold text-slate-900">{p.name}</h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => togglePlanActive.mutate({ id: p.id, nextActive: !p.is_active })}
                            className={`text-xs px-2.5 py-0.5 rounded-full font-medium border ${
                              p.is_active
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {p.is_active ? 'Active' : 'Disabled'}
                          </button>
                        </div>

                        <div className="mt-3 flex items-baseline gap-1">
                          <span className="text-3xl font-extrabold text-slate-900">
                            ₹{p.price_monthly.toLocaleString('en-IN')}
                          </span>
                          <span className="text-xs text-slate-500">/ {p.billing_cycle}</span>
                        </div>

                        {p.description && (
                          <p className="text-xs text-slate-500 mt-2 leading-relaxed">{p.description}</p>
                        )}

                        <div className="grid grid-cols-3 gap-2 my-4 p-3 rounded-xl bg-stone-50 border border-stone-100 text-center">
                          <div>
                            <div className="text-sm font-bold text-slate-900">{p.max_stylists}</div>
                            <div className="text-[11px] text-slate-500">Stylists</div>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-slate-900">{p.max_agents}</div>
                            <div className="text-[11px] text-slate-500">AI Agents</div>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-slate-900">{p.max_monthly_calls}</div>
                            <div className="text-[11px] text-slate-500">Calls/mo</div>
                          </div>
                        </div>

                        {p.features?.length > 0 && (
                          <ul className="space-y-1.5 text-xs text-slate-600 mb-4">
                            {p.features.map((f, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                <span>{f}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="pt-3 border-t border-stone-100 flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-500">
                          {p.salons_count} salon{p.salons_count === 1 ? '' : 's'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => openEditPlan(p)}
                            className="inline-flex items-center gap-1 text-xs text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg hover:bg-stone-100"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            onClick={() => {
                              if (confirm(`Delete SaaS plan "${p.name}"?`)) deletePlan.mutate(p.id)
                            }}
                            className="inline-flex items-center gap-1 text-xs text-red-600 border border-red-200 px-2.5 py-1.5 rounded-lg hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeMenu === 'owners' && (
            <div>
              <div className="mb-6">
                <h1 className="text-2xl font-bold text-slate-900">Salon Owners &amp; Admins</h1>
                <p className="text-slate-500 text-sm">
                  View salon owner login accounts and activate/suspend dashboard access
                </p>
              </div>

              {ownersLoading ? (
                <div className="bg-white rounded-2xl border border-stone-200 p-12 text-center text-slate-400">Loading owners…</div>
              ) : owners.length === 0 ? (
                <div className="bg-white rounded-2xl border border-stone-200 p-12 text-center text-slate-400">No salon owners found.</div>
              ) : (
                <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-stone-50 text-slate-500 text-xs uppercase tracking-wider border-b border-stone-100">
                        <th className="text-left px-4 py-3 font-medium">Owner Name</th>
                        <th className="text-left px-4 py-3 font-medium">Login Email</th>
                        <th className="text-left px-4 py-3 font-medium">Assigned Salon</th>
                        <th className="text-left px-4 py-3 font-medium">Role / Plan</th>
                        <th className="text-right px-4 py-3 font-medium">Account Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {owners.map((o) => (
                        <tr key={o.id} className="hover:bg-stone-50/70">
                          <td className="px-4 py-3.5 font-medium text-slate-900">{o.full_name}</td>
                          <td className="px-4 py-3.5 font-mono text-xs text-slate-600">{o.email}</td>
                          <td className="px-4 py-3.5 text-slate-800">{o.salon_name}</td>
                          <td className="px-4 py-3.5 text-xs">
                            <span className="capitalize font-medium text-slate-700">{o.role}</span> ·{' '}
                            <span className="capitalize text-primary-600">{o.salon_plan}</span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => toggleOwnerStatus.mutate({ id: o.id, nextActive: !o.is_active })}
                              className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                                o.is_active
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                              }`}
                            >
                              {o.is_active ? 'Active' : 'Suspended'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeMenu === 'voice' && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Voice &amp; Webhook Diagnostics</h1>
                  <p className="text-slate-500 text-sm">
                    Verify Vapi credentials, webhook URL reachability, and sync all active salon AI concierges
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => refetchPlatform()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 hover:bg-stone-100"
                  >
                    <RefreshCw className={`w-4 h-4 ${platformLoading ? 'animate-spin' : ''}`} /> Check Reachability
                  </button>
                  <button
                    onClick={() => detectTunnelAndSync.mutate()}
                    disabled={detectTunnelAndSync.isPending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-espresso-900 text-salon-200 text-sm font-medium hover:bg-espresso-800 disabled:opacity-50"
                  >
                    <Radio className="w-4 h-4" /> {detectTunnelAndSync.isPending ? 'Detecting…' : 'Detect Ngrok & Sync All'}
                  </button>
                  <button
                    onClick={() => syncAllVoices.mutate()}
                    disabled={syncAllVoices.isPending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary-600 text-white text-sm font-medium hover:bg-primary-700 disabled:opacity-50"
                  >
                    <Bot className="w-4 h-4" /> {syncAllVoices.isPending ? 'Syncing…' : 'Sync All Active Salons'}
                  </button>
                </div>
              </div>

              {platformStatus && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm">
                      <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                        Webhook Endpoint
                      </div>
                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="text-slate-500">BACKEND_URL:</span>{' '}
                          <span className="font-mono text-slate-900 break-all">{platformStatus.backend_url}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Vapi Webhook:</span>{' '}
                          <span className="font-mono text-slate-900 break-all">{platformStatus.webhook_url}</span>
                        </div>
                        {platformStatus.detected_ngrok_url && (
                          <div>
                            <span className="text-slate-500">Detected Local Ngrok:</span>{' '}
                            <span className={`font-mono break-all ${platformStatus.tunnel_mismatch ? 'text-amber-700 font-semibold' : 'text-emerald-700'}`}>
                              {platformStatus.detected_ngrok_url}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="mt-4 pt-3 border-t border-stone-100 flex items-center gap-2">
                        {platformStatus.webhook_reachable ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
                            <CheckCircle2 className="w-4 h-4" /> Public Health Reachable (HTTP {platformStatus.health_status_code})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 px-3 py-1 rounded-full">
                            <AlertTriangle className="w-4 h-4" /> Unreachable ({platformStatus.health_error || 'Check BACKEND_URL / ngrok'})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm">
                      <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                        Vapi Keys Status
                      </div>
                      <div className="space-y-2.5 text-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600">VAPI_PUBLIC_KEY</span>
                          <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            platformStatus.vapi_public_key_set ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                          }`}>
                            {platformStatus.vapi_public_key_set ? 'Configured' : 'Missing'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600">VAPI_PRIVATE_API_KEY</span>
                          <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            platformStatus.vapi_private_key_set ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                          }`}>
                            {platformStatus.vapi_private_key_set ? 'Configured' : 'Missing'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600">VAPI_WEBHOOK_SECRET</span>
                          <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            platformStatus.vapi_webhook_secret_set ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {platformStatus.vapi_webhook_secret_set ? 'Configured' : 'Not Set'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {showCreateSalon && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b">
              <h2 className="font-bold text-slate-900 text-lg">Register New Salon &amp; Owner Login</h2>
              <button onClick={() => setShowCreateSalon(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                createSalon.mutate()
              }}
              className="p-5 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Salon Name *</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="Glamour Studio"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Salon Type</label>
                  <select
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="salon">Unisex Salon</option>
                    <option value="barbershop">Barbershop &amp; Grooming</option>
                    <option value="bridal_studio">Bridal &amp; Beauty Studio</option>
                    <option value="spa">Spa &amp; Wellness</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Jaipur"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Salon Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SaaS Plan</label>
                  <select
                    value={plan}
                    onChange={(e) => setPlan(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  >
                    {activePlans.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name} (₹{p.price_monthly}/mo)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                    Activate immediately on Client Portal (/)
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="border-t pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Salon Owner Login Credentials
                </p>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Owner Name *</label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      required
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Owner Email *</label>
                      <input
                        type="email"
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        required
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 8) *</label>
                      <input
                        type="password"
                        value={ownerPassword}
                        onChange={(e) => setOwnerPassword(e.target.value)}
                        required
                        minLength={8}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateSalon(false)}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-stone-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSalon.isPending}
                  className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 disabled:opacity-50"
                >
                  {createSalon.isPending ? 'Creating…' : 'Register Salon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingSalon && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b">
              <h2 className="font-bold text-slate-900 text-lg">Edit Salon</h2>
              <button onClick={() => setEditingSalon(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                updateSalon.mutate()
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Salon Name *</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">SaaS Plan</label>
                <select
                  value={editPlan}
                  onChange={(e) => setEditPlan(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  {plans.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name} (₹{p.price_monthly}/mo)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingSalon(null)}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-stone-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateSalon.isPending}
                  className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 disabled:opacity-50"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPlanModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b">
              <h2 className="font-bold text-slate-900 text-lg">
                {editingPlan ? `Edit Plan: ${editingPlan.name}` : 'Create SaaS Plan'}
              </h2>
              <button onClick={() => setShowPlanModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                savePlan.mutate()
              }}
              className="p-5 space-y-4"
            >
              {!editingPlan && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plan Code *</label>
                  <input
                    type="text"
                    value={planCode}
                    onChange={(e) => setPlanCode(e.target.value)}
                    required
                    placeholder="pro-salon"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plan Name *</label>
                  <input
                    type="text"
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    required
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Price (₹/month)</label>
                  <input
                    type="number"
                    min={0}
                    value={planPrice}
                    onChange={(e) => setPlanPrice(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={planDesc}
                  onChange={(e) => setPlanDesc(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Stylists</label>
                  <input
                    type="number"
                    min={1}
                    value={planMaxStylists}
                    onChange={(e) => setPlanMaxStylists(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Agents</label>
                  <input
                    type="number"
                    min={1}
                    value={planMaxAgents}
                    onChange={(e) => setPlanMaxAgents(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Calls / mo</label>
                  <input
                    type="number"
                    min={1}
                    value={planMaxCalls}
                    onChange={(e) => setPlanMaxCalls(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Features (one per line)</label>
                <textarea
                  value={planFeaturesText}
                  onChange={(e) => setPlanFeaturesText(e.target.value)}
                  rows={3}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={planActive} onChange={(e) => setPlanActive(e.target.checked)} />
                  Plan Active
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Order:</span>
                  <input
                    type="number"
                    value={planSortOrder}
                    onChange={(e) => setPlanSortOrder(e.target.value)}
                    className="w-16 border border-slate-300 rounded px-2 py-1 text-xs"
                  />
                </div>
              </div>
              {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPlanModal(false)}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-stone-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savePlan.isPending}
                  className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 disabled:opacity-50"
                >
                  {savePlan.isPending ? 'Saving…' : 'Save Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
