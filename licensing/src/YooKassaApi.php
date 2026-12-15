<?php
declare(strict_types=1);

final class YooKassaApi
{
    private readonly string $authorization;

    public function __construct(string $shop, string $secret)
    {
        $this->authorization = base64_encode($shop.':'.$secret);
    }

    public function request(string $path, ?array $payload = null, ?string $orderId = null): array
    {
        $headers = ['Authorization: Basic '.$this->authorization, 'Accept: application/json'];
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
}
