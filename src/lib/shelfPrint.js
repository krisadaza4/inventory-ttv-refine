// พิมพ์ผังชั้นวางเฉพาะโซนและช่วงคอลัมน์ที่เลือก (กระดาษ A4 แนวนอน)
// เรียงซ้าย-ขวาเหมือนผัง 2D ในแอป (ยืนในทางเดินหันหน้าเข้าแร็ค) ในช่องแสดงสินค้าครบทุกรายการ
import { formatThaiDateTime } from './dateFormat.js'
import { formatQuantity } from './numberFormat.js'
import { cellHue, formatCellCode } from './shelf.js'
import { aisleViewReversed } from './shelf3d.js'

const escapeHtml = (text) =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

// ช่วงคอลัมน์ที่พิมพ์ได้ (กลับลำดับ/เกินขอบให้อัตโนมัติ)
export function printColumnRange(zone, from, to) {
  const clamp = (n, fallback) => Math.min(zone.cols, Math.max(1, Number.isInteger(Number(n)) && Number(n) > 0 ? Number(n) : fallback))
  const a = clamp(from, 1)
  const b = clamp(to, zone.cols)
  return { from: Math.min(a, b), to: Math.max(a, b) }
}

// คอลัมน์ตามลำดับที่เห็นจากซ้าย + มีทางเดิน (เสาตั้ง) ทางขวาของคอลัมน์นั้นไหม
export function printColumns(zone, from, to) {
  const range = printColumnRange(zone, from, to)
  const reversed = aisleViewReversed(zone)
  const gaps = new Set(zone.gapAfter ?? [])
  const cols = []
  for (let c = range.from; c <= range.to; c += 1) cols.push(c)
  if (reversed) cols.reverse()
  return cols.map((col, i) => {
    const next = cols[i + 1]
    return { col, gapRight: next !== undefined && gaps.has(Math.min(col, next)) }
  })
}

const cellTint = (cell, firstSku) => {
  if (cell?.color === 'gray') return 'hsl(0 0% 90%)'
  if (cell?.color) return `hsl(${Number(cell.color)} 70% 90%)`
  if (firstSku) return `hsl(${cellHue(firstSku)} 70% 92%)`
  return null
}

function cellHtml(zone, col, level, { cellMap, byCell, productMap }) {
  const key = formatCellCode(zone.code, col, level)
  const cell = cellMap.get(key)
  const list = byCell.get(key) ?? []
  const tag = `<div class="tag">${escapeHtml(cell?.label || key)}</div>`
  if (cell?.removed) return `<td class="gone">${tag}</td>`
  const items = list.map((p) => {
    const product = productMap.get(p.productId)
    const name = product?.sku || product?.name || 'ไม่พบสินค้า'
    const qty = p.qty === null || p.qty === undefined ? '' : ` <b>= ${formatQuantity(p.qty)}</b>`
    return `<div class="item"><span>${escapeHtml(name)}</span>${qty}</div>`
  })
  const firstSku = list.length ? productMap.get(list[0].productId)?.sku : null
  const tint = cellTint(cell, firstSku)
  return `<td${tint ? ` style="background:${tint}"` : ''}><div class="items">${items.join('')}</div>${tag}</td>`
}

export function shelfPrintHtml({ zone, from, to, cellMap, byCell, productMap, now = new Date() }) {
  const range = printColumnRange(zone, from, to)
  const columns = printColumns(zone, range.from, range.to)
  const ctx = { cellMap, byCell, productMap }
  const gapCell = (c) => (c.gapRight ? '<td class="gap"></td>' : '')
  const gapHead = (c) => (c.gapRight ? '<th class="gap"></th>' : '')

  const head = columns.map((c) => `<th>คอลัมน์ ${c.col}</th>${gapHead(c)}`).join('')
  const rows = []
  for (let level = zone.levels; level >= 1; level -= 1) {
    rows.push(`<tr><th class="lv">ชั้น ${level}</th>${columns.map((c) => cellHtml(zone, c.col, level, ctx) + gapCell(c)).join('')}</tr>`)
  }

  const whole = range.from === 1 && range.to === zone.cols
  const title = `ผังชั้นวาง โซน ${zone.code}${zone.name ? ` (${zone.name})` : ''}${whole ? '' : ` · คอลัมน์ ${range.from}–${range.to}`}`
  const side = aisleViewReversed(zone) ? 'ขวา' : 'ซ้าย'
  const small = columns.length > 10

  return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(title)}</title>
<style>
@page{size:A4 landscape;margin:8mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Sarabun","Noto Sans Thai","Leelawadee UI",Tahoma,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1{font-size:16pt;margin:0 0 2mm}
.sub{font-size:9pt;color:#444;margin:0 0 3mm}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:${small ? '7.5pt' : '9.5pt'}}
th,td{border:1px solid #555;vertical-align:top;padding:0}
thead th{background:#eee;padding:1mm;font-size:${small ? '7.5pt' : '9pt'}}
th.lv{width:${small ? '11mm' : '14mm'};background:#eee;font-weight:600;vertical-align:middle;padding:0 1mm;white-space:nowrap}
th.gap,td.gap{width:2.5mm;border:0;background:#fff}
td{height:${Math.floor(150 / zone.levels)}mm;position:relative}
.items{padding:1mm 1mm 5mm}
.item{line-height:1.25;word-break:break-word}
.item span{font-weight:700}
.tag{position:absolute;left:0;right:0;bottom:0;border-top:1px solid #999;background:#fff6c8;text-align:center;font-size:${small ? '7pt' : '8pt'};font-weight:600}
td.gone{background:repeating-linear-gradient(45deg,#ddd 0 2mm,#fff 2mm 4mm)}
tr{page-break-inside:avoid}
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p class="sub">มองจากทางเดินหันหน้าเข้าแร็ค คอลัมน์ 1 อยู่ทาง${side} · ช่องลายขีด = ช่องที่ปิดไว้ · พิมพ์เมื่อ ${escapeHtml(formatThaiDateTime(now))}</p>
<table>
<thead><tr><th class="lv"></th>${head}</tr></thead>
<tbody>
${rows.join('\n')}
</tbody>
</table>
</body>
</html>
`
}

// พิมพ์ผ่าน iframe ที่ซ่อนไว้ (ไม่เปิดแท็บใหม่ ไม่โดนบล็อกป๊อปอัป)
export function printHtml(html) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.onload = () => {
    const win = frame.contentWindow
    win.onafterprint = () => setTimeout(() => frame.remove(), 0)
    win.focus()
    win.print()
    setTimeout(() => frame.remove(), 60_000)
  }
  frame.srcdoc = html
  document.body.append(frame)
}
