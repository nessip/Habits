<?php
declare(strict_types=1);

// Language of the texts from the server. The code is written in English, and pl.php holds the Polish texts.

/** Current language; with an argument sets it for the rest of the request. */
function lang(?string $set = null): string
{
    static $lang = 'en';
    if ($set === 'pl' || $set === 'en') {
        $lang = $set;
    }
    return $lang;
}

function tr(string $text, string|int ...$values): string
{
    static $pl = null;
    if (lang() === 'pl') {
        $pl ??= require __DIR__ . '/pl.php';
        $text = $pl[$text] ?? $text;
    }
    foreach ($values as $i => $value) {
        $text = str_replace('{' . $i . '}', (string)$value, $text);
    }
    return $text;
}

/** The first language of the browser: Polish, or English for all others. */
function browser_lang(): string
{
    return preg_match('/^\s*pl\b/i', (string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '')) ? 'pl' : 'en';
}
