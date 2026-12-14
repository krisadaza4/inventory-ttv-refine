/**
 * TTV Stock — ทำสำเนาข้อมูลไว้ใน Google Drive ของบริษัทอัตโนมัติ (v1.31.0)
 *
 * ติดตั้งครั้งเดียวในบัญชี Google ของบริษัท (ดู docs/disaster-recovery.md หัวข้อ "ติดตั้งสำเนา Google Drive"):
 *   1) script.google.com > New project > วางไฟล์นี้แทน Code.gs และวาง appsscript.json (Project Settings > Show manifest)
 *   2) Project Settings > Script Properties เพิ่ม
 *        ENDPOINT = https://<project-ref>.supabase.co/functions/v1/offsite-export
 *        TOKEN    = ค่า offsite_export_token จาก Vault
 *   3) เลือกฟังก์ชัน setup แล้วกด Run (อนุญาตสิทธิ์ Drive และการเชื่อมต่อภายนอก)
 *
 * ทุกวัน 19:00 (หลังระบบสำรอง 18:00) จะคัดลอก
 *   database/<daily|weekly|monthly>/  ไฟล์สำรองที่ยังไม่มีใน Drive (ไม่ลบของเก่า เก็บถาวร)
 *   images/                           รูปสินค้าที่ยังไม่มีหรือมีการเปลี่ยน (ชื่อไฟล์ = path ใน bucket แทน / ด้วย __)
 *   users/users-latest.json           รายชื่อผู้ใช้ (id, อีเมล) ไม่มีรหัสผ่าน
 * แล้วรายงานผลกลับไปที่ระบบ (แอปแสดงในหน้า "ไฟล์สำรองอัตโนมัติ")
 * ถ้ารูปเยอะจนทำไม่เสร็จใน 1 รอบ จะตั้งรอบต่อให้เองอีก 1 นาที
 */

var ROOT_NAME = 'TTV-Stock Backup'
var TIME_BUDGET_MS = 4.5 * 60 * 1000 // Apps Script หยุดที่ 6 นาที เผื่อเวลารายงานผล
var SIGN_BATCH = 50

function setup() {
  var props = PropertiesService.getScriptProperties()
  if (!props.getProperty('ENDPOINT') || !props.getProperty('TOKEN')) {
    throw new Error('ยังไม่ได้ใส่ ENDPOINT และ TOKEN ใน Script Properties')
  }
  rootFolder_()
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t)
  })
  ScriptApp.newTrigger('run').timeBased().everyDays(1).atHour(19).inTimezone('Asia/Bangkok').create()
  run()
}

function continueRun() {
  run()
}

function run() {
  var started = Date.now()
  clearContinueTriggers_()
  var result = { backups_copied: 0, images_copied: 0, images_remaining: 0 }
  try {
    var manifest = call_({ action: 'manifest' })
    var root = rootFolder_()

    // 1) ไฟล์สำรองฐานข้อมูล
    var database = child_(root, 'database')
    manifest.backups.forEach(function (b) {
      var parts = b.path.split('/')
      var folder = child_(database, parts[0])
      if (folder.getFilesByName(parts[1]).hasNext()) return
      var blob = fetch_(b.url).setName(parts[1])
      folder.createFile(blob)
      result.backups_copied++
    })

    // 2) รายชื่อผู้ใช้ (เขียนทับไฟล์เดิม)
    var usersFolder = child_(root, 'users')
    var usersJson = JSON.stringify({ generated_at: manifest.generated_at, users: manifest.users }, null, 2)
    var existingUsers = usersFolder.getFilesByName('users-latest.json')
    if (existingUsers.hasNext()) existingUsers.next().setContent(usersJson)
    else usersFolder.createFile('users-latest.json', usersJson, 'application/json')

    // 3) รูปสินค้า: เทียบชื่อไฟล์ + เวลาแก้ล่าสุด (เก็บไว้ในคำอธิบายไฟล์)
    var imagesFolder = child_(root, 'images')
    var have = {}
    var it = imagesFolder.getFiles()
    while (it.hasNext()) {
      var f = it.next()
      have[f.getName()] = f
    }
    var todo = manifest.images.filter(function (img) {
      var file = have[driveName_(img.path)]
      return !file || file.getDescription() !== String(img.updated_at)
    })

    var byPath = {}
    todo.forEach(function (img) {
      byPath[img.path] = img
    })
    var i = 0
    while (i < todo.length && Date.now() - started < TIME_BUDGET_MS) {
      var batch = todo.slice(i, i + SIGN_BATCH)
      i += batch.length
      var signed = call_({ action: 'sign', paths: batch.map(function (img) { return img.path }) }).urls
      var responses = UrlFetchApp.fetchAll(
        signed.map(function (s) {
          return { url: s.url, muteHttpExceptions: true }
        }),
      )
      responses.forEach(function (res, k) {
        var path = signed[k].path
        if (res.getResponseCode() !== 200) throw new Error('ดาวน์โหลดรูป ' + path + ' ไม่สำเร็จ (' + res.getResponseCode() + ')')
        var name = driveName_(path)
        var old = have[name]
        if (old) old.setName(name + '.old-' + Date.now()) // รูปถูกแทนที่ เก็บรูปเดิมไว้ด้วย
        var created = imagesFolder.createFile(res.getBlob().setName(name))
        created.setDescription(String(byPath[path].updated_at))
        result.images_copied++
      })
    }
    result.images_remaining = todo.length - result.images_copied

    var status = result.images_remaining > 0 ? 'partial' : 'ok'
    report_(Object.assign({ status: status }, result))
    if (status === 'partial') ScriptApp.newTrigger('continueRun').timeBased().after(60 * 1000).create()
    Logger.log(status + ' ' + JSON.stringify(result))
  } catch (e) {
    try {
      report_(Object.assign({ status: 'error', error: String(e && e.message ? e.message : e) }, result))
    } catch (ignored) {
      // รายงานไม่ได้ (เช่น Supabase ล่ม) Google จะส่งอีเมลแจ้งข้อผิดพลาดของ trigger ให้เจ้าของสคริปต์
    }
    throw e
  }
}

function call_(payload) {
  var props = PropertiesService.getScriptProperties()
  var res = UrlFetchApp.fetch(props.getProperty('ENDPOINT'), {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-offsite-token': props.getProperty('TOKEN') },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  })
  var text = res.getContentText()
  if (res.getResponseCode() !== 200) throw new Error('offsite-export ' + res.getResponseCode() + ': ' + text)
  return JSON.parse(text)
}

function report_(result) {
  call_(Object.assign({ action: 'report' }, result))
}

function fetch_(url) {
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true })
  if (res.getResponseCode() !== 200) throw new Error('ดาวน์โหลดไม่สำเร็จ (' + res.getResponseCode() + ')')
  return res.getBlob()
}

function rootFolder_() {
  var props = PropertiesService.getScriptProperties()
  var id = props.getProperty('FOLDER_ID')
  if (id) return DriveApp.getFolderById(id)
  var found = DriveApp.getRootFolder().getFoldersByName(ROOT_NAME)
  var folder = found.hasNext() ? found.next() : DriveApp.getRootFolder().createFolder(ROOT_NAME)
  props.setProperty('FOLDER_ID', folder.getId())
  return folder
}

function child_(parent, name) {
  var found = parent.getFoldersByName(name)
  return found.hasNext() ? found.next() : parent.createFolder(name)
}

function driveName_(path) {
  return path.split('/').join('__')
}

function clearContinueTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'continueRun') ScriptApp.deleteTrigger(t)
  })
}
