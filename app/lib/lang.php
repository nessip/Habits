<?php
declare(strict_types=1);

// Język tekstów z serwera. W kodzie są polskie, a en.php ma ich angielskie odpowiedniki.

/** Bieżący język; z argumentem ustawia go na resztę żądania. */
function lang(?string $set = null): string
{
    static $lang = 'pl';
    if ($set === 'pl' || $set === 'en') {
        $lang = $set;
    }
    return $lang;
}

function tr(string $text, string|int ...$values): string
{
    static $en = null;
    if (lang() === 'en') {
        $en ??= require __DIR__ . '/en.php';
        $text = $en[$text] ?? $text;
    }
    foreach ($values as $i => $value) {
        $text = str_replace('{' . $i . '}', (string)$value, $text);
    }
    return $text;
}

/** Pierwszy język przeglądarki: polski albo angielski dla wszystkich innych. */
function browser_lang(): string
{
    return preg_match('/^\s*pl\b/i', (string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '')) ? 'pl' : 'en';
}
