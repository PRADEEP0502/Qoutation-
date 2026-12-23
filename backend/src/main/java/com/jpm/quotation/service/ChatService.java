package com.jpm.quotation.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.integration.AiGateway;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The chat assistant. The model decides which lookups to make; this class runs them against the database (read only)
 * and loops until the model answers. Only records a tool actually returned can be cited: any other [#id] in the
 * answer is removed, so a made-up reference never reaches the user.
 */
@Service
public class ChatService {
    private static final Logger log = LoggerFactory.getLogger(ChatService.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final int MAX_ROUNDS = 6, MAX_HISTORY = 12, MAX_TEXT = 2000;
    private static final Pattern CITE = Pattern.compile("\\s?\\[#(\\d+)]");

    public record Message(String role, String text) {}
    public record Source(long id, String supplier, LocalDate date, String docType, String status, String book, Integer page) {}
    public record Reply(String answer, List<Source> sources) {}

    private final AiGateway ai;
    private final RateService rates;
    private final NamedParameterJdbcTemplate jdbc;

    public ChatService(AiGateway ai, RateService rates, NamedParameterJdbcTemplate jdbc) { this.ai = ai; this.rates = rates; this.jdbc = jdbc; }

    public Reply ask(List<Message> history) {
        if (history == null || history.isEmpty()) throw ApiException.bad("Ask a question.");
        List<Message> recent = history.subList(Math.max(0, history.size() - MAX_HISTORY), history.size());
        Message last = recent.get(recent.size() - 1);
        if (!"user".equals(last.role()) || last.text() == null || last.text().isBlank()) throw ApiException.bad("Ask a question.");

        ArrayNode contents = JSON.createArrayNode();
        for (Message m : recent) {
            if (m.text() == null || m.text().isBlank()) continue;
            String text = m.text().length() > MAX_TEXT ? m.text().substring(0, MAX_TEXT) : m.text();
            ObjectNode turn = contents.addObject().put("role", "assistant".equals(m.role()) ? "model" : "user");
            turn.putArray("parts").addObject().put("text", text);
        }
        Set<Long> seen = new LinkedHashSet<>(); // quotation ids the tools returned
        String today = LocalDate.now(IST).toString();
        for (int round = 0; round < MAX_ROUNDS; round++) {
            JsonNode out;
            try {
                out = ai.chatTurn(contents, today);
            } catch (UnsupportedOperationException e) {
                throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "The assistant is not available.");
            } catch (RuntimeException e) {
                log.warn("Chat model call failed: {}", e.getMessage());
                throw new ApiException(HttpStatus.BAD_GATEWAY, "The assistant could not answer right now. Try again in a minute.");
            }
            JsonNode parts = out.path("parts");
            if (!parts.isArray() || parts.isEmpty()) break;
            contents.addObject().put("role", "model").set("parts", parts);
            ArrayNode results = JSON.createArrayNode();
            StringBuilder text = new StringBuilder();
            for (JsonNode p : parts) {
                if (p.has("functionCall")) {
                    JsonNode call = p.get("functionCall");
                    String name = call.path("name").asText();
                    ObjectNode fr = results.addObject().putObject("functionResponse");
                    fr.put("name", name);
                    fr.set("response", runTool(name, call.path("args"), seen));
                } else if (p.has("text") && !p.path("thought").asBoolean(false)) {
                    text.append(p.get("text").asText());
                }
            }
            if (results.isEmpty()) return finish(text.toString().trim(), seen);
            contents.addObject().put("role", "user").set("parts", results);
        }
        return new Reply("Sorry, that question needed too many lookups. Please ask something more specific.", List.of());
    }

    /** Keeps only citations of records the tools returned and lists those records as sources. */
    Reply finish(String answer, Set<Long> seen) {
        List<Long> cited = new ArrayList<>();
        Matcher m = CITE.matcher(answer);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            long id = Long.parseLong(m.group(1));
            if (seen.contains(id)) {
                if (!cited.contains(id)) cited.add(id);
                m.appendReplacement(sb, Matcher.quoteReplacement(m.group()));
            } else {
                m.appendReplacement(sb, ""); // never show a reference to a record the tools did not return
            }
        }
        m.appendTail(sb);
        if (answer.isBlank()) return new Reply("Sorry, I could not answer that. Please ask it another way.", List.of());
        return new Reply(sb.toString(), sources(cited));
    }

    private List<Source> sources(List<Long> ids) {
        if (ids.isEmpty()) return List.of();
        Map<Long, Source> by = new HashMap<>();
        jdbc.query("select q.id, s.name, q.quotation_date, q.doc_type, q.status, b.book_number, pg.page_number from quotations q "
                        + "join quotation_books b on b.id = q.book_id join document_pages pg on pg.id = q.page_id "
                        + "left join suppliers s on s.id = q.supplier_id where q.id in (:ids)",
                new MapSqlParameterSource("ids", ids), rs -> {
                    by.put(rs.getLong(1), new Source(rs.getLong(1), rs.getString(2), rs.getObject(3, LocalDate.class), rs.getString(4),
                            rs.getString(5), rs.getString(6), rs.getInt(7)));
                });
        return ids.stream().map(by::get).filter(Objects::nonNull).toList();
    }

    // ---------------------------------------------------------------- tools (read only)

    JsonNode runTool(String name, JsonNode args, Set<Long> seen) {
        try {
            return switch (name) {
                case "find_item_rates" -> findItemRates(args, seen);
                case "find_quotations" -> findQuotations(args, seen);
                case "supplier_overview" -> supplierOverview(args);
                default -> error("Unknown tool " + name);
            };
        } catch (IllegalArgumentException | DateTimeParseException e) {
            return error(e.getMessage());
        } catch (RuntimeException e) {
            log.warn("Chat tool {} failed", name, e);
            return error("The lookup failed.");
        }
    }

    private static ObjectNode error(String msg) { return JSON.createObjectNode().put("error", msg); }

    private static String str(JsonNode args, String key) {
        JsonNode v = args.path(key);
        return v.isMissingNode() || v.isNull() || v.asText().isBlank() ? null : v.asText().trim();
    }

    private static List<String> words(String s) {
        if (s == null) return List.of();
        return Arrays.stream(s.toLowerCase().split("[^\\p{L}\\p{N}]+")).filter(w -> w.length() > 1 || w.matches("\\d")).limit(6).toList();
    }

    private JsonNode findItemRates(JsonNode args, Set<Long> seen) {
        String item = str(args, "item");
        if (item == null) throw new IllegalArgumentException("item is required");
        boolean unverified = args.path("include_unverified").asBoolean(false);
        List<String> sup = words(str(args, "supplier"));
        var pts = rates.history(item, null, unverified).points().stream()
                .filter(p -> sup.isEmpty() || (p.supplier() != null && sup.stream().allMatch(w -> p.supplier().toLowerCase().contains(w))))
                .sorted(Comparator.comparing(RateService.Point::date, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
        ObjectNode out = JSON.createObjectNode();
        out.put("total_matches", pts.size());
        if (pts.size() > 40) out.put("note", "Only the 40 newest lines are listed. Ask with more specific item words to narrow it.");
        if (pts.isEmpty() && !unverified) out.put("note", "No verified record. Retry with include_unverified=true, or other item words.");
        ArrayNode lines = out.putArray("lines");
        for (var p : pts.subList(0, Math.min(40, pts.size()))) {
            seen.add(p.quotationId());
            ObjectNode l = lines.addObject();
            l.put("quotation_id", p.quotationId());
            l.put("date", p.date() == null ? null : p.date().toString());
            l.put("supplier", p.supplier());
            l.put("item", p.item());
            if (p.capacity() != null) l.put("capacity", p.capacity());
            if (p.modelNumber() != null) l.put("model", p.modelNumber());
            l.put("unit", p.unit());
            l.put("rate_per_unit_before_gst", p.rate());
            if (p.derived()) l.put("rate_is_calculated_from_amount", true);
            l.put("gst_percent", p.gstPercent());
            if (p.rate() != null && p.gstPercent() != null)
                l.put("rate_per_unit_with_gst", p.rate().multiply(BigDecimal.ONE.add(p.gstPercent().movePointLeft(2))).setScale(2, RoundingMode.HALF_UP));
            l.put("quantity", p.quantity());
            l.put("amount_for_that_quantity", p.amount());
            l.put("status", p.status());
        }
        return out;
    }

    private JsonNode findQuotations(JsonNode args, Set<Long> seen) {
        var p = new MapSqlParameterSource();
        StringBuilder where = new StringBuilder(" where q.active ");
        String status = Optional.ofNullable(str(args, "status")).orElse("ANY").toUpperCase();
        where.append(switch (status) {
            case "VERIFIED" -> " and q.status = 'VERIFIED' ";
            case "PENDING" -> " and q.status in ('DRAFT', 'NEEDS_REVIEW') ";
            default -> " and q.status <> 'REJECTED' ";
        });
        String type = str(args, "doc_type");
        if (type != null) {
            type = type.toUpperCase();
            if (type.equals("BILLS")) where.append(" and q.doc_type in ('INVOICE', 'PROFORMA', 'ESTIMATE') ");
            else if (Set.of("QUOTATION", "INVOICE", "PROFORMA", "ESTIMATE", "OTHER").contains(type)) { where.append(" and q.doc_type = :type "); p.addValue("type", type); }
            else throw new IllegalArgumentException("Unknown doc_type " + type);
        }
        int i = 0;
        for (String w : words(str(args, "supplier"))) { where.append(" and lower(s.name) like :s").append(i).append(' '); p.addValue("s" + i++, "%" + w + "%"); }
        for (String w : words(str(args, "text"))) { where.append(" and q.search_text ilike :t").append(i).append(' '); p.addValue("t" + i++, "%" + w + "%"); }
        String dateCol = "uploaded_date".equals(str(args, "date_field")) ? "(q.created_at at time zone 'Asia/Kolkata')::date" : "q.quotation_date";
        String from = str(args, "date_from"), to = str(args, "date_to");
        if (from != null) { where.append(" and ").append(dateCol).append(" >= :from "); p.addValue("from", LocalDate.parse(from)); }
        if (to != null) { where.append(" and ").append(dateCol).append(" <= :to "); p.addValue("to", LocalDate.parse(to)); }
        int limit = Math.max(1, Math.min(30, args.path("limit").asInt(15)));
        p.addValue("lim", limit);
        String base = " from quotations q join quotation_books b on b.id = q.book_id join document_pages pg on pg.id = q.page_id "
                + "left join suppliers s on s.id = q.supplier_id " + where;

        ObjectNode out = JSON.createObjectNode();
        jdbc.query("select count(*), sum(q.grand_total), count(q.grand_total), "
                + "count(*) filter (where q.doc_type = 'QUOTATION'), count(*) filter (where q.doc_type <> 'QUOTATION')" + base, p, rs -> {
            out.put("count", rs.getLong(1));
            out.put("sum_of_grand_totals", rs.getBigDecimal(2));
            out.put("records_with_a_grand_total", rs.getLong(3));
            out.put("quotations", rs.getLong(4));
            out.put("bills_and_others", rs.getLong(5));
        });
        ArrayNode rows = out.putArray("records");
        jdbc.query("select q.id, q.quotation_date, (q.created_at at time zone 'Asia/Kolkata')::date as uploaded, s.name, q.doc_type, q.status, "
                + "q.quotation_no, q.basic_amount, q.gst_percent, q.grand_total, b.book_number, pg.page_number, "
                + "(select string_agg(i.item_name, '; ' order by i.line_no) from (select item_name, line_no from quotation_items "
                + "where quotation_id = q.id and item_name is not null order by line_no limit 6) i) as items" + base
                + " order by q.quotation_date desc nulls last, q.id desc limit :lim", p, rs -> {
            long id = rs.getLong("id");
            seen.add(id);
            ObjectNode r = rows.addObject();
            r.put("quotation_id", id);
            r.put("date", Objects.toString(rs.getObject("quotation_date", LocalDate.class), null));
            r.put("uploaded", Objects.toString(rs.getObject("uploaded", LocalDate.class), null));
            r.put("supplier", rs.getString("name"));
            r.put("doc_type", rs.getString("doc_type"));
            r.put("status", rs.getString("status"));
            r.put("number", rs.getString("quotation_no"));
            r.put("basic_amount", rs.getBigDecimal("basic_amount"));
            r.put("gst_percent", rs.getBigDecimal("gst_percent"));
            r.put("grand_total", rs.getBigDecimal("grand_total"));
            r.put("first_items", rs.getString("items"));
        });
        if (out.path("count").asLong() > limit) out.put("note", "Only the " + limit + " newest are listed; count and sum cover all " + out.path("count").asLong() + ".");
        return out;
    }

    private JsonNode supplierOverview(JsonNode args) {
        var p = new MapSqlParameterSource();
        StringBuilder where = new StringBuilder(" where true ");
        int i = 0;
        for (String w : words(str(args, "name"))) { where.append(" and lower(s.name) like :n").append(i).append(' '); p.addValue("n" + i++, "%" + w + "%"); }
        ObjectNode out = JSON.createObjectNode();
        ArrayNode list = out.putArray("suppliers");
        jdbc.query("select s.name, s.address, s.phone, s.gstin, count(q.id) as records, count(q.id) filter (where q.status = 'VERIFIED') as verified, "
                + "count(q.id) filter (where q.status in ('DRAFT', 'NEEDS_REVIEW')) as pending, "
                + "count(q.id) filter (where q.doc_type = 'QUOTATION') as quotations, count(q.id) filter (where q.doc_type <> 'QUOTATION') as bills, "
                + "sum(q.grand_total) as total, min(q.quotation_date) as first_date, max(q.quotation_date) as last_date "
                + "from suppliers s join quotations q on q.supplier_id = s.id and q.active and q.status <> 'REJECTED' " + where
                + " group by s.id order by count(q.id) desc, lower(s.name) limit 25", p, rs -> {
            ObjectNode r = list.addObject();
            r.put("name", rs.getString("name"));
            if (rs.getString("phone") != null) r.put("phone", rs.getString("phone"));
            if (rs.getString("address") != null) r.put("address", rs.getString("address"));
            if (rs.getString("gstin") != null) r.put("gstin", rs.getString("gstin"));
            r.put("records", rs.getLong("records"));
            r.put("verified", rs.getLong("verified"));
            r.put("pending_review", rs.getLong("pending"));
            r.put("quotations", rs.getLong("quotations"));
            r.put("bills", rs.getLong("bills"));
            r.put("sum_of_grand_totals", rs.getBigDecimal("total"));
            r.put("first_date", Objects.toString(rs.getObject("first_date", LocalDate.class), null));
            r.put("last_date", Objects.toString(rs.getObject("last_date", LocalDate.class), null));
        });
        if (list.isEmpty()) out.put("note", "No supplier matches. Try fewer or other words of the name.");
        return out;
    }
}
