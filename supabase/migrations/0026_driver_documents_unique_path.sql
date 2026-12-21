CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_documents_storage_path
  ON public.driver_documents (storage_path);
