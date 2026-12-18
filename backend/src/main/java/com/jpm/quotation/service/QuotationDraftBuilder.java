package com.jpm.quotation.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.entity.QuotationItem;
import com.jpm.quotation.integration.AiDtos.ExtractedQuotation;
import com.jpm.quotation.integration.AiDtos.FieldValue;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * Validates the AI output and maps it onto a draft Quotation.
 * Rules: never invent values; unreadable or invalid values become null and are flagged;
 * a draft is never VERIFIED automatically — a human must approve it.
 */
@Component
public class QuotationDraftBuilder {
    public static final BigDecimal MAX_AMOUNT = new BigDecimal("1000000000000"); // 1 trillion sanity cap
    static final BigDecimal TOLERANCE = new BigDecimal("1.00");

    /** Builds the scalar fields, items, field_meta and status of a draft. Supplier row is attached by the caller. */
    public void fill(Quotation q, ExtractedQuotation x) {
        Map<String, FieldValue> f = x.fields() == null ? Map.of() : x.fields();
        List<String> issues = new ArrayList<>();
        Map<String, Object> meta = new LinkedHashMap<>();
        for (var e : f.entrySet()) meta.put(e.getKey(), describe(e.getValue()));

        q.setQuotationNo(text(f, "quotation_number"));
        q.setReferenceNo(text(f, "reference_number"));
        q.setDocType(docType(text(f, "document_type")));
        q.setQuotationDate(date(f, "quotation_date", issues));
        q.setValidityDate(date(f, "validity_date", issues));
        q.setBasicAmount(money(f, "basic_amount", issues));
        q.setDiscount(money(f, "discount", issues));
        q.setGstPercent(percent(f, "gst_percent", issues));
        q.setGstAmount(money(f, "gst_amount", issues));
        q.setTransportCharges(money(f, "transportation_charges", issues));
        q.setInstallationCharges(money(f, "installation_charges", issues));
        q.setOtherCharges(money(f, "other_charges", issues));
        q.setGrandTotal(money(f, "grand_total", issues));
        q.setPaymentTerms(text(f, "payment_terms"));
        q.setDeliveryPeriod(text(f, "delivery_period"));
        q.setWarranty(text(f, "warranty"));
        q.setInstallationDetails(text(f, "installation_details"));
        q.setOtherConditions(text(f, "other_conditions"));
        q.setAiSummary(x.summary() == null || x.summary().isBlank() ? null : x.summary().trim());

        q.getItems().clear();
        int line = 1;
        if (x.items() != null) {
            for (Map<String, FieldValue> it : x.items()) {
                final int idx = line - 1;
                QuotationItem item = new QuotationItem();
                item.setQuotation(q);
                item.setLineNo(line++);
                item.setItemName(text(it, "item_name"));
                item.setModelNumber(text(it, "model_number"));
                item.setBrand(text(it, "brand"));
                item.setCapacity(text(it, "capacity"));
                item.setSpecifications(text(it, "specifications"));
                item.setDescription(text(it, "description"));
                item.setQuantity(decimal(it, "quantity", issues, false));
                item.setUnit(text(it, "unit"));
                item.setUnitRate(money(it, "unit_rate", issues));
                item.setAmount(money(it, "amount", issues));
                q.getItems().add(item);
                it.forEach((k, v) -> meta.put("items[" + idx + "]." + k, describe(v)));
            }
        }

        consistency(q, issues);
        meta.put("_issues", issues);
        q.setFieldMeta(meta);

        boolean flagged = !issues.isEmpty() || meta.values().stream().anyMatch(v -> v instanceof Map<?, ?> m
                && ("needs_review".equals(m.get("flag")) || "unreadable".equals(m.get("flag"))));
        boolean missingCore = q.getBasicAmount() == null && q.getGrandTotal() == null || q.getItems().isEmpty();
        q.setStatus(flagged || missingCore ? "NEEDS_REVIEW" : "DRAFT");
    }

    /** Basic amount / GST / total sanity check. Flags a mismatch; never "fixes" numbers. */
    static void consistency(Quotation q, List<String> issues) {
        if (q.getBasicAmount() == null || q.getGrandTotal() == null) return;
        BigDecimal expected = q.getBasicAmount()
                .subtract(nz(q.getDiscount())).add(nz(q.getGstAmount())).add(nz(q.getTransportCharges()))
                .add(nz(q.getInstallationCharges())).add(nz(q.getOtherCharges()));
        if (q.getGstAmount() == null && q.getGstPercent() != null) {
            expected = expected.add(q.getBasicAmount().subtract(nz(q.getDiscount())).multiply(q.getGstPercent()).movePointLeft(2));
        }
        BigDecimal diff = expected.subtract(q.getGrandTotal()).abs();
        if (diff.compareTo(TOLERANCE.max(q.getGrandTotal().abs().movePointLeft(3))) > 0) {
            issues.add("grand_total: does not match basic amount, GST and charges (expected about " + expected.setScale(2, java.math.RoundingMode.HALF_UP) + "). Verify against the original.");
        }
    }

    private static BigDecimal nz(BigDecimal v) { return v == null ? BigDecimal.ZERO : v; }

    static Map<String, Object> describe(FieldValue v) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (v == null) { m.put("flag", "missing"); return m; }
        boolean hasValue = v.value() != null && !v.value().isNull() && !(v.value().isTextual() && v.value().asText().isBlank());
        m.put("confidence", v.confidence());
        m.put("evidence", v.evidence());
        String flag;
        if ("unreadable".equalsIgnoreCase(v.status())) flag = "unreadable";
        else if (!hasValue) flag = "missing";
        else if (!"high".equalsIgnoreCase(v.confidence()) || v.evidence() == null || v.evidence().isBlank()
                || "needs_review".equalsIgnoreCase(v.status())) flag = "needs_review";
        else flag = "extracted";
        m.put("flag", flag);
        return m;
    }

    // ---------- typed readers: null when absent or invalid ----------
    private static JsonNode node(Map<String, FieldValue> f, String key) {
        FieldValue v = f == null ? null : f.get(key);
        return v == null || v.value() == null || v.value().isNull() ? null : v.value();
    }

    static String text(Map<String, FieldValue> f, String key) {
        JsonNode n = node(f, key);
        if (n == null) return null;
        String s = n.asText().trim();
        return s.isEmpty() ? null : s;
    }

    /** Maps what the AI or a person wrote ("Tax Invoice", "proforma", "bill") to a stored type; unknown or absent means QUOTATION. */
    public static String docType(String raw) {
        if (raw == null) return "QUOTATION";
        String s = raw.toLowerCase(java.util.Locale.ROOT);
        if (s.contains("proforma") || s.contains("pro forma") || s.contains("pro-forma")) return "PROFORMA";
        if (s.contains("invoice") || s.contains("bill") || s.contains("receipt") || s.contains("cash memo")) return "INVOICE";
        if (s.contains("estimate")) return "ESTIMATE";
        if (s.contains("quot") || s.contains("offer")) return "QUOTATION";
        if (s.equals("other")) return "OTHER";
        return "QUOTATION";
    }

    static LocalDate date(Map<String, FieldValue> f, String key, List<String> issues) {
        String s = text(f, key);
        if (s == null) return null;
        try {
            LocalDate d = LocalDate.parse(s);
            if (d.getYear() < 1980 || d.isAfter(LocalDate.now().plusYears(1))) {
                issues.add(key + ": implausible date " + s);
                return null;
            }
            return d;
        } catch (DateTimeParseException e) {
            issues.add(key + ": unreadable date \"" + s + "\" (expected YYYY-MM-DD)");
            return null;
        }
    }

    static BigDecimal decimal(Map<String, FieldValue> f, String key, List<String> issues, boolean money) {
        JsonNode n = node(f, key);
        if (n == null) return null;
        try {
            BigDecimal v = n.isNumber() ? n.decimalValue() : new BigDecimal(n.asText().replace(",", "").replace("₹", "").trim());
            if (v.signum() < 0 || v.compareTo(MAX_AMOUNT) > 0) {
                issues.add(key + ": value out of range (" + v + ")");
                return null;
            }
            return v;
        } catch (NumberFormatException e) {
            issues.add(key + ": not a number (\"" + n.asText() + "\")");
            return null;
        }
    }

    static BigDecimal money(Map<String, FieldValue> f, String key, List<String> issues) { return decimal(f, key, issues, true); }

    static BigDecimal percent(Map<String, FieldValue> f, String key, List<String> issues) {
        BigDecimal v = decimal(f, key, issues, false);
        if (v != null && v.compareTo(new BigDecimal("100")) > 0) {
            issues.add(key + ": percentage over 100 (" + v + ")");
            return null;
        }
        return v;
    }
}
