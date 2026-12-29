ALTER TABLE employee_documents
  ADD COLUMN storage_backend ENUM('FILESYSTEM','MYSQL')
    NOT NULL DEFAULT 'FILESYSTEM' AFTER file_path,
  ADD COLUMN file_data LONGBLOB NULL AFTER storage_backend,
  ADD COLUMN file_sha256 CHAR(64) NULL AFTER file_data;
