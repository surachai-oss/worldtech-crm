import { useEffect, useState } from 'react'
import { PAGE_SIZE, fetchQuotationsPage, fetchQuotationsTotal, fetchQuotationsSummary } from '../lib/api'
import { fmtCurrency, fmtDate, quotBadgeClass, currentMonthRange } from '../lib/format'
import { printQuotation } from '../lib/printQuotation'
import { canManageChild, adminOnlyDelete } from '../lib/permissions'
import { useUi } from './UiContext'
import { usePicklists } from './PicklistsContext'
import { useLanguage } from './LanguageContext'
import ImportDocsModal from './ImportDocsModal'
import { exportQuotationsForImport } from '../lib/importExport'
import { attachQuotationItems } from '../lib/api'
import EditableSelect from './EditableSelect'
import SignedQuotationControl from './SignedQuotationControl'
import Pagination from './Pagination'

export default function Quotations({ onChanged, perm, reloadKey, settings, deals, isAdmin, companies = [], currentUser, onNav, onAdd, onEdit, onCopy, onStatusChange, onDelete, onCreateDeal }) {
  const { toast } = useUi()
  const { t, lang } = useLanguage()
  const { list } = usePicklists()
  const [status, setStatus] = useState('')
  const [creditType, setCreditType] = useState('') // '' ทั้งหมด | 'normal' ธรรมดา | 'credit' เครดิต
  const [q, setQ] = useState('')
  // ค่าเริ่มต้นเป็นเดือนปัจจุบัน กันต้องเลื่อนดูของเก่าสะสมทั้งหมดทุกครั้งที่เปิดหน้า (ล้างตัวกรองเพื่อดูทั้งหมดได้ตามปกติ)
  const [fromDate, setFromDate] = useState(() => currentMonthRange().first)
  const [toDate, setToDate] = useState(() => currentMonthRange().last)
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState({})
  const [localBump, setLocalBump] = useState(0)
  const [showImport, setShowImport] = useState(false)
  const [exporting, setExporting] = useState(false)

  // ส่งออกแบบ 1 แถว = 1 รายการสินค้า หัวคอลัมน์ตรงกับ template นำเข้า
  // เอาไฟล์นี้ไปนำเข้าเป็นดีลต่อได้เลย เพราะคอลัมน์หลักใช้ชุดเดียวกัน
  const doExportForImport = async () => {
    setExporting(true)
    try {
      // ดึงใหม่แบบไม่แบ่งหน้า ไม่งั้นได้แค่ 20 แถวของหน้าที่เปิดอยู่ ซึ่งไม่ตรงกับที่คนกดคาดหวัง
      const { rows: allRows } = await fetchQuotationsPage({ status, q, dateFrom: fromDate, dateTo: toDate, creditType, all: true })
      await exportQuotationsForImport(await attachQuotationItems(allRows))
    } catch (e) { toast(t('ส่งออกไม่สำเร็จ') + ': ' + e.message, 'error') }
    finally { setExporting(false) }
  }

  useEffect(() => { setPage(0) }, [status, creditType, q, fromDate, toDate])

  useEffect(() => {
    let alive = true
    setLoading(true)
    const t = setTimeout(() => {
      fetchQuotationsPage({ page, status, q, dateFrom: fromDate, dateTo: toDate, creditType }).then(r => {
        if (!alive) return
        setRows(r.rows); setCount(r.count)
      }).catch(e => { if (alive) toast('โหลดข้อมูลไม่สำเร็จ: ' + e.message, 'error') })
        .finally(() => { if (alive) setLoading(false) })
      fetchQuotationsTotal({ status, q, dateFrom: fromDate, dateTo: toDate, creditType }).then(sum => { if (alive) setTotal(sum) }).catch(() => {})
      // สรุปยอดแยกตามสถานะ ไม่กรองด้วย status เอง เพราะต้องการเห็นทุกสถานะพร้อมกันเสมอ
      fetchQuotationsSummary({ q, dateFrom: fromDate, dateTo: toDate, creditType }).then(s => { if (alive) setSummary(s) }).catch(() => {})
    }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [page, status, creditType, q, fromDate, toDate, reloadKey, localBump])

  const doPrint = (quot) => printQuotation(quot, quot.company, settings)

  return (
    <div className="list-view">
      <div className="section-header">
        <div className="section-title">{t('ใบเสนอราคา')} <span style={{ fontSize: 13, color: 'var(--text-light)', fontWeight: 400 }}>({count} {t('รายการ')} · {fmtCurrency(total)})</span></div>
        <div style={{ display: 'flex', gap: 8 }}>
          {/* ปุ่มลัดไปหน้าตั้งค่าเทมเพลตเอกสาร (หัวกระดาษ/โลโก้/เงื่อนไข) — เมนูหลักอยู่ใต้ "ผู้ดูแลระบบ" */}
          {isAdmin && <button className="btn btn-outline" onClick={() => onNav?.('document-settings')}>{t('ตั้งค่าเอกสาร')}</button>}
          {/* นำเข้าเป็นชุดจากไฟล์ Excel — ใช้ตอนใบเดียวมีรายการเยอะ หรือต้องออกหลายใบรวดเดียว */}
          <button className="btn btn-outline" onClick={() => setShowImport(true)}>{t('นำเข้าจากไฟล์')}</button>
          <button className="btn btn-outline" onClick={doExportForImport} disabled={exporting || !rows.length}>
            {exporting ? t('กำลังส่งออก...') : t('ส่งออก (ไฟล์นำเข้าได้)')}
          </button>
          <button className="btn btn-primary" onClick={onAdd}>{t('+ สร้างใบเสนอราคา')}</button>
        </div>
      </div>

      <div className="kpi-grid" style={{ gridTemplateColumns: `repeat(${list('quot_statuses').length}, 1fr)`, marginBottom: 14 }}>
        {list('quot_statuses').map(s => {
          const info = summary[s] || { count: 0, total: 0 }
          return (
            <div className="kpi-card" key={s}>
              <div className="kpi-label">{s}</div>
              <div className="kpi-value">{info.count}</div>
              <div className="kpi-sub">{fmtCurrency(info.total)}</div>
            </div>
          )
        })}
      </div>

      <div className="filter-bar">
        <select className="filter-select" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">{t('ทุกสถานะ')}</option>
          {list('quot_statuses').map(s => <option key={s}>{s}</option>)}
        </select>
        <select className="filter-select" value={creditType} onChange={e => setCreditType(e.target.value)}>
          <option value="">{t('ทุกประเภทลูกค้า')}</option>
          <option value="normal">{t('ลูกค้าธรรมดา')}</option>
          <option value="credit">{t('ลูกค้าเครดิต')}</option>
        </select>
        <input className="filter-input" placeholder={lang === 'en' ? 'Search subject / no. / company...' : 'ค้นหา หัวข้อ/เลขที่/บริษัท...'} value={q} onChange={e => setQ(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginLeft: 'auto' }}>
          <input className="filter-input" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} title={lang === 'en' ? 'Quotation date from' : 'วันที่ใบเสนอราคา ตั้งแต่'} />
          <span style={{ fontSize: 12, color: 'var(--text-light)' }}>{t('ถึง')}</span>
          <input className="filter-input" type="date" value={toDate} onChange={e => setToDate(e.target.value)} title={lang === 'en' ? 'Quotation date to' : 'วันที่ใบเสนอราคา ถึง'} />
          {(fromDate || toDate) && <button className="btn btn-outline btn-sm" onClick={() => { setFromDate(''); setToDate('') }}>{t('ล้าง')}</button>}
        </div>
      </div>
      <div className="card list-card">
        <div className="table-wrap">
          {rows.length ? (
            <table>
              <thead><tr><th>{t('เลขที่')}</th><th className="col-left">{t('หัวข้อ')}</th><th className="col-left">{t('บริษัท')}</th><th className="col-right">{t('มูลค่า')}</th><th>{t('สถานะ')}</th><th>{t('วันที่')}</th><th>{t('ประเภท')}</th><th>{t('การจัดการ')}</th></tr></thead>
              <tbody>
                {rows.map(qt => {
                  const fromDeal = qt.deal_id ? deals.find(d => d.id === qt.deal_id) : null
                  return (
                    <tr key={qt.id}>
                      <td style={{ fontWeight: 600, color: 'var(--navy)' }} onClick={e => e.stopPropagation()}>
                        {qt.quot_no}
                        {canManageChild(qt.company, perm) && !qt.deal_id && (
                          <button className="btn btn-secondary btn-xs" style={{ marginLeft: 8 }} onClick={() => onCreateDeal(qt)}>{t('สร้างดีล')}</button>
                        )}
                      </td>
                      <td className="col-left" style={{ fontWeight: 500 }}>{qt.subject}{fromDeal && <div style={{ fontSize: 11, color: 'var(--text-light)', fontWeight: 400 }}>{lang === 'en' ? 'From deal:' : 'จากดีล:'} {fromDeal.name}</div>}</td>
                      <td className="col-left">{qt.company ? qt.company.name : '-'}</td>
                      <td className="col-right" style={{ fontWeight: 600 }}>{fmtCurrency(qt.value)}</td>
                      <td><span className={`badge ${quotBadgeClass(qt.status)}`}>{qt.status}</span></td>
                      <td style={{ fontSize: 12 }}>{fmtDate(qt.quot_date)}</td>
                      <td>{qt.credit_term
                        ? <span className="badge badge-orange">{qt.credit_term}</span>
                        : <span className="badge badge-gray">{t('ธรรมดา')}</span>}</td>
                      <td className="td-actions" onClick={e => e.stopPropagation()}>
                        {canManageChild(qt.company, perm) && (
                          <EditableSelect listKey="quot_statuses" value={qt.status} onChange={v => onStatusChange(qt.id, v)} isAdmin={perm.isAdmin} style={{ display: 'inline-flex', width: 160 }} />
                        )}
                        {canManageChild(qt.company, perm) && <button className="btn btn-outline btn-xs" onClick={() => onEdit(qt)}>{t('แก้ไข')}</button>}
                        {canManageChild(qt.company, perm) && <button className="btn btn-outline btn-xs" onClick={() => onCopy(qt)} title={t('คัดลอกเป็นใบเสนอราคาใหม่')}>{t('คัดลอก', 'Duplicate')}</button>}
                        <button className="btn btn-secondary btn-xs" onClick={() => doPrint(qt)}>PDF</button>
                        <SignedQuotationControl quotation={qt} manageable={canManageChild(qt.company, perm)} onChanged={() => setLocalBump(b => b + 1)} />
                        {adminOnlyDelete(perm) && <button className="btn btn-danger btn-xs" onClick={() => onDelete(qt.id)}>{t('ลบ')}</button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : <div className="empty-state"><div>{loading ? t('กำลังโหลด...') : t('ยังไม่มีใบเสนอราคา')}</div></div>}
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} count={count} onPage={setPage} />
      </div>
      {showImport && (
        <ImportDocsModal
          kind="quotation"
          companies={companies} currentUser={currentUser} settings={settings} creditTerms={list('credit_terms')}
          onClose={() => setShowImport(false)}
          onImported={() => { setLocalBump(b => b + 1); onChanged?.() }}
        />
      )}
    </div>
  )
}
