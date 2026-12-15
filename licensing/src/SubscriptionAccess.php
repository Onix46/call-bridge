<?php
declare(strict_types=1);

final class SubscriptionAccess {
 public function __construct(private PDO $db) {}

 public function get(string $account,bool $lock=false):array|false{
  $q=$this->db->prepare('SELECT seat_limit,valid_until,next_seats,next_until FROM subscriptions WHERE account_id=?'.($lock?' FOR UPDATE':''));
  $q->execute([$account]);
  return $q->fetch(PDO::FETCH_ASSOC);
 }

 public static function effective(array $subscription,int $now):array{
  $seats=(int)$subscription['seat_limit'];
  $until=(int)$subscription['valid_until'];
  $nextSeats=(int)$subscription['next_seats'];
  $nextUntil=(int)$subscription['next_until'];
  if($nextUntil>0&&$until<=$now){
   $seats=$nextSeats;
   $until=$nextUntil;
   $nextSeats=0;
   $nextUntil=0;
  }
  return ['seat_limit'=>$seats,'valid_until'=>$until,'next_seats'=>$nextSeats,'next_until'=>$nextUntil];
 }

 public static function relation():string{
  $switch='next_until>0 AND valid_until<=UNIX_TIMESTAMP()';
  return '(SELECT account_id,CASE WHEN '.$switch.' THEN next_seats ELSE seat_limit END AS seat_limit,'
   .'CASE WHEN '.$switch.' THEN next_until ELSE valid_until END AS valid_until FROM subscriptions)';
 }
}
