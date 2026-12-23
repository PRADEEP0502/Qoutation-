package com.jpm.quotation.integration;

import com.jpm.quotation.integration.AiDtos.InspectResult;
import com.jpm.quotation.integration.AiDtos.PageAnalysis;

/** Abstraction over the Python AI service so processing logic can be tested without it. */
public interface AiGateway {
    InspectResult inspect(byte[] file, String filename, String contentType);

    PageAnalysis analyzePage(byte[] file, String filename, String contentType, int pageNumber);

    /**
     * One model turn of the chat assistant. {@code contents} is the Gemini conversation (user text, the model's own
     * earlier parts, tool results); the reply's "parts" are returned as sent so they can go back on the next turn.
     */
    default com.fasterxml.jackson.databind.JsonNode chatTurn(com.fasterxml.jackson.databind.JsonNode contents, String today) {
        throw new UnsupportedOperationException("The chat assistant is not available");
    }
}
