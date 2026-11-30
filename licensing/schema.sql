CREATE TABLE accounts (
 id CHAR(36) PRIMARY KEY,
 email VARCHAR(254) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE subscriptions (
 account_id CHAR(36) PRIMARY KEY,
 seat_limit INT UNSIGNED NOT NULL,
 valid_until BIGINT UNSIGNED NOT NULL,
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
