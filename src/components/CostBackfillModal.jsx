import { useMemo, useState } from 'react'
import { previewCostBackfill, applyCostBackfill } from '../lib/api'
import { fmtCurrency, fmtDate } from '../lib/format'
import SearchableSelect from './SearchableSelect'
import { useUi } from './UiContext'
import { useLanguage } from './LanguageContext'

// ปรับต้นทุนย้อนหลังของออเดอร์ที่เปิดไปแล้ว
//
// ปกติต้นทุนถูกแช่ไว้ตั้งแต่ตอนเปิดออเดอร์ ซึ่งเป็นสิ่งที่กันรายงานเก่าไม่ให้เปลี่ยนเอง
// แต่บางครั้งต้นทุนจริงเพิ่งรู้ทีหลัง (ใบแจ้งหนี้ซัพพลายเออร์มาช้า) ตัวเลขที่แช่ไว้จึงผิดมาตั้งแต่ต้น
//
// บังคับให้ดูพรีวิวก่อนเสมอ เพราะมันเปลี่ยนตัวเลขกำไรของเดือนที่ปิดไปแล้ว
// และบังคับกรอกเหตุผล ซึ่งถูกบันทึกลง audit_logs พร้อมชื่อคนกด
const num = (v) => {
  const s = String(v ?? '').trim()
  if (!s) return null
  const n = Number(s)
  return isFinite(n) ? n : null
}
const pct = (n) => (n === null || !isFinite(n) ? '-' : `${n.toFixed(2)}%`)
const marginOf = (sales, cost) => (sales > 0 ? (sales - cost) / sales * 100 : null)

export default function CostBackfillModal({ products = [], onClose, onDone }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [productId, setProductId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [cost, setCost] = useState('')
  const [reason, setReason] = useState('')
  const [rows, setRows] = useState(null)   // null = ยังไม่ได้ดูพรีวิว
  const [busy, setBusy] = useState(false)

  const product = products.find(p => p.id === productId)
  const currentCost = product?.cost?.cost_price

  // ใบที่ยกเลิกแล้วก็ถูกเขียนทุนทับเหมือนกัน แต่ไม่นับในยอดรวม
  // เพราะรายงาน Margin ทุกตัวตัดใบยกเลิกออกอยู่แล้ว ถ้านับตรงนี้ตัวเลขจะไม่ตรงกับที่เห็นในรายงาน
  const totals = useMemo(() => {
    if (!rows?.length) return null
    const live = rows.filter(r => r.order_status !== 'Cancelled')
    const sum = (k) => live.reduce((s, r) => s + Number(r[k] || 0), 0)
    const sales = sum('sales'), oldC = sum('old_cost'), newC = sum('new_cost')
    return {
      sales, oldC, newC, diff: newC - oldC,
      oldM: marginOf(sales, oldC), newM: marginOf(sales, newC),
      cancelled: rows.length - live.length,
    }
  }, [rows])

  const doPreview = async () => {
    const c = num(cost)
    if (!productId) { toast(t('กรุณาเลือกสินค้า'), 'error'); return }
    if (!from || !to) { toast(t('กรุณาเลือกช่วงวันที่'), 'error'); return }
    if (from > to) { toast(t('วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด'), 'error'); return }
    if (c === null || c < 0) { toast(t('กรุณากรอกต้นทุนใหม่'), 'error'); return }
    setBusy(true)
    try { setRows(await previewCostBackfill(productId, from, to, c)) }
    catch (e) { toast(t('ดูผลกระทบไม่สำเร็จ') + ': ' + e.message, 'error') }
    finally { setBusy(false) }
  }

  const doApply = async () => {
    if (!rows?.length) return
    if (!reason.trim()) { toast(t('กรุณากรอกเหตุผลที่ปรับย้อนหลัง'), 'error'); return }
    const msg = `${t('ยืนยันปรับต้นทุนย้อนหลัง')} ${product?.code || ''}\n\n` +
      `${t('กระทบ')} ${rows.length} ${t('ออเดอร์')}` +
      (totals.cancelled ? ` (${t('ยกเลิกแล้ว')} ${totals.cancelled} ${t('ใบ ไม่นับในยอดรวม')})` : '') + '\n' +
      `${t('ต้นทุนรวมเปลี่ยน')} ${fmtCurrency(totals.oldC)} → ${fmtCurrency(totals.newC)}\n` +
      `${t('Margin ของช่วงนี้')} ${pct(totals.oldM)} → ${pct(totals.newM)}\n\n` +
      `${t('ตัวเลขกำไรของเดือนที่ปิดไปแล้วจะเปลี่ยนตาม ย้อนกลับเองไม่ได้ ต้องปรับกลับด้วยทุนเดิมอีกครั้ง')}`
    if (!(await confirm(msg))) return
    setBusy(true)
    try {
      const n = await applyCostBackfill(productId, from, to, num(cost), reason.trim())
      toast(`${t('ปรับต้นทุนย้อนหลังแล้ว')} ${n} ${t('บรรทัด')}`, 'success')
      onDone?.()
      onClose()
    } catch (e) {
      toast(t('ปรับไม่สำเร็จ') + ': ' + e.message, 'error')
    } finally { setBusy(false) }
  }

  // แก้ตัวกรองเมื่อไร พรีวิวเดิมใช้ไม่ได้แล้ว ต้องกดดูใหม่ กันกดยืนยันจากตัวเลขเก่า
  const resetPreview = () => setRows(null)

  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 860 }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">{t('ปรับต้นทุนย้อนหลัง')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 2 }}>
              {t('ใช้เมื่อต้นทุนจริงเพิ่งรู้ทีหลัง — จะไปแก้ออเดอร์ที่เปิดไปแล้วในช่วงวันที่ที่เลือก')}
            </div>
          </div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          <div className="card" style={{ padding: 11, marginBottom: 12, background: '#fffaf0', border: '1px solid #f0c36d', fontSize: 12, lineHeight: 1.7 }}>
            <b style={{ color: '#c05621' }}>{t('อ่านก่อนใช้')}</b>
            <div>• {t('ปกติออเดอร์จะแช่ต้นทุน ณ วันที่เปิดไว้ ตัวนี้คือการตั้งใจไปแก้ของเก่า')}</div>
            <div>• {t('ตัวเลขกำไรและ Margin ของเดือนที่ปิดไปแล้วจะเปลี่ยนตาม')}</div>
            <div>• {t('ถ้าแค่อยากให้ทุนใหม่มีผลกับออเดอร์ในอนาคต ให้ใช้ "ตั้งต้นทุนล่วงหน้า" แทน ไม่ต้องใช้ตัวนี้')}</div>
          </div>

          <div className="form-row" style={{ marginBottom: 10 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t('สินค้า')} *</label>
              <SearchableSelect
                options={products} value={productId}
                onChange={v => { setProductId(v); resetPreview() }}
                getOptionLabel={p => `${p.code} - ${p.name}`}
                placeholder={t('-- พิมพ์ชื่อหรือรหัสสินค้าเพื่อค้นหา --')}
              />
              {productId && (
                <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                  {t('ทุนที่ตั้งอยู่ตอนนี้')}: {currentCost != null ? fmtCurrency(currentCost) : t('ยังไม่ได้กรอก')}
                </div>
              )}
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t('ต้นทุน/ชิ้น ที่ถูกต้อง')} *</label>
              <input className="form-control" type="number" min="0" step="0.01" value={cost}
                onChange={e => { setCost(e.target.value); resetPreview() }} />
              <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                {t('ออเดอร์ Grade B จะคิดตามสัดส่วนเดิมของใบนั้น เช่น 70% ของทุนใหม่')}
              </div>
            </div>
          </div>

          <div className="form-row" style={{ marginBottom: 12 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t('ออเดอร์ตั้งแต่วันที่')} *</label>
              <input className="form-control" type="date" value={from} onChange={e => { setFrom(e.target.value); resetPreview() }} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t('ถึงวันที่')} *</label>
              <input className="form-control" type="date" value={to} onChange={e => { setTo(e.target.value); resetPreview() }} />
            </div>
          </div>

          <button className="btn btn-outline btn-sm" onClick={doPreview} disabled={busy}>
            {busy && rows === null ? t('กำลังตรวจ...') : t('ดูผลกระทบก่อน')}
          </button>

          {rows !== null && (
            rows.length ? (
              <>
                <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10, margin: '14px 0 10px' }}>
                  <div className="kpi-card" style={{ padding: '10px 14px' }}>
                    <div className="kpi-label">{t('ออเดอร์ที่กระทบ')}</div>
                    <div className="kpi-value" style={{ fontSize: 19 }}>{rows.length}</div>
                    {totals.cancelled > 0 && (
                      <div className="kpi-sub">{t('ยกเลิกแล้ว')} {totals.cancelled} {t('ใบ (ไม่นับในยอดรวม)')}</div>
                    )}
                  </div>
                  <div className="kpi-card red" style={{ padding: '10px 14px' }}>
                    <div className="kpi-label">{t('ต้นทุนรวมเปลี่ยน')}</div>
                    <div className="kpi-value" style={{ fontSize: 16, whiteSpace: 'nowrap' }}>
                      {totals.diff >= 0 ? '+' : ''}{fmtCurrency(totals.diff)}
                    </div>
                    <div className="kpi-sub">{fmtCurrency(totals.oldC)} → {fmtCurrency(totals.newC)}</div>
                  </div>
                  <div className="kpi-card green" style={{ padding: '10px 14px' }}>
                    <div className="kpi-label">{t('Margin ของช่วงนี้')}</div>
                    <div className="kpi-value" style={{ fontSize: 16, whiteSpace: 'nowrap' }}>{pct(totals.oldM)} → {pct(totals.newM)}</div>
                  </div>
                </div>

                <div className="card" style={{ maxHeight: 240, overflow: 'auto', marginBottom: 12 }}>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>{t('เลขออเดอร์')}</th><th>{t('วันที่')}</th><th>{t('คิดกี่ %')}</th>
                          <th className="col-right">{t('ยอดขาย')}</th>
                          <th className="col-right">{t('ทุนเดิม')}</th>
                          <th className="col-right">{t('ทุนใหม่')}</th>
                          <th className="col-right">Margin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(r => {
                          const oldM = marginOf(Number(r.sales), Number(r.old_cost))
                          const newM = marginOf(Number(r.sales), Number(r.new_cost))
                          return (
                            <tr key={r.order_id}>
                              <td style={{ fontWeight: 600, color: 'var(--navy)' }}>
                                {r.order_no}
                                {r.order_status === 'Cancelled' && <span className="badge badge-gray" style={{ marginLeft: 6, fontSize: 10 }}>{t('ยกเลิกแล้ว')}</span>}
                              </td>
                              <td style={{ fontSize: 12 }}>{fmtDate(r.order_date)}</td>
                              <td>{Number(r.cost_factor)}%</td>
                              <td className="col-right">{fmtCurrency(r.sales)}</td>
                              <td className="col-right" style={{ color: 'var(--text-light)' }}>{fmtCurrency(r.old_cost)}</td>
                              <td className="col-right" style={{ fontWeight: 600 }}>{fmtCurrency(r.new_cost)}</td>
                              <td className="col-right" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{pct(oldM)} → <b>{pct(newM)}</b></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{t('เหตุผลที่ปรับย้อนหลัง')} *</label>
                  <input className="form-control" value={reason} onChange={e => setReason(e.target.value)}
                    placeholder={t('เช่น ใบแจ้งหนี้ซัพพลายเออร์เข้าช้า ต้นทุนจริงต่างจากที่ประมาณไว้')} />
                  <div style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4 }}>
                    {t('บันทึกลงประวัติพร้อมชื่อคุณและเวลา ตรวจย้อนได้ว่าใครแก้ เมื่อไร เพราะอะไร')}
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-state" style={{ marginTop: 14 }}>
                <div>{t('ไม่มีออเดอร์ของสินค้านี้ในช่วงวันที่ที่เลือก')}</div>
                <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 4 }}>
                  {t('ลองขยายช่วงวันที่ หรือตรวจว่าเลือกสินค้าถูกตัวไหม')}
                </div>
              </div>
            )
          )}
        </div>

        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose}>{t('ยกเลิก')}</button>
          <button className="btn btn-primary" onClick={doApply} disabled={busy || !rows?.length}>
            {busy && rows?.length ? t('กำลังปรับ...') : t('ยืนยันปรับย้อนหลัง')}
          </button>
        </div>
      </div>
    </div>
  )
}
