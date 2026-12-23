package com.jpm.quotation;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.jpm.quotation.integration.AiDtos.*;
import com.jpm.quotation.integration.AiGateway;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * TEST DOUBLE standing in for the Python service so the Spring Boot workflow can be tested in isolation.
 * Its canned responses are test fixtures, not production data. The real service is tested separately in ai-service/tests.
 */
public class FakeAiGateway implements AiGateway {
    static final JsonNodeFactory J = JsonNodeFactory.instance;
    public final Set<Integer> failPages = ConcurrentHashMap.newKeySet();
    // 1x1 transparent PNG
    static final String PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

    static FieldValue t(String v, String conf) { return new FieldValue(J.textNode(v), conf, "extracted", conf.equals("high") ? "printed text" : "handwriting"); }
    static FieldValue n(double v, String conf) { return new FieldValue(J.numberNode(v), conf, "extracted", "line total"); }
    static FieldValue none() { return new FieldValue(J.nullNode(), "low", "unreadable", null); }

    @Override public InspectResult inspect(byte[] file, String filename, String contentType) { return new InspectResult("PDF", 3); }

    /** Scripted chat replies (each a "parts" array) and the conversations the assistant sent, for the chat test. */
    public final java.util.Deque<com.fasterxml.jackson.databind.JsonNode> chatScript = new java.util.ArrayDeque<>();
    public final List<com.fasterxml.jackson.databind.JsonNode> chatSeen = new java.util.ArrayList<>();

    @Override
    public com.fasterxml.jackson.databind.JsonNode chatTurn(com.fasterxml.jackson.databind.JsonNode contents, String today) {
        chatSeen.add(contents.deepCopy());
        if (chatScript.isEmpty()) throw new IllegalStateException("no scripted chat reply");
        var out = J.objectNode();
        out.set("parts", chatScript.pop());
        return out;
    }

    @Override
    public PageAnalysis analyzePage(byte[] file, String filename, String contentType, int pageNumber) {
        if (failPages.contains(pageNumber)) throw new IllegalStateException("simulated AI failure on page " + pageNumber);
        if (pageNumber == 2) return new PageAnalysis(2, true, 0, PNG, "png", "", "none", "test", List.of("blank page"), List.of());
        if (pageNumber == 3) return new PageAnalysis(3, false, 0, PNG, "png", "", "none", "test", List.of(), List.of(
                new ExtractedQuotation(Map.of("supplier_name", t("Kovai Machine Works", "high"), "quotation_number", t("KMW/25/7", "high"),
                        "quotation_date", t("2025-09-02", "high"), "basic_amount", n(240000, "high"), "gst_percent", n(18, "high"),
                        "gst_amount", n(43200, "high"), "grand_total", n(283200, "high")),
                        List.of(mapOf("item_name", t("5 Ton Hydraulic Press", "high"), "capacity", t("5 Ton", "high"), "quantity", n(1, "high"), "unit_rate", n(240000, "high"))),
                        "5 ton press", false, false)));
        Map<String, FieldValue> a = new HashMap<>(Map.of("supplier_name", t("ABC Engineering", "high"), "quotation_number", t("ABC/25/101", "high"),
                "quotation_date", t("2025-03-12", "high"), "basic_amount", n(250000, "high"), "gst_percent", n(18, "high"),
                "gst_amount", n(45000, "high"), "grand_total", n(295000, "high")));
        Map<String, FieldValue> b = new HashMap<>(Map.of("supplier_name", t("XYZ Traders", "low"), "quotation_date", none(), "grand_total", n(475000, "low")));
        return new PageAnalysis(1, false, 0, PNG, "png", "ocr text", "tesseract", "test", List.of(), List.of(
                new ExtractedQuotation(a, List.of(mapOf("item_name", t("5T Hydraulic Press Machine", "high"), "capacity", t("5 Ton", "high"),
                        "quantity", n(1, "high"), "unit_rate", n(250000, "high"))), "ABC quote for a 5 ton press", false, false),
                new ExtractedQuotation(b, List.of(mapOf("item_name", t("Chemical Mixer", "low"), "quantity", n(1, "low"))), null, false, false)));
    }

    private static Map<String, FieldValue> mapOf(Object... kv) {
        Map<String, FieldValue> m = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], (FieldValue) kv[i + 1]);
        return m;
    }
}
