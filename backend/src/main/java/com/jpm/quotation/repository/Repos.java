package com.jpm.quotation.repository;

import com.jpm.quotation.entity.*;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public final class Repos {
    private Repos() {}

    public interface UserRepository extends JpaRepository<AppUser, Long> {
        @org.springframework.data.jpa.repository.EntityGraph(attributePaths = "roles")
        Optional<AppUser> findByUsernameIgnoreCase(String username);
    }

    public interface RoleRepository extends JpaRepository<Role, Long> {
        Optional<Role> findByName(String name);
    }

    public interface CategoryRepository extends JpaRepository<Category, Long> {
        boolean existsByNameIgnoreCase(String name);
        boolean existsByNameIgnoreCaseAndIdNot(String name, Long id);

        @Query("select c from Category c where (:q is null or lower(c.name) like lower(concat('%', cast(:q as string), '%'))) order by c.name")
        List<Category> search(@Param("q") String q);
    }

    public interface BookRepository extends JpaRepository<QuotationBook, Long> {
        boolean existsByBookNumberIgnoreCase(String number);
        boolean existsByNameIgnoreCase(String name);
        boolean existsByBookNumberIgnoreCaseAndIdNot(String number, Long id);
        boolean existsByNameIgnoreCaseAndIdNot(String name, Long id);
        long countByCategoryId(Long categoryId);

        @Query("select b from QuotationBook b where (:cat is null or b.category.id = :cat) "
                + "and (:q is null or lower(b.name) like lower(concat('%', cast(:q as string), '%')) "
                + "or lower(b.bookNumber) like lower(concat('%', cast(:q as string), '%')))")
        @org.springframework.data.jpa.repository.EntityGraph(attributePaths = "category")
        Page<QuotationBook> search(@Param("cat") Long cat, @Param("q") String q, Pageable p);
    }

    public interface DocumentRepository extends JpaRepository<UploadedDocument, Long> {
        Optional<UploadedDocument> findByBookIdAndSha256(Long bookId, String sha256);
        List<UploadedDocument> findByBookIdOrderByIdDesc(Long bookId);
        List<UploadedDocument> findByGroupKeyOrderByGroupOrder(String groupKey);
    }

    public interface PageRepository extends JpaRepository<DocumentPage, Long> {
        List<DocumentPage> findByDocumentIdOrderByPageNumber(Long documentId);
        Optional<DocumentPage> findByDocumentIdAndPageNumber(Long documentId, int pageNumber);
    }

    public interface SupplierRepository extends JpaRepository<Supplier, Long> {
        Optional<Supplier> findByNameNorm(String nameNorm);
    }

    public interface JobRepository extends JpaRepository<ProcessingJob, Long> {
        Optional<ProcessingJob> findByIdempotencyKey(String key);
        List<ProcessingJob> findByStatusIn(List<String> statuses);
        Optional<ProcessingJob> findFirstByDocumentIdOrderByIdDesc(Long documentId);
    }

    public interface QuotationRepository extends JpaRepository<Quotation, Long> {
        void deleteByPageIdAndStatusIn(Long pageId, List<String> statuses);
        long countByPageIdAndStatus(Long pageId, String status);
        List<Quotation> findByPageIdAndActiveTrueAndStatusNotOrderById(Long pageId, String status);
        // The database is far away: load a quotation with its page, upload, supplier, book and category in one query.
        @org.springframework.data.jpa.repository.EntityGraph(attributePaths = {"page", "page.document", "supplier", "book", "category"})
        List<Quotation> findByIdIn(java.util.Collection<Long> ids);

        @org.springframework.data.jpa.repository.EntityGraph(attributePaths = {"page", "page.document", "supplier", "book", "category"})
        Optional<Quotation> findWithLinksById(Long id);

        @Query("select q from Quotation q where q.active = true and (:status is null or q.status = :status) "
                + "and (:book is null or q.book.id = :book) and (:cat is null or q.category.id = :cat) "
                + "and (:supplier is null or q.supplier.id = :supplier)")
        @org.springframework.data.jpa.repository.EntityGraph(attributePaths = {"page", "page.document", "supplier", "book", "category"})
        Page<Quotation> list(@Param("status") String status, @Param("book") Long book, @Param("cat") Long cat,
                             @Param("supplier") Long supplier, Pageable p);

        /** Open quotations read from the photos of one upload group, in page order. */
        @Query("select q from Quotation q where q.active = true and q.status <> 'REJECTED' and q.page.document.groupKey = :g "
                + "order by q.page.document.groupOrder, q.page.pageNumber, q.id")
        List<Quotation> inUploadGroup(@Param("g") String groupKey);

        /** Every quotation (any status) in a category or notebook, for rebuilding search text after a rename. */
        @Query("select q from Quotation q where (:book is null or q.book.id = :book) and (:cat is null or q.category.id = :cat)")
        List<Quotation> inCatalog(@Param("cat") Long cat, @Param("book") Long book);
    }
}
