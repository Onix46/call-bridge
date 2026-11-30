<?php
declare(strict_types=1);
final class TrialService {
 public function __construct(private PDO $db){}
 public function claim(string $id):bool{
  if(getenv('CB_TRIAL_ENABLED')!=='1')return false;
  $this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=? FOR UPDATE');$q->execute([$id]);$s=$q->fetch(PDO::FETCH_ASSOC);
   if(!$s||(int)$s['seat_limit']!==0||(int)$s['valid_until']!==0){$this->db->rollBack();return false;}
   $q=$this->db->prepare('SELECT verified_at FROM account_security WHERE account_id=?');$q->execute([$id]);if(!$q->fetchColumn()){$this->db->rollBack();return false;}
   $q=$this->db->prepare('SELECT account_id FROM trial_grants WHERE account_id=?');$q->execute([$id]);if($q->fetchColumn()){$this->db->rollBack();return false;}
   $t=$this->db->query('SELECT trial_days,trial_seats FROM tariff_settings WHERE id=1')->fetch(PDO::FETCH_ASSOC);
   $days=(int)($t['trial_days']??0);$seats=(int)($t['trial_seats']??0);
   if($days<1||$days>90||$seats<1||$seats>100){$this->db->rollBack();return false;}
   $now=time();$until=$now+$days*86400;
   $q=$this->db->prepare('INSERT INTO trial_grants(account_id,granted_at,valid_until,seat_limit) VALUES(?,?,?,?)');$q->execute([$id,$now,$until,$seats]);
   $q=$this->db->prepare('UPDATE subscriptions SET seat_limit=?,valid_until=? WHERE account_id=?');$q->execute([$seats,$until,$id]);$this->db->commit();return true;
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
