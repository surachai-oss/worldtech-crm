// นิยามกลุ่มสิทธิ์ แยกไฟล์ไว้เพราะเป็นข้อมูลล้วน ไม่ต้องพึ่ง supabase client
// กลุ่มข้อมูลอ่อนไหว: warn คือเหตุผลว่าทำไมการเปิดถึงต้องคิด ใช้โชว์ในหน้าตั้งค่า
export const PERMISSION_GROUPS = [
  {
    group: 'เข้าหน้าไหนได้บ้าง',
    keys: [
      { key: 'page:price-check',          label: 'เช็คราคา' },
      { key: 'page:price-structure',      label: 'โครงสร้างราคา (ดูอย่างเดียว)', note: 'แก้ไขได้เฉพาะบัญชีและแอดมินเสมอ ตั้งค่าตรงนี้ไม่เปิดสิทธิ์แก้ไข' },
      { key: 'page:cost',                 label: 'ต้นทุนสินค้า', warn: 'หน้านี้มีตัวเลขต้นทุนตรงๆ' },
      { key: 'page:finance-review',       label: 'ตรวจสอบยอดโอน' },
      { key: 'page:accounting-documents', label: 'เอกสารบัญชี' },
    ],
  },
  {
    group: 'กลุ่มข้อมูลอ่อนไหวในหน้าโครงสร้างราคา',
    intro: 'สามกลุ่มนี้คำนวณกลับเป็นต้นทุนได้ เพราะ Margin = (1 − Buffer − (ต้นทุน + ค่าขนส่ง) ÷ ราคาขายปกติ) × 100 — เซลล์เห็นราคาขายปกติอยู่แล้ว',
    keys: [
      { key: 'field:floor_price',    label: 'Floor Price',       warn: 'ถ้าราคานี้มาจากราคาเท่าทุน เอาไปถอดเป็นต้นทุนได้ตรงๆ' },
      { key: 'field:margin_targets', label: 'Margin เป้าหมาย/ขั้นต่ำ', warn: 'ย้ายข้างสมการแล้วได้ต้นทุนเป๊ะ' },
      { key: 'field:buffer',         label: 'Buffer',            warn: 'เป็นตัวแปรที่ขาดอยู่ตัวเดียวในสมการ' },
    ],
  },
]

export const PERMISSION_ROLES = ['finance', 'sale']   // admin ได้ทุกอย่างเสมอ ไม่ต้องตั้ง

