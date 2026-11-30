<?php
declare(strict_types=1);
require __DIR__.'/../src/BillingService.php';
if(BillingService::quote(5,2,29900)!==299000)throw new RuntimeException('Quote failed');
if(BillingService::expiry(2000,1000,1)!==2000+2592000)throw new RuntimeException('Renewal failed');
if(BillingService::expiry(500,1000,1)!==1000+2592000)throw new RuntimeException('Expired renewal failed');
try{BillingService::quote(0,1,29900);throw new RuntimeException('Invalid quote accepted');}catch(DomainException $e){}
if(BillingService::upgradeQuote(2,29900,15*86400)!==29900)throw new RuntimeException('Upgrade quote failed');
if(BillingService::upgradeQuote(1,1,1)!==1)throw new RuntimeException('Rounding failed');
echo "Billing pure tests passed\n";
