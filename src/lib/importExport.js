import ExcelJS from 'exceljs'
import { POSITION_OPTIONS, BUSINESS_TYPE_OPTIONS, PURCHASE_REASON_OPTIONS } from './leadOptions'
import { paymentStatusLabel } from './format'

// ===== เครื่องมือกลางสำหรับอ่าน/สร้างไฟล์ Excel (.xlsx) — ใช้ร่วมกันทุกฟีเจอร์ import ในระบบ =====
// ใช้ exceljs แทน xlsx บน npm เพราะเวอร์ชันที่ติดตั้งผ่าน npm มีช่องโหว่ความปลอดภัยที่ยังไม่มีแพตช์

function cellText(cell) {
  const v = cell.value
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('')
    if (v.result != null) return String(v.result)
    if (v.text != null) return String(v.text)
    return ''
  }
  return String(v).trim()
}

// อ่านไฟล์ .xlsx เป็น array ของ object {label: value} โดยใช้แถวแรกของ sheet แรกเป็นหัวคอลัมน์
// sheetName (ไม่บังคับ): ชื่อชีตที่ต้องการอ่าน — ใช้กับ template ที่มีหลายชีต เช่นมีชีตวิธีกรอกแถมมาด้วย
// ถ้าไม่ระบุหรือหาไม่เจอ ถอยไปใช้ชีตแรกที่ไม่ได้ซ่อน (ชีต Lists ที่เก็บตัวเลือก dropdown ถูกซ่อนไว้ ต้องไม่โดนอ่าน)
export async function readExcelRows(file, sheetName) {
  const buffer = await file.arrayBuffer()
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  const visible = workbook.worksheets.filter(w => w.state !== 'veryHidden' && w.state !== 'hidden')
  const sheet = (sheetName && workbook.getWorksheet(sheetName)) || visible[0] || workbook.worksheets[0]
  if (!sheet) return []

  const headers = {} // colNumber -> label
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => { headers[colNumber] = cellText(cell) })

  const rows = []
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r)
    const obj = {}
    let hasValue = false
    Object.entries(headers).forEach(([colNumber, label]) => {
      if (!label) return
      const text = cellText(row.getCell(Number(colNumber)))
      if (text) hasValue = true
      obj[label] = text
    })
    if (hasValue) rows.push(obj)
  }
  return rows
}

const TEMPLATE_DROPDOWN_ROWS = 500 // จำนวนแถวที่ใส่ dropdown ให้ล่วงหน้าในคอลัมน์ที่มีตัวเลือก

// เขียนตัวเลือกไว้ในชีตซ่อนอีกชีตหนึ่ง ใช้เป็นแหล่งข้อมูลของ dropdown ในชีตหลัก
// (ใส่ตัวเลือกตรงๆ ในสูตร data validation จะพังถ้ารายการยาว/เยอะเกิน 255 ตัวอักษรรวมกัน เช่นรายชื่อบริษัท)
function addDropdownListsSheet(workbook, dropdowns) {
  const keys = Object.keys(dropdowns).filter(k => dropdowns[k]?.length)
  if (!keys.length) return {}
  const listSheet = workbook.addWorksheet('Lists')
  listSheet.state = 'veryHidden'
  const refs = {}
  keys.forEach((key, i) => {
    const values = dropdowns[key]
    const col = listSheet.getColumn(i + 1)
    values.forEach((v, r) => { listSheet.getCell(r + 1, i + 1).value = v })
    refs[key] = `Lists!$${col.letter}$1:$${col.letter}$${values.length}`
  })
  return refs
}

// สร้างไฟล์ Excel template (แถวหัวคอลัมน์ตัวหนา + ตัวอย่าง 1 แถว) แล้วดาวน์โหลดให้ผู้ใช้
// dropdowns (ไม่บังคับ): { columnKey: [ตัวเลือก, ...] } — คอลัมน์ที่ระบุจะมี dropdown ให้เลือกในไฟล์ Excel เลย ไม่ต้องพิมพ์เอง
export async function downloadExcelTemplate(columns, exampleRow, filename, dropdowns = {}) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Template')
  sheet.columns = columns.map(c => ({ header: c.label, key: c.key, width: 24 }))
  sheet.getRow(1).font = { bold: true }
  sheet.addRow(exampleRow)

  const refs = addDropdownListsSheet(workbook, dropdowns)
  columns.forEach((c, idx) => {
    const ref = refs[c.key]
    if (!ref) return
    const colNumber = idx + 1
    for (let row = 2; row <= TEMPLATE_DROPDOWN_ROWS; row++) {
      sheet.getCell(row, colNumber).dataValidation = { type: 'list', allowBlank: true, formulae: [ref] }
    }
  })

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// สร้างไฟล์ Excel จากข้อมูลที่มีอยู่แล้วในระบบแล้วดาวน์โหลดให้ผู้ใช้ (ตรงข้ามกับ downloadExcelTemplate ที่สร้างไฟล์เปล่าให้กรอก)
// columns: [{ key, label }] ใช้ key ดึงค่าจาก rows แต่ละแถว, label เป็นหัวคอลัมน์
export async function exportRowsToExcel(columns, rows, filename) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Data')
  sheet.columns = columns.map(c => ({ header: c.label, key: c.key, width: 24 }))
  sheet.getRow(1).font = { bold: true }
  rows.forEach(row => sheet.addRow(columns.reduce((o, c) => ({ ...o, [c.key]: row[c.key] ?? '' }), {})))

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// ===== นำเข้าบริษัทลูกค้าจากไฟล์ Excel =====
export const COMPANY_IMPORT_COLUMNS = [
  { key: 'name', label: 'ชื่อบริษัท', required: true },
  { key: 'customer_type', label: 'ประเภทลูกค้า' },
  { key: 'industry', label: 'อุตสาหกรรม' },
  { key: 'phone', label: 'โทรศัพท์' },
  { key: 'email', label: 'อีเมล' },
  { key: 'website', label: 'เว็บไซต์' },
  { key: 'address', label: 'ที่อยู่' },
  { key: 'tax_id', label: 'เลขประจำตัวผู้เสียภาษี' },
  { key: 'status', label: 'สถานะ' },
  { key: 'owner', label: 'ผู้รับผิดชอบ' },
  { key: 'lead_source', label: 'ที่มา' },
  { key: 'note', label: 'หมายเหตุ' },
]

const COMPANY_EXAMPLE_ROW = {
  name: 'บริษัท ตัวอย่าง จำกัด', customer_type: 'นิติบุคคล/บริษัท', industry: 'เทคโนโลยี', phone: '02-xxx-xxxx',
  email: 'contact@example.com', website: 'https://www.example.com', address: 'ที่อยู่ตัวอย่าง', tax_id: '0-0000-00000-00-0',
  status: 'Active', owner: 'ชื่อผู้รับผิดชอบ', lead_source: '', note: ''
}

// picklists: { industries, statuses, leadSources, customerTypes } — รายการตัวเลือกปัจจุบันจากระบบ (ดึงมาจาก usePicklists ตอนเรียก)
export const downloadCompanyTemplate = (picklists = {}) =>
  downloadExcelTemplate(COMPANY_IMPORT_COLUMNS, COMPANY_EXAMPLE_ROW, 'template_นำเข้าบริษัทลูกค้า.xlsx', {
    customer_type: picklists.customerTypes, industry: picklists.industries, status: picklists.statuses, lead_source: picklists.leadSources
  })

// existingNames: Map ของชื่อบริษัท (normalize เป็นตัวพิมพ์เล็ก+ตัดช่องว่าง) -> id บริษัทที่มีอยู่แล้วในระบบ ใช้ตรวจชื่อซ้ำ
// คืนค่า { validRows, invalidRows, duplicateRows } — invalidRows มี { row, errors, data } สำหรับแสดงผลพรีวิว
// duplicateRows คือแถวที่ชื่อซ้ำกับบริษัทที่มีอยู่แล้ว (ไม่ใช่ error แต่ต้องให้ผู้อัปโหลดเลือกว่าจะสร้างใหม่หรืออัปเดตทับของเดิม)
export async function parseCompanyImportFile(file, existingNames = new Map()) {
  const rawRows = await readExcelRows(file)
  const labelToKey = {}
  COMPANY_IMPORT_COLUMNS.forEach(c => { labelToKey[c.label] = c.key })

  const seenInFile = new Set()
  const validRows = []
  const invalidRows = []
  const duplicateRows = []
  rawRows.forEach((raw, i) => {
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const key = labelToKey[label.trim()]
      if (key) row[key] = (value || '').trim()
    })
    const errors = []
    if (!row.name) errors.push('กรุณากรอกชื่อบริษัท')
    const normName = (row.name || '').toLowerCase()
    if (row.name && seenInFile.has(normName)) errors.push('ชื่อบริษัทซ้ำกันในไฟล์นี้')
    if (row.name) seenInFile.add(normName)
    if (errors.length) { invalidRows.push({ row: i + 2, errors, data: row }); return }
    const existingId = existingNames.get(normName)
    if (existingId) duplicateRows.push({ row: i + 2, data: row, existingId, action: null })
    else validRows.push(row)
  })
  return { validRows, invalidRows, duplicateRows }
}

// ส่งออกเฉพาะแถวที่มีปัญหา (ชื่อขาด/ซ้ำในไฟล์/ซ้ำกับข้อมูลเดิม) เป็นไฟล์ Excel ให้ผู้อัปโหลดตรวจสอบ
export const exportCompanyImportIssues = (invalidRows, duplicateRows) => {
  const columns = [...COMPANY_IMPORT_COLUMNS, { key: '_issue', label: 'ปัญหา' }]
  const rows = [
    ...invalidRows.map(r => ({ ...r.data, _issue: r.errors.join(', ') })),
    ...duplicateRows.map(r => ({ ...r.data, _issue: 'ชื่อบริษัทนี้มีอยู่แล้วในระบบ' }))
  ]
  return exportRowsToExcel(columns, rows, 'รายการที่มีปัญหา_นำเข้าบริษัทลูกค้า.xlsx')
}

// ===== นำเข้าสินค้าจากไฟล์ Excel =====
export const PRODUCT_IMPORT_COLUMNS = [
  { key: 'code', label: 'รหัสสินค้า', required: true },
  { key: 'name', label: 'ชื่อสินค้า', required: true },
]

const PRODUCT_EXAMPLE_ROW = { code: 'SKU-001', name: 'ชื่อสินค้าตัวอย่าง' }

export const downloadProductTemplate = () =>
  downloadExcelTemplate(PRODUCT_IMPORT_COLUMNS, PRODUCT_EXAMPLE_ROW, 'template_นำเข้าสินค้า.xlsx')

// existingCodes: Set ของรหัสสินค้าที่มีอยู่แล้วในระบบ (normalize แล้ว เป็นตัวพิมพ์เล็ก) ใช้กันเพิ่มรหัสซ้ำ
export async function parseProductImportFile(file, existingCodes) {
  const rawRows = await readExcelRows(file)
  const labelToKey = {}
  PRODUCT_IMPORT_COLUMNS.forEach(c => { labelToKey[c.label] = c.key })

  const seenInFile = new Set()
  const validRows = []
  const invalidRows = []
  rawRows.forEach((raw, i) => {
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const key = labelToKey[label.trim()]
      if (key) row[key] = (value || '').trim()
    })
    const errors = []
    if (!row.code) errors.push('กรุณากรอกรหัสสินค้า')
    if (!row.name) errors.push('กรุณากรอกชื่อสินค้า')
    const normCode = (row.code || '').toLowerCase()
    if (row.code && existingCodes.has(normCode)) errors.push('รหัสสินค้านี้มีอยู่แล้วในระบบ')
    if (row.code && seenInFile.has(normCode)) errors.push('รหัสสินค้าซ้ำกันในไฟล์นี้')
    if (row.code) seenInFile.add(normCode)
    if (errors.length) invalidRows.push({ row: i + 2, errors, data: row })
    else validRows.push(row)
  })
  return { validRows, invalidRows }
}

// ===== ส่งออกสินค้าเป็นไฟล์ Excel =====
const PRODUCT_EXPORT_COLUMNS = [
  { key: 'code', label: 'รหัสสินค้า' },
  { key: 'name', label: 'ชื่อสินค้า' },
  { key: 'created_at', label: 'วันที่เพิ่ม' },
]

export const exportProductsToExcel = (rows) =>
  exportRowsToExcel(PRODUCT_EXPORT_COLUMNS, rows.map(r => ({ ...r, created_at: (r.created_at || '').slice(0, 10) })), 'สินค้า.xlsx')

// ===== ส่งออกลีด/ผู้ติดต่อเป็นไฟล์ Excel =====
const LEAD_EXPORT_COLUMNS = [
  { key: 'subject', label: 'หัวข้อ' },
  { key: 'full_name', label: 'ชื่อ-นามสกุล' },
  { key: 'phone', label: 'โทรศัพท์' },
  { key: 'email', label: 'อีเมล' },
  { key: 'position', label: 'ตำแหน่ง' },
  { key: 'business_type', label: 'ประเภทธุรกิจ' },
  { key: 'appliance_interest', label: 'สนใจเครื่องใช้ไฟฟ้า' },
  { key: 'purchase_reason', label: 'เหตุผลในการซื้อ' },
  { key: 'message', label: 'ข้อความเพิ่มเติม' },
  { key: 'source', label: 'ที่มา' },
  { key: 'status', label: 'สถานะ' },
  { key: 'created_at', label: 'วันที่' },
  // สรุปประวัติการติดต่อไว้ในแถวเดียวกับผู้ติดต่อด้วย — เปิดชีตแรกก็เห็นครบ ไม่ต้องไปไล่จับคู่กับชีตที่สองเอง
  { key: 'activity_count', label: 'จำนวนครั้งที่ติดต่อ' },
  { key: 'last_activity_date', label: 'ติดต่อล่าสุด' },
  { key: 'activity_log', label: 'ประวัติการติดต่อ' },
]

// ประวัติการติดต่อ (activities ที่ผูกกับ lead_id) — ใส่เป็นชีตที่สองในไฟล์เดียวกัน ให้ดูควบคู่กับข้อมูลผู้ติดต่อได้เลย
const LEAD_HISTORY_COLUMNS = [
  { key: 'lead_full_name', label: 'ชื่อผู้ติดต่อ' },
  { key: 'lead_phone', label: 'โทรศัพท์' },
  { key: 'type', label: 'ประเภทการติดต่อ' },
  { key: 'activity_date', label: 'วันที่' },
  { key: 'subject', label: 'หัวข้อ' },
  { key: 'detail', label: 'รายละเอียด' },
  { key: 'recorded_by', label: 'ผู้บันทึก' },
]

export async function exportLeadsToExcel(rows, history = []) {
  const workbook = new ExcelJS.Workbook()

  // จัดกลุ่มประวัติตามผู้ติดต่อไว้ก่อน ใช้ทั้งสรุปในชีตแรกและรายละเอียดในชีตที่สอง
  const historyByLead = new Map()
  history.forEach(a => {
    if (!historyByLead.has(a.lead_id)) historyByLead.set(a.lead_id, [])
    historyByLead.get(a.lead_id).push(a)
  })
  historyByLead.forEach(list => list.sort((a, b) => String(b.activity_date || '').localeCompare(String(a.activity_date || ''))))

  const leadSheet = workbook.addWorksheet('ผู้ติดต่อ')
  leadSheet.columns = LEAD_EXPORT_COLUMNS.map(c => ({
    header: c.label, key: c.key, width: c.key === 'activity_log' ? 60 : 24
  }))
  leadSheet.getRow(1).font = { bold: true }
  rows.forEach(r => {
    const acts = historyByLead.get(r.id) || []
    const row = {
      ...r,
      created_at: (r.created_at || '').slice(0, 10),
      appliance_interest: r.appliance_interest?.length ? r.appliance_interest.join(', ') : (r.interested_product || ''),
      activity_count: acts.length,
      last_activity_date: (acts[0]?.activity_date || '').slice(0, 10),
      activity_log: acts.map(a => [
        (a.activity_date || '').slice(0, 10),
        a.type,
        a.subject,
        a.detail,
        a.recorded_by ? `โดย ${a.recorded_by}` : ''
      ].filter(Boolean).join(' · ')).join('\n'),
    }
    const added = leadSheet.addRow(LEAD_EXPORT_COLUMNS.reduce((o, c) => ({ ...o, [c.key]: row[c.key] ?? '' }), {}))
    // ประวัติหลายบรรทัดในช่องเดียว ต้องเปิด wrap ไม่งั้นเห็นบรรทัดแรกบรรทัดเดียว
    if (acts.length) added.getCell('activity_log').alignment = { wrapText: true, vertical: 'top' }
  })

  const leadById = new Map(rows.map(r => [r.id, r]))
  const historySheet = workbook.addWorksheet('ประวัติการติดต่อ')
  historySheet.columns = LEAD_HISTORY_COLUMNS.map(c => ({ header: c.label, key: c.key, width: 24 }))
  historySheet.getRow(1).font = { bold: true }
  history.forEach(a => {
    const lead = leadById.get(a.lead_id)
    const row = {
      ...a,
      lead_full_name: lead?.full_name || '',
      lead_phone: lead?.phone || '',
      activity_date: (a.activity_date || '').slice(0, 10),
    }
    historySheet.addRow(LEAD_HISTORY_COLUMNS.reduce((o, c) => ({ ...o, [c.key]: row[c.key] ?? '' }), {}))
  })

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'ผู้ติดต่อ.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}

// ===== ส่งออกออเดอร์เป็นไฟล์ Excel =====
const ORDER_EXPORT_COLUMNS = [
  { key: 'order_no', label: 'เลขออเดอร์' },
  { key: 'quot_no', label: 'เลขใบเสนอราคา' },
  { key: 'customer_name', label: 'บริษัท' },
  { key: 'value', label: 'ยอดรวม' },
  { key: 'sales_name', label: 'เซลล์' },
  { key: 'created_at', label: 'วันที่สร้าง' },
  { key: 'status', label: 'สถานะ' },
]

export const exportOrdersToExcel = (rows) =>
  exportRowsToExcel(ORDER_EXPORT_COLUMNS, rows.map(r => ({
    ...r,
    customer_name: r.customer_name || r.company?.name || '',
    created_at: (r.created_at || '').slice(0, 10),
    status: r.status === 'Active' ? 'ใช้งานอยู่' : (r.status === 'Cancelled' ? 'ยกเลิกแล้ว' : (r.status || '')),
  })), 'ออเดอร์.xlsx')

// ===== ส่งออกคำขอตรวจยอดเป็นไฟล์ Excel (ใช้ทั้งหน้าคำขอตรวจยอดของเซลล์ และหน้าตรวจสอบยอดโอนของบัญชี) =====
// บัญชีเอาไฟล์นี้ไปแมทช์กับระบบบัญชีภายหลังได้ — มีทั้งเลขคำขอ/เลขอนุมัติ/เลขอ้างอิงบัญชี/เลขออเดอร์
const PAYMENT_EXPORT_COLUMNS = [
  { key: 'pr_no', label: 'เลขคำขอ' },
  { key: 'request_date', label: 'วันที่คำขอ' },
  { key: 'customer_name', label: 'ลูกค้า' },
  { key: 'credit_type', label: 'ประเภทลูกค้า' },
  { key: 'payment_type', label: 'ประเภทการชำระ' },
  { key: 'po_reference', label: 'เลขที่ PO' },
  { key: 'total_amount', label: 'ยอดรวม (รวม VAT)' },
  { key: 'status_label', label: 'สถานะ' },
  { key: 'requested_by_name', label: 'ผู้ส่งคำขอ' },
  { key: 'finance_reviewer_name', label: 'ผู้อนุมัติ' },
  { key: 'finance_ref_no', label: 'เลขอ้างอิงบัญชี' },
  { key: 'approval_ref_no', label: 'เลขอนุมัติระบบ' },
  { key: 'finance_remark', label: 'หมายเหตุบัญชี' },
  { key: 'order_no', label: 'เลขออเดอร์' },
  { key: 'created_at', label: 'สร้างเมื่อ' },
]

// ===== ส่งออกดีลจากป็อปอัปสรุปราย วัน/สัปดาห์/เดือน/ปี ในหน้าดีลการขาย เป็นไฟล์ Excel (เอาไปวิเคราะห์ต่อ) =====
const DEAL_EXPORT_COLUMNS = [
  { key: 'period', label: 'ช่วงเวลา' },
  { key: 'name', label: 'ดีล' },
  { key: 'company', label: 'บริษัท' },
  { key: 'stage', label: 'Stage' },
  { key: 'date', label: 'วันที่' },
  { key: 'value', label: 'มูลค่า' },
  { key: 'owner', label: 'ผู้รับผิดชอบ' },
]

export const exportDealsToExcel = (rows, filename = 'ดีล.xlsx') =>
  exportRowsToExcel(DEAL_EXPORT_COLUMNS, rows, filename)

export const exportPaymentRequestsToExcel = (rows, filename = 'คำขอตรวจยอด.xlsx') =>
  exportRowsToExcel(PAYMENT_EXPORT_COLUMNS, rows.map(r => ({
    ...r,
    customer_name: r.customer_name || r.company?.name || '',
    request_date: (r.request_date || '').slice(0, 10),
    total_amount: Number(r.total_amount || 0),
    status_label: paymentStatusLabel(r.status),
    order_no: r.order_no || r.order?.order_no || '',
    created_at: (r.created_at || '').slice(0, 10),
  })), filename)

// ===== นำเข้าผู้ติดต่อ/ลีดจากไฟล์ Excel =====
export const LEAD_IMPORT_COLUMNS = [
  { key: 'subject', label: 'หัวข้อ', required: true },
  { key: 'full_name', label: 'ชื่อ-นามสกุล', required: true },
  { key: 'phone', label: 'โทรศัพท์', required: true },
  { key: 'email', label: 'อีเมล' },
  { key: 'position', label: 'ตำแหน่ง' },
  { key: 'business_type', label: 'ประเภทธุรกิจ' },
  { key: 'appliance_interest', label: 'สนใจเครื่องใช้ไฟฟ้า (คั่นด้วยจุลภาคถ้ามีหลายอย่าง)' },
  { key: 'purchase_reason', label: 'เหตุผลในการซื้อ' },
  { key: 'message', label: 'ข้อความเพิ่มเติม' },
  { key: 'source', label: 'ที่มา' },
]

const LEAD_EXAMPLE_ROW = {
  subject: 'สอบถามราคาตู้แช่แข็ง', full_name: 'สมชาย ใจดี', phone: '08x-xxx-xxxx', email: 'somchai@example.com',
  position: 'เจ้าของกิจการ', business_type: 'ร้านอาหาร / คาเฟ่', appliance_interest: 'ตู้แช่แข็ง, ตู้เย็น',
  purchase_reason: 'สำหรับธุรกิจ', message: '', source: 'เว็บไซต์'
}

// ใช้ตัวเลือกชุดเดียวกับฟอร์มสาธารณะ (leadOptions.js) เป็น dropdown ในไฟล์ template — ไม่ใส่ dropdown ให้ "สนใจเครื่องใช้ไฟฟ้า" เพราะเป็นช่องกรอกได้หลายค่าคั่นด้วยจุลภาค
export const downloadLeadTemplate = () =>
  downloadExcelTemplate(LEAD_IMPORT_COLUMNS, LEAD_EXAMPLE_ROW, 'template_นำเข้าผู้ติดต่อ.xlsx', {
    position: POSITION_OPTIONS, business_type: BUSINESS_TYPE_OPTIONS, purchase_reason: PURCHASE_REASON_OPTIONS
  })

// ไม่เช็คซ้ำกับข้อมูลเดิม (ต่างจากบริษัท/สินค้า) เพราะลีดหลายรายการมาจากคนเดียวกัน/เบอร์เดียวกันได้ตามปกติ (ติดต่อมาหลายครั้ง)
export async function parseLeadImportFile(file) {
  const rawRows = await readExcelRows(file)
  const labelToKey = {}
  LEAD_IMPORT_COLUMNS.forEach(c => { labelToKey[c.label] = c.key })

  const validRows = []
  const invalidRows = []
  rawRows.forEach((raw, i) => {
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const key = labelToKey[label.trim()]
      if (key) row[key] = (value || '').trim()
    })
    const errors = []
    if (!row.subject) errors.push('กรุณากรอกหัวข้อ')
    if (!row.full_name) errors.push('กรุณากรอกชื่อ-นามสกุล')
    if (!row.phone) errors.push('กรุณากรอกโทรศัพท์')
    if (errors.length) { invalidRows.push({ row: i + 2, errors, data: row }); return }
    validRows.push({
      ...row,
      appliance_interest: row.appliance_interest ? row.appliance_interest.split(',').map(s => s.trim()).filter(Boolean) : [],
      status: 'ใหม่'
    })
  })
  return { validRows, invalidRows }
}

// ===== ส่งออกประวัติการเช็คราคาเป็นไฟล์ Excel =====
// คอลัมน์ "กำไรรวม" ใส่ให้เฉพาะบัญชี/แอดมิน — ไฟล์ที่เซลล์ดาวน์โหลดจะไม่มีตัวเลขที่ย้อนหาต้นทุนได้
const PRICE_CHECK_EXPORT_COLUMNS = [
  { key: 'check_no', label: 'เลขที่' },
  { key: 'created_at', label: 'วันที่' },
  { key: 'product_code', label: 'รหัสสินค้า' },
  { key: 'product_name', label: 'ชื่อสินค้า' },
  { key: 'quantity', label: 'จำนวน' },
  { key: 'offer_price', label: 'ราคาที่เสนอ/ชิ้น' },
  { key: 'shipping_cost', label: 'ค่าขนส่ง' },
  { key: 'net_sales', label: 'ยอดขายรวม' },
  { key: 'shipping_buffer', label: 'Shipping Buffer' },
  { key: 'provision_buffer', label: 'Provision Buffer' },
  { key: 'margin_percent', label: 'Margin (%)' },
  { key: 'auto_tier', label: 'Tier' },
  { key: 'price_status', label: 'สถานะ' },
  { key: 'floor_price', label: 'Floor Price' },
  { key: 'suggested_min_price', label: 'ราคาแนะนำขั้นต่ำ' },
  { key: 'recommendation', label: 'คำแนะนำ' },
  { key: 'option_label', label: 'ตัวเลือก' },
  { key: 'note', label: 'หมายเหตุ' },
  { key: 'created_by_name', label: 'ผู้เช็ค' },
]

export const exportPriceChecksToExcel = (rows, includeProfit = false) => {
  const columns = includeProfit
    ? [...PRICE_CHECK_EXPORT_COLUMNS.slice(0, 10), { key: 'total_profit', label: 'กำไรรวม' }, ...PRICE_CHECK_EXPORT_COLUMNS.slice(10)]
    : PRICE_CHECK_EXPORT_COLUMNS
  return exportRowsToExcel(columns, rows.map(r => ({
    ...r,
    created_at: (r.created_at || '').slice(0, 10)
  })), 'ประวัติเช็คราคา.xlsx')
}

// ===== นำเข้าต้นทุนสินค้าจากไฟล์ Excel (บัญชี/แอดมินเท่านั้น) =====
// Template ถูกเติมรหัส+ชื่อสินค้าทุกตัวมาให้แล้ว บัญชีแค่กรอกตัวเลขลงในแถวที่ต้องการ ไม่ต้องพิมพ์รหัสเอง
// Shipping/Provision Buffer และค่าขนส่งมาตรฐาน ไม่มีในไฟล์ — ใช้ค่ากลางจากหน้า "ต้นทุนสินค้า" (ตั้งรายตัวได้ในป็อปอัปแก้ไข)
// required/hint/example ใช้สร้างชีต "วิธีกรอก" ในไฟล์ template ให้บัญชีอ่านได้ในไฟล์เลย ไม่ต้องกลับมาถามในระบบ
export const PRODUCT_COST_IMPORT_COLUMNS = [
  {
    key: 'code', label: 'รหัสสินค้า', locked: true,
    required: 'ระบบเติมให้', example: 'SKU-001',
    hint: 'ห้ามแก้ — ระบบใช้ช่องนี้จับคู่กับสินค้าในระบบ ถ้าแก้แล้วไม่ตรงจะนำเข้าไม่ได้',
  },
  {
    // ใส่มาให้อ่านประกอบเท่านั้น ตอนนำเข้าไม่ได้ใช้
    key: 'name', label: 'ชื่อสินค้า', locked: true,
    required: 'ระบบเติมให้', example: 'ตู้เย็น 2 ประตู 15 คิว',
    hint: 'ไว้ดูว่ากรอกถูกตัวไหม ตอนนำเข้าระบบไม่ได้ใช้ช่องนี้',
  },
  {
    key: 'normal_selling_price', label: 'ราคาขายปกติ', numeric: true,
    required: 'ไม่บังคับ', example: '2390',
    hint: 'ราคาที่ขายทั่วไป โชว์ให้เซลล์เห็นเป็นตัวเทียบ ไม่ได้เอาไปคำนวณ Margin',
  },
  {
    key: 'target_margin_percent', label: 'Margin เป้าหมาย (%)', numeric: true,
    required: 'ควรกรอก', example: '20',
    hint: 'Margin ที่คำนวณได้ถึงค่านี้ = "ผ่าน / ขายได้" — ถ้าเว้นว่างระบบถือเป็น 0 แทบทุกราคาจะขึ้นว่าผ่าน',
  },
  {
    key: 'minimum_margin_percent', label: 'Margin ขั้นต่ำ (%)', numeric: true,
    required: 'ควรกรอก', example: '12',
    hint: 'ต่ำกว่าเป้าหมายแต่ยังถึงค่านี้ = "ขายได้ แต่ Margin ต่ำ" / ต่ำกว่าค่านี้ = "ต่ำกว่าเกณฑ์" ต้องคุยหัวหน้า',
  },
  {
    key: 'floor_price', label: 'Floor Price', numeric: true,
    required: 'ควรกรอก', example: '2150',
    hint: 'ราคาต่อชิ้นต่ำสุดที่ยอมได้ เซลล์เสนอต่ำกว่านี้ = "ไม่ควรขาย" ทันที — เว้นว่างระบบถือเป็น 0 คือไม่มีเพดานล่าง',
  },
  {
    key: 'category', label: 'หมวดหมู่สินค้า',
    required: 'ไม่บังคับ', example: 'ตู้เย็น',
    hint: 'ข้อความอิสระ ใช้จัดกลุ่มสินค้าเวลาดูรายการ',
  },
  // ===== ขั้นบันไดส่วนลด — เติมเกณฑ์มาตรฐานมาให้แล้ว แก้ทับได้ ถ้าลบทิ้งระบบจะใช้ค่ามาตรฐานแทน =====
  {
    key: 'tier_1', label: 'ส่วนลด 1-3 ตัว (%)', numeric: true, tierQty: 1,
    required: 'ไม่บังคับ', example: '0',
    hint: 'ซื้อ 1-3 ตัว ลดได้กี่ % — 0 คือให้ใช้ราคาขายปกติ',
  },
  {
    key: 'tier_4', label: 'ส่วนลด 4+ ตัว (%)', numeric: true, tierQty: 4,
    required: 'ไม่บังคับ', example: '2.5',
    hint: 'ตั้งแต่ 4 ตัวขึ้นไป (มากกว่า 3 ตัว)',
  },
  {
    key: 'tier_11', label: 'ส่วนลด 11+ ตัว (%)', numeric: true, tierQty: 11,
    required: 'ไม่บังคับ', example: '5',
    hint: 'ตั้งแต่ 11 ตัวขึ้นไป (มากกว่า 10 ตัว)',
  },
  {
    key: 'tier_31', label: 'ส่วนลด 31+ ตัว (%)', numeric: true, tierQty: 31,
    required: 'ไม่บังคับ', example: '7',
    hint: 'ตั้งแต่ 31 ตัวขึ้นไป (มากกว่า 30 ตัว)',
  },
  {
    key: 'tier_51', label: 'ส่วนลด 51+ ตัว (%)', numeric: true, tierQty: 51,
    required: 'ไม่บังคับ', example: '10',
    hint: 'ตั้งแต่ 51 ตัวขึ้นไป (มากกว่า 50 ตัว)',
  },
  {
    key: 'tier_101', label: 'ส่วนลด 101+ ตัว (%)', numeric: true, tierQty: 101,
    required: 'ไม่บังคับ', example: '12',
    hint: 'ตั้งแต่ 101 ตัวขึ้นไป (มากกว่า 100 ตัว)',
  },
  {
    key: 'special_discount_percent', label: 'เพดานส่วนลดพิเศษ (%)', numeric: true,
    required: 'ไม่บังคับ', example: '15',
    hint: 'ส่วนลดสูงสุดที่ยอมให้ได้ ขอเกินขั้นแต่ไม่เกินเพดานนี้ = เช็คกับหัวหน้า / เกินเพดาน = ต้องคุยหัวหน้า',
  },
]

// เกณฑ์มาตรฐานของบริษัท ใช้เติมใน template และเป็นค่าตั้งต้นเมื่อช่องนั้นถูกเว้นว่าง
const TIER_COLUMNS = PRODUCT_COST_IMPORT_COLUMNS.filter(c => c.tierQty)
const STANDARD_TIER_DISCOUNT = { 1: 0, 4: 2.5, 11: 5, 31: 7, 51: 10, 101: 12 }
const STANDARD_SPECIAL = 15

// ใช้ตัดสินว่าแถวไหน "ยังไม่ได้กรอก" แล้วข้ามไป
// นับเฉพาะช่องต้นทุน/ราคา ไม่รวมรหัส-ชื่อที่เติมมาให้ และไม่รวมขั้นบันได/เพดานส่วนลด
// เพราะสองอย่างหลังถูกเติมค่ามาตรฐานมาให้ทุกแถวอยู่แล้ว ถ้านับด้วยจะไม่มีแถวไหน "ว่าง" เลย
const COST_FILLABLE_KEYS = PRODUCT_COST_IMPORT_COLUMNS
  .filter(c => !c.locked && !c.tierQty && c.key !== 'special_discount_percent')
  .map(c => c.key)

// เขียนชีต "วิธีกรอก" — อธิบายทีละช่อง + สูตรที่ระบบใช้ + เกณฑ์ตัดสินสถานะ
// settings: [{ key, value }] จาก margin_settings เอามาโชว์ค่า buffer จริงที่ใช้อยู่ ไม่ใช่เลขที่ hardcode ไว้ในคำอธิบาย
function addCostHowToSheet(workbook, settings = []) {
  const val = (k, fallback) => settings.find(s => s.key === k)?.value ?? fallback
  const ship = val('shipping_buffer_percent', '2')
  const prov = val('provision_buffer_percent', '2')
  const defShip = val('default_shipping_cost', '0')

  const sheet = workbook.addWorksheet('วิธีกรอก')
  sheet.columns = [{ width: 22 }, { width: 14 }, { width: 78 }, { width: 16 }]

  const title = (text) => {
    const r = sheet.addRow([text])
    r.font = { bold: true, size: 12, color: { argb: 'FF1B315E' } }
    sheet.addRow([])
  }
  const line = (text) => sheet.addRow([text])

  title('วิธีกรอกไฟล์นำเข้าโครงสร้างราคา')
  line('• กรอกเฉพาะแถวของสินค้าที่ต้องการ แถวไหนปล่อยว่างทั้งแถวระบบจะข้ามให้ ไม่ขึ้นเป็นข้อผิดพลาด')
  line('• แถวที่กรอกจะเขียนทับค่าเดิมของสินค้านั้น (ค่าที่เห็นอยู่ในไฟล์คือค่าปัจจุบันในระบบ แก้ทับได้เลย)')
  line('• กรอกเป็นตัวเลขล้วน ไม่ต้องใส่ลูกน้ำ ไม่ต้องใส่คำว่าบาท และไม่ต้องใส่เครื่องหมาย %')
  line('• คอลัมน์พื้นเทา (รหัสสินค้า / ชื่อสินค้า) ห้ามแก้ ระบบใช้จับคู่กับสินค้าในระบบ')
  line('• ไฟล์นี้ไม่มีช่องต้นทุน — ต้นทุนแก้ที่หน้า "ต้นทุนสินค้า" ที่เดียว เพราะต้องระบุวันที่เริ่มมีผลด้วยเสมอ')
  sheet.addRow([])

  title('แต่ละช่องกรอกอย่างไร')
  const head = sheet.addRow(['ช่อง', 'ต้องกรอกไหม', 'กรอกอย่างไร', 'ตัวอย่าง'])
  head.font = { bold: true }
  head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F6' } } })
  PRODUCT_COST_IMPORT_COLUMNS.forEach(c => {
    const r = sheet.addRow([c.label, c.required || '', c.hint || '', c.example || ''])
    r.getCell(3).alignment = { wrapText: true, vertical: 'top' }
    r.getCell(1).font = { bold: true }
  })
  sheet.addRow([])

  title('สูตรที่ระบบใช้คำนวณ')
  line('ยอดขายรวม       = ราคาที่เซลล์เสนอ × จำนวน')
  line(`Shipping Buffer  = ยอดขายรวม × ${ship}%`)
  line(`Provision Buffer = ยอดขายรวม × ${prov}%`)
  line('ต้นทุนรวม        = (ต้นทุน/ชิ้น × จำนวน) + ค่าขนส่งจริง + Shipping Buffer + Provision Buffer')
  line('กำไร             = ยอดขายรวม − ต้นทุนรวม')
  line('Margin (%)       = กำไร ÷ ยอดขายรวม × 100')
  sheet.addRow([])
  line(`หมายเหตุ: ค่าขนส่งจริงเซลล์เป็นคนกรอกตอนเช็คราคา ถ้าไม่กรอกระบบใช้ค่ามาตรฐาน ${defShip} บาท`)
  line('ค่า Buffer และค่าขนส่งมาตรฐานไม่มีในไฟล์นี้ ใช้ค่ากลางของระบบ ถ้าสินค้าตัวไหนต้องใช้ค่าเฉพาะ ตั้งได้ที่ปุ่ม "แก้ไข" ในหน้าโครงสร้างราคา')
  sheet.addRow([])

  title('ขั้นบันไดส่วนลดทำงานอย่างไร')
  line('• ระบบดูจำนวนที่เซลล์กรอก แล้วหยิบขั้นที่ "จำนวนตั้งแต่" มากที่สุดที่ยังไม่เกินจำนวนนั้น')
  line('  เช่นกรอก 80 ตัว → เข้าขั้น 51+ ส่วนลด 10%')
  line('• ส่วนลดคิดจากราคาขายปกติ ดังนั้นสินค้าต้องมีราคาขายปกติก่อน ขั้นบันไดถึงจะมีผล')
  line('• เพดานส่วนลดพิเศษเป็นเส้นแยก ไม่ผูกกับจำนวน — เป็นส่วนลดสูงสุดที่ยอมให้ได้เมื่อคุยกับหัวหน้าแล้ว')
  sheet.addRow([])

  title('ระบบตัดสินสถานะอย่างไร (ไล่จากบนลงล่าง เจอข้อไหนก่อนใช้ข้อนั้น)')
  const head2 = sheet.addRow(['สถานะที่เซลล์เห็น', 'เงื่อนไข', 'แปลว่า'])
  head2.font = { bold: true }
  head2.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F6' } } })
  const rules = [
    ['ไม่ควรขาย', 'กำไรเป็นศูนย์หรือติดลบ (ต่ำกว่าราคาเท่าทุนที่รวม Buffer แล้ว)', 'ขายแล้วเสียเงินจริง ไม่ควรเสนอ'],
    ['ต่ำกว่าเกณฑ์', 'ส่วนลดเกินเพดานพิเศษ หรือ Margin ต่ำกว่าขั้นต่ำที่รับได้', 'ยังมีกำไร แต่ต่ำกว่าที่ตกลงกันไว้ ต้องคุยหัวหน้าก่อน'],
    ['ผ่าน / ขายได้', 'ส่วนลดไม่เกินที่ขั้นนั้นให้ได้', 'เสนอราคานี้ได้เลย'],
    ['ขายได้ แต่ Margin ต่ำ', 'เกินส่วนลดของขั้น แต่ไม่เกินเพดานพิเศษ', 'ขายได้ แต่ควรเช็คกับหัวหน้าก่อนยืนยัน'],
  ]
  rules.forEach(([a, b, c]) => {
    const r = sheet.addRow([a, b, c])
    r.getCell(1).font = { bold: true }
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' }
  })
  sheet.addRow([])

  title('ข้อควรระวัง')
  line('• สินค้าต้องมีราคาขายปกติ ไม่งั้นขั้นบันไดใช้ไม่ได้ ระบบจะตกกลับไปใช้ Floor Price ตัวเดียวแบบเดิม')
  line('• Margin ขั้นต่ำคือ "ต่ำสุดที่รับได้" ไม่ใช่จุดขาดทุน ต่ำกว่านั้นแต่ยังมีกำไรระบบขึ้นว่า "ต่ำกว่าเกณฑ์" ไม่ใช่ห้ามขาย')
  line('• เส้นห้ามขายจริงคือราคาเท่าทุน ระบบคำนวณจากต้นทุนปัจจุบันให้เอง ไม่ต้องกรอก')
  line('• ถ้าต้นทุนขึ้นจนส่วนลดที่ตั้งไว้ทำให้ Margin ต่ำกว่าขั้นต่ำ ระบบจะเตือนให้ทบทวนเกณฑ์ส่วนลด')
  line('• สินค้าที่ยังไม่มีต้นทุนจะไม่ขึ้นให้เซลล์เลือกในหน้าเช็คราคา — กรอกต้นทุนได้ที่หน้า "ต้นทุนสินค้า"')
  line('• เซลล์ไม่เห็นตัวเลขต้นทุนในระบบ เห็นแค่ Margin เป็นเปอร์เซ็นต์กับสถานะ')
}

// products: [{ id, code, name, category, cost }] จาก fetchProductCosts — เติมค่าเดิมที่เคยกรอกไว้ลงไปด้วย
// จะได้แก้ไขทับได้เลย ไม่ต้องกรอกใหม่ทั้งหมด (ไฟล์ที่โหลดออกไปคือสถานะปัจจุบันของระบบ)
export async function downloadProductCostTemplate(products = [], settings = []) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Template')
  sheet.columns = PRODUCT_COST_IMPORT_COLUMNS.map(c => ({ header: c.label, key: c.key, width: c.key === 'name' ? 34 : 20 }))
  sheet.getRow(1).font = { bold: true }
  // คำอธิบายสั้นๆ ติดหัวคอลัมน์ไว้ด้วย (เอาเมาส์ชี้แล้วเห็น) — รายละเอียดเต็มอยู่ในชีต "วิธีกรอก"
  PRODUCT_COST_IMPORT_COLUMNS.forEach((c, i) => {
    if (c.hint) sheet.getCell(1, i + 1).note = `${c.required || ''}\n${c.hint}`
  })

  products.forEach(p => {
    const c = p.cost || {}
    // เติมขั้นบันไดที่ตั้งไว้แล้ว ถ้ายังไม่เคยตั้งก็เติมเกณฑ์มาตรฐาน — ไฟล์จึงโชว์เสมอว่าระบบจะใช้ตัวเลขอะไร
    const byQty = {}
    ;(p.tiers || []).forEach(t => { byQty[t.min_qty] = t.max_discount_percent })
    const row = {
      code: p.code,
      name: p.name,
      cost_price: c.cost_price ?? '',
      normal_selling_price: c.normal_selling_price ?? '',
      target_margin_percent: c.target_margin_percent ?? '',
      minimum_margin_percent: c.minimum_margin_percent ?? '',
      floor_price: c.floor_price ?? '',
      category: p.category ?? '',
      special_discount_percent: c.special_discount_percent ?? STANDARD_SPECIAL,
    }
    TIER_COLUMNS.forEach(col => { row[col.key] = byQty[col.tierQty] ?? STANDARD_TIER_DISCOUNT[col.tierQty] })
    sheet.addRow(row)
  })

  // รหัส/ชื่อสินค้าเป็นตัวจับคู่กับระบบ — ทำพื้นเทาไว้เป็นสัญญาณว่าไม่ต้องแก้ (ไม่ล็อกชีต กันไฟล์แก้ไขไม่ได้)
  ;[1, 2].forEach(col => {
    sheet.getColumn(col).eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F6' } }
    })
  })

  addCostHowToSheet(workbook, settings)

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'template_นำเข้าโครงสร้างราคา.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}

// productsByCode: Map ของ 'รหัสสินค้าตัวพิมพ์เล็ก' -> { id, code, name } ใช้จับคู่แถวในไฟล์กับสินค้าจริง
// แถวที่ยังไม่ได้กรอกอะไรเลยจะถูกข้าม (ไม่นับเป็น error) เพราะ template แจกมาครบทุกสินค้า บัญชีมักกรอกทีละส่วน
export async function parseProductCostImportFile(file, productsByCode) {
  const rawRows = await readExcelRows(file)
  const labelToCol = {}
  PRODUCT_COST_IMPORT_COLUMNS.forEach(c => { labelToCol[c.label] = c })

  const seenInFile = new Set()
  const validRows = []
  const invalidRows = []
  let skipped = 0

  rawRows.forEach((raw, i) => {
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const col = labelToCol[label.trim()]
      if (col) row[col.key] = String(value ?? '').trim()
    })

    // ยังไม่ได้กรอกอะไรในแถวนี้เลย = ข้ามไปเงียบๆ
    if (COST_FILLABLE_KEYS.every(k => !row[k])) { skipped++; return }

    const errors = []
    const code = row.code || ''
    const normCode = code.toLowerCase()
    const product = normCode ? productsByCode.get(normCode) : null

    if (!code) errors.push('ไม่มีรหัสสินค้าในแถวนี้')
    else if (!product) errors.push('ไม่พบรหัสสินค้านี้ในระบบ (เพิ่มที่หน้าสินค้าก่อน)')
    else if (seenInFile.has(normCode)) errors.push('รหัสสินค้าซ้ำกันในไฟล์นี้')
    if (code) seenInFile.add(normCode)

    // ช่องตัวเลขเว้นว่างได้ (= ล้างค่าเดิม) แต่ถ้ากรอกมาต้องเป็นตัวเลขจริง — ยกเว้นต้นทุนที่บังคับ
    const nums = {}
    PRODUCT_COST_IMPORT_COLUMNS.filter(c => c.numeric).forEach(c => {
      const v = row[c.key]
      if (v === '' || v === undefined) { nums[c.key] = null; return }
      const n = Number(String(v).replace(/,/g, ''))
      if (isNaN(n)) errors.push(`${c.label} ต้องเป็นตัวเลข`)
      else nums[c.key] = n
    })
    if (errors.length) { invalidRows.push({ row: i + 2, errors, data: row }); return }

    validRows.push({
      product_id: product.id,
      code: product.code,
      name: product.name,
      cost: {
        // ไม่มี cost_price ตรงนี้โดยตั้งใจ — ต้นทุนมีทางเข้าทางเดียวคือหน้าต้นทุนสินค้า
        normal_selling_price: nums.normal_selling_price,
        target_margin_percent: nums.target_margin_percent,
        minimum_margin_percent: nums.minimum_margin_percent,
        floor_price: nums.floor_price,
        status: 'Active',
        special_discount_percent: nums.special_discount_percent ?? STANDARD_SPECIAL,
      },
      meta: { category: row.category || null },
      tiers: TIER_COLUMNS.map(col => ({
        min_qty: col.tierQty,
        max_discount_percent: nums[col.key] ?? STANDARD_TIER_DISCOUNT[col.tierQty],
      })),
    })
  })

  return { validRows, invalidRows, skipped }
}

// ============================================================================
// ===== นำเข้า/ส่งออกต้นทุนสินค้า =====
// ============================================================================
// แยกจากไฟล์โครงสร้างราคาโดยตั้งใจ เพราะต้นทุนมีสิ่งที่ช่องอื่นไม่มี คือ "วันที่เริ่มมีผล"
// ซึ่งเปลี่ยนความหมายของการกรอกทั้งแถว — วันอนาคตคือจดรอ วันย้อนหลังคือไปแก้ออเดอร์ที่เปิดไปแล้ว
// เอามาปนในไฟล์เดียวกับราคา จะกลายเป็นว่าแก้ Floor Price ทีเดียวแล้วออเดอร์เดือนที่แล้วขยับตาม

const todayStr = () => new Date().toLocaleDateString('sv-SE')

export const COST_IMPORT_COLUMNS = [
  {
    key: 'code', label: 'รหัสสินค้า', locked: true,
    required: 'ระบบเติมให้', example: 'SKU-001',
    hint: 'ห้ามแก้ — ระบบใช้ช่องนี้จับคู่กับสินค้าในระบบ ถ้าแก้แล้วไม่ตรงจะนำเข้าไม่ได้',
  },
  {
    key: 'name', label: 'ชื่อสินค้า', locked: true,
    required: 'ระบบเติมให้', example: 'ตู้เย็น 2 ประตู 15 คิว',
    hint: 'ไว้ดูว่ากรอกถูกตัวไหม ตอนนำเข้าระบบไม่ได้ใช้ช่องนี้',
  },
  {
    key: 'cost_price', label: 'ต้นทุน/ชิ้น', numeric: true,
    required: 'บังคับ', example: '1850',
    hint: 'ต้นทุนจริงต่อ 1 ชิ้น ไม่ติดลบ — แถวไหนไม่อยากเปลี่ยน ลบตัวเลขในช่องนี้ออกให้ว่าง ระบบจะข้ามแถวนั้น',
  },
  {
    key: 'effective_date', label: 'มีผลตั้งแต่วันที่', required: 'บังคับ', example: '2026-12-01',
    hint: 'รูปแบบ ปปปป-ดด-วว — วันอนาคต = จดไว้รอสลับเองเมื่อถึงวัน / วันนี้ = ใช้เลย ออเดอร์เก่าไม่กระทบ / วันย้อนหลัง = แก้ออเดอร์ที่เปิดตั้งแต่วันนั้นด้วย',
  },
]

function addCostOnlyHowToSheet(workbook) {
  const sheet = workbook.addWorksheet('วิธีกรอก')
  sheet.columns = [{ width: 22 }, { width: 14 }, { width: 86 }, { width: 16 }]
  const title = (text) => {
    const r = sheet.addRow([text])
    r.font = { bold: true, size: 12, color: { argb: 'FF1B315E' } }
    sheet.addRow([])
  }
  const line = (text) => sheet.addRow([text])

  title('วิธีกรอกไฟล์ต้นทุนสินค้า')
  line('• ไฟล์นี้แก้ได้อย่างเดียวคือ "ต้นทุน/ชิ้น" กับ "มีผลตั้งแต่วันที่" — ราคาขาย Floor Price ขั้นบันได อยู่ที่หน้าโครงสร้างราคา')
  line('• แถวไหนไม่ต้องการเปลี่ยน ลบตัวเลขในช่องต้นทุนออกให้ว่าง ระบบจะข้ามแถวนั้นไปเงียบๆ')
  line('• ตัวเลขที่เห็นอยู่ในไฟล์คือต้นทุนปัจจุบันในระบบ แก้ทับได้เลย')
  line('• กรอกเป็นตัวเลขล้วน ไม่ต้องใส่ลูกน้ำ ไม่ต้องใส่คำว่าบาท')
  line('• คอลัมน์พื้นเทา (รหัสสินค้า / ชื่อสินค้า) ห้ามแก้ ระบบใช้จับคู่กับสินค้าในระบบ')
  sheet.addRow([])

  title('"มีผลตั้งแต่วันที่" ทำงานอย่างไร — อ่านข้อนี้ก่อนกรอก')
  const head = sheet.addRow(['กรอกวันที่แบบไหน', 'ระบบทำอะไร', 'ออเดอร์ที่เปิดไปแล้ว'])
  head.font = { bold: true }
  head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F6' } } })
  const rules = [
    ['วันในอนาคต', 'จดไว้ก่อน แล้วสลับให้เองเมื่อถึงวันนั้น — ใช้ตอนรู้ทุนรอบหน้าล่วงหน้า', 'ไม่กระทบ'],
    ['วันนี้', 'เปลี่ยนทุนทันที', 'ไม่กระทบ (ทุนถูกแช่ไว้ตั้งแต่ตอนเปิดออเดอร์)'],
    ['วันย้อนหลัง', 'เปลี่ยนทุนทันที แล้วไล่แก้ออเดอร์ที่เปิดตั้งแต่วันนั้นให้ใช้ทุนใหม่', 'กระทบ — กำไรและ Margin ของเดือนนั้นจะเปลี่ยนตาม'],
  ]
  rules.forEach(([a, b, c]) => {
    const r = sheet.addRow([a, b, c])
    r.getCell(1).font = { bold: true }
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' }
    r.getCell(3).alignment = { wrapText: true, vertical: 'top' }
  })
  sheet.addRow([])
  line('ตอนนำเข้า ระบบจะสรุปให้ดูก่อนว่าแถวไหนเข้าแบบไหน และกระทบออเดอร์กี่ใบ ก่อนให้กดยืนยัน')
  sheet.addRow([])

  title('แต่ละช่องกรอกอย่างไร')
  const head2 = sheet.addRow(['ช่อง', 'ต้องกรอกไหม', 'กรอกอย่างไร', 'ตัวอย่าง'])
  head2.font = { bold: true }
  head2.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F6' } } })
  COST_IMPORT_COLUMNS.forEach(c => {
    const r = sheet.addRow([c.label, c.required || '', c.hint || '', c.example || ''])
    r.getCell(3).alignment = { wrapText: true, vertical: 'top' }
    r.getCell(1).font = { bold: true }
  })
  sheet.addRow([])

  title('ข้อควรระวัง')
  line('• ต้นทุนเป็นข้อมูลที่เซลล์ไม่เห็น ไฟล์นี้ไม่ควรส่งต่อออกนอกฝ่ายบัญชี')
  line('• สินค้าที่ยังไม่มีต้นทุนจะไม่ขึ้นให้เซลล์เลือกในหน้าเช็คราคา')
  line('• ทุกการเปลี่ยนต้นทุนถูกบันทึกไว้ในประวัติ ดูได้ที่ปุ่ม "Log" ของสินค้านั้น')
}

// products: [{ id, code, name, cost }] จาก fetchProductCosts — เติมต้นทุนปัจจุบันลงไปให้แก้ทับ
export async function downloadCostTemplate(products = []) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('กรอกต้นทุน')
  sheet.columns = COST_IMPORT_COLUMNS.map(c => ({ header: c.label, key: c.key, width: c.key === 'name' ? 38 : 20 }))
  sheet.getRow(1).font = { bold: true }
  COST_IMPORT_COLUMNS.forEach((c, i) => {
    if (c.hint) sheet.getCell(1, i + 1).note = `${c.required || ''}\n${c.hint}`
  })

  const today = todayStr()
  products.forEach(p => {
    sheet.addRow({
      code: p.code,
      name: p.name,
      cost_price: p.cost?.cost_price ?? '',
      effective_date: p.cost?.cost_effective_date || today,
    })
  })

  ;[1, 2].forEach(col => {
    sheet.getColumn(col).eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F6' } }
    })
  })
  sheet.getColumn(4).numFmt = '@'   // กันไม่ให้ Excel แปลงวันที่เป็นรูปแบบท้องถิ่นจนอ่านกลับไม่ได้

  addCostOnlyHowToSheet(workbook)

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'ต้นทุนสินค้า.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}

// Excel คืนค่าช่องวันที่มาได้ทั้ง Date object และ string แล้วแต่ว่าคนกรอกพิมพ์เองหรือเลือกจากปฏิทิน
const toDateStr = (v) => {
  if (v === null || v === undefined || v === '') return ''
  if (v instanceof Date) return v.toLocaleDateString('sv-SE')
  const s = String(v).trim()
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  const d = new Date(s)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('sv-SE')
}

export async function parseCostImportFile(file, productsByCode) {
  const rawRows = await readExcelRows(file, 'กรอกต้นทุน')
  const labelToCol = {}
  COST_IMPORT_COLUMNS.forEach(c => { labelToCol[c.label] = c })

  const seenInFile = new Set()
  const validRows = []
  const invalidRows = []
  let skipped = 0

  rawRows.forEach((raw, i) => {
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const col = labelToCol[String(label).trim()]
      if (!col) return
      row[col.key] = col.key === 'effective_date' ? toDateStr(value) : String(value ?? '').trim()
    })

    // ไม่ได้กรอกต้นทุน = ไม่ได้ตั้งใจแก้แถวนี้ ข้ามไปเงียบๆ (เทมเพลตแจกมาครบทุกสินค้า)
    if (!row.cost_price) { skipped++; return }

    const errors = []
    const code = row.code || ''
    const normCode = code.toLowerCase()
    const product = normCode ? productsByCode.get(normCode) : null

    if (!code) errors.push('ไม่มีรหัสสินค้าในแถวนี้')
    else if (!product) errors.push('ไม่พบรหัสสินค้านี้ในระบบ (เพิ่มที่หน้าสินค้าก่อน)')
    else if (seenInFile.has(normCode)) errors.push('รหัสสินค้าซ้ำกันในไฟล์นี้')
    if (code) seenInFile.add(normCode)

    const cost = Number(String(row.cost_price).replace(/,/g, ''))
    if (isNaN(cost)) errors.push('ต้นทุน/ชิ้น ต้องเป็นตัวเลข')
    else if (cost < 0) errors.push('ต้นทุน/ชิ้น ต้องไม่ติดลบ')

    const eff = row.effective_date || ''
    if (!eff) errors.push('ต้องกรอกวันที่เริ่มมีผล (รูปแบบ ปปปป-ดด-วว)')

    if (errors.length) { invalidRows.push({ row: i + 2, errors, data: row }); return }

    validRows.push({
      product_id: product.id,
      code: product.code,
      name: product.name,
      old_cost: product.cost?.cost_price ?? null,
      cost,
      eff,
    })
  })

  return { validRows, invalidRows, skipped }
}

export const exportCostsToExcel = (products = []) =>
  exportRowsToExcel(
    [
      { key: 'code', label: 'รหัสสินค้า' },
      { key: 'name', label: 'ชื่อสินค้า' },
      { key: 'category', label: 'หมวดหมู่' },
      { key: 'cost_price', label: 'ต้นทุน/ชิ้น' },
      { key: 'effective_date', label: 'มีผลตั้งแต่' },
      { key: 'updated_by', label: 'อัปเดตโดย' },
    ],
    products.map(p => ({
      code: p.code,
      name: p.name,
      category: p.category || '',
      cost_price: p.cost?.cost_price ?? '',
      effective_date: p.cost?.cost_effective_date || '',
      updated_by: p.cost?.updated_by || '',
    })),
    'ต้นทุนสินค้า_ส่งออก.xlsx',
  )

// ============================================================================
// ===== นำเข้า/ส่งออกเอกสารเป็นชุด: ดีล · ใบเสนอราคา · ออเดอร์ =====
// ============================================================================
// ดีลกับใบเสนอราคาหน้าตาเหมือนกัน (บริษัท + หัวข้อ + รายการสินค้าหลายบรรทัด)
// จึงใช้คอลัมน์หลักชุดเดียวกัน ส่งออกจากที่หนึ่งแล้วเอาไปนำเข้าอีกที่หนึ่งได้เลย
//
// ออเดอร์ต่างออกไป เพราะฐานข้อมูลบังคับว่าต้องมีที่อยู่จัดส่ง และมี unique index
// กันไว้ว่าใบเสนอราคา 1 ใบเปิดออเดอร์ที่ยัง Active ได้แค่ 1 ใบ การนำเข้าออเดอร์
// จึงเป็น "เปิดจากใบเสนอราคาที่มีอยู่" — 1 แถว = 1 ออเดอร์ รายการสินค้าดึงจาก
// ใบเสนอราคาให้เอง ไม่ต้องกรอกซ้ำและรับประกันว่าตรงกับใบเสนอราคาเสมอ

// ---------- คอลัมน์หลักที่ดีลกับใบเสนอราคาใช้ร่วมกัน ----------
const LINE_DOC_CORE = [
  { key: 'ref', label: 'เลขที่ใบ (กลุ่ม)', required: true,
    help: 'ใช้จับกลุ่มว่าแถวไหนอยู่ใบเดียวกัน ใส่อะไรก็ได้ เช่น A, B หรือ 1, 2 ขอแค่ใบเดียวกันใส่ให้ตรงกัน\nไม่ใช่เลขที่เอกสารจริง ระบบรันเลขให้เอง' },
  { key: 'company_name', label: 'ชื่อบริษัท', required: true,
    help: 'ต้องตรงกับบริษัทที่มีในระบบ เลือกจาก dropdown ในช่องจะชัวร์ที่สุด\nถ้าไม่ตรง ใบนั้นจะถูกข้ามแล้วรายงานให้แก้\nกรอกแค่แถวแรกของแต่ละกลุ่มก็พอ' },
  { key: 'subject', label: 'หัวข้อ', required: true,
    help: 'ชื่อเรื่องของเอกสาร เช่น "เครื่องฟอกอากาศ 10 เครื่อง"\nดีลจะใช้เป็นชื่อดีล ใบเสนอราคาจะใช้เป็นหัวข้อใบเสนอราคา\nกรอกแค่แถวแรกของแต่ละกลุ่มก็พอ' },
  { key: 'product_code', label: 'รหัสสินค้า',
    help: 'กดลูกศรในช่องแล้วเลื่อนเลือกได้เลย รายการเป็น "รหัส — ชื่อสินค้า" ไม่ต้องจำรหัสเอง\nรายชื่อดึงจากระบบสดทุกครั้งที่ดาวน์โหลด สินค้าที่เพิ่งเพิ่มเข้าระบบจะมีให้เลือกด้วย\nถ้าเป็นรายการพิมพ์เอง (เช่น ค่าขนส่ง) เว้นช่องนี้ว่างแล้วไปกรอก "ชื่อรายการ" แทน' },
  { key: 'description', label: 'ชื่อรายการ (ถ้าไม่มีรหัสสินค้า)',
    help: 'ใช้เมื่อไม่ได้ใส่รหัสสินค้า เช่น ค่าขนส่ง ค่าติดตั้ง\nต้องมีอย่างน้อยหนึ่งอย่างระหว่างช่องนี้กับรหัสสินค้า' },
  { key: 'quantity', label: 'จำนวน', required: true, help: 'ตัวเลขมากกว่า 0 กรอกทุกแถว' },
  { key: 'unit_price', label: 'ราคา/หน่วย (รวม VAT)', required: true,
    help: 'ราคาต่อ 1 ชิ้น และเป็นราคาที่รวม VAT แล้ว เหมือนตอนกรอกในฟอร์ม\nกรอกทุกแถว' },
]

const LINE_DOC_TAIL = [
  { key: 'customer_contact', label: 'ผู้รับผิดชอบ (ลูกค้า)', help: 'ชื่อคนฝั่งลูกค้าที่ติดต่อด้วย เว้นว่างได้' },
  { key: 'discount_type', label: 'ประเภทส่วนลดท้ายบิล',
    help: 'เลือก "เปอร์เซ็นต์" หรือ "จำนวนเงิน" — ใส่เฉพาะตอนมีส่วนลดท้ายบิล\nถ้ากรอกช่องส่วนลดแล้วต้องเลือกช่องนี้ด้วย' },
  { key: 'discount_value', label: 'ส่วนลดท้ายบิล',
    help: 'ตัวเลขส่วนลด เช่น 5 (ถ้าเลือกเปอร์เซ็นต์) หรือ 1000 (ถ้าเลือกจำนวนเงิน)\nเว้นว่างถ้าไม่มีส่วนลด' },
  { key: 'note', label: 'หมายเหตุ', help: 'ข้อความประกอบเอกสาร เว้นว่างได้' },
]

export const DEAL_IMPORT_COLUMNS = [
  ...LINE_DOC_CORE,
  { key: 'stage', label: 'Stage', help: 'ขั้นของดีล เว้นว่าง = Lead\nเลือกจาก dropdown ในช่อง' },
  { key: 'source', label: 'ที่มาของดีล', help: 'เช่น ไลน์ โทรศัพท์ ออกบูธ เว้นว่างได้' },
  { key: 'close_date', label: 'วันที่คาดว่าปิดดีล (YYYY-MM-DD)', help: 'เว้นว่างได้ รูปแบบ 2026-11-30' },
  { key: 'follow_up_date', label: 'วันที่ต้อง Follow up (YYYY-MM-DD)', help: 'เว้นว่างได้ รูปแบบ 2026-11-15' },
  ...LINE_DOC_TAIL,
]

export const QUOTATION_IMPORT_COLUMNS = [
  ...LINE_DOC_CORE,
  { key: 'quot_date', label: 'วันที่ (YYYY-MM-DD)', help: 'เว้นว่าง = ใช้วันที่นำเข้า\nรูปแบบ 2026-11-04' },
  { key: 'expire_date', label: 'วันหมดอายุ (YYYY-MM-DD)', help: 'เว้นว่างได้\nรูปแบบ 2026-11-30' },
  { key: 'credit_term', label: 'เทอมเครดิต (ว่าง = ใบธรรมดา)',
    help: 'เว้นว่าง = ใบเสนอราคาแบบธรรมดา (เงินสด)\nถ้าเป็นลูกค้าเครดิต เลือกเทอมจาก dropdown' },
  ...LINE_DOC_TAIL,
]

// หัวคอลัมน์ชื่ออื่นที่ยอมรับด้วย — ไฟล์ที่กรอกค้างจากเทมเพลตรุ่นก่อน หรือไฟล์ที่ส่งออกจากอีกเอกสารหนึ่ง
// จะได้ยังนำเข้าได้โดยไม่ต้องไล่เปลี่ยนหัวคอลัมน์เอง
const LABEL_ALIASES = {
  'หัวข้อใบเสนอราคา': 'subject',
  'ชื่อดีล': 'subject',
  'หัวข้อ / ชื่อดีล': 'subject',
  'ดีล': 'subject',
  'บริษัท': 'company_name',
  'ลูกค้า': 'company_name',
  'ชื่อรายการ': 'description',
  'สินค้า / รายการ': 'description',
  'ราคา/หน่วย': 'unit_price',
  'มูลค่า': 'unit_price',
  'วันที่': 'quot_date',
  'วันที่คาดว่าปิดดีล': 'close_date',
  'วันที่ต้อง Follow up': 'follow_up_date',
  'วันหมดอายุ': 'expire_date',
}

export const QUOTATION_EXAMPLE_PREFIX = 'ตัวอย่าง'
export const QUOTATION_SHEET_NAME = 'กรอกข้อมูล'
export const PRODUCT_PICK_SEP = ' — '
export const productPickLabel = (p) => (p.name ? `${p.code}${PRODUCT_PICK_SEP}${p.name}` : p.code)
// ตัดเอาเฉพาะรหัสออกมา — รองรับทั้งค่าที่เลือกจาก dropdown ("WT-P40 — เครื่องฟอกอากาศ") และรหัสเปล่าที่พิมพ์เอง
export const productCodeFromCell = (v) => (v || '').split(PRODUCT_PICK_SEP)[0].trim()

const normName = (s) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ')

// สร้างตารางแปลงหัวคอลัมน์ -> key รองรับทั้งชื่อปกติ ชื่อที่มีดาว และชื่ออื่นที่ยอมรับ
function buildLabelMap(columns) {
  const m = {}
  columns.forEach(c => { m[c.label] = c.key; m[`${c.label} *`] = c.key })
  Object.entries(LABEL_ALIASES).forEach(([label, key]) => {
    if (!(label in m)) { m[label] = key; m[`${label} *`] = key }
  })
  return m
}

// ---------- สร้างไฟล์ template ----------
const TPL_REQUIRED_FILL = 'FF1B315E'   // หัวคอลัมน์ที่ต้องกรอก — น้ำเงินเข้มเหมือนหัวตารางในระบบ
const TPL_OPTIONAL_FILL = 'FF8A94A6'   // หัวคอลัมน์ที่ไม่บังคับ — เทา เห็นความต่างชัดตั้งแต่เปิดไฟล์
const TPL_EXAMPLE_FILL  = 'FFFFF4D6'   // แถวตัวอย่าง — เหลืองอ่อน บอกว่าไม่ใช่ข้อมูลจริง

// เขียนชีตคู่มือ: อธิบายการจับกลุ่ม ช่องไหนบังคับ และอะไรที่ระบบใส่ให้เอง
function writeGuideSheet(workbook, { title, columns, groupNote, autoFilled, cautions }) {
  const guide = workbook.addWorksheet('วิธีกรอก (อ่านก่อนกรอก)')
  guide.columns = [{ width: 34 }, { width: 13 }, { width: 86 }]
  const gTitle = (text) => { const r = guide.addRow([text]); r.font = { bold: true, size: 13, color: { argb: 'FF1B315E' } }; r.height = 22 }
  const gText = (text) => { guide.addRow([text]).font = { size: 11 } }
  const headRow = (cells) => {
    const r = guide.addRow(cells)
    r.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    r.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TPL_REQUIRED_FILL } } })
  }

  gTitle(title)
  gText('')
  gText('1) กรอกข้อมูลในชีต "กรอกข้อมูล" (แท็บข้างล่าง)')
  gText('2) ลบแถวตัวอย่างสีเหลืองออก หรือจะปล่อยไว้ก็ได้ ระบบข้ามให้อยู่แล้ว')
  gText('3) กลับไปที่เว็บ กดอัปโหลดไฟล์นี้')
  gText('')
  if (groupNote) {
    gTitle('สำคัญที่สุด: 1 แถว = สินค้า 1 รายการ')
    groupNote.forEach(gText)
    gText('')
    headRow(['เลขที่ใบ (กลุ่ม)', 'ชื่อบริษัท', 'หัวข้อ / รายการ'])
    ;[['A', 'บริษัท ตัวอย่าง จำกัด', 'เครื่องฟอกอากาศ WT-P40 จำนวน 10'],
      ['A', '(เว้นว่าง)', 'ค่าจัดส่งสินค้า จำนวน 1'],
      ['B', 'หจก. ตัวอย่างสอง', 'ตู้แช่แข็ง 2 ประตู จำนวน 2']].forEach(r => guide.addRow(r))
    gText('')
    gText('แบบข้างบนนี้จะได้ 2 ใบ — ใบแรก (กลุ่ม A) มี 2 รายการ ใบที่สอง (กลุ่ม B) มี 1 รายการ')
    gText('"เลขที่ใบ (กลุ่ม)" ใช้แค่ในไฟล์นี้เท่านั้น ไม่ใช่เลขที่เอกสารจริง')
    gText('')
  }
  gTitle('ช่องไหนต้องกรอก ช่องไหนไม่บังคับ')
  headRow(['ชื่อคอลัมน์', 'จำเป็นไหม', 'คำอธิบาย'])
  columns.forEach(c => {
    const r = guide.addRow([c.label, c.required ? 'ต้องกรอก' : 'ไม่บังคับ', (c.help || '').replace(/\n/g, '  ')])
    r.getCell(2).font = { bold: !!c.required, color: { argb: c.required ? 'FFC53030' : 'FF6B7280' } }
    r.alignment = { vertical: 'top', wrapText: true }
  })
  gText('')
  gTitle('ระบบใส่ให้เอง ไม่ต้องกรอก')
  autoFilled.forEach(t => gText('• ' + t))
  gText('')
  gTitle('ข้อควรระวัง')
  cautions.forEach(t => gText('• ' + t))
}

// สร้างไฟล์ template — ชีตกรอกข้อมูลไว้หน้าสุดกันคนรีบๆ พิมพ์ลงชีตคู่มือ
// ตัวอ่านไฟล์เลือกชีตตามชื่อ ไม่ได้อ่านชีตแรกดื้อๆ จะสลับลำดับยังไงก็ยังอ่านถูก
async function buildTemplate({ columns, exampleRows, dropdowns, filename, guide }) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(QUOTATION_SHEET_NAME)
  writeGuideSheet(workbook, { columns, ...guide })

  sheet.columns = columns.map(c => ({
    header: c.required ? `${c.label} *` : c.label,
    key: c.key,
    width: Math.max(16, Math.min(34, c.label.length + 6)),
  }))
  const header = sheet.getRow(1)
  header.height = 34
  header.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  columns.forEach((c, i) => {
    const cell = header.getCell(i + 1)
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? TPL_REQUIRED_FILL : TPL_OPTIONAL_FILL } }
    // เอาเมาส์ชี้หัวคอลัมน์ใน Excel แล้วเห็นคำอธิบายเลย ไม่ต้องสลับไปดูชีตวิธีกรอก
    if (c.help) cell.note = `${c.required ? '[ต้องกรอก] ' : '[ไม่บังคับ] '}${c.help}`
  })

  exampleRows.forEach(r => {
    const row = sheet.addRow(r)
    row.font = { italic: true, color: { argb: 'FF8A6D3B' } }
    row.eachCell({ includeEmpty: true }, c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TPL_EXAMPLE_FILL } } })
  })

  const refs = addDropdownListsSheet(workbook, dropdowns)
  columns.forEach((c, idx) => {
    const ref = refs[c.key]
    if (!ref) return
    for (let row = 2; row <= TEMPLATE_DROPDOWN_ROWS; row++) {
      sheet.getCell(row, idx + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [ref] }
    }
  })
  sheet.views = [{ state: 'frozen', ySplit: 1 }]   // เลื่อนลงแล้วหัวคอลัมน์ยังอยู่

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const exampleLineRows = (extra = {}) => ([
  { ref: 'ตัวอย่าง-A', company_name: 'บริษัท ตัวอย่าง จำกัด', subject: 'เครื่องฟอกอากาศ 10 เครื่อง',
    product_code: 'WT-P40 — เครื่องฟอกอากาศ (ตัวอย่าง)', description: '', quantity: 10, unit_price: 3500,
    customer_contact: 'คุณสมชาย', discount_type: 'เปอร์เซ็นต์', discount_value: 5, note: '', ...extra },
  { ref: 'ตัวอย่าง-A', company_name: '', subject: '', product_code: '', description: 'ค่าจัดส่งสินค้า',
    quantity: 1, unit_price: 500, customer_contact: '', discount_type: '', discount_value: '', note: '' },
  { ref: 'ตัวอย่าง-B', company_name: 'หจก. ตัวอย่างสอง', subject: 'ตู้แช่ 2 เครื่อง',
    product_code: '', description: 'ตู้แช่แข็ง 2 ประตู', quantity: 2, unit_price: 18000,
    customer_contact: '', discount_type: '', discount_value: '', note: '' },
])

const lineDropdowns = (companies, products, extra = {}) => ({
  company_name: companies.map(c => c.name).filter(Boolean),
  product_code: products.filter(p => p.code).map(productPickLabel),
  discount_type: ['เปอร์เซ็นต์', 'จำนวนเงิน'],
  ...extra,
})

const GROUP_NOTE = [
  'เอกสาร 1 ใบที่มีสินค้า 3 อย่าง ต้องกรอก 3 แถว แล้วใส่ "เลขที่ใบ (กลุ่ม)" ให้ตรงกันทั้ง 3 แถว',
  'ข้อมูลหัวใบ (ชื่อบริษัท หัวข้อ วันที่ ส่วนลด) กรอกแค่แถวแรกของกลุ่มก็พอ แถวถัดไปเว้นว่างได้',
]
const LINE_CAUTIONS = [
  'ชื่อบริษัทต้องมีในระบบอยู่แล้ว ถ้าไม่ตรงใบนั้นจะถูกข้ามแล้วรายงานให้ — แนะนำให้เลือกจาก dropdown ในช่อง',
  'รหัสสินค้าต้องมีในระบบ ถ้าเป็นรายการที่ไม่มีรหัส ให้เว้นรหัสว่างแล้วกรอกชื่อรายการแทน',
  'ราคา/หน่วย เป็นราคารวม VAT แล้ว',
  'ก่อนกดยืนยันนำเข้า หน้าเว็บจะสรุปให้ดูก่อนว่าจะเข้ากี่ใบ ใบไหนมีปัญหา',
]

export const downloadQuotationTemplate = (companies = [], products = [], creditTerms = []) =>
  buildTemplate({
    columns: QUOTATION_IMPORT_COLUMNS,
    exampleRows: exampleLineRows(),
    dropdowns: lineDropdowns(companies, products, { credit_term: creditTerms.filter(Boolean) }),
    filename: 'template_นำเข้าใบเสนอราคา.xlsx',
    guide: {
      title: 'วิธีกรอกไฟล์นำเข้าใบเสนอราคา',
      groupNote: GROUP_NOTE,
      autoFilled: [
        'เลขที่ใบเสนอราคา (QT...) — ระบบรันให้ตอนบันทึก ไม่ซ้ำแน่นอน',
        'สถานะ — เข้ามาเป็น Draft ทุกใบ ให้ตรวจก่อนแล้วค่อยเปลี่ยนสถานะส่งลูกค้า',
        'ผู้เสนอราคา — ใช้ชื่อคนที่กดนำเข้า',
        'เบอร์ติดต่อเซลล์ — ดึงจากหน้าตั้งค่าเอกสาร',
      ],
      cautions: LINE_CAUTIONS,
    },
  })

export const downloadDealTemplate = (companies = [], products = [], stages = [], sources = []) =>
  buildTemplate({
    columns: DEAL_IMPORT_COLUMNS,
    exampleRows: exampleLineRows({ stage: stages[0] || 'Lead' }),
    dropdowns: lineDropdowns(companies, products, { stage: stages.filter(Boolean), source: sources.filter(Boolean) }),
    filename: 'template_นำเข้าดีลการขาย.xlsx',
    guide: {
      title: 'วิธีกรอกไฟล์นำเข้าดีลการขาย',
      groupNote: GROUP_NOTE,
      autoFilled: [
        'มูลค่าดีล — คำนวณจากรายการสินค้าให้เอง',
        'ผู้เสนอราคา — ใช้ชื่อคนที่กดนำเข้า',
        'Stage — เว้นว่าง = Lead',
      ],
      cautions: LINE_CAUTIONS,
    },
  })

// ---------- อ่านไฟล์ดีล/ใบเสนอราคา (1 แถว = 1 รายการสินค้า) ----------
// คืน { groups, invalidRows } — groups คือเอกสารที่พร้อมบันทึก 1 ก้อนต่อ 1 ใบ
// kind: 'deal' | 'quotation' — ต่างกันแค่คอลัมน์เสริม ตรรกะการจับกลุ่มและตรวจสอบเหมือนกันหมด
export async function parseLineDocImportFile(file, kind, { companiesByName, productsByCode }) {
  const columns = kind === 'deal' ? DEAL_IMPORT_COLUMNS : QUOTATION_IMPORT_COLUMNS
  const extraKeys = columns.map(c => c.key).filter(k => !LINE_DOC_CORE.some(c => c.key === k))
  const labelToKey = buildLabelMap(columns)
  const rawRows = await readExcelRows(file, QUOTATION_SHEET_NAME)

  const groups = new Map()
  const invalidRows = []

  rawRows.forEach((raw, i) => {
    const rowNo = i + 2
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const key = labelToKey[label.trim()]
      if (key) row[key] = (value || '').trim()
    })

    // แถวตัวอย่างที่แถมมาใน template — ข้ามไปเงียบๆ ไม่นับเป็นข้อมูลและไม่นับเป็นข้อผิดพลาด
    if ((row.ref || '').startsWith(QUOTATION_EXAMPLE_PREFIX)) return

    const errors = []
    const ref = row.ref
    if (!ref) errors.push('กรุณากรอกเลขที่ใบ (กลุ่ม)')

    const qty = Number(row.quantity)
    if (!row.quantity) errors.push('กรุณากรอกจำนวน')
    else if (!isFinite(qty) || qty <= 0) errors.push('จำนวนต้องเป็นตัวเลขมากกว่า 0')

    const price = Number(row.unit_price)
    if (!row.unit_price) errors.push('กรุณากรอกราคา/หน่วย')
    else if (!isFinite(price) || price < 0) errors.push('ราคา/หน่วยต้องเป็นตัวเลขไม่ติดลบ')

    // สินค้า: มีรหัสต้องหาเจอ ไม่มีรหัสก็ต้องมีชื่อรายการ ไม่งั้นบรรทัดนี้ว่างเปล่า
    let product = null
    if (row.product_code) {
      const code = productCodeFromCell(row.product_code)
      product = productsByCode.get(normName(code)) || null
      if (!product) errors.push(`ไม่พบรหัสสินค้า "${code}" ในระบบ`)
    } else if (!row.description) {
      errors.push('ต้องกรอกรหัสสินค้า หรือชื่อรายการอย่างใดอย่างหนึ่ง')
    }

    if (errors.length) { invalidRows.push({ row: rowNo, ref, errors, data: row }); return }

    if (!groups.has(ref)) {
      const blank = { ref, company_name: '', company_id: null, subject: '', items: [], rowNumbers: [] }
      extraKeys.forEach(k => { blank[k] = '' })
      groups.set(ref, blank)
    }
    const g = groups.get(ref)
    // หัวใบเอาค่าแรกที่ไม่ว่าง — กรอกแค่แถวแรกของกลุ่มก็พอ แถวถัดไปเว้นว่างได้
    ;['company_name', 'subject', ...extraKeys].forEach(k => { if (!g[k] && row[k]) g[k] = row[k] })
    g.rowNumbers.push(rowNo)
    g.items.push({
      product_id: product?.id || null,
      description: row.description || product?.name || '',
      quantity: qty,
      unit_price: price,
    })
  })

  // ตรวจระดับใบ หลังรวมทุกแถวของกลุ่มแล้ว ถึงจะรู้ว่าหัวใบครบหรือเปล่า
  const valid = []
  groups.forEach(g => {
    const errors = []
    if (!g.company_name) errors.push('กรุณากรอกชื่อบริษัท')
    else {
      const co = companiesByName.get(normName(g.company_name))
      if (!co) errors.push(`ไม่พบบริษัท "${g.company_name}" ในระบบ — ตรวจสะกดชื่อให้ตรงกับที่มีอยู่ หรือเพิ่มบริษัทก่อน`)
      else g.company_id = co.id
    }
    if (!g.subject) errors.push('กรุณากรอกหัวข้อ')
    if (g.discount_value && !g.discount_type) errors.push('กรอกส่วนลดท้ายบิลแล้ว ต้องเลือกประเภทส่วนลดด้วย')
    if (errors.length) { invalidRows.push({ row: g.rowNumbers[0], ref: g.ref, errors, data: { company_name: g.company_name, subject: g.subject } }); return }
    valid.push(g)
  })

  return { groups: valid, invalidRows }
}

// เก็บชื่อเดิมไว้ ให้โค้ดที่เรียกอยู่แล้วไม่พัง
export const parseQuotationImportFile = (file, companiesByName, productsByCode) =>
  parseLineDocImportFile(file, 'quotation', { companiesByName, productsByCode })

export const exportImportIssues = (invalidRows, filename = 'รายการที่มีปัญหา_นำเข้า.xlsx') => {
  const columns = [
    { key: 'row', label: 'แถวที่' }, { key: 'ref', label: 'เลขที่ใบ (กลุ่ม)' },
    { key: 'company_name', label: 'ชื่อบริษัท' }, { key: 'subject', label: 'หัวข้อ' },
    { key: 'errors', label: 'ปัญหา' },
  ]
  const rows = invalidRows.map(r => ({
    row: r.row, ref: r.ref || '', company_name: r.data?.company_name || '', subject: r.data?.subject || '',
    errors: r.errors.join(', '),
  }))
  return exportRowsToExcel(columns, rows, filename)
}
export const exportQuotationImportIssues = (invalidRows) =>
  exportImportIssues(invalidRows, 'รายการที่มีปัญหา_นำเข้าใบเสนอราคา.xlsx')

// ---------- นำเข้าออเดอร์: 1 แถว = 1 ออเดอร์ เปิดจากใบเสนอราคาที่มีอยู่ ----------
// ไม่ให้กรอกรายการสินค้าเอง เพราะฐานข้อมูลบังคับว่าใบเสนอราคา 1 ใบเปิดออเดอร์ Active ได้แค่ 1 ใบ
// และรายการสินค้าควรตรงกับใบเสนอราคาเสมอ — ระบบจึงคัดลอกรายการจากใบเสนอราคาให้เอง
export const ORDER_IMPORT_COLUMNS = [
  { key: 'quot_no', label: 'เลขที่ใบเสนอราคา', required: true,
    help: 'เลขที่ใบเสนอราคาที่จะเปิดออเดอร์ เช่น QT26110483\nเลือกจาก dropdown ในช่อง จะมีเฉพาะใบที่ยังไม่ได้เปิดออเดอร์\nรายการสินค้า บริษัท และส่วนลด ระบบดึงจากใบนี้ให้เอง ไม่ต้องกรอกซ้ำ' },
  { key: 'order_type', label: 'ประเภทออเดอร์', help: 'เว้นว่าง = ปกติ\nเลือก "Grade B" สำหรับการขายเหมาสินค้าที่เสียหาย' },
  { key: 'shipping_line1', label: 'บ้านเลขที่ / หมู่ / ถนน', required: true, help: 'ที่อยู่จัดส่ง บรรทัดแรก เช่น 889/17 ม.1' },
  { key: 'shipping_subdistrict', label: 'ตำบล / แขวง', help: 'เว้นว่างได้' },
  { key: 'shipping_district', label: 'อำเภอ / เขต', help: 'เว้นว่างได้' },
  { key: 'shipping_province', label: 'จังหวัด', required: true, help: 'ชื่อจังหวัดภาษาไทย เช่น เพชรบุรี' },
  { key: 'shipping_postcode', label: 'รหัสไปรษณีย์', help: 'เว้นว่างได้ เช่น 76130' },
  { key: 'shipping_contact_name', label: 'ชื่อผู้รับ', help: 'เว้นว่างได้' },
  { key: 'shipping_contact_phone', label: 'เบอร์โทรติดต่อ', required: true, help: 'เบอร์ผู้รับของ ใช้ให้ขนส่งติดต่อ' },
  { key: 'customer_contact', label: 'ผู้รับผิดชอบ (ลูกค้า)', help: 'เว้นว่าง = ใช้ค่าจากใบเสนอราคา' },
  { key: 'remark', label: 'หมายเหตุ', help: 'เว้นว่างได้' },
]

const ORDER_EXAMPLE_ROWS = [{
  quot_no: 'ตัวอย่าง-QT26110001', order_type: '', shipping_line1: '889/17 ม.1',
  shipping_subdistrict: 'ท่ายาง', shipping_district: 'ท่ายาง', shipping_province: 'เพชรบุรี',
  shipping_postcode: '76130', shipping_contact_name: 'คุณสมชาย', shipping_contact_phone: '08x-xxx-xxxx',
  customer_contact: '', remark: '',
}]

export const downloadOrderTemplate = (openQuotations = [], provinces = []) =>
  buildTemplate({
    columns: ORDER_IMPORT_COLUMNS,
    exampleRows: ORDER_EXAMPLE_ROWS,
    dropdowns: {
      quot_no: openQuotations.map(q => q.quot_no).filter(Boolean),
      order_type: ['ปกติ', 'Grade B'],
      shipping_province: provinces.filter(Boolean),
    },
    filename: 'template_นำเข้าออเดอร์.xlsx',
    guide: {
      title: 'วิธีกรอกไฟล์นำเข้าออเดอร์',
      groupNote: null,
      autoFilled: [
        'เลขออเดอร์ (WTE...) — ระบบรันให้ตอนบันทึก ไม่ซ้ำแน่นอน',
        'รายการสินค้า — คัดลอกจากใบเสนอราคาที่ระบุให้ทั้งหมด ไม่ต้องกรอกซ้ำ',
        'บริษัท เลขผู้เสียภาษี ที่อยู่ เบอร์ อีเมล — ดึงจากใบเสนอราคา',
        'ส่วนลดท้ายบิล — ดึงจากใบเสนอราคา',
        'เซลล์ผู้เปิดออเดอร์ — ใช้ชื่อคนที่กดนำเข้า',
      ],
      cautions: [
        '1 แถว = 1 ออเดอร์ (ไม่ใช่ 1 รายการสินค้า เหมือนไฟล์ดีล/ใบเสนอราคา)',
        'ใบเสนอราคา 1 ใบเปิดออเดอร์ที่ยังใช้งานอยู่ได้แค่ 1 ใบ ถ้าเปิดไปแล้วจะถูกข้ามแล้วรายงาน',
        'ที่อยู่จัดส่งและเบอร์โทรเป็นช่องบังคับ เพราะออเดอร์ที่ไม่มีที่อยู่ส่งของไม่ได้',
        'ออเดอร์บันทึกแล้วแก้ไม่ได้ (ยกเลิกได้อย่างเดียว) ตรวจไฟล์ให้ดีก่อนนำเข้า',
      ],
    },
  })

export async function parseOrderImportFile(file, { quotationsByNo, usedQuotationIds }) {
  const labelToKey = buildLabelMap(ORDER_IMPORT_COLUMNS)
  const rawRows = await readExcelRows(file, QUOTATION_SHEET_NAME)
  const valid = []
  const invalidRows = []
  const seen = new Set()   // กันไฟล์เดียวกันใส่ใบเสนอราคาซ้ำสองแถว

  rawRows.forEach((raw, i) => {
    const rowNo = i + 2
    const row = {}
    Object.entries(raw).forEach(([label, value]) => {
      const key = labelToKey[label.trim()]
      if (key) row[key] = (value || '').trim()
    })
    if ((row.quot_no || '').startsWith(QUOTATION_EXAMPLE_PREFIX)) return

    const errors = []
    const quotNo = row.quot_no
    let quot = null
    if (!quotNo) errors.push('กรุณากรอกเลขที่ใบเสนอราคา')
    else {
      quot = quotationsByNo.get(normName(quotNo)) || null
      if (!quot) errors.push(`ไม่พบใบเสนอราคา "${quotNo}" ในระบบ`)
      else if (usedQuotationIds.has(quot.id)) errors.push(`ใบเสนอราคา "${quotNo}" ถูกใช้เปิดออเดอร์ไปแล้ว`)
      else if (seen.has(quot.id)) errors.push(`ใบเสนอราคา "${quotNo}" ซ้ำกับแถวก่อนหน้าในไฟล์นี้`)
    }
    if (!row.shipping_line1) errors.push('กรุณากรอกบ้านเลขที่ / หมู่ / ถนน')
    if (!row.shipping_province) errors.push('กรุณากรอกจังหวัด')
    if (!row.shipping_contact_phone) errors.push('กรุณากรอกเบอร์โทรติดต่อ')
    if (row.order_type && !['ปกติ', 'Grade B'].includes(row.order_type)) errors.push('ประเภทออเดอร์ต้องเป็น "ปกติ" หรือ "Grade B"')

    if (errors.length) { invalidRows.push({ row: rowNo, ref: quotNo, errors, data: { subject: quot?.subject || '' } }); return }
    seen.add(quot.id)
    valid.push({ ...row, row: rowNo, quotation: quot })
  })
  return { rows: valid, invalidRows }
}

// ---------- ส่งออกแบบที่นำเข้ากลับได้ ----------
// ต่างจากปุ่มส่งออกเดิมที่เป็น 1 แถว = 1 ใบ มีแค่ยอดรวม (ใช้ดูสรุป/ส่งผู้บริหาร)
// อันนี้ 1 แถว = 1 รายการสินค้า หัวคอลัมน์ตรงกับ template นำเข้าเป๊ะ
// ส่งออกจากดีลแล้วเอาไปนำเข้าเป็นใบเสนอราคาได้เลย เพราะคอลัมน์หลักใช้ชุดเดียวกัน
const lineDocExportRows = (docs, { refOf, headOf }) => {
  const out = []
  docs.forEach(d => {
    const ref = refOf(d)
    const head = headOf(d)
    const items = d.items || []
    if (!items.length) { out.push({ ref, ...head }); return }
    items.forEach((it, i) => {
      out.push({
        ref,
        // หัวใบใส่เฉพาะแถวแรกของกลุ่ม ให้หน้าตาเหมือนที่ template สอนให้กรอก
        ...(i === 0 ? head : {}),
        product_code: it.product?.code ? productPickLabel(it.product) : '',
        description: it.description || '',
        quantity: it.quantity,
        unit_price: it.unit_price,
      })
    })
  })
  return out
}

export const exportDealsForImport = (deals, filename = 'ดีลการขาย_สำหรับนำเข้า.xlsx') =>
  exportRowsToExcel(DEAL_IMPORT_COLUMNS, lineDocExportRows(deals, {
    refOf: d => d.name || d.id,
    headOf: d => ({
      company_name: d.company?.name || '',
      subject: d.name || '',
      stage: d.stage || '',
      source: d.source || '',
      close_date: (d.close_date || '').slice(0, 10),
      follow_up_date: (d.follow_up_date || '').slice(0, 10),
      customer_contact: d.owner || '',
      discount_type: d.discount_type || '',
      discount_value: d.discount_value || '',
      note: d.note || '',
    }),
  }), filename)

export const exportQuotationsForImport = (quotations, filename = 'ใบเสนอราคา_สำหรับนำเข้า.xlsx') =>
  exportRowsToExcel(QUOTATION_IMPORT_COLUMNS, lineDocExportRows(quotations, {
    refOf: q => q.quot_no || q.id,
    headOf: q => ({
      company_name: q.company?.name || '',
      subject: q.subject || '',
      quot_date: (q.quot_date || '').slice(0, 10),
      expire_date: (q.expire_date || '').slice(0, 10),
      credit_term: q.credit_term || '',
      customer_contact: q.customer_contact || '',
      discount_type: q.discount_type || '',
      discount_value: q.discount_value || '',
      note: q.note || '',
    }),
  }), filename)

// ออเดอร์ส่งออกตามรูปแบบ template นำเข้าออเดอร์ (1 แถว = 1 ออเดอร์)
// เอาไปแก้ที่อยู่แล้วนำเข้าที่อื่นต่อได้ หรือเก็บเป็นบันทึกที่อยู่จัดส่งของลูกค้า
export const exportOrdersForImport = (orders, filename = 'ออเดอร์_สำหรับนำเข้า.xlsx') =>
  exportRowsToExcel(ORDER_IMPORT_COLUMNS, orders.map(o => ({
    quot_no: o.quot_no || o.quotation?.quot_no || '',
    order_type: o.order_type === 'Grade B' ? 'Grade B' : 'ปกติ',
    shipping_line1: o.shipping_line1 || o.shipping_address || '',
    shipping_subdistrict: o.shipping_subdistrict || '',
    shipping_district: o.shipping_district || '',
    shipping_province: o.shipping_province || '',
    shipping_postcode: o.shipping_postcode || '',
    shipping_contact_name: o.shipping_contact_name || '',
    shipping_contact_phone: o.shipping_contact_phone || '',
    customer_contact: o.customer_contact || '',
    remark: o.remark || '',
  })), filename)
