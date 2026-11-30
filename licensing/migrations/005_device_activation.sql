CREATE TABLE IF NOT EXISTS device_activation (
 id CHAR(64) PRIMARY KEY,
 challenge CHAR(64) NOT NULL,
 account_id CHAR(36) NULL,
 expires_at BIGINT UNSIGNED NOT NULL,
 used_at BIGINT UNSIGNED NULL,
 INDEX(expires_at),
 FOREIGN KEY(account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
