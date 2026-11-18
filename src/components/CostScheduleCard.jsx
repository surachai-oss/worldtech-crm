import { useEffect, useMemo, useState } from 'react'
import { fetchCostSchedules, saveCostSchedule, deleteCostSchedule } from '../lib/api'
import { fmtCurrency, fmtDate } from '../lib/format'
import SearchableSelect from './SearchableSelect'
import CostBackfillModal from './CostBackfillModal'
import { useUi } from './UiContext'
import { useLanguage } from './LanguageContext'

// ตั้งต้นทุนล่วงหน้า — กรอกทุนของรอบถัดไปไว้ก่อน แล้วระบบสลับให้เองเมื่อถึงวัน
//
// ออเดอร์ที่เปิดไปแล้วไม่เคยได้รับผลจากการแก้ทุนอยู่แล้ว เพราะเก็บสำเนาไว้ตั้งแต่ตอนเปิด
// ของที่ยังขาดคือการตั้งไว้ล่วงหน้า ไม่ต้องรอมานั่งแก้ตอนเที่ยงคืนวันที่ 1
//
// ตัวที่ถึงกำหนดแล้วจะถูกย้ายเข้าตารางต้นทุนจริงและหายจากรายการนี้ไป
// (ฟังก์ชัน apply_due_cost_schedules ถูกเรียกตอนเปิดหน้านี้และตอนสร้างออเดอร์)
const num = (v) => {
  const s = String(v ?? '').trim()
  if (!s) return null
  const n = Number(s)
  return isFinite(n) ? n : null
}
const todayPlus = (days) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}
// ค่าเริ่มต้นคือวันที่ 1 ของเดือนถัดไป เพราะทีมปรับทุนรอบใหม่ทุกต้นเดือน
const nextMonthFirst = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('sv-SE')
}

const EMPTY = { product_id: '', effective_date: '', cost_price: '', normal_selling_price: '', note: '' }

export default function CostScheduleCard({ products = [], currentUserName, onApplied }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [rows, setRows] = useState([])
  const [notReady, setNotReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)      // กางฟอร์มเพิ่มรายการ
  const [f, setF] = useState(() => ({ ...EMPTY, effective_date: nextMonthFirst() }))
  const [saving, setSaving] = useState(false)
  const [backfill, setBackfill] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const r = await fetchCostSchedules()
      setRows(r.rows); setNotReady(r.notReady)
    } catch (e) {
      toast(t('โหลดรายการตั้งทุนล่วงหน้าไม่สำเร็จ') + ': ' + e.message, 'error')
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products])
  const currentCost = (productId) => byId.get(productId)?.cost?.cost_price

  const set = (k) => (e) => setF(s => ({ ...s, [k]: e.target.value }))

  const submit = async () => {
    if (!f.product_id) { toast(t('กรุณาเลือกสินค้า'), 'error'); return }
    if (!f.effective_date) { toast(t('กรุณาเลือกวันที่เริ่มใช้'), 'error'); return }
    const cost = num(f.cost_price)
    const normal = num(f.normal_selling_price)
    if (cost === null && normal === null) { toast(t('กรอกต้นทุนใหม่ หรือราคาขายปกติใหม่ อย่างน้อยหนึ่งช่อง'), 'error'); return }
    if (cost !== null && cost < 0) { toast(t('ต้นทุนต้องไม่ติดลบ'), 'error'); return }
    // เตือนถ้าตั้งวันย้อนหลัง เพราะมันจะมีผลทันทีที่บันทึก ไม่ใช่รอ
    if (f.effective_date <= todayPlus(0)) {
      const ok = await confirm(t('วันที่เริ่มใช้เป็นวันนี้หรือก่อนหน้า ทุนใหม่จะมีผลทันทีที่บันทึก ไม่ได้รอถึงวันข้างหน้า\n\nออเดอร์ที่เปิดไปแล้วยังใช้ทุนเดิมเหมือนเดิม ยืนยันหรือไม่'))
      if (!ok) return
    }
    setSaving(true)
    try {
      await saveCostSchedule({
        product_id: f.product_id,
        effective_date: f.effective_date,
        cost_price: cost,
        normal_selling_price: normal,
        note: f.note || null,
        created_by_name: currentUserName || null,
      })
      toast(t('ตั้งทุนล่วงหน้าแล้ว'), 'success')
      setF({ ...EMPTY, effective_date: f.effective_date })   // คงวันที่ไว้ ตั้งหลายตัวในงวดเดียวกันรวดเดียวได้
      await load()
      onApplied?.()
    } catch (e) {
      toast(t('บันทึกไม่สำเร็จ') + ': ' + e.message, 'error')
    } finally { setSaving(false) }
  }

  const remove = async (row) => {
    const name = row.product?.code || ''
    if (!(await confirm(`${t('ลบรายการตั้งทุนล่วงหน้าของ')} ${name} ${t('วันที่')} ${fmtDate(row.effective_date)}?`))) return
    try {
      await deleteCostSchedule(row.id)
      toast(t('ลบแล้ว'), 'success')
      await load()
    } catch (e) { toast(t('ลบไม่สำเร็จ') + ': ' + e.message, 'error') }
  }

  if (notReady) return null   // ยังไม่ได้รัน schema.sql ตัวใหม่ — ซ่อนไปเฉยๆ ดีกว่าโชว์การ์ดที่กดแล้วพัง

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      {backfill && (
        <CostBackfillModal products={products} onClose={() => setBackfill(false)}
          onDone={() => { load(); onApplied?.() }} />
      )}
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="card-title">{t('ตั้งต้นทุนล่วงหน้า')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 2 }}>
            {t('กรอกทุนของรอบถัดไปไว้ก่อน ระบบสลับให้เองเมื่อถึงวันที่กำหนด — ออเดอร์ที่เปิดไปแล้วใช้ทุนเดิมเสมอ ไม่กระทบ')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {/* คนละเรื่องกับการตั้งล่วงหน้า — อันนี้ไปแก้ออเดอร์ที่เปิดไปแล้ว จึงแยกปุ่มและมีพรีวิวบังคับ */}
          <button className="btn btn-outline btn-sm" onClick={() => setBackfill(true)}>{t('ปรับทุนย้อนหลัง')}</button>
          <button className="btn btn-outline btn-sm" onClick={() => setOpen(v => !v)}>
            {open ? t('ปิดฟอร์ม') : t('+ ตั้งทุนล่วงหน้า')}
          </button>
        </div>
      </div>

      <div className="card-body">
        {open && (
          <div className="card" style={{ padding: 12, marginBottom: 12, background: 'var(--gray-bg)' }}>
            <div className="form-row" style={{ marginBottom: 10 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{t('สินค้า')} *</label>
                <SearchableSelect
                  options={products} value={f.product_id}
                  onChange={v => setF(s => ({ ...s, product_id: v }))}
                  getOptionLabel={p => `${p.code} - ${p.name}`}
                  placeholder={t('-- พิมพ์ชื่อหรือรหัสสินค้าเพื่อค้นหา --')}
                />
                {f.product_id && (
                  <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                    {t('ทุนปัจจุบัน')}: {currentCost(f.product_id) != null ? fmtCurrency(currentCost(f.product_id)) : t('ยังไม่ได้กรอก')}
                  </div>
                )}
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{t('เริ่มใช้วันที่')} *</label>
                <input className="form-control" type="date" value={f.effective_date} onChange={set('effective_date')} />
                <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                  {t('ออเดอร์ที่เปิดตั้งแต่วันนี้เป็นต้นไปจะใช้ทุนใหม่')}
                </div>
              </div>
            </div>
            <div className="form-row" style={{ marginBottom: 10 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{t('ต้นทุน/ชิ้น ใหม่')}</label>
                <input className="form-control" type="number" min="0" step="0.01" value={f.cost_price} onChange={set('cost_price')} placeholder={t('เว้นว่าง = ไม่เปลี่ยน')} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{t('ราคาขายปกติ ใหม่')}</label>
                <input className="form-control" type="number" min="0" step="0.01" value={f.normal_selling_price} onChange={set('normal_selling_price')} placeholder={t('เว้นว่าง = ไม่เปลี่ยน')} />
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: 10 }}>
              <label className="form-label">{t('หมายเหตุ')}</label>
              <input className="form-control" value={f.note} onChange={set('note')} placeholder={t('เช่น ปรับตามราคาซัพพลายเออร์รอบเดือน ธ.ค.')} />
            </div>
            <button className="btn btn-primary btn-sm" onClick={submit} disabled={saving}>
              {saving ? t('กำลังบันทึก...') : t('บันทึกการตั้งล่วงหน้า')}
            </button>
            <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 8, lineHeight: 1.6 }}>
              {t('ตั้งสินค้าตัวเดิมวันเดิมซ้ำ = ทับของเดิม ใช้แก้ตัวเลขที่ตั้งไว้ได้')}
            </div>
          </div>
        )}

        {loading ? (
          <div className="empty-state"><div>{t('กำลังโหลด...')}</div></div>
        ) : rows.length ? (
          <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>{t('เริ่มใช้วันที่')}</th>
                  <th className="col-left">{t('สินค้า')}</th>
                  <th className="col-right">{t('ทุนปัจจุบัน')}</th>
                  <th className="col-right">{t('ทุนใหม่')}</th>
                  <th className="col-right">{t('ราคาขายปกติใหม่')}</th>
                  <th className="col-left">{t('หมายเหตุ')}</th>
                  <th>{t('การจัดการ')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const cur = currentCost(r.product_id)
                  const up = r.cost_price != null && cur != null && Number(r.cost_price) > Number(cur)
                  return (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600, color: 'var(--navy)', whiteSpace: 'nowrap' }}>{fmtDate(r.effective_date)}</td>
                      <td className="col-left">
                        {r.product?.code || '-'}
                        <div style={{ fontSize: 11, color: 'var(--text-light)' }}>{r.product?.name || ''}</div>
                      </td>
                      <td className="col-right" style={{ color: 'var(--text-light)' }}>{cur != null ? fmtCurrency(cur) : '-'}</td>
                      <td className="col-right" style={{ fontWeight: 600, color: r.cost_price == null ? 'var(--text-light)' : up ? 'var(--danger)' : 'var(--success)' }}>
                        {r.cost_price == null ? t('ไม่เปลี่ยน') : fmtCurrency(r.cost_price)}
                      </td>
                      <td className="col-right">{r.normal_selling_price == null ? <span style={{ color: 'var(--text-light)' }}>{t('ไม่เปลี่ยน')}</span> : fmtCurrency(r.normal_selling_price)}</td>
                      <td className="col-left" style={{ fontSize: 12 }}>{r.note || '-'}</td>
                      <td className="td-actions">
                        <button className="btn btn-outline btn-xs" onClick={() => {
                          setOpen(true)
                          setF({
                            product_id: r.product_id, effective_date: r.effective_date,
                            cost_price: r.cost_price ?? '', normal_selling_price: r.normal_selling_price ?? '',
                            note: r.note || '',
                          })
                        }}>{t('แก้ไข')}</button>
                        <button className="btn btn-danger btn-xs" onClick={() => remove(r)}>{t('ลบ')}</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div>{t('ยังไม่มีรายการตั้งทุนล่วงหน้า')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 4 }}>
              {t('ตั้งไว้ล่วงหน้าได้ เช่นวันที่ 25 กรอกทุนของเดือนหน้า แล้วให้เริ่มใช้วันที่ 1')}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
