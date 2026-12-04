<?php
declare(strict_types=1);

function windowsBytes(string $data,int $offset,int $length):string {
 if($offset<0||$length<0||$offset>strlen($data)-$length)throw new RuntimeException('Invalid Windows version resource');
 return substr($data,$offset,$length);
}

function windowsNumber(string $data,int $offset,int $length):int {
 return unpack($length===2?'v':'V',windowsBytes($data,$offset,$length))[1];
}

function windowsRead($file,int $offset,int $length):string {
 if(fseek($file,$offset)!==0||strlen($data=fread($file,$length))!==$length) {
  throw new RuntimeException('Truncated Windows executable');
 }
 return $data;
}

function windowsResourceOffset(string $sections,int $rva,int $length):int {
 for($offset=0;$offset<strlen($sections);$offset+=40) {
  $relative=$rva-windowsNumber($sections,$offset+12,4);
  $rawSize=windowsNumber($sections,$offset+16,4);
  if($relative>=0&&$relative<=$rawSize-$length) {
   return windowsNumber($sections,$offset+20,4)+$relative;
  }
 }
 throw new RuntimeException('Invalid Windows resource address');
}

function windowsResourceEntries(string $resource,int $directory):array {
 $count=windowsNumber($resource,$directory+12,2)+windowsNumber($resource,$directory+14,2);
 $entries=[];
 $table=windowsBytes($resource,$directory+16,$count*8);
 for($offset=0;$offset<strlen($table);$offset+=8) {
  $entry=windowsNumber($table,$offset,4);
  if($entry<0x80000000)$entries[$entry]=windowsNumber($table,$offset+4,4);
 }
 return $entries;
}

function windowsVersionResources(string $path):Generator {
 $file=fopen($path,'rb');
 if(!$file)throw new RuntimeException('Cannot open Windows installer');
 try {
  $dos=windowsRead($file,0,64);
  $peOffset=windowsNumber($dos,60,4);
  $pe=windowsRead($file,$peOffset,24);
  if(substr($dos,0,2)!=='MZ'||$peOffset<64||substr($pe,0,4)!=="PE\0\0") {
   throw new RuntimeException('Invalid Windows executable header');
  }
  $sectionCount=windowsNumber($pe,6,2);
  $optionalSize=windowsNumber($pe,20,2);
  if($sectionCount<1||$sectionCount>96||$optionalSize<2)throw new RuntimeException('Invalid Windows section table');
  $optional=windowsRead($file,$peOffset+24,$optionalSize);
  $directory=match(windowsNumber($optional,0,2)) {
   0x10b=>96,
   0x20b=>112,
   default=>throw new RuntimeException('Invalid Windows optional header'),
  };
  if(windowsNumber($optional,$directory-4,4)<3)throw new RuntimeException('Windows executable has no resources');
  $rva=windowsNumber($optional,$directory+16,4);
  $size=windowsNumber($optional,$directory+20,4);
  if($rva===0||$size<16||$size>8*1024*1024)throw new RuntimeException('Invalid Windows resource table');
  $sections=windowsRead($file,$peOffset+24+$optionalSize,$sectionCount*40);
  $resource=windowsRead($file,windowsResourceOffset($sections,$rva,$size),$size);
  // PE resources are arranged by type, resource ID and language. Type 16 is RT_VERSION.
  $type=windowsResourceEntries($resource,0)[16]??0;
  if($type<0x80000000)throw new RuntimeException('Windows executable has no version resource');
  $found=false;
  foreach(windowsResourceEntries($resource,$type&0x7fffffff) as $languages) {
   if($languages<0x80000000)throw new RuntimeException('Invalid Windows version directory');
   foreach(windowsResourceEntries($resource,$languages&0x7fffffff) as $entry) {
    $valueRva=windowsNumber($resource,$entry,4);
    $valueSize=windowsNumber($resource,$entry+4,4);
    $found=true;
    yield windowsBytes($resource,$valueRva-$rva,$valueSize);
   }
  }
  if(!$found)throw new RuntimeException('Windows executable has no version resource');
 } finally {
  fclose($file);
 }
}

function windowsVersionBlock(string $data,int $offset):array {
 $length=windowsNumber($data,$offset,2);
 $block=windowsBytes($data,$offset,$length);
 $valueLength=windowsNumber($block,2,2);
 $isText=windowsNumber($block,4,2)===1;
 for($end=6;windowsBytes($block,$end,2)!=="\0\0";$end+=2) {}
 $key=windowsBytes($block,6,$end-6);
 $valueOffset=($end+5)&~3;
 $valueSize=$valueLength*($isText?2:1);
 $value=$valueSize===0?'':windowsBytes($block,$valueOffset,$valueSize);
 return [$key,$value,substr($block,($valueOffset+$valueSize+3)&~3),($offset+$length+3)&~3];
}

function windowsVersionChildren(string $data):Generator {
 for($offset=0;$offset<strlen($data);$offset=$next) {
  [$key,$value,$children,$next]=windowsVersionBlock($data,$offset);
  yield [$key,$value,$children];
 }
}

function windowsUtf16Ascii(string $text):string {
 return implode("\0",str_split($text))."\0";
}

function windowsVersionTextMatches(?string $value,string $expected):bool {
 if($value===null)return false;
 // Inno Setup pads version strings with UTF-16 spaces inside the resource.
 return preg_match('/\A'.preg_quote(windowsUtf16Ascii($expected),'/').'(?: \x00)*\x00\x00\z/',$value)===1;
}

function verifyWindowsVersionInfo(string $installer,string $product,string $version):void {
 foreach(windowsVersionResources($installer) as $resource) {
  [$key,$fixed,$children]=windowsVersionBlock($resource,0);
  if($key!==windowsUtf16Ascii('VS_VERSION_INFO')||windowsNumber($fixed,0,4)!==0xfeef04bd) {
   throw new RuntimeException('Invalid Windows VS_VERSION_INFO');
  }
  $matched=false;
  foreach(windowsVersionChildren($children) as [$key,,$tables]) {
   if($key!==windowsUtf16Ascii('StringFileInfo'))continue;
   foreach(windowsVersionChildren($tables) as [,,$strings]) {
    $properties=[];
    foreach(windowsVersionChildren($strings) as [$name,$value])$properties[$name]=$value;
    if(!windowsVersionTextMatches($properties[windowsUtf16Ascii('ProductName')]??null,$product)||
       !windowsVersionTextMatches($properties[windowsUtf16Ascii('ProductVersion')]??null,$version)) {
     throw new RuntimeException('Windows installer product or version does not match the checkout');
    }
    $matched=true;
   }
  }
  if(!$matched)throw new RuntimeException('Windows installer has no product version metadata');
 }
}
