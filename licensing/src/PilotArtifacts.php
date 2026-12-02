<?php
declare(strict_types=1);
// Only CI archives whose exact digest has been reviewed and committed.
// No access token, temporary signed URL or executable content is stored here.
final class PilotArtifacts {
 public const APPROVED=[
  'windows'=>['id'=>15611300341,'sha256'=>'1501cbf437ccc81a5e2f5340bda9f4a72c0e6bdf1a94a599885394d687300b65','commit'=>'085479de89b78ac93f863acd9a795b687e8bbd75','version'=>'0.54.0','bytes'=>23684309],
  'android'=>['id'=>15598070029,'sha256'=>'f238a04bc3a8586771d572bd28ca8b76f5a2acd4a49b5dd4257d2dc03fe39c42','commit'=>'125f2635bc84a11bf618b36b3ab94c6114cd755a','version'=>'0.52.1','bytes'=>2531700],
  'widget'=>['id'=>15609639240,'sha256'=>'d4971f2c33e4f845a615cd7920e391223ab6946d0b54268ba293b6bd38dda0cb','commit'=>'085479de89b78ac93f863acd9a795b687e8bbd75','version'=>'0.54.0','bytes'=>11539]
 ];
}
