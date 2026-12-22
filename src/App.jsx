import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabaseClient'
import * as api from './lib/api'
import { UiProvider, useUi } from './components/UiContext'
import { LanguageProvider, useLanguage } from './components/LanguageContext'
import Sidebar from './components/Sidebar'
import Login from './components/Login'
import Dashboard from './components/Dashboard'
import Companies from './components/Companies'
import CompanyDetail from './components/CompanyDetail'
import Deals from './components/Deals'
import Tasks from './components/Tasks'
import Quotations from './components/Quotations'
import Orders from './components/Orders'
import Users from './components/Users'
import Products from './components/Products'
import Leads from './components/Leads'
import FinanceReview from './components/FinanceReview'
import AccountingDocuments from './components/AccountingDocuments'
import PriceCheck from './components/PriceCheck'
import CostMaster from './components/CostMaster'
import CostPage from './components/CostPage'
import Catalogs from './components/Catalogs'
import CatalogBuilder from './components/CatalogBuilder'
import NotificationBell from './components/NotificationBell'
import UserGuideModal from './components/UserGuideModal'
import { PicklistsProvider } from './components/PicklistsContext'
import { findMatch, openDeals, openQuotations } from './lib/dealLink'
import { CompanyModal, ContactModal, DealModal, ActivityModal, TaskModal, QuotationModal, LeadModal } from './components/Modals'
import DocumentSettings from './components/DocumentSettings'
import OrderModal from './components/OrderModal'
import { renderQuotationPdfBlob, loadQuotationPdfItems } from './lib/printQuotation'
import './App.css'

const TITLES = {
  dashboard: 'แดชบอร์ด', companies: 'บริษัทลูกค้า', 'company-detail': 'รายละเอียดบริษัท',
  deals: 'ดีลการขาย', tasks: 'งานติดตาม', quotations: 'ใบเสนอราคา', orders: 'ออเดอร์',
  users: 'ผู้ใช้งาน', products: 'สินค้า', leads: 'ผู้ติดต่อ',
  'finance-review': 'ตรวจสอบยอดโอน', 'accounting-documents': 'เอกสารบัญชี',
  catalogs: 'แคตตาล็อกออนไลน์', 'catalog-builder': 'แคตตาล็อกออนไลน์',
  cost: 'ต้นทุนสินค้า', 'cost-master': 'โครงสร้างราคา'
}

function AppInner({ session }) {
  const { toast, confirm } = useUi()
  const { t } = useLanguage()
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState({ companies: [], contacts: [], deals: [], activities: [], tasks: [], quotations: [] })
  const [settings, setSettings] = useState({})
  const [profile, setProfile] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [showGuide, setShowGuide] = useState(false)
  const [view, setView] = useState('dashboard')
  const [currentCompanyId, setCurrentCompanyId] = useState(null)
  const [currentCatalogId, setCurrentCatalogId] = useState(null)
  const [modal, setModal] = useState(null) // { type, payload }
  const [searchQ, setSearchQ] = useState('')
  const [showResults, setShowResults] = useState(false)
  const [perms, setPerms] = useState(null)   // null = ยังไม่โหลด ใช้แยกจาก "โหลดแล้วไม่มีสิทธิ์"

  const isAdmin = profile?.role === 'admin'
  const isFinance = profile?.role === 'finance'
  const perm = { userId: session.user.id, isAdmin, isFinance }

  // สิทธิ์การมองเห็นตามตำแหน่ง — ใช้ซ่อนเมนู/คอลัมน์เท่านั้น ตัวที่กันข้อมูลจริงคือ RLS กับ view ฝั่งฐานข้อมูล
  // แอดมินได้ทุกอย่างเสมอ ไม่ต้องรอผลโหลด จะได้ไม่มีจังหวะที่เมนูหายไปชั่วขณะ
  const can = (key) => {
    if (isAdmin) return true
    if (!perms) return false
    return !!perms[key]
  }

  useEffect(() => {
    if (!profile?.role) return
    let cancelled = false
    api.fetchRolePermissions()
      .then(({ rows, notReady }) => {
        if (cancelled) return
        // ยังไม่ได้รัน schema.sql ตัวใหม่ — กลับไปใช้กติกาเดิม (บัญชี/แอดมินเห็นหน้าการเงิน)
        if (notReady) { setPerms({ __legacy: true, 'page:price-check': !isFinance, ...(isFinance ? {
          'page:cost': true, 'page:price-structure': true,
          'page:finance-review': true, 'page:accounting-documents': true,
          'field:floor_price': true, 'field:margin_targets': true, 'field:buffer': true,
        } : {}) }); return }
        const mine = {}
        rows.filter(r => r.role === profile.role).forEach(r => { mine[r.key] = r.allowed })
        // เช็คราคาเป็นเครื่องมือของเซลล์มาแต่เดิม ถ้ายังไม่มีแถวในตารางก็ให้เหมือนเดิมไปก่อน
        if (mine['page:price-check'] === undefined) mine['page:price-check'] = !isFinance
        setPerms(mine)
      })
      .catch(() => { if (!cancelled) setPerms({}) })
    return () => { cancelled = true }
  }, [profile?.role, isAdmin, isFinance])

  const reload = async () => {
    try {
      const d = await api.getAllData()
      setData(d)
    } catch (e) {
      toast('โหลดข้อมูลไม่สำเร็จ: ' + e.message, 'error')
    }
  }

  // แยกออกมาเพื่อให้หน้า "ตั้งค่าเอกสาร" เรียกซ้ำได้หลังบันทึก — ใบเสนอราคาที่พิมพ์ต่อจากนั้นจะใช้เทมเพลตใหม่ทันที
  const reloadSettings = async () => {
    const { data: s } = await supabase.from('settings').select('*')
    const map = {}
      ; (s || []).forEach(r => { map[r.key] = r.value })
    setSettings(map)
  }

  useEffect(() => {
    (async () => {
      await reload()
      await reloadSettings()
      try {
        const p = await api.getMyProfile(session.user.id)
        setProfile(p)
        // ฝ่ายบัญชีไม่มีเมนู "แดชบอร์ด" ให้เห็นแล้ว (ดู Sidebar.jsx) ต้องเปลี่ยนหน้าเริ่มต้นไม่ให้ไปโผล่ที่แดชบอร์ดตอน login
        if (p?.role === 'finance') setView('finance-review')
      }
      catch (e) { toast('โหลดข้อมูลผู้ใช้งานไม่สำเร็จ: ' + e.message, 'error') }
      setLoading(false)
    })()
  }, [])

  const nav = (v, companyId) => {
    setView(v)
    if (v === 'company-detail') setCurrentCompanyId(companyId)
  }

  const openCatalog = (id) => { setCurrentCatalogId(id); setView('catalog-builder') }

  const currentUser = { id: session.user.id, name: session.user.user_metadata?.name || session.user.email?.split('@')[0], email: session.user.email }

  const searchResults = useMemo(() => api.searchAll(data, searchQ), [data, searchQ])

  const closeModal = () => setModal(null)

  // ===== Generic wrapped mutations =====
  async function run(fn, successMsg) {
    try {
      const result = await fn()
      toast(successMsg, 'success')
      await reload()
      setReloadKey(k => k + 1)
      return result
    } catch (e) {
      toast('เกิดข้อผิดพลาด: ' + e.message, 'error')
      return null
    }
  }

  const actions = {
    editCompany: (c) => setModal({ type: 'company', payload: { initial: c } }),
    deleteCompany: async (id) => {
      if (!(await confirm('ลบบริษัทนี้? ข้อมูลจะถูกลบถาวร'))) return
      await run(() => api.deleteCompany(id), 'ลบสำเร็จ')
      if (view === 'company-detail') nav('companies')
    },
    addContact: (companyId) => setModal({ type: 'contact', payload: { defaultCompanyId: companyId } }),
    editContact: (companyId, c) => setModal({ type: 'contact', payload: { initial: c, defaultCompanyId: companyId } }),
    deleteContact: async (id) => {
      if (!(await confirm('ลบผู้ติดต่อนี้?'))) return
      await run(() => api.deleteContact(id), 'ลบสำเร็จ')
    },
    addDeal: (companyId) => setModal({ type: 'deal', payload: { defaultCompanyId: companyId } }),
    addDealStage: (stage) => setModal({ type: 'deal', payload: { defaultStage: stage } }),
    editDeal: (d) => setModal({ type: 'deal', payload: { initial: d } }),
    deleteDeal: async (id) => {
      if (!(await confirm('ลบดีลนี้?'))) return
      await run(() => api.deleteDeal(id), 'ลบสำเร็จ')
    },
    moveDealStage: async (id, stage) => {
      await run(() => api.updateDealStage(id, stage), 'เปลี่ยน Stage สำเร็จ')
    },
    addActivity: (companyId) => setModal({ type: 'activity', payload: { defaultCompanyId: companyId } }),
    // บันทึกการติดต่อจากหน้า "ผู้ติดต่อ" — ผูกกับลีดโดยตรง (lead_id) ไม่บังคับต้องมีบริษัท เพราะบางลีดยังไม่ถูกแปลงเป็นลูกค้า
    logLeadActivity: (lead) => setModal({ type: 'activity', payload: { lead } }),
    deleteActivity: async (id) => {
      if (!(await confirm('ลบบันทึกการติดต่อนี้?'))) return
      await run(() => api.deleteActivity(id), 'ลบสำเร็จ')
    },
    addTask: (companyId) => setModal({ type: 'task', payload: { defaultCompanyId: companyId } }),
    editTask: (t) => setModal({ type: 'task', payload: { initial: t } }),
    completeTask: async (id) => { await run(() => api.completeTask(id), 'งานเสร็จสิ้น') },
    deleteTask: async (id) => {
      if (!(await confirm('ลบงานนี้?'))) return
      await run(() => api.deleteTask(id), 'ลบสำเร็จ')
    },
    addQuotation: (companyId) => setModal({ type: 'quotation', payload: { defaultCompanyId: companyId } }),
    editQuotation: (q) => setModal({ type: 'quotation', payload: { initial: q } }),
    quotStatus: async (id, status) => { await run(() => api.updateQuotationStatus(id, status), 'อัปเดตสถานะสำเร็จ') },
    quotPaymentStatus: async (id, payment_status) => { await run(() => api.updateQuotationPaymentStatus(id, payment_status), 'อัปเดตสถานะการชำระสำเร็จ') },
    deleteQuotation: async (id) => {
      if (!(await confirm('ลบใบเสนอราคานี้?'))) return
      await run(() => api.deleteQuotation(id), 'ลบสำเร็จ')
    },
    // ก็อปรายการสินค้า+บริษัทจากดีลไปตั้งต้นใบเสนอราคาใหม่ กันเซลล์ต้องกรอกซ้ำ — ผูก deal_id ไว้ให้เลย แก้ต่อในใบเสนอราคาได้อิสระไม่กระทบดีลเดิม
    createQuotationFromDeal: async (deal) => {
      // มีใบเสนอราคาของงานเดียวกันอยู่แล้วแต่ยังไม่ผูก (เช่นนำเข้าจากไฟล์) — เสนอให้ผูกแทน กันสร้างซ้ำ
      const match = findMatch(deal, openQuotations(data.quotations))
      if (match && await confirm(`มีใบเสนอราคา ${match.quot_no} ที่บริษัท หัวข้อ และมูลค่าตรงกับดีลนี้อยู่แล้ว ต้องการใช้ใบเดิม หรือสร้างใบใหม่?`, { yes: 'ใช้ใบเดิม', no: 'สร้างใบใหม่', tone: 'btn-primary' })) {
        await run(() => api.linkQuotationToDeal(match.id, deal.id), `ผูกกับใบเสนอราคา ${match.quot_no} แล้ว`)
        return
      }
      try {
        const rows = await api.listDealItems(deal.id)
        const items = rows.map(r => ({ product_id: r.product_id || '', description: r.description || r.product?.name || '', quantity: r.quantity, unit_price: r.unit_price }))
        setModal({ type: 'quotation', payload: { initial: { company_id: deal.company_id, subject: deal.name, deal_id: deal.id, customer_contact: deal.owner || '', items } } })
      } catch (e) { toast('โหลดรายการสินค้าของดีลไม่สำเร็จ: ' + e.message, 'error') }
    },
    // ก็อปรายการสินค้า+บริษัทจากใบเสนอราคาไปตั้งต้นดีลใหม่ — ผูกกลับไปที่ deal_id ของใบเสนอราคานี้หลังบันทึกดีลสำเร็จ (ดู saveDeal)
    createDealFromQuotation: async (quot) => {
      const used = new Set(data.quotations.map(q => q.deal_id).filter(Boolean))
      const match = findMatch(quot, openDeals(data.deals, used))
      if (match && await confirm(`มีดีล "${match.name}" (${match.stage}) ที่บริษัท หัวข้อ และมูลค่าตรงกับใบนี้อยู่แล้ว ต้องการใช้ดีลเดิม หรือสร้างดีลใหม่?`, { yes: 'ใช้ดีลเดิม', no: 'สร้างดีลใหม่', tone: 'btn-primary' })) {
        await run(() => api.linkQuotationToDeal(quot.id, match.id), 'ผูกกับดีลเดิมแล้ว')
        return
      }
      try {
        const rows = await api.listQuotationItems(quot.id)
        const items = rows.map(r => ({ product_id: r.product_id || '', description: r.description || '', quantity: r.quantity, unit_price: r.unit_price }))
        setModal({ type: 'deal', payload: { initial: { company_id: quot.company_id, name: quot.subject, items }, linkQuotationId: quot.id } })
      } catch (e) { toast('โหลดรายการสินค้าของใบเสนอราคาไม่สำเร็จ: ' + e.message, 'error') }
    },
    // ลูกค้าเก่ากลับมาซื้อของเดิมซ้ำ — ก็อปรายการสินค้า/บริษัท/เงื่อนไขจากใบเสนอราคาเดิมมาตั้งต้นใบใหม่ ไม่ต้องพิมพ์ซ้ำ
    // ไม่ก็อป id/เลขที่/สถานะ/วันที่/การชำระ/deal_id เพราะเป็นข้อมูลของใบเดิมที่ใบใหม่ต้องเริ่มสดใหม่ (ได้ค่า default จาก QuotationModal เอง)
    copyQuotation: async (quot) => {
      try {
        const rows = await api.listQuotationItems(quot.id)
        const items = rows.map(r => ({ product_id: r.product_id || '', description: r.description || '', quantity: r.quantity, unit_price: r.unit_price }))
        setModal({ type: 'quotation', payload: { initial: {
          company_id: quot.company_id, subject: quot.subject, note: quot.note, sale_phone: quot.sale_phone,
          // ไม่ก็อป proposer_name — ใบใหม่เป็นของคนที่กดคัดลอก ชื่อเหนือเส้นลงชื่อต้องเป็นคนนั้น
          credit_term: quot.credit_term || '', items
        } } })
        toast('คัดลอกข้อมูลแล้ว ตรวจสอบก่อนบันทึก', 'success')
      } catch (e) { toast('คัดลอกใบเสนอราคาไม่สำเร็จ: ' + e.message, 'error') }
    },
    leadStatus: async (id, status) => { await run(() => api.updateLead(id, { status }), 'อัปเดตสถานะสำเร็จ') },
    // เซลล์กรอกผู้ติดต่อเองตอนลูกค้าทักมาเอง หรือได้นามบัตรมาจากงานอีเวนต์ (ไม่ผ่านฟอร์มสาธารณะ)
    addLead: () => setModal({ type: 'lead', payload: {} }),
    editLead: (lead) => setModal({ type: 'lead', payload: { initial: lead } }),
    deleteLead: async (id) => {
      if (!(await confirm('ลบลีดนี้?'))) return
      await run(() => api.deleteLead(id), 'ลบสำเร็จ')
    },
    // ก็อปชื่อ/เบอร์/อีเมลจากลีดไปตั้งต้นลูกค้าใหม่ ตั้งเป็นบุคคลธรรมดาโดย default (เซลล์แก้เป็นนิติบุคคลได้ถ้าจริงๆเป็นบริษัท) — ผูกกลับไปที่ลีดต้นทางหลังบันทึกสำเร็จ (ดู saveCompany)
    convertLeadToCompany: (lead) => {
      setModal({
        type: 'company',
        payload: {
          initial: { name: lead.full_name, customer_type: 'บุคคลธรรมดา', phone: lead.phone || '', email: lead.email || '', note: lead.message || '' },
          linkLeadId: lead.id
        }
      })
    },
    refreshData: reload,

    // ===== Payment Verification (คำขอตรวจยอด) =====
    // สร้าง/แก้ไข/ส่งให้บัญชี/ลบฉบับร่าง ทำที่ปุ่ม "ขอตรวจยอด" ในหน้าออเดอร์ทั้งหมดแล้ว (OrderPaymentModal เรียก api.js ตรงๆ ไม่ผ่าน action ตรงนี้)
    // ฝ่ายบัญชีตัดสินผลตรวจ (ส่ง reviewerName ไปเก็บ + เขียน audit log)
    // อนุมัติ: บัญชีระบุชื่อผู้อนุมัติ (ลายเซ็น) + เลขอ้างอิงบัญชีได้เอง (ดู ReviewModal)
    approvePayment: async (pr, { remark, approverName, financeRefNo } = {}) => { await run(() => api.approvePaymentRequest(pr.id, { remark, reviewerName: approverName || currentUser.name, financeRefNo }), 'อนุมัติแล้ว') },
    needInfoPayment: async (pr, remark) => { await run(() => api.requestMorePaymentInfo(pr.id, { remark, reviewerName: currentUser.name }), 'ส่งกลับให้แก้ไขแล้ว') },
    mismatchPayment: async (pr, remark) => { await run(() => api.markPaymentMismatch(pr.id, { remark, reviewerName: currentUser.name }), 'ทำเครื่องหมายยอดไม่ตรงแล้ว') },
    rejectPayment: async (pr, remark) => { await run(() => api.rejectPaymentRequest(pr.id, { remark, reviewerName: currentUser.name }), 'ปฏิเสธคำขอแล้ว') },
    // ลบคำขอตรวจสอบยอดโอน — เฉพาะแอดมิน (ปุ่มถูกซ่อนจากคนอื่นแล้วฝั่ง UI แต่กันไว้อีกชั้นด้วย confirm)
    deletePaymentRequestRow: async (id) => {
      if (!(await confirm('ลบคำขอตรวจสอบยอดโอนนี้? ลบแล้วกู้คืนไม่ได้'))) return
      await run(() => api.deletePaymentRequest(id), 'ลบสำเร็จ')
    },
    // ลบคำขอเอกสารบัญชี — เฉพาะแอดมิน
    deleteAccountingDocRequestRow: async (id) => {
      if (!(await confirm('ลบคำขอเอกสารบัญชีนี้? ลบแล้วกู้คืนไม่ได้'))) return
      await run(() => api.deleteAccountingDocRequest(id), 'ลบสำเร็จ')
    },

    // ===== Orders (รันเลขออเดอร์เพื่อเปิดบิลในระบบบัญชีอื่น) =====
    addOrder: () => setModal({ type: 'order', payload: {} }),
    cancelOrder: async (order, reason) => {
      await run(() => api.cancelOrder(order.id, reason, currentUser.name), 'ยกเลิกออเดอร์แล้ว')
    },
  }

  const saveCompany = async (f, files = []) => {
    // ถ้าลูกค้านี้ถูกสร้างจากปุ่ม "สร้างเป็นลูกค้า" ในหน้าลีด ต้องผูก converted_company_id กลับไปที่ลีดต้นทางหลังสร้างสำเร็จ
    const linkLeadId = modal?.payload?.linkLeadId
    closeModal()
    if (!f.name?.trim()) { toast('กรุณากรอกชื่อบริษัท', 'error'); return }
    try {
      const company = f.id
        ? await api.updateCompany(f.id, f)
        : await api.addCompany({ ...f, created_by: session.user.id })
      if (files.length) {
        const attachments = await Promise.all(files.map(file => api.uploadAttachment(company.id, file, currentUser.name)))
        attachments.forEach((attachment, i) => {
          api.uploadAttachmentToDrive(company, attachment, files[i]).catch(err => toast('มิเรอร์ไฟล์ขึ้น Google Drive ไม่สำเร็จ: ' + err.message, 'error'))
        })
      }
      if (!f.id && linkLeadId) {
        await api.updateLead(linkLeadId, { converted_company_id: company.id, status: 'ปิดเป็นลูกค้าแล้ว' })
      }
      toast(f.id ? 'อัปเดตสำเร็จ' : 'เพิ่มบริษัทสำเร็จ', 'success')
      await reload()
      setReloadKey(k => k + 1)
    } catch (e) {
      toast('เกิดข้อผิดพลาด: ' + e.message, 'error')
    }
  }
  const saveContact = async (f) => {
    closeModal()
    if (!f.full_name?.trim()) { toast('กรุณากรอกชื่อ', 'error'); return }
    if (!f.company_id) { toast('กรุณาเลือกบริษัท', 'error'); return }
    if (f.id) await run(() => api.updateContact(f.id, f), 'อัปเดตสำเร็จ')
    else await run(() => api.addContact(f), 'เพิ่มผู้ติดต่อสำเร็จ')
  }
  const saveDeal = async (f, items = []) => {
    // ถ้าดีลนี้ถูกสร้างจากปุ่ม "สร้างดีล" ในใบเสนอราคา ต้องผูก deal_id กลับไปที่ใบเสนอราคาต้นทางหลังสร้างสำเร็จ
    const linkQuotationId = modal?.payload?.linkQuotationId
    closeModal()
    if (!f.name?.trim()) { toast('กรุณากรอกชื่อดีล', 'error'); return }
    if (!f.company_id) { toast('กรุณาเลือกบริษัท', 'error'); return }
    if (f.id) {
      await run(async () => {
        const deal = await api.updateDealWithItems(f.id, f, items)
        // มีวันที่ follow up = สร้าง/อัปเดตงานติดตามให้ตรงกันเสมอ กันงานหลุดเวลาเซลล์เลื่อนนัด
        if (f.follow_up_date) await api.syncDealFollowUpTask(deal, f.follow_up_date, f.owner || currentUser.name, session.user.id)
        return deal
      }, 'อัปเดตดีลสำเร็จ')
    } else {
      await run(async () => {
        const deal = await api.addDealWithItems({ ...f, created_by: session.user.id }, items)
        if (linkQuotationId) await api.updateQuotation(linkQuotationId, { deal_id: deal.id })
        if (f.follow_up_date) await api.syncDealFollowUpTask(deal, f.follow_up_date, f.owner || currentUser.name, session.user.id)
        return deal
      }, 'เพิ่มดีลสำเร็จ')
    }
  }
  const saveActivity = async (f) => {
    closeModal()
    if (!f.subject?.trim()) { toast('กรุณากรอกหัวข้อ', 'error'); return }
    // ผูกได้ทั้งกับบริษัท (ทางเดิม) หรือกับลีดโดยตรง (บันทึกจากหน้าผู้ติดต่อ ก่อนแปลงเป็นลูกค้า) — ต้องมีอย่างน้อยหนึ่งอย่าง
    if (!f.company_id && !f.lead_id) { toast('กรุณาเลือกบริษัท', 'error'); return }
    // follow_up_date/lead_status เป็นแค่ input ช่วยของ ActivityModal ไม่ใช่คอลัมน์จริงของ activities ต้องตัดออกก่อนบันทึก
    const { follow_up_date, lead_status, ...activityFields } = f
    await run(async () => {
      const saved = await api.addActivity(activityFields)
      // กรอกวันที่ติดตามมา = สร้างงานติดตามให้อัตโนมัติ กันต้องไปกรอกซ้ำที่หน้า "งานติดตาม" เอง
      if (follow_up_date) {
        await api.addTask({
          company_id: activityFields.company_id || null, lead_id: activityFields.lead_id || null,
          subject: `ติดตาม: ${activityFields.subject}`, due_date: follow_up_date,
          // เก็บรายละเอียดที่บันทึกไว้ตอนติดต่อมาด้วย ไม่งั้นเปิดงานติดตามแล้วไม่รู้ว่าต้องทำอะไรต่อ
          note: activityFields.detail || null,
          owner: activityFields.recorded_by || currentUser.name, created_by: session.user.id,
        })
      }
      if (activityFields.lead_id && lead_status) await api.updateLead(activityFields.lead_id, { status: lead_status })
      return saved
    }, 'บันทึกสำเร็จ')
  }
  const saveTask = async (f) => {
    closeModal()
    if (!f.subject?.trim()) { toast('กรุณากรอกหัวข้องาน', 'error'); return }
    if (f.id) await run(() => api.updateTask(f.id, f), 'อัปเดตสำเร็จ')
    else await run(() => api.addTask({ ...f, created_by: session.user.id }), 'เพิ่มงานสำเร็จ')
  }
  const saveLead = async (f) => {
    closeModal()
    if (!f.subject?.trim()) { toast('กรุณากรอกหัวข้อ', 'error'); return }
    if (!f.full_name?.trim()) { toast('กรุณากรอกชื่อ-นามสกุล', 'error'); return }
    if (!f.phone?.trim()) { toast('กรุณากรอกเบอร์โทรศัพท์', 'error'); return }
    if (f.id) await run(() => api.updateLead(f.id, f), 'อัปเดตสำเร็จ')
    else await run(() => api.addLead(f), 'เพิ่มผู้ติดต่อสำเร็จ')
  }
  const saveOrder = async (fields, items) => {
    closeModal()
    const order = await run(() => api.addOrderWithItems(fields, items), 'สร้างออเดอร์สำเร็จ')
    if (order) toast(`เลขที่ออเดอร์: ${order.order_no}`, 'success')
  }
  // อัปโหลดสำเนา PDF ของใบเสนอราคาขึ้น Google Drive อัตโนมัติหลังบันทึก — ทำเป็น background ไม่บล็อกผู้ใช้ ถ้าพลาดแค่เตือน ไม่กระทบข้อมูลที่บันทึกไปแล้วใน Supabase
  const mirrorQuotationToDrive = async (quot) => {
    try {
      const company = data.companies.find(c => c.id === quot.company_id)
      const items = await loadQuotationPdfItems(quot.id)
      const pdfBlob = await renderQuotationPdfBlob(quot, company, settings, items)
      await api.uploadQuotationPdfToDrive(quot, pdfBlob)
    } catch (e) {
      toast('อัปโหลดสำเนาขึ้น Google Drive ไม่สำเร็จ: ' + e.message, 'error')
    }
  }

  const saveQuotation = async (f, items = []) => {
    closeModal()
    if (!f.subject?.trim()) { toast('กรุณากรอกหัวข้อ', 'error'); return }
    if (!f.company_id) { toast('กรุณาเลือกบริษัท', 'error'); return }
    const quot = f.id
      ? await run(() => api.updateQuotationWithItems(f.id, f, items), 'อัปเดตใบเสนอราคาสำเร็จ')
      : await run(() => api.addQuotationWithItems(f, items), 'สร้างใบเสนอราคาสำเร็จ')
    if (quot) mirrorQuotationToDrive(quot)
  }

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="logo-big">Worldtech</div>
        <div className="logo-sub">B2B CRM System</div>
        <div className="spinner" />
      </div>
    )
  }

  const currentCompany = data.companies.find(c => c.id === currentCompanyId)
  const addBtnMap = {
    companies: () => actions.editCompany(null),
    deals: () => actions.addDeal(null),
    tasks: () => actions.addTask(null),
    quotations: () => actions.addQuotation(null),
  }

  return (
    <div id="app">
      {showGuide && <UserGuideModal onClose={() => setShowGuide(false)} />}
      <Sidebar activeView={view} onNav={nav} user={currentUser} isAdmin={isAdmin} isFinance={isFinance}
        can={can} onLogout={() => supabase.auth.signOut()} />
      <div className="main-content">
        <div className="topbar">
          <div className="topbar-title">{t(TITLES[view])}</div>
          <div className="search-wrap">
            <input className="search-input" placeholder={t('ค้นหา...')} value={searchQ}
              onChange={e => { setSearchQ(e.target.value); setShowResults(e.target.value.length >= 2) }}
              onBlur={() => setTimeout(() => setShowResults(false), 150)} />
            {showResults && (
              <div className="search-results">
                {searchResults.length ? searchResults.map((item, i) => (
                  <div className="search-item" key={i} onMouseDown={() => {
                    setSearchQ(''); setShowResults(false)
                    if (item.type === 'company') nav('company-detail', item.id)
                    else if (item.type === 'contact') nav('company-detail', item.id)
                    else if (item.type === 'deal') nav('deals')
                  }}>
                    <span className={`badge ${item.type === 'company' ? 'badge-navy' : item.type === 'contact' ? 'badge-blue' : 'badge-yellow'}`} style={{ fontSize: 10 }}>
                      {item.type === 'company' ? 'บริษัท' : item.type === 'contact' ? 'ผู้ติดต่อ' : 'ดีล'}
                    </span>
                    <div><div className="search-item-label">{item.label}</div><div className="search-item-sub">{item.sub}</div></div>
                  </div>
                )) : <div style={{ padding: '12px 14px', color: 'var(--text-light)', fontSize: 13 }}>ไม่พบผลลัพธ์</div>}
              </div>
            )}
          </div>
          {/* คู่มือการใช้งาน — วางไว้มุมขวาบนให้เปิดได้จากทุกหน้า */}
          <button className="btn btn-outline btn-sm" onClick={() => setShowGuide(true)} title={t('คู่มือการใช้งาน')}>{t('คู่มือ')}</button>
          <NotificationBell onNav={nav} />
          {addBtnMap[view] && <button className="btn btn-primary btn-sm" onClick={addBtnMap[view]}>+ เพิ่มใหม่</button>}
        </div>

        <div className="content-area">
          {view === 'dashboard' && <Dashboard data={data} onNav={nav} />}
          {view === 'companies' && (
            <Companies perm={perm} reloadKey={reloadKey} onOpen={(id) => nav('company-detail', id)} onEdit={actions.editCompany} onDelete={actions.deleteCompany} />
          )}
          {view === 'company-detail' && currentCompany && (
            <CompanyDetail
              company={currentCompany}
              contacts={data.contacts.filter(c => c.company_id === currentCompanyId)}
              deals={data.deals.filter(d => d.company_id === currentCompanyId)}
              activities={data.activities.filter(a => a.company_id === currentCompanyId)}
              tasks={data.tasks.filter(t => t.company_id === currentCompanyId)}
              quotations={data.quotations.filter(q => q.company_id === currentCompanyId)}
              settings={settings}
              perm={perm}
              currentUserName={currentUser.name}
              onBack={() => nav('companies')}
              actions={actions}
            />
          )}
          {view === 'leads' && (
            <Leads perm={perm} reloadKey={reloadKey} onNavCompany={(id) => nav('company-detail', id)} onAdd={actions.addLead} onEdit={actions.editLead} onCreateCompany={actions.convertLeadToCompany} onStatusChange={actions.leadStatus} onDelete={actions.deleteLead} onLogActivity={actions.logLeadActivity} />
          )}
          {view === 'deals' && (
            <Deals perm={perm} deals={data.deals} companies={data.companies} quotations={data.quotations} currentUser={currentUser} onChanged={reload} onAdd={() => actions.addDeal(null)} onAddStage={actions.addDealStage} onEdit={actions.editDeal} onDelete={actions.deleteDeal} onMoveStage={actions.moveDealStage} onCreateQuotation={actions.createQuotationFromDeal} />
          )}
          {view === 'tasks' && (
            <Tasks perm={perm} reloadKey={reloadKey} onNavCompany={(id) => nav('company-detail', id)} onAdd={() => actions.addTask(null)} onEdit={actions.editTask} onComplete={actions.completeTask} onDelete={actions.deleteTask} />
          )}
          {view === 'quotations' && (
            <Quotations onChanged={reload} perm={perm} reloadKey={reloadKey} settings={settings} deals={data.deals} isAdmin={isAdmin} companies={data.companies} currentUser={currentUser} onNav={nav} onAdd={() => actions.addQuotation(null)} onEdit={actions.editQuotation} onCopy={actions.copyQuotation} onStatusChange={actions.quotStatus} onPaymentStatusChange={actions.quotPaymentStatus} onDelete={actions.deleteQuotation} onCreateDeal={actions.createDealFromQuotation} />
          )}
          {view === 'orders' && (
            <Orders reloadKey={reloadKey} companies={data.companies} quotations={data.quotations} perm={perm} currentUser={currentUser} settings={settings} onAdd={actions.addOrder} onCancel={actions.cancelOrder} onChanged={reload} />
          )}
          {view === 'users' && isAdmin && <Users currentUserId={session.user.id} accessToken={session.access_token} />}
          {view === 'document-settings' && isAdmin && <DocumentSettings settings={settings} isAdmin={isAdmin} onSaved={reloadSettings} onBack={() => nav('quotations')} />}
          {view === 'products' && <Products perm={perm} />}
          {view === 'catalogs' && <Catalogs perm={perm} currentUser={currentUser} onOpen={openCatalog} />}
          {view === 'catalog-builder' && currentCatalogId && (
            <CatalogBuilder catalogId={currentCatalogId} perm={perm} currentUser={currentUser} onBack={() => nav('catalogs')} />
          )}
          {view === 'price-check' && !isFinance && <PriceCheck perm={perm} />}
          {view === 'cost' && can('page:cost') && <CostPage currentUserName={currentUser.name} />}
          {view === 'cost-master' && can('page:price-structure') && (
            <CostMaster currentUserName={currentUser.name} can={can}
              canEdit={isFinance || isAdmin}
              onGoToCost={can('page:cost') ? () => nav('cost') : null} />
          )}
          {view === 'finance-review' && (isFinance || isAdmin) && (
            <FinanceReview reloadKey={reloadKey} currentUserName={currentUser.name} perm={perm} onApprove={actions.approvePayment} onNeedInfo={actions.needInfoPayment} onMismatch={actions.mismatchPayment} onReject={actions.rejectPayment} onDelete={actions.deletePaymentRequestRow} />
          )}
          {view === 'accounting-documents' && (isFinance || isAdmin) && (
            <AccountingDocuments reloadKey={reloadKey} currentUserName={currentUser.name} perm={perm} onDelete={actions.deleteAccountingDocRequestRow} />
          )}
        </div>
      </div>

      {modal?.type === 'company' && <CompanyModal initial={modal.payload?.initial} isAdmin={isAdmin} onClose={closeModal} onSave={saveCompany} />}
      {modal?.type === 'contact' && <ContactModal initial={modal.payload?.initial} companies={data.companies} defaultCompanyId={modal.payload?.defaultCompanyId} onClose={closeModal} onSave={saveContact} />}
      {modal?.type === 'deal' && <DealModal initial={modal.payload?.initial} companies={data.companies} defaultCompanyId={modal.payload?.defaultCompanyId} defaultStage={modal.payload?.defaultStage} isAdmin={isAdmin} currentUserName={currentUser.name} onClose={closeModal} onSave={saveDeal} />}
      {modal?.type === 'activity' && <ActivityModal companies={data.companies} contacts={data.contacts} activities={data.activities} defaultCompanyId={modal.payload?.defaultCompanyId} lead={modal.payload?.lead} currentUserName={currentUser.name} isAdmin={isAdmin} onClose={closeModal} onSave={saveActivity} />}
      {modal?.type === 'task' && <TaskModal initial={modal.payload?.initial} companies={data.companies} quotations={data.quotations} defaultCompanyId={modal.payload?.defaultCompanyId} currentUserName={currentUser.name} isAdmin={isAdmin} onClose={closeModal} onSave={saveTask} />}
      {modal?.type === 'quotation' && <QuotationModal initial={modal.payload?.initial} companies={data.companies} settings={settings} defaultCompanyId={modal.payload?.defaultCompanyId} currentUserName={currentUser.name} isAdmin={isAdmin} onClose={closeModal} onSave={saveQuotation} />}
      {modal?.type === 'lead' && <LeadModal initial={modal.payload?.initial} isAdmin={isAdmin} onClose={closeModal} onSave={saveLead} />}
      {modal?.type === 'order' && <OrderModal companies={data.companies} quotations={data.quotations} currentUser={currentUser} onClose={closeModal} onSave={saveOrder} />}
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(undefined) // undefined = loading, null = logged out

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  if (session === undefined) {
    return (
      <div className="loading-screen">
        <div className="logo-big">Worldtech</div>
        <div className="spinner" />
      </div>
    )
  }

  return (
    <LanguageProvider>
      <UiProvider>
        {session ? (
          <PicklistsProvider>
            <AppInner session={session} />
          </PicklistsProvider>
        ) : <Login />}
      </UiProvider>
    </LanguageProvider>
  )
}
