package com.jpm.quotation.integration;

import com.jpm.quotation.integration.AiDtos.InspectResult;
import com.jpm.quotation.integration.AiDtos.PageAnalysis;

/** Abstraction over the Python AI service so processing logic can be tested without it. */
public interface AiGateway {
    InspectResult inspect(byte[] file, String filename, String contentType);

    PageAnalysis analyzePage(byte[] file, String filename, String contentType, int pageNumber);
}
