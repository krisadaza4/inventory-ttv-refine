// แถวท้ายรายการผลค้นหาในช่องเลือกสินค้า: กดเพื่อแสดงรายการที่เหลือทั้งหมด
export default function PickMore({ hidden, onShowAll }) {
  if (hidden <= 0) return null
  return (
    <li>
      <button type="button" className="pick-item pick-more" onClick={onShowAll}>
        แสดงอีก {hidden} รายการ
      </button>
    </li>
  )
}
