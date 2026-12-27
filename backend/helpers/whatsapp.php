<?php

function renderMessageTemplate($template, array $values) {
    return preg_replace_callback('/\{([a-z_]+)\}/i', function ($matches) use ($values) {
        $key = strtolower($matches[1]);
        return array_key_exists($key, $values) ? (string)$values[$key] : $matches[0];
    }, $template);
}

function formatWhatsAppDate($value) {
    $dateValue = substr(trim((string)$value), 0, 10);
    $date = DateTime::createFromFormat('!Y-m-d', $dateValue);
    if (!$date || $date->format('Y-m-d') !== $dateValue) return (string)$value;
    return $date->format('d-m-Y');
}

function normalizeWhatsAppNumber($phoneNumber) {
    $digits = preg_replace('/\D+/', '', (string)$phoneNumber);
    if (strlen($digits) === 10) $digits = '91' . $digits;
    if (strlen($digits) < 8 || strlen($digits) > 15) return null;
    return $digits;
}
