<?php

function loadAppEnv() {
    static $loaded = false;
    if ($loaded) return;
    $loaded = true;

    $path = dirname(__DIR__) . DIRECTORY_SEPARATOR . '.env';
    if (!is_file($path)) return;

    $lines = file($path, FILE_IGNORE_NEW_LINES);
    if ($lines === false) {
        throw new RuntimeException('Unable to read backend environment configuration.');
    }

    foreach ($lines as $index => $line) {
        if ($index === 0) $line = preg_replace('/^\xEF\xBB\xBF/', '', $line);
        if (!preg_match('/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/', $line, $matches)) {
            continue;
        }

        $name = $matches[1];
        $value = $matches[2];
        if (strlen($value) >= 2 && (($value[0] === '"' && substr($value, -1) === '"') ||
                ($value[0] === "'" && substr($value, -1) === "'"))) {
            $value = substr($value, 1, -1);
        } else {
            $value = preg_replace('/\s+#.*$/', '', $value);
        }

        if (getenv($name) === false && !array_key_exists($name, $_ENV) && !array_key_exists($name, $_SERVER)) {
            putenv($name . '=' . $value);
            $_ENV[$name] = $value;
            $_SERVER[$name] = $value;
        }
    }
}

function appEnv($name, $default = null) {
    loadAppEnv();

    $value = getenv($name);
    if ($value !== false) return $value;
    if (array_key_exists($name, $_ENV)) return $_ENV[$name];
    if (array_key_exists($name, $_SERVER)) return $_SERVER[$name];
    return $default;
}
