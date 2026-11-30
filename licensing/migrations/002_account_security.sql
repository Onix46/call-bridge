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
