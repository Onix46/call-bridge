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
