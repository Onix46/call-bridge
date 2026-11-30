<?php
declare(strict_types=1);
// Only the public Ed25519 SPKI key is returned. Never export the signing key.
if(PHP_SAPI!=='cli')exit(1);
require __DIR__.'/reg-host-config.php';
try {
 cbHostConfig();
 $secret=base64_decode(getenv('CB_SIGNING_KEY')?:'',true);
 if(!is_string($secret)||strlen($secret)!==SODIUM_CRYPTO_SIGN_SECRETKEYBYTES)throw new RuntimeException();
 $public=sodium_crypto_sign_publickey_from_secretkey($secret);
 $der=hex2bin('302a300506032b6570032100').$public;
 $pem="-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($der),64,"\n")."-----END PUBLIC KEY-----\n";
 echo json_encode(['endpoint'=>'https://xn--80ab3bgmd.xn--p1ai/v1/lease','publicKey'=>$pem],JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES).PHP_EOL;
 sodium_memzero($secret);
}catch(Throwable $e){fwrite(STDERR,"Public key export failed.\n");exit(1);}
