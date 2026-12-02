<?php
declare(strict_types=1);
// Only CI archives whose exact digest has been reviewed and committed.
// No access token, temporary signed URL or executable content is stored here.
final class PilotArtifacts {
 public const APPROVED=[
  'windows'=>['id'=>15585661168,'sha256'=>'4b5933b561898310a32672e074b204a3081df0d1776b01a0420d13e5dbd2a3e1','commit'=>'555196fefd95498d624f16d95071b454ad6337f3','version'=>'0.52.0','bytes'=>23677427],
  'android'=>['id'=>15598070029,'sha256'=>'f238a04bc3a8586771d572bd28ca8b76f5a2acd4a49b5dd4257d2dc03fe39c42','commit'=>'125f2635bc84a11bf618b36b3ab94c6114cd755a','version'=>'0.52.1','bytes'=>2531700],
  'widget'=>['id'=>15589333176,'sha256'=>'0addfede761a4849bf717ecb4009e34ecae9ed194bee4c1f7ad62dec93628e89','commit'=>'36a2046a41ee9788e7ff205cc317292c96622456','version'=>'0.53.0','bytes'=>10295]
 ];
}
