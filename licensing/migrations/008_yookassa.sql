CREATE TABLE IF NOT EXISTS billing_yookassa (
 order_id CHAR(36) PRIMARY KEY,
 shop_id VARCHAR(20) NOT NULL,
 request_json TEXT NOT NULL,
 payment_id CHAR(36) NULL UNIQUE,
 FOREIGN KEY(order_id) REFERENCES billing_orders(id)
) ENGINE=InnoDB;
