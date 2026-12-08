-- v1.30.0 สีช่องผังชั้นวาง: เพิ่ม 'none' (ไม่มีสี) และสีจากจานแบบ '#rrggbb'
-- ค่าเดิม ('gray', เลข hue 0-359) ยังใช้ได้ รันซ้ำได้
alter table public.rack_cells drop constraint if exists rack_cells_color_valid;
alter table public.rack_cells
  add constraint rack_cells_color_valid
  check (color is null or color ~ '^(none|gray|[0-9]{1,3}|#[0-9a-f]{6})$');
