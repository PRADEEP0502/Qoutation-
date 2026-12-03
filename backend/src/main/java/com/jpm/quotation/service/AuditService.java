package com.jpm.quotation.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

@Service
public class AuditService {
    private final JdbcTemplate jdbc;

    public AuditService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null ? "system" : a.getName();
    }

    public void log(String action, String entity, Object id, String detail) {
        jdbc.update("insert into audit_logs(actor, action, entity, entity_id, detail) values (?,?,?,?,?)",
                currentUser(), action, entity, id == null ? null : String.valueOf(id), detail);
    }
}
