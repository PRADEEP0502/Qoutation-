package com.jpm.quotation.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Every number here comes from the database. */
@Service
public class DashboardService {
    private final JdbcTemplate jdbc;

    public DashboardService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public Map<String, Object> stats() {
        // One round trip for every count: the database is far away, so ten small queries cost ten round trips.
        Map<String, Object> n = jdbc.queryForMap("select "
                + "(select count(*) from quotation_books where status = 'ACTIVE') as books, "
                + "(select count(*) from categories where status = 'ACTIVE') as categories, "
                + "(select count(*) from quotations where active and status <> 'REJECTED') as quotations, "
                + "(select count(*) from quotations where active and status in ('DRAFT','NEEDS_REVIEW')) as pending, "
                + "(select count(*) from uploaded_documents where created_at > now() - interval '7 days') as recent_uploads, "
                + "(select count(*) from uploaded_documents) as uploads, "
                + "(select count(*) filter (where status in ('EXTRACTED','BLANK')) from document_pages) as processed, "
                + "(select count(*) filter (where status in ('PENDING','PROCESSING')) from document_pages) as pages_pending, "
                + "(select count(*) filter (where status = 'EXTRACTED') from document_pages) as extracted, "
                + "(select count(*) filter (where status = 'FAILED') from document_pages) as failed");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("totalBooks", num(n, "books"));
        m.put("totalCategories", num(n, "categories"));
        m.put("totalQuotations", num(n, "quotations"));
        m.put("recentUploads", num(n, "recent_uploads"));
        m.put("pendingVerification", num(n, "pending"));
        Map<String, Object> ai = new LinkedHashMap<>();
        ai.put("documentsUploaded", num(n, "uploads"));
        ai.put("pagesProcessed", num(n, "processed"));
        ai.put("pagesPending", num(n, "pages_pending"));
        ai.put("successfullyExtracted", num(n, "extracted"));
        ai.put("failedPages", num(n, "failed"));
        ai.put("pendingVerification", m.get("pendingVerification"));
        m.put("ai", ai);
        m.put("categories", jdbc.queryForList(
                "select c.id, c.name, (select count(*) from quotation_books b where b.category_id = c.id and b.status = 'ACTIVE') as books, "
                        + "(select count(*) from quotations q where q.category_id = c.id and q.active and q.status <> 'REJECTED') as quotations "
                        + "from categories c where c.status = 'ACTIVE' order by c.name"));
        m.put("recentQuotations", recent());
        return m;
    }

    private List<Map<String, Object>> recent() {
        return jdbc.queryForList("select q.id, q.status, s.name as supplier, q.quotation_date as \"quotationDate\", c.name as category, "
                + "b.name as \"bookName\", coalesce(q.grand_total, q.basic_amount) as amount, "
                + "(select string_agg(i.item_name, ', ' order by i.line_no) from quotation_items i where i.quotation_id = q.id) as item "
                + "from quotations q join categories c on c.id = q.category_id join quotation_books b on b.id = q.book_id "
                + "left join suppliers s on s.id = q.supplier_id where q.active and q.status <> 'REJECTED' order by q.created_at desc, q.id desc limit 8");
    }

    private static long num(Map<String, Object> row, String key) { return row.get(key) instanceof Number x ? x.longValue() : 0; }
}
