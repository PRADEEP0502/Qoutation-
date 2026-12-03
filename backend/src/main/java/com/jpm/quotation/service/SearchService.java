package com.jpm.quotation.service;

import com.jpm.quotation.service.QueryInterpreter.Interpreted;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Page;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Global search: PostgreSQL full-text (prefix match) + pg_trgm similarity, with rule-based natural-language hints. */
@Service
public class SearchService {
    public record Filters(Long categoryId, Long bookId, Long supplierId, Integer year, BigDecimal minPrice, BigDecimal maxPrice, boolean includeUnverified) {}

    public record Hit(Long id, String status, LocalDate quotationDate, String supplier, String item, String specs, String quotationNo,
                      String category, Long bookId, String bookNumber, String bookName, Integer pageNumber, BigDecimal amount,
                      double score, String matchReason) {}

    public record Result(Page<Hit> page, Interpreted interpreted) {}

    private final NamedParameterJdbcTemplate jdbc;

    public SearchService(NamedParameterJdbcTemplate jdbc) { this.jdbc = jdbc; }

    public Result search(String query, Filters f, String sort, int page, int size) {
        Interpreted in = QueryInterpreter.interpret(query);
        var p = new MapSqlParameterSource();
        StringBuilder where = new StringBuilder(" where q.active and q.status <> 'REJECTED' ");
        if (!f.includeUnverified()) where.append(" and q.status = 'VERIFIED' ");
        if (f.categoryId() != null) { where.append(" and q.category_id = :cat "); p.addValue("cat", f.categoryId()); }
        if (f.bookId() != null) { where.append(" and q.book_id = :book "); p.addValue("book", f.bookId()); }
        if (f.supplierId() != null) { where.append(" and q.supplier_id = :sup "); p.addValue("sup", f.supplierId()); }
        Integer year = f.year() != null ? f.year() : in.year();
        if (year != null) { where.append(" and extract(year from q.quotation_date) = :year "); p.addValue("year", year); }
        BigDecimal min = f.minPrice() != null ? f.minPrice() : in.minPrice();
        BigDecimal max = f.maxPrice() != null ? f.maxPrice() : in.maxPrice();
        if (min != null) { where.append(" and coalesce(q.grand_total, q.basic_amount) >= :min "); p.addValue("min", min); }
        if (max != null) { where.append(" and coalesce(q.grand_total, q.basic_amount) <= :max "); p.addValue("max", max); }

        String score = "0.0";
        boolean hasText = !in.tokens().isEmpty();
        if (hasText) {
            List<String> safe = in.tokens().stream().map(t -> t.replaceAll("[^a-z0-9]", "")).filter(t -> !t.isEmpty()).toList();
            String or = String.join(" | ", safe.stream().map(t -> t + ":*").toList());
            p.addValue("tsor", or.isEmpty() ? "zzzznomatch" : or).addValue("qn", in.text());
            // every word must match, either as a prefix in the full-text index or (for plain words, not numbers) approximately via trigrams
            StringBuilder sim = new StringBuilder("0.0");
            for (int i = 0; i < safe.size(); i++) {
                String t = safe.get(i);
                p.addValue("ts" + i, t + ":*").addValue("t" + i, t);
                boolean numeric = t.length() < 5 || t.chars().anyMatch(Character::isDigit);
                where.append(" and (q.search_tsv @@ to_tsquery('simple', :ts").append(i).append(')');
                if (!numeric) where.append(" or word_similarity(:t").append(i).append(", q.search_text) >= 0.5");
                where.append(") ");
                sim.append(" + word_similarity(:t").append(i).append(", q.search_text)");
            }
            score = "(ts_rank_cd(q.search_tsv, to_tsquery('simple', :tsor)) + (" + sim + ") / " + Math.max(1, safe.size()) + ")";
        }

        String from = " from quotations q join categories c on c.id = q.category_id join quotation_books b on b.id = q.book_id "
                + "join document_pages pg on pg.id = q.page_id left join suppliers s on s.id = q.supplier_id ";
        long total = jdbc.queryForObject("select count(*)" + from + where, p, Long.class);

        String effectiveSort = sort != null && !sort.isBlank() ? sort : in.sort() != null ? in.sort() : hasText ? "relevance" : "date_desc";
        String order = switch (effectiveSort.toLowerCase(Locale.ROOT)) {
            case "price_asc" -> " order by coalesce(q.grand_total, q.basic_amount) asc nulls last, q.id ";
            case "price_desc" -> " order by coalesce(q.grand_total, q.basic_amount) desc nulls last, q.id ";
            case "date_asc" -> " order by q.quotation_date asc nulls last, q.id ";
            case "date_desc" -> " order by q.quotation_date desc nulls last, q.id desc ";
            default -> hasText ? " order by score desc, q.quotation_date desc nulls last, q.id " : " order by q.quotation_date desc nulls last, q.id desc ";
        };

        p.addValue("limit", size).addValue("offset", (long) page * size);
        String sql = "select q.id, q.status, q.quotation_date, s.name as supplier, q.quotation_no, c.name as category, b.id as book_id, b.book_number, b.name as book_name, "
                + "pg.page_number, coalesce(q.grand_total, q.basic_amount) as amount, "
                + "(select string_agg(i.item_name, ', ' order by i.line_no) from quotation_items i where i.quotation_id = q.id) as items, "
                + "(select string_agg(trim(coalesce(i.capacity,'') || ' ' || coalesce(i.specifications,'')), ' | ' order by i.line_no) from quotation_items i where i.quotation_id = q.id) as specs, "
                + "q.search_text, " + score + " as score" + from + where + order + " limit :limit offset :offset";

        List<Hit> hits = new ArrayList<>(jdbc.query(sql, p, (rs, n) -> {
            String items = rs.getString("items");
            String supplier = rs.getString("supplier");
            String reason = reason(in.tokens(), items, supplier, rs.getString("specs"), rs.getString("quotation_no"), rs.getString("category"),
                    rs.getString("book_name"), rs.getString("search_text"));
            return new Hit(rs.getLong("id"), rs.getString("status"), rs.getObject("quotation_date", LocalDate.class), supplier, items,
                    rs.getString("specs"), rs.getString("quotation_no"), rs.getString("category"), rs.getLong("book_id"),
                    rs.getString("book_number"), rs.getString("book_name"), rs.getInt("page_number"), rs.getBigDecimal("amount"),
                    rs.getDouble("score"), reason);
        }));
        return new Result(new PageImpl<>(hits, PageRequest.of(page, size), total), in);
    }

    /** Human-readable explanation of why a record matched, based on which fields contain the query terms. */
    static String reason(List<String> tokens, String items, String supplier, String specs, String qno, String category, String book, String searchText) {
        if (tokens.isEmpty()) return "Matches filters";
        List<String> where = new ArrayList<>();
        addIf(where, "machine/material", items, tokens);
        addIf(where, "supplier", supplier, tokens);
        addIf(where, "specifications", specs, tokens);
        addIf(where, "quotation number", qno, tokens);
        addIf(where, "category", category, tokens);
        addIf(where, "book", book, tokens);
        if (!where.isEmpty()) return "Matched in " + String.join(", ", where);
        return "Similar wording (approximate match)";
    }

    private static void addIf(List<String> out, String label, String field, List<String> tokens) {
        if (field == null) return;
        String n = TextNormalizer.normalize(field);
        for (String t : tokens) if (n.contains(t)) { out.add(label); return; }
    }
}
