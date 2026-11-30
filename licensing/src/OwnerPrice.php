<?php
declare(strict_types=1);
function ownerPriceKopecks(mixed $value):int{
 if(!is_string($value)||!preg_match('/^[0-9]{1,7}(?:[.,][0-9]{1,2})?$/D',$value))throw new DomainException('Укажите цену в рублях, не более двух знаков после запятой.');
 $parts=explode('.',str_replace(',','.',$value),2);
 $price=(int)$parts[0]*100+(int)str_pad($parts[1]??'',2,'0');
 if($price<1||$price>100000000)throw new DomainException('Недопустимая цена.');
 return $price;
}
