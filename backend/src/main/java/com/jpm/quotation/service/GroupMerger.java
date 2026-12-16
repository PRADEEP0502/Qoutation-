package com.jpm.quotation.service;

import com.jpm.quotation.entity.Quotation;
import com.jpm.quotation.repository.Repos.QuotationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

/**
 * Photos uploaded together as the pages of one quotation are read one by one. When the last of them has been read
 * successfully, every quotation found on those photos is joined into the first one, exactly like the Merge button.
 * If a photo failed, nothing is joined until it is retried and read.
 */
@Service
public class GroupMerger {
    private static final Logger log = LoggerFactory.getLogger(GroupMerger.class);

    private final JdbcTemplate jdbc;
    private final QuotationRepository quotations;
    private final QuotationService service;

    public GroupMerger(JdbcTemplate jdbc, QuotationRepository quotations, QuotationService service) {
        this.jdbc = jdbc; this.quotations = quotations; this.service = service;
    }

    /** Called after a document finishes processing. Safe to call more than once and from several threads. */
    @Transactional
    public void afterDocumentProcessed(Long documentId) {
        List<String> key = jdbc.queryForList("select group_key from uploaded_documents where id = ? and group_key is not null", String.class, documentId);
        if (key.isEmpty()) return;
        String g = key.get(0);
        // lock the group's rows so two photos finishing at the same moment cannot both join it
        List<Map<String, Object>> docs = jdbc.queryForList(
                "select id, status, group_size, group_merged from uploaded_documents where group_key = ? order by group_order for update", g);
        if (docs.stream().anyMatch(d -> Boolean.TRUE.equals(d.get("group_merged")))) return;
        int size = ((Number) docs.get(0).get("group_size")).intValue();
        if (docs.size() < size || docs.stream().anyMatch(d -> !"COMPLETED".equals(d.get("status")))) return; // wait for the rest

        List<Quotation> qs = quotations.inUploadGroup(g);
        if (qs.size() > 1) {
            Quotation target = qs.get(0);
            for (Quotation s : qs.subList(1, qs.size()))
                service.join(target, s, "Joined automatically: " + s.getPage().getDocument().getOriginalFilename()
                        + " was uploaded as page " + s.getPage().getDocument().getGroupOrder() + " of the same quotation.");
            log.info("Joined {} quotations from upload group {} into #{}", qs.size(), g, target.getId());
        }
        jdbc.update("update uploaded_documents set group_merged = true where group_key = ?", g);
    }
}
