package com.jpm.quotation.service;

import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Normalises text for indexing AND querying so equivalent expressions meet:
 * "5T", "5 Ton", "Five Tonne", "5-ton" all become the token "5ton".
 * Deterministic and rule-based (no AI involved).
 */
public final class TextNormalizer {
    private TextNormalizer() {}

    private static final Map<String, String> NUMBER_WORDS = Map.ofEntries(
            Map.entry("one", "1"), Map.entry("two", "2"), Map.entry("three", "3"), Map.entry("four", "4"),
            Map.entry("five", "5"), Map.entry("six", "6"), Map.entry("seven", "7"), Map.entry("eight", "8"),
            Map.entry("nine", "9"), Map.entry("ten", "10"), Map.entry("twelve", "12"), Map.entry("fifteen", "15"),
            Map.entry("twenty", "20"), Map.entry("twentyfive", "25"), Map.entry("fifty", "50"), Map.entry("hundred", "100"));

    private static final Pattern WORD_NUM = Pattern.compile("\\b(" + String.join("|", NUMBER_WORDS.keySet()) + ")\\b");
    // number followed by a unit, optional space/hyphen between
    private static final Pattern TON = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*-?\\s*(?:tonnes?|tons?|tonnage|t)\\b");
    private static final Pattern HP = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*-?\\s*(?:hp|horse\\s*power)\\b");
    private static final Pattern KW = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*-?\\s*(kw|kva|kg|mm|hz)\\b");
    private static final Pattern LTR = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*-?\\s*(?:litres?|liters?|ltrs?|ltr|l)\\b");

    public static String normalize(String input) {
        if (input == null) return "";
        String s = input.toLowerCase();
        s = s.replaceAll("[\\u20B9]", " ");
        s = WORD_NUM.matcher(s).replaceAll(m -> NUMBER_WORDS.get(m.group(1)));
        s = replace(TON, s, "$1ton");
        s = replace(HP, s, "$1hp");
        s = replace(LTR, s, "$1ltr");
        s = replace(KW, s, "$1$2");
        s = s.replaceAll("[^a-z0-9.\\s/-]", " ");
        return s.replaceAll("\\s+", " ").trim();
    }

    private static String replace(Pattern p, String s, String repl) {
        Matcher m = p.matcher(s);
        return m.replaceAll(repl);
    }
}
