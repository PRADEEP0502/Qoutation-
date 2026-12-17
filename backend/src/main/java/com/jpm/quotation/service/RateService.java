package com.jpm.quotation.service;

import com.jpm.quotation.service.QuotationService.QuotationDto;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/** Rate history and side-by-side comparison. Uses stated figures only; derived values are flagged. */
@Service
public class RateService {
    public record Point(Long quotationId, LocalDate date, String supplier, String item, String capacity, String modelNumber, String unit,
                        BigDecimal rate, boolean derived, BigDecimal quantity, BigDecimal amount, BigDecimal gstPercent, BigDecimal gstAmount, BigDecimal total, String bookNumber,
                        Integer pageNumber, String status) {}

    public record Stats(BigDecimal lowest, BigDecimal highest, BigDecimal average, BigDecimal current, BigDecimal previous,
                        BigDecimal difference, BigDecimal percentChange, int count) {}

    public record History(String item, List<Point> points, Stats stats, List<String> warnings) {}

    public record Comparison(List<QuotationDto> quotations, List<String> warnings, BigDecimal lowestTotal) {}

    private final NamedParameterJdbcTemplate jdbc;
    private final QuotationService quotations;

    public RateService(NamedParameterJdbcTemplate jdbc, QuotationService quotations) { this.jdbc = jdbc; this.quotations = quotations; }

    public History history(String item, Long supplierId, boolean includeUnverified) {
        var in = QueryInterpreter.interpret(item);
        var p = new MapSqlParameterSource().addValue("raw", item == null ? "" : item.toLowerCase());
        StringBuilder where = new StringBuilder(" where q.active and q.status <> 'REJECTED' and i.item_name is not null ");
        if (!includeUnverified) where.append(" and q.status = 'VERIFIED' ");
        if (supplierId != null) { where.append(" and q.supplier_id = :sup "); p.addValue("sup", supplierId); }
        List<String> toks = in.tokens().stream().map(t -> t.replaceAll("[^a-z0-9]", "")).filter(t -> !t.isEmpty()).toList();
        if (toks.isEmpty()) return new History(item, List.of(), stats(List.of()), List.of());
        p.addValue("tsand", String.join(" & ", toks.stream().map(t -> t + ":*").toList()));
        where.append(" and (to_tsvector('simple', lower(coalesce(i.item_name,'') || ' ' || coalesce(i.capacity,'') || ' ' || coalesce(i.model_number,''))) @@ to_tsquery('simple', :tsand) "
                + "or similarity(lower(i.item_name), :raw) >= 0.5) ");
        String sql = "select q.id, q.quotation_date, s.name as supplier, i.item_name, i.capacity, i.model_number, i.unit, i.unit_rate, i.amount, i.quantity, "
                + "q.gst_percent, q.gst_amount, q.grand_total, b.book_number, pg.page_number, q.status "
                + "from quotation_items i join quotations q on q.id = i.quotation_id join quotation_books b on b.id = q.book_id "
                + "join document_pages pg on pg.id = q.page_id left join suppliers s on s.id = q.supplier_id " + where
                + " order by q.quotation_date asc nulls last, q.id";
        List<Point> pts = jdbc.query(sql, p, (rs, n) -> {
            BigDecimal rate = rs.getBigDecimal("unit_rate");
            boolean derived = false;
            BigDecimal qty = rs.getBigDecimal("quantity"), amount = rs.getBigDecimal("amount");
            if (rate == null && qty != null && qty.signum() > 0 && amount != null) {
                rate = amount.divide(qty, 2, RoundingMode.HALF_UP);
                derived = true; // computed from stated amount / quantity, shown as derived
            }
            return new Point(rs.getLong("id"), rs.getObject("quotation_date", LocalDate.class), rs.getString("supplier"), rs.getString("item_name"),
                    rs.getString("capacity"), rs.getString("model_number"), rs.getString("unit"), rate, derived, qty, amount, rs.getBigDecimal("gst_percent"),
                    rs.getBigDecimal("gst_amount"), rs.getBigDecimal("grand_total"), rs.getString("book_number"), rs.getInt("page_number"), rs.getString("status"));
        });
        List<String> warnings = new ArrayList<>();
        long specs = pts.stream().map(x -> TextNormalizer.normalize(nz(x.capacity()) + " " + nz(x.modelNumber()))).filter(s -> !s.isBlank()).distinct().count();
        if (specs > 1) warnings.add("These quotations have different capacities or models. Compare rates only after checking the specifications.");
        long names = pts.stream().map(x -> TextNormalizer.normalize(x.item())).distinct().count();
        if (names > 1) warnings.add("Item names differ across quotations; they may not be identical products.");
        if (pts.stream().anyMatch(Point::derived)) warnings.add("Some rates are calculated from amount / quantity (not stated as a unit rate).");
        if (includeUnverified) warnings.add("Unverified (AI draft) quotations are included.");
        return new History(item, pts, stats(pts), warnings);
    }

    static Stats stats(List<Point> pts) {
        List<Point> priced = pts.stream().filter(x -> x.rate() != null && x.date() != null).sorted(Comparator.comparing(Point::date)).toList();
        if (priced.isEmpty()) return new Stats(null, null, null, null, null, null, null, 0);
        BigDecimal lo = priced.stream().map(Point::rate).min(Comparator.naturalOrder()).get();
        BigDecimal hi = priced.stream().map(Point::rate).max(Comparator.naturalOrder()).get();
        BigDecimal avg = priced.stream().map(Point::rate).reduce(BigDecimal.ZERO, BigDecimal::add)
                .divide(BigDecimal.valueOf(priced.size()), 2, RoundingMode.HALF_UP);
        BigDecimal cur = priced.get(priced.size() - 1).rate();
        BigDecimal prev = priced.size() > 1 ? priced.get(priced.size() - 2).rate() : null;
        BigDecimal diff = prev == null ? null : cur.subtract(prev);
        BigDecimal pct = prev == null || prev.signum() == 0 ? null : diff.multiply(BigDecimal.valueOf(100)).divide(prev, 2, RoundingMode.HALF_UP);
        return new Stats(lo, hi, avg, cur, prev, diff, pct, priced.size());
    }

    public Comparison compare(Collection<Long> ids) {
        if (ids.size() < 2 || ids.size() > 6) throw com.jpm.quotation.exception.ApiException.bad("Select between 2 and 6 quotations to compare.");
        List<QuotationDto> list = quotations.getMany(ids);
        List<String> warnings = new ArrayList<>();
        var caps = list.stream().flatMap(q -> q.items().stream()).map(i -> TextNormalizer.normalize(nz(i.capacity()) + " " + nz(i.modelNumber())))
                .filter(s -> !s.isBlank()).collect(Collectors.toSet());
        if (caps.size() > 1) warnings.add("Capacities / models differ between these quotations. They may not be the same product.");
        var names = list.stream().flatMap(q -> q.items().stream()).map(i -> TextNormalizer.normalize(i.itemName())).collect(Collectors.toSet());
        if (names.size() > 1) warnings.add("Item names differ between these quotations.");
        if (list.stream().anyMatch(q -> !"VERIFIED".equals(q.status()))) warnings.add("Some quotations are not yet verified by a person.");
        if (list.stream().anyMatch(q -> q.grandTotal() == null)) warnings.add("Some quotations have no total amount recorded.");
        BigDecimal low = list.stream().map(QuotationDto::grandTotal).filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null);
        return new Comparison(list, warnings, low);
    }

    private static String nz(String s) { return s == null ? "" : s; }
}
