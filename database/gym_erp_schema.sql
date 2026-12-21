-- Gym ERP System Database Schema
-- Run this script against your MySQL server to create the Gym ERP tables.

CREATE DATABASE IF NOT EXISTS gym_erp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE gym_erp;

CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS packages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  duration_days INT NOT NULL DEFAULT 30,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(255) NOT NULL,
  mobile_number VARCHAR(50) NOT NULL,
  joining_date DATE NOT NULL,
  start_date DATE DEFAULT NULL,
  end_date DATE NOT NULL,
  package_id INT DEFAULT NULL,
  package_name_snapshot VARCHAR(255) DEFAULT NULL,
  duration_days_snapshot INT DEFAULT NULL,
  membership_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  payment_due_date DATE DEFAULT NULL,
  deleted_at DATETIME DEFAULT NULL,
  creation_key VARCHAR(100) DEFAULT NULL,
  cash_payment DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  online_payment DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  remaining_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  whatsapp_added ENUM('yes','no') NOT NULL DEFAULT 'no',
  join_message_status ENUM('pending','sent') NOT NULL DEFAULT 'pending',
  renewal_message_status ENUM('pending','sent') NOT NULL DEFAULT 'pending',
  whatsapp_status ENUM('pending','sent') NOT NULL DEFAULT 'pending',
  whatsapp_sent_at DATETIME DEFAULT NULL,
  photo VARCHAR(512) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_members_creation_key (creation_key),
  FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS renewals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  member_id INT NOT NULL,
  package_id INT DEFAULT NULL,
  package_name_snapshot VARCHAR(255) DEFAULT NULL,
  duration_days_snapshot INT DEFAULT NULL,
  start_date DATE DEFAULT NULL,
  old_end_date DATE NOT NULL,
  new_end_date DATE NOT NULL,
  duration_days INT DEFAULT NULL,
  membership_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  idempotency_key VARCHAR(100) DEFAULT NULL,
  whatsapp_status ENUM('pending','sent') NOT NULL DEFAULT 'pending',
  whatsapp_sent_at DATETIME DEFAULT NULL,
  renewal_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  notes TEXT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_renewals_idempotency_key (idempotency_key),
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
  FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  member_id INT NOT NULL,
  amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  type ENUM('cash','online') NOT NULL DEFAULT 'cash',
  cycle_start_date DATE DEFAULT NULL,
  balance_after DECIMAL(10,2) DEFAULT NULL,
  transaction_date DATE DEFAULT NULL,
  source VARCHAR(30) NOT NULL DEFAULT 'recorded',
  idempotency_key VARCHAR(100) DEFAULT NULL,
  renewal_id INT DEFAULT NULL,
  payment_purpose VARCHAR(30) NOT NULL DEFAULT 'membership',
  payment_group_key VARCHAR(100) DEFAULT NULL,
  total_amount DECIMAL(10,2) DEFAULT NULL,
  due_date DATE DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payments_idempotency_key (idempotency_key),
  UNIQUE KEY uq_payments_group_type (payment_group_key, type),
  KEY ix_payments_renewal_id (renewal_id),
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
  FOREIGN KEY (renewal_id) REFERENCES renewals(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category VARCHAR(100) NOT NULL,
  description TEXT DEFAULT NULL,
  amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS message_templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  template_key VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  body TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO message_templates (template_key, name, body) VALUES
  ('welcome', 'New Member Welcome Message', 'Hi {name}! Welcome to {package}. Your membership starts on {start_date} and ends on {end_date}. Amount: ₹{amount}.'),
  ('renewal', 'Membership Renewal Message', 'Hi {name}! Your {package} membership has been renewed from {start_date} until {end_date}. Amount: ₹{amount}.'),
  ('renewal_confirmation', 'Renewal Confirmation', 'Hello {name},\n\nThank you for renewing your subscription!\n\nYour subscription has been successfully renewed.\n\nRenewal Amount: ₹{amount}\nRenewal Date: {renewal_date}\nSubscription Start Date: {start_date}\nSubscription End Date: {end_date}\n\nThank you for choosing us!\n\nWe look forward to serving you again.'),
  ('pending_payment', 'Payment Pending Reminder', 'Hi {name}, ₹{amount} is pending for your {package} membership. Please pay by {due_date}.'),
  ('payment_received', 'Payment Received Confirmation', 'Hi {name}, we received ₹{amount} for your {package} membership. Valid until {end_date}.');
