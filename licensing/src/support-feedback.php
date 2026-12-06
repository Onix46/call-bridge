<?php
declare(strict_types=1);

const FEEDBACK_IMAGE_LIMIT = 2 * 1024 * 1024;
const FEEDBACK_IMAGE_TYPES = [
    IMAGETYPE_PNG => 'png',
    IMAGETYPE_JPEG => 'jpeg',
    IMAGETYPE_WEBP => 'webp',
];

function feedbackImage(?array $upload): array
{
    if ($upload === null || ($upload['error'] ?? null) === UPLOAD_ERR_NO_FILE) {
        return [null, null];
    }
    if (in_array($upload['error'] ?? null, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
        || (is_int($upload['size'] ?? null) && $upload['size'] > FEEDBACK_IMAGE_LIMIT)) {
        throw new DomainException('Размер изображения должен быть не больше 2 МБ.');
    }
    $path = $upload['tmp_name'] ?? null;
    if (($upload['error'] ?? null) !== UPLOAD_ERR_OK || !is_string($path) || !is_uploaded_file($path)) {
        throw new DomainException('Не удалось принять вложение. Выберите изображение ещё раз.');
    }
    $bytes = file_get_contents($path, false, null, 0, FEEDBACK_IMAGE_LIMIT + 1);
    if ($bytes === false || strlen($bytes) > FEEDBACK_IMAGE_LIMIT) {
        throw new DomainException('Размер изображения должен быть не больше 2 МБ.');
    }
    $image = @getimagesizefromstring($bytes);
    $format = FEEDBACK_IMAGE_TYPES[$image[2] ?? 0] ?? null;
    if ($format === null) {
        throw new DomainException('Прикрепите изображение PNG, JPEG или WebP.');
    }
    return [$format, $bytes];
}

function feedbackText(mixed $value, int $maxLength): string
{
    if (!is_string($value) || !preg_match('/\A.{0,'.$maxLength.'}\z/usD', $value)) {
        throw new DomainException('Проверьте длину сообщения и адрес для ответа.');
    }
    return trim($value);
}
