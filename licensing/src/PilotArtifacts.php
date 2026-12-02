<?php
declare(strict_types=1);
// Only CI archives whose exact digest has been reviewed and committed.
// No access token, temporary signed URL or executable content is stored here.
final class PilotArtifacts {
 public const APPROVED=[
  'windows'=>['id'=>15619001124,'sha256'=>'dee03bef71e3f6f32af3ed8bdf39dd7cd84c8f667b688e327f5f17795d068780','commit'=>'7f048065c62dfc086e5610d15ed0e43a3f4906b4','version'=>'0.56.0','bytes'=>23690255],
  'android'=>['id'=>15598070029,'sha256'=>'f238a04bc3a8586771d572bd28ca8b76f5a2acd4a49b5dd4257d2dc03fe39c42','commit'=>'125f2635bc84a11bf618b36b3ab94c6114cd755a','version'=>'0.52.1','bytes'=>2531700],
  'widget'=>['id'=>15615116685,'sha256'=>'3309d6f7a67dd8685d89d4fde8c3f39eebc84745f5a1c4428b1381226d5f0a9c','commit'=>'71cbf448264f2b5cf6b9831590ac07744a6932f8','version'=>'0.55.0','bytes'=>13359]
 ];
}
