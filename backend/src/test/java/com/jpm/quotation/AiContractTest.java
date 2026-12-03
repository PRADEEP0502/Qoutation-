package com.jpm.quotation;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.integration.AiDtos.PageAnalysis;
import com.jpm.quotation.service.QuotationDraftBuilder;
import org.junit.jupiter.api.Test;

import java.io.InputStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Contract test: page-analysis.json was produced by the real Python models (ai-service PageAnalysis.model_dump_json),
 * and must be readable by the Spring Boot DTOs and the draft builder.
 */
class AiContractTest {
    @Test
    void javaReadsWhatPythonWrites() throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/contract/page-analysis.json")) {
            PageAnalysis a = new ObjectMapper().readValue(in, PageAnalysis.class);
            assertThat(a.pageNumber()).isEqualTo(1);
            assertThat(a.quotations()).hasSize(2);

            Quotation q = new Quotation();
            new QuotationDraftBuilder().fill(q, a.quotations().get(0));
            assertThat(q.getGrandTotal()).isEqualByComparingTo("295000");
            assertThat(q.getQuotationDate()).isNull();                         // null from Python stays null
            assertThat(q.getItems().get(0).getCapacity()).isEqualTo("5 Ton");

            Quotation weak = new Quotation();
            new QuotationDraftBuilder().fill(weak, a.quotations().get(1));
            assertThat(weak.getStatus()).isEqualTo("NEEDS_REVIEW");             // low-confidence handwriting is never auto-accepted
        }
    }
}
