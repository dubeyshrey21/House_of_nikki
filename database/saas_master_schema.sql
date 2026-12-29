-- ============================================================
-- SaaS MASTER DATABASE: Core + Attendance + Employee + CRM
-- MySQL 8.0.16 or later. Run ONCE on an empty database.
--
-- Rules used everywhere
--   * Every business table has tenant_id.
--   * Foreign keys include tenant_id, so a row cannot point to
--     another business's data.
--   * Columns ending in _by, plus assigned_to and similar, hold a
--     user id that must be a member of the same business.
--   * Store all DATETIME values in UTC.
--   * Only reference data (modules, permissions) is inserted.
-- ============================================================

CREATE DATABASE saas_master CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE saas_master;

-- ===================== 1. PLATFORM AND ACCESS ================

CREATE TABLE tenants (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  business_name VARCHAR(200) NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE,
  status ENUM('TRIAL','ACTIVE','SUSPENDED','CLOSED') NOT NULL DEFAULT 'TRIAL',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  max_users INT UNSIGNED NOT NULL DEFAULT 25,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- One login per person. is_platform_admin marks your own Super Admin.
CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(20),
  is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE modules (
  code VARCHAR(30) PRIMARY KEY,
  module_name VARCHAR(100) NOT NULL
);

CREATE TABLE tenant_modules (
  tenant_id BIGINT UNSIGNED NOT NULL,
  module_code VARCHAR(30) NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at DATETIME,
  assigned_by BIGINT UNSIGNED,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, module_code),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (module_code) REFERENCES modules(code),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE TABLE roles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  role_name VARCHAR(100) NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY (tenant_id, role_name),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE permissions (
  code VARCHAR(80) PRIMARY KEY,
  module_code VARCHAR(30) NOT NULL,
  FOREIGN KEY (module_code) REFERENCES modules(code)
);

CREATE TABLE role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_code VARCHAR(80) NOT NULL,
  PRIMARY KEY (role_id, permission_code),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_code) REFERENCES permissions(code)
);

-- A user's place inside one business
CREATE TABLE memberships (
  tenant_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  data_scope ENUM('ALL','BRANCH','TEAM','SELF') NOT NULL DEFAULT 'SELF',
  account_status ENUM('PENDING','ACTIVE','REJECTED','INACTIVE') NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id)
);

CREATE TABLE refresh_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE login_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED,
  email_attempted VARCHAR(190) NOT NULL,
  login_status ENUM('SUCCESS','FAILED') NOT NULL,
  failure_reason VARCHAR(255),
  ip_address VARCHAR(45),
  user_agent TEXT,
  login_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (email_attempted, login_at),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Replaces both "audit_logs" and "activities"
CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED,
  user_id BIGINT UNSIGNED,
  module_code VARCHAR(30),
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id BIGINT UNSIGNED,
  old_values JSON,
  new_values JSON,
  ip_address VARCHAR(45),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (tenant_id, created_at),
  INDEX (tenant_id, entity_type, entity_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  notification_type ENUM('INFO','SUCCESS','WARNING','ALERT') NOT NULL DEFAULT 'INFO',
  reference_type VARCHAR(100),
  reference_id BIGINT UNSIGNED,
  read_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (tenant_id, user_id, read_at),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id)
);

-- ===================== 2. PEOPLE (CORE) ======================

CREATE TABLE branches (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  branch_name VARCHAR(150) NOT NULL,
  address TEXT,
  UNIQUE KEY (tenant_id, branch_name),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE departments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  department_name VARCHAR(150) NOT NULL,
  department_code VARCHAR(30) NOT NULL,
  description TEXT,
  head_employee_id BIGINT UNSIGNED,          -- FK added after employees
  status ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY (tenant_id, department_name),
  UNIQUE KEY (tenant_id, department_code),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE designations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  designation_name VARCHAR(100) NOT NULL,
  description TEXT,
  status ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY (tenant_id, department_id, designation_name),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id)
);

CREATE TABLE shifts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  shift_name VARCHAR(100) NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,                    -- earlier than start = night shift
  grace_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  half_day_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 240,
  full_day_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 480,
  weekly_offs SET('MON','TUE','WED','THU','FRI','SAT','SUN') NOT NULL DEFAULT 'SUN',
  UNIQUE KEY (tenant_id, shift_name),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

-- Master person record, referenced by Attendance and Employee modules
CREATE TABLE employees (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED,                   -- NULL if the person has no login
  employee_code VARCHAR(30) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(20),
  branch_id BIGINT UNSIGNED,
  department_id BIGINT UNSIGNED,
  designation_id BIGINT UNSIGNED,
  shift_id BIGINT UNSIGNED,
  reporting_manager_id BIGINT UNSIGNED,
  joining_date DATE,
  employment_type ENUM('FULL_TIME','PART_TIME','CONTRACT','INTERN') NOT NULL DEFAULT 'FULL_TIME',
  employment_status ENUM('ACTIVE','PROBATION','NOTICE_PERIOD','RESIGNED','TERMINATED') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  archived_at DATETIME NULL DEFAULT NULL,
  archived_by BIGINT UNSIGNED NULL DEFAULT NULL,
  UNIQUE KEY (tenant_id, employee_code),
  UNIQUE KEY (tenant_id, user_id),
  UNIQUE KEY (tenant_id, id),
  KEY idx_employees_tenant_archived (tenant_id, archived_at),
  FOREIGN KEY (archived_by) REFERENCES users(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id),
  FOREIGN KEY (tenant_id, designation_id) REFERENCES designations(tenant_id, id),
  FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts(tenant_id, id),
  FOREIGN KEY (tenant_id, reporting_manager_id) REFERENCES employees(tenant_id, id)
);

ALTER TABLE departments
  ADD FOREIGN KEY (tenant_id, head_employee_id) REFERENCES employees(tenant_id, id);

-- ===================== 3. EMPLOYEE MANAGEMENT ================

CREATE TABLE employee_profiles (
  employee_id BIGINT UNSIGNED PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  alternate_email VARCHAR(190),
  date_of_birth DATE,
  gender VARCHAR(30),
  address TEXT,
  work_location VARCHAR(150),
  profile_photo VARCHAR(500),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

CREATE TABLE employee_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  document_type VARCHAR(100) NOT NULL,
  document_name VARCHAR(255) NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  file_type VARCHAR(100),
  file_size BIGINT UNSIGNED,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  verification_status ENUM('PENDING','VERIFIED','REJECTED') NOT NULL DEFAULT 'PENDING',
  verified_by BIGINT UNSIGNED,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, uploaded_by) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE employee_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  previous_status VARCHAR(50),
  new_status VARCHAR(50) NOT NULL,
  reason TEXT,
  changed_by BIGINT UNSIGNED NOT NULL,
  changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, changed_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE employee_emergency_contacts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  contact_name VARCHAR(100) NOT NULL,
  relationship VARCHAR(50) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  alternate_phone VARCHAR(20),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

-- ===================== 4. ATTENDANCE =========================

-- One row per employee per day (your "attendance" table)
CREATE TABLE attendance_days (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  attendance_date DATE NOT NULL,             -- date the shift started, local time
  shift_id BIGINT UNSIGNED,
  login_time DATETIME,                       -- first login of the day
  logout_time DATETIME,                      -- last logout of the day
  working_hours DECIMAL(5,2) NOT NULL DEFAULT 0,
  attendance_status ENUM('PRESENT','HALF_DAY','ABSENT','LEAVE','HOLIDAY','WEEK_OFF') NOT NULL,
  is_late BOOLEAN NOT NULL DEFAULT FALSE,
  remarks TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, employee_id, attendance_date),
  UNIQUE KEY (tenant_id, employee_id, id),
  INDEX (tenant_id, attendance_date, attendance_status),
  CHECK (working_hours >= 0),
  CHECK (logout_time IS NULL OR logout_time >= login_time),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts(tenant_id, id)
);

CREATE TABLE attendance_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  attendance_day_id BIGINT UNSIGNED NOT NULL,
  login_time DATETIME NOT NULL,
  logout_time DATETIME,
  last_heartbeat DATETIME,
  session_status ENUM('ACTIVE','CLOSED','TIMED_OUT') NOT NULL DEFAULT 'ACTIVE',
  duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  source ENUM('WEB','MOBILE','DEVICE','MANUAL') NOT NULL DEFAULT 'WEB',
  ip_address VARCHAR(45),
  -- allows only one ACTIVE session per employee
  active_flag TINYINT GENERATED ALWAYS AS (IF(session_status = 'ACTIVE', 1, NULL)) VIRTUAL,
  UNIQUE KEY (tenant_id, employee_id, active_flag),
  INDEX (session_status, last_heartbeat),
  CHECK (logout_time IS NULL OR logout_time >= login_time),
  FOREIGN KEY (tenant_id, employee_id, attendance_day_id)
    REFERENCES attendance_days(tenant_id, employee_id, id)
);

-- Requests to correct a day
CREATE TABLE attendance_regularizations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  attendance_date DATE NOT NULL,
  requested_login DATETIME,
  requested_logout DATETIME,
  reason TEXT NOT NULL,
  approval_status ENUM('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  approved_by BIGINT UNSIGNED,
  approved_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (tenant_id, approval_status),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE leave_types (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  leave_name VARCHAR(100) NOT NULL,
  annual_quota DECIMAL(5,1) NOT NULL DEFAULT 0,
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY (tenant_id, leave_name),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE leave_balances (
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  leave_type_id BIGINT UNSIGNED NOT NULL,
  leave_year SMALLINT UNSIGNED NOT NULL,
  allotted DECIMAL(5,1) NOT NULL DEFAULT 0,
  used DECIMAL(5,1) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, employee_id, leave_type_id, leave_year),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types(tenant_id, id)
);

CREATE TABLE leave_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  leave_type_id BIGINT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days DECIMAL(5,1) NOT NULL,          -- allows half days
  reason TEXT,
  approval_status ENUM('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  approved_by BIGINT UNSIGNED,
  approved_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (tenant_id, employee_id, start_date),
  INDEX (tenant_id, approval_status),
  CHECK (end_date >= start_date),
  CHECK (total_days > 0),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types(tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE holidays (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  branch_id BIGINT UNSIGNED,                 -- NULL = all branches
  holiday_name VARCHAR(150) NOT NULL,
  holiday_date DATE NOT NULL,
  description TEXT,
  branch_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(branch_id, 0)) VIRTUAL,
  UNIQUE KEY (tenant_id, holiday_date, branch_key),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

-- ===================== 5. CRM ================================

CREATE TABLE crm_leads (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  company_name VARCHAR(200) NOT NULL,
  contact_person VARCHAR(150),
  email VARCHAR(190),
  phone VARCHAR(20),
  website VARCHAR(255),
  industry VARCHAR(100),
  source VARCHAR(100),
  service_interested VARCHAR(200),
  estimated_value DECIMAL(15,2) NOT NULL DEFAULT 0,
  status ENUM('NEW','CONTACTED','PROPOSAL_SENT','DEMO_SCHEDULED','NEGOTIATION','CLOSED_WON','NOT_CONVERTED') NOT NULL DEFAULT 'NEW',
  priority ENUM('LOW','MEDIUM','HIGH') NOT NULL DEFAULT 'MEDIUM',
  assigned_to BIGINT UNSIGNED,
  next_followup DATETIME,
  not_converted_reason TEXT,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, id),
  INDEX (tenant_id, status, created_at),
  INDEX (tenant_id, assigned_to, next_followup),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id, assigned_to) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_lead_activities (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  lead_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED,
  activity_type ENUM('CALL','EMAIL','WHATSAPP','MEETING','FOLLOW_UP','NOTE','OTHER') NOT NULL,
  description TEXT,
  activity_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  next_followup DATETIME,
  INDEX (tenant_id, lead_id, activity_date),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES crm_leads(tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_clients (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  lead_id BIGINT UNSIGNED,
  company_name VARCHAR(200) NOT NULL,
  contact_person VARCHAR(150),
  email VARCHAR(190),
  phone VARCHAR(20),
  alternate_phone VARCHAR(20),
  website VARCHAR(255),
  industry VARCHAR(100),
  gst_number VARCHAR(30),
  billing_address TEXT,
  city VARCHAR(100),
  state VARCHAR(100),
  country VARCHAR(100) DEFAULT 'India',
  postal_code VARCHAR(15),
  company_logo VARCHAR(500),
  account_manager BIGINT UNSIGNED,
  status ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, lead_id),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES crm_leads(tenant_id, id),
  FOREIGN KEY (tenant_id, account_manager) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_deals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED,
  lead_id BIGINT UNSIGNED,
  deal_title VARCHAR(200) NOT NULL,
  deal_description TEXT,
  deal_value DECIMAL(15,2) NOT NULL DEFAULT 0,
  stage ENUM('NEW','QUALIFICATION','PROPOSAL','NEGOTIATION','WON','LOST') NOT NULL DEFAULT 'NEW',
  probability TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expected_close_date DATE,
  assigned_to BIGINT UNSIGNED,
  lost_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, id),
  INDEX (tenant_id, stage),
  CHECK (probability <= 100),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES crm_leads(tenant_id, id),
  FOREIGN KEY (tenant_id, assigned_to) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_services (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  service_name VARCHAR(200) NOT NULL,
  category VARCHAR(150),
  description TEXT,
  base_price DECIMAL(15,2) NOT NULL DEFAULT 0,
  billing_type ENUM('ONE_TIME','MONTHLY','YEARLY','CUSTOM') NOT NULL DEFAULT 'ONE_TIME',
  estimated_duration VARCHAR(100),
  status ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE crm_proposals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  deal_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  proposal_number VARCHAR(50) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  total_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  final_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  status ENUM('DRAFT','SENT','VIEWED','ACCEPTED','REJECTED','EXPIRED') NOT NULL DEFAULT 'DRAFT',
  valid_until DATE,
  sent_at DATETIME,
  responded_at DATETIME,
  terms_conditions TEXT,
  created_by BIGINT UNSIGNED,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, proposal_number),
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, deal_id) REFERENCES crm_deals(tenant_id, id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_proposal_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  proposal_id BIGINT UNSIGNED NOT NULL,
  service_name VARCHAR(200) NOT NULL,
  description TEXT,
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  unit_price DECIMAL(15,2) NOT NULL DEFAULT 0,
  total_price DECIMAL(15,2) GENERATED ALWAYS AS (ROUND(quantity * unit_price, 2)) STORED,
  FOREIGN KEY (tenant_id, proposal_id) REFERENCES crm_proposals(tenant_id, id)
);

CREATE TABLE crm_projects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  deal_id BIGINT UNSIGNED,
  project_name VARCHAR(200) NOT NULL,
  project_code VARCHAR(50),
  description TEXT,
  start_date DATE,
  deadline DATE,
  completion_date DATE,
  budget DECIMAL(15,2) NOT NULL DEFAULT 0,
  status ENUM('PLANNED','IN_PROGRESS','ON_HOLD','COMPLETED','CANCELLED') NOT NULL DEFAULT 'PLANNED',
  priority ENUM('LOW','MEDIUM','HIGH','URGENT') NOT NULL DEFAULT 'MEDIUM',
  project_manager BIGINT UNSIGNED,
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, project_code),
  UNIQUE KEY (tenant_id, id),
  CHECK (progress <= 100),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, deal_id) REFERENCES crm_deals(tenant_id, id),
  FOREIGN KEY (tenant_id, project_manager) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_project_services (
  tenant_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  service_id BIGINT UNSIGNED NOT NULL,
  agreed_price DECIMAL(15,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, project_id, service_id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES crm_projects(tenant_id, id),
  FOREIGN KEY (tenant_id, service_id) REFERENCES crm_services(tenant_id, id)
);

CREATE TABLE crm_project_tasks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  task_title VARCHAR(200) NOT NULL,
  description TEXT,
  assigned_to BIGINT UNSIGNED,
  priority ENUM('LOW','MEDIUM','HIGH','URGENT') NOT NULL DEFAULT 'MEDIUM',
  status ENUM('TODO','IN_PROGRESS','REVIEW','COMPLETED','CANCELLED') NOT NULL DEFAULT 'TODO',
  start_date DATE,
  due_date DATE,
  completed_at DATETIME,
  estimated_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
  actual_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
  INDEX (tenant_id, assigned_to, status),
  FOREIGN KEY (tenant_id, project_id) REFERENCES crm_projects(tenant_id, id),
  FOREIGN KEY (tenant_id, assigned_to) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_meetings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  meeting_title VARCHAR(200) NOT NULL,
  meeting_type ENUM('CLIENT','INTERNAL','PROJECT','OTHER') NOT NULL DEFAULT 'CLIENT',
  client_id BIGINT UNSIGNED,
  project_id BIGINT UNSIGNED,
  organizer_id BIGINT UNSIGNED NOT NULL,
  meeting_date DATE NOT NULL,                -- local business date and time
  start_time TIME NOT NULL,
  end_time TIME,
  location VARCHAR(255),
  meeting_link VARCHAR(500),
  agenda TEXT,
  meeting_notes TEXT,
  status ENUM('SCHEDULED','COMPLETED','CANCELLED','RESCHEDULED') NOT NULL DEFAULT 'SCHEDULED',
  INDEX (tenant_id, meeting_date),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES crm_projects(tenant_id, id),
  FOREIGN KEY (tenant_id, organizer_id) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_support_tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  ticket_number VARCHAR(50) NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED,
  subject VARCHAR(200) NOT NULL,
  description TEXT,
  category VARCHAR(100),
  priority ENUM('LOW','MEDIUM','HIGH','URGENT') NOT NULL DEFAULT 'MEDIUM',
  status ENUM('OPEN','IN_PROGRESS','WAITING_FOR_CLIENT','RESOLVED','CLOSED') NOT NULL DEFAULT 'OPEN',
  assigned_to BIGINT UNSIGNED,
  created_by BIGINT UNSIGNED,
  resolution TEXT,
  resolved_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, ticket_number),
  INDEX (tenant_id, status, priority),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES crm_projects(tenant_id, id),
  FOREIGN KEY (tenant_id, assigned_to) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_invoices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED,
  invoice_number VARCHAR(50) NOT NULL,
  issue_date DATE NOT NULL,
  due_date DATE,
  subtotal DECIMAL(15,2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  total_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
  amount_paid DECIMAL(15,2) NOT NULL DEFAULT 0,
  balance_due DECIMAL(15,2) GENERATED ALWAYS AS (total_amount - amount_paid) STORED,
  status ENUM('DRAFT','SENT','PARTIALLY_PAID','PAID','OVERDUE','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  notes TEXT,
  created_by BIGINT UNSIGNED,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, invoice_number),
  UNIQUE KEY (tenant_id, id),
  UNIQUE KEY (tenant_id, client_id, id),
  INDEX (tenant_id, status, due_date),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES crm_projects(tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_invoice_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  invoice_id BIGINT UNSIGNED NOT NULL,
  item_description VARCHAR(255) NOT NULL,
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  unit_price DECIMAL(15,2) NOT NULL DEFAULT 0,
  total_price DECIMAL(15,2) GENERATED ALWAYS AS (ROUND(quantity * unit_price, 2)) STORED,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES crm_invoices(tenant_id, id)
);

CREATE TABLE crm_payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  invoice_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  payment_reference VARCHAR(100),
  amount DECIMAL(15,2) NOT NULL,
  payment_date DATETIME NOT NULL,
  payment_method ENUM('CASH','BANK_TRANSFER','UPI','CARD','CHEQUE','OTHER') NOT NULL DEFAULT 'BANK_TRANSFER',
  status ENUM('PENDING','SUCCESS','FAILED','REFUNDED') NOT NULL DEFAULT 'PENDING',
  transaction_id VARCHAR(150),
  received_by BIGINT UNSIGNED,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, payment_reference),
  CHECK (amount > 0),
  -- the client must be the one on the invoice
  FOREIGN KEY (tenant_id, client_id, invoice_id) REFERENCES crm_invoices(tenant_id, client_id, id),
  FOREIGN KEY (tenant_id, received_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE crm_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  document_name VARCHAR(200) NOT NULL,
  file_path VARCHAR(1000) NOT NULL,
  file_type VARCHAR(100),
  file_size BIGINT UNSIGNED,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED,
  project_id BIGINT UNSIGNED,
  proposal_id BIGINT UNSIGNED,
  invoice_id BIGINT UNSIGNED,
  visibility ENUM('INTERNAL','CLIENT') NOT NULL DEFAULT 'INTERNAL',
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id, uploaded_by) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES crm_clients(tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES crm_projects(tenant_id, id),
  FOREIGN KEY (tenant_id, proposal_id) REFERENCES crm_proposals(tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES crm_invoices(tenant_id, id)
);

-- ===================== 6. REFERENCE DATA =====================

INSERT INTO modules (code, module_name) VALUES
  ('core','Core'), ('attendance','Attendance Management'),
  ('employee','Employee Management'), ('crm','CRM');

INSERT INTO permissions (code, module_code) VALUES
  ('users.manage','core'), ('roles.manage','core'), ('people.view','core'),
  ('people.manage','core'), ('audit.view','core'),
  ('attendance.punch','attendance'), ('attendance.view','attendance'),
  ('attendance.approve','attendance'), ('attendance.configure','attendance'),
  ('leave.apply','attendance'), ('leave.approve','attendance'),
  ('employee.view','employee'), ('employee.manage','employee'),
  ('employee.documents.verify','employee'),
  ('crm.view','crm'), ('crm.manage','crm'), ('crm.billing','crm');

-- ===================== 7. FACE, GPS AND eSSL BIOMETRIC =======

-- Office or site boundary for GPS check-in and check-out
CREATE TABLE geofences (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  branch_id BIGINT UNSIGNED NOT NULL,
  fence_name VARCHAR(150) NOT NULL,
  latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL,
  radius_meters INT UNSIGNED NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY (tenant_id, id),
  CHECK (latitude BETWEEN -90 AND 90),
  CHECK (longitude BETWEEN -180 AND 180),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

-- Which methods each employee may use
CREATE TABLE employee_attendance_settings (
  employee_id BIGINT UNSIGNED PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  allow_web BOOLEAN NOT NULL DEFAULT FALSE,
  allow_gps BOOLEAN NOT NULL DEFAULT FALSE,
  allow_face BOOLEAN NOT NULL DEFAULT FALSE,
  allow_biometric BOOLEAN NOT NULL DEFAULT TRUE,
  require_geofence BOOLEAN NOT NULL DEFAULT TRUE,   -- FALSE for field staff
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

-- Face enrolment. Encrypt the template in the application.
-- To withdraw consent, delete the row.
CREATE TABLE face_profiles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  face_template VARBINARY(8192) NOT NULL,
  model_version VARCHAR(80) NOT NULL,
  consent_at DATETIME NOT NULL,
  enrolled_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, employee_id, model_version),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, enrolled_by) REFERENCES memberships(tenant_id, user_id)
);

-- eSSL machines. The serial number identifies the business.
CREATE TABLE biometric_devices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  branch_id BIGINT UNSIGNED NOT NULL,
  serial_number VARCHAR(60) NOT NULL UNIQUE,
  device_name VARCHAR(150) NOT NULL,
  model VARCHAR(80),
  direction ENUM('IN','OUT','BOTH') NOT NULL DEFAULT 'BOTH',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  last_seen_at DATETIME,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

-- Maps the user number (PIN) on a machine to an employee
CREATE TABLE device_employee_map (
  tenant_id BIGINT UNSIGNED NOT NULL,
  device_id BIGINT UNSIGNED NOT NULL,
  device_pin VARCHAR(30) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (tenant_id, device_id, device_pin),
  UNIQUE KEY (tenant_id, device_id, employee_id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES biometric_devices(tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

-- Every raw check-in and check-out, from every method
CREATE TABLE attendance_punches (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED,              -- NULL until the device PIN is mapped
  punch_type ENUM('IN','OUT','UNKNOWN') NOT NULL,
  punch_method ENUM('WEB','GPS','FACE','BIOMETRIC','MANUAL') NOT NULL,
  punched_at DATETIME NOT NULL,             -- UTC
  -- GPS
  latitude DECIMAL(10,7),
  longitude DECIMAL(10,7),
  gps_accuracy_meters DECIMAL(8,2),
  geofence_id BIGINT UNSIGNED,
  distance_meters DECIMAL(10,2),
  within_geofence BOOLEAN,
  -- Face
  face_match_score DECIMAL(5,4),
  liveness_passed BOOLEAN,
  photo_path VARCHAR(500),
  -- eSSL
  device_id BIGINT UNSIGNED,
  device_pin VARCHAR(30),
  device_verify_code SMALLINT,              -- finger, face, card etc. as sent
  -- Result
  punch_status ENUM('ACCEPTED','FLAGGED','REJECTED') NOT NULL DEFAULT 'ACCEPTED',
  status_reason VARCHAR(255),
  client_request_id CHAR(36),               -- stops duplicate mobile retries
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (device_id, device_pin, punched_at),  -- stops device re-sends
  UNIQUE KEY (tenant_id, client_request_id),
  INDEX (tenant_id, employee_id, punched_at),
  INDEX (tenant_id, punch_status, punched_at),
  CHECK (latitude BETWEEN -90 AND 90),
  CHECK (longitude BETWEEN -180 AND 180),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, geofence_id) REFERENCES geofences(tenant_id, id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES biometric_devices(tenant_id, id)
);

INSERT INTO permissions (code, module_code) VALUES
  ('attendance.devices.manage','attendance'),
  ('attendance.face.enroll','attendance'),
  ('attendance.geofence.manage','attendance');
