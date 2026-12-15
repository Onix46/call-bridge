<?php
declare(strict_types=1);

require_once __DIR__.'/BillingService.php';
require_once __DIR__.'/YooKassaApi.php';

final class YooKassaCheckout
{
    public function __construct(
        private readonly PDO $db,
        private readonly string $shop,
        private readonly int $vat,
        private readonly string $subject,
        private readonly string $returnUrl,
        private readonly Closure $request,
    ) {}

    public static function configured(PDO $db): ?self
    {
        $path = getenv('CB_YOOKASSA_LIVE_CONFIG');
        if (!$path || is_link($path) || !is_file($path) || (fileperms($path) & 0077) !== 0) {
            return null;
        }
        try {
            $raw = file_get_contents($path, false, null, 0, 4097);
            $config = is_string($raw) ? json_decode($raw, true, 4, JSON_THROW_ON_ERROR) : null;
        } catch (JsonException) {
            return null;
        }
        $shop = $config['shop_id'] ?? '';
        $secret = $config['secret_key'] ?? '';
        $vat = $config['vat_code'] ?? 0;
        $subject = $config['payment_subject'] ?? '';
        if (!is_string($shop) || !preg_match('/\A[0-9]{1,20}\z/', $shop)
            || !is_string($secret) || !preg_match('/\Alive_[A-Za-z0-9_-]{10,500}\z/', $secret)
            || !is_int($vat) || $vat < 1 || $vat > 12
            || !in_array($subject, ['service','intellectual_activity','property_right'], true)
            || ($config['payment_mode'] ?? null) !== 'full_payment') {
            return null;
        }
        $api = new YooKassaApi($shop, $secret);
        return new self($db, $shop, $vat, $subject, 'https://xn--80ab3bgmd.xn--p1ai/account/billing', $api->request(...));
    }

    public static function validId(mixed $id): bool
    {
        return is_string($id) && preg_match('/\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/', $id) === 1;
    }

    /** @return array{status:string,url?:string} */
    public function open(string $account, string $id): array
    {
        $order = $this->customerOrder($account, $id);
        if ($order['status'] !== 'pending') {
            return ['status'=>$order['status']];
        }
        if ($order['payment_id'] !== null) {
            $payment = ($this->request)('/payments/'.$order['payment_id']);
            $status = $this->apply($order, $payment);
            if ($status !== 'pending' || (int)$order['expires_at'] <= time()) {
                return ['status'=>$status];
            }
            return ['status'=>'pending','url'=>$this->confirmationUrl($payment)];
        }
        if (getenv('CB_BILLING_LIVE_ENABLED') !== '1' || (int)$order['expires_at'] <= time()) {
            throw new DomainException('Срок оплаты истёк или создание платежей приостановлено.');
        }
        if ($order['request_json'] === null) {
            $json = json_encode($this->payload($order), JSON_THROW_ON_ERROR);
            $q = $this->db->prepare('INSERT INTO billing_yookassa(order_id,shop_id,request_json) VALUES(?,?,?) ON DUPLICATE KEY UPDATE order_id=order_id');
            $q->execute([$id, $this->shop, $json]);
            $order = $this->customerOrder($account, $id);
        }
        if ($order['shop_id'] !== $this->shop) {
            throw new DomainException('Заказ был оформлен через другой магазин.');
        }
        if ($order['payment_id'] !== null) {
            $payment = ($this->request)('/payments/'.$order['payment_id']);
        } else {
            // Retry the same data with the same idempotency key if the first response was lost.
            $payload = json_decode($order['request_json'], true, 8, JSON_THROW_ON_ERROR);
            $payment = ($this->request)('/payments', $payload, $id);
            $this->validate($order, $payment);
            $q = $this->db->prepare('UPDATE billing_yookassa SET payment_id=? WHERE order_id=? AND payment_id IS NULL');
            $q->execute([$payment['id'], $id]);
            $order = $this->customerOrder($account, $id);
        }
        $status = $this->apply($order, $payment);
        if ($status !== 'pending' || (int)$order['expires_at'] <= time()) {
            return ['status'=>$status];
        }
        return ['status'=>'pending','url'=>$this->confirmationUrl($payment)];
    }

    public function notify(string $paymentId, string $event): void
    {
        if (!self::validId($paymentId) || !in_array($event, ['payment.succeeded','payment.canceled'], true)) {
            throw new InvalidArgumentException('Invalid YooKassa notification');
        }
        $q = $this->db->prepare('SELECT o.*, y.payment_id, y.shop_id FROM billing_yookassa y JOIN billing_orders o ON o.id=y.order_id WHERE y.payment_id=? AND y.shop_id=? AND o.mode=\'live\'');
        $q->execute([$paymentId, $this->shop]);
        $order = $q->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            return;
        }
        // The notification body never authorizes a change. Check with the payment API.
        $payment = ($this->request)('/payments/'.$paymentId);
        if ('payment.'.($payment['status'] ?? '') !== $event) {
            throw new RuntimeException('YooKassa payment status not yet confirmed');
        }
        $this->apply($order, $payment);
    }

    private function customerOrder(string $account, string $id): array
    {
        if (!self::validId($id)) {
            throw new DomainException('Заказ не найден.');
        }
        $q = $this->db->prepare("SELECT o.*, a.email, y.shop_id, y.request_json, y.payment_id FROM billing_orders o JOIN accounts a ON a.id=o.account_id LEFT JOIN billing_yookassa y ON y.order_id=o.id WHERE o.id=? AND o.account_id=? AND o.mode='live'");
        $q->execute([$id, $account]);
        $order = $q->fetch(PDO::FETCH_ASSOC);
        if (!$order || ($order['shop_id'] !== null && $order['shop_id'] !== $this->shop)) {
            throw new DomainException('Заказ не найден.');
        }
        return $order;
    }

    private static function amount(array $order): array
    {
        $kopecks = (int)$order['amount_kopecks'];
        return ['value'=>sprintf('%d.%02d', intdiv($kopecks,100), $kopecks%100),'currency'=>'RUB'];
    }

    private function payload(array $order): array
    {
        $description = (int)$order['periods'] === 0
            ? 'Call Bridge — дополнительные рабочие места'
            : 'Call Bridge — подписка на '.((int)$order['periods']*30).' дней, мест: '.(int)$order['seats'];
        $amount = self::amount($order);
        return [
            'amount'=>$amount,
            'capture'=>true,
            'confirmation'=>['type'=>'redirect','return_url'=>$this->returnUrl],
            'description'=>$description,
            'metadata'=>['callbridge_order_id'=>$order['id']],
            'receipt'=>[
                'customer'=>['email'=>$order['email']],
                'items'=>[[
                    'description'=>$description,'quantity'=>'1.000','amount'=>$amount,
                    'vat_code'=>$this->vat,'payment_subject'=>$this->subject,
                    'payment_mode'=>'full_payment','measure'=>'piece',
                ]],
            ],
        ];
    }

    private function validate(array $order, array $payment): void
    {
        $amount = self::amount($order);
        if (($payment['test'] ?? null) !== false || !self::validId($payment['id'] ?? null)
            || ($order['payment_id'] !== null && $order['payment_id'] !== $payment['id'])
            || ($payment['metadata']['callbridge_order_id'] ?? null) !== $order['id']
            || ($payment['amount']['value'] ?? null) !== $amount['value']
            || ($payment['amount']['currency'] ?? null) !== $amount['currency']
            || (string)($payment['recipient']['account_id'] ?? '') !== $this->shop) {
            throw new RuntimeException('YooKassa response does not match the order');
        }
    }

    private function apply(array $order, array $payment): string
    {
        $this->validate($order, $payment);
        switch ($payment['status'] ?? '') {
            case 'pending':
                return 'pending';
            case 'canceled':
                $q = $this->db->prepare("UPDATE billing_orders SET status='cancelled' WHERE id=? AND status='pending' AND mode='live'");
                $q->execute([$order['id']]);
                return 'cancelled';
            case 'succeeded':
                $captured = $payment['captured_at'] ?? null;
                if (($payment['paid'] ?? null) !== true || !is_string($captured)
                    || !preg_match('/\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\z/', $captured)
                    || ($timestamp = strtotime($captured)) === false || $timestamp > time()+60) {
                    throw new RuntimeException('Missing or invalid YooKassa capture time');
                }
                return (new BillingService($this->db))->confirmYooKassa(
                    $order['id'], $payment['id'], (int)$order['amount_kopecks'], $timestamp,
                );
            default:
                throw new RuntimeException('Unexpected YooKassa payment status');
        }
    }

    private function confirmationUrl(array $payment): string
    {
        $url = $payment['confirmation']['confirmation_url'] ?? '';
        $parts = is_string($url) ? parse_url($url) : false;
        if (!$parts || ($parts['scheme'] ?? '') !== 'https'
            || !in_array($parts['host'] ?? '', ['yoomoney.ru','yookassa.ru'], true)
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])
            || preg_match('/[\x00-\x20\\\\]/', $url)) {
            throw new RuntimeException('Unexpected YooKassa confirmation URL');
        }
        return $url;
    }
}
