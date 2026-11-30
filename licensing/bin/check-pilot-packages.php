<?php
declare(strict_types=1);
require __DIR__.'/../src/PilotPackages.php';
$d=sys_get_temp_dir().'/cb-pkg-'.bin2hex(random_bytes(8));mkdir($d,0700);
try{
 $p=new PilotPackages($d);if($p->get('windows')!==null||$p->get('../secret')!==null)throw new RuntimeException('Unexpected package');
 $data='test-only';$hash=hash('sha256',$data);$f=$d.'/'.$hash.'-CallBridge-Setup.exe';file_put_contents($f,$data);
 $m=['windows'=>['version'=>'0.40.0','commit'=>str_repeat('a',40),'sha256'=>$hash,'bytes'=>strlen($data)]];
 file_put_contents($d.'/manifest.json',json_encode($m));
 if($p->get('windows')['sha256']!==$hash)throw new RuntimeException('Valid package rejected');
 $m['windows']['sha256']='../../secret';file_put_contents($d.'/manifest.json',json_encode($m));
 if($p->get('windows')!==null)throw new RuntimeException('Traversal accepted');
 $m['windows']['sha256']=$hash;file_put_contents($d.'/manifest.json',json_encode($m));unlink($f);symlink('/etc/passwd',$f);
 if($p->get('windows')!==null)throw new RuntimeException('Symlink accepted');
 echo "Pilot package checks OK\n";
}finally{foreach(glob($d.'/*') as $f)unlink($f);rmdir($d);}
