package com.jpm.quotation.service;

import com.jpm.quotation.exception.ApiException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/** Reports run on live database rows. CSV export is supported; Excel / PDF are not yet implemented. */
@Service
public class ReportService {
    private static final Map<String, String> SQL = Map.of(
            "category-wise", "select c.name as category, count(q.id) as quotations, coalesce(sum(coalesce(q.grand_total, q.basic_amount)),0) as quoted_value "
                    + "from categories c left join quotations q on q.category_id = c.id and q.active and q.status <> 'REJECTED' group by c.name order by c.name",
            "supplier-wise", "select coalesce(s.name,'(unknown)') as supplier, count(*) as quotations, coalesce(sum(coalesce(q.grand_total, q.basic_amount)),0) as quoted_value "
                    + "from quotations q left join suppliers s on s.id = q.supplier_id where q.active and q.status <> 'REJECTED' group by 1 order by quotations desc",
            "machine-wise", "select i.item_name as item, count(distinct q.id) as quotations, min(i.unit_rate) as lowest_rate, max(i.unit_rate) as highest_rate "
                    + "from quotation_items i join quotations q on q.id = i.quotation_id where q.active and q.status <> 'REJECTED' and i.item_name is not null group by 1 order by quotations desc",
            "year-wise", "select extract(year from quotation_date)::int as year, count(*) as quotations from quotations "
                    + "where active and status <> 'REJECTED' and quotation_date is not null group by 1 order by 1 desc",
            "monthly-uploads", "select to_char(date_trunc('month', created_at), 'YYYY-MM') as month, count(*) as documents from uploaded_documents group by 1 order by 1 desc",
            "ai-processing", "select d.original_filename as document, d.status, count(p.id) as pages, "
                    + "count(*) filter (where p.status = 'EXTRACTED') as extracted, count(*) filter (where p.status = 'FAILED') as failed, "
                    + "count(*) filter (where p.status = 'BLANK') as blank from uploaded_documents d left join document_pages p on p.document_id = d.id group by d.id order by d.id desc",
            "verification-pending", "select q.id, s.name as supplier, b.book_number, pg.page_number, q.status, q.created_at from quotations q "
                    + "join quotation_books b on b.id = q.book_id join document_pages pg on pg.id = q.page_id left join suppliers s on s.id = q.supplier_id "
                    + "where q.active and q.status in ('DRAFT','NEEDS_REVIEW') order by q.created_at");

    public List<Map<String, Object>> run(String type, JdbcTemplate jdbc) {
        String sql = SQL.get(type);
        if (sql == null) throw ApiException.notFound("Report");
        return jdbc.queryForList(sql);
    }

    public static java.util.Set<String> types() { return SQL.keySet(); }

    public static String toCsv(List<Map<String, Object>> rows) {
        if (rows.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(String.join(",", rows.get(0).keySet())).append('\n');
        for (var r : rows) {
            sb.append(r.values().stream().map(v -> v == null ? "" : "\"" + csvSafe(String.valueOf(v)).replace("\"", "\"\"") + "\"")
                    .collect(java.util.stream.Collectors.joining(","))).append('\n');
        }
        return sb.toString();
    }

    /** Neutralises spreadsheet formula injection in exported cells. */
    public static String csvSafe(String s) { return !s.isEmpty() && "=+-@\t\r".indexOf(s.charAt(0)) >= 0 && !s.matches("-?[0-9.]+") ? "'" + s : s; }
}
