<?php
declare(strict_types=1);

require_once __DIR__.'/support-feedback.php';

if (!in_array($method, ['GET', 'POST'], true)) {
    header('Allow: GET, POST');
    http_response_code(405);
    exit;
}
$error = $message = $email = '';
$sent = $method === 'GET' && !empty($_SESSION['feedback_sent']);
unset($_SESSION['feedback_sent']);
if ($method === 'POST') {
    try {
        if (empty($_POST) && empty($_FILES) && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > FEEDBACK_IMAGE_LIMIT) {
            http_response_code(413);
            throw new DomainException('Размер изображения должен быть не больше 2 МБ.');
        }
        if (!is_string($_POST['csrf'] ?? null) || !hash_equals($_SESSION['csrf'], $_POST['csrf'])) {
            http_response_code(403);
            throw new DomainException('Сессия устарела. Заполните форму ещё раз.');
        }
        $email = feedbackText($_POST['email'] ?? '', 254);
        $message = feedbackText($_POST['message'] ?? '', 2000);
        if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new DomainException('Проверьте адрес для ответа.');
        }
        if (($_POST['data_checked'] ?? '') !== '1') {
            throw new DomainException('Подтвердите, что в обращении нет рабочих данных.');
        }
        [$imageType, $image] = feedbackImage($_FILES['image'] ?? null);
        if ($message === '' && $image === null) {
            throw new DomainException('Напишите сообщение или прикрепите изображение.');
        }
        $pdo = db();
        $security = new AuthSecurity($pdo);
        if (!$security->allow('feedback-ip', $_SERVER['REMOTE_ADDR'] ?? 'unknown', 8, 3600)
            || !$security->allow('feedback-total', 'all', 100, 3600)) {
            http_response_code(429);
            throw new DomainException('Слишком много обращений. Повторите попытку позже.');
        }
        $query = $pdo->prepare('INSERT INTO support_feedback (id, created_at, email, message, image_type, image) VALUES (?, ?, ?, ?, ?, ?)');
        $query->bindValue(1, uuid());
        $query->bindValue(2, time(), PDO::PARAM_INT);
        $query->bindValue(3, $email);
        $query->bindValue(4, $message);
        $query->bindValue(5, $imageType, $imageType === null ? PDO::PARAM_NULL : PDO::PARAM_STR);
        $query->bindValue(6, $image, $image === null ? PDO::PARAM_NULL : PDO::PARAM_LOB);
        $query->execute();
        $_SESSION['feedback_sent'] = true;
        go('/feedback');
    } catch (DomainException $e) {
        if (http_response_code() < 400) {
            http_response_code(422);
        }
        $error = $e->getMessage();
    } catch (Throwable $e) {
        http_response_code(503);
        $error = 'Не удалось сохранить обращение. Повторите попытку позже.';
    }
}

$html = '<section class="feedback-form"><h1>Обратная связь</h1>';
if ($sent) {
    page('Обратная связь', $html.'<p role="status">Обращение отправлено. Эту вкладку можно закрыть.</p><p><a href="/feedback">Написать ещё</a></p></section>');
}
if ($error !== '') {
    $html .= '<p class="notice" role="alert">'.h($error).'</p>';
}
$html .= '<form method="post" action="/feedback" enctype="multipart/form-data">'.csrf()
    .'<label>Сообщение<textarea name="message" rows="4" maxlength="2000">'.h($message).'</textarea></label>'
    .'<label>Скриншот или изображение (PNG, JPEG, WebP до 2 МБ)<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>'
    .'<label>Email для ответа (необязательно)<input type="email" name="email" value="'.h($email).'" maxlength="254" autocomplete="email"></label>'
    .'<label class="feedback-ack"><input type="checkbox" name="data_checked" value="1" required> В сообщении и на изображении нет номеров звонящих, данных клиентов, истории звонков и ключей доступа.</label>'
    .'<p class="muted">Обращение получит поддержка Call Bridge. Скройте рабочие данные на скриншоте перед отправкой.</p>'
    .'<button type="submit">Отправить</button></form></section>';
page('Обратная связь', $html);
