package com.jpm.quotation.service;

import com.jpm.quotation.entity.Category;
import com.jpm.quotation.entity.QuotationBook;
import com.jpm.quotation.exception.ApiException;
import com.jpm.quotation.repository.Repos.BookRepository;
import com.jpm.quotation.repository.Repos.CategoryRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

/** Categories and quotation books. */
@Service
public class CatalogService {
    private final CategoryRepository categories;
    private final BookRepository books;
    private final JdbcTemplate jdbc;
    private final AuditService audit;
    private final SearchIndexer indexer;

    public CatalogService(CategoryRepository categories, BookRepository books, JdbcTemplate jdbc, AuditService audit, SearchIndexer indexer) {
        this.categories = categories; this.books = books; this.jdbc = jdbc; this.audit = audit; this.indexer = indexer;
    }

    // ---------- categories ----------
    public record CategoryView(Long id, String name, String description, String status, long bookCount, long quotationCount) {}

    @Transactional(readOnly = true)
    public List<CategoryView> listCategories(String q) {
        Map<Long, long[]> counts = new java.util.HashMap<>();
        jdbc.query("select c.id, (select count(*) from quotation_books b where b.category_id=c.id and b.status='ACTIVE'), "
                + "(select count(*) from quotations x where x.category_id=c.id and x.active and x.status<>'REJECTED') from categories c",
                rs -> { counts.put(rs.getLong(1), new long[]{rs.getLong(2), rs.getLong(3)}); });
        String term = q == null || q.isBlank() ? null : q.trim();
        return categories.search(term).stream().map(c -> {
            long[] n = counts.getOrDefault(c.getId(), new long[]{0, 0});
            return new CategoryView(c.getId(), c.getName(), c.getDescription(), c.getStatus(), n[0], n[1]);
        }).toList();
    }

    @Transactional
    public Category createCategory(String name, String description) {
        String n = name.trim();
        if (categories.existsByNameIgnoreCase(n)) throw ApiException.conflict("A category named \"" + n + "\" already exists.");
        Category c = new Category();
        c.setName(n); c.setDescription(description);
        c.setCreatedBy(AuditService.currentUser()); c.setUpdatedBy(AuditService.currentUser());
        c = categories.save(c);
        audit.log("CREATE", "category", c.getId(), n);
        return c;
    }

    @Transactional
    public Category updateCategory(Long id, String name, String description, String status) {
        Category c = categories.findById(id).orElseThrow(() -> ApiException.notFound("Category"));
        String n = name.trim();
        if (categories.existsByNameIgnoreCaseAndIdNot(n, id)) throw ApiException.conflict("A category named \"" + n + "\" already exists.");
        boolean renamed = !n.equals(c.getName());
        c.setName(n); c.setDescription(description);
        if (status != null) c.setStatus(status);
        c.setUpdatedBy(AuditService.currentUser());
        if (renamed) indexer.refreshCatalog(id, null);
        audit.log("UPDATE", "category", id, n);
        return c;
    }

    @Transactional
    public void deleteCategory(Long id) {
        Category c = categories.findById(id).orElseThrow(() -> ApiException.notFound("Category"));
        if (books.countByCategoryId(id) > 0) throw ApiException.conflict("Category has quotation books. Archive it instead of deleting.");
        try {
            categories.delete(c);
            categories.flush();
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("Category is in use and cannot be deleted.");
        }
        audit.log("DELETE", "category", id, c.getName());
    }

    // ---------- books ----------
    /**
     * Per book: {quotations, bills and other documents}. Only records that count everywhere else are counted:
     * deleted and rejected ones are left out.
     */
    @Transactional(readOnly = true)
    public Map<Long, long[]> bookCounts(java.util.Collection<Long> ids) {
        Map<Long, long[]> out = new java.util.HashMap<>();
        if (ids.isEmpty()) return out;
        var params = new org.springframework.jdbc.core.namedparam.MapSqlParameterSource("ids", ids);
        new org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate(jdbc).query(
                "select book_id, count(*) filter (where doc_type = 'QUOTATION'), count(*) filter (where doc_type <> 'QUOTATION') "
                        + "from quotations where book_id in (:ids) and active and status <> 'REJECTED' group by book_id",
                params, rs -> { out.put(rs.getLong(1), new long[]{rs.getLong(2), rs.getLong(3)}); });
        return out;
    }

    @Transactional(readOnly = true)
    public Page<QuotationBook> listBooks(Long categoryId, String q, Pageable p) {
        return books.search(categoryId, q == null || q.isBlank() ? null : q.trim(), p);
    }

    @Transactional(readOnly = true)
    public QuotationBook getBook(Long id) { return books.findById(id).orElseThrow(() -> ApiException.notFound("Book")); }

    @Transactional
    public QuotationBook createBook(Long categoryId, String number, String name, String description, Integer totalPages, String remarks) {
        Category cat = categories.findById(categoryId).orElseThrow(() -> ApiException.notFound("Category"));
        String num = number.trim(), nm = name.trim();
        if (books.existsByBookNumberIgnoreCase(num)) throw ApiException.conflict("Book number \"" + num + "\" is already used.");
        if (books.existsByNameIgnoreCase(nm)) throw ApiException.conflict("Book name \"" + nm + "\" is already used.");
        QuotationBook b = new QuotationBook();
        b.setCategory(cat); b.setBookNumber(num); b.setName(nm); b.setDescription(description);
        b.setTotalPages(totalPages); b.setRemarks(remarks);
        b.setCreatedBy(AuditService.currentUser()); b.setUpdatedBy(AuditService.currentUser());
        b = books.save(b);
        audit.log("CREATE", "book", b.getId(), num);
        return b;
    }

    @Transactional
    public QuotationBook updateBook(Long id, String number, String name, String description, Integer totalPages, String remarks, String status) {
        QuotationBook b = getBook(id);
        String num = number.trim(), nm = name.trim();
        if (books.existsByBookNumberIgnoreCaseAndIdNot(num, id)) throw ApiException.conflict("Book number \"" + num + "\" is already used.");
        if (books.existsByNameIgnoreCaseAndIdNot(nm, id)) throw ApiException.conflict("Book name \"" + nm + "\" is already used.");
        boolean renamed = !num.equals(b.getBookNumber()) || !nm.equals(b.getName());
        b.setBookNumber(num); b.setName(nm); b.setDescription(description); b.setTotalPages(totalPages); b.setRemarks(remarks);
        if (status != null) b.setStatus(status);
        b.setUpdatedBy(AuditService.currentUser());
        if (renamed) indexer.refreshCatalog(null, id);
        audit.log("UPDATE", "book", id, num);
        return b;
    }

    @Transactional
    public void archiveBook(Long id) {
        QuotationBook b = getBook(id);
        b.setStatus("ARCHIVED");
        audit.log("ARCHIVE", "book", id, b.getBookNumber());
    }
}
