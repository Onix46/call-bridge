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
