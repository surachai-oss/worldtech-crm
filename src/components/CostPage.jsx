import { useEffect, useMemo, useState } from 'react'
import {
  fetchProductCosts, fetchCostSchedules, deleteCostSchedule, applyDueCostSchedules,
  setProductCost, setProductCostsBulk, previewCostChanges, previewCostBackfill,
} from '../lib/api'
import { fmtCurrency, fmtDate } from '../lib/format'
import { downloadCostTemplate, parseCostImportFile, exportCostsToExcel, exportImportIssues } from '../lib/importExport'
import { useUi } from './UiContext'
import { useLanguage } from './LanguageContext'
import CostHistoryModal from './CostHistoryModal'

// หน้าต้นทุนสินค้า — แยกจากโครงสร้างราคาเพราะต้นทุนมีสิ่งที่ช่องอื่นไม่มี คือ "วันที่เริ่มมีผล"
//
// คนกรอกบอกแค่ว่าทุนนี้มีผลตั้งแต่วันไหน ไม่ต้องเลือกโหมดว่าล่วงหน้าหรือย้อนหลัง
// ฝั่งฐานข้อมูล (set_product_cost) ตัดสินเองว่าต้องจดรอ ใช้เลย หรือไล่แก้ออเดอร์ที่เปิดไปแล้ว
//
// หน้านี้เห็นได้เฉพาะบัญชี/แอดมิน บังคับจริงด้วย RLS ของ product_costs — เซลล์ยิง API ตรงก็อ่านไม่ได้

const today = () => new Date().toLocaleDateString('sv-SE')

// ความหมายของวันที่ที่กรอก เขียนไว้ที่เดียวแล้วใช้ทั้งหน้าแก้รายตัวและหน้านำเข้าไฟล์
// ถ้าแก้กติกาใน set_product_cost ต้องมาแก้ตรงนี้ด้วย ไม่งั้นคำอธิบายจะพาคนเข้าใจผิด
export const modeOf = (eff) => {
  if (!eff) return null
  const d = today()
  return eff > d ? 'scheduled' : eff === d ? 'applied' : 'backfilled'
}
const MODE_TEXT = {
  scheduled: { label: 'รอถึงวัน', color: '#2b6cb0', bg: '#ebf4ff',
    say: 'ยังไม่เปลี่ยนตอนนี้ ระบบจะสลับให้เองเมื่อถึงวันที่กรอก — ออเดอร์ที่เปิดไปแล้วไม่กระทบ' },
  applied: { label: 'มีผลทันที', color: '#276749', bg: '#f0fff4',
    say: 'เปลี่ยนทุนทันที — ออเดอร์ที่เปิดไปแล้วไม่กระทบ เพราะทุนถูกแช่ไว้ตั้งแต่ตอนเปิด' },
  backfilled: { label: 'ย้อนหลัง', color: '#c05621', bg: '#fffaf0',
    say: 'เปลี่ยนทุนทันที แล้วไล่แก้ออเดอร์ที่เปิดตั้งแต่วันนั้นด้วย — กำไรและ Margin ของเดือนนั้นจะเปลี่ยนตาม' },
}

const ModeBadge = ({ mode }) => {
  const { t } = useLanguage()
  const m = MODE_TEXT[mode]
  if (!m) return null
  return (
    <span style={{
      display: 'inline-block', padding: '1px 7px', borderRadius: 10, fontSize: 11,
      fontWeight: 600, color: m.color, background: m.bg, whiteSpace: 'nowrap',
    }}>{t(m.label)}</span>
  )
}

export default function CostPage({ currentUserName }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [rows, setRows] = useState([])
  const [schedules, setSchedules] = useState([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [editing, setEditing] = useState(null)
  const [historyProduct, setHistoryProduct] = useState(null)
  const [showImport, setShowImport] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      // สลับทุนที่ถึงกำหนดก่อนอ่าน ไม่งั้นหน้านี้จะโชว์ทุนเก่าทั้งที่เลยวันที่ตั้งไว้แล้ว
      await applyDueCostSchedules()
      const [products, sch] = await Promise.all([fetchProductCosts(), fetchCostSchedules()])
      setRows(products)
      setSchedules(sch.rows || [])
    } catch (e) {
      toast(t('โหลดข้อมูลต้นทุนไม่สำเร็จ') + ': ' + e.message, 'error')
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // สินค้าหนึ่งตัวตั้งรอได้หลายงวด เอางวดที่ใกล้ที่สุดมาโชว์ในตาราง
  const pendingByProduct = useMemo(() => {
    const m = new Map()
    schedules.forEach(s => { if (!m.has(s.product_id)) m.set(s.product_id, s) })
    return m
  }, [schedules])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter(r => {
      if (onlyMissing && r.cost && Number(r.cost.cost_price) > 0) return false
      if (!needle) return true
      return `${r.code} ${r.name} ${r.category || ''} ${r.brand || ''}`.toLowerCase().includes(needle)
    })
  }, [rows, q, onlyMissing])

  const missingCount = rows.filter(r => !r.cost || !(Number(r.cost.cost_price) > 0)).length

  const dropSchedule = async (s) => {
    if (!(await confirm(`${t('ยกเลิกทุนที่ตั้งรอไว้')} ${fmtCurrency(s.cost_price)} (${fmtDate(s.effective_date)})?`))) return
    try {
      await deleteCostSchedule(s.id)
      toast(t('ยกเลิกแล้ว'), 'success')
      await load()
    } catch (e) { toast(t('ยกเลิกไม่สำเร็จ') + ': ' + e.message, 'error') }
  }

  return (
    <div className="list-view">
      <div className="section-header">
        <div className="section-title">
          {t('ต้นทุนสินค้า')}{' '}
          <span style={{ fontSize: 13, color: 'var(--text-light)', fontWeight: 400 }}>({rows.length} {t('รายการ')})</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {missingCount > 0 && (
            <span className="badge badge-orange">{t('ยังไม่ได้กรอกต้นทุน')} {missingCount} {t('รายการ')}</span>
          )}
          <button className="btn btn-outline btn-sm" onClick={() => setShowImport(true)}>{t('นำเข้าจากไฟล์')}</button>
          <button className="btn btn-outline btn-sm" onClick={() => exportCostsToExcel(rows)}>{t('ส่งออกไฟล์')}</button>
        </div>
      </div>

      <div style={{ fontSize: 12, color: 'var(--text-light)', marginBottom: 12 }}>
        {t('แก้ต้นทุนที่นี่ที่เดียว กรอกทุนใหม่พร้อมวันที่เริ่มมีผล ระบบจัดการให้เองว่าจะรอถึงวัน ใช้ทันที หรือย้อนไปแก้ออเดอร์ — ราคาขาย ขั้นบันได และ Buffer อยู่ที่หน้า "โครงสร้างราคา"')}
      </div>

      {editing && (
        <SetCostModal product={editing} currentUserName={currentUserName}
          pending={pendingByProduct.get(editing.id)}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
      )}
      {showImport && (
        <ImportCostsModal products={rows} onClose={() => setShowImport(false)} onImported={load} />
      )}
      {historyProduct && <CostHistoryModal product={historyProduct} onClose={() => setHistoryProduct(null)} />}

      <div className="card">
        <div className="card-body" style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <input className="form-control" style={{ maxWidth: 300 }} placeholder={t('ค้นหาสินค้า...')}
            value={q} onChange={e => setQ(e.target.value)} />
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)} />
            {t('เฉพาะที่ยังไม่ได้กรอกต้นทุน')}
          </label>
          <div style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-light)' }}>
            {t('แสดง')} {filtered.length} {t('จาก')} {rows.length}
          </div>
        </div>
      </div>

      <div className="card list-card" style={{ marginTop: 12 }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="col-left">{t('รหัสสินค้า')}</th>
                <th className="col-left">{t('ชื่อสินค้า')}</th>
                <th className="col-right">{t('ต้นทุน/ชิ้น')}</th>
                <th>{t('มีผลตั้งแต่')}</th>
                <th className="col-left">{t('ทุนที่ตั้งรอไว้')}</th>
                <th>{t('อัปเดตโดย')}</th>
                <th>{t('การจัดการ')}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7}>{t('กำลังโหลด...')}</td></tr>
              ) : !filtered.length ? (
                <tr><td colSpan={7}>{t('ไม่พบสินค้าที่ตรงกับเงื่อนไข')}</td></tr>
              ) : filtered.map(r => {
                const c = r.cost
                const hasCost = c && Number(c.cost_price) > 0
                const pending = pendingByProduct.get(r.id)
                return (
                  <tr key={r.id}>
                    <td className="col-left" style={{ fontWeight: 600, color: 'var(--navy)' }}>{r.code}</td>
                    <td className="col-left">
                      <div title={r.name} style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</div>
                      {(r.category || r.brand) && (
                        <div style={{ fontSize: 11, color: 'var(--text-light)' }}>{[r.category, r.brand].filter(Boolean).join(' · ')}</div>
                      )}
                    </td>
                    <td className="col-right" style={{ fontWeight: 600 }}>
                      {hasCost ? fmtCurrency(c.cost_price) : <span className="badge badge-orange">{t('ยังไม่ได้กรอก')}</span>}
                    </td>
                    <td style={{ fontSize: 12 }}>{c?.cost_effective_date ? fmtDate(c.cost_effective_date) : '-'}</td>
                    <td className="col-left">
                      {pending ? (
                        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
                          <ModeBadge mode="scheduled" />
                          <b>{fmtCurrency(pending.cost_price)}</b>
                          <span style={{ color: 'var(--text-light)' }}>{fmtDate(pending.effective_date)}</span>
                          <button className="btn btn-outline btn-sm" style={{ padding: '0 6px', lineHeight: '18px' }}
                            title={t('ยกเลิกทุนที่ตั้งรอไว้')} onClick={() => dropSchedule(pending)}>×</button>
                        </span>
                      ) : <span style={{ color: 'var(--text-light)' }}>-</span>}
                    </td>
                    <td style={{ fontSize: 12 }}>{c?.updated_by || '-'}</td>
                    <td>
                      <div className="td-actions">
                        <button className="btn btn-outline btn-sm" onClick={() => setEditing(r)}>
                          {hasCost ? t('แก้ไข') : t('กรอกต้นทุน')}
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={() => setHistoryProduct(r)}>Log</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ===== แก้ต้นทุนรายตัว =====
function SetCostModal({ product, pending, currentUserName, onClose, onSaved }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const current = product.cost?.cost_price
  const [cost, setCost] = useState(current != null ? String(current) : '')
  const [eff, setEff] = useState(today())
  const [note, setNote] = useState('')
  const [impact, setImpact] = useState(null)   // ผลกระทบย้อนหลัง โหลดเมื่อวันที่เป็นวันย้อนหลัง
  const [orders, setOrders] = useState(null)   // รายออเดอร์ กางเมื่อกดดู
  const [busy, setBusy] = useState(false)

  const costNum = cost.trim() === '' ? null : Number(cost)
  const mode = modeOf(eff)
  const valid = costNum !== null && isFinite(costNum) && costNum >= 0 && !!eff

  // วันย้อนหลังแปลว่าจะไปแตะออเดอร์ที่เปิดไปแล้ว ต้องรู้ตัวเลขก่อนกดบันทึก ไม่ใช่รู้ทีหลัง
  useEffect(() => {
    setOrders(null)
    if (mode !== 'backfilled' || !valid) { setImpact(null); return }
    let cancelled = false
    previewCostChanges([{ product_id: product.id, cost: costNum, eff }])
      .then(r => { if (!cancelled) setImpact(r?.[0] || null) })
      .catch(() => { if (!cancelled) setImpact(null) })
    return () => { cancelled = true }
  }, [mode, eff, costNum, valid, product.id])

  const showOrders = async () => {
    setBusy(true)
    try { setOrders(await previewCostBackfill(product.id, eff, today(), costNum)) }
    catch (e) { toast(t('ดูรายออเดอร์ไม่สำเร็จ') + ': ' + e.message, 'error') }
    finally { setBusy(false) }
  }

  const save = async () => {
    if (!valid) { toast(t('กรอกต้นทุนและวันที่เริ่มมีผลให้ครบ'), 'error'); return }
    if (mode === 'backfilled') {
      const n = impact?.order_count || 0
      const msg = `${t('ตั้งต้นทุน')} ${product.code} = ${fmtCurrency(costNum)} ${t('มีผลตั้งแต่')} ${fmtDate(eff)}\n\n` +
        `${t('เป็นวันย้อนหลัง ออเดอร์ที่เปิดตั้งแต่วันนั้น')} ${n} ${t('ใบจะถูกแก้ต้นทุนตาม')}\n` +
        `${t('กำไรและ Margin ของช่วงนั้นจะเปลี่ยน ย้อนกลับเองไม่ได้ ต้องตั้งทุนเดิมซ้ำอีกครั้ง')}`
      if (!(await confirm(msg))) return
    }
    setBusy(true)
    try {
      const r = await setProductCost(product.id, costNum, eff, note.trim() || null)
      const said = r?.mode === 'scheduled' ? t('ตั้งรอไว้แล้ว จะเปลี่ยนให้เองเมื่อถึงวัน')
        : r?.mode === 'backfilled' ? `${t('บันทึกแล้ว แก้ออเดอร์ย้อนหลัง')} ${r.orders} ${t('ใบ')}`
        : t('บันทึกต้นทุนแล้ว')
      toast(said, 'success')
      onSaved()
    } catch (e) { toast(t('บันทึกไม่สำเร็จ') + ': ' + e.message, 'error') }
    finally { setBusy(false) }
  }

  const m = MODE_TEXT[mode]

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 760 }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">{t('ต้นทุนสินค้า')} — {product.code}</div>
            <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 2 }}>{product.name}</div>
          </div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          <div className="form-row">
            <div className="form-group">
              <label className="form-label required">{t('ต้นทุน/ชิ้น')}</label>
              <input className="form-control" type="number" step="0.01" min="0" autoFocus
                value={cost} onChange={e => setCost(e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                {current != null ? `${t('ตอนนี้')} ${fmtCurrency(current)}` : t('ยังไม่เคยกรอกต้นทุนของสินค้านี้')}
              </div>
            </div>
            <div className="form-group">
              <label className="form-label required">{t('มีผลตั้งแต่วันที่')}</label>
              <input className="form-control" type="date" value={eff} onChange={e => setEff(e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                {t('ใส่วันที่ 1 ของเดือนหน้าไว้ล่วงหน้าได้ ระบบสลับให้เองเมื่อถึงวัน')}
              </div>
            </div>
          </div>

          {m && (
            <div style={{ padding: '9px 12px', borderRadius: 6, background: m.bg, fontSize: 12, lineHeight: 1.7, marginBottom: 10 }}>
              <b style={{ color: m.color }}>{t(m.label)}</b> — {t(m.say)}
              {mode === 'backfilled' && impact && (
                <div style={{ marginTop: 4 }}>
                  {impact.order_count > 0 ? (
                    <>
                      {t('ช่วงนี้มีออเดอร์')} <b>{impact.order_count}</b> {t('ใบ')} ({impact.line_count} {t('บรรทัด')}) {t('ที่จะถูกแก้')}
                      {orders === null && (
                        <button className="btn btn-outline btn-sm" style={{ marginLeft: 8 }} onClick={showOrders} disabled={busy}>
                          {busy ? t('กำลังดู...') : t('ดูว่าใบไหนบ้าง')}
                        </button>
                      )}
                    </>
                  ) : t('ช่วงนี้ยังไม่มีออเดอร์ของสินค้านี้ จึงไม่มีอะไรถูกแก้')}
                </div>
              )}
            </div>
          )}

          {orders?.length > 0 && (
            <div className="card" style={{ maxHeight: 210, overflow: 'auto', marginBottom: 10 }}>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th className="col-left">{t('เลขออเดอร์')}</th><th>{t('วันที่')}</th><th>{t('คิดกี่ %')}</th>
                      <th className="col-right">{t('ทุนเดิม')}</th><th className="col-right">{t('ทุนใหม่')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map(o => (
                      <tr key={o.order_id}>
                        <td className="col-left" style={{ fontWeight: 600, color: 'var(--navy)' }}>
                          {o.order_no}
                          {o.order_status === 'Cancelled' && (
                            <span className="badge badge-gray" style={{ marginLeft: 6, fontSize: 10 }}>{t('ยกเลิกแล้ว')}</span>
                          )}
                        </td>
                        <td style={{ fontSize: 12 }}>{fmtDate(o.order_date)}</td>
                        <td>{Number(o.cost_factor)}%</td>
                        <td className="col-right" style={{ color: 'var(--text-light)' }}>{fmtCurrency(o.old_cost)}</td>
                        <td className="col-right" style={{ fontWeight: 600 }}>{fmtCurrency(o.new_cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {pending && (
            <div style={{ fontSize: 12, color: 'var(--text-light)', marginBottom: 10 }}>
              {t('สินค้านี้มีทุนตั้งรอไว้แล้ว')}: <b>{fmtCurrency(pending.cost_price)}</b> {t('เริ่ม')} {fmtDate(pending.effective_date)} — {t('ตั้งวันเดียวกันซ้ำจะเป็นการแก้ตัวเลขเดิม')}
            </div>
          )}

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">{t('หมายเหตุ')}</label>
            <input className="form-control" value={note} onChange={e => setNote(e.target.value)}
              placeholder={t('เช่น ทุนรอบเดือน ธ.ค. / ใบแจ้งหนี้ซัพพลายเออร์เข้าช้า')} />
            <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
              {t('บันทึกลงประวัติพร้อมชื่อคุณและเวลา ดูย้อนได้ที่ปุ่ม Log')}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose}>{t('ยกเลิก')}</button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !valid}>
            {busy ? t('กำลังบันทึก...') : t('บันทึก')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ===== นำเข้าทั้งไฟล์ =====
// ใช้กติกาเดียวกับแก้รายตัว เพราะฝั่งฐานข้อมูลวนเรียกฟังก์ชันตัวเดียวกัน
function ImportCostsModal({ products, onClose, onImported }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [parsed, setParsed] = useState(null)
  const [preview, setPreview] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const byCode = useMemo(() => {
    const m = new Map()
    products.forEach(p => m.set(String(p.code).toLowerCase(), p))
    return m
  }, [products])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setParsed(null); setPreview(null)
    try {
      const res = await parseCostImportFile(file, byCode)
      setParsed(res)
      if (res.validRows.length) {
        setPreview(await previewCostChanges(res.validRows.map(r => ({ product_id: r.product_id, cost: r.cost, eff: r.eff }))))
      }
    } catch (err) { toast(t('อ่านไฟล์ไม่สำเร็จ') + ': ' + err.message, 'error') }
    finally { setBusy(false) }
  }

  const summary = useMemo(() => {
    if (!preview?.length) return null
    const s = { scheduled: 0, applied: 0, backfilled: 0, orders: 0 }
    preview.forEach(r => { s[r.mode] = (s[r.mode] || 0) + 1; s.orders += Number(r.order_count || 0) })
    return s
  }, [preview])

  const doImport = async () => {
    if (!parsed?.validRows?.length) return
    if (summary.backfilled > 0) {
      const msg = `${t('ไฟล์นี้มี')} ${summary.backfilled} ${t('รายการที่เป็นวันย้อนหลัง')}\n` +
        `${t('ออเดอร์ที่เปิดไปแล้ว')} ${summary.orders} ${t('ใบจะถูกแก้ต้นทุนตาม กำไรของช่วงนั้นจะเปลี่ยน')}\n\n` +
        `${t('ยืนยันนำเข้า')} ${parsed.validRows.length} ${t('รายการ')}?`
      if (!(await confirm(msg))) return
    }
    setBusy(true)
    try {
      const r = await setProductCostsBulk(
        parsed.validRows.map(x => ({ product_id: x.product_id, cost: x.cost, eff: x.eff })),
        note.trim() || null,
      )
      toast(`${t('นำเข้าแล้ว')} ${parsed.validRows.length} ${t('รายการ')} — ${t('รอถึงวัน')} ${r.scheduled} · ${t('มีผลทันที')} ${r.applied} · ${t('ย้อนหลัง')} ${r.backfilled}`, 'success')
      onImported()
      onClose()
    } catch (e) { toast(t('นำเข้าไม่สำเร็จ') + ': ' + e.message, 'error') }
    finally { setBusy(false) }
  }

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 860 }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">{t('นำเข้าต้นทุนจากไฟล์')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 2 }}>
              {t('ไฟล์มีสองช่องที่แก้ได้ — ต้นทุน/ชิ้น กับ วันที่เริ่มมีผล')}
            </div>
          </div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            <button className="btn btn-outline btn-sm" onClick={() => downloadCostTemplate(products)}>
              {t('ดาวน์โหลดไฟล์ตั้งต้น (มีต้นทุนปัจจุบันอยู่แล้ว)')}
            </button>
            <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
              {t('เลือกไฟล์ที่กรอกแล้ว')}
              <input type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={onFile} disabled={busy} />
            </label>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-light)', lineHeight: 1.8, marginBottom: 12 }}>
            <div>• {t('แถวไหนไม่ต้องการเปลี่ยน ลบตัวเลขต้นทุนออกให้ว่าง ระบบจะข้ามแถวนั้น')}</div>
            <div>• {t('วันที่เริ่มมีผลกรอกคนละวันกันในแต่ละแถวได้ ระบบดูเป็นรายแถว')}</div>
          </div>

          {busy && !parsed && <div>{t('กำลังอ่านไฟล์...')}</div>}

          {parsed && (
            <>
              <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginBottom: 12 }}>
                <div className="kpi-card" style={{ padding: '10px 14px' }}>
                  <div className="kpi-label">{t('จะนำเข้า')}</div>
                  <div className="kpi-value" style={{ fontSize: 19 }}>{parsed.validRows.length}</div>
                  {parsed.skipped > 0 && <div className="kpi-sub">{t('ข้าม (ไม่ได้กรอก)')} {parsed.skipped}</div>}
                </div>
                {summary && (
                  <>
                    <div className="kpi-card" style={{ padding: '10px 14px' }}>
                      <div className="kpi-label">{t('รอถึงวัน')}</div>
                      <div className="kpi-value" style={{ fontSize: 19 }}>{summary.scheduled}</div>
                    </div>
                    <div className="kpi-card green" style={{ padding: '10px 14px' }}>
                      <div className="kpi-label">{t('มีผลทันที')}</div>
                      <div className="kpi-value" style={{ fontSize: 19 }}>{summary.applied}</div>
                    </div>
                    <div className="kpi-card red" style={{ padding: '10px 14px' }}>
                      <div className="kpi-label">{t('ย้อนหลัง')}</div>
                      <div className="kpi-value" style={{ fontSize: 19 }}>{summary.backfilled}</div>
                      {summary.backfilled > 0 && <div className="kpi-sub">{t('กระทบออเดอร์')} {summary.orders} {t('ใบ')}</div>}
                    </div>
                  </>
                )}
              </div>

              {parsed.invalidRows.length > 0 && (
                <div style={{ padding: '9px 12px', borderRadius: 6, background: '#fff5f5', color: '#c53030', fontSize: 12, marginBottom: 12 }}>
                  {t('มี')} {parsed.invalidRows.length} {t('แถวที่กรอกไม่ถูกต้อง ระบบจะข้ามแถวเหล่านี้')}
                  <button className="btn btn-outline btn-sm" style={{ marginLeft: 8 }}
                    onClick={() => exportImportIssues(parsed.invalidRows, 'ต้นทุน_แถวที่มีปัญหา.xlsx')}>
                    {t('โหลดรายการที่มีปัญหา')}
                  </button>
                </div>
              )}

              {preview?.length > 0 && (
                <div className="card" style={{ maxHeight: 260, overflow: 'auto', marginBottom: 12 }}>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th className="col-left">{t('รหัสสินค้า')}</th>
                          <th className="col-left">{t('ชื่อสินค้า')}</th>
                          <th className="col-right">{t('ทุนเดิม')}</th>
                          <th className="col-right">{t('ทุนใหม่')}</th>
                          <th>{t('มีผลตั้งแต่')}</th>
                          <th>{t('ผลที่เกิด')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.map(r => (
                          <tr key={r.product_id}>
                            <td className="col-left" style={{ fontWeight: 600, color: 'var(--navy)' }}>{r.product_code}</td>
                            <td className="col-left">
                              <div title={r.product_name} style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.product_name}</div>
                            </td>
                            <td className="col-right" style={{ color: 'var(--text-light)' }}>
                              {r.old_cost != null ? fmtCurrency(r.old_cost) : '-'}
                            </td>
                            <td className="col-right" style={{ fontWeight: 600 }}>{fmtCurrency(r.new_cost)}</td>
                            <td style={{ fontSize: 12 }}>{fmtDate(r.effective)}</td>
                            <td>
                              <ModeBadge mode={r.mode} />
                              {r.mode === 'backfilled' && r.order_count > 0 && (
                                <span style={{ fontSize: 11, color: 'var(--text-light)', marginLeft: 5 }}>
                                  {r.order_count} {t('ใบ')}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{t('หมายเหตุ')}</label>
                <input className="form-control" value={note} onChange={e => setNote(e.target.value)}
                  placeholder={t('เช่น ทุนรอบเดือน ธ.ค. 2569')} />
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose}>{t('ปิด')}</button>
          <button className="btn btn-primary" onClick={doImport} disabled={busy || !parsed?.validRows?.length}>
            {busy && parsed ? t('กำลังนำเข้า...') : `${t('นำเข้า')} ${parsed?.validRows?.length || 0} ${t('รายการ')}`}
          </button>
        </div>
      </div>
    </div>
  )
}
