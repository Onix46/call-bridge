<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$command = $argv[1] ?? '';
$shop = $argv[2] ?? '';
$reference = $argv[3] ?? '';
if ($argc !== 4 || !in_array($command, ['create', 'status'], true)
    || !preg_match('/\A[0-9]{1,20}\z/', $shop)
    || !preg_match('/\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/', $reference)) {
    fwrite(STDERR, "Usage: php check-yookassa-test.php create SHOP_ID TEST_ORDER_UUID < private-key-file\n");
    fwrite(STDERR, "       php check-yookassa-test.php status SHOP_ID PAYMENT_UUID < private-key-file\n");
    exit(2);
}

$secret = trim((string) fgets(STDIN, 513));
if (!preg_match('/\Atest_[A-Za-z0-9_-]{10,500}\z/', $secret)) {
    fwrite(STDERR, "A test shop key is required on standard input.\n");
    exit(2);
}

function yookassaRequest(string $path, string $authorization, ?array $payload = null, ?string $orderId = null): array
{
    $headers = ['Authorization: Basic '.$authorization, 'Accept: application/json'];
    $options = ['method'=>'GET', 'follow_location'=>0, 'timeout'=>12, 'ignore_errors'=>true];
    if ($payload !== null) {
        $headers[] = 'Content-Type: application/json';
        $headers[] = 'Idempotence-Key: '.$orderId;
        $options['method'] = 'POST';
        $options['content'] = json_encode($payload, JSON_THROW_ON_ERROR);
    }
    $options['header'] = implode("\r\n", $headers);
    $context = stream_context_create(['http'=>$options, 'ssl'=>['verify_peer'=>true, 'verify_peer_name'=>true]]);
    $stream = @fopen('https://api.yookassa.ru/v3'.$path, 'rb', false, $context);
    if ($stream === false) {
        throw new RuntimeException('Could not connect to the YooKassa API.');
    }
    try {
        $sizeLimit = 65536;
        $body = stream_get_contents($stream, $sizeLimit + 1);
        $metadata = stream_get_meta_data($stream);
    } finally {
        fclose($stream);
    }
    $status = (int) (explode(' ', $metadata['wrapper_data'][0] ?? '', 3)[1] ?? 0);
    if ($status < 200 || $status >= 300) {
        throw new RuntimeException('YooKassa API returned HTTP '.$status.'.');
    }
    if ($body === false || strlen($body) > $sizeLimit || ($metadata['timed_out'] ?? false)) {
        throw new RuntimeException('Incomplete YooKassa API response.');
    }
    $result = json_decode($body, true, 16, JSON_THROW_ON_ERROR);
    if (!is_array($result)) {
        throw new RuntimeException('Invalid YooKassa API response.');
    }
    return $result;
}

try {
    $authorization = base64_encode($shop.':'.$secret);
    unset($secret);
    $merchant = yookassaRequest('/me', $authorization);
    if (($merchant['test'] ?? null) !== true || (string) ($merchant['account_id'] ?? '') !== $shop) {
        throw new RuntimeException('YooKassa did not confirm the requested test shop.');
    }
    $amount = ['value'=>'299.00', 'currency'=>'RUB'];
    $description = 'Call Bridge — тест оплаты за одно рабочее место';
    if ($command === 'create') {
        $payment = yookassaRequest('/payments', $authorization, [
            'amount'=>$amount,
            'capture'=>true,
            'confirmation'=>['type'=>'redirect', 'return_url'=>'https://xn--80ab3bgmd.xn--p1ai/'],
            'description'=>$description,
            'metadata'=>['callbridge_test_order'=>$reference],
        ], $reference);
    } else {
        $payment = yookassaRequest('/payments/'.$reference, $authorization);
    }
    $paymentId = $payment['id'] ?? '';
    $orderId = $payment['metadata']['callbridge_test_order'] ?? '';
    if (($payment['test'] ?? null) !== true
        || ($payment['amount']['value'] ?? null) !== $amount['value']
        || ($payment['amount']['currency'] ?? null) !== $amount['currency']
        || ($payment['description'] ?? null) !== $description
        || !is_string($paymentId) || !is_string($orderId)
        || ($command === 'create' ? $orderId !== $reference : $paymentId !== $reference)) {
        throw new RuntimeException('The payment does not match the Call Bridge sandbox request.');
    }
    $status = $payment['status'] ?? '';
    if (!in_array($status, ['pending', 'succeeded', 'canceled'], true)
        || ($payment['paid'] ?? null) !== ($status === 'succeeded')) {
        throw new RuntimeException('Unexpected sandbox payment status.');
    }
    echo "Test payment ID: $paymentId\nStatus: $status\n";
    if ($command === 'create' && $status === 'pending') {
        $url = $payment['confirmation']['confirmation_url'] ?? '';
        $parts = is_string($url) ? parse_url($url) : false;
        if (!$parts || ($parts['scheme'] ?? '') !== 'https'
            || !in_array($parts['host'] ?? '', ['yoomoney.ru', 'yookassa.ru'], true)
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])
            || preg_match('/[\r\n]/', $url)) {
            throw new RuntimeException('Unexpected payment confirmation URL.');
        }
        echo "Test checkout: $url\n";
    }
} catch (RuntimeException | JsonException $error) {
    fwrite(STDERR, $error->getMessage().PHP_EOL);
    exit(1);
}
