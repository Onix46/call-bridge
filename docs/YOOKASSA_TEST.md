# Тестовый платёж Call Bridge через ЮKassa

Создайте тестовый интернет-магазин для рубота.рф по [инструкции ЮKassa](https://yookassa.ru/docs/support/merchant/payments/implement/test-store#how-to-set-up-a-test-store). В кабинете откройте «Настройки → Магазин» и найдите shopId. Ключ тестового магазина доступен в «Интеграция → Ключи API».

Команда проверки читает тестовый ключ из стандартного ввода. Храните ключ в закрытом файле с правами 600 вне Git и корня сайта. Для одной попытки используйте один UUID заказа, включая повтор запроса после тайм-аута. Для новой попытки задайте новый UUID.

```bash
php licensing/bin/check-yookassa-test.php create SHOP_ID TEST_ORDER_UUID < PRIVATE_KEY_FILE
php licensing/bin/check-yookassa-test.php status SHOP_ID PAYMENT_UUID < PRIVATE_KEY_FILE
```

Команда `create` создаёт пробный платёж на 299 ₽ и выводит ссылку на форму оплаты. На форме используйте [тестовую карту ЮKassa](https://yookassa.ru/developers/payment-acceptance/testing-and-going-live/testing). После оплаты передайте идентификатор платежа в команду `status` и проверьте статус `succeeded`.

Сценарий обращается к тестовому магазину по API и работает отдельно от базы подписок. Для этой проверки статус запрашивается напрямую. HTTP-уведомления понадобятся при подключении сайта к оплате.

Режим проверки чеков тестового магазина предназначен для сторонней онлайн-кассы. Проверку выдачи фискального чека через встроенный сервис «Чеки от ЮKassa» выполняют отдельно после подключения рабочего магазина по [инструкции ЮKassa](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/basics).
