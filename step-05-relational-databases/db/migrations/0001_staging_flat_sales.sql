-- Prompt 4: Load a year of realistic Stockroom sales into a flat staging table.
-- Intentional anomalies:
--   1. Multi-product cells (comma-separated lists) break 1NF.
--   2. Repeated customer city/name/email across rows causes update anomalies.
--   3. Repeated product price/category across rows causes update anomalies.

CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
  row_id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  order_ref TEXT NOT NULL,
  order_date DATE NOT NULL,
  status TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  quantity_text TEXT NOT NULL,
  unit_price_text TEXT NOT NULL
);

INSERT INTO staging.flat_sales (
  org_id,
  order_ref,
  order_date,
  status,
  customer_name,
  customer_email,
  customer_city,
  product_name,
  category_name,
  quantity_text,
  unit_price_text
) VALUES
  ('demo-stockroom', 'ORD-2025-001', '2025-01-12', 'paid', 'Amina Tariq', 'amina@crescentmart.pk', 'Lahore', 'Barcode Scanner', 'Hardware', '2', '129.00'),
  ('demo-stockroom', 'ORD-2025-001', '2025-01-12', 'paid', 'Amina Tariq', 'amina@crescentmart.pk', 'Lahore', 'Thermal Receipt Printer', 'Hardware', '1', '189.00'),
  ('demo-stockroom', 'ORD-2025-002', '2025-02-04', 'paid', 'Bilal Ahmed', 'bilal@induswholesale.pk', 'Karachi', 'Thermal Label Roll (10-Pack)', 'Packaging', '6', '18.00'),
  ('demo-stockroom', 'ORD-2025-003', '2025-02-19', 'paid', 'Sana Khan', 'sana@pakretail.pk', 'Islamabad', 'POS Cash Drawer', 'Hardware', '1', '145.00'),
  ('demo-stockroom', 'ORD-2025-004', '2025-03-08', 'paid', 'Amina Tariq', 'amina@crescentmart.pk', 'Lahore', 'Barcode Scanner, Thermal Label Roll (10-Pack)', 'Hardware, Packaging', '1, 4', '129.00, 18.00'),
  ('demo-stockroom', 'ORD-2025-005', '2025-03-27', 'paid', 'Omar Farooq', 'omar@lahoredistributors.pk', 'Lahore', 'Inventory Sync Add-on (Annual)', 'Software', '1', '299.00'),
  ('demo-stockroom', 'ORD-2025-006', '2025-04-14', 'paid', 'Zara Malik', 'zara@meridianstore.pk', 'Faisalabad', 'Thermal Receipt Printer', 'Hardware', '2', '189.00'),
  ('demo-stockroom', 'ORD-2025-007', '2025-05-03', 'paid', 'Bilal Ahmed', 'bilal@induswholesale.pk', 'Karachi', 'Shipping Box Bundle (50-Pack)', 'Packaging', '5', '42.00'),
  ('demo-stockroom', 'ORD-2025-008', '2025-05-21', 'paid', 'Hassan Raza', 'hassan@multantraders.pk', 'Multan', 'Handheld Inventory Terminal', 'Hardware', '2', '340.00'),
  ('demo-stockroom', 'ORD-2025-009', '2025-06-10', 'paid', 'Amina Tariq', 'amina@crescentmart.pk', 'Islamabad', 'Shipping Box Bundle (50-Pack)', 'Packaging', '3', '42.00'),
  ('demo-stockroom', 'ORD-2025-010', '2025-06-28', 'paid', 'Sana Khan', 'sana@pakretail.pk', 'Islamabad', 'Thermal Receipt Printer, Thermal Label Roll (10-Pack)', 'Hardware, Packaging', '1, 5', '189.00, 18.00'),
  ('demo-stockroom', 'ORD-2025-011', '2025-07-15', 'paid', 'Omar Farooq', 'omar@lahoredistributors.pk', 'Lahore', 'Thermal Receipt Printer', 'Hardware', '2', '205.00'),
  ('demo-stockroom', 'ORD-2025-012', '2025-08-06', 'paid', 'Zara Malik', 'zara@meridianstore.pk', 'Faisalabad', 'Barcode Scanner', 'Hardware', '3', '129.00'),
  ('demo-stockroom', 'ORD-2025-013', '2025-08-22', 'paid', 'Bilal Ahmed', 'bilal@induswholesale.pk', 'Karachi', 'Inventory Sync Add-on (Annual)', 'Software', '1', '299.00'),
  ('demo-stockroom', 'ORD-2025-014', '2025-09-09', 'paid', 'Amina Tariq', 'amina@crescentmart.pk', 'Islamabad', 'Thermal Receipt Printer', 'Hardware', '1', '205.00'),
  ('demo-stockroom', 'ORD-2025-015', '2025-09-25', 'paid', 'Hassan Raza', 'hassan@multantraders.pk', 'Multan', 'Shipping Box Bundle (50-Pack), Packing Tape Case', 'Packaging, Packaging', '4, 2', '42.00, 24.00'),
  ('demo-stockroom', 'ORD-2025-016', '2025-10-11', 'paid', 'Sana Khan', 'sana@pakretail.pk', 'Islamabad', 'Handheld Inventory Terminal', 'Hardware', '1', '340.00'),
  ('demo-stockroom', 'ORD-2025-017', '2025-10-29', 'pending', 'Omar Farooq', 'omar@lahoredistributors.pk', 'Lahore', 'POS Cash Drawer', 'Hardware', '2', '145.00'),
  ('demo-stockroom', 'ORD-2025-018', '2025-11-14', 'paid', 'Zara Malik', 'zara@meridianstore.pk', 'Faisalabad', 'Packing Tape Case', 'Packaging', '6', '24.00'),
  ('demo-stockroom', 'ORD-2025-019', '2025-11-30', 'pending', 'Bilal Ahmed', 'bilal@induswholesale.pk', 'Karachi', 'Thermal Receipt Printer', 'Hardware', '2', '205.00'),
  ('demo-stockroom', 'ORD-2025-020', '2025-12-09', 'paid', 'Amina Tariq', 'amina@crescentmart.pk', 'Islamabad', 'Inventory Sync Add-on (Annual)', 'Software', '1', '299.00');
