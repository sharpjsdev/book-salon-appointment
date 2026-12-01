import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { staffApi, servicesApi } from '../services/api'
import { useAuth } from '../features/auth/AuthContext'
import { Scissors, Plus, Trash2, ChevronDown, ChevronUp, Clock, Calendar, Pencil, X } from 'lucide-react'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const STAFF_TYPES = [
  { value: 'stylist', label: 'Hair Stylist' },
  { value: 'makeup_artist', label: 'Makeup Artist' },
  { value: 'therapist', label: 'Skin / Spa Therapist' },
  { value: 'barber', label: 'Barber / Grooming Expert' },
  { value: 'assistant', label: 'Salon Assistant' },
]

type ScheduleRow = { weekday: number; start_time: string; end_time: string }
type BreakRow = { weekday: number; start_time: string; end_time: string }

function ScheduleEditor({ stylistId }: { stylistId: string }) {
  const qc = useQueryClient()

  const { data: schedRes } = useQuery({
    queryKey: ['staff-schedule', stylistId],
    queryFn: () => staffApi.getSchedules(stylistId),
  })
  const { data: breakRes } = useQuery({
    queryKey: ['staff-breaks', stylistId],
    queryFn: () => staffApi.getBreaks(stylistId),
  })

  const [schedules, setSchedules] = useState<ScheduleRow[]>(() =>
    WEEKDAYS.map((_, i) => ({ weekday: i, start_time: '10:00', end_time: '21:00' }))
  )
  const [breaks, setBreaks] = useState<BreakRow[]>([{ weekday: 1, start_time: '14:00', end_time: '15:00' }])
  const [activeTab, setActiveTab] = useState<'schedule' | 'breaks'>('schedule')
  const [inited, setInited] = useState(false)

  if (!inited && (schedRes || breakRes)) {
    const serverScheds: ScheduleRow[] = schedRes?.data?.data || []
    if (serverScheds.length > 0) {
      setSchedules(
        WEEKDAYS.map((_, i) => {
          const existing = serverScheds.find((s: any) => s.weekday === i)
          return existing
            ? { weekday: i, start_time: existing.start_time, end_time: existing.end_time }
            : { weekday: i, start_time: '', end_time: '' }
        })
      )
    }
    const serverBreaks: BreakRow[] = breakRes?.data?.data || []
    if (serverBreaks.length > 0) setBreaks(serverBreaks)
    setInited(true)
  }

  const saveSchedule = useMutation({
    mutationFn: () => {
      const active = schedules.filter((s) => s.start_time && s.end_time)
      return staffApi.setSchedules(stylistId, active)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff-schedule', stylistId] })
      alert('Stylist schedule saved!')
    },
  })

  const saveBreaks = useMutation({
    mutationFn: () => staffApi.setBreaks(stylistId, breaks),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff-breaks', stylistId] })
      alert('Breaks saved!')
    },
  })

  return (
    <div className="mt-3 border-t pt-3">
      <div className="flex gap-2 mb-3">
        <button
          onClick={() => setActiveTab('schedule')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
            activeTab === 'schedule' ? 'bg-primary-600 text-white' : 'bg-stone-100 text-slate-600 hover:bg-stone-200'
          }`}
        >
          <Clock className="w-3 h-3 inline mr-1" />Working Hours
        </button>
        <button
          onClick={() => setActiveTab('breaks')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
            activeTab === 'breaks' ? 'bg-primary-600 text-white' : 'bg-stone-100 text-slate-600 hover:bg-stone-200'
          }`}
        >
          <Calendar className="w-3 h-3 inline mr-1" />Breaks
        </button>
      </div>

      {activeTab === 'schedule' && (
        <div className="space-y-1.5">
          {WEEKDAYS.map((_, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-xs text-slate-500 w-8">{WEEKDAY_SHORT[i]}</span>
              <input
                type="time"
                value={schedules[i]?.start_time || ''}
                onChange={(e) =>
                  setSchedules((prev) => prev.map((s) => s.weekday === i ? { ...s, start_time: e.target.value } : s))
                }
                className="border border-slate-200 rounded px-2 py-1 text-xs w-24"
              />
              <span className="text-slate-400 text-xs">–</span>
              <input
                type="time"
                value={schedules[i]?.end_time || ''}
                onChange={(e) =>
                  setSchedules((prev) => prev.map((s) => s.weekday === i ? { ...s, end_time: e.target.value } : s))
                }
                className="border border-slate-200 rounded px-2 py-1 text-xs w-24"
              />
              <button
                onClick={() =>
                  setSchedules((prev) =>
                    prev.map((s) => s.weekday === i ? { ...s, start_time: '', end_time: '' } : s)
                  )
                }
                className="text-xs text-red-400 hover:text-red-600"
              >
                Off
              </button>
            </div>
          ))}
          <button
            onClick={() => saveSchedule.mutate()}
            disabled={saveSchedule.isPending}
            className="mt-2 w-full bg-primary-600 text-white text-xs py-1.5 rounded-lg hover:bg-primary-700 disabled:opacity-50"
          >
            {saveSchedule.isPending ? 'Saving…' : 'Save Schedule'}
          </button>
        </div>
      )}

      {activeTab === 'breaks' && (
        <div className="space-y-2">
          {breaks.map((brk, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <select
                value={brk.weekday}
                onChange={(e) =>
                  setBreaks((prev) => prev.map((b, i) => i === idx ? { ...b, weekday: +e.target.value } : b))
                }
                className="border border-slate-200 rounded px-2 py-1 text-xs"
              >
                {WEEKDAYS.map((_, i) => (
                  <option key={i} value={i}>{WEEKDAY_SHORT[i]}</option>
                ))}
              </select>
              <input
                type="time"
                value={brk.start_time}
                onChange={(e) =>
                  setBreaks((prev) => prev.map((b, i) => i === idx ? { ...b, start_time: e.target.value } : b))
                }
                className="border border-slate-200 rounded px-2 py-1 text-xs w-24"
              />
              <span className="text-slate-400 text-xs">–</span>
              <input
                type="time"
                value={brk.end_time}
                onChange={(e) =>
                  setBreaks((prev) => prev.map((b, i) => i === idx ? { ...b, end_time: e.target.value } : b))
                }
                className="border border-slate-200 rounded px-2 py-1 text-xs w-24"
              />
              <button
                onClick={() => setBreaks((prev) => prev.filter((_, i) => i !== idx))}
                className="text-red-400 hover:text-red-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <button
            onClick={() => setBreaks((prev) => [...prev, { weekday: 1, start_time: '14:00', end_time: '15:00' }])}
            className="text-xs text-primary-600 hover:underline"
          >
            + Add Break
          </button>
          <button
            onClick={() => saveBreaks.mutate()}
            disabled={saveBreaks.isPending}
            className="w-full bg-primary-600 text-white text-xs py-1.5 rounded-lg hover:bg-primary-700 disabled:opacity-50 mt-1"
          >
            {saveBreaks.isPending ? 'Saving…' : 'Save Breaks'}
          </button>
        </div>
      )}
    </div>
  )
}

export default function StylistsPage() {
  const { tenant } = useAuth()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [staffType, setStaffType] = useState('stylist')
  const [specialization, setSpecialization] = useState('')
  const [phone, setPhone] = useState('')
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState('')

  const [editingDoc, setEditingDoc] = useState<any | null>(null)
  const [editName, setEditName] = useState('')
  const [editType, setEditType] = useState('stylist')
  const [editSpec, setEditSpec] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editServiceIds, setEditServiceIds] = useState<string[]>([])

  const { data: staffRes } = useQuery({
    queryKey: ['staff'],
    queryFn: () => staffApi.list(),
    enabled: !!tenant,
  })
  const { data: servicesRes } = useQuery({
    queryKey: ['services'],
    queryFn: () => servicesApi.list(),
    enabled: !!tenant,
  })

  const createStylist = useMutation({
    mutationFn: async () => {
      const res = await staffApi.create({
        name,
        specialization,
        phone: phone || null,
        staff_type: staffType,
      })
      const stId = res.data.data.id
      if (selectedServiceIds.length > 0) {
        await staffApi.assignServices(stId, selectedServiceIds)
      }
      await staffApi.setSchedules(
        stId,
        [1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, start_time: '10:00', end_time: '21:00' }))
      )
      await staffApi.setBreaks(
        stId,
        [1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, start_time: '14:00', end_time: '15:00' }))
      )
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff'] })
      setName('')
      setSpecialization('')
      setPhone('')
      setSelectedServiceIds([])
      setStatusMsg('Stylist added!')
    },
  })

  const updateStylist = useMutation({
    mutationFn: async () => {
      if (!editingDoc) return
      await staffApi.update(editingDoc.id, {
        name: editName.trim(),
        specialization: editSpec.trim() || null,
        phone: editPhone.trim() || null,
        staff_type: editType,
      })
      await staffApi.assignServices(editingDoc.id, editServiceIds)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff'] })
      setEditingDoc(null)
      setStatusMsg('Stylist updated!')
    },
  })

  const deactivateStylist = useMutation({
    mutationFn: (id: string) => staffApi.deactivate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['staff'] }),
  })

  const openEdit = (d: any) => {
    setEditingDoc(d)
    setEditName(d.name || '')
    setEditType(d.staff_type || 'stylist')
    setEditSpec(d.specialization || '')
    setEditPhone(d.phone || '')
    setEditServiceIds(d.service_ids || [])
    setStatusMsg('')
  }

  const stylists = staffRes?.data?.data || []
  const services = servicesRes?.data?.data || []

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const toggleEditService = (id: string) => {
    setEditServiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-serif text-3xl font-semibold text-espresso-900">Master Stylists &amp; Specialists</h1>
        <p className="text-stone-500 text-sm">Manage salon stylists, makeup artists, therapists &amp; shift schedules</p>
      </div>

      {statusMsg && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl shadow-sm border border-salon-200/80 p-6">
          <h2 className="font-serif text-xl font-semibold text-espresso-900 mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4 text-primary-600" /> Add Stylist
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              createStylist.mutate()
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Rohan Kapoor"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
              <select
                value={staffType}
                onChange={(e) => setStaffType(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              >
                {STAFF_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Specialization</label>
              <input
                type="text"
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
                placeholder="Balayage & Keratin Specialist"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            {services.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assign Services</label>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {services.map((s: any) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={selectedServiceIds.includes(s.id)}
                        onChange={() => toggleService(s.id)}
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="text-xs text-slate-400 bg-stone-50 rounded p-2">
              Default schedule: Tue–Sun 10:00–21:00, break 14:00–15:00.
            </div>
            <button
              type="submit"
              disabled={createStylist.isPending}
              className="w-full bg-primary-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-primary-700 disabled:opacity-50"
            >
              {createStylist.isPending ? 'Saving…' : 'Add Stylist'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-2 space-y-4 content-start">
          {stylists.length === 0 && (
            <div className="bg-white rounded-xl border border-stone-200/70 p-10 text-center text-slate-400">
              No stylists yet. Add one using the form.
            </div>
          )}
          {stylists.map((d: any) => (
            <div key={d.id} className="bg-white rounded-xl shadow-sm border border-stone-200/70 p-5">
              <div className="flex justify-between items-start gap-2">
                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-rose-50 text-primary-600 flex items-center justify-center shrink-0">
                    <Scissors className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900">{d.name}</h3>
                    <p className="text-xs text-primary-600 font-medium">
                      {d.specialization || d.staff_type?.replace('_', ' ')}
                    </p>
                    {d.phone && <p className="text-xs text-slate-400 mt-1">{d.phone}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  <button
                    onClick={() => openEdit(d)}
                    className="flex items-center gap-1 text-xs text-slate-700 border border-slate-200 px-2.5 py-1 rounded-lg hover:bg-stone-50"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    onClick={() => setExpandedId(expandedId === d.id ? null : d.id)}
                    className="flex items-center gap-1 text-xs text-primary-600 border border-primary-200 px-2.5 py-1 rounded-lg hover:bg-primary-50"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Schedule
                    {expandedId === d.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`Deactivate ${d.name}?`)) deactivateStylist.mutate(d.id)
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {expandedId === d.id && <ScheduleEditor stylistId={d.id} />}
            </div>
          ))}
        </div>
      </div>

      {editingDoc && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b">
              <h2 className="font-semibold text-slate-900 text-lg flex items-center gap-2">
                <Pencil className="w-4 h-4 text-primary-600" /> Edit Stylist
              </h2>
              <button onClick={() => setEditingDoc(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                updateStylist.mutate()
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={editType}
                  onChange={(e) => setEditType(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                >
                  {STAFF_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Specialization</label>
                <input
                  type="text"
                  value={editSpec}
                  onChange={(e) => setEditSpec(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              {services.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Services</label>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5">
                    {services.map((s: any) => (
                      <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={editServiceIds.includes(s.id)}
                          onChange={() => toggleEditService(s.id)}
                        />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingDoc(null)}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-stone-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateStylist.isPending}
                  className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 disabled:opacity-50"
                >
                  {updateStylist.isPending ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
