package com.jpm.quotation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** End-to-end tests against a real PostgreSQL (Flyway migrations, FTS, pg_trgm) with the AI service replaced by a test double. */
@SpringBootTest(properties = {
        "app.jwt.secret=test-secret-test-secret-test-secret-123456",
        "app.bootstrap.admin-username=admin", "app.bootstrap.admin-password=Admin-Password-1",
        "app.ai.internal-token=test-token"})
@AutoConfigureMockMvc
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ApiIntegrationTest {
    static EmbeddedPostgres pg;
    static Path storageDir;

    @TestConfiguration
    static class Config {
        @Bean @Primary FakeAiGateway fakeAi() { return new FakeAiGateway(); }
    }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) throws IOException {
        pg = EmbeddedPostgres.start();
        storageDir = Files.createTempDirectory("jpm-storage");
        r.add("DB_URL", () -> pg.getJdbcUrl("postgres", "postgres"));
        r.add("spring.datasource.url", () -> pg.getJdbcUrl("postgres", "postgres"));
        r.add("spring.datasource.username", () -> "postgres");
        r.add("spring.datasource.password", () -> "postgres");
        r.add("app.storage.local-dir", () -> storageDir.toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper om;
    @Autowired JdbcTemplate jdbc;
    @Autowired FakeAiGateway fakeAi;

    static String adminToken, userToken;
    static long categoryId, bookId, documentId;

    // ---------------- helpers ----------------
    JsonNode json(MvcResult r) throws Exception { return om.readTree(r.getResponse().getContentAsString()); }

    MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder b, String token) { return b.header("Authorization", "Bearer " + token); }

    String login(String user, String pass) throws Exception {
        var r = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + user + "\",\"password\":\"" + pass + "\"}")).andReturn();
        return r.getResponse().getStatus() == 200 ? json(r).get("token").asText() : null;
    }

    static final byte[] PDF = "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF".getBytes();

    void awaitJob(long docId, String... acceptable) throws Exception {
        for (int i = 0; i < 100; i++) {
            var r = mvc.perform(auth(get("/api/processing/documents/" + docId), adminToken)).andReturn();
            if (r.getResponse().getStatus() == 200) {
                String s = json(r).get("job").get("status").asText();
                for (String a : acceptable) if (a.equals(s)) return;
            }
            Thread.sleep(150);
        }
        Assertions.fail("job did not reach " + String.join("/", acceptable));
    }

    // ---------------- tests ----------------
    @Test @Order(1)
    void authentication() throws Exception {
        mvc.perform(get("/api/categories")).andExpect(status().isUnauthorized());
        assertThat(login("admin", "wrong-password")).isNull();
        adminToken = login("admin", "Admin-Password-1");
        assertThat(adminToken).isNotBlank();
        mvc.perform(auth(get("/api/auth/me"), adminToken)).andExpect(status().isOk());
        mvc.perform(get("/actuator/health")).andExpect(status().isOk());

        // create a plain USER directly (no registration endpoint by design)
        jdbc.update("insert into users(username,password_hash,full_name) values ('clerk', ?, 'Clerk')",
                new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder().encode("Clerk-Password-1"));
        jdbc.update("insert into user_roles select u.id, r.id from users u, roles r where u.username='clerk' and r.name='USER'");
        userToken = login("clerk", "Clerk-Password-1");
        assertThat(userToken).isNotBlank();
    }

    @Test @Order(2)
    void categoriesAndBooksWithUniquenessAndRoles() throws Exception {
        String body = "{\"name\":\"Machine\",\"description\":\"Machinery\"}";
        mvc.perform(auth(post("/api/categories"), userToken).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        var r = mvc.perform(auth(post("/api/categories"), adminToken).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isCreated()).andReturn();
        categoryId = json(r).get("id").asLong();
        mvc.perform(auth(post("/api/categories"), adminToken).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"machine\"}")).andExpect(status().isConflict());

        String book = "{\"categoryId\":" + categoryId + ",\"bookNumber\":\"MCH-01\",\"name\":\"Machine Book 01\",\"totalPages\":120}";
        var b = mvc.perform(auth(post("/api/books"), adminToken).contentType(MediaType.APPLICATION_JSON).content(book)).andExpect(status().isCreated()).andReturn();
        bookId = json(b).get("id").asLong();
        mvc.perform(auth(post("/api/books"), adminToken).contentType(MediaType.APPLICATION_JSON).content(book.replace("Machine Book 01", "Other"))).andExpect(status().isConflict());   // same number
        mvc.perform(auth(post("/api/books"), adminToken).contentType(MediaType.APPLICATION_JSON).content(book.replace("MCH-01", "MCH-02"))).andExpect(status().isConflict()); // same name
        mvc.perform(auth(post("/api/categories"), adminToken).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"\"}")).andExpect(status().isBadRequest());

        var list = json(mvc.perform(auth(get("/api/categories"), adminToken)).andReturn());
        assertThat(list.get(0).get("bookCount").asInt()).isEqualTo(1);
    }

    @Test @Order(3)
    void uploadValidationAndDuplicatePrevention() throws Exception {
        var evil = new MockMultipartFile("file", "x.pdf", "application/pdf", "MZ-not-a-pdf".getBytes());
        mvc.perform(auth(multipart("/api/uploads").file(evil).param("bookId", "" + bookId), adminToken)).andExpect(status().isBadRequest());

        fakeAi.failPages.add(3);                     // page 3 fails on the first run
        var pdf = new MockMultipartFile("file", "../../notebook.pdf", "application/pdf", PDF);
        var r = mvc.perform(auth(multipart("/api/uploads").file(pdf).param("bookId", "" + bookId), adminToken)).andExpect(status().isAccepted()).andReturn();
        documentId = json(r).get("documentId").asLong();
        mvc.perform(auth(multipart("/api/uploads").file(pdf).param("bookId", "" + bookId), adminToken)).andExpect(status().isConflict());
        assertThat(jdbc.queryForObject("select original_filename from uploaded_documents where id=?", String.class, documentId)).doesNotContain("/").doesNotContain("..");
    }

    @Test @Order(4)
    void pdfPagesAreProcessedSeparatelyWithMultipleQuotationsPerPage() throws Exception {
        awaitJob(documentId, "PARTIAL");

        var pages = json(mvc.perform(auth(get("/api/documents/" + documentId + "/pages"), adminToken)).andReturn());
        assertThat(pages).hasSize(3);
        assertThat(pages.get(0).get("status").asText()).isEqualTo("EXTRACTED");
        assertThat(pages.get(1).get("status").asText()).isEqualTo("BLANK");
        assertThat(pages.get(2).get("status").asText()).isEqualTo("FAILED");
        assertThat(pages.get(2).get("error").asText()).contains("simulated");

        // two quotations from page 1, both unverified drafts
        assertThat(jdbc.queryForObject("select count(*) from quotations q join document_pages p on p.id=q.page_id where p.page_number=1", Integer.class)).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from quotations where status='VERIFIED'", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("select status from quotations where quotation_no is null", String.class)).isEqualTo("NEEDS_REVIEW");
        // original + processed page image preserved
        mvc.perform(auth(get("/api/documents/" + documentId + "/file"), adminToken)).andExpect(status().isOk());
        long page1 = pages.get(0).get("id").asLong();
        mvc.perform(auth(get("/api/documents/pages/" + page1 + "/image"), adminToken)).andExpect(status().isOk());
        mvc.perform(get("/api/documents/" + documentId + "/file")).andExpect(status().isUnauthorized());

        // retry the failed page
        fakeAi.failPages.clear();
        long page3 = pages.get(2).get("id").asLong();
        mvc.perform(auth(post("/api/processing/pages/" + page3 + "/retry"), adminToken)).andExpect(status().isAccepted());
        awaitJob(documentId, "COMPLETED");
        assertThat(jdbc.queryForObject("select count(*) from quotations", Integer.class)).isEqualTo(3);
    }

    @Test @Order(5)
    void reviewApprovalWorkflow() throws Exception {
        var drafts = json(mvc.perform(auth(get("/api/quotations?size=50"), adminToken)).andReturn()).get("content");
        long weak = 0, strong = 0, third = 0;
        for (JsonNode q : drafts) {
            String sup = q.get("supplierName").asText();
            if (sup.equals("XYZ Traders")) weak = q.get("id").asLong();
            if (sup.equals("ABC Engineering")) strong = q.get("id").asLong();
            if (sup.equals("Kovai Machine Works")) third = q.get("id").asLong();
        }
        // approve all three; the weak one needs its date corrected first and shows its uncertain fields
        var weakJson = json(mvc.perform(auth(get("/api/quotations/" + weak), adminToken)).andReturn());
        assertThat(weakJson.get("status").asText()).isEqualTo("NEEDS_REVIEW");
        assertThat(weakJson.get("quotationDate").isNull()).isTrue();      // unreadable date stays empty, never invented
        assertThat(weakJson.get("fieldMeta").get("supplier_name").get("flag").asText()).isEqualTo("needs_review");

        String edit = "{\"version\":" + weakJson.get("version").asLong() + ",\"supplierName\":\"XYZ Traders\",\"quotationDate\":\"2024-11-05\","
                + "\"grandTotal\":475000,\"basicAmount\":402542.37,\"items\":[{\"itemName\":\"Chemical Mixer 500 L\",\"capacity\":\"500 L\",\"unitRate\":402542.37,\"quantity\":1}]}";
        mvc.perform(auth(put("/api/quotations/" + weak), adminToken).contentType(MediaType.APPLICATION_JSON).content(edit)).andExpect(status().isOk());
        // stale version is rejected
        mvc.perform(auth(put("/api/quotations/" + weak), adminToken).contentType(MediaType.APPLICATION_JSON).content(edit)).andExpect(status().isConflict());

        for (long id : new long[]{weak, strong, third})
            mvc.perform(auth(post("/api/quotations/" + id + "/approve"), adminToken)).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select count(*) from verification_logs where action='APPROVED'", Integer.class)).isEqualTo(3);
        assertThat(jdbc.queryForObject("select count(*) from quotation_history where change_type='EDIT'", Integer.class)).isEqualTo(1);
    }

    @Test @Order(6)
    void searchUnderstandsEquivalentExpressionsAndNaturalLanguage() throws Exception {
        for (String q : new String[]{"5T Machine", "5 Ton Machine", "Five Tonne Machine", "5T Capacity Machine", "hydraulic press"}) {
            var res = json(mvc.perform(auth(get("/api/search").param("q", q), adminToken)).andReturn());
            assertThat(res.get("total").asInt()).as(q).isEqualTo(2);        // ABC and Kovai 5-ton presses; not the chemical mixer
        }
        var nl = json(mvc.perform(auth(get("/api/search").param("q", "Find ABC supplier quotations from 2025"), adminToken)).andReturn());
        assertThat(nl.get("total").asInt()).isEqualTo(1);
        assertThat(nl.get("results").get(0).get("supplier").asText()).isEqualTo("ABC Engineering");
        assertThat(nl.get("results").get(0).get("matchReason").asText()).contains("supplier");
        assertThat(nl.get("results").get(0).get("pageNumber").asInt()).isEqualTo(1);

        var cheap = json(mvc.perform(auth(get("/api/search").param("q", "lowest price for hydraulic press"), adminToken)).andReturn());
        assertThat(cheap.get("results").get(0).get("supplier").asText()).isEqualTo("Kovai Machine Works");

        var typo = json(mvc.perform(auth(get("/api/search").param("q", "hydralic press"), adminToken)).andReturn());   // approximate match
        assertThat(typo.get("total").asInt()).isGreaterThanOrEqualTo(1);

        var filtered = json(mvc.perform(auth(get("/api/search").param("year", "2024"), adminToken)).andReturn());
        assertThat(filtered.get("total").asInt()).isEqualTo(1);
        var priced = json(mvc.perform(auth(get("/api/search").param("q", "press under 2.5 lakh"), adminToken)).andReturn());
        assertThat(priced.get("total").asInt()).isZero();               // both presses total above 2.5 lakh (with GST)
    }

    @Test @Order(7)
    void unverifiedRecordsAreExcludedUnlessRequested() throws Exception {
        long id = jdbc.queryForObject("select id from quotations where quotation_no='KMW/25/7'", Long.class);
        mvc.perform(auth(post("/api/quotations/" + id + "/reject"), adminToken)).andExpect(status().isOk());
        var res = json(mvc.perform(auth(get("/api/search").param("q", "press"), adminToken)).andReturn());
        assertThat(res.get("total").asInt()).isEqualTo(1);
    }

    @Test @Order(8)
    void rateHistoryComparisonDashboardAndReports() throws Exception {
        var h = json(mvc.perform(auth(get("/api/rate-history").param("item", "5 ton hydraulic press"), adminToken)).andReturn());
        assertThat(h.get("points")).hasSize(1);
        assertThat(h.get("stats").get("lowest").decimalValue()).isEqualByComparingTo("250000");
        // quantity and amount come with each point so the item comparison can show them (ranking stays on the unit rate)
        assertThat(h.get("points").get(0).has("quantity")).isTrue();
        assertThat(h.get("points").get(0).has("amount")).isTrue();

        // add a second verified 5T quotation with a different capacity to prove the specification warning
        jdbc.update("update quotations set status='VERIFIED', active=true where quotation_no='KMW/25/7'");
        var h2 = json(mvc.perform(auth(get("/api/rate-history").param("item", "hydraulic press"), adminToken)).andReturn());
        assertThat(h2.get("points")).hasSize(2);
        assertThat(h2.get("stats").get("lowest").decimalValue()).isEqualByComparingTo("240000");
        assertThat(h2.get("stats").get("highest").decimalValue()).isEqualByComparingTo("250000");
        assertThat(h2.get("stats").get("percentChange").decimalValue()).isNotNull();

        var ids = jdbc.queryForList("select id from quotations where status='VERIFIED' order by id limit 2", Long.class);
        var cmp = json(mvc.perform(auth(get("/api/comparison").param("ids", ids.get(0) + "," + ids.get(1)), adminToken)).andReturn());
        assertThat(cmp.get("quotations")).hasSize(2);
        mvc.perform(auth(get("/api/comparison").param("ids", "" + ids.get(0)), adminToken)).andExpect(status().isBadRequest());
        mvc.perform(auth(get("/api/comparison/export").param("ids", ids.get(0) + "," + ids.get(1)), adminToken)).andExpect(status().isOk());

        var dash = json(mvc.perform(auth(get("/api/dashboard"), adminToken)).andReturn());
        assertThat(dash.get("totalBooks").asInt()).isEqualTo(1);
        assertThat(dash.get("totalQuotations").asInt()).isEqualTo(3);
        assertThat(dash.get("ai").get("documentsUploaded").asInt()).isEqualTo(1);
        assertThat(dash.get("ai").get("failedPages").asInt()).isZero();

        var rep = mvc.perform(auth(get("/api/reports/supplier-wise").param("format", "csv"), adminToken)).andExpect(status().isOk()).andReturn();
        assertThat(rep.getResponse().getContentAsString()).contains("ABC Engineering");
        mvc.perform(auth(get("/api/reports/no-such-report"), adminToken)).andExpect(status().isNotFound());
    }

    /** A frontend on another origin (Vercel) must pass the browser's preflight; unknown origins must not. */
    @Test @Order(9)
    void corsAllowsTheConfiguredFrontendOnly() throws Exception {
        var hdr = org.springframework.test.web.servlet.result.MockMvcResultMatchers.header();
        mvc.perform(options("/api/auth/login").header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "POST").header("Access-Control-Request-Headers", "content-type"))
                .andExpect(status().isOk()).andExpect(hdr.string("Access-Control-Allow-Origin", "http://localhost:5173"));
        mvc.perform(options("/api/dashboard").header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET").header("Access-Control-Request-Headers", "authorization"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/auth/login").header("Origin", "http://localhost:5173").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"Admin-Password-1\"}"))
                .andExpect(status().isOk()).andExpect(hdr.string("Access-Control-Allow-Origin", "http://localhost:5173"));
        mvc.perform(options("/api/auth/login").header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isForbidden());
    }

    /** Two records of one quotation (e.g. its pages uploaded separately) become one; the other is kept as rejected. */
    @Test @Order(10)
    void mergeJoinsTwoQuotationsAndKeepsTheOtherAsRejected() throws Exception {
        var all = json(mvc.perform(auth(get("/api/quotations?size=50"), adminToken)).andReturn()).get("content");
        java.util.List<Long> live = new java.util.ArrayList<>();
        all.forEach(q -> { if (!"REJECTED".equals(q.get("status").asText())) live.add(q.get("id").asLong()); });
        assertThat(live).hasSizeGreaterThanOrEqualTo(2);
        var a = json(mvc.perform(auth(get("/api/quotations/" + live.get(0)), adminToken)).andReturn());
        var b = json(mvc.perform(auth(get("/api/quotations/" + live.get(1)), adminToken)).andReturn());
        String url = "/api/quotations/" + live.get(0) + "/merge";

        mvc.perform(auth(post(url), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"sourceId\":" + live.get(0) + ",\"version\":" + a.get("version").asLong() + "}")).andExpect(status().isBadRequest());
        mvc.perform(auth(post(url), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"sourceId\":" + live.get(1) + ",\"version\":999}")).andExpect(status().isConflict());

        var m = json(mvc.perform(auth(post(url), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"sourceId\":" + live.get(1) + ",\"version\":" + a.get("version").asLong() + "}")).andExpect(status().isOk()).andReturn());
        assertThat(m.get("items").size()).isEqualTo(a.get("items").size() + b.get("items").size());
        assertThat(m.get("status").asText()).isEqualTo("NEEDS_REVIEW"); // a person must approve the merged record
        assertThat(json(mvc.perform(auth(get("/api/quotations/" + live.get(0)), adminToken)).andReturn()).get("version").asLong())
                .isEqualTo(m.get("version").asLong()); // the returned version is the saved one, so the next edit does not conflict
        var merged = m.get("fieldMeta").get("_merged_pages");
        if (a.get("pageId").asLong() == b.get("pageId").asLong()) assertThat(merged.size()).isZero(); // same page: not listed twice
        else assertThat(merged.get(0).get("pageId").asText()).isEqualTo(b.get("pageId").asText());
        assertThat(json(mvc.perform(auth(get("/api/quotations/" + live.get(1)), adminToken)).andReturn()).get("status").asText()).isEqualTo("REJECTED");
        var log = json(mvc.perform(auth(get("/api/quotations/" + live.get(1) + "/verification-log"), adminToken)).andReturn());
        assertThat(log.get(0).get("note").asText()).isEqualTo("Merged into quotation #" + live.get(0) + ".");
        // the merged record can be edited straight away, and edited again with the version that edit returned
        var e1 = json(mvc.perform(auth(put("/api/quotations/" + live.get(0)), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content(om.writeValueAsString(m))).andExpect(status().isOk()).andReturn());
        mvc.perform(auth(put("/api/quotations/" + live.get(0)), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content(om.writeValueAsString(e1))).andExpect(status().isOk());
        // a rejected record cannot be merged again
        mvc.perform(auth(post(url), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"sourceId\":" + live.get(1) + ",\"version\":" + m.get("version").asLong() + "}")).andExpect(status().isBadRequest());
    }

    @Test @Order(11)
    void peopleCanChangeTheirOwnPassword() throws Exception {
        String url = "/api/auth/password";
        mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content("{\"currentPassword\":\"x\",\"newPassword\":\"y\"}")).andExpect(status().isUnauthorized());
        mvc.perform(auth(post(url), userToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"wrong-password\",\"newPassword\":\"Brand-New-Pass-9\"}")).andExpect(status().isBadRequest());
        mvc.perform(auth(post(url), userToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"Clerk-Password-1\",\"newPassword\":\"short\"}")).andExpect(status().isBadRequest());
        mvc.perform(auth(post(url), userToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"Clerk-Password-1\",\"newPassword\":\"my-clerk-secret-1\"}")).andExpect(status().isBadRequest()); // contains the username
        mvc.perform(auth(post(url), userToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"Clerk-Password-1\",\"newPassword\":\"Brand-New-Pass-9\"}")).andExpect(status().isOk());
        assertThat(login("clerk", "Clerk-Password-1")).isNull();
        assertThat(login("clerk", "Brand-New-Pass-9")).isNotNull();
    }

    /** Renaming a category or notebook is allowed, keeps names unique, and search finds the quotations by the new name. */
    @Test @Order(12)
    void categoriesAndBooksCanBeRenamedAndSearchFollows() throws Exception {
        long versionBefore = jdbc.queryForObject("select max(version) from quotations where book_id=" + bookId, Long.class);
        mvc.perform(auth(put("/api/categories/" + categoryId), userToken).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Plant Machinery\"}"))
                .andExpect(status().isForbidden());
        var c = json(mvc.perform(auth(put("/api/categories/" + categoryId), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Plant Machinery\"}")).andExpect(status().isOk()).andReturn());
        assertThat(c.get("name").asText()).isEqualTo("Plant Machinery");
        var b = json(mvc.perform(auth(put("/api/books/" + bookId), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"categoryId\":" + categoryId + ",\"bookNumber\":\"PLM-01\",\"name\":\"Purchase Ledger Zeta\",\"totalPages\":120}"))
                .andExpect(status().isOk()).andReturn());
        assertThat(b.get("name").asText()).isEqualTo("Purchase Ledger Zeta");
        assertThat(b.get("categoryName").asText()).isEqualTo("Plant Machinery");

        assertThat(jdbc.queryForObject("select count(*) from quotations where book_id=" + bookId + " and search_text not like '%zeta%'", Long.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from quotations where book_id=" + bookId + " and search_text like '%machine book%'", Long.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from quotations where book_id=" + bookId + " and search_text not like '%plant machinery%'", Long.class)).isZero();
        assertThat(jdbc.queryForObject("select max(version) from quotations where book_id=" + bookId, Long.class)).isEqualTo(versionBefore); // no false edit conflicts
        var res = json(mvc.perform(auth(get("/api/search").param("q", "zeta"), adminToken)).andReturn());
        assertThat(res.get("total").asInt()).isPositive();

        // another category cannot take the same name
        var other = json(mvc.perform(auth(post("/api/categories"), adminToken).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Spares\"}")).andReturn());
        mvc.perform(auth(put("/api/categories/" + other.get("id").asLong()), adminToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"plant machinery\"}")).andExpect(status().isConflict());
    }

    @Test @Order(13)
    void suppliersListTheirBillsWithTotals() throws Exception {
        long sid = jdbc.queryForObject("select supplier_id from quotations where active and status <> 'REJECTED' and supplier_id is not null "
                + "group by supplier_id order by count(*) desc limit 1", Long.class);
        long bills = jdbc.queryForObject("select count(*) from quotations where active and status <> 'REJECTED' and supplier_id=" + sid, Long.class);
        long rejected = jdbc.queryForObject("select count(*) from quotations where status = 'REJECTED' and supplier_id=" + sid, Long.class);

        var list = json(mvc.perform(auth(get("/api/suppliers/summary"), userToken)).andExpect(status().isOk()).andReturn());
        assertThat(list.isArray()).isTrue();
        com.fasterxml.jackson.databind.JsonNode row = null;
        for (var r : list) if (r.get("id").asLong() == sid) row = r;
        assertThat(row).isNotNull();
        assertThat(row.get("bills").asLong()).isEqualTo(bills); // rejected (merged) copies are not counted

        var one = json(mvc.perform(auth(get("/api/suppliers/" + sid), userToken)).andExpect(status().isOk()).andReturn());
        assertThat(one.get("name").asText()).isEqualTo(row.get("name").asText());
        mvc.perform(auth(get("/api/suppliers/999999"), userToken)).andExpect(status().isNotFound());

        var page = json(mvc.perform(auth(get("/api/quotations").param("supplierId", String.valueOf(sid)).param("size", "500"), userToken))
                .andExpect(status().isOk()).andReturn());
        assertThat(page.get("totalElements").asLong()).isEqualTo(bills + rejected);
        for (var q : page.get("content")) assertThat(q.get("supplierId").asLong()).isEqualTo(sid);
    }

    @Test @Order(14)
    void photosUploadedAsOneQuotationAreJoinedAfterReading() throws Exception {
        java.util.function.IntFunction<MockMultipartFile> photo = i -> new MockMultipartFile("files", "page" + i + ".jpg", "image/jpeg",
                new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, (byte) i, 1, 2, 3});
        // one photo is not a group; a PDF cannot be joined
        mvc.perform(auth(multipart("/api/uploads/group").file(photo.apply(1)).param("bookId", "" + bookId), adminToken)).andExpect(status().isBadRequest());
        mvc.perform(auth(multipart("/api/uploads/group").file(photo.apply(1)).file(new MockMultipartFile("files", "a.pdf", "application/pdf", "%PDF-1.4 group test".getBytes()))
                .param("bookId", "" + bookId), adminToken)).andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("select count(*) from uploaded_documents where group_key is not null", Long.class)).isZero();

        var r = json(mvc.perform(auth(multipart("/api/uploads/group").file(photo.apply(1)).file(photo.apply(2))
                .param("bookId", "" + bookId).param("source", "CAMERA"), adminToken)).andExpect(status().isAccepted()).andReturn());
        assertThat(r).hasSize(2);
        long d1 = r.get(0).get("documentId").asLong(), d2 = r.get(1).get("documentId").asLong();
        awaitJob(d1, "COMPLETED"); awaitJob(d2, "COMPLETED");
        String g = jdbc.queryForObject("select group_key from uploaded_documents where id=?", String.class, d1);
        awaitGroup(g);

        // the test AI finds 3 quotations on each photo: all six become ONE quotation with every item, the rest are kept as rejected
        String open = "select count(*) from quotations q join document_pages p on p.id=q.page_id join uploaded_documents d on d.id=p.document_id "
                + "where d.group_key=? and q.active and q.status <> 'REJECTED'";
        assertThat(jdbc.queryForObject(open, Long.class, g)).isEqualTo(1);
        long joined = jdbc.queryForObject(open.replace("count(*)", "q.id"), Long.class, g);
        var q = json(mvc.perform(auth(get("/api/quotations/" + joined), adminToken)).andReturn());
        assertThat(q.get("documentId").asLong()).isEqualTo(d1);          // the first photo leads
        assertThat(q.get("items")).hasSize(6);
        assertThat(q.get("status").asText()).isEqualTo("NEEDS_REVIEW");
        assertThat(q.get("fieldMeta").get("_merged_pages").toString()).contains("page2.jpg");
        assertThat(jdbc.queryForObject("select count(*) from verification_logs where quotation_id=? and note like 'Joined automatically%'", Long.class, joined)).isPositive();

        // re-reading one photo re-reads the whole group and joins it again, so page 2 is never lost
        long pageOfSecond = jdbc.queryForObject("select id from document_pages where document_id=? and page_number=1", Long.class, d2);
        mvc.perform(auth(post("/api/processing/pages/" + pageOfSecond + "/retry"), adminToken)).andExpect(status().isAccepted());
        Thread.sleep(300);
        awaitGroup(g);
        assertThat(jdbc.queryForObject(open, Long.class, g)).isEqualTo(1);
        long rejoined = jdbc.queryForObject(open.replace("count(*)", "q.id"), Long.class, g);
        assertThat(json(mvc.perform(auth(get("/api/quotations/" + rejoined), adminToken)).andReturn()).get("items")).hasSize(6);
    }

    void awaitGroup(String g) throws Exception {
        for (int i = 0; i < 100; i++) {
            if (Boolean.TRUE.equals(jdbc.queryForObject("select bool_and(group_merged) from uploaded_documents where group_key=?", Boolean.class, g))) return;
            Thread.sleep(150);
        }
        Assertions.fail("photo group was not joined");
    }

    @Test @Order(15)
    void chatAssistantRunsLookupsAndOnlyCitesRecordsItFound() throws Exception {
        var J = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance;
        long kovai = jdbc.queryForObject("select id from quotations where quotation_no='KMW/25/7' and status='VERIFIED' and active order by id limit 1", Long.class);
        var calls = J.arrayNode();
        calls.addObject().putObject("functionCall").put("name", "find_item_rates").putObject("args").put("item", "hydraulic press");
        calls.addObject().putObject("functionCall").put("name", "find_quotations").putObject("args").put("supplier", "abc engineering");
        calls.addObject().putObject("functionCall").put("name", "supplier_overview").putObject("args").put("name", "kovai");
        calls.addObject().putObject("functionCall").put("name", "find_quotations").putObject("args").put("date_from", "not-a-date");
        fakeAi.chatScript.clear(); fakeAi.chatSeen.clear();
        fakeAi.chatScript.add(calls);
        var answer = J.arrayNode();
        answer.addObject().put("text", "Lowest is **Kovai Machine Works** at ₹2,40,000 [#" + kovai + "], not [#999999].");
        fakeAi.chatScript.add(answer);

        String body = "{\"messages\":[{\"role\":\"user\",\"text\":\"5 ton press lowest rate yaar?\"}]}";
        mvc.perform(post("/api/chat").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        var r = json(mvc.perform(auth(post("/api/chat"), adminToken).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn());

        // the second model turn received the tool results from the database
        var results = fakeAi.chatSeen.get(1).get(2).get("parts");
        var rates = results.get(0).get("functionResponse").get("response");
        assertThat(rates.get("lines").toString()).contains("Kovai Machine Works").contains("240000");
        assertThat(rates.get("lines").get(0).get("rate_per_unit_with_gst").decimalValue()).isEqualByComparingTo("283200");
        var abc = results.get(1).get("functionResponse").get("response");
        assertThat(abc.get("count").asLong()).isGreaterThanOrEqualTo(1);
        assertThat(abc.get("records").toString()).contains("ABC Engineering").doesNotContain("Kovai");
        assertThat(results.get(2).get("functionResponse").get("response").get("suppliers").get(0).get("name").asText()).isEqualTo("Kovai Machine Works");
        assertThat(results.get(3).get("functionResponse").get("response").has("error")).isTrue();

        // a made-up reference is removed; the real one is listed as a source
        assertThat(r.get("answer").asText()).contains("[#" + kovai + "]").doesNotContain("999999");
        assertThat(r.get("sources")).hasSize(1);
        assertThat(r.get("sources").get(0).get("supplier").asText()).isEqualTo("Kovai Machine Works");

        mvc.perform(auth(post("/api/chat"), adminToken).contentType(MediaType.APPLICATION_JSON).content("{\"messages\":[]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(auth(post("/api/chat"), adminToken).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadGateway()); // the model is unavailable (no scripted reply left)
    }

    @Test @Order(16)
    void deletedQuotationDisappearsEverywhereAndCanBeRestored() throws Exception {
        long id = jdbc.queryForObject("select id from quotations where quotation_no='KMW/25/7' and status='VERIFIED' and active order by id limit 1", Long.class);
        long total = json(mvc.perform(auth(get("/api/dashboard"), adminToken)).andReturn()).get("totalQuotations").asLong();
        String reason = "{\"note\":\"Uploaded twice by mistake\"}";
        long book = jdbc.queryForObject("select book_id from quotations where id=?", Long.class, id);
        java.util.function.Supplier<Long> inBook = () -> {
            try {
                for (var b : json(mvc.perform(auth(get("/api/books?size=100"), adminToken)).andReturn()).get("content"))
                    if (b.get("id").asLong() == book) return b.get("quotationCount").asLong() + b.get("otherCount").asLong();
            } catch (Exception e) { throw new IllegalStateException(e); }
            throw new IllegalStateException("book not listed");
        };
        long bookTotal = inBook.get();
        assertThat(bookTotal).isEqualTo(jdbc.queryForObject("select count(*) from quotations where book_id=? and active and status<>'REJECTED'", Long.class, book));

        // a plain user may not delete
        mvc.perform(auth(delete("/api/quotations/" + id), userToken).contentType(MediaType.APPLICATION_JSON).content(reason)).andExpect(status().isForbidden());
        mvc.perform(auth(get("/api/quotations/deleted"), userToken)).andExpect(status().isForbidden());

        mvc.perform(auth(delete("/api/quotations/" + id), adminToken).contentType(MediaType.APPLICATION_JSON).content(reason)).andExpect(status().isNoContent());
        mvc.perform(auth(get("/api/quotations/" + id), adminToken)).andExpect(status().isNotFound());
        mvc.perform(auth(delete("/api/quotations/" + id), adminToken)).andExpect(status().isNotFound()); // already gone
        assertThat(json(mvc.perform(auth(get("/api/dashboard"), adminToken)).andReturn()).get("totalQuotations").asLong()).isEqualTo(total - 1);
        assertThat(inBook.get()).isEqualTo(bookTotal - 1); // the notebook's count drops too
        assertThat(json(mvc.perform(auth(get("/api/rate-history").param("item", "hydraulic press"), adminToken)).andReturn()).toString())
                .doesNotContain("\"quotationId\":" + id + ",");
        // nothing was erased: the record, its items and its history are still there
        assertThat(jdbc.queryForObject("select count(*) from quotation_items where quotation_id=?", Long.class, id)).isPositive();
        assertThat(jdbc.queryForObject("select count(*) from quotation_history where quotation_id=? and change_type='DELETE'", Long.class, id)).isEqualTo(1);

        var deleted = json(mvc.perform(auth(get("/api/quotations/deleted"), adminToken)).andExpect(status().isOk()).andReturn());
        var row = java.util.stream.StreamSupport.stream(deleted.spliterator(), false).filter(n -> n.get("id").asLong() == id).findFirst().orElseThrow();
        assertThat(row.get("reason").asText()).isEqualTo("Uploaded twice by mistake");
        assertThat(row.get("deletedBy").asText()).isEqualTo("admin");
        assertThat(row.get("quotationNo").asText()).isEqualTo("KMW/25/7");

        var back = json(mvc.perform(auth(post("/api/quotations/" + id + "/restore"), adminToken)).andExpect(status().isOk()).andReturn());
        assertThat(back.get("status").asText()).isEqualTo("VERIFIED");
        mvc.perform(auth(get("/api/quotations/" + id), adminToken)).andExpect(status().isOk());
        mvc.perform(auth(post("/api/quotations/" + id + "/restore"), adminToken)).andExpect(status().isBadRequest());
        assertThat(json(mvc.perform(auth(get("/api/dashboard"), adminToken)).andReturn()).get("totalQuotations").asLong()).isEqualTo(total);
        mvc.perform(auth(delete("/api/quotations/999999"), adminToken)).andExpect(status().isNotFound());
        // an action this server does not have (an older server behind a newer web app) says so instead of "unexpected error"
        assertThat(json(mvc.perform(auth(patch("/api/quotations/" + id), adminToken)).andExpect(status().isNotFound()).andReturn())
                .get("message").asText()).contains("needs the latest update");
    }
}
