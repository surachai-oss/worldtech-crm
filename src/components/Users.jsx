import { useEffect, useState } from 'react'
import {
  CONSTANTS, listProfiles, updateProfileRole, adminCreateUser, adminUpdateUserProfile,
  adminResetUserPassword, adminDeleteUser,
  PERMISSION_GROUPS, PERMISSION_ROLES, fetchRolePermissions, setRolePermission,
} from '../lib/api'
import { fmtDate } from '../lib/format'
import { useUi } from './UiContext'
import { useLanguage } from './LanguageContext'

const ROLE_LABEL = { admin: 'ผู้ดูแลระบบ', sale: 'พนักงานขาย', finance: 'ฝ่ายบัญชี' }

function genPassword() {
  return Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6).toUpperCase()
}

function AddUserModal({ onClose, onCreated }) {
  const { toast } = useUi()
  const { t } = useLanguage()
  const [f, setF] = useState({ email: '', full_name: '', password: genPassword() })
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF(s => ({ ...s, [k]: e.target.value }))

  const submit = async () => {
    if (!f.email.trim()) { toast('กรุณากรอกอีเมล', 'error'); return }
    if (f.password.length < 6) { toast('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร', 'error'); return }
    setSaving(true)
    try {
      await onCreated(f)
      onClose()
    } catch (e) {
      toast('เพิ่มผู้ใช้งานไม่สำเร็จ: ' + e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal">
        <div className="modal-header">
          <div className="modal-title">{t('เพิ่มผู้ใช้งานใหม่')}</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label className="form-label required">{t('อีเมล')}</label>
            <input className="form-control" type="email" value={f.email} onChange={set('email')} autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">{t('ชื่อ-นามสกุล')}</label>
            <input className="form-control" value={f.full_name} onChange={set('full_name')} />
          </div>
          <div className="form-group">
            <label className="form-label required">{t('รหัสผ่านเริ่มต้น')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="form-control" value={f.password} onChange={set('password')} />
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setF(s => ({ ...s, password: genPassword() }))}>{t('สุ่มใหม่')}</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>{t('คัดลอกรหัสผ่านนี้ไปแจ้งพนักงานเอง — ระบบยังไม่มีอีเมลแจ้งอัตโนมัติ')}</div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose}>{t('ยกเลิก')}</button>
          <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? t('กำลังบันทึก...') : t('สร้างผู้ใช้งาน')}</button>
        </div>
      </div>
    </div>
  )
}

function EditUserModal({ user, onClose, onSaved }) {
  const { toast } = useUi()
  const { t } = useLanguage()
  const [f, setF] = useState({ full_name: user.full_name || '', email: user.email || '' })
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF(s => ({ ...s, [k]: e.target.value }))

  const submit = async () => {
    if (!f.email.trim()) { toast('กรุณากรอกอีเมล', 'error'); return }
    setSaving(true)
    try {
      await onSaved(f)
      onClose()
    } catch (e) {
      toast('บันทึกไม่สำเร็จ: ' + e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal">
        <div className="modal-header">
          <div className="modal-title">{t('แก้ไขผู้ใช้งาน')}</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label className="form-label">{t('ชื่อ-นามสกุล')}</label>
            <input className="form-control" value={f.full_name} onChange={set('full_name')} autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label required">{t('อีเมล')}</label>
            <input className="form-control" type="email" value={f.email} onChange={set('email')} />
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose}>{t('ยกเลิก')}</button>
          <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? t('กำลังบันทึก...') : t('บันทึก')}</button>
        </div>
      </div>
    </div>
  )
}

// แสดงรหัสผ่านใหม่ให้แอดมินครั้งเดียวหลังรีเซ็ต — ระบบไม่เก็บ/แสดงรหัสผ่านเดิมได้เลย (Supabase Auth เก็บแบบ hash) จึงทำได้แค่ตั้งรหัสใหม่แทน
function NewPasswordModal({ password, onClose }) {
  const { toast } = useUi()
  const { t } = useLanguage()
  const copy = async () => {
    try { await navigator.clipboard.writeText(password); toast('คัดลอกรหัสผ่านแล้ว', 'success') }
    catch { toast('คัดลอกไม่สำเร็จ กรุณาคัดลอกเองจากช่องด้านล่าง', 'error') }
  }
  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal">
        <div className="modal-header">
          <div className="modal-title">{t('รีเซ็ตรหัสผ่านสำเร็จ')}</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label className="form-label">{t('รหัสผ่านใหม่')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="form-control" value={password} readOnly />
              <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{t('คัดลอก')}</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>{t('คัดลอกรหัสผ่านนี้ไปแจ้งพนักงานเอง — ปิดหน้าต่างนี้แล้วจะดูรหัสผ่านนี้ซ้ำไม่ได้อีก')}</div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>{t('ปิด')}</button>
        </div>
      </div>
    </div>
  )
}


// ===== ตารางสิทธิ์ตามตำแหน่ง =====
// แอดมินติ๊กเองว่าตำแหน่งไหนเข้าหน้าไหนได้ และเห็นกลุ่มข้อมูลอ่อนไหวกลุ่มไหน
//
// ของที่ติ๊กตรงนี้คุมแค่ "การมองเห็น" ไม่ใช่สิทธิ์แก้ไข — โครงสร้างราคายังแก้ได้เฉพาะบัญชี/แอดมินเสมอ
// และตัวที่กันข้อมูลจริงคือ RLS กับ view price_structure_public ฝั่งฐานข้อมูล ไม่ใช่การซ่อนในหน้านี้
function RolePermissionsCard({ currentUserName }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [map, setMap] = useState({})          // 'role|key' -> boolean
  const [notReady, setNotReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const { rows, notReady: nr } = await fetchRolePermissions()
      setNotReady(nr)
      const m = {}
      rows.forEach(r => { m[`${r.role}|${r.key}`] = r.allowed })
      setMap(m)
    } catch (e) { toast(t('โหลดสิทธิ์ไม่สำเร็จ') + ': ' + e.message, 'error') }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async (role, item, next) => {
    // การเปิดกลุ่มอ่อนไหวให้เซลล์คือการยอมให้คำนวณต้นทุนย้อนกลับได้ ต้องเป็นการตั้งใจ ไม่ใช่เผลอติ๊ก
    if (next && item.warn && role !== 'finance') {
      const ok = await confirm(`${t('เปิด')} "${t(item.label)}" ${t('ให้')} ${t(ROLE_LABEL[role] || role)}?\n\n${t(item.warn)}`)
      if (!ok) return
    }
    const k = `${role}|${item.key}`
    setSavingKey(k)
    const prev = map[k]
    setMap(m => ({ ...m, [k]: next }))        // ติ๊กให้เห็นผลทันที ถ้าพังค่อยถอยกลับ
    try { await setRolePermission(role, item.key, next, currentUserName) }
    catch (e) {
      setMap(m => ({ ...m, [k]: prev }))
      toast(t('บันทึกสิทธิ์ไม่สำเร็จ') + ': ' + e.message, 'error')
    } finally { setSavingKey('') }
  }

  if (notReady) return null   // ยังไม่ได้รัน schema.sql ตัวใหม่ — ซ่อนไว้ดีกว่าโชว์ตารางที่ติ๊กแล้วพัง

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-header">
        <div>
          <div className="card-title">{t('สิทธิ์การมองเห็นตามตำแหน่ง')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 2 }}>
            {t('ผู้ดูแลระบบเห็นทุกอย่างเสมอ ไม่ต้องตั้ง — ตารางนี้คุมการมองเห็นอย่างเดียว ไม่ใช่สิทธิ์แก้ไข')}
          </div>
        </div>
      </div>
      <div className="card-body">
        {loading ? <div>{t('กำลังโหลด...')}</div> : PERMISSION_GROUPS.map(g => (
          <div key={g.group} style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--navy)', marginBottom: 2 }}>{t(g.group)}</div>
            {g.intro && (
              <div style={{ fontSize: 12, color: '#c05621', background: '#fffaf0', padding: '7px 10px',
                borderRadius: 6, margin: '6px 0 8px', lineHeight: 1.7 }}>{t(g.intro)}</div>
            )}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="col-left">{t('ข้อมูล')}</th>
                    {PERMISSION_ROLES.map(r => <th key={r} style={{ width: 130 }}>{t(ROLE_LABEL[r] || r)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {g.keys.map(item => (
                    <tr key={item.key}>
                      <td className="col-left">
                        <div style={{ fontWeight: 600 }}>{t(item.label)}</div>
                        {(item.warn || item.note) && (
                          <div style={{ fontSize: 11, color: item.warn ? '#c05621' : 'var(--text-light)', marginTop: 2 }}>
                            {item.warn ? '⚠ ' : ''}{t(item.warn || item.note)}
                          </div>
                        )}
                      </td>
                      {PERMISSION_ROLES.map(role => {
                        const k = `${role}|${item.key}`
                        return (
                          <td key={role}>
                            <input type="checkbox" style={{ width: 16, height: 16, cursor: 'pointer' }}
                              checked={!!map[k]} disabled={savingKey === k}
                              onChange={e => toggle(role, item, e.target.checked)} />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        <div style={{ fontSize: 11, color: 'var(--text-light)' }}>
          {t('คนที่กำลังเข้าระบบอยู่ต้องรีเฟรชหน้าเว็บก่อน ถึงจะเห็นสิทธิ์ที่เพิ่งเปลี่ยน')}
        </div>
      </div>
    </div>
  )
}

export default function Users({ currentUserId, accessToken }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [newPassword, setNewPassword] = useState(null)

  const load = async () => {
    setLoading(true)
    try { setRows(await listProfiles()) }
    catch (e) { toast('โหลดรายชื่อผู้ใช้งานไม่สำเร็จ: ' + e.message, 'error') }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  const onCreateUser = async (f) => {
    await adminCreateUser(f, accessToken)
    toast('เพิ่มผู้ใช้งานสำเร็จ', 'success')
    await load()
  }

  const onSaveEdit = async (f) => {
    await adminUpdateUserProfile(editingUser.id, f, accessToken)
    toast('บันทึกสำเร็จ', 'success')
    await load()
  }

  const onChangeRole = async (u, role) => {
    if (u.id === currentUserId && role !== 'admin') {
      if (!(await confirm('คุณกำลังจะถอดสิทธิ์ Admin ของตัวเอง จะไม่สามารถจัดการผู้ใช้งานได้อีก ยืนยันหรือไม่?'))) return
    }
    try {
      await updateProfileRole(u.id, role)
      toast('อัปเดตสิทธิ์สำเร็จ', 'success')
      await load()
    } catch (e) { toast('อัปเดตสิทธิ์ไม่สำเร็จ: ' + e.message, 'error') }
  }

  const onResetPassword = async (u) => {
    if (!(await confirm(`รีเซ็ตรหัสผ่านของ "${u.full_name}"? รหัสผ่านเดิมจะใช้ไม่ได้อีกทันที`))) return
    const password = genPassword()
    try {
      await adminResetUserPassword(u.id, password, accessToken)
      setNewPassword(password)
    } catch (e) { toast('รีเซ็ตรหัสผ่านไม่สำเร็จ: ' + e.message, 'error') }
  }

  const onDeleteUser = async (u) => {
    if (u.id === currentUserId) { toast('ไม่สามารถลบบัญชีของตัวเองได้', 'error'); return }
    if (!(await confirm(`ลบผู้ใช้งาน "${u.full_name}"? บัญชีนี้จะเข้าระบบไม่ได้อีกและข้อมูลจะถูกลบถาวร`))) return
    try {
      await adminDeleteUser(u.id, accessToken)
      toast('ลบผู้ใช้งานสำเร็จ', 'success')
      await load()
    } catch (e) { toast('ลบผู้ใช้งานไม่สำเร็จ: ' + e.message, 'error') }
  }

  return (
    <div>
      <div className="section-header">
        <div className="section-title">{t('ผู้ใช้งานระบบ')} <span style={{ fontSize: 13, color: 'var(--text-light)', fontWeight: 400 }}>({rows.length} {t('คน')})</span></div>
        <button className="btn btn-primary" onClick={() => setShowAdd(true)}>{t('+ เพิ่มผู้ใช้งาน')}</button>
      </div>
      {showAdd && <AddUserModal onClose={() => setShowAdd(false)} onCreated={onCreateUser} />}
      {editingUser && <EditUserModal user={editingUser} onClose={() => setEditingUser(null)} onSaved={onSaveEdit} />}
      {newPassword && <NewPasswordModal password={newPassword} onClose={() => setNewPassword(null)} />}

      <RolePermissionsCard currentUserName={rows.find(u => u.id === currentUserId)?.full_name || ''} />
      <div className="card">
        <div className="table-wrap">
          {rows.length ? (
            <table>
              <thead><tr><th className="col-left">{t('ชื่อ')}</th><th className="col-left">{t('อีเมล')}</th><th>{t('สิทธิ์')}</th><th>{t('เข้าร่วมเมื่อ')}</th><th>{t('การจัดการ')}</th></tr></thead>
              <tbody>
                {rows.map(u => (
                  <tr key={u.id}>
                    <td className="col-left" style={{ fontWeight: 500 }}>{u.full_name}{u.id === currentUserId && <span style={{ color: 'var(--text-light)', fontWeight: 400 }}> {t('(คุณ)')}</span>}</td>
                    <td className="col-left" style={{ fontSize: 12 }}>{u.email}</td>
                    <td>
                      <select className="filter-select" value={u.role} onChange={e => onChangeRole(u, e.target.value)}>
                        {CONSTANTS.ROLES.map(r => <option key={r} value={r}>{t(ROLE_LABEL[r]) || r}</option>)}
                      </select>
                    </td>
                    <td style={{ fontSize: 12 }}>{fmtDate(u.created_at)}</td>
                    <td className="td-actions">
                      <button className="btn btn-outline btn-xs" onClick={() => setEditingUser(u)}>{t('แก้ไข')}</button>
                      <button className="btn btn-secondary btn-xs" onClick={() => onResetPassword(u)}>{t('รีเซ็ตรหัสผ่าน')}</button>
                      {u.id !== currentUserId && <button className="btn btn-danger btn-xs" onClick={() => onDeleteUser(u)}>{t('ลบ')}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty-state"><div>{loading ? t('กำลังโหลด...') : t('ยังไม่มีผู้ใช้งาน')}</div></div>}
        </div>
      </div>
    </div>
  )
}
