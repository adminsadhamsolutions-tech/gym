<?php

function renderMessageTemplate($template, array $values) {
    $replacements = [];
    foreach ($values as $key => $value) {
        $replacements['{' . $key . '}'] = (string)$value;
    }
    return strtr($template, $replacements);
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
