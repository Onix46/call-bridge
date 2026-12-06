<?php
declare(strict_types=1);

require_once __DIR__.'/OwnerAdmin.php';
require_once __DIR__.'/support-feedback.php';

$id = requireAccount();
$pdo = db();
if (getenv('CB_OWNER_ENABLED') !== '1' || !(new OwnerAdmin($pdo))->allowed($id)
    || !(new AuthSecurity($pdo))->state($id)['verified_at']) {
    http_response_code(403);
    page('Доступ запрещён', '<h1>Доступ запрещён</h1>');
}
if ((int)($_SESSION['owner_mfa_until'] ?? 0) <= time()) {
    require __DIR__.'/owner-mfa-page.php';
    exit;
}
if (!in_array($method, ['GET', 'POST'], true)) {
    header('Allow: GET, POST');
    http_response_code(405);
    exit;
}
try {
    if ($method === 'POST' || isset($_GET['image'])) {
        $feedbackId = $method === 'POST' ? ($_POST['id'] ?? '') : $_GET['image'];
        if (!is_string($feedbackId) || !preg_match('/\A[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\z/D', $feedbackId)) {
            http_response_code(404);
            page('Не найдено', '<h1>Обращение не найдено</h1>');
        }
        if ($method === 'POST') {
            if (!is_string($_POST['csrf'] ?? null) || !hash_equals($_SESSION['csrf'], $_POST['csrf'])) {
                http_response_code(403);
                page('Ошибка', '<h1>Сессия устарела</h1>');
            }
            $query = $pdo->prepare('DELETE FROM support_feedback WHERE id = ?');
            $query->execute([$feedbackId]);
            go('/owner/feedback');
        }
        $query = $pdo->prepare('SELECT image_type, image FROM support_feedback WHERE id = ?');
        $query->execute([$feedbackId]);
        $file = $query->fetch(PDO::FETCH_ASSOC);
        $format = $file['image_type'] ?? null;
        if ($format === null || !in_array($format, FEEDBACK_IMAGE_TYPES, true) || !is_string($file['image'] ?? null)) {
            http_response_code(404);
            page('Не найдено', '<h1>Вложение не найдено</h1>');
        }
        header('Content-Type: image/'.$format);
        header('Content-Disposition: attachment; filename="call-bridge-feedback.'.$format.'"');
        header('Content-Length: '.strlen($file['image']));
        echo $file['image'];
        exit;
    }

    $offset = max(0, min(1000000, (int)($_GET['offset'] ?? 0)));
    $rows = $pdo->query('SELECT id, created_at, email, message, image_type FROM support_feedback ORDER BY created_at DESC, id DESC LIMIT 31 OFFSET '.$offset)->fetchAll(PDO::FETCH_ASSOC);
    $html = '<h1>Обращения</h1><p><a href="/owner">Управление Call Bridge</a></p><section>';
    if (!$rows) {
        $html .= '<p>Обращений пока нет.</p>';
    }
    foreach (array_slice($rows, 0, 30) as $row) {
        $html .= '<article><small>'.h(gmdate('d.m.Y H:i', (int)$row['created_at'])).' UTC</small>';
        if ($row['email'] !== '') {
            $html .= '<p>Ответить на <a href="mailto:'.h(rawurlencode($row['email'])).'">'.h($row['email']).'</a></p>';
        }
        if ($row['message'] !== '') {
            $html .= '<p class="feedback-message">'.h($row['message']).'</p>';
        }
        if ($row['image_type'] !== null) {
            $html .= '<p><a href="/owner/feedback?image='.h($row['id']).'">Скачать изображение</a></p>';
        }
        $html .= '<details><summary>Удаление обращения</summary><form method="post" action="/owner/feedback">'
            .csrf().'<input type="hidden" name="id" value="'.h($row['id']).'"><button>Удалить обращение</button></form></details></article>';
    }
    if ($offset > 0) {
        $html .= '<a href="/owner/feedback?offset='.max(0, $offset - 30).'">Предыдущие</a> ';
    }
    if (count($rows) > 30) {
        $html .= '<a href="/owner/feedback?offset='.($offset + 30).'">Следующие</a>';
    }
    page('Обращения', $html.'</section>');
} catch (Throwable $e) {
    http_response_code(503);
    page('Обращения', '<h1>Обращения временно недоступны</h1>');
}
