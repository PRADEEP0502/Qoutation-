package com.jpm.quotation;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.integration.AiDtos.ExtractedQuotation;
import com.jpm.quotation.integration.AiDtos.FieldValue;
import com.jpm.quotation.service.QueryInterpreter;
import com.jpm.quotation.service.QuotationDraftBuilder;
import com.jpm.quotation.service.TextNormalizer;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class UnitTests {
    private static final JsonNodeFactory J = JsonNodeFactory.instance;

    static FieldValue txt(String v, String conf, String evidence) { return new FieldValue(v == null ? J.nullNode() : J.textNode(v), conf, "extracted", evidence); }
    static FieldValue num(double v, String conf) { return new FieldValue(J.numberNode(v), conf, "extracted", "as written"); }

    @Test
    void equivalentCapacityExpressionsNormaliseToOneToken() {
        for (String s : List.of("5T Machine", "5 Ton Machine", "Five Tonne Machine", "5-ton machine", "5T Capacity Machine")) {
            assertThat(TextNormalizer.normalize(s)).as(s).contains("5ton");
        }
        assertThat(TextNormalizer.normalize("7.5 HP motor")).contains("7.5hp");
        assertThat(TextNormalizer.normalize("500 L tank")).contains("500ltr");
    }

    @Test
    void interpretsYearPriceAndSortIntent() {
        var a = QueryInterpreter.interpret("Find ABC supplier quotations from 2025");
        assertThat(a.year()).isEqualTo(2025);
        assertThat(a.tokens()).containsExactly("abc");

        var b = QueryInterpreter.interpret("Show the lowest price for chemical mixer");
        assertThat(b.sort()).isEqualTo("price_asc");
        assertThat(b.tokens()).containsExactly("chemical", "mixer");

        var c = QueryInterpreter.interpret("pump under 5 lakh");
        assertThat(c.maxPrice()).isEqualByComparingTo("500000");
        assertThat(c.tokens()).containsExactly("pump");
    }

    @Test
    void draftIsNeverAutoVerifiedAndUnreadableValuesStayNull() {
        Map<String, FieldValue> f = new HashMap<>();
        f.put("supplier_name", txt("ABC Engineering", "high", "header"));
        f.put("quotation_date", txt("12/03/2025", "high", "top right"));        // wrong format -> rejected, not guessed
        f.put("basic_amount", num(250000, "high"));
        f.put("grand_total", num(295000, "high"));
        f.put("gst_amount", num(45000, "high"));
        Map<String, FieldValue> item = new HashMap<>();
        item.put("item_name", txt("5T Press", "high", "line 1"));
        var x = new ExtractedQuotation(f, List.of(item), "summary", false, false);

        Quotation q = new Quotation();
        new QuotationDraftBuilder().fill(q, x);

        assertThat(q.getQuotationDate()).isNull();
        assertThat(q.getStatus()).isEqualTo("NEEDS_REVIEW");
        assertThat(q.getStatus()).isNotEqualTo("VERIFIED");
        assertThat((List<?>) q.getFieldMeta().get("_issues")).anyMatch(i -> i.toString().contains("quotation_date"));
    }

    @Test
    void flagsTotalThatDoesNotMatchBasicPlusGst() {
        Map<String, FieldValue> f = new HashMap<>();
        f.put("basic_amount", num(100000, "high"));
        f.put("gst_amount", num(18000, "high"));
        f.put("grand_total", num(100000, "high"));    // GST-exclusive figure taken as the total
        Quotation q = new Quotation();
        new QuotationDraftBuilder().fill(q, new ExtractedQuotation(f, List.of(Map.of("item_name", txt("Pump", "high", "x"))), null, false, false));
        assertThat((List<?>) q.getFieldMeta().get("_issues")).anyMatch(i -> i.toString().startsWith("grand_total"));
        assertThat(q.getGrandTotal()).isEqualByComparingTo(new BigDecimal("100000")); // never silently "fixed"
    }

    @Test
    void lowConfidenceFieldNeedsReviewAndNegativeAmountIsRejected() {
        Map<String, FieldValue> f = new HashMap<>();
        f.put("supplier_name", txt("Hand written co", "low", "smudged"));
        f.put("basic_amount", num(-5, "high"));
        Quotation q = new Quotation();
        new QuotationDraftBuilder().fill(q, new ExtractedQuotation(f, List.of(), null, false, false));
        assertThat(q.getBasicAmount()).isNull();
        @SuppressWarnings("unchecked") Map<String, Object> meta = (Map<String, Object>) q.getFieldMeta().get("supplier_name");
        assertThat(meta.get("flag")).isEqualTo("needs_review");
        assertThat(q.getStatus()).isEqualTo("NEEDS_REVIEW");
    }

    @Test
    void billsAreKeptWithTheirDocumentType() {
        assertThat(QuotationDraftBuilder.docType("TAX INVOICE")).isEqualTo("INVOICE");
        assertThat(QuotationDraftBuilder.docType("Service Invoice")).isEqualTo("INVOICE");
        assertThat(QuotationDraftBuilder.docType("Proforma Invoice")).isEqualTo("PROFORMA");
        assertThat(QuotationDraftBuilder.docType("estimate")).isEqualTo("ESTIMATE");
        assertThat(QuotationDraftBuilder.docType("QUOTATION")).isEqualTo("QUOTATION");
        assertThat(QuotationDraftBuilder.docType(null)).isEqualTo("QUOTATION");
        assertThat(QuotationDraftBuilder.docType("something odd")).isEqualTo("QUOTATION");

        Map<String, FieldValue> f = new HashMap<>();
        f.put("document_type", txt("TAX INVOICE", "high", "TAX INVOICE"));
        f.put("quotation_number", txt("INVA-55649/24-25", "high", "INVA-55649/24-25"));
        Quotation q = new Quotation();
        new QuotationDraftBuilder().fill(q, new ExtractedQuotation(f, List.of(Map.of("item_name", txt("MCCB", "high", "MCCB"))), null, false, false));
        assertThat(q.getDocType()).isEqualTo("INVOICE");
        assertThat(q.getQuotationNo()).isEqualTo("INVA-55649/24-25");
    }
}
