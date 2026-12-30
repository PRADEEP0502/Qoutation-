package com.jpm.quotation.controller;

import com.jpm.quotation.service.*;
import com.jpm.quotation.service.QuotationService.QuotationDto;
import com.jpm.quotation.service.QuotationService.UpdateRequest;
import com.jpm.quotation.service.RateService.Comparison;
import com.jpm.quotation.service.RateService.History;
import com.jpm.quotation.service.SearchService.Filters;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class QuotationController {
    public record NoteRequest(String note) {}
    public record MergeRequest(Long sourceId, long version) {}

    private final QuotationService quotations;
    private final SearchService search;
    private final RateService rates;
    private final DashboardService dashboard;
    private final ReportService reports;
    private final JdbcTemplate jdbc;

    public QuotationController(QuotationService quotations, SearchService search, RateService rates, DashboardService dashboard,
                               ReportService reports, JdbcTemplate jdbc) {
        this.quotations = quotations; this.search = search; this.rates = rates; this.dashboard = dashboard; this.reports = reports; this.jdbc = jdbc;
    }

    // ----- quotations -----
    @GetMapping("/quotations")
    public Page<QuotationDto> list(@RequestParam(required = false) String status, @RequestParam(required = false) Long bookId,
                                   @RequestParam(required = false) Long categoryId, @RequestParam(required = false) Long supplierId, Pageable p) {
        return quotations.list(status, bookId, categoryId, supplierId, p);
    }

    @GetMapping("/quotations/{id}")
    public QuotationDto get(@PathVariable Long id) { return quotations.get(id); }

    @PutMapping("/quotations/{id}")
    public QuotationDto update(@PathVariable Long id, @RequestBody UpdateRequest r, @RequestParam(defaultValue = "false") boolean draft) {
        return quotations.update(id, r, draft);
    }

    @PostMapping("/quotations/{id}/approve")
    public QuotationDto approve(@PathVariable Long id, @RequestBody(required = false) NoteRequest n) { return quotations.approve(id, n == null ? null : n.note()); }

    @PostMapping("/quotations/{id}/reject")
    public QuotationDto reject(@PathVariable Long id, @RequestBody(required = false) NoteRequest n) { return quotations.reject(id, n == null ? null : n.note()); }

    /** Hides a quotation everywhere; it can be restored from Settings. */
    @DeleteMapping("/quotations/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public void delete(@PathVariable Long id, @RequestBody(required = false) NoteRequest n) { quotations.delete(id, n == null ? null : n.note()); }

    @GetMapping("/quotations/deleted") @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public List<Map<String, Object>> deleted() { return quotations.deleted(); }

    @PostMapping("/quotations/{id}/restore") @PreAuthorize("hasAnyRole('ADMIN','MANAGER')")
    public QuotationDto restore(@PathVariable Long id) { return quotations.restore(id); }

    /** Appends another quotation (usually another page of the same quotation) to this one; the other is rejected with a note. */
    @PostMapping("/quotations/{id}/merge")
    public QuotationDto merge(@PathVariable Long id, @RequestBody MergeRequest r) {
        if (r == null || r.sourceId() == null) throw com.jpm.quotation.exception.ApiException.bad("Choose the quotation to merge into this one.");
        return quotations.merge(id, r.sourceId(), r.version());
    }

    @GetMapping("/quotations/{id}/verification-log")
    public List<Map<String, Object>> verificationLog(@PathVariable Long id) { return quotations.verificationLog(id); }

    @GetMapping("/quotations/{id}/history")
    public List<Map<String, Object>> history(@PathVariable Long id) { return quotations.history(id); }

    // ----- search -----
    @GetMapping("/search")
    public Map<String, Object> search(@RequestParam(defaultValue = "") String q, @RequestParam(required = false) Long categoryId,
                                      @RequestParam(required = false) Long bookId, @RequestParam(required = false) Long supplierId,
                                      @RequestParam(required = false) Integer year, @RequestParam(required = false) BigDecimal minPrice,
                                      @RequestParam(required = false) BigDecimal maxPrice, @RequestParam(defaultValue = "false") boolean includeUnverified,
                                      @RequestParam(required = false) String sort, @RequestParam(defaultValue = "0") int page,
                                      @RequestParam(defaultValue = "20") int size) {
        var r = search.search(q, new Filters(categoryId, bookId, supplierId, year, minPrice, maxPrice, includeUnverified), sort,
                Math.max(0, page), Math.min(100, Math.max(1, size)));
        return Map.of("results", r.page().getContent(), "total", r.page().getTotalElements(), "page", page, "size", size, "interpreted", r.interpreted());
    }

    // ----- suppliers / items -----
    @GetMapping("/suppliers")
    public List<Map<String, Object>> suppliers(@RequestParam(required = false) String q) {
        return jdbc.queryForList("select id, name, address, phone, email, gstin from suppliers where (?::text is null or lower(name) like lower('%' || ?::text || '%')) order by name limit 200",
                blank(q), blank(q));
    }

    /** Suppliers that have at least one quotation that is not rejected, with how many bills and their combined grand total. */
    private static final String SUPPLIER_SUMMARY = "select s.id, s.name, s.address, s.phone, s.email, s.gstin, "
            + "count(q.id) as \"bills\", count(q.id) filter (where q.status = 'VERIFIED') as \"verified\", "
            + "count(q.id) filter (where q.status in ('DRAFT', 'NEEDS_REVIEW')) as \"pending\", "
            + "sum(q.grand_total) as \"total\", min(q.quotation_date) as \"firstDate\", max(q.quotation_date) as \"lastDate\" "
            + "from suppliers s join quotations q on q.supplier_id = s.id and q.active and q.status <> 'REJECTED' ";

    @GetMapping("/suppliers/summary")
    public List<Map<String, Object>> supplierSummary() {
        return jdbc.queryForList(SUPPLIER_SUMMARY + "group by s.id order by lower(s.name)");
    }

    @GetMapping("/suppliers/{id}")
    public Map<String, Object> supplier(@PathVariable Long id) {
        var rows = jdbc.queryForList(SUPPLIER_SUMMARY + "where s.id = ? group by s.id", id);
        if (rows.isEmpty()) throw com.jpm.quotation.exception.ApiException.notFound("Supplier");
        return rows.get(0);
    }

    /** Distinct machine / material names across all quotations, for autocomplete. */
    @GetMapping("/items")
    public List<String> itemNames(@RequestParam(required = false) String q) {
        return jdbc.queryForList("select distinct i.item_name from quotation_items i join quotations x on x.id = i.quotation_id "
                + "where x.active and x.status <> 'REJECTED' and i.item_name is not null and (?::text is null or lower(i.item_name) like lower('%' || ?::text || '%')) "
                + "order by 1 limit 100", String.class, blank(q), blank(q));
    }

    // ----- rate history & comparison -----
    @GetMapping("/rate-history")
    public History rateHistory(@RequestParam String item, @RequestParam(required = false) Long supplierId,
                               @RequestParam(defaultValue = "false") boolean includeUnverified) {
        return rates.history(item, supplierId, includeUnverified);
    }

    @GetMapping("/comparison")
    public Comparison compare(@RequestParam List<Long> ids) { return rates.compare(ids); }

    @GetMapping("/comparison/export")
    public ResponseEntity<byte[]> exportComparison(@RequestParam List<Long> ids) {
        Comparison c = rates.compare(ids);
        StringBuilder sb = new StringBuilder("Quotation,Date,Supplier,Item,Capacity,Rate,GST %,GST amount,Total,Book,Page,Status\n");
        for (QuotationDto q : c.quotations()) {
            var it = q.items().isEmpty() ? null : q.items().get(0);
            sb.append(String.join(",", cell(q.quotationNo()), cell(q.quotationDate()), cell(q.supplierName()), cell(it == null ? null : it.itemName()),
                    cell(it == null ? null : it.capacity()), cell(it == null ? null : it.unitRate()), cell(q.gstPercent()), cell(q.gstAmount()),
                    cell(q.grandTotal()), cell(q.bookNumber()), cell(q.pageNumber()), cell(q.status()))).append('\n');
        }
        for (String w : c.warnings()) sb.append("\"WARNING: ").append(w.replace("\"", "'")).append("\"\n");
        return csv("comparison.csv", sb.toString());
    }

    // ----- dashboard & reports -----
    @GetMapping("/dashboard")
    public Map<String, Object> dashboard() { return dashboard.stats(); }

    @GetMapping("/reports")
    public java.util.Set<String> reportTypes() { return ReportService.types(); }

    @GetMapping("/reports/{type}")
    public ResponseEntity<?> report(@PathVariable String type, @RequestParam(defaultValue = "json") String format) {
        var rows = reports.run(type, jdbc);
        if ("csv".equalsIgnoreCase(format)) return csv(type + ".csv", ReportService.toCsv(rows));
        return ResponseEntity.ok(rows);
    }

    private static ResponseEntity<byte[]> csv(String name, String body) {
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "\"")
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8)).body(body.getBytes(StandardCharsets.UTF_8));
    }

    private static String cell(Object o) { return o == null ? "" : "\"" + ReportService.csvSafe(String.valueOf(o)).replace("\"", "\"\"") + "\""; }
    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }
}
