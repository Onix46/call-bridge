CREATE TABLE accounts (
 id CHAR(36) PRIMARY KEY,
 email VARCHAR(254) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 monthly_price_override_kopecks INT UNSIGNED NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE subscriptions (
 account_id CHAR(36) PRIMARY KEY,
 seat_limit INT UNSIGNED NOT NULL,
 valid_until BIGINT UNSIGNED NOT NULL,
 next_seats INT UNSIGNED NOT NULL DEFAULT 0,
 next_until BIGINT UNSIGNED NOT NULL DEFAULT 0,
 FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
CREATE TABLE installations (
 id CHAR(36) PRIMARY KEY,
 account_id CHAR(36) NOT NULL,
 token_hash CHAR(64) NOT NULL UNIQUE,
 FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
CREATE TABLE seat_leases (
 installation_id CHAR(36) NOT NULL,
 seat_id CHAR(36) NOT NULL,
 expires_at BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY (installation_id,seat_id),
 FOREIGN KEY (installation_id) REFERENCES installations(id)
) ENGINE=InnoDB;
CREATE TABLE activation_codes (
 code_hash CHAR(64) PRIMARY KEY,
 account_id CHAR(36) NOT NULL,
 expires_at BIGINT UNSIGNED NOT NULL,
 used_at BIGINT UNSIGNED NULL,
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS owner_admins (
 account_id CHAR(36) PRIMARY KEY,
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS tariff_settings (
 id TINYINT UNSIGNED PRIMARY KEY,
 monthly_price_kopecks INT UNSIGNED NOT NULL,
 trial_days SMALLINT UNSIGNED NOT NULL,
 trial_seats SMALLINT UNSIGNED NOT NULL,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS owner_audit (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 admin_id CHAR(36) NOT NULL,
 action_name VARCHAR(40) NOT NULL,
 target_id CHAR(36) NULL,
 details JSON NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(admin_id) REFERENCES accounts(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
 bucket CHAR(64) PRIMARY KEY,
 window_start BIGINT UNSIGNED NOT NULL,
 attempts INT UNSIGNED NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS account_security (
 account_id CHAR(36) PRIMARY KEY,
 verified_at BIGINT UNSIGNED NULL,
 session_version INT UNSIGNED NOT NULL DEFAULT 1,
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS account_tokens (
 token_hash CHAR(64) PRIMARY KEY,
 account_id CHAR(36) NOT NULL,
 purpose VARCHAR(16) NOT NULL,
 expires_at BIGINT UNSIGNED NOT NULL,
 INDEX(account_id,purpose),
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS owner_mfa (
 account_id CHAR(36) PRIMARY KEY,
 secret_cipher VARBINARY(128) NOT NULL,
 last_counter BIGINT NOT NULL DEFAULT -1,
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS trial_grants (
 account_id CHAR(36) PRIMARY KEY,
 granted_at BIGINT UNSIGNED NOT NULL,
 valid_until BIGINT UNSIGNED NOT NULL,
 seat_limit INT UNSIGNED NOT NULL,
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS billing_orders (
 id CHAR(36) PRIMARY KEY,
 account_id CHAR(36) NOT NULL,
 seats INT UNSIGNED NOT NULL,
 periods SMALLINT UNSIGNED NOT NULL,
 unit_price_kopecks INT UNSIGNED NOT NULL,
 amount_kopecks BIGINT UNSIGNED NOT NULL,
 currency CHAR(3) NOT NULL DEFAULT 'RUB',
 status ENUM('pending','paid','cancelled','review') NOT NULL DEFAULT 'pending',
 mode ENUM('test','live') NOT NULL DEFAULT 'test',
 created_at BIGINT UNSIGNED NOT NULL,
 expires_at BIGINT UNSIGNED NOT NULL,
 paid_at BIGINT UNSIGNED NULL,
 base_seats INT UNSIGNED NOT NULL,
 base_until BIGINT UNSIGNED NOT NULL,
 base_next_seats INT UNSIGNED NOT NULL DEFAULT 0,
 base_next_until BIGINT UNSIGNED NOT NULL DEFAULT 0,
 INDEX(account_id,created_at),
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS billing_events (
 provider VARCHAR(32) NOT NULL,
 event_id VARCHAR(128) NOT NULL,
 payment_id VARCHAR(128) NOT NULL,
 order_id CHAR(36) NOT NULL,
 amount_kopecks BIGINT UNSIGNED NOT NULL,
 currency CHAR(3) NOT NULL,
 received_at BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(provider,event_id),
 UNIQUE(provider,payment_id),
 FOREIGN KEY(order_id) REFERENCES billing_orders(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS device_activation (
 id CHAR(64) PRIMARY KEY,
 challenge CHAR(64) NOT NULL,
 account_id CHAR(36) NULL,
 expires_at BIGINT UNSIGNED NOT NULL,
 used_at BIGINT UNSIGNED NULL,
 INDEX(expires_at),
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS installation_onboarding (
 installation_id CHAR(36) PRIMARY KEY,
 gateway BIGINT UNSIGNED NOT NULL,
 workstation BIGINT UNSIGNED NOT NULL DEFAULT 0,
 widget BIGINT UNSIGNED NOT NULL DEFAULT 0,
 phone BIGINT UNSIGNED NOT NULL DEFAULT 0,
 route BIGINT UNSIGNED NOT NULL DEFAULT 0,
 test BIGINT UNSIGNED NOT NULL DEFAULT 0,
 FOREIGN KEY (installation_id) REFERENCES installations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS support_feedback (
 id CHAR(36) PRIMARY KEY,
 created_at BIGINT UNSIGNED NOT NULL,
 email VARCHAR(254) NOT NULL,
 message TEXT NOT NULL,
 image_type VARCHAR(16) NULL,
 image MEDIUMBLOB NULL,
 INDEX(created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS billing_yookassa (
 order_id CHAR(36) PRIMARY KEY,
 shop_id VARCHAR(20) NOT NULL,
 request_json TEXT NOT NULL,
 payment_id CHAR(36) NULL UNIQUE,
 FOREIGN KEY(order_id) REFERENCES billing_orders(id)
) ENGINE=InnoDB;
