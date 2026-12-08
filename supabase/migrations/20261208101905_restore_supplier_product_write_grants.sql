-- Restore the table-level privileges required by the supplier catalogue editor.
-- Row-level security remains enabled and the existing supplier ownership policies
-- continue to restrict which rows authenticated suppliers can insert or update.
GRANT INSERT, UPDATE ON TABLE public.supplier_products TO authenticated;
