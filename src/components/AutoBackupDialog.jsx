import { useEffect, useState } from 'react'
import { TIER_LABEL, backupFileLabel, backupHealth, formatBytes, offsiteHealth } from '../lib/autoBackup.js'
import ProductDialog from './ProductDialog.jsx'

const HEALTH_CLASS = { ok: 'notice', warn: 'notice backup-reminder', error: 'alert' }

// หน้าต่าง "ไฟล์สำรองอัตโนมัติ" (admin / Store/QC): ระบบสำรองลง Supabase ทุกวัน 18:00
// ให้คนดาวน์โหลดไฟล์รายเดือนเก็บไว้นอกระบบเดือนละครั้ง
// latest = ผลสำรองครั้งล่าสุด, latestOffsite = ผลทำสำเนา Google Drive ล่าสุด (null = ยังไม่ได้ตั้งค่า)
// onDownloaded() เรียกเมื่อดาวน์โหลดสำเร็จ
export default function AutoBackupDialog({ repository, latest, latestOffsite, onDownloaded, onClose }) {
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [downloading, setDownloading] = useState(null)
  const [downloadError, setDownloadError] = useState(null)

  useEffect(() => {
    let cancelled = false
    repository.listBackupFiles().then(({ files: list, error }) => {
      if (cancelled) return
      setFiles(list)
      setLoadError(error)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [repository])

  const download = async (path) => {
    setDownloading(path)
    setDownloadError(null)
    const { url, error } = await repository.getBackupDownloadUrl(path)
    setDownloading(null)
    if (!url) {
      setDownloadError(error ?? 'ขอลิงก์ดาวน์โหลดไม่สำเร็จ กรุณาลองใหม่')
      return
    }
    // ลิงก์ตั้งชื่อไฟล์และสั่งดาวน์โหลดไว้แล้ว เปิดในหน้าเดิมได้โดยไม่ออกจากแอป
    const link = document.createElement('a')
    link.href = url
    link.rel = 'noopener'
    document.body.append(link)
    link.click()
    link.remove()
    onDownloaded?.()
  }

  const health = backupHealth(latest)
  const drive = offsiteHealth(latestOffsite)
  const hasCost = files.some((f) => f.cost)

  return (
    <ProductDialog open label="ไฟล์สำรองอัตโนมัติ" onRequestClose={onClose} className="product-dialog backup-dialog">
      <div className="panel">
        <div className="panel-head">ไฟล์สำรองอัตโนมัติ</div>
        <div className="panel-body">
          <p className={HEALTH_CLASS[health.level]} role={health.level === 'error' ? 'alert' : 'status'}>
            {health.text}
          </p>
          <p className="hint">
            ระบบสำรองข้อมูลทั้งหมด (สินค้า ประวัติ ยอดขาย ชุดสินค้า ผังชั้นวาง) ทุกวันเวลา 18:00 น. เก็บรายวัน 14 ไฟล์
            รายสัปดาห์ 8 ไฟล์ และรายเดือน 12 ไฟล์ ไม่รวมรูปสินค้า
            {hasCost && ' ราคาทุนแยกเป็นอีกไฟล์ เห็นเฉพาะ Developer, กรรมการผู้จัดการ และฝ่ายบัญชี'}
          </p>
          {drive ? (
            <>
              <p className={HEALTH_CLASS[drive.level]} role={drive.level === 'error' ? 'alert' : 'status'}>
                {drive.text}
              </p>
              <p className="hint">
                ทุกวันเวลา 19:00 น. ระบบคัดลอกไฟล์สำรอง รูปสินค้า และรายชื่อผู้ใช้ ไปเก็บในโฟลเดอร์ "TTV-Stock Backup"
                ใน Google Drive ของบริษัท ใช้กู้คืนได้แม้ Supabase ใช้งานไม่ได้ทั้งหมด ไม่ต้องดาวน์โหลดเอง
              </p>
            </>
          ) : (
            <p className="hint">
              <strong>เดือนละครั้ง:</strong> ดาวน์โหลดไฟล์รายเดือนล่าสุด เก็บไว้ในคอมหรือ Google Drive
              เผื่อกรณีที่ระบบ Supabase มีปัญหาทั้งหมด (ไฟล์ .json.gz ใช้กู้คืนข้อมูล ถ้าต้องการเปิดอ่านเองให้กด "สำรองข้อมูล" เพื่อได้ไฟล์ Excel)
            </p>
          )}

          {downloadError && (
            <p className="alert" role="alert">
              {downloadError}
            </p>
          )}

          {loading ? (
            <p role="status">กำลังโหลดรายการไฟล์…</p>
          ) : loadError ? (
            <p className="alert" role="alert">
              โหลดรายการไฟล์ไม่สำเร็จ: {loadError}
            </p>
          ) : files.length === 0 ? (
            <p className="dim">ยังไม่มีไฟล์สำรอง</p>
          ) : (
            <table className="issue-table cards-sm backup-table">
              <thead>
                <tr>
                  <th>ชนิด</th>
                  <th>วันที่</th>
                  <th>ขนาด</th>
                  <th aria-label="ดาวน์โหลด" />
                </tr>
              </thead>
              <tbody>
                {files.map((file) => (
                  <tr key={file.path}>
                    <td data-label="ชนิด">
                      <span className={`backup-tier tier-${file.tier}`}>{TIER_LABEL[file.tier]}</span>
                      {file.cost && <span className="backup-tier"> ราคาทุน</span>}
                    </td>
                    <td className="cell-main" data-label="วันที่">
                      {backupFileLabel(file.path)}
                    </td>
                    <td className="cell-hide-sm" data-label="ขนาด">
                      {formatBytes(file.size)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-backup"
                        onClick={() => download(file.path)}
                        disabled={downloading !== null}
                      >
                        <span aria-hidden="true">⤓</span> {downloading === file.path ? 'กำลังเตรียม…' : 'ดาวน์โหลด'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            ปิด
          </button>
        </div>
      </div>
    </ProductDialog>
  )
}
