CREATE TABLE gyms (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE staff (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('owner','receptionist') NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY staff_email_unique (email),
  KEY staff_gym_active_idx (gym_id, active),
  CONSTRAINT staff_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE members (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(254) NULL,
  date_of_birth DATE NULL,
  emergency_contact VARCHAR(120) NULL,
  notes TEXT NULL,
  archived_at TIMESTAMP NULL,
  termination_reason TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY members_gym_active_name_idx (gym_id, archived_at, full_name),
  KEY members_gym_phone_idx (gym_id, phone),
  CONSTRAINT members_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  duration_months SMALLINT UNSIGNED NOT NULL,
  base_price_paise INT UNSIGNED NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY plans_gym_name_unique (gym_id, name),
  KEY plans_gym_active_idx (gym_id, active),
  CONSTRAINT plans_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE service_packages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  services JSON NOT NULL,
  default_price_paise INT UNSIGNED NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY packages_gym_name_unique (gym_id, name),
  KEY packages_gym_active_idx (gym_id, active),
  CONSTRAINT packages_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE package_duration_prices (
  package_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  price_paise INT UNSIGNED NOT NULL,
  PRIMARY KEY (package_id, plan_id),
  CONSTRAINT duration_package_fk FOREIGN KEY (package_id) REFERENCES service_packages(id) ON DELETE CASCADE,
  CONSTRAINT duration_plan_fk FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NULL,
  package_id BIGINT UNSIGNED NULL,
  plan_name_snapshot VARCHAR(80) NOT NULL,
  package_name_snapshot VARCHAR(100) NOT NULL,
  services_snapshot JSON NOT NULL,
  duration_months_snapshot SMALLINT UNSIGNED NOT NULL,
  plan_price_paise_snapshot INT UNSIGNED NOT NULL,
  package_price_paise_snapshot INT UNSIGNED NOT NULL,
  total_price_paise_snapshot INT UNSIGNED NOT NULL,
  started_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  state ENUM('active','terminated') NOT NULL DEFAULT 'active',
  terminated_at TIMESTAMP NULL,
  termination_reason TEXT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY subscriptions_gym_member_idx (gym_id, member_id, started_on),
  KEY subscriptions_gym_expiry_idx (gym_id, state, ends_on),
  CONSTRAINT subscriptions_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE,
  CONSTRAINT subscriptions_member_fk FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT,
  CONSTRAINT subscriptions_plan_fk FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE SET NULL,
  CONSTRAINT subscriptions_package_fk FOREIGN KEY (package_id) REFERENCES service_packages(id) ON DELETE SET NULL,
  CONSTRAINT subscriptions_staff_fk FOREIGN KEY (created_by) REFERENCES staff(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NOT NULL,
  amount_paise INT UNSIGNED NOT NULL,
  method ENUM('cash','upi','card','bank_transfer','other') NOT NULL,
  state ENUM('paid','partial','unpaid','refunded') NOT NULL DEFAULT 'paid',
  reference VARCHAR(200) NULL,
  received_on DATE NOT NULL,
  notes TEXT NULL,
  recorded_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY payments_gym_subscription_idx (gym_id, subscription_id),
  CONSTRAINT payments_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE,
  CONSTRAINT payments_subscription_fk FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE RESTRICT,
  CONSTRAINT payments_staff_fk FOREIGN KEY (recorded_by) REFERENCES staff(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE staff_devices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  staff_id BIGINT UNSIGNED NOT NULL,
  fcm_token VARCHAR(512) NOT NULL,
  platform ENUM('android','ios') NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY fcm_token_unique (fcm_token(255)),
  KEY devices_gym_active_idx (gym_id, active),
  CONSTRAINT devices_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE,
  CONSTRAINT devices_staff_fk FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE notification_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NOT NULL,
  notification_type ENUM('expiring_soon','expired') NOT NULL,
  notification_date DATE NOT NULL,
  sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY notification_dedup_unique (subscription_id, notification_type, notification_date),
  CONSTRAINT notifications_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE,
  CONSTRAINT notifications_subscription_fk FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE audit_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gym_id BIGINT UNSIGNED NOT NULL,
  actor_staff_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  details JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY audit_events_gym_created_idx (gym_id, created_at),
  CONSTRAINT audit_gym_fk FOREIGN KEY (gym_id) REFERENCES gyms(id) ON DELETE CASCADE,
  CONSTRAINT audit_staff_fk FOREIGN KEY (actor_staff_id) REFERENCES staff(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
