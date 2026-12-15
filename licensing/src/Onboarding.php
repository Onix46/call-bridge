<?php
declare(strict_types=1);
require_once __DIR__.'/SubscriptionAccess.php';

final class Onboarding {
 public const FIELDS = ['workstation', 'widget', 'phone', 'route', 'test'];
 private const OFFLINE_AFTER = 86400;
 private const GATEWAY_FRESH_FOR = 600;

 public function __construct(private PDO $db) {}

 public function report(string $token, array $status, int $now): void {
  if (count($status) !== count(self::FIELDS)) throw new InvalidArgumentException('Invalid status');
  $times = [];
  foreach (self::FIELDS as $field) {
   $time = $status[$field] ?? null;
   if (!is_int($time) || $time < 0 || $time > $now + 300) throw new InvalidArgumentException('Invalid status');
   $times[] = min($time, $now);
  }
  $q = $this->db->prepare('SELECT i.id FROM installations i
   JOIN '.SubscriptionAccess::relation().' s ON s.account_id=i.account_id
   JOIN account_security a ON a.account_id=i.account_id
   WHERE i.token_hash=? AND a.verified_at IS NOT NULL AND s.seat_limit>0 AND s.valid_until>?');
  $q->execute([hash('sha256', $token), $now]);
  $installation = $q->fetchColumn();
  if (!$installation) throw new DomainException('Invalid credentials or inactive subscription');

  $q = $this->db->prepare('INSERT INTO installation_onboarding
   (installation_id,gateway,workstation,widget,phone,route,test) VALUES (?,?,?,?,?,?,?)
   ON DUPLICATE KEY UPDATE gateway=GREATEST(gateway,VALUES(gateway)),
   workstation=GREATEST(workstation,VALUES(workstation)), widget=GREATEST(widget,VALUES(widget)),
   phone=GREATEST(phone,VALUES(phone)), route=GREATEST(route,VALUES(route)), test=GREATEST(test,VALUES(test))');
  $q->execute([$installation, $now, ...$times]);
 }

 public function forAccount(string $account, int $now): array {
  $q = $this->db->prepare('SELECT o.gateway,o.workstation,o.widget,o.phone,o.route,o.test
   FROM installation_onboarding o JOIN installations i ON i.id=o.installation_id
   WHERE i.account_id=?');
  $q->execute([$account]);
  $best = self::summarize([], $now);
  $bestScore = [0, 0, 0, 0];
  while ($row = $q->fetch(PDO::FETCH_ASSOC)) {
   $candidate = self::summarize($row, $now);
   $score = [$candidate['completed'], (int)$candidate['gatewayFresh'], -count($candidate['offline']), (int)$row['gateway']];
   if ($score > $bestScore) {
    $best = $candidate;
    $bestScore = $score;
   }
  }
  return $best;
 }

 public static function summarize(array $row, int $now): array {
  $gateway = (int)($row['gateway'] ?? 0);
  $phone = (int)($row['phone'] ?? 0);
  $widget = (int)($row['widget'] ?? 0);
  $steps = [
   'server' => $gateway, 'login' => $gateway, 'workstation' => (int)($row['workstation'] ?? 0),
   'widget' => $widget, 'android' => $phone, 'phone' => $phone,
   'route' => (int)($row['route'] ?? 0), 'test' => (int)($row['test'] ?? 0),
  ];
  $pending = array_search(0, $steps, true);
  $gatewayFresh = $gateway > 0 && $now - $gateway <= self::GATEWAY_FRESH_FOR;
  $offline = [];
  if ($gatewayFresh) {
   foreach (['widget' => $widget, 'phone' => $phone] as $kind => $lastSeen) {
    if ($lastSeen > 0 && $now - $lastSeen >= self::OFFLINE_AFTER) $offline[] = $kind;
   }
  }
  return ['steps' => $steps, 'pending' => $pending, 'completed' => count(array_filter($steps)),
   'gatewayFresh' => $gatewayFresh, 'offline' => $offline];
 }
}
