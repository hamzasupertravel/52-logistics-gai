UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf','image/jpeg','image/png','image/heic','image/heif',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]
WHERE id = 'applicant-files';
