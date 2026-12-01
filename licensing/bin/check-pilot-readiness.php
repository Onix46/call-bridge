<?php
declare(strict_types=1);
require __DIR__.'/../src/PilotReadiness.php';
foreach(['2M'=>2097152,'32M'=>33554432,'1G'=>1073741824,'512K'=>524288,'0'=>0,'-1'=>PHP_INT_MAX,'bad'=>0] as $v=>$expected){if(PilotReadiness::bytes((string)$v)!==$expected)throw new RuntimeException('Invalid size conversion');}
echo "Pilot readiness checks OK\n";
