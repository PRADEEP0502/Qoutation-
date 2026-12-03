package com.jpm.quotation.integration;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;

import java.util.List;
import java.util.Map;

/** Wire contract with the Python AI service (snake_case JSON). Mirrors ai-service/app/schemas. */
public final class AiDtos {
    private AiDtos() {}

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class) @JsonIgnoreProperties(ignoreUnknown = true)
    public record InspectResult(String kind, int pageCount) {}

    /** One extracted field: value is null when it could not be read. */
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class) @JsonIgnoreProperties(ignoreUnknown = true)
    public record FieldValue(JsonNode value, String confidence, String status, String evidence) {}

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class) @JsonIgnoreProperties(ignoreUnknown = true)
    public record ExtractedQuotation(Map<String, FieldValue> fields, List<Map<String, FieldValue>> items, String summary,
                                     boolean continuedFromPrevious, boolean spansToNextPage) {}

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class) @JsonIgnoreProperties(ignoreUnknown = true)
    public record PageAnalysis(int pageNumber, boolean blank, int rotationApplied, String imageBase64, String imageFormat, String ocrText,
                               String ocrEngine, String model, List<String> warnings, List<ExtractedQuotation> quotations) {}
}
