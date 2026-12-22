import { supabase } from '../supabaseClient'
import { TEMPLATE_SETTING_KEY, LEGACY_COMPANY_KEYS, documentLogoPath } from './documentTemplate'
import { normalizeLeadSource, LEAD_SOURCE_UNKNOWN, LEAD_SOURCE_INVALID, leadSourceBucket, leadStatusBucket } from './leadOptions'
import { toLocalDateStr, composeShippingAddress } from './format'
import { BACKCOVER_SETTING_KEY, mergeBackCover, parseBackCover } from './catalogBackCover'
import { linkSince, openDeals, openQuotations, pairDocs } from './dealLink'

// ===== CONSTANTS (ค่าคงที่ระบบที่ไม่ให้ผู้ใช้แก้เอง) =====
// รายการ dropdown อื่นๆ (สถานะ, stage, ประเภท ฯลฯ) ย้ายไปเป็น picklists ที่แก้ไขได้ในแอปแล้ว — ดู PicklistsContext
export const CONSTANTS = {
  ROLES: ['admin', 'sale', 'finance'],
}

// สถานะของคำขอตรวจยอด (payment_requests.status) — workflow คงที่ ไม่ใช่ picklist ที่แก้เองได้
export const PAYMENT_STATUS = {
  DRAFT: 'Draft',
  PENDING: 'Pending Finance Review',
  NEED_INFO: 'Need More Info',
  MISMATCH: 'Payment Mismatch',
  REJECTED: 'Rejected',
  APPROVED: 'Approved to Create Order',
  ORDER_CREATED: 'Order Created',
  CANCELLED: 'Cancelled', // ออเดอร์ที่ผูกอยู่ถูกยกเลิกไปก่อนจะดำเนินการต่อ (ดู cancelOrder ใน api.js)
}
export const PAYMENT_STATUS_LIST = Object.values(PAYMENT_STATUS)

// สถานะของคำขอเอกสารบัญชี (accounting_document_requests.document_status) — workflow คงที่ ไม่ใช่ picklist ที่แก้เองได้
export const ACCOUNTING_DOC_STATUS = {
  DRAFT: 'ฉบับร่าง',
  WAITING_SALES_INFO: 'รอข้อมูลจากเซลล์',
  PENDING_REVIEW: 'รอบัญชีตรวจสอบ',
  PENDING_ISSUE: 'รอออกเอกสาร',
  PENDING_UPLOAD: 'รออัปโหลดเอกสาร',
  READY: 'เอกสารพร้อมดาวน์โหลด',
  SENT_TO_CUSTOMER: 'ส่งให้ลูกค้าแล้ว',
  PENDING_ORIGINAL: 'รอส่งตัวจริง',
  ORIGINAL_SENT: 'ส่งตัวจริงแล้ว',
  COMPLETED: 'เสร็จสิ้น',
  // ลูกค้าเคยขอเอกสารและบัญชีทำเสร็จไปแล้ว แต่ขอไม่ครบ กลับมาขอเพิ่มทีหลัง — แยกจาก PENDING_REVIEW เพื่อให้บัญชีเห็นชัดว่าเป็นการขอเพิ่มจากใบที่เสร็จแล้ว ไม่ใช่คำขอที่ยังไม่เคยเสร็จ (ดู requestAdditionalAccountingDoc ด้านล่าง)
  ADDITIONAL_REQUEST: 'ขอเอกสารเพิ่ม',
  CANCELLED: 'ยกเลิก',
}
export const ACCOUNTING_DOC_STATUS_LIST = Object.values(ACCOUNTING_DOC_STATUS)
// สถานะที่ยังไม่จบงาน ใช้คำนวณ "งานเกินกำหนด" ในสรุปหน้าเอกสารบัญชี
const ACCOUNTING_DOC_OPEN_STATUSES = [ACCOUNTING_DOC_STATUS.WAITING_SALES_INFO, ACCOUNTING_DOC_STATUS.PENDING_REVIEW, ACCOUNTING_DOC_STATUS.PENDING_ISSUE, ACCOUNTING_DOC_STATUS.PENDING_UPLOAD, ACCOUNTING_DOC_STATUS.ADDITIONAL_REQUEST]

// วิธีการชำระของคำขอตรวจยอด (payment_requests.payment_method) — ตัวเลือกคงที่ ไม่ใช่ picklist ที่แก้เองได้
export const PAYMENT_METHOD_OTHER = 'อื่นๆ โปรดระบุ'
export const PAYMENT_METHOD_COD = 'เก็บเงินปลายทาง'
export const PAYMENT_METHOD_TRANSFER = 'โอนเงิน'
export const PAYMENT_METHOD_OPTIONS = ['โอนเงิน', 'เงินสด', 'เช็ค', 'บัตรเครดิต', 'เครดิตเทอม', PAYMENT_METHOD_COD, PAYMENT_METHOD_OTHER]

export const DOC_TYPES = ['ใบแจ้งหนี้', 'ใบกำกับภาษี + ใบเสร็จรับเงิน', 'ใบเสร็จรับเงิน', 'เอกสารอื่นๆ']
export const DOC_DELIVERY_METHODS = ['ส่งสำเนาทางอีเมล', 'ส่งตัวจริง', 'ส่งทั้งอีเมลและตัวจริง']
export const DOC_PRIORITIES = ['ปกติ', 'ด่วน', 'ด่วนมาก / ลูกค้ารอใช้เอกสาร']
export const DOC_FILE_TYPES = { INVOICE: 'invoice', TAX_INVOICE: 'tax_invoice', RECEIPT: 'receipt', TAX_INVOICE_RECEIPT: 'tax_invoice_receipt', OTHER: 'other' }
export const DOC_FILE_TYPE_LABEL = { invoice: 'ใบแจ้งหนี้', tax_invoice: 'ใบกำกับภาษี', receipt: 'ใบเสร็จรับเงิน', tax_invoice_receipt: 'ใบกำกับภาษี/ใบเสร็จ', other: 'อื่นๆ' }
export const DOC_SENT_CHANNELS = ['email', 'line', 'whatsapp', 'manual', 'other']
export const DOC_SENT_CHANNEL_LABEL = { email: 'อีเมล', line: 'Line', whatsapp: 'WhatsApp', manual: 'ส่งเอง/รับเอง', other: 'อื่นๆ' }

// สถานะออเดอร์ — Active/Cancelled เท่านั้น (แก้ไขไม่ได้หลังบันทึก บังคับด้วย trigger ฝั่ง DB)
export const ORDER_STATUS = { ACTIVE: 'Active', CANCELLED: 'Cancelled' }

function handle(res) {
  if (res.error) throw res.error
  return res.data
}

// escape ตัวอักษรที่ทำให้ query string ของ supabase (.or/.ilike) พังได้
function safeLike(q) {
  return (q || '').replace(/[%,()]/g, '').trim()
}

// หา id บริษัทที่ชื่อตรงกับคำค้น — ใช้ประกอบเงื่อนไข OR ตอนค้นหาในตารางที่ไม่มีชื่อบริษัทเป็นคอลัมน์ตรงๆ (เช่น ใบเสนอราคา) เพื่อให้ค้นหาจากชื่อบริษัทได้ด้วย
async function companyIdsMatching(sq) {
  if (!sq) return []
  const { data, error } = await supabase.from('companies').select('id').ilike('name', `%${sq}%`)
  if (error) throw error
  return data.map(c => c.id)
}

// แปลงวันที่จาก <input type="date"> (สตริงตามเวลาเครื่อง) เป็นขอบเขต ISO ที่ครอบทั้งวันนั้นตามเวลาเครื่อง
// ใช้กรองคอลัมน์ timestamptz (มีเวลาด้วย) ให้ตรงกับ "วันที่" ตามเวลาเครื่องจริงๆ ไม่ใช่ตามเที่ยงคืน UTC (ต่างจาก column แบบ date เฉยๆ ที่เทียบสตริงตรงๆได้)
function dateRangeToIso(dateFrom, dateTo) {
  return {
    fromIso: dateFrom ? new Date(dateFrom + 'T00:00:00').toISOString() : null,
    toIso: dateTo ? new Date(dateTo + 'T23:59:59.999').toISOString() : null,
  }
}

// ===== BULK LOAD (ใช้กับ Dashboard, ค้นหาส่วนกลาง, และหน้ารายละเอียดบริษัท) =====
export async function getAllData() {
  const [companies, contacts, deals, activities, tasks, quotations] = await Promise.all([
    supabase.from('companies').select('*').order('created_at', { ascending: false }).then(handle),
    supabase.from('contacts').select('*').order('created_at', { ascending: false }).then(handle),
    supabase.from('deals').select('*').order('created_at', { ascending: false }).then(handle),
    supabase.from('activities').select('*').order('activity_date', { ascending: false }).then(handle),
    supabase.from('tasks').select('*').order('due_date', { ascending: true }).then(handle),
    supabase.from('quotations').select('*, product:products(id,code,name,image_path)').order('created_at', { ascending: false }).then(handle),
  ])
  return { companies, contacts, deals, activities, tasks, quotations }
}

// ===== PAGINATION (ใช้กับหน้ารายการแบบแยกหน้า ไม่โหลดทั้งหมดทีเดียว) =====
export const PAGE_SIZE = 20

function range(page) {
  const from = page * PAGE_SIZE
  return [from, from + PAGE_SIZE - 1]
}

export async function fetchCompaniesPage({ page = 0, q = '', status = '', industry = '', customerType = '' } = {}) {
  let query = supabase.from('companies').select('*', { count: 'exact' }).order('created_at', { ascending: false })
  const sq = safeLike(q)
  if (sq) query = query.or(`name.ilike.%${sq}%,phone.ilike.%${sq}%,email.ilike.%${sq}%`)
  if (status) query = query.eq('status', status)
  if (industry) query = query.eq('industry', industry)
  if (customerType) query = query.eq('customer_type', customerType)
  const { data, error, count } = await query.range(...range(page))
  if (error) throw error
  return { rows: data, count, pageSize: PAGE_SIZE }
}

export async function fetchActivitiesPage({ page = 0, type = '' } = {}) {
  let query = supabase.from('activities').select('*, company:companies(id,name,created_by)', { count: 'exact' }).order('activity_date', { ascending: false })
  if (type) query = query.eq('type', type)
  const { data, error, count } = await query.range(...range(page))
  if (error) throw error
  return { rows: data, count, pageSize: PAGE_SIZE }
}

export async function fetchTaskCounts() {
  const today = new Date().toISOString().slice(0, 10)
  const [pending, overdue, done] = await Promise.all([
    supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'รอดำเนินการ'),
    supabase.from('tasks').select('id', { count: 'exact', head: true }).neq('status', 'เสร็จสิ้น').lt('due_date', today),
    supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'เสร็จสิ้น'),
  ])
  return { pending: pending.count || 0, overdue: overdue.count || 0, done: done.count || 0 }
}

export async function fetchTasksPage({ page = 0, status = '', priority = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  // lead: งานที่ผูกกับลีดโดยตรง (ยังไม่แปลงเป็นลูกค้า) — โชว์ชื่อ/เบอร์ลีดแทนบริษัท กันเซลล์ไม่รู้ว่าต้องติดตามใคร
  let query = supabase.from('tasks').select('*, company:companies(id,name), lead:leads(id,full_name,phone)', { count: 'exact' }).order('due_date', { ascending: true })
  // ค่าเริ่มต้น ("ทุกสถานะ") ไม่โชว์งานที่จบไปแล้ว (เสร็จสิ้น/ยกเลิก) — หน้านี้ไว้ให้เซลล์ดูงานที่ต้องทำ ไม่ใช่ประวัติ อยากดูงานที่จบแล้วก็เลือกสถานะนั้นตรงๆ ในฟิลเตอร์ได้
  if (status) query = query.eq('status', status)
  else query = query.neq('status', 'เสร็จสิ้น').neq('status', 'ยกเลิก')
  if (priority) query = query.eq('priority', priority)
  const sq = safeLike(q)
  if (sq) query = query.ilike('subject', `%${sq}%`)
  if (dateFrom) query = query.gte('due_date', dateFrom)
  if (dateTo) query = query.lte('due_date', dateTo)
  const { data, error, count } = await query.range(...range(page))
  if (error) throw error
  return { rows: data, count, pageSize: PAGE_SIZE }
}

// creditType: '' = ทั้งหมด, 'credit' = เฉพาะที่มี credit_term (ลูกค้าเครดิต), 'normal' = ที่ credit_term ว่าง (ลูกค้าธรรมดา/เงินสด)
export async function fetchQuotationsTotal({ status = '', q = '', dateFrom = '', dateTo = '', creditType = '' } = {}) {
  let query = supabase.from('quotations').select('value')
  if (status) query = query.eq('status', status)
  // credit_term ของใบเสนอราคาที่ไม่ใช่เครดิตถูกเก็บเป็น '' (ไม่ใช่ null) มาตั้งแต่ต้น (ดู QuotationModal) — เช็คทั้งสองแบบกันฟิลเตอร์พลาด
  if (creditType === 'credit') query = query.not('credit_term', 'is', null).neq('credit_term', '')
  else if (creditType === 'normal') query = query.or('credit_term.is.null,credit_term.eq.')
  const sq = safeLike(q)
  if (sq) {
    // ค้นหาจากชื่อบริษัทได้ด้วย (ไม่ใช่แค่หัวข้อ/เลขที่) — หา company_id ที่ชื่อตรงกันมาประกอบ OR
    const matchIds = await companyIdsMatching(sq)
    const parts = [`subject.ilike.%${sq}%`, `quot_no.ilike.%${sq}%`]
    if (matchIds.length) parts.push(`company_id.in.(${matchIds.join(',')})`)
    query = query.or(parts.join(','))
  }
  if (dateFrom) query = query.gte('quot_date', dateFrom)
  if (dateTo) query = query.lte('quot_date', dateTo)
  const { data, error } = await query
  if (error) throw error
  return data.reduce((s, x) => s + (Number(x.value) || 0), 0)
}

// all = true ข้ามการแบ่งหน้า ใช้ตอนส่งออกไฟล์ ซึ่งต้องได้ทุกแถวที่ตรงตัวกรอง ไม่ใช่แค่ 20 แถวของหน้าที่เปิดอยู่
export async function fetchQuotationsPage({ page = 0, status = '', q = '', dateFrom = '', dateTo = '', creditType = '', all = false } = {}) {
  let query = supabase.from('quotations').select('*, company:companies(id,name,address,tax_id,phone,created_by,credit_term), product:products(id,code,name,image_path)', { count: 'exact' }).order('created_at', { ascending: false })
  if (status) query = query.eq('status', status)
  // credit_term ของใบเสนอราคาที่ไม่ใช่เครดิตถูกเก็บเป็น '' (ไม่ใช่ null) มาตั้งแต่ต้น (ดู QuotationModal) — เช็คทั้งสองแบบกันฟิลเตอร์พลาด
  if (creditType === 'credit') query = query.not('credit_term', 'is', null).neq('credit_term', '')
  else if (creditType === 'normal') query = query.or('credit_term.is.null,credit_term.eq.')
  const sq = safeLike(q)
  if (sq) {
    const matchIds = await companyIdsMatching(sq)
    const parts = [`subject.ilike.%${sq}%`, `quot_no.ilike.%${sq}%`]
    if (matchIds.length) parts.push(`company_id.in.(${matchIds.join(',')})`)
    query = query.or(parts.join(','))
  }
  if (dateFrom) query = query.gte('quot_date', dateFrom)
  if (dateTo) query = query.lte('quot_date', dateTo)
  const { data, error, count } = all ? await query : await query.range(...range(page))
  if (error) throw error
  return { rows: data, count, pageSize: PAGE_SIZE }
}

// สรุปจำนวน+มูลค่าใบเสนอราคาแยกตามสถานะ (ไม่กรองด้วย status เอง เพราะต้องการเห็นทุกสถานะพร้อมกัน)
// คืนค่าเป็น { [status]: { count, total } }
export async function fetchQuotationsSummary({ q = '', dateFrom = '', dateTo = '', creditType = '' } = {}) {
  let query = supabase.from('quotations').select('status, value')
  // credit_term ของใบเสนอราคาที่ไม่ใช่เครดิตถูกเก็บเป็น '' (ไม่ใช่ null) มาตั้งแต่ต้น (ดู QuotationModal) — เช็คทั้งสองแบบกันฟิลเตอร์พลาด
  if (creditType === 'credit') query = query.not('credit_term', 'is', null).neq('credit_term', '')
  else if (creditType === 'normal') query = query.or('credit_term.is.null,credit_term.eq.')
  const sq = safeLike(q)
  if (sq) {
    const matchIds = await companyIdsMatching(sq)
    const parts = [`subject.ilike.%${sq}%`, `quot_no.ilike.%${sq}%`]
    if (matchIds.length) parts.push(`company_id.in.(${matchIds.join(',')})`)
    query = query.or(parts.join(','))
  }
  if (dateFrom) query = query.gte('quot_date', dateFrom)
  if (dateTo) query = query.lte('quot_date', dateTo)
  const { data, error } = await query
  if (error) throw error
  const byStatus = {}
  data.forEach(r => {
    const s = (byStatus[r.status] ||= { count: 0, total: 0 })
    s.count++
    s.total += Number(r.value) || 0
  })
  return byStatus
}

// ===== COMPANIES =====
export const addCompany = (d) => supabase.from('companies').insert(d).select().single().then(handle)
export const updateCompany = (id, d) => supabase.from('companies').update(d).eq('id', id).select().single().then(handle)
export const deleteCompany = (id) => supabase.from('companies').delete().eq('id', id).then(handle)
export const bulkImportCompanies = (rows) => supabase.from('companies').insert(rows).select().then(handle)
// ใช้ตรวจชื่อบริษัทซ้ำตอนนำเข้าไฟล์ Excel — คืน Map ของชื่อ (normalize) -> id
export async function listCompanyNamesMap() {
  const rows = await supabase.from('companies').select('id, name').then(handle)
  const map = new Map()
  rows.forEach(r => map.set((r.name || '').trim().toLowerCase(), r.id))
  return map
}

// ===== PICKLISTS (dropdown ที่แก้ไข/เพิ่ม/ลบตัวเลือกได้เองในแอป — แบบเดียวกับ dropdown list ใน Google Sheets) =====
export async function getAllPicklists() {
  const rows = await supabase.from('picklists').select('*')
    .order('sort_order', { ascending: true }).order('value', { ascending: true }).then(handle)
  const grouped = {}
  rows.forEach(r => { (grouped[r.list_key] ||= []).push(r) })
  return grouped
}
export const addPicklistValue = (listKey, value) =>
  supabase.from('picklists').insert({ list_key: listKey, value }).select().single().then(handle)
export const deletePicklistValue = (id) => supabase.from('picklists').delete().eq('id', id).then(handle)

// ===== CONTACTS =====
export const addContact = (d) => supabase.from('contacts').insert(d).select().single().then(handle)
export const updateContact = (id, d) => supabase.from('contacts').update(d).eq('id', id).select().single().then(handle)
export const deleteContact = (id) => supabase.from('contacts').delete().eq('id', id).then(handle)
// ===== ACTIVITIES =====
export const addActivity = (d) => supabase.from('activities').insert(d).select().single().then(handle)
export const deleteActivity = (id) => supabase.from('activities').delete().eq('id', id).then(handle)

// ===== DEALS =====
export const addDeal = (d) => supabase.from('deals').insert(d).select().single().then(handle)
export const updateDeal = (id, d) => supabase.from('deals').update(d).eq('id', id).select().single().then(handle)
export const deleteDeal = (id) => supabase.from('deals').delete().eq('id', id).then(handle)
export const updateDealStage = (id, stage) => updateDeal(id, { stage })

// ===== DEAL ITEMS (รายการสินค้าในดีล) =====
// unit_price ที่กรอกในฟอร์มถือว่ารวม VAT แล้ว — มูลค่ารวมของดีลคำนวณจากรายการเหล่านี้เสมอ ไม่ให้กรอกเอง
export const VAT_RATE = 0.07

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100

// items: [{ quantity, unit_price }] -> { subtotalIncVat, discountAmount, grandTotal, exVat, vatAmount } (ทุกค่ารวม VAT อยู่แล้วในราคาต่อหน่วย)
// discount: { type: 'เปอร์เซ็นต์' | 'จำนวนเงิน', value } ส่วนลดท้ายบิล (ไม่บังคับ) — exVat/vatAmount คำนวณจาก grandTotal (หลังหักส่วนลด) เพื่อให้ตรงยอดที่ลูกค้าต้องจ่ายจริง
export function computeDealTotals(items, discount = null) {
  const subtotalIncVat = round2((items || []).reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0))
  const dv = Number(discount?.value) || 0
  // ต้องเลือกประเภทส่วนลดด้วย (ไม่ใช่แค่มี value ค้างอยู่) ไม่งั้นจะเข้าใจผิดว่าเป็นส่วนลดแบบจำนวนเงินเสมอ
  let discountAmount = (dv > 0 && discount?.type) ? (discount.type === 'เปอร์เซ็นต์' ? round2(subtotalIncVat * dv / 100) : round2(dv)) : 0
  discountAmount = Math.min(discountAmount, subtotalIncVat)
  const grandTotal = round2(subtotalIncVat - discountAmount)
  const exVat = round2(grandTotal / (1 + VAT_RATE))
  const vatAmount = round2(grandTotal - exVat)
  return { subtotalIncVat, discountAmount, grandTotal, exVat, vatAmount }
}

export const listDealItems = (dealId) =>
  supabase.from('deal_items').select('*, product:products(id,code,name)').eq('deal_id', dealId)
    .order('sort_order', { ascending: true }).then(handle)

// สร้างดีล + รายการสินค้าในทีเดียว — มูลค่ารวม (value) คำนวณจาก items ให้อัตโนมัติ
export async function addDealWithItems(dealFields, items) {
  const totals = computeDealTotals(items, { type: dealFields.discount_type, value: dealFields.discount_value })
  const safe = await stripMissingColumns('deals', dealFields, ['created_by_name'])
  const deal = await addDeal({ ...safe, value: totals.grandTotal })
  if (items?.length) {
    const rows = items.map((it, i) => ({
      deal_id: deal.id, product_id: it.product_id || null, description: it.description, quantity: it.quantity, unit_price: it.unit_price, sort_order: i
    }))
    // รายการสินค้าพังหลังสร้างหัวดีลไปแล้ว = เหลือดีลเปล่าค้างในระบบ ที่ผูกกลับไปใบเสนอราคาไม่ทัน
    // ลบทิ้งให้จบในตัว คนกดจะได้เห็นแค่ error แล้วกดใหม่ ไม่ต้องตามเก็บดีลซ้ำทีหลัง
    try {
      await supabase.from('deal_items').insert(rows).then(handle)
    } catch (e) {
      await deleteDeal(deal.id).catch(() => {})
      throw e
    }
  }
  return deal
}

// แก้ไขดีล — ลบรายการเดิมทั้งหมดแล้วใส่ชุดใหม่ทั้งหมด (ง่ายกว่า diff รายแถว และจำนวนรายการต่อดีลน้อยอยู่แล้ว)
export async function updateDealWithItems(id, dealFields, items) {
  const totals = computeDealTotals(items, { type: dealFields.discount_type, value: dealFields.discount_value })
  const safe = await stripMissingColumns('deals', dealFields, ['created_by_name'])
  const deal = await updateDeal(id, { ...safe, value: totals.grandTotal })
  await supabase.from('deal_items').delete().eq('deal_id', id).then(handle)
  if (items?.length) {
    const rows = items.map((it, i) => ({
      deal_id: id, product_id: it.product_id || null, description: it.description, quantity: it.quantity, unit_price: it.unit_price, sort_order: i
    }))
    await supabase.from('deal_items').insert(rows).then(handle)
  }
  return deal
}

// ===== PRODUCTS (รายการสินค้า สำหรับเลือกในรายการของดีล) =====
export const listProducts = () => supabase.from('products').select('*').order('code', { ascending: true }).then(handle)
export const addProduct = (d) => supabase.from('products').insert(d).select().single().then(handle)
export const updateProduct = (id, d) => supabase.from('products').update(d).eq('id', id).select().single().then(handle)
export const deleteProduct = (id) => supabase.from('products').delete().eq('id', id).then(handle)
export const bulkImportProducts = (rows) => supabase.from('products').insert(rows).select().then(handle)

// ===== รูปสินค้า (Supabase Storage bucket "product-images" — public ต่างจาก "attachments") =====
export const PRODUCT_IMAGES_BUCKET = 'product-images'

// bucket เป็น public เลยได้ URL ตรงๆ ไม่ต้องขอ signed URL แบบ attachments
export function getProductImageUrl(imagePath) {
  if (!imagePath) return null
  return supabase.storage.from(PRODUCT_IMAGES_BUCKET).getPublicUrl(imagePath).data.publicUrl
}

export async function uploadProductImage(productId, file) {
  if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('ไฟล์ใหญ่เกิน 20MB')
  // Supabase Storage ปฏิเสธ key ที่มีอักขระไทย/เว้นวรรค ("Invalid key") ต้องใช้แค่ ASCII สำหรับ path จริง
  const safeName = file.name.replace(/[^\w.-]/g, '_')
  const path = `${productId}/${Date.now()}_${safeName}`
  const { error: upErr } = await supabase.storage.from(PRODUCT_IMAGES_BUCKET).upload(path, file)
  if (upErr) throw upErr
  return updateProduct(productId, { image_path: path })
}

export async function deleteProductImage(productId, imagePath) {
  if (imagePath) await supabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([imagePath])
  return updateProduct(productId, { image_path: null })
}

// ===== TASKS =====
export const addTask = (d) => supabase.from('tasks').insert(d).select().single().then(handle)
export const updateTask = (id, d) => supabase.from('tasks').update(d).eq('id', id).select().single().then(handle)
export const deleteTask = (id) => supabase.from('tasks').delete().eq('id', id).then(handle)
export const completeTask = (id) => updateTask(id, { status: 'เสร็จสิ้น' })

// สร้าง/อัปเดตงานติดตามให้ตรงกับ follow_up_date ของดีลเสมอ — มีงานที่ยังไม่เสร็จ/ยกเลิกผูกกับดีลนี้อยู่แล้วก็แค่อัปเดตวันที่ใหม่ ไม่สร้างซ้ำ
// กันงานหลุดเวลาเซลล์เลื่อนวันนัด follow up ในดีล ไม่ต้องไปกรอกซ้ำที่หน้า "งานติดตาม" เอง
export async function syncDealFollowUpTask(deal, followUpDate, ownerName, createdBy) {
  const openTasks = await supabase.from('tasks').select('id').eq('deal_id', deal.id)
    .neq('status', 'เสร็จสิ้น').neq('status', 'ยกเลิก')
    .order('created_at', { ascending: false }).then(handle)
  if (openTasks.length) return updateTask(openTasks[0].id, { due_date: followUpDate })
  return addTask({ company_id: deal.company_id || null, deal_id: deal.id, subject: `ติดตามดีล: ${deal.name}`, due_date: followUpDate, owner: ownerName, created_by: createdBy })
}

// ===== QUOTATIONS =====
async function genQuotNo() {
  const { data, error } = await supabase.rpc('gen_quot_no')
  if (error) throw error
  return data
}
export const updateQuotation = (id, d) => supabase.from('quotations').update(d).eq('id', id).select().single().then(handle)
// ผูกใบเสนอราคากับดีล — เฉพาะใบที่ยังไม่ถูกผูก กันทับของที่คนอื่นเพิ่งผูกไปก่อนหน้า
export async function linkQuotationToDeal(quotationId, dealId) {
  const rows = await supabase.from('quotations').update({ deal_id: dealId }).eq('id', quotationId).is('deal_id', null).select('id').then(handle)
  if (!rows.length) throw new Error('ใบเสนอราคานี้ถูกผูกกับดีลอื่นไปแล้ว')
}

const inChunks = async (ids, fn, size = 50) => {
  const uniq = [...new Set(ids.filter(Boolean))]
  const out = []
  for (let i = 0; i < uniq.length; i += size) out.push(...await fn(uniq.slice(i, i + size)))
  return out
}

// หลังนำเข้าเป็นชุด: หาคู่ที่มีอยู่แล้วของอีกฝั่งแล้วผูกให้ (เงื่อนไขจับคู่อยู่ใน dealLink.js)
// ผูกไม่สำเร็จไม่ถือว่านำเข้าพัง เพราะเอกสารสร้างไปแล้ว — คืน linkError ให้หน้าจอเตือนแทน
async function linkImported(kind, docs) {
  let linked = 0
  try {
    if (!docs.length) return { linked }
    const since = linkSince()
    const load = (table) => inChunks(docs.map(d => d.company_id), ids =>
      supabase.from(table).select('*').in('company_id', ids).gte('created_at', since).order('created_at', { ascending: false }).then(handle))
    let candidates
    if (kind === 'deal') candidates = openQuotations(await load('quotations'), since)
    else {
      const deals = await load('deals')
      const used = await inChunks(deals.map(d => d.id), ids => supabase.from('quotations').select('deal_id').in('deal_id', ids).then(handle))
      candidates = openDeals(deals, new Set(used.map(q => q.deal_id)), since)
    }
    for (const [doc, other] of pairDocs(docs, candidates)) {
      await (kind === 'deal' ? linkQuotationToDeal(other.id, doc.id) : linkQuotationToDeal(doc.id, other.id))
      linked++
    }
    return { linked }
  } catch (e) {
    return { linked, linkError: e.message }
  }
}

export const updateQuotationStatus = (id, status) => updateQuotation(id, { status })
export const updateQuotationPaymentStatus = (id, payment_status) => updateQuotation(id, { payment_status })
export const deleteQuotation = (id) => supabase.from('quotations').delete().eq('id', id).then(handle)

// ใบเสนอราคาที่ยังไม่ชำระและมีวันครบกำหนดชำระแล้ว — ใช้ทำสรุปเตือนตามเก็บเงินในหน้าใบเสนอราคา (ดู payment_due_date/payment_status)
// select ทุกคอลัมน์ (ไม่ใช่แค่ที่โชว์ในสรุป) เพราะแถวนี้ถูกส่งตรงให้ onEdit เปิด QuotationModal ได้ — ถ้า select บางคอลัมน์ ฟิลด์ที่ขาดจะโดนรีเซ็ตเป็นค่า default ตอนบันทึกทับ
export async function fetchPendingPayments() {
  const { data, error } = await supabase.from('quotations')
    .select('*, company:companies(id,name)')
    .eq('payment_status', 'ยังไม่ชำระ')
    .not('payment_due_date', 'is', null)
    .order('payment_due_date', { ascending: true })
  if (error) throw error
  return data
}

// ===== QUOTATION ITEMS (รายการสินค้าในใบเสนอราคา — ใบเสนอราคาหนึ่งมีได้หลายรายการ เหมือนดีล) =====
// ใช้ computeDealTotals ตัวเดียวกันกับดีล เพราะสูตรคิด VAT เหมือนกัน (unit_price รวม VAT แล้ว)
export const listQuotationItems = (quotationId) =>
  supabase.from('quotation_items').select('*, product:products(id,code,name,image_path)').eq('quotation_id', quotationId)
    .order('sort_order', { ascending: true }).then(handle)

// สร้างใบเสนอราคา + รายการสินค้าในทีเดียว — value คำนวณจาก items ให้อัตโนมัติ
export async function addQuotationWithItems(fields, items) {
  const totals = computeDealTotals(items, { type: fields.discount_type, value: fields.discount_value })
  const quot_no = await genQuotNo()
  // credit_term ว่างเก็บเป็น null เสมอ (ไม่ใช่ '') กันฟิลเตอร์ประเภทลูกค้าใน fetchQuotationsPage/Total พลาด
  const safe = await stripMissingColumns('quotations', fields, ['customer_contact'])
  const quot = await supabase.from('quotations').insert({ ...safe, credit_term: safe.credit_term || null, quot_no, value: totals.grandTotal }).select().single().then(handle)
  if (items?.length) {
    const rows = items.map((it, i) => ({
      quotation_id: quot.id, product_id: it.product_id || null, description: it.description, quantity: it.quantity, unit_price: it.unit_price, sort_order: i
    }))
    // เหมือนดีล — รายการพังแล้วต้องไม่ทิ้งใบเสนอราคาเปล่าไว้ (เลข QT ที่กินไปแล้วยอมให้ข้าม ดีกว่ามีใบเปล่าค้าง)
    try {
      await supabase.from('quotation_items').insert(rows).then(handle)
    } catch (e) {
      await deleteQuotation(quot.id).catch(() => {})
      throw e
    }
  }
  return quot
}

// นำเข้าใบเสนอราคาเป็นชุดจากไฟล์ — สร้างทีละใบเพราะเลข QT ต้องขอจาก gen_quot_no ฝั่ง DB ทีละครั้ง
// ไม่ใช้ transaction เดียวทั้งก้อน เพราะถ้าใบที่ 50 พังแล้ว rollback ทั้งหมด คนกรอกจะไม่รู้ว่าพังที่ใบไหน
// คืนทั้งใบที่สำเร็จและใบที่พังพร้อมเหตุผล ให้หน้าจอบอกได้ว่าเข้าไปแล้วกี่ใบ เหลือกี่ใบที่ต้องแก้
// ดึงรายการสินค้าของเอกสารหลายใบในครั้งเดียว แล้วแปะกลับเข้าแต่ละใบ
// ใช้ตอนส่งออกแบบที่นำเข้ากลับได้ ซึ่งต้องมีรายการสินค้าครบ ไม่ใช่แค่ยอดรวม
// ยิงทีละ 200 ใบ กัน URL ยาวเกินจนโดนปฏิเสธเวลาเลือกช่วงวันที่กว้างๆ
async function attachItems(docs, table, fkColumn) {
  const ids = docs.map(d => d.id).filter(Boolean)
  const byDoc = new Map(ids.map(id => [id, []]))
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    const rows = await supabase.from(table)
      .select('*, product:products(id,code,name)')
      .in(fkColumn, chunk)
      .order('sort_order', { ascending: true })
      .then(handle)
    rows.forEach(r => { byDoc.get(r[fkColumn])?.push(r) })
  }
  return docs.map(d => ({ ...d, items: byDoc.get(d.id) || [] }))
}

export const attachDealItems = (deals) => attachItems(deals, 'deal_items', 'deal_id')
export const attachQuotationItems = (quotations) => attachItems(quotations, 'quotation_items', 'quotation_id')

// นำเข้าดีลเป็นชุดจากไฟล์ — ใช้โครงเดียวกับ bulkImportQuotations
// สร้างทีละใบและคืนผลรายใบ เพราะถ้า rollback ทั้งก้อนคนกรอกจะไม่รู้ว่าพังที่ใบไหน
export async function bulkImportDeals(groups, { proposerName = '', defaultStage = 'Lead' } = {}) {
  const created = []
  const docs = []
  const failed = []
  for (const g of groups) {
    try {
      const deal = await addDealWithItems({
        company_id: g.company_id,
        name: g.subject,
        stage: g.stage || defaultStage,
        source: g.source || null,
        close_date: g.close_date || null,
        follow_up_date: g.follow_up_date || null,
        owner: g.customer_contact || null,          // ผู้รับผิดชอบฝั่งลูกค้า เก็บในช่อง owner ตามของเดิม
        created_by_name: proposerName || null,      // เซลล์ผู้เปิดดีล = ผู้เสนอราคา
        note: g.note || null,
        discount_type: g.discount_type || null,
        discount_value: Number(g.discount_value) || 0,
      }, g.items)
      docs.push(deal)
      created.push({ ref: g.ref, quot_no: deal.name, subject: g.subject })
    } catch (e) {
      failed.push({ ref: g.ref, subject: g.subject, message: e.message })
    }
  }
  return { created, failed, ...await linkImported('deal', docs) }
}

// นำเข้าออเดอร์เป็นชุด — 1 แถว = 1 ออเดอร์ เปิดจากใบเสนอราคาที่ระบุ
// รายการสินค้า บริษัท และส่วนลด ดึงจากใบเสนอราคาให้เอง ไม่ให้กรอกเอง
// เพื่อให้ออเดอร์ตรงกับใบเสนอราคาเสมอ และกันพลาดจากการพิมพ์ซ้ำ
export async function bulkImportOrders(rows, { currentUser, companiesById = new Map() } = {}) {
  const created = []
  const failed = []
  for (const r of rows) {
    const quot = r.quotation
    try {
      const items = await listQuotationItems(quot.id)
      if (!items.length) throw new Error('ใบเสนอราคานี้ไม่มีรายการสินค้า')
      const company = companiesById.get(quot.company_id) || null
      const orderType = r.order_type === 'Grade B' ? 'Grade B' : 'ปกติ'
      const orderNo = await genOrderNo(orderType)
      const ship = {
        line1: r.shipping_line1 || '', subdistrict: r.shipping_subdistrict || '',
        district: r.shipping_district || '', province: r.shipping_province || '',
        postcode: r.shipping_postcode || '',
      }
      const order = await addOrderWithItems({
        order_no: orderNo, order_type: orderType,
        quotation_id: quot.id, quot_no: quot.quot_no,
        company_id: quot.company_id || null,
        customer_name: company?.name || null,
        customer_contact: r.customer_contact || quot.customer_contact || null,
        company_tax_id: company?.tax_id || null, company_address: company?.address || null,
        company_phone: company?.phone || null, company_email: company?.email || null,
        shipping_address: composeShippingAddress(ship),
        shipping_line1: ship.line1 || null,
        shipping_subdistrict: ship.subdistrict || null,
        shipping_district: ship.district || null,
        shipping_province: ship.province || null,
        shipping_postcode: ship.postcode || null,
        shipping_contact_name: r.shipping_contact_name || null,
        shipping_contact_phone: r.shipping_contact_phone || null,
        remark: r.remark || null,
        sales_id: currentUser?.id, sales_name: currentUser?.name,
        discount_type: quot.discount_type || null,
        discount_value: quot.discount_value || 0,
      }, items.map(it => ({
        product_id: it.product_id, description: it.description || it.product?.name || '',
        quantity: it.quantity, unit_price: it.unit_price,
      })))
      created.push({ ref: quot.quot_no, quot_no: order.order_no, subject: quot.subject })
    } catch (e) {
      failed.push({ ref: quot?.quot_no || `แถว ${r.row}`, subject: quot?.subject || '', message: e.message })
    }
  }
  return { created, failed }
}

export async function bulkImportQuotations(groups, { proposerName = '', salePhone = '', note = '' } = {}) {
  const created = []
  const docs = []
  const failed = []
  for (const g of groups) {
    try {
      const quot = await addQuotationWithItems({
        company_id: g.company_id,
        subject: g.subject,
        status: 'Draft',                               // เข้ามาเป็นฉบับร่างเสมอ ให้คนตรวจก่อนส่งลูกค้า
        quot_date: g.quot_date || new Date().toISOString().split('T')[0],
        expire_date: g.expire_date || null,
        credit_term: g.credit_term || null,
        customer_contact: g.customer_contact || null,
        discount_type: g.discount_type || null,
        discount_value: Number(g.discount_value) || 0,
        note: g.note || note || null,
        sale_phone: salePhone || null,
        proposer_name: proposerName || null,           // คนกดนำเข้าคือผู้เสนอราคา เหมือนตอนสร้างจากฟอร์ม
        payment_status: 'ยังไม่ชำระ',
      }, g.items)
      docs.push(quot)
      created.push({ ref: g.ref, quot_no: quot.quot_no, subject: g.subject })
    } catch (e) {
      failed.push({ ref: g.ref, subject: g.subject, message: e.message })
    }
  }
  return { created, failed, ...await linkImported('quotation', docs) }
}

// แก้ไขใบเสนอราคา — ลบรายการเดิมทั้งหมดแล้วใส่ชุดใหม่ทั้งหมด (แบบเดียวกับดีล)
export async function updateQuotationWithItems(id, fields, items) {
  const totals = computeDealTotals(items, { type: fields.discount_type, value: fields.discount_value })
  const safe = await stripMissingColumns('quotations', fields, ['customer_contact'])
  const quot = await updateQuotation(id, { ...safe, credit_term: safe.credit_term || null, value: totals.grandTotal })
  await supabase.from('quotation_items').delete().eq('quotation_id', id).then(handle)
  if (items?.length) {
    const rows = items.map((it, i) => ({
      quotation_id: id, product_id: it.product_id || null, description: it.description, quantity: it.quantity, unit_price: it.unit_price, sort_order: i
    }))
    await supabase.from('quotation_items').insert(rows).then(handle)
  }
  return quot
}

// ไฟล์ใบเสนอราคาที่ลูกค้าเซ็นแล้วส่งกลับมา — เก็บใน bucket "attachments" เดียวกับเอกสารแนบอื่น
// ใช้ quotations.file_url เป็น path ในไฟล์แนบ (คอลัมน์เดิมที่มีอยู่แล้วแต่ไม่เคยใช้งาน) + signed_file_name เก็บชื่อไฟล์เดิมไว้แสดงผล
export async function uploadSignedQuotation(quotationId, file) {
  if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('ไฟล์ใหญ่เกิน 20MB')
  // Supabase Storage ปฏิเสธ key ที่มีอักขระไทย/เว้นวรรค ("Invalid key") ต้องใช้แค่ ASCII สำหรับ path จริง — ชื่อไฟล์เดิม (รวมภาษาไทย) เก็บแยกไว้ที่ signed_file_name ด้านล่าง
  const safeName = file.name.replace(/[^\w.-]/g, '_')
  const path = `signed-quotations/${quotationId}/${Date.now()}_${safeName}`
  const { error: upErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file)
  if (upErr) throw upErr
  return supabase.from('quotations').update({ file_url: path, signed_file_name: file.name })
    .eq('id', quotationId).select().single().then(handle)
}

export async function deleteSignedQuotation(quotationId, filePath) {
  await supabase.storage.from(ATTACHMENTS_BUCKET).remove([filePath])
  return supabase.from('quotations').update({ file_url: null, signed_file_name: null })
    .eq('id', quotationId).select().single().then(handle)
}

// ===== ATTACHMENTS (Supabase Storage bucket "attachments") =====
export const ATTACHMENTS_BUCKET = 'attachments'
export const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024 // 20MB

export async function listAttachments(companyId) {
  return supabase.from('attachments').select('*').eq('company_id', companyId)
    .order('created_at', { ascending: false }).then(handle)
}

export async function uploadAttachment(companyId, file, uploadedBy) {
  if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('ไฟล์ใหญ่เกิน 20MB')
  // Supabase Storage ปฏิเสธ key ที่มีอักขระไทย/เว้นวรรค ("Invalid key") ต้องใช้แค่ ASCII สำหรับ path จริง
  // ชื่อไฟล์เดิม (รวมภาษาไทย) เก็บแยกไว้ที่คอลัมน์ file_name เพื่อโชว์ในหน้าเว็บ ไม่กระทบ
  const safeName = file.name.replace(/[^\w.-]/g, '_')
  const path = `${companyId}/${Date.now()}_${safeName}`
  const { error: upErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file)
  if (upErr) throw upErr
  return supabase.from('attachments').insert({
    company_id: companyId, file_name: file.name, file_path: path,
    file_size: file.size, mime_type: file.type, uploaded_by: uploadedBy
  }).select().single().then(handle)
}

export async function getAttachmentUrl(filePath) {
  const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(filePath, 60)
  if (error) throw error
  return data.signedUrl
}

export async function deleteAttachment(id, filePath) {
  await supabase.storage.from(ATTACHMENTS_BUCKET).remove([filePath])
  return supabase.from('attachments').delete().eq('id', id).then(handle)
}

// ===== PROFILES / ROLES (Admin / Sale) =====
export async function getMyProfile(userId) {
  return supabase.from('profiles').select('*').eq('id', userId).maybeSingle().then(handle)
}

export async function listProfiles() {
  return supabase.from('profiles').select('*').order('created_at', { ascending: true }).then(handle)
}

export const updateProfileRole = (id, role) =>
  supabase.from('profiles').update({ role }).eq('id', id).select().single().then(handle)

// ต้อง login เป็น admin — เรียก Netlify Function ที่ถือ service role key ไว้ฝั่ง server เท่านั้น
export async function adminCreateUser({ email, password, full_name }, accessToken) {
  const res = await fetch('/.netlify/functions/create-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ email, password, full_name })
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'สร้างผู้ใช้งานไม่สำเร็จ')
  return json
}

// แก้ไข/รีเซ็ตรหัสผ่าน/ลบผู้ใช้งาน — Admin เท่านั้น เรียก Netlify Function เดียวกัน (manage-user) ที่ถือ service role key ไว้ฝั่ง server เท่านั้น
// หมายเหตุ: Supabase Auth เก็บรหัสผ่านแบบ hash เสมอ ไม่มีทางดูรหัสผ่านเดิมได้ — "รีเซ็ตรหัสผ่าน" คือตั้งรหัสใหม่แทนของเดิม
async function callManageUser(action, payload, accessToken) {
  const res = await fetch('/.netlify/functions/manage-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ action, ...payload })
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'ทำรายการไม่สำเร็จ')
  return json
}
export const adminUpdateUserProfile = (userId, { full_name, email }, accessToken) =>
  callManageUser('update', { userId, full_name, email }, accessToken)
export const adminResetUserPassword = (userId, password, accessToken) =>
  callManageUser('reset-password', { userId, password }, accessToken)
export const adminDeleteUser = (userId, accessToken) =>
  callManageUser('delete', { userId }, accessToken)

// ===== DASHBOARD (คำนวณฝั่ง client จาก getAllData) =====
// stages: รายชื่อ deal stage ปัจจุบัน (จาก picklists) — ใช้แค่จัดกลุ่มตาราง Pipeline ให้ตรงกับ stage ที่มีจริงตอนนี้
// filters: { dateFrom, dateTo, creditType } — creditType: '' ทั้งหมด | 'normal' เงินสด | 'credit' เครดิต (อิง companies.credit_term)
// กรองทุกส่วนของแดชบอร์ดตาม filters เดียวกัน ก่อนคำนวณสรุปทั้งหมด (ไม่ใช่แค่ Pipeline เหมือนเดิม)
export function computeDashboard(data, stages = [], filters = {}) {
  const { dateFrom, dateTo, creditType } = filters
  const companyById = new Map(data.companies.map(c => [c.id, c]))
  const matchesCredit = (companyId) => {
    if (!creditType) return true
    const hasCredit = !!companyById.get(companyId)?.credit_term
    return creditType === 'credit' ? hasCredit : !hasCredit
  }
  const inRange = (ds) => {
    if (!ds) return true
    const d = toLocalDateStr(ds)
    if (dateFrom && d < dateFrom) return false
    if (dateTo && d > dateTo) return false
    return true
  }

  const companies = data.companies.filter(c => matchesCredit(c.id) && inRange(c.created_at))
  const deals = data.deals.filter(d => matchesCredit(d.company_id) && inRange(d.created_at))
  const tasks = data.tasks.filter(t => matchesCredit(t.company_id) && inRange(t.due_date || t.created_at))
  const activities = data.activities.filter(a => matchesCredit(a.company_id) && inRange(a.activity_date || a.created_at))
  const quotations = data.quotations.filter(q => matchesCredit(q.company_id) && inRange(q.quot_date))

  const today = new Date(); today.setHours(0, 0, 0, 0)

  const activeCompanies = companies.filter(c => c.status === 'Active').length
  const openDeals = deals.filter(d => d.stage !== 'Closed Won' && d.stage !== 'Closed Lost')
  const openValue = openDeals.reduce((s, d) => s + (Number(d.value) || 0), 0)
  const wonDeals = deals.filter(d => d.stage === 'Closed Won')
  const wonValue = wonDeals.reduce((s, d) => s + (Number(d.value) || 0), 0)
  const pendingTasks = tasks.filter(t => t.status === 'รอดำเนินการ').length
  const overdueTasks = tasks.filter(t => {
    if (t.status === 'เสร็จสิ้น' || !t.due_date) return false
    return new Date(t.due_date) < today
  }).length

  const stageData = {}
  stages.forEach(s => { stageData[s] = { count: 0, value: 0 } })
  deals.forEach(d => {
    if (stageData[d.stage]) {
      stageData[d.stage].count++
      stageData[d.stage].value += Number(d.value) || 0
    }
  })

  const recentActivities = [...activities]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 10)
    .map(a => ({ ...a, companyName: companies.find(c => c.id === a.company_id)?.name || '' }))

  const nextDate = new Date(); nextDate.setDate(nextDate.getDate() + 14)
  const upcomingTasks = tasks
    .filter(t => t.status !== 'เสร็จสิ้น' && t.due_date && new Date(t.due_date) <= nextDate)
    .sort((a, b) => new Date(a.due_date) - new Date(b.due_date))
    .slice(0, 8)
    .map(t => ({ ...t, companyName: companies.find(c => c.id === t.company_id)?.name || '' }))

  const topDeals = [...openDeals]
    .sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0))
    .slice(0, 5)
    .map(d => ({ ...d, companyName: companies.find(c => c.id === d.company_id)?.name || '' }))

  // ใบเสนอราคาเครดิตที่ยังไม่ชำระและมีวันครบกำหนดแล้ว — เตือนเซลล์กันลืมตามเก็บเงิน (ดูสรุปเดียวกันแบบเต็มในหน้าใบเสนอราคา)
  const pendingPaymentsAll = quotations
    .filter(q => q.payment_status && q.payment_status !== 'ชำระแล้ว' && q.payment_due_date)
    .sort((a, b) => new Date(a.payment_due_date) - new Date(b.payment_due_date))
    .map(q => ({ ...q, companyName: companies.find(c => c.id === q.company_id)?.name || '' }))
  const overduePayments = pendingPaymentsAll.filter(q => new Date(q.payment_due_date) < today).length

  return {
    summary: {
      activeCompanies, totalCompanies: companies.length,
      openDeals: openDeals.length, openValue,
      wonDeals: wonDeals.length, wonValue,
      pendingTasks, overdueTasks,
      totalQuotations: quotations.length,
      pendingPayments: pendingPaymentsAll.length, overduePayments
    },
    stageData, recentActivities, upcomingTasks, topDeals, pendingPayments: pendingPaymentsAll.slice(0, 8),
    // รายการที่กรองตาม filters แล้ว (ทั้งชุด ไม่ตัด) ให้ป็อปอัปรายละเอียดของแต่ละการ์ดใช้ต่อ
    companies, deals, tasks, activities, quotations
  }
}

// ===== SEARCH (คำนวณฝั่ง client) =====
export function searchAll(data, query) {
  if (!query || query.trim().length < 2) return []
  const q = query.toLowerCase().trim()
  const result = []
  data.companies.filter(c =>
    (c.name || '').toLowerCase().includes(q) ||
    (c.phone || '').includes(q) ||
    (c.email || '').toLowerCase().includes(q)
  ).forEach(c => result.push({ type: 'company', id: c.id, label: c.name, sub: c.industry }))

  data.contacts.filter(c =>
    (c.full_name || '').toLowerCase().includes(q) ||
    (c.phone || '').includes(q) ||
    (c.email || '').toLowerCase().includes(q)
  ).forEach(c => {
    const co = data.companies.find(x => x.id === c.company_id)
    result.push({ type: 'contact', id: c.company_id, label: c.full_name, sub: co?.name || '' })
  })

  data.deals.filter(d => (d.name || '').toLowerCase().includes(q))
    .forEach(d => {
      const co = data.companies.find(x => x.id === d.company_id)
      result.push({ type: 'deal', id: d.id, companyId: d.company_id, label: d.name, sub: co?.name || '' })
    })

  return result.slice(0, 15)
}

// ===== LEADS (ลีดจากฟอร์มสาธารณะ) =====
export async function fetchLeadsPage({ page = 0, status = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('leads').select('*, company:companies(id,name)', { count: 'exact' }).order('created_at', { ascending: false })
  if (status) query = query.eq('status', status)
  const sq = safeLike(q)
  if (sq) query = query.or(`subject.ilike.%${sq}%,full_name.ilike.%${sq}%,phone.ilike.%${sq}%,email.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  const { data, error, count } = await query.range(...range(page))
  if (error) throw error
  return { rows: data, count, pageSize: PAGE_SIZE }
}

// ดึงลีดทั้งหมดที่ตรงกับตัวกรองปัจจุบัน (ไม่จำกัดหน้า) — ใช้สำหรับ export เป็น Excel เท่านั้น
export async function fetchAllLeads({ status = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('leads').select('*').order('created_at', { ascending: false })
  if (status) query = query.eq('status', status)
  const sq = safeLike(q)
  if (sq) query = query.or(`subject.ilike.%${sq}%,full_name.ilike.%${sq}%,phone.ilike.%${sq}%,email.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  return query.then(handle)
}

// ดึงประวัติการติดต่อ (activities ที่ผูกกับ lead_id) ของลีดที่ระบุทั้งหมด — ใช้คู่กับ fetchAllLeads ตอน export เป็น Excel
export async function fetchLeadActivities(leadIds = []) {
  if (!leadIds.length) return []
  return supabase.from('activities').select('*').in('lead_id', leadIds).order('activity_date', { ascending: false }).then(handle)
}

// สรุปจำนวนลีดแยกตามช่องทางที่มา (source) ตามตัวกรองปัจจุบัน — ใช้ดูว่าเดือนนี้ลีดมาจากช่องทางไหนเท่าไหร่
export async function fetchLeadsSourceSummary({ status = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('leads').select('source')
  if (status) query = query.eq('status', status)
  const sq = safeLike(q)
  if (sq) query = query.or(`subject.ilike.%${sq}%,full_name.ilike.%${sq}%,phone.ilike.%${sq}%,email.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  const { data, error } = await query
  if (error) throw error
  // ยุบค่าที่เขียนต่างกันแต่ความหมายเดียวกันให้เป็นการ์ดเดียว (LINE / Line / LINE? → Line)
  // ค่าที่จับคู่ไม่ได้กองไว้ใบเดียวชื่อ "ช่องทางไม่ถูกต้อง" เพื่อให้เห็นว่ามีข้อมูลต้องแก้ ไม่ใช่ปล่อยแตกเป็นใบละ 1
  const bySource = {}
  data.forEach(r => {
    const key = leadSourceBucket(r.source)
    bySource[key] = (bySource[key] || 0) + 1
  })
  return bySource
}

// สรุปจำนวนลีดแยกตามสถานะ ตามช่วงวันที่/คำค้นหาที่ตั้งไว้ (ไม่ขึ้นกับตัวกรองสถานะเอง เพื่อให้เห็นทุกสถานะพร้อมกันเสมอ)
export async function fetchLeadsStatusSummary({ q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('leads').select('status')
  const sq = safeLike(q)
  if (sq) query = query.or(`subject.ilike.%${sq}%,full_name.ilike.%${sq}%,phone.ilike.%${sq}%,email.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  const { data, error } = await query
  if (error) throw error
  const byStatus = {}
  data.forEach(r => {
    const key = leadStatusBucket(r.status)
    byStatus[key] = (byStatus[key] || 0) + 1
  })
  return byStatus
}

export const addLead = (d) => supabase.from('leads').insert(d).select().single().then(handle)
export const updateLead = (id, d) => supabase.from('leads').update(d).eq('id', id).select().single().then(handle)
export const deleteLead = (id) => supabase.from('leads').delete().eq('id', id).then(handle)
// นำเข้าผู้ติดต่อจากไฟล์ Excel — insert ตรงผ่าน client ได้เลย (ต่างจากฟอร์มสาธารณะที่ต้องผ่าน Netlify Function) เพราะผู้ใช้ในหน้านี้ login แล้ว ตรงกับ RLS policy "leads insert"
export const bulkImportLeads = (rows) => supabase.from('leads').insert(rows).select().then(handle)

// ฟอร์มลีดสาธารณะไม่ต้อง login — ส่งผ่าน Netlify Function ที่ใช้ Service Role Key เขียนแทน ไม่เรียก supabase client ตรงๆ
export async function submitPublicLead({ subject, full_name, phone, email, interested_product, message, source, position, business_type, appliance_interest, purchase_reason }) {
  const res = await fetch('/.netlify/functions/submit-lead', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject, full_name, phone, email, interested_product, message, source, position, business_type, appliance_interest, purchase_reason })
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'ส่งข้อมูลไม่สำเร็จ')
  return json
}

// ===== AUDIT LOG (บันทึกประวัติ write action สำคัญ เช่น payment request submit/approve) =====
export async function writeAuditLog({ entity_type, entity_id, action, actor_name, detail = '' }) {
  // best-effort — ถ้าเขียน log พลาดไม่ควรทำให้ action หลักล้มเหลว
  const { data: s } = await supabase.auth.getUser()
  await supabase.from('audit_logs').insert({ entity_type, entity_id, action, actor_id: s?.user?.id || null, actor_name, detail }).then(() => {}, () => {})
}
export const fetchAuditLogs = (entityId) =>
  supabase.from('audit_logs').select('*').eq('entity_id', entityId).order('created_at', { ascending: false }).then(handle)

// ===== PAYMENT REQUESTS (คำขอตรวจยอดโอน) =====
// เลขคำขอ / เลขอ้างอิงอนุมัติ สร้างจาก sequence ฝั่ง DB (rpc) กัน race condition เหมือน gen_quot_no
async function genPrNo() {
  const { data, error } = await supabase.rpc('gen_pr_no')
  if (error) throw error
  return data
}
async function genApprovalRefNo() {
  const { data, error } = await supabase.rpc('gen_approval_ref_no')
  if (error) throw error
  return data
}

export async function fetchPaymentRequests({ status = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('payment_requests').select('*, company:companies(id,name), order:orders(id,order_no)').order('created_at', { ascending: false })
  if (status) query = query.eq('status', status)
  const sq = safeLike(q)
  if (sq) query = query.or(`customer_name.ilike.%${sq}%,pr_no.ilike.%${sq}%,po_reference.ilike.%${sq}%,order_no.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  const { data, error } = await query
  if (error) throw error
  return data
}

export const fetchPaymentRequestById = (id) =>
  supabase.from('payment_requests').select('*, company:companies(id,name)').eq('id', id).single().then(handle)

// คำขอตรวจยอดทั้งหมดของออเดอร์หนึ่งใบ (ปกติมีแค่ 1 ใบที่ยังไม่ถูกปฏิเสธ แต่เก็บประวัติที่เคยถูกปฏิเสธไว้ด้วย)
export const fetchPaymentRequestsByOrder = (orderId) =>
  supabase.from('payment_requests').select('*').eq('order_id', orderId)
    .order('created_at', { ascending: false }).then(handle)

export const listPaymentItems = (paymentRequestId) =>
  supabase.from('payment_items').select('*').eq('payment_request_id', paymentRequestId).order('sort_order', { ascending: true }).then(handle)

// ยอดรวมของคำขอ = ผลรวม (จำนวน×ราคาต่อหน่วย − ส่วนลด) โดยราคาต่อหน่วยรวม VAT แล้ว (สูตรเดียวกับดีล/ใบเสนอราคา)
function paymentTotal(items) {
  return round2((items || []).reduce((s, it) => s + ((Number(it.quantity) || 0) * (Number(it.unit_price) || 0) - (Number(it.discount) || 0)), 0))
}

function paymentItemRows(paymentRequestId, items) {
  return items.map((it, i) => ({
    payment_request_id: paymentRequestId,
    product_id: it.product_id || null,
    sku: it.sku || '',
    product_name: it.product_name || '',
    quantity: Number(it.quantity) || 0,
    unit_price: Number(it.unit_price) || 0,
    discount: Number(it.discount) || 0,
    line_total: (Number(it.quantity) || 0) * (Number(it.unit_price) || 0) - (Number(it.discount) || 0),
    remark: it.remark || '',
    sort_order: i,
  }))
}

// สร้างคำขอ + รายการสินค้า — created_by ถูกเซ็ตโดย trigger ฝั่ง DB (set_created_by)
export async function addPaymentRequestWithItems(fields, items) {
  const { _actorName, ...rest } = fields   // _actorName ใช้แค่เขียน audit log ไม่ใช่คอลัมน์จริง ต้องตัดออกก่อน insert
  const pr_no = await genPrNo()
  const pr = await supabase.from('payment_requests').insert({ ...rest, pr_no, total_amount: paymentTotal(items) }).select().single().then(handle)
  if (items?.length) await supabase.from('payment_items').insert(paymentItemRows(pr.id, items)).then(handle)
  await writeAuditLog({ entity_type: 'payment_request', entity_id: pr.id, action: 'create', actor_name: _actorName, detail: `สร้างคำขอ ${pr_no}` })
  return pr
}

// แก้ไข — ลบรายการเดิมทั้งหมดแล้วใส่ชุดใหม่ (แบบเดียวกับดีล/ใบเสนอราคา)
export async function updatePaymentRequestWithItems(id, fields, items) {
  const { _actorName, ...rest } = fields
  const pr = await supabase.from('payment_requests').update({ ...rest, total_amount: paymentTotal(items) }).eq('id', id).select().single().then(handle)
  await supabase.from('payment_items').delete().eq('payment_request_id', id).then(handle)
  if (items?.length) await supabase.from('payment_items').insert(paymentItemRows(id, items)).then(handle)
  return pr
}

export const updatePaymentRequest = (id, d) =>
  supabase.from('payment_requests').update(d).eq('id', id).select().single().then(handle)

export const deletePaymentRequest = (id) =>
  supabase.from('payment_requests').delete().eq('id', id).then(handle)

// Sale กด Submit ให้บัญชีตรวจ — validation หลักเช็คที่ฝั่ง frontend ก่อนเรียก
export async function submitPaymentRequest(id, actorName) {
  const pr = await updatePaymentRequest(id, { status: PAYMENT_STATUS.PENDING })
  await writeAuditLog({ entity_type: 'payment_request', entity_id: id, action: 'submit', actor_name: actorName, detail: 'ส่งให้บัญชีตรวจ' })
  return pr
}

// ===== Finance actions =====
// reviewerName = ชื่อผู้อนุมัติ (บัญชีระบุเอง เป็นลายเซ็นว่าท่านไหนอนุมัติ), financeRefNo = เลขอ้างอิงที่บัญชีกรอกไว้แมทช์ภายหลัง (ไม่บังคับ)
export async function approvePaymentRequest(id, { remark = '', reviewerName, financeRefNo = '' } = {}) {
  const approval_ref_no = await genApprovalRefNo()
  const pr = await updatePaymentRequest(id, {
    status: PAYMENT_STATUS.APPROVED, approval_ref_no,
    finance_reviewer_name: reviewerName, finance_reviewed_at: new Date().toISOString(), finance_remark: remark || null,
    finance_ref_no: financeRefNo || null,
  })
  await writeAuditLog({ entity_type: 'payment_request', entity_id: id, action: 'approve', actor_name: reviewerName, detail: `อนุมัติ ${approval_ref_no}${financeRefNo ? ` (ref ${financeRefNo})` : ''}` })
  return pr
}

async function financeSetStatus(id, status, action, { remark, reviewerName }) {
  const pr = await updatePaymentRequest(id, {
    status, finance_reviewer_name: reviewerName, finance_reviewed_at: new Date().toISOString(), finance_remark: remark,
  })
  await writeAuditLog({ entity_type: 'payment_request', entity_id: id, action, actor_name: reviewerName, detail: remark })
  return pr
}
export const requestMorePaymentInfo = (id, opts) => financeSetStatus(id, PAYMENT_STATUS.NEED_INFO, 'need_info', opts)
export const markPaymentMismatch = (id, opts) => financeSetStatus(id, PAYMENT_STATUS.MISMATCH, 'mismatch', opts)
export const rejectPaymentRequest = (id, opts) => financeSetStatus(id, PAYMENT_STATUS.REJECTED, 'reject', opts)

// Sale เปิดออเดอร์หลังอนุมัติ
export async function markPaymentOrderCreated(id, { orderNo, remark = '', actorName }) {
  const pr = await updatePaymentRequest(id, {
    status: PAYMENT_STATUS.ORDER_CREATED, order_no: orderNo,
    order_created_at: new Date().toISOString(), order_created_by: actorName,
    remark: remark || null,
  })
  await writeAuditLog({ entity_type: 'payment_request', entity_id: id, action: 'order_created', actor_name: actorName, detail: `เปิดออเดอร์ ${orderNo}` })
  return pr
}

// อัปโหลดสลิปการโอน — เก็บใน bucket "attachments" เดียวกับเอกสารแนบอื่น (path แยกโฟลเดอร์ payment-slips)
export async function uploadPaymentSlip(paymentRequestId, file) {
  if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('ไฟล์ใหญ่เกิน 20MB')
  const safeName = file.name.replace(/[^\w.-]/g, '_')
  const path = `payment-slips/${paymentRequestId || 'new'}/${Date.now()}_${safeName}`
  const { error: upErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file)
  if (upErr) throw upErr
  return path
}
export const getPaymentSlipUrl = (filePath) => getAttachmentUrl(filePath)

// ไฟล์ PO ที่ลูกค้าส่งมา — เก็บที่เดียวกับสลิป ใช้สิทธิ์ชุดเดียวกัน
export async function uploadPoFile(paymentRequestId, file) {
  if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('ไฟล์ใหญ่เกิน 20MB')
  const safeName = file.name.replace(/[^\w.-]/g, '_')
  const path = `po-files/${paymentRequestId || 'new'}/${Date.now()}_${safeName}`
  const { error: upErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file)
  if (upErr) throw upErr
  return path
}
export const getPoFileUrl = (filePath) => getAttachmentUrl(filePath)

// โค้ดขึ้น Netlify ก่อนที่จะมีคนรัน schema.sql เสมอ ถ้าส่งคอลัมน์ใหม่ไปทั้งที่ฐานข้อมูลยังไม่มี
// การบันทึกจะพังทั้งใบ ไม่ใช่แค่ฟิลด์ใหม่หาย — เช็คครั้งเดียวต่อคอลัมน์แล้วจำไว้
const _columnExists = new Map()
export async function hasColumn(table, column) {
  const key = `${table}.${column}`
  if (_columnExists.has(key)) return _columnExists.get(key)
  const res = await supabase.from(table).select(column).limit(1)
  const ok = !(res.error && new RegExp(column).test(res.error.message || ''))
  _columnExists.set(key, ok)
  return ok
}
export const hasPoFileColumn = () => hasColumn('payment_requests', 'po_file_url')

// ตัดฟิลด์ที่ฐานข้อมูลยังไม่มีออกก่อนบันทึก — ใช้กับคอลัมน์ที่เพิ่งเพิ่มในรอบเดียวกับโค้ด
export async function stripMissingColumns(table, fields, candidates) {
  const out = { ...fields }
  for (const col of candidates) {
    if (!(col in out)) continue
    if (!(await hasColumn(table, col))) delete out[col]
  }
  return out
}

// แจ้งเตือนฝ่ายบัญชีว่ามีคำขอตรวจยอดใหม่รอตรวจ — เรียก Netlify Function เดียว ยิงพร้อมกันหลายช่องทาง (in-app/Telegram/อีเมล)
// best-effort: ถ้าช่องทางไหนยังไม่ตั้งค่า (Telegram/อีเมล) หรือส่งพลาด จะไม่ทำให้การ submit ล้มเหลว — in-app ใช้ได้เสมอไม่ต้องตั้งค่าเพิ่ม
export async function notifyFinancePaymentSubmitted(prId) {
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    const accessToken = sessionData?.session?.access_token
    if (!accessToken) return { skipped: true }
    const res = await fetch('/.netlify/functions/notify-finance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ paymentRequestId: prId })
    })
    return await res.json().catch(() => ({}))
  } catch {
    return { skipped: true }
  }
}

// ===== NOTIFICATIONS (แจ้งเตือนในระบบ — กระดิ่งมุมบน) =====
export async function fetchMyNotifications(limit = 20) {
  const { data: s } = await supabase.auth.getUser()
  if (!s?.user) return []
  return supabase.from('notifications').select('*').eq('user_id', s.user.id)
    .order('created_at', { ascending: false }).limit(limit).then(handle)
}

export async function fetchUnreadNotificationCount() {
  const { data: s } = await supabase.auth.getUser()
  if (!s?.user) return 0
  const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
    .eq('user_id', s.user.id).is('read_at', null)
  if (error) throw error
  return count || 0
}

export const markNotificationRead = (id) =>
  supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).then(handle)

export async function markAllNotificationsRead() {
  const { data: s } = await supabase.auth.getUser()
  if (!s?.user) return
  await supabase.from('notifications').update({ read_at: new Date().toISOString() })
    .eq('user_id', s.user.id).is('read_at', null).then(handle)
}

// ===== ORDERS (รันเลขออเดอร์จากใบเสนอราคา เพื่อเอาไปเปิดบิลต่อในระบบบัญชีอื่น) =====
// เรียกตอนกดบันทึกออเดอร์เท่านั้น (ไม่ใช่ตอนเปิดฟอร์ม) — เพิ่ม counter จริง เลขนี้ถือว่าถูกใช้แล้วแม้บันทึกไม่สำเร็จ (เหมือนเลขบิลที่ฉีกทิ้งได้ ไม่ใช้ซ้ำ)
// orderType: 'ปกติ' (WT, ค่าเริ่มต้น) หรือ 'Grade B' (GB) — คนละชุดเลขรัน แยกกันคนละ counter
export async function genOrderNo(orderType = 'ปกติ') {
  const { data, error } = await supabase.rpc('gen_order_no', { p_order_type: orderType })
  if (error) throw error
  return data
}

// ดูตัวอย่างเลขออเดอร์ถัดไปแบบอ่านอย่างเดียว ไม่เพิ่ม counter — ใช้โชว์พรีวิวตอนเปิดฟอร์ม/สลับประเภทก่อนกดบันทึกจริง (กันเลขถูกใช้ไปเปล่าๆ)
export async function peekOrderNo(orderType = 'ปกติ') {
  const { data, error } = await supabase.rpc('peek_order_no', { p_order_type: orderType })
  if (error) throw error
  return data
}

// ดึง status ล่าสุดของคำขอตรวจยอด/คำขอเอกสารบัญชีมาแนบกับแต่ละออเดอร์ด้วยเลย (embed ผ่าน FK order_id)
// ให้หน้าออเดอร์โชว์สถานะ/สีปุ่มได้ทันทีโดยไม่ต้องเปิดป็อปอัปเข้าไปดูทีละใบ
export async function fetchOrders({ status = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('orders')
    .select('*, quotation:quotations(id,quot_no), company:companies(id,name), payment_requests(id,status,created_at), accounting_document_requests(id,document_status,revised_at,created_at)')
    .order('created_at', { ascending: false })
  if (status) query = query.eq('status', status)
  const sq = safeLike(q)
  if (sq) query = query.or(`order_no.ilike.%${sq}%,customer_name.ilike.%${sq}%,quot_no.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  const { data, error } = await query
  if (error) throw error
  return data
}

export const listOrderItems = (orderId) =>
  supabase.from('order_items').select('*, product:products(id,code,name)').eq('order_id', orderId)
    .order('sort_order', { ascending: true }).then(handle)

// เลขที่ใบเสนอราคาที่ผูกกับออเดอร์ Active อยู่แล้ว — ใช้กรองออกจากตัวเลือกตอนสร้างออเดอร์ใหม่ (ใบเสนอราคาหนึ่งใบผูก Active order ได้แค่ 1 ใบในเวลาเดียวกัน)
export async function fetchActiveOrderQuotationIds() {
  const { data, error } = await supabase.from('orders').select('quotation_id').eq('status', ORDER_STATUS.ACTIVE)
  if (error) throw error
  return new Set(data.map(o => o.quotation_id).filter(Boolean))
}

// สร้างออเดอร์ + snapshot รายการสินค้า — fields.order_no ต้องรันมาจาก genOrderNo() แล้วตอนเปิดฟอร์ม, sales_id/sales_name มาจากผู้ใช้ที่ล็อกอินอยู่เสมอ (ตั้งจากฝั่งแอป ไม่ให้แก้เอง)
// ถ้าใบเสนอราคานี้ถูกใช้เปิดออเดอร์ Active ไปแล้ว unique index ฝั่ง DB จะ reject การ insert — ดักจับแล้วแปลงเป็นข้อความที่เข้าใจง่าย
export async function addOrderWithItems(fields, items) {
  // สลับทุนที่ถึงกำหนดก่อน แล้ว trigger ถึงจะเก็บสำเนาที่ถูกต้องลงออเดอร์
  // ถ้าไม่ทำตรงนี้ ออเดอร์ใบแรกๆ ของเดือนจะติดทุนเก่าไปจนกว่าจะมีคนเปิดหน้าต้นทุน
  await applyDueCostSchedules()
  const totals = computeDealTotals(items, { type: fields.discount_type, value: fields.discount_value })
  let order
  try {
    const safe = await stripMissingColumns('orders', fields, ['customer_contact'])
    order = await supabase.from('orders').insert({ ...safe, value: totals.grandTotal, status: ORDER_STATUS.ACTIVE }).select().single().then(handle)
  } catch (e) {
    if (e.code === '23505') throw new Error('ใบเสนอราคานี้ถูกใช้เปิดออเดอร์ไปแล้ว กรุณาเลือกใบอื่น หรือรีเฟรชแล้วลองใหม่')
    throw e
  }
  if (items?.length) {
    // is_freebie เพิ่งเพิ่ม — ถ้ายังไม่ได้รัน schema.sql ให้ตัดทิ้งไป ไม่งั้น insert ทั้งก้อนพังและออเดอร์ไม่มีรายการสินค้า
    const freebieOk = await hasColumn('order_items', 'is_freebie')
    const rows = items.map((it, i) => ({
      order_id: order.id, product_id: it.product_id || null, description: it.description,
      quantity: it.quantity, unit_price: it.unit_price, sort_order: i,
      ...(freebieOk ? { is_freebie: !!it.is_freebie } : {}),
    }))
    await supabase.from('order_items').insert(rows).then(handle)
  }
  await writeAuditLog({ entity_type: 'order', entity_id: order.id, action: 'create', actor_name: fields.sales_name, detail: `สร้างออเดอร์ ${order.order_no}` })
  return order
}

// ยกเลิกออเดอร์ — เป็นวิธีเดียวที่แก้ไขออเดอร์ที่บันทึกแล้วได้ (บังคับด้วย trigger guard_orders_immutable ฝั่ง DB)
// ยกเลิกแล้วใบเสนอราคาเดิมจะว่างให้เปิดออเดอร์ใหม่ได้ (unique index คุมแค่สถานะ Active) แต่ต้องรันเลขออเดอร์ใหม่เสมอ ใช้เลขเดิมต่อไม่ได้
export async function cancelOrder(id, reason, actorName) {
  const order = await supabase.from('orders').update({ status: ORDER_STATUS.CANCELLED, cancelled_at: new Date().toISOString(), cancel_reason: reason }).eq('id', id).select().single().then(handle)
  await writeAuditLog({ entity_type: 'order', entity_id: id, action: 'cancel', actor_name: actorName, detail: reason })
  // ออเดอร์ถูกยกเลิก -> ยกเลิกคำขอเอกสารบัญชีที่ยังไม่จบงานของออเดอร์นี้ไปด้วย กันบัญชีเห็นสถานะค้าง (เช่น "รอบัญชีตรวจสอบ") ทั้งที่ออเดอร์ไม่มีแล้ว
  // ทำแบบ best-effort — ถ้าพลาด (เช่น ติด RLS ของคำขอที่ไม่ใช่ของเซลล์คนนี้) ไม่ให้กระทบการยกเลิกออเดอร์ที่สำเร็จไปแล้ว
  try {
    const openDocReqs = await supabase.from('accounting_document_requests').select('id, sales_note')
      .eq('order_id', id).neq('document_status', ACCOUNTING_DOC_STATUS.COMPLETED).neq('document_status', ACCOUNTING_DOC_STATUS.CANCELLED)
      .then(handle)
    for (const req of openDocReqs) {
      await supabase.from('accounting_document_requests').update({
        document_status: ACCOUNTING_DOC_STATUS.CANCELLED, cancelled_at: new Date().toISOString(),
        sales_note: [req.sales_note, `ยกเลิกอัตโนมัติ: ออเดอร์นี้ถูกยกเลิกแล้ว (${reason})`].filter(Boolean).join(' / '),
      }).eq('id', req.id).then(handle)
    }
  } catch { /* ไม่บล็อกผลการยกเลิกออเดอร์ */ }
  // เช่นเดียวกัน — ยกเลิกคำขอตรวจสอบยอดโอนที่ยังไม่จบงานของออเดอร์นี้ กันบัญชีเห็นสถานะ "รอบัญชีตรวจ" ค้างอยู่ทั้งที่ออเดอร์ไม่มีแล้ว
  try {
    const openPayReqs = await supabase.from('payment_requests').select('id, remark')
      .eq('order_id', id)
      .neq('status', PAYMENT_STATUS.REJECTED).neq('status', PAYMENT_STATUS.ORDER_CREATED).neq('status', PAYMENT_STATUS.CANCELLED)
      .then(handle)
    for (const pr of openPayReqs) {
      await supabase.from('payment_requests').update({
        status: PAYMENT_STATUS.CANCELLED,
        remark: [pr.remark, `ยกเลิกอัตโนมัติ: ออเดอร์นี้ถูกยกเลิกแล้ว (${reason})`].filter(Boolean).join(' / '),
      }).eq('id', pr.id).then(handle)
    }
  } catch { /* ไม่บล็อกผลการยกเลิกออเดอร์ */ }
  return order
}

// ===== ACCOUNTING DOCUMENT REQUESTS (คำขอเอกสารบัญชี — ใบแจ้งหนี้/ใบกำกับภาษี/ใบเสร็จ) =====
// order_id ผูกกับ orders(id) — เซลล์เปิดคำขอเอกสารจากหน้า "ออเดอร์" (ออเดอร์หนึ่งใบขอเอกสารได้หลายรอบ)

// เช็คว่าข้อมูลที่กรอกครบพอส่งเข้าคิวบัญชีตรวจสอบหรือยัง — ไม่ครบจะค้างที่สถานะ "รอข้อมูลจากเซลล์" แทน
export function accountingDocInfoComplete(f) {
  const needsTax = f.document_type === 'ใบกำกับภาษี + ใบเสร็จรับเงิน'
  if (needsTax && !(f.tax_name && f.tax_id && f.branch_type && f.tax_address)) return false
  const needsEmail = f.delivery_method === 'ส่งสำเนาทางอีเมล' || f.delivery_method === 'ส่งทั้งอีเมลและตัวจริง'
  if (needsEmail && !f.email_to) return false
  const needsOriginal = f.delivery_method === 'ส่งตัวจริง' || f.delivery_method === 'ส่งทั้งอีเมลและตัวจริง'
  if (needsOriginal && !(f.original_recipient_name && f.original_recipient_phone && f.original_shipping_address)) return false
  return true
}

export async function fetchAccountingDocRequests({ status = '', priority = '', q = '', dateFrom = '', dateTo = '' } = {}) {
  let query = supabase.from('accounting_document_requests')
    .select('*, order:orders(id, order_no, created_at, value, discount_type, discount_value, company:companies(id,name))')
    .neq('document_status', ACCOUNTING_DOC_STATUS.DRAFT)  // ฉบับร่างยังไม่ส่ง — ไม่ต้องโชว์ในคิวบัญชี
    .order('created_at', { ascending: false })
  if (status) query = query.eq('document_status', status)
  if (priority) query = query.eq('priority', priority)
  const sq = safeLike(q)
  if (sq) query = query.or(`customer_name.ilike.%${sq}%,sales_name.ilike.%${sq}%,invoice_no.ilike.%${sq}%,tax_invoice_no.ilike.%${sq}%,receipt_no.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  const { data, error } = await query
  if (error) throw error
  return data
}

// คำขอเอกสารทั้งหมดของออเดอร์หนึ่งใบ — ออเดอร์เดียวขอเอกสารได้หลายรอบ (เช่น ขอใบแจ้งหนี้ก่อน แล้วขอใบกำกับภาษีทีหลัง)
export const fetchAccountingDocRequestsByOrder = (orderId) =>
  supabase.from('accounting_document_requests').select('*').eq('order_id', orderId)
    .order('created_at', { ascending: false }).then(handle)

// บันทึกฉบับร่าง — ยังไม่ส่งเข้าคิวบัญชี (เซลล์อาจ preview/ส่งให้ลูกค้าเช็คก่อน แล้วค่อยกลับมากด "ส่งคำขอ")
export async function saveAccountingDocDraft(fields, existing) {
  if (existing?.id) {
    return updateAccountingDocRequest(existing.id, { ...fields, document_status: ACCOUNTING_DOC_STATUS.DRAFT })
  }
  const req = await supabase.from('accounting_document_requests')
    .insert({ ...fields, document_status: ACCOUNTING_DOC_STATUS.DRAFT, submitted_at: null }).select().single().then(handle)
  await writeAuditLog({ entity_type: 'accounting_document_request', entity_id: req.id, action: 'draft', actor_name: fields.sales_name, detail: `บันทึกฉบับร่าง ${fields.document_type}` })
  return req
}

// ส่งคำขอเข้าคิวบัญชี — ถ้าเป็นการแก้ไขคำขอที่เคยส่งไปแล้ว (existing.submitted_at) จะตั้ง revised_at + ดึงกลับมาสถานะ "รอบัญชีตรวจสอบ" ให้บัญชีรู้ว่ามีการอัพเดท
export async function submitAccountingDocRequest(fields, existing) {
  const complete = accountingDocInfoComplete(fields)
  const now = new Date().toISOString()
  const status = complete ? ACCOUNTING_DOC_STATUS.PENDING_REVIEW : ACCOUNTING_DOC_STATUS.WAITING_SALES_INFO
  if (existing?.id) {
    const wasSubmitted = !!existing.submitted_at
    const patch = { ...fields, document_status: status, submitted_at: existing.submitted_at || (complete ? now : null) }
    if (wasSubmitted) patch.revised_at = now
    const req = await updateAccountingDocRequest(existing.id, patch)
    await writeAuditLog({ entity_type: 'accounting_document_request', entity_id: req.id, action: wasSubmitted ? 'revise' : 'submit', actor_name: fields.sales_name, detail: wasSubmitted ? `แก้ไข/ส่งคำขอใหม่ ${fields.document_type}` : `ส่งคำขอเอกสาร ${fields.document_type}` })
    return req
  }
  const req = await supabase.from('accounting_document_requests')
    .insert({ ...fields, document_status: status, submitted_at: complete ? now : null }).select().single().then(handle)
  await writeAuditLog({ entity_type: 'accounting_document_request', entity_id: req.id, action: 'create', actor_name: fields.sales_name, detail: `สร้างคำขอเอกสาร ${fields.document_type}` })
  return req
}

export const updateAccountingDocRequest = (id, d) =>
  supabase.from('accounting_document_requests').update(d).eq('id', id).select().single().then(handle)

export const deleteAccountingDocRequest = (id) =>
  supabase.from('accounting_document_requests').delete().eq('id', id).then(handle)

// เซลล์ขอเอกสารเพิ่มจากคำขอที่บัญชีทำ "เสร็จสิ้น" ไปแล้ว (ลูกค้าขอไม่ครบตอนแรก) — ใช้ใบเดิม ไม่สร้างคำขอใหม่ แต่ตั้งสถานะเป็น ADDITIONAL_REQUEST แยกจาก PENDING_REVIEW เพื่อให้บัญชีเห็นชัดว่าใบนี้เคยเสร็จไปแล้วรอบหนึ่ง
export async function requestAdditionalAccountingDoc(fields, existing) {
  const complete = accountingDocInfoComplete(fields)
  const now = new Date().toISOString()
  const status = complete ? ACCOUNTING_DOC_STATUS.ADDITIONAL_REQUEST : ACCOUNTING_DOC_STATUS.WAITING_SALES_INFO
  const req = await updateAccountingDocRequest(existing.id, { ...fields, document_status: status, revised_at: now })
  await writeAuditLog({ entity_type: 'accounting_document_request', entity_id: existing.id, action: 'request_additional', actor_name: fields.sales_name, detail: `ขอเอกสารเพิ่มจากคำขอเดิม ${fields.document_type}` })
  return req
}

// ===== Accounting actions (ฝ่ายบัญชี) =====
export const markDocMissingInfo = (id, reason) =>
  updateAccountingDocRequest(id, { document_status: ACCOUNTING_DOC_STATUS.WAITING_SALES_INFO, missing_info_reason: reason, reviewed_at: new Date().toISOString() })

export const markDocPendingIssue = (id) =>
  updateAccountingDocRequest(id, { document_status: ACCOUNTING_DOC_STATUS.PENDING_ISSUE, reviewed_at: new Date().toISOString() })

// บัญชีกด "อนุมัติ" ผ่านการตรวจ — ข้ามขั้นกรอกเลขเอกสาร ไปที่ "รออัปโหลดเอกสาร" เลย (บัญชีอัปโหลดไฟล์ในป็อปอัปรายละเอียดได้ทันที)
export const approveAccountingDocRequest = (id) =>
  updateAccountingDocRequest(id, { document_status: ACCOUNTING_DOC_STATUS.PENDING_UPLOAD, reviewed_at: new Date().toISOString() })

// บันทึกเลขที่เอกสาร (ใบแจ้งหนี้/ใบกำกับภาษี/ใบเสร็จ) + วันที่ออก แล้วเข้าสถานะ "รออัปโหลดเอกสาร"
export const saveAccountingDocNumbers = (id, { invoice_no, tax_invoice_no, receipt_no, issued_date }) =>
  updateAccountingDocRequest(id, { invoice_no, tax_invoice_no, receipt_no, issued_date, document_status: ACCOUNTING_DOC_STATUS.PENDING_UPLOAD })

export const markDocEmailSent = (id) =>
  updateAccountingDocRequest(id, { email_sent_at: new Date().toISOString() })

// บัญชีส่งเอกสารตัวจริงแล้ว + ใส่เลข tracking → ปิดงาน (เสร็จสิ้น) พร้อมเก็บ tracking ให้เซลล์เห็นในหน้าออเดอร์
export const markDocOriginalSent = (id, trackingNo) => {
  const now = new Date().toISOString()
  return updateAccountingDocRequest(id, { original_tracking_no: trackingNo, original_sent_at: now, document_status: ACCOUNTING_DOC_STATUS.COMPLETED, completed_at: now })
}

export const markDocCompleted = (id) =>
  updateAccountingDocRequest(id, { document_status: ACCOUNTING_DOC_STATUS.COMPLETED, completed_at: new Date().toISOString() })

export const markDocCancelled = (id) =>
  updateAccountingDocRequest(id, { document_status: ACCOUNTING_DOC_STATUS.CANCELLED, cancelled_at: new Date().toISOString() })

// ===== Sales action: mark ว่าส่งให้ลูกค้าแล้ว — ถ้าต้องส่งตัวจริงด้วยจะไปรอที่ "รอส่งตัวจริง" ก่อน ไม่ปิดงานทันที =====
export function nextStatusAfterSentToCustomer(deliveryMethod) {
  const needsOriginal = deliveryMethod === 'ส่งตัวจริง' || deliveryMethod === 'ส่งทั้งอีเมลและตัวจริง'
  return needsOriginal ? ACCOUNTING_DOC_STATUS.PENDING_ORIGINAL : ACCOUNTING_DOC_STATUS.COMPLETED
}
export const markDocSentToCustomer = (id, deliveryMethod) => {
  const nextStatus = nextStatusAfterSentToCustomer(deliveryMethod)
  return updateAccountingDocRequest(id, {
    document_status: nextStatus,
    ...(nextStatus === ACCOUNTING_DOC_STATUS.COMPLETED ? { completed_at: new Date().toISOString() } : {})
  })
}

// สรุปหน้าเอกสารบัญชี — นับตามสถานะ + งานด่วน + งานเกินกำหนด (ค้างเกิน 2 วันในสถานะที่ยังไม่จบงาน — เกณฑ์ตายตัว ปรับได้ตามจริง) + เสร็จวันนี้
export async function fetchAccountingDocSummary() {
  const { data, error } = await supabase.from('accounting_document_requests').select('document_status, priority, created_at, completed_at')
  if (error) throw error
  const byStatus = {}
  ACCOUNTING_DOC_STATUS_LIST.forEach(s => { byStatus[s] = 0 })
  let urgent = 0, overdue = 0, completedToday = 0
  const today = new Date(); today.setHours(0, 0, 0, 0)
  data.forEach(r => {
    byStatus[r.document_status] = (byStatus[r.document_status] || 0) + 1
    if (r.priority !== 'ปกติ' && ACCOUNTING_DOC_OPEN_STATUSES.includes(r.document_status)) urgent++
    if (ACCOUNTING_DOC_OPEN_STATUSES.includes(r.document_status) && (Date.now() - new Date(r.created_at).getTime()) / 86400000 > 2) overdue++
    if (r.document_status === ACCOUNTING_DOC_STATUS.COMPLETED && r.completed_at && new Date(r.completed_at) >= today) completedToday++
  })
  return { byStatus, urgent, overdue, completedToday, total: data.length }
}

// ===== ACCOUNTING DOCUMENT FILES (ไฟล์เอกสารที่บัญชีอัปโหลด — เก็บทุกเวอร์ชัน) =====
export const ACCOUNTING_DOCS_BUCKET = 'accounting-documents'

export const listAccountingDocFiles = (requestId) =>
  supabase.from('accounting_document_files').select('*').eq('request_id', requestId)
    .order('file_type', { ascending: true }).order('version_no', { ascending: false }).then(handle)

// อัปโหลดไฟล์เข้า storage + บันทึกแถวใหม่ (เวอร์ชันถัดไปของ file_type เดียวกัน ไฟล์เก่าเปลี่ยนเป็น is_current=false ไม่ลบทิ้ง)
// ใช้ร่วมกันทั้งอัปโหลดครั้งแรก (uploadAccountingDocFile) และเพิ่มไฟล์ภายหลัง (uploadAccountingDocExtraFile)
async function storeAccountingDocFile(request, file, { file_type, document_no, document_date, note, uploaderName }) {
  if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('ไฟล์ใหญ่เกิน 20MB')
  const { data: existing } = await supabase.from('accounting_document_files')
    .select('version_no').eq('request_id', request.id).eq('file_type', file_type)
    .order('version_no', { ascending: false }).limit(1)
  const version_no = (existing?.[0]?.version_no || 0) + 1

  const ext = (file.name.match(/\.[^.]+$/) || [''])[0]
  const path = `orders/${request.order_id}/${file_type}_${document_no || version_no}_v${version_no}${ext}`
  const { error: upErr } = await supabase.storage.from(ACCOUNTING_DOCS_BUCKET).upload(path, file)
  if (upErr) throw upErr

  await supabase.from('accounting_document_files').update({ is_current: false })
    .eq('request_id', request.id).eq('file_type', file_type).then(handle)

  const { data: s } = await supabase.auth.getUser()
  return supabase.from('accounting_document_files').insert({
    request_id: request.id, order_id: request.order_id, file_type, file_name: file.name, file_url: path,
    document_no: document_no || null, document_date: document_date || null, version_no, is_current: true,
    uploaded_by: s?.user?.id || null, uploaded_by_name: uploaderName, note: note || null,
  }).select().single().then(handle)
}

// อัปโหลดเอกสารครั้งแรกของคำขอ — เสร็จแล้วเปลี่ยนสถานะคำขอต่อ (ไปรอส่งตัวจริง หรือ เสร็จสิ้นเลย)
export async function uploadAccountingDocFile(request, file, opts) {
  const row = await storeAccountingDocFile(request, file, opts)

  // อัปโหลดแล้ว: ถ้าต้องส่งตัวจริงด้วยไปรอที่ "รอส่งตัวจริง" (บัญชีใส่ tracking ต่อ), ถ้าไม่ต้อง = เสร็จสิ้นทันที
  const now = new Date().toISOString()
  const needsOriginal = request.delivery_method === 'ส่งตัวจริง' || request.delivery_method === 'ส่งทั้งอีเมลและตัวจริง'
  const nextStatus = needsOriginal ? ACCOUNTING_DOC_STATUS.PENDING_ORIGINAL : ACCOUNTING_DOC_STATUS.COMPLETED
  await updateAccountingDocRequest(request.id, {
    document_status: nextStatus, issued_at: now,
    ...(nextStatus === ACCOUNTING_DOC_STATUS.COMPLETED ? { completed_at: now } : {}),
  })
  await writeAuditLog({ entity_type: 'accounting_document_request', entity_id: request.id, action: 'upload_file', actor_name: opts.uploaderName, detail: `อัปโหลด ${opts.file_type} v${row.version_no}` })
  return row
}

// เพิ่มไฟล์เอกสารอีกประเภทให้คำขอเดิม (เช่น ลูกค้าขอทั้งใบแจ้งหนี้และใบกำกับภาษีแยกไฟล์กัน) — ไม่เปลี่ยนสถานะคำขอ เพราะอัปโหลดหลักปิดงานไปแล้ว
export async function uploadAccountingDocExtraFile(request, file, opts) {
  const row = await storeAccountingDocFile(request, file, opts)
  await writeAuditLog({ entity_type: 'accounting_document_request', entity_id: request.id, action: 'upload_extra_file', actor_name: opts.uploaderName, detail: `เพิ่มไฟล์ ${opts.file_type} v${row.version_no}` })
  return row
}

// เปิดไฟล์ + ปั๊ม timestamp ว่า Sale โหลดแล้ว (best-effort ผ่าน RPC security definer — Sale ไม่มีสิทธิ์ UPDATE แถวไฟล์ตรงๆ)
export async function getAccountingDocFileUrl(filePath, fileId) {
  const { data, error } = await supabase.storage.from(ACCOUNTING_DOCS_BUCKET).createSignedUrl(filePath, 60)
  if (error) throw error
  if (fileId) supabase.rpc('mark_doc_file_downloaded', { p_file_id: fileId }).then(() => {}, () => {})
  return data.signedUrl
}

// Sale mark ว่าส่งไฟล์นี้ให้ลูกค้าแล้ว ผ่านช่องทางไหน — ผ่าน RPC security definer เช่นกัน (ไม่มีสิทธิ์ UPDATE ตรงๆ)
export async function markAccountingDocFileSent(fileId, channel, actorName) {
  const { error } = await supabase.rpc('mark_doc_file_sent_to_customer', { p_file_id: fileId, p_channel: channel, p_actor_name: actorName })
  if (error) throw error
}

// ===== มิเรอร์ไฟล์ใบเสนอราคาขึ้น Google Drive (โฟลเดอร์ปี > เดือน) — คู่กับ Supabase Storage ไม่ได้แทนที่ =====
const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

async function callDriveUpload(payload) {
  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData?.session?.access_token
  if (!accessToken) throw new Error('ไม่พบสิทธิ์เข้าใช้งาน')
  const res = await fetch('/.netlify/functions/upload-drive-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload)
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'อัปโหลดขึ้น Google Drive ไม่สำเร็จ')
  return json
}

// จัดกลุ่มโฟลเดอร์ตามวันที่ออกใบเสนอราคาจริง (quot_date) ไม่ใช่เวลาที่กดอัปโหลด กันย้ายโฟลเดอร์ผิดถ้าแก้ไขใบเสนอราคาข้ามวัน/เดือน
function driveDateFolderPath(quot) {
  const d = new Date(quot.quot_date || quot.created_at)
  const month = d.getMonth() + 1
  return [
    String(d.getFullYear()),
    `${String(month).padStart(2, '0')} - ${THAI_MONTHS[month - 1]}`,
    String(d.getDate()).padStart(2, '0')
  ]
}

// อัปโหลด/เขียนทับ PDF ใบเสนอราคาขึ้น Google Drive (โฟลเดอร์ Quatation > ปี > เดือน > วัน) — เก็บ drive_file_id ไว้เขียนทับไฟล์เดิมครั้งต่อไป ไม่สร้างไฟล์ซ้ำทุกครั้งที่บันทึก/แก้ไข
export async function uploadQuotationPdfToDrive(quot, pdfBlob) {
  const folderPath = driveDateFolderPath(quot)
  const fileBase64 = await blobToBase64(pdfBlob)
  const { fileId } = await callDriveUpload({
    fileBase64, mimeType: 'application/pdf', fileName: `${quot.quot_no}.pdf`,
    folderPath, existingFileId: quot.drive_file_id || null
  })
  await updateQuotation(quot.id, { drive_file_id: fileId })
  return fileId
}

// อัปโหลด/เขียนทับไฟล์ที่ลูกค้าเซ็นกลับขึ้น Google Drive (ต่อท้ายชื่อไฟล์ด้วย _Sign) — เก็บไฟล์เดิมไว้ที่ชื่อเดียวกันเสมอ
export async function uploadSignedFileToDrive(quot, file) {
  const folderPath = driveDateFolderPath(quot)
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0]
  const fileBase64 = await blobToBase64(file)
  const { fileId } = await callDriveUpload({
    fileBase64, mimeType: file.type || 'application/octet-stream', fileName: `${quot.quot_no}_Sign${ext}`,
    folderPath, existingFileId: quot.drive_signed_file_id || null
  })
  await updateQuotation(quot.id, { drive_signed_file_id: fileId })
  return fileId
}

// มิเรอร์เอกสารแนบบริษัท (ภพ20/หนังสือรับรอง ฯลฯ) ขึ้น Google Drive แยกโฟลเดอร์ตามชื่อบริษัท — คนละโฟลเดอร์หลักกับใบเสนอราคา
export async function uploadAttachmentToDrive(company, attachment, file) {
  const fileBase64 = await blobToBase64(file)
  const { fileId } = await callDriveUpload({
    fileBase64, mimeType: file.type || 'application/octet-stream', fileName: attachment.file_name,
    folderPath: [company.name], purpose: 'company-doc', existingFileId: attachment.drive_file_id || null
  })
  await supabase.from('attachments').update({ drive_file_id: fileId }).eq('id', attachment.id)
  return fileId
}

// ===== PRICE & MARGIN CALCULATOR =====
// ต้นทุนจริงอยู่ในตาราง product_costs ที่ RLS ปิดไว้ไม่ให้เซลล์อ่าน — การคำนวณทั้งหมดทำที่ฐานข้อมูล
// ผ่านฟังก์ชัน security definer แล้วส่งกลับเฉพาะผลลัพธ์ที่ไม่มีต้นทุน (ดู margin_* ใน supabase/schema.sql)

export const PRICE_STATUS_PASS = 'ผ่าน / ขายได้'
export const PRICE_STATUS_LOW_MARGIN = 'ขายได้ แต่ Margin ต่ำ'
export const PRICE_STATUS_UNDER = 'ต่ำกว่าเกณฑ์'
export const PRICE_STATUS_NO_SELL = 'ไม่ควรขาย'
export const PRICE_STATUS_ORDER = [PRICE_STATUS_PASS, PRICE_STATUS_LOW_MARGIN, PRICE_STATUS_UNDER, PRICE_STATUS_NO_SELL]

export const PRODUCT_COST_STATUS_OPTIONS = ['Active', 'Inactive', 'Discontinued']

// รายการสินค้าพร้อมเกณฑ์ราคาที่เซลล์เห็นได้ (ไม่มีต้นทุน) — has_cost บอกว่าบัญชีกรอกต้นทุนให้แล้วหรือยัง
export const fetchProductPriceView = () => supabase.rpc('margin_product_view').then(handle)

// คำนวณอย่างเดียว ไม่บันทึกประวัติ — shippingCost = null หมายถึงให้ใช้ค่าขนส่งมาตรฐาน
export const checkPrice = ({ productId, quantity, offerPrice, shippingCost }) =>
  supabase.rpc('margin_price_check', {
    p_product_id: productId,
    p_quantity: quantity,
    p_offer_price: offerPrice,
    p_shipping_cost: shippingCost === '' || shippingCost === null || shippingCost === undefined ? null : shippingCost
  }).then(handle)

// คำนวณใหม่ฝั่งเซิร์ฟเวอร์แล้วบันทึกลงประวัติ (ไม่เชื่อตัวเลขที่ client ส่งมา)
// note = เหตุผลที่เซลล์บันทึกไว้ (เช่น ตกลงราคาโปรเจค) ใช้ตอบย้อนหลังว่าทำไมลูกค้ารายนี้ได้ราคานี้
export const savePriceCheck = ({ productId, quantity, offerPrice, shippingCost, note, optionLabel }) =>
  supabase.rpc('margin_save_price_check', {
    p_product_id: productId,
    p_quantity: quantity,
    p_offer_price: offerPrice,
    p_shipping_cost: shippingCost === '' || shippingCost === null || shippingCost === undefined ? null : shippingCost,
    p_note: note || null,
    p_option_label: optionLabel || null
  }).then(handle)

// ประวัติการเช็คราคา — RLS คัดให้เอง (บัญชี/แอดมินเห็นทั้งหมด เซลล์เห็นเฉพาะของตัวเอง)
export async function fetchPriceChecks({ q = '', status = '', dateFrom = '', dateTo = '', limit = 300 } = {}) {
  let query = supabase.from('price_checks').select('*').order('created_at', { ascending: false }).limit(limit)
  if (status) query = query.eq('price_status', status)
  const sq = safeLike(q)
  if (sq) query = query.or(`product_code.ilike.%${sq}%,product_name.ilike.%${sq}%,check_no.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('created_at', fromIso)
  if (toIso) query = query.lte('created_at', toIso)
  return query.then(handle)
}

export const deletePriceCheck = (id) => supabase.from('price_checks').delete().eq('id', id).then(handle)

// ===== Cost Master (บัญชี/แอดมินเท่านั้น — เซลล์ยิงมาก็โดน RLS ปฏิเสธ) =====

// รวมสินค้าทุกตัวเข้ากับต้นทุนที่มี เพื่อให้บัญชีเห็นว่าตัวไหนยังไม่ได้กรอก
// อ่านจาก view product_cost_auto เพื่อได้เกณฑ์ที่ระบบคิดให้อัตโนมัติมาด้วย (auto_*)
// view เป็น security_invoker จึงยังบังคับ RLS ของ product_costs เหมือนเดิม
//
// ถอยไปอ่านตารางตรงๆ ถ้ายังไม่มี view — โค้ดขึ้น Netlify ก่อนที่จะมีคนรัน schema.sql เสมอ
// ถ้าไม่ดักไว้ หน้าต้นทุนสินค้าจะว่างเปล่าทั้งหน้าพร้อม error ระหว่างช่วงรอยต่อนั้น (เคยเกิดแล้ว)
// ผลคือคอลัมน์ค่าอัตโนมัติจะโชว์ "-" จนกว่าจะรัน SQL แต่ที่เหลือใช้งานได้ปกติ
async function fetchCostsWithAuto() {
  const res = await supabase.from('product_cost_auto').select('*')
  if (!res.error) return res.data
  // supabase-js บอกว่าหาตาราง/view ไม่เจอผ่าน res.error ไม่ได้ throw ออกมา ต้องเช็คเอง
  if (/product_cost_auto/.test(res.error.message || '')) {
    return supabase.from('product_costs').select('*').then(handle)
  }
  throw res.error
}

export async function fetchProductCosts() {
  const [products, costs, tiers] = await Promise.all([
    supabase.from('products').select('id,code,name,category,brand').order('code', { ascending: true }).then(handle),
    fetchCostsWithAuto(),
    supabase.from('product_price_tiers').select('*').order('min_qty', { ascending: true }).then(handle)
  ])
  const byId = new Map(costs.map(c => [c.product_id, c]))
  const tiersById = {}
  tiers.forEach(t => { (tiersById[t.product_id] ||= []).push(t) })
  return products.map(p => ({ ...p, cost: byId.get(p.id) || null, tiers: tiersById[p.id] || [] }))
}

// ===== ตั้งต้นทุนล่วงหน้า =====
// ออเดอร์เก่าไม่เคยได้รับผลจากการแก้ทุน เพราะเก็บสำเนาไว้ตั้งแต่ตอนเปิด (ดู trg_order_items_cost)
// ตารางนี้แก้อีกเรื่องหนึ่ง คือกรอกทุนของเดือนหน้าไว้ก่อน แล้วให้สลับเองเมื่อถึงวัน
// ไม่ต้องรอมานั่งแก้ตอนเที่ยงคืน

// เรียกก่อนอ่านต้นทุนทุกครั้งที่สำคัญ — ตอนเปิดหน้าต้นทุน และตอนสร้างออเดอร์
// ไม่มี cron ในระบบ ถ้ารอให้คนเปิดหน้าต้นทุนอย่างเดียว ออเดอร์ต้นเดือนอาจใช้ทุนเก่าไปหลายใบ
export const applyDueCostSchedules = async () => {
  try { return await supabase.rpc('apply_due_cost_schedules').then(handle) }
  catch (e) {
    // ยังไม่ได้รัน schema.sql ตัวใหม่ — ไม่ควรทำให้เปิดหน้าไม่ได้หรือสร้างออเดอร์ไม่ได้
    if (/apply_due_cost_schedules/.test(e.message || '')) return 0
    throw e
  }
}

// ===== ตั้งต้นทุน: ทางเข้าเดียว =====
// คนกรอกบอกแค่ "ทุนนี้มีผลตั้งแต่วันไหน" ฝั่งฐานข้อมูลตัดสินเองว่าต้องจดรอ ใช้เลย หรือย้อนไปแก้ออเดอร์
// อย่าเพิ่มทางเข้าอื่นมาเขียน product_costs.cost_price ตรงๆ ไม่งั้นกติกาจะหลุดกันทันที
export const setProductCost = (productId, cost, effective, note) =>
  supabase.rpc('set_product_cost', {
    p_product_id: productId, p_cost: cost, p_effective: effective, p_note: note || null,
  }).then(handle)

export const setProductCostsBulk = (items, note) =>
  supabase.rpc('set_product_costs_bulk', { p_items: items, p_note: note || null }).then(handle)

// items = [{ product_id, cost, eff }] — ใช้ได้ทั้งตอนแก้รายตัวและตอนอัปโหลดทั้งไฟล์
export const previewCostChanges = (items) =>
  supabase.rpc('preview_cost_changes', { p_items: items }).then(handle)

// รายออเดอร์ ใช้กางให้ดูว่าใบไหนบ้างที่จะถูกแก้ ตอนวันที่เริ่มมีผลเป็นวันย้อนหลัง
export const previewCostBackfill = (productId, from, to, cost) =>
  supabase.rpc('preview_cost_backfill', {
    p_product_id: productId, p_from: from, p_to: to, p_cost: cost,
  }).then(handle)

export async function fetchCostSchedules() {
  const res = await supabase.from('product_cost_schedules')
    .select('*, product:products(id,code,name)')
    .is('applied_at', null)
    .order('effective_date', { ascending: true })
  if (res.error) {
    if (/product_cost_schedules/.test(res.error.message || '')) return { rows: [], notReady: true }
    throw res.error
  }
  return { rows: res.data || [], notReady: false }
}

// วันเดิมของสินค้าเดิม = ทับของเดิม (unique product_id+effective_date) จะได้แก้ตัวเลขที่ตั้งไว้ได้
export const saveCostSchedule = (row) =>
  supabase.from('product_cost_schedules')
    .upsert(row, { onConflict: 'product_id,effective_date' })
    .select().single().then(handle)

export const deleteCostSchedule = (id) =>
  supabase.from('product_cost_schedules').delete().eq('id', id).then(handle)

// ตัว cost_price ถูกกันไว้โดยตั้งใจ — ต้นทุนมีทางเข้าทางเดียวคือ setProductCost ที่บังคับให้ระบุวันเริ่มมีผล
// ถ้าปล่อยให้ฟอร์มโครงสร้างราคาเขียนทับได้ วันเริ่มมีผลในตารางจะโกหกทันที
const withoutCost = (fields) => { const { cost_price, cost_effective_date, ...rest } = fields || {}; return rest }

export const upsertProductCost = (productId, fields, updatedBy) =>
  supabase.from('product_costs')
    .upsert({ ...withoutCost(fields), product_id: productId, updated_by: updatedBy || null }, { onConflict: 'product_id' })
    .select().single().then(handle)

// category/brand อยู่ที่ตาราง products (เซลล์เห็นได้) ไม่ใช่ที่ตารางต้นทุน
export const updateProductMeta = (productId, { category, brand }) =>
  supabase.from('products').update({ category: category ?? null, brand: brand ?? null }).eq('id', productId).select().single().then(handle)

export const fetchMarginSettings = () =>
  supabase.from('margin_settings').select('*').order('key', { ascending: true }).then(handle)

export const updateMarginSetting = (key, value, updatedBy) =>
  supabase.from('margin_settings')
    .update({ value: String(value), updated_by: updatedBy || null, updated_at: new Date().toISOString() })
    .eq('key', key).select().single().then(handle)

// นำเข้าต้นทุนหลายรายการพร้อมกัน — upsert ทับของเดิมตาม product_id (RLS จำกัดให้เฉพาะบัญชี/แอดมิน)
// ช่องที่เว้นว่างในไฟล์มาเป็น null และถูกเขียนทับจริง (ตั้งใจ: ไฟล์คือแหล่งข้อมูลล่าสุดของแถวนั้น)
export async function bulkUpsertProductCosts(rows, updatedBy) {
  const costs = rows.map(r => ({ ...withoutCost(r.cost), product_id: r.product_id, updated_by: updatedBy || null }))
  await supabase.from('product_costs').upsert(costs, { onConflict: 'product_id' }).then(handle)

  // ขั้นบันได: ช่องไหนไม่ได้กรอกในไฟล์ ตัวแยกไฟล์เติมค่ามาตรฐานมาให้แล้ว (ดู parseProductCostImportFile)
  const tiers = rows.flatMap(r => (r.tiers || []).map(t => ({ ...t, product_id: r.product_id, updated_by: updatedBy || null })))
  if (tiers.length) {
    await supabase.from('product_price_tiers').upsert(tiers, { onConflict: 'product_id,min_qty' }).then(handle)
  }

  // category/brand อยู่คนละตาราง (products) และอัปเดตเฉพาะแถวที่ไฟล์ระบุมาจริง
  const withMeta = rows.filter(r => r.meta && (r.meta.category || r.meta.brand))
  for (const r of withMeta) {
    await supabase.from('products').update(r.meta).eq('id', r.product_id).then(handle)
  }
  return costs.length
}

// ประวัติการแก้ไขต้นทุน — RLS เปิดให้เฉพาะบัญชี/แอดมิน (มีตัวเลขต้นทุนอยู่ในนั้น)
// ใช้ย้อนดูว่าตอนที่ลูกค้าได้ราคานั้น ต้นทุน/Floor Price ของสินค้าเป็นเท่าไหร่
export async function fetchProductCostHistory({ productId = '', q = '', dateFrom = '', dateTo = '', limit = 300 } = {}) {
  let query = supabase.from('product_cost_history').select('*').order('changed_at', { ascending: false }).limit(limit)
  if (productId) query = query.eq('product_id', productId)
  const sq = safeLike(q)
  if (sq) query = query.or(`product_code.ilike.%${sq}%,product_name.ilike.%${sq}%`)
  const { fromIso, toIso } = dateRangeToIso(dateFrom, dateTo)
  if (fromIso) query = query.gte('changed_at', fromIso)
  if (toIso) query = query.lte('changed_at', toIso)
  return query.then(handle)
}

// ===== ขั้นบันไดราคาตามจำนวน (บัญชี/แอดมินเท่านั้น — RLS ปิดไม่ให้เซลล์อ่าน) =====
// เซลล์ไม่ต้องเรียกฟังก์ชันพวกนี้ ขั้นที่ใช้อยู่กับขั้นถัดไปถูกส่งกลับมาพร้อมผลการเช็คราคาอยู่แล้ว
export const fetchPriceTiers = (productId) =>
  supabase.from('product_price_tiers').select('*').eq('product_id', productId)
    .order('min_qty', { ascending: true }).then(handle)

export const upsertPriceTier = (row, updatedBy) =>
  supabase.from('product_price_tiers')
    .upsert({ ...row, updated_by: updatedBy || null }, { onConflict: 'product_id,min_qty' })
    .select().single().then(handle)

export const deletePriceTier = (id) =>
  supabase.from('product_price_tiers').delete().eq('id', id).then(handle)

// เกณฑ์ส่วนลดมาตรฐานของบริษัท — min_qty เป็นแบบ "ตั้งแต่" จึงเท่ากับ "มากกว่า N ตัว" ที่อยู่ในตารางราคา
// ขั้นแรก 1-3 ตัว ส่วนลด 0% = ซื้อน้อยให้ใช้ราคาขายปกติ
export const STANDARD_PRICE_TIERS = [
  { min_qty: 1, max_discount_percent: 0, note: '1-3 ตัว ใช้ราคาขายปกติ' },
  { min_qty: 4, max_discount_percent: 2.5, note: 'มากกว่า 3 ตัว' },
  { min_qty: 11, max_discount_percent: 5, note: 'มากกว่า 10 ตัว' },
  { min_qty: 31, max_discount_percent: 7, note: 'มากกว่า 30 ตัว' },
  { min_qty: 51, max_discount_percent: 10, note: 'มากกว่า 50 ตัว' },
  { min_qty: 101, max_discount_percent: 12, note: 'มากกว่า 100 ตัว' },
]

// เพดานส่วนลดพิเศษ (Special DIS) ไม่ใช่ขั้นตามจำนวน แต่เป็นเส้นแบ่งว่าต้องคุยหัวหน้าหรือยัง
export const STANDARD_SPECIAL_DISCOUNT = 15

// ใส่เกณฑ์มาตรฐานให้สินค้าที่ระบุ (ทับขั้นเดิมที่ min_qty ตรงกัน ขั้นอื่นที่เคยตั้งเองไว้ไม่ถูกลบ)
export async function applyStandardPriceTiers(productIds, updatedBy) {
  const rows = productIds.flatMap(pid =>
    STANDARD_PRICE_TIERS.map(t => ({ ...t, product_id: pid, updated_by: updatedBy || null }))
  )
  if (!rows.length) return 0
  await supabase.from('product_price_tiers').upsert(rows, { onConflict: 'product_id,min_qty' }).then(handle)
  return productIds.length
}


// รายงานกำไร/ส่วนลดจากออเดอร์ที่เปิดจริง (บัญชี/แอดมินเท่านั้น — ฟังก์ชันฝั่ง DB ปฏิเสธ role อื่นเอง)
// คืนข้อมูลรายบรรทัดสินค้า ให้หน้าเว็บรวมยอดเองตามมุมที่อยากดู
export const fetchOrderMarginReport = ({ dateFrom = '', dateTo = '' } = {}) =>
  supabase.rpc('margin_order_report', { p_from: dateFrom || null, p_to: dateTo || null }).then(handle)

// แก้ไขออเดอร์ที่บันทึกแล้ว — แอดมินเท่านั้น (RLS + trigger ฝั่ง DB บังคับอีกชั้น)
// ใช้เมื่อเซลล์กรอกจำนวน/ราคาผิดแต่เอกสารอื่นออกไปถูกต้องหมดแล้ว การยกเลิกแล้วเปิดใหม่จะแพงเกินไป
// สำคัญ: อัปเดตรายการเดิมในที่เดิม ไม่ลบทิ้งแล้วใส่ใหม่ ไม่งั้น order_item_costs (ต้นทุน ณ วันเปิดออเดอร์)
// จะถูก cascade ทิ้งแล้วถูกสร้างใหม่ด้วยต้นทุน "วันนี้" ทำให้รายงานกำไรย้อนหลังเพี้ยน
export async function updateOrderWithItems(orderId, fields, items, { actorName, reason } = {}) {
  const totals = computeDealTotals(items, { type: fields.discount_type, value: fields.discount_value })
  const before = await listOrderItems(orderId)

  await supabase.from('orders').update({ ...fields, value: totals.grandTotal }).eq('id', orderId).then(handle)

  const keepIds = new Set(items.filter(it => it.id).map(it => it.id))
  const removed = before.filter(b => !keepIds.has(b.id))
  if (removed.length) {
    await supabase.from('order_items').delete().in('id', removed.map(r => r.id)).then(handle)
  }
  const freebieOk = await hasColumn('order_items', 'is_freebie')
  for (const [i, it] of items.entries()) {
    const payload = {
      product_id: it.product_id || null, description: it.description,
      quantity: Number(it.quantity) || 0, unit_price: Number(it.unit_price) || 0, sort_order: i,
      ...(freebieOk ? { is_freebie: !!it.is_freebie } : {}),
    }
    if (it.id) await supabase.from('order_items').update(payload).eq('id', it.id).then(handle)
    else await supabase.from('order_items').insert({ ...payload, order_id: orderId }).then(handle)
  }

  // trigger ฝั่ง DB บันทึกช่องที่เปลี่ยนของตัวออเดอร์ไว้แล้ว — อันนี้เพิ่มเหตุผลกับสรุปรายการสินค้าที่ trigger ไม่รู้
  const itemSummary = []
  if (removed.length) itemSummary.push(`ลบ ${removed.length} รายการ`)
  const added = items.filter(it => !it.id).length
  if (added) itemSummary.push(`เพิ่ม ${added} รายการ`)
  await writeAuditLog({
    entity_type: 'order', entity_id: orderId, action: 'edit', actor_name: actorName,
    detail: `เหตุผล: ${reason}${itemSummary.length ? ' | รายการสินค้า: ' + itemSummary.join(', ') : ''} | ยอดรวมใหม่ ${totals.grandTotal}`
  })
  return totals
}

// ปรับสัดส่วนต้นทุนของออเดอร์หนึ่งใบ (บัญชี/แอดมิน) — ใช้เมื่อล็อตนั้นได้ต้นทุนต่างจากเกณฑ์ปกติ
// ค่ากลางของ Grade B ตั้งที่ margin_settings.grade_b_cost_factor (มีผลกับออเดอร์ที่เปิดใหม่)
// สรุปกำไร/ส่วนลดฉบับเซลล์ — เห็นเฉพาะออเดอร์ตัวเอง ฐานข้อมูลรวมยอดให้แล้วและไม่คืนตัวเลขต้นทุนมาเลย
// ถอยเป็นรายการว่างถ้ายังไม่ได้รัน schema.sql — โค้ดขึ้น Netlify ก่อนเสมอ ปุ่มจะได้ไม่พังทั้งหน้า
export async function fetchMyOrderMarginReport({ dateFrom = '', dateTo = '' } = {}) {
  const res = await supabase.rpc('margin_order_report_mine', { p_from: dateFrom || null, p_to: dateTo || null })
  if (res.error) {
    if (/margin_order_report_mine/.test(res.error.message || '')) return { rows: [], notReady: true }
    throw res.error
  }
  return { rows: res.data || [], notReady: false }
}

export const setOrderCostFactor = (orderId, percent) =>
  supabase.rpc('margin_set_order_cost_factor', { p_order_id: orderId, p_percent: percent }).then(handle)

// ตารางโครงสร้างราคาของสินค้า (ขั้นบันไดแปลงเป็นราคาต่อชิ้นแล้ว) — เซลล์เรียกได้ ไม่มีตัวเลขต้นทุน
// คืน null ถ้าสินค้านั้นยังไม่ได้ตั้งต้นทุน
export const fetchPriceStructure = (productId) =>
  supabase.rpc('margin_product_price_structure', { p_product_id: productId }).then(handle)

// ===== แคตตาล็อกออนไลน์ (Image Catalog Gallery) =====
// ระบบโชว์รูป Artwork แล้วได้ลิงก์ส่งลูกค้า — ไม่ใช่ระบบสินค้า ไม่มี SKU/ราคา/สต็อก
export const CATALOG_IMAGES_BUCKET = 'catalog-images'
export const CATALOG_STATUS = ['draft', 'published', 'hidden', 'archived']

const CATALOG_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const CATALOG_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'
export const MAX_CATALOG_IMAGE_SIZE = 10 * 1024 * 1024 // 10MB ต่อรูป ตามบรีฟ
export const MAX_CATALOG_PDF_SIZE = 40 * 1024 * 1024   // PDF ทั้งเล่มใหญ่กว่ารูปเดี่ยวได้ เพราะจะถูกแตกเป็นหน้าๆ ก่อนอัป
export const isPdf = (file) => file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '')

// ทำ slug จากชื่อแคตตาล็อก — ต้องผ่าน check constraint catalogs_slug_format ที่ฐานข้อมูล
// ชื่อไทยแปลงเป็น ascii ไม่ได้ ถ้าเหลือว่างให้คนกรอกเองแทนการเดามั่ว
export function slugify(text) {
  return String(text || '')
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
}

export const isValidSlug = (s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(s || ''))

// ลิงก์สาธารณะ — ประกอบจาก origin ปัจจุบันเสมอ ไม่เก็บลงฐานข้อมูล
// เก็บไว้แล้วมันจะค้างเป็นโดเมนเก่าในวันที่ย้ายโดเมน แล้วเซลล์จะ copy ลิงก์ตายไปส่งลูกค้า
export function catalogPublicUrl(slug) {
  return `${window.location.origin}/catalog/${slug}`
}

export const listCatalogs = () =>
  supabase.from('catalogs').select('*').order('updated_at', { ascending: false }).then(handle)

export const fetchCatalog = (id) =>
  supabase.from('catalogs').select('*').eq('id', id).single().then(handle)

// นับจำนวนรูปที่ลูกค้าจะเห็นจริง (visible + ยังไม่ลบ) ของทุกแคตตาล็อก ไว้โชว์ในหน้า list
export async function fetchCatalogImageCounts() {
  const rows = await supabase.from('catalog_images')
    .select('catalog_id').eq('is_visible', true).eq('is_deleted', false).then(handle)
  const map = new Map()
  rows.forEach(r => map.set(r.catalog_id, (map.get(r.catalog_id) || 0) + 1))
  return map
}

// ยอดเปิดดูรวมต่อแคตตาล็อก — ดึงมาทีเดียวแล้วนับฝั่ง client (ตารางนี้เล็ก ไม่คุ้มทำ view แยก)
export async function fetchCatalogViewCounts() {
  const rows = await supabase.from('catalog_view_logs').select('catalog_id').then(handle)
  const map = new Map()
  rows.forEach(r => map.set(r.catalog_id, (map.get(r.catalog_id) || 0) + 1))
  return map
}

// รายงานยอดเปิดดูรายเดือน — นับเดือนตามเวลาไทยที่ฝั่งฐานข้อมูล (ดู catalog_view_report ใน schema.sql)
// คืน [{ catalog_id, catalog_name, month: 'YYYY-MM', views }]
export const fetchCatalogViewReport = (fromDate, toDate) =>
  supabase.rpc('catalog_view_report', { p_from: fromDate, p_to: toDate }).then(handle)

// ยอดรายเดือนของแคตตาล็อกเดียว ไว้โชว์ในหน้าจัดการ — ย้อนหลังกี่เดือนก็ได้
export async function fetchCatalogMonthlyViews(catalogId, months = 12) {
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1)
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const rows = await fetchCatalogViewReport(iso(from), iso(now))
  return rows.filter(r => r.catalog_id === catalogId)
    .map(r => ({ month: r.month, views: Number(r.views) }))
    .sort((a, b) => (a.month < b.month ? 1 : -1))
}

export async function createCatalog({ catalog_name, catalog_slug, description, createdByName }) {
  const rows = await supabase.from('catalogs').insert({
    catalog_name, catalog_slug, description: description || null,
    created_by_name: createdByName || null, updated_by_name: createdByName || null,
  }).select().then(handle)
  return rows[0]
}

export async function updateCatalog(id, patch, actor) {
  const row = { ...patch }
  if (actor?.name) row.updated_by_name = actor.name
  if (actor?.id) row.updated_by = actor.id
  const rows = await supabase.from('catalogs').update(row).eq('id', id).select().then(handle)
  return rows[0]
}

export const deleteCatalog = (id) => supabase.from('catalogs').delete().eq('id', id).then(handle)

// ลิงก์ชั่วคราวของเล่มที่เพิ่งคัดลอกมา — ตั้งใจให้ดูออกว่ายังไม่ได้ตั้งชื่อ
// ไม่สืบ slug จากเล่มต้นฉบับ เพราะลิงก์เป็นของเฉพาะแคตตาล็อกนั้น ไม่ควรลอกกันมา
// ระบบไม่ยอมให้เผยแพร่จนกว่าจะเปลี่ยนเป็นลิงก์จริง (ดู isTempSlug)
export const TEMP_SLUG_PREFIX = 'untitled-'
export const isTempSlug = (slug) => String(slug || '').startsWith(TEMP_SLUG_PREFIX)
const tempSlug = () => `${TEMP_SLUG_PREFIX}${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`

// คัดลอกทั้งเล่ม: การตั้งค่า ปกหลัง และรูปทุกใบพร้อมลำดับเดิม — ยกเว้นลิงก์ (slug)
// เล่มใหม่เป็นฉบับร่างเสมอ และยอดเปิดดูไม่ติดมาด้วย เพราะเป็นสถิติของลิงก์เดิม ไม่ใช่ของเล่มใหม่
// รูปใช้ URL เดิมร่วมกัน ไม่ได้ก๊อปไฟล์ใน storage — ประหยัดพื้นที่และเร็วกว่ามาก
// ผลคือถ้าลบรูปต้นฉบับออกจาก bucket เล่มที่คัดลอกจะรูปหายด้วย ซึ่งระบบไม่มีทางลบไฟล์เองอยู่แล้ว
export async function duplicateCatalog(catalog, createdByName) {
  const slug = tempSlug()
  const rows = await supabase.from('catalogs').insert({
    catalog_name: `${catalog.catalog_name} (สำเนา)`.slice(0, 200),
    catalog_slug: slug,
    description: catalog.description,
    logo_url: catalog.logo_url,
    back_cover: catalog.back_cover,
    status: 'draft',
    created_by_name: createdByName || null,
    updated_by_name: createdByName || null,
  }).select().then(handle)
  const copy = rows[0]

  const imgs = await listCatalogImages(catalog.id)
  if (imgs.length) {
    await supabase.from('catalog_images').insert(imgs.map((i, n) => ({
      catalog_id: copy.id,
      image_name: i.image_name, image_url: i.image_url, storage_path: i.storage_path,
      caption: i.caption, display_order: n, is_visible: i.is_visible, is_cover: false,
    }))).then(handle)
    const cover = imgs.find(i => i.is_cover) || imgs[0]
    if (cover) {
      const made = await supabase.from('catalog_images').select('id')
        .eq('catalog_id', copy.id).eq('image_url', cover.image_url).limit(1).then(handle)
      if (made[0]) await setCatalogCover(made[0].id)
    }
  }
  return copy
}

export const listCatalogImages = (catalogId) =>
  supabase.from('catalog_images').select('*')
    .eq('catalog_id', catalogId).eq('is_deleted', false)
    .order('display_order', { ascending: true }).then(handle)

// อัปโหลดรูปเข้า bucket ก่อน แล้วค่อยสร้าง record — ลำดับนี้สำคัญ
// ถ้าสร้าง record ก่อนแล้วอัปโหลดพลาด จะเหลือแถวที่ชี้ไปยังรูปที่ไม่มีอยู่จริง แล้วหน้าลูกค้าจะขึ้นรูปแตก
export async function uploadCatalogImage(catalogId, file, { displayOrder, uploadedBy }) {
  if (!CATALOG_IMAGE_TYPES.includes(file.type)) throw new Error(`${file.name}: รองรับเฉพาะ JPG, PNG, WebP, PDF`)
  if (file.size > MAX_CATALOG_IMAGE_SIZE) throw new Error(`${file.name}: ไฟล์ใหญ่เกิน 10MB`)

  // Supabase Storage ปฏิเสธ key ที่มีอักขระไทย/เว้นวรรค ("Invalid key") ต้องเหลือแต่ ASCII
  const safeName = file.name.replace(/[^\w.-]/g, '_').slice(-80)
  const path = `${catalogId}/${Date.now()}-${safeName}`
  const { error: upErr } = await supabase.storage.from(CATALOG_IMAGES_BUCKET).upload(path, file, {
    contentType: file.type, upsert: false,
  })
  if (upErr) throw upErr

  const image_url = supabase.storage.from(CATALOG_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl
  try {
    const rows = await supabase.from('catalog_images').insert({
      catalog_id: catalogId, image_name: file.name.slice(0, 200), image_url, storage_path: path,
      display_order: displayOrder, uploaded_by: uploadedBy || null,
    }).select().then(handle)
    return rows[0]
  } catch (e) {
    // เขียนแถวไม่สำเร็จ = เก็บกวาดไฟล์ที่เพิ่งอัปทิ้ง ไม่ปล่อยให้เป็นไฟล์กำพร้าใน bucket
    await supabase.storage.from(CATALOG_IMAGES_BUCKET).remove([path]).then(() => {}, () => {})
    throw e
  }
}

export const updateCatalogImage = (id, patch) =>
  supabase.from('catalog_images').update(patch).eq('id', id).select().then(handle).then(r => r[0])

// soft delete ตามบรีฟ — รูปหายจากหน้าลูกค้าทันที แต่ไฟล์กับประวัติยังอยู่
// ถ้าเป็นรูปปกอยู่ ต้องปลดปกด้วย ไม่งั้น catalogs.cover_image_url จะชี้ไปยังรูปที่ถูกลบแล้ว
export async function softDeleteCatalogImage(image) {
  await supabase.from('catalog_images')
    .update({ is_deleted: true, is_cover: false }).eq('id', image.id).then(handle)
  if (image.is_cover) {
    await supabase.from('catalogs').update({ cover_image_url: null }).eq('id', image.catalog_id).then(handle)
  }
}

export const setCatalogCover = (imageId) =>
  supabase.rpc('catalog_set_cover', { p_image_id: imageId }).then(handle)

// เขียนลำดับใหม่ทั้งชุด (ส่ง id เรียงตามที่อยากให้แสดง) — atomic และซ่อมลำดับที่เลขซ้ำ/มีช่องว่างให้เอง
export const reorderCatalogImages = (catalogId, orderedIds) =>
  supabase.rpc('catalog_reorder_images', { p_catalog: catalogId, p_ids: orderedIds }).then(handle)

// ===== หน้าแคตตาล็อกสาธารณะ (ไม่ login) =====
// อ่านผ่าน Netlify Function เพราะ RLS ไม่เปิดให้ anon เลย (นโยบายเดียวกับฟอร์มลีดสาธารณะ)
export async function fetchPublicCatalog(slug) {
  const res = await fetch(`/.netlify/functions/catalog-public?slug=${encodeURIComponent(slug)}`)
  if (!res.ok) throw new Error('โหลดแคตตาล็อกไม่สำเร็จ')
  return res.json()
}

// ยิงทิ้ง ไม่ await ไม่เช็คผล — ถ้า log ล้มเหลว หน้าลูกค้าต้องยังเปิดได้ตามปกติ
export function logCatalogView(slug, source) {
  try {
    fetch('/.netlify/functions/catalog-view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, source, referrer: document.referrer || '' }),
      keepalive: true,
    }).catch(() => {})
  } catch { /* ไม่ต้องทำอะไร */ }
}

// ===== ปกหลังแคตตาล็อก =====
// ค่ากลางอยู่ใน settings ก้อนเดียว ส่วนเล่มที่อยากคุมเอง เก็บใน catalogs.back_cover
// null = ใช้ค่ากลาง (ไม่ผสมกัน — ผสมแล้วเดาไม่ออกว่าเล่มไหนโชว์อะไร)
export {
  PRESETS, COLOR_FIELDS, ALIGN_LABELS, BLOCK_LABELS, TEXT_STYLES,
  LOGO_MIN, LOGO_MAX, BACKCOVER_DEFAULTS, newBlock, lineHref, isDark,
} from './catalogBackCover'

// ค่าตั้งต้นสำหรับเล่มที่ยังไม่เคยตั้งปกหลังเอง — อ่านอย่างเดียว ไม่มีหน้าจอไหนเขียนแล้ว
// (เดิมเป็น "การตั้งค่าส่วนกลาง" ตอนนี้ผู้สร้างแต่ละเล่มดูแลปกหลังของตัวเอง)
export async function fetchCatalogBackCover() {
  const rows = await supabase.from('settings').select('value').eq('key', BACKCOVER_SETTING_KEY).then(handle)
  return mergeBackCover(parseBackCover(rows[0]?.value) || {})
}

// ปกหลังของเล่มนี้ + บอกด้วยว่ากำลังใช้ค่ากลางอยู่หรือของตัวเอง
export async function resolveCatalogBackCover(catalog) {
  const own = catalog?.back_cover
  if (own) return { cfg: mergeBackCover(own), usingShared: false }
  return { cfg: await fetchCatalogBackCover(), usingShared: true }
}

// ส่ง null = เลิกใช้ชุดของตัวเอง กลับไปใช้ค่ากลาง
export const saveCatalogOwnBackCover = (catalogId, cfg) =>
  supabase.from('catalogs')
    .update({ back_cover: cfg ? mergeBackCover(cfg) : null })
    .eq('id', catalogId).select().then(handle).then(r => r[0])

// โลโก้ที่อัปโหลดเอง (หัวแคตตาล็อกและปกหลัง) เก็บใน bucket เดียวกับรูปแคตตาล็อก แยกโฟลเดอร์ไว้
export async function uploadBackCoverLogo(file) {
  if (file.size > MAX_CATALOG_IMAGE_SIZE) throw new Error('ไฟล์ใหญ่เกิน 10MB')
  const safeName = file.name.replace(/[^\w.-]/g, '_').slice(-80)
  const path = `backcover/${Date.now()}-${safeName}`
  const { error } = await supabase.storage.from(CATALOG_IMAGES_BUCKET).upload(path, file, { contentType: file.type })
  if (error) throw error
  return supabase.storage.from(CATALOG_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl
}

// ส่งฟอร์มปกหลังเข้าท่อลีดเดิม (submit-lead ใช้ service role key เขียนตาราง leads)
// ไม่ได้ทำฟังก์ชันใหม่ เพราะการตรวจข้อมูล ตัดความยาว และยุบชื่อช่องทาง อยู่ในนั้นครบแล้ว
export async function submitCatalogLead({ name, phone, interest, catalogName, catalogSlug }) {
  const res = await fetch('/.netlify/functions/submit-lead', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subject: `ขอข้อมูลจากแคตตาล็อก ${catalogName}`.slice(0, 150),
      full_name: name,
      phone,
      interested_product: interest || null,
      source: 'แคตตาล็อกออนไลน์',
      // ใส่คำตอบของช่องที่เพิ่มเองลงในข้อความด้วย ไม่ใช่แค่ช่องสินค้าที่สนใจ
      // เพราะช่องนั้นถูกตัดที่ 200 ตัวอักษร ถ้าปกหลังมีหลายช่อง คำตอบท้ายๆ จะหายเงียบ
      // ส่วนข้อความรับได้ 1000 ตัวอักษร ทีมขายจึงเห็นครบเสมอ
      message: [`เปิดจากแคตตาล็อก "${catalogName}" (/catalog/${catalogSlug})`, interest]
        .filter(Boolean).join('\n'),
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'ส่งข้อมูลไม่สำเร็จ')
  return json
}

// ===== ตั้งค่าเอกสาร (เทมเพลตใบเสนอราคา / ใบอนุมัติชำระเงิน) =====
// เก็บเป็น JSON ก้อนเดียวคีย์ DOCUMENT_TEMPLATE ในตาราง settings (RLS: อ่านได้ทุกคนที่ล็อกอิน เขียนได้เฉพาะ admin)
// ค่าอื่นในเอกสารที่มาจากข้อมูลจริง (สินค้า ราคา ภาษี) ไม่ได้เก็บที่นี่ ยังคำนวณจากตารางเดิมเหมือนเดิม

export const TEMPLATE_CONFLICT = 'TEMPLATE_CONFLICT'

// previousRaw = ค่า DOCUMENT_TEMPLATE ที่หน้าจอโหลดมาตอนเปิด (null ถ้ายังไม่เคยบันทึก)
// ใช้ทำ compare-and-swap: อัปเดตเฉพาะตอนที่ค่าในฐานข้อมูลยังเป็นก้อนเดิมที่เราเห็น
// ถ้าแอดมินอีกคนบันทึกแซงไปก่อน แถวจะไม่ match แล้วได้ 0 rows — โยน TEMPLATE_CONFLICT ให้หน้าจอบอกผู้ใช้
// แทนที่จะทับงานของคนอื่นเงียบๆ (ก่อนหน้านี้ใช้ upsert ตรงๆ คนบันทึกทีหลังชนะเสมอโดยไม่มีใครรู้)
export async function saveDocumentTemplate(tpl, previousRaw = null) {
  const value = JSON.stringify(tpl)

  if (previousRaw == null) {
    const { error } = await supabase.from('settings').insert({ key: TEMPLATE_SETTING_KEY, value })
    // 23505 = ชนคีย์ซ้ำ แปลว่ามีคนบันทึกก้อนแรกไปแล้วระหว่างที่เราเปิดหน้าค้างไว้
    if (error) throw (error.code === '23505' ? new Error(TEMPLATE_CONFLICT) : error)
  } else {
    const { data, error } = await supabase.from('settings').update({ value })
      .eq('key', TEMPLATE_SETTING_KEY).eq('value', previousRaw).select('key')
    if (error) throw error
    if (!data || data.length === 0) throw new Error(TEMPLATE_CONFLICT)
  }

  // คีย์ COMPANY_* แบบเก่าเป็นแค่ค่าถอยกลับ ไม่ต้อง compare-and-swap — เขียนทับได้เลย
  const legacy = Object.entries(LEGACY_COMPANY_KEYS).map(([field, key]) => ({ key, value: tpl.company?.[field] ?? '' }))
  const { error: legacyError } = await supabase.from('settings').upsert(legacy, { onConflict: 'key' })
  if (legacyError) throw legacyError
  return value
}

// ลบโลโก้เก่าที่ไม่มีใครอ้างถึงแล้ว เรียกหลังบันทึกสำเร็จหรือตอนอัปโหลดทับของที่ยังไม่ได้บันทึก
// ล้มเหลวไม่เป็นไร ไฟล์ค้างใน storage ไม่กระทบการใช้งาน จึงไม่โยน error ออกไปกวนผู้ใช้
export async function deleteDocumentLogo(url) {
  const path = documentLogoPath(url, CATALOG_IMAGES_BUCKET)
  if (!path) return false
  const { error } = await supabase.storage.from(CATALOG_IMAGES_BUCKET).remove([path])
  return !error
}

export async function uploadDocumentLogo(file) {
  if (file.size > MAX_CATALOG_IMAGE_SIZE) throw new Error('ไฟล์ใหญ่เกิน 10MB')
  const safeName = file.name.replace(/[^\w.-]/g, '_').slice(-80)
  const path = `document/${Date.now()}-${safeName}`
  const { error } = await supabase.storage.from(CATALOG_IMAGES_BUCKET).upload(path, file, { contentType: file.type })
  if (error) throw error
  return supabase.storage.from(CATALOG_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl
}

// ===== สิทธิ์การมองเห็นตามตำแหน่ง =====
// ฝั่งหน้าเว็บใช้ซ่อนเมนู/คอลัมน์เพื่อไม่ให้คนเห็นของที่กดไม่ได้
// แต่ตัวที่กันข้อมูลจริงคือ RLS กับ view price_structure_public ฝั่งฐานข้อมูล
// อย่าคิดว่าซ่อนในหน้าเว็บแล้วปลอดภัย คนยิง API ตรงได้เสมอ

export { PERMISSION_GROUPS, PERMISSION_ROLES } from './permMeta'

export const fetchRolePermissions = async () => {
  const res = await supabase.from('role_permissions').select('*')
  if (res.error) {
    // ยังไม่ได้รัน schema.sql ตัวใหม่ — ให้แอปทำงานต่อด้วยสิทธิ์เดิมแทนที่จะพัง
    if (/role_permissions/.test(res.error.message || '')) return { rows: [], notReady: true }
    throw res.error
  }
  return { rows: res.data || [], notReady: false }
}

export const setRolePermission = (role, key, allowed, updatedBy) =>
  supabase.from('role_permissions')
    .upsert({ role, key, allowed, updated_by: updatedBy || null, updated_at: new Date().toISOString() },
            { onConflict: 'role,key' })
    .select().single().then(handle)

// โครงสร้างราคาแบบดูอย่างเดียว — อ่านจาก view ที่ไม่มีคอลัมน์ต้นทุนอยู่ในนิยาม
// คนที่เป็นบัญชี/แอดมินไม่ต้องใช้ทางนี้ ใช้ fetchProductCosts เหมือนเดิมเพราะต้องแก้ไขด้วย
export async function fetchPriceStructurePublic() {
  const [products, tiers] = await Promise.all([
    supabase.from('price_structure_public').select('*').order('code', { ascending: true }).then(handle),
    supabase.from('price_tiers_public').select('*').order('min_qty', { ascending: true }).then(handle),
  ])
  const tiersById = {}
  tiers.forEach(t => { (tiersById[t.product_id] ||= []).push(t) })
  return products.map(p => ({
    id: p.id, code: p.code, name: p.name, category: p.category, brand: p.brand,
    tiers: tiersById[p.id] || [],
    cost: {
      normal_selling_price: p.normal_selling_price,
      floor_price: p.floor_price,
      target_margin_percent: p.target_margin_percent,
      minimum_margin_percent: p.minimum_margin_percent,
      shipping_buffer_percent: p.shipping_buffer_percent,
      provision_buffer_percent: p.provision_buffer_percent,
      status: p.status,
      finance_remark: p.finance_remark,
    },
  }))
}
