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
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("totalBooks", count("select count(*) from quotation_books where status = 'ACTIVE'"));
        m.put("totalCategories", count("select count(*) from categories where status = 'ACTIVE'"));
        m.put("totalQuotations", count("select count(*) from quotations where active and status <> 'REJECTED'"));
        m.put("recentUploads", count("select count(*) from uploaded_documents where created_at > now() - interval '7 days'"));
        m.put("pendingVerification", count("select count(*) from quotations where active and status in ('DRAFT','NEEDS_REVIEW')"));
        Map<String, Object> ai = new LinkedHashMap<>();
        ai.put("documentsUploaded", count("select count(*) from uploaded_documents"));
        ai.put("pagesProcessed", count("select count(*) from document_pages where status in ('EXTRACTED','BLANK')"));
        ai.put("pagesPending", count("select count(*) from document_pages where status in ('PENDING','PROCESSING')"));
        ai.put("successfullyExtracted", count("select count(*) from document_pages where status = 'EXTRACTED'"));
        ai.put("failedPages", count("select count(*) from document_pages where status = 'FAILED'"));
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

    private long count(String sql) { Long v = jdbc.queryForObject(sql, Long.class); return v == null ? 0 : v; }
}
