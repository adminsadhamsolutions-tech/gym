<?php

function renderMessageTemplate($template, array $values) {
    $replacements = [];
    foreach ($values as $key => $value) {
        $replacements['{' . $key . '}'] = (string)$value;
    }
    return strtr($template, $replacements);
}

function normalizeWhatsAppNumber($phoneNumber) {
    $digits = preg_replace('/\D+/', '', (string)$phoneNumber);
    if (strlen($digits) === 10) $digits = '91' . $digits;
    if (strlen($digits) < 8 || strlen($digits) > 15) return null;
    return $digits;
}
