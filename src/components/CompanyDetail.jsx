import { useEffect, useState } from 'react'
import { fmtCurrency, fmtDate, fmtFileSize, isOverdue, isDueToday, stageBadgeClass, statusBadgeClass, quotBadgeClass, activityColor } from '../lib/format'
import { listAttachments, uploadAttachment, deleteAttachment, getAttachmentUrl, uploadAttachmentToDrive } from '../lib/api'
import { printQuotation } from '../lib/printQuotation'
import { canEdit, canDelete, canManageChild, companyEditable, adminOnlyDelete } from '../lib/permissions'
import { useUi } from './UiContext'
import { useLanguage } from './LanguageContext'
import EditableSelect from './EditableSelect'
import SignedQuotationControl from './SignedQuotationControl'

const TABS = [
  ['info', 'ข้อมูลบริษัท'], ['contacts', 'ผู้ติดต่อ'], ['deals', 'ดีล (stat)'],
  ['activities', 'กิจกรรม'], ['tasks', 'งาน', 'Tasks'], ['quotations', 'ใบเสนอราคา'], ['attachments', 'เอกสารแนบ']
]

export default function CompanyDetail({ company, contacts, deals, activities, tasks, quotations, settings, perm, currentUserName, onBack, actions }) {
  const { t } = useLanguage()
  const [tab, setTab] = useState('info')
  if (!company) return null

  const counts = { contacts: contacts.length, deals: deals.length, activities: activities.length, tasks: tasks.length, quotations: quotations.length }
  const pendingTasks = tasks.filter(t => t.status !== 'เสร็จสิ้น').length
  const canEditCompany = companyEditable(company, perm)

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <button className="btn btn-outline btn-sm" onClick={onBack}>{t('กลับ')}</button>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-body">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--navy)', marginBottom: 6 }}>{company.name}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className={`badge ${statusBadgeClass(company.status)}`}>{company.status}</span>
                {company.credit_term && <span className="badge badge-orange">{t('ลูกค้าเครดิต')}: {company.credit_term}</span>}
                <span style={{ fontSize: 12, color: 'var(--text-light)' }}>{company.industry}</span>
                {company.phone && <span style={{ fontSize: 12 }}>{company.phone}</span>}
                {company.email && <span style={{ fontSize: 12 }}>{company.email}</span>}
                {company.website && <a href={company.website} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{t('เว็บไซต์')}</a>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-outline btn-sm" onClick={() => actions.addActivity(company.id)}>{t('+ บันทึกการติดต่อ')}</button>
              <button className="btn btn-outline btn-sm" onClick={() => actions.addTask(company.id)}>{t('+ เพิ่มงาน')}</button>
              {canEditCompany && <button className="btn btn-primary btn-sm" onClick={() => actions.editCompany(company)}>{t('แก้ไข')}</button>}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <Stat n={counts.contacts} label={t('ผู้ติดต่อ')} />
            <Stat n={counts.deals} label={t('ดีล (stat)')} />
            <Stat n={counts.activities} label={t('กิจกรรม')} />
            <Stat n={pendingTasks} label={t('งานค้าง')} />
          </div>
        </div>
      </div>

      <div className="detail-tabs">
        {/* en = คำแปลเฉพาะจุด สำหรับแท็บที่คำไทยซ้ำกับที่อื่นแต่คนละความหมาย */}
        {TABS.map(([id, label, en]) => (
          <div key={id} className={`detail-tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            {t(label, en)}{counts[id] !== undefined ? ` (${counts[id]})` : ''}
          </div>
        ))}
      </div>

      {tab === 'info' && <InfoTab company={company} />}
      {tab === 'contacts' && <ContactsTab contacts={contacts} perm={perm} company={company} onAdd={() => actions.addContact(company.id)} onEdit={(c) => actions.editContact(company.id, c)} onDelete={actions.deleteContact} />}
      {tab === 'deals' && <DealsTab deals={deals} quotations={quotations} perm={perm} onAdd={() => actions.addDeal(company.id)} onEdit={actions.editDeal} onDelete={actions.deleteDeal} onCreateQuotation={actions.createQuotationFromDeal} />}
      {tab === 'activities' && <ActivitiesTab activities={activities} perm={perm} company={company} onAdd={() => actions.addActivity(company.id)} onDelete={actions.deleteActivity} />}
      {tab === 'tasks' && <TasksTab tasks={tasks} perm={perm} onAdd={() => actions.addTask(company.id)} onEdit={actions.editTask} onComplete={actions.completeTask} onDelete={actions.deleteTask} />}
      {tab === 'quotations' && <QuotationsTab quotations={quotations} deals={deals} company={company} perm={perm} settings={settings} onAdd={() => actions.addQuotation(company.id)} onEdit={actions.editQuotation} onCopy={actions.copyQuotation} onStatusChange={actions.quotStatus} onPaymentStatusChange={actions.quotPaymentStatus} onDelete={actions.deleteQuotation} onRefresh={actions.refreshData} onCreateDeal={actions.createDealFromQuotation} />}
      {tab === 'attachments' && <AttachmentsTab company={company} perm={perm} currentUserName={currentUserName} />}
    </div>
  )
}

function Stat({ n, label }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--navy)' }}>{n}</div>
      <div style={{ fontSize: 11, color: 'var(--text-light)' }}>{label}</div>
    </div>
  )
}

function InfoTab({ company }) {
  const { t } = useLanguage()
  const rows = [
    ['ประเภทลูกค้า', company.customer_type], ['เงื่อนไขเครดิต', company.credit_term], ['ที่อยู่', company.address], ['ผู้รับผิดชอบ', company.owner],
    ['วันที่สร้าง', fmtDate(company.created_at)], ['อัปเดตล่าสุด', fmtDate(company.updated_at)],
    ['หมายเหตุ', company.note]
  ].filter(r => r[1])
  return (
    <div className="card"><div className="card-body">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <div style={{ fontSize: 11, color: 'var(--text-light)', marginBottom: 2 }}>{t(k)}</div>
            <div style={{ fontSize: 13 }}>{v || '-'}</div>
          </div>
        ))}
      </div>
    </div></div>
  )
}

function ContactsTab({ contacts, perm, company, onAdd, onEdit, onDelete }) {
  const { t } = useLanguage()
  const manageable = canManageChild(company, perm)
  return (
    <>
      <div className="section-header"><div className="section-title">{t('ผู้ติดต่อ')}</div><button className="btn btn-primary btn-sm" onClick={onAdd}>{t('+ เพิ่ม')}</button></div>
      <div className="card"><div className="table-wrap">
        {contacts.length ? (
          <table>
            <thead><tr><th className="col-left">{t('ชื่อ')}</th><th className="col-left">{t('ตำแหน่ง')}</th><th>{t('โทรศัพท์')}</th><th className="col-left">{t('อีเมล')}</th><th>Line</th><th>{t('การจัดการ')}</th></tr></thead>
            <tbody>{contacts.map(c => (
              <tr key={c.id}>
                <td className="col-left"><div style={{ fontWeight: 500 }}>{c.full_name}</div><div style={{ fontSize: 11, color: 'var(--text-light)' }}>{c.department}</div></td>
                <td className="col-left" style={{ fontSize: 12 }}>{c.position || '-'}</td>
                <td style={{ fontSize: 12 }}>{c.phone || '-'}</td>
                <td className="col-left" style={{ fontSize: 12 }}>{c.email || '-'}</td>
                <td style={{ fontSize: 12 }}>{c.line_id || '-'}</td>
                <td className="td-actions">
                  {manageable && <button className="btn btn-outline btn-xs" onClick={() => onEdit(c)}>{t('แก้ไข')}</button>}
                  {manageable && <button className="btn btn-danger btn-xs" onClick={() => onDelete(c.id)}>{t('ลบ')}</button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        ) : <div className="empty-state"><div>{t('ยังไม่มีผู้ติดต่อ')}</div></div>}
      </div></div>
    </>
  )
}

function DealsTab({ deals, quotations, perm, onAdd, onEdit, onDelete, onCreateQuotation }) {
  const { t, lang } = useLanguage()
  return (
    <>
      <div className="section-header"><div className="section-title">{t('ดีลการขาย')}</div><button className="btn btn-primary btn-sm" onClick={onAdd}>{t('+ เพิ่มดีล')}</button></div>
      <div className="card"><div className="table-wrap">
        {deals.length ? (
          <table>
            {/* คอลัมน์นี้คือ deals.owner ซึ่งเป็นคนฝั่งลูกค้า ไม่ใช่เซลล์ของเรา — ให้ชื่อตรงกับป้ายในฟอร์มแก้ไขดีล */}
            <thead><tr><th className="col-left">{t('ชื่อดีล')}</th><th>Stage</th><th className="col-right">{t('มูลค่า')}</th><th>{t('วันปิดดีล')}</th><th>{t('ผู้รับผิดชอบ (ลูกค้า)')}</th><th>{t('การจัดการ')}</th></tr></thead>
            <tbody>{deals.map(d => {
              const qCount = quotations.filter(q => q.deal_id === d.id).length
              return (
                <tr key={d.id}>
                  <td className="col-left" style={{ fontWeight: 500 }}>{d.name}{qCount > 0 && <div style={{ fontSize: 11, color: 'var(--text-light)' }}>{lang === 'en' ? `${qCount} quotation(s) issued` : `ออกใบเสนอราคาแล้ว ${qCount} ใบ`}</div>}</td>
                  <td><span className={`badge ${stageBadgeClass(d.stage)}`}>{d.stage}</span></td>
                  <td className="col-right" style={{ fontWeight: 600, color: 'var(--navy)' }}>{fmtCurrency(d.value)}</td>
                  <td style={{ fontSize: 12 }}>{fmtDate(d.close_date)}</td>
                  <td style={{ fontSize: 12 }}>{d.owner || '-'}</td>
                  <td className="td-actions">
                    {canEdit(d, perm) && <button className="btn btn-outline btn-xs" onClick={() => onEdit(d)}>{t('แก้ไข')}</button>}
                    {canEdit(d, perm) && !qCount && <button className="btn btn-secondary btn-xs" onClick={() => onCreateQuotation(d)}>{t('ออกใบเสนอราคา')}</button>}
                    {adminOnlyDelete(perm) && <button className="btn btn-danger btn-xs" onClick={() => onDelete(d.id)}>{t('ลบ')}</button>}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        ) : <div className="empty-state"><div>{t('ยังไม่มีดีล')}</div></div>}
      </div></div>
    </>
  )
}

function ActivitiesTab({ activities, perm, company, onAdd, onDelete }) {
  const { t } = useLanguage()
  const manageable = canManageChild(company, perm)
  const sorted = [...activities].sort((a, b) => new Date(b.activity_date) - new Date(a.activity_date))
  return (
    <>
      <div className="section-header"><div className="section-title">{t('ประวัติการติดต่อ')}</div><button className="btn btn-primary btn-sm" onClick={onAdd}>{t('+ บันทึก')}</button></div>
      <div className="card"><div className="card-body">
        <div className="activity-feed">
          {sorted.length ? sorted.map(a => (
            <div className="activity-item" key={a.id}>
              <div className="activity-icon" style={{ background: activityColor(a.type) }} />
              <div className="activity-content">
                <div className="activity-title">{a.subject}</div>
                <div className="activity-meta"><span>{a.type}</span><span>{fmtDate(a.activity_date)}</span><span>{t('โดย')} {a.recorded_by}</span></div>
                {a.detail && <div className="activity-detail">{a.detail}</div>}
              </div>
              {manageable && <button className="btn btn-danger btn-xs" onClick={() => onDelete(a.id)}>{t('ลบ')}</button>}
            </div>
          )) : <div className="empty-state"><div>{t('ยังไม่มีกิจกรรม')}</div></div>}
        </div>
      </div></div>
    </>
  )
}

function TasksTab({ tasks, perm, onAdd, onEdit, onComplete, onDelete }) {
  const { t } = useLanguage()
  return (
    <>
      <div className="section-header"><div className="section-title">{t('งานติดตาม')}</div><button className="btn btn-primary btn-sm" onClick={onAdd}>{t('+ เพิ่มงาน')}</button></div>
      <div className="card"><div className="table-wrap">
        {tasks.length ? (
          <table>
            <thead><tr><th className="col-left">{t('งาน')}</th><th>{t('ลำดับ')}</th><th>{t('วันครบกำหนด')}</th><th>{t('สถานะ')}</th><th>{t('การจัดการ')}</th></tr></thead>
            <tbody>{tasks.map(task => {
              const ov = task.status !== 'เสร็จสิ้น' && isOverdue(task.due_date)
              return (
                <tr key={task.id} style={{ background: ov ? '#fff5f5' : undefined }}>
                  <td><div style={{ fontWeight: 500 }}>{task.subject}</div>{task.note && <div style={{ fontSize: 11, color: 'var(--text-light)' }}>{task.note}</div>}</td>
                  <td>{task.priority || '-'}</td>
                  <td className={ov ? 'overdue' : isDueToday(task.due_date) ? 'due-today' : ''} style={{ fontSize: 12 }}>{fmtDate(task.due_date)}</td>
                  <td><span className={`badge ${statusBadgeClass(task.status)}`}>{task.status}</span></td>
                  <td className="td-actions">
                    {task.status !== 'เสร็จสิ้น' && canEdit(task, perm) && <button className="btn btn-success btn-xs" onClick={() => onComplete(task.id)}>{t('เสร็จ')}</button>}
                    {canEdit(task, perm) && <button className="btn btn-outline btn-xs" onClick={() => onEdit(task)}>{t('แก้ไข')}</button>}
                    {canDelete(task, perm) && <button className="btn btn-danger btn-xs" onClick={() => onDelete(task.id)}>{t('ลบ')}</button>}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        ) : <div className="empty-state"><div>{t('ยังไม่มีงาน')}</div></div>}
      </div></div>
    </>
  )
}

function QuotationsTab({ quotations, deals, company, perm, settings, onAdd, onEdit, onCopy, onStatusChange, onPaymentStatusChange, onDelete, onRefresh, onCreateDeal }) {
  const { t, lang } = useLanguage()
  const manageable = canManageChild(company, perm)
  return (
    <>
      <div className="section-header"><div className="section-title">{t('ใบเสนอราคา')}</div><button className="btn btn-primary btn-sm" onClick={onAdd}>{t('+ สร้างใบเสนอราคา')}</button></div>
      <div className="card"><div className="table-wrap">
        {quotations.length ? (
          <table>
            <thead><tr><th>{t('เลขที่')}</th><th className="col-left">{t('หัวข้อ')}</th><th className="col-right">{t('มูลค่า')}</th><th>{t('สถานะ')}</th><th>{t('วันที่')}</th><th>{t('ครบกำหนดชำระ')}</th><th>{t('การชำระ')}</th><th>{t('การจัดการ')}</th></tr></thead>
            <tbody>{quotations.map(q => {
              const fromDeal = q.deal_id ? deals.find(d => d.id === q.deal_id) : null
              const ov = q.payment_status !== 'ชำระแล้ว' && isOverdue(q.payment_due_date)
              return (
                <tr key={q.id} style={{ background: ov ? '#fff5f5' : undefined }}>
                  <td style={{ fontWeight: 600, color: 'var(--navy)' }}>
                    {q.quot_no}
                    {manageable && !q.deal_id && (
                      <button className="btn btn-secondary btn-xs" style={{ marginLeft: 8 }} onClick={() => onCreateDeal(q)}>{t('สร้างดีล')}</button>
                    )}
                  </td>
                  <td>{q.subject}{fromDeal && <div style={{ fontSize: 11, color: 'var(--text-light)' }}>{lang === 'en' ? 'From deal:' : 'จากดีล:'} {fromDeal.name}</div>}</td>
                  <td style={{ fontWeight: 600 }}>{fmtCurrency(q.value)}</td>
                  <td><span className={`badge ${quotBadgeClass(q.status)}`}>{q.status}</span></td>
                  <td style={{ fontSize: 12 }}>{fmtDate(q.quot_date)}</td>
                  <td className={ov ? 'overdue' : isDueToday(q.payment_due_date) ? 'due-today' : ''} style={{ fontSize: 12 }}>{fmtDate(q.payment_due_date) || '-'}</td>
                  <td>
                    {manageable ? (
                      <EditableSelect listKey="payment_statuses" value={q.payment_status} onChange={v => onPaymentStatusChange(q.id, v)} isAdmin={perm.isAdmin} style={{ display: 'inline-flex', width: 130 }} />
                    ) : (q.payment_status || '-')}
                  </td>
                  <td className="td-actions">
                    {manageable && (
                      <EditableSelect listKey="quot_statuses" value={q.status} onChange={v => onStatusChange(q.id, v)} isAdmin={perm.isAdmin} style={{ display: 'inline-flex', width: 160 }} />
                    )}
                    {manageable && <button className="btn btn-outline btn-xs" onClick={() => onEdit(q)}>{t('แก้ไข')}</button>}
                    {manageable && <button className="btn btn-outline btn-xs" onClick={() => onCopy(q)} title={t('คัดลอกเป็นใบเสนอราคาใหม่')}>{t('คัดลอก', 'Duplicate')}</button>}
                    <button className="btn btn-secondary btn-xs" onClick={() => printQuotation(q, company, settings)}>PDF</button>
                    <SignedQuotationControl quotation={q} manageable={manageable} onChanged={onRefresh} />
                    {adminOnlyDelete(perm) && <button className="btn btn-danger btn-xs" onClick={() => onDelete(q.id)}>{t('ลบ')}</button>}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        ) : <div className="empty-state"><div>{t('ยังไม่มีใบเสนอราคา')}</div></div>}
      </div></div>
    </>
  )
}

function AttachmentsTab({ company, perm, currentUserName }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const manageable = canManageChild(company, perm)
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)

  const load = async () => {
    setLoading(true)
    try { setFiles(await listAttachments(company.id)) }
    catch (e) { toast('โหลดเอกสารแนบไม่สำเร็จ: ' + e.message, 'error') }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [company.id])

  const onFileChange = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const attachment = await uploadAttachment(company.id, file, currentUserName)
      toast('แนบไฟล์สำเร็จ', 'success')
      await load()
      uploadAttachmentToDrive(company, attachment, file).catch(err => toast('มิเรอร์ไฟล์ขึ้น Google Drive ไม่สำเร็จ: ' + err.message, 'error'))
    } catch (err) { toast('แนบไฟล์ไม่สำเร็จ: ' + err.message, 'error') }
    finally { setUploading(false) }
  }

  const onDownload = async (f) => {
    try {
      const url = await getAttachmentUrl(f.file_path)
      window.open(url, '_blank')
    } catch (e) { toast('เปิดไฟล์ไม่สำเร็จ: ' + e.message, 'error') }
  }

  const onDeleteFile = async (f) => {
    if (!(await confirm(t('ลบไฟล์นี้?')))) return
    try {
      await deleteAttachment(f.id, f.file_path)
      toast('ลบไฟล์สำเร็จ', 'success')
      await load()
    } catch (e) { toast('ลบไฟล์ไม่สำเร็จ: ' + e.message, 'error') }
  }

  return (
    <>
      <div className="section-header">
        <div className="section-title">{t('เอกสารแนบ')}</div>
        {manageable && (
          <label className="btn btn-primary btn-sm" style={{ cursor: uploading ? 'not-allowed' : 'pointer' }}>
            {uploading ? t('กำลังอัปโหลด...') : t('+ แนบไฟล์')}
            <input type="file" style={{ display: 'none' }} onChange={onFileChange} disabled={uploading} />
          </label>
        )}
      </div>
      <div className="card"><div className="table-wrap">
        {files.length ? (
          <table>
            <thead><tr><th className="col-left">{t('ไฟล์')}</th><th>{t('ขนาด')}</th><th className="col-left">{t('อัปโหลดโดย')}</th><th>{t('วันที่')}</th><th>{t('การจัดการ')}</th></tr></thead>
            <tbody>{files.map(f => (
              <tr key={f.id}>
                <td className="col-left" style={{ fontWeight: 500 }}>{f.file_name}</td>
                <td style={{ fontSize: 12 }}>{fmtFileSize(f.file_size)}</td>
                <td className="col-left" style={{ fontSize: 12 }}>{f.uploaded_by || '-'}</td>
                <td style={{ fontSize: 12 }}>{fmtDate(f.created_at)}</td>
                <td className="td-actions">
                  <button className="btn btn-outline btn-xs" onClick={() => onDownload(f)}>{t('ดาวน์โหลด')}</button>
                  {manageable && <button className="btn btn-danger btn-xs" onClick={() => onDeleteFile(f)}>{t('ลบ')}</button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        ) : <div className="empty-state"><div>{loading ? t('กำลังโหลด...') : t('ยังไม่มีเอกสารแนบ')}</div></div>}
      </div></div>
    </>
  )
}
