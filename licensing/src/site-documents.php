<?php
declare(strict_types=1);

const SITE_DOCUMENTS = [
 '/privacy' => ['Политика конфиденциальности', 'privacy.txt'],
 '/offer' => ['Публичная оферта', 'offer.txt'],
];

function siteDocument(string $path): ?string {
 $directory = getenv('CB_SITE_DOCUMENTS_DIR');
 if (!$directory || !isset(SITE_DOCUMENTS[$path])) return null;
 $file = $directory.'/'.SITE_DOCUMENTS[$path][1];
 if (is_link($file) || !is_file($file) || !is_readable($file)) return null;
 $content = @file_get_contents($file, false, null, 0, 131073);
 if (!is_string($content) || strlen($content) > 131072 || !preg_match('//u', $content) || trim($content)==='') return null;
 return trim($content);
}

function siteDocumentLinks(): string {
 $links = [];
 foreach (SITE_DOCUMENTS as $path=>[$title]) {
  if (siteDocument($path)!==null) $links[] = '<a href="'.h($path).'">'.h($title).'</a>';
 }
 return $links ? '<nav class="legal-links" aria-label="Правовые документы">'.implode('', $links).'</nav>' : '';
}
