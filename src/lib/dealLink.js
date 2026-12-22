// จับคู่ดีลกับใบเสนอราคาที่เป็นงานเดียวกันแต่ยังไม่ได้ผูกกัน (quotations.deal_id ว่าง)
// เกิดตอนนำเข้าจากไฟล์ทั้งสองหน้า ระบบสร้างแยกกันโดยไม่รู้ว่าเป็นคู่กัน ปุ่ม "สร้างดีล"/"ออกใบเสนอราคา" จึงไม่หาย
//
// ถือว่าเป็นคู่กันเมื่อ บริษัท + หัวข้อ + มูลค่า ตรงกันทั้งหมด และสร้างไม่เกิน LINK_WINDOW_DAYS วันที่ผ่านมา
// (จำกัดวันไว้ กันลูกค้าเก่าที่สั่งของเดิมซ้ำไปผูกกับใบเก่าหลายเดือนก่อน)
export const LINK_WINDOW_DAYS = 30

const norm = (s) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ')
const keyOf = (d) => `${d.company_id}|${norm(d.name ?? d.subject)}|${(Number(d.value) || 0).toFixed(2)}`
const byOldest = (a, b) => String(a.created_at).localeCompare(String(b.created_at))

export const linkSince = (now = Date.now()) => new Date(now - LINK_WINDOW_DAYS * 86400000).toISOString()

const inWindow = (d, since) => !!d.company_id && Date.parse(d.created_at) >= Date.parse(since)
export const openQuotations = (quotations, since = linkSince()) =>
  quotations.filter(q => !q.deal_id && !['Rejected', 'Expired'].includes(q.status) && inWindow(q, since))
export const openDeals = (deals, usedDealIds, since = linkSince()) =>
  deals.filter(d => !usedDealIds.has(d.id) && d.stage !== 'Closed Lost' && inWindow(d, since))

// คืนคู่ [เอกสารใหม่, เอกสารเดิม] แบบหนึ่งต่อหนึ่ง — ใบที่เหมือนกันทุกอย่างหลายใบ จับตามลำดับที่สร้าง
export function pairDocs(created, candidates) {
  const group = (list) => {
    const m = new Map()
    list.forEach(d => { const k = keyOf(d); if (!m.has(k)) m.set(k, []); m.get(k).push(d) })
    return m
  }
  const pool = group(candidates)
  const pairs = []
  group(created).forEach((docs, k) => {
    // ตัวเลือกมากกว่าที่ต้องใช้ เอาใบล่าสุดก่อน แล้วค่อยเรียงเก่าไปใหม่ให้ตรงลำดับในไฟล์
    const picks = (pool.get(k) || []).slice().sort(byOldest).slice(-docs.length)
    picks.forEach((p, i) => pairs.push([docs[i], p]))
  })
  return pairs
}

export const findMatch = (doc, candidates) => candidates.filter(c => keyOf(c) === keyOf(doc)).sort(byOldest)[0] || null
