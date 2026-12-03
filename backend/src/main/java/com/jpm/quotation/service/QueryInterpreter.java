package com.jpm.quotation.service;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Rule-based understanding of simple natural-language searches, e.g.
 * "show the lowest price for chemical mixer", "ABC supplier quotations from 2025", "pump under 50k".
 * Deterministic; it extracts year, price limits and sort intent and leaves the remaining words as the text query.
 */
public final class QueryInterpreter {
    private QueryInterpreter() {}

    public record Interpreted(String text, Integer year, BigDecimal minPrice, BigDecimal maxPrice, String sort, List<String> tokens) {}

    private static final Set<String> STOP = Set.of("show", "all", "find", "me", "the", "quotations", "quotation", "quote", "quotes",
            "for", "from", "of", "price", "prices", "rate", "rates", "lowest", "highest", "cheapest", "previous", "this", "that", "supplier",
            "suppliers", "with", "and", "in", "by", "list", "get", "to", "a", "an", "any", "give", "please", "material", "capacity");
    private static final String AMT = "(\\d+(?:\\.\\d+)?)\\s*(lakhs?|lacs?|lac|l|crores?|cr|k)?";
    private static final Pattern MAX = Pattern.compile("\\b(?:under|below|less than|upto|up to|within)\\s*(?:rs\\.?|inr)?\\s*" + AMT);
    private static final Pattern MIN = Pattern.compile("\\b(?:above|over|more than|greater than|at least)\\s*(?:rs\\.?|inr)?\\s*" + AMT);
    private static final Pattern YEAR = Pattern.compile("\\b(20\\d{2})\\b");

    public static Interpreted interpret(String raw) {
        String s = raw == null ? "" : raw.toLowerCase();
        Integer year = null;
        BigDecimal min = null, max = null;
        String sort = null;

        Matcher m = MAX.matcher(s);
        if (m.find()) { max = amount(m.group(1), m.group(2)); s = s.replace(m.group(), " "); }
        m = MIN.matcher(s);
        if (m.find()) { min = amount(m.group(1), m.group(2)); s = s.replace(m.group(), " "); }
        m = YEAR.matcher(s);
        if (m.find()) { year = Integer.parseInt(m.group(1)); s = s.replace(m.group(), " "); }
        if (s.matches(".*\\b(lowest|cheapest|minimum)\\b.*")) sort = "price_asc";
        else if (s.matches(".*\\b(highest|costliest|maximum)\\b.*")) sort = "price_desc";

        String normalized = TextNormalizer.normalize(s);
        List<String> tokens = Arrays.stream(normalized.split(" ")).filter(t -> t.length() > 0 && !STOP.contains(t)).collect(Collectors.toList());
        return new Interpreted(String.join(" ", tokens), year, min, max, sort, tokens);
    }

    private static BigDecimal amount(String num, String unit) {
        BigDecimal n = new BigDecimal(num);
        String u = unit == null ? "" : unit;
        if (u.startsWith("cr")) return n.multiply(BigDecimal.valueOf(10_000_000));
        if (u.equals("k")) return n.multiply(BigDecimal.valueOf(1_000));
        if (!u.isEmpty()) return n.multiply(BigDecimal.valueOf(100_000));
        return n;
    }
}
